---
title: 정산 개요
description: 유통 시스템에서 매출, 매입, 배송비, 수수료를 확정하는 정산 개요
sidebar_label: 정산 개요
---

# 정산 개요

정산은 거래 실적을 기준으로 받을 돈과 줄 돈을 확정하는 과정입니다. 매출, 매입, 배송비, 플랫폼 수수료, PG 수수료, 환불, 반품 차감이 모두 정산 대상입니다. 물류는 수량으로 움직이지만 회사 간 거래는 결국 금액으로 마무리되기 때문에, 정산은 WMS·OMS의 실적이 회계로 넘어가는 마지막 관문 역할을 합니다.

확정된 정산 금액은 ERP에서 채권(받을 돈)·채무(줄 돈)로 정리되고, 지급·수금과 회계 전표로 이어집니다. 이 문서는 정산 데이터를 만드는 개발 관점의 설계를 다룹니다.

| 정산 대상 | 설명 | 상세 문서 |
| --- | --- | --- |
| 매출 정산 | 고객, 외부몰, 매장 판매에 대해 받을 금액 | [판매 정산](./sales-settlement.md) |
| 매입 정산 | 공급사에 지급할 금액 | [매입 정산](./purchase-settlement.md) |
| 배송비 정산 | 택배사에 줄 운임, 고객이 낸 배송비 | [플랫폼 수수료](./platform-fee.md) |
| 플랫폼·PG 수수료 | 외부몰 판매 수수료, 결제 수수료 | [플랫폼 수수료](./platform-fee.md), [결제 대사](./payment-reconciliation.md) |
| 환불·반품 보정 | 취소, 반품으로 인한 매출 차감 | [판매 정산](./sales-settlement.md) |

**원칙: 정산은 원천 거래를 직접 수정하지 않고 보정 데이터를 쌓아 맞춥니다.** 매출 확정 후 반품이 생기면 원매출을 지우지 않고 반품 차감 라인을 추가합니다.

| 개념 | 의미 | 결과물 |
| --- | --- | --- |
| 정산 | 기간·거래처 단위로 금액을 계산하고 확정 | 정산서, 정산 라인 |
| 대사 | 내부 데이터와 외부(외부몰, PG, 공급사) 데이터를 맞춰 보는 작업 | 일치/불일치 결과, 차이 사유 |
| 마감 | 확정된 기간의 데이터를 잠그는 절차 | 마감 상태, 잠금 기록 |
| 보정 | 마감·확정 이후 차이를 별도 거래로 반영 | 보정 라인, 조정 전표 |

## 왜 필요한가

- 주문 금액, 출고 금액, 실제 입금 금액이 모두 다릅니다. 취소, 부분취소, 쿠폰, 수수료, 반품이 중간에 끼어듭니다.
- 외부몰, PG사, 공급사는 각자의 기준일과 계산 방식으로 정산서를 보내옵니다. 내부 기준이 없으면 차이를 설명할 수 없습니다.
- 확정된 금액이 이후에 바뀌면 세금계산서, 미수금, 회계 전표가 연쇄적으로 틀어집니다.

## 정산 기준일

정산에서 가장 먼저 합의해야 하는 것은 "어느 날짜에 발생한 거래로 볼 것인가"입니다. 같은 주문도 기준일에 따라 귀속 월이 달라집니다.

| 기준일 | 발생 시점 | 장점 | 단점 / 주의 |
| --- | --- | --- | --- |
| 주문일 | 결제 완료 | 데이터가 가장 빨리 확정됨 | 미출고·취소 건이 섞여 매출로 부적합 |
| 출고일 | WMS 출고확정 | 재고 차감과 시점이 일치, 내부 통제 용이 | 배송 중 분실·반송 건 보정 필요 |
| 배송완료일 | 택배사 배송완료 이벤트 | 고객 인도 시점과 가까움 | 배송 추적 누락 시 매출이 영원히 미확정 |
| 구매확정일 | 고객 확정 또는 자동확정 | 외부몰 정산 주기와 일치 | 확정까지 수일~수주 지연, 월 경계가 크게 밀림 |

