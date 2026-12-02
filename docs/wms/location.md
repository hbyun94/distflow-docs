---
title: 로케이션
description: WMS에서 로케이션이 재고와 작업 동선을 관리하는 방식
sidebar_label: 로케이션
---

# 로케이션

로케이션은 창고 안에서 상품이 놓이는 물리적 또는 논리적 위치입니다. 랙의 한 칸처럼 실제 자리뿐 아니라 입고 검수대, 출고 대기장, 반품장, 불량 존, 이동중 같은 **작업 단계의 위치**도 로케이션으로 모델링합니다. 재고가 몇 개인지만 알면 작업자가 상품을 찾을 수 없으므로, 로케이션은 재고 정확도와 작업 동선 최적화의 출발점입니다.

| 개념 | 의미 | 예시 |
| --- | --- | --- |
| 창고(Warehouse) | 재고 소유·회계 단위 | 물류센터 1, 매장 창고 |
| 존(Zone) | 보관 조건·작업 성격이 같은 구역 | 상온, 냉장, 고가품, 반품 |
| 로케이션(Location) | 재고가 실제로 놓이는 최소 단위 | `A-03-2-05` |
| 로케이션 유형 | 로케이션의 용도 | 피킹, 보관, 검수대, 불량 |

창고·로케이션 기준정보 관리 자체는 [창고/로케이션](../master-data/warehouse-location.md)을 참고합니다.

## 왜 필요한가

- 같은 상품이 피킹 셀과 상단 보관 랙에 나뉘어 있으면, 피킹은 피킹 셀에서만 해야 동선이 짧습니다.
- 검수대에 놓인 상품을 정상재고로 보면 피킹 지시가 검수대로 나가고, 무시하면 재고가 사라진 것처럼 보입니다.
- 실사·이동·반품 모두 로케이션 단위로 기록해야 "어디서 틀렸는지"를 좁힐 수 있습니다.

## 로케이션 코드 체계

실무에서 가장 흔한 형태는 **존-랙(열)-단-칸** 4단 코드입니다.

```text
A - 03 - 2 - 05
│   │    │   └─ 칸(Bay/Position): 같은 단에서 왼쪽부터 05번째
│   │    └───── 단(Level): 바닥 1단부터 위로 2단
│   └────────── 랙/열(Aisle·Rack): 03번 랙
└────────────── 존(Zone): A존 (상온 일반)

표시·검색 정렬 = zone, rack, level, bay (고정 자릿수 문자열)
피킹 동선 순서 = locations.pick_sequence (코드 정렬과 별도)
```

| 설계 포인트 | 권장 |
| --- | --- |
| 자릿수 | 고정 자릿수(`03`, `05`)로 목록 정렬과 라벨 가독성을 일정하게 유지. 동선 순서는 문자열 정렬에 맡기지 않음 |
| 단 번호 | 바닥 1단부터. 1~2단은 피킹, 3단 이상은 보관(지게차)으로 구분하는 경우가 많음 |
| 동선 순서 | 지그재그 동선(짝수 랙은 칸 역순), 통로 방향, 존 간 이동을 반영한 `pick_sequence` 컬럼을 별도로 두고 피킹 경로는 이 값으로 정렬 |
| 바코드 | 로케이션 라벨에 코드 그대로 인쇄, PDA는 이 바코드로 위치를 검증 |
| 코드 변경 | 코드는 표시값, 재고는 `location_id`로 연결해 랙 재배치 시 재고 이관이 필요 없게 함 |

## 로케이션 유형

