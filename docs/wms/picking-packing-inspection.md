---
title: 피킹·검수·패킹
description: WMS 출고 현장에서 피킹, 검수, 패킹이 각각 맡는 역할과 상태 전이
sidebar_label: 피킹·검수·패킹
---

# 피킹·검수·패킹

피킹, 검수, 패킹은 모두 출고 과정에 포함되지만 역할이 다릅니다. 피킹은 창고에서 상품을 집는 작업, 검수는 주문과 실제 상품이 맞는지 확인하는 작업, 패킹은 배송 가능한 상태로 포장하는 작업입니다.

<div className="warning-box">
  <strong>주의사항</strong>
  <p>피킹 완료는 출고 완료가 아닙니다. 검수 오류, 수량 불일치, 포장 오류가 발생할 수 있으므로 출고 확정 전까지는 중간 상태를 명확히 관리해야 합니다.</p>
</div>

## 단계별 비교

| 단계 | 작업자 기준 | 시스템 기준 | 주요 오류 |
| --- | --- | --- | --- |
| 피킹 | 지정 로케이션에서 상품을 집음 | 피킹 수량 기록 | 오피킹, 수량 부족 |
| 검수 | 주문과 실제 상품을 대조 | 바코드/수량 검증 | 다른 상품, 누락, 초과 |
| 패킹 | 박스 포장, 완충재, 라벨 부착 | 포장 단위와 송장 연결 | 박스 오류, 송장 누락 |
| 출고 확정 | 택배 인계 또는 출고 완료 처리 | 재고 차감/ERP 전송 | 중복 확정, 확정 취소 |

## 피킹 방식

| 방식 | 작업 단위 | 적합한 상황 | 단점 |
| --- | --- | --- | --- |
| 오더 피킹 | 주문 1건씩 | B2B 대량 주문, 주문당 품목이 많을 때 | 소량 다건 주문에서 이동 거리 과다 |
| 배치 피킹 | 여러 주문을 묶어 상품별 합계로 피킹 | 이커머스 소량 다건 | 피킹 후 주문별 분배(소팅) 작업 필요 |
| 존 피킹 | 구역별 작업자가 자기 구역만 피킹 | 대형 센터, 온도대가 나뉜 창고 | 구역 간 합류 지점에서 대기 발생 |
| 웨이브 피킹 | 시간대·택배 마감 단위로 작업 묶음 발행 | 택배사 집화 시간이 정해진 센터 | 웨이브 사이 유휴 시간, 긴급 주문 끼워넣기 어려움 |

실무에서는 택배 마감 웨이브 안에서 존을 나누고 존별로 배치 피킹하는 식으로 섞어 씁니다. 배치 피킹은 **분배 단계**가 추가되므로 검수와 분배를 함께 하는 소팅 검수대를 둡니다.

```text
배치 피킹 예시 (주문 3건)
  주문1: A 1, B 2   주문2: A 2, C 1   주문3: B 1, C 1
  피킹 리스트(상품 합계): A 3, B 3, C 2  → 로케이션 3곳 방문
  오더 피킹이라면: 주문별 2곳씩 총 6곳 방문
```

## 피킹 경로

피킹 리스트는 상품 순서가 아니라 **로케이션 동선 순서**로 정렬해야 합니다. 로케이션 코드는 [로케이션](./location.md)의 `존-랙-단-칸`(예: `A-03-2-05`) 체계를 따르지만, 코드 문자열 정렬은 지그재그 통로나 존 간 이동을 반영하지 못하므로 동선 순서는 `locations.pick_sequence` 값으로 정렬합니다. 피킹 라인의 `route_seq`는 할당 시점에 이 값을 복사해 둔 것입니다.

통로를 번갈아 끝까지 통과하는 S자 경로가 구현이 단순하고 피킹 밀도가 높을 때 유리하며, 통로당 피킹 건수가 적으면 같은 입구로 되돌아 나오는 리턴 경로가 짧습니다. 같은 상품이 여러 로케이션에 있으면 선입선출, 유통기한, 잔량 소진, 동선 중 우선순위를 할당 규칙으로 정합니다.

## WMS 출고 작업 흐름

```mermaid
flowchart TD
  A["출고 지시"] --> B["피킹 리스트 생성"]
  B --> C["로케이션 이동"]
  C --> D["상품 바코드 스캔"]
  D --> E{"수량 일치?"}
  E -->|"예"| F["피킹 완료"]
  E -->|"아니오"| G["부족/오피킹 처리"]
  F --> H["검수 대기"]
  H --> I["상품/수량 재검증"]
  I --> J{"검수 통과?"}
  J -->|"예"| K["패킹"]
  J -->|"아니오"| L["재피킹/보류"]
  K --> M["송장 부착"]
  M --> N["출고 확정"]
```

