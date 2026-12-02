---
title: EDI
description: 기업 간 주문, 출고, 정산 데이터를 표준 메시지로 주고받는 EDI
sidebar_label: EDI
---

# EDI

EDI(Electronic Data Interchange)는 기업 간 데이터를 표준 형식으로 주고받는 방식입니다. 발주, 발주응답, 출하 통지(ASN), 상업 청구서 같은 거래 문서를 사람이 다시 입력하지 않고 시스템끼리 교환합니다. 대형 유통사나 제조사와는 API 대신 정해진 파일 또는 메시지 형식으로 데이터를 주고받는 경우가 여전히 많습니다.

| 구분 | EDI | API 연동 | 엑셀·이메일 |
| --- | --- | --- | --- |
| 형식 | 표준 메시지(EDIFACT 등) 또는 합의한 고정길이·CSV | 상대별 JSON 스펙 | 자유 형식 |
| 전달 | VAN, AS2, SFTP | HTTPS | 메일 첨부 |
| 단위 | 파일 1개에 문서 여러 건 | 요청 1건 | 파일 1개 |
| 수신 확인 | 기술 확인 메시지 + 업무 응답 문서 | HTTP 응답 | 없음 |
| 상대 추가 비용 | 표준이면 매핑만 추가 | 상대마다 개발 | 사람 입력 |

## 문서 유형

| 문서 | EDIFACT 메시지 | 방향(구매자 기준) | 내부 문서 |
| --- | --- | --- | --- |
| 발주 | `ORDERS` | 송신 | `purchase_orders` |
| 발주응답 | `ORDRSP` | 수신 | 발주 라인 확정 수량·납기 |
| 발주 변경 | `ORDCHG` | 송신 | 발주 수정 이력 |
| 출하 통지(ASN) | `DESADV` | 수신 | 입고 예정 |
| 입고 통지 | `RECADV` | 송신 | 입고확정 결과 |
| 상업 청구서 | `INVOIC` | 수신 | 매입 정산 대상(3-way 매칭) |
| 기술 수신 확인 | `CONTRL` | 양방향 | 파일·메시지 수신 상태 |

판매자 입장이라면 방향이 반대입니다. 거래처의 `ORDERS`를 받아 판매 주문으로 만들고, `DESADV`와 `INVOIC`를 보냅니다. 같은 모듈이 양방향을 모두 지원하도록 메시지 유형과 방향을 분리해 설계합니다.

## 업무 흐름

```mermaid
sequenceDiagram
  participant E as ERP
  participant G as EDI 게이트웨이
  participant V as VAN
  participant S as 공급사
  E->>G: 발주 확정(po_id 50012)
  G->>V: ORDERS 파일 전송
  V->>S: 전달
  V-->>G: 전송 완료 확인
  S-->>V: CONTRL(수신 확인)
  S->>V: ORDRSP(120개 중 100개 확정)
  V->>G: 수신
  G->>E: 발주 라인 확정 수량 반영
  S->>V: DESADV(출하 100개)
  G->>E: 입고 예정 생성, WMS 전달
  S->>V: INVOIC
  G->>E: 매입 정산 대상 생성
```

1. **발주(ORDERS)**: ERP 발주 확정 시 EDI 송신 메시지를 아웃박스로 적재합니다. 거래처가 EDI 대상인지, 어떤 버전 메시지를 쓰는지는 거래처 기준정보로 관리합니다.
2. **발주응답(ORDRSP)**: 공급사가 수량·납기를 확정하거나 거절합니다. 120개 발주에 100개만 확정되면 발주 라인의 확정 수량을 100으로 두고, 잔량 20의 취소 여부는 구매 담당자가 정합니다.
3. **ASN(DESADV)**: 출하 정보와 팔레트·박스 단위 라벨(SSCC)을 미리 받아 입고 예정으로 만듭니다. 입고 시 박스 라벨만 스캔해 내용물을 일괄 검수할 수 있습니다([입고 프로세스](../wms/inbound.md)).
4. **청구서(INVOIC)**: `INVOIC`는 상업 청구서입니다. 공급사 청구 금액을 받아 입고 실적과 3-way 매칭(발주·입고·청구)합니다. `INVOIC`는 세금계산서가 아니며, 한국 전자세금계산서는 국세청 표준 형식으로 EDI와 별도로 발급·전송됩니다. 발행·수정 규칙은 [세금계산서](../settlement-closing/tax-invoice.md)를 따르고, 매입 확정 시 청구서와 세금계산서 금액을 각각 대사합니다.

