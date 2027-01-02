import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { fixtureEnv } from './fixture-env.ts';
import { createFixtureServer } from './fixture-http.ts';

void test('offline fixtures inherit OS settings and exclude credentials', (t) => {
  const saved = process.env;
  t.after(() => {
    process.env = saved;
  });
  process.env = {
    Path: 'local',
    TMPDIR: 'temporary',
    ALEXANDRIA_DATABASE_URL: 'fixture',
    Example_Api_Key: 'fixture',
    PGHOST: 'fixture',
    NODE_OPTIONS: 'fixture',
  };
  assert.deepEqual(fixtureEnv(), { Path: 'local', TMPDIR: 'temporary' });
});
void test('failed fixture requests terminate without returning error details', async (t) => {
  const server = createFixtureServer(() => Promise.reject(Error('private details')));
  t.after(() => {
    server.close();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const response = await fetch(`http://127.0.0.1:${address.port}/`, {
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  });
  assert.equal(response.status, 500);
  assert.equal(await response.text(), 'Fixture request failed');
});
