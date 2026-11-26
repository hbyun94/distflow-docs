---
title: API 설계
description: ERP, WMS, PDA API를 업무 행위와 상태 전이 중심으로 설계하는 기준
sidebar_label: API 설계
---

# API 설계

유통 시스템 API는 단순 CRUD보다 업무 행위 중심으로 설계하는 편이 안전합니다. 출고확정, 입고확정, 주문취소, 반품검수처럼 하나의 요청이 상태 변경, 재고 수불, 정산, 외부 연동을 함께 일으키는 경우가 많기 때문입니다. 클라이언트도 화면만 있는 것이 아니라 PDA, 외부몰 수집기, ERP 배치, 택배사 콜백이 섞여 있어 재시도와 중복 요청을 기본값으로 가정해야 합니다.

## 기본 원칙

| 원칙 | 설명 |
| --- | --- |
| 행위 중심 | `PATCH status`보다 `POST /confirm`, `POST /cancel`처럼 업무 의도를 드러낸다. |
| 상태 검증 | 서버에서 현재 상태와 요청 가능한 다음 상태를 검증한다. |
| 멱등성 | 중복 요청이 들어와도 같은 결과를 반환한다. |
| 이력 저장 | 누가, 언제, 어떤 사유로 처리했는지 남긴다. |
| 연동 분리 | 외부 시스템 전송 실패가 내부 업무 완료를 무조건 되돌리지 않게 한다. |
| 기준 단위 | 수량은 기준 단위로 주고받고, 단위 코드를 명시한다. |

## 리소스 API와 행위 API

| 구분 | 형태 | 용도 | 예 |
| --- | --- | --- | --- |
| 리소스 API | `GET`, `POST`, `PUT` 컬렉션·단건 | 문서 생성, 조회, 확정 전 수정 | `POST /api/outbounds`, `GET /api/outbounds/{id}` |
| 행위 API | `POST /{리소스}/{id}/{행위}` | 상태 전이와 부수 효과가 있는 처리 | `POST /api/outbounds/{id}/confirm` |

상태 컬럼을 직접 바꾸는 `PATCH /api/outbounds/{id}` 형태로 `{"status": "CONFIRMED"}`를 받으면 서버는 어떤 업무가 일어났는지 추론해야 합니다. 확정은 수불 기록, 예약 소진, ERP 실적 전송이 함께 일어나는 처리이므로 별도 엔드포인트로 분리해 권한, 검증, 감사 로그를 행위 단위로 관리합니다. 행위 API는 본문에 행위에 필요한 값(확정 수량, 취소 사유)만 받고, 상태값은 받지 않습니다.

| API | 허용 이전 상태 | 결과 상태 | 부수 효과 |
| --- | --- | --- | --- |
| `POST /api/orders/{id}/cancel` | `PAID`, `RESERVED` | `CANCELED` | 예약 해제, 환불 요청 |
| `POST /api/outbounds/{id}/confirm` | `PACKED` | `CONFIRMED` | `OUTBOUND_CONFIRM` 수불, 예약 소진, ERP 실적 |
| `POST /api/inbounds/{id}/confirm` | 검수 완료 | 확정 | `INBOUND_CONFIRM` 수불, 발주 잔량 갱신 |
| `POST /api/outbounds/{id}/confirm-cancel` | `CONFIRMED` | `CANCEL_REQUESTED` | 승인 후 역수불 |
| `POST /api/returns/{id}/inspect` | `ARRIVED` | `INSPECTED` | 등급별 `RETURN_INBOUND` |
| `POST /api/interfaces/{id}/retry` | `FAILED`, `RETRY_WAITING` | `READY` | 재시도 횟수 증가 |

상태값은 [주문 상태](../order-sales/order-status.md), [WMS 출고 프로세스](../wms/outbound.md), [상태 설계](./status-design.md)를 따릅니다.

## 처리 흐름

```mermaid
flowchart LR
  A["요청 수신"] --> B["인증 및 권한"]
  B --> C["멱등키 조회"]
  C -->|"이미 처리"| R["저장된 응답 반환"]
  C -->|"신규"| D["현재 상태 검증"]
  D --> E["업무 데이터와 수불 처리"]
  E --> F["상태 이력 저장"]
  F --> G["아웃박스 메시지 생성"]
  G --> H["커밋 후 응답"]
```

E부터 G까지는 하나의 트랜잭션입니다. ERP나 택배사 호출은 트랜잭션 안에서 하지 않고 `interface_messages`에 `READY`로 저장한 뒤 별도 워커가 전송합니다. 외부 전송이 실패해도 출고확정 자체는 성공으로 응답하고, 연동 상태는 별도 필드(`erp_sync_status`)로 보여줍니다.

## 멱등키

