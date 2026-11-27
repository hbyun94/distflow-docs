---
title: 가용재고
description: 현재고, 예약재고, 보류재고, 작업중재고를 이용해 주문 가능 수량을 계산하는 방법을 설명합니다.
sidebar_label: 가용재고
---

# 가용재고

가용재고는 지금 새 주문이나 출고 지시에 사용할 수 있는 수량입니다. 현재고가 충분해 보여도 이미 예약되었거나 보류된 수량은 사용할 수 없습니다. 가용재고는 저장된 값이 아니라 현재고와 여러 차감 항목으로 계산되는 값이며, 동시에 여러 주문이 같은 수량을 노리기 때문에 계산보다 "차감하는 방식"이 더 중요합니다.

| 구분 | 현재고 | 가용재고 | 판매 노출 재고 |
| --- | --- | --- | --- |
| 정의 | 창고에 있다고 보는 수량 | 새 주문에 쓸 수 있는 수량 | 외부몰에 보여주는 수량 |
| 줄어드는 시점 | 출고확정 | 주문 예약 | 예약 또는 채널 할당 |
| 계산 위치 | WMS, 재고서비스 | 재고서비스 | OMS, 채널 연동 |

## 가용재고 계산

```text
가용재고 = 현재고 - 예약재고 - 작업중재고   (AVAILABLE 상태 행 기준)
판매 노출 재고 = max(0, 가용재고 - (채널 정책상 설정한 경우) 안전재고 - 채널 미동기화 버퍼)
```

보류재고는 공식에서 빼는 항목이 아닙니다. `stock_status`를 차원으로 두는 설계([재고 개요](./overview.md))에서는 보류·불량 수량이 `HOLD`·`DAMAGED` 상태의 별도 행에 있어 `AVAILABLE` 행의 현재고에 처음부터 들어 있지 않습니다. 안전재고를 노출에서 뺄지는 채널 정책으로 정하며 자세한 내용은 [채널별 재고 배분](./channel-allocation.md)을 참고합니다.

| 항목 | 수량 | 비고 |
| --- | ---: | --- |
| 창고 실물 합계 | 100 | 모든 상태 행 합계 |
| 보류(HOLD) 행 현재고 | 5 | 별도 상태 행, 가용 계산 대상 아님 |
| AVAILABLE 행 현재고 | 95 | 100 - 5 |
| 예약재고 | 7 | 예약 10 중 할당 전 잔량 |
| 작업중재고 | 3 | 예약 10 중 할당되어 이동한 수량 |
| 가용재고 | 85 | 95 - 7 - 3 |

```text
가용재고 = sum(on_hand_qty - reserved_qty - picking_qty)
           where stock_status = 'AVAILABLE'
```

이때 작업중재고가 예약재고와 이중 차감되지 않도록 주의합니다. 위 예시처럼 예약된 10개 중 3개가 피킹 중이라면 `reserved_qty` 7, `picking_qty` 3으로 옮겨야 하며, 예약 10과 피킹 3을 동시에 잡으면 가용재고가 82로 3개 적게 계산됩니다. 출고확정 시에는 `picking_qty`와 `on_hand_qty`를 함께 3씩 줄입니다.

## 주문 상태와 재고 상태의 관계

```mermaid
flowchart LR
  A["주문 접수"] --> B["재고 예약"]
  B --> C["예약재고 증가"]
  C --> D["가용재고 감소"]
  D --> E["출고 요청"]
  E --> F["출고확정"]
  F --> G["현재고 감소"]
  F --> H["예약재고 해제"]
```

## 언제 가용재고가 줄어드는가

가용재고는 주문 예약 시점에 줄어드는 것이 일반적입니다. 현재고는 아직 줄지 않았지만, 해당 수량은 다른 주문이 사용할 수 없어야 하기 때문입니다. 결제 대기 주문처럼 확정되지 않은 예약은 만료 시각(`expires_at`)을 두고 배치로 해제합니다.

## 동시성: 예약은 원자적으로

가장 흔한 버그는 "조회 후 판단, 그 다음 차감" 사이에 다른 요청이 끼어드는 경우입니다. 가용재고 1개에 두 주문이 동시에 들어오면 둘 다 1개를 읽고 둘 다 예약에 성공합니다.

```mermaid
sequenceDiagram
  participant A as 주문A
  participant B as 주문B
  participant DB as 재고DB
  A->>DB: 가용재고 조회 = 1
  B->>DB: 가용재고 조회 = 1
  A->>DB: reserved_qty + 1
  B->>DB: reserved_qty + 1
  Note over DB: 가용재고 -1, 과판매 발생
```

해결 방법은 두 가지입니다.

**1. 조건부 UPDATE (권장)** — 조건 검사와 차감을 한 문장으로 처리합니다. 영향 행 수가 0이면 재고 부족입니다. OMS 예약은 2단계 할당([재고 개요](./overview.md))의 1단계로, `stock_snapshots`의 AVAILABLE 행을 상품 × 창고로 합친 집계 테이블 `stock_availability`에 창고 단위로 잡습니다.

```sql
update stock_availability
   set reserved_qty = reserved_qty + :qty,
       version      = version + 1,
       updated_at   = now()
 where product_id   = :product_id
   and warehouse_id = :warehouse_id
   and on_hand_qty - reserved_qty - picking_qty >= :qty;
-- affected rows = 0 이면 STOCK_INSUFFICIENT
```

