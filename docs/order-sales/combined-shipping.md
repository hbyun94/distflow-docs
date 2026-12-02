---
title: 합포장(묶음 배송)
description: 같은 고객·같은 배송지의 여러 주문을 한 박스로 묶는 조건, 묶음 그룹 데이터 모델, 배송비 환급, 묶음 해제와 외부몰 송장 등록
sidebar_label: 합포장
---

# 합포장(묶음 배송)

합포장은 같은 고객이 같은 배송지로 따로 결제한 여러 주문을 **하나의 출고, 하나의 박스, 하나의 송장**으로 보내는 처리입니다. [주문 분할](./order-split.md)이 주문 1건을 여러 출고로 나누는 것이라면, 합포장은 여러 주문을 출고 1건으로 모읍니다. 박스 선택과 패킹 작업 자체는 [피킹·검수·패킹](../wms/picking-packing-inspection.md), 송장 발급과 재패킹은 [송장](../delivery-return/invoice-waybill.md)에서 다루고, 이 문서는 OMS가 **언제, 무엇을 기준으로 묶고 풀지**와 금액·연동 처리를 다룹니다.

| 구분 | 묶는 대상 | 결정 주체 | 송장 수 |
| --- | --- | --- | --- |
| 장바구니 묶음배송 | 한 결제 안의 여러 상품 | 채널 | 1 (원래 한 주문) |
| 합포장 | 서로 다른 주문 n건 | OMS | 1 |
| 배치 피킹 | 여러 주문을 함께 피킹 | WMS | 주문별 n (포장은 따로) |

## 묶는 조건

| 조건 | 기준 | 다르면 |
| --- | --- | --- |
| 주문 시간 창 | 첫 주문의 출고 마감시간(cut-off) 전까지 들어온 주문 | 다음 묶음으로 |
| 배송지 | 정규화한 수령인·연락처·주소의 해시(`combine_key`) 일치 | 묶지 않음 |
| 출고지 | 할당된 출고지 동일 | 묶지 않음(이동 출고 하지 않음) |
| 배송 유형 | 일반·신선·설치 등 동일, 택배사 동일 | 묶지 않음 |
| 진행 상태 | 모든 대상 FO가 출고 요청 전(`CREATED`) | 이미 요청된 건은 제외 |
| 채널 정책 | 채널이 다른 주문 간 송장 공유를 허용 | 같은 채널끼리만 |

시간 창은 첫 주문의 출고를 늦추지 않는 범위로 잡습니다. 묶으려고 대기하다 마감을 넘기면 운임 한 번을 아끼려다 당일 출고 약속을 어기게 됩니다.

### 배송지 정규화

| 항목 | 정규화 | 예 |
| --- | --- | --- |
| 수령인 | 앞뒤·중간 공백 제거 | "홍 길동" → "홍길동" |
| 연락처 | 숫자만 추출 | "010-1234-5678" → "01012345678" |
| 기본 주소 | 주소 검색 결과의 건물 관리번호 | 도로명·지번 표기 차이 흡수 |
| 상세 주소 | 동·호 숫자 추출 | "101동 1001호", "101-1001" → "101/1001" |

동·호를 추출하지 못하면 해시를 만들지 않고 합포장에서 뺍니다. 못 묶은 손해는 운임 한 번이지만, 다른 집 물건을 한 박스에 넣으면 개인정보 유출과 회수 비용이 생깁니다.

## 묶는 시점

```mermaid
sequenceDiagram
  participant OMS
  participant GRP as 묶음배치
  participant WMS
  OMS->>OMS: 주문별 FO 생성(CREATED)
  GRP->>OMS: 웨이브 마감 N분 전 대상 FO 조회
  GRP->>GRP: combine_key, 출고지, 배송유형으로 그룹핑
  GRP->>OMS: 묶음 그룹 생성(LOCKED)
  OMS->>WMS: 출고 요청 1건(그룹번호, 주문별 라인 유지)
  WMS-->>OMS: 출고확정, 송장 1개
  OMS->>OMS: 그룹 SHIPPED, 배송비 환급 확정
```

묶음은 출고 지시 전, 웨이브 생성 직전 배치에서 결정합니다. 결제 직후 출고 요청을 보내면 나중 주문을 묶을 수 없으므로 FO를 웨이브 배치까지 `CREATED`로 둡니다. WMS 출고 요청은 그룹 번호를 요청번호로 쓰고 라인마다 `order_id`, `order_line_id`를 유지해 `shipment_lines`가 주문별로 연결되게 합니다.

## 수치 예시

배송비 정책: 주문당 3,000원, 50,000원 이상 무료. 같은 고객의 두 주문입니다.

| 주문 | 결제 시각 | 상품 금액 | 고객 배송비 |
| --- | --- | --- | --- |
| ORD-A | 10:05 | 32,000 | 3,000 |
| ORD-B | 13:40 | 25,000 | 3,000 |
| 합계 | | 57,000 | 6,000 |

