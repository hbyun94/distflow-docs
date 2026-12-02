---
title: 테이블 설계
description: 유통 시스템에서 주문, 출고, 배송, 반품, 재고, 연동 테이블을 나누고 연결하는 실무 기준
sidebar_label: 테이블 설계
---

# 테이블 설계

테이블 설계는 업무 데이터를 어떤 단위로 저장하고, 어떤 기준으로 이력을 남기며, 장애가 났을 때 어디서 추적할지 정하는 작업입니다. 유통 시스템은 주문 한 건이 재고, 출고, 배송, 반품, 정산, 외부 연동까지 이어지기 때문에 테이블을 너무 크게 합치면 변경과 추적이 어려워집니다.

<div className="tip-box">
  <strong>실무 팁</strong>
  <p>조회가 편하다는 이유로 하나의 테이블에 모든 상태와 수량을 넣으면 초기 개발은 빠르지만, 부분 출고와 반품이 들어오는 순간 수정 비용이 커집니다. 현재 상태 테이블과 이력 테이블을 분리하는 습관이 중요합니다.</p>
</div>

## 개념 정의

유통 시스템 테이블은 보통 다음 기준으로 나눕니다.

| 구분 | 설명 | 예시 |
| --- | --- | --- |
| 기준정보 | 상품, 거래처, 창고, 로케이션처럼 업무의 기준이 되는 데이터 | `products`, `partners`, `warehouses` |
| 업무 문서 | 주문서, 출고서, 반품서처럼 업무 단위를 표현하는 데이터 | `orders`, `outbound_orders`, `returns` |
| 라인 데이터 | 상품별 수량과 금액을 가진 상세 행 | `order_lines`, `outbound_order_lines` |
| 이력 데이터 | 상태 변경, 재고 증감, 인터페이스 처리 이력 | `status_history`, `stock_ledger`, `interface_retry_logs` |
| 연동 데이터 | 외부 시스템 송수신 메시지와 처리 결과 | `interface_messages`, `api_request_logs` |

## 전체 구조 예시

```mermaid
erDiagram
  PRODUCTS ||--o{ ORDER_LINES : ordered
  PRODUCTS ||--o{ OUTBOUND_LINES : shipped
  PRODUCTS ||--o{ STOCK_SNAPSHOTS : stocked
  PRODUCTS ||--o{ STOCK_LEDGER : moved

  ORDERS ||--o{ ORDER_LINES : has
  ORDERS ||--o{ OUTBOUND_ORDERS : requests
  ORDERS ||--o{ RETURNS : may_return

  OUTBOUND_ORDERS ||--o{ OUTBOUND_LINES : has
  OUTBOUND_ORDERS ||--o{ SHIPMENTS : ships
  OUTBOUND_ORDERS ||--o{ STATUS_HISTORY : changes

  SHIPMENTS ||--o{ WAYBILLS : labeled
  WAYBILLS ||--o{ DELIVERY_TRACKING_EVENTS : tracks
  SHIPMENTS ||--o{ RETURN_PICKUPS : may_pickup
  RETURNS ||--o{ RETURN_LINES : has
  RETURNS ||--o{ REFUNDS : settles

  WAREHOUSES ||--o{ LOCATIONS : contains
  LOCATIONS ||--o{ STOCK_SNAPSHOTS : stores

  INTERFACE_MESSAGES ||--o{ INTERFACE_RETRY_LOGS : logs
```

이 ERD는 실제 시스템의 축약 예시입니다. 중요한 점은 주문, 출고, 배송, 반품을 한 테이블에 넣지 않고 각 도메인의 책임에 맞게 나눈다는 것입니다. 배송 건(`shipments`)과 송장(`waybills`), 추적 이벤트(`delivery_tracking_events`)는 [택배사 연동](../integration/courier.md)의 테이블명을 따릅니다.

## 실제 업무 흐름

1. 주문이 접수되면 `orders`, `order_lines`가 생성됩니다.
2. 출고 요청이 만들어지면 `outbound_orders`, `outbound_order_lines`가 생성되고 원주문과 연결됩니다.
3. 피킹, 검수, 패킹 과정에서 출고 상태와 작업 이력이 쌓입니다.
4. 출고 확정 시 `stock_ledger`에 재고 차감 이력이 기록되고, `stock_snapshots`의 현재고가 갱신됩니다.
5. 배송 건은 `shipments`에, 송장은 `waybills.waybill_no`에, 택배사 추적 이벤트는 `delivery_tracking_events`에 저장됩니다.
6. 반품이 들어오면 `returns`, `return_lines`, `return_pickups`가 원주문과 연결됩니다.
7. 외부 연동은 `interface_messages`에 송수신 상태를, `interface_retry_logs`에 재처리 이력을 남깁니다.

