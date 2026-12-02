---
title: 확정 취소
description: WMS 확정 이후 취소가 필요한 경우와 재고 복구 원칙
sidebar_label: 확정 취소
---

# 확정 취소

확정 취소는 이미 입고확정, 출고확정, 이동확정, 조정확정된 작업을 되돌리는 절차입니다. 단순 상태 변경이 아니라 재고 원장, 로케이션 재고, ERP 실적, 정산 후보를 함께 되돌려야 하며, **원거래를 삭제하지 않고 반대 방향의 취소 거래(역분개)를 추가**하는 것이 원칙입니다.

| 구분 | 확정 전 취소 | 확정 취소 | 반품 |
| --- | --- | --- | --- |
| 대상 | 지시·작업 중 문서 | 확정되어 원장이 생긴 문서 | 실물이 이미 고객·공급사에게 넘어간 거래 |
| 재고 처리 | 할당 해제, 작업중 재고 원위치 | 역수불 생성 | 반품 입고 후 검수 결과로 반영 |
| ERP 영향 | 없음 | 취소 실적 전송 | 매출·매입 반품 전표 |
| 예시 | 피킹 전 출고 지시 취소 | 입고 수량 오입력 정정 | 배송 완료 후 고객 반품 |

## 왜 필요한가

현장에서는 오스캔, 수량 착오, 잘못된 입고 문서 선택, 출고확정 후 상차 누락이 생깁니다. 취소 기능이 없으면 운영자는 임의 재고 조정이나 DB 직접 수정으로 문제를 덮게 되고, 그 결과 수불부와 ERP 실적이 서로 다른 이야기를 하게 됩니다. 반대로 취소를 너무 쉽게 열어두면 마감된 매입·매출이 흔들립니다. 그래서 **취소 가능 조건**을 명확히 정하는 것이 이 기능의 핵심입니다.

## 취소 가능 조건

```mermaid
flowchart TD
  A["확정 취소 요청"] --> B{"재고 마감된 기간?"}
  B -->|"예"| Z1["취소 불가, 당월 보정 거래로 안내"]
  B -->|"아니오"| C{"후속 거래 존재?"}
  C -->|"예"| Z2["후속 거래 먼저 취소"]
  C -->|"아니오"| D{"재고 복구·차감 가능?"}
  D -->|"아니오"| Z3["취소 불가, 재고 부족"]
  D -->|"예"| E{"ERP 전송 상태"}
  E -->|"미전송"| F["역분개 + 취소 메시지를 원메시지와 같은 seq_group으로 적재"]
  E -->|"전송 완료"| G["역분개 + ERP 취소 실적 전송"]
  E -->|"ERP 정산 확정"| Z4["취소 불가, ERP 반품·조정으로 처리"]
```

| 검증 항목 | 입고확정 취소 | 출고확정 취소 |
| --- | --- | --- |
| 마감 | 입고일이 속한 월 재고마감 전 | 출고일이 속한 월 재고마감 전 |
| 재고 | 취소 수량만큼 해당 로케이션에 남아 있어야 함 (이미 출고됐으면 불가) | 실물이 창고 안에 있어야 함 (상차 전, 택배 미집화) |
| 후속 거래 | 해당 입고분으로 이동·출고·실사 조정이 없어야 함 | 송장 집화 스캔, 배송 출발 이벤트가 없어야 함 |
| 연동 | ERP 매입 전표가 매입 정산 확정 전 | ERP 매출 전표가 세금계산서 발행 전 |
| 권한 | 센터 관리자 | 센터 관리자 + 출고 취소 사유 필수 |

입고확정 취소 시 "로케이션에 남아 있어야 한다"는 조건이 특히 중요합니다. 100EA 입고 후 30EA가 이미 출고됐는데 입고 전체를 취소하면 로케이션 재고가 -30이 됩니다. 이 경우 전체 취소가 아니라 **70EA 부분 취소 + 원인 조사** 또는 수량 보정 거래로 처리합니다.

## 역분개 방식

```text
원거래: 입고확정 INB-2611-0012, 상품 A, 로케이션 A-03-2-05
  ledger #8801  INBOUND_CONFIRM  +120  source=INB-2611-0012

실제 입고는 117EA였음 (3EA 오입력) → 두 가지 방식

방식 1. 전체 취소 후 재확정
  ledger #9120  INBOUND_CANCEL   -120  reversal_of_ledger_id=8801
  ledger #9121  INBOUND_CONFIRM  +117  source=INB-2611-0012 (재확정 차수 2)
  ERP: 매입 취소 120EA, 매입 117EA (전표 2건 추가)

방식 2. 차이분 부분 취소
  ledger #9120  INBOUND_CANCEL     -3  reversal_of_ledger_id=8801
  ERP: 매입 취소 3EA (전표 1건)

결과 현재고는 두 방식 모두 117EA
```

