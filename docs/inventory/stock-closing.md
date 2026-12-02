---
title: 재고마감
description: 기간별 재고를 확정하고 이후 수불 변경을 제한하는 재고마감
sidebar_label: 재고마감
---

# 재고마감

재고마감은 특정 기간의 재고 수불과 기말재고를 확정하는 절차입니다. 마감 후에는 해당 기간의 수불 생성·수정이 제한되고, 기말재고는 마감 스냅샷으로 고정되어 다음 기간의 기초재고가 됩니다. 재고마감은 수량을 확정하고, 회계 마감은 그 수량에 단가를 곱한 재고자산 금액과 매출원가를 확정합니다. 따라서 재고마감이 회계 마감보다 먼저 끝나야 합니다.

| 구분 | 일마감 | 월 재고마감 | 회계 마감 |
| --- | --- | --- | --- |
| 목적 | 운영 숫자 점검 | 수량 확정, 기초재고 고정 | 금액·원가 확정 |
| 수정 제한 | 보통 없음 | 해당 월 수불 잠금 | 해당 월 전표 잠금 |
| 주관 | 물류 운영 | 물류 + 재무 | 재무 |

## 왜 필요한가

재고 보고서와 정산은 확정된 숫자를 필요로 합니다. 과거 재고가 계속 바뀌면 운영팀과 회계팀이 같은 숫자를 볼 수 없고, 10월 매출원가를 보고한 뒤 10월 재고가 바뀌면 이미 제출한 재무 수치를 설명할 수 없습니다. 또 수불부 전체를 처음부터 합산하는 방식은 데이터가 쌓일수록 느려지므로, 마감 스냅샷은 기간 재고 계산의 성능상 기준점 역할도 합니다.

## 마감 흐름

```mermaid
flowchart TD
  A["마감 대상 기간 선택"] --> B["사전 점검"]
  B --> C{"미처리 항목 있음?"}
  C -->|예| D["담당자 처리 후 재점검"]
  D --> B
  C -->|아니오| E["기간 상태 CLOSING (신규 수불 차단)"]
  E --> F["기말재고 계산과 스냅샷 저장"]
  F --> G["현재고 대사"]
  G --> H{"대사 차이 0?"}
  H -->|아니오| I["마감 중단, 원인 분석"]
  H -->|예| J["기간 상태 CLOSED"]
  J --> K["ERP 원가 계산 연동"]
```

사전 점검 항목은 다음과 같습니다.

| 점검 항목 | 확인 방법 |
| --- | --- |
| 미확정 입고 | 입고 검수 완료 후 확정되지 않은 입고 문서 |
| 미확정 출고 | 피킹 완료 후 출고확정되지 않은 출고 |
| 승인 대기 조정 | `stock_adjustments.adjustment_status = 'REQUESTED'` |
| 연동 실패 | `interface_messages.status = 'FAILED'` 중 재고 관련 메시지 |
| PDA 미동기화 | 오프라인 큐에 남아 있는 스캔 건 |
| 이동중 재고 | 출발했지만 도착 입고되지 않은 창고 이동 |

미처리 항목이 있다고 무조건 마감을 막으면 마감이 끝나지 않습니다. "차단" 항목(승인 대기 조정, 연동 실패)과 "경고" 항목(이동중 재고는 다음 달로 이월 가능)을 구분합니다.

## 기간 상태

```mermaid
stateDiagram-v2
  state "열림(OPEN)" as OPEN
  state "마감중(CLOSING)" as CLOSING
  state "마감(CLOSED)" as CLOSED
  state "재오픈(REOPENED)" as REOPENED
  [*] --> OPEN
  OPEN --> CLOSING: 마감 시작
  CLOSING --> OPEN: 점검 실패
  CLOSING --> CLOSED: 스냅샷 확정
  CLOSED --> REOPENED: 재무 승인 재오픈
  REOPENED --> CLOSING: 재마감
```

| 상태 | 신규 수불 | 의미 |
| --- | --- | --- |
| `OPEN` | 허용 | 일반 운영 |
| `CLOSING` | 차단 | 스냅샷 계산 중, 수불 유입 금지 |
| `CLOSED` | 차단 | 확정. 이 기간 `posting_date` 수불 불가 |
| `REOPENED` | 승인된 정정만 허용 | 예외적 재오픈, 이후 기간 재계산 필요 |

## 마감 스냅샷 설계

