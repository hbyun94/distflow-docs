---
title: 주문 분할
description: 한 주문을 창고·배송 유형·출고 가능일 기준으로 여러 출고 단위(fulfillment order)로 나누는 규칙, 데이터 모델, 배송비·쿠폰 처리와 재병합
sidebar_label: 주문 분할
---

# 주문 분할

주문 분할은 고객 주문 1건을 실제로 함께 출고할 수 있는 묶음 단위로 나누는 처리입니다. 나뉜 단위를 이 문서에서는 **출고 단위(fulfillment order, 이하 FO)** 라고 부릅니다. FO와 WMS 출고 요청(`outbound_orders`)은 기본적으로 1:1이고, [합포장](./combined-shipping.md) 시에는 여러 FO가 출고 요청 1건으로 묶일 수 있습니다(n:1). 고객은 주문 1건을 보지만, 창고는 FO에서 만들어진 출고 요청 단위로 일합니다.

| 구분 | 나누는 주체 | 나누는 단위 | 결과 | 상세 문서 |
| --- | --- | --- | --- | --- |
| 주문 분할 | OMS | 주문 → FO | 출고 요청 n건 | 이 문서 |
| 분할포장 | WMS | 출고 1건 → 박스 n개 | 송장 n개 | [송장](../delivery-return/invoice-waybill.md) |
| 부분 배송 | OMS/WMS | 잔량을 나중에 출고 | 출고 시점 분리 | [부분 배송](../delivery-return/partial-delivery.md) |
| 합포장 | OMS | 여러 주문 → 출고 1건 | 분할의 반대 방향 | [합포장](./combined-shipping.md) |

어느 출고지를 고를지는 [출고지 할당](./fulfillment-sourcing.md)이 결정하고, 이 문서는 할당 결과와 상품 속성을 받아 **몇 개의 FO로, 어떤 사유로** 나누는지를 다룹니다.

## 분할 사유

| 사유 코드 | 상황 | 같은 FO에 둘 수 없는 이유 |
| --- | --- | --- |
| `WAREHOUSE` | 라인별 가용재고가 서로 다른 창고에 있음 | 물리적으로 다른 출고지 |
| `DELIVERY_TYPE` | 일반 / 신선(냉장·냉동) / 설치 / 해외 배송 혼합 | 택배사·박스·출고 동선이 다름 |
| `PREORDER` | 예약판매 상품(발매일 이후 출고) 혼합 | 출고 가능일이 다름 |
| `SHORTAGE` | 일부 수량만 가용, 잔량은 입고 대기 | 가능 수량 먼저 출고 시 잔량 분리 |
| `LEAD_TIME` | 주문 제작, 공급사 직배송 등 출고 리드타임 차이 | 빠른 상품을 느린 상품에 묶어 지연시키지 않음 |
| `SIZE_WEIGHT` | 대형·중량물, 택배 불가 규격 | 화물 배송 등 별도 운송 수단 |

여러 사유가 겹치면 위 표 순서로 대표 코드 하나를 남깁니다. 사유는 내부 운임 원가 분석의 기준이므로 자유 텍스트가 아닌 코드로 관리합니다.

## 분할 흐름

```mermaid
flowchart TD
  A["주문 결제 완료"] --> B["출고지 할당 결과 수신"]
  B --> C["라인별 분할 키 계산"]
  C --> D{"분할 키 종류 1개?"}
  D -->|"예"| E["FO 1건 생성"]
  D -->|"아니오"| F["분할 키별 FO 생성"]
  F --> G{"출고 가능일 도래?"}
  E --> G
  G -->|"예"| H["WMS 출고 요청"]
  G -->|"아니오"| I["FO 보류 HOLD"]
  I -->|"발매일·입고"| H
```

분할 키는 `출고지 + 배송 유형 + 출고 가능일 + 운송 수단`입니다. 같은 키의 라인은 한 FO로 모으고, 일부만 가용한 라인은 수량을 쪼개 다른 FO 라인으로 둡니다. 주문 라인 1개가 여러 FO에 걸치므로 연결은 수량 단위입니다.

## 수치 예시

주문 `ORD-2611-4120`, 상품 합계 87,000원, 5만원 이상 무료배송으로 고객 배송비 0원입니다.

| 라인 | 상품 | 수량 | 금액 | 속성 | 할당 결과 |
| --- | --- | --- | --- | --- | --- |
| 1 | A 텀블러 | 2 | 30,000 | 일반 | WH-01 가용 5 |
| 2 | B 샐러드 키트 | 1 | 12,000 | 신선(냉장) | WH-02 냉장 |
| 3 | C 도서(예약판매) | 1 | 18,000 | 일반, 12/10 발매 | WH-01 |
| 4 | D 우산 | 3 | 27,000 | 일반 | WH-01 가용 1, WH-03 가용 2 |

