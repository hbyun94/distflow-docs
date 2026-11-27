---
title: 여신 한도
description: 거래처별 주문 가능 금액과 미수금 한도를 관리하는 방식
sidebar_label: 여신 한도
---

# 여신 한도

여신 한도는 거래처가 외상으로 거래할 수 있는 최대 금액입니다. ERP는 미수금, 미출고 주문 금액, 출고됐지만 아직 청구되지 않은 금액을 합쳐 거래처의 주문 가능 여부를 판단합니다. 주로 B2B 도매, 가맹점 공급, 대리점 거래처럼 선결제가 아닌 외상 거래에서 사용합니다.

## 왜 필요한가

거래처가 이미 많은 미수금을 가지고 있는데 추가 주문을 계속 허용하면 회수 위험이 커집니다. 여신 한도는 영업과 재무 사이의 통제 장치입니다. 영업은 주문을 받고 싶고, 재무는 회수 가능한 만큼만 출고하고 싶습니다. 시스템은 이 충돌을 규칙과 승인 이력으로 정리합니다.

## 혼동하기 쉬운 개념

| 개념 | 의미 | 여신 계산 포함 여부 |
| --- | --- | --- |
| 미수금 | 청구했지만 아직 입금되지 않은 금액 | 포함 |
| 미청구 출고 | 출고는 끝났지만 세금계산서·청구서 발행 전 금액 | 포함 |
| 미출고 주문 | 주문은 승인됐지만 아직 출고되지 않은 금액 | 포함 |
| 연체 금액 | 미수금 중 결제 기일이 지난 금액 | 한도와 별도로 차단 조건 |
| 보증금·담보 | 거래처가 맡긴 보증금, 지급보증 | 한도 산정 근거(한도를 늘리는 요인) |

미청구 출고를 빠뜨리는 실수가 가장 흔합니다. 월 단위로 청구하는 거래처는 한 달 내내 출고만 쌓이고 미수금은 0원으로 보이기 때문에, 미수금만 보면 한도가 전혀 줄지 않습니다.

## 한도 계산식

```text
여신 사용액 = 미수금 잔액 + 미청구 출고 금액 + 미출고 주문 금액
잔여 한도   = 여신 한도 − 여신 사용액
주문 가능   = 신규 주문 금액 <= 잔여 한도  AND  허용 일수 초과 연체 금액 = 0
```

금액은 모두 부가세 포함 기준으로 통일합니다. 미수금은 부가세 포함, 주문 금액은 공급가로 계산하면 한도가 10%씩 틀어집니다.

### 수치 예시

| 항목 | 금액(원) |
| --- | --- |
| 여신 한도 | 50,000,000 |
| 미수금 잔액 | 32,000,000 |
| 미청구 출고 | 6,500,000 |
| 미출고 주문 | 8,000,000 |
| 여신 사용액 | 46,500,000 |
| 잔여 한도 | 3,500,000 |

이 상태에서 5,000,000원 주문이 들어오면 1,500,000원이 초과하므로 주문에 여신 보류 플래그(`orders.hold_reason = 'CREDIT'`)가 걸립니다. 2,000,000원 주문이라면 통과하고, 잔여 한도는 1,500,000원으로 줄어듭니다. 이후 거래처가 10,000,000원을 입금하면 미수금이 22,000,000원으로 줄고 잔여 한도는 11,500,000원으로 회복됩니다.

## 업무 흐름

```mermaid
flowchart LR
  A["주문 접수"] --> B["거래처 조회"]
  B --> C["여신 사용액 계산"]
  C --> D{"한도 초과?"}
  D -->|"아니오"| E["주문 승인, 한도 점유"]
  D -->|"예"| F["승인 보류"]
  F --> G["담당자 승인 또는 결제 요청"]
  G --> E
  E --> H["출고 요청 시 재체크"]
  H --> I["출고확정, 미청구 출고로 이동"]
```

## 주문 시점 체크와 출고 시점 재체크

| 시점 | 체크 내용 | 실패 시 |
| --- | --- | --- |
| 주문 접수 | 잔여 한도, 연체, 거래 정지 여부 | `orders.hold_reason = 'CREDIT'` 보류 |
| 출고 요청(WMS 전송 전) | 연체 발생 여부, 거래처 상태 변경, 한도 축소 여부 | 출고 요청 보류 |
| 출고확정 | 체크하지 않음(이미 실물 이동) | 사후 알림만 |

