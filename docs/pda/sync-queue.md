---
title: 동기화 큐
description: PDA 오프라인 이벤트를 서버에 안정적으로 전송하는 큐 설계
sidebar_label: 동기화 큐
---

# 동기화 큐

## 개념 정의

동기화 큐는 PDA에서 발생한 스캔과 작업 이벤트를 단말 로컬 DB에 먼저 저장하고, 백그라운드 워커가 순서를 지켜 서버로 전송하는 구조입니다. 오프라인 허용 범위와 화면 표시 원칙은 [오프라인 우선](./offline-first.md)에서 다루고, 이 문서는 큐 테이블, 순서 보장, 재전송, 서버 멱등 처리, 충돌 처리를 구체화합니다.

| 개념 | 의미 | 혼동하기 쉬운 점 |
| --- | --- | --- |
| 로컬 큐 | 단말 SQLite의 전송 대기 이벤트 | 화면 진행률의 원천이지만 서버 반영과는 다름 |
| 재전송 | 응답을 받지 못한 같은 이벤트를 다시 보냄 | 새 이벤트를 만드는 것이 아님, `scan_id` 동일 |
| 재처리 | 서버가 거부한 이벤트를 수정 후 다시 보냄 | 원 이벤트는 거부로 종결, 새 `scan_id` 발급 |
| 충돌 | 서버 업무 상태와 맞지 않아 반영 불가 | 네트워크 오류가 아니므로 자동 재전송 금지 |

## 왜 필요한가

큐 없이 스캔마다 API를 직접 호출하면 두 가지 문제가 생깁니다. 응답이 오지 않을 때 작업자에게 "다시 스캔하세요"라고 안내하게 되고, 이미 서버에 반영된 스캔이 한 번 더 들어갑니다. 반대로 실패를 조용히 무시하면 데이터가 사라집니다. 큐는 "단말에 저장된 사실은 언젠가 정확히 한 번 반영된다"를 보장하는 장치이며, 이 보장은 클라이언트 재전송과 서버 멱등 처리가 함께 있어야 성립합니다.

## 큐 상태 설계

```mermaid
stateDiagram-v2
  [*] --> PENDING
  PENDING --> SYNCING: 워커가 배치에 포함
  SYNCING --> SYNCED: 서버 APPLIED 또는 DUPLICATE
  SYNCING --> PENDING: 타임아웃 또는 5xx, 재시도 예약
  SYNCING --> CONFLICT: 서버 업무 충돌
  SYNCING --> FAILED: 4xx 검증 오류
  PENDING --> FAILED: 최대 재시도 초과
  CONFLICT --> RESOLVED: 작업자 또는 관리자 처리
  FAILED --> RESOLVED: 수정 후 새 이벤트로 재처리
  SYNCED --> [*]
  RESOLVED --> [*]
```

| 상태 | 의미 | 다음 행동 |
| --- | --- | --- |
| `PENDING` | 전송 대기 또는 재시도 대기 | `next_retry_at` 이후 워커가 전송 |
| `SYNCING` | 전송 중 | 앱 재시작 시 `PENDING`으로 되돌림 |
| `SYNCED` | 서버 반영 또는 이미 반영됨 확인 | 보관 기간 후 삭제 |
| `FAILED` | 재시도해도 성공할 수 없는 오류 | 작업자 확인 필요 |
| `CONFLICT` | 서버 업무 상태와 충돌 | 충돌 해결 화면 |
| `RESOLVED` | 실패·충돌이 사람 판단으로 종결 | 감사용 보관 |

핵심은 **재시도 가능한 오류와 불가능한 오류를 구분**하는 것입니다. 타임아웃, 연결 실패, 5xx, 429는 같은 이벤트를 다시 보내면 성공할 수 있습니다. 400 검증 오류나 작업 취소 같은 업무 충돌은 몇 번을 보내도 같은 결과이므로 자동 재전송을 멈추고 사람에게 넘깁니다.

## 로컬 큐 테이블