예를 들어 6월 29일 주문, 6월 30일 출고, 7월 2일 배송완료, 7월 9일 자동 구매확정인 주문은 출고 기준이면 6월 매출, 배송완료·구매확정 기준이면 7월 매출입니다. 내부 매출 인식 기준은 회계 정책에 따라 정하고, 외부몰 정산 대사는 외부몰 기준일(대개 구매확정)로 별도 관리하는 것이 일반적입니다. 두 기준을 한 컬럼에 섞지 않고 `shipped_at`, `delivered_at`, `purchase_confirmed_at` 을 각각 저장해 두어야 나중에 어느 기준으로도 재집계할 수 있습니다.

## 업무 흐름

```mermaid
flowchart LR
  A["원천 실적: 출고/반품/입고"] --> B["정산 대상 생성"]
  B --> C["금액 계산: 수수료/쿠폰/배송비"]
  C --> D["외부 정산서 대사"]
  D --> E{"차이 있음?"}
  E -- "예" --> F["차이 사유 등록/보정"]
  F --> C
  E -- "아니오" --> G["정산 확정"]
  G --> H["세금계산서/채권채무"]
  H --> I["월마감"]
```

1. 원천 실적(출고확정, 반품입고, 매입입고)을 기준일로 수집해 정산 대상 라인을 만듭니다.
2. 기준정보(단가, 수수료율, 쿠폰 부담 주체)를 **거래 시점 값**으로 적용해 금액을 계산합니다.
3. 외부몰·PG·공급사 정산서와 대사하고, 차이는 사유 코드를 붙여 해소합니다.
4. 담당자 검토 후 확정하면 세금계산서와 미수금·미지급금으로 넘어갑니다.

## 정산 상태 설계

```mermaid
stateDiagram-v2
  state "작성중" as DRAFT
  state "계산완료" as CALCULATED
  state "검토중" as REVIEWING
  state "확정" as CONFIRMED
  state "청구/지급완료" as SETTLED
  state "취소" as CANCELED
  [*] --> DRAFT
  DRAFT --> CALCULATED
  CALCULATED --> REVIEWING
  REVIEWING --> CALCULATED
  REVIEWING --> CONFIRMED
  CONFIRMED --> SETTLED
  CALCULATED --> CANCELED
  REVIEWING --> CANCELED
```

| 상태 | 의미 | 수정 가능 여부 |
| --- | --- | --- |
| `DRAFT` | 대상 라인 수집 중 | 라인 추가·삭제 가능 |
| `CALCULATED` | 금액 계산 완료 | 재계산 가능 |
| `REVIEWING` | 대사·검토 중 | 차이 사유 등록, 재계산 요청 가능 |
| `CONFIRMED` | 금액 확정 | 수정 불가, 보정 라인만 허용 |
| `SETTLED` | 세금계산서 발행 및 수금·지급 완료 | 수정 불가 |
| `CANCELED` | 확정 전 폐기 | 이력만 보존 |

`CONFIRMED` 이후에는 되돌리지 않는 것을 원칙으로 합니다. 확정 취소가 꼭 필요하면 별도 권한과 사유를 요구하고 감사 로그를 남깁니다.

## 데이터 모델 개요

