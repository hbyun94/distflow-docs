// AI Guide 검색 품질 평가
//
// eval/rag-eval-set.json 의 질문마다 검색을 실행하고, 정답 문서가 상위 몇 위에 나오는지 채점한다.
// - hybrid:    현재 /api/ask 방식 (임베딩 + 키워드 RRF, 문서당 최대 2청크, 임베딩 유사도 기준점)
// - embedding: 이전 /api/ask 방식 (임베딩만, Top-3, score ≥ 0.35) — 비교 기준선
// - keyword:   AI Guide 화면의 "관련 문서 찾기"와 같은 searchDocuments
//
// 질문 임베딩은 eval/.cache 에 저장해 두므로 같은 질문은 API를 다시 호출하지 않는다.
// 사용법: npm run eval:retrieval  (GEMINI_API_KEY 필요, .env / .dev.vars 도 읽음)
import {promises as fs} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
  embedTexts,
} from '../shared/geminiEmbedding.js';
import {findTopKChunks} from '../functions/utils/vectorSearch.ts';
import {searchDocuments} from '../src/utils/searchDocs.ts';
import {HYBRID_SEARCH_DEFAULTS, hybridSearch} from '../functions/retrieval/hybridSearch.ts';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const evalSetPath = path.join(projectRoot, 'eval', 'rag-eval-set.json');
const cachePath = path.join(projectRoot, 'eval', '.cache', 'question-embeddings.json');
const resultPath = path.join(projectRoot, 'eval', 'results', 'latest.json');

// 이전 /api/ask 값 (embedding 기준선)
const RETRIEVAL_TOP_K = 3;
const MINIMUM_SIMILARITY = 0.35;
const HYBRID_THRESHOLD = HYBRID_SEARCH_DEFAULTS.minimumSimilarity;
const MRR_DEPTH = 10;

async function readJson(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch (error) {
    if (fallback !== undefined && error.code === 'ENOENT') return fallback;
    throw error;
  }
}

