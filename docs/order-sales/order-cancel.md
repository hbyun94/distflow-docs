---
title: 주문 취소
description: 주문 취소 가능 시점과 결제, 재고 예약, 출고, 배송, 정산 연동 처리 기준
sidebar_label: 주문 취소
---

# 주문 취소

주문 취소는 주문을 없애는 작업이 아니라, 주문과 연결된 결제, 재고 예약, 출고 요청, 배송, 정산 데이터를 원래 상태에 맞게 되돌리거나 보정하는 업무입니다. 그래서 취소 가능 여부는 주문 상태 하나만 보고 판단하면 안 됩니다.

<div className="warning-box">
  <strong>주의사항</strong>
  <p>출고확정(<code>OUTBOUND_COMPLETED</code>) 이후에는 단순 주문 취소로 처리하지 않는 것이 안전합니다. 이미 재고, 배송, 매출, 정산 데이터가 움직였으므로 반품 흐름으로 전환하는 편이 운영 추적에 유리합니다.</p>
</div>

## 주문 취소란?

주문 취소는 고객 요청, 품절, 결제 실패, 운영 판단 등으로 주문 이행을 중단하는 처리입니다. 취소 시점에 따라 난이도가 크게 달라집니다. 취소와 반품의 경계는 출고확정입니다.

| 시점(주문 상태) | 취소 난이도 | 주요 처리 |
| --- | --- | --- |
| 결제 전(`RECEIVED`, `PAYMENT_WAITING`) | 낮음 | 주문 상태만 취소 |
| 결제 완료 후(`PAID`, `RESERVED`) | 보통 | 재고 예약 해제, 결제 취소 |
| 출고 요청 후(`OUTBOUND_REQUESTED`) | 높음 | WMS 출고 취소 결과 확인 후 해제·결제 취소 |
| 창고 작업 중(`OUTBOUND_IN_PROGRESS`) | 높음 | WMS 작업 중단, 피킹 상품 회수 후 결과 회신 |
| 출고확정 후(`OUTBOUND_COMPLETED`) | 매우 높음 | 취소 불가, 반품(또는 집화 전 회수) 절차 |
| 배송 중(`SHIPPING` 이후) | 매우 높음 | 회수/반품 프로세스로 전환 |

## 실제 업무 흐름

출고 요청 이후의 취소는 WMS의 `CANCEL_RESULT`(성공)를 받은 뒤에 재고 예약 해제와 결제 취소를 합니다. 결제를 먼저 취소했는데 WMS가 이미 출고확정했다면 상품과 돈이 모두 나가기 때문입니다.

```mermaid
flowchart TD
  A["취소 요청 접수"] --> B{"주문 상태"}
  B -->|"결제 전"| C["주문 CANCELED"]
  B -->|"PAID, RESERVED"| D["주문 CANCEL_REQUESTED"]
  D --> E["재고 예약 해제"]
  E --> F["결제 취소(PG)"]
  F --> G["주문 CANCELED"]
  B -->|"OUTBOUND_REQUESTED, OUTBOUND_IN_PROGRESS"| H["주문 CANCEL_REQUESTED"]
  H --> I["WMS에 OUTBOUND_CANCEL 전송"]
  I --> J{"CANCEL_RESULT"}
  J -->|"성공"| E
  J -->|"거부(이미 출고확정)"| K["요청 전 상태로 복귀"]
  K --> L["반품 절차 안내"]
  B -->|"OUTBOUND_COMPLETED 이후"| L
```

## 상태별 취소 판단

주문 상태는 [주문 상태](./order-status.md)의 전이 목록을 따릅니다. 피킹·패킹 같은 창고 작업 단계는 주문 상태가 아니라 WMS 출고 상태로 봅니다.

```mermaid
stateDiagram-v2
  [*] --> RECEIVED
  RECEIVED --> PAYMENT_WAITING
  RECEIVED --> CANCELED: 결제 전 취소
  PAYMENT_WAITING --> CANCELED: 결제 전 취소, 입금 기한 만료
  PAYMENT_WAITING --> PAID: 결제 완료
  PAID --> RESERVED: 재고 예약
  RESERVED --> OUTBOUND_REQUESTED: 출고 요청
  OUTBOUND_REQUESTED --> OUTBOUND_IN_PROGRESS: WMS 작업 시작
  OUTBOUND_IN_PROGRESS --> OUTBOUND_COMPLETED: 출고확정
  PAID --> CANCEL_REQUESTED: 취소 요청
  RESERVED --> CANCEL_REQUESTED: 취소 요청
  OUTBOUND_REQUESTED --> CANCEL_REQUESTED: 취소 요청
  OUTBOUND_IN_PROGRESS --> CANCEL_REQUESTED: 취소 요청
  CANCEL_REQUESTED --> CANCELED: 해제와 결제 취소 완료
  CANCEL_REQUESTED --> OUTBOUND_IN_PROGRESS: WMS 취소 거부 시 복귀
  OUTBOUND_COMPLETED --> [*]: 이후는 반품 절차
```

`CANCEL_REQUESTED`에서 거부되면 요청 전 상태(`PAID`, `RESERVED`, `OUTBOUND_REQUESTED`, `OUTBOUND_IN_PROGRESS` 중 하나)로 돌아갑니다. 위 그림은 가장 흔한 작업 중 거부만 표시했습니다. 거부 후 WMS의 `OUTBOUND_CONFIRM`이 들어오면 주문은 `OUTBOUND_COMPLETED`로 진행하고 고객에게는 반품 접수를 안내합니다.

