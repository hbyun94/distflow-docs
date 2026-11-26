---
title: 부분 취소
description: 주문 라인 단위 취소, 금액 재계산, 재고 예약 해제, 출고 일부 취소 설계 기준
sidebar_label: 부분 취소
---

# 부분 취소

부분 취소는 주문 전체가 아니라 특정 상품이나 일부 수량만 취소하는 처리입니다. 전체 취소보다 구현 난이도가 높은 이유는 주문 헤더, 주문 라인, 결제 금액, 배송비, 쿠폰, 재고 예약, 출고 요청이 모두 **부분적으로** 바뀌기 때문입니다. 남은 주문이 여전히 유효한 상태를 계산해 내야 합니다.

## 전체 취소와 부분 취소의 차이

| 구분 | 전체 취소 | 부분 취소 |
| --- | --- | --- |
| 대상 | 주문 전체 | 주문 라인 또는 수량 일부 |
| 주문 헤더 상태 | `CANCELED` | `PARTIALLY_CANCELED` 가능 |
| 주문 라인 상태 | 전체 취소 | 라인별 상태 필요 |
| 금액 처리 | 전액 취소 | 상품/할인/배송비 재계산 |
| 출고 처리 | 출고 전체 취소 | 일부 라인만 취소 또는 수량 조정 |
| PG 처리 | 전체 취소 | 부분 취소 API, 잔액 검증 |

<div className="tip-box">
  <strong>실무 팁</strong>
  <p>부분 취소를 지원하려면 주문 헤더 상태만으로는 부족합니다. 주문 상세 라인별 상태와 수량 컬럼을 반드시 분리해야 합니다.</p>
</div>

## 라인 단위 취소와 수량 단위 취소

| 방식 | 예시 | 구현 포인트 |
| --- | --- | --- |
| 라인 단위 | 3개 상품 중 B 상품 라인 전체 취소 | 라인 상태 `CANCELED`, 라인 금액 전액 환불 |
| 수량 단위 | A 상품 2개 중 1개 취소 | `canceled_qty` 누적, 라인 상태 `PARTIALLY_CANCELED` |

수량 단위 취소는 같은 라인에 여러 번 들어올 수 있으므로 취소 요청을 별도 테이블에 쌓고, 라인의 `canceled_qty`는 그 합계로 관리합니다. 항상 `canceled_qty + shipped_qty <= ordered_qty`를 만족해야 합니다.

## 실제 업무 흐름

```mermaid
flowchart TD
  A["부분 취소 요청"] --> B["취소 대상 라인/수량 확인"]
  B --> C["주문 라인 상태 확인"]
  C --> D["출고 요청/피킹 여부 확인"]
  D --> E{일부 취소 가능?}
  E -->|예| F["취소 수량 반영"]
  F --> G["재고 예약 일부 해제"]
  G --> H["금액/할인/배송비 재계산"]
  H --> I["결제 부분 취소"]
  I --> J["주문 헤더 상태 갱신"]
  E -->|아니오| K["반품 또는 운영자 처리 전환"]
```

## 주문 header/detail 구조

| 테이블 | 주요 컬럼 |
| --- | --- |
| `orders` | `order_status`, `total_pay_amount`, `canceled_amount` |
| `order_lines` | `ordered_qty`, `canceled_qty`, `shipped_qty`, `line_status` |
| `order_line_amounts` | `product_amount`, `discount_amount`, `refund_amount` |
| `stock_reservations` | `reserved_qty`, `released_qty` |

상품 3개 중 1개만 취소하면 헤더는 `PARTIALLY_CANCELED`, 해당 라인은 `CANCELED`가 되고 남은 라인은 출고가 계속 진행됩니다.

## 금액 재계산과 안분 예시

주문 단위 쿠폰과 배송비가 있으면 단순히 상품 금액만 빼면 안 됩니다. 주문 시점에 주문 할인을 라인별로 **안분**해 저장해 두어야 부분 취소 금액을 일관되게 계산할 수 있습니다.

**원 주문**: 주문 쿠폰 10% 할인, 50,000원 이상 무료배송(미만 시 배송비 3,000원)

