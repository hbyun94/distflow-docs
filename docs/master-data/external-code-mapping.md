---
title: 외부 코드 매핑
description: ERP, WMS, OMS, 외부몰 간 상품과 거래처 코드 매핑 설계
sidebar_label: 외부 코드 매핑
---

# 외부 코드 매핑

외부 코드 매핑은 내부 상품·거래처·창고 코드와 외부 시스템 코드를 연결하는 기준정보입니다. 외부몰, 택배사, EDI 거래처, 위탁 물류사는 같은 대상을 각자의 코드로 부르기 때문에, 연동 수신 시 외부 코드를 내부 코드로 바꾸고 송신 시 다시 외부 코드로 바꾸는 변환 계층이 필요합니다.

| 구분 | 바코드 | 외부 코드 매핑 |
| --- | --- | --- |
| 목적 | 현장 스캔 식별 | 시스템 간 데이터 변환 |
| 키 | 스캔 문자열 | 시스템(채널) + 외부 코드 (+ 옵션) |
| 관계 | 바코드 1개 → 상품 1개 | 외부 코드 1개 → 내부 상품 1개 이상 (세트) |
| 수량 의미 | 환산 수량 (BOX 24) | 구성 수량 (2개입 세트 → 2) |
| 관리 주체 | 기준정보 관리자 | 채널 운영자, MD |

상품 마스터 관점의 기본 구조는 [상품 마스터](./product-master.md)의 `external_product_mapping`을 참고하고, 이 문서는 옵션, 1:N 세트, 거래처 코드, 미매핑 처리를 다룹니다.

## 왜 필요한가

- 외부몰은 상품코드와 옵션코드 조합으로 주문을 보냅니다. 같은 외부 상품이라도 옵션에 따라 내부 상품이 다릅니다.
- 외부몰 하나의 "2개입 기획 세트"가 내부에서는 낱개 상품 2개 출고입니다.
- EDI 거래처는 자기 점포코드와 자기 상품코드로 발주서를 보냅니다.
- 매핑이 없으면 주문 수신이 실패하고, 매핑이 틀리면 다른 상품이 출고됩니다. 후자가 훨씬 비쌉니다.

## 매핑 대상

| 매핑 유형 | 외부 키 예시 | 내부 키 | 관계 |
| --- | --- | --- | --- |
| 외부몰 상품 + 옵션 | `MALL-SKU-9981` + `OPT-02` | `product_id` | 1:1 또는 1:N |
| EDI 거래처 상품 | `CUST-A-7788` | `product_id` | 1:1 |
| 외부몰 판매자·채널 계정 | 외부몰 판매자 ID | `partner_id` (MALL 역할) | 1:1 |
| EDI 점포·배송처 | 거래처 점포코드 `S0012` | `partner_id` (SHIP_TO 역할) | 1:1 |
| 택배사 | 택배사 연동 코드 | `partner_id` (CARRIER 역할) | 1:1 |
| 위탁 물류 창고 | 위탁사 센터 코드 | `warehouse_id` | 1:1 |

## 외부몰 상품·옵션 매핑

외부몰 주문 라인은 보통 상품코드, 옵션코드, 옵션명(텍스트)을 함께 보냅니다. 옵션코드가 없거나 판매자가 옵션을 수정할 때마다 바뀌는 채널도 있어, 매핑 키를 정하는 규칙이 필요합니다.

| 채널 상황 | 매핑 키 |
| --- | --- |
| 옵션코드 제공, 안정적 | 상품코드 + 옵션코드 |
| 옵션코드 없음 | 상품코드 + 정규화한 옵션명 |
| 단일 상품 (옵션 없음) | 상품코드 + 빈 문자열 |

```text
옵션명 정규화 예시
  원문:   " 색상 : 블랙 / 사이즈 : L "
  규칙:   공백 제거 → 구분자 통일(/) → 항목명 정렬
  결과:   "사이즈:L/색상:블랙"
  키:     MALL-SKU-9981 + "사이즈:L/색상:블랙"
```

옵션 빈 값을 `NULL`로 두면 유니크 제약이 동작하지 않는 DB가 많으므로 빈 문자열로 저장합니다.

## 1:N 매핑 (세트·구성 상품)

