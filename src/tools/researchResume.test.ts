import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '../index.ts';
import { corpusPath } from '../pipeline/providers/local.ts';
import { register } from '../sources/registry.ts';
import { fetchWithRetry, requestContext } from '../utils/http.ts';
import { researchMeter, reserveResearchCall } from '../utils/researchBudget.ts';
import { reviewDoi } from '../utils/researchTrust.ts';
import { cacheKey, searchCache } from '../utils/resultCache.ts';
import { libraryResearch } from './libraryResearch.ts';
import { type Passage, revise } from './researchClaims.ts';

import { editResearch } from './researchEdit.ts';
import { inspectResearch, saveResearch, searchResearch } from './researchMemory.ts';

const text = 'Birch recorded 10 units.';
const question = 'What did Birch record?';
const objectives = ['Measurement'];
const source = 'birch-test';
function setup(t: import('node:test').TestContext) {
  const env = { ...process.env };
  const root = mkdtempSync(join(tmpdir(), 'alex-resume-'));
  t.after(() => {
    process.env = env;
    rmSync(root, { recursive: true, force: true });
  });
  for (const k of Object.keys(process.env))
    if (/^(ALEXANDRIA_|OPENAI_)/.test(k)) delete process.env[k];
  Object.assign(process.env, {
    ALEXANDRIA_LOCAL_DIR: root,
    TRANSPORT: 'stdio',
    ALEXANDRIA_STATE_DB: ':memory:',
  });
  return root;
}
function record(runId: string, observed: string, statements = [text, text]) {
  const docs: Passage[] = statements.map((value, i) => ({
    source,
    work: String(i),
    observed,
    text: value,
    current: true,
  }));
  const { claims } = revise(
    objectives,
    [],
    docs.map((p, i) => ({
      objective: 0,
      citation: i + 1,
      claim: statements[0],
      quote: p.text,
      stance: p.text === statements[0] ? 'support' : 'contradict',
    })),
    docs,
    1,
  );
  return saveResearch(
    { runId, question, started: observed, actor: 'local-stdio', objectives, claims },
    docs,
    { round: 1, challenged: true },
  );
}
async function call(args: Record<string, unknown>) {
  const server = createServer();
  const [c, s] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'fresh-research-client', version: '1' });
  await server.server.connect(s);
  await client.connect(c);
  try {
    const result = await client.callTool({ name: 'library_research', arguments: args });
    assert.ok(!result.isError, JSON.stringify(result.content));
    return JSON.parse(JSON.stringify(result.structuredContent));
  } finally {
    await client.close();
    await server.close();
  }
}
void test('fresh MCP clients can inspect and reuse only current local evidence', async (t) => {
  const root = setup(t);
  register(source, {
    description: 'Birch',
    supportsIngest: true,
    ingestPolicy: 'allowed',
    search() {
      return Promise.resolve([]);
    },
    read() {
      return Promise.resolve({ text, authors: [], title: 'Birch' });
    },
  });
  const when = new Date(Date.now() - 1000).toISOString();
  record('birch', when);
  process.env.ALEXANDRIA_RESEARCH_DEPLOYMENT_DAILY_USD = '0';
  process.env.ALEXANDRIA_RESEARCH_CLIENT_DAILY_USD = '0';
  process.env.OPENAI_API_KEY = 'test-placeholder';
  const hit = await call({ action: 'search', query: 'BIRCH', limit: 1 });
  assert.equal(hit.matches[0].runId, 'birch');
  const { checkpoint } = await call({ action: 'inspect', resume_id: 'birch' });
  assert.equal(checkpoint.lastCheckedAt, when);
  assert.deepEqual(checkpoint.remaining, []);
  assert.equal(checkpoint.citations.length, 2);
  const result = await call({ resume_id: 'birch', response_format: 'detailed' });
  assert.deepEqual(result.continuation.reused, objectives);
  assert.equal(result.usage.calls, 0);
  assert.equal(result.usage.costUsd, 0);
  assert.equal(result.usage.cacheHits, 1);
  let upstream = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    upstream++;
    throw Error('unexpected upstream request');
  });
  searchCache.set(cacheKey(source, question, 5), [
    { source, id: 'cached', title: 'Matching title', authors: [], hasFullText: false },
  ]);
  const limited = await call({
    resume_id: 'birch',
    refresh: true,
    save: true,
    run_id: 'spend-limit',
    response_format: 'detailed',
  });
  assert.equal(limited.usage.costUsd, 0);
  assert.equal(limited.usage.calls, 0);
  assert.equal(limited.usage.cacheHits, 1);
  assert.equal(limited.usage.partial, true);
  assert.equal(limited.citations[0].id, 'cached');
  assert.deepEqual(limited.coverage, [false]);
  assert.equal(inspectResearch('spend-limit').partial, true);
  const retry = await call({ resume_id: 'spend-limit', response_format: 'detailed' });
  assert.equal(retry.usage.partial, true);
  assert.equal(retry.usage.calls, 0);
  assert.equal(upstream, 0);
  assert.equal(result.claims[0].status, 'confirmed');
  assert.match(result.report, /\[1\]/);
  const refresh = await call({
    resume_id: 'birch',
    refresh: true,
    max_calls: 0,
    save: true,
    run_id: 'pending',
    response_format: 'detailed',
  });
  assert.deepEqual(refresh.continuation.reopened, objectives);
  assert.equal(refresh.usage.partial, true);
  assert.equal(inspectResearch('pending').partial, true);
  assert.equal(inspectResearch('birch').claims[0].status, 'confirmed');
  assert.throws(() => requestContext.run({ publicHttp: true }, () => searchResearch('')), /stdio/);
  await assert.rejects(
    requestContext.run({ publicHttp: true }, () => libraryResearch('', { resumeId: 'birch' })),
    /stdio/,
  );
  record('expired', new Date(Date.now() - 2 * 86400000).toISOString());
  assert.equal(inspectResearch('expired').claims[0].status, 'open');
  record('update', new Date().toISOString(), [
    'Birch recorded 11 units.',
    'Birch recorded 9 units.',
  ]);
  assert.equal(inspectResearch('update').claims[0].status, 'contradicted');
  const stale = await libraryResearch('', { resumeId: 'birch', maxCalls: 0 });
  assert.deepEqual(stale.continuation?.reopened, objectives);
  assert.deepEqual(stale.coverage, [false]);
  const db = new DatabaseSync(corpusPath());
  try {
    db.exec(
      "UPDATE research_runs SET snapshot=json_set(snapshot,'$.version',9) WHERE run_id='update'",
    );
  } finally {
    db.close();
  }
  assert.throws(() => inspectResearch('update'), /unavailable in this library/);
  process.env.ALEXANDRIA_LOCAL_DIR = join(root, 'other');
  assert.deepEqual(searchResearch('Birch'), []);
  await assert.rejects(
    libraryResearch('', { resumeId: 'birch' }),
    /^Error: Research record unavailable in this library\.$/,
  );
});

