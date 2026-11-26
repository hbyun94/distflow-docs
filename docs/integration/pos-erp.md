---
title: POS-ERP 연동
description: 매장 POS 판매, 취소, 반품 데이터를 ERP 매출, 재고, 정산으로 연결하는 연동 흐름
sidebar_label: POS-ERP 연동
---

# POS-ERP 연동

POS-ERP 연동은 매장에서 발생한 판매, 취소, 반품, 결제 데이터를 ERP로 전달해 매출, 재고, 정산, 마감 데이터로 반영하는 흐름입니다. POS가 현장 거래의 시작점이라면 ERP는 회계와 운영 기준으로 이를 확정하고 집계하는 시스템입니다.

POS는 네트워크가 끊겨도 판매를 멈출 수 없습니다. 그래서 POS-ERP 연동은 "늦게 오더라도 빠짐없이, 한 번만" 도착하게 만드는 것이 핵심이고, 일마감에서 영수증 합계와 집계값이 맞는지 검증하는 단계가 반드시 붙습니다.

## 업무 흐름

```mermaid
sequenceDiagram
  participant POS
  participant IF as 연동 모듈
  participant ERP
  participant Stock as 매장 재고
  participant Settlement as 정산

  POS->>IF: 판매 확정 전문 전송
  IF->>ERP: 매출 데이터 수신
  ERP->>Stock: 매장 재고 수불 반영
  ERP->>Settlement: 결제수단별 정산 대상 생성
  ERP-->>IF: 처리 결과 반환
  IF-->>POS: 동기화 상태 갱신
  POS->>IF: 매장 마감 집계 전송
  IF->>ERP: 영수증 합계와 마감 집계 대조
```

## 영수증 단위 vs 일 집계

| 구분 | 영수증 단위 전송 | 일 집계 전송 |
| --- | --- | --- |
| 전송 단위 | 판매·취소·반품 1건마다 | 매장·일자·상품별 합계 1회 |
| 지연 | 수 초~수 분 | 일마감 후 |
| 재고 반영 | 거의 실시간 | 다음 날 아침 |
| 데이터량 | 많음(라인 수 그대로) | 적음 |
| 추적성 | 영수증별 반품·클레임 추적 가능 | 원거래 추적 불가 |
| 정산 대사 | 카드 승인번호 단위 대사 가능 | 결제수단 합계 대사만 가능 |

실무에서는 둘을 함께 씁니다. 영수증은 실시간으로 보내 재고와 원거래 추적에 쓰고, 일마감 때 POS가 계산한 집계를 따로 보내 ERP가 받은 영수증 합계와 대조합니다. 집계만 받으면 반품 시 원판매를 찾을 수 없고, 영수증만 받으면 누락 여부를 알 수 없습니다.

## 연동 대상 데이터

| 데이터 | 설명 |
| --- | --- |
| 판매 헤더 | 매장, POS 번호, 영업일자, 영수증 번호, 판매일시 |
| 판매 라인 | 상품코드, 수량, 판매가, 할인(상품·영수증 할인 배분액) |
| 결제 정보 | 카드(승인번호), 현금, 간편결제, 포인트, 상품권 |
| 취소/반품 | 원영수증 번호, 취소 금액, 반품 사유 |
| 마감 정보 | 일마감 번호, 영수증 건수, 결제수단별 합계 |

영수증 할인은 라인별로 배분해서 보냅니다. 라인 합계와 헤더 결제 합계가 1원이라도 다르면 상품별 매출과 결제수단별 매출이 영원히 맞지 않습니다. 배분 단수는 마지막 라인에 몰아줍니다.

## 영수증 전문 예시