| 방식 | 장점 | 단점 | 적합한 경우 |
| --- | --- | --- | --- |
| 전체 취소 후 재확정 | 원거래와 정정 거래가 깔끔하게 1:1 | ERP 전표가 많아지고, 그 사이 재고가 순간적으로 0 이하가 될 수 있음 | 상품·공급사 자체가 잘못된 경우 |
| 차이분 부분 취소 | 재고 영향 최소, 전표 적음 | 원거래 라인별 누적 취소 수량 관리 필요 | 수량만 틀린 경우 |

어느 방식이든 취소 수불은 `reversal_of_ledger_id`로 원수불을 가리키고, **원수불 1건에 대한 누적 취소 수량이 원수량을 넘지 않도록** 검증합니다. 출고확정 취소는 `OUTBOUND_CANCEL`로 출고 로케이션이 아니라 **출고 대기장(`OUTBOUND_STAGE`) 또는 원 피킹 로케이션**에 재고를 복구하며, 실물 위치에 맞게 선택합니다. 이후 정상 위치로의 복귀는 [재고 이동](./inventory-move.md)으로 처리합니다.

## 상태 설계

확정 취소는 원문서(입고·출고)의 상태를 바로 바꾸지 않고, 별도의 확정 취소 문서(`confirmation_cancels`)로 진행합니다. 원문서는 역분개가 끝날 때까지 `CONFIRMED`를 유지합니다.

```mermaid
stateDiagram-v2
  [*] --> REQUESTED
  REQUESTED --> APPROVED: 승인
  REQUESTED --> REJECTED: 반려
  APPROVED --> COMPLETED: 역분개 완료
  REJECTED --> [*]
  COMPLETED --> [*]
```

| 대상 | 상태 변화 |
| --- | --- |
| 확정 취소 문서 `confirmation_cancels.cancel_status` | `REQUESTED` → `APPROVED` → `COMPLETED`, 반려 시 `REJECTED` |
| 원문서(전체 취소) | `CONFIRMED` → 역분개 완료 시 `CANCELED` |
| 원문서(부분 취소) | `CONFIRMED` 유지, 라인의 `canceled_qty`만 증가 |

출고 상태의 `CANCEL_REQUESTED`는 출고확정 전(피킹~패킹) 취소에만 쓰므로 확정 취소에는 쓰지 않습니다. ERP 연동 상태는 업무 상태와 별도로 `erp_sync_status`에서 관리합니다.

## 마감 이후와 ERP 연동 후 취소

| 시점 | 처리 방식 |
| --- | --- |
| 당일, ERP 미전송 | 역분개 후 취소 메시지를 원메시지와 같은 `seq_group`으로 적재. 원메시지 상태는 바꾸지 않고(메시지 상태에 `CANCELED` 없음) ERP가 원거래 → 취소 순서로 처리 |
| ERP 전송 완료, 정산 전 | 역분개 + ERP 취소 실적 전송. 멱등키는 `INBOUND_CANCEL:{inbound_no}:{seq}` |
| ERP 매입·매출 정산 확정 후 | WMS 확정 취소 불가. 입고는 공급사 반품, 출고는 고객 반품 또는 ERP 조정 전표로 처리 |
| 재고마감 이후 | 원거래 월로 소급하지 않음. 당월 날짜로 보정 거래 생성(입고 수량 오류는 당월 `posting_date`의 `INBOUND_CANCEL` 역수불 + 발주 누계·매입 보정, 그 밖에는 조정 또는 반품), 사유에 원문서 번호 기록 |

마감 이후 보정을 원거래 월로 소급하면 이미 확정된 기말재고와 재고 금액이 바뀌어 [재고마감](../inventory/stock-closing.md)과 [월마감](../settlement-closing/monthly-closing.md)이 깨집니다. 보정 거래는 항상 **현재 열린 기간**에 생성합니다.

ERP 전송이 진행 중(`PROCESSING`)일 때 취소가 들어오면 순서가 꼬일 수 있습니다. 원거래 메시지가 `SUCCESS` 또는 `FAILED`로 끝날 때까지 취소 요청을 대기시키거나, 취소 메시지가 원거래 메시지 ID를 참조하게 해서 ERP가 순서를 검증하도록 합니다.

## DB 설계

