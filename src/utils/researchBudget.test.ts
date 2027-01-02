import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { promisify } from 'node:util';
import { destinationOverride } from '../log.ts';
import { getAdapter, register } from '../sources/registry.ts';
import { fetchWithRetry } from './http.ts';
import { chatText, embed } from './providers.ts';
import {
  type ResearchMeter,
  researchMeter,
  researchUsage,
  reserveResearchCall,
} from './researchBudget.ts';
import { httpQuote, MAX_COMPLETION, modelQuote, nanos } from './researchPrices.ts';

const oa = 'https://api.openalex.org/works?search=birch&api_key=fixture-secret';
const price = httpQuote(oa);
const meter = (): ResearchMeter => ({
  calls: 0,
  tokens: 0,
  deadline: Infinity,
  exhausted: false,
  maxCalls: 20,
});
function setup(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'alex-costs-'));
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
    destinationOverride.value = undefined;
    rmSync(root, { recursive: true, force: true });
  });
  for (const k of Object.keys(process.env))
    if (/^(ALEXANDRIA_|OPENAI_)/.test(k)) delete process.env[k];
  const file = join(root, 'usage.sqlite');
  Object.assign(process.env, {
    NODE_ENV: 'test',
    ALEXANDRIA_STATE_DB: ':memory:',
    ALEXANDRIA_RESEARCH_LEDGER: file,
    ALEXANDRIA_RESEARCH_CLIENT: 'one',
    ALEXANDRIA_RESEARCH_CLIENT_DAILY_USD: '0.001',
    ALEXANDRIA_RESEARCH_DEPLOYMENT_DAILY_USD: '0.002',
  });
  return (scope = 'deployment') => {
    const db = new DatabaseSync(file, { readOnly: true });
    try {
      return db.prepare('SELECT nanos FROM spend WHERE scope=?').get(scope)?.nanos ?? 0;
    } finally {
      db.close();
    }
  };
}
void test('parallel identical misses dispatch once, repeated search hits cache under an exhausted paid allowance', async (t) => {
  const spent = setup(t);
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return new Response('{}');
  });
  register('priced-test', {
    description: 'Local pricing fixture',
    supportsIngest: false,
    async search() {
      await fetchWithRetry(oa);
      return [{ source: 'priced-test', title: 'Birch', id: '1', authors: [], hasFullText: false }];
    },
    read() {
      return Promise.reject(Error('unexpected read'));
    },
  });
  const m = meter();
  const search = () => getAdapter('priced-test').search('Birch duplicate check', 5);
  await researchMeter.run(m, async () => {
    const [a, b] = await Promise.all([search(), search()]);
    assert.deepEqual(a, b);
    assert.deepEqual(await search(), a);
  });
  assert.equal(calls, 1);
  assert.equal(m.cacheHits, 2);
  assert.equal(spent(), 1000000);
});

