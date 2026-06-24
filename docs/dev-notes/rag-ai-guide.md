---
title: RAG 기반 AI Guide 설계
description: DistFlow 문서 검색과 Cloudflare Pages Functions를 연결하는 AI Guide 1차 설계
sidebar_label: RAG 기반 AI Guide
---

# RAG 기반 AI Guide 설계

## 현재 범위

1차 버전은 embedding이나 vector DB 없이 정적 JSON 인덱스와 키워드 점수 검색을 사용한다. 빌드 전에 `docs`의 MD/MDX 파일을 읽어 `static/search-index.json`을 생성하고, 브라우저에서 제목·카테고리·본문의 키워드 일치도를 계산해 관련 문서 Top 3를 선별한다.

## 요청 흐름

```mermaid
flowchart TD
    A[사용자 질문 입력] --> B[문서 검색 인덱스 조회]
    B --> C[관련 문서 Top-K 선별]
    C --> D[Cloudflare Pages Function 호출]
    D --> E[비밀번호 및 요청 검증]
    E --> F[Mock LLM 응답 생성]
    F --> G[답변 + 관련 문서 링크 출력]
```

## 보안과 운영

- Cloudflare Pages Functions가 서버 측에서 환경변수를 읽으므로 API Key나 비밀번호를 프론트 번들에 포함하지 않는다.
- `RAG_PASSWORD`가 설정된 환경에서는 요청 비밀번호가 일치해야 한다.
- 공개 사이트에서는 비용과 남용 방지를 위해 비밀번호 외에도 호출 횟수 제한, 요청 크기 제한, 로그와 모니터링을 고려한다.
- 같은 도메인의 `/api/ask`를 호출하며 광범위한 CORS 허용 헤더를 추가하지 않는다.

## 향후 확장

검색 단계를 embedding + vector DB 기반으로 교체하고, Pages Function의 provider를 Gemini 또는 OpenAI 구현으로 교체할 수 있다. 현재 `functions/providers/mockProvider.ts`가 답변 생성 경계를 담당하므로 동일한 인터페이스를 구현하는 `geminiProvider` 또는 `openAIProvider`를 추가하면 된다.

문서가 많아지면 빌드 시 chunk 단위로 본문을 나누고 문서 ID, 원본 경로, heading, category, embedding vector, 문서 버전을 함께 저장하는 방식을 권장한다.

## 로컬 실행

```bash
npm run generate:search-index
npm run start
```

Docusaurus 개발 서버만 실행하면 정적 문서 검색을 확인할 수 있다. `/api/ask`까지 로컬에서 확인하려면 Cloudflare Pages Functions를 지원하는 로컬 런타임으로 빌드 결과와 `functions` 디렉터리를 함께 실행해야 한다.
