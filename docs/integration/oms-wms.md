---
title: OMS-WMS 연동
description: OMS 주문이 WMS 출고 요청으로 넘어가고 출고 결과가 다시 주문 상태에 반영되는 흐름을 설명합니다.
sidebar_label: OMS-WMS 연동
---

# OMS-WMS 연동

OMS는 주문과 고객 약속을 관리하고 WMS는 창고 작업을 처리합니다. OMS-WMS 연동은 주문을 실제 출고 작업으로 바꾸는 핵심 연결입니다. OMS가 "무엇을 누구에게 보낼지"를 결정해 내려보내면, WMS는 "언제 어느 로케이션에서 얼마나 실제로 나갔는지"를 되돌려 줍니다.

## 주문이 WMS로 넘어가는 흐름

```mermaid
flowchart LR
  A["OMS 주문"] --> B["결제·재고 예약 확인"]
  B --> C["출고 요청 생성"]
  C --> D["WMS 수신"]
  D --> E["출고 지시"]
  E --> F["피킹·검수"]
  F --> G["출고확정"]
  G --> H["OMS 주문 상태 반영"]
```

## OMS와 WMS가 나누는 책임

| 구분 | OMS | WMS |
| --- | --- | --- |
| 관심사 | 주문, 결제, 고객 취소 | 피킹, 검수, 패킹, 출고확정 |
| 상태 | 주문 상태 | 출고 작업 상태 |
| 재고 | 예약/가용재고 | 로케이션/작업중/확정재고 |
| 취소 | 고객 요청 접수 | 작업 가능 여부 판단 |

취소의 최종 판단은 WMS가 합니다. 피킹이 시작됐는지, 박스가 이미 차량에 실렸는지는 WMS만 알기 때문입니다. OMS는 취소를 "요청"하고 WMS의 결과를 받아 주문 상태를 확정합니다.

## 메시지 유형

| 방향 | 메시지 | 시점 | 방식 |
| --- | --- | --- | --- |
| OMS → WMS | `OUTBOUND_REQUEST` | 재고 예약 완료 후, 웨이브 마감 전 | API + 아웃박스 |
| OMS → WMS | `OUTBOUND_CANCEL` | 고객·운영자 취소 | API + 아웃박스 |
| WMS → OMS | `OUTBOUND_ACCEPTED` | 요청 수신 및 검증 완료 | 이벤트 |
| WMS → OMS | `OUTBOUND_STARTED` | 첫 피킹 시작 | 이벤트 |
| WMS → OMS | `OUTBOUND_SHORTAGE` | 할당·피킹 중 결품 발견 | 이벤트 |
| WMS → OMS | `OUTBOUND_CONFIRM` | 출고확정(송장 포함) | 이벤트 |
| WMS → OMS | `CANCEL_RESULT` | 취소 처리 결과(성공·거부) | 이벤트 |

양방향 모두 [인터페이스 테이블](./interface-table.md)의 아웃박스로 적재하고 워커가 전송합니다. `seq_group`은 OMS 출고 요청번호로 잡아 같은 요청의 지시와 취소가 순서대로 처리되게 합니다.

## 주문 상태와 출고 상태의 대응

| WMS 출고 상태 | OMS에 보내는 이벤트 | OMS 주문 상태 |
| --- | --- | --- |
| `REQUESTED` | `OUTBOUND_ACCEPTED` | `OUTBOUND_REQUESTED` |
| `ALLOCATED` | (보내지 않음) | `OUTBOUND_REQUESTED` |
| `PICKING` ~ `PACKED` | `OUTBOUND_STARTED`(최초 1회) | `OUTBOUND_IN_PROGRESS` |
| `CONFIRMED` | `OUTBOUND_CONFIRM` | `OUTBOUND_COMPLETED` |
| `CANCELED` | `CANCEL_RESULT`(성공) | `CANCELED` |

WMS 내부 상태를 전부 OMS에 보내지 않습니다. 피킹·검수·패킹 단계 변화는 고객 안내에 필요 없고, 이벤트 수만 늘립니다. 주문 상태는 [주문 상태](../order-sales/order-status.md), 출고 상태는 [WMS 출고 프로세스](../wms/outbound.md)를 따릅니다.

## 출고 요청 페이로드

