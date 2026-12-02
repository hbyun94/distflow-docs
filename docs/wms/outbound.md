---
title: WMS 출고 프로세스
description: 출고 요청, 출고 지시, 피킹, 검수, 패킹, 출고확정, 취소, 부분 출고와 OMS/WMS/TMS/ERP 연동을 설명합니다.
sidebar_label: 출고 프로세스
---

# WMS 출고 프로세스

WMS 출고 프로세스는 주문 또는 내부 요청에 따라 창고 재고를 실제로 출고 가능한 상태로 만드는 업무 흐름입니다. 출고는 단순 상태 변경이 아니라 재고, 작업자 PDA, 택배 송장, ERP 실적, 정산 데이터와 연결됩니다.

<div className="warning-box">
  <strong>주의사항</strong>
  <p>출고확정 이후에는 재고, 배송, 정산 데이터가 함께 움직입니다. 되돌릴 때는 원거래 삭제가 아니라 취소 실적, 역수불, 반품 흐름을 사용합니다.</p>
</div>

## 전체 흐름

```mermaid
flowchart LR
  A["주문 접수"] --> B["출고 요청"]
  B --> C["출고 지시"]
  C --> D["피킹"]
  D --> E["검수"]
  E --> F["패킹"]
  F --> G["출고확정"]
  G --> H["배송 지시"]
  G --> I["ERP 실적 전송"]
```

## 단계 요약

출고 요청 → 할당(출고 지시) → 피킹 → (검수) → 패킹 → 출고확정 순서로 진행합니다. 단계별 작업 방식, 피킹 경로, 검수 방식, PDA 스캔 위치는 [피킹·검수·패킹](./picking-packing-inspection.md)과 [출고 스캔](../pda/outbound-scan.md)을 기준으로 하고, 이 문서는 출고 헤더 상태와 재고·연동 반영 시점을 다룹니다.

## 출고 상태

```mermaid
stateDiagram-v2
  [*] --> REQUESTED
  REQUESTED --> ALLOCATED: 재고 할당
  ALLOCATED --> PICKING: 피킹 시작
  PICKING --> PICKED: 피킹 완료
  PICKED --> INSPECTING: 검수 시작
  INSPECTING --> PACKED: 검수 후 패킹 완료
  PICKED --> PACKED: 검수 생략 시 패킹 완료
  PACKED --> CONFIRMED: 출고확정
  REQUESTED --> CANCELED: 할당 전 취소
  ALLOCATED --> CANCELED: 할당 해제
  PICKING --> CANCEL_REQUESTED: 작업 중 취소
  PICKED --> CANCEL_REQUESTED: 작업 중 취소
  INSPECTING --> CANCEL_REQUESTED: 작업 중 취소
  PACKED --> CANCEL_REQUESTED: 작업 중 취소
  CANCEL_REQUESTED --> CANCELED: 원위치 작업 완료
  CONFIRMED --> [*]
  CANCELED --> [*]
```

| 상태 | 의미 | 재고 영향 | 취소 처리 |
| --- | --- | --- | --- |
| `REQUESTED` | OMS 출고 요청 수신 | 없음 (창고 단위 예약은 OMS에서 이미 잡힘) | 바로 `CANCELED` |
| `ALLOCATED` | 로케이션·로트 할당, 피킹 지시 생성 | `reserved_qty` → `picking_qty` 이동 | 바로 `CANCELED`. 할당 해제로 `picking_qty`를 `reserved_qty`로 되돌리고, 예약 해제는 OMS가 `CANCEL_RESULT` 수신 후 처리 |
| `PICKING` | 피킹 진행 중 | 없음 | `CANCEL_REQUESTED` |
| `PICKED` | 피킹 완료, 검수·패킹 대기 | 없음 | `CANCEL_REQUESTED` |
| `INSPECTING` | 검수 진행 중 (검수를 별도 단계로 둘 때만) | 없음 | `CANCEL_REQUESTED` |
| `PACKED` | 패킹·송장 연결 완료 | 없음 | `CANCEL_REQUESTED` |
| `CONFIRMED` | 출고확정 | `OUTBOUND_CONFIRM` 수불, `picking_qty`·`on_hand_qty` 감소 | 취소 불가. 반품 또는 [확정 취소](./confirmation-cancel.md)(`OUTBOUND_CANCEL`) |
| `CANCEL_REQUESTED` | 작업 중 취소 접수, 피킹분 되돌림 작업 진행 | 원위치 완료 전까지 `picking_qty` 유지 | 되돌림 완료 후 `CANCELED` |
| `CANCELED` | 출고 취소 완료 | 할당분 해제, OMS에 `CANCEL_RESULT` 회신 | - |

`CANCEL_REQUESTED`는 되돌아갈 수 없는 상태입니다. 피킹한 상품을 원 로케이션(또는 지정 반납 로케이션)에 다시 적치하는 되돌림 작업이 끝나야 `CANCELED`가 되며, 그 사이 출고확정 API는 거부합니다. 검수를 별도 단계로 두지 않는 센터는 `INSPECTING`을 쓰지 않고 `PICKED`에서 바로 `PACKED`로 갑니다.

## 재고 차감 타이밍

출고 재고 차감은 시스템 정책에 따라 다르지만, 실무에서는 출고확정 시점에 실제 재고를 차감하는 방식이 추적에 유리합니다. 주문 시점에는 예약재고를 잡고, 출고확정 시점에 수불 원장을 생성합니다.