void test('no eligible cache entry falls back to public metadata without synthesis or a paid call', async (t) => {
  setup(t);
  process.env.ALEXANDRIA_RESEARCH_CLIENT_DAILY_USD = '0';
  process.env.OPENAI_API_KEY = 'fake-test-key';
  let free = 0;
  for (const name of [
    'crossref',
    'arxiv',
    'gutenberg',
    'doaj',
    'europepmc',
    'openlibrary',
    'internetarchive',
  ]) {
    register(name, {
      description: 'Synthetic forestry catalog',
      supportsIngest: true,
      async search() {
        free++;
        const response = await fetchWithRetry('https://example.org/free');
        return [
          {
            id: 'free',
            source: name,
            title: await response.text(),
            authors: [],
            hasFullText: false,
          },
        ];
      },
      async read() {
        throw Error('no reads expected');
      },
    });
  }
  const calls: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: unknown) => {
    calls.push(String(input));
    return new Response('Free result');
  });
  const result = await call({ query: 'Maple study', max_calls: 4, response_format: 'detailed' });
  assert.deepEqual(calls, ['https://example.org/free']);
  assert.equal(free, 1);
  assert.equal(result.citations[0].id, 'free');
  assert.equal(result.usage.costUsd, 0);
  assert.equal(result.usage.calls, 1);
  assert.equal(result.usage.partial, true);
  assert.match(result.warnings.join(' '), /Coverage reduced/);
});