WMS 쪽 출고 상태는 별도로 관리합니다.

| WMS 출고 상태 | 취소 요청 시 WMS 처리 | OMS가 받는 결과 |
| --- | --- | --- |
| `REQUESTED`, `ALLOCATED` | 즉시 `CANCELED`, 할당 해제 | `CANCEL_RESULT` 성공 |
| `PICKING` ~ `PACKED` | `CANCEL_REQUESTED`, 작업 중단·회수 지시 후 `CANCELED` | 회수 완료 후 `CANCEL_RESULT` 성공 |
| `CONFIRMED` | 취소 불가 | `CANCEL_RESULT` 거부(`ALREADY_SHIPPED`) |

자세한 메시지 흐름은 [OMS-WMS 연동](../integration/oms-wms.md)을 참고합니다.

## 화면/기능 관점

주문 상세 화면의 취소 버튼은 다음 조건을 함께 봐야 합니다.

| 조건 | 화면 처리 |
| --- | --- |
| 결제 전 | 즉시 취소 가능 |
| 결제 완료 | 결제 취소 가능 여부 표시 |
| 출고 요청 전 | 재고 예약 해제 포함 취소 |
| 출고 요청 후 | "취소 요청 중" 표시, WMS 결과 대기 |
| 창고 작업 중 | 운영자 승인 또는 보류 처리, WMS 회수 결과 대기 |
| 출고확정 후 | 취소 버튼 대신 반품 접수 안내 |

## API 관점

취소 API는 취소 가능 여부 판단과 실행을 분리하면 운영 화면을 만들기 쉽습니다.

```http
GET /api/orders/ORD-1001/cancelability
POST /api/orders/ORD-1001/cancel
```

출고 요청 이후 주문의 취소 실행 API는 요청 단계와 결과 처리 단계로 나뉩니다.

1. 주문, 결제, 출고, 배송 상태 잠금 조회
2. 중복 취소 요청 여부 확인
3. 주문 상태를 `CANCEL_REQUESTED`로 변경하고 이력 저장
4. WMS에 `OUTBOUND_CANCEL` 전송(아웃박스)
5. `CANCEL_RESULT`(성공) 수신 후 재고 예약 해제
6. 결제 취소 또는 환불 요청
7. 주문 상태 `CANCELED` 변경과 취소 이력 저장
8. ERP/정산 연동 메시지 생성

`CANCEL_RESULT`를 받기 전에는 `CANCEL_REQUESTED`를 유지합니다. 거부(`ALREADY_SHIPPED`)를 받으면 요청 전 상태로 되돌리고 반품 절차로 안내합니다. 출고 요청 전(`PAID`, `RESERVED`)이면 4~5단계의 WMS 호출 없이 바로 예약 해제와 결제 취소를 진행합니다.

## DB 테이블 예시

| 테이블 | 역할 |
| --- | --- |
| `orders` | 주문 현재 상태 |
| `order_lines` | 상품별 취소 수량(`canceled_qty`) |
| `order_cancel_requests` | 취소 요청과 사유 |
| `payments` | 결제 승인과 현재 결제 상태 |
| `payment_cancels` | 결제 취소/환불 처리 결과 |
| `stock_reservations` | 예약 재고 해제 대상 |
| `status_history` | 취소 상태 변경 이력 |
| `interface_messages` | WMS/ERP 취소 연동 메시지 |

### 취소 이력 예시

| order_no | from_status | to_status | cancel_reason | requested_by |
| --- | --- | --- | --- | --- |
| `ORD-1001` | `PAID` | `CANCEL_REQUESTED` | 고객 변심 | customer |
| `ORD-1001` | `CANCEL_REQUESTED` | `CANCELED` | 고객 변심 | system |
| `ORD-1002` | `OUTBOUND_REQUESTED` | `CANCEL_REQUESTED` | 품절 | operator |

## 실무에서 자주 생기는 문제

- 사용자는 취소됐다고 보지만 WMS에는 이미 출고 지시가 내려가 있습니다.
- 결제를 먼저 취소했는데 WMS가 출고확정해 상품과 돈이 모두 나갑니다.
- 재고 예약은 해제됐는데 결제 취소가 실패합니다. 결제 취소는 재시도 대상으로 남기고 주문은 `CANCEL_REQUESTED`에 둡니다.
- 출고확정 후 주문 상태만 취소되어 재고와 정산이 맞지 않습니다.
- 외부몰에서 같은 취소 요청이 중복 수신됩니다.
- 피킹 완료 상품이 제자리로 돌아가지 않아 실재고가 틀어집니다.

## 설계 시 주의사항

주문 상태, 결제 상태, 출고 상태, 배송 상태는 분리해야 합니다. 취소 가능 여부는 이 상태들을 조합해 판단하고, 취소 결과는 상태 이력과 연동 로그로 남겨야 합니다. 외부몰이나 결제사 연동은 실패할 수 있으므로 취소 요청 상태와 취소 완료 상태를 구분하는 것이 안전합니다.

## 관련 문서

- [주문 상태](./order-status.md)
- [부분 취소](./partial-cancel.md)
- [OMS-WMS 연동](../integration/oms-wms.md)
- [PG 연동](../integration/payment-gateway.md)
- [재고 차감 타이밍](../dev-notes/inventory-deduction-timing.md)
- [반품 프로세스](../delivery-return/return-process.md)
- [상태 설계](../dev-notes/status-design.md)
