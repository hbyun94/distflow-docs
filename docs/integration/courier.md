---
title: 택배사 연동
description: 송장 발급·취소, 집화, 배송 추적, 회수 접수를 택배사 시스템과 주고받는 연동 설계
sidebar_label: 택배사 연동
---

# 택배사 연동

택배사 연동은 송장 발급·취소, 집화, 배송 추적, 회수(반품) 접수를 외부 택배사 시스템과 주고받는 기능입니다. 배송 상태는 내부 시스템만으로 알 수 없으므로 택배사 상태를 받아 고객 안내, 운영 추적, 배송비 정산에 사용합니다.

| 연동 기능 | 방향 | 방식 | 시점 |
| --- | --- | --- | --- |
| 송장 발급 | 내부 → 택배사 | API (대역 방식이면 내부 채번) | 패킹 완료 전후 |
| 송장 취소 | 내부 → 택배사 | API | 집화 전 출고 취소 |
| 집화 | 택배사 → 내부 | 추적 이벤트 | 기사 수거 |
| 배송 추적 | 택배사 → 내부 | 폴링 배치 또는 웹훅 | 배송 중 수시 |
| 회수 접수 | 내부 → 택배사 | API | 반품 접수 |

## 업무 흐름

```mermaid
sequenceDiagram
  participant TMS
  participant ADP as 택배사 어댑터
  participant CR as 택배사
  TMS->>ADP: 송장 발급 요청(shipment_no)
  ADP->>CR: 접수 API 호출
  CR-->>ADP: 송장번호
  ADP-->>TMS: WAYBILL_CREATED
  CR->>ADP: 추적 이벤트(웹훅 또는 폴링)
  ADP->>ADP: 원본 저장, 표준 상태 매핑
  ADP-->>TMS: PICKED_UP, IN_TRANSIT, DELIVERED
```

송장 발급과 배송 추적은 TMS가 담당하고, WMS는 출고확정·박스 정보를 TMS에 넘깁니다. 배송(`shipments`) 상태는 `WAYBILL_CREATED` → `PICKED_UP`(집화) → `IN_TRANSIT` → `OUT_FOR_DELIVERY` → `DELIVERED`이고, 예외로 `DELIVERY_FAILED`, `RETURNED_TO_SENDER`(출고지 반송)가 있습니다. 상세 흐름은 [배송 프로세스](../delivery-return/delivery-process.md)를 따릅니다.

여기서 `IN_TRANSIT`은 택배 간선 이동을 뜻하는 배송 상태입니다. 창고 간 이동 중인 재고를 뜻하는 재고 상태(`stock_status`)의 `IN_TRANSIT`과는 다른 축이므로 같은 값으로 묶어 조회하지 않습니다.

## 다중 택배사 어댑터 구조

택배사마다 인증, 요청 형식, 상태 코드, 오류 응답이 다릅니다. 업무 코드는 공통 인터페이스만 호출하고 택배사별 차이는 어댑터에 가둡니다.

```text
CourierAdapter
  issueWaybill(shipment)      -> waybill_no
  cancelWaybill(waybill_no)
  requestPickup(returnOrder)  -> waybill_no
  fetchTracking(waybill_nos)  -> raw events
  parseWebhook(body)          -> raw events
  mapStatus(raw_code)         -> 표준 상태
```

택배사 추가는 어댑터와 상태 매핑 데이터만 추가하면 되도록 합니다. 출고지·고객별 택배사 선택 규칙은 어댑터 밖에서 결정합니다.

## 상태 코드 매핑

택배사 원본 코드는 그대로 저장하고 표준 상태는 매핑 테이블로 변환합니다. 코드를 하드코딩하면 택배사가 코드를 추가할 때마다 배포해야 합니다.

