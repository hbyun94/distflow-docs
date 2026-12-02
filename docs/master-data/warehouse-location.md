---
title: 창고/로케이션
description: 창고와 로케이션 기준정보가 WMS 재고와 작업에 미치는 영향
sidebar_label: 창고/로케이션
---

# 창고/로케이션

창고는 재고를 보관하고 회계상 재고가 귀속되는 단위이고, 로케이션은 창고 안의 세부 위치입니다. 피킹 셀, 검수대, 반품장, 불량 구역도 로케이션으로 관리합니다. 이 문서는 **창고·로케이션을 기준정보로서 누가 만들고, 어떤 속성을 가지며, 어떻게 열고 닫는지**를 다룹니다. 로케이션 코드 체계, 유형별 출고 할당, 적치 규칙, 용량 계산 같은 WMS 작업 관점은 [로케이션](../wms/location.md)에서 다룹니다.

| 구분 | 이 문서 (기준정보) | [로케이션](../wms/location.md) (WMS 작업) |
| --- | --- | --- |
| 범위 | 창고 유형, 사업장 귀속, 운영 상태, 존 구성, 로케이션 일괄 생성·폐쇄 | 코드 체계, 로케이션 유형, 적치·피킹 규칙, 용량 |
| 원본 시스템 | 창고: ERP, 로케이션: WMS | WMS |
| 주 사용자 | 기준정보 관리자, 회계 | 창고 운영자, 작업자 |

## 창고와 로케이션 비교

| 구분 | 창고 | 로케이션 |
| --- | --- | --- |
| 개수 | 수 개 ~ 수십 개 | 창고당 수천 ~ 수만 개 |
| 원본 | ERP | WMS |
| ERP 재고 단위 | 창고별 재고까지 관리 | 보통 관리하지 않음 |
| 가용재고 기준 | 채널별 출고 창고 선택 | 로케이션 유형으로 할당 가능 여부 판단 |

## 왜 필요한가

- 재고 수량만으로는 작업자가 상품을 찾을 수 없습니다. 로케이션은 재고 정확도와 작업 동선의 기준입니다.
- 창고 유형이 정의되지 않으면 이동중 재고, 불량 재고, 위탁 재고가 판매 가능 재고에 섞여 주문이 할당됩니다.
- 창고가 어느 사업장 소속인지 없으면 사업장 간 이동이 세금계산서 대상인지 판단할 수 없습니다.
- 총재고와 로케이션별 재고 합계가 맞아야 하는데, 임시 로케이션(검수대, 출고장)을 빼먹으면 작업 중인 재고가 사라진 것처럼 보입니다.

## 창고 유형

| 유형 코드 | 설명 | 실물 | 판매 할당 | 비고 |
| --- | --- | --- | --- | --- |
| `DC` | 자사 물류센터 | 있음 | 가능 | 자체 WMS 운영 |
| `3PL` | 외부 위탁 물류센터 | 있음 | 가능 | 재고는 회사 소유, 작업은 위탁사 시스템, API·파일 연동 |
| `STORE` | 매장 창고 | 있음 | 매장 판매만 | POS 재고와 연동 |
| `RETURN` | 반품 센터 | 있음 | 불가 | 판정 후 정상 창고로 이동 |
창고 유형은 OMS 출고 창고 선택의 첫 번째 필터입니다. 이동중·불량 재고는 창고를 따로 만들지 않고 **재고 상태**(`stock_status`)로 구분하는 것이 이 문서 묶음의 기준입니다.

| 재고 | 기준 방식 | 판매 할당 | 비고 |
| --- | --- | --- | --- |
| 창고 간 이동중 | 출발 창고 기준 `IN_TRANSIT` 상태 행 | 불가 | [재고 이동](../wms/inventory-move.md), 도착 입고 시 도착 창고 `AVAILABLE` |
| 불량·폐기 대기 | 해당 창고의 `DAMAGED` 상태 행 (불량 존 로케이션) | 불가 | 공급사 반품, 폐기 승인 대기 |

가용재고는 `AVAILABLE` 상태 행만 합산하므로 상태로 구분하면 판매 재고에서 자동으로 빠지고, 상태 변경은 수불부의 `STATUS_MOVE_*`로 추적됩니다. 재고 상태 정의는 [재고 개요](../inventory/overview.md)를 따릅니다.

