---
title: ERP-WMS 연동
description: ERP와 WMS가 기준정보, 입출고 지시와 실적을 주고받는 흐름, 인터페이스 설계, 재처리, 재고 대사를 설명합니다.
sidebar_label: ERP-WMS 연동
---

# ERP-WMS 연동

ERP는 거래와 금액의 기준을, WMS는 창고 작업을 맡습니다. ERP-WMS 연동은 ERP의 기준정보와 지시를 WMS로 내려보내고, WMS의 실행 결과를 ERP로 되돌려 매입·매출·재고 금액으로 확정하는 흐름입니다.

## 연동 대상

| 방향 | 메시지 유형 | 데이터 | 방식 |
| --- | --- | --- | --- |
| ERP → WMS | `ITEM_MASTER`, `PARTNER_MASTER` | 상품, 거래처, 창고 | 인터페이스 테이블(배치) |
| ERP → WMS | `INBOUND_PLAN` | 발주 기반 입고 예정 | 인터페이스 테이블 |
| ERP → WMS | `OUTBOUND_REQUEST` | 출고 요청 | 인터페이스 테이블 또는 API |
| WMS → ERP | `INBOUND_CONFIRM` | 입고 실적(양품/불량) | 인터페이스 테이블 |
| WMS → ERP | `OUTBOUND_CONFIRM` | 출고 실적 | 인터페이스 테이블 |
| WMS → ERP | `STOCK_ADJUST` | 재고 조정, 실사 결과 | 인터페이스 테이블 |

## 어떤 데이터가 원천인가

| 데이터 | 원천 시스템 | 상대 시스템의 역할 |
| --- | --- | --- |
| 상품/거래처/단가 | ERP | WMS는 사본만 보관 |
| 발주/주문 | ERP 또는 OMS | WMS는 작업 지시로 사용 |
| 피킹/검수/입출고확정 수량 | WMS | ERP는 받은 수량으로 전표 생성 |
| 로케이션·로트 단위 재고 | WMS | ERP는 창고·상품 합계만 관리 |
| 매입/매출 금액, 재고 금액 | ERP | WMS는 금액을 다루지 않음 |

원칙은 "수량은 WMS, 금액은 ERP"입니다. 실적 메시지에는 수량과 참조 키만 담고 단가는 ERP가 발주·주문 라인에서 가져옵니다.

## 연동 흐름

```mermaid
sequenceDiagram
  participant ERP
  participant IF as 인터페이스 테이블
  participant WMS
  ERP->>IF: 기준정보, 입고예정, 출고요청 적재
  IF->>WMS: 수신 배치가 READY 건 처리
  WMS->>WMS: 입고검수, 피킹, 출고확정
  WMS->>IF: 확정 트랜잭션 안에서 실적 메시지 적재
  IF->>ERP: 송신 워커가 전송
  ERP->>ERP: 매입/매출 전표, 재고 금액 반영
  ERP-->>IF: 처리 결과 회신(SUCCESS/FAILED)
```

## 인터페이스 테이블과 API 비교

| 방식 | 적합한 경우 | 주의점 |
| --- | --- | --- |
| 인터페이스 테이블 | 대량 기준정보, 배치성 실적, 재처리가 중요한 데이터 | 지연 발생, 상태 관리 필요 |
| API | 실시간 재고 조회, 긴급 출고 요청, 즉시 응답이 필요한 작업 | 상대 장애 시 호출 측 트랜잭션이 묶이지 않게 분리 |

API를 쓰더라도 실적은 먼저 `interface_messages`에 적재하고 워커가 보내는 아웃박스 구조로 만듭니다. 확정 트랜잭션에서 ERP를 직접 호출하면 ERP 장애가 창고를 멈춥니다.

## 인터페이스 테이블 DDL

상태값은 [인터페이스 테이블](./interface-table.md)과 같습니다.

