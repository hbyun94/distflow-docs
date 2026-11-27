---
title: 정산 주기와 지급
description: 채널·PG·공급사별로 다른 정산 주기를 하나의 달력으로 관리하고, 정산 예정금·지급 보류·상계·입금 매칭을 설계하는 방법
sidebar_label: 정산 주기와 지급
---

# 정산 주기와 지급

정산 주기는 "언제까지의 거래를 묶어서, 언제 돈이 오가는가"를 정한 규칙입니다. 정산 금액을 맞추는 것은 [정산 개요](./settlement.md)와 [결제 대사](./payment-reconciliation.md)의 영역이고, 이 문서는 그 금액이 **어느 날짜에 들어오고 나가는지**를 다룹니다. 채널마다 주기가 달라 하드코딩하면 자금 계획과 미입금 알림이 함께 틀어집니다.

## 주기 유형

| 유형 | 규칙 표현 | 주 사용처 |
| --- | --- | --- |
| 일 정산 | 기준일 + n영업일 | 외부몰 빠른 정산 |
| 주 정산 | 월~일 구간, 다음 주 특정 요일 지급 | 외부몰 |
| 월 정산 | 전월분, 익월 특정일 지급(휴일이면 앞당김/미룸) | 외부몰, 공급사 |
| 구매확정 D+n | 구매확정일 + n일 | 오픈마켓형 외부몰 |
| PG T+n | 승인·취소일 + n영업일, 주말 승인은 다음 영업일 거래 | 카드·간편결제 |

같은 "D+2"라도 달력일·영업일 여부, 기준일을 0으로 세는지가 계약마다 다릅니다. 규칙은 문자열이 아니라 `cycle_type`, `offset_days`, `offset_day_type`, `holiday_rule` 같은 구조화된 값으로 저장하고, 영업일 계산은 `business_calendars` 한 테이블에서만 합니다.

## 업무 흐름

```mermaid
flowchart TD
  A["주기 규칙(채널/PG/공급사)"] --> B["영업일 달력 적용"]
  B --> C["정산 예정 스케줄 생성"]
  D["구매확정/PG 승인/정산 확정"] --> E["스케줄 구간에 금액 누적"]
  C --> E
  E --> F{"보류 사유 있음?"}
  F -- "예" --> G["지급 보류(HELD)"]
  G --> H["사유 해소 후 해제"]
  H --> I
  F -- "아니오" --> I["지급 예정일 도래"]
  I --> J["입금 매칭/지급 배치"]
  J --> K["PAID"]
```

스케줄(구간, 예정일)은 몇 회차 앞까지 미리 만들고, 기준 이벤트가 발생하면 그 일자가 속한 구간에 금액을 누적합니다.

## 한 달 달력 예시

2026년 11월(공휴일 없음) 기준입니다. 규칙은 자사몰 PG T+2영업일, 외부몰 A 구매확정 D+2영업일, 외부몰 B 월~일 구매확정분을 다음 주 수요일, 외부몰 C 전월 구매확정분을 익월 15일(휴일이면 다음 영업일), 공급사는 월말 마감 익월 말일 지급입니다.

| 주 | 월 | 화 | 수 | 목 | 금 |
| --- | --- | --- | --- | --- | --- |
| 1주 | 2일 PG, A | 3일 PG, A | 4일 PG, A, **B(10/26~11/1)** | 5일 PG, A | 6일 PG, A |
| 2주 | 9일 PG, A | 10일 PG, A | 11일 PG, A, **B(11/2~8)** | 12일 PG, A | 13일 PG, A |
| 3주 | 16일 PG, A, **C(10월분)** | 17일 PG, A | 18일 PG, A, **B(11/9~15)** | 19일 PG, A | 20일 PG, A |
| 4주 | 23일 PG, A | 24일 PG, A | 25일 PG, A, **B(11/16~22)** | 26일 PG, A | 27일 PG, A |
| 5주 | 30일 PG, A, **공급사 지급** | | | | |

11월 15일이 일요일이라 외부몰 C는 16일(월)에 지급되고, 10월 30일(금) PG 승인분은 2영업일 뒤인 11월 3일(화)에 입금됩니다.

| 채널 | 11월 회차 | 11월 입금(지급) 합계 |
| --- | --- | --- |
| 자사몰 PG | 21회 | 8,420,000 |
| 외부몰 A | 21회 | 6,310,000 |
| 외부몰 B | 4회 | 5,180,000 |
| 외부몰 C | 1회 | 3,960,000 |
| 입금 합계 | | 23,870,000 |
| 공급사 지급 | 2건(1건 보류) | −5,838,000 |

```text
외부몰 B = 1,280,000(11/4) + 1,320,000(11/11) + 1,240,000(11/18) + 1,340,000(11/25) = 5,180,000
입금 합계 = 8,420,000 + 6,310,000 + 5,180,000 + 3,960,000 = 23,870,000
```