void test('research reservations isolate clients, roll back denied requests and cap concurrent attempts', async (t) => {
  const root = setup(t);
  const retry = {
    maxCalls: 1,
    calls: 0,
    tokens: 0,
    deadline: Date.now() + 10000,
    exhausted: false,
  };
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    attempts++;
    throw Error('transient');
  });
  await assert.rejects(
    researchMeter.run(retry, () => fetchWithRetry('https://example.invalid', {}, 1000, 2)),
    /budget/,
  );
  assert.equal(attempts, 1);
  assert.equal(retry.calls, 1);
  Object.assign(process.env, {
    ALEXANDRIA_RESEARCH_CLIENT_DAILY: '1',
    ALEXANDRIA_RESEARCH_DEPLOYMENT_DAILY: '2',
    ALEXANDRIA_RESEARCH_CLIENT: 'a',
  });
  const meter = () => ({
    maxCalls: 5,
    calls: 0,
    tokens: 0,
    deadline: Date.now() + 10000,
    exhausted: false,
  });
  const attempt = () =>
    researchMeter.run(meter(), async () => {
      await Promise.resolve();
      reserveResearchCall();
    });
  const result = await Promise.allSettled([attempt(), attempt(), attempt()]);
  assert.equal(result.filter((r) => r.status === 'fulfilled').length, 1);
  process.env.ALEXANDRIA_RESEARCH_CLIENT = 'b';
  await attempt();
  process.env.ALEXANDRIA_RESEARCH_CLIENT = 'c';
  await assert.rejects(attempt(), /budget/);
  process.env.ALEXANDRIA_RESEARCH_LEDGER = root;
  await assert.rejects(attempt(), /budget/);
});
void test('historic corrections, rechecks and preview-bound erasure survive reopening', async (t) => {
  const dir = setup(t);
  let phase = 0;
  register(source, {
    description: 'test',
    supportsIngest: true,
    ingestPolicy: 'allowed',
    async search() {
      return [];
    },
    async read(id) {
      if (phase === 2) throw Error('unavailable');
      return {
        text: phase === 1 && id === '0' ? 'Birch corrected.' : text,
        title: 'Birch',
        authors: [],
      };
    },
  });
  record('edits', new Date().toISOString());
  const claim = inspectResearch('edits').claims[0].id;
  const review = (op: Parameters<typeof editResearch>[1]) => editResearch('edits', op);
  await review({ op: 'correct', claim, text: 'Birch now records eleven.' });
  assert.equal(inspectResearch('edits').claims[0].origin, 'user');
  await review({ op: 'undo' });
  assert.equal(inspectResearch('edits').claims[0].text, text);
  await review({ op: 'recheck' });
  assert.equal((await review({ op: 'recheck' })).changed, false);
  phase = 1;
  await review({ op: 'recheck' });
  assert.equal(inspectResearch('edits').claims[0].status, 'supported');
  phase = 2;
  assert.equal((await review({ op: 'recheck' })).pending?.length, 2);
  assert.equal(inspectResearch('edits').claims[0].status, 'open');
  assert.equal((await review({ op: 'history' })).history?.[0].before[0].status, 'confirmed');
  const preview = await review({ op: 'preview_forget', claim });
  await assert.rejects(review({ op: 'forget', claim }), /Preview/);
  process.env.ALEXANDRIA_LOCAL_DIR = join(dir, 'second');
  await assert.rejects(review({ op: 'forget', claim, confirm: preview.confirm }), /unavailable/);
  process.env.ALEXANDRIA_LOCAL_DIR = dir;
  await review({ op: 'forget', claim, confirm: preview.confirm });
  assert.doesNotMatch(JSON.stringify(await review({ op: 'history' })), /records eleven|10 units/);
  await review({ op: 'forget', confirm: (await review({ op: 'preview_forget' })).confirm });
  assert.deepEqual(searchResearch(question), []);
});
void test('Crossref notices keep both providers, dates, missing status and duplicates distinct', async (t) => {
  const doi = '10.1234/test';
  let type = 'correction';
  t.mock.method(globalThis, 'fetch', async () => {
    if (!type) throw Error('offline');
    const n = { type, source: 'retraction-watch', updated: { 'date-parts': [[2020, 3, 2]] } };
    return Response.json({ message: { DOI: doi, 'updated-by': [n, n] } });
  });
  const c = await reviewDoi(doi, { retracted: false });
  assert.equal(c.status, 'corrected');
  assert.equal(c.notices.length, 1);
  assert.equal(c.notices[0].effective, '2020-03-02');
  type = 'retraction';
  assert.equal((await reviewDoi(doi, { retracted: false })).status, 'retracted');
  assert.equal((await reviewDoi(doi, { retracted: true })).notices.length, 2);
  type = '';
  assert.equal((await reviewDoi(doi, { retracted: false })).status, 'unknown');
});

