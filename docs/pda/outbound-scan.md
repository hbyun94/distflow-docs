---
title: 출고 스캔
description: PDA 출고 피킹과 검수 스캔에서 확인해야 할 조건
sidebar_label: 출고 스캔
---

# 출고 스캔

## 개념 정의

출고 스캔은 작업자가 피킹 지시(`picking_tasks`, `picking_task_lines`)에 따라 로케이션에 가서 상품을 집고, 그 행동이 지시와 일치하는지 PDA로 확인하는 과정입니다. 검수·패킹 단계의 스캔도 같은 원리로 동작합니다. 출고 상태 전이, 재고 차감 시점, 출고확정과 ERP·TMS 연동은 [출고 프로세스](../wms/outbound.md)와 [피킹·검수·패킹](../wms/picking-packing-inspection.md)이 기준이고, 이 문서는 PDA 쪽 검증 규칙을 다룹니다.

| 스캔 | 확인 대상 | 막는 오류 |
| --- | --- | --- |
| 로케이션 확인 스캔 | 지시된 로케이션에 도착했는가 | 인접 로케이션 오피킹 |
| 상품 스캔 | 지시 상품·로트와 같은가 | 유사 상품, 다른 용량, 다른 로트 |
| 수량 누적 | 지시 수량 이하인가 | 초과 피킹 |
| 검수 재스캔 | 피킹 결과가 주문과 같은가 | 피킹 단계에서 놓친 오류 |
| 송장 스캔 | 박스와 송장이 연결되는가 | 송장 바뀜 |

## 왜 필요한가

출고 오류는 고객에게 바로 전달되고, 회수 비용(왕복 배송비, 재출고, CS 응대)이 상품 원가보다 큰 경우가 많습니다. 입고 오류는 실사나 다음 피킹에서 발견할 기회가 있지만 출고 오류는 고객이 발견합니다. PDA 출고 스캔의 목적은 작업 속도를 크게 떨어뜨리지 않으면서 오피킹을 행동 시점에 차단하는 것입니다.

## 피킹 흐름

```mermaid
flowchart TD
  A["피킹 작업 선택"] --> B["다음 라인 표시 - 로케이션, 상품, 수량"]
  B --> C["로케이션 스캔"]
  C --> D{"지시 로케이션과 일치?"}
  D -->|"아니오"| E["차단 - 로케이션 재스캔"]
  E --> C
  D -->|"예"| F["상품 스캔"]
  F --> G{"지시 상품, 로트 일치?"}
  G -->|"아니오"| H["오피킹 차단, 거부 로그"]
  H --> F
  G -->|"예"| I{"누적이 지시 수량 이하?"}
  I -->|"초과"| J["초과 차단"]
  I -->|"이하"| K["누적 증가"]
  K --> L{"라인 완료?"}
  L -->|"아니오"| F
  L -->|"예"| M{"남은 라인?"}
  M -->|"예"| B
  M -->|"아니오"| N["피킹 완료 요청 - 온라인 필수"]
```

1. **라인 순서**: 서버가 동선 순서(존 → 통로 → 열 → 단)로 정렬한 라인을 내려줍니다. PDA는 이 순서를 바꾸지 않되, 작업자가 "건너뛰기"를 누르면 해당 라인을 맨 뒤로 보냅니다.
2. **로케이션 확인 스캔**: 로케이션 라벨(`LCB-02-1-01`)을 스캔해야 상품 스캔이 열립니다. 랙 높이 때문에 라벨을 찍기 어려운 상단 로케이션은 기둥에 모아 붙인 라벨이나 체크 숫자(로케이션마다 정해진 2자리 숫자를 읽어 입력) 방식을 씁니다.
3. **상품 스캔**: 지시 상품과 비교합니다. 박스 GTIN이면 입수만큼 누적하되, 남은 수량보다 입수가 크면 박스 스캔을 막고 낱개 스캔을 요구합니다.
4. **피킹 완료**: 로컬 스캔은 오프라인에서도 쌓이지만 피킹 완료는 서버 검증이 필요하므로 온라인에서만 허용합니다([오프라인 우선](./offline-first.md)).

