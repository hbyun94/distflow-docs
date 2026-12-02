---
title: 데이터 사전
sidebar_label: 데이터 사전
description: 문서 전체에서 쓰는 테이블·컬럼·상태값·수불 유형·용어의 기준 정의
---

# 데이터 사전

이 문서는 DistFlow 문서 전체에서 쓰는 테이블 이름, 컬럼 표기, 상태값, 수불 유형, 업무 용어의 기준 정의를 한곳에 모은 것입니다. 각 업무 문서는 DDL·예시 SQL·API 예시를 작성할 때 여기 정의를 따르고, 문서 사이에 이름이나 값이 충돌하면 이 문서를 기준으로 봅니다. 테이블별 전체 컬럼과 제약 조건은 표에 적은 정식 정의 문서에 있으며, 이 문서는 "어떤 이름을 쓰는가"와 "그 값이 무엇을 뜻하는가"만 다룹니다.

## SQL·컬럼 표기 규칙

예시 SQL의 기준 방언은 **PostgreSQL**입니다. MySQL 전용 문법(`LONGTEXT`, `CREATE TABLE` 안의 인라인 `INDEX`, `ON DUPLICATE KEY UPDATE` 등)은 PostgreSQL 문법(`TEXT`, 별도 `CREATE INDEX`, `ON CONFLICT ... DO UPDATE`)으로 쓰고, 꼭 필요할 때만 "MySQL에서는 ~" 주석을 붙입니다.

| 대상 | 규칙 | 예시 |
| --- | --- | --- |
| PK | `id BIGINT` (새 테이블 기준. 일부 기존 문서의 `<엔터티>_id` PK도 의미는 같음) | `purchase_orders.id` |
| FK | `<테이블 단수>_id BIGINT` | `product_id`, `warehouse_id`, `outbound_order_line_id` |
| 수량 | `*_qty DECIMAL(18,3)`, 기준 단위로 환산해 저장 | `on_hand_qty`, `confirmed_qty` |
| 금액 | 원화 금액 `*_amount DECIMAL(18,0)`(원 단위 정수). 단가·외화·비율처럼 소수가 필요한 값만 소수 자릿수 지정 | `supply_amount`, `vat_amount` |
| 시각 | `*_at TIMESTAMP` | `occurred_at`, `confirmed_at` |
| 업무 귀속일 | `posting_date DATE` (수불·전표의 마감 기준) | `stock_ledger.posting_date` |
| 정산 기준일 | `basis_date DATE` (`biz_date` 쓰지 않음) | `settlement_lines.basis_date` |
| 로트 | `lot_no VARCHAR(50) NOT NULL DEFAULT '-'` | 로트 미관리 품목도 NULL이 아닌 `'-'` |
| 채널 | FK는 `channel_id BIGINT`, 사람이 읽는 값은 `channel_code` | 두 개념을 한 컬럼에 섞지 않음 |
| 상태 컬럼 | `VARCHAR(20~30)`, 대문자 스네이크 케이스 값. 컬럼명은 도메인을 드러내는 이름(`order_status`, `outbound_status`, `delivery_status`) | `REQUESTED`, `PARTIALLY_SHIPPED` |

로트를 NULL로 두면 `(product_id, warehouse_id, location_id, lot_no, stock_status)` 유니크 키에서 NULL끼리 같은 값으로 취급되지 않아 같은 차원의 행이 두 개 생길 수 있습니다. 그래서 미관리 품목은 `'-'`로 고정합니다.

API JSON은 camelCase를 씁니다. 내부 ID는 숫자, 외부·사람용 코드는 문자열입니다.

```json
{
  "productId": 1001,
  "productCode": "P-1001",
  "warehouseId": 1,
  "channelCode": "MALL-A",
  "orderedQty": 3
}
```

## 핵심 테이블

테이블 이름과 주요 컬럼의 기준입니다. 괄호 안의 "쓰지 않음" 이름은 과거 문서에 남아 있을 수 있는 이름으로, 새로 쓰는 문서에서는 왼쪽 이름으로 통일합니다.

