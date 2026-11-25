---
title: 공급계획과 MRP
description: 총소요량에서 순소요량을 계산하는 MRP 로직, 로트 사이징, 리드타임 오프셋, 계획오더의 발주 전환, 유통업 세트상품·키팅 처리를 수치 예시와 함께 설명합니다.
sidebar_label: 공급계획과 MRP
---

# 공급계획과 MRP

공급계획은 합의된 수요를 충족하기 위해 **언제, 어느 공급사에, 얼마를** 발주할지 시간축 위에 계산하는 작업입니다. 계산 엔진을 MRP(Material Requirements Planning)라고 부르며, 결과는 계획오더(planned order)입니다.

| 구분 | 재발주점 방식 | MRP 방식 |
| --- | --- | --- |
| 판단 기준 | 현재 가용재고 vs 재발주점 | 미래 기간별 예상 재고 vs 안전재고 |
| 미래 수요 | 평균 출고량으로 가정 | 기간별 예측·확정 주문 반영 |
| 행사·시즌 | 반영 불가 | 해당 주차 소요로 반영 |
| 결과 | 지금 발주할 수량 1건 | 기간별 계획오더 여러 건 |
| 적합 상품 | 수요가 평탄한 저가 상품 | 시즌·행사·장기 리드타임 상품 |

[재발주 수량](../ordering/reorder-quantity.md) 방식이 틀린 것은 아닙니다. 수요가 평탄한 상품은 재발주점이 더 단순하고 안정적이므로 상품별로 `planning_method`를 두어 두 방식을 함께 운영하는 경우가 많습니다.

## 계산 흐름

```mermaid
flowchart TD
  A["총소요량"] --> D["예상 가용재고 계산"]
  B["기초 가용재고"] --> D
  C["입고예정(발주 잔량)"] --> D
  D --> E{"안전재고 미달?"}
  E -- "아니오" --> F["다음 기간"]
  E -- "예" --> G["순소요량"]
  G --> H["로트 사이징"]
  H --> I["계획 입고"]
  I --> J["리드타임 오프셋"]
  J --> K["계획오더 발행일"]
  I --> F
```

## 소요량 계산 규칙

### 총소요량(gross requirement)

```text
총소요량 = max(예측, 확정 주문) + 하위 창고 DRP 소요 + 세트 구성품 종속 소요
```

가까운 주차는 확정 주문이 예측을 넘을 수 있으므로 큰 값을 씁니다(예측 소진, forecast consumption). 지역DC·매장에서 올라오는 [DRP](./distribution-planning.md) 소요는 예측이 아니라 계산된 종속 수요로 더합니다. 같은 수요를 중앙DC 예측과 DRP 소요로 이중 계산하지 않도록 중앙DC 예측은 **중앙DC가 직접 출고하는 채널**만 대상으로 해야 합니다.

### 기초 가용재고와 할당

```text
기초 가용재고 = 현재고 - 할당(예약) - 보류 - 작업중
```

[가용재고](../inventory/available-stock.md) 정의와 같습니다. 이미 주문에 할당된 수량은 확정 주문 소요에도 들어 있으므로, 할당을 빼면서 확정 주문 전체를 소요로 잡으면 이중 차감됩니다. 실무에서는 **할당된 주문은 소요에서 제외하고 미할당 주문만 소요로** 잡는 방식이 안전합니다.

### 순소요량

```text
예상 가용재고(t) = 예상 가용재고(t-1) + 입고예정(t) + 계획입고(t) - 총소요량(t)
순소요량(t)       = 안전재고 - (예상 가용재고(t-1) + 입고예정(t) - 총소요량(t))   (양수일 때만)
```

입고예정은 발주 잔량(`ordered_qty - received_qty`)을 **입고 예정일 주차**에 둡니다. 납기가 지난 미입고 발주는 0주차에 두되 예외 메시지를 띄워 담당자가 납기 회신을 받도록 합니다.

## 수치 예시

중앙DC의 상품 하나, 주 단위, 리드타임 2주 기준입니다.

| 항목 | 값 |
| --- | ---: |
| 현재고 | 300 |
| 할당 | 50 |
| 기초 가용재고 | 250 |
| 안전재고 | 100 |
| 입고예정 | W2에 200 |
| 리드타임 | 2주 |

### L4L(Lot-for-Lot)

