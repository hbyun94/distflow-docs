---
title: 상태 설계
description: 주문, 출고, 배송, 반품, 정산 상태를 실무 시스템에서 안전하게 설계하는 기준
sidebar_label: 상태 설계
---

# 상태 설계

상태 설계는 업무 객체가 현재 어떤 단계에 있고, 다음에 어떤 행동을 허용할지 정하는 기준입니다. 유통 시스템에서는 주문, 출고, 피킹, 검수, 배송, 반품, 정산, 외부 연동이 모두 상태를 가집니다. 상태가 모호하면 화면 버튼, API 검증, 재고 반영, 취소 처리, 장애 재처리가 모두 흔들립니다.

<div className="warning-box">
  <strong>주의사항</strong>
  <p>상태값은 화면 표시용 문구가 아니라 업무 규칙입니다. 화면에서 버튼을 숨겼더라도 백엔드 API에서 같은 상태 전이 검증을 반드시 수행해야 합니다.</p>
</div>

## 개념 정의

좋은 상태 설계는 다음 세 가지를 분리합니다.

| 구분 | 설명 | 예시 |
| --- | --- | --- |
| 업무 상태 | 주문이나 출고가 실제 업무상 어디까지 진행됐는지 | 주문 `PAID`, `OUTBOUND_COMPLETED` / 출고 `PICKING`, `CONFIRMED` |
| 작업 상태 | 작업자가 수행하는 단위 작업의 진행 상태 | `ASSIGNED`, `IN_PROGRESS`, `DONE` |
| 연동 상태 | 외부 시스템에 데이터가 전송됐는지 | `READY`, `PROCESSING`, `SUCCESS`, `FAILED`, `RETRY_WAITING`, `SKIPPED_DUPLICATE`, `IGNORED` |

하나의 `status`에 모든 의미를 넣으면 "출고는 확정됐는데 ERP 전송은 실패" 같은 상황을 표현하기 어렵습니다. 그래서 업무 상태와 연동 상태는 보통 분리합니다.

## 실제 업무 흐름

주문부터 정산까지의 상태는 하나의 긴 줄처럼 보이지만 실제로는 여러 도메인이 맞물려 움직입니다.

```mermaid
flowchart LR
  A["주문 접수"] --> B["결제 완료"]
  B --> C["재고 예약"]
  C --> D["출고 요청"]
  D --> E["피킹·검수·패킹(출고 상태)"]
  E --> F["출고확정"]
  F --> G["택배 집화·배송"]
  G --> H["배송 완료"]
  F --> I["매출 인식·정산·마감"]
  D -.->|"취소"| X["취소 요청"]
  H -.->|"반품"| R["반품 접수"]
  R --> S["반품 검수"]
  S --> T["재고·환불 반영"]
```

이 흐름에서 주문 상태, 출고 상태, 배송 상태, 정산 상태를 모두 하나로 합치면 부분 출고, 부분 배송, 반품 후 재정산을 다루기 어렵습니다. 도메인별 상태를 따로 두고, 상위 화면에서는 이를 조합해 보여주는 방식이 실무에서 더 안전합니다. 매출 인식 시점은 출고확정(회사 정책에 따라 배송완료)입니다.

## 화면/기능 관점

상태는 화면에서 가능한 기능을 결정합니다.

| 화면 | 상태 기준 | 노출 기능 |
| --- | --- | --- |
| 주문 상세 | 주문 상태 | 취소, 부분 취소, 출고 요청 |
| 출고 상세 | 출고 상태 | 피킹 지시, 검수 완료, 출고 확정, 출고 취소 |
| 배송 상세 | 배송 상태 | 송장 출력, 배송 추적, 배송 완료 확인 |
| 반품 상세 | 반품 상태 | 회수 접수, 검수 완료, 환불 요청 |
| 정산 상세 | 정산 상태 | 금액 확정, 세금계산서 발행, 마감 |

프론트엔드는 상태에 따라 버튼을 숨기거나 비활성화할 수 있지만, 최종 판단은 백엔드가 해야 합니다. 여러 사용자가 동시에 같은 주문을 처리할 수 있고, 외부몰이나 택배사 콜백이 화면보다 먼저 들어올 수 있기 때문입니다.

## 백엔드 API 관점

상태 변경 API는 단순히 `PATCH /status`처럼 만들기보다 업무 행위 중심으로 설계하는 편이 좋습니다.