## 작업 상태 전이

```mermaid
stateDiagram-v2
  [*] --> PICKING_READY
  PICKING_READY --> PICKING
  PICKING --> PICKED
  PICKED --> INSPECTION_WAITING
  INSPECTION_WAITING --> INSPECTING
  INSPECTING --> INSPECTED
  INSPECTING --> RE_PICKING_REQUIRED
  RE_PICKING_REQUIRED --> PICKING
  INSPECTED --> PACKING
  PACKING --> PACKED
  PACKED --> [*]
```

위 상태는 피킹·검수 작업(태스크) 단위 상태입니다. 출고 헤더(`outbound_orders.outbound_status`)는 이와 별도로 `PICKING → PICKED → (INSPECTING) → PACKED → CONFIRMED`로 진행하며, 출고확정은 출고 상태 `CONFIRMED`로만 표현합니다([출고 프로세스](./outbound.md)).

## PDA 스캔이 필요한 위치

| 위치 | 스캔 대상 | 목적 |
| --- | --- | --- |
| 피킹 시작 | 피킹 리스트 | 작업자와 작업 배정 확인 |
| 로케이션 도착 | 로케이션 바코드 | 올바른 위치 확인 |
| 상품 집기 | 상품/박스 바코드 | 오피킹 방지 |
| 패킹 | 박스 또는 송장 바코드 | 포장 단위와 배송 정보 연결 |

## 검수 방식

| 방식 | 방법 | 정확도 | 처리량 |
| --- | --- | --- | --- |
| 전수 스캔 검수 | 모든 낱개 바코드를 스캔 | 높음 | 낮음 |
| 수량 입력 검수 | 상품 1회 스캔 후 수량 입력 | 중간(수량 오입력 위험) | 중간 |
| 중량 검수 | 박스 무게를 예상 중량과 비교 | 품목 누락 탐지에 유효 | 높음 |
| 샘플링 검수 | 일정 비율만 전수 확인 | 낮음 | 높음 |

가장 흔한 조합은 피킹 시 스캔 + 패킹 후 중량 검수입니다. 예상 중량(단품 중량 합계 + 박스 중량)과 허용 오차(예: 5% 또는 50g 중 큰 값)를 넘으면 보류합니다. 마스터 중량이 부정확하면 오탐이 쏟아지므로 도입 전에 중량 정비가 선행돼야 합니다.

## 합포장과 박스 추천

합포장은 같은 수령인·같은 주소의 여러 주문을 한 박스로 보내는 처리입니다. 배송비가 줄지만, 주문별 부분 취소·반품 추적이 어려워집니다.

합포장 조건은 수령인·주소 동일(정규화된 주소 해시로 비교), 출고 가능 시점 동일(한 주문이 재고 대기면 해제), 채널 정책 허용(외부몰은 주문별 송장을 요구하기도 함), 온도대 동일입니다.

박스 추천은 상품 부피 합계에 여유율을 곱한 값보다 큰 가장 작은 박스를 고르는 방식이 기본입니다. 길이 제약(긴 상품)도 함께 확인합니다.

```text
상품 부피 합계 = 3,200 cm3, 여유율 1.3 → 필요 부피 4,160 cm3
박스 후보: 소형 3,000 / 중형 6,000 / 대형 12,000
추천 = 중형 (최장변 32cm 이상인 상품이 있으면 대형으로 상향)
```

## 오피킹 처리

| 오류 | 탐지 시점 | 처리 방향 |
| --- | --- | --- |
| 다른 상품 스캔 | 피킹 스캔 | 즉시 경고, 올바른 상품 재스캔 전까지 진행 차단 |
| 로케이션 재고 부족 | 피킹 | 다른 로케이션 재할당, 없으면 결품 처리 후 부분 출고 전환 |
| 수량 과다 피킹 | 검수 | 초과분 회수 작업 생성, 원 로케이션 재적치 |
| 검수에서 다른 상품 발견 | 검수 | `RE_PICKING_REQUIRED`, 잘못 집은 상품은 회수, 원 로케이션 재고 실사 요청 |
| 중복 스캔 | 피킹·검수 | 스캔 로그 기준으로 중복 차단 |
| 박스 무게 이상 | 패킹 | 박스 개봉 재검수 또는 보류 |
| 송장 누락 | 패킹 | 출고 확정 차단 |

오피킹은 A·B 두 로케이션의 재고를 동시에 틀리게 만들므로, 회수와 함께 해당 로케이션 순환 실사를 발행하는 것이 안전합니다([재고 실사](./stock-taking.md)).

## DB 설계

피킹 테이블의 정식 정의는 이 문서입니다. PDA가 쓰는 라인 상태, 로케이션 확인 시각, 낙관적 락 컬럼도 여기에 포함하며, [출고 스캔](../pda/outbound-scan.md)은 이 DDL을 기준으로 PDA 관점만 설명합니다.

