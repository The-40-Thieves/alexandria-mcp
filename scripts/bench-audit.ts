import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { embedLocal } from '../src/pipeline/providers/local.ts';
import { SqliteVectorStore } from '../src/pipeline/providers/sqlite.ts';
import { fusePassages } from '../src/pipeline/textSearch.ts';
import {
  calibrate,
  type Decision,
  mean,
  metrics,
  paired,
  percentile,
  review,
  split,
  stableId,
} from './audit-metrics.ts';

// Only the previously recorded, public benchmark is read. Never call a hosted judge.
process.env.ALEXANDRIA_LOCAL_DIR = resolve('data');
process.env.ALEXANDRIA_STATE_DB = ':memory:';
globalThis.fetch = () => {
  return Promise.reject(Error('Network disabled for offline replay'));
};
const root = process.argv[2];
const read = (name: string) => readFileSync(join(root, 'decisions-' + name), 'utf8');
type Row = {
  i: number;
  id: string;
  kind: string;
  gold: boolean;
  approved: Record<string, boolean>;
};
type Pair = { claim: string; evidence: string };
type Task = {
  id: string;
  split: string;
  question: string;
  docs: { id: string; text: string }[];
  required: string[];
};
const tasks: Task[] = JSON.parse(readFileSync('eval/research-v1.json', 'utf8'));
const docs = tasks.flatMap((t) => t.docs.map((d) => ({ id: t.id + '-' + d.id, text: d.text })));
const queries = tasks.map((t) => ({
  key: t.id,
  split: t.split,
  query: t.question,
  required: t.required.map((d) => t.id + '-' + d),
  slice: 'fixture',
}));
function citationReplay() {
  const result: { manifest: Record<string, string>; decisions: Row[] } = JSON.parse(
    read('results.json'),
  );
  for (const [file, hash] of Object.entries(result.manifest)) {
    assert.match(file, /^[\w.-]+$/);
    assert.equal(
      createHash('sha256')
        .update(readFileSync(join(root, 'decisions-' + file)))
        .digest('hex'),
      hash,
    );
  }
  const pairs: Pair[] = JSON.parse(read('public.json'));
  const votes = (name: string) =>
    read(name + '.jsonl')
      .trim()
      .split(/\r?\n/)
      .map((x) => JSON.parse(x));
  const a = votes('jev'),
    b = votes('gemini');
  assert.equal(a.length, pairs.length);
  assert.equal(b.length, pairs.length);
  const rows: Decision[] = result.decisions.map((r, i) => {
    assert.equal(r.i, i);
    assert.equal(a[i].choice === 'supported', r.approved.Jev);
    assert.equal(b[i].choice === 'supported', r.approved.Gemini);
    if (r.kind === 'original') {
      const key = stableId(r.id);
      docs.push({ id: key, text: pairs[i].evidence });
      queries.push({
        key,
        split: split(r.id),
        query: pairs[i].claim,
        required: [key],
        slice: 'source-recovery',
      });
    }
    return {
      work: r.id,
      kind: r.kind,
      truth: r.gold,
      approved: r.approved['gpt-6.2-sol'],
      joint: r.approved.Jev && r.approved.Gemini,
      confidence: Math.min(a[i].probs.supported, b[i].probs.supported),
    };
  });
  const original = rows.filter((r) => r.kind === 'original');
  assert.equal(new Set(original.map((r) => r.work)).size, original.length);
  const dev = original.filter((r) => split(r.work) === 'dev');
  const held = original.filter((r) => split(r.work) === 'held');
  const threshold = calibrate(dev);
  return {
    pairs: rows.length,
    threshold,
    dev: review(dev, threshold),
    held: review(held, threshold),
    overall: {
      falseRejections: rows.filter((r) => r.truth && !r.approved).length,
      unsupportedApprovals: rows.filter((r) => !r.truth && r.approved).length,
    },
    sensitivity: [0.8, 0.9].map((t) => ({ threshold: t, ...review(original, t) })),
  };
}
const citations = root ? citationReplay() : null;
assert.equal(new Set(docs.map((d) => d.id)).size, docs.length);
assert.ok(
  existsSync('data/models/nomic-ai'),
  'Supply the cached Nomic model in data/models first.',
);
const temp = mkdtempSync(join(tmpdir(), 'alex-rank-'));
const store = new SqliteVectorStore(join(temp, 'bench.sqlite'));
const results: {
  key: string;
  split: string;
  slice: string;
  arm: string;
  ranked: string[];
  recall5: number;
  ndcg10: number;
  ms: number;
}[] = [];
try {
  const start = performance.now();
  const vectors = await embedLocal(
    docs.map((d) => d.text),
    'document',
  );
  const questions = await embedLocal(
    queries.map((q) => q.query),
    'query',
  );
  const embeddingMs = performance.now() - start;
  for (const [i, d] of docs.entries()) {
    await store.upsert(
      [
        {
          text: d.text,
          metadata: {
            source: 'audit',
            sourceId: d.id,
            title: '',
            authors: [],
            chunkIndex: 0,
            totalChunks: 1,
            qualityScore: 1,
          },
        },
      ],
      [vectors[i]],
      'audit',
    );
  }
  const t = performance.now();
  store.enableSearch();
  const indexMs = performance.now() - t;
  const sources = ['audit'];
  for (const [i, q] of queries.entries()) {
    const arms = ['dense', 'words', 'hybrid'] as const;
    for (const arm of arms) {
      const ms: number[] = [];
      let ranked: string[] = [];
      for (let rep = 0; rep < 6; rep++) {
        const s = performance.now();
        const dense =
          arm === 'words'
            ? []
            : (await store.query(questions[i], 20, { sources })).filter((h) => h.similarity >= 0.6);
        const words = arm === 'dense' ? [] : store.lexical(q.query, 20, sources);
        const hits =
          arm === 'hybrid' ? fusePassages(dense, words, 20) : arm === 'dense' ? dense : words;
        if (rep > 0) ms.push(performance.now() - s);
        const ids = hits.map((h) => h.sourceId);
        if (rep) assert.deepEqual(ids, ranked);
        ranked = ids;
      }
      results.push({
        key: q.key,
        split: q.split,
        slice: q.slice,
        arm,
        ranked,
        ...metrics(ranked, q.required),
        ms: percentile(ms, 0.5),
      });
    }
  }
  const summaries = [];
  for (const slice of new Set(queries.map((q) => q.slice)))
    for (const partition of ['dev', 'held']) {
      const subset = results.filter((r) => r.slice === slice && r.split === partition);
      const base = subset.filter((r) => r.arm === 'dense');
      for (const arm of ['dense', 'words', 'hybrid']) {
        const rows = subset.filter((r) => r.arm === arm);
        assert.deepEqual(
          rows.map((r) => r.key),
          base.map((r) => r.key),
        );
        summaries.push({
          slice,
          partition,
          arm,
          n: rows.length,
          recall5: mean(rows.map((r) => r.recall5)),
          ndcg10: mean(rows.map((r) => r.ndcg10)),
          p50: percentile(
            rows.map((r) => r.ms),
            0.5,
          ),
          p95: percentile(
            rows.map((r) => r.ms),
            0.95,
          ),
          vsDense: paired(rows.map((r, i) => r.ndcg10 - base[i].ndcg10)),
        });
      }
    }
  console.log(
    JSON.stringify({ docs: docs.length, embeddingMs, indexMs, citations, summaries, results }),
  );
} finally {
  store.close();
  rmSync(temp, { recursive: true, force: true });
}
