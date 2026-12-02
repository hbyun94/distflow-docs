---
title: 가격
description: 매입가, 판매가, 공급가, 거래처별 단가와 주문·정산 금액 계산 기준
sidebar_label: 가격
---

# 가격

가격 기준정보는 상품을 얼마에 사고, 얼마에 팔고, 어떤 거래처나 채널에 어떤 단가를 적용할지 관리하는 데이터입니다. 가격은 주문 금액과 정산 금액의 기준이 되므로 **적용 기간, 우선순위, 변경 이력, 주문 시점 스냅샷** 네 가지를 함께 설계해야 합니다.

## 가격 유형

| 유형 | 설명 | 사용처 |
| --- | --- | --- |
| 기본 판매가 | 채널·거래처 조건이 없을 때 쓰는 판매 단가 | OMS, POS |
| 채널 판매가 | 외부몰, 자사몰, 매장 등 채널별 판매 단가 | OMS, 외부몰 상품 전송 |
| 거래처 계약가 | 특정 매출처에만 적용하는 계약 단가 | B2B 주문 |
| 기본 매입가 | 공급사에서 사는 기준 단가 | 발주, 매입 정산 |
| 공급사별 매입가 | 같은 상품을 여러 공급사에서 살 때 공급사별 단가 | 발주 |
| 행사가 | 기간 한정 할인 가격 | 주문, POS |

가격과 혼동하기 쉬운 금액 개념을 구분합니다.

| 용어 | 의미 | 예시 (판매가 11,000원, 과세) |
| --- | --- | --- |
| 판매가 (VAT 포함) | 고객이 보는 가격 | 11,000원 |
| 공급가액 | 부가세를 뺀 금액 | 10,000원 |
| 부가세 | 공급가액의 10% | 1,000원 |
| 할인 금액 | 쿠폰·프로모션으로 깎은 금액 | 가격 마스터가 아니라 주문 라인에 기록 |

## 가격 적용 흐름

```mermaid
flowchart TD
  A["주문 라인 생성"] --> B["상품·수량·주문일 확인"]
  B --> C{"거래처 계약가 존재?"}
  C -->|"예"| G["계약가 적용"]
  C -->|"아니오"| D{"유효 행사가 존재?"}
  D -->|"예"| H["행사가 적용"]
  D -->|"아니오"| E{"채널 판매가 존재?"}
  E -->|"예"| I["채널가 적용"]
  E -->|"아니오"| F["기본 판매가 적용"]
  G --> J["단가·price_id 스냅샷 저장"]
  H --> J
  I --> J
  F --> J
```

우선순위는 회사마다 다릅니다. 행사가가 계약가보다 낮으면 행사가를 줄지, 계약가를 유지할지 같은 규칙은 코드에 분기로 흩어 두지 말고 `priority` 값으로 표현해 한 곳에서 결정하게 합니다.

## 적용 기간 겹침 방지

같은 키(상품, 가격 유형, 거래처, 채널)에 대해 같은 날짜에 유효한 가격은 하나뿐이어야 합니다. 겹치면 조회 결과가 정렬 순서에 따라 달라집니다.

```text
기존: 상품 A 기본 판매가 5,500원  2026-01-01 ~ 9999-12-31
등록: 상품 A 기본 판매가 5,900원  2026-12-01 ~ 9999-12-31

처리:
  1) 기존 행의 valid_to 를 2026-11-30 으로 닫는다
  2) 신규 행을 2026-12-01 부터 등록한다
  → 두 작업을 한 트랜잭션에서, 같은 키에 행 잠금을 걸고 수행
```

행사가처럼 기간 중간에 끼워 넣는 가격은 기본 판매가를 쪼개지 않고 **유형을 분리**해 별도 행으로 둡니다. 기본가 행은 그대로 두고, 행사 기간에만 행사가가 우선 적용되게 하면 행사 종료 후 기본가를 다시 등록할 필요가 없습니다.

