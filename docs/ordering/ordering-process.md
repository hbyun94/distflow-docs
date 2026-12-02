---
title: 발주 프로세스
description: 발주 필요 판단부터 발주 승인과 입고 예정 생성까지의 흐름
sidebar_label: 발주 프로세스
---

# 발주 프로세스

발주 프로세스는 필요한 상품과 수량을 결정하고 공급사에 구매 요청을 확정하는 흐름입니다. 수요 예측, 재고 기준, 운영자 판단이 함께 들어가며, 결과물은 공급사와의 거래 문서인 발주서입니다.

핵심 원칙은 **자동 발주 후보와 실제 발주 확정을 분리하는 것**입니다. 후보는 재고와 판매량이 바뀔 때마다 재계산될 수 있지만, 확정 발주는 공급사에 전달된 순간부터 임의로 고칠 수 없는 약속이 됩니다.

## 후보와 확정 발주의 차이

| 항목 | 발주 후보 (`purchase_suggestions`) | 확정 발주 (`purchase_orders`) |
| --- | --- | --- |
| 생성 주체 | 배치 또는 화면 계산 | 담당자 승인 또는 자동 확정 규칙 |
| 재계산 | 언제든 덮어쓰기 가능 | 불가, 변경은 차수(revision)로 관리 |
| 공급사 노출 | 없음 | EDI/포털/메일로 전송 |
| 재고 영향 | 없음 | 미입고 잔량이 입고 예정 재고로 집계 |
| 삭제 | 물리 삭제 허용 | 취소 상태로만 종료 |

## 왜 필요한가

상품이 부족하면 판매 기회를 잃고, 과다 발주는 보관 비용과 폐기 손실을 늘립니다. 동시에 발주는 회사의 지급 의무를 만드는 행위이므로 금액 한도, 결재, 공급사 조건 검증이 빠지면 내부 통제 문제가 됩니다. 발주 프로세스는 재고 적정성과 통제를 함께 보장하는 장치입니다.

## 전체 흐름

```mermaid
flowchart TD
  A["후보 생성 배치"] --> B["담당자 검토/수량 조정"]
  B --> C["공급사별 묶음"]
  C --> D{"승인 필요?"}
  D -- "예" --> E["결재"]
  D -- "아니오" --> F["발주 확정"]
  E --> F
  F --> G["공급사 전송"]
  G --> H["공급사 확정/납기 회신"]
  H --> I["ASN 수신"]
  I --> J["WMS 입고 예정 생성"]
```

1. **후보 생성**: 야간 배치가 상품·창고별 재고 포지션을 계산하고 재주문점 이하이거나 정기 발주일인 상품을 후보로 만듭니다. 계산 방식은 [재발주 수량](./reorder-quantity.md)을 참고합니다.
2. **검토/조정**: 담당자는 행사 계획, 신상품, 단종 예정 등을 반영해 수량을 수정합니다. 시스템이 MOQ·배수로 맞춘 수량(`system_adjusted_qty`)과 담당자 수정 수량(`manual_qty`)을 따로 남겨 "규칙이 바꾼 것"과 "사람이 바꾼 것"을 사후에 구분할 수 있게 합니다.
3. **공급사별 묶음**: 같은 공급사, 같은 입고 창고, 같은 납기 희망일의 후보를 한 발주서로 묶습니다. 공급사 최소 발주 금액에 못 미치면 다음 발주일로 이월할지 경고합니다.
4. **승인**: 유형과 금액에 따라 결재 단계를 둡니다.
5. **확정/전송**: 발주 번호를 채번하고 공급사에 전송합니다. 전송 실패는 발주 상태가 아니라 연동 상태로 관리합니다.
6. **공급사 회신**: 공급사가 수량·납기를 확정하거나 일부 거절합니다.
7. **입고 예정 생성**: ASN 또는 확정 발주를 기준으로 WMS 입고 예정을 만듭니다.

## 발주 유형별 처리 차이

