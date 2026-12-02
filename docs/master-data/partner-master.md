---
title: 거래처 마스터
description: 매입처, 매출처, 배송처, 정산처를 분리해 관리하는 거래처 기준정보 설계
sidebar_label: 거래처 마스터
---

# 거래처 마스터

거래처 마스터는 공급사, 고객사, 외부몰, 택배사, 매장, 배송처, 정산처처럼 회사와 거래 관계를 맺는 주체를 관리하는 기준정보입니다. 실무에서는 한 회사가 공급사이면서 고객이고, 물건을 받는 곳과 세금계산서를 받는 곳이 다른 경우가 많습니다. 그래서 **거래처(사업자)와 역할(거래 관계)을 분리**하는 것이 설계의 출발점입니다.

| 구분 | 거래처 (partners) | 거래처 역할 (partner_roles) |
| --- | --- | --- |
| 의미 | 사업자등록번호 단위의 사업자 | 그 사업자와 맺은 거래 관계 |
| 식별 | 사업자등록번호 | 거래처 + 역할 유형 |
| 상태 | 정상, 휴업, 폐업 | 역할별 거래 가능, 보류, 중지 |
| 예시 | A상사 주식회사 본점 | 공급사 역할, 고객 역할 |

한 법인이 본점·지점·공장마다 사업자등록번호를 따로 가질 수 있으므로, `partners`는 법인이 아니라 사업자등록번호 단위로 두고 같은 법인의 여러 사업자는 법인등록번호 같은 상위 키로 묶어 여신·거래 중지를 함께 판단합니다. 반대로 사업자 단위 과세를 택한 법인은 사업자등록번호 하나에 지점을 종사업장번호로 구분하며, 세금계산서는 일반적으로 이 종사업장번호까지 기재해 발행하므로 정산처(`BILL_TO`) 역할에 종사업장번호를 함께 둡니다(적용 여부는 회사·세무 확인 필요).

## 거래처 역할

| 역할 | 설명 | 주로 쓰는 업무 |
| --- | --- | --- |
| `SUPPLIER` 공급사 | 상품을 공급하는 업체 | 발주, 입고, 매입 정산 |
| `CUSTOMER` 고객사 | 판매가 발생하는 거래 상대 | B2B 주문, 매출 정산, 채권 |
| `MALL` 외부몰 | 판매 채널이자 수수료 정산 상대 | 주문 수집, 플랫폼 수수료 |
| `CARRIER` 택배사 | 배송을 위탁하는 업체 | 송장 발번, 운임 정산 |
| `SHIP_TO` 배송처 | 상품을 받는 장소 | 출고, 배송 |
| `BILL_TO` 정산처 | 세금계산서·대금 정산 대상 | 세금계산서, 수금·지급 |

<div className="tip-box">
  <strong>실무 팁</strong>
  <p>거래처 유형을 하나의 값으로 고정하지 말고 역할 테이블로 분리하면 같은 거래처가 여러 업무에서 자연스럽게 재사용됩니다.</p>
</div>

같은 업체를 공급사용, 고객용으로 두 번 등록하면 상계 처리, 거래 중지, 신용 관리가 따로 놀게 됩니다. 사업자등록번호로 중복을 막고 역할만 추가합니다.

## 업무 흐름

```mermaid
flowchart LR
  A["거래처 등록 요청"] --> B["사업자번호 검증·중복 확인"]
  B --> C["역할 부여"]
  C --> D["정산 조건·계좌 등록"]
  D --> E["승인"]
  E --> F["ERP·OMS·WMS 배포"]
  F --> G["발주·주문·정산에서 사용"]
```

택배사나 외부몰처럼 연동 코드가 필요한 거래처는 승인 후 [외부 코드 매핑](./external-code-mapping.md)에 연동 코드를 등록해야 실제 사용이 가능합니다.

## 사업자번호 검증

사업자등록번호는 10자리이며 마지막 자리가 검증 숫자입니다. 등록 시 형식 검증으로 오타를 거르고, 휴·폐업 여부는 공공 조회 서비스 연동이나 정기 배치로 확인합니다.

