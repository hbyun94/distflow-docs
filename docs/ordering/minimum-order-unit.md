---
title: 최소 주문 단위
description: 공급사 포장 단위와 입수량이 발주 수량에 미치는 영향
sidebar_label: 최소 주문 단위
---

# 최소 주문 단위

최소 주문 단위는 공급사가 받을 수 있는 최소 발주 수량(MOQ)과 주문 배수를 말합니다. 상품은 낱개로 판매되더라도 공급사는 박스, 레이어, 팔레트 단위로만 납품하는 경우가 많습니다. 시스템이 계산한 필요 수량을 **공급사가 실제로 받을 수 있는 수량**으로 바꾸는 단계가 최소 주문 단위 조정입니다.

| 용어 | 의미 | 예시 |
| --- | --- | --- |
| 입수량 | 발주 단위 1개에 든 기준 단위 수 | 1 BOX = 24 EA |
| MOQ | 한 번에 발주할 수 있는 최소 수량 | 120 EA (5 BOX) |
| 주문 배수 | 발주 수량이 반드시 맞춰야 하는 배수 | 24 EA |
| 최소 발주 금액 | 발주서 합계 기준 최소 금액 (공급사 단위) | 300,000원 |
| 반올림 허용 비율 | 배수 초과분이 이 비율 미만이면 내림 | 0.2 배수 |

MOQ와 배수는 라인(상품) 단위, 최소 발주 금액은 발주서(공급사) 단위라는 점이 다릅니다.

## 왜 필요한가

- 필요 수량을 13개로 계산해도 공급사가 10개 단위로만 납품한다면 실제 발주는 20개가 됩니다. 이 차이를 반영하지 않으면 발주서와 납품 수량이 맞지 않고, 입고 검수에서 매번 과입고가 발생합니다.
- 반대로 무조건 올림만 하면 필요량보다 한 박스씩 더 사게 되어, 회전이 느린 상품은 재고 일수가 계속 늘어납니다.
- 발주 수량을 박스로 저장할지 낱개로 저장할지 정하지 않으면, 입수량이 바뀌는 순간 기존 발주서 수량의 의미가 달라집니다.

## 업무 흐름

```mermaid
flowchart LR
  A["필요 수량 계산"] --> B{"필요 수량 0 이하?"}
  B -->|"예"| C["발주 제외"]
  B -->|"아니오"| D["공급사 조건 조회: 입수량·MOQ·배수"]
  D --> E["배수 올림 또는 허용 내림"]
  E --> F["MOQ 미달 시 상향"]
  F --> G["발주서 합계 최소 금액 확인"]
  G --> H["발주 수량 확정·스냅샷 저장"]
```

필요 수량은 [재발주 수량](./reorder-quantity.md) 계산 결과(기준 단위)입니다. 0 이하인 수량을 조정 전에 제외하지 않고 MOQ부터 적용하는 것이 가장 흔한 버그입니다. 화면에는 계산 전 수량, 조정 후 수량, 조정 사유를 함께 표시하고 승인된 수량을 입고 예정으로 연결합니다.

## 조정 규칙

재발주 수량 문서의 공식과 같습니다.

```text
adjusted = 0                                     (need ≤ 0)
adjusted = max(MOQ, ceil(need / mult) × mult)    (need > 0, 기본 올림)

반올림 허용 비율(round_down_ratio) r 을 쓰는 경우:
  units  = need / mult
  excess = units - floor(units)
  candidate = floor(units) × mult                (0 < excess < r 이고 floor(units) ≥ 1)
  candidate = ceil(units) × mult                 (그 외)
  adjusted  = max(MOQ', candidate)

MOQ' = ceil(MOQ / mult) × mult                   (MOQ 가 배수가 아니면 배수로 올림)
```

마지막 줄이 중요합니다. MOQ가 50 EA이고 배수가 24 EA이면 50은 발주할 수 없는 수량입니다. MOQ를 그대로 쓰면 `max(50, 48) = 50`이 되어 공급사가 받을 수 없는 발주서가 나갑니다. 등록 시점에 MOQ를 배수로 맞추거나, 계산 시 `MOQ'`를 사용합니다.

## 수치 예시

