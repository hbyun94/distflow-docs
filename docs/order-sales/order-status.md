---
title: 주문 상태
description: 주문 상태와 결제, 출고, 배송 상태를 분리해 설계하는 방법과 상태 이력 관리 기준을 설명합니다.
sidebar_label: 주문 상태
---

# 주문 상태

주문 상태는 고객의 주문이 현재 어떤 단계에 있는지 표현합니다. 하지만 유통 시스템에서는 주문 상태만으로 모든 업무를 표현할 수 없습니다. 결제, 출고, 배송, 정산은 각각 다른 시스템에서 다른 속도로 진행되기 때문입니다.

<div className="warning-box">
  <strong>주의사항</strong>
  <p>주문 테이블의 status 하나에 결제, 출고, 배송, 정산 상태를 모두 넣으면 운영이 조금만 복잡해져도 상태 조합이 꼬입니다. 상태는 업무 책임 단위로 분리하는 것이 안전합니다.</p>
</div>

## 주문 상태의 목적

주문 상태는 화면 표시용 텍스트가 아니라 다음을 결정하는 기준입니다.

- 고객 취소 가능 여부
- 재고 예약 가능 여부
- WMS 출고 요청 가능 여부
- 배송지 변경 가능 여부
- 반품 또는 환불 흐름 진입 여부
- 정산 후보 생성 가능 여부

## 주문 상태와 다른 상태의 차이

| 구분 | 대표 상태 | 소유 시스템 | 의미 |
| --- | --- | --- | --- |
| 주문 상태 | `PAID`, `RESERVED`, `CANCELED` | OMS | 고객 주문의 업무 단계 |
| 결제 상태 | `AUTHORIZED`, `CAPTURED`, `REFUNDED` | PG/OMS | 돈의 승인/취소 단계 |
| 출고 상태 | `PICKING`, `PACKED`, `CONFIRMED` | WMS | 창고 작업 단계 |
| 배송 상태 | `IN_TRANSIT`, `DELIVERED` | TMS/택배사 | 운송 단계 |
| 정산 상태 | `PENDING`, `CONFIRMED`, `CLOSED` | ERP | 금액 확정 단계 |

## 하나의 상태 컬럼에 몰아넣으면 생기는 문제

예를 들어 `order.status = COMPLETE`라고 저장하면 무엇이 완료됐는지 알기 어렵습니다. 출고가 완료된 것인지, 배송이 완료된 것인지, 매출 정산이 끝난 것인지 구분이 되지 않습니다. 운영자는 "완료인데 왜 환불이 안 되나요?" 같은 질문을 하게 되고, 개발자는 다시 WMS, TMS, ERP 로그를 뒤져야 합니다.

## 상태 전이 가능/불가능 규칙

상태 전이는 서버에서 검증해야 합니다.

| 현재 상태 | 허용 액션 | 다음 상태 |
| --- | --- | --- |
| `RECEIVED` | 결제 대기 전환 | `PAYMENT_WAITING` |
| `PAYMENT_WAITING` | 결제 완료 | `PAID` |
| `PAID` | 재고 예약 | `RESERVED` |
| `RESERVED` | 출고 요청 | `OUTBOUND_REQUESTED` |
| `OUTBOUND_REQUESTED` | WMS 작업 시작 | `OUTBOUND_IN_PROGRESS` |
| `OUTBOUND_IN_PROGRESS` | 출고 완료 | `OUTBOUND_COMPLETED` |
| `OUTBOUND_COMPLETED` | 배송 시작 | `SHIPPING` |
| `SHIPPING` | 배송 완료 | `DELIVERED` |
| `OUTBOUND_IN_PROGRESS` | 일부 라인만 출고 | `PARTIALLY_SHIPPED` |
| `SHIPPING` | 송장 일부만 배송 완료 | `PARTIALLY_DELIVERED` |

부분 출고·부분 배송 상태는 라인별 수량을 집계해 계산합니다. 집계 규칙은 [부분 배송](../delivery-return/partial-delivery.md)을 참고합니다.

## 주문 상태 전이도

