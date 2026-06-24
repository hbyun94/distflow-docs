import type {SearchDoc, SearchResult} from '../types/aiGuide';

const STOP_WORDS = new Set([
  '관련', '문서', '대해', '대한', '어떻게', '무엇', '인가요', '알려줘',
  '설명', '해주세요', '합니다', '있는', 'the', 'and', 'for', 'with',
]);

export function tokenizeQuestion(question: string): string[] {
  return [
    ...new Set(
      question
        .toLocaleLowerCase('ko')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .split(/\s+/)
        .map((keyword) => keyword.trim())
        .filter((keyword) => keyword.length >= 2 && !STOP_WORDS.has(keyword)),
    ),
  ];
}

export function searchDocuments(
  documents: SearchDoc[],
  question: string,
  limit = 3,
): SearchResult[] {
  const keywords = tokenizeQuestion(question);
  if (keywords.length === 0) return [];

  return documents
    .map((document) => {
      const title = document.title.toLocaleLowerCase('ko');
      const category = `${document.category} ${document.source}`.toLocaleLowerCase('ko');
      const content = document.content.toLocaleLowerCase('ko');
      const matchedKeywords: string[] = [];
      let score = 0;

      for (const keyword of keywords) {
        let keywordScore = 0;
        if (title.includes(keyword)) keywordScore += 8;
        if (category.includes(keyword)) keywordScore += 4;
        keywordScore += Math.min(content.split(keyword).length - 1, 5);

        if (keywordScore > 0) {
          score += keywordScore;
          matchedKeywords.push(keyword);
        }
      }

      return {...document, score, matchedKeywords};
    })
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score || a.title.localeCompare(b.title, 'ko'))
    .slice(0, limit);
}
