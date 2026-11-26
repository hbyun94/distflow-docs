---
title: PDA 개요
description: WMS 현장 작업에서 PDA가 맡는 스캔, 검증, 동기화 역할
sidebar_label: PDA 개요
---

# PDA 개요

## 개념 정의

PDA는 창고 작업자가 바코드를 스캔하고 입고 검수, 적치, 피킹, 이동, 실사 결과를 입력하는 현장 단말입니다. WMS가 만든 작업 지시(태스크)를 "누가, 언제, 어느 로케이션에서, 무엇을, 몇 개" 처리했는지라는 사실 데이터로 바꾸는 접점입니다.

PDA 앱은 재고를 직접 바꾸지 않습니다. 재고 원장(`stock_ledger`)과 로케이션 재고(`location_stocks`)는 서버의 확정 처리에서만 바뀌고, PDA는 스캔 이벤트를 만들어 서버에 전달합니다. 이 경계를 지키면 네트워크 장애, 재전송, 단말 분실이 있어도 재고 정합성이 서버 한 곳에서 보장됩니다.

| 구분 | PDA 앱 | WMS 서버 |
| --- | --- | --- |
| 책임 | 스캔 수집, 1차 검증, 로컬 저장, 전송 | 최종 검증, 작업 진행 수량 반영, 확정 |
| 기준 데이터 | 내려받은 캐시(작업, 상품, 바코드, 로케이션) | 원본 마스터와 실시간 재고 |
| 오류 처리 | 즉시 차단 + 진동·소리 피드백 | 에러 코드 반환, 충돌 판정 |
| 재고 영향 | 없음 | 확정 시 `stock_ledger` 생성 |

## 왜 필요한가

PC 화면으로만 창고 작업을 처리하면 작업 위치와 입력 시점이 떨어집니다. 작업자는 종이 리스트에 적어 두었다가 나중에 입력하고, 그 사이 기억 오류와 오기입이 생깁니다. PDA는 상품, 로케이션, 작업자를 현장에서 즉시 검증하므로 오피킹, 오적치, 수량 오류를 행동 시점에 막습니다.

반면 PDA 환경은 일반 웹과 다릅니다. 무선 음영 구역이 있고, 1초에 여러 번 스캔이 들어오며, 화면은 작고, 작업자는 장갑을 끼고 한 손에 상품을 들고 있습니다. 서버 API만 잘 만들어서는 부족하고 입력 방식, 중복, 재시도, 오프라인 저장을 함께 설계해야 합니다.

## 앱 구조

PDA 앱의 기본 처리 흐름은 작업 목록 수신 → 스캔 → 검증 → 로컬 저장 → 서버 전송입니다.

```mermaid
flowchart LR
  A["작업 목록 수신"] --> B["스캔 입력"]
  B --> C["바코드 판별"]
  C --> D{"로컬 검증"}
  D -->|"실패"| E["오류 피드백"]
  D -->|"통과"| F["로컬 큐 저장"]
  F --> G["화면 진행률 갱신"]
  F --> H["동기화 워커"]
  H --> I["서버 검증 및 반영"]
  I -->|"충돌"| J["충돌 해결 화면"]
```

| 계층 | 역할 | 관련 문서 |
| --- | --- | --- |
| 입력 계층 | 하드웨어 스캐너, 카메라, 수기 입력을 하나의 스캔 이벤트로 통일 | [바코드 스캔](./barcode-scan.md) |
| 판별 계층 | 접두어, GS1 AI, 길이·체크디지트로 바코드 유형 결정 | [바코드 스캔](./barcode-scan.md) |
| 업무 검증 계층 | 현재 단계, 지시 수량, 허용 상품 대조 | [입고 스캔](./inbound-scan.md), [출고 스캔](./outbound-scan.md), [실사 스캔](./stock-taking-scan.md) |
| 중복 방지 계층 | 연속 스캔 디바운스, 시리얼 중복 차단 | [중복 스캔](./duplicate-scan.md) |
| 저장·전송 계층 | 로컬 큐, 순서 보장, 재전송 | [동기화 큐](./sync-queue.md), [오프라인 우선](./offline-first.md) |

