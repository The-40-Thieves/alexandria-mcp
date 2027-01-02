import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { ingestText } from '../src/pipeline/index.ts';
import { closeLocalStore, localStore } from '../src/pipeline/providers/index.ts';
import { corpusPath } from '../src/pipeline/providers/local.ts';
import { register } from '../src/sources/registry.ts';
import { readPassage, searchPassages } from '../src/tools/passages.ts';
import { percentile } from './audit-metrics.ts';

const dir = mkdtempSync(join(tmpdir(), 'alex-bench-index-'));
Object.assign(process.env, {
  ALEXANDRIA_LOCAL_DIR: dir,
  TRANSPORT: 'stdio',
  VECTOR_STORE_PROVIDER: 'sqlite',
  EMBEDDING_PROVIDER: 'local',
});
const source = 'bench-documents';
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
const timed = async <T>(run: () => Promise<T>) => {
  const ms: number[] = [];
  for (let i = 0; i < 14; i++) {
    const start = performance.now();
    await run();
    if (i > 0) ms.push(performance.now() - start);
  }
  return { p50: percentile(ms, 0.5), p95: percentile(ms, 0.95) };
};
try {
  const store = await localStore();
  const v = Array.from({ length: 768 }, (_, i) => Number(i === 0));
  for (let doc = 0; doc < 100; doc++) {
    const chunks = Array.from({ length: 200 }, (_, i) => {
      const id = doc * 200 + i;
      return {
        text:
          'Population estimate and experimental results for cohort ' +
          id +
          ' in a bounded study. '.repeat(5) +
          'Tables, findings, references and background. '.repeat(7) +
          (id % 997 === 0 ? 'DOI 10.1000/ax-42 CAFÉ "qubit" 100%_cost 日本語 CI x' : ''),
        metadata: {
          source,
          sourceId: String(doc).padStart(3, '0'),
          title: 'study',
          authors: [],
          chunkIndex: i,
          totalChunks: 200,
          qualityScore: 1,
        },
      };
    });
    await store.upsert(
      chunks,
      chunks.map(() => v),
      'library-' + source,
    );
  }
  closeLocalStore();
  const dbBytes = statSync(corpusPath()).size;
  const db = await localStore();
  const start = performance.now();
  db.enableSearch('literal');
  const buildMs = performance.now() - start;
  closeLocalStore();
  const indexBytes = statSync(corpusPath()).size - dbBytes;
  await localStore();
  const rows = [];
  for (const q of [
    '10.1000/AX-42',
    'qubit',
    '"qubit"',
    '100%_cost',
    'CAFÉ',
    'café',
    '日本語',
    'missing substring',
    'study',
    'CI',
    'x',
  ]) {
    delete process.env.ALEXANDRIA_SQLITE_SEARCH;
    const run = () => searchPassages(q, 10, 'keyword');
    const baseline = await run();
    const scan = await timed(run);
    process.env.ALEXANDRIA_SQLITE_SEARCH = 'literal';
    assert.deepEqual(await run(), baseline);
    rows.push({ q, matches: baseline.length, scan, index: await timed(run) });
  }
  closeLocalStore();
  const cached = resolve('data');
  assert.ok(existsSync(join(cached, 'models/nomic-ai')));
  globalThis.fetch = () => {
    return Promise.reject(Error('Network disabled'));
  };
  // Load the cached embedder only while the model root is selected. All DB writes stay in temp.
  const { embedLocal } = await import('../src/pipeline/providers/local.ts');
  const calls: number[] = [];
  const embedder = {
    dimensions: 768,
    async embed(texts: string[]) {
      calls.push(texts.length);
      process.env.ALEXANDRIA_LOCAL_DIR = cached;
      try {
        return await embedLocal(texts, 'document');
      } finally {
        process.env.ALEXANDRIA_LOCAL_DIR = dir;
      }
    },
  };
  const active = await localStore();
  const body =
    'The catalog records observations of seasonal changes in river water temperature and spring rainfall. '.repeat(
      4,
    );
  const original = Array.from({ length: 28 }, (_, i) => body + ' Measurement ' + i + '.').join(
    '\n\n',
  );
  const ingest = (text: string) =>
    ingestText(
      text,
      source,
      'changed',
      'Seasonal monitoring',
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      { store: active, embedder },
      true,
    );
  const first = await ingest(original);
  assert.ok(first.chunksWritten > 1);
  const [ref] = await searchPassages('Measurement 22.', 1, 'keyword');
  assert.equal((await ingest(original)).skippedDuplicate, true);
  const updated = await ingest(original.replace('Measurement 22.', 'Measurement 72.'));
  assert.equal(calls.length, 2);
  assert.ok(calls[1] > 0 && calls[1] < calls[0]);
  await assert.rejects(readPassage(ref.id), /Stale/);
  assert.equal((await searchPassages('Measurement 72.', 1, 'keyword')).length, 1);
  console.log(
    JSON.stringify({
      dbBytes,
      indexBytes,
      buildMs,
      rows,
      refresh: { calls, before: first.chunksWritten, after: updated.chunksWritten },
    }),
  );
} finally {
  closeLocalStore();
  rmSync(dir, { recursive: true, force: true });
}
