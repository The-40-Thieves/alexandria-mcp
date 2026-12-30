// Optional inference runner. Dependencies and pinned weights live outside the checkout.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { libraryResearch } from '../src/tools/libraryResearch.ts';
import { checkClaims } from '../src/utils/claimCheck.ts';
import { cutoff, summary, type Trial } from './citation-calibration.ts';

const root = process.env.ALEX_EVAL_RUNTIME;
if (!root) throw Error('Set ALEX_EVAL_RUNTIME to the local model directory.');
const hf = createRequire(join(root, 'package.json'))('@huggingface/transformers');
hf.env.allowRemoteModels = false;
hf.env.localModelPath = `${root.replaceAll('\\', '/')}/`;
const tokenizer = await hf.AutoTokenizer.from_pretrained('nli-deberta-v3-small');
const judge = await hf.AutoModelForSequenceClassification.from_pretrained('nli-deberta-v3-small', {
  dtype: 'q8',
});
assert.equal(judge.config.id2label[1], 'entailment');
const generate = await hf.pipeline('text2text-generation', 'flan-t5-small', { dtype: 'q8' });
const works: { id: string; category: string; title: string }[] = JSON.parse(
  readFileSync('eval/arxiv-titles.json', 'utf8'),
);
// One item per primary category. Exclusions are fixed before inspecting scores.
const unique = works.filter(
  (w, i) => i !== 7 && i !== 2 && works.findIndex((u) => u.category === w.category) === i,
);
const groups = {
  calibration: unique.slice(0, 12),
  test: unique.slice(12, 24),
  shift: unique.slice(24),
};
const clean = (s: string) =>
  s
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
const rows: Trial[] = [];
let generated = '';
const server = createServer(async (req, res) => {
  let body = '';
  for await (const b of req) body += b;
  const system: string = JSON.parse(body).messages[0].content;
  let response: unknown = { unsupported: [] };
  if (system.includes('scoping a research pass'))
    response = { objectives: ['Identify the exact title'] };
  else if (system.includes('planning a research pass')) response = { queries: ['title'] };
  else if (system.includes('extract structured learnings'))
    response = { learnings: [generated], followUps: [] };
  else if (system.includes('track coverage')) response = { evidence: [] };
  else if (system.includes('write a research report'))
    response = { report: `The title is ${generated} [1].` };
  res.setHeader('Content-Type', 'application/json');
  res.end(
    JSON.stringify({
      id: 'local',
      model: 'local',
      choices: [
        {
          message: { role: 'assistant', content: JSON.stringify(response) },
          finish_reason: 'stop',
        },
      ],
    }),
  );
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
for (const key of Object.keys(process.env))
  if (/^(ALEXANDRIA_|OPENAI_)/.test(key)) delete process.env[key];
process.env.ALEXANDRIA_STATE_DB = ':memory:';
process.env.ALEXANDRIA_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
process.env.ALEXANDRIA_API_KEY = 'local-test';
let threshold = 1;
try {
  for (const [split, items] of Object.entries(groups)) {
    for (const [index, work] of items.entries()) {
      const begin = performance.now();
      const result = await libraryResearch(
        `What is the exact title of arXiv ${work.id}?`,
        { depth: 1, breadth: 1 },
        undefined,
        {
          answerFn: async () => {
            generated = (
              await generate(`What is the title? Title: ${work.title}`, {
                max_new_tokens: 80,
                do_sample: false,
              })
            )[0].generated_text;
            return {
              answer: `${generated} [1]`,
              results: [],
              routing: [],
              warnings: [],
              citations: [{ source: 'arxiv', id: work.id, title: work.title, n: 1 }],
              passages: [{ n: 1, text: work.title }],
            };
          },
        },
      );
      assert.equal(result.citations[0].id, work.id);
      const ms = Math.round(performance.now() - begin);
      const claim = result.report.replace(/ \[1\]\.$/, '');
      for (const kind of [
        'original',
        'swap',
        ...(split === 'shift' ? ['conflict', 'unavailable'] : []),
      ]) {
        const source = kind === 'swap' ? items[(index + 1) % items.length] : work;
        const passage =
          kind === 'unavailable'
            ? ''
            : kind === 'conflict'
              ? `The title is not ${work.title}`
              : `The title is ${source.title}`;
        const gold = kind === 'original' && clean(generated) === clean(work.title);
        const start = performance.now();
        const scores = passage
          ? Array.from<number>((await judge(tokenizer(passage, { text_pair: claim }))).logits.data)
          : [];
        const score = scores.length
          ? Math.exp(scores[1]) / scores.reduce((s, x) => s + Math.exp(x), 0)
          : 0;
        rows.push({
          split,
          topic: work.category,
          work: work.id,
          cited: source.id,
          kind,
          claim,
          passage,
          gold,
          score,
          ms,
          verifyMs: Math.round(performance.now() - start),
        });
      }
    }
    if (split === 'calibration') threshold = cutoff(rows).threshold;
  }
  // Re-score every actual pair through the same sentence/marker handling as production.
  // A missing passage must be rejected without relying on the local model.
  for (const row of rows) {
    const verdict = await checkClaims(
      `${row.claim}[1].`,
      [{ n: 1 }],
      [{ n: 1, text: row.passage }],
      async (batch) => {
        const out = new Map();
        for (const [i, item] of batch.entries()) {
          const hypothesis = item.sentence.replace(/\[1\]\.$/, '');
          assert.equal(hypothesis, row.claim);
          const logits = Array.from<number>(
            (await judge(tokenizer(item.evidence, { text_pair: hypothesis }))).logits.data,
          );
          const score = Math.exp(logits[1]) / logits.reduce((sum, x) => sum + Math.exp(x), 0);
          const pass = score > threshold;
          out.set(i, { supported: pass, strengthWarranted: pass });
        }
        return out;
      },
    );
    assert.equal(verdict[0]?.supported && verdict[0]?.strengthWarranted, row.score > threshold);
  }
  console.log(
    JSON.stringify(
      {
        version: 1,
        models: [
          'Xenova/flan-t5-small@311454e83bc784267fd7eef5940ee854144abbec',
          'Xenova/nli-deberta-v3-small@6bc2a55c7c0f7e2bc68de60bb248e523e2612abb',
        ],
        ...summary(rows),
        rows,
      },
      null,
      2,
    ),
  );
} finally {
  server.close();
  await generate.dispose();
  await judge.dispose();
}
