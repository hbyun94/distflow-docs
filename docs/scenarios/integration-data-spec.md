---
title: 연동 데이터 명세
description: OMS, WMS, ERP, 택배사, 외부몰, PG, POS 사이의 메시지를 한 표로 정리하고 주문 1건의 타임라인, 순서 의존성, 공통 헤더, 명세 관리 규칙을 설명합니다.
sidebar_label: 연동 데이터 명세
---

# 연동 데이터 명세

연동 장애의 상당수는 "이 메시지가 언제, 어떤 키로 가고, 실패하면 누가 다시 보내는가"가 합의되지 않아서 생깁니다. 이 문서는 시스템 간 메시지를 한 표로 모은 명세이고, 연동별 설계는 [연동 개요](../integration/overview.md)와 각 연동 문서에 있습니다. 기존 문서에 있는 메시지 이름(`OUTBOUND_CONFIRM`, `INBOUND_CONFIRM`, `POS_SALE` 등)은 그대로 씁니다.

## 메시지 명세

방식의 IF는 [인터페이스 테이블](../integration/interface-table.md)(`interface_messages` 아웃박스)입니다. '실패 시' 열의 상태값은 `interface_messages` 상태(`READY`, `PROCESSING`, `SUCCESS`, `FAILED`, `RETRY_WAITING`, `SKIPPED_DUPLICATE`, `IGNORED`)를 따릅니다. 같은 멱등키 재수신은 `SKIPPED_DUPLICATE`, 재처리하지 않고 운영자가 사유를 남겨 종결한 실패 건은 `IGNORED`입니다.

