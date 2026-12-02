---
title: 일마감
description: 하루 단위 주문, 출고, 재고, 정산 데이터를 잠그는 일마감
sidebar_label: 일마감
---

# 일마감

일마감은 하루 단위 업무 데이터를 확정하고 이후 수정을 제한하는 절차입니다. 주문, 출고, 재고 수불, 배송, 결제 데이터를 업무일자 기준으로 점검하고, 일자별 집계를 만든 뒤 해당 일자를 잠급니다. 월마감이 회계 숫자를 확정하는 절차라면, 일마감은 매일의 운영 숫자를 고정해 월마감 때 한꺼번에 터지는 문제를 미리 걸러내는 장치입니다. 일마감·재고마감·월마감·회계마감의 구분은 [월마감](./monthly-closing.md)의 마감 유형을 참고합니다.

| 구분 | 일마감 | 월마감 |
| --- | --- | --- |
| 대상 | 업무일자 하루 | 회계월 전체 |
| 주요 산출물 | 일별 매출·출고·결제 집계, 미처리 목록 | 확정 매출·매입, 재고 원가, 세금계산서, 채권채무 |
| 잠금 범위 | 운영 데이터(출고확정 취소, 결제 내역 등) | 운영 + 정산 + 회계 데이터 |
| 해제 | 팀장급 승인으로 비교적 유연 | 재무 책임자 승인, 엄격 |
| 실행 | 매일 자동 배치 + 확인 | 월초 수일에 걸친 절차 |

## 왜 필요한가

- 매일 숫자가 바뀌면 일 매출 보고서, 물류 생산성 지표가 볼 때마다 달라집니다.
- 연동 실패 건(외부몰 수집 누락, WMS 확정 미전송)이 며칠 쌓인 뒤 발견되면 원인 추적이 어렵습니다.
- 전일 출고확정이 다음 날 오후에 취소되면 이미 발송된 송장·재고·매출이 서로 어긋납니다.

## 업무일자 정의

일마감의 단위는 달력 날짜가 아니라 **업무일자(업무 귀속일 `posting_date`)** 입니다. 물류센터가 새벽까지 출고하면 새벽 2시 출고를 전일 업무일자로 귀속시키는 규칙이 필요합니다.

```text
업무일 전환 시각 = 06:00 (KST)
2026-06-17 02:30 출고확정 → posting_date = 2026-06-16
2026-06-17 06:10 출고확정 → posting_date = 2026-06-17
```

`posting_date` 는 이벤트 발생 시 계산해 저장하고, 조회 시점에 다시 계산하지 않습니다. 전환 시각 설정이 바뀌어도 과거 데이터의 귀속일이 변하면 안 되기 때문입니다.

## 업무 흐름

```mermaid
flowchart TD
  A["업무일 종료"] --> B["사전 점검 배치"]
  B --> C{"차단 항목 있음?"}
  C -- "예" --> D["담당자 처리/예외 승인"]
  D --> B
  C -- "아니오" --> E["상태 CLOSING 전환(쓰기 차단)"]
  E --> F["일자별 집계 생성"]
  F --> G["집계 검증"]
  G --> H["상태 CLOSED"]
  H --> I["일마감 리포트 발송"]
```

1. 업무일 전환 후 사전 점검 배치가 체크리스트를 실행합니다.
2. **차단(BLOCK)** 항목이 남아 있으면 마감하지 않고, **경고(WARN)** 항목은 사유를 기록한 뒤 진행합니다.
3. 집계 중 데이터가 바뀌지 않도록 먼저 `CLOSING` 상태로 쓰기를 막습니다.
4. 집계가 끝나고 검증을 통과하면 `CLOSED` 로 전환합니다.

## 일마감 체크리스트

