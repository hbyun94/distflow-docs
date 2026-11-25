---
title: 공급망 가시성과 KPI
description: 재고회전율, 재고일수, 결품률, 필레이트, OTIF, 납기준수율, 예측정확도, 재고 정확도의 계산식과 데이터 출처, 집계 마트 설계, 지표 정의 불일치 문제
sidebar_label: 가시성과 KPI
---

# 공급망 가시성과 KPI

공급망 가시성은 "지금 어디에 무엇이 얼마나 있고, 언제 들어오고 나가는가"를 시스템 경계를 넘어 한 화면에서 볼 수 있는 상태를 말합니다. ERP의 발주, WMS의 재고, OMS의 주문, TMS의 배송 데이터가 각자 정확해도 서로 다른 기준 시각과 단위로 쌓여 있으면 숫자를 맞출 수 없습니다. KPI는 이 가시성 위에서 계획의 품질과 실행의 품질을 정량화하는 지표이며, 계산식보다 **정의(분모, 기준일, 단위, 제외 조건)**를 먼저 고정하는 것이 핵심입니다.

| 구분 | 모니터링(가시성) | KPI |
| --- | --- | --- |
| 목적 | 지금 조치할 대상 찾기 | 기간 성과 평가, 추세 비교 |
| 시간 단위 | 실시간~시간 단위 | 일·주·월 마감 기준 |
| 데이터 | 운영 DB, 이벤트 | 마감된 집계 마트 |
| 예 | 오늘 도착 예정 ASN 중 미도착 | 월 OTIF 92% |

## 데이터 흐름

```mermaid
flowchart LR
  OMS["OMS 주문/출고요청"] --> STG["원천 적재 staging"]
  WMS["WMS 재고/입출고/실사"] --> STG
  ERP["ERP 발주/매입/원가"] --> STG
  TMS["TMS 배송완료"] --> STG
  SCM["SCM 예측/계획"] --> STG
  STG --> FCT["팩트 테이블<br/>일 단위 마감"]
  FCT --> KPI["KPI 집계<br/>kpi_daily"]
  KPI --> DASH["대시보드/리포트"]
```

## KPI별 계산식과 예시

### 재고회전율과 재고일수(DOS)

```text
재고회전율 = 기간 매출원가 / 기간 평균 재고금액(원가)
재고일수   = 기간 일수 / 재고회전율   (또는 현재 재고금액 / 일평균 매출원가)

연 매출원가 1,200,000,000원, 평균 재고 150,000,000원
재고회전율 = 1,200,000,000 / 150,000,000 = 8.0회
재고일수   = 365 / 8.0 = 45.6일
```

평균 재고는 월말 재고 13개 시점(전년 말 포함)의 평균이나 일별 스냅샷 평균을 씁니다. 월말 재고만 쓰면 월말 밀어내기 출고 때문에 회전율이 좋아 보입니다. 분자를 매출액으로 바꾸면 마진만큼 회전율이 부풀려지므로 반드시 원가 대 원가로 맞춥니다.

### 결품률

```text
결품률 = 가용재고 0인 SKU-창고-일 수 / 판매 대상 SKU-창고-일 수

판매 대상 1,000 SKU × 30일 = 30,000 SKU-일, 결품 450 SKU-일 → 1.5%
```

"판매 대상"에서 단종 예정, 시즌 종료, 신규 미입고 상품을 빼는 규칙이 없으면 결품률이 실제보다 높게 나옵니다. 판정 기준은 현재고가 아니라 [가용재고](../inventory/available-stock.md)이며, 측정 시점(예: 매일 06:00 스냅샷)을 고정합니다.

### 필레이트

```text
수량 필레이트 = 최초 요청 시 즉시 출고된 수량 / 주문 수량
             = 98,500 / 100,000 = 98.5%
라인 필레이트 = 전량 출고된 주문 라인 수 / 주문 라인 수
주문 필레이트 = 모든 라인이 전량 출고된 주문 수 / 주문 수
```

같은 데이터에서 수량, 라인, 주문 필레이트 순으로 값이 낮아집니다. 나중에 재고가 들어와 [부분 배송](../delivery-return/partial-delivery.md)으로 채운 수량을 포함할지 여부도 정의에 적어야 합니다. 사이클 서비스레벨과의 차이는 [리드타임과 서비스 레벨](./lead-time-service-level.md)을 참고합니다.

### OTIF

```text
OTIF = 약속일 이내 + 전량 배송된 주문 수 / 전체 주문 수

주문 1,000건: 정시 950건, 전량 960건, 정시이면서 전량 920건
OTIF = 920 / 1,000 = 92.0%   (95.0% × 96.0% = 91.2% 로 곱해서 구하면 틀림)
```

