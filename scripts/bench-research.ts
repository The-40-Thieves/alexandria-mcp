import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { libraryResearch } from '../src/tools/libraryResearch.ts';
import { fixtureEnv } from './fixture-env.ts';
import { createFixtureServer } from './fixture-http.ts';

type Work = { id: string; text: string };
type Task = {
  id: string;
  question: string;
  claim: string;
  docs: Work[];
  required: string[];
  slice: string;
  split: string;
};
// Never allow a developer's real credentials to turn a replay into a paid fallback.
process.env = fixtureEnv();
process.env.ALEXANDRIA_STATE_DB = ':memory:';
const tasks: Task[] = JSON.parse(readFileSync('eval/research-v1.json', 'utf8'));
function resolve(docs: Work[], id: string, start: number, end: number, quote: string) {
  const work = docs.find((d) => d.id === id);
  if (!work) return 'fabricated';
  if (!work.text) return 'unreachable';
  return start >= 0 &&
    end <= work.text.length &&
    end > start &&
    work.text.slice(start, end) === quote
    ? 'resolved'
    : 'mismatch';
}
assert.equal(resolve([], 'invented', 0, 1, 'a'), 'fabricated');
assert.equal(resolve([{ id: 'a', text: 'abc' }], 'a', 1, 2, 'a'), 'mismatch');
assert.equal(resolve([{ id: 'a', text: '' }], 'a', 0, 1, 'a'), 'unreachable');

async function replay(task: Task) {
  let calls = 0,
    chat = 0,
    tokens = 0,
    round = 0;
  const seen: Work[] = [];
  const server = createFixtureServer(async (req, res) => {
    let body = '';
    for await (const piece of req) body += piece;
    const prompt: string = JSON.parse(body).messages[0].content;
    chat++;
    function answer() {
      if (prompt.includes('scoping a research pass')) return { objectives: [task.claim] };
      if (prompt.includes('planning a research pass')) {
        round++;
        return { queries: round === 1 ? ['survey', 'replication'] : ['appendix'] };
      }
      if (prompt.includes('extract structured learnings'))
        return { learnings: [task.claim], followUps: [] };
      if (prompt.includes('track coverage of a research outline'))
        return {
          coveredIndices: task.slice === 'conflict' || round >= 3 ? [0] : [],
          evidence: seen
            .filter((w) => w.id !== 'appendix')
            .map((w, i) => ({
              objective: 0,
              citation: i + 1,
              quote: w.text,
              stance: w.id === 'objection' ? 'contradict' : 'support',
              claim: task.claim,
            })),
        };
      if (prompt.includes('write a research report'))
        return { report: seen.map((w, i) => `${w.text} [${i + 1}]`).join(' ') };
      return { unsupported: [] };
    }
    const content = JSON.stringify(answer());
    tokens += Math.ceil((body.length + content.length) / 4);
    res.setHeader('content-type', 'application/json');
    res.end(
      JSON.stringify({
        id: 'replay',
        model: 'fixture',
        choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }],
      }),
    );
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  const baseURL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  Object.assign(process.env, {
    ALEXANDRIA_RESEARCH_BASE_URL: baseURL,
    ALEXANDRIA_SYNTH_BASE_URL: baseURL,
    ALEXANDRIA_RESEARCH_API_KEY: 'offline',
    ALEXANDRIA_SYNTH_API_KEY: 'offline',
  });
  try {
    const result = await libraryResearch(
      task.question,
      { depth: 3, breadth: 2, maxMinutes: 1 },
      undefined,
      {
        answerFn: async () => {
          const w = task.docs.at(Math.min(calls++, task.docs.length - 1));
          if (!w) throw Error('Empty research fixture');
          if (!seen.includes(w)) seen.push(w);
          return {
            answer: `${w.text} [1]`,
            citations: [{ n: 1, id: w.id, source: 'fixture', title: w.id }],
            results: [
              {
                id: w.id,
                source: 'fixture',
                title: w.id,
                description: w.text,
                authors: [],
                hasFullText: false,
                score: 1,
              },
            ],
            warnings: [],
            routing: [],
            passages: [{ n: 1, text: w.text }],
          };
        },
      },
    );
    const checks = result.citations.map((c) => {
      const quote =
        result.report
          .split(` [${c.n}]`)[0]
          .split(/\[\d+\] /)
          .at(-1) ?? '';
      return resolve(task.docs, c.id, 0, quote.length, quote);
    });
    const missing = task.required.filter((id) => !result.citations.some((c) => c.id === id));
    assert.ok(
      checks.length > 0 && checks.every((c) => c === 'resolved' || c === 'unreachable'),
      JSON.stringify({ checks, report: result.report }),
    );
    return {
      id: task.id,
      slice: task.slice,
      calls,
      chat,
      tokens,
      ms: result.elapsedMs,
      usd: 0,
      coverage: 1 - missing.length / task.required.length,
      missing,
      resolved: checks.filter((c) => c === 'resolved').length,
      unreachable: checks.filter((c) => c === 'unreachable').length,
    };
  } finally {
    server.close();
  }
}
const rows = [];
for (const task of tasks.filter((t) => t.split === 'held')) rows.push(await replay(task));
console.log(
  JSON.stringify({ version: 1, judge: 'scripted-v1', faithfulness: null, rows }, null, 2),
);
