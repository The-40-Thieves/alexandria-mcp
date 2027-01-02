// Explicit opt-in, disposable migrated database only. Writes synthetic rows.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { embedLocal, LOCAL_INDEX_ID } from '../src/pipeline/providers/local.ts';
import { OpenAIEmbeddingProvider } from '../src/pipeline/providers/openai.ts';
import { PostgresVectorStore } from '../src/pipeline/providers/postgres.ts';
import { SqliteVectorStore } from '../src/pipeline/providers/sqlite.ts';
import type { Chunk } from '../src/types.ts';
import { createFixtureServer } from './fixture-http.ts';

const url = process.env.ALEXANDRIA_TEST_POSTGRES;
if (!url) throw new Error('Set ALEXANDRIA_TEST_POSTGRES to a disposable migrated database');
const root = mkdtempSync(join(tmpdir(), 'alex-profiles-'));
process.env.ALEXANDRIA_LOCAL_DIR = root;
delete process.env.OPENAI_API_KEY;
delete process.env.EMBEDDING_PROVIDER;
const fake = createFixtureServer(async (req, res) => {
  let raw = '';
  for await (const data of req) raw += data;
  const inputs = JSON.parse(raw).input as string[];
  res.setHeader('Content-Type', 'application/json');
  res.end(
    JSON.stringify({
      data: inputs.map((text, index) => ({
        index,
        embedding: Array.from({ length: 1536 }, (_, i) =>
          Number(i === (text.includes('bees') ? 0 : 1)),
        ),
      })),
    }),
  );
});
await new Promise<void>((ok) => fake.listen(0, '127.0.0.1', ok));
process.env.ALEXANDRIA_EMBEDDINGS_BASE_URL = `http://127.0.0.1:${(fake.address() as AddressInfo).port}/v1`;
process.env.ALEXANDRIA_EMBEDDINGS_API_KEY = 'synthetic';
function chunk(i: number, id = 'doc', source = 'journal'): Chunk {
  return {
    text: source === 'journal' ? 'Honeybees find nectar.' : 'Printing presses use metal type.',
    metadata: {
      source,
      sourceId: id,
      title: 'Field notes',
      authors: [],
      chunkIndex: i,
      totalChunks: 51,
      attribution: 'sample',
      qualityScore: 1,
    },
  };
}
try {
  for (const width of [1536, 768]) {
    const profile = { width, model: width === 768 ? LOCAL_INDEX_ID : 'fixture@v1:f32:1536' };
    const docs = [chunk(0).text, chunk(0, 'other', 'press').text];
    const hosted = new OpenAIEmbeddingProvider();
    const vectors = width === 768 ? await embedLocal(docs, 'document') : await hosted.embed(docs);
    const [query] =
      width === 768
        ? await embedLocal(['Where do bees find nectar?'], 'query')
        : await hosted.embed(['bees']);
    for (const kind of ['sqlite', 'postgres']) {
      const library = randomUUID();
      const started = performance.now();
      const file = join(root, library);
      const open = (): SqliteVectorStore | PostgresVectorStore =>
        kind === 'sqlite'
          ? new SqliteVectorStore(file, profile)
          : new PostgresVectorStore(url, library, profile);
      let store = open();
      const rows = Array.from({ length: 51 }, (_, i) => chunk(i));
      const v = rows.map(() => vectors[0]);
      try {
        const bad = [...rows.slice(0, 50), chunk(0)];
        await assert.rejects(store.upsert(bad, v, 'journal'));
        assert.equal(await store.isDuplicate('doc', 'journal'), false);
        const writer = open();
        try {
          assert.deepEqual(
            (
              await Promise.all([
                store.upsert(rows, v, 'journal'),
                writer.upsert(rows, v, 'journal'),
              ])
            ).sort(),
            [0, 51],
          );
        } finally {
          if (writer instanceof SqliteVectorStore) writer.close();
        }
        if (store instanceof SqliteVectorStore) store.close();
        store = open();
        assert.equal(await store.upsert(rows, v, 'journal'), 0);
        assert.equal(await store.upsert([chunk(0, 'other', 'press')], [vectors[1]], 'press'), 1);
        const expired = chunk(0, 'old');
        expired.metadata.expiresAt = '2020-01-01T00:00:00Z';
        await assert.rejects(store.upsert([expired], [vectors[0]], 'journal'));
        const hits = await store.query(query, 60);
        assert.equal(hits.length, 52);
        assert.equal(hits[0].sourceId, 'doc');
        assert.equal(hits[0].metadata.attribution, 'sample');
        assert.equal((await store.query(query, 1, { sources: ['press'] }))[0].sourceId, 'other');
        const wrong = { ...profile, model: 'different' };
        if (kind === 'postgres') {
          await assert.rejects(
            new PostgresVectorStore(url, library, wrong).query(query, 1),
            /re-index/,
          );
          assert.deepEqual(
            await new PostgresVectorStore(url, randomUUID(), profile).query(query, 1),
            [],
          );
        } else {
          assert.throws(() => new SqliteVectorStore(file, wrong), /re-ingest/);
          const other = new SqliteVectorStore(join(root, randomUUID()), profile);
          try {
            assert.deepEqual(await other.query(query, 1), []);
          } finally {
            other.close();
          }
        }
        console.log(
          JSON.stringify({
            kind,
            width,
            rows: hits.length,
            ms: Math.round(performance.now() - started),
          }),
        );
      } finally {
        if (store instanceof SqliteVectorStore) store.close();
      }
    }
  }
} finally {
  fake.close();
  rmSync(root, { recursive: true, force: true });
}
