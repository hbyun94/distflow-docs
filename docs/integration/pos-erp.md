---
title: POS-ERP 연동
description: 매장 POS 판매, 취소, 반품 데이터를 ERP 매출, 재고, 정산으로 연결하는 연동 흐름
sidebar_label: POS-ERP 연동
---

# POS-ERP 연동

POS-ERP 연동은 매장에서 발생한 판매, 취소, 반품, 결제 데이터를 ERP로 전달해 매출, 재고, 정산, 마감 데이터로 반영하는 흐름이다. POS가 현장 거래의 시작점이라면 ERP는 회계와 운영 기준으로 이를 확정하고 집계하는 시스템이다.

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
```

## 연동 대상 데이터

| 데이터 | 설명 |
| --- | --- |
| 판매 헤더 | 판매번호, 매장, POS 번호, 판매일시 |
| 판매 라인 | 상품코드, 수량, 판매가, 할인 |
| 결제 정보 | 카드, 현금, 간편결제, 포인트 |
| 취소/반품 | 원판매번호, 취소 금액, 반품 사유 |
| 마감 정보 | 일마감 번호, 매장별 매출 합계 |

## 설계 시 주의사항

- POS 거래번호와 매장번호를 조합해 중복 수신을 막는다.
- 오프라인 판매 후 지연 전송될 수 있으므로 판매일시와 수신일시를 분리한다.
- ERP 반영 실패 시 POS 판매 자체를 되돌리기보다 연동 실패 상태와 재처리 큐를 둔다.
- 취소와 반품은 원판매번호를 반드시 연결한다.
- 일마감 후 수정은 원거래 수정이 아니라 보정 전표로 처리하는 것이 안전하다.

## 관련 문서

- [POS](../order-sales/pos.md)
- [멱등성](./idempotency.md)
- [인터페이스 테이블](./interface-table.md)
- [매출 정산](../settlement-closing/sales-settlement.md)
