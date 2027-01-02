import { readFileSync, writeFileSync } from 'node:fs';
import { arxivSearch } from '../src/sources/arxiv.ts';

const cases = JSON.parse(readFileSync('eval/fixtures/web-coverage.json', 'utf8')).rows as {
  catalog: string;
  provider: string;
  query: string;
  id: string;
}[];
const out = [];
for (const { query, id } of cases.filter(
  (r) => r.catalog === 'arxiv' && r.provider === 'catalog',
)) {
  const start = performance.now();
  try {
    const rows = await arxivSearch('"' + query + '"', 5);
    out.push({
      id,
      query,
      ids: rows.map((x) => x.id),
      rank: rows.findIndex((x) => x.id === id) + 1,
      ms: Math.round(performance.now() - start),
    });
  } catch {
    out.push({ id, query, unavailable: true });
  }
  await new Promise((r) => setTimeout(r, 3300));
}
writeFileSync('eval/fixtures/web-quoted.json', JSON.stringify(out, null, 2) + '\n');
console.log(out.map((r) => [r.id, r.rank, r.ms]));
