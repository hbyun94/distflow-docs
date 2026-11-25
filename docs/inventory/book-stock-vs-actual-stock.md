---
title: 장부재고와 실재고
description: 시스템 장부재고와 창고 실재고가 달라지는 이유와 조정 방식
sidebar_label: 장부재고와 실재고
---

# 장부재고와 실재고

장부재고는 시스템이 수불을 근거로 계산한 수량이고, 실재고는 창고에 실제로 있는 수량입니다. 둘은 같아야 하지만 업무상 차이가 생깁니다. 중요한 것은 차이가 생겼다는 사실보다 "그 차이가 진짜 손실인가, 기록 시점이나 위치의 문제인가"를 구분하는 것입니다. 실사 차이의 상당수는 물건이 사라진 것이 아니라 기록이 늦거나 다른 로케이션에 있는 경우입니다.

| 구분 | 장부재고 | 실재고 | 현재고 |
| --- | --- | --- | --- |
| 근거 | 수불부(`stock_ledger`) 합계 | 실사 카운트 | `stock_snapshots` |
| 갱신 시점 | 수불 발생 시 | 실사 시 | 수불 발생 시 |
| 틀릴 수 있는 이유 | 누락·지연·오기록 | 카운트 실수 | 수불과 불일치 시 버그 |

현재고는 장부재고와 항상 같아야 합니다. 현재고와 장부재고가 다르면 시스템 버그이고([기초재고와 기말재고](./beginning-ending-stock.md)의 대사 쿼리로 찾습니다), 장부재고와 실재고가 다르면 업무 차이입니다. 두 문제를 섞어 분석하면 원인을 찾지 못합니다.

## 왜 필요한가

차이가 발생했을 때 장부를 믿을지 현장을 믿을지 판단해야 합니다. 장부가 실재고보다 많으면 판매 가능한 것처럼 보여 출고 단계에서 결품이 나고, 장부가 적으면 있는 상품을 품절 처리해 판매 기회를 잃습니다. 개발자는 차이를 기록하고, 원인을 분류하고, 승인 후 조정하는 흐름을 제공해야 합니다.

## 차이 원인 분류

| 분류 | 원인 | 특징 | 조정 필요 |
| --- | --- | --- | --- |
| 시점 차이 | 실사 중 출고·입고 진행, PDA 미동기화 | 실사 이후 수불로 설명됨 | 아니오 |
| 위치 차이 | 다른 로케이션에 적치, 이동 미등록 | 같은 창고 내 품목 합계는 일치 | 위치 이동만 |
| 로트·상태 차이 | 로트 혼입, 불량 미분리 | 품목 합계 일치, 로트·상태별 불일치 | 상태/로트 이동 |
| 단위 차이 | 박스를 낱개로, 낱개를 박스로 입력 | 차이가 입수량의 배수 (12, 24 등) | 원거래 정정 |
| 오피킹 | 유사 품목을 대신 출고 | A는 남고 B는 부족, 수량 대칭 | 양쪽 조정 + 클레임 |
| 연동 누락 | 입고·반품 확정 메시지 유실 | 원문서 존재, 수불 없음 | 원거래 재처리 |
| 실제 손실 | 파손, 도난, 분실 | 설명 가능한 기록 없음 | 조정 (`LOSS`, `DAMAGE`) |

분석 순서는 위에서 아래입니다. 시점·위치·단위·연동으로 설명되는 차이를 먼저 걷어내고, 남은 것만 실제 손실로 조정합니다. 이 순서를 거치지 않고 바로 조정하면 연동 버그가 매달 "분실"로 처리됩니다.

## 실사 흐름

```mermaid
sequenceDiagram
  participant M as 관리자
  participant S as 재고서비스
  participant P as PDA
  M->>S: 실사 문서 생성 (대상 로케이션)
  S->>S: 대상 로케이션 출고 할당 중지
  S->>S: 기준 시점 장부수량 스냅샷 저장
  P->>S: 블라인드 카운트 입력
  S->>S: 차이 계산, 허용오차 초과분 재카운트 지시
  P->>S: 재카운트 입력
  S->>M: 차이 원인 분석 화면
  M->>S: 조정 요청 생성
  S->>S: 로케이션 잠금 해제
```

핵심 원칙은 세 가지입니다.

- **기준 시점 고정**: 실사 시작 시 장부 수량을 스냅샷으로 저장하고, 실사 중 발생한 수불은 기준 시점 이후 수불로 따로 보정합니다.
- **블라인드 카운트**: 작업자에게 장부 수량을 보여주지 않습니다. 장부 수량이 보이면 "대충 맞으면" 그 숫자를 입력합니다.
- **재카운트**: 허용 오차를 넘으면 다른 작업자가 다시 셉니다. 두 카운트가 일치해야 차이로 확정합니다.

## 수치 예시

ITEM-A, WH-01 실사 결과입니다. 실사 기준 시점은 10:00, 카운트 완료는 10:40입니다.

| 로케이션 | 기준 장부 | 실사 | 단순 차이 |
| --- | ---: | ---: | ---: |
| A-01-03 | 50 | 44 | -6 |
| A-01-04 | 20 | 23 | 3 |
| 합계 | 70 | 67 | -3 |

