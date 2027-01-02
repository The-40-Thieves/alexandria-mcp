import assert from 'node:assert/strict';
import test from 'node:test';
import { bibliography, expand, stance } from './citationAnalysis.ts';

const mixed = Array.from({ length: 20 }, (_, i) => ({
  id: String(i),
  source: ['openalex', 'courtlistener', 'govinfo', 'gutenberg', 'crossref'][i % 5],
  title: 'Fixture ' + i,
  authors: ['Archive'],
  year: 2000 + i,
  hasFullText: false,
  ...(i % 5 === 0 ? { doi: '10.1000/' + i, withdrawn: true } : {}),
  ...(i % 5 === 1 ? { reporter: '12 F.3d 3' } : {}),
}));
void test('mixed CSL export preserves twenty distinct metadata records and legal fields', () => {
  const rows = bibliography(mixed);
  assert.equal(rows.length, 20);
  assert.equal(rows[0].record.DOI, '10.1000/0');
  assert.equal(rows[0].retraction, 'retracted');
  assert.match(rows[1].citation ?? '', /F.3d/);
  assert.match(rows[2].citation ?? '', /Archive/);
  assert.equal(rows[3].record.archive_location, '3');
  assert.equal(rows[4].retraction, 'unknown');
  for (const [i, r] of rows.entries())
    assert.equal(JSON.parse(JSON.stringify(r.record)).title, mixed[i].title);
});
void test('passage stance preserves evidence and graph edges survive deduplication and errors', async () => {
  for (const [input, expected] of [
    ['This confirms Lee', 'supporting'],
    ['Did not replicate Lee', 'contrasting'],
    ['See Lee', 'mentioning'],
  ]) {
    const result = stance(input);
    assert.equal(result.stance, expected);
    assert.equal(result.evidence, input);
  }
  const graph = await expand(mixed.slice(0, 2), 3, async ({ source, id, direction }) => {
    if (id === '1') throw Error('offline');
    return { seed: { source, id }, direction, results: [mixed[0], mixed[2], mixed[2]] };
  });
  assert.deepEqual(graph.results, [mixed[2]]);
  assert.equal(graph.failures.length, 2);
  assert.equal(graph.links.length, 6);
  assert.deepEqual((await expand([], 2)).results, []);
});
