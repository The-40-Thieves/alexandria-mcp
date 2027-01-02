import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Client } from 'pg';
import { closeLocalStore, localStore } from '../src/pipeline/providers/index.ts';
import { corpusPath, LOCAL_INDEX_ID } from '../src/pipeline/providers/local.ts';
import { validatePostgresUrl } from '../src/pipeline/providers/postgres.ts';
import { register } from '../src/sources/registry.ts';
import { libraryResearch } from '../src/tools/libraryResearch.ts';
import { readPassage, searchPassages } from '../src/tools/passages.ts';
import { privateMemory } from '../src/tools/privateMemory.ts';
import { revise } from '../src/tools/researchClaims.ts';
import { editResearch } from '../src/tools/researchEdit.ts';
import { inspectResearch, saveResearch, searchResearch } from '../src/tools/researchMemory.ts';
import { importLegacy } from './import-legacy.ts';
import { migrate } from './migrate.ts';

const url = process.env.ALEXANDRIA_TEST_POSTGRES;
if (!url) throw Error('Disposable PostgreSQL connection required');
validatePostgresUrl(url);
const client = new Client({ connectionString: url });
try {
  await client.connect();
  for (const name of ['001_postgres', '002_research'])
    await client.query(readFileSync('docs/sql/' + name + '.sql', 'utf8'));
} finally {
  await client.end();
}
const root = mkdtempSync(join(tmpdir(), 'alex-roundtrip-'));
const library = randomUUID();
const source = 'synthetic-study',
  text = 'Birch recorded 10 units.',
  question = 'What did Birch record?',
  runId = 'birch';