| 점검 항목 | 수준 | 기준 |
| --- | --- | --- |
| 피킹 완료 후 출고확정 미처리 | BLOCK | 0건 또는 다음 날 이월 승인 |
| WMS → ERP 출고확정 미전송 | BLOCK | 인터페이스 실패 0건 |
| 외부몰 주문 수집 실패 | BLOCK | 마지막 수집 성공 시각이 업무일 종료 이후 |
| 결제 승인 후 주문 미생성 | BLOCK | 0건 |
| 송장 미발행 출고확정 | WARN | 사유 기록 |
| 재고 음수 로케이션 | WARN | 조정 요청 등록 |
| 환불 요청 후 PG 취소 미완료 | WARN | 재처리 큐 등록 |
| 재고 수불 합계와 현재고 불일치 | BLOCK | 차이 0 |

```text
수불 검증식 (상품·창고별, 당일 posting_date 수불 합계)
전일 마감재고
  + 입고(INBOUND_CONFIRM, INBOUND_CANCEL은 −)
  − 출고(OUTBOUND_CONFIRM, OUTBOUND_CANCEL은 +)
  + 반품입고(RETURN_INBOUND) − 공급사반품(RETURN_TO_VENDOR)
  + 이동입고(TRANSFER_IN) − 이동출고(TRANSFER_OUT)
  ± 조정·폐기(ADJUST_INCREASE, ADJUST_DECREASE, DISPOSAL)
  ± 소분·조립(REPACK_*, ASSEMBLY_*)
  = 당일 마감재고
예) 120 + 50 − 80 + 5 − 3 + 10 − 6 + (−2) = 94 → 스냅샷 94와 일치해야 함
```

같은 창고 안의 `MOVE_OUT`/`MOVE_IN`, `STATUS_MOVE_OUT`/`STATUS_MOVE_IN` 은 상품·창고 합계에서 0이 되므로 식에서 빠지지만, 로케이션·상태 단위로 검증할 때는 포함합니다. 수불 유형 목록은 [재고 수불부](../inventory/stock-ledger.md)를 따릅니다.

## 마감 잠금 설계

### 마감 테이블

```sql
CREATE TABLE closing_periods (
  id BIGINT PRIMARY KEY,
  closing_type VARCHAR(10) NOT NULL,        -- DAY / MONTH
  domain VARCHAR(20) NOT NULL,              -- SALES / PURCHASE / STOCK / PAYMENT / ALL
  company_id BIGINT NOT NULL,
  period_key VARCHAR(10) NOT NULL,          -- '2026-06-16' 또는 '2026-06'
  status VARCHAR(20) NOT NULL,              -- OPEN / CLOSING / CLOSED / REOPENED
  closed_at TIMESTAMP NULL,
  closed_by BIGINT NULL,
  version INT NOT NULL,                     -- 상태 전이 경합 방지
  UNIQUE (closing_type, domain, company_id, period_key)
);

CREATE TABLE closing_check_results (
  id BIGINT PRIMARY KEY,
  closing_period_id BIGINT NOT NULL,
  check_code VARCHAR(40) NOT NULL,          -- UNCONFIRMED_OUTBOUND 등
  severity VARCHAR(10) NOT NULL,            -- BLOCK / WARN
  fail_count INT NOT NULL,
  waived_by BIGINT NULL,                    -- 예외 승인자
  waive_reason VARCHAR(500) NULL,
  checked_at TIMESTAMP NOT NULL
);

CREATE TABLE daily_closing_summaries (
  closing_period_id BIGINT NOT NULL,
  channel_id BIGINT NOT NULL,
  order_count INT NOT NULL,
  shipped_amount DECIMAL(18, 0) NOT NULL,
  returned_amount DECIMAL(18, 0) NOT NULL,
  payment_amount DECIMAL(18, 0) NOT NULL,
  refund_amount DECIMAL(18, 0) NOT NULL,
  PRIMARY KEY (closing_period_id, channel_id)
);
```

### 어디서 강제하는가

마감 검사를 화면 버튼 비활성화로만 하면 API 직접 호출, 배치, 외부 연동 수신으로 얼마든지 우회됩니다. 마감 여부는 **도메인 서비스의 쓰기 경로 공통 지점**에서 검사합니다.