void test('nonpersistent ledgers fail closed and overrun is charged and stops dispatch', (t) => {
  const spent = setup(t);
  const file = process.env.ALEXANDRIA_RESEARCH_LEDGER;
  process.env.ALEXANDRIA_RESEARCH_LEDGER = ':memory:';
  assert.throws(() => researchMeter.run(meter(), () => reserveResearchCall(price)), /unavailable/);
  process.env.ALEXANDRIA_RESEARCH_LEDGER = file;
  const m = meter();
  researchMeter.run(m, () => {
    const settle = reserveResearchCall(price);
    settle?.(1100000);
    assert.equal(m.exhausted, true);
    assert.throws(() => reserveResearchCall(), /exhausted/);
  });
  assert.equal(spent(), 1100000);
});
void test('integer prices cover singleton, filter, search, rerank, basic search and unknown services', (t) => {
  setup(t);
  assert.equal(nanos('0.000000001'), 1);
  for (const v of ['-1', '1.0000000001', '1e-7', 'NaN']) assert.throws(() => nanos(v));
  assert.equal(price.reserve, 1_000_000);
  assert.equal(httpQuote('https://api.openalex.org/works/W123').reserve, 0);
  assert.equal(httpQuote('https://api.openalex.org/works?filter=doi:1').reserve, 100000);
  assert.equal(
    httpQuote('https://api.openalex.org/works?filter=title.search:birch&rerank=true').reserve,
    2000000,
  );
  assert.equal(httpQuote('https://api.tavily.com/search').reserve, 8000000);
  assert.equal(httpQuote('https://api.supadata.ai/v1/youtube/transcript').reserve, null);
  assert.equal(
    modelQuote('https://api.cloudflare.com', '@cf/meta/llama-3.1-8b-instruct-fp8-fast', [])
      .rates?.[1],
    384,
  );
  const unknown = modelQuote('https://example.invalid', 'gpt-6-luna', []);
  assert.throws(
    () => researchMeter.run(meter(), () => reserveResearchCall(unknown)),
    /cannot price/,
  );
  process.env.ALEXANDRIA_RESEARCH_HOST_USD = '{"example.invalid":"0.0002"}';
  assert.equal(httpQuote('https://example.invalid/data').reserve, 200000);
});
void test('two processes share one last deployment reservation without overdrawing a client', async (t) => {
  const spent = setup(t);
  researchMeter.run(meter(), () => reserveResearchCall(price));
  assert.throws(
    () => researchMeter.run(meter(), () => reserveResearchCall(price)),
    /spending budget/,
  );
  assert.equal(spent(), 1_000_000);
  const code = `import {withMeter,reserveResearchCall} from './src/utils/researchBudget.ts';
 await withMeter(async()=>{try {reserveResearchCall({service:'sample',reserve:1000000});console.log('yes')}catch(e){if(!e.message.includes('spending budget'))throw e;console.log('no')}})`;
  const outcomes = await Promise.all(
    ['two', 'three'].map(async (client) =>
      (
        await promisify(execFile)(process.execPath, ['--input-type=module', '-e', code], {
          env: { ...process.env, ALEXANDRIA_RESEARCH_CLIENT: client },
        })
      ).stdout.trim(),
    ),
  );
  assert.deepEqual(outcomes.sort(), ['no', 'yes']);
  assert.equal(spent(), 2_000_000);
  assert.equal(Number(spent('client:two')) + Number(spent('client:three')), 1_000_000);
});
void test('reconciliation is idempotent and accounts for observed browser and OpenAlex usage without logging inputs', async (t) => {
  const spent = setup(t);
  process.env.ALEXANDRIA_RESEARCH_CLIENT_DAILY_USD = '0.002';
  const logs: string[] = [];
  process.env.LOG_LEVEL = 'info';
  destinationOverride.value = {
    write: (line: string) => {
      logs.push(line);
    },
  };
  t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(
      new Response('{}', {
        headers: { 'X-RateLimit-Credits-Used': '2', 'X-Browser-Ms-Used': '4000' },
      }),
    ),
  );
  const m = meter();
  await researchMeter.run(m, async () => {
    await fetchWithRetry(oa);
    assert.equal(spent(), 200000);
    await fetchWithRetry(
      'https://api.cloudflare.com/client/v4/accounts/fixture/browser-run/markdown',
    );
    assert.equal(spent(), 300000);
    const settle = reserveResearchCall(price);
    settle?.(0);
    settle?.(0);
    await fetchWithRetry('https://example.org');
  });
  assert.equal(spent('client:one'), 300000);
  assert.equal(researchUsage(m).costUsd, 0.0003);
  assert.match(logs.join(''), /settled/);
  assert.match(logs.join(''), /free/);
  assert.doesNotMatch(logs.join(''), /fixture-secret|birch|https:/);
});
void test('429 and ambiguous paid failures retain reservations and never retry paid transport', async (t) => {
  const spent = setup(t);
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    attempts++;
    if (attempts === 1) return new Response('{}', { status: 429 });
    throw Error('timeout');
  });
  await researchMeter.run(meter(), async () => {
    assert.equal((await fetchWithRetry(oa)).status, 429);
    await assert.rejects(fetchWithRetry(oa), /budget|rate limited/);
  });
  process.env.ALEXANDRIA_RESEARCH_CLIENT = 'two';
  await assert.rejects(
    researchMeter.run(meter(), () => fetchWithRetry(oa, {}, 100, 3)),
    /timeout/,
  );
  assert.equal(attempts, 2);
  assert.equal(spent(), 2_000_000);
});
void test('hosted embeddings and capped completion settle reported units and missing usage retains its reserve', async (t) => {
  const spent = setup(t);
  Object.assign(process.env, {
    ALEXANDRIA_RESEARCH_CLIENT_DAILY_USD: '0.02',
    ALEXANDRIA_RESEARCH_DEPLOYMENT_DAILY_USD: '0.02',
    OPENAI_API_KEY: 'fake-test-key',
    EMBEDDING_PROVIDER: 'openai',
  });
  let chat = 0;
  t.mock.method(globalThis, 'fetch', async (_input: unknown, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (body.input)
      return Response.json({
        data: [{ index: 0, embedding: [1, 0] }],
        usage: { prompt_tokens: 5, total_tokens: 5 },
      });
    assert.equal(body.max_completion_tokens, MAX_COMPLETION);
    return Response.json({
      choices: [{ message: { content: 'ok' } }],
      usage: chat++ ? undefined : { prompt_tokens: 8, completion_tokens: 2, total_tokens: 10 },
    });
  });
  const m = meter();
  await researchMeter.run(m, async () => {
    await embed(['fixture']);
    assert.equal(spent(), 100);
    assert.equal(await chatText('synth', 'a', 'b'), 'ok');
    assert.equal(spent(), 3200);
    await chatText('synth', 'a', 'c');
    assert.ok(Number(spent()) >= 3200 + MAX_COMPLETION * 750);
  });
  assert.equal(m.tokens, 15);
  assert.equal(m.calls, 3);
});
