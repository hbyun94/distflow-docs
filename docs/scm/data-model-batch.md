---
title: SCM 데이터 모델과 계획 배치 설계
description: 예측·계획 버전, 계획 오더, 재고 스냅샷, 공급사 리드타임 마스터의 데이터 모델과 야간 계획 배치 파이프라인, 재실행·멱등성, 대량 처리 성능, ERP·WMS 실행 인터페이스
sidebar_label: 데이터 모델과 계획 배치
---

# SCM 데이터 모델과 계획 배치 설계

SCM 계획 데이터는 운영 데이터와 성격이 다릅니다. 주문·출고는 "한 건의 현재 상태"가 중요하지만, 계획은 **같은 상품·창고·기간에 대해 여러 버전이 공존**하고, 어제 계획과 오늘 계획을 비교하며, 확정된 일부만 실행 시스템으로 넘어갑니다. 그래서 모든 계획 테이블은 버전 키를 가지고, 배치는 버전 단위로 만들고 버리는 구조로 설계합니다.

| 구분 | 운영 데이터(ERP/WMS/OMS) | 계획 데이터(SCM) |
| --- | --- | --- |
| 기준 | 현재 상태 + 이력 | 버전별 스냅샷 |
| 변경 방식 | 상태 전이, 원장 추가 | 새 버전 생성, 이전 버전 보관 |
| 규모 | 거래 건수 비례 | SKU × 창고 × 기간 × 버전 |
| 정합성 | 트랜잭션 단위 | 기준 시각(as-of) 단위 |
| 예 | `purchase_orders`, `stock_ledger` | `forecast_lines`, `planned_orders` |

## ERD

```mermaid
erDiagram
  PLAN_RUNS ||--o{ PLAN_RUN_STEPS : has
  PLAN_RUNS ||--o{ PLAN_STOCK_SNAPSHOTS : captures
  PLAN_RUNS ||--o| FORECAST_VERSIONS : produces
  PLAN_RUNS ||--o| PLAN_VERSIONS : produces
  FORECAST_VERSIONS ||--o{ FORECAST_LINES : has
  FORECAST_VERSIONS ||--o{ PLAN_VERSIONS : feeds
  PLAN_VERSIONS ||--o{ NET_REQUIREMENTS : has
  PLAN_VERSIONS ||--o{ PLANNED_ORDERS : has
  PLANNED_ORDERS ||--o| PURCHASE_ORDERS : released_as
  PLANNED_ORDERS ||--o| TRANSFER_ORDERS : released_as
  PRODUCTS ||--o{ FORECAST_LINES : forecasted
  PRODUCTS ||--o{ PLANNED_ORDERS : planned
  PARTNERS ||--o{ SUPPLIER_LEAD_TIMES : supplies
  PRODUCTS ||--o{ SUPPLIER_LEAD_TIMES : sourced
  WAREHOUSES ||--o{ PLAN_STOCK_SNAPSHOTS : stocked
```

- `plan_stock_snapshots`는 운영의 현재고 테이블(`stock_snapshots`)을 배치 시작 시각에 복사한 것입니다. 계획 중에 운영 재고가 바뀌어도 계산 기준이 흔들리지 않게 하려는 목적입니다.
- `planned_orders`는 승인 후 구매 발주(`purchase_orders`) 또는 창고 간 이동(`transfer_orders`)으로 릴리스됩니다. 둘 중 하나와만 연결됩니다.
- 공급사 리드타임은 [거래처 마스터](../master-data/partner-master.md)와 상품 마스터의 교차 테이블로, 공급사·상품·입고 창고 조합마다 다릅니다.

## 주요 DDL

