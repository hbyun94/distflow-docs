---
title: 동시성
description: 재고 할당, PDA 스캔, 발주 승인에서 발생하는 동시성 문제와 대응 방식
sidebar_label: 동시성
---

# 동시성

동시성 문제는 여러 사용자나 시스템이 같은 재고, 주문, 문서를 동시에 변경할 때 발생합니다. 대부분 "조회한 값이 저장 시점에도 그대로일 것"이라는 가정에서 시작되며, 테스트 환경에서는 거의 재현되지 않다가 행사나 월말처럼 요청이 몰릴 때 터집니다.

## 대표적인 경합 지점

| 경합 지점 | 충돌하는 요청 | 잘못 처리했을 때 결과 |
| --- | --- | --- |
| 재고 예약 | 같은 상품에 대한 주문 여러 건 | 초과 판매, 가용재고 음수 |
| 피킹 할당 | 같은 로케이션을 두 작업자에게 할당 | 피킹 결품, 작업 재지시 |
| 상태 전이 | 고객 취소 vs 출고확정 | 취소된 주문이 출고됨 |
| 확정 취소 | 같은 원수불에 대한 부분 취소 두 건 | 누적 취소 수량이 원수량 초과 |
| PDA 동기화 | 같은 스캔 이벤트 재전송 | 수량 중복 반영 |
| 마감 | 마감 시작 vs 전월 일자 수불 기록 | 마감 후 기말재고 변동 |

## 문제가 생기는 구조

```mermaid
sequenceDiagram
  participant A as 주문A
  participant B as 주문B
  participant DB as 재고DB
  A->>DB: 가용재고 조회 = 5
  B->>DB: 가용재고 조회 = 5
  A->>DB: reserved_qty = 0 + 4 저장
  B->>DB: reserved_qty = 0 + 4 저장
  Note over DB: 두 주문 모두 성공, 실제 가용은 1
```

읽은 값으로 계산해 덮어쓰면 마지막 저장이 앞 저장을 지웁니다(lost update). 버튼 비활성화나 메모리 락은 서버가 여러 대이거나 배치·연동이 같은 행을 건드리면 소용없습니다.

## 제어 방식 비교

| 방식 | 원리 | 장점 | 단점 | 적합한 곳 |
| --- | --- | --- | --- | --- |
| 조건부 UPDATE | 검사와 변경을 한 문장으로 | 잠금 시간 최소, 구현 단순 | 단일 행 조건만 표현 | 재고 예약, 수량 증감 |
| `SELECT ... FOR UPDATE` | 읽는 시점에 행 잠금 | 복잡한 판단 가능 | 잠금 대기, 교착 위험 | 여러 로케이션·로트 할당 |
| 낙관적 락 `version` | 저장 시 버전 비교 | 잠금 없음, 충돌 적을 때 빠름 | 충돌 시 재시도 필요 | 문서 수정, 상태 전이 |
| 분산락 | 외부 저장소 키 잠금 | DB 밖 작업까지 보호 | TTL 만료, 장애 지점 추가 | 샤딩 환경, 외부 호출 포함 작업 |
| 유니크 제약 | 중복 INSERT 거부 | 마지막 방어선 | 중복 방지만 가능 | 멱등키, 수불 중복 |

### 조건부 UPDATE

재고 예약의 기본 방식입니다. 영향 행 수로 성공 여부를 판단합니다.

```sql
UPDATE stock_availability
   SET reserved_qty = reserved_qty + :qty,
       version      = version + 1
 WHERE product_id   = :product_id
   AND warehouse_id = :warehouse_id
   AND on_hand_qty - reserved_qty - picking_qty >= :qty;
-- 영향 행 0: STOCK_INSUFFICIENT
```

`stock_availability`는 로케이션·로트·상태 단위인 `stock_snapshots`의 AVAILABLE 행을 상품 × 창고로 합친 집계 테이블이고, OMS 예약은 이 창고 단위로 잡습니다. 보류·불량은 별도 `stock_status` 행이라 공식에서 따로 빼지 않습니다.

가용 5개에 4개 주문 두 건이 동시에 들어오면 첫 UPDATE가 행 잠금을 잡고 예약을 4로 만든 뒤, 두 번째 UPDATE는 잠금이 풀린 후 조건을 다시 평가해 `5 - 4 >= 4`가 거짓이므로 0건이 됩니다. 조건을 애플리케이션에서 계산하면 이 재평가가 일어나지 않습니다.

이 "재평가 후 0건" 동작은 격리수준에 따라 다릅니다.

