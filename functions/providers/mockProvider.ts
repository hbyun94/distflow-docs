import type {AnswerProvider} from './types';

export const mockProvider: AnswerProvider = {
  async answer({question, docs}) {
    const safeDocs = docs || [];
    const titles = safeDocs.map((doc) => `「${doc.title}」`).join(', ');
    return {
      answer:
        `질문: ${question}\n\n` +
        `${titles || '선택된 문서'} 문서를 바탕으로 답변을 준비했습니다. ` +
        'GEMINI_API_KEY가 설정되지 않아 문서 목록만 반환하는 기본 응답입니다.',
      sources: safeDocs.map(({id, title, path, excerpt}) => ({
        id,
        title,
        path,
        excerpt,
      })),
      provider: 'mock',
      finishReason: 'STOP',
      retrieval: {
        type: 'keyword-client-fallback',
        topK: safeDocs.length,
      },
    };
  },
};
