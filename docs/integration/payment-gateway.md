---
title: PG 연동
description: 결제 승인, 취소, 환불, 대사를 처리하는 결제대행 연동
sidebar_label: PG 연동
---

# PG 연동

PG 연동은 결제 승인, 결제 취소, 부분 환불, 거래 대사를 결제대행사와 주고받는 기능입니다. 주문 결제와 실제 입금, 환불은 외부 PG 시스템을 기준으로 확정됩니다. 내부 기록이 "성공"이어도 PG에 승인이 없으면 돈은 없고, 내부가 "실패"여도 PG에 승인이 남아 있으면 고객 카드에서는 돈이 빠져나갑니다.

| 구분 | 연동 시점 | 방식 | 이 문서 범위 |
| --- | --- | --- | --- |
| 승인 | 주문 결제 | 동기 API | 포함 |
| 취소·부분취소 | 주문 취소, 반품 환불 | 동기 API | 포함 |
| 웹훅 | 가상계좌 입금, 비동기 승인 결과 | PG → 내부 | 포함 |
| 망취소 | 승인 결과 불명 | 동기 API | 포함 |
| 거래·정산 파일 대사 | D+1, T+n | 파일 | [결제 대사](../settlement-closing/payment-reconciliation.md) |

## 승인 흐름

일반적인 카드 결제는 브라우저 인증과 서버 승인 두 단계로 나뉩니다. 브라우저에서 받은 인증 결과만으로 결제 완료 처리하면 안 됩니다. 금액 위변조를 막으려면 서버가 PG에 승인 API를 직접 호출해야 합니다.

```mermaid
sequenceDiagram
  participant B as 고객 브라우저
  participant O as OMS
  participant P as PG사
  O->>O: payments 생성(READY, 금액 고정)
  B->>P: 결제창 인증
  P-->>B: 인증 토큰
  B->>O: 인증 토큰 전달
  O->>O: 주문 금액과 요청 금액 비교
  O->>P: 승인 API(토큰, 주문번호, 금액)
  P-->>O: 승인 결과, TID
  O->>O: payments APPROVED, 주문 PAID
```

- 승인 요청 금액은 브라우저가 보낸 값이 아니라 `payments`에 고정해 둔 금액을 씁니다.
- PG에 넘기는 주문번호는 결제 시도마다 고유해야 합니다. 같은 주문의 재결제를 같은 번호로 보내면 PG가 중복 주문으로 거절하거나, 반대로 이전 시도의 승인이 연결됩니다. `order_no` + 시도 차수로 만듭니다.
- 승인 성공 후 내부 저장(주문 상태 변경) 트랜잭션이 실패하면 즉시 망취소합니다.

## 결제 상태

```mermaid
stateDiagram-v2
  state "승인 요청" as READY
  state "승인" as APPROVED
  state "부분취소" as PARTIAL_CANCELED
  state "전체취소" as CANCELED
  state "실패" as FAILED
  state "결과 불명" as UNKNOWN
  [*] --> READY
  READY --> APPROVED: 승인 성공
  READY --> FAILED: 승인 거절
  READY --> UNKNOWN: 응답 타임아웃
  UNKNOWN --> APPROVED: 조회 결과 승인
  UNKNOWN --> FAILED: 조회 결과 없음 또는 망취소 완료
  APPROVED --> PARTIAL_CANCELED: 부분취소
  PARTIAL_CANCELED --> PARTIAL_CANCELED: 추가 부분취소
  APPROVED --> CANCELED: 전체취소
  PARTIAL_CANCELED --> CANCELED: 잔액 전부 취소
```

`UNKNOWN`은 반드시 별도 상태로 둡니다. 타임아웃을 `FAILED`로 처리하면 고객은 재결제를 시도하고, PG에는 첫 번째 승인이 살아 있어 이중 결제가 됩니다.

## 망취소

망취소는 승인 결과를 확정할 수 없을 때 PG에 "그 거래가 승인됐다면 취소해 달라"고 요청하는 것입니다.

| 상황 | 처리 |
| --- | --- |
| 승인 API 응답 타임아웃 | 거래 조회 API로 주문번호 조회 → 승인 있으면 망취소 또는 승인 반영 |
| 승인 성공 후 내부 DB 저장 실패 | 즉시 망취소, 실패 시 `UNKNOWN`으로 남기고 재시도 |
| 승인 성공 후 재고 예약 실패 | 정책에 따라 망취소 또는 백오더 |

- 망취소 가능 시간은 PG마다 다릅니다(대개 승인 후 수십 초~수 분). 이 시간을 넘기면 일반 취소 API로 처리합니다.
- 망취소 요청도 타임아웃될 수 있으므로 내부 멱등키(`NET_CANCEL:{pg_order_no}`)로 시도를 하나로 묶고, 재시도 전에 거래 조회 API로 이미 취소됐는지 확인합니다.
- `UNKNOWN` 상태가 일정 시간 이상 남은 건은 배치가 거래 조회 API로 확정합니다. 그래도 남으면 D+1 [결제 대사](../settlement-closing/payment-reconciliation.md)에서 승인·취소 쌍으로 검출됩니다.

