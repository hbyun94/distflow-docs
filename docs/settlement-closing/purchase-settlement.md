---
title: 매입 정산
description: 공급사 입고 실적을 기준으로 매입 금액을 확정하는 흐름
sidebar_label: 매입 정산
---

# 매입 정산

매입 정산은 공급사로부터 입고된 상품을 기준으로 지급해야 할 금액을 확정하는 업무입니다. 발주서는 "사겠다는 약속"일 뿐이고, 실제 지급 의무는 **입고확정 실적**에서 생깁니다. 매입 정산 결과는 매입 세금계산서 수취와 미지급금(채무), 지급 일정으로 이어집니다.

| 구분 | 발주 금액 | 입고 금액 | 매입 정산 금액 |
| --- | --- | --- | --- |
| 기준 | 발주 수량 × 발주 단가 | 입고확정 수량 × 적용 단가 | 입고 − 반품출고 ± 단가 보정 ± 장려금 |
| 시점 | 발주 확정 | WMS 입고확정 | 정산 기간 마감 후 |
| 용도 | 예산, 입고 예정 | 재고 원가 | 지급, 세금계산서 대사 |

## 왜 필요한가

- 발주 100개 중 95개만 들어오는 부족 입고, 105개가 들어오는 과입고가 흔합니다.
- 입고 후 불량 반품, 계약 단가 변경, 물량 장려금(리베이트)이 지급액을 바꿉니다.
- 공급사가 보낸 세금계산서 금액과 내부 입고 금액이 다르면 지급을 보류해야 합니다.

## 거래 형태별 정산 기준

| 형태 | 매입 발생 시점 | 정산 기준 |
| --- | --- | --- |
| 직매입 | 입고확정 | 입고 수량 × 매입 단가 |
| 위탁(특정)매입 | 판매 시점 | 판매 수량 × 공급가, 미판매분은 반품 |
| 수수료 매장(입점) | 판매 시점 | 판매금액 − 판매 수수료를 공급사에 지급 |

이 문서는 직매입 기준으로 설명합니다. 위탁·입점 형태는 판매 실적이 정산 원천이 되므로 [판매 정산](./sales-settlement.md)의 라인을 공급사 기준으로 재집계하는 구조가 됩니다.

## 업무 흐름

```mermaid
flowchart TD
  A["발주 확정"] --> B["입고확정(WMS)"]
  B --> C["매입 라인 생성"]
  D["공급사 반품출고"] --> E["매입 차감 라인"]
  C --> F["월 매입 집계"]
  E --> F
  F --> G["공급사 대사"]
  G --> H{"세금계산서 금액 일치?"}
  H -- "예" --> I["매입 확정"]
  H -- "아니오" --> J["차이 조정/보류"]
  J --> G
  I --> K["미지급금 등록/지급 예정"]
```

1. 입고확정 시점에 입고 라인 단위로 매입 라인을 만듭니다. 단가는 발주 단가를 기본으로 하되, 입고일에 유효한 계약 단가가 다르면 어느 쪽을 쓸지 정책으로 정합니다.
2. 불량·과입고 반품출고는 차감 라인으로 생성합니다.
3. 월 단위로 공급사별 집계표를 만들어 공급사와 대사합니다.
4. 매입 세금계산서(역발행 요청 또는 정발행 수취)와 금액을 맞춘 뒤 확정합니다.
5. 확정 금액이 미지급금으로 등록되고 지급 조건(예: 월말 마감 익월 말 지급)에 따라 지급 예정일이 계산됩니다.

## 계산 예시

발주 100개, 단가 12,000원(부가세 별도), 실제 입고 95개, 입고 후 불량 5개 반품인 경우입니다.

| 항목 | 수량 | 공급가액 | 세액 | 합계 |
| --- | --- | --- | --- | --- |
| 입고 | 95 | 1,140,000 | 114,000 | 1,254,000 |
| 불량 반품 | −5 | −60,000 | −6,000 | −66,000 |
| 정산 대상 | 90 | 1,080,000 | 108,000 | 1,188,000 |

```text
입고 공급가액 = 95 × 12,000 = 1,140,000
반품 공급가액 = 5 × 12,000 = 60,000
정산 공급가액 = 1,140,000 − 60,000 = 1,080,000
세액 = 1,080,000 × 10% = 108,000
지급 예정액 = 1,188,000
```

미입고된 5개는 매입이 아니며, 발주 잔량으로 남길지(추가 입고 대기) 발주 종결할지 결정합니다.

### 단가 소급 변경