| 라인 | 상품 | 단가 | 수량 | 상품금액 | 쿠폰 안분 | 결제 금액 |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | A | 20,000 | 2 | 40,000 | 4,000 | 36,000 |
| 2 | B | 15,000 | 1 | 15,000 | 1,500 | 13,500 |
| 3 | C | 10,000 | 1 | 10,000 | 1,000 | 9,000 |
| 합계 | | | | 65,000 | 6,500 | 58,500 |

**취소 1차**: B 1개 취소. 남은 상품금액 50,000원으로 무료배송 유지.

```text
환불액 = B 상품금액 15,000 − B 쿠폰 안분 1,500 = 13,500
남은 결제액 = 58,500 − 13,500 = 45,000
```

**취소 2차**: 이어서 A 1개 취소. 남은 상품금액 30,000원으로 무료배송 조건이 깨집니다.

```text
A 1개 환불액     = 20,000 − (4,000 × 1/2) = 18,000
배송비 재부과    = 3,000
2차 환불액       = 18,000 − 3,000 = 15,000
남은 결제액      = 45,000 − 15,000 = 30,000
검증: A 1개 18,000 + C 9,000 + 배송비 3,000 = 30,000
```

| 정책 포인트 | 선택지 |
| --- | --- |
| 안분 기준 | 상품금액 비율(일반적), 수량 비율 |
| 끝전 처리 | 마지막 라인이 차액 흡수, 원 단위 버림 |
| 쿠폰 최소 주문 조건 붕괴 | 쿠폰 전체 회수 후 재계산, 또는 최초 적용 유지 |
| 배송비 재부과 | 환불액에서 차감, 고객 부담 불가 시 판매자 부담 기록 |

쿠폰 회수 여부는 정책이지만, 어느 쪽이든 취소 시점의 계산 결과를 `order_cancel_requests`에 스냅샷으로 남겨야 CS 문의에 답할 수 있습니다.

## 이미 피킹된 수량 처리

출고 요청 후 부분 취소가 들어오면 WMS 상태를 확인해야 합니다.

```mermaid
stateDiagram-v2
  [*] --> ORDER_CONFIRMED
  ORDER_CONFIRMED --> PARTIALLY_CANCELED: 출고 요청 전 취소
  ORDER_CONFIRMED --> OUTBOUND_REQUESTED
  OUTBOUND_REQUESTED --> WMS_CANCEL_REQUESTED
  WMS_CANCEL_REQUESTED --> PARTIALLY_CANCELED: 일부 출고 취소 성공
  WMS_CANCEL_REQUESTED --> RETURN_REQUIRED: 이미 출고 확정
```

| WMS 출고 상태 | 처리 | 재고 영향 |
| --- | --- | --- |
| `REQUESTED`, `ALLOCATED` | 출고 라인 수량 감소, 할당 해제 | 예약 해제, 가용재고 즉시 복원 |
| `PICKING`, `PICKED` | 피킹 수량 중 취소분 회수 작업 생성 | 회수·재적치 완료 시점에 가용 복원 |
| `INSPECTING`, `PACKED` | 박스 해체, 재검수 후 남은 수량 재포장 | 해체 완료 시 회수 작업으로 이동 |
| `CONFIRMED` | 취소 불가, 반품 흐름 전환 | 반품 입고 시 복원 |

피킹된 수량은 이미 원 로케이션에 없으므로, 취소했다고 바로 가용재고로 돌리면 존재하지 않는 재고를 다른 주문이 할당받습니다. 회수 작업이 끝나 로케이션에 다시 적치된 시점에 예약을 해제해야 합니다. WMS 응답이 비동기라면 OMS는 해당 라인을 `CANCEL_REQUESTED`로 두고, WMS 결과 이벤트를 받아 확정합니다.

## PG 부분취소 연결

| 확인 항목 | 내용 |
| --- | --- |
| 부분취소 지원 여부 | 결제 수단별로 다름. 미지원 수단은 전체 취소 후 재승인 또는 계좌 환불 |
| 취소 가능 잔액 | 요청 금액이 PG 잔여 승인 금액 이하인지 사전 검증 |
| 복합 결제 순서 | 포인트·적립금과 카드 중 무엇을 먼저 돌려줄지 정책화 |
| 멱등성 | 취소 요청 ID를 PG 요청 키로 사용, 타임아웃 시 조회 후 재시도 |
| 실패 시 | 주문 수량은 취소됐는데 환불 실패 → `REFUND_FAILED`로 분리해 재처리 |

