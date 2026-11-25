---
title: 배분계획(DRP)과 다중 창고 보충
description: 중앙DC-지역DC-매장 네트워크에서 DRP로 보충량을 계산하고, 창고 간 재고 이동(STO), 공정 배분, 이동 중 재고를 처리하는 방법을 수치 예시와 함께 설명합니다.
sidebar_label: 배분계획(DRP)
---

# 배분계획(DRP)과 다중 창고 보충

DRP(Distribution Requirements Planning)는 여러 창고와 매장으로 이루어진 유통 네트워크에서 **각 거점에 언제 얼마를 보내야 하는지** 계산하고, 그 결과를 상위 창고의 소요로 끌어올리는 계획입니다. [MRP](./supply-planning.md)가 "공급사에서 얼마를 사올지"라면 DRP는 "가진 재고를 어디에 둘지"입니다.

| 구분 | DRP(보충) | 배분(allocation) | 창고 내 재고 이동 |
| --- | --- | --- | --- |
| 질문 | 하위 거점에 얼마가 필요한가 | 부족한 재고를 누구에게 줄 것인가 | 같은 창고 안에서 어디로 옮길 것인가 |
| 시점 | 미래 기간별 | 공급 부족이 확정된 시점 | 실행 시점 |
| 결과 | 계획 이동오더, 상위 소요 | 거점별 배분 수량 | 로케이션 이동 지시 |
| 관련 문서 | 이 문서 | 이 문서 | [재고 이동](../wms/inventory-move.md) |

## 네트워크 구조

```mermaid
flowchart TD
  S["공급사"] --> C["중앙DC"]
  C --> R1["지역DC 수도권"]
  C --> R2["지역DC 영남"]
  C --> E["온라인 직출고"]
  R1 --> M1["매장 1~40"]
  R2 --> M2["매장 41~70"]
```

네트워크는 거점(노드)과 구간(레인)으로 관리합니다. 레인마다 운송 리드타임, 출하 가능 요일, 최소 이동 단위가 다르므로 계산은 레인 속성을 읽어야 합니다. 매장은 거점 수가 많아 매장 단위 DRP 대신 **매장 보충은 재발주점 방식, 지역DC 이상은 DRP**로 나누는 구성이 일반적입니다.

## 업무 흐름

```mermaid
sequenceDiagram
  participant P as SCM 계획
  participant W1 as 지역DC WMS
  participant W0 as 중앙DC WMS
  participant T as TMS
  P->>P: 지역DC별 순소요 계산
  P->>P: 중앙DC 가용 대비 배분
  P->>W0: 이동오더(STO) 생성
  W0->>W0: 피킹·출하확정
  W0->>T: 운송 요청
  W0-->>P: 출하 수량(이동 중 재고)
  T-->>W1: 도착
  W1->>W1: 입고 검수·확정
  W1-->>P: 입고 수량, 차이 수량
```

## 보충 계산

각 지역DC에서 MRP와 같은 방식으로 순소요량을 계산하고, 레인 리드타임만큼 당겨 중앙DC 출하 계획을 만듭니다.

```text
예상 재고(t) = 예상 재고(t-1) + 이동 중 도착(t) + 계획 도착(t) - 수요(t)
순소요(t)    = 안전재고 - (예상 재고(t-1) + 이동 중 도착(t) - 수요(t))   (양수일 때만)
계획 출하일   = 계획 도착일 - 레인 리드타임
```

조건: 레인 리드타임 1주, 이동 단위 40개(팔레트 배수).

**지역DC 수도권** — 현재고 120, 안전재고 60, W1 도착 예정 이동 중 재고 80

| 주차 | W1 | W2 | W3 | W4 |
| --- | ---: | ---: | ---: | ---: |
| 수요 | 100 | 110 | 120 | 100 |
| 이동 중 도착 | 80 | 0 | 0 | 0 |
| 순소요 | 0 | 70 | 110 | 90 |
| 계획 도착 | 0 | 80 | 120 | 120 |
| 예상 재고 | 100 | 70 | 70 | 90 |
| 계획 출하 | 80 | 120 | 120 | - |

**지역DC 영남** — 현재고 100, 안전재고 40

| 주차 | W1 | W2 | W3 | W4 |
| --- | ---: | ---: | ---: | ---: |
| 수요 | 50 | 60 | 50 | 70 |
| 순소요 | 0 | 50 | 20 | 50 |
| 계획 도착 | 0 | 80 | 40 | 80 |
| 예상 재고 | 50 | 70 | 60 | 70 |
| 계획 출하 | 80 | 40 | 80 | - |

**중앙DC 종속 소요**

