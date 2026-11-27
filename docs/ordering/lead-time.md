---
title: 리드타임 관리
description: 발주부터 입고확정까지의 리드타임을 구간별로 측정하고, 실측값으로 마스터·안전재고·입고 예정일을 갱신하는 방법
sidebar_label: 리드타임 관리
---

# 리드타임 관리

리드타임은 발주를 공급사에 보낸 시점부터 그 상품을 판매할 수 있게 되는 시점까지 걸리는 시간입니다. 재주문점, 목표재고, 안전재고, 입고 예정일이 모두 이 값을 입력으로 쓰므로, 틀리면 발주 계산 전체가 한쪽으로 기웁니다. 가장 흔한 문제는 공급사 등록 때 입력한 "3일"이 몇 년째 그대로 쓰이는 것입니다.

| 구분 | 약정 리드타임 | 실측 리드타임 | 적용 리드타임 |
| --- | --- | --- | --- |
| 출처 | 공급 계약 | 발주 전송 ~ 입고확정 실적 | 약정·실측을 정책으로 합친 값 |
| 저장 위치 | `supplier_product_terms.lead_time_days` | `lead_time_actuals` | `lead_time_masters` |
| 쓰임 | 납기 지연 판단, 공급사 평가 | 평균·편차 산출 | 재발주, 안전재고, 입고 예정일 |

[재발주 수량](./reorder-quantity.md)의 `replenishment_policies.lead_time_days`에는 적용 리드타임을 배치로 복사해 계산 시점 값을 남깁니다. 원천은 `lead_time_masters` 하나로 두고 다른 곳에서 직접 수정하지 않습니다.

## 리드타임 구성과 측정 시점

| 구간 | 시작 타임스탬프 | 종료 타임스탬프 | 책임 |
| --- | --- | --- | --- |
| 발주 처리 | `purchase_suggestions.created_at` | `purchase_orders.sent_at` | 내부 구매 |
| 공급사 준비 | `purchase_orders.sent_at` | ASN 출하 시각 | 공급사 |
| 운송 | ASN 출하 시각 | 입고 예정 `ARRIVED` 전환 시각 | 공급사·운송사 |
| 입고 대기 | `ARRIVED` 전환 시각 | `INSPECTING` 전환 시각 | 내부 창고 |
| 검수·적치 | `INSPECTING` 전환 시각 | `inbound_orders.confirmed_at` | 내부 창고 |

- 재발주와 안전재고에 쓰는 리드타임은 **발주 전송 ~ 입고확정**입니다. 발주 처리 구간을 넣으면 결재가 늦은 달마다 공급사 리드타임이 늘어난 것처럼 보이므로 따로 관리합니다.
- 입고확정까지 재는 이유는 도착해도 검수·적치 전에는 [가용재고](../inventory/available-stock.md)가 아니기 때문입니다.
- ASN이 없는 공급사는 준비와 운송을 나눌 수 없으므로 출하 시각을 NULL로 두고 `sent_at ~ ARRIVED`를 한 구간으로 봅니다.
- `ARRIVED`, `INSPECTING` 시각은 [입고 프로세스](../wms/inbound.md)의 상태 이력에서 가져옵니다. 현재 상태만 저장하면 구간 측정이 불가능합니다.

마스터 키는 공급사 × 상품 × 입고 창고입니다(창고마다 운송 구간이 다름). 실측 표본이 5건 미만이면 같은 공급사·창고의 다른 상품 실적으로, 그것도 없으면 약정값으로 대체합니다.

## 실측 리드타임 수집

입고확정 1건마다 실측 1행을 남깁니다. 분할 입고면 한 발주 라인에 여러 행이 생깁니다.

```sql
INSERT INTO lead_time_actuals
  (inbound_order_line_id, po_line_id, supplier_id, product_id, warehouse_id,
   sent_at, confirmed_at, received_qty, lt_calendar_days, lt_business_days)
SELECT iol.id, pol.id, po.supplier_id, pol.product_id, po.warehouse_id,
       po.sent_at, io.confirmed_at, iol.confirmed_qty,
       io.confirmed_at::date - po.sent_at::date,
       count_business_days(:supplier_calendar_id, po.sent_at::date, io.confirmed_at::date)
  FROM inbound_order_lines iol
  JOIN inbound_orders io        ON io.id  = iol.inbound_order_id
  JOIN purchase_order_lines pol ON pol.id = iol.po_line_id
  JOIN purchase_orders po       ON po.id  = pol.po_id
 WHERE io.inbound_type = 'PURCHASE'
   AND io.confirmed_at >= :from_ts AND io.confirmed_at < :to_ts
ON CONFLICT (inbound_order_line_id) DO NOTHING;   -- 배치 재실행 대비
```