PostgreSQL을 쓴다면 배제 제약으로 겹침을 DB에서 막을 수 있습니다. 다른 DB에서는 등록 API에서 아래 조건으로 겹침을 검사합니다.

```sql
-- 신규 기간 [:from, :to] 와 겹치는 기존 행이 있으면 거부
SELECT COUNT(*) FROM product_prices
 WHERE product_id = :product_id
   AND price_type = :price_type
   AND COALESCE(partner_id, 0) = COALESCE(:partner_id, 0)
   AND COALESCE(channel_id, 0) = COALESCE(:channel_id, 0)
   AND valid_from <= :to
   AND valid_to   >= :from;
```

## 가격 이력

가격 행 자체가 유효기간을 가지므로 "언제 얼마였는가"는 가격 테이블로 답할 수 있습니다. 하지만 **누가, 왜, 언제 바꿨는가**와 **이미 등록된 미래 가격을 수정한 기록**은 별도 이력이 필요합니다. 예를 들어 12월 1일 가격을 11월 20일에 5,900원으로 등록했다가 11월 25일에 5,800원으로 고쳤다면, 가격 테이블에는 5,800원만 남습니다. 이 수정 기록은 `product_price_histories`에 변경 전후 값으로 남깁니다.

이미 적용이 시작된 가격(`valid_from`이 과거)은 금액을 수정하지 않고, 오늘 이후 시작하는 새 행을 추가하는 방식만 허용합니다. 과거 가격을 고쳐야 하는 소급 정정은 가격 마스터가 아니라 정산 단계의 정정 전표로 처리합니다.

## 주문 시점 가격 스냅샷

주문, 발주, 매출·매입 라인은 생성 시점의 가격을 복사해 저장합니다.

| 컬럼 | 이유 |
| --- | --- |
| `unit_price` | 이후 가격 변경과 무관하게 주문 금액 재현 |
| `price_id` | 어떤 가격 행이 적용됐는지 추적 (계약가 적용 누락 검증) |
| `price_type` | 계약가·행사가·기본가 중 무엇이 적용됐는지 |
| `tax_type` | 과세·면세 구분도 당시 값으로 |

스냅샷이 없으면 가격 변경 후 과거 주문 상세를 열었을 때 금액이 바뀌고, 매출 정산과 결제 금액이 맞지 않게 됩니다. 발주 라인의 매입 단가 스냅샷은 [발주서](../ordering/purchase-order.md)의 `purchase_order_lines.unit_price`가 같은 역할을 합니다.

## 부가세 계산과 반올림

VAT 포함 판매가에서 공급가액을 역산할 때 단가 단위로 반올림하느냐, 라인 합계로 반올림하느냐에 따라 1원 차이가 납니다.

```text
판매가 1,000원(VAT 포함) × 7개

방식 1) 단가 단위 계산
  공급가 단가 = round(1,000 / 1.1) = 909
  세액 단가   = 1,000 - 909 = 91
  라인: 공급가 6,363 / 세액 637 / 합계 7,000

방식 2) 라인 합계 계산
  공급가 = round(7,000 / 1.1) = 6,364
  세액   = 7,000 - 6,364 = 636
  라인: 공급가 6,364 / 세액 636 / 합계 7,000
```

합계는 같지만 공급가와 세액이 1원씩 다릅니다. 세금계산서와 정산이 같은 방식을 쓰도록 계산 기준을 한 곳에 고정합니다. 세금계산서 기준은 [세금계산서](../settlement-closing/tax-invoice.md)를 참고합니다.

## DB 설계