| 개념 | 테이블 | 주요 컬럼 | 정식 정의 문서 |
| --- | --- | --- | --- |
| 상품 | `products` (`product_master`, `erp_products` 쓰지 않음) | `id`, `product_code`, `product_name`, `tax_type`, `base_unit` | [상품 마스터](../master-data/product-master.md) |
| 상품 바코드 | `product_barcodes` | `id`, `product_id`, `scan_code`, `barcode_type`, `unit_code`, `conversion_qty`, `is_primary`, `barcode_status`, `valid_from`, `valid_to` | [바코드](../master-data/barcode.md) |
| 외부 코드 매핑 | `external_product_mappings` | `id`, `channel_id`, `external_product_code`, `external_option_key`, `product_id`, `component_qty`, `amount_ratio`, `mapping_status`, `valid_from` | [외부 코드 매핑](../master-data/external-code-mapping.md) |
| 기준정보 배포 현황 | `master_distributions` (`master_distribution_status` 쓰지 않음) | `id`, `master_type`, `master_id`, `version`, `target_system`, `message_id`, `status`, `acked_version` | [ERP 기준정보](../erp/master-data.md) |
| 현재고 (로케이션·로트·상태 단위) | `stock_snapshots` (`location_stocks` 쓰지 않음) | `product_id`, `warehouse_id`, `location_id`, `lot_no`, `stock_status`, `on_hand_qty`, `reserved_qty`, `picking_qty`, `version` | [재고 개요](../inventory/overview.md) |
| 창고 단위 가용 집계 | `stock_availability` | `product_id`, `warehouse_id`(복합 PK), `on_hand_qty`, `reserved_qty`, `picking_qty`, `version` | [주문 재고 예약](../order-sales/order-inventory-reservation.md) |
| 재고 예약 | `stock_reservations` | `id`, `order_line_id`, `product_id`, `warehouse_id`, `reserved_qty`, `released_qty`, `consumed_qty`, `reservation_status`, `expires_at`, `idempotency_key` | [주문 재고 예약](../order-sales/order-inventory-reservation.md) |
| 수불부 | `stock_ledger` | `product_id`, `warehouse_id`, `location_id`, `lot_no`, `stock_status`, `movement_type`, `qty`, `source_type`, `source_id`, `reason_code`, `reversal_of_ledger_id`, `occurred_at`, `posting_date` | [재고 수불부](../inventory/stock-ledger.md) |
| 발주 | `purchase_orders`(PK `id`), `purchase_order_lines`(FK `po_id`) | 헤더 `po_no`, `po_status`, `supplier_id`, `warehouse_id` / 라인 `ordered_qty`, `confirmed_qty`, `received_qty`, `unit_price`, `line_status`. 다른 테이블에서 발주 라인을 참조할 때는 `po_line_id` | [발주서](../ordering/purchase-order.md) |
| 입고 | `inbound_orders`, `inbound_order_lines` | 헤더 `inbound_no`, `inbound_type`, `po_id`, `inbound_status` / 라인 `expected_qty`, `inspected_good_qty`, `inspected_bad_qty`, `confirmed_qty` | [입고 프로세스](../wms/inbound.md) |
| 출고 | `outbound_orders`, `outbound_order_lines` | 헤더 `status`, `order_id`, `warehouse_id` / 라인 `outbound_order_id`, `product_id`, `requested_qty`, `confirmed_qty` | [WMS 출고 프로세스](../wms/outbound.md) |
| 피킹 | `picking_tasks`, `picking_task_lines` | 헤더 `task_no`, `pick_method`, `status`, `assigned_to` / 라인 `outbound_order_line_id`, `location_id`, `lot_no`, `plan_qty`, `picked_qty`, `short_qty` | [피킹·패킹·검수](../wms/picking-packing-inspection.md) (PDA 문서는 이 DDL을 링크하고 필요한 컬럼만 설명) |
| 배송 | `shipments`, `shipment_lines`, `waybills`, `delivery_tracking_events` | `shipments.delivery_status`, `shipment_lines.outbound_order_line_id`, `waybills.waybill_no`, `delivery_tracking_events.raw_status_code`·`mapped_status` | [TMS 개요](../delivery-return/tms.md), [택배사 연동](../integration/courier.md) |
| 반품 | `return_requests`, `return_request_lines`, `return_inspections` | `return_status`, `requested_qty`, `received_qty`, `approved_qty` / 검수 `grade`, `disposition`, `stock_status` | [반품 프로세스](../delivery-return/return-process.md), [WMS 반품](../wms/return-process.md) |
| 결제 | `payments`, `payment_cancels` | `pg_code`, `tid`, `approved_amount`, `canceled_amount`, `status` / 취소 `cancel_seq`, `cancel_amount`, `idempotency_key` | [PG 연동](../integration/payment-gateway.md) |
| 연동 메시지 | `interface_messages`, `interface_retry_logs` | `message_type`, `idempotency_key`, `seq_group`, `status`, `retry_count` / 재처리 `message_id`, `action`, `before_status`, `after_status` | [인터페이스 테이블](../integration/interface-table.md), [재처리](../integration/retry.md) |
| 마감 | `closing_periods`, `closing_audit_logs` | `closing_type`, `domain`, `period_key`, `status` / 감사 `action`, `from_status`, `to_status`, `reason` | [일마감](../settlement-closing/daily-closing.md), [월마감](../settlement-closing/monthly-closing.md) |
| 매출 확정 | `sales_confirmation_lines` (`sales_adjustments` 쓰지 않음) | `order_line_id`, `outbound_line_id`, `line_type`(SALE / RETURN / SHIPPING), `qty`, `net_amount`, `status`, `recognition_date` | [판매 확정](../order-sales/sales-confirmation.md) |
| 정산 | `settlements` + `settlement_lines` (`sales_settlement_lines`, `purchase_settlement_lines` 쓰지 않음) | 헤더 `settlement_type`(SALES / PURCHASE / CHANNEL / PG), `partner_id`, `period_from`, `period_to`, `status` / 라인 `line_type`, `source_type`, `source_id`, `basis_date`, `amount` | [정산 개요](../settlement-closing/settlement.md) |
| ERP 전표 후보 | `confirmation_candidates` | `biz_type`, `source_type`, `source_id`, `po_line_id`, `order_line_id`, `qty`, `supply_amount`, `vat_amount`, `status`, `voucher_id` | [ERP 매입·매출](../erp/purchase-sales.md) |
| 전표 | `vouchers`, `voucher_lines` | `voucher_no`, `posting_date`, `voucher_type`, `reversal_of_id` / 라인 `account_code`, `debit_amount`, `credit_amount` | [ERP 매입·매출](../erp/purchase-sales.md) |