```mermaid
flowchart TD
  A["orders / order_lines"] --> B["outbound_orders / outbound_order_lines"]
  B --> C["picking_tasks"]
  C --> D["stock_ledger"]
  D --> E["stock_snapshots"]
  B --> F["shipments / waybills"]
  F --> G["returns / return_lines"]
  G --> D
  A --> H["settlements"]
  B --> I["interface_messages"]
```

## 화면/기능 관점 설명

화면은 보통 여러 테이블을 조합해 보여줍니다.

| 화면 | 주요 테이블 | 설계 포인트 |
| --- | --- | --- |
| 주문 상세 | `orders`, `order_lines`, `outbound_orders` | 주문 상태와 출고 진행률을 함께 표시 |
| 출고 상세 | `outbound_orders`, `outbound_order_lines`, `picking_tasks` | 작업 상태와 확정 수량을 분리 |
| 재고 상세 | `stock_snapshots`, `stock_ledger` | 현재고와 증감 원인을 같이 추적 |
| 배송 상세 | `shipments`, `waybills`, `delivery_tracking_events` | 송장 발급과 배송 추적 이벤트를 분리 |
| 반품 상세 | `returns`, `return_lines`, `stock_ledger` | 판정 결과가 재고 복구와 연결됨 |
| 연동 모니터링 | `interface_messages`, `interface_retry_logs` | 실패 메시지, 재시도 횟수, 재처리 이력을 표시 |

## 백엔드 API 관점 설명

API는 테이블을 직접 드러내기보다 업무 행위를 기준으로 만듭니다.

| API | 내부 처리 |
| --- | --- |
| `POST /orders` | 주문 헤더와 라인 생성, 중복 주문 검증 |
| `POST /orders/{id}/request-outbound` | 출고 헤더와 라인 생성, 재고 예약 |
| `POST /outbounds/{id}/confirm` | 출고 확정, 재고 원장 기록, 배송 준비 |
| `POST /shipments/{shipmentNo}/waybills` | 송장 발급(`waybills` 저장), 발급 멱등키 `request_key` 검증 |
| `POST /returns` | 반품 헤더와 라인 생성, 원주문 연결 |
| `POST /interfaces/{id}/retry` | 실패 메시지를 `READY`로 되돌리고 `retry_count` 초기화, `interface_retry_logs`에 `MANUAL_RETRY` 이력 기록 |

하나의 API가 여러 테이블을 갱신할 때는 트랜잭션 경계를 명확히 해야 합니다. 외부 API 호출까지 한 트랜잭션에 묶기보다는 내부 데이터 저장 후 outbox나 인터페이스 메시지로 비동기 처리하는 방식이 안정적입니다. 재처리 버튼은 직접 전송하지 않고 상태만 바꿉니다([재처리](../integration/retry.md)).

## 데이터베이스 테이블 관점 설명

주요 테이블 예시는 다음과 같습니다.

| 테이블 | 주요 컬럼 | 설명 |
| --- | --- | --- |
| `orders` | `id`, `order_no`, `order_status`, `customer_id`, `ordered_at` | 주문 헤더 |
| `order_lines` | `id`, `order_id`, `product_id`, `ordered_qty`, `canceled_qty` | 주문 상품 라인 |
| `outbound_orders` | `id`, `order_id`, `outbound_status`, `warehouse_id` | 출고 업무 헤더 |
| `outbound_order_lines` | `id`, `outbound_order_id`, `product_id`, `requested_qty`, `confirmed_qty` | 출고 상품 라인 |
| `stock_snapshots` | `product_id`, `warehouse_id`, `location_id`, `lot_no`, `stock_status`, `on_hand_qty`, `reserved_qty`, `picking_qty` | 현재고 스냅샷 |
| `stock_ledger` | `id`, `product_id`, `movement_type`, `qty`, `source_type`, `source_id` | 재고 증감 이력 |
| `shipments` | `id`, `shipment_no`, `outbound_order_id`, `delivery_status` | 배송 건(박스) |
| `waybills` | `id`, `courier_code`, `waybill_no`, `shipment_id`, `request_key` | 송장 |
| `returns` | `id`, `order_id`, `return_status`, `reason_code` | 반품 헤더 |
| `interface_messages` | `id`, `source_system`, `target_system`, `status`, `idempotency_key` | 연동 메시지 |

## 상태값 예시

상태 컬럼은 도메인별로 나눕니다.

| 테이블 | 상태 컬럼 | 상태 예시 |
| --- | --- | --- |
| `orders` | `order_status` | `RECEIVED`, `PAID`, `OUTBOUND_REQUESTED`, `OUTBOUND_COMPLETED`, `DELIVERED`, `CANCELED` ([주문 상태](../order-sales/order-status.md)) |
| `outbound_orders` | `outbound_status` | `REQUESTED`, `ALLOCATED`, `PICKING`, `PICKED`, `PACKED`, `CONFIRMED`, `CANCELED` |
| `shipments` | `delivery_status` | `WAYBILL_CREATED`, `PICKED_UP`, `IN_TRANSIT`, `DELIVERED` |
| `returns` | `return_status` | `REQUESTED`, `ARRIVED`, `INSPECTED`, `REFUNDED` |
| `interface_messages` | `status` | `READY`, `PROCESSING`, `SUCCESS`, `FAILED`, `RETRY_WAITING`, `SKIPPED_DUPLICATE`, `IGNORED` |

