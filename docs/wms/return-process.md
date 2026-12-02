---
title: 반품 프로세스
description: 고객 반품과 공급사 반품이 WMS 재고에 반영되는 방식
sidebar_label: 반품 프로세스
---

# 반품 프로세스

반품은 이미 출고되었거나 입고된 상품을 되돌리는 업무입니다. 이 문서는 **WMS 관점의 반품**, 즉 반품 상품이 창고에 도착한 뒤 검수·등급 판정·재입고·폐기·반송까지를 다룹니다. 반품 접수, 회수, 환불, 정산 흐름은 [반품 프로세스(배송/반품)](../delivery-return/return-process.md)와 [반품 관리](../delivery-return/return-management.md)를 참고합니다.

| 구분 | 고객 반품 (Return Inbound) | 공급사 반품 (Return to Vendor) |
| --- | --- | --- |
| 방향 | 고객 → 창고 (재고 증가 후보) | 창고 → 공급사 (재고 감소) |
| 시작 | OMS 반품 접수 | 불량 입고, 유통기한 임박, 계약 반품 |
| WMS 작업 | 반품 입고, 검수, 등급 판정, 적치 | 반송 피킹, 패킹, 출고확정 |
| 원장 | `RETURN_INBOUND` (+) | `RETURN_TO_VENDOR` (-) |
| ERP 영향 | 매출 차감 (접수·판정·환불은 OMS) | 매입 차감(매입 반품) |

## 왜 필요한가

반품 상품은 정상 판매 가능, 포장만 훼손, 기능 불량, 폐기 대상처럼 상태가 다양합니다. 반품 수량을 그대로 정상재고에 더하면 불량품이 다시 출고되고, 반대로 전부 보류로 두면 판매 가능한 재고가 창고에 묶입니다. 또한 반품 검수 결과는 환불 금액과 공급사 청구의 근거가 되므로 사진과 판정 사유가 남아야 합니다.

## 업무 흐름

```mermaid
flowchart TD
  A["반품 접수 수신"] --> B["반품 입고 예정 생성"]
  B --> C["반품장 도착 스캔"]
  C --> D{"원주문 매칭"}
  D -->|"매칭"| E["검수·등급 판정"]
  D -->|"미매칭"| X["미확인 반품 HOLD"]
  X --> E
  E --> F{"등급"}
  F -->|"A"| G["정상 재입고"]
  F -->|"B"| H["리퍼·재포장 후 재입고"]
  F -->|"C"| I["불량 존 적치"]
  F -->|"D"| J["폐기 대기"]
  I --> K["공급사 반송"]
  G --> L["반품 입고확정"]
  H --> L
  I --> L
  J --> L
  L --> M["OMS 검수 결과·ERP 재고 실적 전송"]
```

1. **반품 입고 예정**: OMS 반품 접수(`return_requests`)를 받아 `inbound_orders.inbound_type = 'RETURN'`으로 예정을 만듭니다. 입고 구조를 재사용하면 검수·적치·확정 로직을 공유할 수 있습니다. 공통 흐름은 [입고 프로세스](./inbound.md)를 참고합니다.
2. **도착 스캔**: 회수 송장번호로 반품 예정을 찾습니다. 송장이 없거나 고객이 임의로 보낸 박스는 `UNIDENTIFIED` 반품으로 HOLD 로케이션에 두고 CS 확인을 기다립니다.
3. **검수**: [입고 스캔](../pda/inbound-scan.md) 화면을 반품 모드로 사용합니다. 상품 바코드, 수량, 포장 상태, 사용 흔적, 구성품 누락을 확인하고 사진을 첨부합니다.
4. **등급 판정 및 처분**: 아래 등급표로 처분 방법을 정합니다.
5. **반품 입고확정**: 등급별 로케이션 적치 후 확정합니다. 정상 재입고분만 `AVAILABLE`로 들어갑니다.

## 검수 등급과 처분

