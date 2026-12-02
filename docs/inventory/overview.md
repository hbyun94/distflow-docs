---
title: 재고 개요
description: 현재고, 장부재고, 실재고, 가용재고, 예약재고의 차이와 주문부터 출고확정까지 재고가 변하는 흐름을 설명합니다.
sidebar_label: 재고 개요
---

# 재고 개요

재고는 단순히 "상품이 몇 개 있는가"가 아닙니다. 유통 시스템의 재고는 현재고, 장부재고, 실재고, 가용재고, 예약재고, 작업중재고처럼 여러 관점으로 나뉘고, 같은 수량도 상태(정상/보류/불량/이동중)와 차원(품목×창고×로케이션×로트×유통기한)에 따라 쓸 수 있는지가 달라집니다.

<div className="tip-box">
  <strong>읽는 기준</strong>
  <p>재고 문서를 볼 때는 현재고가 언제 줄어드는지보다, 어느 시점에 가용재고가 줄고 어떤 이벤트가 수불부에 남는지를 먼저 보세요.</p>
</div>

## 재고 용어의 차이

| 용어 | 의미 | 주로 쓰는 곳 |
| --- | --- | --- |
| 현재고 | 시스템이 현재 창고에 있다고 보는 수량 | WMS, ERP |
| 장부재고 | 수불과 마감 기준으로 계산된 재고 | ERP, 회계/마감 |
| 실재고 | 실제 창고에 물리적으로 존재하는 수량 | 재고실사 |
| 가용재고 | 새 주문이나 출고 지시에 사용할 수 있는 수량 | OMS, WMS |
| 예약재고 | 특정 주문에 묶여 다른 주문이 사용할 수 없는 수량 | OMS, 재고서비스 |
| 작업중재고 | 피킹/검수 중인 수량 | WMS |

현재고·장부재고는 "얼마나 있는가", 가용재고·예약재고는 "얼마나 쓸 수 있는가"에 대한 답입니다. 두 질문을 하나의 숫자로 답하려 하면 과주문이나 결품이 생깁니다.

## 재고 상태 구분

물리적으로 같은 창고에 있어도 판매에 쓸 수 없는 재고가 있습니다. 상태는 수량 컬럼을 늘리는 방식과 상태 코드를 차원으로 두는 방식이 있으며, 판매 가능 여부가 갈리는 상태는 차원(`stock_status`)으로 두는 편이 수불 추적에 유리합니다.

| 상태 코드 | 의미 | 가용재고 포함 | 발생 예 |
| --- | --- | --- | --- |
| `AVAILABLE` | 정상, 판매 가능 | 포함 | 입고확정, 정상 반품 판정 |
| `HOLD` | 품질 검사·클레임·법적 사유로 보류 | 제외 | 입고 검사 대기, 리콜 보류 |
| `DAMAGED` | 불량·파손, 판매 불가 | 제외 | 반품 불량 판정, 파손 발견 |
| `IN_TRANSIT` | 창고 간 이동 중 | 제외 (도착 창고 입고 후 포함) | 창고 이동 출고 후 도착 전 |

재고 상태값은 위 네 가지뿐입니다. 주문 예약과 피킹 작업은 상태값이 아니라 같은 `AVAILABLE` 행의 수량(`reserved_qty`, `picking_qty`)으로 관리합니다. 예약은 물리적 위치나 판매 가능 여부를 바꾸지 않으므로 상태 행을 따로 만들면 수불만 늘고 이력이 복잡해집니다. 반면 `HOLD`, `DAMAGED`, `IN_TRANSIT`는 상태 간 이동 자체가 업무 이벤트이므로 수불부에 상태 이동(`STATUS_MOVE_OUT` / `STATUS_MOVE_IN`)으로 남깁니다.

```mermaid
stateDiagram-v2
  state "정상(AVAILABLE)" as AVAILABLE
  state "보류(HOLD)" as HOLD
  state "불량(DAMAGED)" as DAMAGED
  state "이동중(IN_TRANSIT)" as IN_TRANSIT
  [*] --> HOLD: 입고 검사 대기
  HOLD --> AVAILABLE: 검사 합격
  HOLD --> DAMAGED: 검사 불합격
  AVAILABLE --> HOLD: 클레임 보류
  AVAILABLE --> DAMAGED: 파손 발견
  AVAILABLE --> IN_TRANSIT: 창고 이동 출고
  IN_TRANSIT --> AVAILABLE: 도착 창고 입고
  DAMAGED --> [*]: 폐기 또는 반품
```

예약(`reserved_qty`)과 피킹(`picking_qty`)은 이 상태 전이도에 나오지 않습니다. 주문 예약 → 할당(피킹 지시) → 출고확정은 `AVAILABLE` 행 안에서 수량 컬럼 사이를 옮기는 흐름이고, 그 기준은 [데이터 사전](../dev-notes/data-dictionary.md)과 [가용재고](./available-stock.md)에 정리되어 있습니다.

## 재고 차원

재고 한 행을 식별하는 키를 "재고 차원"이라고 부릅니다. 차원을 어디까지 두느냐가 재고 테이블의 행 수와 정확도를 결정합니다.

| 차원 | 컬럼 | 필요한 이유 |
| --- | --- | --- |
| 품목 | `product_id` | 기본 단위. 기준 단위(EA)로 저장 |
| 창고 | `warehouse_id` | 회계·마감·출고 지시의 기본 단위 |
| 로케이션 | `location_id` | 피킹 경로, 실사 단위 |
| 로트 | `lot_no` | 리콜·추적, 제조 단위 품질 관리 |
| 유통기한 | `expiry_date` | FEFO 출고, 임박 재고 판매 제한 |
| 상태 | `stock_status` | 판매 가능 여부 |