반품에 따른 매출 차감은 별도 조정 테이블을 두지 않고 `sales_confirmation_lines`에 `line_type = 'RETURN'`인 음수 라인으로 남깁니다. 매출 정산과 매입 정산도 테이블을 나누지 않고 `settlements.settlement_type`으로 구분합니다.

## 매출·정산 데이터 흐름

매출 금액이 어디서 만들어져 어디로 흘러가는지의 기준입니다. WMS는 수량 실적만 보내고 금액은 OMS가 붙입니다.

```mermaid
flowchart LR
  A["출고확정 실적 (WMS)"] --> C["sales_confirmation_lines (OMS 매출 확정)"]
  B["반품 입고·검수 실적 (WMS)"] --> C
  C --> D["confirmation_candidates (ERP)"]
  I["입고확정 실적 (WMS)"] --> D
  D --> E["vouchers / voucher_lines (전표)"]
  C --> F["settlements + settlement_lines (정산서)"]
  P["외부몰·PG 정산 데이터"] --> F
  F --> G["세금계산서·지급·수금"]
```

1. **실적 발생(WMS)**: 출고확정과 반품 입고·검수 결과를 수량 단위로 OMS·ERP에 보냅니다. 같은 시점에 `stock_ledger`에 수불이 생깁니다.
2. **매출 확정(OMS)**: 출고 라인마다 `sales_confirmation_lines` 1행(`line_type = 'SALE'`)을 만들고 할인·쿠폰을 반영한 순매출을 붙입니다. 반품은 음수 `RETURN` 라인, 고객 배송비는 `SHIPPING` 라인입니다.
3. **전표 후보(ERP)**: 확정된 매출 라인과 입고확정 실적이 `confirmation_candidates`에 쌓이고, 단가·세금계산서 검증을 통과하면 `vouchers`가 만들어집니다. 후보와 원천은 `(source_type, source_id)`로 1:1입니다.
4. **정산(거래처·채널 단위)**: 같은 원천을 거래처·채널·기간으로 묶어 `settlements` 헤더와 `settlement_lines`로 정산서를 만들고, 외부몰 정산 내역·PG 입금과 대사합니다. 전표는 회계 기록, 정산서는 거래 상대방과 주고받을 금액이라는 점이 다릅니다.

## 상태값 사전

### 주문 (orders)

기준 문서는 [주문 상태](../order-sales/order-status.md)입니다. 부분 취소는 헤더 상태가 아니라 라인의 `canceled_qty`로 관리하며 `PARTIALLY_CANCELED`는 쓰지 않습니다. 여신 초과 보류도 상태가 아니라 `orders.hold_reason = 'CREDIT'` 플래그입니다.

