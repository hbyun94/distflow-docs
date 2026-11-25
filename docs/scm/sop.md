---
title: S&OP (판매·운영 계획)
description: 월간 S&OP 사이클, 수요-공급 갭 처리, 계획 버전과 확정, 동결 구간(time fence), S&OP 데이터 모델을 설명합니다.
sidebar_label: S&OP
---

# S&OP (판매·운영 계획)

S&OP(Sales and Operations Planning)는 영업·MD가 보는 수요와 구매·물류가 감당할 수 있는 공급을 **월 1회 하나의 숫자로 합의**하는 프로세스입니다. 시스템 관점에서 S&OP의 산출물은 "합의 수요(consensus demand)" 버전 하나와, 그 수요를 기준으로 한 공급·재고 계획입니다.

| 구분 | 수요예측 | S&OP | 공급계획(MRP) |
| --- | --- | --- | --- |
| 주체 | 수요 담당자, 통계 엔진 | 영업·MD·구매·물류·재무 | 구매 담당자, 계획 엔진 |
| 주기 | 주 | 월 | 일~주 |
| 단위 | 상품 × 창고 × 주 | 상품군 × 월 (필요 시 핵심 상품) | 상품 × 창고 × 일/주 |
| 결과 | 통계 예측 버전 | 합의 수요, 공급 제약, 재고 목표 | 계획오더 |

S&OP는 상품군 단위로 논의하지만 시스템은 상품 단위 데이터를 보관해야 합니다. 상품군 합계를 10% 올리기로 합의했다면 하위 상품에 비례 배분(disaggregation)해 내려보내야 MRP가 계산할 수 있습니다.

## 왜 필요한가

S&OP가 없으면 영업은 행사 목표 수량으로, 구매는 작년 실적으로, 물류는 창고 용량 기준으로 각자 계획을 세웁니다. 그 결과 다음 문제가 반복됩니다.

- 행사 물량이 공급사 생산 능력을 넘는다는 사실을 행사 1주 전에 압니다.
- 시즌 직전 창고 적재율이 100%를 넘어 입고 거부가 발생합니다.
- 재무 예산상 재고금액 한도를 넘는 발주가 월말에 몰립니다.

## 월간 사이클

```mermaid
flowchart LR
  A["1주차: 데이터 수집"] --> B["2주차: 수요계획"]
  B --> C["2주차 말: 공급계획"]
  C --> D["3주차: 사전회의"]
  D --> E["4주차 초: 경영회의"]
  E --> F["합의 버전 게시"]
  F --> G["MRP/DRP 반영"]
```

| 단계 | 시점 | 주요 작업 | 시스템 산출물 |
| --- | --- | --- | --- |
| 데이터 수집 | 월 마감 후 D+3 | 전월 실적 마감, 정확도 측정, 재고 스냅샷 | 전월 실적, WMAPE·Bias 리포트 |
| 수요계획 | 1~2주차 | 통계 예측 + 판촉·신상품·단종 반영, 영업 조정 | `DEMAND` 버전 |
| 공급계획 | 2주차 말 | 공급사 용량, 창고 용량, 예산 대비 제약 계산 | `SUPPLY` 버전, 갭 리스트 |
| 사전회의 | 3주차 | 실무자 간 갭 해소안 마련, 시나리오 비교 | 시나리오 버전 2~3개 |
| 경영회의 | 4주차 초 | 시나리오 선택, 미해결 갭 의사결정 | `CONSENSUS` 버전 확정 |

일정을 시스템 캘린더(`sop_cycles`)로 관리하고 단계별 마감 시각 이후에는 해당 단계 버전을 잠급니다. 마감 후 수정이 필요하면 새 버전을 만들고 사유를 남깁니다.

## 수요-공급 갭 처리

갭은 상품군 × 월 단위로 계산합니다.

```text
갭 = 합의 대상 수요 - (기초 가용재고 + 공급 가능량 - 기말 목표재고)
```

| 항목 | 11월 | 12월 |
| --- | ---: | ---: |
| 수요계획 | 12,000 | 15,000 |
| 기초 가용재고 | 3,000 | 1,500 |
| 공급 가능량(공급사 회신) | 10,500 | 13,000 |
| 기말 목표재고 | 1,500 | 2,000 |
| 충족 가능 수요 | 12,000 | 12,500 |
| 갭 | 0 | 2,500 |

