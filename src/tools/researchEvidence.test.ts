import assert from 'node:assert/strict';
import test from 'node:test';
import { stance } from './citationAnalysis.ts';
import { anchor, type ResearchClaim } from './researchClaims.ts';
import {
  evidenceTier,
  graphPool,
  selectEvidence,
  traceAnswer,
  traceText,
} from './researchEvidence.ts';

const item = {
  source: 'arxiv',
  id: '1706.03762v7',
  authors: [],
  title: 'Test',
  hasFullText: true,
  score: 1,
};
void test('one hop preserves public provenance and excludes cached material', async () => {
  const other = { ...item, id: '1801.01234' };
  const result = await graphPool(
    [item, { ...other, fullText: 'private' }],
    3,
    async ({ id, source, direction }) => {
      assert.equal(id, item.id);
      if (direction === 'references') throw Error('offline');
      return {
        seed: { id, source },
        direction,
        results: [item, other, { ...other, id: '1901.12345' }],
      };
    },
  );
  assert.equal(result.graph.failures.length, 1);
  assert.equal(result.graph.links.length, 3);
  assert.equal(result.ranked.length, 3);
  assert.equal(result.ranked[1].id, '1901.12345');
  const empty = await graphPool([item], 2, ({ id, source, direction }) =>
    Promise.resolve({
      seed: { id, source },
      direction,
      results: [],
    }),
  );
  assert.deepEqual(empty.ranked, [item]);
});
void test('a derived claim inherits the weakest dependency including cycles and missing inputs', () => {
  const input = (id: string, tier: 'A' | 'C'): ResearchClaim => ({
    id,
    objective: 0,
    text: 'Fact.',
    origin: 'quote',
    status: 'supported',
    uncertainty: '',
    evidence: [
      anchor(
        {
          work: id,
          source: 'arxiv',
          text: 'Fact.',
          current: true,
          observed: 'now',
          grade: { tier, signals: { sourceTier: 1, fullTextVerified: true } },
        },
        0,
        5,
        'support',
      ),
    ],
  });
  const a = input('a', 'A'),
    c = input('c', 'C');
  const b = { ...input('b', 'A'), dependsOn: ['a', 'c'] };
  assert.equal(evidenceTier(b, [a, b, c]), 'C');
  assert.equal(evidenceTier(b, [a, b]), 'D');
  c.dependsOn = ['b'];
  assert.equal(evidenceTier(b, [a, b, c]), 'D');
});
void test('detailed trace keeps uncited conflicting excerpts separate from inference', () => {
  const trace = traceAnswer('Inference from measurement [1]. No citation.', [
    { item, text: 'Confirmed.' },
    { item, text: 'Did not support the claim.' },
  ]);
  assert.equal(trace.claims[0].kind, 'inference');
  assert.deepEqual(trace.claims[0].refs, [1]);
  assert.equal(trace.claims[1].anchored, false);
  assert.equal(trace.passages[1].untrusted, true);
  assert.match(trace.passages[1].cue ?? '', /not support/);
  assert.equal(stance('not consistent with the report').stance, 'contrasting');
});

void test('a weak conflict remains visible without changing synthesis inputs', () => {
  const primary = {
    item,
    text: 'Audit records 17 units.',
    grade: { tier: 'A', signals: { sourceTier: 1, fullTextVerified: true } },
  } as const;
  const conflict = {
    item: { ...item, id: 'memo' },
    text: 'The memo contradicts the audit. It reports 81 units.',
    grade: { tier: 'C', signals: { sourceTier: 4, fullTextVerified: true } },
  } as const;
  const { selected, review } = selectEvidence<typeof primary | typeof conflict>([
    conflict,
    primary,
  ]);
  assert.deepEqual(selected, [primary]);
  assert.deepEqual(selectEvidence([conflict]).selected, [conflict]);
  const trace = traceAnswer('Audit records 17 units [1].', selected, review);
  assert.equal(trace.claims[0].literal, true);
  assert.equal(trace.reviewOnly[0].stance, 'contrasting');
  assert.equal(trace.reviewOnly[0].id, 'memo');
  assert.ok(!JSON.stringify(trace.reviewOnly).includes('81 units'));
});
void test('trace distinguishes exact spans from paraphrases, ambiguous matches, invalid and combined references', () => {
  const docs = [
    { n: 1, source: 'a', id: 'x', text: 'Prior. Result.' },
    { n: 2, source: 'a', id: 'y', text: 'Result. Result.' },
  ];
  const t = traceText('Result [1]. Inference from both [1, 2]. Result [2]. Invalid [8].', docs);
  assert.equal(t[0].locations[0].start, 7);
  assert.equal(t[0].locations[0].end, 14);
  assert.deepEqual(t[1].refs, [1, 2]);
  assert.equal(t[1].kind, 'inference');
  assert.ok(!t[1].literal && !t[2].literal && !t[3].anchored);
});
