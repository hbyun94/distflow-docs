---
title: 반품 프로세스
description: 반품 접수, 회수, 창고 도착, 검수, 재고 복구, 교환, 환불, 정산 반영 흐름
sidebar_label: 반품 프로세스
---

# 반품 프로세스

반품은 이미 출고되었거나 배송된 상품이 다시 창고나 매장으로 돌아오는 업무 흐름입니다. 취소가 주문 이행 전 중단이라면, 반품은 출고·배송 이후의 회수와 검수, 재고·정산 보정까지 포함합니다. 이 문서는 **OMS·TMS 관점의 반품**(접수, 회수, 판정, 환불 연결)을 다루고, 창고 도착 이후의 검수·등급 판정·적치는 [WMS 반품 프로세스](../wms/return-process.md)에서 다룹니다.

<div className="warning-box">
  <strong>주의사항</strong>
  <p>배송 중이거나 배송 완료된 주문은 단순 취소로 처리하지 않는 것이 안전합니다. 상품 회수 여부, 반품 검수 결과, 환불 가능 금액이 확인되어야 하기 때문입니다.</p>
</div>

## 반품과 취소의 차이

| 구분 | 취소 | 반품 |
| --- | --- | --- |
| 시점 | 출고·배송 전 중심 | 출고·배송 후 중심 |
| 재고 영향 | 예약 해제 또는 출고 취소 | 회수 후 검수 결과에 따라 복구 |
| 정산 영향 | 결제 취소 중심 | 환불, 배송비, 수수료 보정 |
| 물류 업무 | 출고 중단 | 회수, 입고, 검수 |

## 시스템별 역할 분리

| 단계 | 담당 | 산출물 |
| --- | --- | --- |
| 반품 접수·가능 여부 검증 | OMS | `return_requests`, `return_request_lines` |
| 회수 송장 발급·회수 추적 | TMS | `return_pickups`, 회수용 `waybills` |
| 반품 입고·검수·등급 판정 | WMS | `return_inspections`, `stock_ledger` |
| 반품 판정(귀책·환불 범위 확정) | OMS | 판정 결과, 차감 배송비 |
| 환불 실행 | OMS·PG | `refunds`, `refund_transactions` |
| 매출 차감·정산 | ERP | 반품 매출 라인 |

WMS는 "무엇이 몇 개, 어떤 상태로 도착했는가"까지 책임지고, 그 결과로 얼마를 돌려줄지는 OMS가 결정합니다. 검수 등급과 환불 판정을 한 시스템에 섞으면 창고 작업자가 금액 판단까지 떠안게 됩니다.

## 실제 업무 흐름

```mermaid
flowchart TD
  A["반품 접수"] --> B["원주문·출고 이력 확인"]
  B --> C["반품 가능 수량 검증"]
  C --> D["회수 접수"]
  D --> E["택배사 회수"]
  E --> F["창고 도착"]
  F --> G["WMS 검수·등급 판정"]
  G --> H["OMS 반품 판정"]
  H -->|"승인"| I{"처리 유형"}
  H -->|"거절"| R["고객 반송"]
  I -->|"환불"| K["환불 처리"]
  I -->|"교환"| L["교환 출고 요청"]
  G --> S["재고 반영"]
  K --> M["정산 반영"]
  L --> M
```

1. **접수**: 고객, 상담원, 외부몰 클레임 수집으로 접수합니다. 사유 코드와 반품 수량을 라인 단위로 받습니다.
2. **가능 여부 검증**: 사유별 반품 기한, 상품군 제외 규칙, 반품 가능 수량을 확인합니다. 기한은 일괄 "배송완료 후 7일"이 아니라 사유 코드별로 검증합니다. 단순 변심은 수령 후 7일, 상품 하자·표시광고와 다른 경우는 전자상거래법상 수령 후 3개월 또는 그 사실을 안 날부터 30일 이내입니다(적용 범위는 법무 확인 필요). 사유별 기한 값은 [반품 관리](./return-management.md)의 사유 코드 테이블에 둡니다.
3. **회수**: TMS가 택배사에 회수를 접수하고 회수 송장을 받습니다. 고객이 직접 발송하는 경우 고객이 입력한 송장을 등록합니다. 회수 API는 [택배사 연동](../integration/courier.md)을 따릅니다.
4. **입고 검수**: WMS가 회수 송장으로 반품 예정을 찾아 검수하고 등급별로 재고에 반영합니다.
5. **판정**: OMS가 검수 결과와 접수 사유를 비교해 귀책과 환불 범위를 확정합니다. 고객은 "불량"으로 접수했는데 검수 결과가 정상이면 귀책이 고객으로 바뀌고 배송비 차감이 달라집니다.
6. **환불·재고 반영**: 환불은 [환불 프로세스](./refund-process.md), 교환은 [교환 프로세스](./exchange-process.md)로 넘어갑니다.