| 메시지 | 송신 → 수신 | 트리거 | 방식 | 주기 | 주요 필드 | 멱등키 | 실패 시 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `ITEM_MASTER` | ERP → WMS·OMS | 상품 등록·변경 | IF | 10분, 전체 일 1회 | product_code(ERP 상품 코드, 수신 측이 `product_id`로 매핑), barcode, 입수 | `ITEM_MASTER:{product_code}:{version}` | `FAILED`, 후속 메시지 `RETRY_WAITING` |
| `DESADV` | 공급사 → ERP | 공급사 출하 | EDI 파일 | 10분 | GTIN, SSCC, qty | 교환 통제번호 + 문서번호 | 문서 단위 `FAILED`, 파일 `PARTIAL` |
| `INBOUND_PLAN` | ERP → WMS | 발주 확정, ASN 수신 | IF | 10분 | po_line_id, asn_no, 예정 수량 | `INBOUND_PLAN:{inbound_no}` | `asn_no` 중복은 `SKIPPED_DUPLICATE` |
| `INBOUND_CONFIRM` | WMS → ERP | 입고확정 | IF | 즉시 | po_line_id, goodQty, badQty | `INBOUND_CONFIRM:{inbound_no}` | 입고 유지, 마감 기간이면 `FAILED` |
| `ORDER_COLLECT` | 외부몰 → OMS | 결제 완료 주문 | 폴링 API | 5~10분 | external_order_no, 옵션, 금액 | `{channel_id}:{external_order_no}` | 커서 미전진, 다음 회차 재조회 |
| `ORDER_ACK` | OMS → 외부몰 | 수집 직후 발주 확인 | API | 즉시 | 상품주문번호 | `ORDER_ACK:{external_line_no}` | 재시도, 출고 요청 전 필수 |
| `CLAIM_COLLECT` | 외부몰 → OMS | 취소·반품·교환 요청 | 폴링 API | 5분 | claim_no, 유형, 라인, 수량 | `{channel_id}:{claim_no}:{claim_status}` | 주문 수집과 독립 재시도 |
| `CLAIM_RESULT` | OMS → 외부몰 | 취소 결과, 반품 완료 | API | 즉시 | claim_no, 승인·거부 | `CLAIM_RESULT:{claim_no}` | 재시도 |
| `PAYMENT_APPROVE` | OMS → PG | 결제 인증 완료 | 동기 API | 즉시 | pg_order_no, amount | `pg_order_no` | 타임아웃은 `UNKNOWN`, 조회 후 망취소 |
| `PAYMENT_CANCEL` | OMS → PG | 취소 확정, 환불 | 동기 API | 즉시 | tid, cancel_seq, amount | `PARTIAL_CANCEL:{payment_id}:{cancel_seq}` | 잔액 검증 후 같은 키로 재시도 |
| `PG_WEBHOOK` | PG → OMS | 가상계좌 입금, 비동기 결과 | 웹훅 | 수시 | event_id, tid, status | `{pg_code}:{event_id}` | 서명 검증, 원본 저장, PG 재조회 |
| `OUTBOUND_REQUEST` | OMS → WMS | 재고 예약 완료 | API + IF | 즉시 | request_no, order_line_id, qty, 수령인 | `OUTBOUND_REQUEST:{request_no}` | 유니크로 기존 결과 반환 |
| `OUTBOUND_CANCEL` | OMS → WMS | 고객·운영 취소 | API + IF | 즉시 | request_no, lines | `OUTBOUND_CANCEL:{request_no}:{seq}` | 원 요청 없으면 `RETRY_WAITING` |
| `OUTBOUND_ACCEPTED` | WMS → OMS | 요청 검증 완료 | 이벤트 | 즉시 | request_no | `OUTBOUND_ACCEPTED:{request_no}` | 같은 키로 재전송 |
| `OUTBOUND_SHORTAGE` | WMS → OMS | 결품 발견 | 이벤트 | 즉시 | request_no, short_qty | `OUTBOUND_SHORTAGE:{request_no}:{line}` | 운영 큐 |
| `CANCEL_RESULT` | WMS → OMS | 취소 완료·거부 | 이벤트 | 즉시 | request_no, 결과 | `CANCEL_RESULT:{request_no}:{seq}` | 누락 시 일 대사로 검출 |
| `OUTBOUND_CONFIRM` | WMS → OMS, ERP | 출고확정 | 이벤트 + IF | 즉시 | order_line_id, shippedQty, 송장 | `OUTBOUND_CONFIRM:{outbound_no}` | 수신처별 행, 출고 유지 |
| `SHIPMENT_INFO` | WMS → TMS | 패킹 완료, 출고확정 | 이벤트 + IF | 즉시 | outbound_no, 박스 수, 중량, 크기 | `SHIPMENT_INFO:{outbound_no}:{box_no}` | 같은 키로 재전송, 송장 미발급 알림 |
| `WAYBILL_ISSUE` | TMS → 택배사 | WMS 박스 정보 수신 | 동기 API | 즉시 | shipment_no, 중량, 주소 | `WAYBILL:{shipment_no}` | 조회 후 재요청, 대역 채번 전환 |
| `WAYBILL_CANCEL` | TMS → 택배사 | 집화 전 출고 취소 | 동기 API | 즉시 | courier_code, waybill_no | `WAYBILL_CANCEL:{waybill_no}` | `CANCEL_FAILED`면 박스 회수 작업 |
| `WAYBILL_UPLOAD` | OMS → 외부몰 | 출고확정 수신 | API | 즉시 | 상품주문번호, 택배사, 송장 | `WAYBILL_UPLOAD:{external_line_no}` | 발송 기한 2시간 전 알림 |
| `TRACKING_EVENT` | 택배사 → TMS → OMS | 집화·배송 이벤트 | 웹훅 + 폴링 | 수시, 30분 | waybill_no, raw_code, event_at | `{courier}:{waybill_no}:{raw_code}:{event_at}` | 순서값 비교, 미매핑은 `UNMAPPED` |
| `RETURN_PICKUP` | TMS → 택배사 | 반품 접수 | 동기 API | 즉시 | 반품번호, 회수지 | `RETURN_PICKUP:{return_no}:{pickup_seq}` | 차수 증가 재접수 |
| `RETURN_INSPECTION` | WMS → OMS, ERP | 반품 검수·입고확정 | 이벤트 + IF | 즉시 | return_line_id, grade, qty | `RETURN_INSPECTION:{return_no}:{line}` | 환불 보류, 재처리 |
| `STOCK_ADJUST` | WMS → ERP | 조정·실사 확정 | IF | 즉시 | adjustment_no, reason_code, qty | `STOCK_ADJUST:{adjustment_no}` | 매핑 누락 시 `FAILED` |
| `STOCK_SYNC` | OMS → 외부몰 | 가용재고 변동 | API | 변동 시 | 상품, 전송 수량 | `{channel_id}:{product_id}` 최신값 | 마지막 값만, 정기 전체 전송 |
| `SALES_CONFIRM` | OMS → ERP | 출고확정(정책상 배송완료) | IF | 일 배치 | order_line_id, 금액, 할인 | `SALES_CONFIRM:{order_line_id}:{seq}` | 마감 후 도착분은 당월 귀속 |
| `PURCHASE_CONFIRM` | OMS → ERP | 구매확정·자동확정 수집 | IF | 일 배치 | order_line_id, 확정일 | `PURCHASE_CONFIRM:{order_line_id}` | 정산 대사용, 매출 인식과 무관 |
| `POS_SALE` | POS → ERP | 판매·취소·반품 | 전문 | 즉시 | 매장, POS, 영업일, 영수증 | `POS_SALE:{store}:{pos}:{date}:{receipt}` | 로컬 큐 후 재전송 |
| `POS_DAILY_CLOSE` | POS → ERP | 매장 일마감 | 전문 | 일 1회 | 건수, 결제수단별 합계 | `POS_CLOSE:{store}:{date}` | 불일치 시 마감 보류 |
| `PG_SETTLEMENT` | PG → ERP | 정산 파일 생성 | 파일 | D+1 | tid, 수수료, 지급일 | 파일명 + 해시 | 재수신은 `SKIPPED_DUPLICATE`, [결제 대사](../settlement-closing/payment-reconciliation.md) |
| `MALL_SETTLEMENT` | 외부몰 → ERP | 정산 회차 확정 | API·파일 | 회차별 | 상품주문번호, 수수료 | `{channel_id}:{settle_no}` | 미매칭 라인 보류 |