## 취소와 부분취소

취소는 원 TID를 기준으로 요청합니다. 부분취소는 여러 번 일어날 수 있으므로 차수를 관리하고, 누적 취소액이 승인액을 넘지 않는지 PG 호출 전에 내부에서 검증합니다.

```text
승인 50,000 (TID T20260616001)
  1차 부분취소 12,000 → 잔액 38,000  cancel_seq 1
  2차 부분취소  8,000 → 잔액 30,000  cancel_seq 2
  3차 요청     35,000 → 잔액 초과로 PG 호출 전 거부
  3차 전체취소 30,000 → 잔액 0, 상태 CANCELED  cancel_seq 3
```

- 같은 결제에 대한 취소 요청은 `payments` 행을 `SELECT ... FOR UPDATE`로 잠근 뒤 잔액을 계산합니다. 반품 환불과 운영자 수기 환불이 동시에 들어오면 둘 다 잔액 검증을 통과해 초과 환불이 납니다.
- 멱등키는 `PARTIAL_CANCEL:{payment_id}:{cancel_seq}`입니다. 금액으로 구분하면 같은 금액의 두 번째 부분취소가 중복으로 무시됩니다.
- 같은 멱등키로 재요청하면 기존 결과를 돌려주는 기능은 일부 PG만 지원합니다. 지원하지 않는 PG는 응답을 못 받은 취소를 그대로 다시 보내면 이중 취소나 오류가 날 수 있으므로, 재시도 전에 거래·취소 조회 API로 반영 여부를 먼저 확인하는 것이 기본입니다.
- 복합 결제(카드 + 포인트)는 취소 순서를 정합니다. 보통 포인트·쿠폰 같은 내부 수단을 먼저 환원하고 PG 결제를 나중에 취소하거나, 반대로 PG 우선 정책을 씁니다. 어느 쪽이든 고정해야 대사가 됩니다.
- 부분취소를 지원하지 않는 결제수단(일부 간편결제, 가상계좌 입금 후)은 전체취소 후 재승인하거나 계좌 환불로 처리합니다.

### 카드 승인취소와 매입취소

카드 결제 취소는 PG가 카드사에 매입(청구) 요청을 보내기 전인지 후인지에 따라 성격이 다릅니다. 내부 API는 같은 취소 요청이어도 대사와 고객 안내가 달라지므로 구분해 기록합니다. 매입 시점과 반영 기간은 카드사·PG 계약에 따라 다르므로 확인이 필요합니다.

| 구분 | 승인취소(매입 전) | 매입취소(매입 후) |
| --- | --- | --- |
| 시점 | 대개 승인 당일, 매입 요청 전 | 매입 요청 이후(보통 승인 다음 영업일부터) |
| 고객 카드 반영 | 승인 내역이 취소되어 청구되지 않음, 한도는 대개 즉시~수일 내 복원 | 카드사 처리 후 취소 반영(보통 수 영업일), 결제일이 지났으면 다음 청구에서 차감 또는 환급 |
| 정산 파일에서의 모습 | 승인과 취소가 매입되지 않아 정산 대상에서 빠짐(또는 같은 날 승인·취소 쌍으로 상계) | 원 거래는 정산되고, 취소가 이후 정산일에 음(−)의 금액 라인으로 차감 |
| 수수료 | 수수료 미발생이 일반적 | 원 거래 수수료가 발생한 뒤 환급 여부는 계약에 따름 |

## 웹훅 검증

가상계좌 입금 통지, 비동기 결제 결과는 PG가 웹훅으로 보냅니다. 웹훅 엔드포인트는 외부에 열려 있으므로 받은 내용을 그대로 믿으면 안 됩니다.

1. **발신 검증**: PG가 서명을 제공하면 공유 비밀키로 서명을 검증합니다. 파싱·재직렬화한 JSON이 아니라 수신한 원문 바이트 기준으로 계산하고, 서명에 포함된 타임스탬프가 허용 범위(예: 5분)를 벗어나면 재전송 공격으로 보고 거부합니다. 서명을 제공하지 않는 PG는 PG가 공지한 발신 IP 허용목록으로 제한하고, 4단계의 조회 API 재확인을 반드시 거칩니다. 검증 실패는 401로 거부하고 기록합니다.
2. **원본 저장**: 검증 후 즉시 원문을 `pg_webhook_events`에 저장하고 200을 응답합니다. 업무 처리는 비동기로 합니다. 처리까지 기다리면 PG 타임아웃으로 재전송이 쌓입니다.
3. **중복 제거**: PG 이벤트 id 유니크로 같은 웹훅의 재전송을 무시합니다.
4. **금액·상태 재조회**: 웹훅 본문의 금액을 그대로 쓰지 않고, TID로 PG 조회 API를 호출해 최종 상태와 금액을 확인한 뒤 반영합니다.
5. **순서 역전 대비**: 취소 웹훅이 승인 웹훅보다 먼저 올 수 있습니다. 현재 상태 기준 허용 전이만 반영하고 나머지는 이력으로 남깁니다.