async function loadLocalEnv() {
  for (const filename of ['.env', '.dev.vars']) {
    const content = await fs.readFile(path.join(projectRoot, filename), 'utf8').catch(() => '');
    for (const line of content.split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
      if (!match || process.env[match[1]]) continue;
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}

const docIdOf = (source) => source.replace(/\.mdx?$/, '');
const cacheKey = (question) =>
  createHash('sha256')
    .update(`${GEMINI_EMBEDDING_MODEL}:${GEMINI_EMBEDDING_DIMENSIONS}:QUESTION_ANSWERING:${question}`)
    .digest('hex');

async function embedQuestions(questions) {
  const cache = await readJson(cachePath, {});
  const missing = questions.filter((q) => !cache[cacheKey(q.question)]);
  if (missing.length > 0) {
    await loadLocalEnv();
    console.log(`질문 임베딩 ${missing.length}개 생성 (캐시 ${questions.length - missing.length}개 재사용)`);
    const vectors = await embedTexts({
      apiKey: process.env.GEMINI_API_KEY,
      inputs: missing.map((q) => ({text: q.question})),
      taskType: 'QUESTION_ANSWERING',
    });
    missing.forEach((q, index) => {
      cache[cacheKey(q.question)] = vectors[index];
    });
    await fs.mkdir(path.dirname(cachePath), {recursive: true});
    await fs.writeFile(cachePath, JSON.stringify(cache));
  }
  return new Map(questions.map((q) => [q.id, cache[cacheKey(q.question)]]));
}

// 청크 순위를 문서 순위로 바꾼다 (같은 문서는 가장 높은 청크 기준으로 한 번만)
function toDocRanking(chunks) {
  const seen = new Set();
  const ranking = [];
  for (const chunk of chunks) {
    const docId = docIdOf(chunk.source);
    if (seen.has(docId)) continue;
    seen.add(docId);
    ranking.push(docId);
  }
  return ranking;
}

function score(ranking, answerDocs, expected) {
  const rank = ranking.slice(0, MRR_DEPTH).findIndex((docId) => expected.includes(docId));
  return {
    hit1: answerDocs.length > 0 && expected.includes(answerDocs[0]),
    hit3: answerDocs.some((docId) => expected.includes(docId)),
    reciprocalRank: rank === -1 ? 0 : 1 / (rank + 1),
    rank: rank === -1 ? null : rank + 1,
  };
}

function summarize(rows) {
  const n = rows.length || 1;
  const sum = (key) => rows.reduce((total, row) => total + Number(row[key]), 0);
  return {
    count: rows.length,
    recallAt1: sum('hit1') / n,
    recallAt3: sum('hit3') / n,
    mrrAt10: sum('reciprocalRank') / n,
  };
}

const pct = (value) => `${(value * 100).toFixed(1)}%`.padStart(6);

function printTable(title, results) {
  console.log(`\n## ${title}`);
  console.log('구분       | 질문 | Recall@1 | Recall@3 | MRR@10');
  console.log('-----------|-----:|---------:|---------:|------:');
  for (const [label, rows] of [
    ['전체', results],
    ['semantic', results.filter((row) => row.type === 'semantic')],
    ['keyword', results.filter((row) => row.type === 'keyword')],
  ]) {
    const s = summarize(rows);
    console.log(
      `${label.padEnd(10)} | ${String(s.count).padStart(4)} | ${pct(s.recallAt1)}   | ${pct(s.recallAt3)}   | ${s.mrrAt10.toFixed(3)}`,
    );
  }
}

async function main() {
  const evalSet = await readJson(evalSetPath);
  const vectorIndex = await readJson(path.join(projectRoot, 'static', 'vector-index.json'));
  const searchIndex = await readJson(path.join(projectRoot, 'static', 'search-index.json'));

  if (vectorIndex.model !== GEMINI_EMBEDDING_MODEL || vectorIndex.dimensions !== GEMINI_EMBEDDING_DIMENSIONS) {
    throw new Error(`벡터 인덱스 모델/차원이 다릅니다: ${vectorIndex.model}/${vectorIndex.dimensions}`);
  }
  const knownDocs = new Set(searchIndex.map((doc) => doc.id));
  const inScope = evalSet.questions.filter((q) => q.type !== 'out_of_scope');
  const outOfScope = evalSet.questions.filter((q) => q.type === 'out_of_scope');
  for (const q of inScope) {
    const unknown = q.expected.filter((docId) => !knownDocs.has(docId));
    if (unknown.length) throw new Error(`${q.id}: 없는 정답 문서 ${unknown.join(', ')}`);
  }

  const embeddings = await embedQuestions(evalSet.questions);
  const methods = {hybrid: [], embedding: [], keyword: []};

  for (const q of inScope) {
    const embedding = embeddings.get(q.id);

    // embedding: 전체 순위(MRR용)와 실제 답변에 쓰이는 Top-3(Recall용)
    const allChunks = findTopKChunks(vectorIndex.chunks, embedding, vectorIndex.chunks.length, -1);
    const answerChunks = findTopKChunks(vectorIndex.chunks, embedding, RETRIEVAL_TOP_K, MINIMUM_SIMILARITY);
    const embeddingRanking = toDocRanking(allChunks);
    const embeddingAnswer = toDocRanking(answerChunks);
    methods.embedding.push({
      ...q,
      ...score(embeddingRanking, embeddingAnswer, q.expected),
      top3: embeddingAnswer,
      topScore: Number((answerChunks[0]?.score ?? allChunks[0]?.score ?? 0).toFixed(4)),
    });

    // hybrid: 순위 품질만 보기 위해 기준점은 끄고(-1) 잰다. 기준점 효과는 아래에서 따로 잰다.
    const hybridAll = hybridSearch(vectorIndex.chunks, embedding, q.question, {
      minimumSimilarity: -1,
      topK: vectorIndex.chunks.length,
      maxChunksPerDoc: vectorIndex.chunks.length,
    }).results;
    const hybridAnswer = hybridSearch(vectorIndex.chunks, embedding, q.question, {minimumSimilarity: -1}).results;
    methods.hybrid.push({
      ...q,
      ...score(toDocRanking(hybridAll), toDocRanking(hybridAnswer), q.expected),
      top3: toDocRanking(hybridAnswer),
      topScore: Number((allChunks[0]?.score ?? 0).toFixed(4)),
    });

    // keyword: 화면의 관련 문서 찾기
    const keywordRanking = searchDocuments(searchIndex, q.question, MRR_DEPTH).map((doc) => doc.id);
    const keywordAnswer = keywordRanking.slice(0, RETRIEVAL_TOP_K);
    methods.keyword.push({
      ...q,
      ...score(keywordRanking, keywordAnswer, q.expected),
      top3: keywordAnswer,
    });
  }

  // 문서와 무관한 질문: 임계값 이상 청크가 하나도 없어야 "관련 문서 없음"으로 걸러진다
  const rejection = outOfScope.map((q) => {
    const top = findTopKChunks(vectorIndex.chunks, embeddings.get(q.id), 1, -1)[0];
    return {
      id: q.id,
      question: q.question,
      topScore: Number(top.score.toFixed(4)),
      topSource: docIdOf(top.source),
      rejected: top.score < HYBRID_THRESHOLD,
      rejectedByOldThreshold: top.score < MINIMUM_SIMILARITY,
    };
  });
  const inScopeTopScores = methods.embedding.map((row) => row.topScore).sort((a, b) => a - b);
  const outScopeTopScores = rejection.map((row) => row.topScore).sort((a, b) => a - b);

  console.log(
    `평가셋 ${evalSet.questions.length}문항 · 인덱스 ${vectorIndex.chunks.length} chunks (${vectorIndex.generatedAt})`,
  );
  printTable('Hybrid 검색 (현재 AI 답변 방식)', methods.hybrid);
  printTable('Embedding 검색 (이전 AI 답변 방식)', methods.embedding);
  printTable('Keyword 검색 (관련 문서 찾기)', methods.keyword);

  if (rejection.length > 0) {
    const rejectedCount = rejection.filter((row) => row.rejected).length;
    const keptInScope = inScopeTopScores.filter((value) => value >= HYBRID_THRESHOLD).length;
    console.log(`\n## 무관한 질문 거르기 (기준점 ${HYBRID_THRESHOLD}, 이전 ${MINIMUM_SIMILARITY})`);
    console.log(
      `무관한 질문 걸러냄: ${rejectedCount}/${rejection.length} (이전 ${rejection.filter((row) => row.rejectedByOldThreshold).length}/${rejection.length})`,
    );
    console.log(`관련 질문 통과: ${keptInScope}/${inScopeTopScores.length}`);
    console.log(
      `관련 질문 1위 점수: 최소 ${inScopeTopScores[0]} · 중앙값 ${inScopeTopScores[Math.floor(inScopeTopScores.length / 2)]}`,
    );
    console.log(
      `무관한 질문 1위 점수: 최소 ${outScopeTopScores[0]} · 최대 ${outScopeTopScores[outScopeTopScores.length - 1]}`,
    );
    for (const row of rejection) {
      console.log(`- ${row.rejected ? '거름' : '통과'} ${row.topScore} ${row.question} → ${row.topSource}`);
    }
  }

  // 기준점 후보별: 관련 질문을 얼마나 살리고 무관한 질문을 얼마나 거르는지
  console.log('\n## 기준점 후보 비교');
  console.log('기준점 | 관련 질문 통과 | 무관한 질문 거름');
  const sweep = [];
  for (let t = 0.55; t <= 0.701; t += 0.01) {
    const kept = inScopeTopScores.filter((value) => value >= t).length;
    const rejected = outScopeTopScores.filter((value) => value < t).length;
    sweep.push({threshold: Number(t.toFixed(2)), kept, rejected});
    console.log(`${t.toFixed(2)}   | ${kept}/${inScopeTopScores.length}          | ${rejected}/${outScopeTopScores.length}`);
  }

  console.log('\n## Hybrid 검색이 Top-3에서 놓친 질문');
  for (const row of methods.hybrid.filter((r) => !r.hit3)) {
    console.log(`- ${row.id} [${row.type}] ${row.question}`);
    console.log(`    정답: ${row.expected.join(', ')} · 정답 순위: ${row.rank ?? '10위 밖'}`);
    console.log(`    Top-3: ${row.top3.join(', ') || '(임계값 0.35 이상 없음)'}`);
  }

  const output = {
    evaluatedAt: new Date().toISOString(),
    vectorIndexGeneratedAt: vectorIndex.generatedAt,
    chunks: vectorIndex.chunks.length,
    settings: {hybrid: HYBRID_SEARCH_DEFAULTS, embeddingBaseline: {topK: RETRIEVAL_TOP_K, minimumSimilarity: MINIMUM_SIMILARITY}, mrrDepth: MRR_DEPTH},
    thresholdSweep: sweep,
    summary: Object.fromEntries(
      Object.entries(methods).map(([name, rows]) => [
        name,
        {
          all: summarize(rows),
          semantic: summarize(rows.filter((r) => r.type === 'semantic')),
          keyword: summarize(rows.filter((r) => r.type === 'keyword')),
        },
      ]),
    ),
    outOfScope: {
      rejected: rejection.filter((row) => row.rejected).length,
      total: rejection.length,
      inScopeTopScoreMin: inScopeTopScores[0] ?? null,
      outOfScopeTopScoreMax: outScopeTopScores[outScopeTopScores.length - 1] ?? null,
      details: rejection,
    },
    details: methods,
  };
  await fs.mkdir(path.dirname(resultPath), {recursive: true});
  await fs.writeFile(resultPath, `${JSON.stringify(output, null, 2)}\n`);
  console.log(`\n결과 저장: ${path.relative(projectRoot, resultPath)}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
