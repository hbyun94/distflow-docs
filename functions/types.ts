export interface SearchDocReference {
  id: string;
  title: string;
  path: string;
  excerpt?: string;
  content?: string;
}

export interface AskRequest {
  question: string;
  docs: SearchDocReference[];
  password?: string;
}

export interface AskResponse {
  answer: string;
  sources: Array<Pick<SearchDocReference, 'id' | 'title' | 'path'>>;
  provider: 'gemini' | 'mock';
}

export interface Env {
  RAG_PASSWORD?: string;
  GEMINI_API_KEY?: string;
}