| 상태값 | 의미 | 다음 상태 |
| --- | --- | --- |
| `RECEIVED` | 주문 접수 | `PAYMENT_WAITING`, `CANCELED` |
| `PAYMENT_WAITING` | 결제·입금 대기 | `PAID`, `CANCELED`(취소·입금 기한 만료) |
| `PAID` | 결제 완료 | `RESERVED`, `CANCEL_REQUESTED` |
| `RESERVED` | 재고 예약 완료 | `OUTBOUND_REQUESTED`, `CANCEL_REQUESTED` |
| `OUTBOUND_REQUESTED` | WMS 출고 요청 전송 | `OUTBOUND_IN_PROGRESS`, `CANCEL_REQUESTED` |
| `OUTBOUND_IN_PROGRESS` | WMS 작업 중 | `OUTBOUND_COMPLETED`, `PARTIALLY_SHIPPED`, `CANCEL_REQUESTED` |
| `OUTBOUND_COMPLETED` | 출고확정 | `SHIPPING`, `PARTIALLY_SHIPPED` |
| `PARTIALLY_SHIPPED` | 일부 라인만 집화 | `SHIPPING`, `PARTIALLY_DELIVERED` |
| `SHIPPING` | 첫 송장 택배 집화 이후 배송 중 | `DELIVERED`, `PARTIALLY_DELIVERED` |
| `PARTIALLY_DELIVERED` | 일부만 배송완료 | `DELIVERED`, `RETURN_REQUESTED` |
| `DELIVERED` | 전체 배송완료 | `RETURN_REQUESTED` |
| `CANCEL_REQUESTED` | 취소 요청, WMS 취소 결과 대기 | `CANCELED`, 거부 시 요청 전 상태 |
| `CANCELED` | 취소 완료(예약 해제·결제 취소 완료) | 종료 |
| `RETURN_REQUESTED` | 반품 접수 | `RETURN_COMPLETED`, 철회 시 요청 전 상태 |
| `RETURN_COMPLETED` | 반품 입고·검수 완료 | 종료 |

### 결제 (payments.status)

| 상태값 | 의미 | 다음 상태 |
| --- | --- | --- |
| `READY` | 결제 시도 생성, PG 승인 전 | `APPROVED`, `FAILED`, `UNKNOWN` |
| `APPROVED` | 승인 완료 | `PARTIAL_CANCELED`, `CANCELED` |
| `PARTIAL_CANCELED` | 일부 금액 취소 | `PARTIAL_CANCELED`(추가 취소), `CANCELED` |
| `CANCELED` | 전액 취소 | 종료 |
| `FAILED` | 승인 실패 | 종료(재시도는 새 결제 행) |
| `UNKNOWN` | 타임아웃 등으로 결과 미확인 | PG 조회 후 `APPROVED` 또는 `FAILED` |

`AUTHORIZED`, `CAPTURED`는 쓰지 않습니다. 상세는 [PG 연동](../integration/payment-gateway.md)을 참고합니다.

### 출고 (outbound_orders.outbound_status)

| 상태값 | 의미 | 다음 상태 |
| --- | --- | --- |
| `REQUESTED` | 출고 요청 수신 | `ALLOCATED`, `CANCELED` |
| `ALLOCATED` | 재고 할당(피킹 지시), 예약 수량이 `picking_qty`로 이동 | `PICKING`, `CANCELED`(할당 해제) |
| `PICKING` | 피킹 중 | `PICKED`, `CANCEL_REQUESTED` |
| `PICKED` | 피킹 완료 | `PACKED`(검수를 따로 두면 `INSPECTING`), `CANCEL_REQUESTED` |
| `INSPECTING` | 검수 중 (검수를 별도 단계로 둘 때만) | `PACKED`, `CANCEL_REQUESTED` |
| `PACKED` | 패킹 완료 | `CONFIRMED`, `CANCEL_REQUESTED` |
| `CONFIRMED` | 출고확정, 재고 차감 | `CANCELED`(확정 취소 역분개 완료 시만). 일반 취소 불가, 반품 또는 확정 취소 |
| `CANCEL_REQUESTED` | 작업 중 취소, 피킹분 원위치 작업 진행 | `CANCELED` |
| `CANCELED` | 출고 취소 완료 | 종료 |

