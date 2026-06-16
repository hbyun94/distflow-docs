---
title: OMS 개요
description: 주문을 수집하고 출고와 판매 확정으로 연결하는 OMS의 역할
sidebar_label: OMS
---

# OMS 개요

## 개념

OMS는 Order Management System의 약자로 주문 수집, 주문 상태 관리, 재고 예약, 취소, 출고 요청을 담당합니다.

## 왜 필요한가

외부몰, 자사몰, POS, 전화 주문처럼 주문 유입 경로가 다양하면 WMS가 직접 모든 주문을 처리하기 어렵습니다. OMS는 주문을 표준화해 WMS와 ERP로 전달합니다.

## 실무 흐름

주문 수신, 상품/거래처 매핑, 결제 확인, 재고 예약, 출고 요청, 판매 확정 후보 생성 순서로 진행됩니다.

## 개발자가 주의할 점

OMS 주문 상태와 WMS 출고 상태를 분리해야 합니다. 주문은 취소 요청 상태인데 WMS는 이미 피킹 중일 수 있습니다.

## 예시

외부몰 주문이 중복 수신되면 OMS는 외부 주문번호와 몰 id를 unique key로 중복 생성을 막습니다.

## 관련 문서

- [주문 프로세스](./order-process.md)
- [OMS-WMS 연동](../integration/oms-wms.md)
- [멱등성](../integration/idempotency.md)