**2. SELECT FOR UPDATE** — 2단계인 WMS 할당처럼 여러 로케이션·로트에 나눠 잡아야 할 때 `stock_snapshots`에 사용합니다. 잠금 순서를 항상 같은 정렬 기준으로 고정해야 교착 상태가 생기지 않습니다. 유통기한 없는 행의 정렬 위치는 DB마다 다르므로(PostgreSQL 오름차순은 NULL이 마지막, MySQL은 처음) 명시합니다.

```sql
select id, on_hand_qty - reserved_qty - picking_qty as free_qty
  from stock_snapshots
 where product_id = :product_id and warehouse_id = :warehouse_id
   and stock_status = 'AVAILABLE'
 order by expiry_date nulls last, id   -- FEFO, 잠금 순서 고정 (MySQL은 expiry_date is null, expiry_date, id)
   for update;
```

인기 상품처럼 한 행에 요청이 몰리는 경우 행 잠금 대기가 길어집니다. 이때는 Redis 같은 인메모리 카운터로 1차 차감 후 DB에 비동기 반영하거나, 재고를 여러 버킷 행으로 쪼개는 방식을 검토합니다. 단 인메모리 카운터를 쓰면 DB와의 정합성 대사 배치가 반드시 필요합니다.

## 예약 테이블

예약 수량을 `stock_availability.reserved_qty` 합계로만 두면 어느 주문이 잡고 있는지 알 수 없습니다. 예약 내역을 별도로 남깁니다.

```sql
create table stock_reservations (
  id              bigint primary key,
  order_line_id   bigint not null,
  product_id         bigint      not null,
  warehouse_id    bigint      not null,
  reserved_qty    numeric(18, 3) not null,
  released_qty    numeric(18, 3) not null default 0,  -- 취소/만료로 해제된 수량
  consumed_qty    numeric(18, 3) not null default 0,  -- 출고확정으로 소진된 수량
  reservation_status varchar(20) not null,            -- RESERVED, RELEASED, CONSUMED, EXPIRED
  idempotency_key varchar(100) not null,
  expires_at      timestamp,
  created_at      timestamp not null,
  unique (idempotency_key)
);
create index ix_reservations_expire on stock_reservations (reservation_status, expires_at);
```

정합성 검증 기준은 다음과 같습니다.

```text
stock_availability 의 (reserved_qty + picking_qty)   -- product_id, warehouse_id 별
  = stock_reservations 의 (reserved_qty - released_qty - consumed_qty) 합계
    where reservation_status = 'RESERVED'
```

## API 설계

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/stocks/available?productId=&warehouseId=` | 가용재고 조회 |
| POST | `/stock-reservations` | 예약 생성 (멱등키 필수) |
| POST | `/stock-reservations/{id}/release` | 예약 해제 (취소·만료) |
| POST | `/stock-reservations/{id}/consume` | 출고확정 시 소진 |

```json
{
  "idempotencyKey": "ORD-20261125-0001-L1",
  "orderLineId": 1001,
  "productId": 10001,
  "warehouseId": 1,
  "quantity": 3,
  "expiresAt": "2026-11-25T10:30:00+09:00"
}
```

```json
{
  "reservationId": 55012,
  "status": "RESERVED",
  "reservedQty": 3,
  "availableAfter": 82
}
```

| 에러 코드 | 의미 | 클라이언트 처리 |
| --- | --- | --- |
| `STOCK_INSUFFICIENT` | 가용재고 부족 | 품절 안내, 부분 예약 정책 적용 |
| `DUPLICATE_REQUEST` | 같은 멱등키 재요청 | 기존 예약 결과 그대로 반환 (200) |
| `RESERVATION_EXPIRED` | 만료된 예약 소진 시도 | 재예약 후 출고 |

## 부분 출고와 가용재고

주문 10개 중 8개만 출고확정되면 남은 2개를 어떻게 처리할지 정책이 필요합니다.

| 정책 | 처리 |
| --- | --- |
| 백오더 유지 | 예약재고 2개 유지 |
| 부분 출고 완료 | 예약재고 2개 해제 |
| 품절 취소 | 주문 라인 2개 취소 |

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 가용재고가 음수 | 조건 없는 UPDATE, 실사 감소 조정 | 음수 알림, 예약 우선순위로 백오더 전환 |
| 예약 해제 누락 | 결제 실패 후 콜백 유실 | `expires_at` 기반 만료 배치 |
| 같은 주문 이중 예약 | 네트워크 재시도 | 멱등키 유니크 제약 |
| 외부몰 과판매 | 재고 동기화 지연 | 채널 버퍼 차감 후 노출 |
| 출고확정 시 예약 없음 | 예약 없이 생성된 수기 출고 | 확정 시 가용재고 직접 검증 후 차감 |

## 개발 체크리스트

- [ ] 예약은 조건부 UPDATE 또는 고정 순서 `FOR UPDATE`로 원자 처리
- [ ] 예약 API에 멱등키와 유니크 제약 적용
- [ ] 보류·불량·이동중 상태를 가용재고에서 제외
- [ ] 예약→피킹 전환 시 `reserved_qty`에서 `picking_qty`로 이동해 이중 차감 방지
- [ ] 미확정 예약 만료 배치와 `reserved_qty` 대사 배치 운영
- [ ] 외부몰 노출 재고는 버퍼와 (채널 정책상 설정한 경우) 안전재고를 뺀 값으로 전송

## 관련 문서

- [재고 개요](./overview.md)
- [주문 재고 예약](../order-sales/order-inventory-reservation.md)
- [동시성](../dev-notes/concurrency.md)
- [안전재고](./safety-stock.md)
- [채널별 재고 배분](./channel-allocation.md)
- [멱등성](../integration/idempotency.md)
