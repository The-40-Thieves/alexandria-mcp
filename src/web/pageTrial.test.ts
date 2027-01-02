import assert from 'node:assert/strict';
import test from 'node:test';
import { trialBudget } from '../../scripts/page-trial-budget.ts';

void test('recovery comparisons reject private and unrelated URLs and limit provider calls even after failure', () => {
  const use = trialBudget();
  const url = 'https://www.iana.org/help/example-domains';
  for (const u of ['http://localhost/', url + '?private=1', 'https://example.com/'])
    assert.throws(() => {
      use('firecrawl', u);
    }, /Outside/);
  for (const [engine, count] of Object.entries({
    firecrawl: 5,
    exa: 3,
    kitesurf: 2,
    chromium: 2,
    cloudflare: 2,
  })) {
    for (let i = 0; i < count; i++) use(engine, url);
    assert.throws(() => {
      use(engine, url);
    }, /exhausted/);
  }
});
