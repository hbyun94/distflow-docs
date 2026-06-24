import {
  GEMINI_EMBEDDING_MODEL,
  embedText,
} from '../../shared/geminiEmbedding.js';

export {GEMINI_EMBEDDING_MODEL};

export interface EmbeddingProvider {
  embedQuestion(question: string): Promise<number[]>;
}

export function createGeminiEmbeddingProvider(
  apiKey: string,
  fetcher: typeof fetch = fetch,
): EmbeddingProvider {
  return {
    embedQuestion(question) {
      return embedText({
        apiKey,
        text: question,
        taskType: 'QUESTION_ANSWERING',
        fetcher,
      });
    },
  };
}
