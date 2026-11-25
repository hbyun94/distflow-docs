---
title: 공급사 협업
description: 발주 전송부터 발주 확인, 납기 회신, ASN, 입고, 차이 처리까지 공급사와 데이터를 주고받는 흐름과 VMI, 포털/EDI, 납기준수율, 분할 ASN 설계
sidebar_label: 공급사 협업
---

# 공급사 협업

공급사 협업은 발주서를 "보내고 끝"이 아니라, 공급사가 받았는지(발주 확인), 언제 얼마를 줄 수 있는지(납기 회신), 실제로 무엇을 실었는지(ASN)를 구조화된 데이터로 돌려받는 체계입니다. 이 회신 데이터가 있어야 [공급계획](./supply-planning.md)이 "발주 잔량"이 아니라 "확약된 입고 예정"을 기준으로 돌아가고, WMS는 도착 전에 도크와 인력을 배정할 수 있습니다.

| 문서 | 방향 | 의미 | 없으면 생기는 문제 |
| --- | --- | --- | --- |
| 발주서(PO) | 구매사 → 공급사 | 품목·수량·단가·요청 납기 | |
| 발주 확인(PO Ack) | 공급사 → 구매사 | 수락/수량·납기 변경 제안/거절 | 전송은 됐지만 공급사가 못 본 발주를 계속 기다림 |
| 납기 회신 | 공급사 → 구매사 | 라인별 확약 납기·수량 | 계획이 요청 납기를 확약으로 오인 |
| ASN(사전출하통지) | 공급사 → 구매사 | 출하 일시, 박스/팔레트별 적재 내역 | 검수 시 발주서 전량을 예정으로 잡아 차이 폭증 |
| 입고 차이 통보 | 구매사 → 공급사 | 부족·초과·파손·오품 수량 | 매입 정산에서 뒤늦게 분쟁 |

## 업무 흐름

```mermaid
sequenceDiagram
  participant ERP as ERP 구매
  participant GW as EDI 포털 게이트웨이
  participant SUP as 공급사
  participant WMS as WMS
  ERP->>GW: 발주서 전송(PO 확정)
  GW->>SUP: PO 전달
  SUP-->>GW: 발주 확인(ACCEPTED/CHANGED/REJECTED)
  GW-->>ERP: Ack 반영, 변경 제안이면 구매 담당 검토
  SUP-->>GW: 납기 회신(라인별 확약일·수량)
  GW-->>ERP: 확약 납기 갱신, 계획 입고예정 갱신
  SUP-->>GW: ASN(출하 수량·박스 내역)
  GW-->>WMS: 입고 예정 생성(ASN 기준)
  WMS->>WMS: 도착·검수·적치
  WMS-->>ERP: 입고확정 실적(ASN 라인별)
  ERP->>ERP: 발주 잔량 차감, 차이 산출
  ERP-->>GW: 입고 차이 통보
  GW-->>SUP: 부족·파손 내역 전달
```

1. 발주 확정 시점에 PO를 전송하고 라인 상태를 `SENT`로 둡니다. 정해진 시간(예: 영업일 기준 1일) 안에 Ack가 없으면 구매 담당에게 알림을 띄웁니다.
2. 공급사가 수량이나 납기를 바꾸면 `CHANGE_PROPOSED`가 되고, 구매 담당이 수락해야 `CONFIRMED`로 넘어갑니다. 자동 수락 허용 범위(예: 납기 1일 이내 지연, 수량 5% 이내 감소)를 공급사별로 둘 수 있습니다.
3. ASN이 들어오면 WMS 입고 예정은 발주서가 아니라 ASN 수량으로 만듭니다. 상세 검수 절차는 [입고 프로세스](../wms/inbound.md)를 따릅니다.
4. 입고확정 후 ERP는 발주 잔량을 줄이고 ASN 대비 차이를 공급사에 통보합니다. 차이 수량은 [매입 정산](../settlement-closing/purchase-settlement.md)의 기준이 됩니다.

## 발주 라인 상태