```sql
-- 마감 기간 상태는 정산·마감과 같은 공통 테이블 closing_periods를 사용합니다.
--   closing_type = 'MONTH', domain = 'STOCK', period_key = '2026-10'
-- (DDL은 docs/settlement-closing/daily-closing.md)

create table stock_closing_balances (
  id               bigint primary key,
  closing_period   char(7) not null,             -- closing_periods.period_key
  product_id          bigint      not null,
  warehouse_id     bigint      not null,
  stock_status     varchar(20) not null,         -- AVAILABLE, HOLD, DAMAGED, IN_TRANSIT
  beginning_qty    numeric(18, 3) not null,
  inbound_qty      numeric(18, 3) not null,      -- INBOUND_CONFIRM·INBOUND_CANCEL·RETURN_INBOUND·TRANSFER_IN 순합
  outbound_qty     numeric(18, 3) not null,      -- OUTBOUND_CONFIRM·OUTBOUND_CANCEL·TRANSFER_OUT·RETURN_TO_VENDOR 순감소 (양수로 저장)
  adjust_qty       numeric(18, 3) not null,      -- ADJUST_INCREASE·ADJUST_DECREASE·DISPOSAL 순증감 (stock-ledger.md 집계와 동일)
  status_move_qty  numeric(18, 3) not null,      -- STATUS_MOVE_OUT·STATUS_MOVE_IN 순증감 (상태별 행에서만 0이 아님)
  conversion_qty   numeric(18, 3) not null,      -- REPACK_*·ASSEMBLY_* 순증감 (소분·세트 조립·해체)
  closing_qty      numeric(18, 3) not null,      -- 기말재고
  closing_amount   numeric(18, 2),               -- ERP 원가 계산 후 회신값
  last_ledger_id   bigint not null,              -- 스냅샷에 포함된 마지막 수불 id
  created_at       timestamp not null,
  unique (closing_period, product_id, warehouse_id, stock_status),
  check (closing_qty = beginning_qty + inbound_qty - outbound_qty + adjust_qty + status_move_qty + conversion_qty)
);
```

설계 포인트는 다음과 같습니다.

- 기말 수량만이 아니라 기초·입고·출고·조정·상태 이동을 함께 저장해야 보고서를 수불부 재집계 없이 만들 수 있고, check 제약으로 스냅샷 자체의 산술 오류를 막습니다.
- 열 분류는 [재고 수불부](./stock-ledger.md)의 집계 쿼리와 맞춥니다. 폐기(`DISPOSAL`)는 출고가 아니라 `adjust_qty`에 넣고, 취소 유형은 원거래와 같은 열에 넣습니다. 스냅샷이 상태 단위라 정상 → 보류 같은 `STATUS_MOVE_*`는 행마다 0이 아니므로 `status_move_qty`로 따로 두고, 창고 합계에서는 상쇄됩니다. 소분·세트 조립·해체(`REPACK_*`, `ASSEMBLY_*`)는 상품이 바뀌어 상품별로 상쇄되지 않으므로 `conversion_qty`로 따로 둡니다. 같은 창고·상태 안의 `MOVE_*`는 합계 0이라 열을 두지 않습니다.
- 스냅샷 키는 창고·상태 단위로 둡니다. 로케이션·로트까지 마감하면 행 수가 지나치게 많아지고, 로케이션 이동은 회계상 의미가 없습니다. 로트 단위 추적이 규제상 필요한 품목만 별도 스냅샷을 둡니다.
- `last_ledger_id`는 스냅샷이 어떤 수불까지 포함했는지 기록합니다. 기간 판단은 `posting_date`로 하지만, 재계산 시 경계를 검증하는 데 사용합니다.

## 마감 잠금은 서버에서

마감 검증을 화면에서만 하면 API, 배치, 외부 연동, PDA 동기화로 들어오는 수불은 막을 수 없습니다. 수불을 기록하는 단일 함수에서 검증하고, 경쟁 조건을 피하기 위해 기간 행을 공유 잠금으로 읽습니다.

```sql
-- 수불 기록 트랜잭션 안에서
select status
  from closing_periods
 where closing_type = 'MONTH'
   and domain = 'STOCK'
   and period_key = to_char(:posting_date, 'YYYY-MM')
   for share;
-- CLOSING, CLOSED 이면 PERIOD_CLOSED 에러
```

마감 시작은 같은 행을 `for update`로 잠그고 `CLOSING`으로 바꾸므로, 마감 시작 이전에 시작된 수불 트랜잭션이 끝날 때까지 기다린 뒤 진입합니다.

