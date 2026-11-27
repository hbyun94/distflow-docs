---
title: 입고 스캔
description: PDA로 입고 검수와 적치를 처리하는 흐름
sidebar_label: 입고 스캔
---

# 입고 스캔

## 개념 정의

입고 스캔은 도착한 상품을 입고 예정(ASN 또는 발주 기반 입고 예정)과 대조하고, 검수 수량·로트·유통기한을 현장에서 기록한 뒤 적치 로케이션까지 확인하는 PDA 작업입니다. 입고 상태 전이, 과·부족 승인, 입고확정과 ERP 매입 연동은 [입고 프로세스](../wms/inbound.md)가 기준이며, 이 문서는 PDA에서 스캔을 받아 검수 수량을 만드는 부분만 다룹니다.

| 구분 | 입고 검수 스캔 | 적치 스캔 |
| --- | --- | --- |
| 대상 | 입고 예정 라인 | 적치 태스크(`putaway_tasks`) |
| 스캔 순서 | 입고 문서 → 상품(→ 로트·유통기한) | 상품 또는 LPN → 로케이션 |
| 결과 | `inspected_good_qty`, `inspected_bad_qty` 증가 | `actual_location_id`, `putaway_qty` |
| 재고 영향 | 없음 | 없음 (입고확정 시 원장 생성) |

## 왜 필요한가

공급사가 보낸 수량, ASN 수량, 발주 수량은 자주 다릅니다. 분할 출하, 박스 입수 착오, 다른 상품 혼입, 유통기한 임박 상품이 섞여 들어옵니다. 검수 결과를 종이에 적었다가 사무실에서 입력하면 하역장에 물건이 쌓인 상태로 몇 시간이 지나고, 그동안 차이 원인을 확인할 수 있는 실물이 이미 적치되어 버립니다. PDA 검수는 차이를 하역 시점에 잡아 공급사 기사가 떠나기 전에 확인서를 받을 수 있게 합니다.

## 업무 흐름

```mermaid
sequenceDiagram
  participant W as 작업자
  participant P as PDA
  participant S as WMS 서버
  W->>P: 입고 문서 스캔 WTINB-2611-0042
  P->>S: 입고 예정 라인, 허용률 조회
  S-->>P: 라인 목록, 입수, 로트 관리 여부
  loop 상품마다
    W->>P: 상품 또는 박스 스캔
    P->>P: 판별, 환산, 허용률 검증
    P->>S: 검수 스캔 이벤트 전송
    S-->>P: 반영 결과와 누적 수량
  end
  W->>P: 검수 완료
  P->>S: 검수 완료 요청
  S-->>P: 차이 라인 목록, 승인 필요 여부
```

1. **입고 문서 선택**: 작업자는 하역된 팔레트에 붙은 입고 문서 바코드를 스캔하거나 목록에서 고릅니다. 같은 공급사의 입고 예정이 여러 건이면 ASN 번호로 고르게 합니다.
2. **상품 스캔**: 낱개 GTIN이면 1, 박스 GTIN이면 입수만큼 환산합니다. GS1-128 라벨이면 로트와 유통기한을 함께 파싱합니다([바코드 스캔](./barcode-scan.md)).
3. **로트·유통기한 입력**: 로트 관리 상품인데 라벨에 AI 10, 17이 없으면 별도 입력 단계를 띄웁니다.
4. **검수 완료**: 서버가 라인별 차이를 계산하고, 차이가 있으면 관리자 승인 대기로 넘깁니다.
5. **적치**: 적치 태스크별로 상품 또는 LPN을 스캔한 뒤 로케이션을 스캔합니다. 추천 로케이션과 다르면 사유를 받습니다.

## 수량 입력 vs 개수 스캔

| 방식 | 적합한 경우 | 장점 | 위험 |
| --- | --- | --- | --- |
| 개수 스캔(1스캔 = 1개) | 낱개 소량, 고가품, 시리얼 관리 | 실물 확인 강제 | 대량에서 느림, 중복 스캔 위험 |
| 박스 스캔(1스캔 = 입수) | 박스 단위 입고 | 빠름 | 입수 마스터가 틀리면 전량 오차 |
| 상품 1회 스캔 + 수량 입력 | 동일 상품 대량, 팔레트 | 가장 빠름 | 실물을 세지 않고 예정 수량을 입력하는 습관 |