작업 목록은 로그인 직후와 작업 선택 시점에 내려받고, 작업에 필요한 상품·바코드·로케이션만 `masterVersion`과 함께 받습니다. 창고 전체 마스터를 매번 받으면 교대 시작 시점에 무선망이 포화됩니다.

## 작업 유형별 스캔 규칙

같은 "상품 스캔"이라도 작업 유형마다 허용 규칙이 다릅니다. 이 차이를 공통 모듈에서 설정값으로 표현해 두면 화면마다 다른 if 문이 흩어지지 않습니다.

| 작업 | 필수 스캔 순서 | 반복 스캔 | 초과 수량 | 상세 |
| --- | --- | --- | --- | --- |
| 입고 검수 | 입고 문서 → 상품(→ 로트) | 수량만큼 허용 | 허용률 내 경고, 초과 차단 | [입고 스캔](./inbound-scan.md) |
| 적치 | 상품 또는 박스 → 로케이션 | 1회 | 불가 | [입고 스캔](./inbound-scan.md) |
| 피킹 | 로케이션 → 상품 | 지시 수량까지 | 차단 | [출고 스캔](./outbound-scan.md) |
| 패킹 | 박스 → 상품 → 송장 | 상품만 허용 | 차단 | [출고 스캔](./outbound-scan.md) |
| 실사 | 로케이션 → 상품 → 로케이션 완료 | 허용(카운트) | 개념 없음 | [실사 스캔](./stock-taking-scan.md) |

## 스캔 로그 설계

모든 스캔은 성공·실패와 관계없이 서버의 `scan_logs`에 1건 1행으로 남깁니다. 작업 진행 수량(`picking_task_lines.picked_qty` 등)은 결과이고, `scan_logs`는 그 근거입니다. 오피킹 분쟁, 작업자 생산성 분석, 중복 반영 조사는 모두 이 테이블에서 시작합니다.

```sql
CREATE TABLE scan_logs (
  id              BIGINT PRIMARY KEY,
  scan_id         VARCHAR(40)  NOT NULL,          -- 클라이언트 생성 멱등키 (PDA-17-20261126-000123)
  device_id       VARCHAR(20)  NOT NULL,
  worker_id       BIGINT       NOT NULL,
  warehouse_id    BIGINT       NOT NULL,
  task_type       VARCHAR(20)  NOT NULL,          -- INBOUND, PUTAWAY, PICKING, PACKING, COUNT, MOVE
  task_id         BIGINT       NOT NULL,
  task_line_id    BIGINT       NULL,
  scan_step       VARCHAR(20)  NOT NULL,          -- LOCATION, ITEM, BOX, LOT, SERIAL, INVOICE
  raw_barcode     VARCHAR(200) NOT NULL,          -- 원문 그대로 (GS 문자 치환 후)
  barcode_type    VARCHAR(20)  NULL,              -- GTIN, GS1_128, LOCATION, LPN, INVOICE
  product_id      BIGINT       NULL,
  location_id     BIGINT       NULL,
  lot_no          VARCHAR(40)  NULL,
  expiry_date     DATE         NULL,
  serial_no       VARCHAR(40)  NULL,
  qty             DECIMAL(18,3) NOT NULL DEFAULT 0, -- 기준단위 환산 수량
  input_method    VARCHAR(10)  NOT NULL,          -- SCANNER, CAMERA, MANUAL
  result_code     VARCHAR(30)  NOT NULL,          -- APPLIED, REJECTED_WRONG_ITEM, DUPLICATE ...
  scanned_at      TIMESTAMP    NOT NULL,          -- 단말 시각
  received_at     TIMESTAMP    NOT NULL,          -- 서버 수신 시각
  UNIQUE (scan_id)
);
CREATE INDEX ix_scan_logs_task ON scan_logs (task_type, task_id, scanned_at);
CREATE INDEX ix_scan_logs_worker ON scan_logs (worker_id, scanned_at);
```

