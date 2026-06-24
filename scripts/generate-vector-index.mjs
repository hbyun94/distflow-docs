import {promises as fs} from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_MODEL,
  embedTexts,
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
const MIN_CHUNK_LENGTH = 250;
const TARGET_CHUNK_LENGTH = 1100;
const MAX_CHUNK_LENGTH = 1400;
const CHUNK_OVERLAP = 120;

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

export async function buildVectorChunks() {
  const files = (await collectMarkdownFiles(docsRoot)).sort();
  const chunks = [];

  for (const filePath of files) {
    const markdown = await fs.readFile(filePath, 'utf8');
    const metadata = getDocumentMetadata(docsRoot, filePath, markdown);
    const documentChunks = createDocumentChunks(metadata.body);
    const keywords = deriveKeywords(metadata);

    documentChunks.forEach((content, chunkIndex) => {
      chunks.push({
        id: `${metadata.id}-${String(chunkIndex + 1).padStart(3, '0')}`,
        title: metadata.title,
        path: metadata.path,
        category: metadata.category,
        source: metadata.source,
        chunkIndex,
        content,
        excerpt: createExcerpt(content, chunkIndex === 0 ? metadata.description : ''),
        keywords,
      });
    });
  }

  return chunks;
}

export async function generateVectorIndex({apiKey, embedder = embedTexts} = {}) {
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY가 설정되지 않았습니다. .env 또는 .dev.vars에 키를 설정한 뒤 다시 실행하세요.',
    );
  }

  const chunks = await buildVectorChunks();
  console.log(`${chunks.length}개 문서 chunk의 embedding을 생성합니다.`);

  const embeddings = await embedder({
    apiKey,
    taskType: 'RETRIEVAL_DOCUMENT',
    inputs: chunks.map((chunk) => ({
      title: chunk.title,
      text: [
        `제목: ${chunk.title}`,
        `카테고리: ${chunk.category}`,
        `키워드: ${chunk.keywords.join(', ')}`,
        `내용: ${chunk.content}`,
      ].join('\n'),
    })),
  });

  const vectorIndex = {
    model: GEMINI_EMBEDDING_MODEL,
    dimensions: GEMINI_EMBEDDING_DIMENSIONS,
    generatedAt: new Date().toISOString(),
    chunks: chunks.map((chunk, index) => ({
      ...chunk,
      embedding: embeddings[index],
    })),
  };

  await fs.mkdir(path.dirname(outputPath), {recursive: true});
  await fs.writeFile(outputPath, `${JSON.stringify(vectorIndex)}\n`, 'utf8');
  console.log(
    `Generated ${vectorIndex.chunks.length} chunks at ${path.relative(projectRoot, outputPath)}.`,
  );
  return vectorIndex;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await loadLocalEnv();
  try {
    await generateVectorIndex({apiKey: process.env.GEMINI_API_KEY});
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
