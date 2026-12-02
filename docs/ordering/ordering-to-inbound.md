---
title: 발주에서 입고까지
description: 발주서가 WMS 입고 예정과 ERP 매입으로 이어지는 연결 흐름
sidebar_label: 발주에서 입고까지
---

# 발주에서 입고까지

발주에서 입고까지의 흐름은 공급사에 요청한 상품이 실제 창고에 도착해 재고와 매입으로 반영되는 과정입니다. 발주 확정, ASN(사전 출하 통지), 입고 예정, 검수, 입고확정, 매입 확정이 하나의 연결 키로 이어져야 "어떤 발주가 얼마나 납품되었는지"를 언제든 답할 수 있습니다.

## 단계별 수량은 모두 다릅니다

| 단계 | 수량 | 소유 시스템 | 저장 위치 |
| --- | --- | --- | --- |
| 발주 | 발주 수량 | ERP | `purchase_order_lines.ordered_qty` |
| 공급사 확정 | 확정 수량 | 공급사 → ERP | `purchase_order_lines.confirmed_qty` |
| 출하 통지 | ASN 수량 | 공급사 → ERP/WMS | `asn_lines.shipped_qty` |
| 입고 예정 | 예정 수량 | WMS | `inbound_order_lines.expected_qty` |
| 검수 | 검수 수량(양품/불량) | WMS | `inbound_inspections` |
| 입고확정 | 확정 수량 | WMS → ERP | `stock_ledger`(`INBOUND_CONFIRM`), `received_qty` 누계 |
| 매입 | 매입 수량 | ERP | 매입 후보/매입 전표 |

이 수량들을 같은 값으로 가정하면 부분입고, 초과입고, 불량 반송을 표현할 수 없습니다.

## 전체 흐름

```mermaid
sequenceDiagram
  participant ERP
  participant SUP as 공급사
  participant WMS
  ERP->>SUP: 발주 전송(PO)
  SUP-->>ERP: 납기 회신(확정 수량/납기)
  SUP->>ERP: ASN 전송(출하 수량, 차량, 도착 예정)
  ERP->>WMS: 입고 예정 생성(po_line_id 포함)
  WMS->>WMS: 도착, PDA 검수, 적치
  WMS->>ERP: 입고확정 실적(멱등키 포함)
  ERP->>ERP: 발주 received_qty 누계 갱신
  ERP->>ERP: 매입 후보 생성, 단가/세금 검증
  ERP->>ERP: 매입 확정
```

1. **발주 확정**: 공급사 회신 수량이 발주 수량과 다르면 확정 수량 기준으로 입고 예정을 만듭니다.
2. **ASN 수신**: 한 발주가 여러 번에 나뉘어 출하되면 ASN도 여러 건입니다. ASN 라인은 반드시 발주 라인 ID를 참조합니다.
3. **입고 예정 생성**: ASN이 있으면 ASN 기준, 없으면 발주 잔량 기준으로 만듭니다. ASN 없는 공급사는 도착 시점에 발주 번호를 스캔해 예정을 즉석 생성하기도 합니다.
4. **검수·입고확정**: WMS가 실제 수량을 확인하고 재고 수불을 남깁니다. 자세한 내용은 [입고 프로세스](../wms/inbound.md)를 참고합니다.
5. **발주 갱신**: ERP는 입고확정 실적으로 `received_qty`를 누계하고 라인·헤더 상태를 갱신합니다.
6. **매입 확정**: 입고확정 수량 × 발주 단가로 매입 후보를 만들고 세금계산서와 대사 후 확정합니다.

## 연결 키 설계

```sql
CREATE TABLE asn_lines (
  id               BIGINT PRIMARY KEY,
  asn_id           BIGINT       NOT NULL,            -- ASN 헤더
  po_line_id       BIGINT       NOT NULL,            -- 발주 라인 참조
  product_id       BIGINT       NOT NULL,
  shipped_qty      DECIMAL(18,3) NOT NULL,
  lot_no           VARCHAR(50)  NOT NULL DEFAULT '-', -- 로트 미관리 품목은 '-'
  expiry_date      DATE         NULL,
  UNIQUE (asn_id, po_line_id, lot_no)
);

CREATE TABLE inbound_order_lines (
  id               BIGINT PRIMARY KEY,
  inbound_order_id BIGINT       NOT NULL,
  po_line_id       BIGINT       NOT NULL,            -- 발주 라인 (필수)
  asn_line_id      BIGINT       NULL,                -- ASN 기반일 때
  product_id       BIGINT       NOT NULL,
  expected_qty     DECIMAL(18,3) NOT NULL,
  inspected_good_qty DECIMAL(18,3) NOT NULL DEFAULT 0,
  inspected_bad_qty  DECIMAL(18,3) NOT NULL DEFAULT 0,
  confirmed_qty    DECIMAL(18,3) NOT NULL DEFAULT 0,
  line_status      VARCHAR(20)  NOT NULL             -- EXPECTED, INSPECTING, CONFIRMED, CANCELED
);
CREATE INDEX idx_iol_po_line ON inbound_order_lines (po_line_id);
```

`po_line_id`가 없는 입고 예정은 매입 대상 단가와 공급사를 역추적할 수 없으므로 예외 입고(무발주 입고)로 따로 분류하고 사후 발주 연결을 요구합니다.

## 부분입고 예시

