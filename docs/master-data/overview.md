---
title: 기준정보 개요
description: 상품, 거래처, 창고, 바코드, 단가처럼 유통 시스템의 기준이 되는 데이터 개요
sidebar_label: 기준정보 개요
---

# 기준정보 개요

기준정보(마스터 데이터)는 주문, 입고, 출고, 배송, 정산 같은 업무 데이터를 해석하는 기준입니다. 상품, 거래처, 창고, 로케이션, 바코드, 단위, 가격, 외부 코드 매핑이 대표적입니다. 업무 데이터가 "무슨 일이 일어났는가"를 기록한다면, 기준정보는 "그 기록을 무엇으로 읽어야 하는가"를 정합니다.

| 구분 | 기준정보 | 업무(트랜잭션) 데이터 |
| --- | --- | --- |
| 예시 | 상품, 거래처, 단위, 가격 | 주문, 발주, 입고, 출고, 수불 |
| 변경 빈도 | 낮음 (가격·바코드는 비교적 잦음) | 매우 높음 |
| 수정 방식 | 이력·유효기간을 남기고 변경 | 상태 전이, 취소·정정 전표 |
| 삭제 | 원칙적으로 금지, 사용 중지로 처리 | 확정 후 삭제 금지 |
| 오류 영향 | 이후 생성되는 모든 업무 데이터 | 해당 건 |

## 왜 필요한가

기준정보 한 건이 틀리면 그 뒤로 만들어지는 업무 데이터가 모두 틀립니다.

- 입수량이 12인데 10으로 등록되면 발주, 입고 검수, 재고 환산, 박스 피킹 수량이 동시에 어긋납니다.
- 거래처의 정산 조건이 바뀌었는데 이력이 없으면 지난달 미지급금의 지급 예정일을 다시 계산할 수 없습니다.
- 바코드를 다른 상품에 재사용하면 과거 POS 판매 데이터를 재집계할 때 상품이 바뀌어 보입니다.
- ERP에는 신규 상품이 있는데 WMS 배포가 실패하면, 입고 차량이 도착해도 검수를 시작할 수 없습니다.

그래서 기준정보는 "누가 원본을 가지는가", "어떻게 배포되는가", "언제부터 유효한가", "누가 승인했는가"를 함께 설계해야 합니다.

## 기준정보 영역과 원본 시스템

원본(System of Record)은 기준정보마다 하나로 정합니다. 여러 시스템에서 같은 항목을 수정할 수 있게 열어 두면 어느 값이 맞는지 판단할 수 없습니다.

| 기준정보 | 원본 시스템 | 주요 소비 시스템 | 상세 문서 |
| --- | --- | --- | --- |
| 상품 | ERP (또는 PIM) | OMS, WMS, POS, 외부몰 | [상품 마스터](./product-master.md) |
| 바코드 | ERP | WMS, PDA, POS | [바코드](./barcode.md) |
| 단위·입수량 | ERP | 발주, WMS, OMS | [단위](./unit.md) |
| 가격 | ERP | OMS, POS, 정산 | [가격](./price.md) |
| 거래처 | ERP | 발주, OMS, 정산, TMS | [거래처 마스터](./partner-master.md) |
| 창고 | ERP | WMS, OMS, 재고 | [창고/로케이션](./warehouse-location.md) |
| 로케이션 | WMS | PDA, 재고 조회 | [로케이션](../wms/location.md) |
| 외부 코드 매핑 | OMS 또는 연동 허브 | 주문 수집, 송장 전송 | [외부 코드 매핑](./external-code-mapping.md) |

로케이션처럼 현장 작업에 밀접한 기준정보는 WMS가 원본입니다. 원본이 아닌 시스템은 해당 항목을 읽기 전용으로 받고, 자체 보조 속성(예: WMS의 보관 조건, 피킹 우선순위)만 별도 테이블에 둡니다.

## 변경과 배포 흐름

```mermaid
flowchart LR
  A["변경 요청 등록"] --> B["검증: 필수값·중복·코드 규칙"]
  B --> C{"승인 필요 항목?"}
  C -->|"예"| D["승인자 결재"]
  C -->|"아니오"| E["버전 확정"]
  D --> E
  E --> F["interface_messages 생성"]
  F --> G["OMS 반영"]
  F --> H["WMS 반영"]
  F --> I["POS 반영"]
  G --> J["수신 결과 회신"]
  H --> J
  I --> J
```

1. 변경은 바로 운영 테이블에 쓰지 않고 변경 요청(초안)으로 만듭니다.
2. 필수값, 코드 중복, 바코드 체크디지트, 유효기간 겹침을 검증합니다.
3. 가격·정산 조건·입수량처럼 금액이나 수량에 영향을 주는 항목은 승인을 거칩니다.
4. 확정되면 버전 번호가 올라가고, 대상 시스템별로 `interface_messages`(READY)가 생성됩니다.
5. 각 시스템은 반영 결과를 SUCCESS 또는 FAILED로 회신하고, 실패 건은 RETRY_WAITING으로 재시도합니다.

### 승인이 필요한 항목 예시

| 항목 | 승인 필요 | 이유 |
| --- | --- | --- |
| 상품명, 상세 설명 | 아니오 | 금액·수량 영향 없음 |
| 입수량, 기준 단위 | 예 | 발주·입고·재고 환산 영향 |
| 매입가, 거래처 계약가 | 예 | 정산 금액 영향 |
| 정산 조건, 사업자번호 | 예 | 세금계산서·지급 영향 |
| 바코드 추가 | 아니오 (체크디지트 검증 필수) | 기존 데이터 영향 없음 |
| 바코드 상품 변경 | 예 | 과거 스캔 이력 해석 변경 |

## 유효기간과 이력