쓰기 API는 `Idempotency-Key` 헤더를 받습니다. 서버는 키, 요청 본문 해시, 처리 결과를 저장하고 같은 키가 다시 오면 저장된 응답을 그대로 돌려줍니다.

```http
POST /api/outbounds/OB-20261126-0042/confirm
Idempotency-Key: OB-CONFIRM-OB-20261126-0042-1
Content-Type: application/json
```

| 상황 | 응답 |
| --- | --- |
| 처음 요청 | 처리 후 200, 결과 저장 |
| 같은 키, 같은 본문 | 저장된 200 응답 재반환 (재처리 없음) |
| 같은 키, 다른 본문 | 409 `IDEMPOTENCY_KEY_REUSED` |
| 같은 키가 아직 처리 중 | 409 `REQUEST_IN_PROGRESS`, 클라이언트는 잠시 후 재시도 |
| 이전 요청이 검증 오류로 실패 | 저장된 4xx 재반환, 수정 후에는 새 키 사용 |

키는 클라이언트가 업무 의미로 만듭니다. 화면 버튼은 화면 진입 시 생성한 UUID를, PDA는 작업 ID와 기기 시퀀스를, 연동은 원천 시스템의 문서 번호와 차수를 씁니다. 저장 기간은 재시도 가능 기간보다 길게(예: 7일) 두고, DB 유니크 제약을 마지막 방어선으로 둡니다. 세부 규칙은 [멱등성](../integration/idempotency.md)을 참고합니다.

## 에러 코드 체계

HTTP 상태는 분류만 표현하고, 업무 판단은 `code`로 합니다. 클라이언트는 메시지 문자열이 아니라 코드로 분기합니다.

| HTTP | 분류 | code 예시 | 재시도 |
| --- | --- | --- | --- |
| 400 | 요청 형식 오류 | `INVALID_REQUEST`, `INVALID_UNIT` | 불가 |
| 403 | 권한 | `FORBIDDEN_WAREHOUSE` | 불가 |
| 404 | 대상 없음 | `OUTBOUND_NOT_FOUND` | 불가 |
| 409 | 상태·동시성 충돌 | `INVALID_STATUS_TRANSITION`, `CONCURRENT_MODIFICATION`, `REQUEST_IN_PROGRESS` | 최신 상태 조회 후 판단 |
| 422 | 업무 규칙 위반 | `STOCK_INSUFFICIENT`, `CANCEL_QTY_EXCEEDED`, `PERIOD_CLOSED` | 불가 |
| 503 | 일시 장애 | `TEMPORARILY_UNAVAILABLE` | 지수 백오프 재시도 |

```json
{
  "code": "INVALID_STATUS_TRANSITION",
  "message": "출고 상태가 PICKING이라 확정할 수 없습니다.",
  "detail": {
    "outboundId": "OB-20261126-0042",
    "currentStatus": "PICKING",
    "allowedFrom": ["PACKED"]
  },
  "traceId": "8f3c2a71e0b94d1a"
}
```

`traceId`는 서버 로그와 연동 메시지 로그를 잇는 키입니다. 운영자가 PDA 화면의 오류를 캡처해 문의하면 이 값으로 바로 추적할 수 있어야 합니다.

## 부분 성공 응답

여러 라인을 한 번에 처리하는 요청(일괄 출고확정, 여러 주문 일괄 취소)은 전부 성공 아니면 전부 실패로 할지, 라인별 결과를 줄지 먼저 정합니다.

| 방식 | 적합한 경우 | 응답 |
| --- | --- | --- |
| 전체 원자 처리 | 한 문서의 라인들 (출고 1건의 라인 5개) | 하나라도 실패하면 전체 롤백, 4xx |
| 항목별 처리 | 서로 독립된 문서 여러 건 (송장 300건 일괄 출력) | 200 + 항목별 결과 |

항목별 처리는 항목마다 별도 트랜잭션으로 실행하고, 전체 HTTP 상태는 200으로 두되 요약과 항목 결과를 함께 돌려줍니다. 207 상태를 쓰는 방법도 있지만 클라이언트 라이브러리 처리가 번거로워 200 + `summary`를 많이 씁니다.

```json
{
  "summary": { "requested": 3, "succeeded": 2, "failed": 1 },
  "results": [
    { "outboundId": "OB-0041", "status": "SUCCEEDED" },
    { "outboundId": "OB-0042", "status": "SUCCEEDED" },
    { "outboundId": "OB-0043", "status": "FAILED", "code": "INVALID_STATUS_TRANSITION" }
  ]
}
```

일괄 요청 전체에 멱등키 하나를 쓰면 재시도 시 이미 성공한 항목이 다시 처리되지 않도록 항목별 멱등키(`{배치키}:{outboundId}`)를 서버가 파생해 저장합니다.

