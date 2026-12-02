---
title: 상품 마스터
description: 상품코드, 스캔코드, 바코드, 외부 상품코드 매핑을 분리해 설계하는 기준
sidebar_label: 상품 마스터
---

# 상품 마스터

상품 마스터는 유통 시스템에서 상품을 식별하고, 주문·입고·출고·재고·정산이 같은 상품을 바라보게 만드는 기준정보입니다. 실무에서 가장 자주 헷갈리는 지점은 **상품코드**와 **스캔코드/바코드**를 같은 것으로 보는 것입니다.

<div className="warning-box">
  <strong>주의사항</strong>
  <p>상품코드는 시스템 내부에서 상품을 식별하는 기준 코드이고, 스캔코드/바코드는 현장에서 실제로 읽는 코드입니다. 둘을 하나로 합치면 박스 입고, POS 판매, 외부몰 주문 매핑에서 오류가 생깁니다.</p>
</div>

## 상품코드란?

상품코드는 ERP, WMS, OMS 같은 내부 시스템이 상품 생명주기를 관리하기 위해 사용하는 기준 코드입니다. 상품명이나 판매명은 바뀔 수 있지만 상품코드는 되도록 바뀌지 않아야 합니다.

| 구분 | 설명 |
| --- | --- |
| 상품코드 | 내부 기준 상품을 식별하는 코드 |
| 상품명 | 운영자가 보는 상품 이름 |
| 판매명 | 외부몰이나 POS에 노출되는 이름 |
| 단위 | 낱개, 박스, 묶음 같은 처리 단위 |
| 사용 여부 | 판매 중지, 단종, 임시 중단 등을 표현 |

## 스캔코드/바코드란?

스캔코드 또는 바코드는 PDA, POS, WMS 현장에서 실제로 읽는 코드입니다. 같은 상품이라도 입고용 박스 바코드, 낱개 판매 바코드, 거래처 전용 코드, 외부몰 상품코드가 다를 수 있습니다.

| 코드 유형 | 사용 위치 | 예시 |
| --- | --- | --- |
| 낱개 바코드 | POS 판매, WMS 낱개 피킹 | `8801234567893` |
| 박스 바코드 | 입고, 박스 단위 보관 | `18801234567890` |
| 내부 물류 바코드 | 창고 전용 라벨 | `WH-ITEM-000123` |
| 거래처 전용 코드 | 거래처 주문서, EDI | `CUST-A-7788` |
| 외부몰 상품코드 | 외부몰 주문 수신 | `MALL-SKU-9981` |
| POS 판매 코드 | 매장 판매 상품 단위 | `POS-000345` |

현장에서 스캔하는 코드(낱개·박스·내부 바코드)는 [바코드](./barcode.md)의 `product_barcodes`에, 다른 시스템이 부르는 코드(외부몰·거래처 상품코드)는 [외부 코드 매핑](./external-code-mapping.md)의 `external_product_mappings`에 둡니다.

## 상품코드와 스캔코드를 분리해야 하는 이유

하나의 상품에는 여러 코드가 붙을 수 있습니다. 낱개와 박스가 같은 상품을 가리키더라도 입고 수량 환산이 다르고, POS에서 판매하는 묶음 상품은 WMS에서 보관하는 낱개 상품과 다르게 매핑될 수 있습니다.

```mermaid
flowchart LR
  A["PDA/POS 스캔코드 입력"] --> B["product_barcodes 조회"]
  B --> C["product_id 확인"]
  C --> D["products 조회"]
  D --> E{"처리 업무"}
  E --> F["입고 처리"]
  E --> G["출고/피킹 처리"]
  E --> H["POS 판매 처리"]
```

상품코드와 바코드를 분리하면 현장 코드는 바뀌어도 내부 상품 기준을 유지할 수 있습니다. 반대로 하나로 합치면 외부몰 코드 변경, 포장 단위 변경, 거래처별 코드 차이를 매번 상품 마스터 자체 변경으로 처리해야 합니다.

## PDA에서 바코드를 찍었을 때 흐름

1. 작업자가 PDA에서 바코드를 스캔합니다.
2. WMS가 `product_barcodes`에서 활성 상태인 스캔코드를 찾습니다.
3. 매핑된 `product_id`와 단위(`unit_code`), 환산 수량(`conversion_qty`)을 확인합니다.
4. `products`에서 상품명, 보관 온도대, 로트·유통기한 관리 여부, 사용 여부를 확인합니다.
5. 입고, 출고, 재고실사 같은 현재 업무에 맞는 수량으로 환산합니다.

<div className="tip-box">
  <strong>실무 팁</strong>
  <p>박스 바코드는 1회 스캔이 낱개 1개가 아닐 수 있습니다. 바코드 매핑 테이블에는 반드시 환산 수량이나 단위 정보를 함께 둬야 합니다.</p>
</div>

## POS에서 바코드를 찍었을 때 흐름

POS는 스캔코드를 판매 가능한 상품으로 매핑합니다. 이때 WMS의 보관 상품과 POS 판매 상품이 항상 1:1로 같지는 않습니다. 묶음 상품, 행사 상품, 증정품, 매장 전용 구성품은 POS 판매 단위와 창고 재고 단위가 다를 수 있습니다.