## 정산 예정금과 대시보드

정산 예정금은 매출로 확정됐지만 아직 입금되지 않은 금액으로, 자금 계획의 기준이 됩니다.

```text
정산 예정금 = Σ 확정 매출(구매확정 또는 PG 승인) − Σ 확정 이후 취소·반품
            − Σ 예상 수수료 − Σ 입금 매칭 완료액
구매확정 대기 = 출고는 끝났지만 아직 구매확정되지 않은 금액 (예정금에 넣지 않음)
```

2026-11-30 업무 종료 시점 대시보드:

| 채널 | 구매확정 대기 | 정산 예정금 | 다음 지급일 | 보류 |
| --- | --- | --- | --- | --- |
| 자사몰 PG | - | 805,000 | 12/1 | 0 |
| 외부몰 A | 1,920,000 | 580,000 | 12/1 | 120,000 |
| 외부몰 B | 2,350,000 | 1,500,000 | 12/2 | 0 |
| 외부몰 C | 1,480,000 | 4,120,000 | 12/15 | 0 |
| 합계 | 5,750,000 | 7,005,000 | | 120,000 |

외부몰 B의 1,500,000원은 11/23~29 구간 1,310,000원(12/2 지급)과 11/30 확정분 190,000원(12/9 지급)의 합입니다. 외부몰 A의 보류 120,000원은 반품 진행으로 외부몰이 묶어 둔 금액이라 예정금에 포함하되 따로 표시합니다.

## 지급 보류와 해제

| 사유 코드 | 방향 | 발생 상황 | 해제 조건 |
| --- | --- | --- | --- |
| `DISPUTE` | 받을 돈·줄 돈 | 금액 이의, 수량·단가 분쟁 | 합의 금액 확정, 차액 보정 라인 생성 |
| `RETURN_IN_PROGRESS` | 받을 돈 | 외부몰이 반품 진행 건 정산 유예 | 반품 완료 또는 철회 |
| `DOC_MISSING` | 줄 돈 | 매입 세금계산서 미수취, 계좌·사업자 정보 불일치 | 서류 수취·검증 완료 |
| `OFFSET_PENDING` | 줄 돈 | 같은 거래처 미수금 상계 승인 대기 | 상계 승인 또는 반려 |

보류는 정산 금액을 바꾸지 않고 **지급 시점만** 미룹니다. 정산 라인을 지우거나 0으로 만들면 해제 후 지급액의 근거가 사라집니다.

## 공급사 지급과 상계

매입 정산 확정 → 미지급금(`payables`) 등록 → 지급일 D-3 보류 점검 → 상계 → 지급 배치 승인 → 이체 결과 수신 순서입니다([매입 정산](./purchase-settlement.md)). 10월 매입분을 11월 30일에 지급하는 예시입니다.

| 공급사 | 미지급금 | 상계 | 보류 | 지급액 |
| --- | --- | --- | --- | --- |
| 공급사 S1 | 1,188,000 | −300,000 | 0 | 888,000 |
| 공급사 S2 | 2,640,000 | 0 | 2,640,000 (`DOC_MISSING`) | 0 |
| 공급사 S3 | 4,950,000 | 0 | 0 | 4,950,000 |
| 합계 | 8,778,000 | −300,000 | 2,640,000 | 5,838,000 |

S1은 우리 상품을 사 가는 거래처이기도 해서 미수금 300,000원이 있습니다. 상계는 지급 배치를 만들기 **전에** 처리해야 이체 금액이 맞고, 원장 기록은 [미수금](./receivables.md)의 채권 상계를 따릅니다. S2는 세금계산서 수취로 보류가 풀리면 수시 지급 배치로 처리합니다.

## 입금 확인과 매칭

받을 돈은 은행 입금 내역을 스케줄과 매칭해야 `PAID` 가 됩니다. 거래처(입금 계좌·입금자명 별칭), 일자(예정일 앞뒤 2영업일), 금액(예정 순액)을 기준으로 하고, 여러 회차가 한 번에 들어오는 다대일 매칭을 허용합니다.

11월 16일 외부몰 C 입금 3,960,000원은 예정액 4,010,000원보다 50,000원 적었습니다. 정산서에 출고 지연 페널티 50,000원이 차감되어 있었고, 이를 기타 차감 라인으로 추가한 뒤 매칭을 완료했습니다. 원인 확인 전까지는 `PARTIALLY_PAID` 로 둡니다.

## 정산 주기와 마감

주 정산 구간은 월말에 자주 걸칩니다. 외부몰 B의 10/26~11/1 구간은 11월 4일에 1,280,000원이 한 번에 들어오지만 귀속 월이 둘입니다.

```text
10/26~10/31 구매확정분 1,050,000 → 10월 말 정산 예정금에 포함
11/1 구매확정분          230,000 → 11월 귀속
11/4 입금 1,280,000 = 10월분 1,050,000 소멸 + 11월분 230,000 소멸
```