## 페이지네이션

| 방식 | 장점 | 단점 | 사용처 |
| --- | --- | --- | --- |
| offset/limit | 페이지 번호 이동 가능 | 깊은 페이지일수록 느림, 중간 INSERT 시 중복·누락 | 운영 화면 목록 |
| 커서(키셋) | 일정한 성능, 누락 없음 | 임의 페이지 이동 불가 | 수불부 조회, 연동 증분 조회 |

수불부나 연동 메시지처럼 계속 쌓이는 데이터를 외부 시스템이 증분으로 가져가는 API는 반드시 커서 방식으로 만듭니다.

```http
GET /api/stock-ledger?warehouseId=WH-01&postingDateFrom=2026-11-01&limit=500&after=987654
```

```json
{
  "items": [ { "id": 987655, "movementType": "OUTBOUND_CONFIRM", "qty": -2 } ],
  "nextCursor": "988154",
  "hasMore": true
}
```

정렬 키는 유일해야 합니다. `occurred_at`만으로 정렬하면 같은 시각의 행이 페이지 경계에서 빠지므로 `(occurred_at, id)` 또는 `id`를 씁니다.

## 버전 관리

URL에 주 버전(`/api/v1/...`)을 두고, 하위 호환이 깨지는 변경에만 버전을 올립니다.

| 변경 | 호환 여부 | 처리 |
| --- | --- | --- |
| 응답 필드 추가 | 호환 | 그대로 배포, 클라이언트는 모르는 필드 무시 |
| 선택 요청 필드 추가 | 호환 | 기본값 정의 |
| 필드 이름·타입 변경, 필수 필드 추가 | 비호환 | 새 버전, 구버전 병행 운영 |
| 상태값 추가 | 주의 | 클라이언트가 모르는 상태를 처리하도록 사전 합의 |

PDA 앱은 현장 기기 업데이트가 늦어 구버전이 몇 주씩 남습니다. 서버는 최소 두 개 주 버전을 병행하고, 요청 헤더의 앱 버전을 로그에 남겨 구버전 사용 기기를 파악한 뒤 종료합니다.

## PDA API 기준

PDA API는 네트워크 재시도와 중복 스캔이 빈번합니다. 요청에는 작업 ID, 스캔 대상, 스캔 시각, 기기 ID, 멱등 키를 포함합니다.

```json
{
  "taskId": "PICK-1001",
  "scanCode": "8801234567890",
  "deviceId": "PDA-17",
  "scannedAt": "2026-06-16T09:12:30+09:00",
  "idempotencyKey": "PICK-1001-8801234567890-001"
}
```

응답은 작업 화면을 다시 그릴 수 있도록 현재 진행 수량(`pickedQty`, `remainingQty`)을 함께 돌려줍니다. 오프라인으로 쌓인 이벤트는 배치 업로드 API로 보내고, 서버는 이벤트별 결과를 부분 성공 형식으로 돌려줍니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 같은 확정이 두 번 반영 | 타임아웃 후 재시도 | 멱등키 + 수불 유니크 키 |
| 화면은 성공, 이력 없음 | 이력 저장을 별도 트랜잭션으로 처리 | 상태 변경과 이력을 같은 트랜잭션에 |
| 외부 연동 실패로 확정 롤백 | 트랜잭션 안 외부 호출 | 아웃박스 + 별도 연동 상태 |
| 버튼은 막혔는데 상태 위반 | API 상태 검증 누락 | 허용 상태를 서버에서 검증 |
| 목록 조회 중복·누락 | offset 페이징 중 데이터 증가 | 커서 페이징 |
| 마감 기간 수불 요청 | 지연 동기화 | 422 `PERIOD_CLOSED`, 당월 보정 안내 |

## 개발 체크리스트

- [ ] 상태 전이는 행위 API로만 가능하고 상태값을 직접 받지 않는가
- [ ] 모든 쓰기 API가 `Idempotency-Key`를 받고 본문 해시를 비교하는가
- [ ] 에러 응답에 업무 `code`와 `traceId`가 있는가
- [ ] 일괄 처리 API의 원자성 정책과 항목별 결과 형식이 정해져 있는가
- [ ] 증분 조회 API가 커서 페이징을 쓰는가
- [ ] 외부 연동은 커밋 후 아웃박스로 처리하는가
- [ ] 구버전 PDA 앱의 사용 현황을 추적할 수 있는가

## 관련 문서

- [상태 설계](./status-design.md)
- [테이블 설계](./table-design.md)
- [오프라인 우선](../pda/offline-first.md)
- [멱등성](../integration/idempotency.md)
- [동시성](./concurrency.md)
- [인터페이스 테이블](../integration/interface-table.md)
