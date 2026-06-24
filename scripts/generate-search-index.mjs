import {promises as fs} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {
  collectMarkdownFiles,
  createExcerpt,
  getDocumentMetadata,
  simplifyMarkdown,
} from './lib/document-utils.mjs';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docsRoot = path.join(projectRoot, 'docs');
const outputPath = path.join(projectRoot, 'static', 'search-index.json');

function toSearchDocument(filePath, markdown) {
  const metadata = getDocumentMetadata(docsRoot, filePath, markdown);
  const content = simplifyMarkdown(metadata.body);

  return {
    id: metadata.id,
    title: metadata.title,
    path: metadata.path,
    category: metadata.category,
    source: metadata.source,
    content,
    excerpt: createExcerpt(content, metadata.description),
  };
}

const files = (await collectMarkdownFiles(docsRoot)).sort();
const documents = await Promise.all(
  files.map(async (filePath) => toSearchDocument(filePath, await fs.readFile(filePath, 'utf8'))),
);

await fs.mkdir(path.dirname(outputPath), {recursive: true});
await fs.writeFile(outputPath, `${JSON.stringify(documents, null, 2)}\n`, 'utf8');
console.log(`Generated ${documents.length} documents at ${path.relative(projectRoot, outputPath)}.`);