| DB·격리수준 | 두 번째 UPDATE 결과 | 처리 |
| --- | --- | --- |
| PostgreSQL READ COMMITTED | 잠금 해제 후 최신 커밋 행으로 조건 재평가, 0건 | 0건이면 재고 부족 |
| MySQL InnoDB (READ COMMITTED, 기본 REPEATABLE READ 모두) | UPDATE는 스냅샷이 아닌 최신 커밋 값을 읽는 current read, 0건 | 0건이면 재고 부족 |
| PostgreSQL REPEATABLE READ 이상 | 동시 갱신된 행이면 직렬화 오류(SQLSTATE 40001) | 트랜잭션 전체 재시도 |

PostgreSQL을 REPEATABLE READ나 SERIALIZABLE로 운영한다면 40001을 재고 부족으로 처리하지 말고 짧은 지연 후 재시도해야 합니다.

### SELECT FOR UPDATE

여러 로케이션에 나눠 할당하거나 FEFO 순서로 로트를 골라야 할 때는 후보 행을 잠그고 판단합니다.

```sql
SELECT id, on_hand_qty - reserved_qty - picking_qty AS free_qty
  FROM stock_snapshots
 WHERE product_id = :product_id AND warehouse_id = :warehouse_id
   AND stock_status = 'AVAILABLE'
 ORDER BY expiry_date NULLS LAST, id   -- FEFO, 잠금 순서 고정
   FOR UPDATE;
```

유통기한이 없는 행의 정렬 위치는 DB마다 다릅니다. PostgreSQL은 오름차순에서 NULL이 마지막, MySQL은 처음에 옵니다. `NULLS LAST`를 지원하지 않는 MySQL에서는 `ORDER BY expiry_date IS NULL, expiry_date, id`로 같은 순서를 만듭니다. 정렬이 DB마다 달라지면 FEFO 순서뿐 아니라 잠금 순서도 달라집니다.

트랜잭션 안에서 외부 API 호출이나 사용자 입력 대기를 하지 않습니다. `SKIP LOCKED`는 재고 할당에 쓰면 건너뛴 행 때문에 재고 부족으로 오판할 수 있어 작업 큐 소비에만 씁니다.

### 낙관적 락

문서 헤더처럼 충돌이 드문 데이터는 `version` 컬럼으로 충돌을 감지합니다.

```sql
UPDATE outbound_orders
   SET outbound_status = 'CONFIRMED',
       version = version + 1
 WHERE id = :id
   AND outbound_status = 'PACKED'
   AND version = :version;
-- 영향 행 0: 다른 요청이 먼저 변경 → 409 CONCURRENT_MODIFICATION
```

화면 수정 문서는 조회 시점의 `version`을 저장 요청에 다시 받습니다. 충돌 시 자동 재시도하면 사용자가 보지 못한 변경을 덮어쓰므로 최신 데이터를 다시 보여주고, 시스템 내부 처리만 짧게 재시도합니다.

### 분산락

재고가 여러 DB로 샤딩되어 있거나, 외부 시스템 조회를 사이에 두고 판단해야 할 때 씁니다. 분산락은 TTL이 만료된 뒤에도 이전 보유자가 계속 쓰는 문제가 있으므로 다음을 지킵니다.

- 락 키는 업무 단위로 좁게 잡습니다. `lock:stock:{warehouse_id}:{product_id}`처럼 상품 단위로 두고 창고 전체 락은 피합니다.
- 락 획득 시 받은 단조 증가 토큰(펜싱 토큰)을 저장 시점에 비교해, 오래된 보유자의 쓰기를 거부합니다.
- 최종 반영은 여전히 조건부 UPDATE로 한 번 더 검증합니다. 분산락은 경합을 줄이는 장치이지 정합성 보장 장치가 아닙니다.

## 데드락 방지: 잠금 순서 고정

주문 라인 A, B를 예약하는 트랜잭션과 B, A를 예약하는 트랜잭션이 동시에 돌면 서로 상대가 잡은 행을 기다리며 교착 상태가 됩니다.

```mermaid
sequenceDiagram
  participant T1 as 트랜잭션1
  participant T2 as 트랜잭션2
  T1->>T1: 상품A 행 잠금
  T2->>T2: 상품B 행 잠금
  T1->>T2: 상품B 대기
  T2->>T1: 상품A 대기
  Note over T1,T2: 교착, DB가 한쪽을 강제 롤백
```

| 규칙 | 적용 예 |
| --- | --- |
| 같은 종류의 행은 항상 같은 정렬 순서로 잠근다 | `(warehouse_id, product_id)` 오름차순으로 예약 UPDATE |
| 다른 종류의 행은 계층 순서로 잠근다 | 문서 헤더 → 문서 라인 → 재고 행 → 수불 INSERT |
| 교착 발생 시 전체 재시도 | 교착 오류 코드는 트랜잭션 전체를 짧은 지연 후 재실행 |

교착은 완전히 없앨 수 없으므로 롤백된 트랜잭션을 재실행해도 안전하도록 처리 전체가 멱등해야 합니다.

## 상태 전이 경쟁

