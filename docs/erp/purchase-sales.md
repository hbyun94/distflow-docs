---
title: 매입/매출
description: ERP에서 매입과 매출을 확정하고 정산 기준으로 연결하는 흐름
sidebar_label: 매입/매출
---

# 매입/매출

매입은 공급사로부터 상품을 구매한 거래이고, 매출은 고객이나 매장에 상품을 판매한 거래입니다. 유통 ERP에서는 WMS 입고 실적과 출고 실적, POS 판매 데이터가 매입/매출 확정의 기준이 됩니다. 핵심은 **물류 실적이 곧바로 전표가 되지 않는다**는 점입니다. 실적은 확정 후보가 되고, 검증을 통과한 후보만 전표로 남습니다.

## 실적, 확정 후보, 확정, 전표

| 단계 | 의미 | 데이터 예시 | 수정 가능 여부 |
| --- | --- | --- | --- |
| 실적 | 물류·판매 현장에서 일어난 사실 | 입고확정 100 EA, 출고확정 50 EA | 원천 시스템에서 확정 취소로만 정정 |
| 확정 후보 | 실적에 단가·세금을 붙인 금액 초안 | 100 EA × 20,000원 | 단가·세금 수정 가능 |
| 확정 | 담당자 또는 규칙이 금액을 승인 | 매입 2,000,000원 확정 | 수정 불가, 역분개로 정정 |
| 전표 | 회계 계정으로 분개된 결과 | 상품 / 외상매입금 | 마감 후 정정 전표만 허용 |

후보 단계를 두는 이유는 실적과 금액의 확정 시점이 다르기 때문입니다. 입고는 오늘 끝났지만 공급사 세금계산서가 다음 주에 오거나, 출고는 끝났지만 외부몰 취소 확인이 남아 있는 경우가 흔합니다.

## 매입 흐름

```mermaid
flowchart LR
  A["발주"] --> B["입고 예정"]
  B --> C["WMS 입고확정"]
  C --> D["매입 후보 생성"]
  D --> E["단가/세금 검증"]
  E --> F["매입 확정"]
  F --> G["매입 정산"]
```

매입 후보는 `po_line_id` 기준으로 발주 단가를 가져와 만듭니다. 검증 단계에서는 발주 단가와 공급사 청구 단가, 입고 수량과 청구 수량을 비교하는 **3-way 매칭**(발주·입고·청구)을 수행합니다. 차이가 허용 오차 이내면 자동 확정하고, 넘으면 보류합니다.

## 매출 흐름

```mermaid
flowchart LR
  A["주문 또는 POS 판매"] --> B["결제 확인"]
  B --> C["출고확정 또는 판매확정"]
  C --> D["매출 후보 생성"]
  D --> E["취소/반품 검증"]
  E --> F["매출 확정"]
  F --> G["매출 정산"]
```

`confirmation_candidates` 는 매출 흐름 **출고확정·반품 실적(WMS) → `sales_confirmation_lines`(OMS, 매출 확정) → ERP `confirmation_candidates` → `vouchers`(전표)** 에서 ERP가 전표를 만들기 전에 두는 대기 행입니다. 매출 후보는 OMS가 [판매 확정](../order-sales/sales-confirmation.md)한 라인을 받아 만들고, 원천 키(`source_type`, `source_id` = 출고 라인·반품 라인)와 `order_line_id` 를 그대로 이어받습니다. 이커머스와 B2B 주문 모두 같은 확정 라인을 거치며, 거래처·채널 단위 정산서는 [정산 개요](../settlement-closing/settlement.md)의 `settlements` + `settlement_lines` 로 따로 집계합니다.

## 금액 계산 기준

| 항목 | 확인 기준 |
| --- | --- |
| 수량 | 입고확정 수량, 출고확정 수량, 판매 수량 |
| 단가 | 적용일 기준 매입가 또는 판매가 |
| 할인 | 쿠폰, 프로모션, 거래처 할인 |
| 세금 | 과세, 면세, 영세율 |
| 보정 | 취소, 반품, 단가 조정 |

단가는 확정 시점이 아니라 **거래 시점** 기준으로 조회합니다. 매입은 발주 시 확정한 단가(발주 라인 스냅샷)가 기본이고, 계약상 입고일 단가를 적용하는 공급사만 정책으로 입고일 기준 유효 단가를 씁니다. 매출은 주문일 기준 판매가입니다. 확정 배치가 월초에 돌면서 바뀐 단가를 적용해 버리는 실수가 자주 발생합니다. 후보 생성 시 단가를 스냅샷으로 저장해 두면 이 문제를 피할 수 있습니다.