```sql
CREATE TABLE interface_messages (
  id               BIGINT PRIMARY KEY,
  source_system    VARCHAR(30)  NOT NULL,   -- ERP, WMS
  target_system    VARCHAR(30)  NOT NULL,
  message_type     VARCHAR(50)  NOT NULL,   -- INBOUND_CONFIRM, OUTBOUND_CONFIRM ...
  doc_no           VARCHAR(50)  NOT NULL,   -- 원천 문서번호 (inbound_no, outbound_no)
  doc_line_no      INT          NOT NULL DEFAULT 0, -- 헤더 단위는 0
  idempotency_key  VARCHAR(100) NOT NULL,   -- INBOUND_CONFIRM:IN-20261125-0007
  seq_group        VARCHAR(80)  NOT NULL,   -- 순서 보장 단위 (예: 문서번호)
  payload          JSON         NOT NULL,
  status           VARCHAR(30)  NOT NULL DEFAULT 'READY',
  retry_count      INT          NOT NULL DEFAULT 0,
  next_retry_at    TIMESTAMP    NULL,
  error_message    VARCHAR(1000) NULL,
  created_at       TIMESTAMP    NOT NULL,
  processed_at     TIMESTAMP    NULL,
  UNIQUE (target_system, message_type, idempotency_key),
  UNIQUE (target_system, message_type, doc_no, doc_line_no)
);
CREATE INDEX idx_im_poll ON interface_messages (status, next_retry_at, id);
CREATE INDEX idx_im_seq  ON interface_messages (seq_group, id);
```

문서번호 + 라인번호 유니크로 같은 실적의 이중 적재를 DB에서 막고, 중복 수신은 `SKIPPED_DUPLICATE`로 기록합니다.

## 메시지 페이로드 예시

입고확정(WMS → ERP). 멱등키는 [입고 프로세스](../wms/inbound.md)와 같이 `INBOUND_CONFIRM:{inbound_no}`로 고정합니다.

```json
{
  "messageType": "INBOUND_CONFIRM",
  "idempotencyKey": "INBOUND_CONFIRM:IN-20261125-0007",
  "inboundNo": "IN-20261125-0007",
  "poId": 50012,
  "warehouseCode": "WH01",
  "confirmedAt": "2026-11-25T14:20:00+09:00",
  "lines": [
    { "poLineId": 880001, "erpItemCode": "ITEM-001", "goodQty": 95, "badQty": 5, "lotNo": "L2611A" }
  ]
}
```

출고확정(WMS → ERP). `orderLineId`로 ERP가 매출 단가를 찾습니다.

```json
{
  "messageType": "OUTBOUND_CONFIRM",
  "idempotencyKey": "OUTBOUND_CONFIRM:OUT-1001",
  "outboundNo": "OUT-1001",
  "orderNo": "SO-20261125-0031",
  "shippedAt": "2026-11-25T17:05:00+09:00",
  "lines": [
    { "orderLineId": 770015, "erpItemCode": "ITEM-001", "shippedQty": 12 }
  ]
}
```

## 실적과 전표의 연결 키

| WMS 실적 | 연결 키 | ERP 결과 |
| --- | --- | --- |
| 입고확정 | `po_id`, `po_line_id`, `inbound_no` | 매입 전표(재고 증가, 매입채무), `purchase_order_lines` 입고 수량 누적 |
| 출고확정 | `order_line_id`, `outbound_no` | 매출 전표(매출, 매출원가), 주문 라인 출고 수량 누적 |
| 재고조정 | `adjustment_no`, 사유 코드 | 재고 조정 전표(재고자산 감모/증가) |

`po_line_id`가 없는 입고는 단가와 공급사를 역추적할 수 없으므로 무발주 입고로 분리합니다([발주에서 입고까지](../ordering/ordering-to-inbound.md)). 불량 수량을 매입에서 뺄지는 ERP와 미리 합의합니다.

## 코드 매핑

상품·창고 코드와 단위가 다를 수 있으므로 `code_mappings(system, code_type, external_code, internal_code)`로 관리합니다. 매핑이 없으면 `FAILED`와 함께 "ERP 상품 ITEM-001의 WMS 매핑이 없습니다"처럼 남깁니다. BOX/EA 환산은 연동 계층 한 곳에서만 합니다.

## 순서 보장

출고요청 취소가 원 요청보다 먼저 처리되면 취소는 실패하고 원 요청이 살아납니다. 같은 문서의 메시지는 순서를 지켜야 합니다.

- 워커는 `seq_group`별로 가장 오래된 미처리 건만 처리하고, 앞선 건이 `FAILED`이면 후속 건은 대기합니다. 다른 문서끼리는 병렬 처리합니다.
- 상품 마스터보다 출고요청이 먼저 도착하면 `RETRY_WAITING`으로 두고 다시 시도합니다.

