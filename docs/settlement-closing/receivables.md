---
title: 미수금
description: 후불 거래처의 받을 돈을 관리하는 미수금 개념
sidebar_label: 미수금
---

# 미수금

미수금은 상품이나 서비스를 제공했지만 아직 받지 못한 금액입니다. 회계에서는 상거래에서 생긴 것을 외상매출금(매출채권)으로 구분하기도 하지만, 유통 시스템 화면과 실무에서는 거래처별 "받을 돈 잔액"을 통칭해 미수금이라고 부르는 경우가 많습니다. 이 문서도 그 의미로 사용합니다.

| 개념 | 의미 | 관리 단위 |
| --- | --- | --- |
| 미수금(채권) | 판매 후 받을 돈 | 거래처 × 청구 건 |
| 미지급금(채무) | 매입 후 줄 돈 | 공급사 × 정산 건 |
| 선수금 | 상품 제공 전에 먼저 받은 돈 | 거래처 잔액 |
| 여신 한도 | 미수금이 허용되는 최대치 | 거래처 |

## 왜 필요한가

- B2B 유통에서는 월 마감 후 청구, 익월 결제 같은 후불 거래가 일반적입니다.
- 미수가 오래되면 회수 가능성이 떨어지므로 경과 기간별 관리(에이징)가 필요합니다.
- 주문 가능 여부, 출고 보류가 미수 잔액과 [여신 한도](../erp/credit-limit.md)에 따라 결정됩니다. 예를 들어 한도 1,000만 원, 미수 950만 원인 거래처의 100만 원 주문은 한도를 50만 원 초과하므로 승인 대기가 됩니다.

## 업무 흐름

```mermaid
flowchart LR
  A["판매 정산 확정"] --> B["청구서/세금계산서"]
  B --> C["미수금 발생"]
  D["입금 내역"] --> E["입금 매칭"]
  E --> C
  C --> F["에이징 분석"]
  F --> G{"연체?"}
  G -- "예" --> H["독촉/출고 보류"]
  G -- "아니오" --> I["정상 관리"]
  J["매입 미지급금"] --> K["채권채무 상계"]
  K --> C
```

1. 판매 정산 확정 시 청구 건 단위로 미수금을 발생시키고 결제 조건으로 만기일을 계산합니다.
2. 은행 입금 내역을 거래처와 청구 건에 매칭해 미수를 소멸시킵니다.
3. 매일 에이징을 계산해 연체 거래처에 대해 독촉·출고 보류를 적용합니다.
4. 같은 거래처와 매입 거래도 있으면 합의에 따라 채권과 채무를 상계합니다.

## 미수금 원장 설계

미수 잔액을 거래처 테이블의 숫자 하나로 관리하면 언제 왜 바뀌었는지 추적할 수 없습니다. 재고 수불부처럼 **증감 원장**을 쌓고 잔액은 합계로 계산합니다.

| 원장 유형 | 부호 | 예시 |
| --- | --- | --- |
| `INVOICE` | + | 6월 매출 청구 3,300,000 |
| `RECEIPT` | − | 계좌 입금 4,000,000 |
| `CREDIT_NOTE` | − | 반품·에누리로 인한 감액 |
| `OFFSET` | − | 매입 채무와 상계 |
| `WRITE_OFF` | − | 대손 처리(승인 필요) |
| `ADJUST` | ± | 단수 차이, 오류 정정 |

`WRITE_OFF`로 대손 처리한 매출채권에 부가세가 포함되어 있었다면 부가세 대손세액공제를 받을 수 있는 경우가 있으므로, 요건과 증빙(파산·회수불능 입증 등)은 세무 확인 후 대손 처리 이력과 함께 보관합니다.

## 입금 매칭 예시

거래처 미수가 2건이고 4,000,000원이 입금된 경우, 만기가 빠른 순(FIFO)으로 충당합니다.

