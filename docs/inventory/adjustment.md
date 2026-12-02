---
title: 재고 조정
description: 실사 차이, 파손, 분실을 재고에 반영하는 조정 절차
sidebar_label: 재고 조정
---

# 재고 조정

재고 조정은 정상 입출고가 아닌 이유로 재고 수량을 늘리거나 줄이는 처리입니다. 실사 차이, 파손, 분실, 유통기한 경과, 시스템 오류 보정 등이 해당합니다. 조정은 수량만 바꾸는 기능이 아니라 "누가, 왜, 어떤 근거로, 누구의 승인을 받아" 재고를 바꿨는지 남기는 업무 문서이며, 금액 기준으로는 회계상 손실 또는 이익을 만드는 거래입니다.

| 구분 | 재고 조정 | 상태 이동 | 역수불 |
| --- | --- | --- | --- |
| 수량 총량 변화 | 있음 | 없음 (상태만 변경) | 원거래 상쇄 |
| 예시 | 실사 -3, 분실 -1 | 정상 → 불량, 정상 → 보류 | 출고확정 취소 |
| 승인 | 필요 | 보통 불필요 (검수 권한) | 원문서 취소 권한 |
| 회계 영향 | 감모손실/이익 분개 | 없음 (평가손실은 별도) | 원분개 역분개 |
| 수불 유형 | `ADJUST_INCREASE` / `ADJUST_DECREASE` | `STATUS_MOVE_OUT` / `STATUS_MOVE_IN` | `OUTBOUND_CANCEL` 등 |

파손 상품을 불량 재고로 옮기는 것은 상태 이동이고, 불량 재고를 폐기하는 시점에 `DISPOSAL` 감소 수불과 폐기손실이 발생합니다. 둘을 하나의 "조정"으로 합치면 불량 재고 현황을 추적할 수 없습니다.

## 왜 필요한가

현실의 창고는 항상 장부와 정확히 일치하지 않습니다. 조정은 차이를 감추는 기능이 아니라 승인된 근거로 차이를 반영하는 절차입니다. 조정 권한이 느슨하면 피킹 오류나 연동 누락이 조정으로 덮여 같은 문제가 반복되고, 반대로 너무 엄격하면 실사 차이가 장기간 미반영되어 가용재고가 틀린 채로 판매가 이어집니다.

## 사유코드

| 코드 | 의미 | 방향 | 증빙 | 회계 처리 |
| --- | --- | --- | --- | --- |
| `CNT_DIFF` | 실사 차이 | 증감 | 실사표 번호 | 재고자산감모손실 (정상 범위) |
| `DAMAGE` | 파손·변질 | 감소 | 사진 | 재고자산폐기손실 |
| `LOSS` | 분실·도난 | 감소 | 경위서 | 재고자산감모손실 (비정상 시 영업외) |
| `EXPIRED` | 유통기한 경과 | 감소 | 로트·기한 | 재고자산폐기손실 |
| `FOUND` | 미등록 재고 발견 | 증가 | 사진, 로케이션 | 감모손실 환입 또는 잡이익 |
| `SAMPLE` | 샘플·내부 사용 | 감소 | 사용 요청서 | 견본비, 복리후생비 등 비용 계정 |
| `SYS_FIX` | 시스템 오류 보정 | 증감 | 장애 티켓 | 원인 거래의 계정으로 정정 |

사유코드는 기준정보로 관리하고, 코드별로 허용 방향·증빙 필수 여부·회계 계정을 매핑합니다. "기타" 코드는 만들지 않거나 상세 사유 입력을 필수로 둡니다. 기타가 생기면 조정의 절반이 기타로 들어옵니다.

## 승인 워크플로

