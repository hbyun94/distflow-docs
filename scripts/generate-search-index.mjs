import {promises as fs} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docsRoot = path.join(projectRoot, 'docs');
const outputPath = path.join(projectRoot, 'static', 'search-index.json');

async function collectMarkdownFiles(directory) {
  const entries = await fs.readdir(directory, {withFileTypes: true});
  const files = await Promise.all(
    entries.map(async (entry) => {
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) return collectMarkdownFiles(entryPath);
      return /\.(md|mdx)$/i.test(entry.name) ? [entryPath] : [];
    }),
  );
  return files.flat();
}

function parseFrontmatter(markdown) {
  if (!markdown.startsWith('---')) return {attributes: {}, body: markdown};
  const end = markdown.indexOf('\n---', 3);
  if (end === -1) return {attributes: {}, body: markdown};

  const attributes = {};
  for (const line of markdown.slice(3, end).trim().split(/\r?\n/)) {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!match) continue;
    const [, key, value] = match;
    attributes[key] = value.trim().replace(/^(['"])(.*)\1$/, '$2');
  }
  return {attributes, body: markdown.slice(end + 4)};
}

function simplifyMarkdown(markdown) {
  return markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[|*_~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function createExcerpt(content, description) {
  const source = simplifyMarkdown(description || content);
  return source.length > 180 ? `${source.slice(0, 177).trimEnd()}...` : source;
}

function titleFromFilename(filePath) {
  return path
    .basename(filePath, path.extname(filePath))
    .split(/[-_]/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function toSearchDocument(filePath, markdown) {
  const relativePath = path.relative(docsRoot, filePath).replaceAll(path.sep, '/');
  const id = relativePath.replace(/\.(md|mdx)$/i, '');
  const {attributes, body} = parseFrontmatter(markdown);
  const content = simplifyMarkdown(body);

  return {
    id,
    title:
      attributes.title ||
      body.match(/^\s*#\s+(.+)$/m)?.[1]?.trim() ||
      titleFromFilename(filePath),
    path: `/docs/${id}`,
    category: id.includes('/') ? id.split('/')[0] : 'docs',
    source: relativePath,
    content,
    excerpt: createExcerpt(content, attributes.description),
  };
}

const files = (await collectMarkdownFiles(docsRoot)).sort();
const documents = await Promise.all(
  files.map(async (filePath) => toSearchDocument(filePath, await fs.readFile(filePath, 'utf8'))),
);

await fs.mkdir(path.dirname(outputPath), {recursive: true});
await fs.writeFile(outputPath, `${JSON.stringify(documents, null, 2)}\n`, 'utf8');
console.log(`Generated ${documents.length} documents at ${path.relative(projectRoot, outputPath)}.`);