## 반품 상태값

```mermaid
stateDiagram-v2
  [*] --> REQUESTED
  REQUESTED --> PICKUP_REQUESTED: 회수 접수
  REQUESTED --> WITHDRAWN: 고객 철회
  PICKUP_REQUESTED --> PICKED_UP: 택배사 회수
  PICKUP_REQUESTED --> WITHDRAWN: 회수 전 철회
  PICKED_UP --> ARRIVED: 창고 도착
  ARRIVED --> INSPECTED: WMS 검수 결과 수신
  INSPECTED --> APPROVED: 반품 판정 승인
  INSPECTED --> REJECTED: 반품 거절
  APPROVED --> REFUNDED: 환불 완료
  APPROVED --> EXCHANGE_REQUESTED: 교환 출고 요청
  REJECTED --> CLOSED: 고객 반송
  REFUNDED --> CLOSED
  EXCHANGE_REQUESTED --> CLOSED
```

WMS 반품 입고 상태(`EXPECTED`, `ARRIVED`, `UNIDENTIFIED`, `INSPECTING`, `INSPECTED`, `CONFIRMED`, `CANCELED`)와 OMS 반품 상태는 별개입니다([반품 입고(WMS)](../wms/return-process.md) 참고). OMS의 `ARRIVED`, `INSPECTED`는 WMS 이벤트를 받아 바뀝니다.

## 반품 관리번호와 원주문 연결

반품 관리번호는 고객이 보낸 상품이 어떤 원주문, 어떤 상품, 어떤 사유와 연결되는지 추적하는 번호입니다. 번호 체계와 사유 코드는 [반품 관리](./return-management.md)에서 다룹니다. 반품은 원주문 라인과 반드시 연결되어야 합니다.

| 데이터 | 설명 |
| --- | --- |
| `original_order_id` | 원주문 |
| `original_order_line_id` | 원주문 상품 라인 |
| `original_shipment_id` | 원배송 건(부분 배송이면 어느 송장인지) |
| `return_request_id` | 반품 접수 |
| `return_management_no` | 반품 관리번호 |
| `return_reason_code` | 반품 사유 |
| `inspection_result` | 정상, 불량, 폐기, 보류 |

## 반품 가능 수량

중복 접수와 과다 반품을 막으려면 접수 시점에 라인별 한도를 계산합니다.

```text
반품 가능 수량 = 배송완료 수량 - 반품 완료 수량 - 진행 중 반품 수량

라인 상품 A: 배송완료 5, 반품 완료 1, 진행 중(PICKED_UP) 2
반품 가능 수량 = 5 - 1 - 2 = 2
→ 3개 반품 접수 요청은 거부, 2개까지 허용
```

진행 중 반품에는 `WITHDRAWN`, `REJECTED`, `CLOSED`를 제외한 모든 상태를 포함합니다. 같은 라인에 동시 접수가 들어올 수 있으므로 원주문 라인 행을 잠근 뒤 계산합니다.

## 재고와 정산 영향

```mermaid
flowchart LR
  A["반품 검수 완료"] --> B{"등급"}
  B -->|"정상"| C["가용 재고 증가"]
  B -->|"불량"| D["불량 재고 증가"]
  B -->|"폐기"| E["폐기 이력"]
  C --> F["환불 판정"]
  D --> F
  E --> F
  F --> G["매출 차감·배송비·수수료 보정"]
```

재고 반영은 WMS 반품 입고확정 시 `stock_ledger`에 `RETURN_INBOUND`로 남고, 환불 완료 여부와 무관하게 진행됩니다. 마감된 달의 출고분이 반품되면 원출고를 취소하지 않고 당월 반품으로 처리합니다([매출 정산](../settlement-closing/sales-settlement.md)).

