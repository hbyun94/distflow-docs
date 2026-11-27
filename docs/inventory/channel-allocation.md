---
title: 채널별 재고 배분
description: 자사몰, 여러 외부몰, 매장에 같은 재고를 팔 때 채널별 노출 수량을 계산하고 초과 판매를 막는 배분 방식과 동기화 설계
sidebar_label: 채널별 재고 배분
---

# 채널별 재고 배분

채널별 재고 배분은 하나의 가용재고를 자사몰, 외부몰, 매장 같은 판매 채널에 "얼마씩 보여줄지" 정하는 규칙입니다. 재고는 한 덩어리인데 채널마다 재고가 반영되는 속도가 달라서, 모든 채널에 가용재고를 그대로 보여주면 동기화 지연 동안 들어온 주문이 실제 재고를 넘어섭니다. 가용재고 계산 자체는 [가용재고](./available-stock.md)를 따르고, 이 문서는 그 값을 채널별로 나누는 단계만 다룹니다.

| 구분 | 가용재고 | 채널 노출 재고 | 채널 보장분 |
| --- | --- | --- | --- |
| 정의 | 새 주문에 쓸 수 있는 전사 수량 | 특정 채널에 전송하는 수량 | 특정 채널 전용으로 떼어 둔 수량 |
| 합계 성질 | 실제 재고와 일치 | 채널 합계가 가용재고보다 클 수 있음 | 합계가 가용재고 이하 |

## 왜 필요한가

외부몰은 주문 수집과 재고 전송이 5~30분 주기라 그 사이 각 채널이 서로의 판매를 모른 채 같은 수량을 팝니다. 품절 취소가 잦으면 외부몰 판매자 지표가 떨어지고, 자사몰·매장 픽업처럼 지켜야 할 몫도 생깁니다.

```text
가용재고 10, 완충 없이 외부몰 A(10분 주기), B(30분 주기) 모두 10 노출
00~30분 : A에서 6개 판매 (10분마다 수집, 내부 가용재고 4로 감소)
          B는 30분 동안 계속 10으로 노출, 7개 판매
30분    : B 주문 수집 → 주문 합계 13, 가용재고 10 → 3개 초과 판매
```

## 배분 방식 비교

| 방식 | 동작 | 단점 | 적합한 경우 |
| --- | --- | --- | --- |
| 공유 풀 + 채널 완충 | 모든 채널이 같은 가용재고에서 채널별 완충만 뺌 | 우선순위 표현 불가 | 대부분의 일반 상품 |
| 고정 비율 할당 | 가용재고를 비율로 나눠 채널 전용으로 | 한 채널 품절, 다른 채널 재고 남음 | 채널 계약 물량, 한정 수량 행사 |
| 우선순위 채널 보호 | 우선 채널 몫을 남기고 나머지만 다른 채널에 노출 | 보호 수량이 과하면 기회 손실 | 자사몰·매장 픽업 우선 |
| 하이브리드 | 채널별 보장분 + 나머지 공유 풀 | 소진 추적이 복잡 | 채널 수가 많은 경우 |

공유 풀과 우선순위 보호는 하이브리드의 특수한 경우이므로, 구현은 하이브리드 하나로 하고 정책값으로 방식을 표현합니다.

## 채널 노출 재고 계산

```text
공유 풀         = 가용재고 - Σ 전 채널 보장분 잔량 - (설정 시) 안전재고
노출(c) 계산값  = 보장분 잔량(c) + max(0, 공유 풀 - 완충(c))
노출(c) 전송값  = min(상한(c), 계산값), 단 계산값 ≤ 품절 임계(c) 이면 0
고정 비율       = max(0, 할당 잔량(c) - 완충(c))
```

발주 기준 [안전재고](./safety-stock.md)는 판매 금지 수량이 아니므로 기본적으로 노출에서 빼지 않고, 뺄지는 채널 정책 플래그로 분리합니다.

### 수치 예시: 가용재고 100, 채널 3개

채널 설정은 자사몰(주문 즉시 조건부 예약, 완충 0), 외부몰 A(10분 주기, 완충 8), 외부몰 B(30분 주기, 완충 15)입니다.

| 방식 | 정책 | 자사몰 | 외부몰 A | 외부몰 B |
| --- | --- | ---: | ---: | ---: |
| 공유 풀 + 완충 | 보장분 없음, 공유 풀 100 | 100 | 92 | 85 |
| 고정 비율 | 50 : 30 : 20 | 50 | 22 | 5 |
| 우선순위 보호 | 자사몰 보장 30, 공유 풀 70 | 100 | 62 | 55 |
| 하이브리드 | 자사몰 보장 20, A 보장 10, 공유 풀 70 | 90 | 72 | 55 |