## 수량 흐름 예시

```text
ORDERS   발주     120 EA  (PO 50012, 라인 1, 단가 3,000)
ORDRSP   확정     100 EA  → 발주 라인 confirmed_qty 100, 잔량 20 취소
DESADV   출하     100 EA  → 입고 예정 100
입고확정 실입고    98 EA  (2 EA 파손 미입고)
RECADV   입고통지  98 EA
INVOIC   청구     100 EA × 3,000 = 300,000 (공급가액)
매칭 결과 차이     2 EA, 6,000 → 매입 정산 보류, 공급사에 수정 청구 요청
```

ASN 수량을 입고 수량으로 그대로 쓰면 안 됩니다. ASN은 "보냈다는 통지"이고 입고 수량은 WMS 검수 결과입니다. 매입 금액은 입고 수량 기준으로 확정하고 청구서와의 차이는 [매입 정산](../settlement-closing/purchase-settlement.md)에서 처리합니다.

## VAN과 전송 방식

VAN(부가가치통신망)은 기업 간 EDI 문서를 중계하는 사업자입니다. 각 거래처와 일대일로 연결하지 않고 VAN 우편함에 넣고 가져오는 구조입니다.

| 방식 | 특징 | 주의점 |
| --- | --- | --- |
| VAN 우편함 | 거래처 연결 관리를 VAN이 대행 | 건당·용량 과금, 우편함 조회 주기만큼 지연 |
| AS2 | HTTPS 기반 직접 전송, 서명·암호화·수신 확인(MDN) 내장 | 인증서 만료 관리 |
| SFTP | 합의한 디렉터리에 파일 업로드·다운로드 | 수신 확인을 별도 파일로 합의해야 함 |

- 조회 배치는 우편함을 5~15분 주기로 확인하고, 가져온 파일은 VAN에 "수신 완료" 처리해 다음 조회에서 다시 내려오지 않게 합니다.
- 수신 완료 처리 전에 내부 저장을 먼저 커밋합니다. 순서가 반대면 저장 실패 시 파일이 사라집니다.

## 파일 포맷

EDIFACT는 세그먼트(`'` 종료)와 데이터 요소(`+`, `:` 구분)로 구성됩니다.

```text
UNB+UNOC:3+8800000000015:14+8800000000022:14+261126:0930+00000123'
UNH+1+ORDERS:D:96A:UN'
BGM+220+PO50012+9'
DTM+137:20261126:102'
DTM+2:20261128:102'
NAD+BY+8800000000015::9'
NAD+SU+8800000000022::9'
LIN+1++8801234567893:EN'
QTY+21:120'
UNS+S'
UNT+10+1'
UNZ+1+00000123'
```

- `UNB`/`UNZ`는 교환(파일) 단위, `UNH`/`UNT`는 메시지(문서) 단위입니다. `UNT`의 세그먼트 수(10)와 `UNZ`의 메시지 수(1)로 파일이 잘리지 않았는지 검증합니다.
- `00000123`은 교환 통제번호입니다. 송신자별로 증가해야 하며 중복 파일 판단 키가 됩니다.
- 거래처는 GLN(13자리 거래처 식별 코드), 상품은 바코드(GTIN)로 식별합니다. 내부 거래처 코드와 `product_id`로의 변환은 [외부 코드 매핑](../master-data/external-code-mapping.md)에서 합니다.

국내 거래처와는 EDIFACT 대신 고정길이 텍스트나 CSV를 합의해 쓰는 경우도 많습니다. 이때는 레코드 구분(헤더 `H`, 상세 `D`, 트레일러 `T`)과 트레일러의 건수·합계 금액으로 같은 검증을 합니다. 문자셋(EUC-KR, UTF-8)과 고정길이의 한글 바이트 수 계산은 처음부터 합의해 둡니다.

## 수신 확인

| 단계 | 확인 수단 | 의미 |
| --- | --- | --- |
| 전송 | VAN 전송 결과, AS2 MDN | 상대 우편함·서버에 도착 |
| 기술 확인 | `CONTRL` | 구문 검증 통과 또는 오류 세그먼트 |
| 업무 응답 | `ORDRSP` 등 | 업무적으로 수락·거절 |

세 단계를 구분해야 "보냈는데 상대가 못 읽은 것"과 "읽었는데 거절한 것"을 나눌 수 있습니다. 발주 송신 후 정해진 시간(예: 4시간) 안에 `CONTRL`이 없으면 알림을 보냅니다.

