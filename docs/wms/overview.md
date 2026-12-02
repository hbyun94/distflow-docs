---
title: WMS 개요
description: 창고 작업을 관리하는 WMS의 역할과 ERP, PDA, 재고와의 관계
sidebar_label: WMS 개요
---

# WMS 개요

WMS(Warehouse Management System)는 창고 안에서 상품이 **어디에, 몇 개, 어떤 상태로** 있고 **어떤 작업으로 움직이는지** 관리하는 시스템입니다. 입고, 적치, 보충, 피킹, 검수, 패킹, 출고, 재고 이동, 재고실사, 반품 입고 같은 현장 작업이 중심이며, 작업 결과를 수불 원장으로 남겨 ERP와 OMS가 믿고 쓸 수 있는 재고 숫자를 만드는 것이 핵심 책임입니다.

ERP 주문이나 발주만으로는 누가 어느 로케이션에서 어떤 상품을 집었는지 알 수 없습니다. WMS는 "계획(지시)"과 "실제(실적)" 사이의 차이를 작업 단위로 기록하고, 그 차이를 확정 시점에 재고와 실적으로 반영합니다.

## 시스템 경계: ERP / OMS / WMS / TMS

WMS 설계에서 가장 먼저 합의해야 하는 것은 **어떤 데이터의 원천(Source of Truth)이 어디인가**입니다. 경계가 흐리면 같은 재고를 두 시스템이 각자 차감하는 사고가 납니다.

| 구분 | ERP | OMS | WMS | TMS |
| --- | --- | --- | --- | --- |
| 핵심 책임 | 거래·금액·회계 | 주문 수집·할당·상태 | 창고 실물·작업 | 배송·운송 |
| 원천 데이터 | 상품/거래처/단가, 발주, 매입·매출 | 주문, 채널 재고 노출 | 로케이션 재고, 입출고 실적 | 송장, 배차, 배송 추적 |
| 재고 관점 | 창고 단위 장부재고·재고금액 | 판매 가능 수량(가용재고) | 로케이션·로트·재고상태별 실물 | 관여하지 않음 |
| WMS로 보내는 것 | 상품 마스터, 입고 예정(발주) | 출고 요청 | - | 송장번호, 집화 결과 |
| WMS에서 받는 것 | 입고확정, 출고확정, 조정 실적 | 출고 진행 상태, 재고 변동 | - | 배송 지시, 패킹 정보 |

<div className="warning-box">
  <strong>주의사항</strong>
  <p>재고 수량의 원천은 하나여야 합니다. 일반적으로 실물 재고는 WMS, 재고 금액은 ERP가 원천입니다. ERP에서 재고 수량을 직접 수정하는 화면을 열어두면 WMS 로케이션 재고와 영구적으로 어긋납니다.</p>
</div>

## 전체 프로세스

```mermaid
flowchart LR
  ERP["ERP 발주"] --> A["입고 예정 수신"]
  A --> B["입고 검수"]
  B --> C["적치"]
  C --> D["보관 재고"]
  D --> E["보충 이동"]
  E --> F["피킹 로케이션"]
  OMS["OMS 출고 요청"] --> G["출고 지시·할당"]
  G --> F
  F --> H["피킹·검수·패킹"]
  H --> I["출고확정"]
  I --> TMS["TMS 배송"]
  I --> ERP2["ERP 매출 실적"]
  B --> ERP3["ERP 매입 실적"]
  D --> J["재고실사·조정"]
  K["반품 입고"] --> D
```

