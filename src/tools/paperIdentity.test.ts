import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeArxiv } from '../sources/arxiv.ts';
import { normalizeOpenAlex } from '../sources/openalex.ts';
import { reconcile } from './paperIdentity.ts';
import { datedCapture, needsReview } from './researchObservation.ts';

const base = {
  source: 'firecrawl-research',
  id: 'arxiv:1234.5678',
  title: 'Study',
  authors: [],
  hasFullText: false,
};
void test('version and identifier conflicts stay visible across provider bridges', () => {
  const [native] = normalizeArxiv(
    '<feed><entry><id>http://arxiv.org/abs/1234.5678v2</id><title>Study</title></entry></feed>',
  );
  const [oa] = normalizeOpenAlex({
    results: [
      {
        id: 'https://openalex.org/W1',
        doi: 'https://doi.org/10.48550/arXiv.1234.5678',
        ids: {
          pmid: 'https://pubmed.ncbi.nlm.nih.gov/42/',
          pmcid: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC55/',
        },
      },
    ],
  });
  const links = [
    native,
    base,
    oa,
    { ...base, id: 'pmid:42' },
    { ...base, id: 'pmcid:PMC55' },
    { ...base, id: 'W1', source: 'openalex' },
  ];
  assert.deepEqual(reconcile(links).unique, [0]);
  const different = { ...base, id: 'arxiv:1234.5678v1' };
  for (const rows of [
    [native, base, different],
    [different, native, base],
  ]) {
    const state = reconcile(rows);
    assert.deepEqual(state.unique, [0, 1, 2]);
    assert.deepEqual(state.conflicts[0].fields, ['version']);
  }
  assert.equal(
    reconcile([
      { ...base, doi: '10.1000/A' },
      { ...base, doi: '10.1000/b' },
    ]).conflicts.length,
    1,
  );
  assert.equal(reconcile([base, { ...base, id: 'unrelated' }]).unique.length, 2);
  assert.equal(
    reconcile([
      { ...base, identifiers: ['firecrawl:1'] },
      { ...base, identifiers: ['firecrawl:2'] },
    ]).unique.length,
    2,
  );
});
void test('dated requests preserve dates and reject missing, invalid or future captures', () => {
  const cutoff = '2026-12-15T00:00:00Z',
    retrievedAt = '2026-12-30T00:00:00Z',
    snapshotAt = '2026-12-14T01:00:00Z';
  assert.deepEqual(datedCapture(cutoff, retrievedAt, snapshotAt), {
    cutoff,
    retrievedAt,
    snapshotAt,
    available: true,
  });
  for (const t of [undefined, null, 'bad', '2026-12-15T00:01:00Z', '2026-12-14T23:30:00-01:00']) {
    const record = datedCapture(cutoff, retrievedAt, t);
    assert.equal(record.available, false);
    assert.equal(record.snapshotAt, t ?? null);
  }
  assert.equal(datedCapture(cutoff, snapshotAt, cutoff).available, false);
  assert.equal(datedCapture(cutoff, retrievedAt, cutoff).available, true);
  assert.throws(() => datedCapture('invalid', retrievedAt, snapshotAt));
});
void test('monitor baselines, failed checks and unchanged pages do not open reviews', () => {
  assert.equal(
    needsReview({ provider: 'manual', previous: 'a'.repeat(64), current: 'a'.repeat(64) }),
    false,
  );
  for (const status of ['new', 'error', 'same'] as const)
    assert.equal(needsReview({ provider: 'firecrawl', status }), false);
  assert.equal(needsReview({ provider: 'firecrawl', status: 'removed' }), true);
  const event = {
    provider: 'exa' as const,
    hasChange: true,
    fetchedAt: '2026-12-14T01:00:00Z',
    previousFetchedAt: null,
  };
  assert.equal(needsReview(event), false);
  assert.equal(needsReview({ ...event, previousFetchedAt: event.fetchedAt }), false);
  assert.equal(
    needsReview({ ...event, hasChange: false, previousFetchedAt: '2026-12-13T01:00:00Z' }),
    false,
  );
});