```sql
CREATE TABLE plan_runs (
  id              BIGINT PRIMARY KEY,
  plan_date       DATE NOT NULL,                 -- 계획 기준일
  scope_code      VARCHAR(30) NOT NULL,          -- ALL / WH:ICN1 / CAT:FOOD
  run_seq         INT NOT NULL,                  -- 같은 날 재실행 차수
  as_of_at        TIMESTAMP NOT NULL,            -- 스냅샷 기준 시각
  run_status      VARCHAR(20) NOT NULL,          -- RUNNING / SUCCEEDED / FAILED / PUBLISHED / DISCARDED
  started_at      TIMESTAMP NOT NULL,
  finished_at     TIMESTAMP NULL,
  UNIQUE (plan_date, scope_code, run_seq)
);

CREATE TABLE plan_run_steps (
  plan_run_id     BIGINT NOT NULL,
  step_code       VARCHAR(30) NOT NULL,          -- SNAPSHOT / FORECAST / NET_REQ / PLANNED_ORDER / PUBLISH
  step_status     VARCHAR(20) NOT NULL,          -- PENDING / RUNNING / DONE / FAILED
  row_count       BIGINT NULL,
  error_message   VARCHAR(1000) NULL,
  started_at      TIMESTAMP NULL,
  finished_at     TIMESTAMP NULL,
  PRIMARY KEY (plan_run_id, step_code)
);

CREATE TABLE plan_stock_snapshots (
  plan_run_id     BIGINT NOT NULL,
  product_id      BIGINT NOT NULL,
  warehouse_id    BIGINT NOT NULL,
  on_hand_qty     DECIMAL(18,3) NOT NULL,        -- 현재고
  available_qty   DECIMAL(18,3) NOT NULL,        -- 가용재고(보류·예약 제외)
  open_po_qty     DECIMAL(18,3) NOT NULL,        -- 확약된 미입고 발주
  in_transit_qty  DECIMAL(18,3) NOT NULL,        -- 창고 간 이동 중
  PRIMARY KEY (plan_run_id, product_id, warehouse_id)
);

CREATE TABLE forecast_versions (
  id              BIGINT PRIMARY KEY,
  plan_run_id     BIGINT NOT NULL,
  model_code      VARCHAR(30) NOT NULL,
  bucket_type     VARCHAR(10) NOT NULL,          -- DAY / WEEK
  horizon_start   DATE NOT NULL,
  horizon_end     DATE NOT NULL,
  is_active       BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE forecast_lines (
  forecast_version_id BIGINT NOT NULL,
  product_id      BIGINT NOT NULL,
  warehouse_id    BIGINT NOT NULL,
  bucket_start    DATE NOT NULL,
  forecast_qty    DECIMAL(18,3) NOT NULL,        -- 통계 예측
  override_qty    DECIMAL(18,3) NULL,            -- 수요 담당 보정
  PRIMARY KEY (forecast_version_id, product_id, warehouse_id, bucket_start)
);                                               -- forecast_version_id 기준 파티션

CREATE TABLE supplier_lead_times (
  supplier_id     BIGINT NOT NULL,
  product_id      BIGINT NOT NULL,
  warehouse_id    BIGINT NOT NULL,
  lead_time_days  DECIMAL(6,2) NOT NULL,         -- 계획 리드타임(전송~가용)
  lead_time_std_days DECIMAL(6,2) NOT NULL,
  moq_qty         DECIMAL(18,3) NOT NULL,        -- 낱개 기준 최소 주문
  order_multiple_qty DECIMAL(18,3) NOT NULL,     -- 입수량 배수
  is_primary      BOOLEAN NOT NULL,
  valid_from      DATE NOT NULL,
  valid_to        DATE NULL,
  PRIMARY KEY (supplier_id, product_id, warehouse_id, valid_from)
);

CREATE TABLE planned_orders (
  id              BIGINT PRIMARY KEY,
  plan_version_id BIGINT NOT NULL,
  order_type      VARCHAR(20) NOT NULL,          -- PURCHASE / TRANSFER
  product_id      BIGINT NOT NULL,
  to_warehouse_id BIGINT NOT NULL,
  supplier_id     BIGINT NULL,                   -- PURCHASE일 때
  from_warehouse_id BIGINT NULL,                 -- TRANSFER일 때
  net_req_qty     DECIMAL(18,3) NOT NULL,        -- 순소요(올림 전)
  planned_qty     DECIMAL(18,3) NOT NULL,        -- MOQ·배수 적용 후
  approved_qty    DECIMAL(18,3) NULL,            -- 담당자 수정 후
  release_date    DATE NOT NULL,                 -- 발주해야 할 날
  need_date       DATE NOT NULL,                 -- 가용이 필요한 날
  po_status       VARCHAR(20) NOT NULL,          -- PROPOSED / APPROVED / RELEASED / REJECTED
  released_doc_no VARCHAR(50) NULL,              -- ERP 발주번호 또는 이동지시번호
  approved_by     VARCHAR(50) NULL,
  approved_at     TIMESTAMP NULL,
  UNIQUE (plan_version_id, order_type, product_id, to_warehouse_id, need_date)
);
CREATE INDEX idx_planned_orders_status ON planned_orders (po_status, release_date);
```

`plan_versions`와 `net_requirements`는 `forecast_versions`, `forecast_lines`와 같은 패턴(버전 헤더 + 버전 키를 선두로 둔 라인)이라 생략했습니다.

