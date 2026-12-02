---
title: 결제 대사
description: 주문 결제 금액과 PG/플랫폼 입금 내역을 맞추는 결제 대사
sidebar_label: 결제 대사
---

# 결제 대사

결제 대사는 내부 주문 결제 내역과 PG사, 카드사, 외부몰의 정산·입금 내역을 건별로 비교해 차이를 찾아내는 업무입니다. "결제가 성공했다"는 내부 기록과 "돈이 실제로 들어왔다"는 외부 기록 사이에는 취소, 부분취소, 수수료, 입금 지연이 끼어 있어 금액과 날짜가 항상 어긋납니다.

| 구분 | PG 결제 대사 | 외부몰 정산 대사 |
| --- | --- | --- |
| 비교 대상 | 내부 결제·환불 내역 vs PG 거래·정산 파일 | 내부 주문·출고·반품 vs 외부몰 정산 내역 |
| 매칭 키 | PG 거래번호(TID), 주문번호 | 외부몰 주문번호, 상품주문번호 |
| 기준일 | 승인일·취소일, 입금일은 T+n | 대개 구매확정일, 정산 지급일 |
| 주요 차이 | 수수료, 부분취소, 입금 지연 | 수수료율, 쿠폰 부담, 배송비, 반품 반영 시점 |

## 왜 필요한가

- 결제 승인 응답을 받지 못해(타임아웃) 내부는 실패인데 PG에서는 승인된 건이 생깁니다. 대사로만 찾을 수 있습니다.
- 부분취소가 여러 번 일어나면 원거래와 연결하지 않고는 잔액을 맞출 수 없습니다.
- PG·외부몰 입금액은 수수료가 차감된 순액이라 그대로 매출로 쓰면 매출이 과소 계상됩니다.

## PG 결제 대사 흐름

```mermaid
sequenceDiagram
  participant OMS as OMS 결제
  participant PG as PG사
  participant REC as 대사 배치
  participant BANK as 입금 계좌
  OMS->>PG: 승인/취소 요청
  PG-->>OMS: 승인번호, TID
  PG->>REC: D+1 거래내역 파일
  REC->>REC: TID 기준 건별 매칭
  PG->>BANK: T+n 정산 입금
  BANK->>REC: 입금 내역
  REC->>REC: 입금액 = 승인 - 취소 - 수수료 검증
```

1. **거래 대사(D+1)**: 전일 승인·취소 내역을 PG 거래내역 파일과 TID 기준으로 건별 매칭합니다.
2. **정산 대사**: PG 정산 파일의 건별 수수료와 정산 예정액을 검증합니다.
3. **입금 대사(T+n)**: 실제 계좌 입금액이 정산 예정액 합계와 같은지 확인합니다.

세 단계를 분리해야 "거래는 맞는데 입금이 안 들어온" 경우와 "입금은 들어왔는데 건별 수수료가 틀린" 경우를 구분할 수 있습니다.

## 거래 유형과 매칭 규칙

| 유형 | 내부 기록 | PG 기록 | 매칭 규칙 |
| --- | --- | --- | --- |
| 승인 | `payments` 1건 | 승인 1건 | TID + 금액 일치 |
| 전체취소 | `payment_cancels` 1건 | 취소 1건(원 TID 참조) | 원 TID + 취소금액 |
| 부분취소 | `payment_cancels` n건 | 부분취소 n건 | 원 TID + 취소 차수(또는 취소 거래번호) |
| 망취소 | 실패 처리 | 승인 후 자동 취소 | 승인·취소 쌍이 순액 0인지 확인 |

부분취소는 반드시 원거래를 참조해야 합니다. 결제 10,000원 후 3,000원 부분환불이 있으면 대사 기준 잔액은 7,000원입니다. 이후 2,000원을 한 번 더 부분취소하면 잔액 5,000원이 되고, 누적 취소액이 원 승인액을 넘는 요청은 PG 호출 전에 내부에서 막아야 합니다.

## 입금 금액 계산 예시

