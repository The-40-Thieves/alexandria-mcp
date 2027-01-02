import assert from 'node:assert/strict';
import test from 'node:test';
import { checkLocalReport } from '../tools/libraryResearch.ts';
import { checkClaims } from './claimCheck.ts';
import { localReview, verifyLocal } from './localVerifier.ts';

void test('borderline prose gets a second opinion only when passage content overlaps', async () => {
  const claim = 'Rainfall increased steadily across eastern mountain valleys.';
  const source = 'Across eastern mountain valleys rainfall increased steadily in April.';
  let calls = 0;
  const no = async () => {
    calls++;
    return 'NO';
  };
  const borderline = () => Promise.resolve(0.39);
  const rejected = await verifyLocal(source, claim, borderline, no);
  assert.equal(calls, 1);
  assert.equal(rejected.supported, false);
  assert.match(rejected.note ?? '', /Qwen/);
  assert.equal(
    (await verifyLocal(source, claim, borderline, () => Promise.resolve('YES'))).supported,
    true,
  );
  for (const [text, p] of [
    [source, 0.09],
    [source, Number.NaN],
    [`Title: ${claim}\nAn unrelated experiment.`, 0.49],
    ['Rainfall increased elsewhere.', 0.3],
  ] as const) {
    assert.equal((await verifyLocal(text, claim, () => Promise.resolve(p), no)).supported, false);
  }
  assert.equal(calls, 1);
});

void test('trailing citations and dotted initialisms retain the full claim', async (t) => {
  const prior = process.env;
  t.after(() => {
    process.env = prior;
  });
  process.env = { ...prior, ALEXANDRIA_CLAIM_CHECK: 'local-qwen' };
  const claims = [
    'The first statement refers to the K.P. equation [1].',
    'A separate statement. [2]',
  ];
  const results = await checkClaims(claims.join(' '), [{ n: 1 }, { n: 2 }], []);
  assert.deepEqual(
    results.map((v) => v.sentence),
    claims,
  );
  assert.ok(results.every((v) => !v.supported));
});

void test('low-overlap claims require a strict CPU majority before calling Qwen', async () => {
  let calls = 0;
  const review = async () => {
    calls++;
    return 'YES.';
  };
  for (const score of [0, 0.5, NaN, Infinity, 1.1]) {
    assert.equal(
      (await verifyLocal('source', 'claim', () => Promise.resolve(score), review)).supported,
      false,
    );
  }
  assert.equal(calls, 0);
  assert.deepEqual(await verifyLocal('source', 'claim', () => Promise.resolve(0.5001), review), {
    supported: true,
    strengthWarranted: true,
  });
  assert.equal(calls, 1);
});

void test('NO, free prose and unavailable models are never approvals', async () => {
  for (const verdict of ['NO', 'YES but uncertain', '', 'YES\nNO']) {
    const result = await verifyLocal(
      'text',
      'claim',
      () => Promise.resolve(1),
      () => Promise.resolve(verdict),
    );
    assert.ok(!result.supported && !result.strengthWarranted);
  }
  const unavailable = () => {
    return Promise.reject(Error('private details'));
  };
  for (const result of [
    await verifyLocal('text', 'claim', unavailable),
    await verifyLocal('text', 'claim', () => Promise.resolve(1), unavailable),
  ]) {
    assert.equal(result.supported, false);
    assert.match(result.note ?? '', /unavailable/);
    assert.doesNotMatch(result.note ?? '', /private/);
  }
});

void test('local mode rejects remote judges and cloud fallbacks before sending evidence', async (t) => {
  const prior = process.env;
  t.after(() => {
    process.env = prior;
  });
  process.env = {
    ...prior,
    ALEXANDRIA_VERIFY_MODEL: 'Qwen3.5-9B',
    ALEXANDRIA_VERIFY_BASE_URL: 'https://example.invalid/v1',
  };
  await assert.rejects(localReview('evidence', 'claim'), /loopback/);
  process.env.ALEXANDRIA_VERIFY_BASE_URL = 'http://127.0.0.1:36991/v1';
  process.env.OPENAI_API_KEY = 'test-only';
  await assert.rejects(localReview('evidence', 'claim'), /loopback/);
});

void test('local checks reject incomplete citations and preserve quoted title boundaries', async (t) => {
  const prior = process.env;
  t.after(() => {
    process.env = prior;
  });
  process.env = { ...prior, ALEXANDRIA_CLAIM_CHECK: 'local-qwen' };
  const sentence = 'The title is “Why now? New research” [1].';
  const results = await checkClaims(
    `${sentence} More claims [1, 2]. Another [3].`,
    [{ n: 1, title: 'Other' }, { n: 2 }],
    [{ n: 1, text: 'Other' }],
  );
  assert.equal(results.length, 3);
  assert.equal(results[0].sentence, sentence);
  assert.match(results[0].note ?? '', /title/);
  assert.ok(results.every((r) => !r.supported));
  const report = await checkLocalReport(
    '## Heading\nWithdrawn results [1].\nUnknown [2].',
    [{ source: 'arxiv', id: 'a', n: 1, title: 'A' }],
    [{ source: 'arxiv', work: 'a', text: 'old', current: false }],
  );
  assert.equal(report.report, 'No verified findings available.');
  assert.equal(report.warnings.length, 2);
  const orphan = await checkLocalReport('These conditions apply [1].', [], []);
  assert.match(orphan.warnings[0], /missing preceding context/);
});
