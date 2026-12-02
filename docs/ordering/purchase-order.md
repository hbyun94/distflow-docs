---
title: 발주서
description: 공급사에 전달되는 발주서의 구성과 상태 관리
sidebar_label: 발주서
---

# 발주서

발주서(PO, Purchase Order)는 공급사에 상품, 수량, 단가, 납기, 납품 장소를 요청하는 거래 문서입니다. ERP에서는 이후 입고 예정, 입고 검수, 매입 확정, 매입 정산의 기준 문서가 됩니다. 공급사에 전송된 뒤에는 회사와 공급사 모두가 같은 내용을 근거로 움직이므로, 내부 편의로 값을 덮어쓰면 안 됩니다.

## 발주서와 관련 문서 비교

| 문서 | 작성 주체 | 기준 수량 | 변경 가능성 |
| --- | --- | --- | --- |
| 발주서 | 구매 담당자 | 발주 수량 | 차수 변경으로만 |
| 공급사 납기 회신 | 공급사 | 공급사 확정 수량 | 공급사 재회신 |
| ASN(사전 출하 통지) | 공급사 | 실제 출하 수량 | 출하 건별 1회 |
| 입고 예정 | WMS | ASN 또는 발주 잔량 | 검수 전까지 |
| 입고확정 | WMS | 검수 수량 | 취소 수불로만 |

## 구성

발주서는 헤더와 라인으로 나뉩니다. 헤더는 거래 조건, 라인은 상품별 수량과 단가를 가집니다.

| 구분 | 주요 항목 |
| --- | --- |
| 헤더 | 발주 번호, 발주 유형, 공급사, 입고 창고, 발주일, 납기 희망일, 결제 조건, 통화, 차수 |
| 라인 | 상품, 발주 단위, 입수량, 발주 수량, 단가, 세금 구분, 라인 납기, 공급사 확정 수량, 입고 누계 |

## 상태 설계

```mermaid
stateDiagram-v2
  state "작성중" as DRAFT
  state "승인대기" as PENDING_APPROVAL
  state "승인완료" as APPROVED
  state "전송완료" as SENT
  state "공급사확정" as CONFIRMED
  state "부분입고" as PARTIALLY_RECEIVED
  state "입고완료" as RECEIVED
  state "마감" as CLOSED
  state "취소" as CANCELED
  [*] --> DRAFT
  DRAFT --> PENDING_APPROVAL: 상신
  PENDING_APPROVAL --> DRAFT: 반려
  PENDING_APPROVAL --> APPROVED: 승인
  APPROVED --> PENDING_APPROVAL: 수정 후 재상신
  APPROVED --> SENT: 공급사 전송
  SENT --> CONFIRMED: 납기 회신
  SENT --> PARTIALLY_RECEIVED: 회신 없이 일부 입고확정
  SENT --> RECEIVED: 회신 없이 전량 입고확정
  CONFIRMED --> PARTIALLY_RECEIVED: 일부 입고확정
  CONFIRMED --> RECEIVED: 전량 입고확정
  PARTIALLY_RECEIVED --> RECEIVED: 잔량 입고
  PARTIALLY_RECEIVED --> CLOSED: 잔량 마감
  RECEIVED --> CLOSED: 매입 확정 완료
  DRAFT --> CANCELED
  APPROVED --> CANCELED
  SENT --> CANCELED
  CONFIRMED --> CANCELED
```

| 상태 | 의미 | 허용 액션 |
| --- | --- | --- |
| `DRAFT` | 작성 중 | 자유 수정, 삭제, 상신 |
| `PENDING_APPROVAL` | 결재 진행 | 승인, 반려 |
| `APPROVED` | 내부 확정, 미전송 | 전송, 수정(수정 시 `PENDING_APPROVAL`로 재상신), 취소 |
| `SENT` | 공급사 전송 완료 | 차수 변경, 취소 요청, 입고 예정 생성·입고(납기 회신 없는 공급사) |
| `CONFIRMED` | 공급사가 수량·납기 회신 | 입고 예정 생성, 차수 변경 |
| `PARTIALLY_RECEIVED` | 일부 입고확정 | 잔량 입고, 잔량 마감, 수량 감소(입고 누계 이상) |
| `RECEIVED` | 전량 입고 | 매입 확정 대기 |
| `CLOSED` | 더 이상 입고 받지 않음 | 조회만 |
| `CANCELED` | 입고 없이 종료 | 조회만 |

