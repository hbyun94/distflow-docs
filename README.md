<div align="center">

# DistFlow · 유통흐름

**ERP · OMS · WMS · TMS · PDA부터 발주, 재고, 배송, 반품, 정산까지**<br/>
유통 시스템의 데이터 흐름을 실무 개발자 관점에서 정리한 기술 문서 사이트 + 문서 기반 RAG AI Guide

[![Live](https://img.shields.io/badge/Live-distflow.dev-2ea44f?style=for-the-badge&logo=cloudflare&logoColor=white)](https://distflow.dev)
[![Pages](https://img.shields.io/badge/Mirror-distflow--docs.pages.dev-F38020?style=for-the-badge&logo=cloudflarepages&logoColor=white)](https://distflow-docs.pages.dev/)

![Docusaurus](https://img.shields.io/badge/Docusaurus_3-3ECC5F?style=flat-square&logo=docusaurus&logoColor=white)
![React](https://img.shields.io/badge/React_18-61DAFB?style=flat-square&logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Cloudflare Pages](https://img.shields.io/badge/Cloudflare_Pages_+_Functions-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini_API-8E75B2?style=flat-square&logo=googlegemini&logoColor=white)
![Mermaid](https://img.shields.io/badge/Mermaid-FF3670?style=flat-square&logo=mermaid&logoColor=white)

</div>

---

## 📌 About

유통 도메인의 시스템은 하나의 주문이 **OMS → WMS → TMS → ERP**를 거쳐 정산·마감까지 흘러가는 긴 파이프라인입니다.
DistFlow는 이 흐름을 화면 단위가 아니라 **데이터와 상태가 어떻게 이동하는지** 중심으로 정리합니다.

각 문서는 동일한 구조로 작성되어 있습니다.

> **개념 정의 → 업무 흐름(다이어그램) → 상태 설계 → 수치 예시 → DB 설계(DDL) → API 설계 → 예외·장애 케이스 → 개발 체크리스트**

여기에 문서 내용만 근거로 답하는 **RAG 기반 AI Guide**를 붙여, 정적 문서 사이트를 질의응답이 가능한 지식 베이스로 확장했습니다.

## ✨ Highlights

| | |
| --- | --- |
| 📚 **105개 문서 · 업무 흐름 기준 8개 대분류** | 시작하기, 기준정보, 주문·판매, 구매·재고, 물류, 정산·마감, 연동, 개발자노트 |
| 📐 **설계 자료 규모** | Mermaid 다이어그램 140개, SQL 예시 110개(테이블 DDL 130여 개), 문서 본문 약 1.3MB |
| 🗂️ **일관된 목차 구조** | 대분류(상단 메뉴) → 중분류(사이드바) → 문서 3단계. 시스템 이름이 아니라 업무 흐름으로 분류 |
| 🧭 **흐름 시나리오** | 상품 하나·주문 하나를 끝까지 따라가는 문서 3개: 풀필먼트 전체 흐름(단계별 수불·재고 변화), 주문·결제·정산 금액 맞추기, 연동 데이터 명세(메시지 32개) |
| 🧱 **DB·API까지 내려가는 설명** | 상태 전이도, SQL DDL, API 요청/응답, 검산한 수치 예시, 장애 케이스, 개발 체크리스트 |
| 🔗 **문서 간 일관된 데이터 모델** | [데이터 사전](https://distflow.dev/docs/dev-notes/data-dictionary) 한 곳에서 테이블·컬럼·상태값·수불 유형을 정의하고 전 문서가 따름 (`stock_snapshots`, `stock_ledger`, `interface_messages`, `settlement_lines` 등) |
| 🤖 **RAG AI Guide** | 임베딩 + 키워드 하이브리드 검색(RRF) → Gemini가 문서 근거로만 답변하고 출처 표시, 무관한 질문은 Gemini 호출 전에 차단 |
| 📏 **측정 기반 검색 개선** | 48문항 평가셋으로 측정 → 하이브리드 검색·기준점 조정 후 무관한 질문 거르기 0/8 → 8/8, 문서 개정마다 재측정(현재 Recall@3 97.5%) → [과정과 결과](https://distflow.dev/docs/dev-notes/rag-ai-guide) |
| 🧊 **Vector DB 없는 RAG** | 문서 chunk 임베딩을 정적 `vector-index.json`으로 빌드해 엣지 함수에서 직접 검색 (인프라 비용 0) |
| 🛡️ **서버 측 키 관리** | API Key는 Cloudflare Pages Functions 환경변수에서만 사용, 프론트 번들에 노출 없음 |
| 🔁 **다단계 Fallback** | 벡터 인덱스 로딩·임베딩 실패 시 클라이언트 키워드 검색 결과로 답변, 키 미설정 시 mock provider |
| 🗺️ **다이어그램 중심 문서** | Mermaid로 상태 전이·업무 흐름·시스템 연동을 시각화 |

## 🏗️ Architecture

```mermaid
flowchart LR
    subgraph Build["🛠️ Build time"]
        MD[docs/**/*.md] --> SI[generate-search-index]
        MD --> VI[generate-vector-index]
        VI -->|RETRIEVAL_DOCUMENT<br/>768-dim embedding| GE1[(Gemini Embedding)]
        SI --> SJ[search-index.json]
        VI --> VJ[vector-index.json]
    end

    subgraph Edge["☁️ Cloudflare Pages"]
        UI[AI Guide 페이지<br/>React] -->|키워드 미리보기| SJ
        UI -->|POST /api/ask| FN[Pages Function]
        FN -->|QUESTION_ANSWERING<br/>질문 임베딩| GE2[(Gemini Embedding)]
        FN -->|임베딩 + 키워드 RRF<br/>Top-3, 유사도 ≥ 0.64| VJ
        FN -->|근거 chunk + 프롬프트| LLM[(Gemini 2.5 Flash)]
        LLM --> FN -->|답변 + 참고 문서| UI
    end
```

### RAG 파이프라인 상세

1. **Chunking** — Markdown을 heading 기준으로 나누고 약 1,900자(최대 2,400자, overlap 180자) 단위로 분할
2. **Indexing** — `gemini-embedding-001`로 768차원 임베딩 생성 후 L2 정규화 → 정적 JSON 저장
3. **Resumable 생성** — 요청 간 딜레이 + 429 응답 시 exponential backoff(5s → 15s → 30s → 60s), 진행분을 partial 파일에 저장해 중단 후 이어서 실행, content hash가 같은 chunk는 임베딩 재사용
4. **Retrieval** — 엣지 함수에서 인덱스를 메모리 캐싱하고, 임베딩 순위와 IDF 가중 키워드 순위를 RRF로 합쳐 Top-3 선택(문서당 최대 2청크). 임베딩 최고 유사도가 0.64 미만이면 무관한 질문으로 보고 Gemini를 호출하지 않음
5. **Generation** — 선택된 chunk만 컨텍스트로 전달, 문서 밖 내용은 추측하지 않도록 프롬프트 제약 + 문서 내 지시문 무시(prompt injection 방어)
6. **Guardrails** — 선택적 접근 비밀번호, 질문/문서 길이 제한, 모델·차원 불일치 검증, 내부 오류는 서버 로그에만 기록
7. **Evaluation** — `eval/rag-eval-set.json`(semantic 24 · keyword 16 · out_of_scope 8)을 `/api/ask`와 같은 검색 함수로 채점

### 검색 품질 (2026-12-02, 291 chunks, 평가셋 48문항)

| 검색 방식 | Recall@1 | Recall@3 | MRR@10 | 무관한 질문 거름 |
| --- | ---: | ---: | ---: | ---: |
| 이전: 임베딩 + 기준점 0.35 | 97.5% | 97.5% | 0.981 | 0/8 |
| **현재: 하이브리드 + 기준점 0.64** | 87.5% | **97.5%** | 0.933 | **8/8** |
| 참고: 키워드 검색(관련 문서 찾기) | 57.5% | 72.5% | 0.673 | - |

- 임베딩은 일상 표현에, 키워드는 약어·코드에 강해서 둘을 RRF로 합쳤습니다. 흔한 단어가 순위를 흔들지 않도록 키워드 점수에 IDF를 곱하고 가중치를 0.3으로 낮췄습니다.
- 하이브리드 검색은 약어·코드 질문(keyword)에서 100%로 이전(93.8%)보다 강하고, 무관한 질문은 Gemini 호출 없이 모두 차단합니다. 대신 Recall@1은 내려갔고, 일상 표현 질문 1문항(문서당 청크 수 영향)을 Top-3에서 놓칩니다. 튜닝 과정과 트레이드오프는 [RAG 설계 문서](https://distflow.dev/docs/dev-notes/rag-ai-guide)에 정리했습니다.

> **왜 Vector DB를 쓰지 않았나?** 현재 인덱스는 291개 chunk 규모라 전체 순회도 충분히 빠르고(근사 검색이 아닌 전수 비교라 결과도 정확), 별도 DB 운영 비용·배포 복잡도를 피할 수 있습니다. 검색 계층은 `functions/retrieval`, `functions/utils`로 분리되어 있어 규모가 커지면 Cloudflare Vectorize나 pgvector로 교체할 수 있습니다. 답변 provider도 `AnswerProvider` 인터페이스로 추상화되어 있습니다.

## 📖 Contents

| 대분류 | 중분류 | 다루는 내용 |
| --- | --- | --- |
| **시작하기** | 개요 · 흐름 시나리오 · 시스템별 역할 | 유통 시스템 전체 흐름과 구간을 잇는 키, 시스템 경계, SCM 범위 / 풀필먼트 전체 흐름(3PL 운영 모델 포함), 주문·결제·정산 금액 맞추기, 연동 데이터 명세 / ERP 모듈 구성 |
| **기준정보** | 공통 · 상품 · 거래처·창고 | 상품 마스터, 바코드(GTIN 체크디지트, GS1-128), 단위 환산, 가격 적용 기간·이력, 거래처 역할·정산 조건, 창고, 외부 코드 매핑, 기준정보 배포 |
| **주문·판매** | 주문 · 취소 · 판매 | OMS 수집·정규화·분배, 주문 상태 전이(부분 출고·부분 배송 포함), 재고 예약과 동시성, 주문 분할, 출고지 할당(가중치 점수), 합포장(묶음 배송), 취소·부분 취소(쿠폰·배송비 안분), POS, 판매 확정 |
| **구매·재고** | 발주 · 재고 | 발주 유형·상태, 재주문점·목표재고 계산, MOQ·배수 반올림, 리드타임 관리, 수요 예측(실무 기초), 발주→ASN→입고→매입, 수불부, 가용재고, 안전재고, 채널별 재고 배분, 재고 조정·마감·소급 정정 |
| **물류** | 창고(WMS) · PDA · 배송 · 반품 | 입고 검수·적치, 피킹 방식·검수·패킹, 로케이션, 재고 이동, 실사, 확정 취소, PDA 스캔·동기화 큐·중복 방지, TMS·송장·배송 추적, 반품·교환·환불 |
| **정산·마감** | 정산 · 마감 · ERP 회계 | 정산 기준일, 매출/매입 정산, PG·외부몰 대사, 플랫폼 수수료, 미수금 에이징, 세금계산서, 정산 주기와 지급(보류·상계), 일·월마감 잠금, 매입/매출 확정과 분개, 여신 한도 |
| **연동** | 시스템 연동 · 연동 설계 | 연동 방식 비교, ERP-WMS, OMS-WMS, POS-ERP, 외부몰, 택배사, PG(망취소·웹훅 검증), EDI, 인터페이스 테이블·아웃박스, 멱등성, 재처리 |
| **개발자노트** | 설계 · 재고·트랜잭션 · 운영 · AI | 데이터 사전(기준 정의), 상태값·테이블·API 설계, 재고 차감 시점 비교, 동시성 제어(조건부 UPDATE·락), 배치 재실행·중복 실행 방지, 대용량 성능, RAG 설계 |

변경 이력은 사이트의 [업데이트 노트](https://distflow.dev/docs/update-notes/overview)에서 볼 수 있습니다.

## 🧰 Tech Stack

| 영역 | 사용 기술 |
| --- | --- |
| Docs / Frontend | Docusaurus 3, React 18, TypeScript, MDX, Mermaid, CSS Modules |
| Serverless API | Cloudflare Pages Functions (`/api/ask`) |
| AI | Gemini `gemini-embedding-001` (임베딩), `gemini-2.5-flash` (답변 생성) |
| Search | 하이브리드 검색 (정적 벡터 인덱스 cosine similarity + IDF 가중 키워드, RRF 결합) |
| Deploy | Cloudflare Pages ([distflow.dev](https://distflow.dev) · [distflow-docs.pages.dev](https://distflow-docs.pages.dev/)) |

## 📂 Project Structure

```text
distflow-docs/
├── docs/                     # 폴더별 Markdown 문서 (URL = 폴더 경로)
├── sidebars.ts               # 대분류별 사이드바와 중분류 정의
├── src/
│   ├── pages/                # 메인 페이지, AI Guide 페이지
│   ├── css/custom.css        # 테마, 메뉴 호버·현재 위치 표시
│   ├── utils/searchDocs.ts   # 키워드 검색·토크나이저 (화면 검색과 서버 하이브리드 검색이 공유)
│   └── clientModules/        # 사이드바 활성 항목 자동 스크롤
├── functions/                # Cloudflare Pages Functions
│   ├── api/ask.ts            # RAG 엔드포인트
│   ├── providers/            # Gemini / Embedding / Mock provider
│   ├── retrieval/            # 벡터 인덱스 로딩·캐싱, 하이브리드 검색
│   └── utils/vectorSearch.ts # 코사인 유사도 Top-K
├── shared/                   # 빌드 스크립트·Functions 공용 임베딩 클라이언트
├── scripts/                  # 검색/벡터 인덱스 생성, 검색 품질 평가 스크립트
├── eval/                     # RAG 평가셋, 평가 결과(results/latest.json)
└── static/                   # search-index.json, vector-index.json, _redirects, img/(파비콘·공유 미리보기 이미지)
```

## 🚀 Getting Started

```bash
npm install
npm run start          # http://localhost:3000 (키워드 검색까지 확인 가능)
```

AI Guide(`/api/ask`)까지 로컬에서 실행하려면 프로젝트 루트에 `.dev.vars`를 만들고(`.gitignore` 처리됨) Wrangler로 실행합니다.

```text
GEMINI_API_KEY=your-gemini-api-key
RAG_PASSWORD=optional-access-password
```

```bash
npm run generate:vector-index   # 문서 변경 시에만 수동 실행
npm run eval:retrieval          # 검색 품질 평가 (GEMINI_API_KEY 필요)
npm run build
npx wrangler pages dev build
```

| 환경변수 | 설명 |
| --- | --- |
| `GEMINI_API_KEY` | Gemini API Key. 미설정 시 mock provider로 동작 |
| `RAG_PASSWORD` | 설정 시 AI Guide 요청에 비밀번호 필요 (비용·남용 방지) |
| `VECTOR_EMBEDDING_DELAY_MS` | 벡터 인덱스 생성 시 요청 간격(ms), 기본 5000 |

<details>
<summary><b>📝 문서 작성 · 운영 가이드</b></summary>

### 목차 구조 원칙

- **대분류**(상단 메뉴) = `sidebars.ts`의 사이드바 1개. 업무 흐름 기준으로 나누며 시스템 이름(ERP, WMS 등)은 대분류로 쓰지 않습니다.
- **중분류** = 사이드바 안의 카테고리 한 단계. 카테고리 안에 카테고리를 넣지 않습니다.
- 한 문서는 한 사이드바에만 넣고, 다른 대분류에서 보여줄 때는 `{type: 'ref'}`를 씁니다.
- 문서 URL은 `docs/` 폴더 경로를 따르므로, 목차를 바꿀 때 파일은 옮기지 않습니다.
- 같은 주제는 한 문서에만 씁니다. 문서를 합치거나 지우면 기존 URL을 `static/_redirects`에 301로 등록합니다(Cloudflare Pages가 처리).

### 문서 추가

1. `docs/<folder>/` 아래에 `.md` 또는 `.mdx` 파일을 추가합니다.
2. front matter에 `title`, `description`, `sidebar_label`을 작성합니다.
3. `sidebars.ts`에서 알맞은 대분류 사이드바의 중분류 `items`에 문서 id를 추가합니다.
4. 문서 하단에 관련 문서 링크를 추가합니다.
5. AI Guide에 반영하려면 `npm run generate:vector-index` 후 생성된 JSON을 함께 커밋합니다.

### 분류 추가

- 중분류: 해당 사이드바에 `group('이름', [...])`을 추가합니다.
- 대분류: `sidebars.ts`에 사이드바를 추가하고, `docusaurus.config.ts`의 `navbar.items`에 `docSidebar` 항목을, `src/pages/index.tsx`의 `topics`에 카드를 추가합니다.

### Cloudflare Pages 배포 설정

- Framework preset: `Docusaurus`
- Build command: `npm run build`
- Build output directory: `build`
- 환경변수: `GEMINI_API_KEY`, `RAG_PASSWORD` (Settings → Environment variables, Secret으로 등록)

### 문서 작성 규칙

- 테이블·컬럼·상태값·수불 유형은 `docs/dev-notes/data-dictionary.md`(데이터 사전)를 따르고, 새 이름이 필요하면 데이터 사전에 먼저 추가합니다. SQL 예시는 PostgreSQL 기준입니다.
- 주요 이름 예시: 상품 `product_id`, 발주 `po_id`/`po_line_id`, 수불부 `stock_ledger`, 연동 메시지 `interface_messages`(READY → PROCESSING → SUCCESS / FAILED → RETRY_WAITING, 중복 SKIPPED_DUPLICATE, 수동 종결 IGNORED).
- Mermaid 라벨에 괄호·슬래시가 있으면 큰따옴표로 감쌉니다. 문법 오류는 빌드가 아니라 화면에서만 드러납니다.
- 본문에서 `<`, `{` 같은 문자는 인라인 코드로 감쌉니다(MDX 파싱 오류 방지).
- 수치 예시는 계산이 맞는지 검산합니다.

### 모바일 반응형 체크리스트

- 상단 메뉴가 햄버거 메뉴로 접히는지
- 사이드바가 본문을 가리지 않는지
- 메인 카드가 1열로 정렬되는지
- 표·코드블록이 가로 스크롤되는지

</details>

## 📬 Contact

문서에 대한 의견이나 오류 제보는 [GitHub Issues](https://github.com/hbyun94/distflow-docs/issues) 또는 사이트의 [문의 페이지](https://distflow.dev/docs/contact/contact)를 이용해 주세요.
