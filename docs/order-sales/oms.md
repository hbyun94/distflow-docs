---
title: OMS 개요
description: 주문을 수집하고 출고와 판매 확정으로 연결하는 OMS의 역할
sidebar_label: OMS
---

# OMS 개요

OMS(Order Management System)는 여러 판매 채널의 주문을 한곳에 모아 내부 표준 주문으로 바꾸고, 재고 예약과 출고 창고 분배를 거쳐 WMS에 출고를 요청하며, 그 결과를 다시 채널과 ERP에 동기화하는 시스템입니다. 한 문장으로 줄이면 **주문의 수집·정규화·분배·상태 동기화**를 책임집니다.

## 시스템별 책임 비교

| 시스템 | 책임 | 소유 상태 | OMS와의 관계 |
| --- | --- | --- | --- |
| 외부몰/자사몰/POS | 고객 주문 접수, 결제 | 채널 주문 상태 | OMS가 수집하고 처리 결과를 회신 |
| OMS | 주문 표준화, 재고 예약, 창고 분배, 취소·반품 접수 | 주문 상태(`order_status`) | 중심 |
| WMS | 피킹·검수·패킹·출고확정 | 출고 상태(`outbound_status`) | OMS의 출고 요청을 수행 |
| TMS/택배사 | 송장, 배송 추적 | 배송 상태(`delivery_status`) | 송장·배송 결과를 OMS로 전달 |
| ERP | 매출 확정, 정산 | 정산 상태 | OMS의 판매 확정 후보를 수신 |

OMS 주문 상태와 WMS 출고 상태는 반드시 분리합니다. 주문은 `CANCEL_REQUESTED`인데 WMS는 이미 피킹 중일 수 있고, 이 차이를 표현하지 못하면 취소 판단이 틀어집니다. 상태값은 [주문 상태](./order-status.md)를 기준으로 합니다.

## 왜 필요한가

외부몰, 자사몰, POS, 영업 전화 주문처럼 유입 경로가 많아지면 채널마다 주문 형식, 상품 코드, 배송비 규칙, 취소 방식이 다릅니다. 이를 WMS나 ERP가 직접 받으면 채널이 하나 늘 때마다 모든 시스템을 고쳐야 합니다. OMS는 채널 차이를 흡수해 내부 시스템이 하나의 주문 모델만 알도록 만듭니다.

## 전체 흐름

```mermaid
flowchart LR
  A["외부몰 API/웹훅"] --> R["원본 주문 적재"]
  B["자사몰 이벤트"] --> R
  C["POS/영업 파일 업로드"] --> R
  R --> N["정규화: 상품/옵션/주소/금액"]
  N --> V["검증: 결제/배송 제한"]
  V --> D["창고 분배"]
  D --> S["창고별 재고 예약"]
  S --> W["WMS 출고 요청"]
  W --> Y["상태 동기화: 채널/ERP"]
```

## 1. 다채널 주문 수집

| 수집 방식 | 대상 | 주의점 |
| --- | --- | --- |
| 주기 폴링 | 외부몰 주문 조회 API | 조회 구간을 겹치게(예: 직전 10분 중첩) 잡고 중복은 유니크 키로 제거 |
| 웹훅 | 자사몰, 일부 외부몰 | 순서 보장 없음, 수신 즉시 원본 저장 후 비동기 처리 |
| 파일 업로드 | 영업 주문, B2B | 행 단위 검증 결과를 업로더에게 반환 |
| 실시간 연동 | POS | 판매와 동시에 확정, 예약 단계 생략 가능 |

수집 단계에서는 가공하지 않고 **원본을 먼저 저장**합니다. 매핑 오류나 버그가 있어도 원본이 있으면 재처리할 수 있지만, 가공 결과만 남기면 채널에서 다시 받아야 하고 일부 채널은 과거 주문 재조회를 제한합니다. 같은 주문의 중복 수신은 `(channel_id, external_order_no)` 유니크 키로 막습니다. 채널 연동 상세는 [외부몰 연동](../integration/external-mall.md)을 참고합니다.

## 2. 정규화