PG 수수료율 2.5%, 정산 주기 T+2 영업일, 취소 시 수수료도 비례 환급되는 계약을 가정합니다. PG 수수료에는 부가세가 붙는 것이 일반적이며, 계약별로 다른 것은 수수료율이 부가세 포함인지 별도인지와 취소 시 수수료 환급 여부입니다. 이 조건은 실제 계약을 기준정보로 관리하고, PG사가 발행하는 수수료 세금계산서는 매입세액 대사 대상으로 월별 수수료 합계와 맞춥니다.

2026년 6월 16일(화) 거래:

| 거래 | 유형 | 금액 | 수수료 |
| --- | --- | --- | --- |
| 주문 A | 승인 | 50,000 | 1,250 |
| 주문 B | 승인 | 30,000 | 750 |
| 주문 C | 승인 | 20,000 | 500 |
| 주문 D(6/15 승인분) | 취소 | −15,000 | −375 |
| 합계 | | 85,000 | 2,125 |

```text
승인 합계 = 50,000 + 30,000 + 20,000 = 100,000
취소 합계 = 15,000
수수료     = 100,000 × 2.5% − 15,000 × 2.5% = 2,500 − 375 = 2,125
입금 예정액 = 85,000 − 2,125 = 82,875
입금 예정일 = 6/16(화) + 2영업일 = 6/18(목)
```

6월 19일(금) 거래는 주말을 건너뛰어 6월 23일(화)에 입금됩니다. 공휴일 달력을 기준정보로 두지 않으면 입금 예정일 계산이 틀려 "미입금" 알림이 잘못 뜹니다. 또한 취소 금액이 그날 승인 금액보다 크면 입금액이 음수가 되므로, PG는 다음 정산분에서 차감(상계)하는 경우가 많습니다. 이 경우 내부에서도 음수 정산 예정액을 이월 처리해야 합니다.

## 외부몰 정산 대사

외부몰은 주문 단위가 아니라 **상품주문번호(라인) 단위**로 정산 내역을 내려주는 경우가 많습니다. 내부 주문번호와의 매핑은 수집 시점에 저장해 둔 매핑 테이블을 사용합니다.

```text
외부몰 정산 행: 외부주문번호 E-1001, 상품주문번호 E-1001-02
  → external_order_mappings 조회 → 내부 order_id 5501, order_line_id 9902
  → 해당 라인의 SALE/RETURN/SHIPPING 정산 라인(settlement_lines, settlement_type = 'SALES')과 비교
```

| 차이 유형 | 예시 | 처리 |
| --- | --- | --- |
| 내부에만 존재 | 출고했는데 외부몰 정산 내역 없음 | 구매확정 대기 여부 확인, 다음 회차로 이월 |
| 외부에만 존재 | 수집 누락 주문, 수기 주문 | 주문 수집 재처리, 매핑 등록 |
| 수수료율 차이 | 카테고리 변경, 프로모션 수수료 | 수수료 기준정보 이력 확인 후 보정 |
| 쿠폰 부담 차이 | 플랫폼 부담으로 알았으나 판매자 부담 | 쿠폰 부담 주체 기준정보 수정, 차액 보정 |
| 배송비 차이 | 도서산간 추가 배송비, 반품 배송비 | 배송비 정산 라인 추가 |
| 반품 반영 시점 차이 | 내부는 6월 반품, 외부몰은 7월 정산 차감 | 기간 걸침으로 분류, 다음 회차 자동 재대사 |
| 단수 차이 | 수수료 원 미만 처리 방식 차이 | 허용 오차 이내 자동 승인 |

## DB 설계

