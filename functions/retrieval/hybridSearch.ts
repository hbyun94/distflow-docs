import {tokenizeQuestion} from '../../src/utils/searchDocs.ts';
import type {VectorChunk, VectorSearchResult} from '../types';
import {cosineSimilarity} from '../utils/vectorSearch.ts';

/**
 * 하이브리드 검색: 임베딩(의미) 순위와 키워드 순위를 RRF로 합친다.
 *
 * - 임베딩 검색은 표현이 달라도 뜻이 비슷한 문서를 잘 찾지만 약어·코드(ASN, 망취소)에 약하다.
 * - 키워드 검색은 그 반대다. 두 순위를 RRF(Reciprocal Rank Fusion)로 합치면 양쪽에서 높은 청크가 위로 온다.
 * - 관련성 판단(문서와 무관한 질문 거르기)은 임베딩 최고 유사도로 한다. 키워드는 "방법", "처리" 같은
 *   일반 단어로도 우연히 걸리기 때문이다.
 *
 * 기본값은 eval/rag-eval-set.json 평가 결과로 정했다. (docs/dev-notes/rag-ai-guide.md 참고)
 */
export interface HybridSearchOptions {
  /** 답변 근거로 쓸 청크 수 */
  topK: number;
  /** 임베딩 최고 유사도가 이 값 미만이면 관련 문서 없음으로 본다 */
  minimumSimilarity: number;
  /** RRF 상수. 클수록 순위 차이의 영향이 줄어든다 */
  rrfK: number;
  /** 한 문서에서 가져올 최대 청크 수 (근거 다양성) */
  maxChunksPerDoc: number;
  /** 키워드 순위의 RRF 가중치 (임베딩은 1) */
  keywordWeight: number;
}

export const HYBRID_SEARCH_DEFAULTS: HybridSearchOptions = {
  topK: 3,
  minimumSimilarity: 0.64,
  rrfK: 60,
  maxChunksPerDoc: 2,
  keywordWeight: 0.3,
};

export interface HybridSearchResult extends VectorSearchResult {
  keywordScore: number;
  fusedScore: number;
  embeddingRank: number;
  keywordRank: number | null;
}

export interface HybridSearchOutput {
  results: HybridSearchResult[];
  /** 임베딩 최고 유사도 (관련성 판단 기준) */
  topSimilarity: number;
  /** topSimilarity가 기준 미만이라 결과를 비웠는지 */
  belowThreshold: boolean;
}

interface ChunkText {
  title: string;
  meta: string;
  content: string;
}

function chunkText(chunk: VectorChunk): ChunkText {
  return {
    title: chunk.title.toLocaleLowerCase('ko'),
    meta: `${chunk.category} ${chunk.source} ${(chunk.keywords || []).join(' ')}`.toLocaleLowerCase('ko'),
    content: chunk.content.toLocaleLowerCase('ko'),
  };
}

/**
 * 키워드 점수: 화면 키워드 검색과 같은 가중치(제목 8, 메타 4, 본문 등장 횟수 최대 5)에
 * IDF를 곱한다. "주문", "재고"처럼 거의 모든 청크에 나오는 단어는 점수가 작아지고,
 * "망취소", "asn"처럼 드문 단어가 순위를 결정한다.
 */
export function keywordScores(chunks: VectorChunk[], keywords: string[]): number[] {
  if (keywords.length === 0) return chunks.map(() => 0);
  const texts = chunks.map(chunkText);
  const idf = keywords.map((keyword) => {
    const df = texts.filter((t) => t.title.includes(keyword) || t.meta.includes(keyword) || t.content.includes(keyword)).length;
    return Math.log(1 + (chunks.length - df + 0.5) / (df + 0.5));
  });
  return texts.map((text) =>
    keywords.reduce((total, keyword, index) => {
      let raw = 0;
      if (text.title.includes(keyword)) raw += 8;
      if (text.meta.includes(keyword)) raw += 4;
      raw += Math.min(text.content.split(keyword).length - 1, 5);
      return total + raw * idf[index];
    }, 0),
  );
}

export function hybridSearch(
  chunks: VectorChunk[],
  queryEmbedding: number[],
  question: string,
  options: Partial<HybridSearchOptions> = {},
): HybridSearchOutput {
  const {topK, minimumSimilarity, rrfK, maxChunksPerDoc, keywordWeight} = {
    ...HYBRID_SEARCH_DEFAULTS,
    ...options,
  };
  const keywordScoreList = keywordScores(chunks, tokenizeQuestion(question));

  const scored = chunks.map((chunk, index) => ({
    ...chunk,
    score: cosineSimilarity(queryEmbedding, chunk.embedding),
    keywordScore: keywordScoreList[index],
  }));

  const byEmbedding = [...scored].sort((a, b) => b.score - a.score);
  const topSimilarity = byEmbedding[0]?.score ?? 0;
  if (topSimilarity < minimumSimilarity) {
    return {results: [], topSimilarity, belowThreshold: true};
  }

  const embeddingRank = new Map(byEmbedding.map((chunk, index) => [chunk.id, index + 1]));
  const keywordRank = new Map(
    scored
      .filter((chunk) => chunk.keywordScore > 0)
      .sort((a, b) => b.keywordScore - a.keywordScore || b.score - a.score)
      .map((chunk, index) => [chunk.id, index + 1]),
  );

  const fused = scored
    .map((chunk) => {
      const eRank = embeddingRank.get(chunk.id) ?? chunks.length;
      const kRank = keywordRank.get(chunk.id) ?? null;
      const fusedScore = 1 / (rrfK + eRank) + (kRank === null ? 0 : keywordWeight / (rrfK + kRank));
      return {...chunk, fusedScore, embeddingRank: eRank, keywordRank: kRank};
    })
    .sort((a, b) => b.fusedScore - a.fusedScore || b.score - a.score);

  const perDoc = new Map<string, number>();
  const results: HybridSearchResult[] = [];
  for (const chunk of fused) {
    const count = perDoc.get(chunk.source) ?? 0;
    if (count >= maxChunksPerDoc) continue;
    perDoc.set(chunk.source, count + 1);
    results.push(chunk);
    if (results.length >= topK) break;
  }

  return {results, topSimilarity, belowThreshold: false};
}
