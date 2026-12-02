---
title: 재고실사
description: 장부재고와 실제 재고를 비교하고 조정하는 WMS 실사 흐름
sidebar_label: 재고실사
---

# 재고실사

재고실사는 시스템 장부 수량과 실제 창고 수량을 비교하는 작업입니다. 차이가 확인되면 원인을 조사하고, 승인된 차이만 조정 전표로 재고에 반영합니다. 실사의 목적은 숫자를 맞추는 것이 아니라 **차이가 어디서 왜 생겼는지 찾는 것**이며, 조정은 그 결과를 기록하는 마지막 단계입니다.

| 구분 | 전수실사 | 순환실사 |
| --- | --- | --- |
| 범위 | 창고 전체 또는 존 전체 | 매일 일부 로케이션·상품 |
| 주기 | 반기·연 1회, 결산 기준 | 매일 또는 매주 |
| 작업 중단 | 대상 창고 입출고 중단 | 대상 로케이션만 동결 |
| 목적 | 재무 결산 재고 확정, 감사 대응 | 상시 정확도 유지, 원인 조기 발견 |
| 대상 선정 | 전체 | ABC 등급, 차이 이력, 피킹 부족 발생 로케이션 |

장부재고와 실재고의 개념 차이는 [장부재고와 실재고](../inventory/book-stock-vs-actual-stock.md)를 참고합니다.

## 왜 필요한가

입출고가 모두 정상이어도 파손, 분실, 오스캔, 로케이션 이동 누락으로 차이가 생깁니다. 차이를 방치하면 피킹 시 결품이 나고, 결품은 긴급 조정으로 덮이며, 그 과정에서 원인이 사라집니다. 정기 실사와 순환실사는 재고 신뢰도를 회복하는 절차입니다.

## 업무 흐름

```mermaid
flowchart TD
  A["실사 계획 생성"] --> B["대상 범위 확정"]
  B --> C["재고 동결 및 스냅샷"]
  C --> D["PDA 1차 카운트"]
  D --> E{"차이 허용 범위?"}
  E -->|"범위 내"| H["차이 확정"]
  E -->|"범위 초과"| F["2차 재카운트"]
  F --> G["원인 조사"]
  G --> H
  H --> I["차이 승인"]
  I --> J["조정 전표 생성"]
  J --> K["동결 해제"]
  J --> L["ERP 재고조정 전송"]
```

1. **대상 확정**: 순환실사는 A등급 상품 월 1회, B등급 분기 1회, C등급 반기 1회처럼 등급별 주기로 매일 대상을 뽑습니다. 피킹 중 결품이 난 로케이션은 다음날 대상에 자동 추가합니다.
2. **동결·스냅샷**: 대상 로케이션의 `stock_snapshots.on_hand_qty`를 `stock_count_lines.book_qty`로 복사하고 로케이션을 동결합니다.
3. **카운트**: 작업자는 [실사 스캔](../pda/stock-taking-scan.md)으로 로케이션을 스캔한 뒤 상품을 스캔하거나 수량을 입력합니다. 블라인드 카운트(장부 수량을 보여주지 않음)가 원칙입니다. 장부 수량을 보여주면 작업자가 그 숫자에 맞추는 경향이 생깁니다.
4. **재카운트**: 차이가 허용 범위(예: 수량 2EA 또는 금액 5만 원)를 넘으면 다른 작업자가 2차 카운트를 합니다. 1차와 2차가 다르면 3차까지 진행하거나 관리자가 직접 확인합니다.
5. **원인 조사**: 실사 직전 미완료 이동, 미확정 입고, 반품 미적치, 인접 로케이션 반대 차이를 먼저 확인합니다.
6. **승인·조정**: 승인된 차이만 조정 전표로 반영합니다.

## 재고 동결 범위

실사 중 입출고가 진행되면 기준 시점이 흐려집니다. 동결 범위는 업무 중단 비용과 정확도 사이의 선택입니다.