```text
사업자번호 123-45-6789? 의 마지막 자리 계산
앞 9자리:  1  2  3  4  5  6  7  8  9
가중치:    1  3  7  1  3  7  1  3  5
곱의 합 = 1 + 6 + 21 + 4 + 15 + 42 + 7 + 24 + 45 = 165
9번째 자리 × 5 = 45 → 십의 자리 4 를 더함 → 169
검증 숫자 = (10 - 169 mod 10) mod 10 = 1
→ 123-45-67891
```

개인 고객, 해외 공급사처럼 사업자번호가 없는 거래처는 `tax_id_type`으로 구분하고, 사업자번호 컬럼의 유니크 제약은 값이 있을 때만 적용합니다.

## 정산 조건

정산 조건은 거래처가 아니라 **거래처 역할**에 붙습니다. 같은 회사라도 공급사로서의 지급 조건과 고객으로서의 수금 조건이 다릅니다.

| 항목 | 예시 | 사용처 |
| --- | --- | --- |
| 마감 기준 | 월말 마감, 15일·말일 2회 마감 | 매입·매출 정산 생성 |
| 지급·수금 기일 | 마감 후 익월 말, 마감 후 30일 | 미지급금·미수금 만기일 |
| 결제 수단 | 계좌이체, 어음, 상계 | 지급 처리 |
| 세금계산서 발행 | 정발행, 역발행 | 세금계산서 |
| 신용 한도 | 3,000만원 | 주문 승인 |

```text
공급사 조건: 월말 마감, 익월 말 지급
  11월 입고분 합계 4,400,000원(VAT 포함)
  → 11-30 마감 → 지급 예정일 2026-12-31

12-15 에 조건이 "익월 15일 지급"으로 변경
  → 11월 마감분은 이미 확정된 조건(익월 말)을 유지
  → 12월 입고분부터 신규 조건 적용, 지급 예정일 2027-01-15
```

정산 조건도 유효기간 행으로 관리하고, 정산서를 만들 때 적용한 조건 ID를 정산서에 저장합니다. 조건 변경이 과거 미지급금의 만기일을 바꾸면 자금 계획이 틀어집니다. 상세 흐름은 [매입 정산](../settlement-closing/purchase-settlement.md), [미수금](../settlement-closing/receivables.md)을 참고합니다.

## 거래 상태와 거래 중지

```mermaid
stateDiagram-v2
  state "거래 가능" as ACTIVE
  state "거래 보류" as ON_HOLD
  state "거래 중지" as SUSPENDED
  state "거래 종료" as CLOSED
  [*] --> ACTIVE
  ACTIVE --> ON_HOLD: 신용 초과, 서류 미비
  ON_HOLD --> ACTIVE: 사유 해소
  ACTIVE --> SUSPENDED: 품질 문제, 계약 해지
  ON_HOLD --> SUSPENDED: 장기 미해소
  SUSPENDED --> ACTIVE: 재계약 승인
  SUSPENDED --> CLOSED: 잔액 정리 완료
  CLOSED --> [*]
```

| 상태 | 신규 발주·주문 | 진행 중 거래 | 정산·지급 |
| --- | --- | --- | --- |
| `ACTIVE` | 가능 | 정상 | 정상 |
| `ON_HOLD` | 승인자 예외 승인 시만 | 정상 진행 | 정상 |
| `SUSPENDED` | 불가 | 입고 예정분은 수령, 미확정 발주는 취소 검토 | 정상 (잔액 정리) |
| `CLOSED` | 불가 | 없음 (전환 조건) | 잔액 0 |

거래 중지는 "새 거래를 막는 것"이지 "기존 거래를 지우는 것"이 아닙니다. 이미 입고된 물건의 대금은 지급해야 하고, 반품 예정분은 처리해야 합니다. `CLOSED` 전환 전에 미결 발주, 미지급금, 미수금, 반품 잔량이 모두 0인지 검증합니다. 고객사 신용 초과로 인한 보류는 [여신 한도](../erp/credit-limit.md)와 연결됩니다.

## DB 설계