```sql
CREATE TABLE pg_transactions (
  id BIGINT PRIMARY KEY,
  pg_code VARCHAR(20) NOT NULL,             -- PG사 코드
  tid VARCHAR(64) NOT NULL,                 -- PG 거래번호
  original_tid VARCHAR(64) NULL,            -- 취소 시 원거래 TID
  cancel_seq INT NOT NULL DEFAULT 0,        -- 부분취소 차수
  txn_type VARCHAR(20) NOT NULL,            -- APPROVE / CANCEL / PARTIAL_CANCEL
  order_no VARCHAR(40) NULL,                -- PG에 전달한 주문번호
  amount DECIMAL(18, 0) NOT NULL,
  fee_amount DECIMAL(18, 0) NOT NULL,
  txn_date DATE NOT NULL,
  expected_deposit_date DATE NOT NULL,      -- T+n 영업일
  file_import_id BIGINT NOT NULL,           -- 수집 파일
  UNIQUE (pg_code, tid, cancel_seq)
);

CREATE TABLE recon_results (
  id BIGINT PRIMARY KEY,
  recon_type VARCHAR(20) NOT NULL,          -- PG_TXN / PG_DEPOSIT / MALL
  recon_date DATE NOT NULL,
  internal_ref_type VARCHAR(30) NULL,       -- PAYMENT / SETTLEMENT_LINE
  internal_ref_id BIGINT NULL,
  external_ref VARCHAR(64) NULL,            -- TID 또는 외부 상품주문번호
  internal_amount DECIMAL(18, 0) NULL,
  external_amount DECIMAL(18, 0) NULL,
  diff_amount DECIMAL(18, 0) NOT NULL,
  result VARCHAR(20) NOT NULL,              -- MATCHED / DIFF / INTERNAL_ONLY / EXTERNAL_ONLY / CARRIED
  diff_reason_code VARCHAR(30) NULL,
  resolved_by BIGINT NULL,
  resolved_at TIMESTAMP NULL
);

CREATE INDEX idx_recon_open ON recon_results (recon_type, result, recon_date);
```

같은 정산 파일을 두 번 올려도 `UNIQUE (pg_code, tid, cancel_seq)` 로 중복 적재를 막습니다. 파일 단위 멱등성은 파일 해시를 `file_imports` 에 저장해 처리합니다.

## API 설계

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| POST | `/recon/pg/files` | PG 거래·정산 파일 업로드(멱등키: 파일 해시) |
| POST | `/recon/pg/run` | 기간 대사 실행 |
| GET | `/recon/results?result=DIFF` | 미해결 차이 조회 |
| POST | `/recon/results/{id}/resolve` | 차이 사유 등록 및 해소 |

```json
{
  "reconResultId": 30211,
  "diffReasonCode": "FEE_RATE_CHANGED",
  "memo": "6/10부터 카테고리 수수료 10.8%→11% 변경 반영",
  "createAdjustment": true
}
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| PG 승인, 내부 실패 | 승인 응답 타임아웃 | 대사에서 `EXTERNAL_ONLY` 탐지 → 주문 복구 또는 취소 요청 |
| 내부 성공, PG 없음 | 웹훅 위조·테스트 키 혼용 | 승인 조회 API로 재확인, 주문 보류 |
| 입금액 부족 | 이전 회차 취소분 상계, 보증금 유보 | 상계 내역 파일과 대조, 이월 잔액 관리 |
| 자정 경계 거래 | PG 기준일과 내부 기준일 시간대 차이 | 업무일자 산정 규칙 통일(KST 기준) |

## 개발 체크리스트

- [ ] 결제·취소 시 PG TID와 내부 주문번호를 모두 저장한다
- [ ] 부분취소는 원 TID와 차수로 연결되고 누적 취소액을 검증한다
- [ ] 거래 대사, 정산 대사, 입금 대사가 분리되어 있다
- [ ] 영업일 달력으로 입금 예정일을 계산한다
- [ ] 차이 건은 사유 코드 없이 해소할 수 없다

## 관련 문서

- [PG 연동](../integration/payment-gateway.md)
- [환불 프로세스](../delivery-return/refund-process.md)
- [외부몰 연동](../integration/external-mall.md)
- [외부 코드 매핑](../master-data/external-code-mapping.md)
- [플랫폼 수수료](./platform-fee.md)
