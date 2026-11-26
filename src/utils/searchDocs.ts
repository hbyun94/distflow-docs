import type {SearchDoc, SearchResult} from '../types/aiGuide';

const STOP_WORDS = new Set([
  '관련', '문서', '대해', '대한', '어떻게', '무엇', '인가요', '알려줘',
  '설명', '해주세요', '합니다', '있는', 'the', 'and', 'for', 'with',
  '뭐야', '언제', '방법', '처리', '어떤', '어디', '하나', '다른', '차이',
]);

// 한국어 조사·어미가 붙은 단어("ASN이", "재고는")도 원형으로 매칭되도록 끝 글자를 떼어 낸다.
// 길이가 긴 것부터 검사하고, 떼어 낸 뒤 2글자 이상 남을 때만 적용한다.
const TRAILING_PARTICLES = [
  '으로', '에서', '에게', '까지', '부터', '이랑', '하고', '이야', '인가', '이란', '이면', '해야', '하면',
  '이', '가', '은', '는', '을', '를', '의', '에', '로', '와', '과', '도', '만', '랑', '야', '란',
];

function stripParticle(token: string): string {
  for (const particle of TRAILING_PARTICLES) {
    if (token.endsWith(particle) && token.length - particle.length >= 2) {
      return token.slice(0, -particle.length);
    }
  }
  return token;
}

export function tokenizeQuestion(question: string): string[] {
  return [
    ...new Set(
      question
        .toLocaleLowerCase('ko')
        .replace(/[^\p{L}\p{N}_]+/gu, ' ')
        .split(/\s+/)
        .map((keyword) => stripParticle(keyword.trim()))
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