void test('matching investigations are isolated, duplicates consolidate, interrupted saves can be erased', async (t) => {
  const dir = setup(t);
  register(source, {
    description: 'Birch',
    supportsIngest: true,
    ingestPolicy: 'allowed',
    async search() {
      return [];
    },
    async read() {
      return { title: 'Birch', authors: [], text };
    },
  });
  const observed = new Date().toISOString();
  const docs = [0, 1].map((i) => ({ source, work: String(i), text, current: true, observed }));
  const goals = ['Measurement', 'Replicated finding'];
  const { claims } = revise(
    goals,
    [],
    docs.map((p, i) => ({
      quote: p.text,
      claim: text,
      objective: i,
      citation: i + 1,
      stance: 'support',
    })),
    docs,
    1,
  );
  const run = {
    runId: 'duplicate',
    actor: 'local-stdio',
    question,
    started: observed,
    claims,
    objectives: goals,
  };
  saveResearch(run, docs);
  const scope = await editResearch('duplicate', { op: 'preview_forget' });
  process.env.ALEXANDRIA_LOCAL_DIR = join(dir, 'other');
  saveResearch(run, docs);
  await assert.rejects(
    editResearch('duplicate', { op: 'forget', confirm: scope.confirm }),
    /Preview/,
  );
  await editResearch('duplicate', { op: 'tag', tags: ['other'] });
  process.env.ALEXANDRIA_LOCAL_DIR = dir;
  assert.deepEqual(inspectResearch('duplicate').tags, []);
  await editResearch('duplicate', { op: 'consolidate', claim: claims[0].id, other: claims[1].id });
  const current = inspectResearch('duplicate');
  assert.equal(current.claims.length, 1);
  assert.equal(current.claims[0].evidence.length, 2);
  assert.deepEqual(current.remaining, []);
  await editResearch('duplicate', { op: 'undo' });
  assert.equal(inspectResearch('duplicate').claims.length, 2);
  saveResearch({ ...run, runId: 'pending' }, docs, { partial: true });
  await editResearch('pending', {
    op: 'forget',
    confirm: (await editResearch('pending', { op: 'preview_forget' })).confirm,
  });
  assert.throws(() => inspectResearch('pending'));
  assert.equal(inspectResearch('duplicate').claims.length, 2);
});

