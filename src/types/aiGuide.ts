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
  docs: Array<Pick<SearchDoc, 'id' | 'title' | 'path' | 'excerpt'>>;
  password?: string;
}

export interface AskResponse {
  answer: string;
  sources: Array<Pick<SearchDoc, 'id' | 'title' | 'path'>>;
  provider: 'mock';
}

export interface ApiErrorResponse {
  error: string;
}
