---
title: ERP 기준정보
description: ERP 기준정보가 OMS, WMS, POS로 배포되는 흐름과 설계 기준
sidebar_label: ERP 기준정보
---

# ERP 기준정보

ERP 기준정보는 상품, 거래처, 창고, 가격, 세금, 단위처럼 모든 업무의 기준이 되는 데이터입니다. 기준정보가 흔들리면 주문, 입고, 출고, 정산까지 연쇄적으로 흔들립니다. 이 문서는 기준정보 자체의 항목 설계보다 **ERP에서 확정된 기준정보를 다른 시스템에 어떻게 배포하고, 받았는지 어떻게 확인하는가**에 집중합니다. 항목별 설계는 [상품 마스터](../master-data/product-master.md), [거래처 마스터](../master-data/partner-master.md)를 참고합니다.

## 주요 기준정보

| 기준정보 | 사용 위치 | 변경 빈도 | 배포 실패 시 영향 |
| --- | --- | --- | --- |
| 상품 | OMS 주문, WMS 입출고, POS 판매 | 높음(신상품) | 입고·판매 불가 |
| 거래처 | 발주, 매출, 정산, 세금계산서 | 중간 | 발주 전송, 매출 전표 실패 |
| 창고 | 입고, 출고, 재고, 이동 | 낮음 | 재고 이동 불가 |
| 가격 | 주문 금액, 매입 금액, 정산 | 높음(행사) | 잘못된 단가로 거래 |
| 단위 | 발주, 입고, 출고 수량 환산 | 낮음 | 수량 오차 |
| 세금 | 매입/매출 전표, 세금계산서 | 낮음 | 과세 구분 오류 |

## 원본과 사본

기준정보 배포에서 가장 먼저 정할 것은 **원본이 어디에 있는가**입니다. ERP가 원본이면 WMS, OMS, POS의 상품 테이블은 사본이고, 사본에서 직접 수정하면 다음 배포 때 덮어써집니다. 사본 시스템은 배포받은 컬럼을 읽기 전용으로 두고, 자기만 쓰는 운영 속성(로케이션 기본값, 피킹 그룹, 노출 여부 등)은 별도 테이블로 분리합니다.

| 구분 | 원본(ERP) | 사본(WMS 예시) |
| --- | --- | --- |
| 상품코드, 상품명, 과세 구분 | 생성·수정 | 읽기 전용 |
| 기본 단위, 입수량 | 생성·수정 | 읽기 전용 |
| 기본 로케이션, 보관 조건 | 없음 | WMS가 소유 |
| 버전 | `version` 증가 | 마지막 수신 `version` 저장 |

## 승인과 배포 흐름

```mermaid
flowchart LR
  A["ERP 기준정보 등록"] --> B["검증/승인"]
  B --> C["인터페이스 메시지 생성"]
  C --> D["OMS 반영"]
  C --> E["WMS 반영"]
  C --> F["POS 반영"]
  D --> G["주문 사용"]
  E --> H["입출고 사용"]
  F --> I["매장 판매 사용"]
```

1. **등록**: MD 또는 구매 담당이 ERP에 초안(`DRAFT`)을 등록합니다.
2. **검증**: 필수값(과세 구분, 기본 단위, 바코드 중복), 코드 체계, 가격 적용일 겹침을 시스템이 검사합니다.
3. **승인**: 승인권자가 확정하면 `APPROVED`가 되고 `version`이 1 증가합니다. 승인 전 데이터는 절대 배포하지 않습니다.
4. **배포 메시지 생성**: 같은 트랜잭션에서 수신 시스템 수만큼 `interface_messages`를 READY로 생성합니다(아웃박스 패턴).
5. **수신 반영**: 수신 시스템은 반영 후 ACK를 돌려주고, 배포 대상 테이블에 수신 버전을 기록합니다.

```mermaid
sequenceDiagram
  participant ERP
  participant MQ as 인터페이스
  participant WMS
  ERP->>MQ: 상품 v3 승인, 메시지 READY
  MQ->>WMS: 변경분 전송
  WMS->>WMS: version 비교 후 반영
  WMS-->>MQ: ACK version 3
  MQ->>ERP: 배포 상태 ACKED
```

## 전체 배포와 변경분 배포

| 방식 | 사용 시점 | 장점 | 주의점 |
| --- | --- | --- | --- |
| 전체 배포 | 신규 시스템 오픈, 대사 후 재동기화 | 누락 복구 가능 | 수만 건 처리 시간, 운영 시간 외 실행 |
| 변경분 배포 | 평상시 | 빠르고 가벼움 | 순서 역전, 누락 감지 필요 |
| 적용일 예약 배포 | 가격 변경, 행사 | 미리 배포하고 적용일에 활성화 | 수신 측이 적용일 로직을 가져야 함 |

변경분 배포에서 순서가 뒤집히면 오래된 값이 최신 값을 덮어씁니다. 수신 측은 반드시 `version`을 비교해 **받은 버전이 저장된 버전보다 작거나 같으면 무시**합니다. 가격처럼 적용일이 있는 데이터는 변경 시점이 아니라 `valid_from` 기준으로 적용합니다.

```text
수신 규칙
  if incoming.version <= stored.version  → SKIP (ACK는 보냄)
  if incoming.version == stored.version + 1 → APPLY
  if incoming.version  > stored.version + 1 → APPLY 후 누락 경고 (중간 버전 유실 의심)
```

중간 버전은 전체 스냅샷을 보내는 방식이라면 건너뛰어도 최종값은 맞습니다. 변경된 컬럼만 보내는 방식(패치)이라면 누락 버전이 있을 때 반영을 멈추고 전체 재전송을 요청해야 합니다. 운영 경험상 기준정보는 **레코드 전체 스냅샷 + 버전** 방식이 단순하고 안전합니다.