```json
{
  "messageType": "POS_SALE",
  "idempotencyKey": "POS_SALE:S001:03:20261125:000184",
  "storeCode": "S001",
  "posNo": "03",
  "businessDate": "2026-11-25",
  "receiptNo": "000184",
  "txnType": "SALE",
  "soldAt": "2026-11-25T19:42:10+09:00",
  "lines": [
    { "lineNo": 1, "productCode": "P-1001", "qty": 2, "unitPrice": 12000, "discount": 1000, "amount": 23000 },
    { "lineNo": 2, "productCode": "P-3302", "qty": 1, "unitPrice": 7000, "discount": 0, "amount": 7000 }
  ],
  "payments": [
    { "method": "CARD", "amount": 30000, "approvalNo": "84512230" }
  ]
}
```

영수증 번호는 POS 기기 단위로 매일 초기화되는 경우가 많습니다. 그래서 고유 키는 `매장 + POS 번호 + 영업일자 + 영수증 번호` 4개 조합입니다. 영업일자를 빼면 다음 날 같은 번호가 중복으로 버려집니다.

## 취소와 반품

| 유형 | 시점 | 원거래 처리 | ERP 반영 |
| --- | --- | --- | --- |
| 당일 취소 | 같은 영업일, 마감 전 | 원영수증에 취소 영수증 연결 | 같은 일자 매출 차감 |
| 반품 | 다른 영업일 | 원영수증 번호로 반품 영수증 발행 | 반품일 매출 차감 |
| 타 매장 반품 | 다른 매장 | 원매장·원영수증 참조 | 반품 매장 재고 증가, 매출 차감 귀속은 정책 |
| 원거래 불명 반품 | 영수증 분실 | 원영수증 없음 | 사유 코드 필수, 승인 후 처리 |

- 취소·반품은 원거래를 수정하지 않고 음수 영수증을 새로 발행합니다. 원거래 수정은 이미 넘어간 전표와 대사를 깨뜨립니다.
- 반품 수량이 원판매 수량을 넘지 않는지 ERP에서도 검증합니다. POS가 오프라인일 때는 원판매 조회가 불가능해 이중 반품이 생길 수 있습니다.
- 카드 결제 반품은 원 승인번호로 취소해야 합니다. 현금 환불로 처리하면 카드 매출은 살아 있고 현금은 빠져 결제수단별 대사가 깨집니다.
- 타 매장 반품의 매출 차감을 원매장에 귀속할지 반품 매장에 귀속할지는 매장 실적 평가와 연결되므로 미리 정합니다.

## 일마감과 연결

```text
매장 S001, 영업일 2026-11-25
  영수증 421건 = 판매 412 + 당일 취소 6 + 반품 3
  판매 총액       8,350,000
  당일 취소        -120,000
  반품              -45,000
  순매출          8,185,000
  결제수단별: 카드 6,900,000 + 현금 985,000 + 간편결제 300,000 = 8,185,000
  공급가액 7,440,909 / 부가세 744,091 (전 상품 과세 가정)
```

POS 마감 집계가 도착하면 ERP는 같은 매장·영업일의 수신 영수증을 합산해 건수와 결제수단별 금액을 비교합니다.

| 비교 결과 | 원인 | 처리 |
| --- | --- | --- |
| 일치 | - | 매장 일마감 완료, 매출 전표 확정 |
| 영수증 건수 부족 | 오프라인 미전송 영수증 | POS에 미전송분 재전송 요청, 마감 보류 |
| 금액 차이, 건수 일치 | 할인 배분 단수, 전문 변환 오류 | 영수증별 비교로 원인 건 특정 |
| ERP 쪽이 더 많음 | 중복 수신 | 멱등키 확인, 중복 건 제거 |

현금은 시재 점검과도 맞춰야 합니다. POS 현금 매출 985,000원에 개점 준비금을 더한 값이 실제 금고 금액과 다르면 시재 과부족으로 별도 기록하고 매출은 고치지 않습니다. 카드·간편결제 금액은 이후 [결제 대사](../settlement-closing/payment-reconciliation.md)에서 카드사·PG 입금과 맞춥니다.

