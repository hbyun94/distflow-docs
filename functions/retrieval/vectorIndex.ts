import type {Env, VectorIndexFile} from '../types';

let cachedIndex: Promise<VectorIndexFile> | undefined;

function isVectorIndexFile(value: unknown): value is VectorIndexFile {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<VectorIndexFile>;
  return (
    typeof candidate.model === 'string' &&
    typeof candidate.dimensions === 'number' &&
    Array.isArray(candidate.chunks)
  );
}

export async function loadVectorIndex(request: Request, env: Env): Promise<VectorIndexFile> {
  if (!cachedIndex) {
    cachedIndex = (async () => {
      const indexUrl = new URL('/vector-index.json', request.url);
      const indexRequest = new Request(indexUrl, {
        headers: {Accept: 'application/json'},
      });
      const response = env.ASSETS
        ? await env.ASSETS.fetch(indexRequest)
        : await fetch(indexRequest);

      if (!response.ok) {
        throw new Error(`vector-index.json을 불러오지 못했습니다 (${response.status}).`);
      }

      const data = (await response.json()) as unknown;
      if (!isVectorIndexFile(data) || data.chunks.length === 0) {
        throw new Error('vector-index.json 형식이 올바르지 않거나 chunk가 없습니다.');
      }
      return data;
    })().catch((error) => {
      cachedIndex = undefined;
      throw error;
    });
  }

  return cachedIndex;
}

export function clearVectorIndexCache(): void {
  cachedIndex = undefined;
}
