---
title: 배송 추적
description: 배송 상태 이력과 고객 안내 상태를 관리하는 방법
sidebar_label: 배송 추적
---

# 배송 추적

배송 추적은 택배사나 배송 시스템에서 받은 상태 이벤트를 저장하고, 배송 건의 최신 상태로 반영하고, 정상 흐름에서 벗어난 건을 찾아내는 기능입니다. 단순 조회 화면이 아니라 **이벤트 수집 → 이력 저장 → 상태 반영 → 이상 감지**로 이어지는 파이프라인으로 봐야 합니다.

| 구분 | 추적 이벤트 이력 | 배송 건 최신 상태 | 고객 안내 상태 |
| --- | --- | --- | --- |
| 저장 위치 | `delivery_tracking_events` | `shipments.delivery_status` | 화면·알림 문구 |
| 성격 | 원본 그대로 누적 | 순서 검증 후 갱신 | 표준 상태를 묶어 표시 |
| 수정 | 하지 않음 | 전이 규칙에 따라 갱신 | 문구 정책 변경 가능 |
| 주 사용자 | 개발자, 정산 대사 | 운영자, OMS | 고객, 상담원 |

## 왜 필요한가

- 고객은 "지금 어디쯤인지"를 묻고, 운영자는 "멈춰 있는 건이 무엇인지"를 묻습니다. 최신 상태 하나로는 두 질문에 모두 답할 수 없습니다.
- 택배사 이벤트는 늦게, 중복으로, 순서가 뒤바뀌어 들어옵니다. 원본을 남기지 않으면 분쟁 시 근거가 없습니다.
- 배송완료 시각은 구매확정, 반품 가능 기한, 매출 인식 기준일로 쓰입니다. 추적이 틀리면 정산까지 틀립니다.

## 이벤트 수집과 반영 흐름

```mermaid
flowchart TD
  A["웹훅 수신"] --> C["원본 저장"]
  B["폴링 배치"] --> C
  C --> D{"중복 이벤트?"}
  D -->|"예"| E["무시"]
  D -->|"아니오"| F["표준 상태 매핑"]
  F --> G{"매핑 존재?"}
  G -->|"아니오"| H["UNMAPPED 저장, 알림"]
  G -->|"예"| I{"순서값 비교"}
  I -->|"현재보다 큼"| J["배송 건 상태 갱신"]
  I -->|"같음"| N{"event_at이 현재보다 늦음?"}
  N -->|"예"| J
  N -->|"아니오"| K["이력만 저장"]
  I -->|"현재보다 작음"| P{"허용 전이 목록에 있음?"}
  P -->|"예: DELIVERY_FAILED에서 OUT_FOR_DELIVERY"| J
  P -->|"아니오"| K
  J --> L["OMS 이벤트 발행"]
  J --> M["고객 알림"]
```

웹훅을 주 경로로, 폴링을 보완 경로로 쓰는 구조와 서명 검증, 호출 한도 관리는 [택배사 연동](../integration/courier.md)에서 다룹니다. 이 문서는 수집 이후 내부에서 이벤트를 어떻게 다루는지에 집중합니다.

중복 판정은 `(courier_code, waybill_no, raw_status_code, event_at)` 유니크 키로 처리합니다. 웹훅과 폴링이 같은 이벤트를 각각 가져와도 한 건만 남습니다.

## 순서 역전 처리

상태 이벤트가 순서대로 오지 않을 수 있습니다. 반영 규칙은 [택배사 연동](../integration/courier.md)과 같습니다.

- 순서값이 현재보다 크면 갱신합니다.
- 순서값이 같으면 `event_at`이 늦은 쪽을 적용합니다(예: 재배송 중 `OUT_FOR_DELIVERY`가 두 번 오는 경우).
- 순서값이 작으면 이력만 저장합니다. 단, 허용 전이 목록에 있는 정상 흐름은 예외로 갱신합니다. 대표적인 예가 `DELIVERY_FAILED`(60) 후 재배송 `OUT_FOR_DELIVERY`(50)이며, 이때도 `event_at`이 현재 상태의 시각보다 늦어야 합니다.
- 끝 상태(`DELIVERED`, `RETURNED_TO_SENDER`) 이후의 역행은 허용 전이에 넣지 않습니다.

```text
수신 순서   event_at           원본 코드  표준 상태          순서값  처리
1          06-30 05:12        20        IN_TRANSIT        40     상태 갱신 (10 → 40)
2          06-29 21:40        11        PICKED_UP         30     이력만 저장 (30 < 40)
3          06-30 13:02        91        DELIVERED         90     상태 갱신 (40 → 90)
4          06-30 09:15        82        OUT_FOR_DELIVERY  50     이력만 저장 (50 < 90)
```

`IN_TRANSIT` 이후 `PICKED_UP` 이벤트가 늦게 들어오면 최신 상태는 유지하고 이력에는 원본 이벤트를 남깁니다. 다만 늦게 온 `PICKED_UP`의 `event_at`은 집화 시각으로 쓸 수 있으므로, `shipments.picked_up_at`이 비어 있으면 채웁니다. 상태와 시각을 분리해서 갱신하는 것이 핵심입니다.