```mermaid
stateDiagram-v2
  [*] --> SENT
  SENT --> CONFIRMED: Ack 수락
  SENT --> CHANGE_PROPOSED: 수량/납기 변경 제안
  SENT --> REJECTED: 공급 불가
  CHANGE_PROPOSED --> CONFIRMED: 구매 담당 수락
  CHANGE_PROPOSED --> CANCELED: 구매 담당 거절 후 취소
  CONFIRMED --> PARTIALLY_SHIPPED: 일부 ASN
  CONFIRMED --> SHIPPED: 전량 ASN
  PARTIALLY_SHIPPED --> SHIPPED: 잔량 ASN
  SHIPPED --> RECEIVED: 입고확정
  PARTIALLY_SHIPPED --> RECEIVED: 잔량 종결 처리
  RECEIVED --> CLOSED: 차이 정리 완료
```

출하 상태(`SHIPPED`)와 입고 상태(`RECEIVED`)는 한 컬럼에 섞지 않고 `shipped_qty`, `received_qty`를 별도로 두어 진행률을 수량으로 판단하는 편이 안전합니다. 상태값 설계 원칙은 [상태 설계](../dev-notes/status-design.md)를 참고합니다.

## VMI와 CMI

| 구분 | VMI(공급사 재고관리) | CMI(공동 재고관리) | 일반 발주 |
| --- | --- | --- | --- |
| 발주 결정 주체 | 공급사 | 공급사 제안, 구매사 승인 | 구매사 |
| 공급사가 받는 데이터 | 일별 재고, 판매/출고, 입고 예정 | 동일 + 판촉 계획 | 발주서 |
| 목표 기준 | 계약된 최소/최대 재고 일수 | 합의된 보충 파라미터 | 내부 안전재고 |
| 시스템 요건 | 재고·판매 데이터 송신, 공급사 생성 PO 수신 | 제안 PO 승인 워크플로 | 발주 생성 |
| 주의점 | 과다 보충 시 책임 소재, 반품 조건 | 승인 지연이 리드타임에 더해짐 | |

VMI에서는 공급사가 만든 발주도 내부적으로는 `purchase_orders`에 같은 형태로 저장하되 `order_origin = 'VMI'`로 구분합니다. 공급사에 보내는 재고는 [가용재고](../inventory/available-stock.md) 기준이어야 하며, 보류·불량 재고를 포함한 현재고를 보내면 공급사가 보충을 미룹니다.

## 공급사 포털 vs EDI

| 구분 | 공급사 포털 | [EDI](../integration/edi.md)/API |
| --- | --- | --- |
| 대상 | 중소 공급사, 품목 수 적음 | 대형 공급사, 일 수백 라인 이상 |
| 입력 방식 | 화면 입력, 엑셀 업로드 | 시스템 간 자동 송수신 |
| 오류 유형 | 오타, 누락, 늦은 입력 | 코드 매핑 누락, 포맷 버전 차이, 중복 파일 |
| 검증 위치 | 입력 즉시 화면에서 차단 | 수신 후 인터페이스 테이블에서 검증·실패 처리 |
| 운영 포인트 | 미입력 알림, 마감 시간 안내 | 재처리, 원문 보관, [외부 코드 매핑](../master-data/external-code-mapping.md) |

두 채널을 따로 구현하면 검증 로직이 갈라집니다. 포털 입력과 EDI 수신 모두 같은 내부 커맨드(`AcknowledgePo`, `RegisterAsn`)로 변환해 한 곳에서 검증하는 구조를 권장합니다.

## 납기준수율

```text
납기준수율 = 허용 범위 내 입고 라인 수 / 해당 기간 납기 도래 라인 수
허용 범위 예: 확약 납기 -2일 ~ +0일 (조기 입고도 창고 공간 문제로 위반 처리)
```

| 구분 | 라인 수 |
| --- | --- |
| 해당 월 납기 도래 라인 | 200 |
| 허용 범위 내 입고 | 172 |
| 지연 입고 | 18 |
| 허용 범위보다 조기 입고 | 10 |
| 납기준수율(확약 납기 기준) | 172 / 200 = 86.0% |

