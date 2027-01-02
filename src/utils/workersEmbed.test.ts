import assert from 'node:assert/strict';
import test from 'node:test';
import { embed } from './providers.ts';

void test('Workers AI ordered vectors, explicit gateway policy, no model failover', async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  delete process.env.ALEXANDRIA_EMBEDDINGS_GATEWAY_ID;
  delete process.env.ALEXANDRIA_GATEWAY_ID;
  Object.assign(process.env, {
    EMBEDDING_PROVIDER: 'workers-ai',
    CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
    CLOUDFLARE_WORKERS_AI_TOKEN: 'synthetic',
    OPENAI_API_KEY: 'never-used',
  });
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    calls++;
    assert.match(url, /baai\/bge-base-en-v1.5$/);
    assert.deepEqual(JSON.parse(String(init.body)), { text: ['a', 'b'] });
    if (calls === 1) assert.match(url, /api.cloudflare.com/);
    else {
      assert.match(url, /fixture\/workers-ai/);
      const h = new Headers(init.headers);
      assert.equal(h.get('cf-aig-collect-log'), 'false');
      assert.equal(h.get('cf-aig-skip-cache'), 'true');
    }
    if (calls === 4) return new Response(null, { status: 429 });
    return Response.json({
      success: true,
      result: {
        shape: [2, 768],
        data: [[...Array(768).fill(1)], Array(calls === 3 ? 3 : 768).fill(2)],
      },
    });
  });
  const run = () => embed(['a', 'b']);
  assert.deepEqual(
    (await run()).map((v) => v[0]),
    [1, 2],
  );
  process.env.ALEXANDRIA_GATEWAY_ID = 'fixture';
  assert.equal((await run())[1][0], 2);
  await assert.rejects(run(), /shape/);
  await assert.rejects(run(), /quota/);
  assert.equal(calls, 4);
});