```text
마감 15:00 전 두 주문 모두 CREATED → 묶음 그룹 CG-1127-018

정책 1 묶음당 배송비 1회: ORD-B 배송비 3,000 환급
       고객 배송비 3,000, 내부 운임 2,800 → 배송비 손익 +200
정책 2 합산 금액 기준:     57,000 ≥ 50,000 → 두 주문 모두 환급 6,000
       고객 배송비 0,     내부 운임 2,800 → 배송비 손익 -2,800
묶지 않았다면: 고객 배송비 6,000, 운임 5,600 → 손익 +400
```

환급은 **출고확정 이후**에 실행합니다. 그룹 생성 시점에 환급하면 그룹이 해제될 때 돌려준 배송비를 다시 받을 방법이 없습니다. 외부몰 주문은 배송비를 채널이 계산하므로 효과는 내부 운임 절감(2,800원)으로만 남습니다.

## 묶음 해제

| 시점 | 사건 | 처리 |
| --- | --- | --- |
| 그룹 `LOCKED`, 출고 요청 전 | 한 주문 취소 | 멤버 제거, 남은 멤버가 1건이면 그룹 해산 |
| 출고 요청 후 피킹 전 | 한 주문 취소 | WMS에 해당 주문 라인 취소 요청, `CANCEL_RESULT` 성공 후 출고 라인 수량 감소 |
| 피킹 후 출고확정 전 | 한 주문 취소 | WMS 재패킹, 송장 유지, `shipment_lines`에서 해당 라인 제거 후 `CANCEL_RESULT` 회신 |
| 출고확정 후 집화 전 | 한 주문 취소 요청 | 주문 취소 불가. 회수가 필요하면 반품 또는 확정 취소(`OUTBOUND_CANCEL` 역수불) 절차 |
| 집화 후 | 한 주문 취소 요청 | 취소 불가, 수령 후 반품 |

묶음 해제와 주문 취소가 가능한 경계는 **출고확정 전**입니다. 출고확정(`OUTBOUND_COMPLETED`)이 나면 재고 수불과 출고 실적이 이미 생성됐으므로, 박스가 아직 창고에 있어 집화 전이라도 주문 취소로 처리하지 않습니다. 이때 박스를 열어 한 주문 상품을 빼야 한다면 두 가지 중 하나로 처리합니다.

- **반품 처리**: 묶음은 그대로 출고하고, 고객 수령 후 해당 주문 라인만 반품 접수합니다.
- **확정 취소 후 재출고**: 출고 전체를 확정 취소해 `OUTBOUND_CANCEL` 역수불로 재고를 출고 대기장에 복구하고, 남은 주문만 새 출고로 다시 요청합니다. 원수불은 `reversal_of_ledger_id`로 연결하고, 검증 조건과 ERP 연동 처리는 [확정 취소](../wms/confirmation-cancel.md)를 따릅니다.

해제되면 배송비를 다시 계산합니다. 정책 2로 묶은 뒤 ORD-B가 출고확정 전 취소되면 ORD-A는 단독 32,000원으로 무료배송 미달이므로 배송비 3,000원을 유지하고 환급 예정액은 0이 됩니다. 환급 전이라 되돌릴 금액이 없습니다. 재패킹과 송장 처리는 [송장](../delivery-return/invoice-waybill.md)의 합포장 후 취소 절차를, 금액은 [부분 취소](./partial-cancel.md)를 따릅니다.

## 부분 반품

합포장된 박스에서 한 주문의 상품만 반품하는 경우, 송장은 여러 주문이 공유하므로 **반품은 송장이 아니라 주문 라인 기준**으로 접수합니다.

- 회수 송장(`waybill_type = RETURN_PICKUP`)은 반품 주문에만 새로 발급합니다.
- 고객 변심 반품이면 초기 배송비를 차감하는데, 합포장으로 면제된 ORD-B의 3,000원을 "면제받은 초기 배송비"로 차감할지 정책으로 정해 두고 계산 근거를 남깁니다.
- 원 송장 기준으로 반품 가능 여부를 판단하면 ORD-A까지 반품 대상으로 보이는 오류가 생깁니다. 반품 가능 수량은 `shipment_lines`의 주문 라인 수량으로만 계산합니다.

반품 흐름 자체는 [반품 프로세스](../delivery-return/return-process.md)를 참고합니다.

## 외부몰 송장 업로드

| 채널 동작 | 처리 |
| --- | --- |
| 같은 송장을 여러 주문에 등록 허용 | 주문별로 같은 송장번호 등록 |
| 송장 중복 등록을 거부 | 해당 채널 주문은 같은 채널 주문끼리만 묶음 |
| 채널 묶음배송 번호 필요 | 채널이 정한 묶음 그룹 안에서만 합포장 |

업로드는 `(order_id, courier_code, waybill_no)` 유니크 키로 주문 단위 멱등 처리합니다. 일부만 실패하면 그 주문만 재시도 큐에 넣고 주문 상태는 그대로 둡니다([외부몰 연동](../integration/external-mall.md)).