```text
[하이브리드]
공유 풀   = 100 - (20 + 10) = 70
자사몰    = 20 + max(0, 70 - 0)  = 90
외부몰 A  = 10 + max(0, 70 - 8)  = 72   (실제 사용 가능 80 중 8은 지연 흡수 여유)
외부몰 B  =  0 + max(0, 70 - 15) = 55
```

노출 합계(공유 풀 방식 277)가 가용재고보다 큰 것은 정상입니다. 주문은 예약 시점에 조건부 UPDATE로 다시 검증되므로 노출 재고는 최종 방어선이 아닙니다. 채널 주문은 보장분을 먼저 소진하고 공유 풀을 씁니다. 반대로 하면 다른 채널이 먼저 품절됩니다.

## 동기화 주기와 완충 수량

완충 수량은 내부 재고 감소를 채널이 알기까지 그 채널에서 팔릴 수 있는 최대 수량입니다.

```text
완충(c) = 피크 분당 판매량(c) × (재고 전송 주기 + 외부몰 반영 지연)
외부몰 A = 0.6개/분 × (10분 + 3분) = 7.8 → 8
외부몰 B = 0.4개/분 × (30분 + 7분) = 14.8 → 15
```

피크 판매량은 최근 4주 같은 요일·시간대의 10분 단위 최대값을 씁니다(평균은 피크에 부족). 반영 지연은 전송 성공 후 상품 페이지에 수량이 보이기까지의 시간을 몰마다 실측합니다. 판매가 적은 상품은 채널 기본 완충(예: 1)을 하한으로 두고, 행사 상품은 별도 지정합니다.

## 품절 임박 시 노출 0 처리

| 시점 | 노출 계산값 | 전송값 (품절 임계 3, 재노출 임계 6) |
| --- | ---: | ---: |
| 10:00 | 5 | 5 |
| 10:10 | 3 | 0 (품절 처리) |
| 10:20 | 4 | 0 (재노출 임계 미만 유지) |
| 11:00 | 7 | 7 (반품 입고로 재노출) |

- 임계를 둘로 나눠 3과 4 사이에서 품절·판매재개가 반복되는 것을 막습니다.
- 0 전송은 우선 큐로 보내고, 같은 상품 메시지를 합치는 대기 시간도 적용하지 않습니다.
- 세트 상품은 구성품 중 하나라도 품절 임계에 걸리면 0을 보냅니다.

## 판매 속도 기반 재배분

고정 비율이나 보장분은 시간이 지나면 판매 속도와 어긋납니다. 커버 일수(잔량 ÷ 일 판매)가 채널 간에 크게 벌어지면 남은 수량을 판매 속도 비율로 다시 나눕니다.

```text
50 : 30 : 20 으로 시작, 2일 경과
          잔량   일 판매   커버 일수
자사몰     44     3.0      14.7일
외부몰 A    2    14.0       0.1일
외부몰 B   17     1.5      11.3일
합계       63    18.5

재배분 = 63 × 채널 일 판매 / 18.5
자사몰 10.2 → 10,  외부몰 A 47.7 → 48,  외부몰 B 5.1 → 5   (합계 63)
```

재배분은 하루 1~2회 배치로 하고 1회 변경 폭과 최소 보장(예: 5개)을 둡니다. 판매 속도는 품절 기간을 빼고 계산해야 품절 채널이 계속 밀리지 않습니다([수요 예측](../ordering/demand-forecast.md)의 품절 보정).

## 데이터 모델

