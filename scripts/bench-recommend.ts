import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { normalizeArxiv } from '../src/sources/arxiv.ts';
import { rankPapers } from '../src/tools/localRecommend.ts';
import { rerank } from '../src/utils/rerank.ts';

const labels = ['cs.IR', 'math.AG', 'astro-ph.GA', 'stat.ME', 'cond-mat.supr-con', 'econ.GN'];
const groups = labels.map((label) =>
  normalizeArxiv(readFileSync('data/' + label + '.xml', 'utf8')).map((r) => ({
    ...r,
    abstract: r.description ?? '',
  })),
);
assert.ok(groups.every((g) => g.length === 24 && g.every((p) => p.abstract && p.authors.length)));
const ids = groups.map((g) => g.map((p) => p.id));
const manifest = 'eval/fixtures/recommend-ids.json';
if (process.argv.includes('--freeze')) writeFileSync(manifest, JSON.stringify(ids, null, 2) + '\n');
assert.deepEqual(ids, JSON.parse(readFileSync(manifest, 'utf8')));
const pool = Array.from({ length: 18 }, (_, i) => groups.map((g) => g[i + 6])).flat();
assert.equal(new Set(ids.flat()).size, 144);
const rows = [];
for (const count of [1, 6])
  for (const [index, g] of groups.entries()) {
    const seeds = g.slice(0, count);
    const keys = new Set(seeds.map((p) => p.source + ':' + p.id));
    const gold = new Set(g.slice(6).map((p) => p.id));
    for (const mode of ['off', 'tfidf', 'linear'] as const) {
      if (count === 1 && mode === 'linear') continue;
      const t = performance.now();
      const result =
        mode === 'off'
          ? await rerank(labels[index], pool, { backend: 'off', top: 10 })
          : rankPapers([...seeds, ...pool], keys, 10, mode);
      const ms = performance.now() - t;
      const hits = result.filter((r) => gold.has(r.id)).length;
      rows.push({ count, mode, category: labels[index], hits, ms });
    }
  }
console.log(JSON.stringify(rows));