고객 취소와 출고확정이 거의 동시에 들어오는 경우가 가장 위험합니다. 둘 다 현재 상태를 읽고 "가능"으로 판단하면 취소된 주문의 재고가 차감되거나, 출고된 주문이 환불됩니다.

```sql
-- 취소 요청
UPDATE outbound_orders
   SET outbound_status = 'CANCELED'
 WHERE id = :id
   AND outbound_status IN ('REQUESTED', 'ALLOCATED');

-- 출고확정 요청
UPDATE outbound_orders
   SET outbound_status = 'CONFIRMED'
 WHERE id = :id
   AND outbound_status = 'PACKED';
```

허용 상태를 WHERE에 넣으면 먼저 커밋한 쪽만 성공하고 나머지는 0건이 됩니다. 출고 상태별 취소 범위는 다음과 같습니다. `REQUESTED`·`ALLOCATED`는 위 UPDATE로 즉시 `CANCELED`(할당 해제)합니다. `PICKING`~`PACKED`는 출고를 바로 `CANCELED`로 바꾸지 않고 `CANCEL_REQUESTED`로 둔 뒤, 피킹분을 원위치하는 되돌림 작업이 끝나면 `CANCELED`로 바꿉니다. `CONFIRMED` 이후는 취소할 수 없고 반품 또는 확정 취소로 처리합니다. 전이 규칙 자체는 [상태 설계](./status-design.md)를 따릅니다.

## PDA 스캔과 멱등성

PDA는 네트워크가 끊겼다 붙으면서 같은 이벤트를 여러 번 보냅니다. 수량을 "현재값 저장"이 아니라 "증분 이벤트"로 보내고, 이벤트마다 기기에서 만든 ID를 붙입니다.

```sql
CREATE TABLE pda_scan_events (
  device_id      VARCHAR(30)   NOT NULL,
  scan_event_id  VARCHAR(50)   NOT NULL,  -- 기기에서 생성한 UUID
  task_id        BIGINT        NOT NULL,
  scanned_qty    DECIMAL(18,3) NOT NULL,
  scanned_at     TIMESTAMP     NOT NULL,
  received_at    TIMESTAMP     NOT NULL,
  PRIMARY KEY (device_id, scan_event_id)
);
```

이벤트 INSERT와 작업 수량 증가를 같은 트랜잭션에서 처리하면, 재전송된 이벤트는 기본 키 충돌로 걸러지고 수량은 한 번만 늘어납니다. 자세한 흐름은 [중복 스캔](../pda/duplicate-scan.md)과 [오프라인 우선](../pda/offline-first.md)을 참고합니다.

## 핫 상품 경합

한 상품에 초당 수천 건이 몰리면 행 잠금 대기로 커넥션 풀이 고갈됩니다.

| 대응 | 방식 | 주의점 |
| --- | --- | --- |
| 버킷 분할 | 재고 100을 10개 행에 10씩 나눠 무작위 행에서 예약 | 소진 시 다른 버킷 탐색 |
| 인메모리 선차감 | 메모리 저장소 원자 감소 후 DB 비동기 반영 | DB 대사 배치 필수 |
| 대기열 | 요청을 큐에 넣고 단일 소비자가 순차 처리 | 응답이 비동기가 됨 |

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 가용재고 음수 | 조회 후 저장 | 조건부 UPDATE, `CHECK` 제약 |
| 교착 오류 빈발 | 잠금 순서 불일치 | 정렬 순서 고정, 재시도 |
| 취소된 주문이 출고확정 | 상태 검증 없는 UPDATE | 허용 상태를 WHERE 조건에 포함 |
| 분산락 만료 후 이중 처리 | 긴 GC·네트워크 지연 | 펜싱 토큰, DB 조건부 검증 |
| 마감 중 전월 수불 기록 | 마감 시작과 수불 경합 | 기간 행 공유 잠금 후 상태 확인 |

## 개발 체크리스트

- [ ] 수량 변경이 "읽고 계산해서 덮어쓰기"가 아닌 조건부 증감인가
- [ ] 여러 행을 잠글 때 정렬 순서가 고정되어 있는가
- [ ] 상태 변경 UPDATE에 허용 이전 상태가 WHERE로 들어가 있는가
- [ ] 화면 수정 문서에 `version` 기반 낙관적 락이 있는가
- [ ] 트랜잭션 안에서 외부 API를 호출하지 않는가
- [ ] 교착·직렬화 오류 시 재시도해도 안전하도록 멱등한가

## 관련 문서

- [가용재고](../inventory/available-stock.md)
- [오프라인 우선](../pda/offline-first.md)
- [API 설계](./api-design.md)
- [주문 재고 예약](../order-sales/order-inventory-reservation.md)
- [재고마감](../inventory/stock-closing.md)
- [멱등성](../integration/idempotency.md)
