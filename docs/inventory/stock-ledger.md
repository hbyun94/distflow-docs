---
title: 재고 수불부
description: 입고, 출고, 이동, 조정, 반품, 취소로 발생하는 재고 변화를 수불부로 추적하는 방법을 설명합니다.
sidebar_label: 재고 수불부
---

# 재고 수불부

재고 수불부(`stock_ledger`)는 재고가 증가하거나 감소한 모든 원인을 시간순으로 기록하는 원장입니다. 로그와 달리 추가만 가능하고 [재고마감](./stock-closing.md)과 감사의 기준이 됩니다. 현재고(`stock_snapshots`)가 결과라면 수불부는 그 과정이며, 현재고는 언제든 수불부 합산으로 다시 만들 수 있어야 합니다.

<div className="warning-box">
  <strong>주의사항</strong>
  <p>이미 생성된 수불을 삭제하거나 수량을 UPDATE하면 장애 분석과 마감 검증이 불가능해집니다. 취소나 보정은 별도 역거래(역분개)로 남깁니다.</p>
</div>

## 왜 수불 이력 테이블이 필요한가

현재고만 있으면 재고가 왜 틀렸는지 알 수 없습니다. 수불부는 언제, 어떤 문서 때문에 바뀌었는지 답합니다.

| 질문 | 수불부가 답하는 방식 |
| --- | --- |
| 재고가 왜 줄었는가 | 출고확정, 조정감소, 폐기 수불 확인 |
| 반품이 재고에 반영됐는가 | 반품입고 수불 확인 |
| 취소가 두 번 반영됐는가 | 원수불과 역수불(`reversal_of_ledger_id`) 연결 확인 |
| 월말 재고가 맞는가 | 기간 수불 합계로 기초/기말 계산 |

## 테이블 구조

컬럼은 [테이블 설계](../dev-notes/table-design.md)의 예시와 동일합니다. 수량은 부호 있는 `qty` 하나로 저장합니다.

```sql
CREATE TABLE stock_ledger (
  id                    BIGINT PRIMARY KEY,
  product_id            BIGINT NOT NULL,
  warehouse_id          BIGINT NOT NULL,
  location_id           BIGINT NULL,          -- 이동중 등 창고 단위 수불은 NULL
  lot_no                VARCHAR(50) NOT NULL DEFAULT '-', -- 로트 미관리 품목은 '-'
  stock_status          VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE', -- AVAILABLE, HOLD, DAMAGED, IN_TRANSIT
  movement_type         VARCHAR(30) NOT NULL, -- 아래 수불 유형 표
  qty                   DECIMAL(18, 3) NOT NULL, -- 기준 단위, 증가 +, 감소 -
  source_type           VARCHAR(30) NOT NULL, -- INBOUND, OUTBOUND, STOCK_MOVE, STOCK_ADJUSTMENT, RETURN, CONFIRM_CANCEL, REPACK, ASSEMBLY
  source_id             BIGINT NOT NULL,      -- 원문서 라인 ID
  reason_code           VARCHAR(30) NULL,     -- LOSS, DAMAGE, CNT_DIFF, SYS_FIX 등
  reversal_of_ledger_id BIGINT NULL,          -- 역분개 대상 원수불 id
  occurred_at           TIMESTAMP NOT NULL,   -- 실물 발생 시각
  posting_date          DATE NOT NULL,        -- 귀속 업무일자 (마감 기준)
  created_at            TIMESTAMP NOT NULL,
  CHECK (qty <> 0)
);

CREATE INDEX ix_ledger_product ON stock_ledger (product_id, warehouse_id, posting_date);
CREATE INDEX ix_ledger_source ON stock_ledger (source_type, source_id);
CREATE INDEX ix_ledger_reversal ON stock_ledger (reversal_of_ledger_id);
-- 중복 수불 방지 (PostgreSQL 식 인덱스)
CREATE UNIQUE INDEX ux_ledger_dedup ON stock_ledger (
  source_type, source_id, movement_type, stock_status,
  COALESCE(location_id, 0), lot_no
);
```

설계 포인트는 다음과 같습니다.

- `source_id`는 문서 헤더가 아니라 **라인 ID**입니다. 한 출고 라인을 두 로케이션에서 피킹하면 위치만 다른 두 행이 생기므로 유니크 키에 위치·로트를 넣습니다. `lot_no`는 `NOT NULL DEFAULT '-'`라 그대로 쓰고, NULL이 올 수 있는 `location_id`만 `COALESCE`로 묶어 NULL끼리 중복이 허용되지 않게 합니다.
- 확정 취소는 취소 문서(`CONFIRM_CANCEL`) 라인을 원문서로 삼아, 같은 입고 라인을 여러 번 부분 취소해도 유니크 키에 걸리지 않게 합니다.
- 기간 판단은 `posting_date` 하나로 하고, 수량은 [단위](../master-data/unit.md)의 기준 단위로 환산해 저장합니다(10BOX, 입수 12 → `qty = 120`).