11월은 `3,000 + 10,500 - 1,500 = 12,000`으로 충족됩니다. 12월은 `1,500 + 13,000 - 2,000 = 12,500`이라 2,500이 부족합니다. 갭 해소안은 보통 다음 순서로 검토합니다.

| 해소안 | 효과 | 비용·위험 |
| --- | --- | --- |
| 선행 매입(pre-build) | 11월에 공급 여유분 추가 확보 | 보관비, 창고 용량 초과 |
| 대체 공급사 | 공급 가능량 증가 | 단가 상승, 품질 검증 |
| 목표재고 하향 | 기말 목표 2,000 → 1,500 | 1월 결품 위험 |
| 수요 조정(demand shaping) | 판촉 축소, 대체 상품 노출 | 매출 감소 |
| 배분 규칙 적용 | 채널별 우선순위로 부족분 분배 | 일부 채널 서비스 레벨 하락 |

예를 들어 11월 공급사에 1,500 추가 생산을 요청하고(선행 매입) 12월 목표재고를 1,000 낮추면 12월 갭은 `2,500 - 1,500 - 1,000 = 0`이 됩니다. 이 결정은 시나리오 버전으로 저장되고 경영회의에서 선택되면 `CONSENSUS`로 승격됩니다. 해소되지 않은 갭은 [배분계획](./distribution-planning.md)의 공정 배분 입력이 됩니다.

## 계획 버전과 확정

```mermaid
stateDiagram-v2
  state "작성중" as DRAFT
  state "검토중" as REVIEW
  state "확정" as APPROVED
  state "게시" as PUBLISHED
  state "대체됨" as SUPERSEDED
  [*] --> DRAFT
  DRAFT --> REVIEW
  REVIEW --> DRAFT
  REVIEW --> APPROVED
  APPROVED --> PUBLISHED
  PUBLISHED --> SUPERSEDED
```

| 상태 | 의미 | 수정 가능 여부 |
| --- | --- | --- |
| `DRAFT` | 담당자 작업 중 | 가능 |
| `REVIEW` | 사전회의 검토 대상 | 코멘트만 가능 |
| `APPROVED` | 경영회의 승인 | 불가 |
| `PUBLISHED` | MRP·DRP가 참조하는 현행 버전 | 불가 |
| `SUPERSEDED` | 다음 달 게시로 대체됨 | 불가(조회 전용) |

`PUBLISHED` 버전은 사이클당 1개만 존재해야 하므로 게시 처리에서 이전 버전을 `SUPERSEDED`로 바꾸는 작업과 새 버전 게시를 한 트랜잭션으로 묶습니다.

### 동결 구간(time fence)

확정된 계획이라도 가까운 기간은 바꾸면 실행 비용이 크므로 구간별로 변경 권한을 다르게 둡니다.

| 구간 | 기간(예시) | 변경 규칙 |
| --- | --- | --- |
| 동결(frozen) | 0~2주 | 변경 불가. 긴급 시 구매팀장 승인 + 사유 코드 |
| 조정(slushy) | 3~6주 | 수량 ±20% 이내만 허용, 상품 추가 불가 |
| 자유(liquid) | 7주 이후 | 다음 S&OP에서 자유 변경 |

동결 구간 길이는 공급 리드타임에 맞춥니다. 수입 상품처럼 리드타임이 8주면 동결 구간도 8주가 되어야 의미가 있습니다. 그래서 time fence는 전사 단일 값이 아니라 **공급사 또는 상품군 속성**으로 둡니다. MRP는 동결 구간 안의 계획오더를 새로 만들거나 줄이지 않고, 부족분을 예외 메시지로만 냅니다.

## 데이터 모델

