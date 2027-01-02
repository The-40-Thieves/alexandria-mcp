import assert from 'node:assert/strict';
import test from 'node:test';
import { pool } from '../utils/mcpClientPool.ts';
import { rankWeb } from '../web/nativeCore.ts';
import {
  crawlRanked,
  pageReader,
  publicResults,
  sourceObjective,
  webCandidates,
  webEngine,
} from './openweb.ts';

void test('Exa sends a search objective and scopes the optional key to the Exa header', async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  process.env.ALEXANDRIA_WEB_SEARCH = 'exa';
  const calls = t.mock.method(pool, 'call', (...args: Parameters<typeof pool.call>) => {
    assert.equal(args[1], 'web_search_exa');
    return Promise.resolve({ text: 'Title: One\nURL: https://example.com/a' });
  });
  for (const key of ['local-sentinel', '']) {
    process.env.EXA_API_KEY = key;
    assert.equal((await webCandidates('book', 2)).length, 1);
    const call = calls.mock.calls.at(-1);
    assert.ok(call);
    const [server, tool, args] = call.arguments;
    assert.equal(server.url, 'https://mcp.exa.ai/mcp');
    assert.equal(server.headers?.['x-api-key'], key || undefined);
    assert.equal(tool, 'web_search_exa');
    assert.ok(args.objective);
    assert.equal(JSON.stringify(args).includes('local-sentinel'), false);
  }
});

void test('catalog objectives are selective and leave the actual query unchanged', async (t) => {
  const env = { ...process.env };
  t.after(() => {
    process.env = env;
  });
  process.env.ALEXANDRIA_WEB_SEARCH = 'exa';
  const calls = t.mock.method(pool, 'call', (...args: Parameters<typeof pool.call>) => {
    assert.equal(args[1], 'web_search_exa');
    return Promise.resolve({ text: '' });
  });
  for (const [query, expected] of [
    ['The Time Machine on Project Gutenberg', 'Gutenberg book catalog'],
    ['site:gutenberg.org "Emma"', 'Gutenberg book catalog'],
    ['arXiv: Adam optimizer', 'arXiv paper abstract'],
    ['site:arxiv.org "BERT"', 'arXiv paper abstract'],
    ['Find the arXiv paper on AlphaZero', 'arXiv paper abstract'],
    ['history of Project Gutenberg', sourceObjective],
    ['research on arXiv and Project Gutenberg', sourceObjective],
    ['search arXiv alternatives without arXiv', sourceObjective],
    ['books -site:gutenberg.org', sourceObjective],
    ['early printing history', sourceObjective],
  ] as const) {
    await webCandidates(query, 3);
    const args = calls.mock.calls.at(-1)?.arguments[2];
    assert.equal(args?.query, query);
    assert.ok(String(args?.objective).includes(expected), query);
  }
});

void test('Web egress is selected explicitly and never auto-routes a failed private query', (t) => {
  const previous = { ...process.env };
  t.after(() => {
    process.env = previous;
  });
  delete process.env.ALEXANDRIA_WEB_SEARCH;
  delete process.env.SEARXNG_URL;
  assert.throws(webEngine, /SEARXNG/);
  process.env.SEARXNG_URL = 'http://127.0.0.1:8080';
  assert.equal(webEngine(), 'searxng');
  process.env.ALEXANDRIA_WEB_SEARCH = 'exa';
  assert.equal(webEngine(), 'exa');
  process.env.ALEXANDRIA_WEB_SEARCH = 'unrecognized';
  assert.throws(webEngine, /Unknown/);
});
void test('only structured public result headers become candidates and snippets stay out of evidence', () => {
  const raw = [
    'Title: Alpha\nURL: https://example.org/a#top\nHighlights:\nURL: https://elsewhere.test',
    'Title: Bad\nURL: file:///private',
    'Title: Beta\nURL: https://example.org/b',
  ].join('\n\n---\n\n');
  const rows = publicResults(raw, 5);
  assert.deepEqual(
    rows.map((r) => r.id),
    ['https://example.org/a', 'https://example.org/b'],
  );
  assert.equal(publicResults(raw, 1).length, 1);
  assert.equal(rankWeb('alpha', rows)[0].attribution, 'exa');
  assert.ok(rows.every((r) => !r.fullText));
});

void test('canonical reads coalesce, return independent copies, expire at 60 seconds and retry failures', async () => {
  let time = 1000,
    count = 0;
  const read = pageReader(
    async (url) => {
      count++;
      if (count === 3) throw Error('outage');
      return { url, title: 'Example', text: 'Version ' + count, via: 'native' };
    },
    () => time,
  );
  const url = 'https://example.org/';
  const [a, b] = await Promise.all([read(url), read(url + '#fragment')]);
  a.text = 'changed';
  assert.equal(b.text, 'Version 1');
  time += 59999;
  assert.equal((await read(url)).text, 'Version 1');
  time++;
  assert.equal((await read(url)).text, 'Version 2');
  time += 60000;
  await assert.rejects(read(url), /outage/);
  assert.equal((await read(url)).text, 'Version 4');
});
void test('query-ranked reads replace failures and duplicate content within the cap', async () => {
  const rows = Array.from({ length: 6 }, (_, i) => ({
    source: 'searxng',
    id: 'https://example.org/' + i,
    title: 'Birch',
    hasFullText: false,
    authors: [],
  }));
  let calls = 0;
  const hits = await crawlRanked('Birch', rows, 4, async (url) => {
    calls++;
    if (calls === 1) throw Error('timeout');
    return {
      externalUrl: url,
      title: 'Birch',
      authors: [],
      text: calls === 2 ? ' A  b' : calls === 3 ? 'a b' : 'Different',
    };
  });
  assert.equal(calls, 4);
  assert.equal(hits[0].fullText, ' A  b');
  assert.equal(hits[1].fullText, 'Different');
  assert.equal(hits[2].hasFullText, false);
  assert.ok(!hits.some((h) => h.id.endsWith('/2')));
  assert.ok(hits.every((h) => h.attribution === 'searxng'));
});
