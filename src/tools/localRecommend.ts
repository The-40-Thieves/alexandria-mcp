import type { LibraryResult } from '../types.ts';
import { lookup } from './passages.ts';
import { inspectResearch, searchResearch } from './researchMemory.ts';

type Paper = {
  id: string;
  source: string;
  title: string;
  authors: string[];
  abstract: string;
  url?: string;
};
const key = (p: Paper) => p.source + ':' + p.id;
export function rankPapers(
  papers: Paper[],
  seeds: Set<string>,
  limit: number,
  mode: 'linear' | 'tfidf' = 'linear',
) {
  const docs = [...new Map(papers.map((p) => [key(p), p])).values()];
  const tokens = docs.map((p) => ({
    paper: p,
    words: new Set(
      (p.title + ' ' + p.authors.join(' ') + ' ' + p.abstract)
        .toLowerCase()
        .match(/[\p{L}\p{N}]{3,}/gu) ?? [],
    ),
  }));
  const count = new Map<string, number>();
  for (const { words } of tokens) for (const w of words) count.set(w, (count.get(w) ?? 0) + 1);
  const vectors = tokens.map(({ paper, words }) => {
    const values = [...words].map(
      (w) => [w, Math.log((1 + docs.length) / (1 + (count.get(w) ?? 0))) + 1] as const,
    );
    const norm = Math.hypot(...values.map((v) => v[1])) || 1;
    return { paper, terms: new Map(values.map(([w, v]) => [w, v / norm])) };
  });
  const positive = docs.filter((p) => seeds.has(key(p))).length;
  if (!positive) return [];
  const linear = mode === 'linear' && positive >= 2;
  const weights = new Map<string, number>();
  for (const { paper: p, terms } of vectors) {
    const weight = seeds.has(key(p)) ? 1 / positive : linear ? -1 / (docs.length - positive) : 0;
    for (const [w, v] of terms) weights.set(w, (weights.get(w) ?? 0) + weight * v);
  }
  return vectors
    .flatMap(({ paper: p, terms: vector }) => {
      if (seeds.has(key(p))) return [];
      const terms = [...vector]
        .map(([w, v]) => ({
          w,
          value: v * ((weights.get(w) ?? 0) + (linear ? v / (docs.length - positive) : 0)),
        }))
        .sort((a, b) => b.value - a.value);
      const score = terms.reduce((a, t) => a + t.value, 0);
      if (score <= 0) return [];
      return [
        {
          source: p.source,
          id: p.id,
          title: p.title,
          authors: p.authors,
          url: p.url,
          hasFullText: true,
          description:
            (linear ? 'Linear centroid' : 'TF-IDF') +
            ' ' +
            score.toFixed(3) +
            ' · ' +
            terms
              .filter((t) => t.value > 0)
              .slice(0, 5)
              .map((t) => t.w)
              .join(', '),
          score,
        },
      ];
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, limit);
}
export async function localRecommend(
  mode: 'tag' | 'seed',
  id: string,
  limit: number,
): Promise<LibraryResult[]> {
  const papers = (await lookup('', 2000))
    .filter((r) => r.metadata.chunkIndex === 0)
    .map(({ metadata: m, body }) => ({
      source: m.source,
      id: m.sourceId,
      title: m.title || m.sourceId,
      authors: m.authors ?? [],
      abstract: body.slice(0, 1800),
      url: m.url,
    }));
  const seeds = new Set<string>();
  if (mode === 'tag') {
    for (const row of searchResearch('', 1000, true)) {
      const saved = inspectResearch(row.runId);
      if (saved.tags?.includes(id))
        for (const c of saved.citations) seeds.add(c.source + ':' + c.work);
    }
  } else seeds.add(id);
  return rankPapers(papers, seeds, limit);
}