갱신 쿼리는 낙관적 조건으로 동시성을 막습니다.

```sql
-- 일반 갱신: 순서값이 크거나, 같으면 event_at이 늦을 때
UPDATE shipments
   SET delivery_status = 'DELIVERED',
       status_seq      = 90,
       last_event_at   = TIMESTAMP '2026-06-30 13:02:00',
       delivered_at    = TIMESTAMP '2026-06-30 13:02:00',
       version         = version + 1
 WHERE id = 50021
   AND (status_seq < 90
        OR (status_seq = 90 AND last_event_at < TIMESTAMP '2026-06-30 13:02:00'));
-- 0건이면 이력만 남은 것

-- 허용 전이 예외: DELIVERY_FAILED(60) -> OUT_FOR_DELIVERY(50) 재배송
UPDATE shipments
   SET delivery_status = 'OUT_FOR_DELIVERY',
       status_seq      = 50,
       last_event_at   = TIMESTAMP '2026-07-01 08:40:00',
       version         = version + 1
 WHERE id = 50021
   AND delivery_status = 'DELIVERY_FAILED'
   AND last_event_at   < TIMESTAMP '2026-07-01 08:40:00';
```

허용 전이 목록은 코드 분기가 아니라 `(from_status, to_status)` 기준정보로 두고, 반영 로직은 "순서값 비교, 같으면 시각 비교, 작으면 허용 전이 조회" 순서로 한 곳에서 판단합니다. `last_event_at`은 현재 상태를 만든 이벤트의 `event_at`입니다.

## 고객 안내 상태

내부 표준 상태를 그대로 노출하지 않고 고객이 이해하는 단계로 묶습니다.

| 고객 안내 상태 | 포함하는 표준 상태 | 안내 문구 예시 |
| --- | --- | --- |
| 상품 준비중 | 배송 건 생성 전, `WAYBILL_CREATED`(출고확정 전) | 상품을 포장하고 있습니다 |
| 배송 준비 완료 | `WAYBILL_CREATED`(출고확정 후) | 택배사 인계를 기다리고 있습니다 |
| 배송중 | `PICKED_UP`, `IN_TRANSIT` | 택배사가 상품을 이동 중입니다 |
| 배송 출발 | `OUT_FOR_DELIVERY` | 오늘 도착 예정입니다 |
| 배송완료 | `DELIVERED` | 배송이 완료되었습니다 |
| 배송 지연 안내 | 지연 감지 건 | 배송이 늦어지고 있습니다 |

송장번호는 출고확정 이후에만 고객에게 노출합니다. 선발행한 송장이 출고 취소로 버려지면, 고객이 조회했을 때 "등록되지 않은 송장"이 나와 문의가 생깁니다.

## 지연·미추적 감지

추적 이벤트가 들어오지 않는 것 자체가 신호입니다. 감지 규칙은 배치로 주기 실행하고, 결과는 알림 테이블에 쌓아 운영자가 처리 상태를 관리합니다.

| 유형 | 조건 | 의심 원인 | 담당 |
| --- | --- | --- | --- |
| 미추적 | 출고확정 후 12시간 동안 택배사 조회 결과 없음 | 접수 데이터 미전송, 송장 오입력 | 개발·연동 |
| 미집화 | 출고확정 후 24시간 동안 `PICKED_UP` 없음 | 기사 미방문, 박스 누락 | 물류 운영 |
| 이동 정체 | 마지막 이벤트 후 48시간 무이벤트, 미완료 | 터미널 적체, 분실 | CS |
| 배송 지연 | 집화 후 영업일 2일 내 `DELIVERED` 없음 | 도서산간, 물량 폭주 | CS |
| 장기 미완료(`LONG_PENDING`) | 출고확정 후 7일 이상 미완료 | 분실, 반송 누락 | 물류 운영 |
| 매핑 누락 | `UNMAPPED` 이벤트 수신 | 택배사 신규 코드 | 개발·연동 |

미추적과 미집화를 구분하는 이유는 원인이 다르기 때문입니다. 미추적은 택배사 시스템에 송장 자체가 없거나 접수 데이터가 늦게 간 경우가 많아 연동 문제이고, 미집화는 송장은 있지만 박스가 실제로 넘어가지 않은 현장 문제입니다.

```sql
-- 미집화 감지: 출고확정 24시간 경과, 집화 전 상태
INSERT INTO delivery_alerts (shipment_id, alert_type, occurrence_no, detected_at, alert_status)
SELECT s.id, 'NOT_PICKED_UP',
       COALESCE((SELECT MAX(a.occurrence_no) FROM delivery_alerts a
                  WHERE a.shipment_id = s.id AND a.alert_type = 'NOT_PICKED_UP'), 0) + 1,
       NOW(), 'OPEN'
  FROM shipments s
 WHERE s.shipped_out_at < NOW() - INTERVAL '24 hours'
   AND s.status_seq < 30
   AND s.canceled_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM delivery_alerts a
                    WHERE a.shipment_id = s.id
                      AND a.alert_type = 'NOT_PICKED_UP'
                      AND a.alert_status IN ('OPEN', 'IN_PROGRESS'))
ON CONFLICT DO NOTHING;   -- 동시 실행 시 부분 유니크 인덱스가 중복을 막음
```