| 등급 | 판정 기준 | 재고 상태 | 로케이션 | 처분 |
| --- | --- | --- | --- | --- |
| A | 미개봉 또는 개봉했으나 새 상품과 동일 | `AVAILABLE` | 원래 피킹 셀 또는 반품 재입고 셀 | 정상 재판매 |
| B | 외박스 훼손, 구성품 정상 | `HOLD` | 재포장 대기 | 재포장 후 A로 상태 변경, 또는 할인 판매 |
| C | 기능 불량, 초기 불량 | `DAMAGED` | 불량 존 | 공급사 반송(매입 반품) 또는 수리 |
| D | 오염, 파손, 사용 흔적, 유통기한 경과 | `DAMAGED` | 폐기 대기 | 폐기(`DISPOSAL`) |

식품·화장품처럼 위생 관리 상품은 개봉 시 무조건 D등급으로 보내는 상품군 규칙을 둡니다. 판정 기준은 상품 카테고리별로 `return_grade_rules`에 두고, 작업자가 임의 등급을 고르지 않도록 체크 항목 응답으로 등급을 산출합니다.

### 수치 예시

```text
반품 RT-2611-0042 (원주문 ORD-2611-1830, 상품 B 5EA 출고)
반품 접수 4EA, 실제 도착 4EA

검수 결과   A 2EA, B 1EA, C 1EA
stock_ledger
  RETURN_INBOUND  +2  AVAILABLE   (A-04-1-07)
  RETURN_INBOUND  +1  HOLD        (RT-REPACK)
  RETURN_INBOUND  +1  DAMAGED   (DF-01-1-01)

OMS 판정·환불, ERP 매출 차감
  A·B 3EA 전액 환불, C 1EA 초기 불량 → 전액 환불 + 공급사 청구 (OMS 판정)
  ERP는 OMS 반품 매출 라인(음수)을 받아 매출 차감
  창고 총재고 증가 4EA, 가용재고 증가 2EA
```

C등급 1EA를 공급사로 반송하면 `RETURN_TO_VENDOR -1`이 생기고 ERP 매입 반품 전표가 만들어집니다. B등급을 재포장해 A로 전환할 때는 반품이 아니라 [재고 이동](./inventory-move.md)의 상태 변경 이동(`HOLD` → `AVAILABLE`)으로 처리합니다.

## 상태 설계

```mermaid
stateDiagram-v2
  [*] --> EXPECTED
  EXPECTED --> ARRIVED: 반품장 도착
  ARRIVED --> INSPECTING: 검수 시작
  INSPECTING --> INSPECTED: 등급 판정 완료
  INSPECTED --> CONFIRMED: 반품 입고확정
  ARRIVED --> UNIDENTIFIED: 원주문 미매칭
  UNIDENTIFIED --> INSPECTING: CS 매칭 완료
  EXPECTED --> CANCELED: 반품 철회
```

