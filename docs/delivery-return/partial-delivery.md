---
title: 부분 배송
description: 주문 일부만 배송하거나 여러 배송으로 나누는 처리
sidebar_label: 부분 배송
---

# 부분 배송

부분 배송은 주문 전체가 아니라 일부 상품 또는 일부 수량만 먼저 배송하는 처리입니다. 넓게는 한 주문이 여러 출고, 여러 송장으로 나뉘어 서로 다른 시점에 도착하는 모든 경우를 포함합니다. 핵심은 주문과 배송을 1:1로 두지 않고 **주문 라인과 배송 건을 수량 단위로 연결**하는 것입니다.

| 구분 | 의미 | 출고 수 | 송장 수 | 미배송 잔량 |
| --- | --- | --- | --- | --- |
| 분할포장 | 한 출고를 박스 여러 개로 | 1 | n | 없음 |
| 분할 출고 | 창고별 또는 시점별로 출고를 나눔 | n | n | 없을 수 있음 |
| 부분 배송 | 가능한 수량만 먼저 보내고 잔량은 대기 | 1 이상 | 1 이상 | 있음 |
| 부분 취소 | 잔량을 배송하지 않고 취소 | - | - | 취소로 종결 |

부분 취소는 [부분 취소](../order-sales/partial-cancel.md)에서 다루며, 이 문서는 배송이 여러 번에 걸쳐 일어나는 쪽을 다룹니다.

## 왜 필요한가

재고 부족, 창고 분리, 택배 규격 제한, 고객 요청으로 부분 배송이 발생합니다.

- **재고 부족**: 10개 주문에 6개만 있으면 6개를 먼저 보내고 4개는 입고 후 보냅니다(백오더).
- **창고 분리**: 상품 A는 1센터, 상품 B는 2센터에만 있으면 출고가 두 건으로 나뉩니다.
- **예약 상품 혼합**: 일반 상품과 발매일이 다른 예약 상품을 한 주문에 담은 경우입니다.
- **배송 방식 차이**: 냉장 상품과 상온 상품은 택배사나 박스가 다릅니다.

주문 테이블에 `waybill_no` 컬럼 하나를 두는 설계로는 이 중 어느 것도 표현할 수 없습니다.

## 업무 흐름

```mermaid
flowchart TD
  A["주문 접수"] --> B["라인별 가용 수량 확인"]
  B --> C{"전량 출고 가능?"}
  C -->|"예"| D["출고 요청 1건"]
  C -->|"아니오"| E{"부분 배송 허용?"}
  E -->|"아니오"| F["전량 입고까지 대기"]
  E -->|"예"| G["가능 수량 출고 요청"]
  G --> H["잔량 백오더 등록"]
  H --> I{"입고 예정일 내 입고?"}
  I -->|"예"| J["잔량 출고 요청"]
  I -->|"아니오"| K["잔량 취소, 환불"]
  D --> L["배송 건·송장 생성"]
  J --> L
  G --> L
```

부분 배송 허용 여부는 채널 정책, 고객 선택, 상품 속성으로 결정합니다. 외부몰은 대개 부분 발송 처리를 지원하지만 송장 등록 방식이 몰마다 다르므로, 출고 요청 단계에서 채널 정책을 확인합니다. 창고 분배 규칙은 [OMS](../order-sales/oms.md)를 참고합니다.

## 수량 연결 구조

```mermaid
flowchart LR
  OL["order_lines"] --> SL["shipment_lines"]
  OBL["outbound_order_lines"] --> SL
  SL --> SH["shipments"]
  SH --> WB["waybills"]
```

| 테이블 | 수량 컬럼 | 의미 |
| --- | --- | --- |
| `order_lines` | `ordered_qty`, `canceled_qty` | 주문 수량과 취소 수량 |
| `order_lines` | `shipped_qty`, `delivered_qty` | 배송 건 집계로 갱신되는 파생 수량(집화·배송완료 기준) |
| `outbound_order_lines` | `requested_qty`, `confirmed_qty` | 창고 출고 요청·확정 수량 |
| `shipment_lines` | `qty` | 해당 박스에 담긴 주문 라인 수량 |