일마감 후 늦게 도착한 영수증은 원래 영업일로 귀속하되, 이미 마감된 일자라면 [일마감](../settlement-closing/daily-closing.md)의 재오픈 승인 또는 다음 일자 보정 전표로 처리합니다. 원거래를 직접 수정하지 않습니다.

## DB 설계

```sql
CREATE TABLE pos_sales (
  id               BIGINT PRIMARY KEY,
  store_id         BIGINT       NOT NULL,
  pos_no           VARCHAR(10)  NOT NULL,
  business_date    DATE         NOT NULL,      -- 영업일자(자정 넘긴 판매도 전일 귀속 가능)
  receipt_no       VARCHAR(20)  NOT NULL,
  txn_type         VARCHAR(20)  NOT NULL,      -- SALE, VOID, RETURN
  orig_sale_id     BIGINT       NULL,          -- 취소·반품의 원거래
  sold_at          TIMESTAMP    NOT NULL,      -- POS 판매 시각
  received_at      TIMESTAMP    NOT NULL,      -- ERP 수신 시각
  total_amount     DECIMAL(18,0) NOT NULL,     -- 반품·취소는 음수
  closing_id       BIGINT       NULL,          -- 반영된 매장 일마감
  UNIQUE (store_id, pos_no, business_date, receipt_no)
);

CREATE TABLE pos_daily_summaries (
  id               BIGINT PRIMARY KEY,
  store_id         BIGINT       NOT NULL,
  business_date    DATE         NOT NULL,
  receipt_count    INT          NOT NULL,      -- POS가 보고한 건수
  net_amount       DECIMAL(18,0) NOT NULL,
  card_amount      DECIMAL(18,0) NOT NULL,
  cash_amount      DECIMAL(18,0) NOT NULL,
  other_amount     DECIMAL(18,0) NOT NULL,
  match_status     VARCHAR(20)  NOT NULL,      -- PENDING, MATCHED, DIFF
  UNIQUE (store_id, business_date)
);
```

`sold_at`과 `received_at`을 분리해야 오프라인 지연 전송을 판단할 수 있습니다. 매출 귀속은 항상 `business_date` 기준입니다.

## 설계 시 주의사항

- POS 거래번호와 매장번호, 영업일자를 조합해 중복 수신을 막습니다.
- 오프라인 판매 후 지연 전송될 수 있으므로 판매일시와 수신일시를 분리합니다.
- ERP 반영 실패 시 POS 판매 자체를 되돌리기보다 연동 실패 상태와 재처리 큐를 둡니다.
- 취소와 반품은 원판매번호를 반드시 연결합니다.
- 일마감 후 수정은 원거래 수정이 아니라 보정 전표로 처리하는 것이 안전합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 매장 네트워크 장애 | 회선 단절 | POS 로컬 큐 보관, 복구 후 순서대로 전송 |
| 같은 영수증 2회 수신 | 응답 유실 후 재전송 | 4개 조합 유니크로 무시 |
| ERP 미등록 상품 판매 | 매장 임시 상품 | `FAILED` 후 상품 등록, 재처리 |
| 자정 넘긴 판매 | 영업 종료 전 자정 경과 | 영업일자 기준 귀속 |
| 마감 후 영수증 도착 | 장기 오프라인 | 재오픈 승인 또는 보정 전표 |

## 개발 체크리스트

- [ ] 영수증 고유 키에 영업일자가 포함되어 있는가
- [ ] 할인 배분 후 라인 합계와 결제 합계가 일치하는가
- [ ] 취소·반품이 음수 영수증으로 원거래를 참조하는가
- [ ] 일마감 시 영수증 합계와 POS 집계를 대조하는가
- [ ] 마감 이후 도착분을 보정 전표로 처리하는가

## 관련 문서

- [POS](../order-sales/pos.md)
- [멱등성](./idempotency.md)
- [인터페이스 테이블](./interface-table.md)
- [매출 정산](../settlement-closing/sales-settlement.md)
- [일마감](../settlement-closing/daily-closing.md)
- [결제 대사](../settlement-closing/payment-reconciliation.md)