```sql
-- PDA 로컬(SQLite)
CREATE TABLE scan_queue (
  local_seq       INTEGER PRIMARY KEY AUTOINCREMENT, -- 단말 내 발생 순서
  scan_id         TEXT    NOT NULL UNIQUE,           -- PDA-17-20261126-000123
  partition_key   TEXT    NOT NULL,                  -- 순서 보장 단위 (PICKING:10001)
  event_type      TEXT    NOT NULL,                  -- SCAN, SCAN_CANCEL, LOCATION_DONE, SHORT_PICK
  payload         TEXT    NOT NULL,                  -- JSON
  status          TEXT    NOT NULL DEFAULT 'PENDING',
  attempt_count   INTEGER NOT NULL DEFAULT 0,
  next_retry_at   TEXT    NULL,
  last_error_code TEXT    NULL,
  server_result   TEXT    NULL,                      -- APPLIED, DUPLICATE, REJECTED_...
  created_at      TEXT    NOT NULL,
  synced_at       TEXT    NULL
);
CREATE INDEX ix_scan_queue_status ON scan_queue (status, next_retry_at);
CREATE INDEX ix_scan_queue_partition ON scan_queue (partition_key, local_seq);
```

- `scan_id`는 이벤트를 만들 때 한 번 발급하고 재전송에도 바꾸지 않습니다. 형식은 `{device_id}-{yyyymmdd}-{6자리 순번}`이고, 순번은 단말 로컬 DB에 저장된 카운터에서 꺼냅니다. 앱 재설치 시 순번이 초기화되므로 재설치 시점에는 서버에서 마지막 순번을 받아오거나 UUID를 덧붙입니다.
- 스캔 처리와 큐 저장은 하나의 로컬 트랜잭션입니다. 화면 진행률을 올린 뒤 큐 저장이 실패하면 "화면에는 있지만 어디에도 없는" 스캔이 생깁니다.
- `SYNCED` 행은 7일 정도 보관해 서버 반영 여부 분쟁 시 근거로 씁니다.

## 순서 보장

전체 큐를 직렬로 보내면 앞 이벤트 하나가 막힐 때 모든 작업이 멈춥니다. 반대로 완전 병렬이면 "로케이션 완료"가 그 로케이션의 스캔보다 먼저 도착합니다. 그래서 **작업 단위 파티션 안에서만 순서를 보장**합니다.

```text
scan_queue (local_seq 순)
1  PICKING:10001  SCAN           A x1   SYNCED
2  PICKING:10001  SCAN           A x1   PENDING (타임아웃, 재시도 대기)
3  PICKING:10001  SCAN           A x1   PENDING
4  COUNT:18:B-05  SCAN           C x12  PENDING
5  COUNT:18:B-05  LOCATION_DONE  {C:12} PENDING

워커 규칙
- 파티션마다 가장 앞의 미완료 이벤트부터 연속 구간만 배치에 담는다
- PICKING:10001 은 2번이 재시도 대기 중이면 3번도 보내지 않는다
- COUNT:18:B-05 는 독립 파티션이므로 4, 5번을 바로 보낸다
- 한 파티션의 앞 이벤트가 CONFLICT, FAILED 가 되면 그 파티션 전체를 멈춘다
```

서버도 순서를 검증합니다. 이벤트마다 파티션 내 순번(`partition_seq`)을 함께 보내고, 서버는 파티션별 마지막 반영 순번을 저장해 빠진 순번이 있으면 `SYNC_SEQUENCE_GAP`으로 거부합니다. 같은 파티션을 한 단말만 쓰도록 작업 점유를 걸어 두면 파티션 순번은 단말 순번만으로 충분합니다.

## 배치 전송과 재시도

| 항목 | 값 예시 | 이유 |
| --- | --- | --- |
| 배치 크기 | 최대 50건 또는 64KB | 약한 무선에서 요청 하나가 너무 길어지지 않게 |
| 트리거 | 저장 직후, 30초 주기, 네트워크 복구 시 | 실시간성과 배터리 절충 |
| 요청 타임아웃 | 10초 | 무선 음영에서 무한 대기 방지 |
| 재시도 간격 | 5초 → 15초 → 30초 → 60초, 이후 5분 고정 | 서버 장애 시 일제 재시도 완화 |
| 지터 | 간격의 0~20% 무작위 | 교대 시작 시 수백 대 동시 재시도 분산 |
| 최대 시도 | 50회 또는 24시간 | 이후 `FAILED`, 관리자 알림 |

