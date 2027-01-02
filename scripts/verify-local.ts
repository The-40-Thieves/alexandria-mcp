// Opt-in real inference check. Run separately from offline unit tests.
// Only the first child may fetch model files. No upstream document or LLM APIs.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '../src/index.ts';
import { corpusSearch } from '../src/pipeline/corpusSearch.ts';
import { LOCAL_INDEX_ID } from '../src/pipeline/providers/local.ts';
import { register } from '../src/sources/registry.ts';

import { checkHosted } from './check-hosted.ts';

const source = 'fixture_local_library';
const passage =
  'Honeybees share the direction and distance of a rich nectar source with other workers through a waggle dance inside the hive.';
const other =
  'Some early printing presses arranged reusable pieces of metal type in a frame, applied ink, and transferred pages onto paper.';

async function verify(offline: boolean) {
  const fetchLocal = globalThis.fetch;
  if (offline)
    globalThis.fetch = () => {
      return Promise.reject(new Error('Unexpected network request on restart'));
    };
  register(source, {
    description: 'Local verification fixture',
    supportsIngest: true,
    freshness: 'static',
    ingestPolicy: 'attribution',
    homepage: 'https://example.org/library',
    search() {
      return Promise.resolve([]);
    },
    read(id) {
      return Promise.resolve({
        title: id,
        authors: ['Fixture'],
        text: id === 'bees' ? passage : other,
        truncated: id === 'partial',
      });
    },
  });
  const server = createServer();
  const [c, s] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'local-check', version: '1.0.0' });
  await server.server.connect(s);
  await client.connect(c);
  try {
    const ingest = (id: string) =>
      client.callTool({ name: 'library_ingest', arguments: { id, source } }, { timeout: 600000 });
    if (!offline) {
      assert.deepEqual(await corpusSearch('empty library'), []);
      const partial = await ingest('partial');
      assert.equal(partial.isError, true);
      assert.match(JSON.stringify(partial.content), /truncated/);
      for (const id of ['bees', 'printing']) {
        const response = await ingest(id);
        assert.partialDeepStrictEqual(
          response.structuredContent,
          { chunksWritten: 1 },
          JSON.stringify(response.content),
        );
      }
      console.log('Stored two documents via library_ingest', LOCAL_INDEX_ID);
    } else {
      const retry = await ingest('bees');
      assert.partialDeepStrictEqual(
        retry.structuredContent,
        { skippedDuplicate: true },
        JSON.stringify(retry.content),
      );
      for (const [mode, query] of [
        ['keyword', 'waggle dance'],
        ['semantic', 'How do honeybees communicate the location of nectar to other bees?'],
      ]) {
        const start = performance.now();
        const hit = await client.callTool({
          name: 'library_search',
          arguments: { source: 'corpus', mode, query },
        });
        const first = (
          (hit.structuredContent as Record<string, unknown>)?.results as { id: string }[]
        )?.[0];
        assert.ok(first, JSON.stringify(hit.content));
        const read = await client.callTool({
          name: 'library_read',
          arguments: { source: 'corpus', id: first.id, context: 1 },
        });
        assert.equal(
          (read.structuredContent as Record<string, unknown>)?.text,
          passage,
          JSON.stringify(read.content),
        );
        console.log(
          mode,
          'two calls including direct read, ms',
          Math.round(performance.now() - start),
        );
      }
      const results = await corpusSearch(
        'How do honeybees communicate the location of nectar to other bees?',
      );
      assert.equal(results[0]?.fullText, passage, JSON.stringify(results));
      assert.equal(results[0]?.attribution, `${source} (https://example.org/library)`);
      assert.equal(results.filter((r) => r.fullText === passage).length, 1);
      console.log('Offline restart, retry, passage and attribution verified', results[0].id);
    }
    const run = 'bees-demo';
    const research = async (args: Record<string, unknown>) => {
      const response = await client.callTool({ name: 'library_research', arguments: args });
      assert.ok(!response.isError && response.structuredContent, JSON.stringify(response.content));
      return response.structuredContent as {
        checkpoint?: { confirm?: string; scope?: { runs: string[] }; question?: string };
        matches?: { runId: string }[];
        usage?: { calls: number; partial: boolean };
      };
    };
    const question = 'How do honeybees communicate?';
    if (!offline) {
      const saved = await research({ query: question, save: true, run_id: run, max_calls: 0 });
      assert.equal(saved.usage?.calls, 0);
      assert.equal(saved.usage.partial, true);
    } else {
      const lookup = () => research({ action: 'search', query: 'honeybees' });
      assert.equal((await lookup()).matches?.[0]?.runId, run);
      await checkHosted(fetchLocal, passage);
      const snap = await research({ action: 'inspect', resume_id: run });
      assert.equal(snap.checkpoint?.question, question);
      for (const refresh of [false, true]) {
        const result = await research({
          resume_id: run,
          refresh,
          max_calls: 0,
          response_format: 'detailed',
        });
        assert.equal(result.usage?.calls, 0);
      }
      const review = (edit: Record<string, unknown>) =>
        research({ action: 'review', resume_id: run, edit });
      const preview = (await review({ op: 'preview_forget' })).checkpoint;
      assert.deepEqual(preview?.scope?.runs, [run]);
      assert.ok(preview?.confirm);
      await review({ op: 'forget', confirm: preview.confirm });
      assert.deepEqual((await lookup()).matches, []);
      console.log('MCP checkpoint save, inspect, resume, refresh and scoped forget verified');
    }
  } finally {
    await client.close();
    await server.close();
  }
}

if (process.argv[2] === 'write' || process.argv[2] === 'read') {
  await verify(process.argv[2] === 'read');
} else {
  const dir = mkdtempSync(join(tmpdir(), 'alexandria-local-check-'));
  try {
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const key of Object.keys(env)) {
      if (/^(ALEXANDRIA_|OPENAI_|SUPABASE_|EMBEDDING_PROVIDER|VECTOR_STORE_PROVIDER)/i.test(key))
        delete env[key];
    }
    Object.assign(env, {
      TRANSPORT: 'stdio',
      ALEXANDRIA_LOCAL_DIR: dir,
      ALEXANDRIA_STATE_DB: ':memory:',
      ALEXANDRIA_HTTP_CACHE: ':memory:',
    });
    for (const step of ['write', 'read']) {
      execFileSync(process.execPath, [import.meta.filename, step], { env, stdio: 'inherit' });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}
