import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { closeLocalStore, localStore } from '../pipeline/providers/index.ts';
import { register } from '../sources/registry.ts';
import { requestContext } from '../utils/http.ts';
import { readPassage, searchPassages } from './passages.ts';

void test('passage references validate revision, context, policy and private access', async (t) => {
  const old = { ...process.env };
  const dir = mkdtempSync(join(tmpdir(), 'passage-'));
  t.after(() => {
    closeLocalStore();
    process.env = old;
    rmSync(dir, { recursive: true, force: true });
  });
  Object.assign(process.env, {
    ALEXANDRIA_LOCAL_DIR: dir,
    TRANSPORT: 'stdio',
    VECTOR_STORE_PROVIDER: 'sqlite',
    EMBEDDING_PROVIDER: 'local',
  });
  const source = 'section-test';
  const adapter = {
    description: 'test',
    supportsIngest: true,
    freshness: 'static' as const,
    search() {
      return Promise.resolve([]);
    },
    read() {
      return Promise.reject(Error('offline'));
    },
  };
  register(source, adapter);
  const rows = Array.from({ length: 5 }, (_, i) => ({
    text: `Test passage ${i}.`,
    metadata: {
      source,
      sourceId: 'paper:one',
      title: 'Fixture',
      authors: [],
      chunkIndex: i,
      totalChunks: 5,
      qualityScore: 1,
    },
  }));
  await (await localStore()).upsert(
    rows,
    rows.map(() => Array(768).fill(1)),
    'library-section-test',
  );
  const [hit] = await searchPassages('passage 2', 1, 'keyword');
  const page = await readPassage(hit.id, 1);
  assert.equal(page.text, 'Test passage 2.');
  assert.deepEqual(
    page.context.map((r) => r.index),
    [1, 3],
  );
  const data = JSON.parse(Buffer.from(hit.id, 'base64url').toString());
  const forged = () => Buffer.from(JSON.stringify(data)).toString('base64url');
  data[3] = 'old';
  await assert.rejects(readPassage(forged()), /Stale/);
  data[2] = 50;
  await assert.rejects(readPassage(forged()), /Missing/);
  await assert.rejects(readPassage(hit.id, 3), /Invalid/);
  process.env.EMBEDDING_PROVIDER = 'openai';
  await assert.rejects(searchPassages('query', 5, 'semantic'), /local embedder/);
  assert.equal((await searchPassages('passage 2', 1, 'keyword')).length, 1);
  await assert.rejects(
    requestContext.run({ publicHttp: true }, () => readPassage(hit.id)),
    /stdio/,
  );
  register(source, { ...adapter, supportsIngest: false, ingestPolicy: 'forbidden' });
  await assert.rejects(readPassage(hit.id), /restricted/);
  assert.deepEqual(await searchPassages('Test', 5, 'keyword'), []);
});