배치 응답은 이벤트별 결과를 돌려줘야 합니다. 배치 전체를 하나의 트랜잭션으로 묶어 하나만 실패해도 전부 롤백하면, 문제 없는 49건이 계속 재전송되면서 실패 1건에 묶입니다. 서버는 이벤트마다 독립적으로 처리하고 결과를 배열로 반환합니다.

```json
{
  "batchId": "PDA-17-B-20261126-0091",
  "results": [
    { "scanId": "PDA-17-20261126-000122", "result": "APPLIED", "serverSeq": 88120 },
    { "scanId": "PDA-17-20261126-000123", "result": "DUPLICATE", "serverSeq": 88117 },
    { "scanId": "PDA-17-20261126-000124", "result": "CONFLICT", "errorCode": "PICK_TASK_CANCELED" }
  ],
  "taskProgress": { "taskId": 10001, "pickedQty": 6, "instructedQty": 10 }
}
```

## 서버 멱등 처리

서버는 이벤트 하나를 다음 순서로 처리합니다. 2~4단계는 하나의 DB 트랜잭션입니다.

1. `scan_logs`에서 `scan_id` 조회. 있으면 저장된 결과를 `DUPLICATE`로 반환하고 끝냅니다.
2. 업무 검증(작업 상태, 지시 수량, 동결 여부).
3. `scan_logs` INSERT와 업무 테이블 갱신(`picked_qty` 등).
4. 커밋. 동시에 같은 `scan_id`가 들어와 유니크 제약 위반이 나면 롤백 후 1단계 결과를 반환합니다.

1단계 조회만으로는 처리 중에 도착한 재전송을 막지 못하므로 최종 방어선은 `scan_logs.scan_id` 유니크 제약이고, 업무 갱신이 같은 트랜잭션에 있어야 유니크 위반 시 수량 증가도 함께 롤백됩니다. 멱등 처리의 일반 원칙은 [멱등성](../integration/idempotency.md)을 따릅니다.

## 충돌 처리

| 충돌 | 예 | 처리 |
| --- | --- | --- |
| 작업 취소·재배정 | 오프라인 중 주문 취소 | 파티션 정지, 작업 화면 잠금, 집은 상품 반납 태스크 |
| 수량 초과 | 다른 단말 반영분으로 한도 초과 | 초과분만 `CONFLICT`, 작업자에게 실물 확인 요청 |
| 기준정보 변경 | 바코드 비활성화, 입수 변경 | 캐시 갱신 후 작업자 확인 시 새 이벤트로 재처리 |
| 상태 선행 | 피킹 완료 후 늦게 도착한 스캔 | 거부, 관리자 판단으로 추가 피킹 또는 폐기 |

충돌은 자동으로 해결하지 않습니다. 서버 값으로 덮거나 단말 값으로 덮는 규칙은 재고 수량에서 위험합니다. 대신 작업자가 이해할 수 있는 문장과 선택지(반납, 재스캔, 관리자 호출)를 보여주고, 선택 결과를 새 이벤트로 남깁니다.

## 개발 체크리스트

- [ ] 스캔 처리와 큐 저장이 하나의 로컬 트랜잭션이다.
- [ ] `scan_id`는 생성 시 한 번만 발급하고 재전송에도 유지한다.
- [ ] 작업 단위 파티션 안에서만 순서를 보장하고, 앞 이벤트가 막히면 그 파티션만 멈춘다.
- [ ] 재시도 가능한 오류와 불가능한 오류를 구분하고 지터가 있는 백오프를 쓴다.
- [ ] 배치 응답은 이벤트별 결과를 반환하고 전체 롤백을 하지 않는다.
- [ ] 서버는 `scan_id` 유니크 제약과 업무 갱신을 같은 트랜잭션으로 처리한다.
- [ ] 미전송 큐가 남은 단말의 로그아웃, 앱 업데이트, 데이터 초기화를 막는다.

## 관련 문서 링크

- [오프라인 우선](./offline-first.md)
- [중복 스캔](./duplicate-scan.md)
- [API 설계](../dev-notes/api-design.md)
- [멱등성](../integration/idempotency.md)
- [재처리](../integration/retry.md)
- [동시성](../dev-notes/concurrency.md)