| 외부 상품 | 옵션 | 내부 구성 | 구성 수량 | 금액 배분 비율 |
| --- | --- | --- | --- | --- |
| `MALL-SKU-9981` | `OPT-01` 단품 | 상품 A | 1 | 100% |
| `MALL-SKU-9981` | `OPT-02` 2개입 | 상품 A | 2 | 100% |
| `MALL-SKU-5001` | 기획 세트 | 상품 A | 1 | 60% |
| `MALL-SKU-5001` | 기획 세트 | 상품 B | 1 | 40% |

```text
주문: MALL-SKU-5001 기획 세트 3개, 판매가 8,900원

출고 라인 전개
  상품 A: 3 × 1 = 3 EA
  상품 B: 3 × 1 = 3 EA

매출 금액 배분 (기본가 비율 A 6,000 : B 4,000)
  상품 A: 8,900 × 0.6 = 5,340원 × 3 = 16,020원
  상품 B: 8,900 × 0.4 = 3,560원 × 3 = 10,680원
  합계: 26,700원 = 8,900 × 3  (나누어떨어지지 않으면 마지막 구성에 잔액)

외부몰 전송 가능 재고 (A 가용 25 EA, B 가용 7 EA)
  MALL-SKU-9981 OPT-02 = floor(25 / 2) = 12
  MALL-SKU-5001       = min(floor(25 / 1), floor(7 / 1)) = 7
```

부분 취소나 반품은 구성 단위로 처리하지 않고 외부 주문 라인 단위로 받아 구성 전체를 함께 처리합니다. 세트 구성 일부만 반품받는 정책이 있다면 배분 금액이 환불 기준이 되므로, 배분 결과를 주문 라인에 저장해 둡니다.

## 수신·송신 흐름

```mermaid
sequenceDiagram
  participant Mall as 외부몰
  participant Hub as 주문 수집
  participant Map as 매핑 조회
  participant Queue as 미매핑 큐
  participant OMS
  Mall->>Hub: 주문 수집 (상품코드·옵션)
  Hub->>Map: 외부 키로 내부 상품 조회
  alt 매핑 존재
    Map-->>Hub: product_id, 구성 수량
    Hub->>OMS: 내부 주문 생성
  else 매핑 없음
    Hub->>Queue: 미매핑 항목 등록, 수집 건 보류
    Queue-->>Hub: 운영자 매핑 후 재처리
    Hub->>OMS: 내부 주문 생성
  end
  OMS->>Mall: 송장 전송 (외부 주문 라인 ID 기준)
```

송신 방향(송장, 재고, 취소 응답)은 내부 상품코드가 아니라 **수신 당시의 외부 주문 라인 ID**를 기준으로 보냅니다. 1:N 매핑에서 내부 상품만 보고 외부 코드를 역산하면 어느 세트에서 나온 출고인지 알 수 없습니다.

## 미매핑 처리 큐

매핑이 없는 주문을 오류로 버리면 주문이 유실되고, 임의 상품으로 생성하면 오출고가 납니다. 수집 건은 보류하고 미매핑 키를 큐에 모아 운영자가 처리합니다.

| 단계 | 처리 |
| --- | --- |
| 수집 | 주문 원문을 수집 테이블에 저장, 미매핑 키를 `unmapped_code_queue`에 등록 (같은 키는 1건으로 집계하고 대기 주문 수 증가) |
| 알림 | 대기 주문 수, 가장 오래된 대기 시각 기준으로 운영자 알림, 출고 마감 시각 전 우선 처리 |
| 매핑 | 운영자가 내부 상품·구성 수량 지정, 승인 후 매핑 활성화 |
| 재처리 | 해당 키로 보류된 수집 건을 일괄 재처리해 내부 주문 생성 |
| 무시 | 사은품 라인처럼 출고 대상이 아닌 키는 `IGNORED`로 표시하고 사유 기록 |

자동 매핑(상품명 유사도, 바코드 일치)은 후보 제안까지만 하고 확정은 사람이 하는 편이 안전합니다. 잘못된 자동 매핑 하나가 수백 건의 오출고로 이어질 수 있습니다.

## DB 설계

