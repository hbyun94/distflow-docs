export interface SearchDocReference {
  id: string;
  title: string;
  path: string;
  excerpt?: string;
  content?: string;
  score?: number;
  chunkIndex?: number;
}

export interface AskRequest {
  question: string;
  docs?: SearchDocReference[];
  password?: string;
}

export interface AnswerSource
  extends Pick<SearchDocReference, 'id' | 'title' | 'path' | 'excerpt' | 'score' | 'chunkIndex'> {}

export interface RetrievalInfo {
  type: 'hybrid-static-index' | 'embedding-static-index' | 'keyword-client-fallback';
  topK: number;
}

export interface AskResponse {
  answer: string;
  sources: AnswerSource[];
  provider: 'gemini' | 'mock';
  finishReason?: string;
  retrieval: RetrievalInfo;
}

export interface VectorChunk {
  id: string;
  title: string;
  path: string;
  category: string;
  source: string;
  chunkIndex: number;
  content: string;
  excerpt: string;
  keywords: string[];
  contentHash?: string;
  embedding: number[];
}

export interface VectorSearchResult extends VectorChunk {
  score: number;
}

export interface VectorIndexFile {
  model: string;
  dimensions: number;
  generatedAt: string;
  chunks: VectorChunk[];
}

export interface AssetFetcher {
  fetch(input: Request): Promise<Response>;
}

export interface Env {
  RAG_PASSWORD?: string;
  GEMINI_API_KEY?: string;
  ASSETS?: AssetFetcher;
}
