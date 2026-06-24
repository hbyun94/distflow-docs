import type {AnswerProvider} from './types';

export const mockProvider: AnswerProvider = {
  async answer({question, docs}) {
    const safeDocs = docs || [];
    const titles = safeDocs.map((doc) => `「${doc.title}」`).join(', ');
    return {
      answer:
        `질문: ${question}\n\n` +
        `${titles || '선택된 문서'} 문서를 바탕으로 답변을 준비했습니다. ` +
        '현재는 데모 응답이며, 추후 LLM API와 연결됩니다.',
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