## 수불 유형과 부호 규칙

문서 전체에서 쓰는 `movement_type` 값입니다. 유형과 `qty` 부호가 맞지 않는 행은 기록 함수에서 거부합니다.

| movement_type | 부호 | 발생 업무 | 비고 |
| --- | :---: | --- | --- |
| `INBOUND_CONFIRM` | + | 입고확정 | 매입 실적 연동 |
| `INBOUND_CANCEL` | − | 입고확정 취소 | 원수불 역분개 |
| `OUTBOUND_CONFIRM` | − | 출고확정 | 작업중 수량(`picking_qty`) 소진과 같은 트랜잭션 |
| `OUTBOUND_CANCEL` | + | 출고확정 취소 | 원 피킹 로케이션 복구가 원칙, 출고 대기장에 있으면 실제 위치로 기록(역분개 규칙 예외) |
| `MOVE_OUT` / `MOVE_IN` | − / + | 창고 내 로케이션 이동, 보충 | 같은 창고 내 쌍 합계 0 |
| `TRANSFER_OUT` / `TRANSFER_IN` | − / + | 창고 간 이동 | 이동중(`IN_TRANSIT`) 경유 |
| `STATUS_MOVE_OUT` / `STATUS_MOVE_IN` | − / + | 재고 상태 변경 (정상 → 보류, 보류 → 불량) | 쌍 합계 0, 상태별 수량만 이동 |
| `ADJUST_INCREASE` | + | 실사·조정 증가 | 사유 코드 필수 |
| `ADJUST_DECREASE` | − | 실사·조정 감소 | `LOSS`, `DAMAGE`, `CNT_DIFF`, `SYS_FIX`, 창고 간 이동 중 파손·분실은 이동중 재고에 `TRANSIT_LOSS` |
| `RETURN_INBOUND` | + | 고객 반품 입고 | 판정 등급별 상태로 기록 |
| `RETURN_TO_VENDOR` | − | 공급사 반품 출고 | ERP 매입 반품 전표 |
| `DISPOSAL` | − | 폐기 | 승인·증빙 필요 |
| `REPACK_OUT` / `REPACK_IN` | − / + | 소분(원재료 상품 출고, 소분 상품 입고) | `source_type = REPACK`, 상품이 달라 쌍 합계가 0이 아님 |
| `ASSEMBLY_OUT` / `ASSEMBLY_IN` | − / + | 세트 조립(구성품 출고, 세트 입고) 또는 해체(세트 출고, 구성품 입고) | `source_type = ASSEMBLY`, 구성비(BOM) 기준 수량 |

조정(ADJUST 계열)은 보고서에서 증감을 따로 집계하기 위해 `ADJUST_INCREASE` / `ADJUST_DECREASE`로 나눕니다. 상태와 위치가 함께 바뀌면(정상 로케이션 → 불량 존) `STATUS_MOVE_*`로 기록하고 양쪽 `location_id`를 남깁니다. 소분·세트 조립은 한 작업 문서에서 출고 행과 입고 행을 같은 트랜잭션으로 남기며, 상품 단위 환산은 [단위](../master-data/unit.md)를 따릅니다. 세부 처리는 [재고 이동](../wms/inventory-move.md)과 [재고 조정](./adjustment.md)을 참고합니다.

## 역분개 규칙

확정된 수불은 수정하지 않고 반대 부호의 수불을 추가합니다.

```text
원수불   #8801  INBOUND_CONFIRM  +120  AVAILABLE  A-03-2-05
부분취소 #9120  INBOUND_CANCEL     -3  reversal_of_ledger_id = 8801
결과     해당 로케이션 현재고 117
```

| 규칙 | 검증 방법 |
| --- | --- |
| 차원(상품·창고·위치·로트·상태)은 원수불과 같다. 단 `OUTBOUND_CANCEL`은 위치만 예외 | 원수불 행에서 복사, 위치가 다르면 `location_id`를 실제 위치로 두고 `reason_code` 기록 |
| 부호는 원수불과 반대 | `sign(qty) = -sign(원수불 qty)` |
| 누적 취소 수량은 원수량을 넘지 않는다 | `abs(sum(역수불 qty)) <= abs(원수불 qty)`, 원수불 행을 `FOR UPDATE`로 잠근 뒤 계산 |
| 마감된 기간으로 소급하지 않는다 | `posting_date`는 현재 열린 기간, 사유에 원문서 번호 기록 |

`OUTBOUND_CANCEL`은 원수불과 같은 차원으로 복구하는 것이 원칙이지만, 실물이 출고 대기장(`OUTBOUND_STAGE`)에 놓여 있으면 위치만 실제 위치로 기록할 수 있습니다. 이 경우 `location_id`를 출고 대기장으로 두고 사유(`reason_code`)를 남기며, 상품·창고·로트·상태는 원수불과 같게 하고 `reversal_of_ledger_id`로 원수불을 연결합니다. 이후 정위치 보관은 `MOVE_OUT` / `MOVE_IN`으로 기록합니다. 검증 조건과 ERP 연동 후 처리는 [확정 취소](../wms/confirmation-cancel.md)를 참고합니다.