| API | 의미 | 허용 전이 |
| --- | --- | --- |
| `POST /orders/{id}/cancel` | 주문 취소 | `RECEIVED`, `PAYMENT_WAITING` → `CANCELED` / `PAID`, `RESERVED`, `OUTBOUND_REQUESTED`, `OUTBOUND_IN_PROGRESS` → `CANCEL_REQUESTED` |
| `POST /orders/{id}/request-outbound` | 출고 요청 | `RESERVED` → `OUTBOUND_REQUESTED` |
| `POST /outbounds/{id}/start-picking` | 피킹 시작 (출고 상태) | `ALLOCATED` → `PICKING` |
| `POST /outbounds/{id}/confirm` | 출고 확정 (출고 상태) | `PACKED` → `CONFIRMED`, 주문은 `OUTBOUND_COMPLETED` |
| `POST /returns/{id}/inspect` | 반품 검수 | `ARRIVED` → `INSPECTED` |

업무 행위 API는 로그를 읽기 쉽고 권한을 나누기 쉽습니다. 또한 API 내부에서 수량, 재고, 마감, 중복 요청, 멱등성 키를 함께 검증할 수 있습니다. 출고 요청 이후의 취소는 WMS의 `CANCEL_RESULT`(성공)를 받은 뒤에 예약 해제와 결제 취소를 하고 `CANCELED`로 바꾸며, 그 전까지는 `CANCEL_REQUESTED`를 유지합니다.

주문 상태와 출고 상태는 전이 맵을 따로 둡니다. 주문 상태 전이는 [주문 상태](../order-sales/order-status.md)의 `allowedTransitions`를 그대로 따릅니다.

```ts
// 주문 헤더 상태 (OMS)
const orderTransitions = {
  RECEIVED: ['PAYMENT_WAITING', 'CANCELED'],
  PAYMENT_WAITING: ['PAID', 'CANCELED'],
  PAID: ['RESERVED', 'CANCEL_REQUESTED'],
  RESERVED: ['OUTBOUND_REQUESTED', 'CANCEL_REQUESTED'],
  OUTBOUND_REQUESTED: ['OUTBOUND_IN_PROGRESS', 'CANCEL_REQUESTED'],
  OUTBOUND_IN_PROGRESS: ['OUTBOUND_COMPLETED', 'PARTIALLY_SHIPPED', 'CANCEL_REQUESTED'],
  // 거부 시 복귀 대상은 status_history의 마지막 from_status와 일치해야 함
  CANCEL_REQUESTED: ['CANCELED', 'PAID', 'RESERVED', 'OUTBOUND_REQUESTED', 'OUTBOUND_IN_PROGRESS'],
  OUTBOUND_COMPLETED: ['SHIPPING', 'PARTIALLY_SHIPPED'],
  PARTIALLY_SHIPPED: ['SHIPPING', 'PARTIALLY_DELIVERED'],
  SHIPPING: ['DELIVERED', 'PARTIALLY_DELIVERED'],
  PARTIALLY_DELIVERED: ['DELIVERED', 'RETURN_REQUESTED'],
  DELIVERED: ['RETURN_REQUESTED'],
  RETURN_REQUESTED: ['RETURN_COMPLETED', 'DELIVERED', 'PARTIALLY_DELIVERED'],
  CANCELED: [],
  RETURN_COMPLETED: [],
} as const;

// 출고 상태 (WMS outbound_orders)
const outboundTransitions = {
  REQUESTED: ['ALLOCATED', 'CANCELED'],
  ALLOCATED: ['PICKING', 'CANCELED'],
  // 피킹 이후 취소는 피킹 물량을 원래 로케이션으로 회수한 뒤 CANCELED
  PICKING: ['PICKED', 'CANCELED'],
  PICKED: ['PACKED', 'CANCELED'],
  PACKED: ['CONFIRMED', 'CANCELED'],
  CONFIRMED: [], // 확정 이후 되돌리기는 확정 취소(역수불) 절차
  CANCELED: [],
} as const;
```

출고가 `PICKING`, `PACKED` 같은 작업 단계를 지나는 동안 주문은 `OUTBOUND_IN_PROGRESS` 하나로 머뭅니다. 출고 상태 `CONFIRMED`가 되면 주문은 `OUTBOUND_COMPLETED`로 바뀝니다. `CONFIRMED`라는 이름은 출고 상태에서만 쓰고 주문 상태에는 쓰지 않아, "주문 확정"과 "출고 확정"이 같은 값으로 섞이지 않게 합니다. 피킹이 시작된 출고의 취소는 피킹 물량을 회수한 뒤 `CANCELED`로 닫고, 출고확정 이후는 [확정 취소](../wms/confirmation-cancel.md)나 반품으로 처리합니다.

## 데이터베이스 테이블 관점

현재 상태와 상태 이력은 분리합니다.