## 오피킹 차단 규칙

| 상황 | 판정 | PDA 처리 | 서버 기록 |
| --- | --- | --- | --- |
| 지시와 다른 상품 | 차단 | 빨간 화면, 장음, 확인 전 스캔 잠금 | `REJECTED_WRONG_ITEM` |
| 같은 상품, 다른 로트 | 로트 지정 출고면 차단, 아니면 허용 | FEFO 지정 시 차단 | `REJECTED_WRONG_LOT` |
| 지시 수량 초과 | 차단 | 6번째 스캔 거부 | `REJECTED_OVER_QTY` |
| 등록된 대체 상품 | 허용 + 확인 | "대체 상품으로 피킹합니다" 확인 | `APPLIED_SUBSTITUTE` |
| 세트 상품 구성품 | 구성품 단위 라인으로 분해된 경우만 허용 | 구성품별 진행률 표시 | `APPLIED` |
| 피킹 중 주문 취소 | 서버 응답으로 감지 | 작업 잠금, 회수 안내 | `CONFLICT_TASK_CANCELED` |

대체 상품은 "같은 상품코드의 다른 바코드"와 "다른 상품코드로의 대체"를 구분해야 합니다. 앞의 것은 바코드 매핑 문제라 허용해도 재고 영향이 없지만, 뒤의 것은 할당 재고 자체가 바뀌므로 서버에서 재할당을 거쳐야 합니다. PDA가 임의로 대체를 허용하면 원래 할당된 재고는 예약된 채 남고 대체 상품 재고는 예약 없이 빠집니다.

## 결품 보고

지시 로케이션에 상품이 부족하면 작업자는 실제 집은 수량까지만 스캔하고 "결품"을 보고합니다.

```text
피킹 라인: 상품 A, 로케이션 B-02-1-01, 지시 5EA
실제 스캔 3EA 후 결품 보고(SHORT_PICK, 부족 2EA)

서버 처리
1. picking_task_lines.picked_qty = 3, short_qty = 2
2. 같은 창고 다른 로케이션에 가용재고가 있으면 2EA 재할당 → 새 피킹 라인 생성
3. 없으면 출고 라인 부분 출고 대상으로 전환
4. B-02-1-01을 다음날 순환실사 대상에 추가 (장부 30 대비 실물 부족 의심)
```

결품 보고는 재고를 바로 줄이지 않습니다. "장부에 있어야 할 것이 안 보인다"는 사실만 남기고, 실제 차이는 [실사 스캔](./stock-taking-scan.md)으로 확인한 뒤 조정합니다. 결품 보고만으로 재고를 차감하면 다른 로케이션에 잘못 적치된 상품을 찾을 기회가 사라집니다.

## 검수·패킹 스캔

피킹 작업자와 검수 작업자를 분리하는 센터에서는 검수 단계에서 상품을 다시 스캔합니다.

| 단계 | 스캔 순서 | 검증 |
| --- | --- | --- |
| 검수 | 토트(`BX` LPN) → 상품 반복 | 주문 라인별 수량 일치, 남은 수량 0 |
| 패킹 | 박스 선택 → 상품 → 송장 | 박스 내 상품 목록 저장, 송장 1박스 1건 |
| 출고 인계 | 송장 또는 SSCC | 상차 대상 차량·택배사 일치 |

검수에서 피킹 수량과 다르면 검수 결과를 우선하고, 피킹 작업자에게 오류가 귀속되도록 `scan_logs`의 작업자 정보를 남깁니다. 송장 스캔 전에 미검수 상품이 있으면 송장 스캔을 차단합니다.

## DB 설계

피킹 진행 수량은 `picking_task_lines`에, 개별 스캔 근거는 `scan_logs`에 둡니다.