출고확정 트랜잭션에서는 `stock_ledger`에 `OUTBOUND_CONFIRM` 수불(`source_type = 'OUTBOUND'`, `source_id` = 출고 라인 ID)을 남기고, 같은 `stock_snapshots` 행의 `picking_qty`와 `on_hand_qty`를 확정 수량만큼 함께 줄입니다(예약 단계의 `reserved_qty`는 할당 때 이미 `picking_qty`로 옮겨졌으므로 다시 빼지 않습니다).

| 시점 | 장점 | 주의점 |
| --- | --- | --- |
| 주문 접수 | 품절 방지 | 취소와 미출고가 많으면 재고가 묶임 |
| 피킹 완료 | 현장 작업 반영 | 검수 실패 시 복구 필요 |
| 출고확정 | 실물 이동 기준과 일치 | 확정 전 가용재고 계산이 중요 |

## 출고 취소와 부분 출고

`REQUESTED`·`ALLOCATED`에서는 요청 자체를 바로 취소합니다. `PICKING`~`PACKED`에서는 `CANCEL_REQUESTED`로 바꾸고 작업 중단과 상품 원위치가 끝난 뒤 `CANCELED`로 닫습니다. 출고확정 이후에는 출고 취소가 아니라 반품 또는 역수불(`OUTBOUND_CANCEL`) 처리로 추적합니다.

부분 출고는 주문 수량 전체를 한 번에 출고하지 못하는 경우에 사용합니다. 주문 헤더 상태와 출고 라인 상태를 분리해야 일부 완료, 일부 보류, 일부 취소를 표현할 수 있습니다.

## PDA 스캔 연동

PDA는 피킹(로케이션·상품), 검수(상품·수량), 패킹(박스·송장) 단계에서 오출고를 막습니다. 스캔 위치와 차단 규칙은 [피킹·검수·패킹](./picking-packing-inspection.md#pda-스캔이-필요한-위치)과 [출고 스캔](../pda/outbound-scan.md)을 따릅니다.

## ERP/WMS/TMS 연동

```mermaid
sequenceDiagram
  participant OMS
  participant WMS
  participant PDA
  participant TMS
  participant ERP

  OMS->>WMS: 출고 요청
  WMS->>PDA: 피킹 작업 배정
  PDA->>WMS: 피킹/검수/패킹 결과
  WMS->>TMS: 배송 지시 및 송장 요청
  WMS->>ERP: 출고 실적 전송
```

## 테이블 예시

| 테이블 | 역할 |
| --- | --- |
| `outbound_orders` | 출고 헤더 |
| `outbound_order_lines` | 상품별 출고 수량 |
| `picking_tasks` | 피킹 작업 |
| `scan_logs` | PDA 스캔 이력 |
| `packing_boxes` | 패킹 박스 |
| `stock_ledger` | 재고 차감 원장 |
| `interface_messages` | ERP/TMS 연동 메시지 |

## API 예시

```http
POST /api/outbounds/OUT-1001/confirm
Content-Type: application/json

{
  "confirmedBy": "manager-01",
  "idempotencyKey": "OUT-1001-CONFIRM"
}
```

## 실무에서 자주 생기는 문제

- 주문은 취소됐지만 WMS 출고 지시가 이미 내려갑니다.
- 피킹은 완료됐지만 검수에서 수량 차이가 발견됩니다.
- 출고확정은 성공했지만 ERP 실적 전송이 실패합니다.
- 부분 출고를 주문 헤더 상태 하나로 표현해 상태가 꼬입니다.
- PDA 중복 스캔으로 피킹 수량이 실제보다 크게 기록됩니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 피킹 중 주문 취소 | OMS 취소가 작업 시작 후 도착 | `CANCEL_REQUESTED`로 전환, 되돌림 작업 완료 후 `CANCELED`와 `CANCEL_RESULT` 회신 |
| 취소 요청 시 이미 출고확정 | 취소와 확정 경합 | 취소 실패(`CANCEL_RESULT` 실패) 회신, OMS는 반품 절차로 안내 |
| 출고확정 API 중복 호출 | 재전송, 더블클릭 | 멱등키(`idempotencyKey`)로 기존 결과 반환, 수불 중복 생성 금지 |
| 일부 라인 결품 | 로케이션 재고 부족 | 재할당, 불가 시 결품 라인 제외하고 부분 출고확정 |
| 확정 후 ERP·TMS 전송 실패 | 외부 장애 | 출고 상태는 `CONFIRMED` 유지, `interface_messages`만 재시도 |
| 송장 없는 박스 | 패킹 누락 | 출고확정 차단 |

## 개발 체크리스트

- [ ] 출고 상태 전이를 서버에서 검증하고 `CANCEL_REQUESTED` 중 확정을 거부합니다.
- [ ] 할당 시 `reserved_qty`를 `picking_qty`로 옮기고, 확정 시 `picking_qty`와 `on_hand_qty`를 함께 줄입니다.
- [ ] 출고확정은 `OUTBOUND_CONFIRM` 수불과 현재고 갱신을 한 트랜잭션에서 처리합니다.
- [ ] 출고확정 API는 멱등키를 받습니다.
- [ ] 부분 출고는 헤더가 아니라 라인 수량으로 표현합니다.
- [ ] 확정 이후 되돌림은 반품 또는 `OUTBOUND_CANCEL` 역수불로만 처리합니다.

## 관련 문서 링크

- [피킹·검수·패킹](./picking-packing-inspection.md)
- [재고 차감 타이밍](../dev-notes/inventory-deduction-timing.md)
- [재고 수불부](../inventory/stock-ledger.md)
- [배송 프로세스](../delivery-return/delivery-process.md)
- [상태 설계](../dev-notes/status-design.md)
