---
title: 판매 확정
description: 주문, 출고, 배송 결과를 매출로 확정하고 ERP 정산으로 연결하는 흐름
sidebar_label: 판매 확정
---

# 판매 확정

판매 확정은 주문과 출고 결과를 기준으로 매출 인식 대상 데이터를 확정하는 과정입니다. 주문이 접수되었다고 바로 매출이 되는 것은 아니며, 결제 상태, 출고확정, 배송 완료, 취소·반품 가능성을 함께 봐야 합니다.

## 혼동하기 쉬운 개념

| 개념 | 주체 | 의미 | 주 용도 |
| --- | --- | --- | --- |
| 출고확정 | WMS | 실물이 창고를 떠남 | 재고 차감, 내부 매출 인식 기준일 후보 |
| 배송완료 | 택배사·TMS | 고객에게 전달됨 | 자동확정 기간 기산일 |
| 구매확정 | 고객 또는 외부몰 | 고객이 거래를 받아들임 | 외부몰 정산 기준, 반품 가능 기간 종료 |
| 자동확정 | 외부몰·자사몰 배치 | 기간 내 고객 행동이 없어 구매확정 간주 | 구매확정과 동일 효과 |
| 판매 확정 | OMS·ERP | 매출 후보를 확정해 ERP로 넘김 | 매출 전표, 정산 대상 생성 |

구매확정과 판매 확정은 이름이 비슷하지만 다릅니다. 구매확정은 고객 측 이벤트이고, 판매 확정은 회사 내부의 매출 확정 처리입니다. 회사는 구매확정을 판매 확정의 **조건 중 하나**로 쓸 수도 있고, 출고확정만으로 판매 확정할 수도 있습니다.

## 왜 필요한가

유통 시스템에서 판매 확정은 정산과 회계의 기준이 됩니다. 매출이 너무 빨리 확정되면 취소와 반품 처리에서 보정이 많아지고, 너무 늦게 확정되면 일매출과 월마감 데이터가 늦어집니다. 또 외부몰은 구매확정 기준으로 정산금을 지급하므로, 내부 매출과 외부몰 정산 사이에는 항상 시차가 있습니다. 이 시차를 설명할 수 있어야 [매출 정산](../settlement-closing/sales-settlement.md)과 대사가 맞습니다.

## 구매확정과 자동확정 기간

```mermaid
flowchart LR
  A["출고확정"] --> B["배송완료"]
  B --> C{"고객 구매확정?"}
  C -->|예| D["구매확정"]
  C -->|아니오| E["자동확정 기간 경과"]
  E --> D
  B --> F["반품 요청"]
  F --> G["판매 확정 보류 또는 제외"]
```

| 항목 | 일반적인 설정 | 설계 포인트 |
| --- | --- | --- |
| 자동확정 기산일 | 배송완료일 | 배송완료 이벤트가 없으면 출고확정일 + N일로 대체 |
| 자동확정 기간 | 배송완료 후 7~14일, 채널마다 다름 | 채널별 설정 테이블로 관리 |
| 기간 중 반품 요청 | 자동확정 중단 | 반품 철회 시 남은 기간부터 재개할지 정책화 |
| 외부몰 자동확정 | 외부몰이 판단 | 내부는 외부몰 확정 이벤트를 수신해 반영 |

배송 추적이 끊겨 배송완료가 영영 오지 않는 주문이 꼭 생깁니다. 대체 기산일을 두지 않으면 이런 주문은 판매 확정 후보에서 영원히 빠져 월마감 미확정 잔액으로 쌓입니다.

## 실제 업무 흐름

```mermaid
flowchart LR
  A["주문 확정"] --> B["결제 확인"]
  B --> C["출고확정"]
  C --> D["배송 상태 확인"]
  D --> E["판매 확정 후보 생성"]
  E --> F["취소/반품 여부 검증"]
  F --> G["ERP 매출 반영"]
  G --> H["정산 대상 생성"]
```

판매 확정은 매출 흐름 **출고확정·반품 실적(WMS) → `sales_confirmation_lines`(OMS, 매출 확정) → ERP `confirmation_candidates` → `vouchers`(전표)** 중 OMS 단계입니다. 거래처·채널 단위 정산서(`settlements` + `settlement_lines`)는 이 확정 라인을 묶어 만듭니다([정산 개요](../settlement-closing/settlement.md)).

