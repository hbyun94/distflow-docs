---
title: 재고 이동
description: 창고 내 로케이션 간 재고 이동의 의미와 기록 방식
sidebar_label: 재고 이동
---

# 재고 이동

재고 이동은 재고의 **위치나 상태를 바꾸는 작업**입니다. 같은 창고 안의 로케이션 간 이동은 창고 총재고를 바꾸지 않지만, 로케이션별 재고와 출고 가능성(어느 셀에서 피킹할 수 있는가)을 바꿉니다. 창고 간 이동은 출발 창고 재고가 줄고 도착 창고 재고가 늘어나며, 그 사이에 **이동중 재고**가 존재합니다.

| 유형 | 창고 총재고 | 원장 기록 | 대표 사례 |
| --- | --- | --- | --- |
| 로케이션 간 이동 | 변화 없음 | `MOVE_OUT` / `MOVE_IN` 쌍 | 적치 정정, 레이아웃 변경, 불량 존 이동 |
| 보충 이동 | 변화 없음 | `MOVE_OUT` / `MOVE_IN` 쌍 | 보관 랙 → 피킹 셀 |
| 상태 변경 이동 | 변화 없음 (상태별 수량 변화) | `STATUS_MOVE_OUT` / `STATUS_MOVE_IN` | 정상 → 보류, 보류 → 불량 |
| 창고 간 이동 | 출발 감소, 도착 증가 | `TRANSFER_OUT` / `TRANSFER_IN` | 센터 → 매장, 센터 간 재고 재배치 |

## 왜 필요한가

피킹 효율을 높이거나 파손, 보류, 반품 재고를 분리하려면 재고 이동이 필요합니다. 이동 이력이 없으면 재고가 어디서 사라졌는지 추적할 수 없고, 실사에서 A칸 -5, B칸 +5 같은 차이가 반복됩니다. 이 차이를 조정으로 덮으면 로케이션 정확도가 계속 떨어집니다.

## 로케이션 간 이동

```mermaid
sequenceDiagram
  participant M as 관리자
  participant WMS
  participant PDA
  M->>WMS: 이동 지시 생성
  WMS->>WMS: 출발 재고 예약
  PDA->>WMS: 출발 로케이션·상품 스캔
  WMS->>WMS: MOVE_OUT, 작업자 캐리어로 이동
  PDA->>WMS: 도착 로케이션 스캔
  WMS->>WMS: MOVE_IN, 이동 완료
```

이동을 한 번에 처리할지 두 단계로 나눌지가 핵심 정책입니다.

| 방식 | 처리 | 장점 | 주의점 |
| --- | --- | --- | --- |
| 즉시 이동 | 도착 스캔 시 `MOVE_OUT`과 `MOVE_IN`을 한 트랜잭션에 생성 | 단순, 이동중 재고 없음 | 출발 후 도착 전 재고가 출발 칸에 남아 보임 |
| 2단계 이동 | 출발 스캔 시 작업자 캐리어 로케이션(`CART-07`)으로 `MOVE_OUT/IN`, 도착 스캔 시 다시 이동 | 실물 위치와 정확히 일치 | 캐리어 로케이션 재고를 관리해야 함 |

PDA 앱이 출발 스캔 후 종료되면 2단계 방식에서는 재고가 캐리어 로케이션에 남습니다. 이를 "사라진 재고"가 아니라 "작업중 재고"로 보여주고, 일정 시간(예: 4시간) 이상 남아 있으면 관리자 알림을 보냅니다. PDA 재전송 처리는 [PDA 오프라인 우선](../pda/offline-first.md)과 [동기화 큐](../pda/sync-queue.md)를 따릅니다.

## 보충 이동

피킹 셀(`PICK`)은 작고, 보관 랙(`RESERVE`)은 큽니다. 피킹 셀이 비기 전에 보관 랙에서 채우는 작업이 보충입니다.

```text
피킹 셀 A-03-1-05 상품 A: min 48, max 240
현재고 60, 오늘 웨이브 할당 36 → 할당 후 예상 잔량 24

24 < min 48 → 보충 필요
보충 수량 = max - 예상 잔량 = 240 - 24 = 216
박스 입수 24 → 216 / 24 = 9박스 (박스 단위로 내림)
보관 랙 C-11-4-02 (로트 L2611, 유통기한 빠른 순)에서 9박스 = 216EA 보충
```