```text
분할 키 (출고지 / 배송유형 / 출고가능일)
  WH-01 / 일반 / 즉시   → FO-1: A 2, D 1
  WH-02 / 신선 / 즉시   → FO-2: B 1
  WH-01 / 일반 / 12/09 → FO-3: C 1      (HOLD, 발매 전일 출고)
  WH-03 / 일반 / 즉시   → FO-4: D 2

내부 운임 (일반 2,800 / 냉장 4,300)
  FO-1 2,800 + FO-2 4,300 + FO-3 2,800 + FO-4 2,800 = 12,700
  분할하지 않았다면(가정) 일반 1박스 2,800
  분할 추가 원가 = 12,700 - 2,800 = 9,900  (고객 청구 0)
```

라인 4는 `ordered_qty = 3`이 FO-1에 1, FO-4에 2로 나뉩니다. 9,900원은 고객에게 청구하지 않는 판매자 부담 비용이며, 사유별(`WAREHOUSE` 2,800, `DELIVERY_TYPE` 4,300, `PREORDER` 2,800)로 집계해 둡니다. 이 집계가 창고 간 재고 재배치 판단의 근거가 됩니다.

## 배송비·쿠폰 처리

| 항목 | 처리 기준 |
| --- | --- |
| 고객 배송비 | 주문 단위로 1회 계산하고 분할로 늘리지 않음. 판매자 사정 분할은 추가 청구 금지 |
| 배송비 귀속 | 고객이 낸 배송비는 첫 FO(대표 출고)에 배정, 나머지 FO는 0 |
| 내부 운임 | FO별 예상 운임을 `internal_cost_estimate`에 기록, 실제 운임은 송장 정산으로 대체 |
| 주문 쿠폰 | 주문 시점 라인별 안분 금액을 그대로 사용. FO는 금액을 새로 계산하지 않음 |
| FO 라인 금액 | `order_lines` 결제 금액 × FO 수량 / 주문 수량, 끝전은 마지막 FO가 흡수 |

쿠폰과 무료배송 조건은 **주문 기준**으로 평가합니다. FO 단위로 평가하면 FO-2(12,000원)에 배송비가 생기는 오류가 납니다. 분할 자체는 금액 재계산의 트리거가 아니며, 취소로 조건이 깨지는 경우는 [부분 취소](./partial-cancel.md)를 따릅니다.

## 상태 집계

FO는 자체 상태를 가지며, 주문 헤더 상태는 FO 상태를 직접 복사하지 않고 라인 수량으로 집계합니다.

| FO 상태 | 의미 | 대응 WMS 출고 상태 |
| --- | --- | --- |
| `CREATED` | 분할 완료, 예약 완료 | 없음 |
| `HOLD` | 예약판매·입고 대기 | 없음 |
| `RELEASED` | 출고 요청 전송 | `REQUESTED`~`PACKED` |
| `SHIPPED` | 출고확정 | `CONFIRMED` |
| `CANCELED` | FO 전체 취소 | `CANCELED` |
| `MERGED` | 다른 FO로 재병합되어 종료 | 없음 |

위 예시에서 FO-1, FO-2, FO-4가 출고확정되고 FO-3이 `HOLD`이면, 주문은 라인 3의 출고 수량이 0이므로 `PARTIALLY_SHIPPED`가 됩니다. 집계식은 [부분 배송](../delivery-return/partial-delivery.md)의 주문 상태 집계 규칙과 같고, 고객 화면에는 FO-3의 예상 출고일(12/09)을 함께 보여줍니다.

## 재병합과 분할 취소

분할은 확정이 아니라 **출고 요청 전까지 다시 계산할 수 있는 계획**입니다.

| 상황 | 조건 | 처리 |
| --- | --- | --- |
| 재고가 한 창고에 모임 | 두 FO 모두 `CREATED`/`HOLD` | 병합, 다른 쪽 `MERGED`, 예약 이동 |
| FO 전체 취소 | 해당 FO가 `RELEASED` 전 | FO `CANCELED`, 예약 해제, 주문은 부분 취소 |
| 예약판매 발매일 연기 | FO-3 `HOLD` | 고객에게 분리 유지 또는 취소 선택 안내 |
| 결품으로 잔량 발생 | `RELEASED` 후 WMS 결품 보고 | 원 FO 수량 축소, 잔량으로 새 FO 생성(재할당) |