| 유형 코드 | 용도 | 출고 할당 | 비고 |
| --- | --- | --- | --- |
| `PICK` | 낱개 피킹 셀 (1~2단) | 가능 | 최소/최대 수량으로 보충 관리 |
| `RESERVE` | 박스·팔레트 보관 (상단) | 박스 단위 출고 시만 | 피킹 셀 보충의 원천 |
| `INBOUND_DOCK` | 입고 검수대 | 불가 | 검수 완료 후 적치 대기 |
| `OUTBOUND_STAGE` | 출고 대기장 | 불가 | 패킹 완료 후 상차 대기 |
| `HOLD` | 보류 (품질 확인, 과입고) | 불가 | `stock_status = HOLD` |
| `DAMAGED` | 불량·반송 대기 | 불가 | 공급사 반품, 폐기 대상 |
| `RETURN` | 반품 검수장 | 불가 | [반품 프로세스](./return-process.md) |
| `TRANSIT` | 창고 간 이동중 (가상) | 불가 | 실물 없음, [재고 이동](./inventory-move.md) |

출고 할당 가능 여부를 유형으로 통제하면 가용 계산이 두 단계로 정리됩니다. 두 값을 섞으면 "판매는 되는데 피킹 지시가 안 나가는" 상황을 설명할 수 없으므로 구분해서 다룹니다.

| 구분 | 범위 | 용도 |
| --- | --- | --- |
| 판매 가용 | 창고 합계. 모든 보관 로케이션(`PICK`, `RESERVE`)의 `AVAILABLE` 행 | OMS 주문 예약, 채널 재고 노출 (`stock_availability`) |
| 피킹 할당 가능 | `PICK` 중심. `RESERVE`는 박스 단위 출고(입수 배수)일 때만 | 출고 할당 시 어느 로케이션에서 집을지 결정 |

```text
판매 가용(창고)     = SUM(on_hand_qty - reserved_qty - picking_qty)
                      WHERE stock_status = 'AVAILABLE' AND location_type IN ('PICK', 'RESERVE')
피킹 할당 가능(낱개) = 같은 계산, location_type = 'PICK'
피킹 할당 가능(박스) = 같은 계산, location_type IN ('PICK', 'RESERVE'), 박스 입수 배수만
```

판매 가용은 충분한데 `PICK` 셀이 비어 있으면 할당을 실패시키지 않고 [보충 이동](./inventory-move.md)을 먼저 생성합니다. 계산 상세는 [가용재고](../inventory/available-stock.md)를 참고합니다.

## 적치 규칙

입고 시 적치 로케이션 추천은 아래 순서로 후보를 좁힙니다.

```mermaid
flowchart TD
  A["적치 대상 상품·수량"] --> B["보관 조건 필터: 상온·냉장·위험물"]
  B --> C["고정 로케이션 존재?"]
  C -->|"예"| D["고정 피킹 셀 잔여 용량 확인"]
  C -->|"아니오"| E["같은 상품·같은 로트가 있는 로케이션"]
  D -->|"부족"| F["보관 RESERVE 빈 칸"]
  E -->|"없음"| F
  F --> G["피킹 셀과 가까운 순 정렬"]
  G --> H["추천 로케이션 확정"]
```

| 규칙 | 설명 |
| --- | --- |
| 고정 로케이션 | 회전율 높은 상품은 피킹 셀을 고정 배정 (`product_locations`) |
| 혼적 금지 | 한 칸에 서로 다른 상품 또는 다른 유통기한 로트 혼적 금지 옵션 |
| FEFO 고려 | 유통기한 빠른 로트가 앞칸, 늦은 로트는 보관 랙으로 |
| ABC 배치 | 출고 빈도 A등급은 출고장과 가까운 랙, 허리 높이 단에 배치 |
| 중량 제한 | 무거운 상품은 1단 우선 |

## 용량 관리

용량은 부피와 중량 두 기준으로 보고, 둘 중 먼저 차는 쪽을 기준으로 판단합니다.

```text
로케이션 A-03-2-05: 내부 부피 120L, 허용 중량 80kg
상품 A 박스: 부피 6L, 중량 2.5kg, 입수 24EA

부피 기준 최대 = 120 / 6   = 20박스
중량 기준 최대 = 80 / 2.5  = 32박스
→ 최대 적치 = min(20, 32) = 20박스 = 480EA

현재 재고 9박스(216EA) → 잔여 용량 11박스(264EA)
```

