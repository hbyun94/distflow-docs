---
title: 인터페이스 테이블
description: ERP-WMS 같은 기간계 연동에서 인터페이스 테이블을 설계하고 운영하는 방법
sidebar_label: 인터페이스 테이블
---

# 인터페이스 테이블

## 인터페이스 테이블이란?

인터페이스 테이블은 시스템 간 데이터를 주고받기 위해 중간 저장소로 사용하는 테이블입니다. 한 시스템이 송신 테이블에 데이터를 쌓고, 다른 시스템이나 배치가 이를 읽어 처리합니다.

## API 연동과 인터페이스 테이블 연동의 차이

| 구분 | API 연동 | 인터페이스 테이블 연동 |
| --- | --- | --- |
| 처리 방식 | 요청/응답 중심 | 테이블 적재와 배치 처리 |
| 장점 | 즉시성, 명확한 응답 | 대량 처리, 재처리 용이 |
| 단점 | 외부 장애에 민감 | 지연 발생, 상태 관리 필요 |
| 사용 예 | 송장 생성, 실시간 조회 | ERP-WMS 기준정보/실적 연동 |

## ERP-WMS 연동에서 인터페이스 테이블을 쓰는 이유

ERP와 WMS는 처리 속도와 운영 시간이 다를 수 있습니다. ERP가 상품 10만 건을 내려보낼 때 WMS API를 10만 번 호출하기보다 인터페이스 테이블에 적재하고 WMS 배치가 처리하는 방식이 안정적일 수 있습니다. 

## 송신 테이블과 수신 테이블

송신 테이블은 데이터를 보내는 시스템 기준의 발신 큐입니다. 수신 테이블은 받는 시스템이 처리하기 위해 가져온 데이터입니다. 둘을 나누면 송신 성공과 수신 처리 성공을 각각 추적할 수 있습니다.

## 공통 메시지 테이블 DDL

업무별로 테이블을 따로 만들면 운영 화면과 재처리 로직이 테이블 수만큼 늘어납니다. 상태 관리 컬럼은 공통 `interface_messages`에 두고, 본문은 `payload`에 담는 구조가 관리하기 쉽습니다. `interface_messages`의 정식 DDL은 이 문서 한 곳에서 관리하고, [ERP-WMS 연동](./erp-wms.md)·[테이블 설계](../dev-notes/table-design.md) 등 다른 문서는 이 정의를 참조합니다. 재처리 이력은 [재처리](./retry.md)의 `interface_retry_logs`에 남깁니다.

```sql
CREATE TABLE interface_messages (
  id               BIGINT PRIMARY KEY,
  source_system    VARCHAR(30)  NOT NULL,   -- ERP, WMS, OMS
  target_system    VARCHAR(30)  NOT NULL,
  message_type     VARCHAR(50)  NOT NULL,   -- OUTBOUND_CONFIRM, ITEM_MASTER ...
  doc_no           VARCHAR(50)  NOT NULL,   -- 원천 문서번호
  doc_line_no      INT          NOT NULL DEFAULT 0, -- 헤더 단위는 0
  idempotency_key  VARCHAR(100) NOT NULL,   -- OUTBOUND_CONFIRM:OUT-1001
  seq_group        VARCHAR(80)  NOT NULL,   -- 순서 보장 단위 (보통 문서번호)
  payload          JSON         NOT NULL,
  status           VARCHAR(30)  NOT NULL DEFAULT 'READY',
  retry_count      INT          NOT NULL DEFAULT 0,
  next_retry_at    TIMESTAMP    NULL,
  locked_by        VARCHAR(60)  NULL,       -- 처리 중인 워커 식별자
  locked_at        TIMESTAMP    NULL,       -- PROCESSING 진입 시각
  error_code       VARCHAR(50)  NULL,       -- MAPPING_NOT_FOUND, TIMEOUT ...
  error_message    VARCHAR(1000) NULL,
  created_at       TIMESTAMP    NOT NULL,
  processed_at     TIMESTAMP    NULL,
  UNIQUE (target_system, message_type, idempotency_key),
  UNIQUE (target_system, message_type, doc_no, doc_line_no)
);
CREATE INDEX idx_im_poll  ON interface_messages (status, next_retry_at, id);
CREATE INDEX idx_im_seq   ON interface_messages (seq_group, id);
```

`error_code`는 재시도 여부를 가르는 기계용 값, `error_message`는 운영자가 읽는 문장으로 분리합니다.

## 처리 상태값