1. **후보 생성**: 출고확정 라인 단위로 후보를 만듭니다. 주문 단위가 아니라 출고 라인 단위인 이유는 분할 출고 때문입니다.
2. **검증**: 결제 대사 완료, 취소 요청 없음, 반품 접수 없음, 채널 정책상 확정 조건 충족 여부를 확인합니다.
3. **확정**: 검증을 통과한 후보를 `CONFIRMED`로 바꾸고, 매출 인식 기준일을 기록합니다.
4. **ERP 전송**: `interface_messages`로 매출 실적을 전송합니다. 전송 결과는 업무 상태(`status`)를 바꾸지 않고 `interface_messages` 상태와 이를 요약한 `erp_sync_status` 컬럼에만 남깁니다. ERP는 받은 라인으로 [매입/매출](../erp/purchase-sales.md)의 `confirmation_candidates` 를 만듭니다.

## 매출 인식과의 연결

| 기준일 | 사용처 | 예시 |
| --- | --- | --- |
| 출고확정일 | 내부 매출 인식(회사 정책에 따라) | 11월 30일 출고 → 11월 매출 |
| 배송완료일 | 내부 매출 인식(배송 기준 정책) | 12월 2일 배송완료 → 12월 매출 |
| 구매확정일 | 외부몰 정산 대사 | 12월 9일 구매확정 → 외부몰 12월 정산분 |

월말 출고 건은 기준일 선택에 따라 귀속 월이 달라집니다. 시스템은 세 날짜를 모두 저장하고, 회계 정책이 정한 기준일 하나를 `recognition_date`로 확정합니다. 정책이 바뀌어도 과거 확정분은 소급하지 않습니다.

## 확정 후 반품

판매 확정 이후 반품이 들어와도 원 확정 건은 수정하거나 삭제하지 않습니다. 반품 입고 확정 시점에 같은 `sales_confirmation_lines` 테이블에 음수 수량·금액의 `RETURN` 라인을 만들어 매출을 차감합니다. 별도 조정 테이블을 두지 않아야 라인 합계만으로 순매출이 나옵니다.

| 상황 | 원 확정 | 조정 처리 | 귀속 기간 |
| --- | --- | --- | --- |
| 같은 달 반품 | 유지 | 반품 차감 라인 생성 | 반품 확정월 |
| 마감 후 반품 | 유지 | 반품 차감 라인 생성, 원 출고월 기록 | 반품 확정월(원 기간 수정 금지) |
| 구매확정 후 하자 반품 | 유지 | 차감 라인 + 사유 코드 `DEFECT` | 반품 확정월 |
| 교환 | 유지 | 반품 차감 + 신규 출고 매출 | 각 확정월 |

예를 들어 11월에 10개를 판매 확정했고 12월 3일에 2개가 반품되면, 11월 매출은 10개 그대로 두고 12월에 −2개 조정 라인을 만듭니다. 원 출고월(`origin_period`)을 함께 남겨 반품률 분석이 가능하게 합니다.

## 화면/기능 관점

판매 확정 화면은 확정 대상, 제외 대상, 보류 대상을 분리해 보여줘야 합니다.

| 구분 | 화면 표시 기준 |
| --- | --- |
| 확정 대상 | 결제와 출고가 완료되고 취소 요청이 없는 주문 |
| 보류 대상 | 배송 중, 결제 대사 미완료, 외부몰 취소 확인 대기 |
| 제외 대상 | 취소 완료, 반품 접수, 출고 취소 |

## 상태값 예시

```mermaid
stateDiagram-v2
  [*] --> CANDIDATE
  CANDIDATE --> HOLD: 검증 실패
  HOLD --> CANDIDATE: 보류 해소
  CANDIDATE --> EXCLUDED: 취소/반품
  CANDIDATE --> CONFIRMED: 판매 확정
  CONFIRMED --> ADJUSTED: 확정 후 보정
```

| 상태 | 설명 |
| --- | --- |
| `CANDIDATE` | 판매 확정 후보 |
| `HOLD` | 검증 미통과로 보류 |
| `CONFIRMED` | 판매 확정 완료 |
| `EXCLUDED` | 취소, 반품 등으로 확정 제외 |
| `ADJUSTED` | 확정 이후 보정 발생 |

ERP 전송 여부는 업무 상태가 아니라 연동 상태이므로 상태값에 넣지 않습니다. 전송 이력은 `interface_messages`(`READY` / `PROCESSING` / `SUCCESS` / `FAILED` / `RETRY_WAITING` 등)에, 라인별 요약은 `erp_sync_status` 에 둡니다. 업무 상태와 섞으면 `CONFIRMED` 이후 보정이 생겼을 때 "전송됨"과 "보정됨" 중 하나를 잃습니다.

## API 관점

| API | 역할 |
| --- | --- |
| `GET /api/sales-confirmations/candidates` | 판매 확정 후보 조회 |
| `POST /api/sales-confirmations` | 판매 확정 실행 |
| `POST /api/sales-confirmations/{id}/cancel` | 확정 취소 또는 보정 요청 |
| `GET /api/sales-confirmations/{id}/history` | 확정 이력 조회 |

