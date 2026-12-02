---
title: 주문·결제·정산 금액 맞추기
description: 외부몰 주문 1건을 따라가며 주문부터 입금까지 금액 변화와 기록 위치, 대사 지점을 정리한 시나리오
sidebar_label: 주문·결제·정산 금액 맞추기
---

# 주문·결제·정산 금액 맞추기

주문 금액, 결제 금액, 매출, 정산 금액, 입금액은 같은 주문에서 나왔지만 쿠폰 부담 주체, 부분취소, 반품, 수수료, 월 경계 때문에 모두 다릅니다. 이 문서는 외부몰 주문 1건을 끝까지 따라가며 **하나의 연결된 숫자**로 각 단계 금액과 기록 위치, 대사 지점을 정리합니다.

외부몰 주문은 고객 결제와 PG 승인·부분취소를 외부몰이 수행합니다. 내부는 주문 수집과 클레임 수집으로 그 결과를 받아 기록하고, 직접 PG를 호출하지 않습니다([환불 프로세스](../delivery-return/refund-process.md)). 자사몰 주문이라면 같은 단계가 `payments`, `payment_cancels` 에 기록됩니다.

## 예시 주문

외부몰 주문 E-1028-001, 2026-10-28 결제. 판매자 쿠폰 8,000원과 플랫폼 쿠폰 4,000원은 상품금액 비율로 안분하고, 배송비 3,000원은 고객 부담입니다. 고객은 플랫폼 포인트 5,000원과 카드 66,000원으로 결제했습니다.

| 라인 | 단가 × 수량 | 상품금액 | 판매자 쿠폰 | 플랫폼 쿠폰 | 고객 결제분 | 판매자 기준액 |
| --- | --- | --- | --- | --- | --- | --- |
| A | 30,000 × 1 | 30,000 | 3,000 | 1,500 | 25,500 | 27,000 |
| B | 20,000 × 2 | 40,000 | 4,000 | 2,000 | 34,000 | 36,000 |
| C | 10,000 × 1 | 10,000 | 1,000 | 500 | 8,500 | 9,000 |
| 배송비 | | 3,000 | 0 | 0 | 3,000 | 3,000 |
| 합계 | | 83,000 | 8,000 | 4,000 | 71,000 | 75,000 |

판매자 기준액은 판매자 부담 할인만 뺀 금액입니다. 플랫폼 쿠폰은 외부몰이 보전하고, 포인트는 결제수단이라 둘 다 매출을 줄이지 않습니다. 수수료는 판매 10%, 배송비 3.3%로 가정합니다([플랫폼 수수료](../settlement-closing/platform-fee.md)).

## 단계별 금액

| 단계 | 일자 | 사건 | 금액 | 계산 |
| --- | --- | --- | --- | --- |
| ① 주문 금액 | 10/28 | 주문 수집 | 71,000 | 83,000 − 8,000 − 4,000 |
| ② 결제 승인 | 10/28 | 카드 승인 + 포인트 | 71,000 (카드 66,000) | 66,000 + 5,000 |
| ③ 부분취소 후 | 10/29 | C 결품 취소, 카드 부분취소 8,500 | 62,500 (카드 57,500) | 71,000 − 8,500 |
| ④ 출고·매출 | 10/30 | A, B 2개 출고확정 | 매출 66,000 | 27,000 + 36,000 + 3,000 |
| ⑤ 반품 후 | 11/6 | B 1개 변심 반품 입고, 카드 부분취소 14,000 | 고객 48,500, 매출 51,000 | 66,000 − 18,000 + 3,000 |
| ⑥ 외부몰 정산 | 11/9 확정 | 구매확정, 수수료 4,698 | 46,302 | 51,000 − 4,698 |
| ⑦ 실제 입금 | 11/18 | 주 정산 11/9~15 회차 입금 | 46,302 (회차 1,240,000 중) | 1,280,000 − 광고비 40,000 |

```text
③ C 취소 환불 = 10,000 − 1,000 − 500 = 8,500  (배송비 조건 없음, 카드 우선 환불)
⑤ B 1개 환불 = 20,000 − 2,000 − 1,000 − 반품 배송비 3,000 = 14,000
   카드 잔액 = 66,000 − 8,500 − 14,000 = 43,500, 고객 최종 부담 = 43,500 + 5,000 = 48,500
   검산: A 25,500 + B 1개 17,000 + 배송비 3,000 + 반품 배송비 3,000 = 48,500
   매출 = SALE 27,000 + 36,000, SHIPPING 3,000, RETURN −18,000, 반품 배송비 SHIPPING 3,000 = 51,000
   검산: 고객 부담 48,500 + 남은 플랫폼 쿠폰 2,500(A 1,500 + B 1,000) = 51,000
⑥ 수수료 = (27,000 + 18,000) × 10% + (3,000 + 3,000) × 3.3% = 4,500 + 198 = 4,698
   정산액 = 51,000 − 4,698 = 46,302
⑦ 회차 정산 합계 1,280,000 = 이 주문 46,302 + 다른 주문 1,233,698
   입금 = 1,280,000 − 광고비 40,000 = 1,240,000
```