```mermaid
stateDiagram-v2
  state "작성(DRAFT)" as DRAFT
  state "승인요청(REQUESTED)" as REQUESTED
  state "승인(APPROVED)" as APPROVED
  state "반영(POSTED)" as POSTED
  state "반려(REJECTED)" as REJECTED
  state "취소(CANCELED)" as CANCELED
  [*] --> DRAFT
  DRAFT --> REQUESTED: 승인 요청
  DRAFT --> CANCELED: 작성자 취소
  REQUESTED --> APPROVED: 승인
  REQUESTED --> REJECTED: 반려
  REJECTED --> DRAFT: 수정 후 재작성
  APPROVED --> POSTED: 수불 생성
  POSTED --> [*]
```

승인 단계는 조정 금액(수량 × 단가) 기준으로 나눕니다.

| 조정 금액 (절대값 합계) | 승인자 |
| --- | --- |
| 10만 원 이하 | 창고 팀장 |
| 10만 원 초과 ~ 100만 원 이하 | 창고장 |
| 100만 원 초과 | 창고장 + 재무 담당 |

요청자와 승인자는 같은 사람이 될 수 없도록 서버에서 검증합니다. 승인 화면에는 조정 수량뿐 아니라 최근 30일 같은 품목·로케이션의 조정 이력을 함께 보여줘야 반복 조정을 걸러낼 수 있습니다.

## 반영 시점의 재검증

조정 요청 시 장부 수량(`book_qty`)을 저장해 두지만, 승인까지 몇 시간이 걸리는 동안 출고가 일어날 수 있습니다. 반영(`POSTED`) 시점에 차이가 아닌 "조정 수량"만 반영해야 합니다.

```text
요청 시점 : 장부 100, 실사 97 → 조정 수량 -3
승인 대기 중 출고 5
반영 시점 : 장부 95 → 95 + (-3) = 92   (올바름)
잘못된 구현 : 현재고를 실사 수량 97로 덮어쓰기 → 출고 5개가 사라짐
```

감소 조정으로 가용재고가 음수가 되는 경우(이미 예약된 수량까지 사라지는 경우)에는 반영은 하되 해당 예약을 백오더로 전환하거나 담당자에게 알림을 보냅니다.

## 회계 연동

조정이 반영되면 ERP에 재고자산 조정 분개를 전송합니다. 상품 P-1001 이동평균단가 12,000원, 실사 차이 -3개 예시입니다.

```text
[감소 조정: CNT_DIFF -3, 12,000원]
(차) 재고자산감모손실   36,000   /   (대) 상품   36,000

[파손 폐기: DAMAGE -2]
(차) 재고자산폐기손실   24,000   /   (대) 상품   24,000

[증가 조정: FOUND +1]
(차) 상품               12,000   /   (대) 재고자산감모손실(환입)   12,000
```

정상적인 범위의 감모는 매출원가에, 비정상적인 감모(도난 등)는 영업외비용으로 처리하는 것이 일반적이므로, 계정 매핑은 회계팀과 사유코드 단위로 합의합니다. 분개 금액은 반영 시점의 단가로 확정해 조정 라인에 저장하고, 이후 단가가 바뀌어도 재계산하지 않습니다. ERP 전송은 outbox 테이블을 통해 비동기로 처리하고 조정 번호를 멱등키로 사용합니다.

## DB 설계

```sql
create table stock_adjustments (
  id                 bigint primary key,
  adjustment_no      varchar(30) not null unique,      -- ADJ-202611-00012
  warehouse_id       bigint      not null,
  reason_code        varchar(20) not null,             -- CNT_DIFF, DAMAGE ...
  reason_detail      varchar(500),
  source_type        varchar(40),                      -- STOCK_TAKING, CLAIM 등
  source_id          varchar(80),                      -- 근거 문서 번호 (실사 문서 등, stock_ledger.source_id와 별개)
  adjustment_status  varchar(20) not null,             -- DRAFT, REQUESTED, APPROVED, POSTED, REJECTED, CANCELED
  total_amount       numeric(18, 2) not null default 0,-- 승인 단계 판단용 절대값 합계
  requested_by       varchar(50),
  approved_by        varchar(50),
  posting_date       date,                             -- 재고마감 기간 판단 기준
  posted_at          timestamp,
  created_at         timestamp not null
);

create table stock_adjustment_lines (
  id                 bigint primary key,
  adjustment_id      bigint not null references stock_adjustments(id),
  product_id            bigint      not null,
  location_id        bigint      not null,
  lot_no             varchar(50) not null default '-',
  stock_status       varchar(20) not null,
  book_qty           numeric(18, 3) not null,          -- 요청 시점 장부 수량 (참고용)
  counted_qty        numeric(18, 3),                   -- 실사 수량 (실사 기반일 때)
  adjust_qty         numeric(18, 3) not null,          -- 반영할 증감 수량 (+/-)
  unit_cost          numeric(18, 4),                   -- 반영 시점 확정 단가
  ledger_id          bigint,                           -- 생성된 stock_ledger.id
  unique (adjustment_id, product_id, location_id, lot_no, stock_status)
);
```