- `scan_id`는 [오프라인 우선](./offline-first.md)의 `scanEventId`와 같은 값입니다. 서버는 이 유니크 제약으로 재전송을 걸러냅니다([중복 스캔](./duplicate-scan.md)).
- 거부된 스캔도 저장합니다. "오피킹 시도 3회 후 정상 피킹" 기록이 있어야 라벨 오부착이나 혼적을 찾습니다.
- `scanned_at`과 `received_at`을 모두 저장합니다. 오프라인 구간이 길면 두 값이 수십 분 벌어지고, 단말 시계가 틀어진 경우도 이 차이로 찾습니다.
- 수동 입력(`MANUAL`)은 별도 권한과 사유를 요구하고 비율을 모니터링합니다. 수동 입력 비율이 높은 작업자나 상품은 라벨 훼손이나 바코드 미등록을 의심합니다.
- 하루 10만 스캔 센터면 월 300만 행 수준이므로 월 파티션으로 나누고 6~12개월 후 아카이브합니다.

## 현장 UX

현장 작업자는 화면을 거의 보지 않고 소리와 진동으로 결과를 판단합니다. 피드백 설계는 기능 요구사항으로 다뤄야 합니다.

| 결과 | 소리 | 진동 | 화면 |
| --- | --- | --- | --- |
| 정상 반영 | 짧은 단음 1회 | 없음 또는 짧게 | 녹색 플래시, 남은 수량 크게 |
| 경고(과입고 허용 범위 내 등) | 2음 | 짧게 2회 | 노란 배너, 확인 버튼 |
| 차단(오피킹, 단계 불일치) | 낮은 장음 | 길게 1회 | 빨간 전체 화면, 확인 전 다음 스캔 무시 |
| 중복 무시 | 소리 없음 또는 클릭음 | 없음 | 회색 토스트 |

- 차단 오류는 작업자가 확인 버튼을 누르기 전까지 다음 스캔을 받지 않습니다. 그렇지 않으면 오류 화면이 다음 스캔으로 덮여 지나갑니다.
- 버튼은 최소 48dp 이상, 주요 버튼은 화면 하단 1/3에 크게 둡니다. 장갑을 낀 손가락은 정전식 터치 인식률이 떨어지므로 핵심 동작은 하드웨어 트리거와 물리 키에도 매핑합니다.
- 숫자 입력은 시스템 키패드 대신 큰 숫자 패드를 직접 그리고, 직전 입력값이 기본값으로 들어가지 않게 합니다. 이전 값을 그대로 확정하는 실수가 잦습니다.
- 진행률은 "지시 10 / 로컬 8 / 서버 6"처럼 로컬 반영과 서버 반영을 구분해 보여줍니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 작업 중 서버에서 작업 취소 | 주문 취소, 할당 변경 | 동기화 응답의 `CONFLICT`로 감지, 작업 화면 잠금 후 안내 |
| 교대 시 단말 교체 | 배터리 소진 | 미전송 큐가 있는 단말은 로그아웃 차단, 강제 시 관리자 승인 |
| 기준정보 캐시 노후 | 바코드 신규 등록 | 미등록 바코드 스캔 시 서버 단건 조회 후 캐시 갱신 |
| 단말 분실 | 현장 관리 미흡 | `device_id` 비활성화, 미전송 이벤트는 유실로 간주하고 해당 작업 재스캔 |

## 개발 체크리스트

- [ ] PDA는 스캔 이벤트만 만들고 재고 확정은 서버에서만 한다.
- [ ] 모든 스캔에 클라이언트 생성 `scan_id`가 있고 서버에 유니크 제약이 있다.
- [ ] 거부된 스캔도 `scan_logs`에 결과 코드와 함께 남는다.
- [ ] 작업 유형별 스캔 순서·반복·초과 규칙이 설정값으로 관리된다.
- [ ] 정상·경고·차단·중복 피드백이 소리와 진동만으로 구분된다.
- [ ] 미전송 큐가 남은 상태의 로그아웃과 앱 업데이트를 막는다.

## 관련 문서 링크

- [바코드 스캔](./barcode-scan.md)
- [오프라인 우선](./offline-first.md)
- [출고 프로세스](../wms/outbound.md)
- [입고 프로세스](../wms/inbound.md)
- [재고실사](../wms/stock-taking.md)
- [동기화 큐](./sync-queue.md)