| 테이블 | 역할 |
| --- | --- |
| `orders` | 주문 현재 상태와 주문 요약 |
| `outbound_orders` | 출고 현재 상태와 창고 작업 요약 |
| `shipments` | 배송 건 현재 상태(`delivery_status`), 송장은 `waybills` |
| `returns` | 반품 현재 상태와 판정 결과 |
| `status_history` | 상태 변경 이력 |
| `interface_messages` | 외부 연동 처리 상태 |

상태 이력 테이블 예시는 다음과 같습니다.

| 컬럼 | 설명 |
| --- | --- |
| `id` | 상태 이력 ID |
| `entity_type` | `ORDER`, `OUTBOUND`, `DELIVERY`, `RETURN` |
| `entity_id` | 대상 업무 객체 ID |
| `from_status` | 변경 전 상태 |
| `to_status` | 변경 후 상태 |
| `action` | 상태를 바꾼 업무 행위 |
| `reason_code` | 취소, 보류, 실패 사유 |
| `changed_by` | 사용자 또는 시스템 |
| `changed_at` | 변경 시각 |

## 상태값 예시

주문 헤더 상태의 기본 흐름입니다. 취소·반품 전이 전체는 [주문 상태](../order-sales/order-status.md)를 참고합니다.

```mermaid
stateDiagram-v2
  [*] --> RECEIVED
  RECEIVED --> PAYMENT_WAITING
  RECEIVED --> CANCELED: 결제 전 취소
  PAYMENT_WAITING --> PAID: 결제 완료
  PAYMENT_WAITING --> CANCELED: 입금 기한 만료
  PAID --> RESERVED: 재고 예약
  RESERVED --> OUTBOUND_REQUESTED: 출고 요청
  OUTBOUND_REQUESTED --> OUTBOUND_IN_PROGRESS: WMS 작업 시작
  OUTBOUND_IN_PROGRESS --> OUTBOUND_COMPLETED: 출고확정
  OUTBOUND_IN_PROGRESS --> PARTIALLY_SHIPPED: 일부 라인 집화
  OUTBOUND_COMPLETED --> SHIPPING: 택배 집화
  OUTBOUND_COMPLETED --> PARTIALLY_SHIPPED: 일부 송장 집화
  PARTIALLY_SHIPPED --> SHIPPING
  SHIPPING --> PARTIALLY_DELIVERED: 일부 배송완료
  SHIPPING --> DELIVERED: 배송완료
  PARTIALLY_DELIVERED --> DELIVERED
  PAID --> CANCEL_REQUESTED: 취소 요청
  RESERVED --> CANCEL_REQUESTED: 취소 요청
  OUTBOUND_REQUESTED --> CANCEL_REQUESTED: 취소 요청
  OUTBOUND_IN_PROGRESS --> CANCEL_REQUESTED: 취소 요청
  CANCEL_REQUESTED --> CANCELED: 취소 완료
  DELIVERED --> RETURN_REQUESTED: 반품 접수
  PARTIALLY_DELIVERED --> RETURN_REQUESTED: 반품 접수
  RETURN_REQUESTED --> RETURN_COMPLETED
```

출고 상태는 주문과 별개의 전이도를 가집니다. 검수·패킹 중간 단계(`INSPECTING`, `PACKING` 등)를 더 나누는 방식은 [출고 프로세스](../wms/outbound.md)를 참고합니다.

```mermaid
stateDiagram-v2
  [*] --> REQUESTED
  REQUESTED --> ALLOCATED: 할당
  ALLOCATED --> PICKING: 피킹 시작
  PICKING --> PICKED: 피킹 완료
  PICKED --> PACKED: 검수·패킹 완료
  PACKED --> CONFIRMED: 출고확정
  REQUESTED --> CANCELED: 출고 취소
  ALLOCATED --> CANCELED: 출고 취소
  PICKING --> CANCELED: 회수 후 취소
  PICKED --> CANCELED: 회수 후 취소
  PACKED --> CANCELED: 회수 후 취소
  CONFIRMED --> [*]
  CANCELED --> [*]
```

| 도메인 | 상태 예시 |
| --- | --- |
| 주문 | `RECEIVED`, `PAYMENT_WAITING`, `PAID`, `RESERVED`, `OUTBOUND_REQUESTED`, `OUTBOUND_IN_PROGRESS`, `OUTBOUND_COMPLETED`, `PARTIALLY_SHIPPED`, `SHIPPING`, `PARTIALLY_DELIVERED`, `DELIVERED`, `CANCEL_REQUESTED`, `CANCELED`, `RETURN_REQUESTED`, `RETURN_COMPLETED` |
| 출고 | `REQUESTED`, `ALLOCATED`, `PICKING`, `PICKED`, `PACKED`, `CONFIRMED`, `CANCELED` |
| 배송 | `READY`, `WAYBILL_CREATED`, `PICKED_UP`, `IN_TRANSIT`, `OUT_FOR_DELIVERY`, `DELIVERED` |
| 반품 | `REQUESTED`, `PICKUP_REQUESTED`, `PICKED_UP`, `ARRIVED`, `INSPECTED`, `APPROVED`, `REFUNDED`, `CLOSED` |
| 정산 | `DRAFT`, `CALCULATED`, `REVIEWING`, `CONFIRMED`, `SETTLED`, `CANCELED` |
| 연동 | `READY`, `PROCESSING`, `SUCCESS`, `FAILED`, `RETRY_WAITING`, `SKIPPED_DUPLICATE`, `IGNORED` |

