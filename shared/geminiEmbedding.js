const GEMINI_EMBEDDING_MODEL = 'gemini-embedding-001';
const GEMINI_EMBEDDING_DIMENSIONS = 768;

const API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';
const MODEL_RESOURCE = `models/${GEMINI_EMBEDDING_MODEL}`;

class GeminiEmbeddingError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'GeminiEmbeddingError';
    this.status = status;
  }
}

function normalizeEmbedding(values) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new GeminiEmbeddingError('Gemini embedding 응답에 벡터가 없습니다.');
  }
  const vector = values.map((value) => Number(value));
  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (!Number.isFinite(norm) || norm === 0) {
    throw new GeminiEmbeddingError('Gemini embedding 벡터를 정규화할 수 없습니다.');
  }
  return vector.map((value) => value / norm);
}

function createEmbedRequest(text, taskType, title) {
  return {
    model: MODEL_RESOURCE,
    content: {parts: [{text}]},
    embedContentConfig: {
      taskType,
      outputDimensionality: GEMINI_EMBEDDING_DIMENSIONS,
      autoTruncate: true,
      ...(title ? {title} : {}),
    },
  };
}

async function parseError(response) {
  const body = await response.text();
  return `Gemini Embedding API 요청 실패 (${response.status}): ${body.slice(0, 500)}`;
}

async function embedText({apiKey, text, taskType, title, fetcher = fetch}) {
  if (!apiKey) {
    throw new GeminiEmbeddingError('GEMINI_API_KEY가 설정되지 않았습니다.');
  }
  const response = await fetcher(
    `${API_BASE_URL}/models/${GEMINI_EMBEDDING_MODEL}:embedContent`,
    {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'x-goog-api-key': apiKey},
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify(createEmbedRequest(text, taskType, title)),
    },
  );
  if (!response.ok) {
    throw new GeminiEmbeddingError(await parseError(response), response.status);
  }
  const data = await response.json();
  return normalizeEmbedding(data.embedding?.values);
}

async function embedTexts({
  apiKey,
  inputs,
  taskType,
  fetcher = fetch,
  batchSize = 20,
}) {
  if (!apiKey) {
    throw new GeminiEmbeddingError('GEMINI_API_KEY가 설정되지 않았습니다.');
  }
  const embeddings = [];
  for (let offset = 0; offset < inputs.length; offset += batchSize) {
    const batch = inputs.slice(offset, offset + batchSize);
    const response = await fetcher(
      `${API_BASE_URL}/models/${GEMINI_EMBEDDING_MODEL}:batchEmbedContents`,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/json', 'x-goog-api-key': apiKey},
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({
          requests: batch.map((input) =>
            createEmbedRequest(input.text, taskType, input.title),
          ),
        }),
      },
    );
    if (!response.ok) {
      throw new GeminiEmbeddingError(await parseError(response), response.status);
    }
    const data = await response.json();
    if (!Array.isArray(data.embeddings) || data.embeddings.length !== batch.length) {
      throw new GeminiEmbeddingError('Gemini batch embedding 응답 수가 요청 수와 다릅니다.');
    }
    embeddings.push(
      ...data.embeddings.map((embedding) => normalizeEmbedding(embedding.values)),
    );
  }
  return embeddings;
}

module.exports = {
  GEMINI_EMBEDDING_MODEL,
  GEMINI_EMBEDDING_DIMENSIONS,
  GeminiEmbeddingError,
  embedText,
  embedTexts,
};
