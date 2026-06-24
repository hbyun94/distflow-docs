import {promises as fs} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
  embedText,
} from '../shared/geminiEmbedding.js';
import {
  collectMarkdownFiles,
  createExcerpt,
  getDocumentMetadata,
  simplifyMarkdown,
} from './lib/document-utils.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docsRoot = path.join(projectRoot, 'docs');
const outputPath = path.join(projectRoot, 'static', 'vector-index.json');
const partialOutputPath = path.join(projectRoot, 'static', 'vector-index.partial.json');
export const MIN_CHUNK_LENGTH = 400;
export const TARGET_CHUNK_LENGTH = 1900;
export const MAX_CHUNK_LENGTH = 2400;
export const CHUNK_OVERLAP = 180;
export const EMBEDDING_REQUEST_DELAY_MS = 5000;
export const RATE_LIMIT_RETRY_DELAYS_MS = [5000, 15000, 30000, 60000];

async function loadLocalEnv() {
  for (const filename of ['.env', '.dev.vars']) {
    const envPath = path.join(projectRoot, filename);
    try {
      const content = await fs.readFile(envPath, 'utf8');
      for (const line of content.split(/\r?\n/)) {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
        if (!match || process.env[match[1]]) continue;
        process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

function splitLongText(text) {
  const chunks = [];
  let cursor = 0;

  while (cursor < text.length) {
    const remaining = text.slice(cursor);
    if (remaining.length <= MAX_CHUNK_LENGTH) {
      chunks.push(remaining.trim());
      break;
    }

    const window = remaining.slice(0, MAX_CHUNK_LENGTH);
    const boundary = Math.max(
      window.lastIndexOf('. '),
      window.lastIndexOf('다. '),
      window.lastIndexOf('? '),
      window.lastIndexOf('! '),
      window.lastIndexOf(' '),
    );
    const cut = boundary >= TARGET_CHUNK_LENGTH ? boundary + 1 : MAX_CHUNK_LENGTH;
    chunks.push(remaining.slice(0, cut).trim());
    cursor += Math.max(cut - CHUNK_OVERLAP, 1);
  }

  return chunks.filter(Boolean);
}

function splitHeadingSections(markdown) {
  const sections = [];
  let heading = '';
  let lines = [];

  function flush() {
    const content = simplifyMarkdown(lines.join('\n'));
    if (content) sections.push([heading, content].filter(Boolean).join('\n'));
    lines = [];
  }

  for (const line of markdown.split(/\r?\n/)) {
    const match = line.match(/^\s*#{1,6}\s+(.+)$/);
    if (match) {
      flush();
      heading = match[1].trim();
    } else {
      lines.push(line);
    }
  }
  flush();
  return sections;
}

export function createDocumentChunks(body) {
  const sections = splitHeadingSections(body);
  const chunks = [];
  let buffer = '';

  function pushBuffer() {
    if (!buffer) return;
    chunks.push(...splitLongText(buffer));
    buffer = '';
  }

  for (const section of sections) {
    const combined = [buffer, section].filter(Boolean).join('\n\n');
    if (combined.length <= MAX_CHUNK_LENGTH) {
      buffer = combined;
      continue;
    }

    if (buffer.length >= MIN_CHUNK_LENGTH) pushBuffer();
    buffer = section;
    if (buffer.length > MAX_CHUNK_LENGTH) pushBuffer();
  }
  pushBuffer();

  if (chunks.length > 1 && chunks.at(-1).length < MIN_CHUNK_LENGTH) {
    const last = chunks.pop();
    const previous = chunks.pop();
    chunks.push(...splitLongText(`${previous}\n\n${last}`));
  }

  return chunks.filter((chunk) => chunk.length >= MIN_CHUNK_LENGTH);
}

function deriveKeywords(metadata) {
  return [
    ...new Set([
      ...metadata.keywords,
      metadata.category,
      ...metadata.title.split(/[^\p{L}\p{N}]+/gu).filter((word) => word.length >= 2),
    ]),
  ];
}

function createContentHash(id, content) {
  return createHash('sha256').update(`${id}\0${content}`).digest('hex');
}

export async function buildVectorChunks() {
  const files = (await collectMarkdownFiles(docsRoot)).sort();
  const chunks = [];

  for (const filePath of files) {
    const markdown = await fs.readFile(filePath, 'utf8');
    const metadata = getDocumentMetadata(docsRoot, filePath, markdown);
    const documentChunks = createDocumentChunks(metadata.body);
    const keywords = deriveKeywords(metadata);

    documentChunks.forEach((content, chunkIndex) => {
      const id = `${metadata.id}-${String(chunkIndex + 1).padStart(3, '0')}`;
      chunks.push({
        id,
        title: metadata.title,
        path: metadata.path,
        category: metadata.category,
        source: metadata.source,
        chunkIndex,
        content,
        excerpt: createExcerpt(content, chunkIndex === 0 ? metadata.description : ''),
        keywords,
        contentHash: createContentHash(id, content),
      });
    });
  }

  return chunks;
}

async function readVectorIndex(filePath) {
  try {
    const data = JSON.parse(await fs.readFile(filePath, 'utf8'));
    if (
      data.model !== GEMINI_EMBEDDING_MODEL ||
      data.dimensions !== GEMINI_EMBEDDING_DIMENSIONS ||
      !Array.isArray(data.chunks)
    ) {
      return undefined;
    }
    return data;
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return undefined;
    throw error;
  }
}

function createEmbeddingCache(...indexes) {
  const cache = new Map();
  for (const index of indexes) {
    for (const chunk of index?.chunks || []) {
      const contentHash =
        typeof chunk.contentHash === 'string'
          ? chunk.contentHash
          : typeof chunk.id === 'string' && typeof chunk.content === 'string'
            ? createContentHash(chunk.id, chunk.content)
            : undefined;
      if (
        typeof chunk.id === 'string' &&
        typeof contentHash === 'string' &&
        Array.isArray(chunk.embedding) &&
        chunk.embedding.length === GEMINI_EMBEDDING_DIMENSIONS
      ) {
        cache.set(`${chunk.id}:${contentHash}`, chunk.embedding);
      }
    }
  }
  return cache;
}

function createIndexFile(chunks) {
  return {
    model: GEMINI_EMBEDDING_MODEL,
    dimensions: GEMINI_EMBEDDING_DIMENSIONS,
    generatedAt: new Date().toISOString(),
    chunks,
  };
}

async function writeJson(filePath, data) {
  await fs.mkdir(path.dirname(filePath), {recursive: true});
  await fs.writeFile(filePath, `${JSON.stringify(data)}\n`, 'utf8');
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function embedWithRetry({
  apiKey,
  chunk,
  embedder,
  retryDelays,
  sleeper,
}) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await embedder({
        apiKey,
        taskType: 'RETRIEVAL_DOCUMENT',
        title: chunk.title,
        text: [
          `제목: ${chunk.title}`,
          `카테고리: ${chunk.category}`,
          `키워드: ${chunk.keywords.join(', ')}`,
          `내용: ${chunk.content}`,
        ].join('\n'),
      });
    } catch (error) {
      const retryDelay = retryDelays[attempt];
      if (error?.status !== 429 || retryDelay === undefined) throw error;

      console.warn(
        `429 quota 제한 감지. ${Math.round(retryDelay / 1000)}초 후 재시도 ` +
          `(${attempt + 1}/${retryDelays.length})`,
      );
      await sleeper(retryDelay);
    }
  }
}

export async function generateVectorIndex({
  apiKey,
  embedder = embedText,
  requestDelayMs = EMBEDDING_REQUEST_DELAY_MS,
  retryDelays = RATE_LIMIT_RETRY_DELAYS_MS,
  sleeper = sleep,
  indexOutputPath = outputPath,
  checkpointPath = partialOutputPath,
} = {}) {
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY가 설정되지 않았습니다. .env 또는 .dev.vars에 키를 설정한 뒤 다시 실행하세요.',
    );
  }

  const chunks = await buildVectorChunks();
  const [existingIndex, partialIndex] = await Promise.all([
    readVectorIndex(indexOutputPath),
    readVectorIndex(checkpointPath),
  ]);
  const embeddingCache = createEmbeddingCache(existingIndex, partialIndex);
  const completedChunks = [];
  let createdCount = 0;
  let reusedCount = 0;

  console.log(
    `${chunks.length}개 문서 chunk를 처리합니다. ` +
      `요청 간격 ${requestDelayMs / 1000}초, 최대 재시도 ${retryDelays.length}회.`,
  );

  for (let index = 0; index < chunks.length; index += 1) {
    const chunk = chunks[index];
    const progress = `${index + 1}/${chunks.length}`;
    const cachedEmbedding = embeddingCache.get(`${chunk.id}:${chunk.contentHash}`);

    if (cachedEmbedding) {
      reusedCount += 1;
      completedChunks.push({...chunk, embedding: cachedEmbedding});
      console.log(`${progress} 기존 embedding 재사용`);
      continue;
    }

    if (createdCount > 0 && requestDelayMs > 0) {
      console.log(`${progress} 요청 전 ${requestDelayMs / 1000}초 대기`);
      await sleeper(requestDelayMs);
    }

    console.log(`${progress} embedding 생성 중`);
    const embedding = await embedWithRetry({
      apiKey,
      chunk,
      embedder,
      retryDelays,
      sleeper,
    });
    if (embedding.length !== GEMINI_EMBEDDING_DIMENSIONS) {
      throw new Error(
        `Embedding 차원이 올바르지 않습니다: ` +
          `expected=${GEMINI_EMBEDDING_DIMENSIONS}, actual=${embedding.length}`,
      );
    }
    createdCount += 1;
    completedChunks.push({...chunk, embedding});

    await writeJson(checkpointPath, createIndexFile(completedChunks));
    console.log(`${progress} 완료 · partial 저장`);
  }

  const vectorIndex = createIndexFile(completedChunks);
  await writeJson(indexOutputPath, vectorIndex);
  await fs.rm(checkpointPath, {force: true});
  console.log(
    `Generated ${vectorIndex.chunks.length} chunks at ` +
      `${path.relative(projectRoot, indexOutputPath)}. ` +
      `새로 생성 ${createdCount}개, 재사용 ${reusedCount}개.`,
  );
  return vectorIndex;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await loadLocalEnv();
  try {
    const configuredDelay = Number(process.env.VECTOR_EMBEDDING_DELAY_MS);
    await generateVectorIndex({
      apiKey: process.env.GEMINI_API_KEY,
      requestDelayMs:
        Number.isFinite(configuredDelay) && configuredDelay >= 0
          ? configuredDelay
          : EMBEDDING_REQUEST_DELAY_MS,
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
