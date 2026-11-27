---
title: 멱등성
description: 주문, 출고, 재고 차감, 송장 생성, 외부몰 연동에서 중복 처리를 막는 멱등성 설계
sidebar_label: 멱등성
---

# 멱등성

## 멱등성이란?

멱등성은 같은 요청을 여러 번 실행해도 결과가 한 번 실행한 것과 같도록 만드는 성질입니다. 유통 시스템에서는 네트워크 재시도, 외부몰 중복 전송, PDA 재전송 때문에 같은 요청이 여러 번 들어오는 일이 흔합니다.

| 구분 | 멱등성 | 중복 체크 | 동시성 제어 |
| --- | --- | --- | --- |
| 막는 것 | 같은 요청의 반복 실행 | 같은 데이터의 이중 등록 | 서로 다른 요청의 동시 수정 |
| 판단 기준 | 멱등키 + 요청 본문 | 자연 키(문서번호 등) | 버전, 락 |
| 두 번째 요청 결과 | 첫 번째와 같은 응답 | 오류 또는 무시 | 대기 또는 충돌 오류 |

중복 체크만 있으면 재시도한 클라이언트가 "이미 존재합니다" 오류를 받고 실패로 오인합니다. 멱등성은 두 번째 요청에도 첫 번째와 같은 성공 응답을 돌려준다는 점이 다릅니다.

## 유통 시스템에서 멱등성이 중요한 이유

중복 처리는 금전과 재고 사고로 바로 이어집니다. 주문이 두 번 생성되거나, 재고가 두 번 차감되거나, 송장이 두 번 생성되면 운영자가 수동으로 복구하기 어렵습니다. 응답 타임아웃은 "실패"가 아니라 "결과를 모름"이므로 재시도를 안전하게 만드는 것이 해법입니다.

## 주문 중복 수신

외부몰 주문 수집 배치는 같은 주문을 다시 가져올 수 있습니다. `mall_id + external_order_no`에 unique key를 두고 이미 처리된 주문이면 기존 주문 id를 반환합니다.

## 출고 요청 중복 수신

ERP가 WMS 응답을 받지 못하면 같은 출고 요청을 다시 보낼 수 있습니다. WMS는 `source_system + external_request_no`로 중복을 판단해야 합니다.

## 재고 차감 중복 처리

출고확정 API가 timeout 후 재시도되면 재고 차감이 두 번 일어날 수 있습니다. 확정 문서 id 또는 idempotency key로 이미 생성된 수불을 확인합니다. DB에서는 [재고 수불부](../inventory/stock-ledger.md)의 `ux_ledger_dedup` 유니크 키(`source_type, source_id, movement_type, stock_status, location_id, lot_no`)가 애플리케이션 검사를 통과한 동시 요청까지 막습니다. 여기서 `source_id`는 문서 헤더가 아니라 **라인 ID**이고, 한 라인을 여러 로케이션·로트에서 피킹할 수 있으므로 위치·로트까지 키에 포함됩니다.

## 택배사 송장 중복 생성

송장 생성 API는 특히 위험합니다. 같은 패키지 id로 이미 송장이 있으면 새 송장을 만들지 않고 기존 송장 번호를 반환해야 합니다. 택배사 쪽에서도 송장이 두 개 생기면 집화 기사가 두 박스를 찾게 되므로, 택배사가 멱등키를 지원하지 않으면 호출 전 내부 `waybills.request_key` 유니크로 먼저 막습니다([택배사 연동](./courier.md)).

## 외부몰 주문 연동

외부몰은 주문, 취소, 배송 상태를 여러 번 보내거나 순서가 뒤바뀌어 보낼 수 있습니다. 이벤트 id와 주문 상태 전이를 함께 검증합니다. 같은 이벤트 id는 무시하고, 다른 이벤트라도 현재 상태에서 허용되지 않는 전이(예: `DELIVERED` 이후 `PAID`)는 이력만 남깁니다.

## idempotency key

idempotency key는 클라이언트 또는 송신 시스템이 같은 요청을 식별하기 위해 보내는 키입니다.

```http
POST /api/outbound-shipments/OB-001/confirm
Idempotency-Key: confirm-OB-001
```

서버는 이 키와 요청 본문 해시, 처리 결과를 저장합니다. 같은 키가 다시 오면 이전 결과를 반환합니다.

### 멱등키 설계 원칙

| 원칙 | 좋은 예 | 나쁜 예 |
| --- | --- | --- |
| 업무 행위를 식별 | `OUTBOUND_CONFIRM:OUT-1001` | 요청마다 새 UUID |
| 재시도 시 같은 값 | 메시지 적재 시 생성해 저장 | 전송 시점에 생성 |
| 행위 유형 포함 | `REFUND:PAY-77:2` | `PAY-77`(승인·취소 구분 불가) |
| 차수 포함 | 부분취소 차수, 회수 차수 | 금액만으로 구분 |