`order_lines.shipped_qty`는 택배사가 집화한 배송 건(`shipments.picked_up_at`이 있는 건)의 `shipment_lines.qty` 합계, `delivered_qty`는 `DELIVERED` 배송 건의 합계입니다. "출고됨"의 기준을 출고확정이 아니라 집화로 잡는 이유는 주문 헤더의 `SHIPPING`이 택배 집화 시점에 시작되기 때문입니다. 출고확정 수량은 `outbound_order_lines.confirmed_qty`로 따로 봅니다. 파생 수량은 이벤트마다 재집계해 덮어쓰고, 증감 누적으로 갱신하지 않습니다. 같은 이벤트가 두 번 와도 결과가 같아야 하기 때문입니다.

## 수치 예시

```text
주문 ORD-2611-3107
  라인 1  상품 A  주문 10EA (1센터 가용 6EA)
  라인 2  상품 B  주문  2EA (2센터 가용 2EA)

11/02  1센터 출고 OUT-3107-1  A 6EA  → SHP-3107-1  송장 W1 집화
11/02  2센터 출고 OUT-3107-2  B 2EA  → SHP-3107-2  송장 W2 집화
       A 잔량 4EA 백오더, 입고 예정 11/03

11/03  A 입고 3EA → 출고 OUT-3107-3 A 3EA → SHP-3107-3 송장 W3 집화
       A 잔량 1EA 추가 입고 불가 → 취소 처리
11/04  W1 배송완료, W2 배송완료
11/05  W3 배송완료
```

| 시점 | 라인 1 (A) 유효·집화·완료 | 라인 2 (B) 유효·집화·완료 | 합계 유효·집화·완료 | 주문 상태 |
| --- | --- | --- | --- | --- |
| 11/02 W1·W2 집화 | 10 · 6 · 0 | 2 · 2 · 0 | 12 · 8 · 0 | `PARTIALLY_SHIPPED` |
| 11/03 잔량 취소·W3 집화 | 9 · 9 · 0 | 2 · 2 · 0 | 11 · 11 · 0 | `SHIPPING` |
| 11/04 W1·W2 배송완료 | 9 · 9 · 6 | 2 · 2 · 2 | 11 · 11 · 8 | `PARTIALLY_DELIVERED` |
| 11/05 W3 배송완료 | 9 · 9 · 9 | 2 · 2 · 2 | 11 · 11 · 11 | `DELIVERED` |

유효 수량은 `ordered_qty - canceled_qty`입니다. 11/03에 A 1EA가 취소되면 라인 1의 유효 수량이 9가 되고, 이미 집화된 6EA와 새로 집화된 3EA를 합쳐 전량 집화 상태가 됩니다. 상태는 `PARTIALLY_SHIPPED` → `SHIPPING` → `PARTIALLY_DELIVERED` → `DELIVERED`로 역행 없이 진행합니다. 취소 1EA는 [환불 프로세스](./refund-process.md)로 넘어가 금액이 환불됩니다.

## 주문 상태 집계 규칙

주문 헤더 상태는 배송 건 상태를 직접 받지 않고 라인 수량으로 계산합니다. 집계는 위에서부터 평가하고, 처음 맞는 조건에서 멈춥니다. `shipped`는 택배 집화 기준입니다.

```text
effective = Σ (ordered_qty - canceled_qty)
shipped   = Σ shipped_qty
delivered = Σ delivered_qty

effective = 0                              → CANCELED
delivered = effective                      → DELIVERED
shipped   = effective AND delivered > 0    → PARTIALLY_DELIVERED
shipped   = effective                      → SHIPPING
shipped   > 0                              → PARTIALLY_SHIPPED
그 외                                       → 출고 진행 상태 유지
```

`PARTIALLY_DELIVERED`는 모든 유효 수량이 집화된 뒤에만 나옵니다. 아직 집화되지 않은 잔량이 있으면 일부가 배송완료돼도 `PARTIALLY_SHIPPED`를 유지하는데, 이렇게 해야 남은 잔량이 집화될 때 `PARTIALLY_DELIVERED`에서 `SHIPPING`으로 거꾸로 가는 일이 생기지 않습니다. `PARTIALLY_SHIPPED`, `PARTIALLY_DELIVERED`는 [주문 상태](../order-sales/order-status.md)의 전이 목록에 포함된 부분 상태입니다. 상태가 "줄어드는" 방향(예: `DELIVERED`에서 다시 `SHIPPING`)이 나오면 데이터 오류이므로 갱신하지 않고 알림을 보냅니다. 단, 배송완료 이후 반품은 배송 집계와 별개로 반품 수량(`returned_qty`)으로 관리하고 주문 배송 상태를 되돌리지 않습니다.

