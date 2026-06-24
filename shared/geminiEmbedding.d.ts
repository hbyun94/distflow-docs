export const GEMINI_EMBEDDING_MODEL: string;
export const GEMINI_EMBEDDING_DIMENSIONS: number;

export class GeminiEmbeddingError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number);
}

export type GeminiEmbeddingTaskType =
  | 'RETRIEVAL_DOCUMENT'
  | 'RETRIEVAL_QUERY'
  | 'QUESTION_ANSWERING';

export interface EmbedTextOptions {
  apiKey: string;
  text: string;
  taskType: GeminiEmbeddingTaskType;
  title?: string;
  fetcher?: typeof fetch;
}

export interface EmbedTextsOptions {
  apiKey: string;
  inputs: Array<{text: string; title?: string}>;
  taskType: GeminiEmbeddingTaskType;
  fetcher?: typeof fetch;
  batchSize?: number;
}

export function embedText(options: EmbedTextOptions): Promise<number[]>;
export function embedTexts(options: EmbedTextsOptions): Promise<number[][]>;