| 동결 방식 | 막는 작업 | 허용하는 작업 | 적합한 경우 |
| --- | --- | --- | --- |
| 창고 전체 동결 | 모든 입출고, 이동 | 없음 | 연말 전수실사 |
| 존 동결 | 해당 존 적치·피킹·이동 | 다른 존 작업 | 존 단위 전수실사 |
| 로케이션 동결 | 해당 로케이션 적치·피킹·이동 | 같은 상품의 다른 로케이션 피킹 | 순환실사 |
| 무동결 + 이동분 보정 | 없음 | 모든 작업 | 24시간 센터, 단 보정 로직 필수 |

무동결 방식은 스냅샷 이후 해당 로케이션에 발생한 원장을 더해 비교 기준을 보정합니다.

```text
스냅샷 10:00 장부 50
10:05 피킹 확정 -2 (stock_ledger)
10:20 카운트 결과 48

비교 기준 = 스냅샷 50 + 스냅샷~카운트 사이 원장 합계(-2) = 48
차이 = 48 - 48 = 0 → 조정 불필요
(보정 없이 비교했다면 -2 차이로 잘못 조정됨)
```

다만 피킹은 했지만 아직 확정하지 않은 수량(작업중 재고)은 원장에 없으므로, 로케이션 동결 시 **진행 중인 피킹·이동 태스크가 없는지** 먼저 확인하고, 있으면 완료되거나 취소된 뒤 동결합니다.

## 상태 설계

```mermaid
stateDiagram-v2
  [*] --> PLANNED
  PLANNED --> FROZEN: 동결 및 스냅샷
  FROZEN --> COUNTING: 카운트 시작
  COUNTING --> RECOUNTING: 범위 초과 차이
  RECOUNTING --> COUNTED
  COUNTING --> COUNTED: 카운트 완료
  COUNTED --> APPROVED: 차이 승인
  APPROVED --> ADJUSTED: 조정 전표 확정
  PLANNED --> CANCELED
  FROZEN --> CANCELED: 동결 해제 후 취소
```

## 차이 승인과 조정 전표

```text
실사 CNT-2611-018 (B존 순환실사)

로케이션    상품   장부  1차  2차  확정차이  단가    차이금액
B-02-1-01  A      30   28   28    -2    1,500   -3,000
B-02-1-02  A       0    2    2    +2    1,500   +3,000
B-05-2-03  C      12   12    -     0    4,000        0
B-07-3-01  D      40   35   35    -5    8,000  -40,000

해석: A는 01→02 이동 누락 의심 → 조정이 아니라 이동 보정(MOVE_OUT/MOVE_IN)
      D -5 → 수량 허용 범위(2EA) 초과로 2차 카운트, 35로 일치해 차이 확정
             차이 금액 40,000원은 5만 원 미만 → 실사 관리자 승인 후 ADJUST_DECREASE -5
```

| 승인 기준 | 승인자 |
| --- | --- |
| 차이 금액 5만 원 미만 | 실사 관리자 |
| 5만 원 이상 50만 원 미만 | 센터장 |
| 50만 원 이상 또는 고가품 | 센터장 + 재무 담당 |

같은 상품의 로케이션 간 플러스·마이너스 차이는 창고 총재고에 영향이 없으므로 조정(`ADJUST_*`)이 아니라 이동(`MOVE_*`)으로 처리하는 것이 원칙입니다. 그래야 ERP 재고조정 금액에 허수가 쌓이지 않습니다. 조정 절차와 권한은 [재고 조정](../inventory/adjustment.md)을 따릅니다.

## DB 설계