정시와 전량은 독립이 아니므로 반드시 주문 단위로 두 조건을 동시에 판정한 뒤 셉니다. "정시"의 기준이 약속 배송일인지 출고 마감인지, 고객 귀책 배송 실패를 제외하는지도 정해야 합니다.

### 납기준수율(공급사)

```text
납기준수율 = 허용 범위 내 입고 발주 라인 / 납기 도래 발주 라인
           = 172 / 200 = 86.0%   (확약 납기 기준, 허용 -2일 ~ +0일)
```

요청 납기와 확약 납기 기준의 차이는 [공급사 협업](./supplier-collaboration.md)에서 설명합니다.

### 예측정확도

| SKU | 예측 | 실적 | 절대오차 | APE |
| --- | --- | --- | --- | --- |
| A | 100 | 120 | 20 | 16.7% |
| B | 50 | 40 | 10 | 25.0% |
| C | 200 | 190 | 10 | 5.3% |
| 합계 | 350 | 350 | 40 | |

```text
WAPE = 절대오차 합 / 실적 합 = 40 / 350 = 11.4%  → 예측정확도 = 1 - WAPE = 88.6%
MAPE = (16.7 + 25.0 + 5.3) / 3 = 15.7%
Bias = (예측 합 - 실적 합) / 실적 합 = 0 / 350 = 0.0%
```

Bias가 0이어도 SKU별로는 틀렸습니다. 합계 수준 정확도만 보면 예측이 완벽해 보이므로 반드시 SKU-창고 단위에서 오차를 계산한 뒤 합산합니다. 실적이 0인 SKU는 MAPE가 정의되지 않으므로 운영 지표로는 WAPE를 권장합니다. 예측 시점(lag)도 고정해야 합니다. 리드타임이 2주인 상품은 2주 전 버전의 예측과 비교해야 의미가 있습니다. 상세는 [수요예측](./demand-forecasting.md)을 참고합니다.

### 재고 정확도

```text
재고 정확도(건수) = 허용오차 내 일치 로케이션-SKU 수 / 실사 로케이션-SKU 수
                  = 1,940 / 2,000 = 97.0%
허용오차 예: 수량 차이 0, 또는 고가 품목 0 / 저가 품목 ±2%
```

전산 수량은 실사 시작 시점의 스냅샷과 비교해야 하며, 실사 중 입출고가 발생한 로케이션은 동결하거나 차이 계산에서 이동분을 보정합니다. 실사 절차는 [재고실사](../wms/stock-taking.md)를 따릅니다.

## 데이터 출처 시스템

| KPI | 원천 시스템 | 원천 데이터 | 기준 시각 |
| --- | --- | --- | --- |
| 재고회전율, DOS | ERP, WMS | 매출원가, 일별 재고 스냅샷, 이동평균 원가 | 월 마감 |
| 결품률 | WMS, OMS | 가용재고 스냅샷, 판매 대상 상품 | 일 06:00 |
| 필레이트 | OMS, WMS | 주문 라인, 최초 할당 수량 | 주문 접수일 |
| OTIF | OMS, TMS | 약속일, 배송완료 일시, 배송 수량 | 약속일 |
| 납기준수율 | ERP, WMS | 확약 납기, 입고확정 일시 | 납기일 |
| 예측정확도 | SCM, OMS | 예측 버전, 실수요(취소 제외) | 수요 발생 주 |
| 재고 정확도 | WMS | 실사 결과, 실사 시점 전산 수량 | 실사 완료일 |

## 집계 마트 설계

운영 테이블에서 바로 KPI를 계산하면 소급 정정과 정의 변경 때마다 과거 값이 바뀝니다. 일 단위 팩트로 마감하고, KPI 값에는 어떤 정의 버전으로 계산했는지 남깁니다.

