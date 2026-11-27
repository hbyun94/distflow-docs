---
title: 주문 재고 예약
description: 주문 수량을 다른 주문이 사용하지 못하도록 잡아두는 재고 예약
sidebar_label: 주문 재고 예약
---

# 주문 재고 예약

재고 예약은 주문이 들어온 수량을 특정 주문에 묶어 다른 주문이 사용할 수 없게 하는 처리입니다. 현재고는 출고확정 전까지 줄지 않지만, 예약재고가 늘어나면서 새 주문이 볼 수 있는 가용재고가 줄어듭니다.

```text
가용재고 = 현재고 - 예약재고 - 작업중재고   (AVAILABLE 상태 행 기준)
현재고 100, 예약 30, 작업중 0 → 새 주문이 볼 수 있는 가용재고 70
```

보류(HOLD)·불량(DAMAGED) 재고는 `stock_status`가 다른 별도 행이므로 AVAILABLE 행만 합산하면 자동으로 빠집니다. 공식에서 다시 빼면 이중 차감이 됩니다.

## 비슷한 개념과의 차이

| 구분 | 시점 | 단위 | 재고 수불 | 소유 |
| --- | --- | --- | --- | --- |
| 예약(reservation) | 주문 결제 완료 | 상품 × 창고 수량 | 없음, 가용재고만 감소 | OMS/재고 서비스 |
| 할당(allocation) | WMS 출고 지시 | 로케이션·로트 지정 | 없음, 예약재고 → 작업중재고 이동 | WMS |
| 출고확정 차감 | 출고확정 | 실제 출고 수량 | `OUTBOUND_CONFIRM` 감소, 작업중재고·현재고 동시 감소 | WMS |
| 보류(hold) | 검수 불량, 품질 이슈 | 수량 | `stock_status` AVAILABLE → HOLD 행으로 상태 이동 | WMS |

예약은 "이 주문에 줄 재고가 있다"는 약속이고, 할당은 "어느 선반의 어느 로트를 줄지"의 결정입니다. 예약 없이 할당만 하면 주문 시점의 약속을 지킬 수 없고, 예약만 하고 할당을 생략하면 피킹 지시를 만들 수 없습니다.

## 왜 필요한가

동시에 주문이 들어오면 같은 재고를 여러 주문이 가져가는 문제가 생깁니다. 가용재고 5개에 4개짜리 주문 두 건이 동시에 들어와 둘 다 "가용 5개, 충분함"으로 판단하면 하나는 출고할 수 없는 주문이 됩니다. 외부몰에서는 이 상황이 품절 취소로 이어지고, 채널 판매자 지표 하락과 페널티의 원인이 됩니다.

## 예약 시점

| 시점 | 장점 | 단점 | 적합한 경우 |
| --- | --- | --- | --- |
| 장바구니 담기 | 결제 중 품절 없음 | 미결제 이탈로 재고 묶임 | 한정 수량 판매 (짧은 만료 필수) |
| 주문 접수 | 단순 | 결제 대기 주문이 재고 점유 | 후불·여신 거래 |
| 결제 완료 | 확실한 주문만 점유 | 결제 중 품절 가능 | 일반 이커머스 (권장) |
| 출고 요청 직전 | 재고 회전 유연 | 주문 시점 약속 불가 | 백오더 중심 B2B |

주문 상태 기준으로는 `PAID`에서 예약에 성공하면 `RESERVED`로 전이합니다. 가상계좌처럼 입금까지 시간이 걸리는 결제는 `PAYMENT_WAITING`에서 만료 시각이 있는 임시 예약을 걸고, 입금 기한이 지나면 자동 해제합니다.

## 예약 흐름