```json
{
  "messageType": "OUTBOUND_REQUEST",
  "idempotencyKey": "OUTBOUND_REQUEST:OR-20261126-0042",
  "sourceSystem": "OMS",
  "externalRequestNo": "OR-20261126-0042",
  "orderNo": "SO-20261126-0311",
  "warehouseCode": "WH01",
  "shipBy": "2026-11-26T15:00:00+09:00",
  "receiver": { "name": "홍길동", "zipCode": "06236", "address1": "서울시 강남구 ..." },
  "lines": [
    { "orderLineId": 990121, "productCode": "P-1001", "qty": 2 },
    { "orderLineId": 990122, "productCode": "P-2040", "qty": 1 }
  ]
}
```

출고 요청에는 금액을 담지 않습니다. 개인정보인 수령인 정보는 출고확정 후 일정 기간이 지나면 WMS에서 마스킹합니다.

## 출고 전 취소 경쟁

고객이 취소를 누르는 순간 창고에서는 피킹이 시작되거나 출고확정 스캔이 진행 중일 수 있습니다. 두 요청이 동시에 성공하면 "취소됐는데 상품이 나간" 사고가 납니다.

```mermaid
sequenceDiagram
  participant O as OMS
  participant W as WMS
  participant P as PDA
  O->>O: 주문 CANCEL_REQUESTED
  O->>W: OUTBOUND_CANCEL
  P->>W: 출고확정 스캔
  W->>W: 출고 요청 행 잠금 후 상태 확인
  alt 아직 REQUESTED 또는 ALLOCATED
    W->>W: CANCELED, 할당 해제
    W-->>O: CANCEL_RESULT 성공
    W-->>P: 확정 거부(취소된 출고)
  else PICKING ~ PACKED
    W->>W: CANCEL_REQUESTED, 작업 중단·되돌림 지시
    W-->>P: 확정 거부(취소 요청됨)
    W-->>O: 되돌림 완료 후 CANCELED, CANCEL_RESULT 성공
  else 이미 CONFIRMED
    W-->>O: CANCEL_RESULT 거부(ALREADY_SHIPPED)
    O->>O: 반품 프로세스 전환
  end
```

출고 상태별 취소 허용 범위는 다음과 같습니다.

| 출고 상태 | 취소 처리 |
| --- | --- |
| `REQUESTED`, `ALLOCATED` | 즉시 `CANCELED`(할당 해제) |
| `PICKING`, `PICKED`, `PACKED` | `CANCEL_REQUESTED` → 피킹분 원위치(되돌림 작업) 완료 후 `CANCELED` |
| `CONFIRMED` 이후 | 취소 불가. 반품 또는 [확정 취소](../wms/confirmation-cancel.md)(수불 유형 `OUTBOUND_CANCEL` 역수불) |

경쟁을 정리하는 규칙은 하나입니다. **취소와 출고확정은 같은 행에 대한 조건부 갱신으로 직렬화합니다.**

```sql
-- 취소: 작업 전 상태(REQUESTED·ALLOCATED)일 때만 즉시 취소
UPDATE outbound_orders
   SET status = 'CANCELED', canceled_at = NOW()
 WHERE external_request_no = :req_no
   AND status IN ('REQUESTED', 'ALLOCATED');

-- 출고확정: 취소 요청이 없을 때만 확정
UPDATE outbound_orders
   SET status = 'CONFIRMED', confirmed_at = NOW()
 WHERE external_request_no = :req_no
   AND status = 'PACKED';
```

영향 행 수가 0이면 상대 요청이 먼저 이긴 것입니다. 취소 쪽은 현재 상태를 다시 읽어 `PICKING`~`PACKED`이면 `CANCEL_REQUESTED`로 전환하고 `CONFIRMED`이면 거부하며, 확정 쪽은 작업자 PDA에 "취소된 출고입니다. 상품을 회수 로케이션으로 이동하세요"를 표시합니다.

- OMS는 `CANCEL_RESULT`를 받기 전까지 주문을 `CANCELED`로 확정하지 않습니다. 결제 취소도 그 이후에 합니다. 먼저 환불하고 WMS가 출고해 버리면 상품과 돈이 모두 나갑니다.
- 송장이 이미 발급된 상태에서 취소되면 WMS가 [택배사 연동](./courier.md)의 송장 취소를 호출합니다.
- 피킹 이후 취소된 상품은 되돌림 작업으로 원 로케이션(또는 회수 대기 로케이션)에 돌려놓고, 되돌림 완료를 확인한 뒤 출고를 `CANCELED`로 바꾸고 가용재고로 돌립니다.