`NOT EXISTS`는 처리 중인 알림만 봅니다. 운영자가 `RESOLVED`로 닫은 뒤 같은 조건이 다시 생기면(예: 재배송 후 다시 정체) 다음 차수(`occurrence_no`)로 새 알림이 생깁니다. 집화 전에 송장을 취소한 배송 건(`canceled_at`)은 감지 대상에서 뺍니다.

영업일 기준 규칙은 공휴일 달력을 기준정보로 두지 않으면 연휴 직후 알림이 폭주합니다. 택배사 휴무일도 별도 달력으로 관리합니다.

## 추적 지표 예시

6월 셋째 주 1센터 출고분 기준입니다.

| 지표 | 계산 | 값 |
| --- | --- | --- |
| 출고확정 건수 | 배송 건 수 | 1,000 |
| 당일 집화율 | 출고 당일 `PICKED_UP` 980 / 1,000 | 98.0% |
| D+1 배송완료율 | 출고 다음 날까지 `DELIVERED` 912 / 1,000 | 91.2% |
| D+2 배송완료율 | 961 / 1,000 | 96.1% |
| 미추적 알림 | 3건 / 1,000 | 0.3% |

당일 집화율이 떨어지면 출고 마감 시각과 기사 방문 시각이 어긋난 것이고, 집화율은 정상인데 D+1 완료율만 떨어지면 택배사 간선 구간 문제일 가능성이 큽니다.

## DB 설계

추적 이벤트 원본 테이블(`delivery_tracking_events`)은 [택배사 연동](../integration/courier.md)의 설계를 사용합니다. 감지 결과는 별도 테이블로 관리합니다.

```sql
CREATE TABLE delivery_alerts (
  id             BIGINT PRIMARY KEY,
  shipment_id    BIGINT       NOT NULL,
  alert_type     VARCHAR(30)  NOT NULL,   -- NOT_TRACKED, NOT_PICKED_UP, STALLED, DELAYED, LONG_PENDING, UNMAPPED
  occurrence_no  INT          NOT NULL DEFAULT 1,  -- 같은 배송 건·유형의 발생 차수 (재발 시 증가)
  detected_at    TIMESTAMP    NOT NULL,
  alert_status   VARCHAR(20)  NOT NULL,   -- OPEN, IN_PROGRESS, RESOLVED, IGNORED
  resolution     VARCHAR(30)  NULL,       -- REDELIVERED, LOST_CLAIM, DATA_FIXED
  resolved_by    BIGINT       NULL,
  resolved_at    TIMESTAMP    NULL,
  UNIQUE (shipment_id, alert_type, occurrence_no)
);
-- 처리 중인 알림은 배송 건·유형당 1건만 (PostgreSQL 부분 유니크 인덱스)
CREATE UNIQUE INDEX uq_da_open ON delivery_alerts (shipment_id, alert_type)
  WHERE alert_status IN ('OPEN', 'IN_PROGRESS');
CREATE INDEX idx_da_open ON delivery_alerts (alert_status, alert_type, detected_at);
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 배송완료 후 이전 이벤트 수신 | 순서 역전 | 이력만 저장, 시각 필드만 보완 |
| 배송완료 후 고객 미수령 문의 | 오배송, 대리 수령 | 원본 이벤트의 배송 위치·수령인 정보 제공, 사고 접수 |
| 웹훅 장시간 중단 | 수신 서버 장애 | 폴링 범위 일시 확대, 누락 구간 재조회 |
| 송장번호 오입력 | 수기 등록 | 다른 주소로 배송 중인 송장과 매칭되므로 수령지 비교 검증 |
| 같은 이벤트가 시각만 다르게 반복 | 택배사 재전송 형식 | 원본 코드·위치 동일 시 근접 시각 중복으로 판정 |

## 개발 체크리스트

- [ ] 원본 이벤트를 수정 없이 누적 저장하는가
- [ ] 순서값 조건부 UPDATE로 상태 역행과 동시성을 막는가
- [ ] 상태 갱신과 시각 필드 보완을 분리하는가
- [ ] 출고확정 전 송장번호를 고객에게 노출하지 않는가
- [ ] 미추적, 미집화, 정체, 지연을 구분해 감지하는가
- [ ] 감지 규칙이 영업일과 택배사 휴무일을 반영하는가

## 관련 문서

- [배송 프로세스](./delivery-process.md)
- [택배사 연동](../integration/courier.md)
- [송장](./invoice-waybill.md)
- [재처리](../integration/retry.md)
- [배치 설계](../dev-notes/batch.md)