```sql
CREATE TABLE channel_stock_policies (
  id                     BIGINT PRIMARY KEY,
  channel_id             BIGINT        NOT NULL,
  product_id             BIGINT        NULL,        -- NULL이면 채널 기본 정책
  warehouse_id           BIGINT        NOT NULL,
  allocation_mode        VARCHAR(20)   NOT NULL,    -- SHARED, FIXED_RATIO, HYBRID
  allocation_ratio       DECIMAL(5,4)  NULL,
  reserved_qty           DECIMAL(18,3) NOT NULL DEFAULT 0, -- 보장분
  buffer_qty             DECIMAL(18,3) NOT NULL DEFAULT 0, -- 완충
  soldout_threshold_qty  DECIMAL(18,3) NOT NULL DEFAULT 0,
  resume_threshold_qty   DECIMAL(18,3) NOT NULL DEFAULT 0,
  max_exposure_qty       DECIMAL(18,3) NULL,
  deduct_safety_stock    BOOLEAN       NOT NULL DEFAULT FALSE,
  valid_from             TIMESTAMP     NOT NULL,
  UNIQUE (channel_id, product_id, warehouse_id, valid_from)
);

CREATE TABLE channel_stock_exposures (
  channel_id             BIGINT        NOT NULL,
  product_id             BIGINT        NOT NULL,
  reserved_remaining_qty DECIMAL(18,3) NOT NULL DEFAULT 0, -- 보장분 잔량
  target_qty             DECIMAL(18,3) NOT NULL,    -- 임계·상한 적용 후 전송 대상
  last_sent_qty          DECIMAL(18,3) NULL,        -- 마지막 전송 성공 값
  calc_seq               BIGINT        NOT NULL,    -- 계산마다 증가
  sent_seq               BIGINT        NULL,        -- 성공 전송된 calc_seq
  last_synced_at         TIMESTAMP     NULL,
  PRIMARY KEY (channel_id, product_id)
);

CREATE TABLE channel_stock_sync_logs (
  id                     BIGINT PRIMARY KEY,
  channel_id             BIGINT        NOT NULL,
  product_id             BIGINT        NOT NULL,
  calc_seq               BIGINT        NOT NULL,
  sync_type              VARCHAR(20)   NOT NULL,    -- DELTA, SOLDOUT, FULL
  requested_qty          DECIMAL(18,3) NOT NULL,
  interface_message_id   BIGINT        NOT NULL,
  result_status          VARCHAR(20)   NOT NULL,    -- SUCCESS, FAILED, SKIPPED_STALE
  requested_at           TIMESTAMP     NOT NULL
);
```

`calc_seq`와 `sent_seq`가 다르면 미동기화 상태입니다. 전송 직전에 더 큰 `calc_seq`가 있으면 오래된 메시지는 `SKIPPED_STALE`로 버립니다. 전송 자체는 `interface_messages`(READY / PROCESSING / SUCCESS / FAILED / RETRY_WAITING)로 처리하고, 세트·묶음 옵션 변환은 [외부몰 연동](../integration/external-mall.md)의 상품 매핑을 따릅니다.

## 동기화 실패 처리

| 실패 유형 | 처리 |
| --- | --- |
| 일시 오류, 호출 한도 초과 | `RETRY_WAITING`, 재시도 때 예전 페이로드가 아니라 최신 `target_qty`로 다시 만듦 |
| 감소 방향 전송 연속 실패 | 차이가 완충보다 크거나 10분 지속 시 알림, 판매중지 API 호출 |
| 일괄 전송 일부 실패 | 항목별 응답으로 성공분만 `sent_seq` 갱신 |
| 어댑터 장애 | 채널 판매 일시 중지, 복구 후 `FULL` 먼저 |

몰 쪽 재고는 고객 취소 시 자동 복원되거나 수동 수정되기도 하므로 하루 1~2회 `FULL` 덮어쓰기로 정리합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 보장분이 남았는데 채널 품절 | 보장분 소진 순서 오류 | 채널 주문은 보장분 먼저 소진 |
| 품절·판매재개 반복 | 임계 하나만 사용 | 품절·재노출 임계 분리 |
| 재배분에서 한 채널이 계속 밀림 | 품절 기간 판매 0 포함 | 품절 기간 제외한 판매 속도 |

## 개발 체크리스트

- [ ] 채널별 완충이 동기화 주기와 반영 지연으로 산정되는가
- [ ] 보장분, 공유 풀, 고정 비율을 하나의 정책 구조로 표현하는가
- [ ] 품절·재노출 임계가 분리되고 0 전송이 우선 처리되는가
- [ ] 전송이 `calc_seq`로 순서를 보장하고 재시도 시 최신 값을 쓰는가
- [ ] 감소 방향 전송 실패를 감시하고 판매중지 경로가 있는가
- [ ] 정기 전체 덮어쓰기와 재배분 배치가 있는가

## 관련 문서

- [가용재고](./available-stock.md)
- [외부몰 연동](../integration/external-mall.md)
- [주문 재고 예약](../order-sales/order-inventory-reservation.md)
- [수요 예측](../ordering/demand-forecast.md)
- [리드타임 관리](../ordering/lead-time.md)