PG 호출은 DB 트랜잭션 밖에서 수행합니다. 주문 라인 취소 반영과 환불 요청 생성을 한 트랜잭션으로 커밋하고, 환불 요청을 별도 워커가 PG로 보내는 구조가 안전합니다. 상세는 [PG 연동](../integration/payment-gateway.md)을 참고합니다.

## DB 설계

```sql
CREATE TABLE order_cancel_requests (
  id                 BIGINT PRIMARY KEY,
  order_id           BIGINT        NOT NULL,
  cancel_type        VARCHAR(20)   NOT NULL,          -- FULL / PARTIAL
  reason_code        VARCHAR(30)   NOT NULL,          -- CUSTOMER_REQUEST / OUT_OF_STOCK ...
  status             VARCHAR(20)   NOT NULL,          -- REQUESTED / WMS_PENDING / COMPLETED / REJECTED / REFUND_FAILED
  refund_amount      DECIMAL(18,0) NOT NULL,          -- 최종 환불액
  shipping_fee_delta DECIMAL(18,0) NOT NULL DEFAULT 0,-- 배송비 재부과(+) 또는 환불(-)
  calc_snapshot      JSON          NOT NULL,          -- 안분·쿠폰 재계산 근거
  idempotency_key    VARCHAR(100)  NOT NULL,
  requested_at       TIMESTAMP     NOT NULL,
  UNIQUE (idempotency_key),
  INDEX idx_ocr_order (order_id)
);

CREATE TABLE order_cancel_lines (
  id                 BIGINT PRIMARY KEY,
  cancel_request_id  BIGINT        NOT NULL,
  order_line_id      BIGINT        NOT NULL,
  cancel_qty         DECIMAL(18,3) NOT NULL,
  product_amount     DECIMAL(18,0) NOT NULL,
  discount_amount    DECIMAL(18,0) NOT NULL,          -- 안분된 할인 회수분
  refund_amount      DECIMAL(18,0) NOT NULL,
  UNIQUE (cancel_request_id, order_line_id)
);
```

## API 예시

```http
POST /api/orders/ORD-1001/partial-cancel
Content-Type: application/json

{
  "reasonCode": "CUSTOMER_REQUEST",
  "lines": [
    {"orderLineId": 10, "cancelQty": 1}
  ],
  "idempotencyKey": "mall-ord-1001-cancel-1"
}
```

주요 에러 코드는 `CANCEL_QTY_EXCEEDED`(취소 가능 수량 초과), `ALREADY_SHIPPED`(반품 전환 필요), `WMS_CANCEL_PENDING`(회수 대기, 결과 비동기 통보)입니다.

## 실무에서 어려운 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 묶음 할인 상품 일부 취소 | 2+1 같은 수량 조건 붕괴 | 혜택 재계산 후 차액 차감, 또는 묶음 단위 취소만 허용 |
| 외부몰 부분 취소 미지원 | 채널 API 제약 | 전체 취소 후 재주문, 원 주문과 연결 키 보존 |
| 일부 출고 후 나머지 취소 | 분할 출고 진행 중 | 출고된 수량은 매출, 남은 수량만 취소 |
| 동시 취소 요청 | 고객·CS 중복 요청 | 라인 행 잠금 또는 `version`으로 수량 초과 방지 |

## 개발 체크리스트

- [ ] 주문 할인을 라인별로 안분해 저장하는가
- [ ] 배송비·쿠폰 조건 붕괴를 재계산하는가
- [ ] 피킹된 수량은 회수 완료 후에 예약을 해제하는가
- [ ] PG 호출이 트랜잭션 밖에서 멱등하게 수행되는가
- [ ] 환불 실패를 별도 상태로 재처리하는가
- [ ] 계산 근거 스냅샷을 남기는가

## 관련 문서

- [주문 취소](./order-cancel.md)
- [주문 상태](./order-status.md)
- [부분 배송](../delivery-return/partial-delivery.md)
- [재고 차감 타이밍](../dev-notes/inventory-deduction-timing.md)
- [상태 설계](../dev-notes/status-design.md)
- [PG 연동](../integration/payment-gateway.md)