출고확정 이후 되돌리는 확정 취소는 출고 상태가 아니라 별도 확정 취소 문서(`confirmation_cancels.cancel_status`: `REQUESTED` → `APPROVED` → `COMPLETED`, 반려 `REJECTED`)로 진행하고, 전체 역분개가 끝나면 출고가 `CONFIRMED` → `CANCELED`가 됩니다. 주문 상태에 `PICKING`, `OUTBOUND_CONFIRMED` 같은 출고 작업 상태를 섞지 않습니다. 상세는 [WMS 출고 프로세스](../wms/outbound.md)와 [확정 취소](../wms/confirmation-cancel.md)를 참고합니다.

### 입고 (inbound_orders.inbound_status)

| 상태값 | 의미 | 다음 상태 |
| --- | --- | --- |
| `PLANNED` | 입고 예정 생성 | `ARRIVED`, `CANCELED` |
| `ARRIVED` | 차량 도착·하차 | `INSPECTING` |
| `INSPECTING` | 검수 중 | `INSPECTED` |
| `INSPECTED` | 검수 완료, 차이 승인 대기 | `PUTAWAY` |
| `PUTAWAY` | 적치 진행 | `CONFIRMED` |
| `CONFIRMED` | 입고확정, 수불 생성 | `CONFIRM_CANCELED` |
| `CONFIRM_CANCELED` | 확정 취소(역수불) | 종료 |
| `CANCELED` | 예정 취소 | 종료 |

상세는 [입고 프로세스](../wms/inbound.md)를 참고합니다.

### 발주 (purchase_orders.po_status)

| 상태값 | 의미 | 다음 상태 |
| --- | --- | --- |
| `DRAFT` | 작성 중 | `PENDING_APPROVAL`, `CANCELED` |
| `PENDING_APPROVAL` | 결재 진행 | `APPROVED`, `DRAFT`(반려) |
| `APPROVED` | 내부 확정, 미전송 | `SENT`, `CANCELED` |
| `SENT` | 공급사 전송 완료 | `CONFIRMED`, `CANCELED` |
| `CONFIRMED` | 공급사 수량·납기 회신 | `PARTIALLY_RECEIVED`, `RECEIVED`, `CANCELED` |
| `PARTIALLY_RECEIVED` | 일부 입고확정 | `RECEIVED`, `CLOSED`(잔량 마감) |
| `RECEIVED` | 전량 입고 | `CLOSED` |
| `CLOSED` | 더 이상 입고 받지 않음 | 종료 |
| `CANCELED` | 입고 없이 종료 | 종료 |

라인 상태(`line_status`)는 `OPEN`, `PARTIALLY_RECEIVED`, `RECEIVED`, `CLOSED`, `CANCELED`입니다. 상세는 [발주서](../ordering/purchase-order.md)를 참고합니다.

### 반품 요청 (return_requests.return_status)

| 상태값 | 의미 | 다음 상태 |
| --- | --- | --- |
| `REQUESTED` | 반품 접수 | `PICKUP_REQUESTED`, `WITHDRAWN` |
| `PICKUP_REQUESTED` | 회수 접수 | `PICKED_UP`, `WITHDRAWN` |
| `PICKED_UP` | 택배사 회수 | `ARRIVED` |
| `ARRIVED` | 창고 도착 | `INSPECTED` |
| `INSPECTED` | WMS 검수 결과 수신 | `APPROVED`, `REJECTED` |
| `APPROVED` | 반품 판정 승인 | `REFUNDED`, `EXCHANGE_REQUESTED` |
| `REJECTED` | 반품 거절 | `CLOSED`(고객 반송) |
| `REFUNDED` | 환불 완료 | `CLOSED` |
| `EXCHANGE_REQUESTED` | 교환 출고 요청 | `CLOSED` |
| `WITHDRAWN` | 고객 철회 | 종료 |
| `CLOSED` | 종료 | 종료 |

상세는 [반품 프로세스](../delivery-return/return-process.md)를 참고합니다.

### 출고 지시 단위 FO (fulfillment_orders.fo_status)

| 상태값 | 의미 | 다음 상태 |
| --- | --- | --- |
| `CREATED` | 분할 완료, 예약 완료 | `RELEASED`, `HOLD`, `MERGED`, `CANCELED` |
| `HOLD` | 예약판매·입고 대기 | `RELEASED`, `MERGED`, `CANCELED` |
| `RELEASED` | WMS 출고 요청 전송 (출고 `REQUESTED`~`PACKED`) | `SHIPPED`, `CANCELED` |
| `SHIPPED` | 출고확정 (출고 `CONFIRMED`) | 종료 |
| `CANCELED` | FO 전체 취소 | 종료 |
| `MERGED` | 다른 FO로 재병합되어 종료 | 종료 |