## 마감 후 소급 정정

마감 후 과거 기간의 오류가 발견되는 것은 예외가 아니라 매달 생기는 일입니다. 처리 방식은 두 가지입니다.

| 방식 | 처리 | 장점 | 단점 |
| --- | --- | --- | --- |
| 당기 보정 (기본) | 열린 기간 `posting_date`로 보정 수불 생성, 원 발생일은 `occurred_at`과 참조 문서로 보관 | 마감 수치 불변, 단순 | 전기 보고서는 오류를 포함한 채 유지 |
| 재오픈 | 재무 승인 후 기간을 `REOPENED`로 바꾸고 정정 후 재마감 | 전기 수치 정확 | 이후 모든 기간 기초·기말 재계산, ERP 원가 재계산 |

예시입니다. 10월 마감 후 10월 15일 입고가 실제 100개가 아닌 90개였음이 11월 5일에 확인되었습니다. 입고 수량 오류는 실물 손실이 아니므로 조정(`ADJUST_DECREASE`)이 아니라 원 입고의 부분 취소로 처리합니다([발주에서 입고까지](../ordering/ordering-to-inbound.md)).

```text
[당기 보정]
11월 posting_date로 INBOUND_CANCEL -10
  reversal_of_ledger_id = 원 INBOUND_CONFIRM +100 수불 id, 참조 IN-20261015-007
발주 received_qty 누계 100 → 90 역반영 (발주 잔량 다시 계산)
매입이 이미 확정됐다면 10개분 매입 보정(매입 반품·차감 전표) ERP 전송
10월 기말 100 유지, 11월 기초 100, 11월 입고 열에 -10 포함

[재오픈]
10월 REOPENED → 원 입고 역수불 -100, 정정 입고 +90 (posting_date 10월)
10월 기말 100 → 90 재마감
11월 기초 90으로 재계산, 11월이 이미 마감됐다면 11월도 재오픈 대상
```

재오픈은 이후 기간 전체에 연쇄 영향을 주므로 재무 승인과 사유를 필수로 하고, 재마감 시 이전 스냅샷을 덮어쓰지 않고 버전 이력으로 남깁니다.

## API 설계

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/stock-closings/{period}/precheck` | 사전 점검 결과 |
| POST | `/stock-closings/{period}/close` | 마감 실행 (비동기 작업 ID 반환) |
| POST | `/stock-closings/{period}/reopen` | 재오픈 (재무 권한, 사유 필수) |
| GET | `/stock-closings/{period}/balances` | 마감 스냅샷 조회 |

```json
{
  "period": "2026-10",
  "blocking": [
    { "type": "PENDING_ADJUSTMENT", "count": 2 },
    { "type": "FAILED_INTERFACE", "count": 1 }
  ],
  "warnings": [
    { "type": "IN_TRANSIT", "count": 14 }
  ],
  "closable": false
}
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 마감 중 수불 유입 | 화면 외 경로의 검증 누락 | 수불 기록 단일 함수에서 기간 검증 |
| 마감 배치 중간 실패 | 대량 품목 처리 중 오류 | 스냅샷 저장을 기간 단위 트랜잭션 또는 재실행 가능한 삭제 후 재생성 |
| 자정 직후 PDA 동기화 | 오프라인 스캔 지연 | `posting_date`를 열린 기간으로 이월, `occurred_at` 보존 |
| ERP 원가 회신 지연 | 회계 마감 일정 차이 | `closing_amount`는 null 허용, 회신 시 갱신 |
| 재오픈 후 ERP 불일치 | ERP 재계산 미연동 | 재마감 이벤트를 ERP로 재전송 |

## 개발 체크리스트

- [ ] 기간 상태 테이블과 수불 기록 시 서버 검증
- [ ] 차단·경고 항목을 구분한 사전 점검
- [ ] 기초·입출고·조정·기말을 함께 저장하고 check 제약
- [ ] 마감 직후 현재고 대사 차이 0 확인
- [ ] 당기 보정을 기본, 재오픈은 승인과 버전 이력
- [ ] `posting_date`와 `occurred_at` 분리

## 관련 문서 링크

- [월마감](../settlement-closing/monthly-closing.md)
- [기초재고와 기말재고](./beginning-ending-stock.md)
- [재고 수불부](./stock-ledger.md)
- [재고 조정](./adjustment.md)
