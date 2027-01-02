import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { corpusSearch } from '../src/pipeline/corpusSearch.ts';
import { closeLocalStore, localStore } from '../src/pipeline/providers/index.ts';
import { embedLocal } from '../src/pipeline/providers/local.ts';
import { register } from '../src/sources/registry.ts';
import { rankPapers } from '../src/tools/localRecommend.ts';
import { readPassage, searchPassages } from '../src/tools/passages.ts';
import { type Passage, revise } from '../src/tools/researchClaims.ts';

type Task = {
  id: string;
  question: string;
  claim: string;
  split: string;
  required: string[];
  docs: { id: string; text: string }[];
};
const tasks: Task[] = JSON.parse(readFileSync('eval/research-v1.json', 'utf8'));
const held = tasks.filter((t) => t.split === 'held');
const dir = mkdtempSync(join(tmpdir(), 'alex-bench-passage-'));
Object.assign(process.env, {
  ALEXANDRIA_LOCAL_DIR: dir,
  TRANSPORT: 'stdio',
  EMBEDDING_PROVIDER: 'local',
  VECTOR_STORE_PROVIDER: 'sqlite',
});
const source = 'measurements';
register(source, {
  description: 'Measurements',
  freshness: 'static',
  supportsIngest: true,
  search() {
    return Promise.resolve([]);
  },
  read() {
    return Promise.reject(Error('offline'));
  },
});
try {
  const store = await localStore();
  const papers = held.flatMap((t) =>
    t.docs.map((d) => ({
      source,
      id: t.id + '-' + d.id,
      title: t.id,
      authors: [],
      abstract: d.text,
    })),
  );
  const vectors = await embedLocal(
    papers.map((p) => p.abstract),
    'document',
  );
  for (const [i, p] of papers.entries()) {
    await store.upsert(
      [
        {
          text: p.abstract,
          metadata: {
            source,
            sourceId: p.id,
            title: p.title,
            authors: [],
            chunkIndex: 0,
            totalChunks: 1,
            qualityScore: 1,
          },
        },
      ],
      [vectors[i]],
      'library-' + source,
    );
  }
  for (const arm of ['baseline', 'keyword', 'semantic', 'seed']) {
    let matches = 0,
      total = 0,
      read = 0;
    const start = performance.now();
    for (const t of held) {
      let ids: string[];
      if (arm === 'seed') {
        ids = rankPapers(papers, new Set([source + ':' + t.id + '-survey']), 3).map((p) => p.id);
      } else if (arm === 'baseline') {
        ids = (await corpusSearch(t.question)).slice(0, 5).map((r) => r.id.split(':')[1]);
      } else {
        const hits = await searchPassages(
          arm === 'keyword' ? t.id : t.question,
          5,
          arm === 'keyword' ? 'keyword' : 'semantic',
        );
        ids = [];
        for (const hit of hits) {
          const page = await readPassage(hit.id);
          assert.equal(page.text, hit.fullText);
          ids.push(page.doc);
          read++;
        }
      }
      for (const id of t.required) {
        if (arm === 'seed' && id === 'survey') continue;
        total++;
        if (ids.includes(t.id + '-' + id)) matches++;
      }
    }
    console.log({ arm, matches, total, read, ms: Math.round(performance.now() - start) });
  }
  for (const low of [false, true]) {
    let confirmed = 0;
    for (const t of held) {
      const docs: Passage[] = t.docs.slice(0, 2).map((d) => ({
        text: d.text,
        source,
        work: d.id,
        current: true,
        observed: new Date().toISOString(),
      }));
      if (low)
        docs.push({
          text: 'A weak report disagrees.',
          source,
          work: 'weak',
          current: true,
          observed: new Date().toISOString(),
          grade: { tier: 'D', signals: { sourceTier: 4, fullTextVerified: false } },
        });
      const result = revise(
        [t.question],
        [],
        docs.map((d, i) => ({
          claim: t.claim,
          citation: i + 1,
          objective: 0,
          quote: d.text,
          stance: i === 2 ? 'contradict' : 'support',
        })),
        docs,
        1,
      );
      if (result.claims[0].status === 'confirmed') confirmed++;
    }
    console.log({ low, confirmed, total: held.length });
  }
} finally {
  closeLocalStore();
  rmSync(dir, { recursive: true, force: true });
}