```sql
CREATE TABLE picking_task_lines (
  id                BIGINT PRIMARY KEY,
  picking_task_id   BIGINT        NOT NULL,
  outbound_order_line_id BIGINT   NOT NULL,
  seq               INT           NOT NULL,       -- 동선 순서
  location_id       BIGINT        NOT NULL,       -- 지시 로케이션
  product_id        BIGINT        NOT NULL,
  lot_no            VARCHAR(40)   NOT NULL DEFAULT '-', -- '-'면 로트 무관
  instructed_qty    DECIMAL(18,3) NOT NULL,
  picked_qty        DECIMAL(18,3) NOT NULL DEFAULT 0,
  short_qty         DECIMAL(18,3) NOT NULL DEFAULT 0,
  line_status       VARCHAR(20)   NOT NULL,       -- READY, PICKING, PICKED, SHORT, CANCELED
  location_confirmed_at TIMESTAMP NULL,           -- 로케이션 확인 스캔 시각
  version           INT           NOT NULL DEFAULT 0,
  CHECK (picked_qty + short_qty <= instructed_qty)
);
CREATE INDEX ix_picking_task_lines_task ON picking_task_lines (picking_task_id, seq);
```

`CHECK` 제약은 PDA 검증을 우회한 초과 반영을 DB에서 막는 마지막 방어선입니다. 스캔 반영 시 `UPDATE ... SET picked_qty = picked_qty + ? WHERE id = ? AND picked_qty + ? + short_qty <= instructed_qty`처럼 조건부 갱신으로 처리하면 동시 요청에서도 초과되지 않습니다.

## API 설계

| API | 역할 |
| --- | --- |
| `GET /api/pda/picking-tasks/{id}` | 동선 순서 라인, 허용 바코드, 대체 상품 목록 |
| `POST /api/pda/scan-events/bulk` | 로케이션 확인·상품 스캔 일괄 전송 |
| `POST /api/picking-task-lines/{id}/short` | 결품 보고 |
| `POST /api/outbound-tasks/{id}/complete-picking` | 피킹 완료 (온라인, 서버 최종 검증) |

```json
{
  "result": "REJECTED",
  "errorCode": "PICK_WRONG_ITEM",
  "lineId": 9003,
  "expected": { "productCode": "A", "locationCode": "B-02-1-01" },
  "scanned": { "productCode": "A-500ML", "barcode": "8801234567909" },
  "message": "지시 상품이 아닙니다. A 1L 제품을 스캔하세요"
}
```

| 에러 코드 | 의미 |
| --- | --- |
| `PICK_LOCATION_NOT_CONFIRMED` | 로케이션 확인 스캔 없이 상품 스캔 |
| `PICK_WRONG_ITEM` | 지시와 다른 상품 |
| `PICK_WRONG_LOT` | 지정 로트와 다름 |
| `PICK_OVER_QTY` | 지시 수량 초과 |
| `PICK_TASK_CANCELED` | 작업 취소됨 |

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 로케이션 라벨 훼손 | 지게차 충돌, 마모 | 체크 숫자 입력 허용, 라벨 재출력 요청 자동 생성 |
| 오프라인 중 주문 취소 | 서버 상태 미수신 | 재연결 시 `CONFLICT`, 집은 상품 반납 태스크 생성 |
| 박스 입수가 남은 수량보다 큼 | 박스 단위 피킹 시도 | 박스 스캔 차단, 낱개 스캔 요구 |
| 지시 로케이션 동결 | 실사 진행 | 할당 단계에서 제외가 원칙, 남은 지시는 재할당 |

## 개발 체크리스트

- [ ] 로케이션 확인 스캔 없이 상품 스캔이 열리지 않는다.
- [ ] 오피킹은 확인 버튼 전까지 다음 스캔을 받지 않는다.
- [ ] 대체 상품은 바코드 대체와 상품 대체를 구분하고, 상품 대체는 서버 재할당을 거친다.
- [ ] 결품 보고는 재고를 차감하지 않고 재할당과 실사 대상 추가로 이어진다.
- [ ] 피킹 수량 갱신은 조건부 UPDATE와 CHECK 제약으로 초과를 막는다.
- [ ] 피킹 완료는 온라인에서만 허용한다.

## 관련 문서 링크

- [출고 프로세스](../wms/outbound.md)
- [중복 스캔](./duplicate-scan.md)
- [가용재고](../inventory/available-stock.md)
- [피킹·검수·패킹](../wms/picking-packing-inspection.md)
- [바코드 스캔](./barcode-scan.md)