```mermaid
sequenceDiagram
  participant OMS
  participant STK as 재고서비스
  participant WMS
  OMS->>STK: 예약 요청(order_line_id, 창고, 수량, 멱등키)
  STK->>STK: 조건부 UPDATE로 예약재고 증가
  STK-->>OMS: 예약 성공(reservation_id)
  OMS->>WMS: 출고 요청
  WMS->>STK: 할당 실적(로케이션·로트 지정)
  STK->>STK: 예약재고에서 작업중재고로 수량 이동
  WMS->>WMS: 피킹, 검수, 출고확정
  WMS->>STK: 출고확정 실적
  STK->>STK: 작업중재고와 현재고 동시 감소, 예약 소진(CONSUMED)
  STK-->>OMS: StockReservationConsumed 이벤트
```

## 예약 상태

```mermaid
stateDiagram-v2
  state "예약중" as RESERVED
  state "해제" as RELEASED
  state "소진" as CONSUMED
  state "만료" as EXPIRED
  [*] --> RESERVED
  RESERVED --> CONSUMED: 출고확정
  RESERVED --> RELEASED: 주문 취소/부분 취소
  RESERVED --> EXPIRED: 만료 시각 경과
  CONSUMED --> [*]
  RELEASED --> [*]
  EXPIRED --> [*]
```

부분 취소나 부분 출고는 상태가 아니라 수량으로 표현합니다. 10개 예약 중 8개가 출고되고 2개가 취소되면 `consumed_qty = 8`, `released_qty = 2`가 되고, 잔여 예약 수량이 0이 되는 순간 최종 상태를 정합니다(소진 수량이 있으면 `CONSUMED`). 부분 출고 후 남은 수량을 백오더로 유지할지 해제할지는 [가용재고](../inventory/available-stock.md)의 정책을 따릅니다.

## 동시성 제어

### 조건부 UPDATE (기본)

조회 후 저장 방식은 사이에 다른 요청이 끼어듭니다. 가용재고 검사와 증가를 한 문장으로 처리하면 DB가 행 단위로 원자성을 보장합니다.

```sql
UPDATE stock_availability
   SET reserved_qty = reserved_qty + :qty,
       version      = version + 1
 WHERE product_id = :product_id
   AND warehouse_id = :warehouse_id
   AND on_hand_qty - reserved_qty - picking_qty >= :qty;
-- 영향 행 1: 예약 성공 → 같은 트랜잭션에서 stock_reservations INSERT
-- 영향 행 0: 가용 부족 → STOCK_INSUFFICIENT
```

가용 5개에 4개 주문 두 건이 동시에 들어오면 첫 UPDATE가 행 잠금을 잡고 `reserved_qty`를 4로 만든 뒤, 두 번째 UPDATE는 잠금 해제 후 조건을 다시 평가해 `5 - 4 >= 4`가 거짓이므로 0건이 됩니다. 이 동작은 READ COMMITTED(MySQL InnoDB는 UPDATE가 최신 커밋 값을 읽는 current read) 전제이며, PostgreSQL의 REPEATABLE READ 이상에서는 0건 대신 직렬화 오류(SQLSTATE 40001)가 나므로 트랜잭션 재시도가 필요합니다. 자세한 내용은 [동시성](../dev-notes/concurrency.md)을 참고합니다.

### 여러 라인 주문의 교착 방지

주문 라인 A, B를 예약하는 트랜잭션과 B, A를 예약하는 트랜잭션이 동시에 돌면 교착 상태가 납니다. 항상 `(warehouse_id, product_id)` 오름차순으로 UPDATE하고, 한 라인이라도 실패하면 전체를 롤백할지(전량 예약) 성공 라인만 남길지(부분 예약)를 정책으로 정합니다.

### 분산락이 필요한 경우

| 상황 | 이유 | 방식 |
| --- | --- | --- |
| 한정판 오픈처럼 한 상품에 초당 수천 건 | 행 잠금 대기 폭증, 커넥션 고갈 | 메모리 저장소 원자 감소로 선차감 후 DB 반영 |
| 재고가 여러 DB에 샤딩 | 단일 트랜잭션 불가 | 상품 키 단위 분산락 + 짧은 TTL |
| 외부 재고 조회 후 예약 | DB 밖 작업이 중간에 낌 | 락 범위 최소화, 펜싱 토큰으로 오래된 락 보유자 차단 |