| 항목 | 채널 원본 | 정규화 결과 |
| --- | --- | --- |
| 상품 | 몰 상품번호 + 옵션명 "블랙/L" | 내부 `product_id` (외부 코드 매핑) |
| 세트 상품 | 세트 1개 | 구성품 라인 3개로 분해, 금액 안분 |
| 금액 | 판매가, 몰 할인, 판매자 할인, 쿠폰 | 라인별 정가·할인·결제 금액, 부담 주체 구분 |
| 배송비 | 주문 단위 3,000원 | 별도 배송비 라인 |
| 주소 | 자유 입력 | 우편번호 검증, 도서산간 여부 |

매핑되지 않은 상품은 주문 전체를 실패시키지 말고 `MAPPING_PENDING` 같은 보류 사유로 남겨 운영자가 매핑 후 재처리하게 합니다. 매핑 기준은 [외부 코드 매핑](../master-data/external-code-mapping.md)을 따릅니다.

## 3. 분배(창고 라우팅)

재고는 창고 단위로 예약되므로, 예약 직전에 어느 창고 재고를 잡을지 먼저 결정합니다. 분배와 예약은 한 흐름으로 묶어 처리하고, 선택한 창고에서 예약이 실패하면 다음 후보 창고로 재시도합니다.

```text
주문: A 3개, B 2개
WH-01 가용: A 10, B 0
WH-02 가용: A 1,  B 5

정책 1 단일 창고 우선  → 두 상품을 모두 가진 창고 없음
정책 2 최소 분할       → A는 WH-01, B는 WH-02 (출고 2건, 배송비 2회)
정책 3 대기 후 합포장  → B를 WH-01로 이동 후 1건 출고 (리드타임 증가)
```

분할 출고를 허용할지는 채널 정책과 배송비 부담 기준에 따라 다릅니다. 분배 결과는 `outbound_orders`를 창고별로 하나씩 생성하는 형태로 남고, 한 주문이 여러 출고로 나뉘므로 주문 라인과 출고 라인을 수량 단위로 연결해야 합니다.

## 4. 상태 동기화

| 내부 이벤트 | 주문 상태 | 채널 회신 |
| --- | --- | --- |
| 주문 정규화 완료 | `RECEIVED` → `PAID` | 발주확인(주문 확인) 처리 |
| 재고 예약 실패 | `PAID` 유지, 품절 보류 | 품절 취소 또는 출고 지연 안내 |
| WMS 출고확정 | `OUTBOUND_COMPLETED` | 송장번호 등록, 발송 처리 |
| 배송 완료 | `DELIVERED` | 채널이 자체 추적하는 경우 생략 |
| 채널 취소 수집 | `CANCEL_REQUESTED` | WMS 취소 결과에 따라 승인/거부 회신 |

채널 회신은 주문 상태와 별도의 연동 상태로 관리합니다. 송장 등록이 실패해도 주문은 이미 출고 완료이며, 실패한 것은 "채널 회신"일 뿐입니다.

## DB 설계

```sql
CREATE TABLE channel_order_raws (
  id                BIGINT PRIMARY KEY,
  channel_id        BIGINT       NOT NULL,
  external_order_no VARCHAR(60)  NOT NULL,
  payload_json      JSON         NOT NULL,          -- 채널 원본 그대로
  payload_hash      CHAR(64)     NOT NULL,          -- 변경 감지
  process_status    VARCHAR(20)  NOT NULL,          -- PENDING, PROCESSED, FAILED, HOLD
  hold_reason       VARCHAR(30)  NULL,              -- MAPPING_PENDING 등
  collected_at      TIMESTAMP    NOT NULL,
  UNIQUE (channel_id, external_order_no, payload_hash)
);

CREATE TABLE orders (
  id                BIGINT PRIMARY KEY,
  order_no          VARCHAR(30)  NOT NULL,          -- 내부 주문번호
  channel_id        BIGINT       NOT NULL,
  external_order_no VARCHAR(60)  NOT NULL,
  order_status      VARCHAR(30)  NOT NULL,          -- RECEIVED, PAID, RESERVED ...
  customer_id       BIGINT       NULL,
  ordered_at        TIMESTAMP    NOT NULL,          -- 채널 주문 시각
  paid_at           TIMESTAMP    NULL,
  total_pay_amount  DECIMAL(18,2) NOT NULL,
  version           INT          NOT NULL DEFAULT 0,
  UNIQUE (order_no),
  UNIQUE (channel_id, external_order_no)            -- 중복 주문 방지
);

CREATE TABLE order_lines (
  id                BIGINT PRIMARY KEY,
  order_id          BIGINT       NOT NULL,
  external_line_no  VARCHAR(60)  NOT NULL,
  product_id        BIGINT       NOT NULL,
  ordered_qty       DECIMAL(18,3) NOT NULL,
  canceled_qty      DECIMAL(18,3) NOT NULL DEFAULT 0,
  pay_amount        DECIMAL(18,2) NOT NULL,
  parent_line_id    BIGINT       NULL,              -- 세트 분해 시 원 라인
  UNIQUE (order_id, external_line_no, product_id)
);
```