## DB 설계

```sql
-- products 정식 정의는 상품 마스터 문서. 배포와 관련된 컬럼만 발췌
CREATE TABLE products (
  id              BIGINT PRIMARY KEY,
  product_code    VARCHAR(30)  NOT NULL,
  product_name    VARCHAR(200) NOT NULL,
  tax_type        VARCHAR(20)  NOT NULL,          -- TAXABLE / EXEMPT / ZERO_RATE
  base_unit       VARCHAR(10)  NOT NULL,          -- EA, KG ...
  product_status  VARCHAR(20)  NOT NULL,          -- ACTIVE / SUSPENDED / DISCONTINUED
  approval_status VARCHAR(20)  NOT NULL,          -- DRAFT / APPROVED
  version         INT          NOT NULL DEFAULT 0, -- 승인마다 +1
  UNIQUE (product_code)
);

CREATE TABLE master_distributions (
  id              BIGINT PRIMARY KEY,
  master_type     VARCHAR(20)  NOT NULL,          -- PRODUCT / PARTNER / PRICE / WAREHOUSE
  master_id       BIGINT       NOT NULL,
  version         INT          NOT NULL,
  target_system   VARCHAR(20)  NOT NULL,          -- OMS / WMS / POS
  message_id      BIGINT       NOT NULL,          -- interface_messages.id
  status          VARCHAR(20)  NOT NULL,          -- READY / SENT / ACKED / FAILED
  acked_version   INT          NULL,              -- 수신 측이 확인한 버전
  acked_at        TIMESTAMP    NULL,
  error_message   VARCHAR(500) NULL,
  UNIQUE (master_type, master_id, version, target_system)
);
CREATE INDEX idx_md_pending ON master_distributions (target_system, status);
```

| 테이블 | 역할 |
| --- | --- |
| `products` | 상품 기준 ([상품 마스터](../master-data/product-master.md)) |
| `partners` | 거래처 기준 ([거래처 마스터](../master-data/partner-master.md)) |
| `product_prices` | 가격과 적용 기간(`valid_from`, `valid_to`) ([가격](../master-data/price.md)) |
| `external_product_mappings` | 외부 시스템 코드 매핑 ([외부 코드 매핑](../master-data/external-code-mapping.md)) |
| `master_distributions` | 기준정보 버전별·수신 시스템별 배포 현황 |
| `interface_messages` | 기준정보 배포 메시지 상태 |

`master_distributions`는 기준정보 배포 현황의 정식 정의입니다. 승인 이력은 [기준정보 개요](../master-data/overview.md)의 `master_change_requests`에 남기고, 이 테이블은 버전별·수신 시스템별 전송 결과만 담습니다. "상품 A의 v3가 WMS에는 반영됐고 POS에는 아직"이라는 질문에 바로 답하기 위한 테이블입니다. `interface_messages`만으로는 메시지 단위 상태만 보이고 기준정보 단위 현황을 보기 어렵습니다.

## 수신 확인과 배포 실패 처리

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| ACK가 오지 않음 | 수신 시스템 장애, 네트워크 단절 | RETRY_WAITING으로 지수 백오프 재시도, 일정 횟수 초과 시 FAILED와 알림 |
| 수신 측 검증 실패 | WMS에 없는 단위 코드, 필수값 누락 | FAILED로 남기고 ERP 담당자에게 반려, 원본 수정 후 새 버전으로 재배포 |
| 일부 시스템만 반영 | POS만 오프라인 | 시스템별 상태를 분리 관리, 상품 사용 가능 여부를 시스템별로 판단 |
| 버전 역전 | 재시도 메시지가 늦게 도착 | 수신 측 버전 비교로 무시 |
| 사본에서 직접 수정 | 현장 긴급 수정 | 사본 컬럼 쓰기 차단, 일 배치로 원본·사본 해시 대사 |

신상품 입고처럼 배포 완료가 업무 전제인 경우에는, 입고 예정 등록 시점에 해당 상품의 WMS `acked_version`이 있는지 확인해 없으면 등록을 막습니다. 배포 실패를 사후에 발견하는 것보다 업무 진입 시점에 막는 편이 복구 비용이 훨씬 작습니다.

## 실무에서 자주 생기는 문제

- ERP에는 상품이 있지만 WMS에는 아직 반영되지 않았습니다.
- POS 바코드는 있는데 ERP 상품코드 매핑이 없습니다.
- 가격 적용일이 달라 주문 금액과 정산 금액이 다릅니다.
- 거래처 정산 조건 변경이 과거 거래에 영향을 줍니다.
- 상품을 비활성화했는데 WMS에 재고가 남아 출고가 막힙니다. 비활성화는 신규 거래만 막고 기존 재고 처리는 허용하도록 상태를 나눕니다.

## 개발 체크리스트

- [ ] 승인되지 않은 기준정보가 배포되지 않는가
- [ ] 수신 측이 버전 비교로 순서 역전을 무시하는가
- [ ] 수신 시스템별 배포 상태를 조회할 수 있는가
- [ ] 배포 실패 시 담당자 알림과 재배포 경로가 있는가
- [ ] 사본 시스템에서 원본 컬럼 직접 수정이 차단되는가
- [ ] 정기적으로 원본·사본 대사를 수행하는가

## 관련 문서 링크

- [ERP 개요](./overview.md)
- [상품 마스터](../master-data/product-master.md)
- [외부 코드 매핑](../master-data/external-code-mapping.md)
- [인터페이스 테이블](../integration/interface-table.md)
- [재처리](../integration/retry.md)