분산락은 TTL 만료 후 이전 보유자가 계속 쓰는 문제가 있으므로, 최종 반영은 여전히 조건부 UPDATE로 한 번 더 검증하는 것이 안전합니다.

## 초과 판매 방지

예약이 정확해도 채널에 노출된 재고가 늦게 갱신되면 채널에서는 판매가 계속됩니다.

```text
채널 노출 재고 = max(0, 가용재고 - 안전 버퍼) × 채널 배분율
가용 70, 안전 버퍼 10, 몰 A 배분율 50% → 몰 A 노출 30
```

- 예약·해제 이벤트가 발생할 때마다 채널 재고 동기화를 트리거하고, 주기 동기화를 보조로 둡니다.
- 가용재고가 버퍼 이하가 되면 채널에 품절 처리를 먼저 보냅니다.
- 예약 실패 주문은 즉시 취소하지 말고 입고 예정(발주 잔량)을 확인해 백오더로 둘지 결정합니다. 입고 예정 수량은 [발주에서 입고까지](../ordering/ordering-to-inbound.md)를 참고합니다.

## 할당 우선순위

입고 대기 백오더가 쌓인 상태에서 재고가 들어오면 누구에게 먼저 줄지 정해야 합니다.

| 순위 | 기준 | 예시 |
| --- | --- | --- |
| 1 | 계약상 납기 의무 | B2B 계약 거래처, 지연 페널티 있음 |
| 2 | 출고 마감 임박 | 채널 발송 기한 D-0 |
| 3 | 주문 유형 | 재발송, 교환 출고 |
| 4 | 결제 시각 | 먼저 결제한 순서 (FIFO) |

입고 60개, 백오더 5건(각 20개)이면 우선순위 상위 3건만 예약하고 나머지 2건은 대기합니다. 이 배분은 입고확정 이벤트를 받은 배치가 한 트랜잭션 안에서 순서대로 조건부 UPDATE를 실행해 처리합니다.

## DB 설계

```sql
CREATE TABLE stock_availability (
  product_id     BIGINT        NOT NULL,
  warehouse_id   BIGINT        NOT NULL,
  on_hand_qty    DECIMAL(18,3) NOT NULL,             -- 현재고 (AVAILABLE 상태 stock_snapshots 합계)
  reserved_qty   DECIMAL(18,3) NOT NULL DEFAULT 0,   -- 예약재고 (할당 전)
  picking_qty    DECIMAL(18,3) NOT NULL DEFAULT 0,   -- 작업중재고 (할당 후 출고확정 전)
  version        INT           NOT NULL DEFAULT 0,
  updated_at     TIMESTAMP     NOT NULL,
  PRIMARY KEY (product_id, warehouse_id),
  CHECK (reserved_qty >= 0),
  CHECK (picking_qty >= 0)
);

CREATE TABLE stock_reservations (
  id                 BIGINT PRIMARY KEY,
  order_id           BIGINT        NOT NULL,
  order_line_id      BIGINT        NOT NULL,
  product_id         BIGINT        NOT NULL,
  warehouse_id       BIGINT        NOT NULL,
  reserved_qty       DECIMAL(18,3) NOT NULL,
  released_qty       DECIMAL(18,3) NOT NULL DEFAULT 0, -- 취소·만료로 해제
  consumed_qty       DECIMAL(18,3) NOT NULL DEFAULT 0, -- 출고확정으로 소진
  reservation_status VARCHAR(20)   NOT NULL,           -- RESERVED, RELEASED, CONSUMED, EXPIRED
  expires_at         TIMESTAMP     NULL,               -- 임시 예약 만료 시각
  idempotency_key    VARCHAR(100)  NOT NULL,
  created_at         TIMESTAMP     NOT NULL,
  UNIQUE (idempotency_key),
  CHECK (released_qty + consumed_qty <= reserved_qty)
);
CREATE INDEX idx_resv_expire ON stock_reservations (reservation_status, expires_at);
CREATE INDEX idx_resv_line ON stock_reservations (order_line_id);
```