원본 테이블의 유니크 키에 `payload_hash`를 포함하는 이유는, 같은 주문이라도 주소 변경이나 부분 취소로 내용이 바뀐 버전을 별도 행으로 남겨 변경 이력을 추적하기 위해서입니다. 반면 `orders`는 채널 주문당 한 건만 존재해야 합니다.

## API 예시

| 메서드 | 경로 | 설명 |
| --- | --- | --- |
| `POST` | `/api/channel-orders/collect` | 채널 수집 실행 (구간 지정) |
| `POST` | `/api/orders` | 표준 주문 생성, `Idempotency-Key` 필수 |
| `POST` | `/api/orders/{id}/reserve` | 재고 예약 |
| `POST` | `/api/orders/{id}/request-outbound` | 창고 분배 후 출고 요청 |
| `POST` | `/api/channel-orders/{id}/reprocess` | 보류 원본 재처리 |

```json
{
  "channelCode": "MALL_A",
  "externalOrderNo": "ORDER-10001",
  "orderedAt": "2026-11-25T10:12:00+09:00",
  "lines": [
    { "externalLineNo": "1", "productId": 1001, "quantity": 2, "payAmount": 39800 }
  ],
  "shippingFee": 3000
}
```

멱등 키는 `채널코드-외부주문번호` 형태가 일반적이며, 같은 키로 다른 내용이 오면 `ORDER_PAYLOAD_CONFLICT`로 거부하고 원본 변경 처리 흐름으로 넘깁니다. 자세한 기준은 [멱등성](../integration/idempotency.md)을 참고합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 같은 주문이 두 번 생성 | 폴링 구간 중첩, 웹훅 재전송 | `(channel_id, external_order_no)` 유니크 |
| 수집 누락 | 폴링 구간 경계, 채널 지연 반영 | 구간 중첩 + 일 단위 건수 대사 배치 |
| 출고 후 채널 취소 수집 | 고객이 채널에서 직접 취소 | WMS 상태 확인 후 취소 거부 회신 또는 반품 전환 |
| 매핑 없는 신상품 주문 | 마스터 미등록 | 원본 `HOLD`, 매핑 후 재처리 |
| 송장 등록 실패 | 채널 API 장애 | 연동 상태 `FAILED`, 재시도 큐, 주문 상태 불변 |
| 웹훅 순서 역전 | 취소 이벤트가 생성보다 먼저 도착 | 원본 저장 후 주문 시각·버전 기준 처리, 미존재 주문 취소는 대기 |

## 개발 체크리스트

- [ ] 채널 원본을 가공 전에 저장하고 재처리할 수 있는가
- [ ] 채널 + 외부 주문번호 유니크 키로 중복 주문을 막는가
- [ ] 세트 분해, 금액 안분, 배송비 라인 분리가 정규화 단계에 있는가
- [ ] 주문 상태, 출고 상태, 채널 연동 상태가 분리되어 있는가
- [ ] 수집 건수를 채널과 일 단위로 대사하는가
- [ ] 분할 출고 정책이 채널별로 설정 가능한가

## 관련 문서

- [주문 프로세스](./order-process.md)
- [주문 상태](./order-status.md)
- [주문 재고 예약](./order-inventory-reservation.md)
- [OMS-WMS 연동](../integration/oms-wms.md)
- [외부몰 연동](../integration/external-mall.md)
- [멱등성](../integration/idempotency.md)