하나의 `status` 이름을 모든 테이블에 재사용하면 의미가 흐려집니다. `CONFIRMED`가 주문 확정인지, 출고 확정인지, 정산 확정인지 분명하지 않기 때문입니다. 그래서 주문에는 `CONFIRMED`를 쓰지 않고 출고확정을 `OUTBOUND_COMPLETED`로 표현하며, `CONFIRMED`는 출고(`outbound_status`)에서만 씁니다.

## 예외 상황

| 예외 | 테이블 설계 대응 |
| --- | --- |
| 주문이 부분 취소됨 | `order_lines.canceled_qty`와 상태 이력을 함께 기록 |
| 부분 출고 발생 | `outbound_order_lines.confirmed_qty`를 요청 수량과 분리 |
| 출고 확정 후 취소 | 원장 삭제 대신 반대 방향 재고 원장 기록 |
| 송장 중복 생성 | `waybills`의 `(courier_code, waybill_no)` 유니크와 발급 멱등키 `request_key` 유니크 |
| 외부 연동 실패 | `interface_messages.status`, `error_code`, `error_message`, `retry_count` 기록, 재처리 이력은 `interface_retry_logs` |
| 재고 수량 불일치 | `stock_snapshots`와 `stock_ledger` 합계 비교 가능하게 설계 |

## 실무에서 자주 생기는 문제

- 주문 테이블에 출고, 배송, 정산 컬럼이 계속 추가되어 테이블 의미가 흐려집니다.
- 문서 라인의 수량 컬럼 이름이 `qty` 하나뿐이라 주문 수량인지 확정 수량인지 알기 어렵습니다(증감 한 방향만 담는 수불부는 `qty`로 충분합니다).
- 현재고만 저장하고 원장을 남기지 않아 재고가 왜 바뀌었는지 추적하지 못합니다.
- 상태 변경 이력이 없어 운영자가 장애 원인을 찾지 못합니다.
- 외부 연동 요청과 응답 로그가 없어 택배사, ERP, WMS 중 어디서 실패했는지 알 수 없습니다.

## 설계 시 주의사항

테이블을 나눌 때는 "같은 생명주기를 갖는 데이터인가"를 기준으로 판단합니다. 주문과 출고는 연결되어 있지만 생명주기가 다릅니다. 주문은 취소될 수 있고, 출고는 창고 작업 단위로 쪼개질 수 있으며, 배송은 송장 단위로 다시 나뉠 수 있습니다.

삭제보다 취소 상태를 우선합니다. 이미 출고, 재고, 정산, 연동에 영향을 준 데이터는 물리 삭제하면 추적이 끊깁니다. 운영 화면에서는 숨기더라도 데이터는 상태와 이력으로 남겨야 합니다.

## 간단한 예시 테이블

```sql
CREATE TABLE stock_ledger (
  id BIGINT PRIMARY KEY,
  product_id BIGINT NOT NULL,
  warehouse_id BIGINT NOT NULL,
  location_id BIGINT NULL,
  lot_no VARCHAR(50) NOT NULL DEFAULT '-',
  stock_status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE',
  movement_type VARCHAR(30) NOT NULL,
  qty DECIMAL(18, 3) NOT NULL,
  source_type VARCHAR(30) NOT NULL,
  source_id BIGINT NOT NULL,
  reason_code VARCHAR(30) NULL,
  reversal_of_ledger_id BIGINT NULL,
  occurred_at TIMESTAMP NOT NULL,   -- 실물 발생 시각
  posting_date DATE NOT NULL,       -- 귀속 업무일자 (마감 기준)
  created_at TIMESTAMP NOT NULL
);
```

`interface_messages`의 정식 DDL(`seq_group`, `locked_by`, `error_code` 등 포함)은 [인터페이스 테이블](../integration/interface-table.md)에서 관리하고, 재처리 이력 `interface_retry_logs`는 [재처리](../integration/retry.md)를 따릅니다. 여기서는 중복 정의하지 않습니다.

## 관련 문서 링크

- [상태 설계](./status-design.md)
- [재고 수불부](../inventory/stock-ledger.md)
- [인터페이스 테이블](../integration/interface-table.md)
- [멱등성](../integration/idempotency.md)
- [출고 프로세스](../wms/outbound.md)
- [택배사 연동](../integration/courier.md)
- [재처리](../integration/retry.md)