상세는 [주문 분할](../order-sales/order-split.md)을 참고합니다.

### 배송 (shipments.delivery_status)

| 상태값 | 의미 | 다음 상태 |
| --- | --- | --- |
| `WAYBILL_CREATED` | 송장 발급 | `PICKED_UP` |
| `PICKED_UP` | 택배사 집화 | `IN_TRANSIT` |
| `IN_TRANSIT` | 간선 이동 중 | `OUT_FOR_DELIVERY` |
| `OUT_FOR_DELIVERY` | 배송 출발 | `DELIVERED`, `DELIVERY_FAILED` |
| `DELIVERY_FAILED` | 미배달(수취인 부재 등) | `OUT_FOR_DELIVERY`(재배송), `RETURNED_TO_SENDER` |
| `DELIVERED` | 배송완료 | 종료 |
| `RETURNED_TO_SENDER` | 발송지 반송 | 종료 |

집화 전 송장 취소는 상태값을 두지 않고 `shipments.canceled_at`과 송장 취소 이력으로 표현하고, 반송이 진행 중인 구간은 `DELIVERY_FAILED`를 유지하며 원본 이벤트만 이력에 쌓습니다. 배송 상태 `IN_TRANSIT`은 택배 간선 이동을 뜻하며, 창고 간 이동 중인 재고 상태 `IN_TRANSIT`과는 다른 축입니다. 상세는 [택배사 연동](../integration/courier.md)과 [배송 추적](../delivery-return/delivery-tracking.md)을 참고합니다.

### 그 밖의 상태값

| 도메인 (컬럼) | 상태값 | 비고 |
| --- | --- | --- |
| 재고 상태 (`stock_status`) | `AVAILABLE`, `HOLD`, `DAMAGED`, `IN_TRANSIT` | `RESERVED`는 상태가 아니라 수량(`reserved_qty`, `picking_qty`) |
| 재고 예약 (`reservation_status`) | `RESERVED` → `RELEASED` / `CONSUMED` / `EXPIRED` | 해제·소진·만료 모두 종료 상태 |
| 연동 메시지 (`interface_messages.status`) | `READY` → `PROCESSING` → `SUCCESS` / `FAILED` / `RETRY_WAITING` / `SKIPPED_DUPLICATE` / `IGNORED` | `CANCELED` 없음, 취소는 같은 `seq_group`의 취소 메시지 |
| 마감 기간 (`closing_periods.status`) | `OPEN` → `CLOSING` → `CLOSED` → `REOPENED` → `CLOSED` | 재오픈·재마감은 `closing_audit_logs`에 기록 |
| 정산서 (`settlements.status`) | `DRAFT` → `CALCULATED` ⇄ `REVIEWING` → `CONFIRMED` → `SETTLED`, 확정 전 `CANCELED` | 확정 후는 보정 라인만 허용 |
| 지급 예정·채무 (payables, settlement_schedules) | `SCHEDULED`, `HELD`, `PARTIALLY_PAID`, `PAID`, `CANCELED` | `HOLD`, `PARTIAL` 쓰지 않음 |
| 세금계산서 구분 | 영세율은 `ZERO_RATE` | `tax_type = 'ZERO'` 쓰지 않음 |

상태 이력·전이 검증 방식은 [상태 설계](./status-design.md)를 참고합니다.

## 수불 유형

기준 목록은 [재고 수불부](../inventory/stock-ledger.md)이며, 소분과 세트 조립·해체 유형을 추가했습니다. 유형과 `qty` 부호가 맞지 않는 행은 기록 함수에서 거부합니다.