| 주차 | W1 | W2 | W3 | W4 | W5 | W6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 총소요량 | 150 | 180 | 200 | 160 | 220 | 170 |
| 입고예정 | 0 | 200 | 0 | 0 | 0 | 0 |
| 순소요량 | 0 | 0 | 180 | 160 | 220 | 170 |
| 계획입고 | 0 | 0 | 180 | 160 | 220 | 170 |
| 예상 가용재고 | 100 | 120 | 100 | 100 | 100 | 100 |
| 계획오더 발행 | 180 | 160 | 220 | 170 | 0 | 0 |

W3 계산은 `120 - 200 = -80`이고, 안전재고 100을 맞추려면 `100 - (-80) = 180`이 필요합니다. 리드타임 2주를 오프셋하면 발행일은 W1입니다. 발행일이 이미 지난 계획오더(과거 주차)는 "긴급" 예외로 표시합니다.

### MOQ 300, 배수 50 적용

```text
계획입고 = ceil(max(순소요량, MOQ) / 배수) × 배수
```

| 주차 | W1 | W2 | W3 | W4 | W5 | W6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 총소요량 | 150 | 180 | 200 | 160 | 220 | 170 |
| 순소요량 | 0 | 0 | 180 | 40 | 0 | 130 |
| 계획입고 | 0 | 0 | 300 | 300 | 0 | 300 |
| 예상 가용재고 | 100 | 120 | 220 | 360 | 140 | 270 |
| 계획오더 발행 | 300 | 300 | 0 | 300 | 0 | 0 |

W3에서 300을 받아 220이 남으므로 W4 순소요량은 `100 - (220 - 160) = 40`으로 줄어듭니다. 순소요량은 앞 주의 로트 결과에 따라 달라지므로 **주차 순서대로 누적 계산**해야 하며 병렬화 단위는 상품입니다.

### 로트 사이징 비교

| 방식 | 규칙 | 6주 계획입고 합 | 특징 |
| --- | --- | ---: | --- |
| L4L | 순소요량 그대로 | 730 | 재고 최소, 발주 건수 최다 |
| 고정량(FOQ 400) | 부족 시 400씩 | 800 | 팔레트·컨테이너 단위 상품 |
| MOQ 300 + 배수 50 | 위 계산식 | 900 | 공급사 조건 준수, 기말 재고 증가 |

배수 계산은 재고 기본 단위로 합니다. 순소요량 230, MOQ 200, 박스 입수 24라면 `ceil(230 / 24) × 24 = 240`입니다. 입수량과 단위 환산은 [최소 주문 단위](../ordering/minimum-order-unit.md) 기준을 그대로 씁니다.

## 계획오더 → 발주 전환

```mermaid
stateDiagram-v2
  state "계획" as PLANNED
  state "확정 계획" as FIRMED
  state "발주 전환" as CONVERTED
  state "폐기" as DISCARDED
  [*] --> PLANNED
  PLANNED --> FIRMED: 담당자 확정
  PLANNED --> DISCARDED: 재계획으로 소멸
  FIRMED --> CONVERTED: 발주서 생성
  PLANNED --> CONVERTED: 자동 전환 규칙
```

| 상태 | 재계획 시 처리 |
| --- | --- |
| `PLANNED` | 매 실행마다 삭제 후 재생성 |
| `FIRMED` | 엔진이 수량·일자를 바꾸지 않음, 입고 계획으로만 사용 |
| `CONVERTED` | 발주서(`purchase_orders`)의 잔량이 입고예정으로 대체 |
| `DISCARDED` | 이력 보존용 |

전환 시 같은 공급사·같은 입고 창고·같은 발행일의 계획오더를 하나의 발주서로 묶습니다. 공급사 최소 발주 금액을 못 넘으면 다음 발행일 계획오더를 당겨 합치거나 전환을 보류합니다. 전환 API는 `planned_order_id` 목록을 멱등키로 써서 재시도 시 발주서가 두 번 생기지 않게 하고, 발주서 라인에 `source_planned_order_id`를 남겨 추적합니다. 이후 흐름은 [발주에서 입고까지](../ordering/ordering-to-inbound.md)와 같습니다.

## 유통업의 BOM: 단순 vs 세트·키팅

유통업은 대부분 완제품을 사서 그대로 팔기 때문에 BOM이 1단계(상품 = 자기 자신)입니다. MRP의 핵심인 BOM 전개가 사실상 필요 없고 소요량 계산과 로트 사이징이 전부입니다. 예외는 다음과 같습니다.