| 택배사 코드 | 원본 의미 | 표준 상태 | 순서값 |
| --- | --- | --- | --- |
| `11` | 집화처리 | `PICKED_UP` | 30 |
| `20` | 간선 상차 | `IN_TRANSIT` | 40 |
| `82` | 배송 출발 | `OUT_FOR_DELIVERY` | 50 |
| `91` | 배달 완료 | `DELIVERED` | 90 |
| `95` | 미배달(수취인 부재) | `DELIVERY_FAILED` | 60 |
| `96` | 반송 완료(출고지 도착) | `RETURNED_TO_SENDER` | 80 |

매핑에 없는 코드는 `UNMAPPED`로 이력만 저장하고 알림을 보냅니다. 버리면 실제 배송 완료를 놓칠 수 있습니다.

## 배송 추적: 폴링 vs 웹훅

| 구분 | 폴링 배치 | 웹훅 |
| --- | --- | --- |
| 지연 | 배치 주기(예: 30분) | 수 초 |
| 부하 | 미완료 송장 수에 비례 | 이벤트 수에 비례 |
| 누락 위험 | 낮음 | 수신 장애 시 유실 |
| 운영 | 호출 한도(rate limit) 관리 | 서명 검증, 재전송 처리 |

실무에서는 웹훅을 주 경로로 쓰고, 출고 후 N시간 동안 이벤트가 없는 송장은 폴링으로 보완합니다. 폴링 대상은 끝 상태(`DELIVERED`, `RETURNED_TO_SENDER`)가 아니면서 발급 후 14일 이내인 송장으로 한정합니다.

## 이벤트 순서 역전 처리

택배사 이벤트는 순서대로 오지 않습니다. `DELIVERED` 이후 늦게 도착한 `IN_TRANSIT`이 최신 상태를 덮으면 고객에게 "배송 중"이 다시 보입니다.

- 모든 이벤트는 [배송 추적](../delivery-return/delivery-tracking.md) 이력에 원본 그대로 저장합니다.
- 최신 상태는 순서값이 현재보다 클 때만 갱신합니다. 같으면 `event_at`이 늦은 쪽을 씁니다.
- `DELIVERY_FAILED` 후 재배송처럼 순서값이 낮아지는 정상 흐름은 허용 전이 목록으로 예외 처리합니다.

## 송장 번호 대역 관리

일부 택배사는 송장 번호 대역을 미리 받아 내부에서 채번하고, 접수 데이터는 나중에 파일이나 API로 보냅니다.

- 대역은 `waybill_ranges(courier_code, start_no, end_no, next_no)`로 관리하고 `SELECT ... FOR UPDATE`로 채번합니다.
- 잔여량이 20% 이하이면 추가 대역을 요청하도록 알림을 둡니다.
- 체크디지트가 있는 택배사는 채번 시 검증합니다.
- 취소된 송장 번호는 재사용하지 않습니다.

## DB 설계

```sql
CREATE TABLE waybills (
  id               BIGINT PRIMARY KEY,
  courier_code     VARCHAR(20)  NOT NULL,
  waybill_no       VARCHAR(40)  NOT NULL,
  shipment_id      BIGINT       NOT NULL,      -- 박스/배송 단위
  waybill_type     VARCHAR(20)  NOT NULL,      -- OUTBOUND, RETURN_PICKUP
  delivery_status  VARCHAR(30)  NOT NULL,      -- 표준 상태(WAYBILL_CREATED ... DELIVERED, DELIVERY_FAILED, RETURNED_TO_SENDER)
  status_seq       INT          NOT NULL DEFAULT 0,
  last_raw_code    VARCHAR(20)  NULL,
  last_event_at    TIMESTAMP    NULL,
  request_key      VARCHAR(80)  NOT NULL,      -- 발급 멱등키
  issued_at        TIMESTAMP    NOT NULL,
  canceled_at      TIMESTAMP    NULL,
  UNIQUE (courier_code, waybill_no),
  UNIQUE (request_key)
);

CREATE TABLE delivery_tracking_events (
  id               BIGINT PRIMARY KEY,
  courier_code     VARCHAR(20)  NOT NULL,
  waybill_no       VARCHAR(40)  NOT NULL,
  raw_status_code  VARCHAR(20)  NOT NULL,      -- 택배사 원본 코드
  raw_payload      JSON         NOT NULL,
  mapped_status    VARCHAR(30)  NOT NULL,      -- UNMAPPED 포함
  event_at         TIMESTAMP    NOT NULL,      -- 택배사 발생 시각
  location_name    VARCHAR(100) NULL,
  received_at      TIMESTAMP    NOT NULL,
  UNIQUE (courier_code, waybill_no, raw_status_code, event_at)
);
CREATE INDEX idx_dte_waybill ON delivery_tracking_events (waybill_no, event_at);
```