- 스케줄은 지급 단위로 하나지만 정산 라인은 `basis_date` 로 월별 귀속을 따로 가집니다.
- 출고 기준으로 매출을 인식한다면, 월말의 구매확정 대기와 정산 예정금 합계가 채널별 미수 잔액과 같아야 합니다. 이 검증을 [월마감](./monthly-closing.md) 체크리스트에 넣습니다.

## DB 설계

```sql
CREATE TABLE settlement_cycle_rules (
  id BIGINT PRIMARY KEY,
  partner_id BIGINT NOT NULL,               -- 외부몰, PG사, 공급사
  direction VARCHAR(10) NOT NULL,           -- RECEIVE / PAY
  cycle_type VARCHAR(10) NOT NULL,          -- DAILY / WEEKLY / MONTHLY
  basis_event VARCHAR(30) NOT NULL,         -- PURCHASE_CONFIRMED / PG_APPROVED / SETTLEMENT_CONFIRMED
  offset_days INT NOT NULL DEFAULT 0,       -- D+n, T+n
  offset_day_type VARCHAR(10) NOT NULL,     -- BUSINESS / CALENDAR
  payout_day TINYINT NULL,                  -- 주: 요일(1=월), 월: 일자(31=말일)
  holiday_rule VARCHAR(10) NOT NULL,        -- NEXT / PREV
  valid_from DATE NOT NULL,
  valid_to DATE NULL,
  UNIQUE (partner_id, direction, valid_from)
);

CREATE TABLE settlement_schedules (
  id BIGINT PRIMARY KEY,
  rule_id BIGINT NOT NULL,
  partner_id BIGINT NOT NULL,
  window_from DATE NOT NULL,                -- 정산 구간
  window_to DATE NOT NULL,
  expected_date DATE NOT NULL,              -- 달력 적용 후 예정일
  expected_net DECIMAL(18, 0) NOT NULL,     -- 예상 수수료 차감 후
  held_amount DECIMAL(18, 0) NOT NULL DEFAULT 0,
  matched_amount DECIMAL(18, 0) NOT NULL DEFAULT 0,
  settlement_id BIGINT NULL,                -- 확정 정산서(settlements.id)
  status VARCHAR(20) NOT NULL,              -- SCHEDULED / HELD / PARTIALLY_PAID / PAID / OVERDUE
  version INT NOT NULL,
  UNIQUE (rule_id, window_from, window_to),
  INDEX idx_ss_due (status, expected_date)
);

CREATE TABLE payout_holds (
  id BIGINT PRIMARY KEY,
  schedule_id BIGINT NULL,                  -- 받을 돈 보류
  payable_id BIGINT NULL,                   -- 줄 돈 보류(payables.id)
  reason_code VARCHAR(30) NOT NULL,         -- DISPUTE / RETURN_IN_PROGRESS / DOC_MISSING / OFFSET_PENDING
  held_amount DECIMAL(18, 0) NOT NULL,
  status VARCHAR(10) NOT NULL,              -- ACTIVE / RELEASED
  released_by BIGINT NULL,
  released_at TIMESTAMP NULL
);
```

입금 매칭 결과는 `deposit_matches(bank_txn_id, schedule_id, matched_amount, diff_reason_code)` 에 `UNIQUE (bank_txn_id, schedule_id)` 로 남깁니다. 임시공휴일이 나중에 지정되면 아직 도래하지 않은 스케줄의 `expected_date` 만 재계산하고, `PAID` 회차는 건드리지 않습니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 미입금 알림 오탐 | 임시공휴일 미반영 | 달력 갱신 시 미도래 스케줄 예정일 재계산 |
| 음수 회차 | 반품·취소가 확정분보다 큼 | 다음 회차 이월, 입금 0원 회차도 `PAID` 처리 |
| 보류 해제 후 지급 누락 | 해제만 하고 배치 미생성 | 해제 시 다음 지급 배치 대상 자동 편입 |

## 개발 체크리스트

- [ ] 정산 주기는 구조화된 규칙 테이블로 관리되고 유효기간 이력이 있다
- [ ] 정산 예정금과 구매확정 대기 금액이 분리 집계된다
- [ ] 보류는 지급 시점만 바꾸며 사유 코드 없이 걸 수 없다
- [ ] 상계는 지급 배치 생성 전에 처리된다
- [ ] 월말 구매확정 대기와 정산 예정금 합계를 채널별 미수 잔액과 대조한다

## 관련 문서

- [정산 개요](./settlement.md)
- [결제 대사](./payment-reconciliation.md)
- [매입 정산](./purchase-settlement.md)
- [미수금](./receivables.md)
- [월마감](./monthly-closing.md)
- [주문·결제·정산 금액 맞추기](../scenarios/order-payment-settlement.md)
