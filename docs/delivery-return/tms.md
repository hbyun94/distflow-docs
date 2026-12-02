---
title: TMS 개요
description: 배송 지시, 송장, 택배사 연동, 배송 추적을 담당하는 TMS 개요
sidebar_label: TMS
---

# TMS 개요

TMS(Transportation Management System)는 창고를 떠난 상품이 고객에게 도착할 때까지의 운송을 관리하는 시스템입니다. 국내 B2C 유통에서는 차량 배차보다 **택배사 배정, 송장 발행, 배송 추적, 배송비 산정, 반품 회수 접수**가 TMS의 주 업무입니다. 화물차 배차와 노선 최적화가 중심인 B2B 운송 TMS와는 관심사가 다르므로, 이 문서는 택배 중심 TMS를 기준으로 설명합니다.

| 구분 | OMS | WMS | TMS | 택배사 |
| --- | --- | --- | --- | --- |
| 관심사 | 주문, 결제, 고객 | 창고 안 작업과 재고 | 창고 밖 운송 | 실제 집화·배달 |
| 완료 기준 | 주문 종결 | 출고확정 | 배송완료 | 배달 완료 스캔 |
| 핵심 키 | `order_id` | `outbound_order_id` | `shipment_id` | `waybill_no` |
| 상태 소유 | 주문 상태 | 출고 상태 | 배송 상태 | 원본 추적 코드 |

## 왜 필요한가

출고확정과 배송완료를 하나의 시스템, 하나의 상태로 다루면 다음 문제가 생깁니다.

- 창고는 출고를 끝냈는데 택배사가 집화하지 않은 건(미집화)을 찾을 수 없습니다.
- 택배사를 추가하거나 바꿀 때마다 WMS 출고 로직을 수정해야 합니다.
- 배송비 정산(택배사 청구)과 고객 배송비 매출을 맞출 근거가 없습니다.
- 반품 회수 송장과 출고 송장을 같은 테이블에서 구분 없이 다뤄 추적이 꼬입니다.

TMS를 별도 경계로 두면 WMS는 "박스가 준비되었다"까지만 책임지고, 이후 택배사와의 대화는 TMS가 전담합니다.

## 시스템 경계와 이벤트

```mermaid
sequenceDiagram
  participant OMS
  participant WMS
  participant TMS
  participant ADP as 택배사 어댑터
  OMS->>WMS: 출고 요청
  WMS->>TMS: 패킹 완료(박스 규격, 무게)
  TMS->>TMS: 택배사 배정, 배송 건 생성
  TMS->>ADP: 송장 발급 요청
  ADP-->>TMS: 송장번호
  TMS-->>WMS: 라벨 데이터
  WMS->>TMS: 출고확정
  ADP-->>TMS: 집화, 배송중, 배송완료
  TMS-->>OMS: 배송 상태 변경 이벤트
```

| 경계 | 넘기는 것 | 넘기지 않는 것 |
| --- | --- | --- |
| WMS → TMS | 박스 단위 정보(무게, 규격, 포함 주문 라인), 출고확정 시각 | 피킹 로케이션, 작업자 |
| TMS → WMS | 송장번호, 라벨 출력 데이터, 송장 취소 결과 | 택배사 원본 추적 코드 |
| TMS → OMS | 표준 배송 상태, 배송완료 시각, 배송 실패 사유 | 택배사별 응답 형식 |
| TMS ↔ 택배사 | 어댑터를 통한 접수·취소·추적·회수 | 내부 주문 상태 |

택배사 API의 인증, 요청 형식, 상태 코드 매핑, 웹훅·폴링 구조는 [택배사 연동](../integration/courier.md)에서 다룹니다. TMS 업무 코드는 어댑터의 공통 인터페이스만 호출하고 택배사별 차이를 알지 않도록 합니다.

## TMS 핵심 기능

| 기능 | 설명 | 관련 문서 |
| --- | --- | --- |
| 택배사 배정 | 출고지, 상품군, 규격, 지역 규칙으로 택배사 결정 | 이 문서 |
| 배송 건 관리 | 박스 단위 배송 건 생성, 상태 전이 | [배송 프로세스](./delivery-process.md) |
| 송장 관리 | 발급, 합포장·분할포장, 재출력, 취소 | [송장](./invoice-waybill.md) |
| 배송 추적 | 이벤트 수집, 지연·미추적 감지 | [배송 추적](./delivery-tracking.md) |
| 부분 배송 | 한 주문의 여러 배송 건 집계 | [부분 배송](./partial-delivery.md) |
| 회수 접수 | 반품·교환 회수 송장 발급 | [반품 프로세스](./return-process.md) |
| 배송비 산정 | 고객 청구 배송비와 택배사 청구 운임 계산 | 이 문서 |

