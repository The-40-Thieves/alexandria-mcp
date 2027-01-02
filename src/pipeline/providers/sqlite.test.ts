import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { register } from '../../sources/registry.ts';
import type { Chunk } from '../../types.ts';
import { corpusSearch } from '../corpusSearch.ts';
import { ingestText } from '../index.ts';
import { resolveConfig } from './index.ts';
import { corpusPath, DIMENSIONS } from './local.ts';
import { SqliteVectorStore } from './sqlite.ts';

function vector(index: number) {
  return Array.from({ length: DIMENSIONS }, (_, i) => (i === index ? 1 : 0));
}

function chunk(source: string, ordinal = 0): Chunk {
  return {
    text: `Sample passage ${ordinal}`,
    metadata: {
      title: 'Example',
      source,
      sourceId: 'doc',
      authors: [],
      chunkIndex: ordinal,
      totalChunks: 2,
      qualityScore: 1,
      attribution: 'Example library',
    },
  };
}

void test('local defaults, hosted compatibility and empty corpus avoid model downloads', async (t) => {
  const original = { ...process.env };
  const root = mkdtempSync(join(tmpdir(), 'alex-empty-'));
  t.after(() => {
    process.env = original;
    rmSync(root, { recursive: true, force: true });
  });
  process.env.ALEXANDRIA_LOCAL_DIR = root;
  process.env.TRANSPORT = 'stdio';
  delete process.env.SUPABASE_URL;
  delete process.env.EMBEDDING_PROVIDER;
  delete process.env.VECTOR_STORE_PROVIDER;
  register('local_test_fixture', {
    description: 'Fixture',
    supportsIngest: true,
    freshness: 'static',
    read() {
      return Promise.resolve({ title: 'Item', authors: [] });
    },
    search() {
      return Promise.resolve([]);
    },
  });
  assert.deepEqual(resolveConfig(), { embedding: 'local', vectorStore: 'sqlite' });
  assert.deepEqual(await corpusSearch('test'), []);
  assert.equal(existsSync(corpusPath()), false);
  process.env.TRANSPORT = 'http';
  assert.deepEqual(await corpusSearch('disabled'), []);
  assert.equal(resolveConfig().vectorStore, 'supabase');
  process.env.TRANSPORT = 'stdio';
  process.env.SUPABASE_URL = 'https://example.org';
  assert.deepEqual(resolveConfig(), { embedding: 'openai', vectorStore: 'supabase' });
  process.env.EMBEDDING_PROVIDER = 'local';
  assert.equal(resolveConfig().vectorStore, 'sqlite');
  process.env.VECTOR_STORE_PROVIDER = 'postgres';
  assert.deepEqual(resolveConfig(), { embedding: 'local', vectorStore: 'postgres' });
  process.env.EMBEDDING_PROVIDER = 'openai';
  assert.equal(resolveConfig().vectorStore, 'postgres');
  process.env.VECTOR_STORE_PROVIDER = 'sqlite';
  assert.equal(resolveConfig().embedding, 'openai');
  process.env.EMBEDDING_PROVIDER = 'local';
  process.env.VECTOR_STORE_PROVIDER = 'supabase';
  assert.throws(() => resolveConfig(), /Incompatible providers/);
});

void test('local writes are atomic across retry, reopen and duplicate checks', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'alex-sqlite-'));
  const file = join(root, 'test.sqlite');
  let db = new SqliteVectorStore(file);
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  const chunks = [chunk('first'), chunk('first', 1)];
  await assert.rejects(db.upsert(chunks, [vector(0), [1]], 'a'), /768/);
  for (const invalid of [new Array<number>(768), Array<number>(768).fill(Number.MAX_VALUE)]) {
    await assert.rejects(db.upsert(chunks, [vector(0), invalid], 'a'), /finite local embedding/);
  }
  await assert.rejects(db.upsert(chunks, new Array<number[]>(2), 'a'), /Missing local embeddings/);
  assert.equal(db.isEmpty(), true);
  assert.equal(await db.isDuplicate('doc', 'a'), false);
  assert.equal(await db.upsert(chunks, [vector(0), vector(1)], 'a'), 2);
  db.close();
  db = new SqliteVectorStore(file);
  assert.equal(await db.upsert(chunks, [vector(0), vector(1)], 'a'), 0);
  assert.equal(await db.upsert([chunk('second')], [vector(2)], 'b'), 1);
  assert.equal((await db.query(vector(0), 5, { sources: [] })).length, 3);
  const [hit] = await db.query(vector(0), 1, { sources: ['second'] });
  assert.equal(hit.source, 'second');
  assert.equal(hit.metadata.attribution, 'Example library');
  assert.equal((await db.query(vector(1), 1))[0].chunkIndex, 1);
  assert.deepEqual(await db.query(vector(0), 1, { sources: ['missing'] }), []);
});

void test('expired vectors and text are removed together and may be re-ingested', async (t) => {
  const db = new SqliteVectorStore(':memory:');
  t.after(() => {
    db.close();
  });
  const entry = chunk('timed');
  const now = Date.now();
  const clock = t.mock.method(Date, 'now', () => now);
  entry.metadata.expiresAt = new Date(now + 1000).toISOString();
  await db.upsert([entry], [vector(3)], 'timed');
  assert.equal((await db.query(vector(3), 2)).length, 1);
  clock.mock.mockImplementation(() => now + 1001);
  assert.deepEqual(await db.query(vector(3), 2), []);
  assert.equal(await db.isDuplicate('doc', 'timed'), false);
  await assert.rejects(db.upsert([entry], [vector(3)], 'timed'), /expired/);
  await db.upsert([chunk('timed')], [vector(3)], 'timed');
  assert.equal((await db.query(vector(3), 2)).length, 1);
});

void test('refuses an incompatible model even at equal dimensions', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'alex-compat-'));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const file = join(root, 'test.sqlite');
  new SqliteVectorStore(file).close();
  const raw = new DatabaseSync(file);
  raw.exec("UPDATE corpus_config SET model='other:768'");
  raw.close();
  assert.throws(() => new SqliteVectorStore(file), /re-ingest/);
});

void test('ingestion retains the end of a document beyond the read preview limit', async (t) => {
  const db = new SqliteVectorStore(':memory:');
  t.after(() => db.close());
  const body =
    'The catalog records observations of seasonal changes in river water temperature and spring rainfall. '.repeat(
      4,
    );
  const text = `${`${body}\n\n`.repeat(520)}${body} Final marker beyond preview.`;
  assert.ok(text.length > 200000);
  const embedder = {
    dimensions: DIMENSIONS,
    embed(texts: string[]) {
      return Promise.resolve(texts.map((s) => vector(s.includes('Final marker') ? 2 : 1)));
    },
  };
  const report = await ingestText(
    text,
    'fixture',
    'large',
    'A field journal',
    [],
    undefined,
    undefined,
    undefined,
    undefined,
    { embedder, store: db },
  );
  assert.ok(report.chunksWritten > 1);
  assert.match((await db.query(vector(2), 1))[0].text, /Final marker/);
});
