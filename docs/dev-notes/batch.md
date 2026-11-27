---
title: 배치
description: 재고 집계, 연동 재시도, 마감 검증을 처리하는 배치 설계 포인트
sidebar_label: 배치
---

# 배치

배치는 정해진 시간이나 조건에 따라 대량 데이터를 처리하는 작업입니다. 유통 시스템에서는 재고 집계, 예약 만료, 연동 재시도, 대사, 마감 검증, 발주 후보 생성에 쓰입니다. 실시간 API가 "한 건을 정확하게" 처리한다면, 배치는 "많은 건을 끝까지, 다시 돌려도 안전하게" 처리하는 것이 목표입니다.

## 실시간 처리와 배치의 구분

| 구분 | 실시간 API | 배치 |
| --- | --- | --- |
| 단위 | 요청 1건 | 수천~수백만 건 |
| 실패 처리 | 요청자에게 즉시 오류 | 실패 건 기록 후 계속 진행, 재처리 |
| 트랜잭션 | 요청 단위 | 청크 단위 |
| 중복 실행 | 멱등키로 방지 | 실행 락과 실행 이력으로 방지 |
| 예 | 출고확정, 주문 취소 | 일 수불 집계, 재고 대사, 월마감 검증 |

업무 상태를 바꾸는 처리는 실시간으로 하고, 그 결과를 모으고 검증하는 처리를 배치로 두는 것이 기본 경계입니다.

이 문서의 SQL 예시는 PostgreSQL 기준입니다(`ON CONFLICT`, `interval`, `now()` 등). 다른 DB에서는 `MERGE`나 `INSERT ... ON DUPLICATE KEY UPDATE`, 날짜 함수로 바꿔 씁니다.

## 유통 시스템의 주요 배치

| 배치 | 주기 | 입력 | 출력 | 실패 시 영향 |
| --- | --- | --- | --- | --- |
| 일 수불 집계 | 매일 02:00 | 전일 `posting_date`의 `stock_ledger` | `stock_daily_summaries` | 보고서 지연 |
| 현재고 대사 | 매일 03:00 | `stock_ledger` 합계, `stock_snapshots` | 차이 목록, 알림 | 재고 오류 발견 지연 |
| 예약 대사 | 매일 03:30 | `stock_reservations` 잔여 합계 | `reserved_qty` 차이 목록 | 가용재고 왜곡 |
| 예약 만료 | 5분마다 | `expires_at` 경과 예약 | 예약 `EXPIRED`, 가용 복구 | 재고 묶임 |
| 연동 재시도 | 1분마다 | `RETRY_WAITING` 메시지 | 재전송 결과 | ERP 실적 지연 |
| 일마감 | 매일 영업 종료 후 | 당일 매출·결제 | [일마감](../settlement-closing/daily-closing.md) 결과 | 정산 지연 |
| 월 재고마감 | 월초 | 월 수불, 전월 기말 | 마감 스냅샷 | 회계 마감 지연 |

## 처리 흐름

```mermaid
flowchart TD
  A["스케줄 기동"] --> B["실행 락 획득"]
  B -->|"실패"| X["이미 실행 중, 종료"]
  B -->|"성공"| C["실행 이력 RUNNING 기록"]
  C --> D["대상 범위 확정"]
  D --> E["청크 조회"]
  E --> F["청크 처리 및 커밋"]
  F --> G["체크포인트 저장"]
  G --> H{"남은 대상 있음"}
  H -->|"예"| E
  H -->|"아니오"| I["결과 검증"]
  I --> J["실행 이력 COMPLETED"]
  J --> K["락 해제"]
```

대상 범위는 시작 시점에 고정합니다. 일 수불 집계라면 "`posting_date = 2026-11-25`이고 `id`가 시작 시점 최대값 이하"처럼 경계를 정해 두어야, 처리 중에 들어온 수불 때문에 결과가 실행마다 달라지지 않습니다.

다만 `id` 상한은 완벽한 경계가 아닙니다. 시퀀스 번호는 INSERT 시점에 발급되고 행은 커밋 시점에 보이므로, 발급 순서와 커밋 순서가 다를 수 있습니다. 트랜잭션 A가 `id = 1001`을 받고 아직 커밋하지 않은 사이 트랜잭션 B가 `id = 1002`를 받아 먼저 커밋하면, 배치가 시작 시점 최대값 1002를 상한으로 잡고 읽을 때 1001은 보이지 않습니다. 이후 1001이 커밋되어도 `id > :last_processed_id` 조건 때문에 다음 실행에서도 빠집니다. 대안은 다음과 같습니다.