**대안: 가상 창고 방식.** 재고 상태 차원이 없는 패키지 ERP와 연동할 때는 `VIRTUAL_TRANSIT`(이동중), `VIRTUAL_DEFECT`(불량·폐기 대기) 같은 가상 창고를 실물 창고와 같은 테이블에 두고 `is_physical`, `allow_sales_allocation` 속성으로 판매 재고에서 빼기도 합니다. 이 경우 상태 변경이 창고 간 이동(`TRANSFER_*`)으로 기록되므로, ERP 연동 계층에서 상태 행과 가상 창고를 서로 변환하는 규칙을 정해 두어야 합니다.

## 창고 주요 속성

| 속성 | 예시 | 영향 |
| --- | --- | --- |
| 사업장 | 본사 사업장, 지점 사업장 | 사업장 간 이동 시 세금계산서, 재고 금액 귀속 |
| 온도대 | 상온, 냉장, 냉동 | 상품 보관 조건과 매칭, 입고 창고 결정 |
| 출고 마감 시각 | 15:00 | 당일 출고 대상 주문 판정 |
| 기본 반품 창고 | RETURN 창고 지정 | 반품 회수 도착지 |
| 연동 방식 | 자체 WMS, 위탁사 API, 파일 | 입출고 지시 송신 방식 |
| 운영 상태 | 운영, 입고 중지, 폐쇄 | 신규 입고·출고 허용 여부 |

## 창고 상태

```mermaid
stateDiagram-v2
  state "준비" as PREPARING
  state "운영" as ACTIVE
  state "입고 중지" as INBOUND_STOPPED
  state "폐쇄" as CLOSED
  [*] --> PREPARING
  PREPARING --> ACTIVE: 로케이션 생성·배포 완료
  ACTIVE --> INBOUND_STOPPED: 이전·폐쇄 결정
  INBOUND_STOPPED --> ACTIVE: 결정 철회
  INBOUND_STOPPED --> CLOSED: 재고 0, 미결 문서 0
  CLOSED --> [*]
```

| 상태 | 입고 예정 수신 | 출고 할당 | 재고 이동 |
| --- | --- | --- | --- |
| `PREPARING` | 불가 | 불가 | 초기 재고 이관만 |
| `ACTIVE` | 가능 | 가능 | 가능 |
| `INBOUND_STOPPED` | 불가 | 가능 (재고 소진) | 반출만 가능 |
| `CLOSED` | 불가 | 불가 | 불가 |

창고 폐쇄는 바로 `CLOSED`로 가지 않고 `INBOUND_STOPPED` 단계를 거칩니다. 이 기간에 남은 재고를 출고하거나 다른 창고로 이관하고, 폐쇄 전환 시점에는 `stock_snapshots` 합계, 미입고 발주 잔량, 미완료 출고 지시, 진행 중 실사가 모두 0인지 검증합니다.

## 로케이션 마스터 관리

로케이션은 WMS가 원본이며, 대부분 레이아웃 단위로 일괄 생성합니다.

```text
A존 랙 일괄 생성 템플릿
  랙 01 ~ 10, 단 1 ~ 4, 칸 01 ~ 08
  생성 수 = 10 × 4 × 8 = 320개 (A-01-1-01 ~ A-10-4-08)
  1~2단 → PICK    160개
  3~4단 → RESERVE 160개
  pick_sequence: 홀수 랙은 칸 오름차순, 짝수 랙은 칸 내림차순
```

| 관리 작업 | 규칙 |
| --- | --- |
| 일괄 생성 | 템플릿(존, 랙 범위, 단, 칸, 유형 규칙)으로 생성, 생성 작업 ID를 남겨 일괄 롤백 가능 |
| 코드 변경 | `location_code`만 변경, 재고는 `location_id`로 연결돼 이관 불필요 |
| 비활성화 | 해당 로케이션 재고 합계 0 확인 후 `is_active = FALSE` |
| 삭제 | 수불부 이력이 있으면 물리 삭제 금지 |

## 흐름: 신규 창고 오픈

```mermaid
sequenceDiagram
  participant ERP
  participant WMS
  participant OMS
  ERP->>ERP: 창고 등록 (PREPARING)
  ERP->>WMS: 창고 기준정보 배포
  WMS->>WMS: 존·로케이션 일괄 생성, 라벨 출력
  WMS->>WMS: 초기 재고 이관 입고
  WMS-->>ERP: 준비 완료 회신
  ERP->>ERP: 상태 ACTIVE 전환
  ERP->>OMS: 출고 창고 후보 추가
```

OMS에 출고 창고로 노출되는 시점은 로케이션과 초기 재고 준비가 끝난 뒤여야 합니다. 순서가 바뀌면 재고가 없는 창고로 출고 지시가 내려갑니다.

## DB 설계