## DB 설계

```sql
CREATE TABLE combine_groups (
  id                 BIGINT PRIMARY KEY,
  group_no           VARCHAR(30)  NOT NULL,          -- CG-1127-018, WMS 출고 요청번호로 사용
  combine_key        CHAR(64)     NOT NULL,          -- 정규화 배송지 해시
  customer_id        BIGINT       NULL,
  warehouse_id       BIGINT       NOT NULL,
  delivery_type      VARCHAR(20)  NOT NULL,
  courier_code       VARCHAR(20)  NOT NULL,
  group_status       VARCHAR(20)  NOT NULL,          -- LOCKED, RELEASED, SHIPPED, DISSOLVED
  fee_policy         VARCHAR(20)  NOT NULL,          -- ONCE_PER_GROUP, SUM_THRESHOLD, NONE
  window_closes_at   TIMESTAMP    NOT NULL,          -- 출고 마감 기준
  outbound_order_id  BIGINT       NULL,
  shipment_id        BIGINT       NULL,
  version            INT          NOT NULL DEFAULT 0,
  UNIQUE (group_no)
);
CREATE INDEX idx_cg_key ON combine_groups (combine_key, warehouse_id, group_status);

CREATE TABLE combine_group_members (
  id                    BIGINT PRIMARY KEY,
  combine_group_id      BIGINT        NOT NULL,
  order_id              BIGINT        NOT NULL,
  fulfillment_order_id  BIGINT        NOT NULL,
  member_status         VARCHAR(20)   NOT NULL,      -- ACTIVE, LEFT
  leave_reason          VARCHAR(30)   NULL,          -- ORDER_CANCELED, ADDRESS_CHANGED
  fee_refund_planned    DECIMAL(18,0) NOT NULL DEFAULT 0,
  fee_refund_executed   DECIMAL(18,0) NOT NULL DEFAULT 0,
  joined_at             TIMESTAMP     NOT NULL,
  left_at               TIMESTAMP     NULL,
  UNIQUE (combine_group_id, fulfillment_order_id)
);
CREATE INDEX idx_cgm_fo ON combine_group_members (fulfillment_order_id, member_status);

CREATE TABLE channel_waybill_uploads (
  id             BIGINT PRIMARY KEY,
  order_id       BIGINT       NOT NULL,
  channel_id     BIGINT       NOT NULL,
  courier_code   VARCHAR(20)  NOT NULL,
  waybill_no     VARCHAR(40)  NOT NULL,
  upload_status  VARCHAR(20)  NOT NULL,              -- READY, SUCCESS, FAILED, RETRY_WAITING
  attempt_count  INT          NOT NULL DEFAULT 0,
  last_error     VARCHAR(200) NULL,
  UNIQUE (order_id, courier_code, waybill_no)
);
```

한 FO가 두 그룹의 `ACTIVE` 멤버가 되지 않도록 그룹 생성 배치는 FO 행을 잠근 뒤 확인합니다. 송장 1개와 여러 주문의 연결은 `combine_groups.shipment_id` → `shipments` → `shipment_lines.order_id`로 이어지며, `waybills`는 [택배사 연동](../integration/courier.md)의 구조를 그대로 씁니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 다른 세대 주문이 한 박스로 | 상세 주소 정규화 과잉 | 동·호 추출 실패 시 묶지 않음 |
| 묶음 대기로 당일 출고 실패 | 시간 창이 마감보다 김 | `window_closes_at`을 출고 마감 기준으로 제한 |
| 묶은 뒤 배송지 변경 | 고객 주소 수정 | 해당 멤버 `LEFT`, 별도 출고 |
| 외부몰이 송장 중복 거부 | 채널 간 합포장 | 채널별 `allow_shared_waybill` 설정 |
| 반품 대상이 묶인 주문 전체로 보임 | 송장 기준 반품 조회 | 주문 라인 기준 반품 가능 수량 계산 |

## 개발 체크리스트

- [ ] `combine_key`가 정규화된 수령인·연락처·주소로 계산되는가
- [ ] 묶음 대기가 첫 주문의 출고 마감을 넘지 않는가
- [ ] 배송비 환급이 출고확정 이후 실행되는가
- [ ] 주문 취소 시 멤버 제거와 배송비 재계산이 이뤄지는가
- [ ] 반품 가능 수량을 주문 라인 기준으로 계산하는가
- [ ] 외부몰 송장 업로드가 주문별로 멱등하게 재시도되는가

## 관련 문서

- [주문 분할](./order-split.md)
- [출고지 할당](./fulfillment-sourcing.md)
- [피킹·검수·패킹](../wms/picking-packing-inspection.md)
- [송장](../delivery-return/invoice-waybill.md)
- [부분 배송](../delivery-return/partial-delivery.md)
- [외부몰 연동](../integration/external-mall.md)
