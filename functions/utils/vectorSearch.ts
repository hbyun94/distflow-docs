import type {VectorChunk, VectorSearchResult} from '../types';

export function cosineSimilarity(left: number[], right: number[]): number {
  if (left.length === 0 || left.length !== right.length) return 0;

  let dotProduct = 0;
  let leftNorm = 0;
  let rightNorm = 0;

  for (let index = 0; index < left.length; index += 1) {
    const leftValue = Number(left[index]);
    const rightValue = Number(right[index]);
    if (!Number.isFinite(leftValue) || !Number.isFinite(rightValue)) return 0;

    dotProduct += leftValue * rightValue;
    leftNorm += leftValue * leftValue;
    rightNorm += rightValue * rightValue;
  }

  if (leftNorm === 0 || rightNorm === 0) return 0;
  const similarity = dotProduct / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
  return Number.isFinite(similarity) ? similarity : 0;
}

export function findTopKChunks(
  chunks: VectorChunk[],
  queryEmbedding: number[],
  topK = 3,
  minimumScore = 0.35,
): VectorSearchResult[] {
  return chunks
    .map((chunk) => ({
      ...chunk,
      score: cosineSimilarity(queryEmbedding, chunk.embedding),
    }))
    .filter((chunk) => chunk.score >= minimumScore)
    .sort((left, right) => right.score - left.score)
    .slice(0, topK);
}
