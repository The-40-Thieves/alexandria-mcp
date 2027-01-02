// Deterministic source and loopback chat fixtures. Every arm uses a fresh Node process.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { register } from '../src/sources/registry.ts';
import { libraryResearch } from '../src/tools/libraryResearch.ts';
import { inspectResearch, searchResearch } from '../src/tools/researchMemory.ts';
import { researchMeter, reserveResearchCall } from '../src/utils/researchBudget.ts';
import { createFixtureServer } from './fixture-http.ts';

const fixture = JSON.parse(readFileSync('eval/memory-v1.json', 'utf8'));
const question = 'What did Birch record, and where?';
const objectives = ['Measurement', 'Location'];
const findings: string[] = [fixture.sessions[0][3], 'The site was Lake A.'];
const arm = process.argv[2];
if (!arm) {
  const root = mkdtempSync(join(tmpdir(), 'alex-replay-'));
  try {
    const env = { ...process.env };
    for (const k of Object.keys(env)) if (/^(ALEXANDRIA_|OPENAI_)/.test(k)) delete env[k];
    Object.assign(env, {
      TRANSPORT: 'stdio',
      // Synthetic ledger prices. The loopback service does not charge real money.
      ALEXANDRIA_RESEARCH_HOST_USD: '{"127.0.0.1":"0.001"}',
      ALEXANDRIA_RESEARCH_CLIENT_DAILY_USD: '0.1',
      ALEXANDRIA_RESEARCH_DEPLOYMENT_DAILY_USD: '0.1',
      NODE_ENV: 'test',
      ALEXANDRIA_STATE_DB: ':memory:',
      ALEXANDRIA_LOCAL_DIR: root,
    });
    const run = (mode: string) =>
      JSON.parse(
        execFileSync(process.execPath, [process.argv[1], mode], { encoding: 'utf8', env }),
      );
    const prefix = run('interrupt');
    const resumed = run('resume');
    const duplicate = run('duplicate');
    assert.equal(duplicate.calls, 0);
    assert.equal(duplicate.costUsd, 0);
    assert.deepEqual(duplicate.queries, []);
    const fresh = run('fresh');
    const disabled = run('disabled');
    const reused = run('reuse');
    const refresh = run('refresh');
    const partial = run('budget');
    for (const row of [resumed, fresh, disabled, reused, refresh]) {
      assert.deepEqual(row.evidence, fresh.evidence);
      assert.deepEqual(row.findings, findings);
      assert.equal(row.partial, false);
    }
    assert.equal(fresh.evidence.length, 4);
    assert.deepEqual(resumed.queries, ['location', 'counterexample']);
    assert.deepEqual(resumed.continuation.reused, [objectives[0]]);
    assert.deepEqual(resumed.continuation.reopened, [objectives[1]]);
    assert.ok(resumed.calls < fresh.calls && resumed.tokens < fresh.tokens);
    assert.equal(reused.calls, 0);
    assert.equal(reused.costUsd, 0);
    assert.equal(resumed.costUsd, 0.007);
    assert.equal(fresh.costUsd, 0.011);
    assert.equal(refresh.costUsd, 0.01);
    assert.equal(partial.costUsd, 0.001);
    assert.equal(partial.calls, 1);
    assert.equal(partial.partial, true);
    console.log(
      JSON.stringify(
        {
          version: 1,
          fixture: 'Birch restart',
          prefix,
          duplicate,
          rows: [fresh, resumed, disabled, reused, refresh, partial],
        },
        null,
        2,
      ),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
} else {
  register('birch', {
    description: 'Birch',
    supportsIngest: true,
    ingestPolicy: 'allowed',
    search() {
      return Promise.resolve([]);
    },
    read() {
      return Promise.resolve({ title: 'Birch', text: '', authors: [] });
    },
  });
  const queries: string[] = [];
  const seen: number[] = [];
  const chat = createFixtureServer(async (req, res) => {
    let body = '';
    for await (const piece of req) body += piece;
    const [system, user] = JSON.parse(body).messages.map((m: { content: string }) => m.content);
    function respond() {
      if (system.includes('scoping a research pass')) return { objectives };
      if (system.includes('planning a research pass'))
        return {
          queries: [
            user.includes('independent counterexamples')
              ? 'counterexample'
              : user.includes('Still unresolved: Location') &&
                  !user.includes('Still unresolved: Measurement')
                ? 'location'
                : 'measurement',
          ],
        };
      if (system.includes('extract structured learnings'))
        return { learnings: findings.filter((s) => user.includes(s)), followUps: [] };
      if (system.includes('track coverage'))
        return {
          evidence: seen.map((objective, i) => ({
            objective,
            citation: i + 1,
            quote: findings[objective],
            claim: findings[objective],
            stance: 'support',
          })),
        };
      if (system.includes('write a research report'))
        return {
          report: findings
            .filter((s) => user.includes(s))
            .map((s, i) => `${s} [${2 * i + 1}]`)
            .join(' '),
        };
      return { unsupported: [] };
    }
    const content = JSON.stringify(respond());
    const tokens = Math.ceil((body.length + content.length) / 4);
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        id: 'replay',
        model: 'fixture',
        usage: { total_tokens: tokens },
        choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
      }),
    );
  });
  await new Promise<void>((ok) => chat.listen(0, '127.0.0.1', ok));
  process.env.ALEXANDRIA_BASE_URL = `http://127.0.0.1:${(chat.address() as AddressInfo).port}/v1`;
  process.env.ALEXANDRIA_API_KEY = 'offline';
  try {
    const resumeId =
      arm === 'resume' || arm === 'duplicate'
        ? 'interrupt'
        : ['refresh', 'reuse', 'budget'].includes(arm)
          ? 'resume'
          : undefined;
    if (resumeId) {
      assert.ok(searchResearch('Birch').some((m) => m.runId === resumeId));
      const prior = inspectResearch(resumeId);
      if (arm === 'resume') {
        assert.deepEqual(prior.remaining, ['Location']);
        assert.equal(prior.partial, true);
        assert.equal(prior.citations.length, 2);
      }
    }
    const started = performance.now();
    const result = await libraryResearch(
      resumeId ? '' : question,
      {
        depth: 3,
        breadth: 2,
        save: arm !== 'disabled',
        runId: arm === 'duplicate' ? 'resume' : arm,
        resumeId,
        refresh: arm === 'refresh' || arm === 'budget',
        maxCalls: arm === 'budget' ? 1 : 40,
      },
      (info) => {
        if (arm === 'interrupt' && info.message.includes('new source(s)')) {
          const usage = researchMeter.getStore();
          console.log(
            JSON.stringify({
              arm,
              queries,
              calls: usage?.calls,
              tokens: usage?.tokens,
              ms: Math.round(performance.now() - started),
              usd: 0,
            }),
          );
          throw Error('fixture interruption');
        }
      },
      {
        answerFn: async (q) => {
          reserveResearchCall();
          queries.push(q);
          const objective = q === 'measurement' ? 0 : 1;
          const ids = q === 'counterexample' ? [] : [`${q}-1`, `${q}-2`];
          seen.push(...ids.map(() => objective));
          return {
            answer: ids.length ? `${findings[objective]} [1]` : '',
            citations: ids.map((id, i) => ({ id, n: i + 1, title: id, source: 'birch' })),
            passages: ids.map((_, i) => ({ n: i + 1, text: findings[objective] })),
            results: [],
            warnings: [],
            routing: [],
          };
        },
      },
    );
    assert.notEqual(arm, 'interrupt');
    if (arm === 'duplicate') assert.equal(result.saved?.duplicate, true);
    if (arm === 'budget') assert.ok(inspectResearch(arm).partial);
    if (arm === 'disabled') assert.deepEqual(searchResearch(arm), []);
    const confirmed = result.claims.filter((c) => c.status === 'confirmed');
    console.log(
      JSON.stringify({
        arm,
        queries,
        ...result.usage,
        ms: result.elapsedMs,
        usd: 0,
        continuation: result.continuation,
        findings: confirmed.map((c) => c.text),
        evidence: confirmed
          .flatMap((c) => c.evidence.filter((e) => e.current).map((e) => e.id))
          .sort(),
      }),
    );
  } catch (err) {
    if (arm !== 'interrupt' || !(err instanceof Error) || err.message !== 'fixture interruption')
      throw err;
  } finally {
    chat.close();
  }
}