납기 회신을 하지 않는 공급사(전화·메일 주문, 소규모 거래처)도 많으므로 `CONFIRMED`를 거치지 않고 `SENT`에서 바로 입고 상태로 갈 수 있어야 합니다. 이때 `confirmed_qty`는 NULL로 두고 입고 예정은 발주 잔량 기준으로 만듭니다.

헤더 상태는 라인 상태에서 파생됩니다. 라인 중 하나라도 입고가 있으면 `PARTIALLY_RECEIVED`이고, 모든 라인이 `RECEIVED`·`CLOSED`·`CANCELED` 중 하나이면 헤더를 종료 상태로 올립니다. 입고가 한 건이라도 생긴 발주는 `CANCELED`로 갈 수 없고, 잔량 마감(`CLOSED`)으로만 종료합니다.

## 수정 가능 범위

| 상태 | 수량 | 단가 | 납기 | 처리 방식 |
| --- | --- | --- | --- | --- |
| `DRAFT` | 가능 | 가능 | 가능 | 덮어쓰기 |
| `APPROVED` | 가능 | 가능 | 가능 | 덮어쓰기 후 `PENDING_APPROVAL`로 재상신(재승인) |
| `SENT`, `CONFIRMED` | 가능 | 제한 | 가능 | 차수(`revision_no`) 증가 후 재전송 |
| `PARTIALLY_RECEIVED` | 감소만, 입고 누계 이상 | 불가 | 가능 | 차수 증가, 단가는 매입 단가 조정으로 |
| `RECEIVED` 이후 | 불가 | 불가 | 불가 | 매입 보정 전표 |

차수 변경 시 이전 차수의 라인을 그대로 보존해야 공급사와 "어느 버전의 발주서 기준이냐"는 분쟁을 풀 수 있습니다.

## DB 설계

```sql
CREATE TABLE purchase_orders (
  id                BIGINT PRIMARY KEY,
  po_no             VARCHAR(30)  NOT NULL,          -- 발주 번호 (공급사 노출)
  po_type           VARCHAR(20)  NOT NULL,          -- PERIODIC, AD_HOC, URGENT, AUTO
  po_status         VARCHAR(30)  NOT NULL,          -- DRAFT ~ CLOSED, CANCELED
  supplier_id       BIGINT       NOT NULL,
  warehouse_id      BIGINT       NOT NULL,          -- 입고 창고
  order_date        DATE         NOT NULL,
  expected_date     DATE         NOT NULL,          -- 헤더 납기 희망일
  currency          CHAR(3)      NOT NULL DEFAULT 'KRW',
  payment_terms     VARCHAR(30)  NULL,              -- 월말 마감 익월 말 지급 등
  revision_no       INT          NOT NULL DEFAULT 0,
  total_amount      DECIMAL(18,2) NOT NULL DEFAULT 0,
  approved_by       VARCHAR(50)  NULL,
  approved_at       TIMESTAMP    NULL,
  sent_at           TIMESTAMP    NULL,
  version           INT          NOT NULL DEFAULT 0, -- 낙관적 락
  created_at        TIMESTAMP    NOT NULL,
  updated_at        TIMESTAMP    NOT NULL,
  UNIQUE (po_no)
);
CREATE INDEX idx_po_supplier_status ON purchase_orders (supplier_id, po_status, expected_date);

CREATE TABLE purchase_order_lines (
  id                BIGINT PRIMARY KEY,
  po_id             BIGINT       NOT NULL REFERENCES purchase_orders(id),
  line_no           INT          NOT NULL,
  product_id        BIGINT       NOT NULL,
  order_uom         VARCHAR(10)  NOT NULL,          -- 발주 단위 (BOX 등)
  units_per_uom     INT          NOT NULL,          -- 입수량 스냅샷
  ordered_qty       DECIMAL(18,3) NOT NULL,         -- 낱개 기준 발주 수량
  confirmed_qty     DECIMAL(18,3) NULL,             -- 공급사 확정 수량
  received_qty      DECIMAL(18,3) NOT NULL DEFAULT 0, -- 입고확정 누계
  canceled_qty      DECIMAL(18,3) NOT NULL DEFAULT 0,
  closed_qty        DECIMAL(18,3) NOT NULL DEFAULT 0, -- 잔량 마감 수량
  unit_price        DECIMAL(18,4) NOT NULL,         -- 발주 시점 단가 스냅샷
  tax_type          VARCHAR(10)  NOT NULL,          -- TAXABLE, EXEMPT, ZERO_RATE
  line_due_date     DATE         NOT NULL,
  line_status       VARCHAR(30)  NOT NULL,          -- OPEN, PARTIALLY_RECEIVED, RECEIVED, CLOSED, CANCELED
  UNIQUE (po_id, line_no),
  CHECK (received_qty + canceled_qty + closed_qty <= ordered_qty * 1.10) -- 초과입고 허용 상한
);
CREATE INDEX idx_pol_product_open ON purchase_order_lines (product_id, line_status);

CREATE TABLE purchase_order_revisions (
  id                BIGINT PRIMARY KEY,
  po_id             BIGINT       NOT NULL,
  revision_no       INT          NOT NULL,
  snapshot_json     JSON         NOT NULL,          -- 해당 차수 헤더+라인 전체
  change_reason     VARCHAR(100) NOT NULL,
  created_by        VARCHAR(50)  NOT NULL,
  created_at        TIMESTAMP    NOT NULL,
  UNIQUE (po_id, revision_no)
);
```