```json
{
  "postingDate": "2026-11-30",
  "channelId": 3,
  "candidateIds": [91001, 91002, 91003],
  "idempotencyKey": "SC-2026-11-30-CH3-BATCH1"
}
```

## DB 관점

```sql
CREATE TABLE sales_confirmation_lines (
  id                 BIGINT PRIMARY KEY,
  confirmation_id    BIGINT        NULL,              -- 확정 배치 헤더, 후보 단계는 NULL
  order_id           BIGINT        NOT NULL,
  order_line_id      BIGINT        NOT NULL,
  line_type          VARCHAR(20)   NOT NULL,          -- SALE / RETURN / SHIPPING
  source_type        VARCHAR(30)   NOT NULL,          -- OUTBOUND_LINE / RETURN_LINE / OUTBOUND_ORDER / RETURN_REQUEST
  source_id          BIGINT        NOT NULL,          -- 출고 라인(분할 출고 구분), 반품 라인 등
  qty                DECIMAL(18,3) NOT NULL,          -- RETURN은 음수
  net_amount         DECIMAL(18,0) NOT NULL,          -- 할인 반영 순매출(부가세 포함), RETURN은 음수
  status             VARCHAR(20)   NOT NULL,          -- CANDIDATE / HOLD / CONFIRMED / EXCLUDED / ADJUSTED
  hold_reason        VARCHAR(30)   NULL,
  erp_sync_status    VARCHAR(20)   NOT NULL DEFAULT 'NOT_SENT', -- NOT_SENT / SENT / FAILED, 원본 이력은 interface_messages
  shipped_date       DATE          NOT NULL,          -- RETURN은 원 출고일
  delivered_date     DATE          NULL,
  purchase_confirmed_date DATE     NULL,
  recognition_date   DATE          NULL,              -- 정책 기준으로 확정된 매출 인식일(RETURN은 반품 확정일)
  origin_period      CHAR(7)       NULL,              -- RETURN의 원 출고월(YYYY-MM)
  UNIQUE (line_type, source_type, source_id)          -- 원천 실적당 라인 1건
);

CREATE INDEX idx_scl_status ON sales_confirmation_lines (status, shipped_date);
```

| 테이블 | 역할 |
| --- | --- |
| `sales_confirmations` | 판매 확정 헤더(배치 단위) |
| `sales_confirmation_lines` | 출고·반품·배송비 라인별 확정 수량과 금액(반품 차감은 음수 라인) |
| `settlements`, `settlement_lines` | 확정 라인을 거래처·채널 단위로 묶은 정산서(`settlement_type = 'SALES'`) |
| `interface_messages` | ERP 매출 전송 이력 |

## 예외 상황

| 예외 | 처리 방향 |
| --- | --- |
| 부분 출고 | 출고확정 수량만 매출 확정 후보로 만듭니다. |
| 배송 중 취소 | 판매 확정에서 제외하고 반품 또는 회수 흐름으로 전환합니다. |
| 확정 후 반품 | 원매출 삭제가 아니라 반품 정산 또는 매출 차감으로 처리합니다. |
| ERP 전송 실패 | 판매 확정 상태는 유지하고 연동 상태만 실패로 남겨 재처리합니다. |
| 배송완료 미수신 | 출고확정일 + N일을 대체 기산일로 사용합니다. |
| 확정 배치 중복 실행 | 멱등키와 원천 실적 유니크 제약(`line_type`, `source_type`, `source_id`)으로 중복 확정을 막습니다. |

## 예시

주문 수량 10개 중 출고확정 수량이 8개라면 판매 확정 대상은 8개입니다. 남은 2개는 미출고, 취소, 재출고 대기 상태로 분리합니다. 이후 남은 2개가 다음 달에 출고되면 별도 출고 라인으로 다음 달 후보가 됩니다.

## 개발 체크리스트

- [ ] 후보가 출고 라인 단위로 생성되는가
- [ ] 출고확정일, 배송완료일, 구매확정일을 모두 저장하는가
- [ ] 자동확정 기간이 채널별로 설정되는가
- [ ] 확정 후 반품을 음수 조정 라인으로 처리하는가
- [ ] ERP 전송 실패가 확정 상태와 분리돼 있는가

## 관련 문서 링크

- [주문 프로세스](./order-process.md)
- [출고 프로세스](../wms/outbound.md)
- [배송 프로세스](../delivery-return/delivery-process.md)
- [매출 정산](../settlement-closing/sales-settlement.md)
- [ERP 매입/매출](../erp/purchase-sales.md)
- [부분 취소](./partial-cancel.md)