## DB 설계

```sql
CREATE TABLE return_requests (
  id                   BIGINT PRIMARY KEY,
  return_management_no VARCHAR(30)  NOT NULL,   -- RT-2611-0042
  request_type         VARCHAR(20)  NOT NULL,   -- RETURN, EXCHANGE
  original_order_id    BIGINT       NOT NULL,
  return_status        VARCHAR(30)  NOT NULL,
  requested_reason_code VARCHAR(30) NOT NULL,   -- 고객 접수 사유
  confirmed_reason_code VARCHAR(30) NULL,       -- 판정 후 확정 사유
  fault_party          VARCHAR(20)  NULL,       -- CUSTOMER, SELLER, COURIER
  pickup_method        VARCHAR(20)  NOT NULL,   -- COURIER_PICKUP, CUSTOMER_SEND
  requested_at         TIMESTAMP    NOT NULL,
  version              INT          NOT NULL DEFAULT 0,
  UNIQUE (return_management_no)
);

CREATE TABLE return_request_lines (
  id                     BIGINT PRIMARY KEY,
  return_request_id      BIGINT        NOT NULL,
  original_order_line_id BIGINT        NOT NULL,
  original_shipment_id   BIGINT        NULL,
  product_id             BIGINT        NOT NULL,
  requested_qty          DECIMAL(18,3) NOT NULL,
  received_qty           DECIMAL(18,3) NOT NULL DEFAULT 0, -- WMS 도착 수량
  approved_qty           DECIMAL(18,3) NOT NULL DEFAULT 0  -- 판정 승인 수량
);
CREATE INDEX idx_rrl_order_line ON return_request_lines (original_order_line_id);

CREATE TABLE return_pickups (
  id                BIGINT PRIMARY KEY,
  return_request_id BIGINT       NOT NULL,
  courier_code      VARCHAR(20)  NOT NULL,
  waybill_no        VARCHAR(40)  NULL,          -- 회수 송장
  pickup_seq        INT          NOT NULL,      -- 재회수 차수
  pickup_status     VARCHAR(20)  NOT NULL,      -- REQUESTED, PICKED_UP, FAILED
  UNIQUE (return_request_id, pickup_seq)
);
```

회수 실패 후 재접수하면 `pickup_seq`가 늘어난 행이 추가됩니다. 회수 송장만으로 반품을 식별하지 않고 항상 반품 관리번호를 기준으로 연결합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 회수 완료 후 장기 미도착 | 택배사 분실, 다른 센터 도착 | 회수 송장 추적, N일 초과 시 택배사 사고 접수 |
| 접수 수량과 도착 수량 불일치 | 고객 일부 미발송 | `received_qty` 기준으로 판정, 차이는 고객 안내 |
| 환불 완료 후 재고 미반영 | WMS 입고확정 누락 | 환불과 재고 반영을 별도 상태로 감시 |
| 외부몰에서 반품 완료 처리 | 몰이 자체 환불 | 클레임 수집으로 내부 상태 동기화, 환불 실행 생략 |
| 반품 거절 후 고객 반송 | 사용 흔적, 기한 초과 | 반송 출고 생성, 반송 배송비 정책 적용 |
| 원주문 라인 미연결 | 수기 접수 | 접수 시 라인 선택 필수, 미연결 반품은 판정 불가 |

## 개발 체크리스트

- [ ] 반품 라인이 원주문 라인과 원배송 건에 연결되는가
- [ ] 반품 가능 수량을 진행 중 반품까지 포함해 검증하는가
- [ ] 접수 사유와 판정 후 확정 사유를 분리 저장하는가
- [ ] WMS 검수 등급과 OMS 환불 판정의 책임이 분리되어 있는가
- [ ] 회수 재접수 차수와 회수 송장 이력이 남는가
- [ ] 환불 완료와 재고 반영을 각각 추적하는가

## 관련 문서

- [반품 관리](./return-management.md)
- [환불 프로세스](./refund-process.md)
- [교환 프로세스](./exchange-process.md)
- [재고 수불부](../inventory/stock-ledger.md)
- [매출 정산](../settlement-closing/sales-settlement.md)
- [WMS 반품 프로세스](../wms/return-process.md)