## 연동 실패와 재처리

WMS 작업 성공과 ERP 전송 성공은 분리합니다. 출고확정 후 ERP 전송이 실패해도 출고를 되돌리지 않고 메시지를 `FAILED` 또는 `RETRY_WAITING`으로 남겨 [재처리](./retry.md)합니다.

```text
READY → PROCESSING → SUCCESS
                   → RETRY_WAITING (네트워크/타임아웃, next_retry_at = 1분, 5분, 30분 ...)
                   → FAILED        (매핑 누락, 마감 기간 등 사람 조치 필요)
```

`PROCESSING`에 10분 이상 머문 건은 복구 배치가 `RETRY_WAITING`으로 되돌립니다. ERP가 이미 처리했을 수 있으므로 ERP도 멱등키로 중복 전표를 막습니다.

## 재고 대사

ERP 재고와 WMS 재고는 매일 마감 후 창고·상품 단위로 비교합니다.

| 차이 원인 | 증상 | 조치 |
| --- | --- | --- |
| 미전송 실적 | WMS 출고 후 ERP 미반영 | 미처리 메시지 재처리 |
| 마감 경계 | 23:59 출고가 ERP 다음 날로 귀속 | `posting_date` 기준으로 비교 |
| 단위 환산 오류 | BOX/EA 배수 차이 | 코드 매핑 수정 후 정정 전표 |
| ERP 수기 전표 | WMS에 없는 조정 | 실물 확인 후 WMS 조정 또는 전표 취소 |

```sql
-- WMS 원장 합계와 ERP 재고를 비교 (posting_date 기준)
SELECT w.warehouse_id, w.product_id, w.wms_qty, e.erp_qty,
       w.wms_qty - COALESCE(e.erp_qty, 0) AS diff_qty
  FROM (SELECT warehouse_id, product_id, SUM(qty) AS wms_qty
          FROM stock_ledger
         WHERE posting_date <= :close_date
         GROUP BY warehouse_id, product_id) w
  LEFT JOIN erp_stock_snapshot e
    ON e.warehouse_id = w.warehouse_id
   AND e.product_id   = w.product_id
   AND e.snapshot_date = :close_date
 WHERE w.wms_qty <> COALESCE(e.erp_qty, 0);
```

차이 건은 먼저 미처리 메시지를 확인하고, 재처리 후에도 남는 차이만 조정 대상으로 봅니다.

## 예외 상황

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 실적 중복 전송 | 타임아웃 후 재전송 | 멱등키·문서 라인 유니크로 `SKIPPED_DUPLICATE` |
| ERP 마감 후 실적 도착 | 전송 지연 | 다음 기간 귀속 또는 마감 재오픈 승인 |
| 피킹 후 출고요청 취소 | 시스템 간 시차 | WMS가 취소 거부, 반품으로 처리 |
| 발주 라인 없는 입고 | 무발주 납품 | 무발주 입고로 분리, 사후 발주 연결 |
| 부분 출고 | 재고 부족 | 라인별 `shippedQty`만 전송, 잔량은 별도 요청 |

## 개발 체크리스트

- [ ] 실적 메시지는 확정 트랜잭션 안에서 `interface_messages`에 적재하는가
- [ ] 문서번호 + 라인번호, 멱등키 유니크 제약이 있는가
- [ ] 실적에 단가 대신 `po_line_id`, `order_line_id` 같은 참조 키를 담는가
- [ ] 코드·단위 매핑 누락 시 조치 가능한 오류 메시지를 남기는가
- [ ] 같은 문서의 메시지 순서를 보장하는가
- [ ] `PROCESSING` 장기 체류 건 복구 배치가 있는가
- [ ] 일 단위 재고 대사가 있는가

## 관련 문서

- [인터페이스 테이블](./interface-table.md)
- [멱등성](./idempotency.md)
- [재처리](./retry.md)
- [ERP 개요](../erp/overview.md)
- [ERP 기준정보](../erp/master-data.md)
- [WMS 입고 프로세스](../wms/inbound.md)
- [WMS 출고 프로세스](../wms/outbound.md)