## 자동 분개 예시

계속기록법(출고 시점마다 매출원가를 인식)을 기준으로 한 일반적인 분개입니다. 실제 계정과목과 분개 규칙은 회사 회계 정책에 따릅니다.

**매입**: 상품 100 EA를 공급가 20,000원에 입고, 부가세 10%

| 차변 | 금액 | 대변 | 금액 |
| --- | --- | --- | --- |
| 상품 | 2,000,000 | 외상매입금 | 2,200,000 |
| 부가세대급금 | 200,000 | | |

**매출**: 그중 50 EA를 공급가 30,000원에 거래처로 출고

| 차변 | 금액 | 대변 | 금액 |
| --- | --- | --- | --- |
| 외상매출금 | 1,650,000 | 상품매출 | 1,500,000 |
| | | 부가세예수금 | 150,000 |
| 상품매출원가 | 1,000,000 | 상품 | 1,000,000 |

```text
매입 공급가 = 100 × 20,000 = 2,000,000 / 부가세 = 200,000 / 외상매입금 = 2,200,000
매출 공급가 =  50 × 30,000 = 1,500,000 / 부가세 = 150,000 / 외상매출금 = 1,650,000
매출원가   =  50 × 20,000 = 1,000,000 (이동평균 단가 20,000 가정)
기말 상품  =  2,000,000 − 1,000,000 = 1,000,000 (50 EA)
```

**반품**: 매출 50 EA 중 5 EA 반품 입고 시에는 원 전표를 수정하지 않고 반대 분개를 만듭니다. 상품매출 150,000원·부가세예수금 15,000원을 차변으로, 외상매출금 165,000원을 대변으로 기록하고, 원가 쪽은 상품 100,000원 / 상품매출원가 100,000원으로 되돌립니다. 회사 정책에 따라 상품매출을 직접 차감하지 않고 매출환입및에누리 계정을 사용하기도 합니다. 반품에 따른 수정세금계산서 처리는 [세금계산서](../settlement-closing/tax-invoice.md)를 참고합니다.

분개 규칙은 코드에 하드코딩하지 않고 `거래 유형 × 과세 구분 → 차변/대변 계정` 매핑 테이블로 관리합니다. 면세 상품이면 부가세 라인이 빠지고, 영세율이면 세액 0원 라인을 남기는 식으로 조합이 늘어나기 때문입니다.

## DB 설계

```sql
CREATE TABLE confirmation_candidates (
  id              BIGINT PRIMARY KEY,
  biz_type        VARCHAR(10)  NOT NULL,          -- PURCHASE / SALES
  partner_id      BIGINT       NOT NULL,
  product_id      BIGINT       NOT NULL,
  source_type     VARCHAR(30)  NOT NULL,          -- INBOUND_LINE / OUTBOUND_LINE / POS_SALE / RETURN_LINE
  source_id       BIGINT       NOT NULL,
  po_line_id      BIGINT       NULL,              -- 매입일 때 발주 라인
  order_line_id   BIGINT       NULL,              -- 매출일 때 주문 라인
  qty             DECIMAL(18,3) NOT NULL,         -- 반품은 음수
  unit_price      DECIMAL(18,2) NOT NULL,         -- 거래 시점 단가 스냅샷
  supply_amount   DECIMAL(18,0) NOT NULL,
  vat_amount      DECIMAL(18,0) NOT NULL,         -- 라인 계산 참고값, 확정 세액은 세금계산서 합계 기준
  tax_type        VARCHAR(10)  NOT NULL,          -- TAXABLE / EXEMPT / ZERO_RATE
  status          VARCHAR(20)  NOT NULL,          -- CANDIDATE / HOLD / CONFIRMED / EXCLUDED
  hold_reason     VARCHAR(30)  NULL,              -- PRICE_MISMATCH / NO_INVOICE ...
  posting_date    DATE         NOT NULL,          -- 실적의 업무 귀속일(입고확정일, 출고확정일)
  voucher_id      BIGINT       NULL,              -- 확정 후 생성된 전표
  UNIQUE (source_type, source_id)                 -- 같은 실적으로 후보 중복 생성 방지
);

CREATE INDEX idx_cc_status ON confirmation_candidates (biz_type, status, posting_date);

CREATE TABLE vouchers (
  id              BIGINT PRIMARY KEY,
  voucher_no      VARCHAR(30)  NOT NULL,
  posting_date    DATE         NOT NULL,          -- 회계 귀속일, 마감 기간 검증 대상
  voucher_type    VARCHAR(20)  NOT NULL,          -- PURCHASE / SALES / COGS / REVERSAL
  reversal_of_id  BIGINT       NULL,              -- 역분개 원 전표
  created_at      TIMESTAMP    NOT NULL,
  UNIQUE (voucher_no)
);

CREATE TABLE voucher_lines (
  id              BIGINT PRIMARY KEY,
  voucher_id      BIGINT       NOT NULL,
  account_code    VARCHAR(20)  NOT NULL,          -- 상품, 외상매입금, 부가세대급금 ...
  debit_amount    DECIMAL(18,0) NOT NULL DEFAULT 0,
  credit_amount   DECIMAL(18,0) NOT NULL DEFAULT 0,
  partner_id      BIGINT       NULL
);

CREATE INDEX idx_vl_voucher ON voucher_lines (voucher_id);
```