7월 1일부터 단가가 12,000원에서 11,500원으로 인하하기로 7월 10일에 합의했고, 7월 1~9일 입고분 200개가 이미 12,000원으로 계산된 경우입니다.

```text
차액 = (11,500 − 12,000) × 200 = −100,000 (공급가액)
→ 원 입고 라인은 그대로, 단가 보정 라인(PRICE_ADJ) −100,000 추가
→ 7월 정산이 아직 확정 전이면 같은 정산에 포함, 확정 후면 다음 정산에 포함
```

### 장려금(리베이트)

월 매입액이 일정 기준을 넘으면 공급사가 일정 비율을 돌려주는 조건은 별도 라인(`REBATE`)으로 관리합니다. 장려금을 매입 단가에서 빼는지(매입 에누리), 별도 수익으로 보는지는 계약 내용과 회계 판단에 따라 다르므로 라인 유형을 분리해 두고 회계 계정 매핑은 설정으로 둡니다.

## DB 설계

```sql
CREATE TABLE purchase_settlement_lines (
  id BIGINT PRIMARY KEY,
  settlement_id BIGINT NULL,
  supplier_id BIGINT NOT NULL,              -- 공급사(partners.id)
  purchase_order_id BIGINT NULL,            -- 발주
  line_type VARCHAR(20) NOT NULL,           -- INBOUND / RETURN / PRICE_ADJ / REBATE
  source_type VARCHAR(30) NOT NULL,         -- INBOUND_LINE / RETURN_OUT_LINE / MANUAL
  source_id BIGINT NOT NULL,
  product_id BIGINT NULL,
  qty DECIMAL(18, 3) NOT NULL,
  unit_price DECIMAL(18, 2) NOT NULL,       -- 적용 단가 스냅샷
  supply_amount DECIMAL(18, 0) NOT NULL,    -- 공급가액(부호 포함)
  biz_date DATE NOT NULL,                   -- 입고확정일 / 반품출고일
  origin_period CHAR(7) NULL,
  UNIQUE (line_type, source_type, source_id),
  INDEX idx_psl_supplier (supplier_id, biz_date)
);

CREATE TABLE payables (
  id BIGINT PRIMARY KEY,
  settlement_id BIGINT NOT NULL,
  supplier_id BIGINT NOT NULL,
  amount DECIMAL(18, 0) NOT NULL,           -- 지급할 금액(부가세 포함)
  paid_amount DECIMAL(18, 0) NOT NULL DEFAULT 0,
  due_date DATE NOT NULL,                   -- 지급 예정일
  status VARCHAR(20) NOT NULL,              -- OPEN / PARTIAL / PAID / HOLD
  UNIQUE (settlement_id)
);
```

## API 설계

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| POST | `/purchase-settlements/generate` | 공급사·기간 기준 정산 생성 |
| POST | `/purchase-settlements/{id}/match-invoice` | 매입 세금계산서와 대사 |
| POST | `/purchase-settlements/{id}/confirm` | 확정 및 미지급금 등록 |
| POST | `/purchase-settlements/{id}/hold` | 지급 보류(사유 필수) |

```json
{
  "settlementId": 7812,
  "taxInvoiceApprovalNo": "20260731-41000000-12345678",
  "invoiceSupplyAmount": 1080000,
  "invoiceVatAmount": 108000,
  "result": "MATCHED"
}
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 세금계산서 금액이 1원~수원 다름 | 공급사는 라인별 절사, 내부는 합계 절사 | 허용 오차 정책 또는 공급사 기준으로 단수 보정 라인 |
| 입고확정 후 수량 정정 | 검수 오류 | 원 라인 유지, 수량 보정 라인 추가 |
| 과입고분 공급사가 회수 안 함 | 협의 지연 | 별도 보관 로케이션, 매입 확정에서 제외(보류) |
| 마감 후 입고 누락 발견 | WMS 확정 지연 | 다음 달 정산에 포함, `origin_period` 기록 |

## 개발 체크리스트

- [ ] 매입 라인은 입고확정 이벤트에서만 생성된다
- [ ] 적용 단가는 입고일 기준 유효 단가를 스냅샷으로 저장한다
- [ ] 단가 소급, 장려금은 원 라인 수정이 아닌 별도 라인이다
- [ ] 세금계산서 대사 실패 시 지급이 자동으로 보류된다
- [ ] 공급사별 정산서 출력물과 시스템 금액이 일치한다

## 관련 문서

- [입고 프로세스](../wms/inbound.md)
- [발주에서 입고까지](../ordering/ordering-to-inbound.md)
- [세금계산서](./tax-invoice.md)
- [미수금](./receivables.md)
- [ERP 정산](../erp/settlement.md)