## 야간 계획 배치 파이프라인

```mermaid
flowchart TD
  S["01:00 재고 스냅샷<br/>as-of 고정"] --> F["01:30 수요예측<br/>forecast_versions"]
  F --> N["02:30 순소요 계산<br/>net_requirements"]
  N --> P["03:30 계획오더 생성<br/>MOQ·배수·공급사 선택"]
  P --> V["05:00 검증·게시<br/>활성 버전 전환"]
  V --> A["09:00~11:00 담당자 승인"]
  A --> R["11:00 릴리스<br/>ERP 발주 / WMS 이동"]
```

| 단계 | 입력 | 출력 | 실패 시 |
| --- | --- | --- | --- |
| 스냅샷 | 운영 재고, 미입고 발주, 이동 중 | `plan_stock_snapshots` | 전일 게시 계획 유지, 알림 |
| 예측 | 판매 실적, 판촉 일정 | `forecast_lines` | 전일 예측 버전 재사용 가능(플래그) |
| 순소요 | 예측, 스냅샷, 안전재고 | `net_requirements` | 해당 run 실패, 재실행 |
| 계획오더 | 순소요, 리드타임 마스터 | `planned_orders` | 해당 run 실패, 재실행 |
| 게시 | 검증 규칙 | 활성 버전 포인터 | 게시 안 함, 전일 계획 유지 |

순소요 계산 예시(상품 A, 창고 ICN1)는 다음과 같습니다.

```text
총소요      = 리드타임 5일 + 발주주기 7일 동안 예측 = 12 × 100 = 1,200
안전재고    = 287 (리드타임과 서비스 레벨 문서 예시)
가용재고    = 300,  확약 미입고 = 400
순소요      = 1,200 + 287 - 300 - 400 = 787
배수 적용   = 입수 12개 → ceil(787 / 12) = 66 BOX = 792개 (MOQ 120개 충족)
```

안전재고 산식은 [리드타임과 서비스 레벨](./lead-time-service-level.md), 순소요 로직은 [공급계획과 MRP](./supply-planning.md), 다중 창고 보충은 [DRP와 다중 창고 재고 배치](./distribution-planning.md)를 참고합니다.

## 재실행과 멱등성

- **버전 단위 원자성**: 각 run은 자기 `plan_run_id`/버전 키로만 씁니다. 중간 실패한 run은 `FAILED`로 두고, 재실행은 `run_seq`를 올린 새 run으로 처음부터 돌립니다. 같은 버전에 덮어쓰는 방식은 부분 적재 데이터가 섞일 위험이 있습니다.
- **단계 재개**: 장시간 단계만 재실행해야 할 때는 해당 단계 출력 파티션을 통째로 비운 뒤 다시 적재합니다(delete-insert). 행 단위 upsert보다 결과가 결정적입니다.
- **게시는 포인터 전환**: 검증을 통과한 버전만 `is_active = TRUE`로 바꾸고 이전 버전은 같은 트랜잭션에서 `FALSE`로 내립니다. 화면과 릴리스는 항상 활성 버전만 읽습니다.
- **as-of 고정**: 재실행 시에도 원래 run의 `as_of_at`을 쓸지, 새로 스냅샷을 뜰지 명시적으로 선택하게 합니다. 오전 승인 이후 재실행은 이미 릴리스된 발주를 미입고로 반영해야 하므로 새 스냅샷이 원칙입니다.
- **릴리스 멱등성**: `planned_orders.id`를 인터페이스 멱등키로 사용하고, `RELEASED` 상태인 계획오더는 재릴리스하지 않습니다. 새 버전 계획은 직전 릴리스 발주를 미입고로 인식하므로 이중 발주가 되지 않습니다. 일반 원칙은 [배치](../dev-notes/batch.md), [멱등성](../integration/idempotency.md)과 같습니다.
- **동시 실행 차단**: 같은 `scope_code`의 run은 한 번에 하나만 실행되도록 run 테이블 유니크 키와 잠금 행을 둡니다.

## 대량 데이터 처리 성능

```text
50,000 SKU × 30 창고 × 26주 = 3,900만 예측 행 / 버전
보관 14개 버전이면 약 5.5억 행
```