가장 흔한 실수는 재시도 코드가 호출할 때마다 UUID를 새로 만드는 것입니다. 그러면 키가 매번 달라져 멱등성이 없는 것과 같습니다. 키는 아웃박스 메시지를 적재할 때 한 번 만들어 `interface_messages.idempotency_key`에 저장하고, 재전송은 저장된 값을 그대로 씁니다.

같은 문서에 같은 행위가 정당하게 여러 번 일어날 수 있다면 차수를 키에 넣습니다. 결제 10,000원에 3,000원, 2,000원 부분취소가 두 번 일어나면 키는 `PARTIAL_CANCEL:PAY-77:1`, `PARTIAL_CANCEL:PAY-77:2`입니다. 차수 없이 금액으로 구분하면 같은 금액의 두 번째 부분취소가 중복으로 버려집니다.

## 처리 흐름

멱등키 처리는 키를 언제 커밋하느냐에 따라 두 방식으로 나뉘고, 같은 키의 동시 요청이 어떻게 보이는지도 달라집니다.

| 구분 | A. 키와 업무를 한 트랜잭션 | B. 키를 먼저 별도 트랜잭션으로 커밋 |
| --- | --- | --- |
| 적용 | DB 안에서 끝나는 처리 | 외부 API 호출(PG, 택배사)이 끼는 처리 |
| `IN_PROGRESS` 가시성 | 커밋 전이라 다른 요청에 보이지 않음 | 커밋되어 다른 요청이 조회 가능 |
| 동시 두 번째 요청 | 같은 키 INSERT가 유니크 인덱스 잠금에서 대기 | 유니크 위반 후 조회해 즉시 409 |
| 첫 요청 롤백 시 | 키도 함께 사라져 재처리 가능 | 키가 남으므로 정리 절차 필요 |

### A. 같은 트랜잭션

```mermaid
sequenceDiagram
  participant C as 호출 측
  participant S as 서버
  participant K as idempotency_keys
  C->>S: 요청 + Idempotency-Key
  S->>K: INSERT(key, request_hash, IN_PROGRESS)
  alt 신규 키
    S->>S: 업무 처리(같은 트랜잭션)
    S->>K: 응답 코드·본문 저장, COMPLETED 후 커밋
    S-->>C: 201 결과
  else 기존 키, COMPLETED, 해시 같음
    S-->>C: 저장된 응답 그대로 반환
  else 기존 키, 해시 다름
    S-->>C: 409 IDEMPOTENCY_KEY_REUSED
  end
```

가장 단순한 방식입니다. 업무 처리가 롤백되면 키도 사라지므로 재시도가 정상적으로 다시 처리됩니다. 주의할 점은 첫 요청이 커밋하기 전까지 `IN_PROGRESS` 행이 다른 트랜잭션에 보이지 않는다는 것입니다. 같은 키의 두 번째 요청은 INSERT 시 유니크 인덱스 잠금에서 첫 트랜잭션이 끝날 때까지 **대기**합니다. 첫 요청이 커밋되면 유니크 위반이 나므로 저장된 결과를 조회해 그대로 반환하고, 롤백되면 두 번째 요청의 INSERT가 성공해 처음부터 처리합니다. 따라서 이 방식에서는 `REQUEST_IN_PROGRESS`를 즉시 돌려줄 수 없고, 대기가 길어지지 않도록 트랜잭션을 짧게 유지하고 `lock_timeout`(PostgreSQL 기준)을 둡니다.

### B. 키 선커밋

외부 API 호출이 끼어 있어 한 트랜잭션으로 묶을 수 없다면 키를 먼저 `IN_PROGRESS`로 커밋하고, 외부 호출 결과를 받은 뒤 `COMPLETED`로 갱신합니다. 이때만 다른 요청이 `IN_PROGRESS` 행을 볼 수 있으므로, 같은 키 재요청에 즉시 409 `REQUEST_IN_PROGRESS`(잠시 후 재시도)를 돌려줄 수 있습니다. 대신 서버가 중간에 죽으면 키가 `IN_PROGRESS`로 남습니다. 오래 머문 키는 외부 조회 API로 실제 결과를 확인한 뒤 `COMPLETED`로 보정하거나 지워서 재처리를 허용합니다.

## DB 설계

```sql
CREATE TABLE idempotency_keys (
  id               BIGINT PRIMARY KEY,
  client_id        VARCHAR(50)   NOT NULL,   -- 호출 시스템 또는 API 클라이언트
  idem_key         VARCHAR(100)  NOT NULL,
  request_path     VARCHAR(200)  NOT NULL,   -- POST /api/outbound-shipments/{no}/confirm
  request_hash     CHAR(64)      NOT NULL,   -- 정규화한 요청 본문의 SHA-256
  status           VARCHAR(20)   NOT NULL,   -- IN_PROGRESS, COMPLETED, FAILED
  response_code    INT           NULL,
  response_body    JSON          NULL,       -- 재요청 시 그대로 반환
  resource_type    VARCHAR(30)   NULL,       -- OUTBOUND, REFUND ...
  resource_id      BIGINT        NULL,       -- 생성·변경된 업무 데이터
  created_at       TIMESTAMP     NOT NULL,
  completed_at     TIMESTAMP     NULL,
  expires_at       TIMESTAMP     NOT NULL,   -- 보관 기한
  UNIQUE (client_id, idem_key)
);
CREATE INDEX idx_idem_expire ON idempotency_keys (expires_at);
```