void test('forget traverses corrected descendants, clears anchors and preserves unrelated records', async (t) => {
  setup(t);
  register(source, {
    description: 'Test',
    ingestPolicy: 'allowed',
    supportsIngest: true,
    freshness: 'static',
    async search() {
      return [];
    },
    async read() {
      return { title: 'Birch', authors: [], text };
    },
  });
  const observed = new Date().toISOString();
  record('root', observed);
  record('unrelated', observed);
  const root = inspectResearch('root');
  const claim = root.claims[0].id;
  const child = {
    question,
    objectives,
    started: observed,
    actor: 'local-stdio',
    runId: 'child',
    claims: root.claims,
  };
  saveResearch(child, [], { prior: root });
  await editResearch('child', { op: 'correct', claim, text: 'Corrected finding.' });
  const c = inspectResearch('child');
  saveResearch({ ...child, runId: 'third', claims: c.claims }, [], { prior: c });
  await editResearch('third', { op: 'correct', claim: c.claims[0].id, text: 'Later finding.' });
  const scope = await editResearch('root', { op: 'preview_forget', claim });
  assert.equal(scope.scope?.runs.length, 3);
  await editResearch('root', { op: 'forget', claim, confirm: scope.confirm });
  for (const id of ['root', 'child', 'third']) {
    const state = await editResearch(id, { op: 'history' });
    assert.doesNotMatch(JSON.stringify(state), /10 units|Corrected finding|Later finding/);
    assert.equal(inspectResearch(id).citations.length, 0);
  }
  assert.equal(inspectResearch('unrelated').claims[0].text, text);
});
void test('a forgotten tag no longer generates private recommendations', async (t) => {
  setup(t);
  register(source, {
    description: 'Test',
    ingestPolicy: 'allowed',
    supportsIngest: true,
    freshness: 'static',
    async search() {
      return [];
    },
    async read() {
      return { title: 'Birch', authors: [], text };
    },
  });
  const { localStore, closeLocalStore } = await import('../pipeline/providers/index.ts');
  const { localRecommend } = await import('./localRecommend.ts');
  process.env.VECTOR_STORE_PROVIDER = 'sqlite';
  process.env.EMBEDDING_PROVIDER = 'local';
  const db = await localStore();
  try {
    for (const id of ['0', '1', '2']) {
      await db.upsert(
        [
          {
            text,
            metadata: {
              source,
              sourceId: id,
              chunkIndex: 0,
              totalChunks: 1,
              title: 'Birch measurement',
              authors: [],
              qualityScore: 1,
            },
          },
        ],
        [Array(768).fill(1)],
        `library-${source}`,
      );
    }
    record('tagged', new Date().toISOString());
    await editResearch('tagged', { op: 'tag', tags: ['science'] });
    assert.equal((await localRecommend('tag', 'science', 3))[0].id, '2');
    const preview = await editResearch('tagged', { op: 'preview_forget' });
    await editResearch('tagged', { op: 'forget', confirm: preview.confirm });
    assert.deepEqual(await localRecommend('tag', 'science', 3), []);
  } finally {
    closeLocalStore();
  }
});