| movement_type | 부호 | 발생 시점 | source_type |
| --- | :---: | --- | --- |
| `INBOUND_CONFIRM` | + | 입고확정 | `INBOUND` |
| `INBOUND_CANCEL` | − | 입고확정 취소 (원수불 역분개) | `CONFIRM_CANCEL` |
| `OUTBOUND_CONFIRM` | − | 출고확정 (예약 소진과 같은 트랜잭션) | `OUTBOUND` |
| `OUTBOUND_CANCEL` | + | 출고확정 취소 | `CONFIRM_CANCEL` |
| `MOVE_OUT` / `MOVE_IN` | − / + | 창고 내 로케이션 이동, 보충 | `STOCK_MOVE` |
| `TRANSFER_OUT` / `TRANSFER_IN` | − / + | 창고 간 이동 (`IN_TRANSIT` 경유) | `STOCK_MOVE` |
| `STATUS_MOVE_OUT` / `STATUS_MOVE_IN` | − / + | 재고 상태 변경 (정상 → 보류, 보류 → 불량) | `STOCK_MOVE` |
| `ADJUST_INCREASE` | + | 실사·조정 증가 (사유 코드 필수) | `STOCK_ADJUSTMENT` |
| `ADJUST_DECREASE` | − | 실사·조정 감소 (`LOSS`, `DAMAGE`, `CNT_DIFF`, `SYS_FIX`), 운송 파손·분실은 사유 `TRANSIT_LOSS` | `STOCK_ADJUSTMENT` (운송 파손은 이동 문서 라인 `STOCK_MOVE`) |
| `RETURN_INBOUND` | + | 고객 반품 입고, 검수 등급별 상태로 기록 | `RETURN` |
| `RETURN_TO_VENDOR` | − | 공급사 반품 출고 (ERP 매입 반품 전표) | `RETURN` |
| `DISPOSAL` | − | 폐기 (승인·증빙 필요) | `STOCK_ADJUSTMENT` |
| `REPACK_OUT` / `REPACK_IN` | − / + | 소분: 원재료 출고, 소분 상품 입고 | `REPACK` |
| `ASSEMBLY_OUT` / `ASSEMBLY_IN` | − / + | 세트 조립: 구성품 출고·세트 입고, 해체는 반대 | `ASSEMBLY` |

`source_type` 값은 `INBOUND`, `OUTBOUND`, `STOCK_MOVE`, `STOCK_ADJUSTMENT`, `RETURN`, `CONFIRM_CANCEL`, `REPACK`, `ASSEMBLY` 여덟 가지입니다. `RETURN_INSPECTION`은 쓰지 않고 `RETURN`으로 통일합니다.

- `source_id`는 문서 헤더가 아니라 **라인 ID(BIGINT)**입니다. 한 라인이 두 로케이션에서 피킹되면 위치만 다른 두 행이 생깁니다.
- 역수불은 원수불과 같은 차원(상품·창고·위치·로트·상태)에 반대 부호로 기록하고 `reversal_of_ledger_id`로 연결합니다.
- `OUTBOUND_CANCEL`은 원수불과 같은 차원이 원칙이지만, 실물이 출고 대기장(`OUTBOUND_STAGE`)에 놓여 있으면 위치만 다를 수 있습니다. 이때는 `location_id`를 실제 위치로 기록하고 사유를 남깁니다.
- `MOVE_*`, `STATUS_MOVE_*` 쌍은 같은 상품이라 창고 합계에서 0이 되지만, `REPACK_*`, `ASSEMBLY_*`는 출고와 입고의 상품이 다르므로 상품별로는 상쇄되지 않습니다. 기간 수불표에서는 별도 열로 집계합니다.

## 용어집

자주 섞어 쓰는 용어의 한 줄 정의입니다.