전표 저장 시에는 전표 단위로 차변 합계와 대변 합계가 같은지 검증하고, `posting_date`가 마감된 `closing_periods`에 속하면 거부합니다.

## 확정 보류 사유

| 보류 사유 코드 | 상황 | 해소 방법 |
| --- | --- | --- |
| `PRICE_MISMATCH` | 발주 단가와 청구 단가 차이가 허용 오차 초과 | 구매 담당 단가 정정 또는 공급사 재청구 |
| `QTY_MISMATCH` | 입고 수량과 청구 수량 불일치 | 입고 정정 또는 부분 청구 처리 |
| `NO_INVOICE` | 공급사 세금계산서 미수취 | 수취 후 매칭, 월말에는 입고 기준 미확정 매입(가매입)으로 계상 |
| `CANCEL_PENDING` | 외부몰 취소 확인 대기 | 취소 확정 시 EXCLUDED, 거절 시 확정 |
| `PARTNER_BLOCKED` | 거래처 거래 정지, 코드 미등록 | 거래처 기준정보 정비 후 재검증 |
| `CLOSED_PERIOD` | 실적 귀속일이 마감된 기간 | 전표 `posting_date` 를 다음 기간으로 확정, 후보의 원 귀속일은 그대로 두어 원 기간 표시 |

보류 건은 화면에서 사유별로 묶어 보여주고, 월마감 전에 남은 보류 건 수를 체크리스트로 띄워야 합니다. 보류가 누적되면 매입 확정이 늦어지고, 결국 매입 정산 지급일이 밀립니다.

## 개발자가 주의할 점

- 물류 실적과 거래 금액은 같은 시점에 확정되지 않을 수 있습니다. 출고는 완료됐지만 매출 확정은 보류될 수 있고, 입고는 완료됐지만 공급사 세금계산서 확인 전까지 매입 확정이 보류될 수 있습니다.
- 같은 실적이 두 번 들어와도 후보가 하나만 생기도록 `(source_type, source_id)` 유니크 제약을 둡니다.
- WMS 확정 취소가 들어오면 후보가 CANDIDATE 상태일 때는 EXCLUDED로 바꾸고, 이미 CONFIRMED라면 역분개 후보를 새로 만듭니다. 자세한 정책은 [확정 취소](../wms/confirmation-cancel.md)를 참고합니다.
- 후보 라인의 `vat_amount`는 참고값입니다. 확정 세액은 세금계산서 합계 기준이며, 라인 합과 원 단위 차이가 생길 수 있으므로 차이 보정 라인을 허용할지 미리 정합니다.
- 입고는 끝났지만 세금계산서를 아직 받지 못한 매입은 입고 기준 미확정 매입(가매입)으로 입고 시점에 미지급 매입을 계상하고, 세금계산서 수취 시 금액을 확정하면서 차액을 정리합니다. 미착품은 이와 달리 매입은 했지만 아직 창고에 도착하지 않은 재고를 말합니다. 구체적인 계정 처리는 회계 정책 확인이 필요합니다.

## 개발 체크리스트

- [ ] 후보 생성이 멱등하게 동작하는가
- [ ] 단가를 거래 시점 기준으로 스냅샷하는가
- [ ] 전표 차대 합계 검증과 마감 기간 검증이 있는가
- [ ] 보류 사유가 코드로 관리되고 해소 경로가 있는가
- [ ] 반품과 확정 취소를 역분개로 처리하는가

## 관련 문서 링크

- [입고 프로세스](../wms/inbound.md)
- [출고 프로세스](../wms/outbound.md)
- [판매 확정](../order-sales/sales-confirmation.md)
- [매입 정산](../settlement-closing/purchase-settlement.md)
- [매출 정산](../settlement-closing/sales-settlement.md)
- [월마감](../settlement-closing/monthly-closing.md)