| 단계 | 정기 `PERIODIC` | 수시 `AD_HOC` | 긴급 `URGENT` | 자동 `AUTO` |
| --- | --- | --- | --- | --- |
| 후보 생성 | 발주 요일 배치 | 담당자 직접 작성 | 담당자 직접 작성 | ROP 도달 배치 |
| 수량 기준 | 목표재고까지 보충 | 수동 | 결품 해소 최소 수량 | 고정 발주량 Q |
| 승인 | 금액 기준 | 항상 필요 | 사후 승인 허용 | 상한 이내면 생략 |
| 납기 | 표준 리드타임 | 협의 | 단축 납기, 할증 | 표준 리드타임 |
| 묶음 | 공급사별 1건 | 개별 | 개별 | 공급사별 1건 |

## 승인 규칙 예시

| 조건 | 결재선 |
| --- | --- |
| 자동 발주, 라인 금액 50만 원 이하, 권장 수량 대비 변경 없음 | 승인 생략 |
| 발주 금액 500만 원 이하 | 팀장 |
| 발주 금액 500만 원 초과 | 팀장 → 구매 본부장 |
| 권장 수량 대비 150% 초과 수정 | 금액과 무관하게 팀장 승인 |
| 긴급 발주 | 선 확정 후 24시간 내 사후 승인 |

권장 수량 대비 과도한 수정을 별도로 잡는 이유는 오타(120을 1200으로 입력)가 실제 사고의 가장 흔한 원인이기 때문입니다.

## 수치 예시

시스템이 A 상품 120개 발주를 추천했지만 담당자가 다음 주 행사 계획을 반영해 200개로 수정하고 승인한 경우입니다.

```text
계산 필요 수량(suggested_qty)       = 110
입수량 24, 배수 올림               → ceil(110 / 24) = 5 BOX = 120
시스템 조정(system_adjusted_qty)    = 120, system_adjust_reason = MULTIPLE_UP

담당자 입력                         = 200   (시스템 권장 대비 약 167%)
입수량 24, 배수 올림               → 200 / 24 = 8.33 → 9 BOX = 216
담당자 수정(manual_qty)             = 216, manual_reason = PROMOTION (권장 대비 180%)
승인 규칙                          → 150% 초과 수정이므로 팀장 승인 필요
발주 전환 수량                      = manual_qty 216
```

발주 전환 수량은 `manual_qty`가 있으면 그 값, 없으면 `system_adjusted_qty`입니다. 담당자 입력도 배수에 맞춰 저장해야 공급사가 받을 수 없는 수량이 나가지 않습니다. 승인 규칙의 "권장 수량 대비"는 `system_adjusted_qty` 기준입니다.

## 데이터 설계 포인트