| 영역 | 주요 작업 | 재고 반영 시점 | 상세 문서 |
| --- | --- | --- | --- |
| 입고 | ASN 대사, 검수, 적치, 입고확정 | 입고확정 | [입고 프로세스](./inbound.md) |
| 보관 | 로케이션 체계, 적치 규칙, 용량 | - | [로케이션](./location.md) |
| 이동 | 로케이션 간 이동, 보충, 창고 간 이동 | 이동 확정 | [재고 이동](./inventory-move.md) |
| 출고 | 할당, 피킹, 검수, 패킹, 출고확정 | 출고확정 | [출고 프로세스](./outbound.md) |
| 실사 | 전수/순환실사, 차이 승인 | 조정 승인 | [재고실사](./stock-taking.md) |
| 반품 | 반품 검수, 등급 판정, 재입고/폐기 | 반품 입고확정 | [반품 프로세스](./return-process.md) |
| 취소 | 확정 취소, 역분개 | 취소 확정 | [확정 취소](./confirmation-cancel.md) |

## 지시-작업-확정의 3단 구조

WMS의 거의 모든 업무는 같은 골격을 가집니다. 이 구조를 공통으로 잡아두면 입고·출고·이동·실사를 같은 패턴으로 구현할 수 있습니다.

| 단계 | 의미 | 재고 영향 | 예시 테이블 |
| --- | --- | --- | --- |
| 문서(지시) | 무엇을 몇 개 처리할지 | 없음 또는 예약(할당) | `inbound_orders`, `outbound_orders`, `stock_moves` |
| 작업(태스크) | 누가 어디서 무엇을 했는지 | 없음 (작업중 수량만 기록) | `putaway_tasks`, `picking_tasks`, `scan_logs` |
| 확정(실적) | 재고 원장에 공식 반영 | `stock_ledger` 생성, `stock_snapshots` 갱신 | `stock_ledger` |

상태가 많아 보이지만 결국 **재고 원장을 생성했는가**가 가장 중요한 경계입니다. 확정 전 상태는 자유롭게 되돌릴 수 있고, 확정 후에는 [확정 취소](./confirmation-cancel.md)의 역분개로만 되돌립니다.

## 재고 상태 모델

WMS 재고는 수량 하나로 표현되지 않습니다. 같은 상품이라도 위치와 상태가 다르면 다른 재고입니다.

```text
재고 키 = 창고 + 로케이션 + 상품 + 로트(유통기한) + 재고상태

재고상태 (stock_status)
  AVAILABLE   정상 (출고 할당 가능)
  HOLD        보류 (검수 대기, 품질 확인, 실사 동결)
  DAMAGED     불량 (판매 불가, 반송·폐기 대상)
  IN_TRANSIT  이동중 (창고 간 이동, 출발 창고 출고 후 도착 창고 입고 전)
```

예약·할당은 재고상태가 아니라 **수량**입니다. `RESERVED` 같은 상태값을 따로 두지 않고, 같은 `AVAILABLE` 행 안에서 `reserved_qty`(주문 예약)와 `picking_qty`(피킹 지시·작업중)로 구분합니다. 상태값으로 예약을 표현하면 예약 1개를 잡을 때마다 행을 쪼개고 합쳐야 해서 동시성 충돌과 원장 대사가 복잡해집니다. 재고 상태 `IN_TRANSIT`은 창고 간 이동 중인 재고이며, 배송 상태 `IN_TRANSIT`(택배 간선 이동)과는 다른 축입니다.

```text
가용재고 = on_hand_qty - reserved_qty - picking_qty   (AVAILABLE 행 기준)
```

`HOLD`, `DAMAGED`, `IN_TRANSIT` 재고는 별도 상태 행이므로 따로 빼지 않아도 자동으로 제외됩니다. 할당(피킹 지시) 시 예약 수량을 `reserved_qty`에서 `picking_qty`로 옮기고, 출고확정 시 `picking_qty`와 `on_hand_qty`를 함께 줄입니다(이중 차감 금지). 계산 방식은 [가용재고](../inventory/available-stock.md), 컬럼 정의는 [데이터 사전](../dev-notes/data-dictionary.md)을 참고합니다.

## 핵심 테이블

