import {promises as fs} from 'node:fs';
import path from 'node:path';

export async function collectMarkdownFiles(directory) {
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

export function parseFrontmatter(markdown) {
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

export function simplifyMarkdown(markdown) {
  return markdown
    .replace(/```([\s\S]*?)```/g, '$1')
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

export function createExcerpt(content, description) {
  const source = simplifyMarkdown(description || content);
  return source.length > 180 ? `${source.slice(0, 177).trimEnd()}...` : source;
}

export function titleFromFilename(filePath) {
  return path
    .basename(filePath, path.extname(filePath))
    .split(/[-_]/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

export function parseKeywords(value) {
  if (!value) return [];
  return [
    ...new Set(
      value
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map((keyword) => keyword.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean),
    ),
  ];
}

export function getDocumentMetadata(docsRoot, filePath, markdown) {
  const relativePath = path.relative(docsRoot, filePath).replaceAll(path.sep, '/');
  const id = relativePath.replace(/\.(md|mdx)$/i, '');
  const {attributes, body} = parseFrontmatter(markdown);
  const title =
    attributes.title ||
    body.match(/^\s*#\s+(.+)$/m)?.[1]?.trim() ||
    titleFromFilename(filePath);

  return {
    id,
    title,
    path: `/docs/${id}`,
    category: attributes.category || (id.includes('/') ? id.split('/')[0] : 'docs'),
    source: relativePath,
    description: attributes.description || '',
    keywords: parseKeywords(attributes.keywords),
    body,
  };
}