## 택배사 배정 규칙

택배사 배정은 코드 분기가 아니라 우선순위가 있는 규칙 데이터로 관리합니다. 위에서부터 평가해 처음 일치하는 규칙을 적용합니다.

| 우선순위 | 조건 | 배정 택배사 | 사유 |
| --- | --- | --- | --- |
| 10 | 상품군 = 냉장·냉동 | `CR03` | 콜드체인 계약 |
| 20 | 박스 세 변 합 160cm 초과 | `CR02` | 대형 규격 취급 |
| 30 | 배송지 = 도서산간 | `CR01` | 도서산간 운임 계약 |
| 90 | 출고 창고 = 1센터 | `CR01` | 기본 계약 |
| 99 | 기본값 | `CR01` | 미매칭 방지 |

배정 결과에는 적용된 규칙 ID를 저장합니다. 나중에 "왜 이 건이 비싼 택배사로 나갔는지"를 설명할 수 있어야 하고, 규칙이 바뀐 뒤에도 과거 배정 근거가 남아야 합니다.

## 배송비 산정 예시

고객에게 받는 배송비와 택배사에 지불하는 운임은 다른 숫자입니다. 운임은 실무게와 부피무게 중 큰 값으로 구간을 정합니다.

```text
박스 규격 50 × 40 × 30 cm, 실무게 4.2kg
부피무게 = 50 × 40 × 30 / 6,000 = 10.0kg
적용 무게 = max(4.2, 10.0) = 10.0kg → 운임 구간 "10kg 이하" 4,100원
도서산간 추가 운임 3,000원
택배사 청구 예정 운임 = 4,100 + 3,000 = 7,100원

고객 결제 배송비 = 3,000원(기본) + 3,000원(도서산간) = 6,000원
배송 건당 운임 차손 = 7,100 - 6,000 = 1,100원
```

부피무게 계수(6,000)와 구간표는 택배사 계약마다 다르므로 계약 기준정보로 관리합니다. 박스 규격은 WMS 패킹 단계에서 받은 값을 사용하고, 택배사가 청구서에 다른 무게를 적어 오면 운임 대사에서 차이로 잡습니다.

## DB 설계

송장 테이블(`waybills`)과 추적 이벤트 테이블은 [택배사 연동](../integration/courier.md)의 설계를 따르고, TMS는 그 위에 배송 건과 배정 규칙을 둡니다.

```sql
CREATE TABLE shipments (
  id                 BIGINT PRIMARY KEY,
  shipment_no        VARCHAR(30)  NOT NULL,      -- SHP-1001-1
  primary_outbound_order_id BIGINT NULL,         -- 대표 출고(조회 편의용). 출고 연결의 기준은 shipment_lines
  packing_box_id     BIGINT       NULL,          -- WMS packing_boxes
  warehouse_id       BIGINT       NOT NULL,
  courier_code       VARCHAR(20)  NOT NULL,
  assign_rule_id     BIGINT       NOT NULL,      -- 적용된 배정 규칙
  delivery_status    VARCHAR(30)  NOT NULL,      -- WAYBILL_CREATED, PICKED_UP, IN_TRANSIT, OUT_FOR_DELIVERY,
                                                 -- DELIVERY_FAILED, DELIVERED, RETURNED_TO_SENDER
                                                 -- IN_TRANSIT은 택배 간선 이동. 재고 상태 IN_TRANSIT(창고 간 이동)과 다른 축
  status_seq         INT          NOT NULL DEFAULT 0,
  last_event_at      TIMESTAMP    NULL,          -- 현재 상태를 만든 추적 이벤트의 event_at (같은 순서값 비교용)
  box_weight_kg      DECIMAL(8,2) NULL,
  volume_weight_kg   DECIMAL(8,2) NULL,
  freight_amount     DECIMAL(18,0) NULL,         -- 택배사 청구 예정 운임
  shipped_out_at     TIMESTAMP    NULL,          -- WMS 출고확정 시각
  picked_up_at       TIMESTAMP    NULL,          -- 택배사 집화 시각 (주문 SHIPPING 기준)
  delivered_at       TIMESTAMP    NULL,
  canceled_at        TIMESTAMP    NULL,          -- 집화 전 송장 취소로 종료된 시각 (상태값이 아닌 종료 표시)
  version            BIGINT       NOT NULL DEFAULT 0,
  UNIQUE (shipment_no),
  UNIQUE (packing_box_id)
);

-- 배송 건과 출고 라인의 연결 (합포장: 여러 출고가 한 박스, 분할포장: 한 출고가 여러 박스)
CREATE TABLE shipment_lines (
  id                     BIGINT PRIMARY KEY,
  shipment_id            BIGINT        NOT NULL,
  outbound_order_line_id BIGINT        NOT NULL,   -- WMS 출고 라인 (출고 연결의 유일한 기준)
  order_id               BIGINT        NOT NULL,   -- OMS 주문 (합포장 시 여럿, 비정규화)
  order_line_id          BIGINT        NOT NULL,   -- OMS 주문 라인 (부분 배송 집계용 비정규화)
  product_id             BIGINT        NOT NULL,
  qty                    DECIMAL(18,3) NOT NULL,
  UNIQUE (shipment_id, outbound_order_line_id)
);
CREATE INDEX idx_sl_outbound_line ON shipment_lines (outbound_order_line_id);

CREATE TABLE courier_assign_rules (
  id              BIGINT PRIMARY KEY,
  priority        INT          NOT NULL,
  warehouse_id    BIGINT       NULL,             -- NULL이면 전체
  product_group   VARCHAR(20)  NULL,
  region_type     VARCHAR(20)  NULL,             -- ISLAND, MOUNTAIN, NORMAL
  max_girth_cm    INT          NULL,
  courier_code    VARCHAR(20)  NOT NULL,
  valid_from      DATE         NOT NULL,
  valid_to        DATE         NULL
);
CREATE INDEX idx_car_priority ON courier_assign_rules (priority, valid_from);
```