```text
발주 라인          ordered_qty = 100
1차 ASN            shipped 60
1차 검수           양품 58, 불량 2 (반송)
1차 입고확정       58  → received_qty 58, 잔량 42, 상태 PARTIALLY_RECEIVED
2차 ASN            shipped 37
2차 입고확정       37  → received_qty 95, 잔량 5
납기 + 7일 경과    공급사 추가 납품 불가 회신
잔량 마감          closed_qty 5 → 잔량 0, 상태 CLOSED
매입 대상          95개 (불량 2개는 반송 처리, 매입 제외)
```

잔량 5개를 열어 두면 재발주 계산에서 입고 예정 재고로 계속 잡혀 결품이 생기고, 바로 마감하면 지연 납품분이 들어왔을 때 연결할 발주가 없어집니다. 그래서 보통 **납기 경과 N일 후 자동 마감 + 마감 후 입고는 신규 발주 연결 또는 승인 입고**로 정책을 둡니다.

## 초과입고 처리

| 정책 | 예시 (발주 100) | 처리 |
| --- | --- | --- |
| 초과 거부 | 103개 도착 | 100개만 입고확정, 3개 반송 |
| 허용률 내 수용 | 허용률 5%, 103개 도착 | 103개 입고확정, 매입 103개 |
| 허용률 초과 | 허용률 5%, 108개 도착 | 105개까지 자동, 3개는 구매 담당 승인 후 추가 발주 연결 |
| 무상 증정 | 100 + 증정 3 | 3개는 단가 0 입고, 재고 원가 재계산 |

입수량 단위 공급사는 박스 단위로만 실어 보내므로 소폭 초과가 일상적입니다. 허용률은 공급사·상품군 설정으로 두고, WMS가 아니라 ERP가 최종 판정하도록 하면 정책이 한 곳에 모입니다.

## 입고확정 실적 반영 시 주의

```sql
UPDATE purchase_order_lines
   SET received_qty = received_qty + :confirmed_qty,
       line_status  = CASE   -- PostgreSQL의 SET 우변은 모두 갱신 전 값을 참조
         WHEN received_qty + :confirmed_qty + canceled_qty + closed_qty >= ordered_qty
           THEN 'RECEIVED' ELSE 'PARTIALLY_RECEIVED' END
 WHERE id = :po_line_id
   AND line_status IN ('OPEN', 'PARTIALLY_RECEIVED')
   AND received_qty + :confirmed_qty <= ordered_qty * (1 + :over_tolerance);
-- 영향 행 0건이면 마감된 발주이거나 허용률 초과이므로 예외 큐로 보냄
-- MySQL에서는 SET을 왼쪽부터 평가해 앞에서 바꾼 received_qty가 CASE에 반영되므로 line_status를 먼저 둔다
```

WMS 실적은 재전송될 수 있으므로 `(inbound_order_line_id, confirm_seq)`를 멱등 키로 받아 같은 실적이 두 번 누계되지 않게 해야 합니다. 입고확정 취소가 오면 누계를 빼는 역실적으로 처리하고 원래 행을 지우지 않습니다.

## 매입 확정 연결

매입은 발주 수량이 아니라 입고확정 수량 기준입니다. 단가는 발주 시 확정한 단가(발주 라인 스냅샷)를 기본으로 하고, 계약상 입고일 단가를 적용하는 공급사만 정책으로 입고일 기준 유효 단가를 쓰며, 공급사 세금계산서 금액과 차이가 나면 매입 단가 조정으로 처리합니다. 입고는 끝났지만 세금계산서 확인 전이라 매입 확정이 보류되는 기간이 생기므로, 이런 건은 입고 기준 미확정 매입(가매입)으로 입고 시점에 미지급 매입을 계상하고 세금계산서 수취 시 확정하면서 차액을 정리합니다. 미착품은 매입은 했지만 아직 도착하지 않은 재고를 가리키는 말이라 이 경우와 구분합니다. 금액 대사는 [매입 정산](../settlement-closing/purchase-settlement.md)을 참고합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 같은 입고 실적이 두 번 누계 | WMS 재전송 | 멱등 키로 중복 수신 무시 |
| 마감된 발주에 입고 실적 도착 | 지연 납품 | 예외 큐 적재, 신규 발주 연결 또는 승인 입고 |
| ASN 수량과 실제 도착 수량 불일치 | 공급사 출하 오류 | 검수 수량 우선, ASN 차이는 공급사 평가 지표로 |
| 무발주 입고 | 샘플, 공급사 임의 납품 | 예외 입고로 분리, 사후 발주 연결 전 매입 금지 |
| 입고확정 후 수량 오류 발견 | 검수 실수 | 취소 수불 + 발주 누계 역반영, 매입 확정 후면 매입 보정 |
| ERP 전송 실패 | 네트워크·락 경합 | WMS 연동 상태 `FAILED`, 재시도 큐 |

## 개발 체크리스트

- [ ] ASN 라인과 입고 예정 라인이 발주 라인 ID를 필수로 참조하는가
- [ ] 발주·확정·출하·검수·입고·매입 수량을 각각 저장하는가
- [ ] 입고 실적 반영이 멱등하고 조건부 UPDATE로 허용률을 검증하는가
- [ ] 잔량 자동 마감 기준과 마감 후 입고 처리 정책이 있는가
- [ ] 매입이 입고확정 수량 × 발주 단가 스냅샷으로 계산되는가
- [ ] 입고확정 취소가 발주 누계와 매입에 역반영되는가

## 관련 문서 링크

- [발주서](./purchase-order.md)
- [입고 프로세스](../wms/inbound.md)
- [매입/매출](../erp/purchase-sales.md)
- [매입 정산](../settlement-closing/purchase-settlement.md)
- [SCM이란](../scm/overview.md)
- [ERP-WMS 연동](../integration/erp-wms.md)
