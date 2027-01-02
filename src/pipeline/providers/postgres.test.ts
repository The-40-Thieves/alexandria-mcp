import assert from 'node:assert/strict';
import test from 'node:test';
import { corpusSearch } from '../corpusSearch.ts';
import { buildVectorStoreProvider, indexProfile, resolveConfig } from './index.ts';
import { PostgresVectorStore } from './postgres.ts';

test('private providers fail closed outside stdio and never expose connection data', async (t) => {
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
