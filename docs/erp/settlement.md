---
title: ERP 정산
description: ERP에서 채권, 채무, 수수료, 배송비, 지급과 수금을 정리하는 기준
sidebar_label: ERP 정산
---

# ERP 정산

ERP 정산은 확정된 매입과 매출을 기준으로 받을 돈과 줄 돈을 정리하는 업무입니다. 주문, 출고, 입고, 반품, 결제, 세금계산서 데이터가 정산 대상에 영향을 줍니다.

## 정산 대상

| 구분 | 설명 |
| --- | --- |
| 매출 정산 | 고객, 플랫폼, 매장 판매에 대한 받을 금액 |
| 매입 정산 | 공급사에 지급할 금액 |
| 배송비 정산 | 택배사 또는 고객 부담 배송비 |
| 플랫폼 수수료 | 외부몰 판매 수수료 |
| 환불/반품 보정 | 취소, 반품으로 인한 매출 차감 |

## 업무 흐름

```mermaid
flowchart LR
  A["매입/매출 확정"] --> B["정산 대상 생성"]
  B --> C["수수료/배송비 계산"]
  C --> D["세금계산서 확인"]
  D --> E["지급/수금 처리"]
  E --> F["정산 마감"]
```

## 개발자가 주의할 점

정산은 원천 거래를 직접 수정하지 않고 보정 데이터를 쌓아 맞춥니다. 매출 확정 후 반품이 발생하면 원매출을 삭제하지 않고 반품 정산 또는 매출 차감으로 처리합니다.

## 관련 문서 링크

- [매출 정산](../settlement-closing/sales-settlement.md)
- [매입 정산](../settlement-closing/purchase-settlement.md)
- [결제 대사](../settlement-closing/payment-reconciliation.md)
- [월마감](../settlement-closing/monthly-closing.md)
