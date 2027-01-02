import assert from 'node:assert/strict';
import test from 'node:test';
import { corpusSearch } from '../corpusSearch.ts';
import { buildVectorStoreProvider, indexProfile, resolveConfig } from './index.ts';
import { PostgresVectorStore } from './postgres.ts';

void test('PostgreSQL rejects control characters before connecting or logging connection data', () => {
  const profile = { model: 'test', width: 768 };
  for (const url of [
    'postgres://user:private@localhost/db%00',
    'postgres://user%00:private@localhost/db',
    'postgres://user:private@localhost/db?application_name=name%00',
    'postgres://user:private@localhost/db?options=x\0',
    'postgres://user:private@localhost/db%\t00',
  ]) {
    assert.throws(() => new PostgresVectorStore(url, 'local', profile), {
      message: 'Invalid ALEXANDRIA_DATABASE_URL',
    });
  }
  assert.doesNotThrow(
    () => new PostgresVectorStore('postgres://user:p%40ss@localhost/db%20name', 'local', profile),
  );
});

void test('Postgres rejects missing or out-of-range vector elements before opening a connection', async () => {
  const store = new PostgresVectorStore('postgres://localhost/example', 'local', {
    model: 'test',
    width: 768,
  });
  const chunk = {
    text: 'One',
    metadata: {
      source: 'test',
      sourceId: 'doc',
      title: 'Example',
      authors: [],
      chunkIndex: 0,
      totalChunks: 1,
      qualityScore: 1,
    },
  };
  for (const invalid of [new Array<number>(768), Array<number>(768).fill(Number.MAX_VALUE)]) {
    await assert.rejects(store.upsert([chunk], [invalid], 'test'), /Incompatible embedding/);
  }
});

void test('private providers fail closed outside stdio and never expose connection data', async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  process.env.TRANSPORT = 'http';
  process.env.ALEXANDRIA_DATABASE_URL = 'postgres://user:private@localhost/db';
  process.env.ALEXANDRIA_LIBRARY = 'private';
  for (const name of ['sqlite', 'postgres'] as const) {
    process.env.VECTOR_STORE_PROVIDER = name;
    assert.deepEqual(await corpusSearch('public'), []);
    await assert.rejects(buildVectorStoreProvider(name), /requires stdio/);
    assert.doesNotMatch(JSON.stringify(resolveConfig()), /private/);
  }
  process.env.TRANSPORT = 'stdio';
  process.env.EMBEDDING_PROVIDER = 'openai';
  delete process.env.ALEXANDRIA_EMBEDDING_REVISION;
  assert.throws(() => indexProfile(), /REVISION/);
  process.env.ALEXANDRIA_EMBEDDING_REVISION = 'first';
  const first = indexProfile();
  process.env.ALEXANDRIA_EMBEDDING_REVISION = 'second';
  assert.notEqual(first.model, indexProfile().model);
  assert.throws(() => new PostgresVectorStore('secret-invalid', 'test', first), {
    message: 'Invalid ALEXANDRIA_DATABASE_URL',
  });
  delete process.env.ALEXANDRIA_DATABASE_URL;
  await assert.rejects(buildVectorStoreProvider('postgres'), /ALEXANDRIA_DATABASE_URL/);
});