C는 출고 전 취소라 매출과 수수료가 없습니다. B 1개는 구매확정 전 반품이라 정산서에 1개분만 나오며, 구매확정 후 반품이었다면 2개분 정산 후 다음 회차 차감 행으로 나오지만 누적 금액은 같습니다.

## 흐름 다이어그램

```mermaid
sequenceDiagram
  participant C as 고객
  participant M as 외부몰
  participant O as OMS
  participant W as WMS
  participant E as ERP 정산
  participant B as 은행
  C->>M: 10/28 결제 71,000
  M->>O: 주문 수집 71,000
  C->>M: 10/29 C 취소
  M->>C: 카드 부분취소 8,500
  M->>O: 클레임 수집, 예약 해제
  O->>W: 출고 요청 A, B 2개
  W->>O: 10/30 출고확정 수량 실적 A 1, B 2
  O->>E: 매출 66,000
  C->>M: 11/3 B 1개 반품 요청
  W->>O: 11/6 반품 입고확정 수량 실적 B 1
  O->>E: 매출 -15,000
  M->>C: 카드 부분취소 14,000
  C->>M: 11/9 구매확정
  M->>E: 정산서 46,302
  M->>B: 11/18 회차 입금 1,240,000
  B->>E: 입금 매칭
```

## 단계별 기록 위치

| 단계 | 시스템 | 테이블 | 기록 내용 | 상세 |
| --- | --- | --- | --- | --- |
| ①② | OMS | `orders`, `order_lines`, `order_line_fees` | 결제금액 71,000, 쿠폰 안분(`discount_amount`), 예상 수수료 | [외부몰 연동](../integration/external-mall.md) |
| ③ | OMS | `order_cancel_requests`, `order_cancel_lines`, `stock_reservations` | 환불 8,500 계산 근거, 예약 해제 | [부분 취소](../order-sales/partial-cancel.md) |
| ④ | WMS, OMS, ERP | `stock_ledger`, `sales_confirmation_lines`, `settlement_lines`(SALES) | 출고 수불, `SALE`, `SHIPPING`, `basis_date` 10-30 | [판매 정산](../settlement-closing/sales-settlement.md) |
| ⑤ | WMS, OMS, ERP | `return_requests`, `stock_ledger`, `sales_confirmation_lines`, `settlement_lines`(SALES) | `RETURN` −18,000(`origin_period` 2026-10), 반품 배송비 3,000 | [반품 프로세스](../delivery-return/return-process.md) |
| ⑥ | ERP | `settlements`(CHANNEL), `settlement_lines`, `recon_results` | 정산서 적재, 실제 수수료, 대사 결과 | [결제 대사](../settlement-closing/payment-reconciliation.md) |
| ⑦ | ERP | `settlement_schedules`, `deposit_matches`, `receivable_ledger` | 회차 예정액, 입금 매칭, `RECEIPT` | [정산 주기와 지급](../settlement-closing/settlement-cycle.md) |

## 대사 지점

| 대사 | 비교 | 이 예시 기대값 | 비고 |
| --- | --- | --- | --- |
| 주문 vs 결제 | 라인 합계(상품 − 할인 + 배송비) vs 결제수단 합계 | 71,000 = 66,000 + 5,000 | 포인트 누락이 흔함 |
| 결제 vs PG 정산 | 승인 − 취소 vs PG 거래·정산 | 66,000 − 22,500 = 43,500 | 외부몰 주문은 외부몰이 대사, 내부는 클레임 금액 확인 |
| 매출 vs 외부몰 정산 | 매출 라인 누적 vs 정산서 기준액 | 51,000 = 51,000 | 월 경계는 누적으로 비교 |
| 정산 vs 입금 | `expected_net` vs 입금액 | 1,240,000 = 1,240,000 | 기타 차감 반영 후 |

자사몰 주문의 결제 vs PG 정산은 TID와 `cancel_seq` 로 건별 매칭합니다. 매출 vs 외부몰 정산은 **정산 회차에 포함된 주문의 누적 매출**로 비교합니다. 이 주문은 10월 매출 66,000원, 11월 −15,000원, 11월 정산 기준액 51,000원이라 10월만 떼어 보면 틀려 보입니다.

## 대사 쿼리 예시

