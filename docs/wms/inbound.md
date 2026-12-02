---
title: 입고 프로세스
description: WMS 입고 예정, 검수, 적치, 입고확정의 기본 흐름
sidebar_label: 입고 프로세스
---

# 입고 프로세스

입고는 공급사나 다른 창고에서 들어온 상품을 검수하고 재고로 반영하는 과정입니다. 예정 수량과 실제 수량의 차이를 확인하고, 확정된 수량을 재고와 매입 기준으로 연결합니다. 유통 시스템에서 **입고확정은 재고 증가와 ERP 매입 실적의 공통 근거**이므로, 검수 수량·적치 수량·확정 수량을 섞지 않는 것이 설계의 출발점입니다.

| 용어 | 의미 | 원천 |
| --- | --- | --- |
| 발주 수량 | ERP 발주서의 주문 수량 | ERP `purchase_order_lines` |
| 예정 수량(ASN) | 공급사가 이번에 보낸다고 통지한 수량 | 공급사 ASN 또는 발주 잔량 |
| 검수 수량 | 현장에서 실제로 세고 판정한 수량 (양품/불량 구분) | PDA 스캔 |
| 적치 수량 | 로케이션에 실제로 올린 수량 | 적치 스캔 |
| 확정 수량 | 재고와 매입에 반영한 수량 | 입고확정 |

## 왜 필요한가

입고가 틀리면 이후 모든 숫자가 틀립니다. 과입고를 그대로 확정하면 매입 금액이 부풀고, 부족 입고를 예정 수량대로 확정하면 존재하지 않는 재고에 주문이 할당되어 결품 출고가 납니다. 또한 검수는 끝났지만 적치가 안 된 상품을 정상재고로 잡으면 피킹 지시가 빈 로케이션으로 나갑니다.

## 업무 흐름

```mermaid
flowchart TD
  A["ERP 발주 확정"] --> B["입고 예정 생성"]
  B --> C["ASN 수신·대사"]
  C --> D["차량 도착·하차"]
  D --> E["PDA 검수 스캔"]
  E --> F{"예정 대비 차이"}
  F -->|"일치"| G["적치 지시 생성"]
  F -->|"과·부족·불량"| H["차이 승인"]
  H --> G
  G --> I["적치 스캔"]
  I --> J["입고확정"]
  J --> K["stock_ledger 생성"]
  J --> L["ERP 매입 실적 전송"]
```

1. **입고 예정 생성**: ERP 발주 확정 시 발주 잔량 기준으로 `inbound_orders`를 만듭니다. 한 발주가 여러 번 나눠 입고될 수 있으므로 발주와 입고 예정은 1:N입니다.
2. **ASN 대사**: 공급사가 ASN(사전 출하 통지)을 보내면 발주 라인과 대사합니다. ASN 수량이 발주 잔량을 넘거나 발주에 없는 상품이 있으면 하차 전에 경고합니다. 공급사 협업 측면은 [발주에서 입고까지](../ordering/ordering-to-inbound.md)를 참고합니다.
3. **검수**: 작업자가 [입고 스캔](../pda/inbound-scan.md)으로 상품과 수량을 확인합니다. 박스 바코드(입수 24)를 스캔하면 기준단위로 환산해 24EA로 기록합니다. 유통기한 관리 상품은 로트와 유통기한을 함께 입력받고, 잔여 유통기한이 입고 허용 기준(예: 전체의 70%) 미만이면 불량(`DAMAGED`)이 아니라 보류(`HOLD`)로 검수 등록하고, 구매 담당 승인 시 정상 입고하거나 승인되지 않으면 반송합니다.
4. **차이 처리**: 과입고, 부족, 불량은 아래 규칙으로 분기합니다.
5. **적치 지시**: 양품은 [로케이션](./location.md) 적치 규칙으로 추천 로케이션을 정하고 `putaway_tasks`를 생성합니다. 불량은 불량 존, 검수 보류는 보류 존으로 보냅니다.
6. **입고확정**: 적치 완료 수량 기준으로 확정합니다. 확정 시 `stock_ledger`에 `INBOUND_CONFIRM`을 남기고 ERP 매입 실적 메시지를 outbox에 적재합니다.

## 과·부족·불량 입고 처리

| 유형 | 판정 기준 | 재고 처리 | 발주/매입 처리 |
| --- | --- | --- | --- |
| 부족 입고 | 검수 양품 `<` 예정 수량 | 검수 수량만 확정 | 잔량은 발주 미입고로 유지하거나 담당자가 잔량 종결 |
| 과입고(허용 범위 내) | 초과율 ≤ 허용률(예: 2%) | 초과분 포함 확정 | 발주 수량 초과분은 ERP 승인 후 매입 |
| 과입고(허용 초과) | 초과율 `>` 허용률 | 초과분은 HOLD 로케이션 | 반송 또는 추가 발주 생성 후 확정 |
| 불량 입고 | 파손, 오염 | `DAMAGED` 상태로 불량 존 적치 | 전량 매입 확정 후 불량분은 공급사 반품(`RETURN_TO_VENDOR`, 매입 반품 전표) |
| 유통기한 미달 | 잔여 유통기한 `<` 입고 허용 기준 | `HOLD` 상태로 보류 존 적치 | 승인 시 정상 입고·매입, 미승인 시 반송 (반송분은 확정·매입하지 않음) |
| 미등록 상품 | 발주에 없는 상품 | 예외 입고 HOLD | 구매 담당 승인 시 발주 추가, 아니면 반송 |