허용 범위 내 172건 중 25건은 공급사가 납기를 늦춰 회신한 뒤 그 날짜에 맞춘 건이라면, 최초 요청 납기 기준 준수율은 (172 - 25) / 200 = 73.5%입니다. 공급사 평가는 확약 기준, 계획 품질 평가는 요청 기준으로 따로 보고 둘을 모두 저장해야 합니다. 수량 미달 라인을 "준수"로 볼지도 정의에 포함해야 하며, 수량까지 보는 지표가 OTIF입니다([공급망 가시성과 KPI](./visibility-kpi.md)).

## 부분납품과 분할 ASN

발주 라인 100개를 공급사가 60개, 40개 두 번에 나눠 보내는 경우입니다.

| 단계 | 문서 | 수량 | 발주 라인 누계 |
| --- | --- | --- | --- |
| 발주 | PO-1001 / 라인 1 | 100 | 발주 100 |
| 1차 출하 | ASN-5001 / 라인 1 | 60 | 출하 60 |
| 1차 입고 | 검수 결과 | 58 (부족 2) | 입고 58 |
| 2차 출하 | ASN-5002 / 라인 1 | 40 | 출하 100 |
| 2차 입고 | 검수 결과 | 40 | 입고 98, 잔량 2 |

- ASN 라인은 반드시 발주 라인을 참조하고, 한 ASN이 여러 발주를 묶을 수 있게 N:M 관계로 설계합니다.
- ASN 수량 합이 발주 잔량을 넘으면 거절하되, 공급사별 초과 허용률(예: 2%)을 둡니다.
- 잔량 2개는 공급사 회신에 따라 "추가 납품 예정"이면 열어 두고, "공급 불가"면 단품 종결(short close)해 계획에서 입고 예정을 즉시 제거합니다. 계획 배치가 종결되지 않은 잔량을 입고 예정으로 계속 믿으면 결품이 납니다. 부분 처리 일반론은 [부분 배송](../delivery-return/partial-delivery.md)과 같은 원칙입니다.

## 데이터 모델

```sql
CREATE TABLE po_acknowledgements (
  id                      BIGINT PRIMARY KEY,
  purchase_order_line_id  BIGINT NOT NULL,
  ack_seq                 INT NOT NULL,               -- 같은 라인의 n번째 회신
  ack_type                VARCHAR(20) NOT NULL,       -- ACCEPTED / CHANGED / REJECTED
  confirmed_qty           DECIMAL(18,3) NULL,         -- 낱개 기준으로 환산 저장
  promised_date           DATE NULL,                  -- 확약 납기
  reason_code             VARCHAR(30) NULL,           -- STOCK_SHORT, CAPACITY 등
  review_status           VARCHAR(20) NOT NULL,       -- AUTO_ACCEPTED / PENDING / ACCEPTED / DECLINED
  source_channel          VARCHAR(20) NOT NULL,       -- PORTAL / EDI / API
  external_message_id     VARCHAR(100) NOT NULL,      -- 공급사 메시지 번호(멱등키)
  received_at             TIMESTAMP NOT NULL,
  UNIQUE (purchase_order_line_id, ack_seq),
  UNIQUE (source_channel, external_message_id)
);

CREATE TABLE asn_headers (
  id                BIGINT PRIMARY KEY,
  asn_no            VARCHAR(50) NOT NULL,
  supplier_id       BIGINT NOT NULL,               -- partners.id
  warehouse_id      BIGINT NOT NULL,
  shipped_at        TIMESTAMP NOT NULL,
  expected_arrival_at TIMESTAMP NULL,
  asn_status        VARCHAR(20) NOT NULL,          -- RECEIVED / SENT_TO_WMS / ARRIVED / CLOSED / CANCELED
  created_at        TIMESTAMP NOT NULL,
  UNIQUE (supplier_id, asn_no)
);

CREATE TABLE asn_lines (
  id                      BIGINT PRIMARY KEY,
  asn_id                  BIGINT NOT NULL,
  line_no                 INT NOT NULL,
  purchase_order_line_id  BIGINT NOT NULL,
  product_id              BIGINT NOT NULL,
  shipped_qty             DECIMAL(18,3) NOT NULL,
  lot_no                  VARCHAR(50) NULL,
  expiry_date             DATE NULL,
  sscc                    VARCHAR(30) NULL,          -- 팔레트/박스 식별 번호
  received_qty            DECIMAL(18,3) NOT NULL DEFAULT 0,
  UNIQUE (asn_id, line_no)
);
CREATE INDEX idx_asn_lines_po_line ON asn_lines (purchase_order_line_id);
```