| 주차 | W1 | W2 | W3 |
| --- | ---: | ---: | ---: |
| 수도권 출하 | 80 | 120 | 120 |
| 영남 출하 | 80 | 40 | 80 |
| 중앙DC DRP 소요 | 160 | 160 | 200 |

이 값이 중앙DC MRP의 총소요량에 더해집니다. 중앙DC는 온라인 직출고 예측 + DRP 소요를 합쳐 공급사 계획오더를 만듭니다. 이동 단위 올림 때문에 지역DC 예상 재고가 안전재고보다 10~50개 높게 유지되는 점도 확인할 수 있습니다. 이동 단위가 클수록 하위 거점 재고가 늘어나므로 고회전 상품만 팔레트 단위, 나머지는 박스 단위로 레인 속성을 나누기도 합니다.

## 공정 배분(fair share)

중앙DC 가용재고가 요청 합계보다 적으면 배분 규칙이 필요합니다. 요청 비례 배분은 요청을 부풀린 거점이 더 많이 가져가 [채찍효과](./bullwhip-effect.md)를 키우므로, 실무에서는 **배분 후 모든 거점의 재고일수(DOS)를 같게 맞추는 방식**을 많이 씁니다.

```text
공통 재고일수 = (배분 가능 수량 + 거점 재고 합) / 거점 일수요 합
거점 배분량   = 거점 일수요 × 공통 재고일수 - 거점 재고
```

배분 가능 수량 300개, 거점 재고는 이동 중 재고를 포함합니다.

| 거점 | 재고 | 일수요 | 요청 | 요청 비례 배분 | 공정 배분 | 배분 후 재고일수 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| A | 100 | 20 | 200 | 150 | 157 | 12.9 |
| B | 30 | 10 | 150 | 112 | 99 | 12.9 |
| C | 20 | 5 | 50 | 38 | 44 | 12.8 |
| 합계 | 150 | 35 | 400 | 300 | 300 | - |

```text
공통 재고일수 = (300 + 150) / 35 = 12.857일
A = 20 × 12.857 - 100 = 157.14
B = 10 × 12.857 - 30  = 98.57
C =  5 × 12.857 - 20  = 44.29
```

정수화는 내림(157, 98, 44 = 299) 후 남은 1개를 소수부가 가장 큰 B에 주는 최대 잔여법을 씁니다. 요청 비례 배분(비율 0.75)에서는 C가 38개만 받아 재고일수가 11.6일로 가장 낮아집니다.

알고리즘 구현 시 주의할 점은 다음과 같습니다.

- **음수 배분**: 재고가 이미 많은 거점은 배분량이 음수로 나옵니다. 해당 거점을 0으로 고정하고 제외한 뒤 공통 재고일수를 다시 계산하는 반복이 필요합니다.
- **최소 보장 우선**: 우선 모든 거점을 안전재고까지 채우고, 남은 수량만 공정 배분하는 2단계 방식이 운영 반발이 적습니다.
- **이동 단위**: 배분량을 팔레트·박스 단위로 내림하면 잔량이 생깁니다. 잔량은 재고일수가 가장 낮은 거점부터 단위별로 추가합니다.
- **우선순위 등급**: 계약상 납기 페널티가 있는 B2B 거래처는 공정 배분 전에 별도 등급으로 먼저 배분합니다.

## 이동 중(in-transit) 재고

창고 간 이동(STO, Stock Transport Order)은 출하 창고에서 출고확정된 순간부터 도착 창고에서 입고확정될 때까지 **어느 창고의 가용재고도 아닌 상태**로 존재합니다.

| 관점 | 처리 |
| --- | --- |
| 회계·수불 | 회사 소유 재고. 이동 중 가상 창고(`IN_TRANSIT`)에 둠 |
| 가용재고 | 출발·도착 창고 모두 제외 |
| DRP | 도착 창고의 도착 예정 수량(입고예정)으로 반영 |
| 마감 | 월말 이동 중 재고를 기말 재고에 포함 |

재고 원장에는 두 단계로 기록합니다. 출하확정 시 출발 창고 `TRANSFER_OUT`과 이동 중 창고 `TRANSFER_IN`, 입고확정 시 이동 중 창고 `TRANSFER_OUT`과 도착 창고 `TRANSFER_IN`입니다. 이렇게 하면 [재고 수불부](../inventory/stock-ledger.md)에서 이동 중 재고 합계를 원장 합계로 검증할 수 있습니다.

입고 수량이 출하 수량보다 적으면 차이는 이동 중 창고에 남습니다. 이를 자동으로 도착 창고에 넣으면 안 되고, 운송 파손·오출하 조사 후 `TRANSIT_LOSS` 조정이나 출발 창고 재고 복귀로 정리합니다. 도착 예정일을 N일 넘긴 이동 중 재고는 DRP에서 도착 예정으로 계속 믿으면 보충이 늦어지므로 예외 목록으로 올립니다.