`stock_availability`는 로케이션·로트·상태 단위인 `stock_snapshots`의 AVAILABLE 행을 상품 × 창고로 합친 집계 테이블이며, OMS 예약은 이 창고 단위로 잡습니다([재고 개요](../inventory/overview.md)의 2단계 할당). `stock_availability.reserved_qty + picking_qty`는 `stock_reservations`의 잔여 예약(`reserved_qty - released_qty - consumed_qty`) 합계와 항상 같아야 합니다. 두 값이 어긋나는 사고(해제 누락, 이중 해제)가 생기므로 매일 대사 배치로 차이를 찾고 보정 이력을 남깁니다.

## 예약 해제와 이벤트

| 이벤트 | 발생 원인 | 재고 영향 | 후속 처리 |
| --- | --- | --- | --- |
| `StockReserved` | 예약 성공 | 예약 증가 | 채널 노출 재고 갱신 |
| `StockReservationReleased` | 취소, 부분 취소, 백오더 해제 | 예약 감소 | 채널 재고 갱신, 백오더 재배분 |
| `StockReservationExpired` | 만료 배치 | 예약 감소 | 주문 자동 취소 또는 결제 대기 종료 |
| `StockReservationConsumed` | 출고확정 | 작업중재고 감소, 현재고 감소 | 판매 확정 후보 |

이벤트는 예약 테이블 변경과 같은 트랜잭션에서 아웃박스 테이블에 기록한 뒤 발행합니다. DB 커밋은 됐는데 이벤트 발행이 실패하면 채널 재고가 갱신되지 않아 초과 판매로 이어지기 때문입니다. 해제 API는 같은 멱등 키로 두 번 호출되어도 한 번만 차감해야 하며, 해제 수량은 잔여 예약 수량을 넘을 수 없습니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 같은 재고를 두 주문이 예약 | 조회 후 저장 | 조건부 UPDATE로 검사와 증가를 원자화 |
| 예약이 영원히 남음 | 취소 이벤트 유실, 만료 미설정 | 만료 배치 + 예약 합계 대사 |
| 이중 해제로 예약이 음수 | 취소 재시도 | 멱등 키, `CHECK (reserved_qty >= 0)` |
| 출고확정 후에도 예약 잔존 | 소진 처리 누락 | 출고확정 실적 처리에서 예약 소진을 같은 트랜잭션으로 |
| 핫 상품 오픈 시 DB 잠금 폭증 | 단일 행 경합 | 선차감 캐시 + 비동기 DB 반영, 대기열 |
| 예약 성공 후 출고 요청 실패 | WMS 장애 | 예약 유지, 출고 요청 재시도, 일정 시간 초과 시 알림 |

## 개발 체크리스트

- [ ] 가용재고 검사와 예약 증가가 하나의 조건부 UPDATE인가
- [ ] 다중 라인 예약 시 잠금 순서가 고정되어 있는가
- [ ] 임시 예약에 만료 시각과 만료 배치가 있는가
- [ ] 예약·해제·소진 API가 멱등 키로 중복 처리를 막는가
- [ ] 할당 시 예약재고를 작업중재고로 이동하고, 출고확정 시 작업중재고와 현재고를 함께 줄이는가(이중 차감 없음)
- [ ] 잔여 예약 합계와 `reserved_qty + picking_qty`를 매일 대사하는가
- [ ] 예약 변경 이벤트가 아웃박스로 발행되고 채널 재고 동기화를 트리거하는가
- [ ] 백오더 배분 우선순위가 설정 가능한가

## 관련 문서

- [가용재고](../inventory/available-stock.md)
- [동시성](../dev-notes/concurrency.md)
- [주문 프로세스](./order-process.md)
- [주문 상태](./order-status.md)
- [부분 취소](./partial-cancel.md)
- [OMS 개요](./oms.md)