## API 설계

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/supplier/purchase-orders?status=SENT` | 공급사 미확인 발주 조회 |
| POST | `/supplier/purchase-orders/{poNo}/acknowledgements` | 발주 확인·납기 회신 |
| POST | `/supplier/asns` | ASN 등록 |
| POST | `/supplier/asns/{asnNo}/cancel` | 미도착 ASN 취소 |
| GET | `/supplier/receipts?from=2026-11-01` | 입고 결과·차이 조회 |

```json
POST /supplier/purchase-orders/PO-1001/acknowledgements
Idempotency-Key: SUP-0042-ACK-20261124-0007

{
  "lines": [
    { "lineNo": 1, "ackType": "ACCEPTED", "confirmedQty": 100, "promisedDate": "2026-11-27" },
    { "lineNo": 2, "ackType": "CHANGED", "confirmedQty": 80, "promisedDate": "2026-11-30",
      "reasonCode": "STOCK_SHORT" }
  ]
}
```

```json
{
  "poNo": "PO-1001",
  "results": [
    { "lineNo": 1, "lineStatus": "CONFIRMED" },
    { "lineNo": 2, "lineStatus": "CHANGE_PROPOSED", "reviewStatus": "PENDING" }
  ]
}
```

| 에러 코드 | 상황 |
| --- | --- |
| `PO_NOT_FOUND` | 공급사에 속하지 않거나 존재하지 않는 발주 |
| `PO_LINE_CLOSED` | 종결·취소된 라인에 회신 |
| `PO_NOT_CONFIRMED` | 확정 전 발주에 ASN 등록 |
| `ASN_QTY_EXCEEDS_OPEN_QTY` | 발주 잔량 + 허용률 초과 |
| `DUPLICATE_ASN_NO` | 같은 공급사의 ASN 번호 중복(멱등키가 다를 때) |
| `UNIT_NOT_MAPPED` | 공급사 단위(BOX 등)의 [단위](../master-data/unit.md) 환산 정보 없음 |

같은 `Idempotency-Key`로 재요청하면 첫 처리 결과를 그대로 반환합니다. 원칙은 [멱등성](../integration/idempotency.md)과 동일합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| ASN 없이 트럭 도착 | 공급사 미입력, EDI 지연 | 발주서 기준 "무ASN 입고" 허용, 공급사 평가에 감점 기록 |
| ASN 도착 후 공급사가 수정 요청 | 적재 착오 | 도착 전이면 취소 후 재등록, 도착 후면 검수 차이로 처리 |
| Ack가 PO 변경 이후에 도착 | 구매사가 PO 수량 수정 후 공급사가 구버전에 회신 | PO 리비전 번호를 Ack에 포함, 구버전 회신은 거절 |
| 박스 단위 회신 | 공급사가 BOX, 내부는 EA | 수신 시 입수량으로 환산 후 원 단위도 함께 보관 |
| 납기 회신이 계속 미뤄짐 | 공급 부족 | 변경 횟수 집계, 대체 공급사 검토 알림 |

## 개발 체크리스트

- [ ] PO 라인 단위로 Ack, 확약 납기, 출하 수량, 입고 수량을 분리 저장한다.
- [ ] 포털과 EDI 입력을 같은 내부 커맨드로 변환해 검증한다.
- [ ] Ack에 PO 리비전을 포함해 구버전 회신을 차단한다.
- [ ] ASN 라인이 발주 라인을 참조하고 잔량 초과를 검증한다.
- [ ] 단품 종결 시 계획 입고 예정에서 즉시 제외되는지 확인한다.
- [ ] 납기준수율을 요청 납기·확약 납기 두 기준으로 저장한다.

## 관련 문서

- [발주서](../ordering/purchase-order.md)
- [발주에서 입고까지](../ordering/ordering-to-inbound.md)
- [EDI](../integration/edi.md)
- [인터페이스 테이블](../integration/interface-table.md)
- [거래처 마스터](../master-data/partner-master.md)
- [리드타임과 서비스 레벨](./lead-time-service-level.md)
