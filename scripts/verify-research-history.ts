import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { register } from '../src/sources/registry.ts';
import { libraryResearch } from '../src/tools/libraryResearch.ts';
import { revise } from '../src/tools/researchClaims.ts';
import { editResearch } from '../src/tools/researchEdit.ts';
import { inspectResearch, saveResearch } from '../src/tools/researchMemory.ts';

const stage = process.argv[2];
if (!stage) {
  const dir = mkdtempSync(join(tmpdir(), 'alex-verdict-'));
  try {
    const env = { ...process.env };
    for (const key of Object.keys(env))
      if (/^(ALEXANDRIA_|OPENAI_|SUPABASE_)|(_API_KEY|_API_TOKEN)$/.test(key)) delete env[key];
    Object.assign(env, {
      TRANSPORT: 'stdio',
      VECTOR_STORE_PROVIDER: 'sqlite',
      EMBEDDING_PROVIDER: 'local',
      ALEXANDRIA_LOCAL_DIR: dir,
      ALEXANDRIA_STATE_DB: ':memory:',
    });
    for (const step of ['save', 'resume', 'correct', 'retract', 'replay'])
      execFileSync(process.execPath, [import.meta.filename, step, dir], { env, stdio: 'inherit' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else {
  assert.ok(
    process.argv[3]?.startsWith(join(tmpdir(), 'alex-verdict-')) &&
      process.argv[3] === process.env.ALEXANDRIA_LOCAL_DIR,
  );
  const runId = 'history',
    source = 'trial',
    observed = new Date().toISOString(),
    doi = '10.1234/late';
  const docs = [
    'Ten units.',
    'Ten units.',
    'Independent claim.',
    'Independent claim.',
    'Lake A.',
    'Lake B.',
    'Preliminary result.',
  ].map((text, i) => ({ source, text, work: String(i), observed, current: true }));
  const objectives = ['Measurement', 'Control', 'Location', 'Preliminary', 'Follow up'];
  const { claims } = revise(
    objectives,
    [],
    docs.map((p, i) => ({
      objective: i < 6 ? Math.floor(i / 2) : 3,
      claim: i === 5 ? 'Lake A.' : p.text,
      quote: p.text,
      stance: i === 5 ? 'contradict' : 'support',
      citation: i + 1,
    })),
    docs,
    1,
  );
  register(source, {
    description: 'Trial',
    supportsIngest: true,
    ingestPolicy: 'allowed',
    search() {
      return Promise.resolve([]);
    },
    read(id) {
      return Promise.resolve({
        title: 'Report',
        authors: [],
        text: docs[Number(id)].text,
        doi: id === '0' ? doi : undefined,
      });
    },
  });
  const notice = {
    type: stage === 'correct' ? 'correction' : 'retraction',
    source: 'retraction-watch',
    updated: { 'date-parts': [[2024, 2, 9]] },
  };
  globalThis.fetch = (u) =>
    Promise.resolve(
      String(u).includes('api.openalex.org')
        ? Response.json({ results: [{ doi, is_retracted: false }] })
        : Response.json({ message: { DOI: doi, 'updated-by': [notice, notice] } }),
    );
  if (stage === 'save')
    saveResearch(
      { runId, actor: 'local-stdio', question: 'Measures?', started: observed, objectives, claims },
      docs,
    );
  if (['correct', 'retract', 'replay'].includes(stage))
    await editResearch(runId, { op: 'recheck' });
  const now = inspectResearch(runId);
  const first = ['save', 'resume'].includes(stage);
  assert.deepEqual(
    now.claims.map((c) => c.status),
    [first ? 'confirmed' : 'supported', 'confirmed', 'contradicted', 'supported', 'open'],
  );
  assert.equal(now.citations.length, 7);
  assert.ok(now.remaining.includes('Follow up'));
  const result = await libraryResearch('', { resumeId: runId, maxCalls: 0 });
  assert.deepEqual(result.continuation?.reused, first ? objectives.slice(0, 2) : ['Control']);
  if (stage === 'replay') {
    const history = (await editResearch(runId, { op: 'history' })).history ?? [];
    assert.equal(history.length, 2);
    assert.equal(history[0].before[0].status, 'confirmed');
    assert.deepEqual(
      history.map((h) => h.after[0].evidence[0].check),
      ['corrected', 'retracted'],
    );
    const review = history[1].after[0].evidence[0].grade?.signals.review;
    assert.equal(review?.notices.length, 1);
    assert.equal(review.notices[0].effective, '2024-02-09');
  }
  console.log(
    stage,
    now.claims.map((c) => c.status),
    now.remaining,
  );
}