여신 보류는 주문 상태값이 아니라 보류 플래그로 표현합니다. 주문 상태는 [주문 상태](../order-sales/order-status.md)의 전이 목록을 그대로 따르고, `hold_reason`이 채워진 주문은 상태와 관계없이 재고 예약·출고 요청 배치에서 제외합니다. 초과 승인이나 입금으로 보류가 풀리면 `hold_reason`을 비우고 원래 흐름을 이어 갑니다. 상태값에 `CREDIT_HOLD`를 넣으면 보류가 풀릴 때 어느 상태로 돌아가야 하는지 별도로 기억해야 하고, 결제 보류·주소 확인 보류 같은 다른 보류와 조합할 수 없습니다.

주문 시점에 한도를 점유했다면 출고 시점에는 한도 금액을 다시 계산할 필요가 없습니다. 자기 주문이 이미 사용액에 포함돼 있기 때문입니다. 출고 시점에는 **주문 이후 바뀐 조건**만 봅니다. 예를 들어 주문 후 결제 기일이 지나 연체가 생겼거나, 재무팀이 한도를 50,000,000원에서 30,000,000원으로 낮춘 경우입니다. 예약 주문처럼 주문과 출고 사이가 길수록 재체크가 중요합니다.

## 한도 점유의 상태 이동

주문 금액은 업무 단계에 따라 사용액 항목 사이를 이동할 뿐, 수금되기 전까지 사용액에서 빠지지 않습니다.

```mermaid
stateDiagram-v2
  state "미출고 주문" as OPEN_ORDER
  state "미청구 출고" as UNBILLED
  state "미수금" as RECEIVABLE
  state "한도 반환" as RELEASED
  [*] --> OPEN_ORDER: 주문 승인
  OPEN_ORDER --> UNBILLED: 출고확정
  OPEN_ORDER --> RELEASED: 주문 취소
  UNBILLED --> RECEIVABLE: 청구 발행
  RECEIVABLE --> RELEASED: 입금 매칭
  RELEASED --> [*]
```

부분 출고 시에는 출고된 금액만 미청구 출고로 이동하고 나머지는 미출고 주문에 남습니다. 부분 취소된 금액은 즉시 반환합니다.

## 초과 승인 워크플로

| 초과 금액 | 승인권자 | 조건 |
| --- | --- | --- |
| 한도의 10% 이하 | 영업팀장 | 연체 없음 |
| 한도의 10% 초과 ~ 30% | 재무팀장 | 입금 예정일 기재 필수 |
| 30% 초과 또는 연체 있음 | 재무 임원 | 선입금 또는 담보 확인 |

승인은 **해당 주문 한 건에 대한 일시 초과 허용**으로 처리하고, 거래처 한도 자체를 올리지 않습니다. 한도를 임시로 올려 두고 원복을 잊으면 이후 모든 주문이 통제 없이 통과합니다. 승인 이력에는 승인 시점의 사용액, 초과 금액, 사유를 스냅샷으로 남깁니다. 승인된 주문은 아래 한도 조건 UPDATE를 다시 타지 않고, 한도 조건을 뺀 `open_order_amount` 가산으로 점유한 뒤 `credit_reservations.override_id`에 승인 건을 기록하고 `hold_reason`을 비웁니다.

## 동시 주문 경쟁

잔여 한도 3,500,000원인 거래처에 3,000,000원 주문 두 건이 동시에 들어오면, 각각 사용액을 조회한 뒤 둘 다 통과하는 문제가 생깁니다. 실제 사용액은 52,500,000원이 되어 한도를 2,500,000원 초과합니다.

해결 방법은 거래처 단위로 한도 점유를 직렬화하는 것입니다. 사용액을 매번 합산하지 않고 집계 테이블에 누적하고, 조건부 업데이트로 점유합니다.