```mermaid
sequenceDiagram
  participant POS
  participant Barcode as product_barcodes
  participant Product as products
  participant Stock as store_stock
  participant ERP

  POS->>Barcode: 바코드 조회
  Barcode-->>POS: 상품 ID/판매단위 반환
  POS->>Product: 상품명/판매 가능/과세 정보 조회
  POS->>Stock: 매장 재고 차감
  POS->>ERP: 판매 실적 전송
```

## DB 설계

상품 테이블 `products`의 정식 정의는 이 문서입니다. 바코드와 외부 코드는 상품 테이블에 컬럼으로 넣지 않고 별도 테이블로 둡니다.

```sql
CREATE TABLE products (
  id                BIGINT PRIMARY KEY,
  product_code      VARCHAR(30)   NOT NULL,             -- 내부 기준 상품코드 (P-1001)
  product_name      VARCHAR(200)  NOT NULL,
  sales_name        VARCHAR(200)  NULL,                 -- 외부몰·POS 노출명
  base_unit         VARCHAR(10)   NOT NULL,             -- 기준 단위 (EA), 수량 저장 기준
  tax_type          VARCHAR(20)   NOT NULL,             -- TAXABLE, EXEMPT, ZERO_RATE
  storage_temp_type VARCHAR(20)   NOT NULL DEFAULT 'AMBIENT', -- AMBIENT, CHILLED, FROZEN
  lot_managed       BOOLEAN       NOT NULL DEFAULT FALSE, -- 로트 관리 여부 (FALSE면 lot_no = '-')
  expiry_managed    BOOLEAN       NOT NULL DEFAULT FALSE, -- 유통기한 관리 여부 (FEFO 대상)
  shelf_life_days   INT           NULL,                 -- 유통기한 관리 품목의 기본 유통 일수
  orderable         BOOLEAN       NOT NULL DEFAULT TRUE,  -- 발주 가능 (단종 예정이면 FALSE)
  sellable          BOOLEAN       NOT NULL DEFAULT TRUE,  -- 판매 가능 (OMS·POS 판매 허용)
  product_status    VARCHAR(20)   NOT NULL,             -- ACTIVE, SUSPENDED, DISCONTINUED
  approval_status   VARCHAR(20)   NOT NULL,             -- DRAFT, APPROVED (승인 전에는 배포하지 않음)
  version           INT           NOT NULL DEFAULT 0,   -- 승인 반영마다 +1, 기준정보 배포 버전
  created_at        TIMESTAMP     NOT NULL,
  updated_at        TIMESTAMP     NOT NULL,
  UNIQUE (product_code),
  CHECK (NOT expiry_managed OR shelf_life_days IS NOT NULL)
);
```

| 연관 테이블 | 핵심 컬럼 | 정식 정의 |
| --- | --- | --- |
| `product_barcodes` | `product_id`, `scan_code`, `barcode_type`, `unit_code`, `conversion_qty`, `barcode_status`, `valid_from`, `valid_to` | [바코드](./barcode.md) |
| `external_product_mappings` | `channel_id`, `external_product_code`, `external_option_key`, `product_id`, `component_qty`, `amount_ratio`, `valid_from`, `valid_to` | [외부 코드 매핑](./external-code-mapping.md) |
| 단위 환산 | 기준 단위, 입수량 | [단위](./unit.md) |

`orderable`과 `sellable`을 하나의 사용 여부로 합치면 "발주는 멈췄지만 남은 재고는 판매" 같은 단종 소진 구간을 표현할 수 없습니다. `lot_managed`, `expiry_managed`는 입고 검수에서 로트·유통기한 입력을 강제할지, 재고 차원 `lot_no`를 `'-'`로 둘지를 결정하므로 재고가 있는 상태에서 바꾸지 않습니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 같은 상품이 내부에 중복 등록 | 바코드·외부 코드를 상품코드로 사용 | `product_code` 유니크, 등록 시 바코드로 기존 상품 검색 |
| 박스 바코드를 찍었는데 낱개 1개로 입고 | 바코드에 환산 수량 없음 | `product_barcodes.conversion_qty` 필수 |
| 단종 상품이 자동 발주됨 | 사용 여부 하나로 발주·판매를 함께 관리 | `orderable`, `sellable` 분리, 발주 후보 생성 시 `orderable` 검증 |
| 로트 관리 전환 후 재고 차원 불일치 | 재고가 남은 상태에서 `lot_managed` 변경 | 재고 0 확인 후 변경, 또는 기존 재고를 `'-'` 로트로 유지하고 신규 입고부터 적용 |
| POS에서는 판매되는데 WMS에서 상품을 찾지 못함 | 상품 등록 후 WMS 배포 누락 | [기준정보 개요](./overview.md)의 배포 현황으로 미수신 시스템 확인 |

## 개발 체크리스트

- [ ] 상품코드와 바코드·외부 코드를 별도 테이블로 분리했는가
- [ ] 업무 데이터에는 코드가 아니라 `product_id`를 저장하는가
- [ ] 발주 가능(`orderable`)과 판매 가능(`sellable`)을 따로 관리하는가
- [ ] 로트·유통기한 관리 여부가 입고 검수 입력 규칙과 연결되는가
- [ ] 보관 온도대가 로케이션 배정 규칙과 연결되는가
- [ ] 과세 구분이 주문·POS·세금계산서에서 같은 값으로 쓰이는가

## 관련 문서

- [바코드](./barcode.md)
- [외부 코드 매핑](./external-code-mapping.md)
- [단위](./unit.md)
- [POS](../order-sales/pos.md)
- [PDA 바코드 스캔](../pda/barcode-scan.md)