추적 이벤트의 유니크 키 덕분에 폴링과 웹훅이 같은 이벤트를 두 번 넣어도 한 건만 남습니다.

## API 예시

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| POST | `/api/shipments/{shipmentNo}/waybills` | 송장 발급 |
| DELETE | `/api/waybills/{waybillNo}` | 송장 취소 |
| POST | `/api/returns/{returnNo}/pickup` | 회수 접수 |
| POST | `/webhooks/couriers/{courierCode}` | 추적 이벤트 수신 |

```http
POST /api/shipments/SHP-1001-1/waybills
Idempotency-Key: WAYBILL:SHP-1001-1

{ "courierCode": "CR01", "boxCount": 1, "weightKg": 2.4 }
```

```json
{ "waybillNo": "612345678901", "courierCode": "CR01", "status": "WAYBILL_CREATED" }
```

웹훅은 서명을 검증한 뒤 원본 저장까지만 동기로 처리하고 즉시 200을 응답합니다. 상태 반영은 비동기로 처리해 택배사의 재전송 폭주를 막습니다.

## 응답 지연·실패·재시도·멱등성

택배사 API는 응답 지연과 실패가 잦으므로 모든 요청·응답을 로그로 남기고 [재처리](./retry.md) 정책을 둡니다.

- 송장 발급은 `shipment_id` 기반 멱등키로 보냅니다. 타임아웃 후 재시도 시 택배사에 이미 접수됐을 수 있으므로, 재요청 전에 조회 API로 기존 송장을 확인합니다([멱등성](./idempotency.md)).
- 타임아웃은 짧게(예: 5초), 재시도는 지수 백오프로 최대 3회 후 운영자 큐로 넘깁니다.
- 택배사 장애가 길면 출고를 멈추지 않도록 대역 채번 또는 대체 택배사 전환을 준비합니다.

## 예외 상황

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 송장 중복 발급 | 타임아웃 후 재요청 | 멱등키, 재요청 전 조회 |
| 집화 후 송장 취소 요청 | 출고 취소가 늦음 | 취소 거부, 반품 회수로 전환 |
| 매핑 없는 상태 코드 | 택배사 코드 추가 | `UNMAPPED` 저장, 알림 |
| 배송완료 후 이전 이벤트 | 이벤트 순서 역전 | 이력만 저장, 상태 유지 |
| 장기 미집화 | 라벨 미부착, 누락 | 발급 후 24시간 무이벤트 건 알림 |
| 회수 실패 | 고객 부재 | 재회수 접수, 반품 상태 유지 |

## 개발 체크리스트

- [ ] 송장은 `courier_code + waybill_no` 유니크로 관리하는가
- [ ] 원본 상태 코드와 페이로드를 별도 저장하는가
- [ ] 상태 매핑이 코드가 아닌 데이터로 관리되는가
- [ ] 순서값 기반으로 최신 상태 역행을 막는가
- [ ] 웹훅 서명 검증과 폴링 보완이 있는가
- [ ] 발급 요청에 멱등키와 타임아웃·재시도 정책이 있는가
- [ ] 송장 대역 잔여량 알림이 있는가

## 관련 문서

- [배송 프로세스](../delivery-return/delivery-process.md)
- [송장](../delivery-return/invoice-waybill.md)
- [배송 추적](../delivery-return/delivery-tracking.md)
- [TMS](../delivery-return/tms.md)
- [반품 프로세스](../delivery-return/return-process.md)
- [멱등성](./idempotency.md)
- [재처리](./retry.md)