| 필요 수량 | 입수량 | MOQ | 배수 | 허용 비율 | 계산 | 실제 발주 |
| --- | --- | --- | --- | --- | --- | --- |
| 25 EA | 12 | 12 (1 BOX) | 12 | 0 | ceil(25/12)=3 BOX | 36 EA |
| 41 EA | 10 | 10 (1 BOX) | 10 | 0 | ceil(41/10)=5 BOX | 50 EA |
| 120 EA | 24 | 120 (5 BOX) | 24 | 0 | 120/24=5 BOX 정확 | 120 EA |
| 13 EA | 10 | 10 | 10 | 0 | ceil(13/10)=2 | 20 EA |
| 30 EA | 12 | 60 (5 BOX) | 12 | 0 | 36 → MOQ 상향 | 60 EA |
| 121 EA | 24 | 120 | 24 | 0.2 | 5.04 BOX, 초과 0.04가 0.2 미만 → 내림 | 120 EA |
| 130 EA | 24 | 120 | 24 | 0.2 | 5.42 BOX, 초과 0.42 → 올림 | 144 EA |
| 50 EA | 24 | 72 (3 BOX) | 24 | 0.2 | 2.08 BOX → 내림 48, MOQ 미달 | 72 EA |
| 50 EA | 24 | 50 | 24 | 0 | MOQ'=72, 후보 72 | 72 EA |
| 1,500 EA | 960 (PLT) | 960 | 960 | 0.2 | 1.56 PLT → 올림 | 1,920 EA (2 PLT) |
| 0 EA | 12 | 60 | 12 | 0 | 필요 없음 | 0 EA |

121 EA 줄은 [재발주 수량](./reorder-quantity.md)의 "120 또는 144" 사례에 허용 비율 0.2를 적용한 결과입니다. 내림은 `floor(units) ≥ 1`일 때만 허용합니다. 필요 수량 10 EA, 배수 24 EA에서 0.42 BOX를 내리면 0이 되어 발주가 사라지기 때문입니다.

## 박스·레이어·팔레트 단위

공급사 납품 조건은 박스만 있는 것이 아닙니다.

| 납품 단위 | 배수 (EA) | 적용 예 |
| --- | --- | --- |
| BOX | 24 | 일반 상온 상품 |
| 레이어 (1단 = 5 BOX) | 120 | 음료·생수처럼 팔레트 1단 단위 출고 |
| PLT (8단 × 5 BOX) | 960 | 대량 입고, 공장 직납 |
| 혼합 팔레트 | 공급사 합계 기준 | 여러 상품을 한 팔레트에 섞어 1 PLT 채우기 |

혼합 팔레트 조건은 라인 배수가 아니라 공급사 발주서 합계(박스 수 또는 부피)에 걸리므로, 최소 발주 금액처럼 발주서 단위 검증으로 처리합니다. 단위 환산 계수 자체는 [단위](../master-data/unit.md)를 따릅니다.

## 최소 발주 금액

```text
공급사 X 최소 발주 금액: 300,000원 (공급가 기준)
이번 발주 후보 합계:   268,800원  → 31,200원 미달

선택지
  1) 다음 발주일로 이월 (재고 포지션이 안전재고 위면)
  2) 같은 공급사 상품 중 재고 포지션이 ROP 에 가까운 순으로 앞당겨 추가
     상품 C 1 BOX(24 EA × 1,400원 = 33,600원) 추가 → 302,400원 충족
  3) 미달 수수료(운임) 부담을 승인받고 그대로 발주
```

자동 발주에서는 2번을 기본으로 하되, 앞당겨 추가한 라인은 조정 사유를 `MIN_AMOUNT_FILL`로 남겨 나중에 과잉 재고 원인을 추적할 수 있게 합니다.

## 저장 방식

발주 라인은 **기준 단위 수량**을 저장하고 발주 단위와 입수량을 스냅샷으로 함께 둡니다. [발주서](./purchase-order.md)의 `purchase_order_lines`(`order_uom`, `units_per_uom`, `ordered_qty`)가 이 구조입니다.

| 저장 값 | 3 BOX 발주 시 | 이유 |
| --- | --- | --- |
| `order_uom` | BOX | 공급사 발주서 표시 단위 |
| `units_per_uom` | 24 | 이후 입수량이 20으로 바뀌어도 이 발주는 24입 |
| `ordered_qty` | 72 | 입고 예정·재고 포지션 계산 기준 |

## DB 설계

