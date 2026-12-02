---
title: 유통 시스템 전체 흐름
description: DistFlow가 다루는 ERP, WMS, OMS, TMS, PDA, 재고, 발주, 배송, 반품, 정산의 전체 흐름
sidebar_label: 유통 시스템 전체 흐름
---

# 유통 시스템 전체 흐름

DistFlow는 유통 시스템을 개발자 관점에서 정리한 문서입니다. ERP, WMS, OMS, TMS, PDA, 재고, 발주, 배송, 반품, 정산을 각각 따로 외우기보다 **"상품이 들어오고, 주문이 들어오고, 창고에서 나가고, 배송되고, 돈으로 정리되는 하나의 흐름"**으로 이해하는 것을 목표로 합니다.

## 왜 흐름으로 봐야 하는가

유통 프로젝트를 처음 맡으면 용어보다 **경계**가 더 어렵습니다. 주문은 OMS에 있는데 출고는 WMS가 처리하고, 배송은 TMS나 택배사가 담당하며, 정산은 ERP가 확정합니다. 장애는 대부분 시스템 안이 아니라 시스템 사이에서 생깁니다.

- WMS는 출고확정했는데 ERP에는 매출이 없습니다. (연동 실패)
- 주문 취소가 들어왔는데 이미 피킹이 끝났습니다. (상태 경쟁)
- 어드민 재고와 WMS 재고가 다릅니다. (원본 시스템 불명확)
- 지난달 입고 수량을 고쳤더니 마감된 재고 금액이 바뀌었습니다. (마감 이후 수정)

그래서 각 시스템이 **어떤 데이터의 원본을 갖고**, **어떤 이벤트를 주고받는지**를 먼저 잡아야 합니다. 시스템별 역할은 [시스템 경계](./system-boundaries.md)에 정리했습니다.

## 전체 흐름

```mermaid
flowchart LR
  subgraph IN["들어오는 흐름"]
    A["발주"] --> B["입고 예정·ASN"]
    B --> C["입고 검수·적치"]
  end
  subgraph STOCK["재고"]
    D["수불부·현재고"]
    E["가용재고·예약"]
  end
  subgraph OUT["나가는 흐름"]
    F["주문 수집"] --> G["재고 예약"]
    G --> H["출고 지시"]
    H --> I["피킹·검수·패킹"]
    I --> J["출고확정·송장"]
    J --> K["배송 추적"]
  end
  subgraph BACK["되돌아오는 흐름"]
    L["반품·교환"] --> M["반품 입고·검수"]
  end
  subgraph MONEY["돈으로 정리"]
    N["매입·매출 확정"] --> O["정산·대사"]
    O --> P["일마감·월마감"]
  end
  C --> D
  D --> E
  E --> G
  J --> D
  K --> L
  M --> D
  C --> N
  J --> N
  M --> N
```

| 단계 | 하는 일 | 주로 맡는 시스템 | 문서 |
| --- | --- | --- | --- |
| 기준정보 | 상품, 바코드, 단위, 가격, 거래처, 창고 관리 | ERP 또는 어드민 | [기준정보 개요](./master-data/overview.md) |
| 발주 | 무엇을 얼마나 살지 정하고 공급사에 주문 | ERP 구매, 어드민 | [발주 프로세스](./ordering/ordering-process.md) |
| 입고 | 도착한 물건을 검수하고 재고로 반영 | WMS, PDA | [입고 프로세스](./wms/inbound.md) |
| 재고 | 수불 기록, 현재고·가용재고 관리 | WMS(실물), ERP(장부) | [재고 수불부](./inventory/stock-ledger.md) |
| 주문 | 채널 주문 수집, 재고 예약, 상태 관리 | OMS | [주문 프로세스](./order-sales/order-process.md) |
| 출고 | 피킹, 검수, 패킹, 출고확정 | WMS, PDA | [출고 프로세스](./wms/outbound.md) |
| 배송 | 송장 발행, 집화, 배송 추적 | TMS, 택배사 | [배송 프로세스](./delivery-return/delivery-process.md) |
| 반품 | 회수, 검수, 재입고·폐기, 환불 | OMS, WMS | [반품 프로세스](./delivery-return/return-process.md) |
| 정산·마감 | 매입·매출 확정, 대사, 기간 잠금 | ERP | [정산 개요](./settlement-closing/settlement.md) |

이 전체 흐름을 묶어 부르는 업무 개념이 SCM입니다. 범위와 시스템 구성은 [SCM이란](./scm/overview.md)에서 다룹니다.

## 구간을 잇는 키

흐름이 끊기지 않으려면 각 단계가 앞 단계의 번호를 들고 다녀야 합니다. 이 키가 없으면 대사도, 취소도, 추적도 할 수 없습니다.

| 연결 | 키 | 깨지면 생기는 일 |
| --- | --- | --- |
| 발주 → 입고 → 매입 | `po_id`, `po_line_id` | 입고는 됐는데 어느 발주의 매입인지 모름 |
| 주문 → 예약 → 출고 | `order_id`, `order_line_id` | 취소 시 어떤 예약·출고를 되돌릴지 모름 |
| 출고 → 송장 → 배송 | `outbound_order_id`, 송장번호 | 배송완료가 어느 주문 라인인지 모름 |
| 모든 재고 변동 → 수불부 | `source_type`, `source_id` | 재고 차이의 원인을 추적할 수 없음 |
| 시스템 간 메시지 | 멱등키, 문서번호 + 라인번호 | 재전송 시 이중 매입·이중 출고 |