부분 취소는 주문 헤더 상태가 아니라 라인 수량(`order_lines.canceled_qty`)으로 관리하므로 `PARTIALLY_CANCELED` 같은 헤더 상태는 두지 않습니다. 여신 초과 같은 보류도 상태값이 아니라 보류 플래그(`orders.hold_reason`)로 표현합니다. 연동 상태에는 `CANCELED`가 없으며, 상태값과 재처리 규칙은 [인터페이스 테이블](../integration/interface-table.md)을 따릅니다.

## 예외 상황

| 예외 | 설계 방향 |
| --- | --- |
| 같은 API가 두 번 호출됨 | 멱등성 키나 unique key로 같은 결과를 반환 |
| 출고확정 이후 주문 취소 요청 | 취소가 아니라 반품 프로세스로 전환 |
| 출고 요청 후 취소, WMS가 이미 출고확정 | `CANCEL_REQUESTED`에서 원래 상태로 복귀, 반품 안내 |
| ERP 전송 실패 | 업무 상태는 유지하고 연동 상태만 실패 처리 |
| 부분 출고 | 주문 상태와 출고 상태를 별도로 관리 |
| 마감 후 상태 변경 | 직접 수정 대신 보정 전표나 조정 이벤트 생성 |

## 실무에서 자주 생기는 문제

- `DONE`, `COMPLETE`, `CONFIRMED`가 섞여 의미가 불분명해집니다.
- `status`와 `isCanceled`, `isConfirmed` 같은 플래그가 서로 다른 값을 가집니다.
- 화면에서는 버튼이 막혀 있지만 API를 직접 호출하면 상태가 바뀝니다.
- 출고 확정 후 ERP 연동 실패를 출고 실패로 되돌려 재고가 꼬입니다.
- 상태 이력이 없어 누가 언제 어떤 사유로 취소했는지 추적하지 못합니다.

## 설계 시 주의사항

상태는 업무 행위와 함께 설계해야 합니다. "어떤 상태가 있는가"보다 "어떤 상태에서 어떤 행위를 허용하는가"가 더 중요합니다. 상태 전이표, 권한, 재고 영향, 정산 영향, 외부 연동 영향을 함께 문서화하면 개발자와 운영자가 같은 기준으로 판단할 수 있습니다.

상태명을 만들 때는 화면 문구보다 업무 의미를 우선합니다. `STEP_1`, `STEP_2`보다 `PICKING`, `PACKED`, `OUTBOUND_COMPLETED`가 운영 추적에 유리합니다. 같은 이름을 여러 도메인에서 다른 뜻으로 쓰지 않도록, 도메인마다 상태 컬럼(`order_status`, `outbound_status`, `delivery_status`)을 따로 둡니다.

## 간단한 예시 테이블

| entity_type | entity_id | from_status | action | to_status | changed_by |
| --- | --- | --- | --- | --- | --- |
| `ORDER` | `ORD-1001` | `PAYMENT_WAITING` | `PAY` | `PAID` | `pg-callback` |
| `OUTBOUND` | `OUT-2001` | `ALLOCATED` | `START_PICKING` | `PICKING` | `worker-17` |
| `OUTBOUND` | `OUT-2001` | `PACKED` | `CONFIRM` | `CONFIRMED` | `manager-01` |
| `ORDER` | `ORD-1001` | `OUTBOUND_IN_PROGRESS` | `COMPLETE_OUTBOUND` | `OUTBOUND_COMPLETED` | `system` |
| `DELIVERY` | `SHP-1001-1` | `OUT_FOR_DELIVERY` | `COMPLETE_DELIVERY` | `DELIVERED` | `courier-api` |

## 관련 문서 링크

- [출고 프로세스](../wms/outbound.md)
- [주문 상태](../order-sales/order-status.md)
- [재고 차감 타이밍](./inventory-deduction-timing.md)
- [멱등성](../integration/idempotency.md)
- [테이블 설계](./table-design.md)
- [인터페이스 테이블](../integration/interface-table.md)
