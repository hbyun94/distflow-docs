---
title: 기초재고와 기말재고
description: 기간별 재고 보고서에서 기초재고와 기말재고를 계산하는 방식
sidebar_label: 기초재고와 기말재고
---

# 기초재고와 기말재고

기초재고는 기간 시작 시점의 재고이고, 기말재고는 기간 종료 시점의 재고입니다. 기간 중 입고와 출고, 조정을 더하고 빼서 계산합니다. 이 계산식은 단순하지만, 실제로는 "어느 시각을 기준으로 끊는가", "마감 이후 들어온 과거 수불을 어느 기간에 넣는가", "현재고와 수불 합계가 맞는가"를 함께 설계해야 숫자가 신뢰를 얻습니다.

| 구분 | 기초재고 | 기말재고 | 현재고 |
| --- | --- | --- | --- |
| 기준 시점 | 기간 시작 (예: 11/01 00:00) | 기간 종료 (예: 11/30 24:00) | 지금 |
| 출처 | 전기 마감 기말재고 | 기초 + 기간 수불 | `stock_snapshots` |
| 변경 가능성 | 전기 마감 후 고정 | 당기 마감 전까지 변동 | 수시 변동 |

## 왜 필요한가

월별 재고 보고서, 재고회전율, 매출원가 계산, 정산 검증에는 특정 기간의 시작과 끝 수량이 필요합니다. 현재고만 있으면 "10월 말에 몇 개 있었는가"에 답할 수 없습니다. 또 기초·기말 계산은 수불부와 현재고가 서로 맞는지 검증하는 가장 기본적인 수단이기도 합니다.

## 계산 흐름

```mermaid
flowchart LR
  A["전기 기말재고(마감 스냅샷)"] --> B["당기 기초재고"]
  B --> C["당기 수불 집계(stock_ledger)"]
  C --> D["당기 기말재고"]
  D --> E{"현재고와 일치?"}
  E -->|예| F["마감 진행"]
  E -->|아니오| G["차이 원인 분석"]
```

1. 이전 기간 마감 스냅샷의 기말재고를 이번 기간 기초재고로 사용합니다.
2. `posting_date`가 기간에 속하는 수불을 유형별로 집계합니다.
3. 기초재고에 수불 합계를 더해 기말재고를 계산합니다.
4. 기간이 현재 진행 중이라면 계산된 기말재고가 현재고와 같아야 합니다.

## 수치 예시

ITEM-A, WH-01, 2026년 11월 수불 예시입니다.

| 유형 | 수량 | 비고 |
| --- | ---: | --- |
| 기초재고 | 100 | 10월 마감 기말재고 |
| `INBOUND_CONFIRM` | 30 | 발주 입고 |
| `OUTBOUND_CONFIRM` | -20 | 주문 출고 |
| `RETURN_INBOUND` | 3 | 정상 반품 복구 |
| `ADJUST_DECREASE` | -2 | 실사 차이 |
| `TRANSFER_OUT` | -10 | WH-02로 창고 이동 |
| `OUTBOUND_CANCEL` | 1 | 출고확정 취소 역수불 |
| 기말재고 | 102 | |

```text
기말재고 = 기초 100 + 입고 30 - 출고 20 + 반품 3 - 조정 2 - 이동출고 10 + 출고취소 1
         = 102
```

창고 안 로케이션 간 이동(`MOVE_OUT`/`MOVE_IN`이 같은 창고)은 창고 단위 집계에서 합계 0이 되므로 보고서에서는 상쇄하거나 별도 열로 분리합니다. 창고 간 이동은 출발 창고 감소, 도착 창고 증가로 나타나며 그 사이 수량은 이동중(`IN_TRANSIT`) 재고로 보여야 전사 합계가 맞습니다.

## 기간 기준일: occurred_at 과 posting_date

수불이 실제로 일어난 시각(`occurred_at`)과 회계상 귀속일(`posting_date`)은 다를 수 있습니다. 11월 30일 23:50 출고확정이 PDA 오프라인으로 12월 1일 00:10에 동기화되면 `occurred_at`은 11/30이지만, 11월이 이미 마감되었다면 `posting_date`는 12/01이 됩니다. 기초·기말 계산은 반드시 `posting_date` 기준으로 합니다. 그래야 마감된 기간의 숫자가 다시 바뀌지 않습니다.

이 문서의 쿼리는 [재고 수불부](./stock-ledger.md)의 `stock_ledger`에 `posting_date date not null` 컬럼과 마감 스냅샷 테이블 `stock_closing_balances`([재고마감](./stock-closing.md) 참고)가 있다고 가정합니다.

## 수불 검증 쿼리

**기간 기말재고 계산** — 전기 마감 기말 + 당기 수불

`stock_closing_balances`는 상품·창고·상태(`stock_status`) 단위로 행이 있으므로, 수불부와 바로 조인하면 수불이 상태 행 수만큼 중복 합산됩니다. 마감 잔액과 수불을 각각 상품·창고로 먼저 집계한 뒤 조인합니다.