| 청구 건 | 만기일 | 청구액 | 충당액 | 잔액 |
| --- | --- | --- | --- | --- |
| 6월 청구 | 2026-07-31 | 3,300,000 | 3,300,000 | 0 |
| 7월 청구 | 2026-08-31 | 2,200,000 | 700,000 | 1,500,000 |
| 합계 | | 5,500,000 | 4,000,000 | 1,500,000 |

입금 메모에 특정 청구 건이 지정되어 있으면 FIFO보다 지정을 우선합니다. 입금액이 미수 합계보다 크면 초과분은 선수금으로 남기고 다음 청구에 자동 충당합니다. 입금자명이 거래처명과 다른 경우(대표자 개인명, 지점명)가 많으므로 거래처별 입금자명 별칭을 기준정보로 관리하면 자동 매칭률이 크게 올라갑니다.

## 에이징 표

기준일 2026-09-30, 만기 경과일 기준입니다.

| 거래처 | 미도래 | 1~30일 | 31~60일 | 61~90일 | 90일 초과 | 합계 |
| --- | --- | --- | --- | --- | --- | --- |
| 거래처 A | 2,200,000 | 1,100,000 | 0 | 0 | 0 | 3,300,000 |
| 거래처 B | 0 | 550,000 | 880,000 | 0 | 0 | 1,430,000 |
| 거래처 C | 0 | 0 | 0 | 770,000 | 1,650,000 | 2,420,000 |
| 합계 | 2,200,000 | 1,650,000 | 880,000 | 770,000 | 1,650,000 | 7,150,000 |

```text
경과일 = 기준일 − 만기일
  경과일 ≤ 0        → 미도래
  1 ~ 30           → 1~30일
  ...
  91 이상           → 90일 초과
연체 비중 = (7,150,000 − 2,200,000) / 7,150,000 ≈ 69.2%
```

에이징은 **발생일 기준**과 **만기일 기준** 두 가지가 있으므로 화면에 어느 기준인지 표시해야 합니다. 과거 시점 에이징(예: 6월 말 기준)을 다시 뽑을 수 있도록 원장 기반으로 계산하고, 월마감 시 스냅샷을 저장합니다.

## 채권 상계

거래처 B가 우리에게 상품을 납품하는 공급사이기도 한 경우입니다.

```text
B에 대한 미수금(채권) = 1,430,000
B에 대한 미지급금(채무) = 600,000
상계 금액 = min(1,430,000, 600,000) = 600,000
상계 후 미수금 = 830,000, 미지급금 = 0
```

상계는 양측 합의가 전제되므로 상계 합의(또는 약정) 근거를 첨부하고 승인을 거쳐야 합니다. 시스템에서는 미수 원장 `OFFSET` −600,000과 미지급 원장 `OFFSET` −600,000을 **하나의 트랜잭션**으로 기록하고 같은 `offset_id` 로 묶습니다. 한쪽만 기록되면 채권·채무 잔액이 영원히 맞지 않습니다.

## DB 설계

```sql
CREATE TABLE receivable_ledger (
  id BIGINT PRIMARY KEY,
  partner_id BIGINT NOT NULL,
  receivable_id BIGINT NULL,                -- 청구 건(receivables.id), 선수금 행은 NULL
  entry_type VARCHAR(20) NOT NULL,          -- INVOICE / RECEIPT / CREDIT_NOTE / OFFSET / WRITE_OFF / ADJUST
  amount DECIMAL(18, 0) NOT NULL,           -- 증가 +, 감소 −
  posting_date DATE NOT NULL,               -- 업무 귀속일
  ref_type VARCHAR(30) NOT NULL,            -- SETTLEMENT / BANK_TXN / OFFSET / MANUAL
  ref_id BIGINT NOT NULL,
  created_by BIGINT NOT NULL,
  created_at TIMESTAMP NOT NULL,
  UNIQUE NULLS NOT DISTINCT (entry_type, ref_type, ref_id, receivable_id)  -- PostgreSQL 15+
);

CREATE INDEX idx_rl_partner ON receivable_ledger (partner_id, posting_date);

CREATE TABLE receivables (
  id BIGINT PRIMARY KEY,
  partner_id BIGINT NOT NULL,
  settlement_id BIGINT NOT NULL,
  invoice_amount DECIMAL(18, 0) NOT NULL,
  open_amount DECIMAL(18, 0) NOT NULL,      -- 원장 합계로 갱신되는 잔액
  issue_date DATE NOT NULL,
  due_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL,              -- OPEN / PARTIALLY_PAID / CLOSED / WRITTEN_OFF
  version INT NOT NULL                      -- 낙관적 잠금
);

CREATE INDEX idx_rcv_due ON receivables (partner_id, status, due_date);
```