```sql
CREATE TABLE purchase_suggestions (
  id               BIGINT PRIMARY KEY,
  plan_date        DATE         NOT NULL,          -- 후보 계산 기준일
  product_id       BIGINT       NOT NULL,
  warehouse_id     BIGINT       NOT NULL,
  supplier_id      BIGINT       NOT NULL,
  po_type          VARCHAR(20)  NOT NULL,          -- PERIODIC, AUTO 등
  -- 계산 입력 ("왜 이만큼인가"를 설명하기 위한 스냅샷)
  stock_position   DECIMAL(18,3) NOT NULL,         -- 계산 시점 재고 포지션
  avg_daily_demand_qty DECIMAL(18,3) NOT NULL,     -- 일 기준 수요 (demand_forecasts.base_daily_qty)
  forecast_method  VARCHAR(20)  NOT NULL,          -- SMA7, WMA3W, NEW_ITEM_REF (demand_forecasts.method)
  forecast_date    DATE         NOT NULL,          -- 사용한 예측의 계산 기준일
  lead_time_days   DECIMAL(8,2) NOT NULL,          -- 적용 리드타임 (lead_time_masters.applied_lt_days)
  review_cycle_days INT         NULL,              -- 정기발주 검토 주기 R
  safety_stock_qty DECIMAL(18,3) NOT NULL,         -- 적용 안전재고
  term_id          BIGINT       NULL,              -- 적용 공급 조건 (supplier_product_terms.term_id)
  -- 수량 단계
  suggested_qty    DECIMAL(18,3) NOT NULL,         -- 계산 필요 수량 (MOQ·배수 조정 전)
  system_adjusted_qty DECIMAL(18,3) NOT NULL,      -- 시스템 조정 후 권장 수량
  system_adjust_reason VARCHAR(30) NULL,           -- MULTIPLE_UP, ROUND_DOWN, MOQ_UP, MIN_AMOUNT_FILL (최종 수량을 정한 규칙)
  manual_qty       DECIMAL(18,3) NULL,             -- 담당자 수정 수량 (배수 반영 후)
  manual_reason    VARCHAR(30)  NULL,              -- PROMOTION, NEW_ITEM, DISCONTINUE 등
  manual_by        BIGINT       NULL,
  suggestion_status VARCHAR(20) NOT NULL,          -- OPEN, CONVERTED, DISMISSED
  po_line_id       BIGINT       NULL,              -- 확정 시 연결된 발주 라인
  created_at       TIMESTAMP    NOT NULL,
  UNIQUE (plan_date, product_id, warehouse_id),
  CHECK (manual_qty IS NULL OR manual_reason IS NOT NULL)
);
```

후보를 발주로 전환할 때는 후보 상태를 `OPEN`에서 `CONVERTED`로 바꾸는 조건부 UPDATE로 중복 전환을 막습니다. 두 담당자가 같은 후보를 동시에 발주로 만들면 중복 발주가 되기 때문입니다.

```sql
UPDATE purchase_suggestions
   SET suggestion_status = 'CONVERTED', po_line_id = :po_line_id
 WHERE id = :id AND suggestion_status = 'OPEN';
-- 영향 행 수가 0이면 이미 전환된 후보이므로 트랜잭션 롤백
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 배치 재실행으로 후보가 두 배 | 후보 유니크 키 없음 | `(plan_date, product_id, warehouse_id)` 유니크, 재실행 시 `OPEN`만 덮어쓰기 |
| 후보 검토 중 재고가 바뀜 | 검토가 오래 걸림 | 확정 직전 재고 포지션 재계산 후 차이가 크면 경고 |
| 공급사 전송 실패 | EDI/메일 장애 | 발주는 `APPROVED` 유지, 연동 상태 `FAILED`로 재시도 |
| 공급사가 일부 수량 거절 | 공급사 재고 부족 | 확정 수량만 입고 예정, 나머지는 취소 후 재후보화 |
| 단종 상품이 자동 발주됨 | 상품 마스터 발주 가능 여부 미확인 | 후보 생성 시 `orderable` 플래그와 공급사 계약 유효기간 검증 |
| 최소 발주 금액 미달 | 소량 후보만 존재 | 이월 또는 다른 후보 앞당겨 묶기 |

## 개발 체크리스트

- [ ] 후보와 확정 발주를 별도 테이블로 두고 후보 전환을 조건부 UPDATE로 처리했는가
- [ ] 계산 입력(일 수요, 예측 방식, 리드타임, 적용 `term_id`)과 시스템 조정·담당자 수정 수량·사유를 구분해 저장하는가
- [ ] 발주 유형별 승인 규칙이 코드가 아니라 설정으로 관리되는가
- [ ] 공급사 전송 실패가 발주 상태를 오염시키지 않는가
- [ ] 단종·발주 불가 상품과 계약 만료 공급사를 후보 단계에서 거르는가
- [ ] 후보 배치가 재실행되어도 결과가 중복되지 않는가

## 관련 문서 링크

- [발주 개요](./overview.md)
- [발주서](./purchase-order.md)
- [재발주 수량](./reorder-quantity.md)
- [발주에서 입고까지](./ordering-to-inbound.md)
- [SCM이란](../scm/overview.md)
- [동시성](../dev-notes/concurrency.md)