## 수불 예시와 계산

| posting_date | 유형 | 상태 | 수량 | 원문서 |
| --- | --- | --- | ---: | --- |
| 11-03 | `INBOUND_CONFIRM` | AVAILABLE | 100 | IN-001 |
| 11-04 | `OUTBOUND_CONFIRM` | AVAILABLE | -10 | OB-001 |
| 11-05 | `RETURN_INBOUND` | AVAILABLE | 2 | RT-001 |
| 11-05 | `RETURN_INBOUND` | DAMAGED | 1 | RT-001 |
| 11-06 | `STATUS_MOVE_OUT` | AVAILABLE | -3 | MV-007 |
| 11-06 | `STATUS_MOVE_IN` | HOLD | 3 | MV-007 |
| 11-07 | `ADJUST_DECREASE` | AVAILABLE | -1 | ADJ-001 |
| 11-08 | `OUTBOUND_CANCEL` | AVAILABLE | 4 | CC-002 |

```text
기초재고(AVAILABLE) 50
+ 입고 100 - 출고 10 + 반품 2 - 상태이동 3 - 조정 1 + 출고취소 4
= 기말 AVAILABLE 142
HOLD 3, DAMAGED 1 → 창고 전체 기말재고 146
상태 이동 쌍(-3, +3)은 창고 전체 합계에서 0
```

## 수불 집계 쿼리

기간 수불표는 전월 마감 기말재고에 기간 수불을 유형별로 더합니다.

```sql
SELECT product_id,
       warehouse_id,
       SUM(CASE WHEN movement_type IN ('INBOUND_CONFIRM','INBOUND_CANCEL') THEN qty ELSE 0 END) AS inbound_qty,
       SUM(CASE WHEN movement_type IN ('OUTBOUND_CONFIRM','OUTBOUND_CANCEL') THEN qty ELSE 0 END) AS outbound_qty,
       SUM(CASE WHEN movement_type IN ('RETURN_INBOUND','RETURN_TO_VENDOR') THEN qty ELSE 0 END) AS return_qty,
       SUM(CASE WHEN movement_type IN ('TRANSFER_OUT','TRANSFER_IN') THEN qty ELSE 0 END) AS transfer_qty,
       SUM(CASE WHEN movement_type IN ('ADJUST_INCREASE','ADJUST_DECREASE','DISPOSAL') THEN qty ELSE 0 END) AS adjust_qty,
       SUM(CASE WHEN movement_type IN ('REPACK_OUT','REPACK_IN','ASSEMBLY_OUT','ASSEMBLY_IN') THEN qty ELSE 0 END) AS conversion_qty,
       SUM(qty) AS net_qty   -- MOVE_*, STATUS_MOVE_* 는 창고 합계에서 상쇄, REPACK_*·ASSEMBLY_* 는 상품별로 남음
  FROM stock_ledger
 WHERE posting_date >= DATE '2026-11-01'
   AND posting_date <  DATE '2026-12-01'
 GROUP BY product_id, warehouse_id;
```

취소 유형을 원거래와 같은 열에 넣어 순입고·순출고를 구합니다. 기말재고는 `기초 + net_qty`이며 마감 스냅샷과 일치해야 합니다.

현재고 대사(수불 합계와 `stock_snapshots` 비교) 쿼리와 일 집계 테이블은 [기초재고와 기말재고](./beginning-ending-stock.md)에 정리되어 있습니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 같은 출고확정이 두 번 수불 | PDA·연동 재시도 | 멱등키 + `ux_ledger_dedup` |
| 수불은 있는데 현재고 미반영 | 수불과 스냅샷을 다른 트랜잭션에서 처리 | 같은 트랜잭션, 일일 대사 |
| 취소가 원수량을 초과 | 동시 부분 취소 | 원수불 행 잠금 후 누적 취소 수량 검증 |
| 마감 후 전월 수불 정정 요청 | 소급 정정 | 당월 `ADJUST_*` 보정, 사유에 원문서 기록 |

## 개발 체크리스트

- [ ] 모든 재고 변경이 단일 수불 기록 함수를 거치는가
- [ ] 수불 INSERT와 `stock_snapshots` 갱신이 같은 트랜잭션인가
- [ ] `movement_type`별 부호 규칙을 기록 시점에 검증하는가
- [ ] 역수불이 `reversal_of_ledger_id`를 갖고 누적 취소 수량을 검증하는가
- [ ] 기간 판단을 `posting_date`로 통일했는가
- [ ] 수불 합계와 현재고를 매일 대사하는가

## 관련 문서

- [재고 개요](./overview.md)
- [가용재고](./available-stock.md)
- [재고 차감 시점](../dev-notes/inventory-deduction-timing.md)
- [반품 프로세스](../delivery-return/return-process.md)
- [확정 취소](../wms/confirmation-cancel.md)
- [테이블 설계](../dev-notes/table-design.md)