| 보충 유형 | 발생 시점 | 우선순위 |
| --- | --- | --- |
| 계획 보충 | 웨이브 할당 직후, 예상 잔량 `< min` | 피킹 시작 전 완료 |
| 긴급 보충 | 피킹 중 셀 재고 부족 | 최우선, 피킹 작업 대기 |
| 야간 보충 | 다음날 예상 출고량 기준 | 작업 한가한 시간대 |

긴급 보충이 자주 발생한다면 `min_qty`가 너무 낮거나 할당 로직이 보관 랙 재고까지 피킹 가능 재고로 보고 있는지 확인해야 합니다.

## 창고 간 이동과 이동중 재고

창고 간 이동은 출발 창고 출고와 도착 창고 입고가 **다른 날, 다른 사람**에 의해 처리되므로 사이에 이동중(`IN_TRANSIT`) 재고를 둡니다.

```mermaid
stateDiagram-v2
  [*] --> REQUESTED
  REQUESTED --> PICKING: 출발 창고 피킹
  PICKING --> SHIPPED: 출발 창고 출고확정
  SHIPPED --> RECEIVED: 도착 창고 입고확정
  SHIPPED --> PARTIAL_RECEIVED: 일부 입고
  PARTIAL_RECEIVED --> RECEIVED: 차이 승인
  REQUESTED --> CANCELED: 출고 전 취소
```

| 시점 | 출발 창고 | 이동중 (`IN_TRANSIT`) | 도착 창고 | 총재고 | 원장 |
| --- | ---: | ---: | ---: | ---: | --- |
| 이동 요청 | 100 | 0 | 0 | 100 | 없음 (출발 재고 할당 50) |
| 출발 출고확정 | 50 | 50 | 0 | 100 | `TRANSFER_OUT -50`, 이동중 `+50` |
| 도착 입고 48 + 파손 2 | 50 | 0 | 48 | 98 | 이동중 `-48`(도착으로 전환), `TRANSFER_IN +48`, 이동중 `ADJUST_DECREASE -2`(`TRANSIT_LOSS`) |

```text
도착 시 이동중 감소 = 도착 전환 48 + 운송 파손 2 = 50 → 이동중 잔량 0
총재고 검산
  출발 전   100 + 0 + 0  = 100
  출고확정  50 + 50 + 0  = 100   (창고 간 이동은 총재고 불변)
  도착 후   50 + 0 + 48  = 98    = 100 - 운송 파손 2
```

이동중 재고는 어느 창고 소속으로 볼지 정해야 합니다. 회계상 소유권이 바뀌지 않는 동일 법인 이동이면 ERP는 **이동중 창고**라는 별도 가상 창고로 관리하는 경우가 많습니다. 운송 중 파손·분실 2EA는 도착 창고 조정이 아니라 이동중 재고에서 이동 문서 라인(`source_type = 'STOCK_MOVE'`)을 근거로 `ADJUST_DECREASE`(`TRANSIT_LOSS`)로 감소시키고, 운송 책임(택배사 또는 내부 차량)에 따라 클레임 대상을 나눕니다. 이동중 감소를 도착 전환분과 파손분으로 나눠 기록해야 이동중 잔량이 0으로 떨어지고 같은 2EA가 두 번 차감되지 않습니다. 도착 창고 입고는 [입고 프로세스](./inbound.md)의 `TRANSFER` 유형을 재사용합니다.

## DB 설계