## DB 설계

```sql
CREATE TABLE edi_files (
  id                BIGINT PRIMARY KEY,
  direction         VARCHAR(10)  NOT NULL,   -- IN, OUT
  partner_id        BIGINT       NOT NULL,
  interchange_no    VARCHAR(20)  NOT NULL,   -- UNB 교환 통제번호
  file_name         VARCHAR(200) NOT NULL,
  file_hash         CHAR(64)     NOT NULL,   -- 동일 파일 재수신 검출
  raw_content       TEXT         NOT NULL,   -- 원문 보관(대용량 파일은 오브젝트 스토리지 경로로 대체)
  message_count     INT          NOT NULL,
  status            VARCHAR(20)  NOT NULL,   -- RECEIVED, PARSED, PARTIAL, FAILED, ACKED
  received_at       TIMESTAMP    NOT NULL,
  UNIQUE (direction, partner_id, interchange_no),
  UNIQUE (file_hash)
);

CREATE TABLE edi_documents (
  id                BIGINT PRIMARY KEY,
  edi_file_id       BIGINT       NOT NULL,
  partner_id        BIGINT       NOT NULL,   -- 송신 또는 수신 거래처(edi_files.partner_id 복사)
  direction         VARCHAR(10)  NOT NULL,   -- IN, OUT
  message_type      VARCHAR(10)  NOT NULL,   -- ORDERS, ORDRSP, DESADV, INVOIC
  document_no       VARCHAR(50)  NOT NULL,   -- BGM 문서번호
  document_date     DATE         NOT NULL,   -- DTM+137 문서 일자
  ref_po_id         BIGINT       NULL,       -- 연결된 발주
  status            VARCHAR(30)  NOT NULL,   -- READY, PROCESSING, SUCCESS, FAILED, RETRY_WAITING
  error_message     VARCHAR(1000) NULL,
  UNIQUE (partner_id, message_type, document_no, document_date)   -- 같은 문서가 다른 파일로 재전송돼도 1건
);
CREATE INDEX idx_edi_doc_file ON edi_documents (edi_file_id);
```

파일 하나에 문서 여러 건이 들어 있으므로 상태는 파일과 문서 두 단계로 둡니다. 50건 중 1건의 상품 매핑이 없다고 파일 전체를 거부하면 나머지 49건의 입고가 막힙니다. 문서 단위로 `FAILED`를 남기고 파일은 `PARTIAL`로 둡니다. 문서 처리는 [인터페이스 테이블](./interface-table.md)과 같은 상태값과 [재처리](./retry.md) 규칙을 따릅니다.

## 예외·장애 케이스

| 상황 | 원인 | 처리 방법 |
| --- | --- | --- |
| 같은 파일 재수신 | VAN 수신 완료 처리 실패 | 교환 통제번호·파일 해시로 무시 |
| 파일 잘림 | 전송 중단 | `UNT`·`UNZ` 건수 불일치로 거부, 재전송 요청 |
| GLN·바코드 매핑 없음 | 신규 거래처·상품 | 문서 단위 `FAILED`, 매핑 등록 후 재처리 |
| ASN 없이 입고 | 공급사 미전송 | 발주 기준 일반 입고로 처리 |
| ASN 수량과 실입고 차이 | 파손, 오출하 | 입고 수량 기준 확정, 차이 통보 |
| 같은 발주번호 재사용 | 거래처 채번 규칙 | 거래처 + 문서번호 + 발주일로 식별 |

## 개발 체크리스트

- [ ] 수신 원문을 파싱 전에 저장하고, 내부 저장 후에 VAN 수신 완료 처리하는가
- [ ] 교환 통제번호와 파일 해시로 중복 파일을 막는가
- [ ] 세그먼트·메시지 건수로 파일 무결성을 검증하는가
- [ ] 파일과 문서 상태를 분리해 부분 처리가 가능한가
- [ ] 기술 확인과 업무 응답을 구분해 추적하는가
- [ ] 입고·매입 금액을 ASN이 아니라 실입고 기준으로 확정하는가

## 관련 문서

- [인터페이스 테이블](./interface-table.md)
- [외부 코드 매핑](../master-data/external-code-mapping.md)
- [발주서](../ordering/purchase-order.md)
- [발주에서 입고까지](../ordering/ordering-to-inbound.md)
- [세금계산서](../settlement-closing/tax-invoice.md)
- [매입 정산](../settlement-closing/purchase-settlement.md)