```sql
CREATE TABLE sop_cycles (
  id BIGINT PRIMARY KEY,
  cycle_month CHAR(7) NOT NULL,              -- 2026-12
  data_cutoff_at TIMESTAMP NOT NULL,
  demand_lock_at TIMESTAMP NOT NULL,
  supply_lock_at TIMESTAMP NOT NULL,
  exec_meeting_at TIMESTAMP NOT NULL,
  cycle_status VARCHAR(20) NOT NULL,         -- OPEN, DEMAND_LOCKED, SUPPLY_LOCKED, CLOSED
  UNIQUE (cycle_month)
);

CREATE TABLE plan_versions (
  id BIGINT PRIMARY KEY,
  sop_cycle_id BIGINT NOT NULL,
  plan_type VARCHAR(20) NOT NULL,            -- DEMAND, SUPPLY, SCENARIO, CONSENSUS
  base_forecast_version_id BIGINT NULL,      -- 출발점 통계 예측 버전
  scenario_name VARCHAR(100) NULL,
  version_status VARCHAR(20) NOT NULL,       -- DRAFT, REVIEW, APPROVED, PUBLISHED, SUPERSEDED
  approved_by BIGINT NULL,
  approved_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL
);
-- 게시 버전은 계획 유형별 1개
CREATE UNIQUE INDEX ux_plan_versions_published
  ON plan_versions (plan_type) WHERE version_status = 'PUBLISHED';

CREATE TABLE sop_plan_lines (
  plan_version_id BIGINT NOT NULL,
  product_group_id BIGINT NOT NULL,
  plan_month CHAR(7) NOT NULL,
  demand_qty DECIMAL(18, 3) NOT NULL,
  supply_qty DECIMAL(18, 3) NOT NULL,
  opening_stock_qty DECIMAL(18, 3) NOT NULL,
  target_ending_stock_qty DECIMAL(18, 3) NOT NULL,
  gap_qty DECIMAL(18, 3) NOT NULL,           -- 양수면 공급 부족
  demand_amount DECIMAL(18, 2) NULL,         -- 재무 검토용 금액 환산
  PRIMARY KEY (plan_version_id, product_group_id, plan_month)
);

CREATE TABLE plan_change_logs (
  id BIGINT PRIMARY KEY,
  plan_version_id BIGINT NOT NULL,
  product_id BIGINT NULL,
  plan_date DATE NOT NULL,
  fence_zone VARCHAR(10) NOT NULL,           -- FROZEN, SLUSHY, LIQUID
  before_qty DECIMAL(18, 3) NOT NULL,
  after_qty DECIMAL(18, 3) NOT NULL,
  reason_code VARCHAR(30) NOT NULL,
  changed_by BIGINT NOT NULL,
  changed_at TIMESTAMP NOT NULL
);
```

상품군 합의 수량을 상품 단위로 내릴 때는 직전 통계 예측 비율로 배분하고, 반올림 잔차는 비율이 가장 큰 상품에 몰아줍니다. 그렇지 않으면 상품 합계와 상품군 합계가 1~2개씩 어긋나 회의 자료와 MRP 입력이 다르게 됩니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 회의 직전 숫자 변경 | 영업 조정이 마감 후 입력됨 | 단계 잠금 후 입력은 다음 버전으로 강제 |
| 상품군 합계 불일치 | 상품군 마스터가 사이클 중 변경 | 사이클 시작 시점 상품군 매핑을 스냅샷 |
| 동결 구간 긴급 증량 | 대형 거래처 특판 | 승인 워크플로 + `plan_change_logs` 기록 |
| 게시 버전 2개 | 동시 게시 요청 | 부분 유니크 인덱스, 게시 API 멱등키 |
| 신상품 누락 | 상품 등록이 사이클 이후 | 다음 사이클 전까지 수요계획 수기 추가 허용 |

## 개발 체크리스트

- [ ] 사이클 단계별 마감 시각과 잠금이 시스템으로 강제되는가
- [ ] 통계·조정·시나리오·합의 버전이 서로 다른 행으로 남는가
- [ ] 상품군 → 상품 배분 시 합계가 정확히 일치하는가
- [ ] time fence가 공급사·상품군 속성으로 관리되는가
- [ ] 동결 구간 변경에 승인자와 사유가 기록되는가

## 관련 문서

- [SCM 개요](./overview.md)
- [수요예측](./demand-forecasting.md)
- [공급계획과 MRP](./supply-planning.md)
- [배분계획(DRP)](./distribution-planning.md)
- [상태 설계](../dev-notes/status-design.md)