| 용어 | 정의 | 상세 |
| --- | --- | --- |
| 현재고 | 창고에 실물로 있는 수량(`on_hand_qty`), 출고확정 시점에만 줄어듦 | [재고 개요](../inventory/overview.md) |
| 가용재고 | `on_hand_qty - reserved_qty - picking_qty` (AVAILABLE 행 기준), 새 주문에 약속할 수 있는 수량 | [가용재고](../inventory/available-stock.md) |
| 예약 | 주문 시점에 창고 단위로 수량을 잡아두는 것(`reserved_qty`), 실물은 그대로 | [주문 재고 예약](../order-sales/order-inventory-reservation.md) |
| 할당 | 피킹 지시 시 예약을 특정 로케이션·로트에 배정하고 `reserved_qty`에서 `picking_qty`로 옮기는 것 | [재고 차감 시점](./inventory-deduction-timing.md) |
| 차감 | 출고확정 시 `picking_qty`와 `on_hand_qty`를 함께 줄이고 수불을 남기는 것 | [재고 차감 시점](./inventory-deduction-timing.md) |
| 장부재고 / 실재고 | 시스템 수불 합계 / 실사로 센 수량, 차이는 조정 수불로 맞춤 | [장부재고와 실재고](../inventory/book-stock-vs-actual-stock.md) |
| 출고확정 | WMS가 박스를 출고 처리해 재고를 차감한 시점, 취소와 반품의 경계 | [WMS 출고 프로세스](../wms/outbound.md) |
| 집화 | 택배사가 물건을 인수한 시점(`PICKED_UP`), "집하"는 쓰지 않음 | [택배사 연동](../integration/courier.md) |
| 배송완료 | 택배사가 수취인에게 전달한 시점(`DELIVERED`) | [배송 추적](../delivery-return/delivery-tracking.md) |
| 입고확정 | 검수·적치가 끝나 재고와 매입 실적이 생기는 시점 | [입고 프로세스](../wms/inbound.md) |
| 취소 | 출고확정 전 주문을 되돌리는 것, 예약 해제와 결제 취소 | [주문 취소](../order-sales/order-cancel.md) |
| 부분 취소 | 일부 라인·수량만 취소, 라인 `canceled_qty`로 관리 | [부분 취소](../order-sales/partial-cancel.md) |
| 반품 | 출고확정 이후 상품을 돌려받는 것, 매출 차감과 반품 입고 수불 발생 | [반품 프로세스](../delivery-return/return-process.md) |
| 확정 취소 | 이미 확정된 입고·출고를 역수불로 되돌리는 것(`INBOUND_CANCEL`, `OUTBOUND_CANCEL`) | [확정 취소](../wms/confirmation-cancel.md) |
| 매출 확정 | 출고확정(또는 정책상 배송완료) 기준으로 매출 인식 대상을 확정하는 것 | [판매 확정](../order-sales/sales-confirmation.md) |
| 구매확정 | 고객·외부몰이 거래를 받아들인 시점, 외부몰 정산 기준이지 매출 인식 시점이 아님 | [판매 확정](../order-sales/sales-confirmation.md) |
| 정산 | 거래 상대방(외부몰, 공급사, PG사)과 기간별로 주고받을 금액을 확정하는 것 | [정산 개요](../settlement-closing/settlement.md) |
| 대사 | 두 시스템·문서의 금액·수량을 맞춰 차이를 찾는 것 | [결제 대사](../settlement-closing/payment-reconciliation.md) |
| 마감 | 기간을 닫아 이후 수불·전표가 그 기간으로 들어오지 못하게 하는 것 | [일마감](../settlement-closing/daily-closing.md), [월마감](../settlement-closing/monthly-closing.md) |
| 업무 귀속일 | 수불·전표가 속하는 날짜(`posting_date`), 실물 발생 시각(`occurred_at`)과 다를 수 있음 | [재고 수불부](../inventory/stock-ledger.md) |
| 역분개 | 확정 데이터를 수정하지 않고 반대 부호 행을 추가해 상쇄하는 것 | [재고 수불부](../inventory/stock-ledger.md) |
| 가매입 | 입고는 끝났지만 세금계산서 수취 전인 매입을 입고 기준으로 먼저 계상한 것 | [ERP 매입·매출](../erp/purchase-sales.md) |
| 미착품 | 매입은 했지만 아직 창고에 도착하지 않은 재고 | [ERP 매입·매출](../erp/purchase-sales.md) |
| 이동중 재고 | 창고 간 이동으로 출발 창고에서 나갔지만 도착 창고에 입고되지 않은 재고(`IN_TRANSIT`) | [재고 이동](../wms/inventory-move.md) |
| 송장 (waybill) | 택배 운송장, 번호 컬럼은 `waybill_no` | [송장](../delivery-return/invoice-waybill.md) |
| 세금계산서 (invoice) | 부가세 거래 증빙, "invoice"는 송장이 아니라 세금계산서·청구서를 뜻함 | [세금계산서](../settlement-closing/tax-invoice.md) |
| FO (fulfillment order) | 주문을 출고지·배송 유형별로 나눈 출고 지시 단위 | [주문 분할](../order-sales/order-split.md) |
| 로케이션 코드 | 존-랙-단-칸 체계, 피킹 순서는 코드 정렬이 아니라 `pick_sequence` | [로케이션](../wms/location.md) |

## 관련 문서

- [테이블 설계](./table-design.md)
- [상태 설계](./status-design.md)
- [재고 수불부](../inventory/stock-ledger.md)
- [주문 상태](../order-sales/order-status.md)
- [정산 개요](../settlement-closing/settlement.md)
- [인터페이스 테이블](../integration/interface-table.md)