### 수치 예시

```text
발주 PO-2611-003 상품 A: 발주 120EA, 기입고 0
ASN: 120EA (5박스 × 24EA)
검수: 박스 5개 스캔 = 120EA 중 파손 3EA
  양품 117EA → 적치 117EA (AVAILABLE)
  불량   3EA → 불량 존 (DAMAGED), 공급사 반품 대상

입고확정 결과
  stock_ledger  INBOUND_CONFIRM  +117 (AVAILABLE)
                INBOUND_CONFIRM    +3 (DAMAGED)
  ERP 매입 실적  120EA × 단가 1,500 = 180,000원 (전량 매입 확정)
  발주 잔량      발주 120 - 입고확정 누계 120 = 0 → 발주 입고 완료

공급사 반품 출고 시
  stock_ledger  RETURN_TO_VENDOR   -3 (DAMAGED) → 불량 재고 0
  ERP 매입 반품  3EA × 1,500 = 4,500원 (매입 반품 전표)
  순매입         180,000 - 4,500 = 175,500원
  발주 잔량      0 유지 (반품은 입고 누계를 줄이지 않음, 재납품은 신규 발주 또는 교환으로 처리)
```

불량분은 매입 수량에서 빼지 않고 **전량 매입 확정 후 매입 반품으로 차감**하는 방식으로 통일합니다. 매입에서도 빼고 공급사 반품 전표도 만들면 같은 3EA가 두 번 차감됩니다. 재고 원장에도 실물 120EA가 들어온 사실을 남겨야 공급사 반품 출고(`RETURN_TO_VENDOR`) 시 재고가 음수로 떨어지지 않습니다.

## 상태 설계

```mermaid
stateDiagram-v2
  [*] --> PLANNED
  PLANNED --> ARRIVED: 차량 도착
  ARRIVED --> INSPECTING: 검수 시작
  INSPECTING --> INSPECTED: 검수 완료
  INSPECTED --> PUTAWAY: 적치 진행
  PUTAWAY --> CONFIRMED: 입고확정
  PLANNED --> CANCELED: 예정 취소
  CONFIRMED --> CONFIRM_CANCELED: 확정 취소
```

| 상태 | 재고 영향 | 수정 가능 항목 |
| --- | --- | --- |
| `PLANNED` | 없음 (입고 예정 수량으로만 표시) | 예정 수량, 입고일 |
| `INSPECTING` | 없음 | 검수 수량, 로트 |
| `INSPECTED` | 없음 (입고 대기 수량) | 차이 승인 |
| `PUTAWAY` | 없음 | 적치 로케이션 |
| `CONFIRMED` | `stock_ledger` 생성 | 수정 불가, 취소만 가능 |

검수 완료 즉시 재고를 올리는 방식도 있지만, 이 경우 검수대 로케이션(`INB-DOCK`)에 재고를 먼저 확정한 뒤 적치를 [재고 이동](./inventory-move.md)으로 처리해야 합니다. 대형 센터에서는 이 방식이 입고 리드타임을 줄여줍니다.

## DB 설계

```sql
CREATE TABLE inbound_orders (
  id              BIGINT PRIMARY KEY,
  inbound_no      VARCHAR(30)  NOT NULL UNIQUE,
  inbound_type    VARCHAR(20)  NOT NULL,   -- PURCHASE, TRANSFER, RETURN
  warehouse_id    BIGINT       NOT NULL,
  supplier_id     BIGINT       NULL,
  po_id BIGINT     NULL,       -- ERP 발주 연결
  asn_no          VARCHAR(40)  NULL,
  inbound_status  VARCHAR(20)  NOT NULL,
  expected_date   DATE         NOT NULL,
  confirmed_at    TIMESTAMP    NULL,
  erp_sync_status VARCHAR(20)  NOT NULL DEFAULT 'PENDING'
);

CREATE TABLE inbound_order_lines (
  id                BIGINT PRIMARY KEY,
  inbound_order_id  BIGINT NOT NULL,
  product_id        BIGINT NOT NULL,
  expected_qty      DECIMAL(18,3) NOT NULL,          -- 예정(ASN)
  inspected_good_qty DECIMAL(18,3) NOT NULL DEFAULT 0,
  inspected_bad_qty DECIMAL(18,3) NOT NULL DEFAULT 0,
  putaway_qty       DECIMAL(18,3) NOT NULL DEFAULT 0,
  confirmed_qty     DECIMAL(18,3) NOT NULL DEFAULT 0,
  variance_reason   VARCHAR(30)  NULL                -- SHORT, OVER, DAMAGED
);

CREATE TABLE putaway_tasks (
  id                  BIGINT PRIMARY KEY,
  inbound_order_line_id BIGINT NOT NULL,
  lot_no              VARCHAR(40) NOT NULL DEFAULT '-',
  stock_status        VARCHAR(20) NOT NULL,
  suggested_location_id BIGINT NOT NULL,
  actual_location_id  BIGINT NULL,             -- 작업자가 다른 곳에 적치하면 기록
  task_qty            DECIMAL(18,3) NOT NULL,
  task_status         VARCHAR(20) NOT NULL,    -- ASSIGNED, DONE, CANCELED
  worker_id           BIGINT NULL,
  completed_at        TIMESTAMP NULL
);
CREATE INDEX ix_putaway_tasks_line ON putaway_tasks (inbound_order_line_id);
```