```text
assertPeriodOpen(domain, companyId, postingDate)
  1) 월마감 조회: closing_periods(MONTH, domain, period_key = YYYY-MM)
  2) 일마감 조회: closing_periods(DAY, domain, period_key = YYYY-MM-DD)
  3) 둘 중 하나라도 CLOSING 또는 CLOSED → PERIOD_CLOSED 예외
```

- **API**: 출고확정 취소, 결제 취소, 정산 라인 생성 등 모든 쓰기 서비스가 호출합니다. 응답은 HTTP 409와 에러 코드 `PERIOD_CLOSED`.
- **배치**: 대상 업무일자가 마감이면 해당 건을 건너뛰지 않고 "다음 업무일 보정 대상"으로 큐에 넣습니다. 조용히 건너뛰면 누락이 됩니다.
- **연동 수신**: 외부몰 반품, PG 취소처럼 외부에서 과거 일자 이벤트가 오면 원 일자가 아닌 **수신 업무일자**로 기록합니다.
- **DB**: 우회 방지를 위해 핵심 테이블에 트리거로 이중 검사하기도 하지만, 성능과 운영 편의를 고려해 서비스 계층 검사를 기본으로 하고 트리거는 최후 방어선으로만 둡니다.

`CLOSING` 전환과 쓰기 요청이 경합하면 마감 집계에 빠지는 거래가 생깁니다. 상태 전환은 `version` 조건부 업데이트로 하고, 쓰기 트랜잭션은 마감 행을 공유 잠금으로 읽어 전환과 직렬화합니다.

## 마감 해제와 감사 로그

일마감 해제는 월마감보다 유연하지만 반드시 기록을 남깁니다. 해제 권한은 역할(`CLOSING_REOPEN_DAY`)로 분리하고, 사유를 필수 입력받아 `closing_audit_logs` 에 저장합니다. 상세 설계는 [월마감](./monthly-closing.md)의 마감 해제 절차와 같은 테이블을 사용합니다. 해당 월이 이미 월마감되었다면 일마감 해제는 불가합니다.

## 예시

6월 16일 일마감 후 6월 16일 출고확정 건의 취소 요청이 들어오면 원 출고를 수정하지 않습니다. 6월 17일 업무일자로 반대 수불(`OUTBOUND_CANCEL`)과 매출 차감 라인을 생성하고, 원 거래 ID를 참조로 남깁니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 마감 배치 중단 | 집계 쿼리 타임아웃 | `CLOSING` 상태 유지, 재실행은 집계 삭제 후 재생성(멱등) |
| `CLOSING` 이 장시간 지속 | 배치 장애 후 방치 | 경과 시간 알림, 수동 롤백 기능(`OPEN` 복귀, 감사 로그) |
| 마감 후 외부몰 지연 주문 수신 | 외부몰 API 지연 | 수신 업무일자로 등록, 원 주문일은 별도 컬럼 |
| 주말 무인 마감 | 담당자 부재 | BLOCK 없으면 자동 마감, 있으면 다음 영업일 처리 |

## 개발 체크리스트

- [ ] 모든 쓰기 경로가 `assertPeriodOpen` 을 호출한다
- [ ] 업무일자는 이벤트 시점에 계산해 저장한다
- [ ] 체크리스트 항목은 코드가 아닌 설정 테이블로 추가할 수 있다
- [ ] 마감 상태 전환은 `version` 조건부 UPDATE로 하고, 수불 등 쓰기 트랜잭션은 기간 행을 공유 잠금(`FOR SHARE`)으로 읽어 전환과 직렬화한다
- [ ] 마감 이후 이벤트는 수신 업무일자의 보정 거래로 기록된다

## 관련 문서

- [월마감](./monthly-closing.md)
- [배치](../dev-notes/batch.md)
- [재고 수불부](../inventory/stock-ledger.md)
- [확정 취소](../wms/confirmation-cancel.md)