공급사·상품별 납품 조건이 원본이고, [재발주 수량](./reorder-quantity.md)의 `replenishment_policies.moq_qty`, `order_multiple`은 창고별로 더 큰 값을 요구할 때만 덮어쓰는 보정값입니다. 계산 시 MOQ는 두 값 중 큰 값, 배수는 공급사 배수를 쓰고, 정책 배수는 공급사 배수의 정수배여야 합니다.

```sql
CREATE TABLE supplier_product_terms (
  term_id           BIGINT PRIMARY KEY,
  supplier_id       BIGINT        NOT NULL,   -- partners.partner_id (SUPPLIER 역할)
  product_id        BIGINT        NOT NULL,
  order_uom         VARCHAR(10)   NOT NULL,   -- BOX, LAYER, PLT
  units_per_uom     INT           NOT NULL,   -- 입수량 (기준 단위)
  moq_qty           DECIMAL(18,3) NOT NULL,   -- 기준 단위 MOQ
  order_multiple    DECIMAL(18,3) NOT NULL,   -- 기준 단위 배수
  round_down_ratio  DECIMAL(5,2)  NOT NULL DEFAULT 0,
  lead_time_days    INT           NOT NULL,
  valid_from        DATE          NOT NULL,
  valid_to          DATE          NOT NULL DEFAULT '9999-12-31',
  CHECK (order_multiple > 0),
  CHECK (MOD(moq_qty, order_multiple) = 0),  -- MOQ 는 배수의 정수배
  UNIQUE (supplier_id, product_id, valid_from)
);

CREATE TABLE supplier_order_terms (
  supplier_id       BIGINT        PRIMARY KEY,
  min_order_amount  DECIMAL(18,0) NOT NULL DEFAULT 0, -- 발주서 합계 최소 금액
  min_order_boxes   INT           NULL,       -- 혼합 팔레트 등 박스 수 기준
  shortfall_policy  VARCHAR(20)   NOT NULL    -- CARRY_OVER, FILL_UP, ALLOW_WITH_FEE
);
```

발주 후보(`purchase_suggestions`)에는 조정 전 필요 수량(`suggested_qty`), 시스템 조정 후 수량(`system_adjusted_qty`), 적용 `term_id`, 시스템 조정 사유(`system_adjust_reason`: `MULTIPLE_UP`, `ROUND_DOWN`, `MOQ_UP`, `MIN_AMOUNT_FILL`)를 함께 저장합니다. 담당자가 수량을 바꾸면 `manual_qty`, `manual_reason`에 따로 남겨 규칙에 의한 조정과 섞이지 않게 합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 필요 없는 상품이 MOQ만큼 발주 | 0 이하 수량에 MOQ 적용 | 필요 수량 0 이하 선제외 |
| 공급사가 발주 수량 거부 | MOQ가 배수의 정수배 아님 | 등록 시 CHECK, 계산 시 `MOQ'` 사용 |
| 입수량 변경 후 기존 발주 과입고 | 라인이 마스터 입수량 참조 | 라인에 `units_per_uom` 스냅샷 |
| 공급사 확정 수량이 MOQ와 다름 | 공급사 재고 부족 | `confirmed_qty`로 수용, 잔량은 다음 발주 재계산 |
| 최소 금액 채우기로 과잉 재고 | 앞당김 추가 남용 | 앞당김 대상은 재고 포지션이 ROP 근처인 상품만, 사유 코드 기록 |

## 개발 체크리스트

- [ ] 필요 수량 0 이하일 때 MOQ를 적용하지 않는다.
- [ ] MOQ가 주문 배수의 정수배인지 검증한다.
- [ ] 허용 내림이 MOQ 미만이나 0으로 떨어지지 않는다.
- [ ] 발주 라인은 기준 단위 수량과 발주 단위·입수량 스냅샷을 함께 저장한다.
- [ ] 최소 발주 금액은 공급사 발주서 합계로 검증한다.
- [ ] 조정 전후 수량과 조정 사유가 발주 후보에 남는다.

## 관련 문서 링크

- [단위](../master-data/unit.md)
- [재발주 수량](./reorder-quantity.md)
- [발주에서 입고까지](./ordering-to-inbound.md)
- [발주서](./purchase-order.md)
- [거래처 마스터](../master-data/partner-master.md)