## 주문 1건의 메시지 타임라인

자사몰 카드 결제 주문 1건입니다. 외부몰이면 결제 대신 `ORDER_COLLECT`·`ORDER_ACK`, 정산은 `MALL_SETTLEMENT`입니다. 재고 수량 변화는 [풀필먼트 전체 흐름](./fulfillment-flow.md)을 참고합니다.

```mermaid
sequenceDiagram
  participant P as PG사
  participant O as OMS
  participant W as WMS
  participant T as TMS
  participant C as 택배사
  participant E as ERP
  O->>P: PAYMENT_APPROVE
  O->>W: OUTBOUND_REQUEST
  W-->>O: OUTBOUND_ACCEPTED
  W->>T: SHIPMENT_INFO 박스 정보
  T->>C: WAYBILL_ISSUE
  T-->>W: 송장 번호
  W->>O: OUTBOUND_CONFIRM
  W->>E: OUTBOUND_CONFIRM 수량 실적
  C->>T: TRACKING_EVENT 집화
  T->>O: TRACKING_EVENT 집화
  O->>E: SALES_CONFIRM 출고확정분
  C->>T: TRACKING_EVENT 배송완료
  T->>O: TRACKING_EVENT 배송완료
  P->>E: PG_SETTLEMENT
  O->>E: PURCHASE_CONFIRM 정산 대사용
```

| 시각 | 메시지 | 결과 |
| --- | --- | --- |
| T+0분 | `PAYMENT_APPROVE` | 결제 `APPROVED`, 주문 `PAID` → `RESERVED` |
| T+1분 | `OUTBOUND_REQUEST`, `OUTBOUND_ACCEPTED` | 주문 `OUTBOUND_REQUESTED` |
| T+100분 | `SHIPMENT_INFO`, `WAYBILL_ISSUE` | TMS가 송장 발급, 배송 `WAYBILL_CREATED` |
| T+105분 | `OUTBOUND_CONFIRM` ×2 | 주문 `OUTBOUND_COMPLETED`, ERP 매출 인식 대상 |
| T+5시간 | `TRACKING_EVENT`(집화) | 주문 `SHIPPING` |
| T+1일 새벽 | `SALES_CONFIRM` | 전일 출고확정분(`sales_confirmation_lines`) 일 배치 전송, ERP `confirmation_candidates` 적재 |
| T+1일 | `TRACKING_EVENT`(배송완료), `PG_SETTLEMENT` | 주문 `DELIVERED`, 승인 건 대사 |
| T+8일 | `PURCHASE_CONFIRM` | 구매확정, 정산 대사·정산 확정용 |

매출 인식 기준이 출고확정이면 `SALES_CONFIRM`은 출고확정 다음 일 배치에, 회사 정책상 배송완료 기준이면 배송완료 다음 일 배치에 나갑니다. 구매확정은 매출 인식 시점이 아니라 외부몰 정산 대사와 정산 확정에 쓰는 별도 메시지(`PURCHASE_CONFIRM`)로 분리합니다. 기준 선택은 [판매 확정](../order-sales/sales-confirmation.md)을 참고합니다.