| 유형 | 예시 | 계획 처리 |
| --- | --- | --- |
| 세트상품(사전 키팅) | 선물세트 = A 2개 + B 1개, 창고에서 미리 조립 | 세트 계획오더 → 구성품 종속 소요 전개 |
| 가상 세트(주문 시 분해) | 묶음 판매 상품, 재고는 구성품으로만 존재 | 세트 예측을 구성품 예측으로 변환, 세트 자체는 계획 안 함 |
| 소분·리패킹 | 대용량 1개 → 소포장 10개 | 역방향 BOM, 환산 비율 관리 |

사전 키팅 예시로, 선물세트 W5 계획입고 100세트, 키팅 리드타임 1주라면 W4에 구성품 A 200개, B 100개가 종속 소요로 생깁니다. A의 단품 판매 소요가 W4에 150이면 A 총소요량은 350입니다. 세트 행사 종료 후 남은 세트를 해체하는 경우 해체 지시도 재고 원장에 `KIT_DISASSEMBLY`로 남겨야 구성품 재고가 맞습니다.

```sql
CREATE TABLE product_boms (
  parent_product_id BIGINT NOT NULL,         -- 세트 상품
  component_product_id BIGINT NOT NULL,      -- 구성품
  component_qty DECIMAL(18, 3) NOT NULL,     -- 세트 1개당 구성품 수량(기본 단위)
  bom_type VARCHAR(20) NOT NULL,             -- PRE_KIT, VIRTUAL, REPACK
  valid_from DATE NOT NULL,
  valid_to DATE NULL,
  PRIMARY KEY (parent_product_id, component_product_id, valid_from)
);

CREATE TABLE planned_orders (
  id BIGINT PRIMARY KEY,
  plan_run_id BIGINT NOT NULL,               -- 계획 실행 단위
  product_id BIGINT NOT NULL,
  warehouse_id BIGINT NOT NULL,
  supplier_id BIGINT NULL,                   -- KIT 유형이면 NULL
  order_type VARCHAR(20) NOT NULL,           -- PURCHASE, KIT, TRANSFER
  release_date DATE NOT NULL,                -- 발행일 = 입고일 - 리드타임
  receipt_date DATE NOT NULL,
  net_req_qty DECIMAL(18, 3) NOT NULL,       -- 로트 사이징 전
  planned_qty DECIMAL(18, 3) NOT NULL,       -- 로트 사이징 후
  planned_status VARCHAR(20) NOT NULL,       -- PLANNED, FIRMED, CONVERTED, DISCARDED
  purchase_order_id BIGINT NULL,
  firmed_by BIGINT NULL,
  created_at TIMESTAMP NOT NULL
);
CREATE INDEX ix_planned_orders_release
  ON planned_orders (planned_status, release_date, supplier_id);
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 중복 발주 | 계획오더 전환 재시도 | `planned_order_id` 멱등키, 전환 상태 원자적 갱신 |
| 계획오더 폭증 | 발주 잔량이 입고예정에 누락 | 발주 잔량 스냅샷 적재 성공 여부를 계획 실행 선행조건으로 |
| 과거 발행일 계획오더 | 리드타임 내 수요 급증 | 긴급 예외 표시, 공급사 납기 단축 협의 |
| 세트 구성품 부족 | 구성품 하나만 결품 | 세트 계획을 가장 부족한 구성품 기준으로 제한 |
| 확정 계획이 쌓임 | `FIRMED` 후 방치 | 발행일 경과 N일 시 알림, 자동 해제 금지 |
| 단위 오류 | 박스 단위 MOQ를 EA로 비교 | 계산 전 기본 단위 환산, 전환 시 발주 단위로 재환산 |

## 개발 체크리스트

- [ ] 할당된 주문을 소요와 기초재고에서 이중 차감하지 않는가
- [ ] 입고예정이 발주 잔량 기준이며 납기 경과 건이 예외로 표시되는가
- [ ] 로트 사이징이 주차 순서대로 누적 계산되는가
- [ ] `FIRMED` 계획오더를 엔진이 덮어쓰지 않는가
- [ ] 계획오더 → 발주 전환이 멱등하고 출처가 발주 라인에 남는가
- [ ] 세트 구성품 소요가 단품 소요와 합산되는가

## 관련 문서

- [SCM 개요](./overview.md)
- [S&OP](./sop.md)
- [배분계획(DRP)](./distribution-planning.md)
- [발주서](../ordering/purchase-order.md)
- [최소 주문 단위](../ordering/minimum-order-unit.md)
- [안전재고](../inventory/safety-stock.md)