```sql
CREATE TABLE settlements (
  id BIGINT PRIMARY KEY,
  settlement_no VARCHAR(30) NOT NULL,       -- 정산번호
  settlement_type VARCHAR(20) NOT NULL,     -- SALES / PURCHASE / MALL / PG
  partner_id BIGINT NOT NULL,               -- 거래처(고객, 공급사, 외부몰, PG사)
  period_from DATE NOT NULL,                -- 정산 기간 시작
  period_to DATE NOT NULL,                  -- 정산 기간 종료
  basis_date_type VARCHAR(20) NOT NULL,     -- SHIPPED / DELIVERED / PURCHASE_CONFIRMED
  status VARCHAR(20) NOT NULL,              -- DRAFT ~ SETTLED
  supply_amount DECIMAL(18, 0) NOT NULL,    -- 공급가액 합계
  vat_amount DECIMAL(18, 0) NOT NULL,       -- 세액 합계
  total_amount DECIMAL(18, 0) NOT NULL,     -- 합계
  confirmed_at TIMESTAMP NULL,
  confirmed_by BIGINT NULL,
  UNIQUE (settlement_no),
  UNIQUE (settlement_type, partner_id, period_from, period_to)
);

CREATE TABLE settlement_lines (
  id BIGINT PRIMARY KEY,
  settlement_id BIGINT NOT NULL,
  line_type VARCHAR(20) NOT NULL,           -- SALE / RETURN / FEE / SHIPPING / ADJUST
  source_type VARCHAR(30) NOT NULL,         -- OUTBOUND / RETURN / INBOUND / MANUAL
  source_id BIGINT NOT NULL,                -- 원천 문서 ID
  basis_date DATE NOT NULL,                 -- 귀속 기준일
  amount DECIMAL(18, 0) NOT NULL,           -- 부호 포함(차감은 음수)
  adjusts_line_id BIGINT NULL,              -- 보정 대상 원 라인
  origin_period CHAR(7) NULL,               -- 소급 정정 시 원 귀속월(YYYY-MM)
  UNIQUE (line_type, source_type, source_id)
);
```

`UNIQUE (line_type, source_type, source_id)` 는 같은 출고 실적이 두 번 정산되는 것을 막는 핵심 제약입니다. 정산 배치가 재실행되거나 동시에 돌더라도 중복 라인이 생기지 않습니다.

## 보정과 소급 정정 원칙

확정된 정산은 수정하지 않고 보정 라인을 쌓습니다.

```text
6월 판매분 정산 확정: 매출 1,000,000원
7월 5일 6월 출고분 반품 100,000원 발생
→ 6월 정산은 그대로 두고 7월 정산에 RETURN 라인 -100,000원 (origin_period = 2026-06)
→ 7월 순매출에 반영, 원 귀속월 추적 가능
```

원 귀속월을 다시 열어야 하는 경우(세금계산서 오류, 대량 단가 오류 등)는 [월마감](./monthly-closing.md)의 마감 해제 절차를 따릅니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 같은 출고가 두 번 정산 | 배치 재실행, 중복 이벤트 | 원천 기준 유니크 제약, 멱등 처리 |
| 과거 수수료율로 재계산 불가 | 기준정보를 덮어쓰기로 관리 | 유효기간(`valid_from`, `valid_to`) 이력 관리 |
| 확정 후 단가 오류 발견 | 단가 마스터 입력 실수 | 차액만 보정 라인으로 반영 |
| 기간 경계 건 누락 | 기준일 시각을 UTC/KST 혼용 | 업무일자(`biz_date`) 컬럼을 별도 저장 |

## 개발 체크리스트

- [ ] 정산 유형별 기준일이 문서화되어 있고 코드 상수로 관리된다
- [ ] 원천 실적과 정산 라인이 `source_type`, `source_id` 로 역추적된다
- [ ] 단가·수수료율은 거래 시점 값을 스냅샷으로 저장한다
- [ ] 확정 이후 수정은 보정 라인으로만 가능하다
- [ ] 금액은 원 단위 정수(`DECIMAL(18,0)`)로 저장하고 반올림 정책이 한 곳에 정의되어 있다

## 관련 문서

- [판매 정산](./sales-settlement.md)
- [매입 정산](./purchase-settlement.md)
- [월마감](./monthly-closing.md)
- [확정 취소](../wms/confirmation-cancel.md)