```sql
CREATE TABLE warehouses (
  warehouse_id      BIGINT PRIMARY KEY,
  warehouse_code    VARCHAR(20)  NOT NULL,
  warehouse_name    VARCHAR(100) NOT NULL,
  warehouse_type    VARCHAR(20)  NOT NULL,   -- DC, 3PL, STORE, RETURN (VIRTUAL_* 는 대안 방식에서만)
  business_site_id  BIGINT       NOT NULL,   -- 재고·세금계산서 귀속 사업장
  operator_partner_id BIGINT     NULL,       -- 3PL 위탁사 (partners.partner_id)
  is_physical       BOOLEAN      NOT NULL,   -- 실물 존재 여부
  allow_sales_allocation BOOLEAN NOT NULL,   -- 판매 할당 대상 여부
  temperature_zone  VARCHAR(20)  NOT NULL,   -- AMBIENT, CHILLED, FROZEN, MIXED
  cutoff_time       TIME         NULL,       -- 당일 출고 마감 시각
  return_warehouse_id BIGINT     NULL,       -- 기본 반품 창고
  integration_type  VARCHAR(20)  NOT NULL,   -- OWN_WMS, API, FILE
  warehouse_status  VARCHAR(20)  NOT NULL,   -- PREPARING, ACTIVE, INBOUND_STOPPED, CLOSED
  version           INT          NOT NULL DEFAULT 1, -- 배포 버전
  created_at        TIMESTAMP    NOT NULL,
  UNIQUE (warehouse_code)
);

CREATE TABLE warehouse_zones (
  zone_id           BIGINT PRIMARY KEY,
  warehouse_id      BIGINT       NOT NULL REFERENCES warehouses(warehouse_id),
  zone_code         VARCHAR(10)  NOT NULL,   -- A, B, COLD
  temperature_zone  VARCHAR(20)  NOT NULL,
  is_hazmat         BOOLEAN      NOT NULL DEFAULT FALSE, -- 위험물 구역
  is_active         BOOLEAN      NOT NULL DEFAULT TRUE,
  UNIQUE (warehouse_id, zone_code)
);

CREATE TABLE location_generation_jobs (
  job_id            BIGINT PRIMARY KEY,
  warehouse_id      BIGINT       NOT NULL,
  template_json     JSON         NOT NULL,   -- 랙·단·칸 범위, 유형 규칙
  created_count     INT          NOT NULL,
  job_status        VARCHAR(20)  NOT NULL,   -- DONE, ROLLED_BACK
  created_by        VARCHAR(50)  NOT NULL,
  created_at        TIMESTAMP    NOT NULL
);
```

로케이션 테이블(`locations`) 자체는 [로케이션](../wms/location.md)의 DDL을 따르고, 일괄 생성된 로케이션은 `generation_job_id`로 생성 작업과 연결해 잘못 만든 레이아웃을 재고가 없을 때 한 번에 롤백합니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 이동중 재고가 판매에 할당 | 이동중 재고를 `AVAILABLE`로 기록 | 이동 출고 시 `IN_TRANSIT` 상태로 기록, 가용재고는 `AVAILABLE` 행만 합산 (가상 창고 방식이면 `allow_sales_allocation = FALSE`) |
| 폐쇄 창고에 입고 예정 수신 | 상태 확인 누락 | 입고 예정 수신 API에서 창고 상태 검증 |
| 재고 없는 창고로 출고 지시 | OMS 노출이 준비보다 먼저 | ACTIVE 전환 후 OMS 배포 |
| 로케이션 일괄 생성 오류 | 템플릿 입력 실수 | 생성 작업 단위 롤백 (재고 0일 때만) |
| 사업장 간 이동 세금계산서 누락 | 창고 사업장 속성 없음 | 이동 전표 생성 시 출발·도착 사업장 비교 |

## 개발 체크리스트

- [ ] 창고 유형과 판매 할당 여부가 속성으로 분리돼 있다.
- [ ] 창고마다 귀속 사업장이 있다.
- [ ] 창고 폐쇄 전 재고·미결 문서 0 검증이 있다.
- [ ] 로케이션 일괄 생성 작업을 추적하고 롤백할 수 있다.
- [ ] 로케이션은 비활성화만 허용하고 이력이 있으면 삭제하지 않는다.
- [ ] 신규 창고는 준비 완료 후에만 OMS 출고 창고로 노출된다.

## 관련 문서

- [로케이션](../wms/location.md)
- [재고 이동](../wms/inventory-move.md)
- [WMS 개요](../wms/overview.md)
- [가용재고](../inventory/available-stock.md)
- [기준정보 개요](./overview.md)
