export interface SearchDoc {
  id: string;
  title: string;
  path: string;
  category: string;
  source: string;
  content: string;
  excerpt: string;
}

export interface SearchResult extends SearchDoc {
  score: number;
  matchedKeywords: string[];
}

export interface AskRequest {
  question: string;
  docs?: Array<Pick<SearchDoc, 'id' | 'title' | 'path' | 'excerpt' | 'content'>>;
  password?: string;
}

export interface AnswerSource {
  id: string;
  title: string;
  path: string;
  excerpt?: string;
  score?: number;
  chunkIndex?: number;
}

export interface AskResponse {
  answer: string;
  sources: AnswerSource[];
  provider: 'gemini' | 'mock';
  finishReason?: string;
  retrieval: {
    type: 'hybrid-static-index' | 'embedding-static-index' | 'keyword-client-fallback';
    topK: number;
  };
}

export interface ApiErrorResponse {
  error: string;
}
