// Local rehearsal only. Use the real HTTP transport with the browser-direct
// Crossref source. No router model, shared corpus, persistence or resource loader.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { createHttpApp } from '../src/index.ts';
import { crossrefSearch } from '../src/sources/crossref.ts';
import { VERSION } from '../src/version.ts';

function previewServer() {
  const server = new McpServer({ name: 'alexandria-loopback', version: VERSION });
  server.registerTool(
    'library_ask',
    {
      description: 'Search public Crossref metadata only. No private library or generated answer.',
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      inputSchema: z.strictObject({ query: z.string().trim().min(1).max(256) }),
    },
    async ({ query }) => {
      const rows = await crossrefSearch(query, 3);
      return { content: [{ type: 'text', text: JSON.stringify(rows) }] };
    },
  );
  return server;
}

export async function checkHosted(fetchLocal: typeof fetch, privateText: string) {
  const env = { ...process.env };
  const original = globalThis.fetch;
  let calls = 0;
  let paused = false;
  const app = createHttpApp({ server: previewServer, paused: () => paused });
  const client = new Client({ name: 'alexandria-local-cli', version: VERSION });
  try {
    process.env.ALEXANDRIA_ALLOWED_ORIGINS = '127.0.0.1';
    process.env.ALEXANDRIA_TRUSTED_PROXY = '0';
    delete process.env.CROSSREF_MAILTO;
    app.listen(0, '127.0.0.1');
    await once(app, 'listening');
    const address = app.address();
    assert.ok(address && typeof address === 'object');
    const url = new URL(`http://127.0.0.1:${address.port}/mcp`);
    globalThis.fetch = async (input) => {
      const u = new URL(String(input));
      assert.equal(u.origin + u.pathname, 'https://api.crossref.org/works');
      assert.equal(u.searchParams.get('rows'), '3');
      assert.equal(u.searchParams.get('query'), 'honeybees');
      calls++;
      return Response.json({
        message: { items: [{ DOI: '10.5555/public', title: ['Public pollinator record'] }] },
      });
    };
    const request = async (path = '/mcp', origin = url.origin) =>
      fetchLocal(new URL(path, url), {
        method: 'POST',
        headers: {
          origin,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
      });
    assert.equal((await request('/mcp', 'https://untrusted.invalid')).status, 403);
    for (const path of ['/health', '/metrics'])
      assert.equal((await fetchLocal(new URL(path, url))).status, 404);
    await client.connect(new StreamableHTTPClientTransport(url, { fetch: fetchLocal }));
    const { tools } = await client.listTools();
    assert.deepEqual(
      tools.map((t) => t.name),
      ['library_ask'],
    );
    assert.equal(tools[0].annotations?.readOnlyHint, true);
    assert.equal(tools[0].annotations?.destructiveHint, false);
    assert.equal(client.getServerCapabilities()?.resources, undefined);
    const ask = async () => {
      const reply = await client.callTool({
        name: 'library_ask',
        arguments: { query: 'honeybees' },
      });
      assert.ok(!reply.isError, JSON.stringify(reply.content));
      const text = JSON.stringify(reply.content);
      assert.ok(text.includes('Public pollinator record'));
      assert.ok(!text.includes(privateText) && !text.includes('bees-demo'));
    };
    await ask();
    const denied = async (name: string, args: Record<string, unknown>) => {
      const reply = await client
        .callTool({ name, arguments: args })
        .catch((error: Error) => ({ isError: true, content: error.message }));
      assert.equal(reply.isError, true, name);
      assert.ok(!JSON.stringify(reply.content).includes(privateText));
    };
    await denied('library_ask', { query: 'honeybees', source: 'corpus' });
    await denied('library_search', { source: 'corpus', query: 'honeybees' });
    await denied('library_read', { source: 'corpus', id: 'fixture_local_library:bees:0' });
    await denied('library_ingest', { source: 'crossref', id: '10.5555/public' });
    for (const args of [
      { query: 'honeybees', save: true },
      { resume_id: 'bees-demo' },
      { resume_id: 'bees-demo', refresh: true },
      { action: 'review', resume_id: 'bees-demo', edit: { op: 'forget' } },
    ])
      await denied('library_research', args);
    const uri = 'library://doc/corpus/fixture_local_library%3Abees%3A0';
    await assert.rejects(client.readResource({ uri }));
    // Exercise the endpoint even if the client refuses an unadvertised capability.
    const raw = await fetchLocal(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'resources/read', params: { uri } }),
    });
    const body = await raw.text();
    assert.match(body, /-32601|Method not found/i);
    assert.ok(!body.includes(privateText));
    assert.equal(calls, 1);
    const start = performance.now();
    paused = true;
    const response = await request();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const ms = performance.now() - start;
    assert.ok(ms < 60000);
    paused = false;
    await ask();
    assert.equal(calls, 2);
    console.log(
      'Loopback MCP: Crossref only, private operations denied, pause ms',
      ms.toFixed(1),
      'recovered',
    );
  } finally {
    globalThis.fetch = original;
    process.env = env;
    await client.close();
    app.closeAllConnections();
    await new Promise<void>((resolve) =>
      app.close(() => {
        resolve();
      }),
    );
  }
}