```sql
CREATE TABLE picking_tasks (
  id              BIGINT PRIMARY KEY,
  task_no         VARCHAR(30)  NOT NULL,
  warehouse_id    BIGINT       NOT NULL,
  wave_id         BIGINT       NULL,                -- 웨이브 피킹 시
  pick_method     VARCHAR(10)  NOT NULL,            -- ORDER / BATCH / ZONE
  zone_code       VARCHAR(20)  NULL,
  status          VARCHAR(30)  NOT NULL,            -- PICKING_READY / PICKING / PICKED ...
  assigned_to     BIGINT       NULL,                -- 작업자
  started_at      TIMESTAMP    NULL,
  completed_at    TIMESTAMP    NULL,
  version         BIGINT       NOT NULL DEFAULT 0,  -- 작업자 중복 배정 방지
  UNIQUE (task_no)
);
CREATE INDEX idx_pt_status ON picking_tasks (warehouse_id, status);

CREATE TABLE picking_task_lines (
  id                     BIGINT PRIMARY KEY,
  picking_task_id        BIGINT        NOT NULL,
  outbound_order_line_id BIGINT        NOT NULL,
  product_id             BIGINT        NOT NULL,
  location_id            BIGINT        NOT NULL,       -- 할당된 피킹 로케이션
  lot_no                 VARCHAR(50)   NOT NULL DEFAULT '-', -- '-'면 로트 무관
  route_seq              INT           NOT NULL,       -- 동선 순서 (할당 시 locations.pick_sequence 복사)
  plan_qty               DECIMAL(18,3) NOT NULL,       -- 지시 수량
  picked_qty             DECIMAL(18,3) NOT NULL DEFAULT 0,
  short_qty              DECIMAL(18,3) NOT NULL DEFAULT 0, -- 결품
  line_status            VARCHAR(20)   NOT NULL,       -- READY, PICKING, PICKED, SHORT, CANCELED
  location_confirmed_at  TIMESTAMP     NULL,           -- PDA 로케이션 확인 스캔 시각
  version                BIGINT        NOT NULL DEFAULT 0, -- 낙관적 락 (PDA 동시 반영)
  CHECK (picked_qty >= 0 AND short_qty >= 0),
  CHECK (picked_qty + short_qty <= plan_qty)
);
CREATE INDEX idx_ptl_task ON picking_task_lines (picking_task_id, route_seq);
```

`CHECK` 제약은 PDA 검증을 우회한 초과 반영을 DB에서 막는 마지막 방어선입니다. 스캔 반영은 `UPDATE ... SET picked_qty = picked_qty + ? WHERE id = ? AND picked_qty + ? + short_qty <= plan_qty`처럼 조건부 갱신으로 처리합니다.

검수 결과는 `inspection_results`(검수 방식, 예상·실측 중량, PASS/FAIL/HOLD, 실패 사유)에, 포장 단위는 `packing_boxes`(박스 번호, 박스 규격, 송장 번호 유니크)에 저장합니다. 송장 번호가 비어 있는 박스는 출고 확정을 차단합니다. 박스와 출고 라인은 합포장 때문에 다대다 관계이므로 `packing_box_items(box_id, outbound_order_line_id, qty)` 연결 테이블을 둡니다. PDA 스캔 이력은 `scan_logs`에 남기고, 피킹 수량은 스캔 로그를 집계한 결과와 일치해야 합니다.

## 실무에서 자주 생기는 문제

- 피킹은 완료됐지만 검수에서 수량 불일치가 발견됩니다.
- PDA 중복 스캔으로 실제보다 많은 수량이 처리됩니다.
- 검수 없이 패킹해 오출고가 발생합니다.
- 포장 박스와 송장이 서로 바뀝니다.
- 일부 피킹만 된 상태에서 출고 확정을 시도합니다.

## 개발 체크리스트

- [ ] 피킹 리스트가 로케이션 동선 순서로 정렬되는가
- [ ] 다른 상품 스캔 시 진행이 차단되는가
- [ ] 결품 수량이 부분 출고·재할당으로 이어지는가
- [ ] 중량 검수 허용 오차와 마스터 중량이 관리되는가
- [ ] 송장 없는 박스의 출고 확정이 차단되는가
- [ ] 오피킹 시 로케이션 실사가 발행되는가

## 관련 문서 링크

- [WMS 출고 프로세스](./outbound.md)
- [PDA 개요](../pda/overview.md)
- [출고 스캔](../pda/outbound-scan.md)
- [재고 차감 타이밍](../dev-notes/inventory-deduction-timing.md)
- [배송 프로세스](../delivery-return/delivery-process.md)
- [중복 스캔](../pda/duplicate-scan.md)
