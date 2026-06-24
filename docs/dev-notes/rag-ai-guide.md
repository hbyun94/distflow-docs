---
title: RAG 기반 AI Guide 설계
description: DistFlow 문서 검색과 Cloudflare Pages Functions, Gemini API를 연결하는 AI Guide 설계
sidebar_label: RAG 기반 AI Guide
---

# RAG 기반 AI Guide 설계

## 현재 범위

현재 버전은 embedding이나 vector DB 없이 정적 JSON 인덱스와 키워드 점수 검색을 사용한다. 빌드 전에 `docs`의 MD/MDX 파일을 읽어 `static/search-index.json`을 생성하고, 브라우저에서 제목·카테고리·본문의 키워드 일치도를 계산해 관련 문서 Top 3를 선별한다. 선별된 문서 내용은 Cloudflare Pages Function을 거쳐 Gemini API에 전달한다.

## 요청 흐름

```mermaid
flowchart TD
    A[사용자 질문 입력] --> B[문서 검색 인덱스 조회]
    B --> C[관련 문서 Top-K 선별]
    C --> D[Cloudflare Pages Function 호출]
    D --> E[비밀번호 및 요청 검증]
    E --> F[Gemini API 답변 생성]
    F --> G[답변 + 관련 문서 링크 출력]
```

## 보안과 운영

- Cloudflare Pages Functions가 서버 측에서 환경변수를 읽으므로 API Key나 비밀번호를 프론트 번들에 포함하지 않는다.
- `RAG_PASSWORD`가 설정된 환경에서는 요청 비밀번호가 일치해야 한다.
- Gemini API Key는 Pages Functions의 `GEMINI_API_KEY` 환경변수에서만 읽는다.
- Gemini에는 관련 문서 최대 3개, 문서당 최대 2,500자만 전달한다.
- 공개 사이트에서는 비용과 남용 방지를 위해 비밀번호 외에도 호출 횟수 제한, 요청 크기 제한, 로그와 모니터링을 고려한다.
- 같은 도메인의 `/api/ask`를 호출하며 광범위한 CORS 허용 헤더를 추가하지 않는다.

## Gemini provider

`functions/providers/geminiProvider.ts`가 `gemini-2.5-flash`의 `generateContent` REST API를 호출한다. 응답 성공 시 `/api/ask`는 `provider: "gemini"`와 답변, 참고 문서 목록을 반환한다.

`GEMINI_API_KEY`가 설정되지 않은 환경에서는 개발 편의를 위해 `mockProvider`로 대체하며, 응답에 mock 사용 사실을 표시한다. Gemini API 호출 자체가 실패하면 내부 원인은 서버 로그에만 남기고 사용자에게는 일반적인 재시도 메시지를 반환한다.

## 로컬 환경변수

프로젝트 루트에 Git으로 추적되지 않는 `.dev.vars` 파일을 만들고 다음 값을 설정한다.

```text
RAG_PASSWORD=테스트비밀번호
GEMINI_API_KEY=Gemini API Key
```

`.dev.vars`와 `.dev.vars.*`는 `.gitignore`에 포함되어 있다.

## 향후 확장

검색 단계를 embedding + vector DB 기반으로 교체할 수 있다. provider는 공통 `AnswerProvider` 인터페이스를 사용하므로 향후 OpenAI 등 다른 구현으로 교체할 수 있다.

문서가 많아지면 빌드 시 chunk 단위로 본문을 나누고 문서 ID, 원본 경로, heading, category, embedding vector, 문서 버전을 함께 저장하는 방식을 권장한다.

## 로컬 실행

```bash
npm run generate:search-index
npm run build
npx wrangler pages dev build
```

Docusaurus 개발 서버만 실행하면 정적 문서 검색을 확인할 수 있다. `/api/ask`까지 포함한 로컬 테스트는 Cloudflare Wrangler의 Pages 개발 서버로 빌드 결과와 `functions` 디렉터리를 함께 실행한다.