병합은 예약 이동을 동반합니다. 위 예시에서 WH-01에 D가 2개 입고되어 FO-4를 FO-1로 병합하면, WH-03 예약 2개 해제와 WH-01 예약 2개 생성이 한 트랜잭션이어야 합니다. [출고지 할당](./fulfillment-sourcing.md)의 재할당 경로를 씁니다. `RELEASED` 이후의 병합은 WMS 작업을 되돌려야 하므로 허용하지 않습니다.

## DB 설계

```sql
CREATE TABLE fulfillment_orders (
  id                     BIGINT PRIMARY KEY,
  fo_no                  VARCHAR(30)   NOT NULL,
  order_id               BIGINT        NOT NULL,
  source_type            VARCHAR(20)   NOT NULL,          -- WAREHOUSE, STORE, DROPSHIP
  warehouse_id           BIGINT        NOT NULL,          -- 출고지 (매장·공급사 포함)
  delivery_type          VARCHAR(20)   NOT NULL,          -- NORMAL, FRESH, INSTALL, CROSS_BORDER
  split_reason           VARCHAR(20)   NULL,              -- WAREHOUSE, DELIVERY_TYPE, PREORDER ...
  fo_status              VARCHAR(20)   NOT NULL,          -- CREATED, HOLD, RELEASED, SHIPPED, CANCELED, MERGED
  release_after          TIMESTAMP     NULL,              -- 출고 가능 시각 (예약판매)
  outbound_order_id      BIGINT        NULL,              -- WMS 출고 요청 연결
  shipping_fee_alloc     DECIMAL(18,0) NOT NULL DEFAULT 0,-- 고객 배송비 귀속분
  internal_cost_estimate DECIMAL(18,0) NOT NULL DEFAULT 0,-- 예상 운임
  merged_into_id         BIGINT        NULL,              -- 재병합 대상 FO
  version                INT           NOT NULL DEFAULT 0,
  UNIQUE (fo_no)
);
CREATE INDEX idx_fo_order ON fulfillment_orders (order_id);
CREATE INDEX idx_fo_hold ON fulfillment_orders (fo_status, release_after);

CREATE TABLE fulfillment_order_lines (
  id                   BIGINT PRIMARY KEY,
  fulfillment_order_id BIGINT        NOT NULL,
  order_line_id        BIGINT        NOT NULL,
  product_id           BIGINT        NOT NULL,
  qty                  DECIMAL(18,3) NOT NULL,            -- 이 FO에 배정된 수량
  canceled_qty         DECIMAL(18,3) NOT NULL DEFAULT 0,
  shipped_qty          DECIMAL(18,3) NOT NULL DEFAULT 0,
  reservation_id       BIGINT        NULL,                -- stock_reservations.id
  line_pay_amount      DECIMAL(18,0) NOT NULL,            -- 안분된 결제 금액
  UNIQUE (fulfillment_order_id, order_line_id),
  CHECK (canceled_qty + shipped_qty <= qty)
);
CREATE INDEX idx_fol_order_line ON fulfillment_order_lines (order_line_id);
```

활성 FO 라인 수량 합계(`MERGED`, `CANCELED` 제외)는 `order_lines.ordered_qty - canceled_qty`를 넘으면 안 됩니다. 여러 행에 걸친 조건이라 분할·병합·재할당은 `orders` 행을 잠근 뒤 검증합니다. `outbound_order_lines`는 `fulfillment_order_lines.id`를 참조해 주문 라인까지 역추적됩니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 과도한 분할 | 재고가 창고마다 흩어짐 | 최대 분할 수 초과 시 일부 라인 대기 |
| 일반 FO만 장기 지연 | 백오더 | 기준일 초과 시 잔량 취소 선택 안내 |
| FO 수량 합계가 주문 수량 초과 | 동시 재할당 | 주문 행 잠금 후 합계 검증, 위반 시 롤백 |

## 개발 체크리스트

- [ ] 분할 키(출고지, 배송 유형, 출고 가능일, 운송 수단)가 코드로 정의되어 있는가
- [ ] 주문 라인과 FO 라인이 수량 단위로 연결되는가
- [ ] 배송비·쿠폰 조건을 FO가 아닌 주문 기준으로 평가하는가
- [ ] `HOLD` FO가 출고 가능일에 자동으로 출고 요청되는가
- [ ] 재병합 시 예약 이동이 한 트랜잭션인가
- [ ] 주문 헤더 상태를 FO가 아닌 라인 수량으로 집계하는가

## 관련 문서

- [출고지 할당](./fulfillment-sourcing.md)
- [합포장](./combined-shipping.md)
- [OMS 개요](./oms.md)
- [주문 재고 예약](./order-inventory-reservation.md)
- [부분 배송](../delivery-return/partial-delivery.md)
- [WMS 출고 프로세스](../wms/outbound.md)