`shipments.packing_box_id`를 유니크로 두면 WMS가 패킹 완료 이벤트를 두 번 보내도 배송 건이 하나만 생깁니다. 박스 하나에 여러 출고(합포장)가 담기거나 한 출고가 여러 박스로 나뉠 수 있으므로, 배송 건과 출고는 헤더끼리 연결하지 않고 `shipment_lines.outbound_order_line_id`로만 연결합니다. `primary_outbound_order_id`는 목록 화면에서 대표 출고번호를 보여주기 위한 nullable 컬럼이며, 집계나 취소 판단에 쓰지 않습니다. 합포장 그룹 키와 출력 이력 등 송장 쪽 확장은 [송장](./invoice-waybill.md)을 따릅니다.

배송 상태값은 `WAYBILL_CREATED` → `PICKED_UP`(집화) → `IN_TRANSIT`(간선 이동) → `OUT_FOR_DELIVERY` → `DELIVERED`이고, 예외로 `DELIVERY_FAILED`, `RETURNED_TO_SENDER`가 있습니다. 집화 전 송장 취소는 별도 상태값 없이 `canceled_at`과 송장 취소 상태로 표현합니다. 상태 전이와 순서값은 [배송 프로세스](./delivery-process.md)를 따릅니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 배정 규칙 미매칭 | 신규 창고·상품군 등록 후 규칙 누락 | 기본 규칙(우선순위 99) 적용 후 알림 |
| 택배사 장애로 송장 발급 불가 | 택배사 API 다운 | 대역 채번 또는 대체 택배사로 재배정, 출고는 계속 |
| 출고확정 후 택배사 변경 요청 | 집화 지연, 계약 변경 | 기존 송장 취소 후 재발급, 라벨 재부착 작업 지시 |
| 패킹 이벤트 중복 수신 | WMS 재전송 | `packing_box_id` 유니크로 무시 |
| 청구 운임과 예정 운임 차이 | 택배사 실측 무게 상이 | 운임 대사 차이 목록으로 분리, 허용 오차 정책 적용 |

## 개발 체크리스트

- [ ] 출고 상태(WMS)와 배송 상태(TMS)를 별도 컬럼·테이블로 관리하는가
- [ ] 택배사 배정이 규칙 데이터로 관리되고 적용 규칙 ID가 남는가
- [ ] 업무 코드가 택배사 어댑터의 공통 인터페이스만 호출하는가
- [ ] 패킹 완료, 출고확정 이벤트를 멱등하게 수신하는가
- [ ] 고객 배송비와 택배사 운임을 분리해 저장하는가
- [ ] 택배사 장애 시 출고를 멈추지 않는 대체 경로가 있는가

## 관련 문서

- [배송 프로세스](./delivery-process.md)
- [택배사 연동](../integration/courier.md)
- [WMS 출고 프로세스](../wms/outbound.md)
- [송장](./invoice-waybill.md)
- [배송 추적](./delivery-tracking.md)
- [시스템 경계](../system-boundaries.md)