## 처음 볼 때 헷갈리는 개념

| 헷갈리는 쌍 | 차이 | 문서 |
| --- | --- | --- |
| 현재고 vs 가용재고 | 창고에 있는 수량 vs 지금 새 주문에 쓸 수 있는 수량 | [가용재고](./inventory/available-stock.md) |
| 예약 vs 차감 | 다른 주문이 못 쓰게 잡아 둠 vs 수불부에 실제로 마이너스 | [재고 차감 시점](./dev-notes/inventory-deduction-timing.md) |
| 출고확정 vs 배송완료 | 창고에서 나감 vs 고객이 받음 | [배송 프로세스](./delivery-return/delivery-process.md) |
| 취소 vs 반품 | 출고 전 되돌리기 vs 출고 후 되돌리기 | [주문 취소](./order-sales/order-cancel.md) |
| 장부재고 vs 실재고 | 시스템 숫자 vs 실제로 센 숫자 | [장부재고와 실재고](./inventory/book-stock-vs-actual-stock.md) |
| 정산 vs 마감 | 금액을 계산·확정 vs 기간을 잠금 | [월마감](./settlement-closing/monthly-closing.md) |

상태값과 원장도 분리해서 봐야 합니다. 주문 상태가 완료여도 배송은 진행 중일 수 있고, 배송이 완료되어도 정산은 아직 미확정일 수 있습니다. 상태는 "지금 어디까지 왔는가", 원장은 "무슨 일이 있었는가"를 기록합니다. 설계 원칙은 [상태 설계](./dev-notes/status-design.md)를 참고합니다.

## 예시: 주문 10개 중 8개만 출고 가능할 때

온라인몰 주문 10개가 들어왔지만 창고에 8개만 출고 가능한 경우입니다.

1. **OMS**는 10개를 예약하려다 8개만 성공하고, 남은 2개를 백오더로 둡니다.
2. **WMS**는 8개 출고 지시를 받아 피킹하고, 출고확정 시 수불부에 `OUTBOUND_CONFIRM -8`을 기록합니다.
3. **TMS**는 8개가 담긴 박스 기준으로 송장을 발행합니다. 주문 상태는 `PARTIALLY_SHIPPED`가 됩니다.
4. **ERP**는 출고확정된 8개만 매출 후보로 받습니다.
5. 남은 2개는 정책에 따라 입고 후 추가 출고, 고객 동의 후 취소, 대체 상품 출고 중 하나로 처리합니다. 취소하면 2개에 해당하는 결제 금액만 PG 부분취소합니다.

이 한 건에 주문 상태, 재고 예약, 수불, 송장, 매출, 부분취소가 모두 걸립니다. 각 단계는 [부분 배송](./delivery-return/partial-delivery.md), [부분 취소](./order-sales/partial-cancel.md), [주문 재고 예약](./order-sales/order-inventory-reservation.md)에서 자세히 다룹니다.

## 문서 읽는 순서

| 목적 | 추천 순서 |
| --- | --- |
| 테이블·상태값 이름의 기준을 알고 싶다 | [데이터 사전](./dev-notes/data-dictionary.md) |
| 전체 구조를 먼저 잡고 싶다 | 이 문서 → [시스템 경계](./system-boundaries.md) → [SCM이란](./scm/overview.md) |
| 한 건을 처음부터 끝까지 따라가 보고 싶다 | [풀필먼트 전체 흐름](./scenarios/fulfillment-flow.md) → [주문·결제·정산 금액 맞추기](./scenarios/order-payment-settlement.md) → [연동 데이터 명세](./scenarios/integration-data-spec.md) |
| 재고 숫자가 왜 틀리는지 알고 싶다 | [재고 수불부](./inventory/stock-ledger.md) → [가용재고](./inventory/available-stock.md) → [장부재고와 실재고](./inventory/book-stock-vs-actual-stock.md) |
| 창고 시스템을 만든다 | [WMS 개요](./wms/overview.md) → [입고](./wms/inbound.md) → [출고](./wms/outbound.md) → [PDA 개요](./pda/overview.md) |
| 시스템 연동을 설계한다 | [연동 개요](./integration/overview.md) → [인터페이스 테이블](./integration/interface-table.md) → [멱등성](./integration/idempotency.md) → [재처리](./integration/retry.md) |
| 정산·마감을 다룬다 | [정산 개요](./settlement-closing/settlement.md) → [결제 대사](./settlement-closing/payment-reconciliation.md) → [월마감](./settlement-closing/monthly-closing.md) |

## 관련 문서

- [주문 프로세스](./order-sales/order-process.md)
- [WMS 출고 프로세스](./wms/outbound.md)
- [배송 프로세스](./delivery-return/delivery-process.md)
- [재고 수불부](./inventory/stock-ledger.md)
- [SCM이란](./scm/overview.md)
- [시스템 경계](./system-boundaries.md)
- [인터페이스 테이블](./integration/interface-table.md)
- [풀필먼트 전체 흐름](./scenarios/fulfillment-flow.md)