검수 상세 이력은 `inbound_inspections`(스캔 1건당 1행)로 분리하면 PDA 재전송 시 `scan_id` 유니크 제약으로 중복을 걸러낼 수 있습니다.

## API 설계

| API | 역할 | 비고 |
| --- | --- | --- |
| `GET /api/inbounds/{id}` | 입고 예정과 검수 현황 조회 | 예정/검수/적치/확정 수량 분리 반환 |
| `POST /api/inbounds/{id}/scan` | PDA 검수 스캔 반영 | `scanId` 유니크, 박스 환산 |
| `POST /api/inbounds/{id}/variances/approve` | 과·부족·불량 차이 승인 | 관리자 권한 |
| `POST /api/putaway-tasks/{id}/complete` | 적치 완료 | 추천과 다른 로케이션이면 사유 필수 |
| `POST /api/inbounds/{id}/confirm` | 입고확정 처리 | 멱등키 필수 |
| `POST /api/inbounds/{id}/cancel-confirmation` | 입고확정 취소 | [확정 취소](./confirmation-cancel.md) 참고 |

```json
{
  "idempotencyKey": "INB-20261125-0012-CONFIRM",
  "confirmedBy": "manager-01",
  "lines": [
    { "lineId": 501, "confirmedQty": 117, "badQty": 3 }
  ]
}
```

| 에러 코드 | 의미 |
| --- | --- |
| `INB_PUTAWAY_INCOMPLETE` | 적치 미완료 태스크 존재 |
| `INB_VARIANCE_NOT_APPROVED` | 차이 승인 전 확정 시도 |
| `INB_OVER_RECEIPT_LIMIT` | 과입고 허용률 초과 |
| `INB_ALREADY_CONFIRMED` | 이미 확정됨 (같은 멱등키면 기존 결과 반환) |

## ERP 매입 연동

입고확정 트랜잭션 안에서는 WMS 내부 데이터(`inbound_orders`, `stock_ledger`, `stock_snapshots`)와 `interface_messages` 적재까지만 처리하고, ERP 전송은 별도 워커가 합니다. 전송 메시지에는 `inbound_no`, 발주 라인, 확정 수량, 불량 수량을 담고 멱등키는 `INBOUND_CONFIRM:{inbound_no}`로 고정합니다. ERP는 이 메시지로 매입 전표(재고 증가, 매입채무)를 만들며, 단가는 WMS가 아니라 ERP 발주 단가를 사용합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 예정보다 적게 도착 | 공급사 분할 출하 | 부족 수량을 발주 잔량으로 유지, 기한 경과 시 잔량 종결 |
| 예정에 없는 상품 도착 | 공급사 오출하 | 예외 입고 HOLD 후 승인 또는 반송 |
| 검수 후 파손 발견 | 적치 중 파손 | 확정 전이면 불량 수량으로 정정, 확정 후면 불량 이동 처리 |
| 입고확정 후 오류 발견 | 수량 오기입 | 원장 삭제가 아니라 취소 수불 또는 보정 수불 생성 |
| 같은 ASN 두 번 수신 | 공급사 재전송 | `asn_no` 유니크, 두 번째는 무시하고 로그만 |
| ERP 매입 전송 실패 | ERP 장애, 발주 마감 | 입고확정 유지, `erp_sync_status = FAILED` 후 재처리 |

## 개발 체크리스트

- [ ] 예정/검수/적치/확정 수량을 별도 컬럼으로 관리한다.
- [ ] 박스·팩 스캔 시 기준단위 환산을 서버에서 다시 계산한다.
- [ ] 과입고 허용률을 상품 또는 공급사 단위로 설정할 수 있다.
- [ ] 불량 수량은 `DAMAGED` 재고로 원장에 남긴다.
- [ ] 적치 미완료 상태에서 확정을 막거나, 검수대 로케이션 확정 방식으로 일관되게 설계했다.
- [ ] ERP 매입 전송은 outbox로 분리되고 멱등키가 고정되어 있다.

## 관련 문서 링크

- [입고 스캔](../pda/inbound-scan.md)
- [재고 수불부](../inventory/stock-ledger.md)
- [발주에서 입고까지](../ordering/ordering-to-inbound.md)
- [확정 취소](./confirmation-cancel.md)
- [로케이션](./location.md)
- [매입 정산](../settlement-closing/purchase-settlement.md)
