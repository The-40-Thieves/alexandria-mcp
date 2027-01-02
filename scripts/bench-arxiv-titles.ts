// Live paired comparison. Run from the repository root, with no parallel
// arXiv jobs. Write one JSON object per paper to stdout, including misses.
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { arxivSearch } from '../src/sources/arxiv.ts';

interface Paper {
  id: string;
  title: string;
  category: string;
}
const papers: Paper[] = JSON.parse(readFileSync('eval/arxiv-titles.json', 'utf8'));
if (!papers.length || new Set(papers.map((p) => p.id)).size !== papers.length) {
  throw new Error('Expected a non-empty list of unique paper IDs');
}

// This standalone script calls the adapter directly. Space even transport
// retries, which happen below the registry's per-source pacing.
const request = globalThis.fetch;
let next = 0;
let calls = 0;
globalThis.fetch = async (url, options) => {
  await sleep(Math.max(0, next - performance.now()));
  next = performance.now() + 3100;
  calls++;
  return request(url, options);
};

async function measure(paper: Paper, quoted: boolean) {
  await sleep(Math.max(0, next - performance.now()));
  const start = performance.now();
  const before = calls;
  try {
    const rows = await arxivSearch(quoted ? `"${paper.title}"` : paper.title, 5);
    if (rows.some((r) => !r.id || r.id.includes('/api/errors')))
      throw new Error('Invalid Atom entry');
    const ids = rows.map((r) => r.id);
    const rank = ids.indexOf(paper.id) + 1;
    return {
      rank: rank || null,
      ids,
      ms: Math.round(performance.now() - start),
      calls: calls - before,
    };
  } catch (e) {
    return {
      error: e instanceof Error ? e.message : String(e),
      ms: Math.round(performance.now() - start),
      calls: calls - before,
    };
  }
}

try {
  for (const [i, paper] of papers.entries()) {
    const quotedFirst = i % 2 === 1;
    const first = await measure(paper, quotedFirst);
    const second = await measure(paper, !quotedFirst);
    console.log(
      JSON.stringify({
        id: paper.id,
        quotedFirst,
        current: quotedFirst ? second : first,
        quoted: quotedFirst ? first : second,
      }),
    );
  }
} finally {
  globalThis.fetch = request;
}