부분입고는 수량 가중으로 라인 리드타임을 만든 뒤 통계를 냅니다. 첫 입고만 쓰면 60%가 4일에 오고 나머지가 9일에 와도 4일로 기록됩니다.

```sql
WITH line_lt AS (            -- 100개 중 4일차 60, 9일차 40 → (240 + 360) / 100 = 6.0일
  SELECT po_line_id, supplier_id, product_id, warehouse_id,
         SUM(lt_calendar_days * received_qty) / SUM(received_qty) AS lt_days
    FROM lead_time_actuals
   WHERE confirmed_at >= now() - interval '180 days' AND NOT is_excluded
   GROUP BY po_line_id, supplier_id, product_id, warehouse_id
)
SELECT supplier_id, product_id, warehouse_id,
       COUNT(*) AS sample_count, AVG(lt_days) AS avg_lt, STDDEV_SAMP(lt_days) AS std_lt
  FROM line_lt
 GROUP BY supplier_id, product_id, warehouse_id;
```

입고확정 취소가 오면 실측 행을 지우지 않고 `is_excluded = true`, 사유 `CONFIRM_CANCELED`로 표시합니다.

## 평균·편차와 안전재고

리드타임 평균(`LT`)과 표준편차(`σLT`)는 [안전재고](../inventory/safety-stock.md)의 "수요와 리드타임이 모두 변동할 때" 공식에 들어갑니다. 공식은 그 문서를 따르고, 여기서는 이상치 하나가 결과를 얼마나 바꾸는지만 봅니다.

```text
공급사 S-301, 상품 P-1001, 최근 10회 실측(달력일): 4, 5, 4, 6, 5, 4, 5, 12, 5, 4
일평균 수요 d = 40, σd = 12, Z = 1.65 (95%)

[12일 포함]  LT = 5.40, σLT = 2.41
  SS  = 1.65 × √(5.4 × 144 + 1,600 × 5.822) = 1.65 × √10,093 = 165.8 → 166
  ROP = 40 × 5.4 + 166 = 382

[12일 제외]  LT = 4.67, σLT = 0.71
  SS  = 1.65 × √(4.667 × 144 + 1,600 × 0.500) = 1.65 × √1,472 = 63.3 → 64
  ROP = 186.7 + 64 = 250.7 → 251
```

12일 한 건이 안전재고를 2.6배로 만듭니다. 수요는 주말에도 발생하므로 안전재고에는 달력일 리드타임을, 입고 예정일에는 영업일 리드타임을 씁니다.

## 이상치 처리

| 유형 | 예 | 처리 |
| --- | --- | --- |
| 내부 귀책 | 창고 재고실사로 입고 중단, 발주 차수 변경 | 통계 제외 (`INTERNAL_HOLD`) |
| 일회성 외부 사건 | 공급사 화재, 운송 파업 | 제외 (`FORCE_MAJEURE`), 승인 필수 |
| 공급사 상습 지연 | 월말마다 2~3일 지연 | 제외하지 않음, 편차에 반영 |

"중앙값의 2배 초과" 같은 단순 규칙으로 후보를 띄우고, 제외는 사람이 사유 코드와 함께 정합니다. 공급사 귀책 지연을 자동으로 지우면 편차가 작아져 바로 그 공급사에서 결품이 납니다. 위 예시의 12일이 재고실사 때문이었다면 제외, 공급사 결품 때문이었다면 포함이 맞습니다.

## 영업일 계산

공급사와 창고는 쉬는 날이 다르므로 `business_calendars(calendar_id, cal_date, is_business_day, holiday_reason)`를 주체별로 둡니다.

```text
리드타임 4영업일, 공급사 주문 마감 15:00, 주말·공휴일 휴무
발주 전송   2026-12-23(수) 16:30 → 마감 이후이므로 접수일 12-24(목)
영업일      12-25 공휴일, 12-26~27 주말
            12-28(월) 1, 12-29 2, 12-30 3, 12-31(목) 4 → 공급사 도착 예정 12-31
창고 달력   12-31 재고실사로 입고 중단, 01-01 공휴일, 01-02~03 주말
입고 예정일 2027-01-04(월)
```

공휴일은 매년 연말에 다음 해 분을 적재하고 대체·임시공휴일은 발표 시 추가합니다. 달력에 없는 날짜를 만나면 계산을 멈추고 알립니다. 기본값을 영업일로 두면 명절이 리드타임에 반영되지 않습니다.

## 입고 예정일 계산과 갱신

예정일은 마스터 계산값(발주 전송) → 공급사 납기 회신 → ASN 도착 예정 → 담당자 수동 입력(사유 필수) 순으로 더 확실한 정보가 덮어씁니다. `purchase_order_lines.line_due_date`는 요청 납기라 바꾸지 않고, 변경은 `po_line_eta_histories`(po_line_id, eta_date, eta_source, reason, recorded_at)에 쌓습니다. 요청 납기 대비 지연 일수가 공급사 평가 지표가 됩니다.