## 데이터 모델

```sql
CREATE TABLE distribution_lanes (
  id BIGINT PRIMARY KEY,
  from_warehouse_id BIGINT NOT NULL,
  to_warehouse_id BIGINT NOT NULL,
  transit_days INT NOT NULL,                 -- 운송 리드타임
  ship_weekdays VARCHAR(20) NOT NULL,        -- 출하 가능 요일, 예: MON,WED,FRI
  move_unit_qty DECIMAL(18, 3) NOT NULL,     -- 최소 이동 단위(기본 단위)
  priority INT NOT NULL DEFAULT 0,           -- 공급 거점이 여럿일 때 우선순위
  UNIQUE (from_warehouse_id, to_warehouse_id)
);

CREATE TABLE transfer_orders (
  id BIGINT PRIMARY KEY,
  transfer_no VARCHAR(30) NOT NULL,
  from_warehouse_id BIGINT NOT NULL,
  to_warehouse_id BIGINT NOT NULL,
  source_planned_order_id BIGINT NULL,       -- DRP 계획오더에서 전환된 경우
  transfer_status VARCHAR(20) NOT NULL,      -- CREATED, PICKING, SHIPPED, PARTIAL_RECEIVED, RECEIVED, CLOSED
  shipped_at TIMESTAMP NULL,
  expected_arrival_date DATE NULL,
  created_at TIMESTAMP NOT NULL,
  UNIQUE (transfer_no)
);

CREATE TABLE transfer_order_lines (
  id BIGINT PRIMARY KEY,
  transfer_order_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL,
  requested_qty DECIMAL(18, 3) NOT NULL,
  shipped_qty DECIMAL(18, 3) NOT NULL DEFAULT 0,
  received_qty DECIMAL(18, 3) NOT NULL DEFAULT 0,
  loss_qty DECIMAL(18, 3) NOT NULL DEFAULT 0, -- 조사 후 확정된 운송 손실
  -- 이동 중 수량 = shipped_qty - received_qty - loss_qty
  UNIQUE (transfer_order_id, product_id)
);

CREATE TABLE allocation_results (
  allocation_run_id BIGINT NOT NULL,
  product_id BIGINT NOT NULL,
  to_warehouse_id BIGINT NOT NULL,
  requested_qty DECIMAL(18, 3) NOT NULL,
  stock_qty DECIMAL(18, 3) NOT NULL,         -- 이동 중 포함 거점 재고
  daily_demand_qty DECIMAL(18, 3) NOT NULL,
  allocated_qty DECIMAL(18, 3) NOT NULL,
  rule_code VARCHAR(20) NOT NULL,            -- FAIR_SHARE, PRIORITY, MIN_SS
  PRIMARY KEY (allocation_run_id, product_id, to_warehouse_id)
);
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 이중 보충 | 이동 중 재고를 도착 창고 재고에 미반영 | DRP 입력에 `shipped_qty - received_qty`를 도착 예정으로 포함 |
| 출발 창고 결품 | 배분 후 출하 전 온라인 주문이 재고 소진 | 배분 확정 시 출발 창고에 예약 생성 |
| 입고 차이 | 운송 파손, 오출하 | 이동 중 창고에 잔류, 조사 후 손실 또는 복귀 처리 |
| 공정 배분 음수 | 과잉 재고 거점 포함 | 0 고정 후 재계산 반복 |
| 마감 중 도착 | 월말 이동 중 재고 | 출하·입고 시점 기준으로 귀속 월 판단 |
| 레인 미등록 | 신규 거점 개설 | 레인 없는 거점은 DRP 대상에서 제외하고 알림 |

## 개발 체크리스트

- [ ] 이동 중 재고가 어느 창고의 가용재고에도 포함되지 않는가
- [ ] 이동 중 재고가 도착 창고의 도착 예정으로 DRP에 반영되는가
- [ ] 공정 배분이 음수 배분과 정수화 잔량을 처리하는가
- [ ] 배분 확정과 출발 창고 예약이 한 트랜잭션인가
- [ ] 입고 차이가 자동 보정되지 않고 조사 대상으로 남는가
- [ ] 레인별 리드타임·이동 단위가 계산에 사용되는가

## 관련 문서

- [SCM 개요](./overview.md)
- [공급계획과 MRP](./supply-planning.md)
- [재고 이동](../wms/inventory-move.md)
- [가용재고](../inventory/available-stock.md)
- [재고 수불부](../inventory/stock-ledger.md)
- [채찍효과](./bullwhip-effect.md)