부피 마스터가 부정확한 현장이 많아, 실제로는 상품별·로케이션별 **최대 적치 수량**(`max_qty`)을 직접 설정하는 방식을 함께 둡니다. 피킹 셀은 `min_qty` 이하로 떨어지면 [보충 이동](./inventory-move.md)을 생성합니다.

## DB 설계

```sql
CREATE TABLE locations (
  id             BIGINT PRIMARY KEY,
  warehouse_id   BIGINT       NOT NULL,
  zone_code      VARCHAR(10)  NOT NULL,
  location_code  VARCHAR(30)  NOT NULL,      -- A-03-2-05
  location_type  VARCHAR(20)  NOT NULL,      -- PICK, RESERVE, HOLD ...
  rack_no        VARCHAR(5)   NULL,
  level_no       SMALLINT     NULL,
  bay_no         VARCHAR(5)   NULL,
  pick_sequence  INT          NULL,          -- 피킹 동선 순서
  max_volume_l   DECIMAL(10,2) NULL,
  max_weight_kg  DECIMAL(10,2) NULL,
  allow_mixed_product BOOLEAN NOT NULL DEFAULT FALSE,
  is_active      BOOLEAN      NOT NULL DEFAULT TRUE,
  count_locked   BOOLEAN      NOT NULL DEFAULT FALSE,  -- 실사 동결
  UNIQUE (warehouse_id, location_code)
);
CREATE INDEX ix_locations_pick_seq ON locations (warehouse_id, location_type, pick_sequence);

CREATE TABLE product_locations (            -- 고정 로케이션·보충 기준
  product_id   BIGINT NOT NULL,
  location_id  BIGINT NOT NULL,
  min_qty      DECIMAL(18,3) NOT NULL,       -- 보충 발생 기준
  max_qty      DECIMAL(18,3) NOT NULL,       -- 최대 적치
  PRIMARY KEY (product_id, location_id)
);
```

로케이션별 현재고는 `stock_snapshots`에 둡니다(구조는 [WMS 개요](./overview.md)). 로케이션을 비활성화할 때는 `stock_snapshots.on_hand_qty` 합계가 0인지 먼저 검증합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 추천 로케이션이 실제로는 꽉 참 | 이동 누락, 부피 마스터 오류 | 작업자가 대체 로케이션 스캔, 사유 기록 후 해당 칸 순환실사 대상 등록 |
| 작업중 재고가 사라진 것처럼 보임 | 검수대·출고장 재고를 조회에서 제외 | 총재고 조회는 모든 유형 합산, 가용 조회만 유형 필터 |
| 랙 재배치로 코드 변경 | 레이아웃 변경 | `location_code`만 변경, `location_id` 유지 |
| 재고 있는 로케이션 삭제 | 기준정보 정리 | 물리 삭제 금지, 재고 0 확인 후 `is_active = FALSE` |
| 실사 중 적치 시도 | 동결 무시 | `count_locked` 로케이션은 적치·피킹 API에서 거부 |

## 개발 체크리스트

- [ ] 로케이션 코드는 고정 자릿수이고 재고는 `location_id`로 연결된다.
- [ ] 검수대, 출고장, 반품장, 이동중도 로케이션으로 모델링했다.
- [ ] 로케이션 유형으로 출고 할당 가능 여부를 통제한다.
- [ ] 피킹 동선용 `pick_sequence`가 코드 정렬과 별도로 있다.
- [ ] 적치 추천 시 용량, 혼적, 보관 조건을 검증한다.
- [ ] 실사 동결 상태를 적치·피킹·이동 API가 모두 확인한다.

## 관련 문서 링크

- [재고 이동](./inventory-move.md)
- [재고실사](./stock-taking.md)
- [재고 수불부](../inventory/stock-ledger.md)
- [창고/로케이션](../master-data/warehouse-location.md)
- [바코드 스캔](../pda/barcode-scan.md)
- [입고 프로세스](./inbound.md)