| 지연 감지 규칙 | 조건 | 알림 대상 |
| --- | --- | --- |
| 회신 없음 | 전송 후 1영업일 내 납기 회신 없음 | 구매 담당 |
| 회신 지연 | 회신 예정일이 요청 납기보다 늦음 | 구매 담당 |
| 출하 미통지 | 예정일 D-1까지 ASN 없음 | 구매 담당 |
| 결품 위험 | 재고 소진 예상일이 예정일보다 빠름 | 구매 팀장, 채널 운영 |

```text
2026-12-28 기준 가용재고 120, 예측 일수요 40 → 3일분(12-28~30)
ASN 예정일이 12-31에서 2027-01-06으로 변경
재고 공백 12-31 ~ 01-05 = 6일 × 40 = 240개 결품 위험
```

일수요는 [수요 예측](./demand-forecast.md) 값을 쓰고, 대응은 긴급 발주나 [채널별 재고 배분](../inventory/channel-allocation.md)의 보장분 조정입니다. 지연된 발주 잔량은 재고 포지션에 계속 포함되므로, 결품 위험은 예정일과 소진일을 비교하는 별도 규칙으로 잡아야 합니다.

## DB 설계

```sql
CREATE TABLE lead_time_actuals (
  id                     BIGINT PRIMARY KEY,
  inbound_order_line_id  BIGINT        NOT NULL,
  po_line_id             BIGINT        NOT NULL,
  supplier_id            BIGINT        NOT NULL,
  product_id             BIGINT        NOT NULL,
  warehouse_id           BIGINT        NOT NULL,
  sent_at                TIMESTAMP     NOT NULL,   -- 발주 전송
  shipped_at             TIMESTAMP     NULL,       -- ASN 없으면 NULL
  confirmed_at           TIMESTAMP     NOT NULL,   -- 입고확정
  received_qty           DECIMAL(18,3) NOT NULL,
  lt_calendar_days       DECIMAL(8,2)  NOT NULL,
  lt_business_days       DECIMAL(8,2)  NOT NULL,
  is_excluded            BOOLEAN       NOT NULL DEFAULT FALSE,
  exclude_reason         VARCHAR(30)   NULL,
  UNIQUE (inbound_order_line_id)
);

CREATE TABLE lead_time_masters (
  id                     BIGINT PRIMARY KEY,
  supplier_id            BIGINT        NOT NULL,
  product_id             BIGINT        NULL,       -- NULL이면 공급사+창고 대체값
  warehouse_id           BIGINT        NOT NULL,
  avg_lt_days            DECIMAL(8,2)  NULL,       -- 실측 평균(달력일)
  std_lt_days            DECIMAL(8,2)  NULL,
  sample_count           INT           NOT NULL DEFAULT 0,
  applied_lt_days        DECIMAL(8,2)  NOT NULL,
  applied_source         VARCHAR(20)   NOT NULL,   -- ACTUAL, FALLBACK, CONTRACT, MANUAL
  override_expires_on    DATE          NULL,
  UNIQUE (supplier_id, product_id, warehouse_id)
);
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 리드타임이 음수·0 | 구두 발주로 선입고 | `sent_at` 이전 입고는 `DATA_ERROR`로 통계 제외 |
| 명절 직후 예정일이 모두 틀림 | 달력에 연휴 미등록 | 연간 달력 선적재, 빈 날짜 계산 중단 |
| 같은 실측이 두 번 집계 | 배치 재실행 | `inbound_order_line_id` 유니크 |
| 수동 리드타임이 계속 남음 | 만료일 없는 오버라이드 | `override_expires_on` 필수 |

## 개발 체크리스트

- [ ] 기산점이 발주 전송, 종료점이 입고확정으로 고정돼 있는가
- [ ] 입고 상태 전환 시각이 이력으로 남는가
- [ ] 부분입고를 수량 가중으로 반영하는가
- [ ] 이상치 제외에 사유 코드와 승인이 있고 공급사 귀책은 남기는가
- [ ] 안전재고에는 달력일, 입고 예정일에는 영업일을 쓰는가
- [ ] 예정일 변경 이력과 결품 위험 알림이 있는가

## 관련 문서

- [안전재고](../inventory/safety-stock.md)
- [재발주 수량](./reorder-quantity.md)
- [발주에서 입고까지](./ordering-to-inbound.md)
- [발주서](./purchase-order.md)
- [수요 예측](./demand-forecast.md)
- [채널별 재고 배분](../inventory/channel-allocation.md)