선수금(초과 입금) 행은 `receivable_id` 가 NULL입니다. 일반 `UNIQUE` 는 NULL끼리 서로 다른 값으로 보므로, 같은 입금의 선수금 행이 두 번 들어와도 막지 못합니다. PostgreSQL 15 이상에서는 위처럼 `NULLS NOT DISTINCT` 를 쓰고, 그 이전 버전이나 다른 DB에서는 선수금 행만 대상으로 하는 부분 유니크 인덱스를 따로 둡니다.

```sql
-- PostgreSQL 14 이하: 청구 건 행과 선수금 행을 각각 유니크로 보호
CREATE UNIQUE INDEX uq_rl_entry ON receivable_ledger (entry_type, ref_type, ref_id, receivable_id)
  WHERE receivable_id IS NOT NULL;
CREATE UNIQUE INDEX uq_rl_prepaid ON receivable_ledger (entry_type, ref_type, ref_id)
  WHERE receivable_id IS NULL;
```

입금 매칭과 상계가 같은 청구 건을 동시에 건드리면 잔액이 음수가 될 수 있으므로 `version` 기반 낙관적 잠금이나 거래처 단위 잠금을 사용합니다.

## API 설계

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/receivables/aging?asOf=2026-09-30` | 에이징 조회 |
| POST | `/receipts/{bankTxnId}/match` | 입금 매칭(자동/지정) |
| POST | `/offsets` | 채권채무 상계(승인 필요) |
| POST | `/receivables/{id}/write-off` | 대손 처리 요청 |

```json
{
  "partnerId": 2031,
  "receivableIds": [88120],
  "payableIds": [55310],
  "offsetAmount": 600000,
  "agreementFileId": 9912,
  "idempotencyKey": "OFS-2031-20260930-01"
}
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 입금자명 불일치로 미매칭 | 대표자명·지점명 입금 | 별칭 기준정보, 미확인 입금 큐에서 수동 매칭 |
| 같은 입금 이중 매칭 | 동시 처리 | 은행 거래 ID 유니크, 원장 유니크 제약 |
| 마감월 청구 감액 | 반품·단가 정정 | 당월 `CREDIT_NOTE` 로 반영, 원 청구 유지 |
| 과입금 | 중복 송금 | 선수금 처리 후 환불 또는 다음 청구 충당 |

## 개발 체크리스트

- [ ] 미수 잔액은 원장 합계로 재계산 가능하다
- [ ] 에이징 기준(발생일/만기일)과 구간을 설정으로 관리한다
- [ ] 상계는 채권·채무 양쪽 원장을 한 트랜잭션으로 기록한다
- [ ] 월마감 시 에이징 스냅샷을 저장한다
- [ ] 여신 한도 검사에 미출고 주문 금액까지 포함할지 정책이 정해져 있다

## 관련 문서

- [여신 한도](../erp/credit-limit.md)
- [판매 정산](./sales-settlement.md)
- [매입 정산](./purchase-settlement.md)
- [거래처 마스터](../master-data/partner-master.md)
- [정산 개요](./settlement.md)