WMS 반품 입고 상태(`EXPECTED`, `ARRIVED`, `UNIDENTIFIED`, `INSPECTING`, `INSPECTED`, `CONFIRMED`, `CANCELED`)는 OMS 반품 상태(`REQUESTED`, `PICKUP_REQUESTED`, `PICKED_UP`, `ARRIVED`, `INSPECTED`, `APPROVED`, `REJECTED`, `REFUNDED`, `EXCHANGE_REQUESTED`, `CLOSED`, `WITHDRAWN`)와 별개입니다. OMS 상태 정의는 [반품 프로세스(배송/반품)](../delivery-return/return-process.md#반품-상태값)를 따릅니다. WMS는 도착·`INSPECTED`·`CONFIRMED` 시점에 이벤트를 OMS로 보내 OMS의 `ARRIVED`, `INSPECTED`를 갱신하고, 반품 판정(귀책·환불 범위)과 환불은 OMS가, 매출 차감은 ERP가 처리합니다.

## DB 설계

```sql
CREATE TABLE return_inspections (
  id                 BIGINT PRIMARY KEY,
  return_request_line_id BIGINT NOT NULL,  -- OMS 반품 라인
  inbound_order_line_id  BIGINT NOT NULL,  -- WMS 반품 입고 라인
  product_id         BIGINT NOT NULL,
  lot_no             VARCHAR(50) NOT NULL DEFAULT '-',
  inspected_qty      DECIMAL(18,3) NOT NULL,
  grade              CHAR(1)     NOT NULL,     -- A, B, C, D
  disposition        VARCHAR(20) NOT NULL,     -- RESTOCK, REPACK, RTV, DISPOSE
  stock_status       VARCHAR(20) NOT NULL,     -- AVAILABLE, HOLD, DAMAGED
  location_id        BIGINT      NOT NULL,
  defect_reason_code VARCHAR(30) NULL,
  photo_urls         TEXT        NULL,
  inspected_by       BIGINT      NOT NULL,
  inspected_at       TIMESTAMP   NOT NULL
);
CREATE INDEX ix_return_insp_req_line ON return_inspections (return_request_line_id);

CREATE TABLE disposal_orders (               -- 폐기 문서
  id             BIGINT PRIMARY KEY,
  disposal_no    VARCHAR(30) NOT NULL UNIQUE,
  warehouse_id   BIGINT      NOT NULL,
  disposal_status VARCHAR(20) NOT NULL,       -- REQUESTED, APPROVED, DISPOSED
  approved_by    BIGINT      NULL,
  disposed_at    TIMESTAMP   NULL,
  certificate_url TEXT       NULL             -- 폐기 업체 증빙
);
```

한 반품 라인이 여러 등급으로 나뉠 수 있으므로 `return_inspections`는 반품 라인과 1:N입니다. 원장에는 `source_type = 'RETURN'`, `source_id` = `return_inspections.id`로 연결해 등급별 재고 증가를 추적합니다.

## API 설계

| API | 역할 |
| --- | --- |
| `POST /api/returns/arrivals` | 회수 송장 스캔으로 반품 예정 매칭 |
| `POST /api/returns/{id}/inspections` | 등급 판정 결과 등록 (라인별 다건) |
| `POST /api/returns/{id}/confirm` | 반품 입고확정, 원장 생성 |
| `POST /api/disposals` | 폐기 요청 생성 (D등급 재고 선택) |
| `POST /api/rtv-orders` | 공급사 반송 출고 요청 생성 |

```json
{
  "idempotencyKey": "RT-2611-0042-INSPECT",
  "lines": [
    { "returnLineId": 9001, "grade": "A", "qty": 2, "locationCode": "A-04-1-07" },
    { "returnLineId": 9001, "grade": "B", "qty": 1, "locationCode": "RT-REPACK" },
    { "returnLineId": 9001, "grade": "C", "qty": 1, "locationCode": "DF-01-1-01",
      "defectReason": "POWER_FAIL" }
  ]
}
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 접수 수량보다 많이 도착 | 고객 착오, 다른 주문 상품 동봉 | 초과분은 별도 미확인 반품으로 분리 |
| 다른 상품 도착 | 오반품, 바꿔치기 | 원주문 상품과 불일치 등급, CS에 사진과 함께 통보 |
| 원주문 출고 수량보다 반품 많음 | 중복 반품 접수 | 원출고 수량 - 기반품 수량 한도로 검증 |
| 반품 입고확정 후 등급 오판 | 검수 실수 | 반품 취소가 아니라 상태 변경 이동으로 정정 |
| 폐기 후 환불 분쟁 | 증빙 부족 | 사진·판정 이력 보관 기간을 환불 분쟁 기간 이상으로 |
| 마감 이후 반품 입고 | 전월 출고분 반품 | 당월 반품으로 처리, 원출고 취소로 처리하지 않음 |

## 개발 체크리스트

- [ ] 반품 입고는 입고 문서 구조를 재사용하되 `inbound_type = 'RETURN'`으로 구분한다.
- [ ] 등급은 체크 항목 응답으로 산출하고 사진을 첨부할 수 있다.
- [ ] 등급별로 재고상태와 로케이션이 자동 결정된다.
- [ ] 원출고 수량 대비 누적 반품 수량을 검증한다.
- [ ] 폐기는 승인과 증빙을 거쳐 `DISPOSAL` 원장으로 남는다.
- [ ] 검수 결과는 OMS 판정·환불에, 재고 실적은 ERP(고객 반품은 매출 차감, 공급사 반송은 매입 반품)에 각각 전달한다.

## 관련 문서 링크

- [매입/매출](../erp/purchase-sales.md)
- [재고 조정](../inventory/adjustment.md)
- [확정 취소](./confirmation-cancel.md)
- [반품 프로세스(배송/반품)](../delivery-return/return-process.md)
- [환불 프로세스](../delivery-return/refund-process.md)
- [입고 스캔](../pda/inbound-scan.md)