```text
1) 시점 보정: 10:00~10:40 사이 A-01-03 출고확정 2개 (OB-0912)
   A-01-03 보정 장부 = 50 - 2 = 48, 차이 = 44 - 48 = -4
   → 단, 블라인드 카운트 시각이 출고 이후였는지 확인 필요
2) 위치 보정: A-01-04 의 +3 은 A-01-03 에서 옮겨진 것으로 확인
   → MOVE_OUT/MOVE_IN 3개 (위치 이동), 조정 아님
3) 남은 차이: A-01-03 -4 + 3 = -1
   → ADJUST_DECREASE -1 (reason LOSS 또는 CNT_DIFF)
```

단순 비교로는 -3개 손실이지만, 실제 손실은 1개이고 나머지는 시점 차이 2개와 위치 차이 3개입니다.

## 분석 쿼리

**실사 기준 시점 이후 수불 찾기** — 시점 차이를 걸러냅니다.

```sql
select l.location_id, l.movement_type, sum(l.quantity) as qty_after_baseline
  from stock_ledger l
  join stock_count_lines c
    on c.product_id = l.product_id
   and c.location_id = l.location_id
 where c.count_id = :count_id
   and l.occurred_at >  c.baseline_at        -- 장부 스냅샷 시점
   and l.occurred_at <= c.counted_at         -- 카운트 입력 시점
 group by l.location_id, l.movement_type;
```

**위치 차이 후보 찾기** — 품목 합계는 맞는데 로케이션별로 엇갈리는 경우입니다.

```sql
select product_id,
       sum(counted_qty - baseline_qty)                as net_diff,
       sum(abs(counted_qty - baseline_qty))           as gross_diff
  from stock_count_lines
 where count_id = :count_id
 group by product_id
having sum(abs(counted_qty - baseline_qty)) > 0
   and abs(sum(counted_qty - baseline_qty)) < sum(abs(counted_qty - baseline_qty));
-- net_diff 가 gross_diff 보다 작으면 일부가 위치 차이로 상쇄됨
```

## DB 설계

```sql
create table stock_count_lines (
  id              bigint primary key,
  count_id        bigint not null,                -- 실사 문서
  product_id         varchar(50) not null,
  location_id     varchar(50) not null,
  lot_no          varchar(50) not null default '-',
  baseline_qty    numeric(18, 3) not null,        -- 기준 시점 장부 수량
  baseline_at     timestamp not null,
  first_count_qty numeric(18, 3),
  second_count_qty numeric(18, 3),                -- 재카운트
  counted_qty     numeric(18, 3),                 -- 확정 실사 수량
  counted_at      timestamp,
  diff_cause      varchar(20),                    -- TIMING, LOCATION, LOT, UNIT, MISPICK, INTERFACE, LOSS
  adjustment_id   bigint,                         -- 생성된 stock_adjustments.id
  unique (count_id, product_id, location_id, lot_no)
);
```

`diff_cause`를 남겨야 월별로 "차이의 몇 %가 연동 누락이었는가"를 보고 근본 원인을 개선할 수 있습니다.

## 재고 정확도 지표

```text
재고 정확도(IRA) = 허용오차 이내 로케이션 수 / 실사 로케이션 수
금액 차이율       = |순 조정 금액| / 실사 대상 장부 금액
```

실사 로케이션 200개 중 188개가 허용오차 이내면 IRA는 94%입니다. 허용오차는 고가 품목은 0, 저가 소모품은 2% 등 품목 등급별로 다르게 둡니다. 순 금액 차이만 보면 과다와 부족이 상쇄되어 문제가 가려지므로 총 차이(절대값 합)도 함께 봅니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 실사 중 출고 발생 | 로케이션 잠금 누락 | 실사 대상 로케이션 할당 중지, 기준 시점 이후 수불 보정 |
| 매달 같은 품목 차이 | 단위 환산·바코드 매핑 오류 | 차이가 입수량 배수인지 확인, 기준정보 수정 |
| 차이가 음수, 다른 품목은 양수 | 오피킹 | 유사 품목 쌍 리포트, 출고 검수 강화 |
| 실사 결과가 승인 전 반영됨 | 실사 확정 = 조정으로 구현 | 실사 확정과 조정 반영을 분리 |
| 승인 대기 중 장부 변동 | 승인 지연 | 조정은 차이 수량으로 반영 ([재고 조정](./adjustment.md)) |

## 개발 체크리스트

- [ ] 현재고-장부 대사와 장부-실재고 실사를 분리
- [ ] 실사 기준 시점 스냅샷과 대상 로케이션 할당 중지
- [ ] 블라인드 카운트와 허용오차 초과 시 재카운트
- [ ] 시점·위치·단위·연동 차이를 걷어낸 뒤 손실 조정
- [ ] 차이 원인 코드 저장과 월별 원인 리포트
- [ ] IRA와 순·총 금액 차이 지표 제공

## 관련 문서 링크

- [재고실사](../wms/stock-taking.md)
- [재고 조정](./adjustment.md)
- [재고 수불부](./stock-ledger.md)
- [실사 스캔](../pda/stock-taking-scan.md)
- [오프라인 우선 설계](../pda/offline-first.md)