## 순서 의존성

같은 문서의 메시지는 `seq_group`으로 순서를 보장하지만 시스템이 다르면 역전이 생깁니다.

| 선행 | 후행 | 후행이 먼저 오면 |
| --- | --- | --- |
| `ITEM_MASTER` | `OUTBOUND_REQUEST`, `INBOUND_PLAN` | `RETRY_WAITING` 후 재시도 |
| `OUTBOUND_REQUEST` | `OUTBOUND_CANCEL` | 원 요청 대기. 원 요청 도착 즉시 취소 |
| `OUTBOUND_CANCEL` | `OUTBOUND_CONFIRM` | WMS 조건부 갱신으로 결정, 확정이 이기면 취소 거부 후 반품 전환 |
| `CANCEL_RESULT` | `PAYMENT_CANCEL`, `CLAIM_RESULT` | 결과 전 결제 취소·클레임 승인 금지 |
| `OUTBOUND_CONFIRM` | `TRACKING_EVENT` | 이력 저장, 누락 알림 |
| PG 승인 웹훅 | PG 취소 웹훅 | 허용 전이만 반영 |
| 이전 `STOCK_SYNC` | 최신 `STOCK_SYNC` | `occurred_at`이 늦은 값만 반영 |

## 메시지 공통 헤더

모든 메시지는 같은 헤더를 갖고, 헤더는 `interface_messages` 컬럼과 1:1로 대응합니다.

```json
{
  "messageId": "01JD8Z6Q4M3T7K9A2B5C",
  "messageType": "OUTBOUND_CONFIRM",
  "version": "1.2",
  "sourceSystem": "WMS",
  "idempotencyKey": "OUTBOUND_CONFIRM:OUT-1001",
  "occurredAt": "2026-11-27T11:05:00+09:00",
  "correlationId": "SO-20261127-0311"
}
```

| 필드 | 규칙 |
| --- | --- |
| `messageId` | 전송 시도마다 새로 발급, 로그 추적용 |
| `idempotencyKey` | 업무 사건마다 고정. 재전송해도 같은 값([멱등성](../integration/idempotency.md)) |
| `occurredAt` | 업무 발생 시각, 귀속일·순서 판단 기준 |
| `sourceSystem` | 송신 시스템 코드, 3PL이면 화주 코드 포함 |
| `version` | 수신 측 파서 선택 기준 |

## 명세 관리

| 변경 | 버전 | 호환 규칙 |
| --- | --- | --- |
| 선택 필드 추가 | 마이너(1.2 → 1.3) | 수신 측은 모르는 필드를 무시 |
| enum 값 추가 | 마이너 | 모르는 값은 `UNMAPPED`로 저장 |
| 필드 삭제·의미 변경·필수화 | 메이저(1.x → 2.0) | 구·신 버전 병행 수신 기간 운영 |

- 명세는 메시지별 JSON Schema로 저장소에서 관리하고 이 표는 스키마에서 생성합니다.
- 메이저 변경은 2주 전에 상대 시스템에 공지하고 스테이징에서 양쪽 버전을 검증한 뒤 전환합니다.

## 개발 체크리스트

- [ ] `messageId`와 `idempotencyKey`를 구분해 쓰는가
- [ ] 같은 업무 사건의 재전송이 항상 같은 멱등키를 갖는가
- [ ] 순서 의존 메시지의 역전 처리 규칙이 코드에 반영되어 있는가
- [ ] 수신 측이 모르는 필드와 enum 값을 안전하게 처리하는가
- [ ] 메이저 변경 시 병행 기간이 있는가

## 관련 문서

- [연동 개요](../integration/overview.md)
- [인터페이스 테이블](../integration/interface-table.md)
- [ERP-WMS 연동](../integration/erp-wms.md)
- [OMS-WMS 연동](../integration/oms-wms.md)
- [택배사 연동](../integration/courier.md)
- [외부몰 연동](../integration/external-mall.md)
- [PG 연동](../integration/payment-gateway.md)
- [POS-ERP 연동](../integration/pos-erp.md)
- [EDI](../integration/edi.md)
- [풀필먼트 전체 흐름](./fulfillment-flow.md)