```sql
CREATE TABLE partners (
  partner_id      BIGINT PRIMARY KEY,
  partner_code    VARCHAR(20)  NOT NULL,       -- 내부 거래처 코드
  partner_name    VARCHAR(100) NOT NULL,
  tax_id_type     VARCHAR(20)  NOT NULL,       -- BRN(사업자번호), PERSONAL, FOREIGN
  business_reg_no VARCHAR(10)  NULL,           -- 숫자 10자리, 하이픈 제외
  ceo_name        VARCHAR(50)  NULL,
  business_status VARCHAR(20)  NOT NULL,       -- OPERATING, SUSPENDED_BIZ(휴업), CLOSED_BIZ(폐업)
  biz_status_checked_at TIMESTAMP NULL,        -- 휴·폐업 조회 시각
  created_at      TIMESTAMP    NOT NULL,
  UNIQUE (partner_code)
);
CREATE UNIQUE INDEX ux_partners_brn ON partners (business_reg_no)
  WHERE business_reg_no IS NOT NULL;

CREATE TABLE partner_roles (
  partner_role_id BIGINT PRIMARY KEY,
  partner_id      BIGINT       NOT NULL REFERENCES partners(partner_id),
  role_type       VARCHAR(20)  NOT NULL,       -- SUPPLIER, CUSTOMER, MALL, CARRIER, SHIP_TO, BILL_TO
  trade_status    VARCHAR(20)  NOT NULL,       -- ACTIVE, ON_HOLD, SUSPENDED, CLOSED
  status_reason   VARCHAR(200) NULL,
  bill_to_partner_id BIGINT    NULL,           -- 정산처가 다를 때
  UNIQUE (partner_id, role_type)
);

CREATE TABLE partner_settlement_terms (
  term_id         BIGINT PRIMARY KEY,
  partner_role_id BIGINT       NOT NULL,
  closing_cycle   VARCHAR(20)  NOT NULL,       -- MONTHLY, SEMI_MONTHLY, WEEKLY
  payment_basis   VARCHAR(20)  NOT NULL,       -- NEXT_MONTH_END, DAYS_AFTER_CLOSING
  payment_days    INT          NULL,           -- DAYS_AFTER_CLOSING 일 때
  payment_method  VARCHAR(20)  NOT NULL,       -- TRANSFER, NOTE, OFFSET
  invoice_issue_type VARCHAR(20) NOT NULL,     -- NORMAL(정발행), REVERSE(역발행)
  credit_limit_amt DECIMAL(18,2) NULL,
  valid_from      DATE         NOT NULL,
  valid_to        DATE         NOT NULL DEFAULT '9999-12-31',
  UNIQUE (partner_role_id, valid_from)
);
```

배송지·청구지 주소는 `partner_addresses`로 분리하고, 주문·출고 문서에는 당시 주소를 스냅샷으로 복사합니다. 배송처 주소가 바뀌어도 과거 출고의 배송지는 재현돼야 합니다. 발주·정산 테이블의 `supplier_id`, `partner_id`는 모두 `partners.partner_id`를 가리킵니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 같은 업체 중복 등록 | 역할별로 거래처를 따로 생성 | 사업자번호 유니크, 역할 추가로 처리 |
| 세금계산서 발행 대상 오류 | 매출처와 정산처 혼동 | `BILL_TO` 역할 분리, 정산서에 정산처 스냅샷 |
| 폐업 거래처에 발주 | 휴·폐업 정보 미갱신 | 정기 상태 조회 배치, 폐업 시 자동 `SUSPENDED` |
| 거래 중지 후 입고 차량 도착 | 진행 중 발주 미정리 | 중지 시 미결 발주 목록 제시, 입고 허용 여부 결정 |
| 정산 조건 변경이 과거 만기에 반영 | 조건을 실시간 참조 | 정산서에 적용 조건 ID 저장 |

## 개발 체크리스트

- [ ] 거래처와 역할이 분리돼 있고 사업자번호로 중복을 막는다.
- [ ] 사업자번호 형식과 검증 숫자를 등록 시 확인한다.
- [ ] 정산 조건은 역할별 유효기간 행으로 관리한다.
- [ ] 거래 상태별로 신규 거래와 진행 중 거래의 허용 범위가 정의돼 있다.
- [ ] 종료 전환 시 미결 발주·채권·채무 잔액을 검증한다.
- [ ] 주문·출고·정산 문서에 주소와 정산처를 스냅샷한다.

## 관련 문서

- [가격](./price.md)
- [매출 정산](../settlement-closing/sales-settlement.md)
- [플랫폼 수수료](../settlement-closing/platform-fee.md)
- [매입 정산](../settlement-closing/purchase-settlement.md)
- [여신 한도](../erp/credit-limit.md)
- [택배사 연동](../integration/courier.md)
