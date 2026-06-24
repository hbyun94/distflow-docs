import {createGeminiProvider} from '../providers/geminiProvider';
import {mockProvider} from '../providers/mockProvider';
import type {AskRequest, Env} from '../types';

interface PagesFunctionContext {
  request: Request;
  env: Env;
}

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
  if (!Array.isArray(body.docs) || body.docs.length === 0) {
    return json({error: '관련 문서를 먼저 선택해 주세요.'}, 400);
  }

  const safeRequest: AskRequest = {
    question: body.question.trim().slice(0, 2000),
    docs: body.docs.slice(0, 3).map((doc) => ({
      id: String(doc.id || '').slice(0, 200),
      title: String(doc.title || '').slice(0, 300),
      path: String(doc.path || '').slice(0, 500),
      excerpt: String(doc.excerpt || '').slice(0, 1000),
      content: String(doc.content || '').slice(0, 2500),
    })),
  };

  if (!env.GEMINI_API_KEY) {
    const fallback = await mockProvider.answer(safeRequest);
    return json({
      ...fallback,
      answer:
        'GEMINI_API_KEY가 설정되지 않아 mock 응답을 사용합니다.\n\n' +
        fallback.answer,
    });
  }

  try {
    return json(await createGeminiProvider(env.GEMINI_API_KEY).answer(safeRequest));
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
