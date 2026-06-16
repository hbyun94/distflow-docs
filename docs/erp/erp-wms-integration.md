---
title: ERP-WMS 연동
description: ERP와 WMS 사이 기준정보, 입출고, 재고 실적을 연결하는 방식
sidebar_label: ERP-WMS 연동
---

# ERP-WMS 연동

ERP-WMS 연동은 ERP의 기준정보와 업무 지시를 WMS로 전달하고, WMS의 현장 실행 결과를 ERP로 되돌려 보내는 흐름입니다.

## 연동 대상

| 방향 | 데이터 |
| --- | --- |
| ERP -> WMS | 상품, 거래처, 창고, 발주, 출고 요청 |
| WMS -> ERP | 입고 실적, 출고 실적, 재고 조정, 실사 결과 |

## 업무 흐름

```mermaid
sequenceDiagram
  participant ERP
  participant IF as 인터페이스
  participant WMS

  ERP->>IF: 기준정보/출고요청 생성
  IF->>WMS: WMS 수신
  WMS->>WMS: 피킹/검수/입출고 처리
  WMS->>IF: 입출고 실적 전송
  IF->>ERP: 매입/매출/재고 반영
```

## 설계 시 주의사항

- ERP와 WMS의 상품코드가 다를 수 있으므로 코드 매핑을 관리합니다.
- WMS 작업 성공과 ERP 전송 성공을 분리합니다.
- 중복 실적 전송을 막기 위해 문서번호와 라인번호를 unique key로 관리합니다.
- 실패한 연동은 재처리할 수 있게 메시지 상태와 에러를 남깁니다.

## 관련 문서 링크

- [ERP 개요](./overview.md)
- [ERP 기준정보](./master-data.md)
- [출고 프로세스](../wms/outbound.md)
- [인터페이스 테이블](../integration/interface-table.md)