```sql
CREATE TABLE external_product_mapping (
  mapping_id            BIGINT PRIMARY KEY,
  channel_code          VARCHAR(20)   NOT NULL,   -- 외부몰·EDI 거래처 채널
  external_product_code VARCHAR(100)  NOT NULL,
  external_option_key   VARCHAR(200)  NOT NULL DEFAULT '', -- 옵션코드 또는 정규화 옵션명
  product_id            BIGINT        NOT NULL,   -- 내부 구성 상품
  component_qty         DECIMAL(18,3) NOT NULL DEFAULT 1, -- 외부 1개당 내부 기준 단위 수량
  amount_ratio          DECIMAL(7,4)  NOT NULL DEFAULT 1, -- 금액 배분 비율 (구성 합계 1)
  mapping_status        VARCHAR(20)   NOT NULL,   -- ACTIVE, INACTIVE
  valid_from            DATE          NOT NULL,
  valid_to              DATE          NOT NULL DEFAULT '9999-12-31',
  approved_by           VARCHAR(50)   NULL,
  CHECK (component_qty > 0),
  UNIQUE (channel_code, external_product_code, external_option_key, product_id, valid_from)
);
CREATE INDEX ix_epm_lookup
  ON external_product_mapping (channel_code, external_product_code, external_option_key, valid_from);
CREATE INDEX ix_epm_product ON external_product_mapping (product_id);

CREATE TABLE external_partner_mapping (
  mapping_id      BIGINT PRIMARY KEY,
  channel_code    VARCHAR(20)  NOT NULL,
  code_type       VARCHAR(20)  NOT NULL,   -- SELLER, STORE, CARRIER, WAREHOUSE
  external_code   VARCHAR(100) NOT NULL,
  internal_id     BIGINT       NOT NULL,   -- partner_id 또는 warehouse_id
  is_active       BOOLEAN      NOT NULL DEFAULT TRUE,
  UNIQUE (channel_code, code_type, external_code)
);

CREATE TABLE unmapped_code_queue (
  queue_id         BIGINT PRIMARY KEY,
  channel_code     VARCHAR(20)  NOT NULL,
  mapping_kind     VARCHAR(20)  NOT NULL,  -- PRODUCT, PARTNER
  external_key     VARCHAR(300) NOT NULL,  -- 상품코드 + 옵션 키
  sample_payload   JSON         NULL,      -- 상품명·옵션명 원문 (매핑 판단용)
  pending_count    INT          NOT NULL,  -- 보류 중인 수집 건 수
  first_seen_at    TIMESTAMP    NOT NULL,
  queue_status     VARCHAR(20)  NOT NULL,  -- OPEN, MAPPED, IGNORED
  resolved_by      VARCHAR(50)  NULL,
  resolved_at      TIMESTAMP    NULL,
  UNIQUE (channel_code, mapping_kind, external_key)
);
```

구성 상품의 `amount_ratio` 합계가 1인지는 매핑 승인 시 애플리케이션에서 검증합니다. 수집 원문과 연동 처리 상태는 [인터페이스 테이블](../integration/interface-table.md)의 `interface_messages` 구조를 따르며, 미매핑 보류 건은 재처리 대상이 명확하도록 큐의 `external_key`와 연결합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 주문 수신 실패로 주문 유실 | 미매핑 건을 오류로 폐기 | 수집 원문 보존, 미매핑 큐로 보류 |
| 다른 상품 출고 | 자동 매핑 오확정 | 자동 매핑은 후보 제안만, 승인 후 활성 |
| 판매자가 옵션 수정 후 전부 미매핑 | 옵션코드 변경 | 옵션명 정규화 키 병행, 변경 감지 알림 |
| 세트 재고를 과다 전송 | 구성 수량 무시 | 구성별 `floor(가용 / 구성 수량)`의 최솟값 전송 |
| 송장 전송 대상 불일치 | 내부 상품으로 외부 코드 역산 | 수신 시 외부 주문 라인 ID 저장, 그 기준으로 송신 |
| 매핑 변경 후 과거 주문 재처리 결과 상이 | 현재 매핑으로 재전개 | 주문 생성 시 적용 `mapping_id` 저장 |

## 개발 체크리스트

- [ ] 외부 키가 채널 + 상품코드 + 옵션 키로 구성돼 있다.
- [ ] 옵션 없는 상품도 빈 문자열 키로 유니크 제약이 동작한다.
- [ ] 1:N 매핑에 구성 수량과 금액 배분 비율이 있다.
- [ ] 미매핑 주문은 보류 후 매핑 완료 시 재처리된다.
- [ ] 송신은 수신 당시 외부 주문 라인 ID 기준이다.
- [ ] 주문 라인에 적용한 `mapping_id`를 저장한다.

## 관련 문서

- [외부몰 연동](../integration/external-mall.md)
- [인터페이스 테이블](../integration/interface-table.md)
- [상품 마스터](./product-master.md)
- [EDI](../integration/edi.md)
- [OMS](../order-sales/oms.md)
