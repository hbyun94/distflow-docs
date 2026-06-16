# DistFlow / 유통흐름

ERP, WMS, OMS, TMS, PDA, 재고, 발주, 배송, 반품, 정산까지 유통 시스템의 흐름을 실무 개발자 관점에서 정리하는 Docusaurus 기반 정적 문서 사이트입니다.

## 사용 기술

- Docusaurus
- React
- TypeScript
- MDX
- npm
- Cloudflare Pages 정적 배포

## 로컬 실행

```bash
npm install
npm run start
```

기본 개발 서버는 `http://localhost:3000`에서 실행됩니다.

## 빌드

```bash
npm run build
```

정적 파일은 `build` 디렉터리에 생성됩니다.

## Cloudflare Pages 배포 설정

- Framework preset: `Docusaurus`
- Build command: `npm run build`
- Build output directory: `build`
- Root directory: 프로젝트 루트
- Production domain: `distflow.dev`

`docusaurus.config.ts`의 `url`은 `https://distflow.dev`, `baseUrl`은 `/`로 설정되어 있습니다.

## 문서 추가 방법

1. `docs` 아래 적절한 카테고리 디렉터리에 `.md` 또는 `.mdx` 파일을 추가합니다.
2. 문서 상단에 `title`, `description`, `sidebar_label` front matter를 작성합니다.
3. `sidebars.ts`의 해당 카테고리 `items`에 문서 id를 추가합니다.
4. 문서 하단에 관련 문서 링크를 추가합니다.

문서 기본 구조는 개념 정의, 실제 업무 흐름, 화면/기능 관점, API 관점, DB 관점, 예외 상황, 관련 문서 링크를 기준으로 맞춥니다.

## 카테고리 추가 방법

1. `docs/<category-name>` 디렉터리를 생성합니다.
2. 첫 문서를 만들고 `sidebars.ts`에 category 항목을 추가합니다.
3. 상단 메뉴가 필요한 경우 `docusaurus.config.ts`의 `navbar.items`에 첫 문서 경로를 추가합니다.
4. 메인 페이지 카드가 필요한 경우 `src/pages/index.tsx`의 `topics` 목록에 추가합니다.

## 문의 이메일 수정 위치

문의 이메일은 다음 파일에서 수정합니다.

- `docs/contact/contact.md`
- `docs/privacy/privacy-policy.md`

현재 이메일: `hbyun94@gmail.com`

## 모바일 반응형 확인 포인트

- 상단 메뉴가 햄버거 메뉴로 자연스럽게 접히는지
- 문서 사이드바가 모바일에서 본문을 가리지 않는지
- 메인 카드 UI가 모바일에서 1열로 보이는지
- 표와 코드블록이 가로 스크롤되는지
- 긴 문서 제목이 화면 밖으로 밀리지 않는지

## 검색 기능

현재 검색 기능은 적용하지 않았습니다. 검색을 도입할 때는 Docusaurus와 Cloudflare Pages 환경에서 안정적으로 동작하는 검색 플러그인을 검토합니다.
