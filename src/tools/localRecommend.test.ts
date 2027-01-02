import assert from 'node:assert/strict';
import test from 'node:test';
import { pinned, readTex, sections } from '../sources/arxivTex.ts';
import { rankPapers } from './localRecommend.ts';

void test('TeX inclusion, equations and versioned excerpts', async (t) => {
  const raw = String.raw`\documentclass{article}\begin{document}\section{First}A\input{nested/a}\end{document}`;
  const id = pinned('https://arxiv.org/pdf/1706.03762v2.pdf');
  const p = sections(
    id,
    new Map([
      ['main.tex', raw],
      ['nested/a.tex', String.raw`\subsection{Next}$a+b$\input{missing}`],
    ]),
  );
  assert.equal(p.passages[1].heading, 'Next');
  assert.match(p.text, /\$a\+b\$/);
  assert.match(p.note, /missing/);
  assert.throws(() => pinned('1706.03762'));
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    calls++;
    return new Response(raw);
  });
  const doc = await readTex(id);
  assert.deepEqual(doc, await readTex(id));
  assert.equal((await readTex(doc.passages[0].id)).text, doc.passages[0].text);
  await assert.rejects(readTex(id + '#0-invalid'), /stale/);
  await readTex('1706.03762v3');
  assert.equal(calls, 2);
  assert.throws(() => sections(id, new Map()), /No supported/);
});
void test('local recommendation excludes duplicate and seed with explainable ranking', () => {
  const papers = [
    'bee pollination flowers',
    'bee garden flowers',
    'typesetting art',
    'flowers and bees',
  ].map((title, i) => ({ id: String(i), title, authors: [], source: 's', abstract: '' }));
  assert.deepEqual(rankPapers([], new Set(), 10), []);
  const result = rankPapers([...papers, papers[1]], new Set(['s:0']), 10);
  assert.equal(result[0].id, '1');
  assert.match(result[0].description, /flowers/);
  assert.equal(result.filter((p) => p.id === '1').length, 1);
  assert.equal(rankPapers(papers, new Set(['s:0', 's:1']), 10)[0].id, '3');
});