```sql
CREATE TABLE stock_moves (
  id              BIGINT PRIMARY KEY,
  move_no         VARCHAR(30) NOT NULL UNIQUE,
  move_type       VARCHAR(20) NOT NULL,   -- RELOCATE, REPLENISH, STATUS_CHANGE, TRANSFER
  from_warehouse_id BIGINT NOT NULL,
  to_warehouse_id BIGINT NOT NULL,        -- 창고 내 이동이면 from과 동일
  move_status     VARCHAR(20) NOT NULL,   -- REQUESTED, IN_PROGRESS, SHIPPED, COMPLETED, CANCELED
  reason_code     VARCHAR(30) NULL,
  requested_by    BIGINT NOT NULL,
  completed_at    TIMESTAMP NULL
);

CREATE TABLE stock_move_lines (
  id               BIGINT PRIMARY KEY,
  stock_move_id    BIGINT NOT NULL,
  product_id       BIGINT NOT NULL,
  lot_no           VARCHAR(40) NOT NULL DEFAULT '-',
  from_location_id BIGINT NOT NULL,
  to_location_id   BIGINT NULL,            -- 창고 간 이동은 도착 시 결정
  from_stock_status VARCHAR(20) NOT NULL,
  to_stock_status  VARCHAR(20) NOT NULL,
  requested_qty    DECIMAL(18,3) NOT NULL,
  moved_out_qty    DECIMAL(18,3) NOT NULL DEFAULT 0,
  moved_in_qty     DECIMAL(18,3) NOT NULL DEFAULT 0,
  CHECK (moved_in_qty <= moved_out_qty)
);
CREATE INDEX ix_move_lines_from_loc ON stock_move_lines (from_location_id, product_id);
```

`stock_ledger`의 `source_type = 'STOCK_MOVE'`, `source_id = stock_move_lines.id`로 연결하면 `MOVE_OUT`과 `MOVE_IN` 쌍을 라인 단위로 대사할 수 있습니다. 같은 창고 이동은 쌍의 합이 항상 0이어야 합니다.

## API 설계

| API | 역할 |
| --- | --- |
| `POST /api/stock-moves` | 이동 지시 생성 (출발 재고 할당) |
| `POST /api/stock-moves/{id}/lines/{lineId}/pick` | 출발 스캔 |
| `POST /api/stock-moves/{id}/lines/{lineId}/drop` | 도착 스캔 |
| `POST /api/replenishments/generate` | 웨이브 기준 보충 지시 일괄 생성 |
| `POST /api/transfers/{id}/ship` | 창고 간 이동 출고확정 |
| `POST /api/transfers/{id}/receive` | 도착 창고 입고확정 |

```json
{
  "idempotencyKey": "MV-20261125-0031-L1-DROP",
  "toLocationCode": "A-03-1-05",
  "qty": 216,
  "scannedAt": "2026-11-25T09:12:44+09:00"
}
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 출발 로케이션 재고 부족 | 이동 누락, 동시 피킹 | 출발 재고를 이동 지시 시 할당, 부족 시 부분 이동 후 순환실사 |
| 도착 스캔이 다른 로케이션 | 작업자 판단 | 허용 정책이면 실제 로케이션 기록 후 사유, 아니면 거부 |
| 캐리어에 재고 장기 체류 | PDA 종료, 작업 중단 | 작업중 재고 모니터링, 관리자가 원위치 또는 강제 완료 |
| 이동 중 실사 시작 | 동결 범위 누락 | 이동 대상 로케이션 동결 시 진행중 이동 완료 또는 취소 후 실사 |
| 창고 간 이동 미도착 | 운송 분실 | 일정 기간 경과 시 이동중 재고를 분실 조정, 책임 주체에 청구 |
| 도착 창고 입고 수량 초과 | 출발 창고 과출고 | 출발 창고 실사 대상 등록, 초과분은 출발 창고 조정과 연결 |

## 개발 체크리스트

- [ ] 모든 이동은 `MOVE_OUT`/`MOVE_IN` 또는 `TRANSFER_OUT`/`TRANSFER_IN` 쌍으로 원장에 남는다.
- [ ] 2단계 이동 시 캐리어 로케이션 재고를 조회·모니터링할 수 있다.
- [ ] 보충 수량은 박스 입수 단위로 맞추고 FEFO 순서로 원천 로케이션을 고른다.
- [ ] 이동중 재고를 별도 로케이션 또는 가상 창고로 관리한다.
- [ ] 창고 간 이동 차이(파손·분실)는 이동 문서 기준으로 처리한다.
- [ ] 출발·도착 스캔 API 모두 멱등키를 받는다.

## 관련 문서 링크

- [로케이션](./location.md)
- [PDA 오프라인 우선](../pda/offline-first.md)
- [동시성](../dev-notes/concurrency.md)
- [재고 수불부](../inventory/stock-ledger.md)
- [가용재고](../inventory/available-stock.md)
- [동기화 큐](../pda/sync-queue.md)