## 배송비와 고객 안내

| 항목 | 기준 |
| --- | --- |
| 추가 배송비 | 판매자 사정(재고 부족, 창고 분리)으로 나뉜 배송은 판매자 부담 |
| 고객 요청 분리 | 고객이 먼저 받기를 원해 나뉜 경우 추가 배송비 청구 가능 |
| 택배사 운임 | 배송 건마다 발생하므로 운임 정산은 배송 건 단위 |
| 고객 안내 | 송장별 상품·수량, 잔량의 예상 출고일을 함께 표시 |
| 외부몰 송장 등록 | 부분 발송 지원 몰은 라인·수량별 등록, 미지원 몰은 마지막 출고 시 일괄 등록 |

배송비 매출과 택배 운임 비용의 차이는 [매출 정산](../settlement-closing/sales-settlement.md)에서 배송비 라인으로 처리합니다.

## DB 설계

```sql
ALTER TABLE order_lines
  ADD COLUMN shipped_qty    DECIMAL(18,3) NOT NULL DEFAULT 0,  -- 택배 집화 집계
  ADD COLUMN delivered_qty  DECIMAL(18,3) NOT NULL DEFAULT 0,  -- 배송완료 집계
  ADD COLUMN returned_qty   DECIMAL(18,3) NOT NULL DEFAULT 0,  -- 반품 입고 집계
  ADD COLUMN backorder_qty  DECIMAL(18,3) NOT NULL DEFAULT 0;  -- 출고 대기 잔량

-- 라인별 배송 집계 (이벤트 수신 시 재계산)
SELECT sl.order_line_id,
       SUM(CASE WHEN s.picked_up_at IS NOT NULL            -- 택배사 집화 시각
                 AND s.delivery_status <> 'CANCELED' THEN sl.qty ELSE 0 END) AS shipped_qty,
       SUM(CASE WHEN s.delivery_status = 'DELIVERED' THEN sl.qty ELSE 0 END) AS delivered_qty
  FROM shipment_lines sl
  JOIN shipments s ON s.id = sl.shipment_id
 WHERE sl.order_line_id IN (:orderLineIds)
 GROUP BY sl.order_line_id;
```

재집계와 헤더 상태 갱신은 같은 트랜잭션에서 주문 행을 잠그고(`SELECT ... FOR UPDATE` 또는 `version` 비교) 처리합니다. 두 배송 건의 배송완료 이벤트가 동시에 오면 각자 다른 스냅샷으로 계산해 한쪽 결과가 덮일 수 있기 때문입니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 송장 1개 완료, 1개 배송실패 | 주소 일부 오류, 부재 | 두 송장 모두 집화됐으므로 주문은 `PARTIALLY_DELIVERED`, 실패 건만 재배송 |
| 출고 수량이 유효 수량 초과 | 취소 반영 전 출고확정 | 출고확정 이후라 취소 대신 초과분을 반품(집화 전이면 회수) 대상으로 등록 |
| 부분 배송 후 전체 반품 요청 | 고객 변심 | 배송완료 수량 한도로 반품 접수, 미배송 잔량은 취소 |
| 백오더 장기화 | 입고 지연 | 입고 예정일 초과 시 고객 선택(대기·취소) 안내 |
| 동시 배송완료 이벤트 | 두 송장이 같은 시각 완료 | 주문 행 잠금 후 재집계 |

## 개발 체크리스트

- [ ] 주문 라인과 배송 건이 `shipment_lines`로 수량 단위 연결되는가
- [ ] 파생 수량을 누적 증감이 아닌 재집계로 갱신하는가
- [ ] 주문 헤더 상태를 수량 집계 규칙으로 계산하는가
- [ ] 잔량의 백오더·취소 결정과 환불 연결이 있는가
- [ ] 분리 배송 사유별 배송비 부담 주체가 정의되어 있는가
- [ ] 동시 이벤트에 대해 주문 단위 잠금을 거는가

## 관련 문서

- [배송 프로세스](./delivery-process.md)
- [부분 취소](../order-sales/partial-cancel.md)
- [송장](./invoice-waybill.md)
- [주문 상태](../order-sales/order-status.md)
- [WMS 출고 프로세스](../wms/outbound.md)