| 상태 | 의미 |
| --- | --- |
| `READY` | 처리 대기 |
| `PROCESSING` | 처리 중 |
| `SUCCESS` | 처리 성공 |
| `FAILED` | 처리 실패, 사람 조치 필요 |
| `RETRY_WAITING` | 재처리 대기, `next_retry_at` 이후 자동 재시도 |
| `SKIPPED_DUPLICATE` | 중복으로 무시 |
| `IGNORED` | 운영자가 사유를 남기고 수동 종결한 실패 건 |

```mermaid
stateDiagram-v2
  state "처리 대기" as READY
  state "처리 중" as PROCESSING
  state "성공" as SUCCESS
  state "실패" as FAILED
  state "재처리 대기" as RETRY_WAITING
  state "중복 무시" as SKIPPED_DUPLICATE
  state "수동 종결" as IGNORED
  [*] --> READY
  READY --> PROCESSING: 워커 선점
  READY --> SKIPPED_DUPLICATE: 중복 수신
  PROCESSING --> SUCCESS: 처리 완료
  PROCESSING --> RETRY_WAITING: 일시 오류
  PROCESSING --> FAILED: 데이터 오류 또는 최대 재시도 초과
  RETRY_WAITING --> PROCESSING: next_retry_at 경과
  FAILED --> READY: 원인 수정 후 수동 재처리
  FAILED --> IGNORED: 사유 기록 후 수동 종결
  SUCCESS --> [*]
  SKIPPED_DUPLICATE --> [*]
  IGNORED --> [*]
```

타임아웃, 연결 실패, 상대 503, 선행 기준정보 미도착 같은 일시 오류는 `RETRY_WAITING`으로, 매핑 누락, 필수값 누락, 마감된 기간 같은 데이터·업무 규칙 오류는 바로 `FAILED`로 보냅니다. 데이터 오류를 자동 재시도하면 같은 실패만 반복됩니다.

## 아웃박스 패턴

송신 메시지는 업무 데이터와 같은 트랜잭션에서 적재해야 합니다. 출고확정을 커밋한 뒤 별도로 메시지를 넣으면, 그 사이 서버가 죽었을 때 출고는 됐는데 ERP는 영원히 모르는 상태가 됩니다. 반대로 확정 트랜잭션 안에서 ERP를 직접 호출하면 ERP 장애가 창고 작업을 멈춥니다.

```text
BEGIN
  UPDATE outbound_orders SET status = 'CONFIRMED' WHERE outbound_no = 'OUT-1001';
  INSERT INTO stock_ledger (...);                       -- 재고 차감
  INSERT INTO interface_messages (target_system = 'ERP', message_type = 'OUTBOUND_CONFIRM',
         idempotency_key = 'OUTBOUND_CONFIRM:OUT-1001', status = 'READY', ...);
COMMIT
-- 전송은 송신 워커가 별도로 수행
```

수신처가 여러 개면 수신처마다 행을 따로 만듭니다. ERP 전송 실패가 OMS 상태 반영을 막지 않게 하기 위해서입니다.

## 처리 배치와 잠금

워커를 여러 대 띄우면 같은 행을 두 워커가 동시에 집는 문제가 생깁니다. 선점은 조회와 상태 변경을 한 번에 처리합니다.

```sql
-- 1) 대상 선점: 다른 워커가 잡은 행은 건너뜀 (PostgreSQL 기준)
SELECT m.id FROM interface_messages m
 WHERE m.status IN ('READY', 'RETRY_WAITING')
   AND (m.next_retry_at IS NULL OR m.next_retry_at <= NOW())
   -- 같은 seq_group에 아직 끝나지 않은 앞선 메시지가 있으면 건너뜀
   AND NOT EXISTS (
         SELECT 1 FROM interface_messages p
          WHERE p.seq_group = m.seq_group
            AND p.id < m.id
            AND p.status NOT IN ('SUCCESS', 'SKIPPED_DUPLICATE', 'IGNORED'))
 ORDER BY m.id
 LIMIT 200
 FOR UPDATE OF m SKIP LOCKED;

-- 2) 같은 트랜잭션에서 PROCESSING 으로 변경 후 커밋
UPDATE interface_messages
   SET status = 'PROCESSING', locked_by = :worker_id, locked_at = NOW()
 WHERE id IN (:ids);
```

