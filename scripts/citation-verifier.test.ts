import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { checkClaims } from '../src/utils/claimCheck.ts';
import { passes, summary, type Trial } from './citation-calibration.ts';

const trials: Trial[] = JSON.parse(
  readFileSync('eval/fixtures/citation-scores-v1.json', 'utf8'),
).rows;
void test('the title check preserves the calibration cutoff and cannot pass by rejecting everything', () => {
  const original = summary(trials, 'v1');
  const report = summary(trials);
  assert.deepEqual(report.guard, original.guard);
  assert.equal(report.test.misses?.n, 12);
  assert.equal(report.test.misses?.k, 0);
  assert.equal(report.combined.misses?.n, 23);
  assert.equal(report.combined.misses?.k, 0);
  assert.equal(report.combined.falseFlags?.k, 0);
  assert.equal(report.shift.misses?.k, 0);
  assert.equal(report.shift.falseFlags?.k, 0);
  assert.equal(report.targetMet, true);
  assert.equal(summary(trials.map((r) => ({ ...r, score: 0 }))).targetMet, false);
  const bad = trials.map((r) =>
    r.split === 'test' && r.kind === 'original' && !r.gold
      ? { ...r, claim: 'New ordinary assertion', score: 1 }
      : r,
  );
  assert.equal(summary(bad).targetMet, false);
});

void test('the normal claim checker reproduces the guarded decisions on the original frozen pairs', async () => {
  const threshold = summary(trials).guard.threshold;
  for (const row of trials) {
    const checks = await checkClaims(
      `${row.claim}[1].`,
      [{ n: 1 }],
      [{ n: 1, text: row.passage }],
      () =>
        Promise.resolve(
          new Map([
            [0, { supported: row.score > threshold, strengthWarranted: row.score > threshold }],
          ]),
        ),
    );
    assert.equal(checks.length, 1);
    assert.equal(checks[0].supported && checks[0].strengthWarranted, passes(row, threshold));
  }
});

void test('unseen public titles preserve full quoted questions, reject swaps and require a judge', async () => {
  const controls: { id: string; topic: string; title: string }[] = JSON.parse(
    readFileSync('eval/fixtures/citation-controls-v2.json', 'utf8'),
  );
  assert.equal(controls.length, 48);
  for (const [index, work] of controls.entries()) {
    assert.ok(!trials.some((r) => r.work === work.id || r.topic === work.topic));
    const other: (typeof controls)[number] = controls[(index + 1) % controls.length];
    const sentence = `The title is “${work.title}” [1].`;
    for (const [source, judge] of [
      [work, true],
      [work, false],
      [other, true],
    ] as const) {
      let called = false;
      const [verdict] = await checkClaims(
        sentence,
        [{ n: 1, title: source.title }],
        [{ n: 1, text: 'A study abstract.' }],
        async () => {
          called = true;
          return new Map([[0, { supported: judge, strengthWarranted: judge }]]);
        },
      );
      assert.equal(verdict.sentence, sentence);
      assert.equal(called, source === work);
      assert.equal(verdict.supported, source === work && judge);
    }
  }
});

void test('explicit titles cannot borrow unrelated passages or alter an ordinary verdict in the same batch', async () => {
  const text =
    'The title is “C++” [1]. Plain evidence [2]. This paper is titled “C” [2, 3]. Title: “C” [4].';
  const verdicts = await checkClaims(
    text,
    [
      { n: 1, title: 'C' },
      { n: 2, title: 'C' },
      { n: 3, title: 'Other' },
      { n: 4, title: 'C' },
    ],
    [
      { n: 1, text: 'The title is C++' },
      { n: 2, text: 'C' },
      { n: 3, text: 'Other' },
      { n: 4, text: '  ' },
    ],
    async (batch) => {
      assert.deepEqual(
        batch.map((c) => c.sentence),
        ['Plain evidence [2].'],
      );
      return new Map([[0, { supported: true, strengthWarranted: false }]]);
    },
  );
  assert.deepEqual(
    verdicts.map((v) => v.supported),
    [false, true, false, false],
  );
  assert.equal(verdicts[1].strengthWarranted, false);
  assert.match(verdicts[3].note ?? '', /no source/);
  for (const passage of [
    'The title is not C',
    'The title is C++',
    'The title is C with extras',
    '',
  ]) {
    assert.equal(passes({ claim: 'The title is C', passage, score: 1 }, 0.01), false);
  }
});