수량은 낱개 기준으로 저장하고 발주 단위와 입수량을 스냅샷으로 함께 둡니다. 상품 마스터의 입수량이 12에서 10으로 바뀌어도 이미 나간 발주서의 의미가 변하지 않아야 하기 때문입니다. 미입고 잔량은 `ordered_qty - received_qty - canceled_qty - closed_qty`로 계산하며, 재발주 계산의 입고 예정 재고 조회에 쓰이므로 `(product_id, line_status)` 인덱스를 둡니다. CHECK 제약의 1.10은 초과입고 허용률 예시이며 실제로는 공급사·상품군 설정값으로 애플리케이션에서 검증하는 경우가 많습니다.

## API 설계

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| `POST` | `/api/purchase-orders` | 발주서 작성 (`DRAFT`) |
| `POST` | `/api/purchase-orders/{id}/submit` | 결재 상신 |
| `POST` | `/api/purchase-orders/{id}/approve` | 승인 |
| `POST` | `/api/purchase-orders/{id}/send` | 공급사 전송 |
| `POST` | `/api/purchase-orders/{id}/revisions` | 차수 변경 |
| `POST` | `/api/purchase-orders/{id}/close-remaining` | 잔량 마감 |
| `POST` | `/api/purchase-orders/{id}/cancel` | 취소 (입고 0일 때만) |

```json
{
  "poNo": "PO-20261125-0012",
  "poType": "PERIODIC",
  "supplierId": 301,
  "warehouseId": 1,
  "expectedDate": "2026-12-01",
  "lines": [
    { "productId": 1001, "orderUom": "BOX", "unitsPerUom": 12, "orderedQty": 84, "unitPrice": 1500, "taxType": "TAXABLE" }
  ]
}
```

상태 변경 API는 `PATCH status`가 아니라 업무 액션으로 설계하고 `Idempotency-Key` 헤더를 받습니다. 대표 에러 코드는 `PO_INVALID_STATUS`(허용되지 않은 전이), `PO_QTY_BELOW_RECEIVED`(입고 누계보다 작게 감소), `PO_VERSION_CONFLICT`(동시 수정)입니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 발주서 100개 중 60개만 먼저 입고 | 분할 납품 | `PARTIALLY_RECEIVED`, 잔량 40개 유지 |
| 전송 후 담당자가 수량을 덮어씀 | 차수 관리 없음 | 전송 이후 수정은 차수 증가 + 재전송 강제 |
| 입고 중인데 발주 취소 | 상태 검증 누락 | 입고 누계가 0보다 크면 취소 거부, 잔량 마감 안내 |
| 같은 발주가 두 번 승인 | 더블 클릭, 재시도 | `version` 낙관적 락 + 멱등 키 |
| 공급사 단가 인상 통보 | 계약 단가 변경 | 미입고 라인만 차수 변경, 입고분은 매입 단가 조정 |

## 개발 체크리스트

- [ ] 헤더 상태가 라인 상태로부터 일관되게 파생되는가
- [ ] 전송 이후 변경이 차수로 기록되고 이전 차수 스냅샷이 남는가
- [ ] 입고가 시작된 발주의 취소를 막고 잔량 마감만 허용하는가
- [ ] 단가·입수량·발주 단위가 발주 시점 값으로 고정되는가
- [ ] 상태 변경 API가 멱등하고 동시 수정 충돌을 감지하는가

## 관련 문서 링크

- [입고 프로세스](../wms/inbound.md)
- [매입/매출](../erp/purchase-sales.md)
- [발주에서 입고까지](./ordering-to-inbound.md)
- [발주 프로세스](./ordering-process.md)
- [최소 주문 단위](./minimum-order-unit.md)
- [상태 설계](../dev-notes/status-design.md)