| 대안 | 방식 | 적합한 경우 |
| --- | --- | --- |
| 일자 단위 재집계 | 체크포인트 없이 `posting_date` 하루 전체를 다시 집계해 덮어씀 | 일 수불 집계처럼 결과를 통째로 다시 만들 수 있는 배치 |
| 안전 지연 | `created_at`이 현재 시각보다 일정 시간(예: 5분, 가장 긴 트랜잭션보다 길게) 이전인 행만 대상으로 삼음 | 체크포인트로 이어서 처리해야 하는 증분 배치 |
| 처리 표시 | 대상 행에 처리 여부를 기록하고 미처리 행만 조회 | 메시지 재전송처럼 행 단위 상태가 있는 배치 |

일 수불 집계는 아래처럼 일자 단위로 재집계하므로 이 문제가 생기지 않고, `id` 키셋은 대량 이관처럼 대상이 더 이상 늘지 않는 범위에 씁니다.

## 청크 처리

수십만 건을 한 트랜잭션으로 처리하면 언두 로그가 커지고 잠금이 오래 유지되며, 마지막에 실패하면 전부 롤백됩니다. 1,000건 안팎의 청크로 나눠 커밋합니다.

```sql
-- 키셋 방식 청크 조회 (offset 금지)
-- 증분 처리라면 늦게 커밋된 행을 놓치지 않도록 안전 지연 조건을 함께 둠
SELECT id, product_id, warehouse_id, movement_type, qty
  FROM stock_ledger
 WHERE posting_date = :target_date
   AND id > :last_processed_id
   AND id <= :upper_bound_id
   AND created_at < now() - interval '5 minutes'
 ORDER BY id
 LIMIT 1000;
```

| 청크 크기 | 장점 | 단점 |
| --- | --- | --- |
| 작게 (100) | 잠금 짧음, 실패 범위 작음 | 커밋·왕복 오버헤드 |
| 크게 (10,000) | 처리량 높음 | 운영 트랜잭션과 잠금 경합, 재처리 범위 큼 |

운영 시간대 배치는 청크 사이에 휴지를 두거나 복제본에서 대상을 조회합니다. 특정 행이 실패하면 그 행만 실패 목록에 남기고 진행하되, 마감처럼 전체가 맞아야 하는 배치는 한 건이라도 실패하면 결과를 확정하지 않습니다.

## 재시작 가능성과 멱등성

배치는 중간에 죽는다고 가정합니다. 다시 실행했을 때 같은 데이터가 두 번 반영되지 않아야 합니다.

| 방식 | 설명 | 적합한 배치 |
| --- | --- | --- |
| 삭제 후 재생성 | 대상 범위 결과를 지우고 다시 만듦 | 일 집계 (특정 일자 전체 재계산) |
| UPSERT | 키 기준으로 덮어씀 | 일 집계, 대사 결과 |
| 체크포인트 이어서 | 마지막 처리 `id` 이후부터 | 대량 이관, 연동 재전송 |
| 처리 표시 | 대상 행에 처리 상태 기록 | 예약 만료, 메시지 재시도 |

일 수불 집계는 일자 단위 UPSERT가 가장 단순합니다(PostgreSQL `ON CONFLICT` 예시).

```sql
INSERT INTO stock_daily_summaries
       (summary_date, product_id, warehouse_id, movement_type, qty, ledger_count)
SELECT posting_date, product_id, warehouse_id, movement_type, SUM(qty), COUNT(*)
  FROM stock_ledger
 WHERE posting_date = :target_date
 GROUP BY posting_date, product_id, warehouse_id, movement_type
ON CONFLICT (summary_date, product_id, warehouse_id, movement_type)
DO UPDATE SET qty = EXCLUDED.qty,
              ledger_count = EXCLUDED.ledger_count;
```

이 방식은 같은 일자를 몇 번 돌려도 결과가 같습니다. 다만 수불이 모두 취소되어 사라진 조합은 남으므로, 일자 단위로 먼저 삭제하고 INSERT하는 방식을 같은 트랜잭션으로 묶는 편이 더 정확합니다. 지연 동기화로 이미 집계한 날짜에 수불이 추가되면 해당 일자를 재집계 대상으로 표시하고 다음 실행에서 다시 계산합니다. 집계 구조는 [기초재고와 기말재고](../inventory/beginning-ending-stock.md)를 참고합니다.

## 중복 실행 방지 락

스케줄러가 여러 서버에 떠 있거나 운영자가 수동 실행을 누르면 같은 배치가 동시에 돕니다. 실행 락은 DB 행으로 두는 것이 가장 단순합니다.

```sql
-- 락 획득: 영향 행 1이면 성공
UPDATE batch_locks
   SET locked_by = :instance_id,
       locked_until = now() + interval '30 minutes'
 WHERE job_name = 'STOCK_DAILY_SUMMARY'
   AND (locked_until IS NULL OR locked_until < now());
```

| 주의점 | 처리 |
| --- | --- |
| 배치가 락 만료 시간보다 오래 걸림 | 청크마다 `locked_until` 연장(하트비트) |
| 서버가 죽어 락이 남음 | 만료 시각 경과 후 다른 인스턴스가 획득 |
| 만료 후 이전 인스턴스가 계속 실행 | 체크포인트 저장 시 `locked_by`가 자신인지 확인 후 중단 |