차원을 모두 두면 현재고 행 수가 급격히 늘어납니다. 그래서 주문 예약은 `product_id × warehouse_id` 수준에서 하고, 로케이션·로트 할당은 WMS가 출고 지시 단계에서 결정하는 2단계 할당이 일반적입니다.

```text
OMS 예약 단위    : product_id × warehouse_id × stock_status(AVAILABLE)
WMS 할당 단위    : product_id × warehouse_id × location_id × lot_no × expiry_date
수불부 기록 단위 : WMS 할당 단위 + movement_type + source 문서
```

## 주문에서 배송까지 재고 흐름

```mermaid
flowchart LR
  A["현재고 100"] --> B["주문 10 접수"]
  B --> C["예약재고 10 증가"]
  C --> D["가용재고 90"]
  D --> E["WMS 할당(피킹 지시)"]
  E --> F["예약 10을 작업중 10으로 이동"]
  F --> G["출고확정"]
  G --> H["현재고 90"]
  G --> I["작업중재고 0"]
  H --> J["배송"]
```

## 언제 현재고를 줄일 것인가

대부분의 실무 시스템은 주문 접수 시 현재고를 바로 줄이지 않습니다. 주문 단계에서는 예약재고를 잡고 가용재고만 줄입니다. 실제 현재고 차감은 WMS 출고확정 시점에 처리하는 방식이 추적과 취소 처리에 유리합니다. 출고확정 시 수불부에 `OUTBOUND_CONFIRM` 행이 생기고, 같은 트랜잭션에서 현재고(`on_hand_qty`)와 작업중재고(`picking_qty`)가 함께 줄어야 합니다. 예약재고는 할당 시점에 이미 작업중재고로 옮겨졌으므로 출고확정에서 다시 빼지 않습니다(이중 차감 금지).

## 데이터 모델 개요

```sql
-- 현재고: 차원별 1행. 수불부 합계와 항상 일치해야 하는 결과 테이블
create table stock_snapshots (
  id            bigint primary key,
  product_id    bigint      not null,
  warehouse_id  bigint      not null,
  location_id   bigint      not null,
  lot_no        varchar(50) not null default '-',   -- 로트 미관리 품목은 '-'
  expiry_date   date,
  stock_status  varchar(20) not null,               -- AVAILABLE, HOLD, DAMAGED, IN_TRANSIT
  on_hand_qty   decimal(18, 3) not null default 0,  -- 현재고
  reserved_qty  decimal(18, 3) not null default 0,  -- 예약재고(주문 예약)
  picking_qty   decimal(18, 3) not null default 0,  -- 작업중재고(할당·피킹 중)
  version       bigint not null default 0,
  updated_at    timestamp not null,
  unique (product_id, warehouse_id, location_id, lot_no, stock_status)
);
```

`stock_snapshots`는 결과이고 [재고 수불부](./stock-ledger.md)의 `stock_ledger`가 근거입니다. 이 문서 묶음의 다른 문서는 이 두 테이블을 기준으로 설명합니다. `lot_no`를 null로 두면 유니크 제약이 null끼리 중복을 허용해(PostgreSQL 기본 동작) 같은 차원 행이 둘 생길 수 있으므로 `NOT NULL DEFAULT '-'`로 둡니다. 가용재고는 `AVAILABLE` 행의 `on_hand_qty - reserved_qty - picking_qty`입니다.

## 취소와 반품의 재고 영향

| 이벤트 | 재고 처리 |
| --- | --- |
| 주문 취소 | 예약재고 해제, 가용재고 증가 |
| 출고 전 취소 | 할당/작업중 수량 원복 |
| 출고확정 후 취소 | 역수불(`OUTBOUND_CANCEL`) 또는 반품 흐름 |
| 부분 출고 | 확정 수량만 현재고 차감 |
| 반품 입고 | 검수 결과에 따라 정상재고 복구 또는 `DAMAGED` 상태로 입고 |

## 실무에서 자주 생기는 문제

- 현재고와 가용재고를 같은 숫자로 보여줘 과주문이 발생합니다.
- 수불부 없이 현재고만 수정해 원인 추적이 불가능합니다.
- 피킹된 상품을 작업중재고로 관리하지 않아 재고가 사라진 것처럼 보입니다.
- 반품 검수 전 상품을 정상재고로 바로 복구해 불량 재고가 섞입니다.
- 보류 재고를 별도 로케이션에만 옮기고 상태를 바꾸지 않아 OMS가 판매 가능으로 계산합니다.
- 창고 이동 중 재고가 출발·도착 어느 창고에도 없어 전사 재고 합계가 맞지 않습니다.
- 박스 단위 입고와 낱개 단위 출고를 환산하지 않고 저장해 수량이 10배, 24배씩 어긋납니다.

## 문서 안내

| 문서 | 다루는 질문 |
| --- | --- |
| [가용재고](./available-stock.md) | 지금 팔 수 있는 수량과 동시 예약 처리 |
| [재고 수불부](./stock-ledger.md) | 재고 변화의 근거 기록 |
| [기초재고와 기말재고](./beginning-ending-stock.md) | 기간 재고 계산과 수불 검증 |
| [재고 조정](./adjustment.md) | 차이 반영과 승인, 회계 연동 |
| [안전재고](./safety-stock.md) | 결품 방지 기준 수량 |
| [재고마감](./stock-closing.md) | 기간 확정과 소급 정정 |
| [장부재고와 실재고](./book-stock-vs-actual-stock.md) | 차이 원인 분석 |

## 관련 문서

- [재고 수불부](./stock-ledger.md)
- [가용재고](./available-stock.md)
- [재고 차감 시점](../dev-notes/inventory-deduction-timing.md)
- [WMS 출고 프로세스](../wms/outbound.md)
- [테이블 설계](../dev-notes/table-design.md)