```sql
CREATE TABLE product_prices (
  price_id      BIGINT PRIMARY KEY,
  product_id    BIGINT        NOT NULL,
  price_type    VARCHAR(20)   NOT NULL,      -- SALE_BASE, SALE_CHANNEL, SALE_CONTRACT, PROMO, PURCHASE
  partner_id    BIGINT        NULL,          -- 계약가·공급사 매입가일 때 거래처
  channel_id    BIGINT        NULL,          -- 채널가일 때 채널 (화면 표시는 channels.channel_code)
  currency      CHAR(3)       NOT NULL DEFAULT 'KRW',
  unit_code     VARCHAR(10)   NOT NULL,      -- 가격 기준 단위 (EA, BOX)
  unit_price    DECIMAL(18,4) NOT NULL,      -- 단가
  vat_included  BOOLEAN       NOT NULL,      -- 판매가는 보통 TRUE, 매입가는 FALSE
  tax_type      VARCHAR(10)   NOT NULL,      -- TAXABLE, EXEMPT, ZERO_RATE
  priority      INT           NOT NULL,      -- 낮을수록 우선 (계약가 10, 행사가 20 ...)
  valid_from    DATE          NOT NULL,
  valid_to      DATE          NOT NULL DEFAULT '9999-12-31',
  price_status  VARCHAR(20)   NOT NULL,      -- PENDING_APPROVAL, ACTIVE, CANCELED
  approved_by   VARCHAR(50)   NULL,
  created_at    TIMESTAMP     NOT NULL,
  CHECK (valid_from <= valid_to),
  CHECK (unit_price >= 0)
);
CREATE INDEX ix_prices_lookup
  ON product_prices (product_id, price_type, partner_id, channel_id, valid_from);

CREATE TABLE product_price_histories (
  history_id    BIGINT PRIMARY KEY,
  price_id      BIGINT        NOT NULL,
  change_type   VARCHAR(20)   NOT NULL,      -- CREATE, UPDATE, CLOSE, CANCEL
  before_json   JSON          NULL,
  after_json    JSON          NOT NULL,
  reason        VARCHAR(200)  NOT NULL,
  changed_by    VARCHAR(50)   NOT NULL,
  changed_at    TIMESTAMP     NOT NULL
);
```

박스 단위 가격(`unit_code = 'BOX'`)을 쓰는 경우 주문 라인에서 기준 단위로 환산할 때 [단위](./unit.md)의 환산 계수와 반올림 규칙을 따릅니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 가격 변경 후 과거 주문 금액 변동 | 주문이 마스터 실시간 참조 | 주문 라인 단가 스냅샷 |
| 같은 날 가격 2개 조회 | 기간 겹침 | 등록 시 겹침 검사, 기존 행 자동 종료 |
| 계약가 대신 기본가 적용 | 우선순위 하드코딩 누락 | `priority` 기반 단일 조회 함수 |
| 행사 종료 후에도 할인 유지 | 행사가를 기본가에 덮어씀 | 행사가를 별도 유형 행으로 분리 |
| 자정 경계 주문 가격 불일치 | 서버·DB 시간대 차이 | 주문일 판정 기준 시간대를 고정 |
| 1원 차이로 세금계산서 불일치 | 반올림 기준 상이 | 공급가·세액 계산 함수 공용화 |

## 개발 체크리스트

- [ ] 판매가와 매입가가 유형으로 분리돼 있다.
- [ ] 같은 키의 가격 적용 기간이 겹치지 않도록 검증한다.
- [ ] 우선순위 규칙이 하나의 조회 함수에 모여 있다.
- [ ] 주문·발주 라인에 단가, `price_id`, 과세 구분을 스냅샷한다.
- [ ] 적용이 시작된 가격은 수정하지 않고 새 행을 추가한다.
- [ ] VAT 역산 반올림 기준이 정산·세금계산서와 같다.

## 관련 문서

- [상품 마스터](./product-master.md)
- [거래처 마스터](./partner-master.md)
- [매출 정산](../settlement-closing/sales-settlement.md)
- [매입 정산](../settlement-closing/purchase-settlement.md)
- [세금계산서](../settlement-closing/tax-invoice.md)