## 배치 실행 이력 테이블

```sql
CREATE TABLE batch_job_executions (
  id                BIGINT PRIMARY KEY,
  job_name          VARCHAR(60)  NOT NULL,   -- STOCK_DAILY_SUMMARY, STOCK_RECONCILE 등
  job_params        VARCHAR(500) NOT NULL,   -- {"targetDate":"2026-11-25"} 정규화 문자열
  execution_status  VARCHAR(20)  NOT NULL,   -- RUNNING, COMPLETED, FAILED, STOPPED
  trigger_type      VARCHAR(20)  NOT NULL,   -- SCHEDULE, MANUAL, RERUN
  started_at        TIMESTAMP    NOT NULL,
  ended_at          TIMESTAMP    NULL,
  read_count        INT          NOT NULL DEFAULT 0,
  write_count       INT          NOT NULL DEFAULT 0,
  skip_count        INT          NOT NULL DEFAULT 0,  -- 실패 목록으로 넘긴 건수
  last_checkpoint   VARCHAR(100) NULL,       -- 마지막 처리 id 등
  error_message     TEXT         NULL,
  executed_by       VARCHAR(50)  NOT NULL    -- 수동 실행자 또는 SYSTEM
);
CREATE INDEX ix_batch_exec_job ON batch_job_executions (job_name, started_at);

CREATE TABLE batch_locks (
  job_name      VARCHAR(100) PRIMARY KEY,
  locked_by     VARCHAR(60)  NULL,
  locked_until  TIMESTAMP    NULL
);
```

`COMPLETED`라도 `skip_count`가 0이 아니면 알림을 보내고, 실패 건은 별도 테이블(`batch_job_errors`)에 대상 키와 오류를 남겨 재처리 화면에서 선택 재실행할 수 있게 합니다. 수동 재실행은 `trigger_type = 'RERUN'`으로 남겨 감사 추적이 가능해야 합니다.

## 마감·대사 배치의 특수성

| 항목 | 일반 집계 배치 | 마감·대사 배치 |
| --- | --- | --- |
| 부분 성공 | 허용, 실패 건 재처리 | 불허, 전체 성공해야 확정 |
| 대상 데이터 변경 | 재집계로 대응 | 마감 시작 시 기간 잠금 |
| 결과 수정 | 재실행으로 덮어씀 | 재오픈 승인 후 재실행, `closing_audit_logs` 기록 |

월 재고마감은 기간 상태를 `CLOSING`으로 바꿔 새 수불을 막은 뒤, 전월 기말 + 당월 수불 = 당월 기말을 계산하고 현재고 대사가 0건일 때만 `CLOSED`로 확정합니다. 마감 기간은 `closing_periods`, 재오픈과 재실행 이력은 `closing_audit_logs`에 남깁니다. 자세한 절차는 [재고마감](../inventory/stock-closing.md)과 [월마감](../settlement-closing/monthly-closing.md)을 참고합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 같은 배치가 두 번 실행되어 집계 2배 | 다중 인스턴스 스케줄 | 실행 락, UPSERT 방식 |
| 재실행 시 이미 처리한 메시지 재전송 | 체크포인트 없음 | 처리 상태 표시, 멱등키 |
| 자정 직후 배치가 전일 수불 누락 | 지연 동기화 수불 | 재집계 대상 표시, 마감 전 재실행 |
| 키셋 체크포인트 이후 늦게 커밋된 수불 누락 | 시퀀스 발급 순서와 커밋 순서 차이 | `posting_date` 단위 재집계, `created_at` 안전 지연 |
| 배치가 조용히 실패 | 실행 이력·알림 없음 | 실행 이력 테이블, 미완료 감시 알림 |

## 개발 체크리스트

- [ ] 대상 범위를 시작 시점에 고정하는가
- [ ] 청크 단위로 커밋하고 키셋 방식으로 조회하는가
- [ ] `id` 키셋 증분 처리에서 늦게 커밋된 행을 놓치지 않는가(재집계 또는 안전 지연)
- [ ] 같은 파라미터로 다시 실행해도 결과가 같은가
- [ ] 실행 락과 락 만료·하트비트가 있는가
- [ ] 실행 이력과 실패 건 목록이 남고, 실패 시 알림이 가는가
- [ ] 마감 배치는 부분 성공을 허용하지 않는가

## 관련 문서

- [재고마감](../inventory/stock-closing.md)
- [기초재고와 기말재고](../inventory/beginning-ending-stock.md)
- [ERP-WMS 연동](../integration/erp-wms.md)
- [재처리](../integration/retry.md)
- [성능](./performance.md)
- [재고 수불부](../inventory/stock-ledger.md)