| 기법 | 내용 |
| --- | --- |
| 버전 파티션 | `forecast_lines`, `net_requirements`를 버전 키로 파티션, 보관 기한 지난 버전은 파티션 drop |
| 집합 연산 | SKU 루프 대신 `INSERT ... SELECT` 한 문장으로 순소요 계산, 애플리케이션은 분할 범위만 지정 |
| 병렬 분할 | 창고 또는 `product_id` 해시 버킷 단위로 워커 분할, 버킷별 step 상태 기록 |
| 벌크 적재 | ORM 단건 insert 대신 COPY/배치 insert, 적재 후 인덱스 생성·통계 갱신 |
| 희소 저장 | 예측 0이고 재고·미입고도 0인 조합은 행을 만들지 않음 |
| 조회 분리 | 승인 화면은 계획오더 요약 테이블만 조회, 라인 상세는 요청 시 로딩 |

자세한 쿼리 튜닝 원칙은 [성능](../dev-notes/performance.md)을 참고합니다.

## 실행 시스템 인터페이스

승인된 계획오더는 직접 ERP·WMS 테이블에 쓰지 않고 [인터페이스 테이블](../integration/interface-table.md)을 거칩니다.

```sql
CREATE TABLE if_scm_erp_purchase (
  interface_id      BIGINT PRIMARY KEY,
  planned_order_id  BIGINT NOT NULL,            -- 멱등키
  supplier_id       BIGINT NOT NULL,
  product_id        BIGINT NOT NULL,
  warehouse_id      BIGINT NOT NULL,
  order_qty         DECIMAL(18,3) NOT NULL,     -- 낱개 기준
  order_uom_qty     DECIMAL(18,3) NOT NULL,     -- 발주 단위(BOX) 기준
  need_date         DATE NOT NULL,
  status            VARCHAR(30) NOT NULL,       -- READY / PROCESSING / SUCCESS / FAILED / RETRY_WAITING
  erp_po_no         VARCHAR(50) NULL,           -- ERP가 채번 후 회신
  retry_count       INT NOT NULL DEFAULT 0,
  error_message     VARCHAR(1000) NULL,
  created_at        TIMESTAMP NOT NULL,
  processed_at      TIMESTAMP NULL,
  UNIQUE (planned_order_id)
);
```

- 구매 계획오더는 ERP 발주 후보로 넘어가고, ERP에서 [발주 프로세스](../ordering/ordering-process.md)의 승인·전송을 거칩니다. ERP 채번 결과(`erp_po_no`)를 받으면 `planned_orders.released_doc_no`를 갱신합니다.
- 이동 계획오더는 WMS 이동지시(`if_scm_wms_transfer`, 같은 구조)로 넘어가 [재고 이동](../wms/inventory-move.md)으로 처리됩니다.
- ERP가 MOQ나 단가 조건으로 수량을 바꾸면 그 수량이 정답입니다. SCM은 다음 run의 스냅샷에서 실제 발주를 미입고로 읽고, 계획오더를 덮어쓰지 않습니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 05:00까지 배치 미완료 | 데이터 급증, 잠금 대기 | 전일 활성 버전 유지, 승인 화면에 "어제 계획" 배너 |
| 승인 중 재실행으로 화면 수치 변경 | 활성 버전이 바뀜 | 승인 화면은 버전 키를 고정해 열고, 버전 변경 시 재조회 유도 |
| 같은 계획오더가 ERP에 두 번 발주 | 릴리스 재시도 중 응답 유실 | `planned_order_id` 유니크, 재시도 시 기존 `erp_po_no` 반환 |
| 리드타임 마스터 누락 SKU | 신규 상품, 공급사 변경 | 계획오더 `REJECTED` 대신 `PROPOSED` + 마스터 누락 경고 |
| 스냅샷 직후 대량 입고 확정 | 입고 마감 지연 | as-of 이후 입고는 다음 run 반영, 승인 화면에 as-of 표시 |

## 개발 체크리스트

- [ ] 모든 계획 테이블의 기본키 선두에 버전/run 키를 둔다.
- [ ] 스냅샷 as-of 시각을 run에 저장하고 화면에 표시한다.
- [ ] 실패 run은 덮어쓰지 않고 새 `run_seq`로 재실행한다.
- [ ] 게시는 검증 통과 후 활성 포인터 전환으로 처리한다.
- [ ] 릴리스는 `planned_order_id` 멱등키로 인터페이스 테이블에 적재한다.
- [ ] 버전 파티션과 보관 기한, 파티션 drop 배치를 함께 설계한다.

## 관련 문서

- [배치](../dev-notes/batch.md)
- [테이블 설계](../dev-notes/table-design.md)
- [인터페이스 테이블](../integration/interface-table.md)
- [공급계획과 MRP](./supply-planning.md)
- [수요예측](./demand-forecasting.md)
- [리드타임과 서비스 레벨](./lead-time-service-level.md)
