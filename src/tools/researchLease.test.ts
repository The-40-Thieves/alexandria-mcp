import assert from 'node:assert/strict';
import { channel } from 'node:diagnostics_channel';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { corpusPath } from '../pipeline/providers/local.ts';
import { researchMeter, reserveResearchCall } from '../utils/researchBudget.ts';
import { libraryResearch } from './libraryResearch.ts';
import { empty, projection, restore, snapshot } from './privateMemory.ts';
import { editResearch } from './researchEdit.ts';
import { acquireResearch, releaseResearch } from './researchLease.ts';
import { inspectResearch, saveResearch } from './researchMemory.ts';

void test('reservation ownership, expiration, projected snapshots and bounded retention', () => {
  const db = new DatabaseSync(':memory:');
  try {
    restore(db, empty);
    projection.run(db, () => {
      const claim = () => acquireResearch('q', {}, 'a', 'a');
      const first = claim();
      assert.ok('token' in first);
      assert.throws(claim, /already running/);
      assert.throws(() => acquireResearch('new', {}, 'a', 'a'), /immutable/);
      assert.equal(snapshot(db), empty);
      const other = new DatabaseSync(':memory:');
      try {
        restore(other, snapshot(db, true));
        projection.run(other, () => assert.throws(claim, /already running/));
      } finally {
        other.close();
      }
      db.exec('UPDATE research_leases SET expires=0');
      const second = claim();
      assert.ok('token' in second);
      const run = {
        question: 'q',
        runId: 'a',
        actor: 'local-stdio',
        started: new Date().toISOString(),
        objectives: [],
        claims: [],
      };
      assert.throws(() => saveResearch(run, [], { owner: first }), /Stale/);
      releaseResearch(first, false);
      assert.throws(claim, /already running/);
      releaseResearch(second, true);
      assert.throws(claim, /uncertain/);
      db.exec('UPDATE research_leases SET expires=0');
      for (let i = 0; i < 256; i++) acquireResearch('q', {}, String(i), String(i));
      assert.throws(claim, /limit/);
    });
  } finally {
    db.close();
  }
});
void test('replays, telemetry, cancellation and forgetting preserve the private boundary', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'research-retry-'));
  const prior = { ...process.env };
  const metrics: unknown[] = [];
  const events = channel('alexandria.research.metrics');
  const collect = (m: unknown) => {
    metrics.push(m);
  };
  events.subscribe(collect);
  t.after(() => {
    events.unsubscribe(collect);
    process.env = prior;
    rmSync(dir, { recursive: true, force: true });
  });
  Object.assign(process.env, { TRANSPORT: 'stdio', ALEXANDRIA_LOCAL_DIR: dir });
  const opts = { save: true, runId: 'SECRET-ID', maxCalls: 0 };
  const query = 'SECRET-QUESTION https://example.org/private?token=secret';
  const first = await libraryResearch(query, opts);
  const retry = await libraryResearch(query, { maxMinutes: 6, breadth: 4, depth: 2, ...opts });
  assert.deepEqual(retry.saved, { ...first.saved, duplicate: true });
  assert.equal(retry.usage?.calls, 0);
  assert.equal(retry.usage?.costUsd, 0);
  await assert.rejects(libraryResearch(query, { ...opts, depth: 3 }), /immutable/);
  assert.equal(inspectResearch(opts.runId).partial, true);
  assert.ok(metrics.length >= 2);
  for (const row of metrics) {
    assert.deepEqual(Object.keys(row as object).sort(), [
      'cacheHits',
      'calls',
      'costUsd',
      'elapsedMs',
      'outcome',
      'tokens',
    ]);
    assert.doesNotMatch(JSON.stringify(row), /SECRET|example|token=|https:|runId/);
  }
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(libraryResearch(query, { ...opts, signal: ac.signal }), {
    name: 'AbortError',
  });
  const meter = {
    signal: ac.signal,
    tokens: 0,
    calls: 0,
    maxCalls: 1,
    deadline: Infinity,
    exhausted: false,
  };
  assert.throws(() => researchMeter.run(meter, () => reserveResearchCall()), {
    name: 'AbortError',
  });
  assert.equal(meter.calls, 0);
  const stale = acquireResearch(query, {}, 'child', opts.runId);
  assert.ok('token' in stale);
  const preview = await editResearch(opts.runId, { op: 'preview_forget' });
  assert.ok('confirm' in preview);
  await editResearch(opts.runId, { op: 'forget', confirm: preview.confirm });
  assert.throws(() => inspectResearch(opts.runId), /unavailable/);
  assert.throws(
    () =>
      saveResearch(
        {
          question: query,
          runId: 'child',
          actor: 'local-stdio',
          started: new Date().toISOString(),
          objectives: [],
          claims: [],
        },
        [],
        { owner: stale },
      ),
    /Stale/,
  );
  const db = new DatabaseSync(corpusPath());
  try {
    assert.equal(db.prepare('SELECT count(*) n FROM research_leases').get()?.n, 0);
  } finally {
    db.close();
  }
});
