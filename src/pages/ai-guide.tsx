import {FormEvent, ReactElement, useEffect, useState} from 'react';
import Link from '@docusaurus/Link';
import useBaseUrl from '@docusaurus/useBaseUrl';
import Heading from '@theme/Heading';
import Layout from '@theme/Layout';
import type {
  ApiErrorResponse,
  AskRequest,
  AskResponse,
  AnswerSource,
  SearchDoc,
  SearchResult,
} from '../types/aiGuide';
import {searchDocuments} from '../utils/searchDocs';
import styles from './ai-guide.module.css';

const DESCRIPTION =
  'ERP/WMS/재고/주문/정산 문서를 기반으로 관련 문서를 찾아 답변을 보조하는 AI Guide입니다.';

export default function AiGuidePage(): ReactElement {
  const searchIndexUrl = useBaseUrl('/search-index.json');
  const askApiUrl = useBaseUrl('/api/ask');
  const [documents, setDocuments] = useState<SearchDoc[]>([]);
  const [question, setQuestion] = useState('');
  const [password, setPassword] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [answer, setAnswer] = useState('');
  const [finishReason, setFinishReason] = useState('');
  const [answerSources, setAnswerSources] = useState<AnswerSource[]>([]);
  const [error, setError] = useState('');
  const [indexError, setIndexError] = useState('');
  const [hasSearched, setHasSearched] = useState(false);
  const [isAsking, setIsAsking] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    async function loadIndex() {
      try {
        const response = await fetch(searchIndexUrl, {signal: controller.signal});
        if (!response.ok) throw new Error('검색 인덱스를 불러오지 못했습니다.');
        setDocuments((await response.json()) as SearchDoc[]);
      } catch (loadError) {
        if ((loadError as Error).name !== 'AbortError') {
          setIndexError('문서 검색 데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.');
        }
      }
    }

    void loadIndex();
    return () => controller.abort();
  }, [searchIndexUrl]);

  function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setAnswer('');
    setFinishReason('');
    setAnswerSources([]);
    setHasSearched(true);
    setResults(searchDocuments(documents, question));
  }

  async function handleAsk() {
    if (results.length === 0) return;

    const request: AskRequest = {
      question: question.trim(),
      password,
      docs: results.map(({id, title, path, excerpt, content}) => ({
        id,
        title,
        path,
        excerpt,
        content: content.slice(0, 2500),
      })),
    };

    setIsAsking(true);
    setError('');
    setAnswer('');
    setFinishReason('');
    setAnswerSources([]);

    try {
      const response = await fetch(askApiUrl, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(request),
      });
      const data = (await response.json()) as AskResponse | ApiErrorResponse;

      if (!response.ok || 'error' in data) {
        throw new Error('error' in data ? data.error : 'AI 답변 요청에 실패했습니다.');
      }
      setAnswer(data.answer);
      setFinishReason(data.finishReason || '');
      setAnswerSources(data.sources);
    } catch (askError) {
      setError(
        askError instanceof Error
          ? askError.message
          : 'AI 답변 요청 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.',
      );
    } finally {
      setIsAsking(false);
    }
  }

  return (
    <Layout title="DistFlow AI Guide" description={DESCRIPTION}>
      <main className={styles.page}>
        <div className="container">
          <header className={styles.header}>
            <span className={styles.badge}>Keyword RAG Demo</span>
            <Heading as="h1">DistFlow AI Guide</Heading>
            <p>{DESCRIPTION}</p>
          </header>

          <section className={styles.panel} aria-labelledby="question-title">
            <span className={styles.step}>STEP 1</span>
            <Heading as="h2" id="question-title">문서에 질문하기</Heading>
            <form onSubmit={handleSearch}>
              <label className={styles.label} htmlFor="ai-guide-question">질문</label>
              <textarea
                id="ai-guide-question"
                className={styles.textarea}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="예: 주문 취소 시 재고 예약은 어떻게 처리하나요?"
                rows={5}
                required
              />
              <button
                className="button button--primary button--lg"
                type="submit"
                disabled={documents.length === 0 || question.trim().length === 0}>
                관련 문서 찾기
              </button>
              {indexError && <p className={styles.error} role="alert">{indexError}</p>}
            </form>
          </section>

          <section className={styles.panel} aria-labelledby="results-title">
            <div className={styles.sectionHeading}>
              <div>
                <span className={styles.step}>STEP 2</span>
                <Heading as="h2" id="results-title">관련 문서 Top 3</Heading>
              </div>
              {hasSearched && results.length > 0 && (
                <span className={styles.count}>{results.length}개 문서</span>
              )}
            </div>

            {!hasSearched && <p className={styles.empty}>질문을 입력하면 관련 문서가 여기에 표시됩니다.</p>}
            {hasSearched && results.length === 0 && (
              <p className={styles.empty}>관련 문서를 찾지 못했습니다.</p>
            )}

            <div className={styles.results}>
              {results.map((result) => (
                <article className={styles.resultCard} key={result.id}>
                  <div className={styles.resultMeta}>
                    <span>{result.category}</span>
                    <span>검색 점수 {result.score}</span>
                  </div>
                  <Heading as="h3">{result.title}</Heading>
                  <p>{result.excerpt}</p>
                  <Link to={result.path}>문서 열기 →</Link>
                </article>
              ))}
            </div>
          </section>

          <section className={styles.panel} aria-labelledby="answer-title">
            <span className={styles.step}>STEP 3</span>
            <Heading as="h2" id="answer-title">AI 답변 데모</Heading>
            <p className={styles.help}>
              선택된 문서 내용을 Gemini에 전달해 답변을 생성합니다. 비밀번호는 서버 환경변수와 비교되며 저장하지 않습니다.
            </p>
            <label className={styles.label} htmlFor="ai-guide-password">데모 비밀번호</label>
            <input
              id="ai-guide-password"
              className={styles.input}
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              placeholder="RAG_PASSWORD가 설정된 경우 입력"
            />
            <button
              className="button button--secondary button--lg"
              type="button"
              onClick={handleAsk}
              disabled={results.length === 0 || isAsking}>
              {isAsking ? '답변 생성 중...' : 'AI 답변 생성'}
            </button>
            {error && <p className={styles.error} role="alert">{error}</p>}
            <div className={styles.answer} aria-live="polite">
              {answer || '검색 후 AI 답변 생성 버튼을 누르면 응답이 여기에 표시됩니다.'}
            </div>
            {finishReason && (
              <p
                className={
                  finishReason === 'MAX_TOKENS'
                    ? styles.finishReasonWarning
                    : styles.finishReason
                }>
                응답 종료 사유: {finishReason}
                {finishReason === 'MAX_TOKENS' &&
                  ' — 출력 토큰 제한에 도달해 답변이 일부 잘렸을 수 있습니다.'}
              </p>
            )}
            {answerSources.length > 0 && (
              <div className={styles.answerSources}>
                <strong>임베딩 검색 참고 문서</strong>
                <ul>
                  {answerSources.map((source) => (
                    <li key={`${source.id}-${source.chunkIndex ?? 0}`}>
                      <Link to={source.path}>{source.title}</Link>
                      {typeof source.score === 'number' && (
                        <span> 유사도 {source.score.toFixed(3)}</span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      </main>
    </Layout>
  );
}