## 결품과 부분 출고

할당 후 피킹 시 로케이션에 상품이 없으면 WMS는 `OUTBOUND_SHORTAGE`를 보냅니다. 결품 처리 정책은 OMS가 결정합니다.

| 정책 | WMS 동작 | OMS 동작 |
| --- | --- | --- |
| 부분 출고 | 있는 수량만 확정 | 미출고 수량 부분취소 또는 백오더 |
| 전량 대기 | 출고 보류 | 입고 예정일 안내 |
| 타 창고 재할당 | 해당 라인 취소 | 다른 창고로 출고 요청 재생성 |

`OUTBOUND_CONFIRM`은 라인별 실제 출고 수량을 담습니다. 요청 2개 중 1개만 나갔다면 `shippedQty: 1`이고, OMS는 재고 예약 1개를 소진, 1개를 해제합니다([주문 재고 예약](../order-sales/order-inventory-reservation.md)).

## WMS 수신 테이블

WMS는 OMS 출고 요청을 출고 헤더(`outbound_orders`)로 받아 그대로 작업 단위로 씁니다.

```sql
CREATE TABLE outbound_orders (
  id                   BIGINT PRIMARY KEY,
  source_system        VARCHAR(30)  NOT NULL,   -- OMS, ERP
  external_request_no  VARCHAR(50)  NOT NULL,   -- OMS 출고 요청번호
  order_no             VARCHAR(30)  NOT NULL,
  warehouse_id         BIGINT       NOT NULL,
  status               VARCHAR(30)  NOT NULL,   -- REQUESTED, ALLOCATED, PICKING, PICKED, PACKED, CONFIRMED, CANCEL_REQUESTED, CANCELED
  ship_by              TIMESTAMP    NULL,
  cancel_requested_at  TIMESTAMP    NULL,
  canceled_at          TIMESTAMP    NULL,
  confirmed_at         TIMESTAMP    NULL,
  version              INT          NOT NULL DEFAULT 0,
  UNIQUE (source_system, external_request_no)
);
```

OMS가 응답을 받지 못해 같은 요청을 다시 보내도 `(source_system, external_request_no)` 유니크로 막고 기존 요청의 상태를 그대로 반환합니다([멱등성](./idempotency.md)).

## 운영 장애 추적

운영 화면에서는 OMS 주문번호, WMS 출고 요청번호, WMS 작업 상태, ERP 전송 상태를 한 화면에서 추적할 수 있어야 합니다. 특히 OMS 상태와 WMS 상태가 어긋난 건(OMS `CANCELED`인데 WMS `CONFIRMED` 등)을 매일 대사해 목록으로 보여 줍니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 같은 출고 요청 2건 생성 | OMS 타임아웃 후 재전송 | 유니크 키로 기존 요청 반환 |
| 취소가 요청보다 먼저 도착 | 병렬 전송 | `seq_group` 순서 보장, 원 요청 없으면 `RETRY_WAITING` |
| 취소와 출고확정 동시 발생 | 시스템 간 시차 | 조건부 갱신으로 직렬화 |
| 출고확정 이벤트 유실 | 전송 실패 | 아웃박스 재처리, 일 대사로 누락 검출 |
| WMS 상품 매핑 없음 | 신규 상품 마스터 미전송 | `FAILED` 후 마스터 전송, 재처리 |

## 개발 체크리스트

- [ ] 출고 요청에 OMS 요청번호 기반 유니크 키가 있는가
- [ ] 취소와 출고확정이 같은 행의 조건부 갱신으로 직렬화되는가
- [ ] OMS가 WMS 취소 결과 전에 결제를 취소하지 않는가
- [ ] 결품 시 라인별 실제 출고 수량으로 예약을 정리하는가
- [ ] OMS-WMS 상태 불일치를 매일 검출하는가

## 관련 문서

- [주문 프로세스](../order-sales/order-process.md)
- [WMS 출고 프로세스](../wms/outbound.md)
- [멱등성](./idempotency.md)
- [주문 취소](../order-sales/order-cancel.md)
- [OMS 개요](../order-sales/oms.md)
- [확정 취소](../wms/confirmation-cancel.md)
