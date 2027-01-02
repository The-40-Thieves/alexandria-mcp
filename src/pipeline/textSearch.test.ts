import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { register } from '../sources/registry.ts';
import { readPassage, searchPassages } from '../tools/passages.ts';
import type { Chunk } from '../types.ts';
import { closeLocalStore, localStore } from './providers/index.ts';
import { corpusPath } from './providers/local.ts';
import { SqliteVectorStore } from './providers/sqlite.ts';
import { fusePassages } from './textSearch.ts';

const source = 'audit-measurements';
function chunk(text: string, i = 0, doc = 'book'): Chunk {
  return {
    text,
    embedText: 'title ' + text,
    metadata: {
      source,
      sourceId: doc,
      title: 'title',
      authors: [],
      qualityScore: 1,
      chunkIndex: i,
      totalChunks: 2,
    },
  };
}
const vector = (i = 0) => Array.from({ length: 768 }, (_, j) => Number(i === j));
void test('refresh reuses moved inputs, replaces stale chunks and keeps both indexes consistent', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'alex-revision-'));
  const env = { ...process.env };
  t.after(() => {
    closeLocalStore();
    process.env = env;
    rmSync(dir, { recursive: true, force: true });
  });
  Object.assign(process.env, {
    TRANSPORT: 'stdio',
    ALEXANDRIA_LOCAL_DIR: dir,
    EMBEDDING_PROVIDER: 'local',
    VECTOR_STORE_PROVIDER: 'sqlite',
  });
  delete process.env.ALEXANDRIA_SQLITE_SEARCH;
  register(source, {
    description: 'fixture',
    freshness: 'static',
    supportsIngest: true,
    search() {
      return Promise.resolve([]);
    },
    read() {
      return Promise.reject(Error('offline'));
    },
  });
  const db = await localStore();
  const ns = 'test';
  const texts = ['alpha', 'beta'];
  const initial = texts.map((s, i) => chunk(s, i));
  await db.upsert(initial, [vector(1), vector(2)], ns);
  const [ref] = await searchPassages('alpha', 1, 'keyword');
  process.env.ALEXANDRIA_SQLITE_SEARCH = 'literal';
  assert.equal((await searchPassages('alpha', 1, 'keyword'))[0].id, ref.id);
  assert.equal(db.lexical('alpha', 5, [source]).length, 1);
  const one = db.lexical('alpha', 5, [source])[0];
  const two = db.lexical('beta', 5, [source])[0];
  assert.deepEqual(
    fusePassages([one, two], [two], 1).map((h) => h.text),
    ['beta'],
  );
  assert.deepEqual(db.lexical('OR " - *', 5, []), []);
  const calls: string[][] = [];
  const encoder = {
    dimensions: 768,
    async embed(batch: string[]) {
      calls.push(batch);
      return batch.map(() => vector(3));
    },
  };
  assert.equal(await db.refresh(initial, encoder, ns), 0);
  const update = [chunk('beta'), chunk('gamma', 1)];
  assert.equal(await db.refresh(update, encoder, ns), 2);
  assert.deepEqual(calls, [['title gamma']]);
  assert.equal((await db.query(vector(2), 1))[0].text, 'beta');
  assert.equal(db.lexical('alpha', 5, [source]).length, 0);
  assert.equal(db.lexical('gamma', 5, ['other']).length, 0);
  await assert.rejects(readPassage(ref.id), /Stale/);
  await assert.rejects(db.refresh([chunk('new'), chunk('duplicate')], encoder, ns), /UNIQUE/);
  assert.equal(db.lexical('gamma', 5, [source]).length, 1);
  await assert.rejects(
    db.refresh(
      initial,
      {
        dimensions: 768,
        embed() {
          return Promise.reject(Error('offline'));
        },
      },
      ns,
    ),
    /offline/,
  );
  assert.equal((await db.query(vector(2), 1))[0].text, 'beta');
  const second = new SqliteVectorStore(corpusPath());
  try {
    await assert.rejects(
      db.refresh(
        [chunk('third')],
        {
          dimensions: 768,
          async embed() {
            await second.refresh(
              [{ ...chunk('gamma'), embedText: 'changed heading gamma' }],
              encoder,
              ns,
            );
            return [vector()];
          },
        },
        ns,
      ),
      /changed during refresh/,
    );
  } finally {
    second.close();
  }
  assert.deepEqual(calls.at(-1), ['changed heading gamma']);
  assert.equal((await db.query(vector(), 5)).length, 1);
  assert.equal(db.lexical('beta', 5, [source]).length, 0);
  const doc = Array.from({ length: 140 }, (_, i) =>
    chunk(i === 139 ? 'literal "phrase" 100%_abc 日本語' : 'shared words', i, 'long'),
  );
  await db.upsert(
    doc,
    doc.map(() => vector()),
    ns,
  );
  for (const q of [
    '"phrase"',
    '100%_abc',
    '日本語',
    'ab',
    '%',
    'shared',
    'shared OR *',
    'nonsense',
  ]) {
    delete process.env.ALEXANDRIA_SQLITE_SEARCH;
    const scan = await searchPassages(q, 3, 'keyword');
    process.env.ALEXANDRIA_SQLITE_SEARCH = 'hybrid';
    assert.deepEqual(await searchPassages(q, 3, 'keyword'), scan);
  }
  const ranked = db.lexical('shared', 3, [source]);
  assert.equal(ranked.length, 3);
  assert.equal(fusePassages([ranked[1], ranked[0]], ranked, 3).length, 3);
  const expiring = chunk('deadline', 0, 'expired');
  expiring.metadata.expiresAt = new Date(Date.now() + 60000).toISOString();
  await db.upsert([expiring], [vector()], ns);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 120000 });
  assert.equal(db.lexical('deadline', 5, [source]).length, 0);
  assert.equal((await searchPassages('deadline', 2, 'keyword')).length, 0);
  await db.query(vector(), 1);
  assert.equal(db.lexical('deadline', 5, [source]).length, 0);
});
