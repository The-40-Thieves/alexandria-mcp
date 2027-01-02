import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { cutoff, summary, type Trial } from './citation-calibration.ts';

const { version, models, rows, ...recorded } = JSON.parse(
  readFileSync('eval/fixtures/citation-scores-v1.json', 'utf8'),
);
const trials: Trial[] = rows;
void test('recorded calibration and failures reproduce from work-disjoint public pairs', () => {
  assert.equal(version, 1);
  assert.equal(models.length, 2);
  const works: { title: string; id: string; category: string }[] = JSON.parse(
    readFileSync('eval/arxiv-titles.json', 'utf8'),
  );
  const normalize = (s: string) =>
    s
      .normalize('NFC')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]/gu, '');
  for (const r of trials) {
    const work = works.find((w) => w.id === r.cited);
    assert.ok(work);
    assert.equal(r.topic, works.find((w) => w.id === r.work)?.category);
    if (r.kind === 'swap') assert.notEqual(r.work, r.cited);
    if (r.kind === 'original' || r.kind === 'swap')
      assert.equal(r.passage, `The title is ${work.title}`);
    assert.equal(r.gold, r.kind === 'original' && normalize(r.claim) === normalize(r.passage));
  }
  assert.deepEqual(summary(trials, 'v1'), recorded);
  assert.equal(recorded.targetMet, false);
  assert.equal(recorded.test.misses.k, 3);
  assert.equal(recorded.test.misses.n, 12);
  assert.equal(recorded.guard.rank, 12);
});
void test('held-out data cannot tune the cutoff and ties abstain', () => {
  const before = cutoff(trials);
  const ties = trials.map((r) => (r.split === 'test' ? { ...r, score: before.threshold } : r));
  assert.deepEqual(cutoff(ties), before);
  assert.equal(summary(ties).test.misses?.k, 0);
  assert.equal(cutoff(trials, 0.001).threshold, 1);
  assert.throws(() => summary([...trials, { ...trials[0], split: 'test' }]), /overlap/);
  assert.throws(() => cutoff([]), /calibration/);
  assert.throws(() => summary([...trials, { ...trials[0], score: NaN }]), /score/);
});
