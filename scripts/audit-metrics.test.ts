import assert from 'node:assert/strict';
import test from 'node:test';
import {
  calibrate,
  type Decision,
  metrics,
  paired,
  review,
  split,
  wilson,
} from './audit-metrics.ts';

void test('paired retrieval metrics count a work once and penalize missing results', () => {
  assert.deepEqual(metrics(['a', 'a', 'b'], ['a', 'b']), { recall5: 1, ndcg10: 1 });
  assert.deepEqual(metrics([], ['a']), { recall5: 0, ndcg10: 0 });
  assert.ok(metrics(['b', 'a'], ['a']).ndcg10 < 1);
  assert.equal(metrics(['a', 'b', 'c', 'd', 'e', 'f'], ['f']).recall5, 0);
  assert.deepEqual(paired([0, 0]), { delta: 0, ci95: [0, 0], twoSidedP: 1 });
  const sample = [1, -0.25, 0.25, 0];
  assert.deepEqual(paired(sample), paired(sample));
  assert.deepEqual(paired([1, 1]).ci95, [1, 1]);
});

void test('review calibration uses development works only and sampling does not use labels', () => {
  const works = Array.from({ length: 100 }, (_, i) => String(i));
  const rows: Decision[] = works.map((work) => ({
    work,
    kind: 'original',
    approved: true,
    joint: true,
    truth: true,
    confidence: 0.99,
  }));
  const dev = rows.filter((r) => split(r.work) === 'dev');
  dev[0].truth = false;
  dev[0].confidence = 0.62;
  assert.equal(calibrate(dev), 0.7);
  assert.throws(() => calibrate(rows), /leakage/);
  const stats = review(rows, 0.7);
  assert.equal(stats.missesFlagged, 1);
  assert.equal(stats.review, 1);
  assert.equal(stats.sampleMisses, 0);
  assert.equal(stats.unflaggedSample.length, 10);
  assert.deepEqual(
    stats.unflaggedSample,
    review(rows.map((r) => ({ ...r, truth: false })).reverse(), 0.7).unflaggedSample,
  );
  assert.equal(wilson(0, 0), null);
  const ci = wilson(5, 10);
  assert.ok(ci && Math.abs(ci[0] - 0.2366) < 0.001 && Math.abs(ci[1] - 0.7634) < 0.001);
});