실무에서는 상품별로 방식을 정합니다. 기본은 "상품 스캔 + 수량 입력"이되, 고가품이나 시리얼 상품은 개수 스캔을 강제합니다. 수량 입력 화면에는 예정 수량을 기본값으로 채우지 않습니다. 예정 수량이 미리 채워져 있으면 작업자는 세지 않고 확인만 누릅니다. 수량 입력은 `input_method = MANUAL`이 아니라 스캔 이벤트의 `qty` 필드로 기록하고, 입력 방식은 `qty_source`(SCAN_COUNT, BOX_UNIT, KEYED)로 구분합니다.

## 과입고 경고와 차단

과입고 허용률은 상품 또는 공급사 단위로 설정하고, PDA는 작업 시작 시 내려받은 허용률로 1차 판단합니다. 최종 판단은 서버가 다시 합니다.

```text
상품 A 입고 예정 120EA, 박스 입수 12, 과입고 허용률 2%
허용 한도 = 120 x 1.02 = 122.4 → 내림 122EA

스캔 순서                     누적   PDA 판정
박스 10회 (12EA x 10)          120   정상, 예정 수량 도달 안내
낱개 1회                       121   경고(노란색) - 예정 초과 1EA, 허용 범위 내
낱개 1회                       122   경고 - 한도 도달
낱개 1회                       123   차단(빨간색) - INB_OVER_RECEIPT_LIMIT
```

- 허용 범위 안의 초과는 경고와 확인 버튼으로 진행하고, 서버에는 `variance_reason = OVER` 후보로 남습니다.
- 한도를 넘는 스캔은 반영하지 않고 `scan_logs`에 거부 결과로만 남깁니다. 초과분은 별도 "예외 입고" 흐름에서 관리자 승인 후 받거나 반송합니다.
- 두 작업자가 같은 입고 예정을 나눠 검수하면 PDA 로컬 누적만으로는 한도를 넘을 수 있습니다. 그래서 서버는 라인 행 락 후 누적 수량을 다시 계산하고, PDA는 응답의 서버 누적 수량으로 화면을 갱신합니다.
- 입고 예정에 없는 상품은 `INB_ITEM_NOT_EXPECTED`로 차단하고 예외 입고 등록으로 연결합니다.

## 로트·유통기한 검증

| 검증 | 기준 | 결과 |
| --- | --- | --- |
| 유통기한 누락 | 유통기한 관리 상품 | 입력 단계 강제 |
| 잔여 유통기한 부족 | 입고 허용 잔여일(예: 전체 기한의 70% 이상) | 경고 후 보류(`HOLD`)로 등록, 승인 시 정상 입고 또는 반송 |
| 이미 지난 유통기한 | 오늘 이후가 아님 | 차단, 불량 수량으로만 등록 가능 |

잔여 유통기한 비율은 `(유통기한 - 입고일) / 상품 총 유통기간`으로 계산합니다. 총 유통기간 360일 상품이 입고일 기준 230일 남았다면 약 64%로, 70% 기준에 못 미쳐 경고가 뜹니다. 이 수량은 불량(`DAMAGED`)이 아니라 `HOLD`로 등록하고, 승인 또는 반송 처리는 [입고 프로세스](../wms/inbound.md)의 유통기한 미달 기준을 따릅니다.

## DB 설계

검수 스캔 1건당 1행을 `inbound_inspections`에 남기고, 라인 누적 수량(`inbound_order_lines.inspected_good_qty`)은 같은 트랜잭션에서 갱신합니다. 공통 스캔 이력은 `scan_logs`에도 남습니다([PDA 개요](./overview.md)).

