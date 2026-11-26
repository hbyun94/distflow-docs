---
title: RAG 기반 AI Guide 설계
description: DistFlow 문서 검색과 Cloudflare Pages Functions, Gemini API를 연결하는 AI Guide 설계
sidebar_label: RAG 기반 AI Guide
---

# RAG 기반 AI Guide 설계

## 단계별 구성

1. 1차 버전은 `search-index.json`과 브라우저 키워드 점수 검색으로 관련 문서를 미리 보여준다.
2. 2차 버전은 Cloudflare Pages Function에서 Gemini 답변을 생성한다.
3. 3차 버전은 문서 chunk embedding을 `vector-index.json`에 미리 저장하고, `/api/ask`에서 질문 embedding과 cosine similarity를 계산해 답변 근거 Top 3를 선택했다.
4. 현재 4차 버전은 임베딩 순위와 키워드 순위를 RRF로 합치는 **하이브리드 검색**을 쓰고, 임베딩 최고 유사도로 문서와 무관한 질문을 걸러낸다. 평가셋으로 개선 전후를 측정해 기본값을 정했다. ([검색 품질 평가](#검색-품질-평가))

화면의 **관련 문서 찾기**는 빠른 키워드 미리보기이고, **AI 답변 생성**은 서버의 하이브리드 검색 결과를 사용한다.

## 요청 흐름

```mermaid
flowchart TD
    A[사용자 질문] --> B["/api/ask"]
    B --> C[RAG_PASSWORD 검증]
    C --> D[질문 Embedding 생성]
    D --> E[vector-index.json 로드]
    E --> F[Cosine Similarity 계산]
    E --> F2["키워드 점수 계산(IDF 가중)"]
    F --> T{"최고 유사도 0.64 이상?"}
    T -- 아니오 --> X["관련 문서 없음 안내(Gemini 호출 안 함)"]
    T -- 예 --> G["RRF로 순위 합치기, 문서당 최대 2청크, Top-3"]
    F2 --> G
    G --> H[Gemini 답변 생성]
    H --> I[답변 + 참고 문서 반환]
```

## 보안과 운영

- Cloudflare Pages Functions가 서버 측에서 환경변수를 읽으므로 API Key나 비밀번호를 프론트 번들에 포함하지 않는다.
- `RAG_PASSWORD`가 설정된 환경에서는 요청 비밀번호가 일치해야 한다.
- Gemini API Key는 Pages Functions의 `GEMINI_API_KEY` 환경변수에서만 읽는다.
- 질문 embedding은 `gemini-embedding-001`의 `QUESTION_ANSWERING`, 문서 chunk는 `RETRIEVAL_DOCUMENT` task type으로 생성한다.
- 임베딩은 768차원으로 축소하고 정규화해 정적 JSON 크기와 검색 계산량을 줄인다.
- 임베딩 최고 유사도가 `0.64` 미만이면 문서와 무관한 질문으로 보고 Gemini를 호출하지 않는다. (이전 `0.35`는 무관한 질문을 하나도 거르지 못했다)
- 답변 근거는 하이브리드 검색으로 고른 chunk 최대 3개(문서당 최대 2개), chunk당 최대 2,500자만 전달한다.
- 공개 사이트에서는 비용과 남용 방지를 위해 비밀번호 외에도 호출 횟수 제한, 요청 크기 제한, 로그와 모니터링을 고려한다.
- 같은 도메인의 `/api/ask`를 호출하며 광범위한 CORS 허용 헤더를 추가하지 않는다.

## Vector DB를 사용하지 않은 이유

현재 문서 규모(수백 chunk 이하)에서는 별도 Vector DB의 운영 비용과 배포 복잡도를 늘릴 이유가 없다. 정적 JSON 전체 순회는 구조가 단순하고, 근사 검색(ANN)이 아닌 전수 비교라서 검색 결과도 정확하다. 문서와 chunk 수가 크게 증가하면 검색 시간, Function 메모리, 정적 파일 크기를 다시 평가해야 한다.

## vector index 생성

문서를 변경한 뒤 다음 명령을 수동 실행한다.

```bash
npm run generate:vector-index
```

스크립트는 `.env` 또는 `.dev.vars`의 `GEMINI_API_KEY`를 읽고 `docs`의 MD/MDX 문서를 heading과 1,500~2,500자 내외 기준으로 나눈다. 생성 결과는 `static/vector-index.json`이며 배포 후 `/vector-index.json`으로 제공된다.

Embedding 요청은 기본 5초 간격으로 순차 실행한다. 간격은 밀리초 단위 환경변수로 조절할 수 있다.

```text
VECTOR_EMBEDDING_DELAY_MS=5000
```

429 quota 응답은 5초, 15초, 30초, 60초 exponential backoff로 재시도한다. 성공한 chunk는 매번 `static/vector-index.partial.json`에 저장하므로 중단 후 같은 명령을 실행하면 이어서 진행한다. 기존 `vector-index.json` 또는 partial 파일에서 `id`와 content hash가 같은 embedding은 재사용한다. partial 파일은 Git에서 제외되고 전체 완료 시 자동 삭제된다.

Embedding API 비용과 쿼터를 불필요하게 사용하지 않도록 `prebuild`에는 연결하지 않았다. 문서가 변경됐을 때만 수동으로 재생성하고 변경된 JSON을 함께 커밋한다.

## Gemini provider

`functions/providers/geminiProvider.ts`가 `gemini-2.5-flash`의 `generateContent` REST API를 호출한다. 응답 성공 시 `/api/ask`는 `provider: "gemini"`와 답변, 참고 문서 목록을 반환한다.

`GEMINI_API_KEY`가 설정되지 않은 환경에서는 개발 편의를 위해 프론트 키워드 검색 문서를 사용하는 `mockProvider`로 대체하며, 응답에 mock 사용 사실을 표시한다. Gemini API 호출 자체가 실패하면 내부 원인은 서버 로그에만 남기고 사용자에게는 일반적인 재시도 메시지를 반환한다.

`vector-index.json`이 아직 배포되지 않았거나 embedding 검색 단계에 일시적인 문제가 있으면 기존 프론트 키워드 Top 3를 Gemini 답변 근거로 사용하는 `keyword-client-fallback`으로 기존 기능을 유지한다. 검색이 정상 동작하면 응답의 `retrieval.type`은 `hybrid-static-index`다.

## 로컬 환경변수

프로젝트 루트에 Git으로 추적되지 않는 `.dev.vars` 파일을 만들고 다음 값을 설정한다.

```text
RAG_PASSWORD=테스트비밀번호
GEMINI_API_KEY=Gemini API Key
```

`.dev.vars`와 `.dev.vars.*`는 `.gitignore`에 포함되어 있다.

## 검색 품질 평가

검색이 잘 되는지 감이 아니라 숫자로 확인하기 위해 평가셋을 둔다. `eval/rag-eval-set.json`에 질문과 정답 문서를 짝지어 두고, `npm run eval:retrieval`로 채점한다. 스크립트는 `/api/ask`와 같은 검색 함수(`hybridSearch`)와 화면의 키워드 검색(`searchDocuments`), 비교 기준선인 이전 임베딩 검색(`findTopKChunks`, 임계값 0.35)을 그대로 import해서 실제 동작과 같은 결과를 잰다. 질문 임베딩은 `eval/.cache`에 저장해 같은 질문은 API를 다시 부르지 않는다.

| 질문 유형 | 개수 | 예시 | 정답 기준 |
| --- | ---: | --- | --- |
| semantic | 24 | "주문 가능한 재고 수량은 어떻게 계산해?" | 정답 문서가 Top-3 안에 있음 |
| keyword | 16 | "망취소 처리", "GTIN 체크디지트 계산" | 정답 문서가 Top-3 안에 있음 |
| out_of_scope | 8 | "파스타 맛있게 만드는 법" | 임계값 이상 청크가 없어 걸러짐 |

지표는 Recall@1(1위가 정답), Recall@3(Top-3 안에 정답), MRR@10(정답 순위의 역수 평균)을 쓴다.

### 1차 결과 (2026-11-26, 218 chunks)

| 검색 방식 | 유형 | Recall@1 | Recall@3 | MRR@10 |
| --- | --- | ---: | ---: | ---: |
| Embedding | 전체 | 97.5% | 97.5% | 0.981 |
| Embedding | semantic | 100.0% | 100.0% | 1.000 |
| Embedding | keyword | 93.8% | 93.8% | 0.953 |
| Keyword | 전체 | 50.0% | 67.5% | 0.609 |
| Keyword | semantic | 20.8% | 45.8% | 0.375 |
| Keyword | keyword | 93.8% | 100.0% | 0.958 |

| 무관한 질문 거르기 | 결과 |
| --- | --- |
| 임계값 0.35로 걸러낸 비율 | 0/8 (0%) |
| 관련 질문의 1위 점수 | 최소 0.671, 중앙값 0.757 |
| 무관한 질문의 1위 점수 | 0.505 ~ 0.606 |

### 결과에서 보이는 것

- **Embedding 검색은 일상 표현 질문에 강하고, 키워드 검색은 약어·코드 질문에 강하다.** 키워드 검색은 semantic 질문의 Recall@3이 45.8%에 그치지만 keyword 질문에서는 100%다. Embedding이 놓친 유일한 질문은 "망취소 처리"(정답 4위)로, 고유 용어 질문이다. 두 방식을 섞는 하이브리드 검색의 근거가 된다.
- **임계값 0.35는 아무것도 거르지 못한다.** 무관한 질문도 0.5~0.6 점이 나온다. 그래서 "파스타 만드는 법"에도 문서 3개가 Gemini에 전달되고, 프롬프트 제약 덕분에 "문서에 없다"고 답할 뿐 토큰은 그대로 쓴다. 관련 질문 최저점(0.671)과 무관한 질문 최고점(0.606) 사이에 간격이 있으므로 임계값을 0.63~0.65 부근으로 올리는 것을 검토할 수 있다. 다만 간격이 좁아 평가셋을 늘린 뒤 정한다.
- **Top-3 청크가 같은 문서에 몰린다.** 40문항 중 31문항은 Top-3 청크가 2개 문서, 4문항은 1개 문서에서 나왔다. 그래서 Recall@1과 Recall@3이 거의 같다. 문서당 청크 수를 제한하면 근거의 다양성을 높일 수 있다.
- **평가셋의 한계.** 질문을 문서 작성자가 만들어 문서 제목·용어와 가까운 표현이 많다. 실제 사용자 질문 로그가 쌓이면 그 질문으로 평가셋을 보강해야 점수가 현실을 반영한다.

## 하이브리드 검색과 기준점 조정

1차 결과의 두 문제(약어 질문에 약한 임베딩, 아무것도 거르지 못하는 임계값)를 해결하기 위해 `functions/retrieval/hybridSearch.ts`를 만들었다.

| 구성 | 내용 | 이유 |
| --- | --- | --- |
| 키워드 점수 | 제목 8, 메타 4, 본문 등장 횟수(최대 5)에 **IDF** 곱 | "주문", "재고"처럼 흔한 단어 대신 "망취소", "asn" 같은 드문 단어가 순위를 정하게 함 |
| 조사 제거 | "ASN이" → "asn", "재고는" → "재고" | 한국어 조사 때문에 키워드가 안 맞는 문제 해결 (화면 키워드 검색에도 적용) |
| 순위 합치기 | RRF: `1/(60 + 임베딩 순위) + 0.3/(60 + 키워드 순위)` | 점수 단위가 다른 두 검색을 순위로 합침 |
| 문서당 제한 | 한 문서에서 최대 2청크 | 근거가 한 문서에 몰리지 않게 함 |
| 관련성 기준점 | 임베딩 최고 유사도 `0.64` | 관련 질문 최저 0.671, 무관한 질문 최고 0.606 사이 |

### 튜닝 과정

처음에는 키워드 가중치를 임베딩과 같게(1.0) 두고 IDF 없이 합쳤는데, semantic 질문 Recall@3이 100%에서 87.5%로 **떨어졌다**. "주문 10개 중 일부만 배송됐을 때"처럼 흔한 단어가 많은 질문에서 키워드 순위가 엉뚱한 문서를 끌어올렸기 때문이다. IDF를 넣고 키워드 가중치·RRF 상수·문서당 제한을 바꿔 가며 평가셋으로 비교했다.

| RRF k | 키워드 가중치 | semantic Recall@3 | keyword Recall@3 | semantic Recall@1 |
| ---: | ---: | ---: | ---: | ---: |
| 60 | 1.0 | 20/24 | 16/16 | 14/24 |
| 60 | 0.7 | 22/24 | 16/16 | 15/24 |
| 60 | 0.5 | 23/24 | 16/16 | 18/24 |
| **60** | **0.3** | **24/24** | **16/16** | **20/24** |
| 10 | 0.3 | 24/24 | 16/16 | 21/24 |

키워드 가중치 0.3에서 두 유형 모두 Recall@3 100%가 됐다. 문서당 제한(1~3)은 이 평가셋에서 Recall 차이가 없어 근거 다양성을 위해 2로 두었다.

### 기준점 후보 비교

| 기준점 | 관련 질문 통과 | 무관한 질문 거름 |
| ---: | ---: | ---: |
| 0.35 (이전) | 40/40 | 0/8 |
| 0.57 | 40/40 | 7/8 |
| 0.61 ~ 0.67 | 40/40 | 8/8 |
| 0.68 | 38/40 | 8/8 |

0.61~0.67 구간이 모두 만점이라 가운데인 0.64를 골랐다. 무관한 질문은 Gemini를 호출하지 않고 바로 안내 문구를 돌려주므로 비용도 줄어든다.

### 개선 결과 (2026-11-26, 219 chunks)

| 검색 방식 | Recall@1 | Recall@3 | MRR@10 | 무관한 질문 거름 |
| --- | ---: | ---: | ---: | ---: |
| 이전: 임베딩 + 0.35 | 97.5% | 97.5% | 0.981 | 0/8 |
| **현재: 하이브리드 + 0.64** | 90.0% | **100.0%** | 0.950 | **8/8** |

- Recall@3(답변 근거 3개 안에 정답 포함)은 97.5% → 100%, 무관한 질문 거르기는 0/8 → 8/8이 됐다.
- 대신 Recall@1은 97.5% → 90%로 내려갔다. 정답 문서가 1위가 아니라 2~3위로 들어가는 경우가 생겼다. Gemini는 3개를 모두 읽고 답하므로 답변 품질에는 Recall@3이 더 중요하다고 판단했지만, 출처 목록의 첫 문서가 덜 정확해지는 트레이드오프다.
- 평가셋 40문항에 맞춰 튜닝했으므로 과적합 가능성이 있다. 실제 질문 로그로 평가셋을 늘리면 다시 측정한다.

## 추가 개선

답변 provider는 공통 `AnswerProvider` 인터페이스를 사용하므로 향후 OpenAI 등 다른 구현으로 교체할 수 있다.

문서가 많아지면 빌드 시 chunk 단위로 본문을 나누고 문서 ID, 원본 경로, heading, category, embedding vector, 문서 버전을 함께 저장하는 방식을 권장한다.

## 로컬 실행

```bash
npm run generate:search-index
npm run generate:vector-index
npm run build
npx wrangler pages dev build
```

Docusaurus 개발 서버만 실행하면 키워드 문서 검색을 확인할 수 있다. `/api/ask`까지 포함한 로컬 테스트는 Cloudflare Wrangler의 Pages 개발 서버로 빌드 결과와 `functions` 디렉터리를 함께 실행한다.

## 향후 Vector DB 확장

문서 규모가 커지면 `functions/retrieval/vectorIndex.ts`의 정적 JSON 로딩과 `functions/utils/vectorSearch.ts`의 전체 순회 검색을 다음 저장소의 query 호출로 교체할 수 있다.

- Cloudflare Vectorize
- PostgreSQL `pgvector`
- Supabase `pgvector`
- 전용 Vector DB

문서 chunk 생성과 Gemini embedding provider, 답변 provider 경계는 그대로 재사용할 수 있다.