```sql
CREATE TABLE partner_credit_exposures (
  partner_id        BIGINT PRIMARY KEY,
  credit_limit      DECIMAL(18,0) NOT NULL,          -- ERP 거래처 기준정보에서 배포
  receivable_amount DECIMAL(18,0) NOT NULL DEFAULT 0,-- 미수금 잔액
  unbilled_amount   DECIMAL(18,0) NOT NULL DEFAULT 0,-- 미청구 출고
  open_order_amount DECIMAL(18,0) NOT NULL DEFAULT 0,-- 미출고 주문
  overdue_amount    DECIMAL(18,0) NOT NULL DEFAULT 0,-- 연체 금액(결제 기일 경과 전체)
  overdue_blocking_amount DECIMAL(18,0) NOT NULL DEFAULT 0,-- 허용 일수(거래처별 grace_days) 초과 연체 금액
  version           INT NOT NULL DEFAULT 0,
  updated_at        TIMESTAMP NOT NULL
);

CREATE TABLE credit_reservations (
  id              BIGINT PRIMARY KEY,
  partner_id      BIGINT        NOT NULL,
  order_id        BIGINT        NOT NULL,
  amount          DECIMAL(18,0) NOT NULL,             -- 점유 금액(부가세 포함)
  status          VARCHAR(20)   NOT NULL,             -- RESERVED / SHIPPED / RELEASED
  override_id     BIGINT        NULL,                 -- 초과 승인 건
  created_at      TIMESTAMP     NOT NULL,
  UNIQUE (order_id),                                  -- 주문당 1건, 재시도 멱등
  INDEX idx_cr_partner (partner_id, status)
);

-- 한도 점유: 영향 행 수가 0이면 한도 초과
UPDATE partner_credit_exposures
   SET open_order_amount = open_order_amount + :amount,
       version = version + 1, updated_at = NOW()
 WHERE partner_id = :partner_id
   AND overdue_blocking_amount = 0      -- 허용 일수 이내 연체는 차단하지 않음
   AND receivable_amount + unbilled_amount + open_order_amount + :amount <= credit_limit;
```

`overdue_blocking_amount`는 미수금 원장의 결제 기일과 거래처별 허용 일수로 일 배치에서 계산합니다. 허용 일수를 0으로 두면 결제 기일이 하루만 지나도 차단됩니다. 단일 UPDATE 문은 행 잠금 안에서 조건을 검사하므로 두 번째 주문은 갱신된 값을 기준으로 판단되어 실패합니다. 집계 테이블은 이벤트로 증감하므로 원장(`receivable_ledger`, 주문, 출고)과 어긋날 수 있습니다. 매일 밤 원장 기준으로 재계산해 차이를 보정하고 차이 발생 건을 로그로 남깁니다.

## API 설계

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| GET | `/api/partners/{partnerId}/credit` | 한도, 사용액 항목별 금액, 잔여 한도 조회 |
| POST | `/api/credit-reservations` | 주문 한도 점유(멱등키는 `orderId`) |
| POST | `/api/credit-reservations/{id}/release` | 취소·부분 취소 시 반환 |
| POST | `/api/credit-overrides` | 초과 승인 요청 |

```json
{
  "partnerId": 3021,
  "orderId": 880123,
  "amount": 5000000,
  "result": "HOLD",
  "holdReason": "CREDIT",
  "creditLimit": 50000000,
  "usedAmount": 46500000,
  "availableAmount": 3500000,
  "exceededAmount": 1500000
}
```

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| ERP 여신 조회 타임아웃 | ERP 점검, 응답 지연 | 로컬 집계 테이블로 판단, 집계가 오래됐으면 보류 |
| 입금됐는데 한도가 안 풀림 | 입금 매칭 지연 | 미매칭 입금도 가용 처리할지 정책화, 매칭 후 확정 |
| 반품 후 한도 과소 회복 | 반품 매출 차감이 미수금에 미반영 | 반품 확정 시 미수금 감액 이벤트 발행 |
| 한도 축소 후 기존 주문 | 이미 점유한 주문은 유효 | 출고 시점 재체크에서 보류 여부 판단 |

## 개발 체크리스트

- [ ] 사용액에 미청구 출고가 포함되는가
- [ ] 금액 기준(부가세 포함 여부)이 통일돼 있는가
- [ ] 동시 주문에서 한도 초과가 발생하지 않는가
- [ ] 출고 요청 시 연체·한도 변경을 재체크하는가
- [ ] 초과 승인이 주문 단위이고 이력이 남는가
- [ ] 집계 테이블과 원장을 정기적으로 대사하는가

## 관련 문서 링크

- [거래처 마스터](../master-data/partner-master.md)
- [미수금](../settlement-closing/receivables.md)
- [주문 프로세스](../order-sales/order-process.md)
- [ERP 개요](./overview.md)
- [동시성 처리](../dev-notes/concurrency.md)