기준정보 변경은 "지금부터"가 아니라 "언제부터"로 표현해야 합니다. 12월 1일부터 매입가가 오르는 경우, 11월 20일에 미리 등록해 두고 12월 1일 0시부터 자동 적용되게 합니다.

```text
상품 A 매입가 이력
version 1: 1,200원  valid_from 2026-01-01  valid_to 2026-11-30
version 2: 1,260원  valid_from 2026-12-01  valid_to 9999-12-31

2026-11-28 발주 → 1,200원 스냅샷
2026-12-02 발주 → 1,260원 스냅샷
2026-11-28 발주분이 12-03 입고 → 매입 정산은 발주 스냅샷 1,200원 기준 (계약 조건에 따름)
```

유효기간 관리 방식은 두 가지입니다.

| 방식 | 설명 | 적합한 항목 |
| --- | --- | --- |
| 유효기간 행 (valid_from, valid_to) | 같은 키에 기간별 행을 둠 | 가격, 단위 환산, 외부 코드 매핑 |
| 현재값 + 변경 이력 테이블 | 현재값 1행, 변경 전후값을 이력에 저장 | 상품명, 거래처 주소, 담당자 |

## DB 설계 예시

기준정보 공통 변경 요청과 배포 상태를 추적하는 테이블입니다.

```sql
CREATE TABLE master_change_requests (
  change_request_id BIGINT PRIMARY KEY,
  master_type       VARCHAR(30)  NOT NULL,   -- PRODUCT, PRICE, PARTNER, UNIT, BARCODE ...
  master_key        VARCHAR(100) NOT NULL,   -- 대상 키 (product_id 등)
  change_type       VARCHAR(20)  NOT NULL,   -- CREATE, UPDATE, DEACTIVATE
  before_json       JSON         NULL,       -- 변경 전 값
  after_json        JSON         NOT NULL,   -- 변경 후 값
  effective_from    TIMESTAMP    NOT NULL,   -- 적용 시작 시각
  request_status    VARCHAR(20)  NOT NULL,   -- DRAFT, PENDING_APPROVAL, APPROVED, REJECTED, APPLIED
  requested_by      VARCHAR(50)  NOT NULL,
  approved_by       VARCHAR(50)  NULL,
  approved_at       TIMESTAMP    NULL,
  applied_version   INT          NULL,       -- 반영 후 마스터 버전
  created_at        TIMESTAMP    NOT NULL
);
CREATE INDEX ix_mcr_target ON master_change_requests (master_type, master_key, effective_from);

-- 정식 정의는 ERP 기준정보 문서 (버전별·수신 시스템별 1행)
CREATE TABLE master_distributions (
  id              BIGINT PRIMARY KEY,
  master_type     VARCHAR(20)  NOT NULL,     -- PRODUCT, PARTNER, PRICE, WAREHOUSE
  master_id       BIGINT       NOT NULL,     -- 대상 기준정보 id (products.id 등)
  version         INT          NOT NULL,     -- 보낸 버전
  target_system   VARCHAR(20)  NOT NULL,     -- OMS, WMS, POS
  message_id      BIGINT       NOT NULL,     -- interface_messages.id
  status          VARCHAR(20)  NOT NULL,     -- READY, SENT, ACKED, FAILED
  acked_version   INT          NULL,         -- 수신 측이 반영 확인한 버전
  acked_at        TIMESTAMP    NULL,
  error_message   VARCHAR(500) NULL,
  UNIQUE (master_type, master_id, version, target_system)
);
CREATE INDEX idx_md_pending ON master_distributions (target_system, status);
```

상세 배포 규칙은 [ERP 기준정보](../erp/master-data.md)를 따릅니다. 대상 기준정보의 최신 `version`과 수신 시스템별 `acked_version`이 다르거나 `status`가 `ACKED`가 아니면 배포가 끝나지 않은 상태입니다. 운영 화면에서 이 차이를 조회하면 "ERP에는 있는데 WMS에는 없는 상품"을 바로 찾을 수 있습니다. 수신 측은 버전이 현재보다 낮은 메시지를 무시해, 재시도 메시지가 순서가 바뀌어 도착해도 최신값이 덮어써지지 않게 합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 입고 시 WMS에 상품 없음 | 배포 실패 또는 지연 | 배포 상태 조회 후 재전송, 입고 예정 수신 전에 상품 선배포 확인 |
| 과거 주문 금액이 바뀜 | 주문이 가격 마스터를 실시간 참조 | 주문 라인에 단가 스냅샷 저장 |
| 사용 중인 거래처 삭제 | 물리 삭제 허용 | 삭제 금지, 상태를 거래 중지로 변경 |
| 오래된 메시지가 최신값을 덮어씀 | 재시도 순서 역전 | 버전 비교 후 낮은 버전 무시 |
| 소급 가격 정정 요청 | 이미 마감된 기간 | 마감 기간은 정정 전표로 처리, 마스터는 미래 시점만 변경 |

## 개발 체크리스트

- [ ] 기준정보 항목마다 원본 시스템이 하나로 정해져 있다.
- [ ] 금액·수량 영향 항목은 승인 후 반영된다.
- [ ] 가격, 단위 환산, 외부 코드 매핑은 유효기간 행으로 관리한다.
- [ ] 업무 문서는 생성 시점의 기준정보 값을 스냅샷으로 저장한다.
- [ ] 배포 버전과 반영 버전을 비교하는 조회가 있다.
- [ ] 사용 이력이 있는 기준정보는 삭제 대신 사용 중지로 처리한다.

## 관련 문서

- [상품 마스터](./product-master.md)
- [거래처 마스터](./partner-master.md)
- [외부 코드 매핑](./external-code-mapping.md)
- [ERP 기준정보](../erp/master-data.md)
- [인터페이스 테이블](../integration/interface-table.md)