```sql
with beginning as (
  select product_id, warehouse_id, sum(closing_qty) as beginning_qty
    from stock_closing_balances
   where closing_period = '2026-10'
   group by product_id, warehouse_id
), movement as (
  select product_id, warehouse_id, sum(qty) as movement_qty
    from stock_ledger
   where posting_date >= date '2026-11-01'
     and posting_date <  date '2026-12-01'
   group by product_id, warehouse_id
)
select b.product_id, b.warehouse_id,
       b.beginning_qty,
       coalesce(m.movement_qty, 0)                   as movement_qty,
       b.beginning_qty + coalesce(m.movement_qty, 0) as ending_qty
  from beginning b
  left join movement m
         on m.product_id = b.product_id
        and m.warehouse_id = b.warehouse_id;
```

10월 마감 이후 처음 생긴 품목은 `stock_closing_balances`에 행이 없으므로, 실제 운영에서는 품목·창고 목록을 `full outer join` 또는 union으로 만들고 기초재고를 0으로 채웁니다.

**현재고 대사** — 마지막 마감 기말 + 이후 수불 = 현재고

이동중(`IN_TRANSIT`) 재고는 기대값(마감 잔액·수불)과 실제값(`stock_snapshots`) 양쪽에서 같은 기준으로 제외합니다. 한쪽에서만 빼면 창고 간 이동이 있을 때마다 차이가 생깁니다. 이동중 재고는 미도착 이동 문서 잔량과 별도로 대사합니다.

```sql
with expected as (
  select product_id, warehouse_id, sum(qty) as expected_qty
    from (
      select product_id, warehouse_id, closing_qty as qty
        from stock_closing_balances
       where closing_period = '2026-10'
         and stock_status <> 'IN_TRANSIT'
      union all
      select product_id, warehouse_id, qty
        from stock_ledger
       where posting_date >= date '2026-11-01'
         and stock_status <> 'IN_TRANSIT'
    ) t
   group by product_id, warehouse_id
), actual as (
  select product_id, warehouse_id, sum(on_hand_qty) as on_hand_qty
    from stock_snapshots
   where stock_status <> 'IN_TRANSIT'
   group by product_id, warehouse_id
)
select coalesce(e.product_id, a.product_id) as product_id,
       coalesce(e.warehouse_id, a.warehouse_id) as warehouse_id,
       e.expected_qty, a.on_hand_qty,
       coalesce(a.on_hand_qty, 0) - coalesce(e.expected_qty, 0) as diff_qty
  from expected e
  full outer join actual a
    on a.product_id = e.product_id and a.warehouse_id = e.warehouse_id
 where coalesce(a.on_hand_qty, 0) <> coalesce(e.expected_qty, 0);
```

결과가 한 건이라도 나오면 수불 없이 현재고가 수정되었거나, 수불 기록과 현재고 갱신이 다른 트랜잭션에서 일부만 성공한 것입니다. 이 대사는 매일 새벽 배치로 돌리고 차이를 알림으로 보냅니다.

## 대량 데이터에서의 계산

수불이 하루 수십만 건이면 매번 기간 전체를 집계하기 어렵습니다. 일별 집계 테이블을 두고 월 계산은 일 집계 합으로 처리합니다.

```sql
create table stock_daily_summaries (
  summary_date   date not null,
  product_id        bigint      not null,
  warehouse_id   bigint      not null,
  movement_type  varchar(40) not null,
  qty            numeric(18, 3) not null,   -- 해당 일·유형의 수불 합계
  ledger_count   int not null,
  primary key (summary_date, product_id, warehouse_id, movement_type)
);
```

일 집계는 `posting_date` 기준으로 만들고, 이미 집계된 날짜에 수불이 추가되면(지연 동기화) 해당 일자를 재집계 대상으로 표시합니다. 일 집계와 원장 합계를 주기적으로 비교해 집계 누락을 찾습니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 이번 달 기초 ≠ 전월 기말 | 마감 후 전월 수불 수정 | 전월 수불 수정 금지, 당월 보정 수불로 처리 |
| 기말 계산과 현재고 불일치 | 수불 없는 현재고 직접 수정 | 대사 배치로 탐지, 조정 수불로 복구 |
| 월말 경계 수불 누락 | 시간대(UTC/KST) 혼용 | 기간 판단은 `posting_date`(현지 날짜) 하나로 통일 |
| 창고 합계가 전사 합계와 다름 | 이동중 재고 누락 | `IN_TRANSIT`을 별도 열로 포함 |
| 단위 불일치 | 박스·낱개 혼재 기록 | 수불은 기준 단위로 환산해 저장 |

## 개발 체크리스트

- [ ] 기간 귀속은 `posting_date` 기준, 시간대 통일
- [ ] 기초재고는 전기 마감 스냅샷에서 읽고 재계산하지 않음
- [ ] 신규 품목·창고의 기초재고 0 처리
- [ ] 현재고 대사 배치와 차이 알림 운영
- [ ] 일 집계 테이블의 재집계 표시 처리
- [ ] 창고 간 이동중 재고를 보고서에 분리 표시

## 관련 문서 링크

- [재고 수불부](./stock-ledger.md)
- [재고마감](./stock-closing.md)
- [배치](../dev-notes/batch.md)
- [월마감](../settlement-closing/monthly-closing.md)
- [장부재고와 실재고](./book-stock-vs-actual-stock.md)