```mermaid
stateDiagram-v2
  [*] --> RECEIVED
  RECEIVED --> PAYMENT_WAITING
  PAYMENT_WAITING --> PAID
  PAID --> RESERVED
  RESERVED --> OUTBOUND_REQUESTED
  OUTBOUND_REQUESTED --> OUTBOUND_IN_PROGRESS
  OUTBOUND_IN_PROGRESS --> OUTBOUND_COMPLETED
  OUTBOUND_COMPLETED --> SHIPPING
  SHIPPING --> DELIVERED
  RECEIVED --> CANCELED
  PAID --> CANCEL_REQUESTED
  CANCEL_REQUESTED --> CANCELED
  OUTBOUND_IN_PROGRESS --> PARTIALLY_CANCELED
  OUTBOUND_IN_PROGRESS --> PARTIALLY_SHIPPED
  PARTIALLY_SHIPPED --> SHIPPING
  SHIPPING --> PARTIALLY_DELIVERED
  PARTIALLY_DELIVERED --> DELIVERED
  DELIVERED --> RETURN_REQUESTED
  RETURN_REQUESTED --> RETURN_COMPLETED
```

## 상태 되돌리기가 어려운 케이스

다음 상태 이후에는 단순 되돌리기보다 별도 보정 거래가 필요합니다.

- 출고확정 이후: 재고 수불이 생성되었기 때문
- 송장 생성 이후: 택배사 데이터가 만들어졌기 때문
- 배송완료 이후: 고객 수령 상태가 외부에서 확정되었기 때문
- 정산마감 이후: 금액이 회계/정산 기준으로 잠겼기 때문

## 상태 이력 테이블이 필요한 이유

현재 상태만 있으면 "왜 이 상태가 되었는지"를 알 수 없습니다. 상태 이력은 장애 분석, 고객 응대, 운영 책임 추적에 필요합니다.

| 컬럼 | 설명 |
| --- | --- |
| `entity_type` | `ORDER`, `OUTBOUND`, `DELIVERY` 등 |
| `entity_id` | 대상 ID |
| `from_status` | 이전 상태 |
| `to_status` | 변경 상태 |
| `action` | 상태 변경 액션 |
| `reason_code` | 품절, 고객취소, 시스템처리 등 |
| `memo` | 운영자 메모 |
| `changed_by` | 처리자 |
| `changed_at` | 처리 시각 |

## 상태 전이 검증 로직 예시

```ts
const allowedTransitions = {
  PAID: ['RESERVED', 'CANCEL_REQUESTED'],
  RESERVED: ['OUTBOUND_REQUESTED', 'CANCEL_REQUESTED'],
  OUTBOUND_REQUESTED: ['OUTBOUND_IN_PROGRESS', 'CANCEL_REQUESTED'],
  OUTBOUND_IN_PROGRESS: ['OUTBOUND_COMPLETED', 'PARTIALLY_CANCELED', 'PARTIALLY_SHIPPED'],
  PARTIALLY_SHIPPED: ['SHIPPING'],
  SHIPPING: ['DELIVERED', 'PARTIALLY_DELIVERED'],
  PARTIALLY_DELIVERED: ['DELIVERED'],
  DELIVERED: ['RETURN_REQUESTED'],
} as const;

function assertTransition(current: string, next: string) {
  const allowed = allowedTransitions[current] ?? [];
  if (!allowed.includes(next as never)) {
    throw new Error(`Invalid transition: ${current} -> ${next}`);
  }
}
```

## 개발자가 주의해야 할 점

- 상태 변경 API는 `PATCH status`보다 업무 액션 API로 설계합니다.
- 화면에서 버튼을 숨겨도 서버에서 상태 전이를 다시 검증합니다.
- 취소, 반품, 환불은 주문 상태만 바꾸지 말고 재고와 정산 영향을 함께 봅니다.
- 상태 이력은 운영자에게 보이는 언어로 사유를 남깁니다.
- 외부 연동 실패는 주문 상태와 별도의 연동 상태로 관리합니다.

## 관련 문서

- [주문 프로세스](./order-process.md)
- [상태 설계](../dev-notes/status-design.md)
- [WMS 출고 프로세스](../wms/outbound.md)
- [배송 프로세스](../delivery-return/delivery-process.md)