```sql
CREATE TABLE confirmation_cancels (
  id               BIGINT PRIMARY KEY,
  cancel_no        VARCHAR(30) NOT NULL UNIQUE,
  source_type      VARCHAR(30) NOT NULL,   -- INBOUND, OUTBOUND, STOCK_MOVE, STOCK_ADJUSTMENT
  source_id        BIGINT      NOT NULL,
  cancel_scope     VARCHAR(10) NOT NULL,   -- FULL, PARTIAL
  cancel_status    VARCHAR(20) NOT NULL,   -- REQUESTED, APPROVED, COMPLETED, REJECTED
  reason_code      VARCHAR(30) NOT NULL,   -- QTY_ERROR, WRONG_DOC, NOT_SHIPPED
  reason_detail    VARCHAR(500) NULL,
  requested_by     BIGINT      NOT NULL,
  approved_by      BIGINT      NULL,
  idempotency_key  VARCHAR(100) NOT NULL UNIQUE,
  erp_sync_status  VARCHAR(20) NOT NULL DEFAULT 'PENDING',
  completed_at     TIMESTAMP   NULL
);

-- 원수불 대비 누적 취소 수량 검증용 (stock_ledger 컬럼 보강)
ALTER TABLE stock_ledger ADD COLUMN cancel_id BIGINT NULL;
CREATE INDEX ix_ledger_reversal ON stock_ledger (reversal_of_ledger_id);
```

```sql
-- 취소 가능 수량 = 원수량 - 기취소 수량 (취소 수불은 음수 방향으로 저장됨)
SELECT o.qty + COALESCE(SUM(r.qty), 0) AS cancelable_qty
FROM stock_ledger o
LEFT JOIN stock_ledger r ON r.reversal_of_ledger_id = o.id
WHERE o.id = 8801
GROUP BY o.qty;
```

## API 설계

| API | 역할 |
| --- | --- |
| `GET /api/inbounds/{id}/cancelability` | 취소 가능 여부와 불가 사유 목록 조회 |
| `POST /api/inbounds/{id}/cancel-confirmation` | 입고확정 취소 요청 |
| `POST /api/outbounds/{id}/cancel-confirmation` | 출고확정 취소 요청 |
| `POST /api/confirmation-cancels/{id}/approve` | 취소 승인 및 역분개 실행 |

```json
{
  "idempotencyKey": "INB-2611-0012-CANCEL-1",
  "scope": "PARTIAL",
  "lines": [{ "lineId": 501, "cancelQty": 3 }],
  "reasonCode": "QTY_ERROR",
  "reasonDetail": "낱개 3EA 중복 스캔으로 과다 입력"
}
```

| 에러 코드 | 의미 |
| --- | --- |
| `CANCEL_PERIOD_CLOSED` | 재고마감된 기간 |
| `CANCEL_HAS_DOWNSTREAM` | 후속 이동·출고·집화 존재 |
| `CANCEL_STOCK_INSUFFICIENT` | 로케이션 재고 부족으로 역분개 불가 |
| `CANCEL_ERP_SETTLED` | ERP 정산·세금계산서 확정 |
| `CANCEL_QTY_EXCEEDED` | 누적 취소 수량이 원수량 초과 |

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 같은 취소 요청 두 번 | 더블클릭, 재전송 | `idempotency_key` 유니크로 기존 결과 반환 |
| 취소와 피킹이 동시에 같은 재고 사용 | 동시성 | `stock_snapshots` 행 락 후 재고 검증, 실패 시 `CANCEL_STOCK_INSUFFICIENT` |
| 역분개 성공, ERP 취소 전송 실패 | ERP 장애 | 업무 취소는 유지, 연동만 재시도 |
| ERP가 취소를 원거래보다 먼저 수신 | 비동기 순서 역전 | 취소 메시지에 원메시지 ID 포함, ERP는 원거래 미수신 시 보류 |
| 출고확정 취소 후 실물이 이미 집화됨 | 확인 누락 | 택배 집화 이벤트를 후속 거래로 검증, 이미 취소됐다면 반품 프로세스로 전환 |

## 개발 체크리스트

- [ ] 원수불을 삭제·수정하는 코드 경로가 없다.
- [ ] 취소 수불은 `reversal_of_ledger_id`로 원수불과 연결된다.
- [ ] 마감, 후속 거래, 재고, ERP 정산 상태를 서버에서 모두 검증한다.
- [ ] 부분 취소 시 누적 취소 수량이 원수량을 넘지 않는다.
- [ ] 마감 이후에는 소급 없이 당월 보정 거래로 안내한다.
- [ ] 취소 요청에 사유 코드와 멱등키가 필수다.

## 관련 문서 링크

- [재고 차감 시점](../dev-notes/inventory-deduction-timing.md)
- [월마감](../settlement-closing/monthly-closing.md)
- [재고 수불부](../inventory/stock-ledger.md)
- [멱등성](../integration/idempotency.md)
- [출고 프로세스](./outbound.md)