반영 시 라인마다 `stock_ledger`에 `ADJUST_INCREASE` 또는 `ADJUST_DECREASE`를 `source_type = 'STOCK_ADJUSTMENT'`, `source_id = stock_adjustment_lines.id`(BIGINT 라인 ID)로 기록하고, `stock_snapshots`를 같은 트랜잭션에서 갱신합니다.

## API 설계

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| POST | `/stock-adjustments` | 조정 작성 (DRAFT) |
| POST | `/stock-adjustments/{id}/request` | 승인 요청 |
| POST | `/stock-adjustments/{id}/approve` | 승인 후 즉시 반영 |
| POST | `/stock-adjustments/{id}/reject` | 반려 (사유 필수) |

```json
{
  "warehouseId": 1,
  "reasonCode": "CNT_DIFF",
  "sourceType": "STOCK_TAKING",
  "sourceId": "ST-202611-003",
  "lines": [
    { "productId": 1001, "productCode": "P-1001", "locationId": 5103, "locationCode": "A-01-03", "lotNo": "-", "stockStatus": "AVAILABLE", "adjustQty": -3 }
  ]
}
```

| 에러 코드 | 의미 |
| --- | --- |
| `SELF_APPROVAL_NOT_ALLOWED` | 요청자와 승인자가 동일 |
| `PERIOD_CLOSED` | `posting_date`가 마감된 기간 |
| `REASON_DIRECTION_MISMATCH` | 감소 전용 사유코드로 증가 요청 |
| `INVALID_STATUS_TRANSITION` | 이미 반영된 조정 재승인 |

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 승인 버튼 중복 클릭 | 동시 요청 | 상태 조건부 UPDATE (`where adjustment_status = 'REQUESTED'`) |
| 수불은 생성, ERP 분개 누락 | 연동 실패 | outbox 재시도, 조정 번호 멱등키 |
| 반영된 조정이 잘못됨 | 실사 입력 오류 | 조정 취소 대신 반대 방향 조정 신규 작성 |
| 마감 기간 조정 요청 | 전월 실사 결과 지연 | 당월 `posting_date`로 반영, 원 실사일은 참조로 보관 |
| 같은 로케이션 반복 조정 | 근본 원인 미해결 | 조정 빈도 리포트, 일정 횟수 초과 시 재실사 지시 |

## 개발 체크리스트

- [ ] 사유코드별 방향·증빙·계정 매핑을 기준정보로 관리
- [ ] 금액 기준 승인 단계와 자기 승인 금지
- [ ] 반영 시 덮어쓰기가 아닌 증감 수량 반영
- [ ] 수불·현재고 갱신은 한 트랜잭션, ERP 분개는 outbox
- [ ] 반영 단가를 라인에 확정 저장
- [ ] 마감 기간 검증과 반복 조정 모니터링

## 관련 문서 링크

- [장부재고와 실재고](./book-stock-vs-actual-stock.md)
- [재고 수불부](./stock-ledger.md)
- [재고실사](../wms/stock-taking.md)
- [재고마감](./stock-closing.md)
- [ERP-WMS 연동](../integration/erp-wms.md)