```sql
CREATE TABLE inbound_inspections (
  id                    BIGINT PRIMARY KEY,
  scan_id               VARCHAR(40)  NOT NULL,       -- PDA 생성 멱등키
  inbound_order_id      BIGINT       NOT NULL,
  inbound_order_line_id BIGINT       NOT NULL,
  product_id            BIGINT       NOT NULL,
  lot_no                VARCHAR(40)  NOT NULL DEFAULT '-',
  expiry_date           DATE         NULL,
  qty                   DECIMAL(18,3) NOT NULL,      -- 기준단위 환산 후
  qty_source            VARCHAR(20)  NOT NULL,       -- SCAN_COUNT, BOX_UNIT, KEYED
  quality_status        VARCHAR(20)  NOT NULL,       -- GOOD, HOLD(잔여 유통기한 미달), DAMAGED
  defect_reason         VARCHAR(30)  NULL,           -- DAMAGED, EXPIRED, SHORT_SHELF_LIFE, WRONG_ITEM
  worker_id             BIGINT       NOT NULL,
  device_id             VARCHAR(20)  NOT NULL,
  canceled_by_scan_id   VARCHAR(40)  NULL,           -- 스캔 취소 시 취소 이벤트 id
  scanned_at            TIMESTAMP    NOT NULL,
  UNIQUE (scan_id)
);
CREATE INDEX ix_inbound_inspections_line ON inbound_inspections (inbound_order_line_id);
```

잘못 스캔한 건은 행을 삭제하지 않고 취소 이벤트로 상쇄합니다. 취소도 하나의 스캔 이벤트(`qty` 음수, 원 `scan_id` 참조)로 보내야 오프라인 큐에서 순서가 보장되고 이력이 남습니다.

## API 설계

| API | 역할 |
| --- | --- |
| `GET /api/pda/inbounds/{id}/lines` | 예정 라인, 입수, 허용률, 로트 관리 여부 |
| `POST /api/inbounds/{id}/scan` | 검수 스캔 반영 (`scanId` 멱등) |
| `POST /api/inbounds/{id}/scan-cancel` | 직전 스캔 취소 |
| `POST /api/inbounds/{id}/inspection-complete` | 검수 완료, 차이 라인 반환 |
| `POST /api/putaway-tasks/{id}/complete` | 적치 완료 (로케이션 스캔 결과) |

```json
{
  "scanId": "PDA-17-20261126-000318",
  "lineId": 501,
  "barcode": "]C1011880123456789017271130\u001d10LOT2611A",
  "qty": 12,
  "qtySource": "BOX_UNIT",
  "lotNo": "LOT2611A",
  "expiryDate": "2027-11-30",
  "qualityStatus": "GOOD",
  "scannedAt": "2026-11-26T09:12:04+09:00"
}
```

```json
{
  "result": "APPLIED",
  "lineId": 501,
  "expectedQty": 120,
  "inspectedGoodQty": 120,
  "overLimitQty": 122,
  "warning": null
}
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 박스 입수와 실제 입수 다름 | 공급사 포장 변경 | 박스 1개 개봉 확인 후 수량 입력으로 전환, 입수 마스터 수정 요청 |
| 두 작업자가 같은 라인 검수 | 대량 입고 분담 | 서버 행 락 누적 계산, 허용 한도 서버 기준 |
| 오프라인 중 과입고 한도 초과 | 다른 단말 반영분 미수신 | 서버에서 `CONFLICT` 반환, 초과분 예외 입고로 전환 |
| 적치 로케이션이 동결 중 | 실사 진행 | 적치 차단, 대체 로케이션 추천 |

## 개발 체크리스트

- [ ] 상품별로 개수 스캔, 박스 스캔, 수량 입력 허용 여부를 설정할 수 있다.
- [ ] 수량 입력 화면에 예정 수량이 기본값으로 채워지지 않는다.
- [ ] 과입고 허용 한도는 PDA 1차, 서버 최종으로 이중 검증한다.
- [ ] 로트·유통기한을 GS1 라벨에서 자동 파싱하고 없으면 입력을 강제한다.
- [ ] 스캔 취소는 삭제가 아니라 상쇄 이벤트로 처리한다.
- [ ] 적치 시 추천과 다른 로케이션이면 사유를 받는다.

## 관련 문서 링크

- [입고 프로세스](../wms/inbound.md)
- [바코드 스캔](./barcode-scan.md)
- [발주에서 입고까지](../ordering/ordering-to-inbound.md)
- [중복 스캔](./duplicate-scan.md)
- [로케이션](../wms/location.md)