정산 회차에 포함된 주문의 내부 매출 누적(`settlement_lines`, `settlement_type = 'SALES'`)과 정산서 기준액을 주문 단위로 비교합니다. `mall_settlement_rows` 는 정산서 원본 적재 테이블이며, 배송비 행도 외부 상품주문번호로 주문에 매핑됩니다.

```sql
SELECT t.order_id,
       SUM(CASE WHEN t.src = 'SALES' THEN t.amount ELSE 0 END) AS sales_amount,
       SUM(CASE WHEN t.src = 'MALL' THEN t.amount ELSE 0 END)  AS mall_base_amount
FROM (
  SELECT s.order_id, 'SALES' AS src, s.amount
  FROM settlement_lines s
  WHERE s.settlement_type = 'SALES'
    AND s.order_id IN (
    SELECT m.order_id
    FROM mall_settlement_rows r
    JOIN external_order_mappings m
      ON m.mall_id = r.mall_id AND m.mall_order_line_no = r.mall_order_line_no
    WHERE r.settlement_id = :settlement_id)
  UNION ALL
  SELECT m.order_id, 'MALL', r.base_amount
  FROM mall_settlement_rows r
  JOIN external_order_mappings m
    ON m.mall_id = r.mall_id AND m.mall_order_line_no = r.mall_order_line_no
  WHERE r.settlement_id = :settlement_id
) t
GROUP BY t.order_id
HAVING SUM(CASE WHEN t.src = 'SALES' THEN t.amount ELSE 0 END)
    <> SUM(CASE WHEN t.src = 'MALL' THEN t.amount ELSE 0 END);
```

매출 라인에 날짜 조건을 걸지 않아야 월 경계에 걸친 주문이 차이로 잡히지 않습니다. 정산 vs 입금은 회차 단위로 봅니다.

```sql
SELECT s.id, s.window_from, s.window_to, s.expected_net,
       COALESCE(SUM(d.matched_amount), 0) AS matched_amount,
       s.expected_net - COALESCE(SUM(d.matched_amount), 0) AS open_amount
FROM settlement_schedules s
LEFT JOIN deposit_matches d ON d.schedule_id = s.id
WHERE s.expected_date <= :as_of AND s.status <> 'PAID'
GROUP BY s.id, s.window_from, s.window_to, s.expected_net;
```

## 불일치가 생기는 대표 원인

| 원인 | 증상 | 이 예시에서 | 처리 |
| --- | --- | --- | --- |
| 반올림 | 건당 1~수원 차이 | 이 예시는 나누어떨어지지만 배송비 3,100원이면 3.3% = 102.3원 | 몰별 단수 규칙·적용 단위, 허용 오차 |
| 쿠폰 부담 주체 | 같은 방향 차이가 매 건 반복 | 아래 계산처럼 2,250원 차이 | `burden_party` 기준정보 수정, 차액 보정 |
| 취소 시점 | 정산서 행 누락 또는 음수 행 | 구매확정 전 반품은 순액, 후 반품은 다음 회차 차감 | 상품주문번호로 연결, 회차 걸침 분류 |
| 월 경계 | 월 합계 불일치 | 10월 매출 66,000 대 10월 정산 0 | 누적 기준 대사, 월말 구매확정 대기 금액 관리 |
| 포인트 처리 | 매출 과소 | 포인트 5,000을 할인으로 처리하면 매출 46,000 | 포인트는 결제수단으로 기록 |

```text
플랫폼 쿠폰을 판매자 부담으로 잘못 처리한 경우
  내부 매출   = 51,000 − 2,500 = 48,500
  내부 수수료 = (45,000 − 2,500) × 10% + 198 = 4,250 + 198 = 4,448
  내부 예상   = 48,500 − 4,448 = 44,052
  실제 정산   = 46,302 → 차이 2,250 (= 쿠폰 2,500 − 그에 대한 수수료 250)
```

## 개발 체크리스트

- [ ] 주문 수집 시 쿠폰별 부담 주체와 라인 안분액을 저장한다
- [ ] 포인트·적립금은 결제수단으로, 쿠폰은 할인으로 분리 기록한다
- [ ] 출고 전 취소는 매출을 만들지 않고, 출고 후 반품은 `RETURN` 라인으로 차감한다
- [ ] 외부몰 정산 대사는 월이 아닌 회차 포함 주문의 누적 매출로 비교한다
- [ ] 회차 입금의 기타 차감(광고비, 페널티)을 정산 라인으로 반영한 뒤 입금과 매칭한다

## 관련 문서

- [판매 정산](../settlement-closing/sales-settlement.md)
- [플랫폼 수수료](../settlement-closing/platform-fee.md)
- [결제 대사](../settlement-closing/payment-reconciliation.md)
- [정산 주기와 지급](../settlement-closing/settlement-cycle.md)
- [부분 취소](../order-sales/partial-cancel.md)
- [PG 연동](../integration/payment-gateway.md)
