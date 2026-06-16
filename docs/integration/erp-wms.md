---
title: ERP-WMS 연동
description: ERP와 WMS가 기준정보, 출고 요청, 입출고 실적, 재고 결과를 주고받는 흐름을 설명합니다.
sidebar_label: ERP-WMS 연동
---

# ERP-WMS 연동

ERP는 거래와 정산의 기준을 관리하고, WMS는 창고 작업을 실행합니다. 두 시스템을 분리하는 이유는 각자의 책임이 다르기 때문입니다.

## 어떤 데이터가 원천인가

| 데이터 | 원천 시스템 | 설명 |
| --- | --- | --- |
| 상품/거래처/단가 | ERP | 기준정보 |
| 발주/주문 | ERP 또는 OMS | 거래 문서 |
| 피킹/검수/출고확정 | WMS | 창고 실적 |
| 매출/매입/정산 | ERP | 금액 확정 |

## 연동 흐름

```mermaid
sequenceDiagram
  participant ERP
  participant IF as Interface/API
  participant WMS
  ERP->>IF: 상품/거래처/발주/출고요청
  IF->>WMS: WMS 기준정보와 작업 지시 반영
  WMS->>WMS: 입고/출고/재고 작업
  WMS->>IF: 입출고 실적, 재고조정
  IF->>ERP: 매입/매출/재고 결과 반영
```

## 인터페이스 테이블과 API 비교

| 방식 | 적합한 경우 |
| --- | --- |
| 인터페이스 테이블 | 대량 기준정보, 배치성 실적 |
| API | 실시간 상태 조회, 송장 생성, 즉시 응답이 필요한 작업 |

## 연동 실패와 재처리

연동 실패는 업무 실패와 분리해야 합니다. WMS 출고확정은 성공했지만 ERP 전송이 실패할 수 있습니다. 이때 출고를 되돌리지 말고 ERP 전송 메시지를 `FAILED`로 남긴 뒤 재처리합니다.

## 관련 문서

- [인터페이스 테이블](./interface-table.md)
- [멱등성](./idempotency.md)
- [WMS 출고 프로세스](../wms/outbound.md)