```sql
CREATE TABLE stock_counts (
  id             BIGINT PRIMARY KEY,
  count_no       VARCHAR(30) NOT NULL UNIQUE,
  warehouse_id   BIGINT      NOT NULL,
  count_type     VARCHAR(20) NOT NULL,   -- FULL, CYCLE
  freeze_scope   VARCHAR(20) NOT NULL,   -- WAREHOUSE, ZONE, LOCATION, NONE
  count_status   VARCHAR(20) NOT NULL,
  snapshot_at    TIMESTAMP   NULL,
  approved_by    BIGINT      NULL,
  approved_at    TIMESTAMP   NULL
);

CREATE TABLE stock_count_lines (
  id             BIGINT PRIMARY KEY,
  stock_count_id BIGINT NOT NULL,
  location_id    BIGINT NOT NULL,
  product_id     BIGINT NOT NULL,
  lot_no         VARCHAR(40) NOT NULL DEFAULT '-',
  book_qty       DECIMAL(18,3) NOT NULL,          -- 스냅샷 장부 수량
  count1_qty     DECIMAL(18,3) NULL,
  count2_qty     DECIMAL(18,3) NULL,
  final_qty      DECIMAL(18,3) NULL,
  variance_qty   DECIMAL(18,3) NULL,              -- final - (book + 스냅샷 이후 원장)
  variance_reason VARCHAR(30) NULL,               -- MOVE_MISSING, DAMAGE, LOSS, SCAN_ERROR
  UNIQUE (stock_count_id, location_id, product_id, lot_no)
);

CREATE TABLE stock_adjustments (                  -- 조정 전표
  id             BIGINT PRIMARY KEY,
  adjustment_no  VARCHAR(30) NOT NULL UNIQUE,
  source_type    VARCHAR(30) NOT NULL,            -- STOCK_COUNT, DAMAGE, MANUAL
  source_id      BIGINT      NOT NULL,
  warehouse_id   BIGINT      NOT NULL,
  adjust_date    DATE        NOT NULL,            -- 회계 귀속일
  total_amount   DECIMAL(18,0) NOT NULL,
  erp_sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
);
```

실사에 없던 상품이 로케이션에서 발견되면 `book_qty = 0`인 라인을 추가합니다. 조정 전표 라인은 `stock_ledger`에 `ADJUST_INCREASE` / `ADJUST_DECREASE`로 기록하고 `source_type = 'STOCK_ADJUSTMENT'`로 연결합니다.

## API 설계

| API | 역할 |
| --- | --- |
| `POST /api/stock-counts` | 실사 계획 생성 (대상 범위) |
| `POST /api/stock-counts/{id}/freeze` | 동결 및 스냅샷, 진행중 태스크 존재 시 `CNT_ACTIVE_TASK_EXISTS` |
| `POST /api/stock-counts/{id}/scans` | PDA 카운트 반영 (`countRound` 1, 2) |
| `POST /api/stock-counts/{id}/approve` | 차이 승인, 승인 한도 검증 |
| `POST /api/stock-counts/{id}/adjust` | 조정 전표 생성, 동결 해제 |

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 실사 중 출고 발생 | 동결 범위 누락 | 스냅샷 이후 원장으로 비교 기준 보정 |
| PDA 오프라인 카운트 중복 전송 | 재전송 | 스캔 ID 멱등 처리, 수량 입력은 덮어쓰기 방식 |
| 동결 장기화로 출고 지연 | 재카운트 지연 | 동결 최대 시간 설정, 초과 시 해당 로케이션만 해제 후 재계획 |
| 마감된 월에 조정 필요 | 월말 실사 결과가 익월 승인 | 조정 귀속일을 당월로 하고 [재고마감](../inventory/stock-closing.md) 이후 보정 전표로 처리 |
| 조정 후 ERP 전송 실패 | ERP 장애 | 조정 유지, `erp_sync_status` 재처리 |
| 반복 차이 로케이션 | 구조적 원인 | 차이 사유 통계로 동선·라벨·입수 마스터 점검 |

## 개발 체크리스트

- [ ] 실사 유형별 동결 범위가 정의되고 적치·피킹·이동 API가 동결을 검증한다.
- [ ] 스냅샷 시각과 장부 수량을 저장하고, 무동결이면 이후 원장으로 보정한다.
- [ ] 블라인드 카운트와 2차 재카운트를 지원한다.
- [ ] 로케이션 간 상쇄 차이는 이동으로, 총량 차이만 조정으로 처리한다.
- [ ] 금액 기준 승인 한도가 있다.
- [ ] 조정 전표는 회계 귀속일을 가지고 ERP로 전송된다.

## 관련 문서 링크

- [실사 스캔](../pda/stock-taking-scan.md)
- [장부재고와 실재고](../inventory/book-stock-vs-actual-stock.md)
- [재고 조정](../inventory/adjustment.md)
- [로케이션](./location.md)
- [재고마감](../inventory/stock-closing.md)
- [재고 이동](./inventory-move.md)