- 선점 트랜잭션은 짧게 끝내고, 실제 처리는 커밋 후 건별 트랜잭션으로 합니다. 200건을 한 트랜잭션으로 처리하면 1건 오류로 199건이 롤백됩니다.
- 결과 반영은 `WHERE id = :id AND locked_by = :worker_id` 조건으로 해서, 복구 배치가 이미 회수한 행을 늦게 끝난 워커가 덮어쓰지 않게 합니다.
- `SKIP LOCKED`가 없는 DB라면 `status = 'READY'` 조건을 건 조건부 UPDATE의 영향 행 수가 1일 때만 처리합니다.
- `NOT EXISTS` 조건이 `seq_group` 순서를 보장합니다. 같은 그룹에서 더 작은 `id`가 `SUCCESS`, `SKIPPED_DUPLICATE`, `IGNORED`가 아니면(`READY`, `PROCESSING`, `RETRY_WAITING`, `FAILED`) 후속 건은 선점하지 않으므로, 그룹별로 가장 오래된 미완료 건만 처리됩니다. 앞선 건이 `FAILED`이면 재처리로 해결될 때까지 후속 건은 대기합니다(앞선 건을 무시 처리하면 `IGNORED`가 되어 후속 건이 진행됩니다. 규칙은 [재처리](./retry.md) 참고). `idx_im_seq (seq_group, id)` 인덱스가 이 조건을 받칩니다.
- 같은 그룹의 두 건이 한 번의 선점에 함께 잡히지 않으므로, 한 워커가 앞선 건을 처리하는 동안 다른 워커가 후속 건을 먼저 처리하는 일도 생기지 않습니다.

## 재처리 방식

실패 건은 에러 메시지를 남기고 재처리 대상이 됩니다. 운영자는 오류 원인을 수정한 뒤 상태를 `READY`로 되돌리거나 재처리 버튼을 눌러 배치가 다시 처리하게 할 수 있습니다. 재시도 간격과 최대 횟수, 수동 재처리 화면은 [재처리](./retry.md)에서 다룹니다.

`PROCESSING`에 10분 이상 머문 건은 워커가 죽은 것으로 보고 복구 배치가 `RETRY_WAITING`으로 되돌립니다. 상대가 이미 처리했을 수 있으므로 재전송은 반드시 같은 멱등키로 합니다.

## 중복 처리 방지

인터페이스 테이블에는 외부 문서 번호, 라인 번호, 시스템 코드 같은 자연 키가 필요합니다. 예를 들어 ERP 출고 요청은 `erp_order_no + erp_order_line_no` 조합으로 unique key를 둘 수 있습니다. 업무 전용 수신 테이블(예: `if_erp_wms_outbound`)을 따로 두더라도 상태 컬럼의 의미는 공통 테이블과 맞춥니다. 유니크 위반이 나면 예외로 끝내지 않고 기존 행을 조회해 `SKIPPED_DUPLICATE` 이력을 남깁니다.

## 에러 메시지 관리

에러는 단순 `FAIL`이 아니라 운영자가 조치 가능한 메시지여야 합니다.

| 나쁜 메시지 | 좋은 메시지 |
| --- | --- |
| `NullPointerException` | `상품 코드 ITEM-001이 WMS 상품 마스터에 없습니다.` |
| `Invalid data` | `거래처 코드 C100이 사용 중지 상태입니다.` |

## 운영에서 장애 추적하는 방법

운영 화면에서는 인터페이스 id, 원문서 번호, 상태, 재시도 횟수, 마지막 오류, 처리 시각을 조회할 수 있어야 합니다. 장애가 발생하면 "어떤 데이터가 어디까지 처리됐는가"를 바로 확인해야 합니다. 모니터링은 상태별 건수, 가장 오래된 `READY` 건의 대기 시간, 최근 1시간 `FAILED` 증가량 세 가지면 대부분의 적체를 잡을 수 있습니다.

`SUCCESS` 건은 90일 정도 보관 후 이력 테이블로 옮기거나 파티션 단위로 삭제해 폴링 비용이 늘지 않게 합니다.

## 예외 상황

| 예외 | 처리 방향 |
| --- | --- |
| 기준정보 누락 | 실패 처리 후 기준정보 보완 |
| 중복 수신 | unique key로 차단하고 기존 결과 반환 |
| 배치 중단 | `PROCESSING` 장기 체류 건 복구 |
| 부분 성공 | 라인별 상태 관리 |
| 늦게 끝난 워커의 결과 덮어쓰기 | `locked_by` 조건부 갱신 |

## 개발 체크리스트

- [ ] 송신 메시지를 업무 트랜잭션 안에서 적재하는가(아웃박스)
- [ ] 멱등키와 문서번호 + 라인번호 유니크 제약이 있는가
- [ ] 워커 선점에 `SKIP LOCKED` 또는 조건부 갱신을 쓰는가
- [ ] 건별 트랜잭션으로 처리해 1건 실패가 전체를 롤백하지 않는가
- [ ] `PROCESSING` 장기 체류 복구 배치가 있는가
- [ ] `error_code`로 재시도 가능 여부를 구분하는가

## 관련 문서

- [ERP-WMS 연동](./erp-wms.md)
- [재처리](./retry.md)
- [멱등성](./idempotency.md)
- [배치](../dev-notes/batch.md)
- [동시성](../dev-notes/concurrency.md)
