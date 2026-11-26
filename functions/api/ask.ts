import {createGeminiProvider} from '../providers/geminiProvider';
import {
  GEMINI_EMBEDDING_MODEL,
  createGeminiEmbeddingProvider,
} from '../providers/geminiEmbeddingProvider';
import {mockProvider} from '../providers/mockProvider';
import {HYBRID_SEARCH_DEFAULTS, hybridSearch} from '../retrieval/hybridSearch';
import {loadVectorIndex} from '../retrieval/vectorIndex';
import type {AskRequest, Env, VectorSearchResult} from '../types';

interface PagesFunctionContext {
  request: Request;
  env: Env;
}

const OUT_OF_SCOPE_MESSAGE =
  'DistFlow 문서에서 관련 내용을 찾지 못했습니다. 주문, 재고, 창고, 배송, 정산, 시스템 연동처럼 유통 시스템에 관한 질문을 입력해 주세요.';

function json(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function generateKeywordFallbackAnswer(
  question: string,
  clientDocs: NonNullable<AskRequest['docs']>,
  apiKey: string,
): Promise<Response> {
  const fallbackResponse = await createGeminiProvider(apiKey).answer({
    question,
    docs: clientDocs,
  });
  return json({
    ...fallbackResponse,
    retrieval: {
      type: 'keyword-client-fallback',
      topK: clientDocs.length,
    },
  });
}

export async function onRequestPost({request, env}: PagesFunctionContext): Promise<Response> {
  if (!(request.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
    return json({error: 'JSON 형식의 요청만 지원합니다.'}, 415);
  }

  let body: AskRequest;
  try {
    body = (await request.json()) as AskRequest;
  } catch {
    return json({error: '요청 본문을 확인해 주세요.'}, 400);
  }

  if (env.RAG_PASSWORD && body.password !== env.RAG_PASSWORD) {
    return json({error: '비밀번호가 올바르지 않습니다.'}, 401);
  }
  if (typeof body.question !== 'string' || body.question.trim().length === 0) {
    return json({error: '질문을 입력해 주세요.'}, 400);
  }
  const question = body.question.trim().slice(0, 2000);
  const clientDocs = Array.isArray(body.docs)
    ? body.docs.slice(0, 3).map((doc) => ({
        id: String(doc.id || '').slice(0, 200),
        title: String(doc.title || '').slice(0, 300),
        path: String(doc.path || '').slice(0, 500),
        excerpt: String(doc.excerpt || '').slice(0, 1000),
        content: String(doc.content || '').slice(0, 2500),
      }))
    : [];

  if (!env.GEMINI_API_KEY) {
    if (clientDocs.length === 0) {
      return json(
        {error: 'GEMINI_API_KEY가 설정되지 않았고 fallback 문서도 없습니다.'},
        503,
      );
    }
    const fallback = await mockProvider.answer({question, docs: clientDocs});
    return json({
      ...fallback,
      answer:
        'GEMINI_API_KEY가 설정되지 않아 mock 응답을 사용합니다.\n\n' +
        fallback.answer,
    });
  }

  let relatedChunks: VectorSearchResult[];
  try {
    const vectorIndex = await loadVectorIndex(request, env);
    if (vectorIndex.model !== GEMINI_EMBEDDING_MODEL) {
      throw new Error(
        `Embedding 모델이 다릅니다: index=${vectorIndex.model}, query=${GEMINI_EMBEDDING_MODEL}`,
      );
    }
    const questionEmbedding = await createGeminiEmbeddingProvider(
      env.GEMINI_API_KEY,
    ).embedQuestion(question);

    if (vectorIndex.dimensions !== questionEmbedding.length) {
      throw new Error(
        `Embedding 차원이 다릅니다: index=${vectorIndex.dimensions}, query=${questionEmbedding.length}`,
      );
    }

    // 임베딩 + 키워드 하이브리드 검색. 임베딩 최고 유사도가 기준점 미만이면 문서와 무관한 질문으로 본다.
    relatedChunks = hybridSearch(vectorIndex.chunks, questionEmbedding, question).results;
  } catch (error) {
    console.error(
      'Embedding retrieval failed:',
      error instanceof Error ? error.message : String(error),
    );
    if (clientDocs.length > 0) {
      try {
        return await generateKeywordFallbackAnswer(
          question,
          clientDocs,
          env.GEMINI_API_KEY,
        );
      } catch (fallbackError) {
        console.error(
          'Keyword fallback answer generation failed:',
          fallbackError instanceof Error ? fallbackError.message : String(fallbackError),
        );
      }
    }
    return json(
      {error: '벡터 검색 인덱스를 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.'},
      503,
    );
  }

  if (relatedChunks.length === 0) {
    return json({error: OUT_OF_SCOPE_MESSAGE}, 404);
  }

  try {
    const answerRequest: AskRequest = {
      question,
      docs: relatedChunks.map(
        ({id, title, path, excerpt, content, score, chunkIndex}) => ({
          id,
          title,
          path,
          excerpt,
          content: content.slice(0, 2500),
          score: Number(score.toFixed(4)),
          chunkIndex,
        }),
      ),
    };

    const answer = await createGeminiProvider(env.GEMINI_API_KEY).answer(answerRequest);
    return json({
      ...answer,
      retrieval: {type: 'hybrid-static-index', topK: HYBRID_SEARCH_DEFAULTS.topK},
    });
  } catch (error) {
    console.error(
      'Gemini answer generation failed:',
      error instanceof Error ? error.message : String(error),
    );
    return json(
      {error: 'AI 답변을 생성하지 못했습니다. 잠시 후 다시 시도해 주세요.'},
      502,
    );
  }
}

export function onRequest(): Response {
  return json({error: 'POST 요청만 지원합니다.'}, 405);
}