## DB 설계

```sql
CREATE TABLE payments (
  id                 BIGINT PRIMARY KEY,
  order_id           BIGINT        NOT NULL,
  pg_code            VARCHAR(20)   NOT NULL,
  pg_order_no        VARCHAR(64)   NOT NULL,   -- PG에 넘긴 주문번호(시도별 고유)
  tid                VARCHAR(64)   NULL,       -- 승인 후 채워짐
  method             VARCHAR(20)   NOT NULL,   -- CARD, VBANK, EASY_PAY
  approved_amount    DECIMAL(18,0) NOT NULL,
  canceled_amount    DECIMAL(18,0) NOT NULL DEFAULT 0,
  status             VARCHAR(20)   NOT NULL,   -- READY, APPROVED, PARTIAL_CANCELED, CANCELED, FAILED, UNKNOWN
  approved_at        TIMESTAMP     NULL,
  version            INT           NOT NULL DEFAULT 0,
  UNIQUE (pg_code, pg_order_no),
  UNIQUE (pg_code, tid)
);

CREATE TABLE payment_cancels (
  id                 BIGINT PRIMARY KEY,
  payment_id         BIGINT        NOT NULL,
  cancel_seq         INT           NOT NULL,   -- 부분취소 차수
  cancel_amount      DECIMAL(18,0) NOT NULL,
  cancel_type        VARCHAR(20)   NOT NULL,   -- FULL, PARTIAL, NET_CANCEL
  reason_code        VARCHAR(30)   NOT NULL,   -- CUSTOMER_CANCEL, RETURN, SHORTAGE
  source_type        VARCHAR(30)   NULL,       -- ORDER_CANCEL, RETURN_ORDER
  source_id          BIGINT        NULL,
  idempotency_key    VARCHAR(100)  NOT NULL,
  status             VARCHAR(20)   NOT NULL,   -- REQUESTED, DONE, FAILED, UNKNOWN
  pg_cancel_tid      VARCHAR(64)   NULL,
  canceled_at        TIMESTAMP     NULL,
  UNIQUE (payment_id, cancel_seq),
  UNIQUE (idempotency_key)
);
```

`canceled_amount`는 `payment_cancels` 중 `DONE` 합계와 항상 같아야 합니다. 두 값이 다르면 취소 처리 중 장애가 난 것이므로 대사 전에 내부 검증으로 먼저 잡습니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 이중 결제 | 타임아웃을 실패로 보고 재결제 | `UNKNOWN` 상태, 조회 후 망취소 |
| 초과 환불 | 동시 취소 요청 | 결제 행 잠금 후 잔액 검증 |
| 위조 웹훅 | 엔드포인트 노출 | 서명 검증(미제공 PG는 발신 IP 허용목록) + PG 조회 API 재확인 |
| 웹훅 미수신 | PG 재전송 한도 초과 | 미입금 가상계좌 주기 조회 |
| 취소 성공, 내부 저장 실패 | 응답 후 DB 오류 | 멱등 재요청을 지원하는 PG면 같은 키로 재시도, 미지원 PG는 거래·취소 조회 API로 반영 여부 확인 후 내부 상태 보정 |
| 마감 후 환불 | 전월 매출 반품 | 환불은 발생일 기준 처리, 매출 차감 귀속은 [매출 정산](../settlement-closing/sales-settlement.md) 정책 |

## 개발 체크리스트

- [ ] 승인 금액을 서버에 고정하고 브라우저 값을 쓰지 않는가
- [ ] 타임아웃을 `UNKNOWN`으로 두고 조회·망취소로 확정하는가
- [ ] 부분취소 차수 기반 멱등키와 잔액 검증이 있는가
- [ ] 웹훅 서명 검증(원문 바이트·타임스탬프) 또는 IP 허용목록, 이벤트 id 중복 제거, PG 재조회를 하는가
- [ ] 멱등 재요청 미지원 PG는 재시도 전에 조회 API로 반영 여부를 확인하는가
- [ ] `canceled_amount`와 취소 내역 합계를 검증하는가

## 관련 문서

- [결제 대사](../settlement-closing/payment-reconciliation.md)
- [멱등성](./idempotency.md)
- [재처리](./retry.md)
- [주문 취소](../order-sales/order-cancel.md)
- [환불 프로세스](../delivery-return/refund-process.md)
- [부분 취소](../order-sales/partial-cancel.md)