```sql
-- 로케이션별 현재고 (재고 키 단위 1행). 정식 정의는 inventory/overview.md
CREATE TABLE stock_snapshots (
  id             BIGINT PRIMARY KEY,
  warehouse_id   BIGINT        NOT NULL,
  location_id    BIGINT        NOT NULL,
  product_id     BIGINT        NOT NULL,
  lot_no         VARCHAR(50)   NOT NULL DEFAULT '-',  -- 로트 미관리 상품은 '-'
  stock_status   VARCHAR(20)   NOT NULL,              -- AVAILABLE, HOLD, DAMAGED, IN_TRANSIT
  on_hand_qty    DECIMAL(18,3) NOT NULL DEFAULT 0,    -- 현재고 (기준단위 EA)
  reserved_qty   DECIMAL(18,3) NOT NULL DEFAULT 0,    -- 주문 예약 수량
  picking_qty    DECIMAL(18,3) NOT NULL DEFAULT 0,    -- 피킹 할당·작업중 수량
  version        BIGINT        NOT NULL DEFAULT 0,    -- 낙관적 락
  updated_at     TIMESTAMP     NOT NULL,
  UNIQUE (warehouse_id, location_id, product_id, lot_no, stock_status),
  CHECK (on_hand_qty >= 0 AND reserved_qty + picking_qty <= on_hand_qty)
);
```

`stock_snapshots`는 결과, `stock_ledger`는 과정입니다. 두 테이블은 반드시 같은 트랜잭션에서 갱신하고, 일 배치로 `SUM(stock_ledger.qty)`와 `stock_snapshots.on_hand_qty`를 대사합니다. 원장 구조는 [재고 수불부](../inventory/stock-ledger.md)를 따릅니다.

## PDA와의 관계

현장 작업의 입력 장치는 PDA입니다. WMS 서버는 PDA가 보낸 스캔을 그대로 믿지 않고, 작업 상태·로케이션·수량을 다시 검증합니다.

| 작업 | PDA 문서 |
| --- | --- |
| 입고 검수·적치 | [입고 스캔](../pda/inbound-scan.md) |
| 피킹·출고 | [출고 스캔](../pda/outbound-scan.md) |
| 재고실사 | [실사 스캔](../pda/stock-taking-scan.md) |
| 오프라인·재전송 | [PDA 오프라인 우선](../pda/offline-first.md), [동기화 큐](../pda/sync-queue.md) |
| 중복 방지 | [중복 스캔](../pda/duplicate-scan.md) |

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| ERP 재고와 WMS 재고 불일치 | ERP 측 수기 조정, 실적 전송 실패 | WMS를 수량 원천으로 고정, `interface_messages` 실패 건 재처리 후 일 대사 |
| 출고 지시 후 OMS 주문 취소 | 연동 지연 | 피킹 전이면 지시 취소, 피킹 후면 원위치 이동 작업 생성 |
| 확정 API 중복 호출 | PDA 재전송, 더블클릭 | 멱등키로 기존 결과 반환 |
| 로케이션 재고 음수 | 동시 피킹, 이동 누락 | `CHECK` 제약 + 행 락, 실패 시 작업 보류 후 순환실사 |
| 확정 후 ERP 전송 실패 | ERP 장애 | 업무 상태는 유지, 연동 상태만 `FAILED` 후 재시도 |

## 개발 체크리스트

- [ ] 재고 수량과 재고 금액의 원천 시스템을 문서로 합의했다.
- [ ] 모든 재고 변동은 `stock_ledger`를 거치며 현재고 직접 UPDATE 경로가 없다.
- [ ] 재고 키에 로케이션, 로트, 재고상태가 포함된다.
- [ ] 업무 상태와 ERP/TMS 연동 상태를 별도 컬럼으로 관리한다.
- [ ] 확정 API는 멱등키를 받고 상태 전이를 서버에서 검증한다.
- [ ] 원장 합계와 현재고 대사 배치가 있다.

## 관련 문서 링크

- [입고 프로세스](./inbound.md)
- [출고 프로세스](./outbound.md)
- [PDA 개요](../pda/overview.md)
- [ERP-WMS 연동](../integration/erp-wms.md)
- [OMS-WMS 연동](../integration/oms-wms.md)
- [TMS](../delivery-return/tms.md)