void test('a bounded recheck does not reuse unknown evidence, and a new objection survives clients', async (t) => {
  setup(t);
  const conflict = 'Birch recorded 9 units.';
  let calls = 0;
  register(source, {
    description: 'Birch',
    supportsIngest: true,
    ingestPolicy: 'allowed',
    async search() {
      return [];
    },
    async read(id) {
      calls++;
      return { title: 'Birch', authors: [], text: id === 'new' ? conflict : text };
    },
  });
  record('review', new Date().toISOString());
  const review = async (limit: number, objection = false) =>
    call({
      action: 'review',
      resume_id: 'review',
      max_calls: limit,
      edit: {
        op: 'recheck',
        claim: inspectResearch('review').claims[0].id,
        ...(objection
          ? {
              objection: {
                source,
                work: 'new',
                quote: conflict,
                effective: '2024-03-01T00:00:00Z',
              },
            }
          : {}),
      },
    });
  const paused = (await review(0)).checkpoint;
  assert.equal(calls, 0);
  assert.equal(paused.pending.length, 2);
  assert.equal(paused.affected.length, 1);
  assert.equal(paused.checkpoint.claims[0].status, 'open');
  assert.equal(paused.usage.partial, true);
  const resumed = await libraryResearch('', { resumeId: 'review', maxCalls: 0 });
  assert.deepEqual(resumed.continuation?.reused, []);
  assert.equal((await review(5)).checkpoint.checkpoint.claims[0].status, 'confirmed');
  await review(0, true);
  assert.equal((await review(5)).checkpoint.checkpoint.claims[0].status, 'open');
  const checked = (await review(5, true)).checkpoint;
  assert.equal(checked.checkpoint.claims[0].status, 'contradicted');
  assert.equal(checked.checkpoint.citations.length, 3);
  assert.equal((await review(5, true)).checkpoint.changed, false);
  const again = await call({ action: 'inspect', resume_id: 'review' });
  assert.equal(again.checkpoint.claims[0].status, 'contradicted');
  assert.equal(again.checkpoint.claims[0].evidence[2].effective, '2024-03-01T00:00:00Z');
  assert.match(again.checkpoint.remaining[0], /conflicting/i);
});
void test('explicit local change reviews preserve prior evidence, are idempotent and cannot revive forgotten records', async (t) => {
  setup(t);
  register(source, {
    description: 'test',
    supportsIngest: true,
    ingestPolicy: 'allowed',
    async search() {
      return [];
    },
    async read() {
      return { text, title: 'Birch', authors: [] };
    },
  });
  for (const observation of [
    { provider: 'manual', previous: 'a'.repeat(64), current: 'b'.repeat(64) },
    { provider: 'firecrawl', status: 'changed' },
    {
      provider: 'exa',
      hasChange: true,
      previousFetchedAt: '2026-12-12T00:00:00Z',
      fetchedAt: '2026-12-13T00:00:00Z',
    },
  ] as const) {
    const run = observation.provider;
    record(run, new Date().toISOString());
    const c = inspectResearch(run).claims[0];
    const event = {
      op: 'flag_change' as const,
      claim: c.id,
      evidence: c.evidence[0].id,
      observation,
    };
    await assert.rejects(editResearch(run, { ...event, evidence: '0'.repeat(64) }), /visible/);
    assert.equal((await editResearch(run, event)).changed, true);
    assert.equal((await editResearch(run, event)).changed, false);
    const entry = (await editResearch(run, { op: 'history' })).history?.[0];
    assert.equal(entry?.before[0].evidence[0].current, true);
    assert.equal(entry?.after[0].evidence[0].check, 'review:' + run);
    assert.equal(entry?.after[0].status, 'supported');
    const preview = await editResearch(run, { op: 'preview_forget' });
    await editResearch(run, { op: 'forget', confirm: preview.confirm });
    await assert.rejects(editResearch(run, event), /unavailable/);
  }
});
void test('replay public change statuses through MCP review, history and erasure', async (t) => {
  setup(t);
  register(source, {
    description: 'test',
    supportsIngest: true,
    ingestPolicy: 'allowed',
    async search() {
      return [];
    },
    async read() {
      return { text, title: 'Birch', authors: [] };
    },
  });
  const { observations } = JSON.parse(
    readFileSync(new URL('../../eval/fixtures/change-2268.json', import.meta.url), 'utf8'),
  );
  const run = 'public-diff-replay';
  record(run, new Date().toISOString());
  const claim = inspectResearch(run).claims[0];
  const review = async (edit: Record<string, unknown>) =>
    (await call({ action: 'review', resume_id: run, edit })).checkpoint;
  const apply = (status: string) =>
    review({
      op: 'flag_change',
      claim: claim.id,
      evidence: claim.evidence[0].id,
      observation: { provider: 'firecrawl', status },
    });
  assert.notEqual(observations[0].hash, observations[2].hash);
  assert.equal((await apply(observations[1].status)).changed, false);
  assert.equal((await apply(observations[3].status)).changed, true);
  const { history } = await review({ op: 'history' });
  assert.equal(history[0].before[0].status, 'confirmed');
  assert.equal(history[0].after[0].status, 'supported');
  await review({ op: 'forget', confirm: (await review({ op: 'preview_forget' })).confirm });
  assert.throws(() => inspectResearch(run), /unavailable/);
});