```sql
CREATE TABLE kpi_definitions (
  kpi_code        VARCHAR(40) NOT NULL,        -- OTIF, FILL_RATE_QTY, WAPE ...
  def_version     INT NOT NULL,
  numerator_rule  TEXT NOT NULL,               -- 분자 정의(사람이 읽는 문장 + SQL 참조)
  denominator_rule TEXT NOT NULL,
  exclusion_rule  TEXT NULL,                   -- 제외 조건
  base_date_type  VARCHAR(30) NOT NULL,        -- ORDER_DATE / PROMISE_DATE / SHIP_DATE
  effective_from  DATE NOT NULL,
  effective_to    DATE NULL,
  PRIMARY KEY (kpi_code, def_version)
);

CREATE TABLE fct_order_line_fulfillment (
  order_line_id      BIGINT PRIMARY KEY,
  order_id           BIGINT NOT NULL,
  product_id         BIGINT NOT NULL,
  warehouse_id       BIGINT NOT NULL,
  channel_code       VARCHAR(30) NOT NULL,
  ordered_qty        DECIMAL(18,3) NOT NULL,   -- 낱개 기준
  canceled_qty       DECIMAL(18,3) NOT NULL,   -- 고객 취소(분모 제외)
  first_alloc_qty    DECIMAL(18,3) NOT NULL,   -- 최초 할당 시 충족 수량
  delivered_qty      DECIMAL(18,3) NOT NULL,
  promise_date       DATE NOT NULL,
  delivered_at       TIMESTAMP NULL,
  is_on_time         BOOLEAN NULL,
  is_in_full         BOOLEAN NULL,
  fail_reason_code   VARCHAR(30) NULL,         -- CUSTOMER_ABSENT 등 귀책 구분
  loaded_at          TIMESTAMP NOT NULL
);
CREATE INDEX idx_fct_olf_promise ON fct_order_line_fulfillment (promise_date, warehouse_id);

CREATE TABLE kpi_daily (
  kpi_code       VARCHAR(40) NOT NULL,
  def_version    INT NOT NULL,
  base_date      DATE NOT NULL,
  dim_key        VARCHAR(100) NOT NULL,        -- 'ALL', 'WH:ICN1', 'SUP:0042' 등
  numerator      DECIMAL(20,4) NOT NULL,
  denominator    DECIMAL(20,4) NOT NULL,
  kpi_value      DECIMAL(9,4) NULL,            -- denominator 0이면 NULL
  calc_run_id    BIGINT NOT NULL,
  PRIMARY KEY (kpi_code, def_version, base_date, dim_key)
);
```

`kpi_daily`에 비율만 저장하면 주·월로 다시 묶을 때 평균의 평균이 됩니다. 분자·분모를 저장하고 상위 기간은 합계끼리 나눠 계산합니다. 원천 소급 정정은 영향 받은 기준일만 재계산하며, 배치 재실행 원칙은 [SCM 데이터 모델과 계획 배치](./data-model-batch.md)와 [배치](../dev-notes/batch.md)를 따릅니다.

## 지표 정의 불일치로 생기는 문제

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 영업 보고 필레이트 99%, 물류 보고 96% | 영업은 최종 배송 수량, 물류는 최초 할당 수량 기준 | `kpi_definitions`에 지표 코드를 분리(`FILL_RATE_FINAL`, `FILL_RATE_FIRST`) |
| 월말에 회전율이 좋아짐 | 월말 재고만 평균에 사용 | 일별 스냅샷 평균으로 통일 |
| 같은 달 OTIF가 재조회 때마다 바뀜 | 늦게 들어온 배송완료 이벤트로 과거 값 변경 | D+3 확정 후 잠금, 이후 변경은 정정 이력으로 표시 |
| 창고 간 결품률 비교 불가 | 창고마다 판매 대상 상품 범위가 다름 | 창고-상품 취급 마스터 기준으로 분모 산정 |
| 박스 단위 거래처만 필레이트가 낮음 | BOX와 EA 수량을 그대로 합산 | 팩트 적재 시 [단위](../master-data/unit.md) 환산 후 낱개로 저장 |
| 자정 근처 주문 일자 불일치 | 시스템별 타임존, 일 마감 시각 차이 | 업무일 기준 컬럼(`business_date`)을 원천에서 계산해 전달 |

## 개발 체크리스트

- [ ] KPI마다 분자, 분모, 제외 조건, 기준일, 단위를 정의 문서와 `kpi_definitions`에 함께 남긴다.
- [ ] KPI 값은 분자·분모를 저장하고 상위 기간은 합계로 재계산한다.
- [ ] 과거 기간 확정(잠금) 시점과 정정 처리 방식을 정한다.
- [ ] 예측정확도는 SKU-창고 단위, 고정 lag로 계산한다.
- [ ] 재고 정확도 비교 시 실사 시점 스냅샷을 사용한다.
- [ ] 대시보드에 지표 정의 버전과 데이터 기준 시각을 표시한다.

## 관련 문서

- [재고마감](../inventory/stock-closing.md)
- [재고실사](../wms/stock-taking.md)
- [리드타임과 서비스 레벨](./lead-time-service-level.md)
- [공급사 협업](./supplier-collaboration.md)
- [수요예측](./demand-forecasting.md)
- [채찍효과](./bullwhip-effect.md)