Object.assign(process.env, {
  ALEXANDRIA_DATABASE_URL: url,
  ALEXANDRIA_LIBRARY: library,
  TRANSPORT: 'stdio',
  ALEXANDRIA_LOCAL_DIR: root,
  VECTOR_STORE_PROVIDER: 'sqlite',
  EMBEDDING_PROVIDER: 'local',
});
register(source, {
  description: 'Synthetic',
  supportsIngest: true,
  freshness: 'static',
  ingestPolicy: 'allowed',
  search() {
    return Promise.resolve([]);
  },
  read() {
    return Promise.resolve({ text, title: 'Birch', authors: [] });
  },
});
try {
  const observed = new Date().toISOString();
  const objectives = ['Measurement', 'Future follow-up'];
  const docs = ['a', 'b'].map((work) => ({ source, work, text, observed, current: true }));
  const { claims } = revise(
    objectives,
    [],
    docs.map((_, i) => ({
      objective: 0,
      citation: i + 1,
      claim: text,
      quote: text,
      stance: 'support',
    })),
    docs,
    1,
  );
  const vector = Array.from({ length: 768 }, (_, i) => Number(i === 1));
  for (const d of docs)
    await (await localStore()).upsert(
      [
        {
          text,
          metadata: {
            source,
            sourceId: d.work,
            chunkIndex: 0,
            totalChunks: 1,
            title: 'Birch',
            authors: [],
            qualityScore: 1,
          },
        },
      ],
      [vector],
      'library-' + source,
    );
  saveResearch(
    { runId, actor: 'local-stdio', started: observed, question, objectives, claims },
    docs,
  );
  await editResearch(runId, {
    op: 'correct',
    claim: claims[0].id,
    text: 'Correction to 11 units.',
  });
  await editResearch(runId, { op: 'undo' });
  const expected = await editResearch(runId, { op: 'history' });
  const checkpoint = inspectResearch(runId);
  const ref = (await searchPassages('Birch', 1, 'keyword'))[0].id;
  closeLocalStore();
  const adjust = (model: string) => {
    const db = new DatabaseSync(corpusPath());
    try {
      db.prepare('UPDATE corpus_config SET model=?').run(model);
    } finally {
      db.close();
    }
  };
  for (const model of [
    LOCAL_INDEX_ID.replace(':q8:', ':f32:'),
    LOCAL_INDEX_ID.replace('768', '1536'),
    LOCAL_INDEX_ID.replace('@', '@other-'),
    LOCAL_INDEX_ID.replace('nomic', 'other'),
  ]) {
    adjust(model);
    const denied = await migrate('push');
    assert.equal(denied.compatible, false);
    await assert.rejects(migrate('push', denied.confirm), /incompatible/);
  }
  adjust(LOCAL_INDEX_ID);
  const preview = await migrate('push');
  assert.equal(preview.passages, 2);
  await assert.rejects(migrate('push', 'incorrect'));
  const interrupt = () => {
    throw Error('Interrupted after first vector');
  };
  await assert.rejects(migrate('push', preview.confirm, interrupt));
  assert.deepEqual(await migrate('push'), preview);
  await migrate('push', preview.confirm);
  assert.equal((await migrate('push')).conflict, true);
  await assert.rejects(migrate('push', preview.confirm));
  closeLocalStore();
  Object.assign(process.env, {
    ALEXANDRIA_LOCAL_DIR: join(root, 'second'),
    VECTOR_STORE_PROVIDER: 'postgres',
  });
  assert.deepEqual(
    await privateMemory(true, () => editResearch(runId, { op: 'history' })),
    expected,
  );
  assert.equal((await readPassage(ref)).text, text);
  assert.deepEqual(
    await privateMemory(true, () => Promise.resolve(inspectResearch(runId))),
    checkpoint,
  );
  await privateMemory(true, () => editResearch(runId, { op: 'tag', tags: ['forest'] }));
  process.env.ALEXANDRIA_LIBRARY = randomUUID();
  assert.deepEqual(await privateMemory(true, () => Promise.resolve(searchResearch('Birch'))), []);
  process.env.ALEXANDRIA_LIBRARY = library;
  process.env.ALEXANDRIA_DATABASE_URL = 'postgres://localhost:1/unreachable';
  await assert.rejects(
    privateMemory(true, () => editResearch(runId, { op: 'tag', tags: ['outage'] })),
  );
  process.env.ALEXANDRIA_DATABASE_URL = url;
  const pull = await migrate('pull');
  await assert.rejects(migrate('pull', pull.confirm, interrupt));
  assert.deepEqual(await migrate('pull'), pull);
  await migrate('pull', pull.confirm);
  process.env.VECTOR_STORE_PROVIDER = 'sqlite';
  assert.deepEqual(inspectResearch(runId), { ...checkpoint, tags: ['forest'] });
  assert.equal((await readPassage(ref)).text, text);
  assert.equal((await (await localStore()).query(vector, 2)).length, 2);
  const resumed = await libraryResearch('', { resumeId: runId, maxCalls: 0 });
  assert.equal(resumed.continuation?.from, runId);
  assert.equal(resumed.claims[0].id, claims[0].id);
  assert.ok(resumed.remaining.includes(objectives[1]));
  const forget = await editResearch(runId, { op: 'preview_forget' });
  await editResearch(runId, { op: 'forget', confirm: forget.confirm });
  assert.deepEqual(searchResearch('Birch'), []);
  if (process.argv.includes('--replica')) {
    if (new URL(url).hostname !== '127.0.0.1')
      throw Error('Replica checks require local disposable PostgreSQL');
    closeLocalStore();
    const replica = new Client({ connectionString: url });
    await replica.connect();
    try {
      await replica.query('BEGIN');
      await replica.query(
        'CREATE ROLE service_role; CREATE TABLE public.source_docs(source_url text,mcp_name text,title text,source text,chunk_count int,indexed_at timestamptz,unique(source_url,mcp_name)); CREATE TABLE public.knowledge_chunks(content text,embedding vector,mcp_name text, metadata jsonb)',
      );
      await replica.query(readFileSync('docs/sql/ingest_library_document.sql', 'utf8'));
      for (const d of docs) {
        const metadata = {
          source,
          sourceId: d.work,
          title: 'Birch',
          authors: ['Test'],
          section: 'Results',
          chunkIndex: 0,
          totalChunks: 1,
          qualityScore: 1,
        };
        await replica.query("SELECT public.ingest_library_document('knowledge_chunks',$1,$2,$3)", [
          d.work,
          'library-' + source,
          JSON.stringify([{ content: text, embedding: [1, 0], metadata }]),
        ]);
      }
      const { rows } = await replica.query(
        'SELECT mcp_name,content,metadata FROM public.knowledge_chunks',
      );
      assert.equal(rows.length, 2);
      const dest = join(root, 'legacy');
      process.env.ALEXANDRIA_LOCAL_DIR = dest;
      cpSync('data/models/nomic-ai', join(dest, 'models', 'nomic-ai'), { recursive: true });
      const data = {
        library,
        rows: [
          ...rows,
          { ...rows[0], mcp_name: 'foreign' },
          { ...rows[0], metadata: { ...rows[0].metadata, expiresAt: '2000-01-01' } },
          {
            ...rows[0],
            mcp_name: 'library-uspto',
            metadata: { ...rows[0].metadata, source: 'uspto' },
          },
        ],
      };
      await assert.rejects(importLegacy({ ...data, library: 'foreign' }));
      const plan = await importLegacy(data);
      assert.deepEqual(plan.skipped, { restricted: 1, expiring: 1, scope: 1, attribution: 0 });
      assert.equal(plan.passages, 2);
      await assert.rejects(importLegacy(data, 'stale'));
      await importLegacy(data, plan.confirm);
      assert.equal((await readPassage(ref)).text, text);
      assert.equal((await searchPassages('Birch', 2, 'keyword')).length, 2);
      assert.equal((await (await localStore()).query(vector, 2)).length, 2);
      await assert.rejects(importLegacy(data, plan.confirm));
      console.log(
        'PASS local legacy RPC replica, 2 real local embeddings, 3 skips, stable citation, 4 incompatible profiles refused and migrated investigation resumed',
      );
    } finally {
      await replica.query('ROLLBACK');
      await replica.end();
    }
  }
  console.log(
    'PASS SQLite / pgvector / SQLite: 2 passages, same links, verdict, history, tags, isolation, outage, interrupted transfers, rollback, retry, vector search and erasure',
  );
} finally {
  closeLocalStore();
  rmSync(root, { recursive: true, force: true });
}