- `client_id`를 키에 넣어 서로 다른 송신 시스템이 같은 문자열을 써도 충돌하지 않게 합니다.
- `request_hash`는 필드 순서, 공백 차이로 달라지지 않도록 정규화(키 정렬) 후 계산합니다.
- `resource_id`만 저장하고 재조회해 돌려주면 그 사이 상태 변경으로 첫 응답과 달라질 수 있으므로, 호출 측이 응답으로 분기하는 API는 본문을 저장합니다.

## unique key

DB unique key는 멱등성의 마지막 방어선입니다.

| 업무 | unique key 예시 |
| --- | --- |
| 외부몰 주문 | `mall_id`, `external_order_no` |
| 출고 요청 | `source_system`, `external_request_no` |
| PDA 스캔 | `device_id`, `scan_event_id` |
| 송장 | `package_id`, `courier_code` |
| 재고 수불 | `source_type`, `source_id`(라인 ID), `movement_type`, `stock_status`, `location_id`, `lot_no` ([재고 수불부](../inventory/stock-ledger.md)의 `ux_ledger_dedup`) |
| PG 부분취소 | `pg_code`, `tid`, `cancel_seq` |

## 처리 로그

멱등 요청 로그에는 요청 키, 상태, 응답 코드, 응답 본문, 오류 메시지, 처리 시각을 저장합니다. 장애 시 운영자가 "이미 성공한 요청인지, 실패해서 재처리해야 하는지" 판단할 수 있어야 합니다.

## 재처리 설계

재처리는 같은 요청을 다시 보내는 방식이 많습니다. 따라서 재처리 대상 API는 반드시 멱등해야 합니다. 성공한 요청은 기존 결과를 반환하고, 실패한 요청은 안전하게 다시 처리해야 합니다. 재시도 간격과 횟수는 [재처리](./retry.md)를 따릅니다.

## 실패/성공 응답 전략

| 상황 | 응답 전략 |
| --- | --- |
| 처음 성공 | 200 또는 201과 생성 결과 반환 |
| 같은 키 재요청 | 이전 성공 응답 반환 |
| 같은 키 다른 본문 | 409 충돌 반환 |
| 처리 중 재요청 | 키 선커밋(B) 방식: 409 `REQUEST_IN_PROGRESS`, 잠시 후 재시도 안내. 같은 트랜잭션(A) 방식: 첫 요청 종료까지 대기 후 저장된 결과 반환 |
| 이전 실패 재요청 | 실패 원인에 따라 재처리 또는 실패 응답 |

검증 오류(400)처럼 몇 번을 다시 보내도 같은 결과인 실패는 키를 `FAILED`로 저장해 같은 응답을 돌려주고, 서버 내부 오류(500)처럼 다시 시도하면 성공할 수 있는 실패는 키를 지워 재처리를 허용합니다.

## 예외 상황

| 예외 | 처리 방향 |
| --- | --- |
| DB 저장 전 timeout | unique key로 최종 상태 조회 |
| 외부 API 성공 후 내부 저장 실패 | 외부 조회 API로 보정 |
| 요청 본문 변경 | 같은 key로 다른 요청이면 차단 |
| 오래된 key 재사용 | 보관 기간 정책 필요(최대 재시도 기간보다 길게, 보통 7~30일) |
| 동시에 같은 키 2건 도착 | A 방식은 두 번째 INSERT가 유니크 잠금에서 대기 후 결과 반환, B 방식은 유니크 위반 측이 `REQUEST_IN_PROGRESS` 응답 |

## 개발 체크리스트

- [ ] 멱등키가 업무 행위와 차수를 식별하고, 재시도 시 같은 값을 쓰는가
- [ ] 키 저장과 업무 처리가 같은 트랜잭션이거나, 분리 시 `IN_PROGRESS` 복구 절차가 있는가
- [ ] 같은 키 다른 본문을 409로 거부하는가
- [ ] 업무 테이블에도 자연 키 유니크 제약이 있는가
- [ ] 키 보관 기한이 최대 재시도 기간보다 긴가

## 관련 문서

- [인터페이스 테이블](./interface-table.md)
- [재처리](./retry.md)
- [동시성](../dev-notes/concurrency.md)
- [배송 프로세스](../delivery-return/delivery-process.md)
- [API 설계](../dev-notes/api-design.md)
