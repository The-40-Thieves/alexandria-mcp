import assert from 'node:assert/strict';
import test from 'node:test';
import { requestContext } from '../utils/http.ts';
import { httpQuote } from '../utils/researchPrices.ts';
import { assertIngestAllowed } from './ingestPolicy.ts';
import { catalog, getAdapter } from './registry.ts';
import './firecrawlResearch.ts';
import { expandResearch } from '../tools/citationAnalysis.ts';

void test('Firecrawl Research uses explicit local, non-ingestible, live reads', async (t) => {
  const original = process.env.FIRECRAWL_API_KEY;
  t.after(() => {
    if (original === undefined) delete process.env.FIRECRAWL_API_KEY;
    else process.env.FIRECRAWL_API_KEY = original;
  });
  const name = 'firecrawl-research',
    adapter = getAdapter(name);
  assert.equal(
    catalog().some((x) => x.name === name),
    false,
  );
  assert.throws(() => {
    assertIngestAllowed({ name, ingestPolicy: adapter.ingestPolicy });
  });
  const id = 'arxiv:1706.03762',
    paper = {
      paperId: '9988',
      title: 'Attention',
      ids: { arxiv: ['1706.03762'] },
      authors: 'First, Second',
      createdDate: '2017-06-12',
    };
  const base = 'https://api.firecrawl.dev/v2/search/research/papers';
  let data: unknown = {
    success: true,
    results: [
      { ...paper, primaryId: id, authors: ['First', 'Second'] },
      { ...paper, primaryId: 'arxiv:9999.11111' },
    ],
  };
  let status = 200;
  const calls: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (input: string, opts: RequestInit) => {
    const url = new URL(input);
    calls.push(url);
    assert.equal(url.origin, 'https://api.firecrawl.dev');
    assert.equal(new Headers(opts.headers).get('authorization'), 'Bearer synthetic');
    assert.equal(opts.redirect, 'error');
    assert.ok(!url.href.includes('synthetic'));
    return Response.json(data, { status });
  });
  delete process.env.FIRECRAWL_API_KEY;
  await assert.rejects(adapter.search('title', 1), /FIRECRAWL_API_KEY/);
  process.env.FIRECRAWL_API_KEY = 'synthetic';
  await assert.rejects(
    requestContext.run({ publicHttp: true }, () => adapter.read(id)),
    /local stdio/,
  );
  await assert.rejects(adapter.read('../invalid'), /identifier/);
  assert.equal(calls.length, 0);
  const rows = await adapter.search('"Attention"', 5);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, id);
  assert.equal(rows[0].hasFullText, false);
  assert.equal(calls[0].searchParams.get('query'), '"Attention"');
  assert.equal(httpQuote(base, { Authorization: 'Bearer synthetic' }).reserve, 0);
  assert.notEqual(
    httpQuote('https://api.firecrawl.dev/v2/scrape', { Authorization: 'Bearer synthetic' }).reserve,
    0,
  );
  const graph = await expandResearch(
    [{ ...rows[0], id: 'arxiv:9999.11111', identifiers: [] }],
    20,
    'public title',
  );
  assert.deepEqual(graph.results, rows);
  assert.equal(graph.links.length, 3);
  assert.deepEqual(
    calls.slice(-3).map((c) => c.searchParams.get('mode')),
    ['references', 'citers', 'similar'],
  );
  for (const url of calls.slice(-3)) {
    assert.equal(url.searchParams.get('k'), '10');
    assert.equal(url.searchParams.get('intent'), 'public title');
    assert.equal(httpQuote(url.href, { Authorization: 'Bearer synthetic' }).reserve, 0);
  }
  const before = calls.length;
  const blocked = await requestContext.run({ publicHttp: true }, () =>
    expandResearch(rows, 1, 'test'),
  );
  assert.equal(blocked.failures.length, 3);
  assert.equal(calls.length, before);
  data = { success: true, paper };
  const m = await adapter.read(id);
  assert.ok(m.metadataOnly);
  assert.equal(m.externalUrl, 'https://arxiv.org/abs/1706.03762');
  assert.deepEqual(m.authors, ['First', 'Second']);
  data = {
    success: true,
    paper,
    query: 'why',
    paperId: '9988',
    passages: Array(4).fill({ text: 'A'.repeat(4400) }),
  };
  const r = await adapter.read(id, 'why');
  assert.equal(calls.at(-1)?.searchParams.get('k'), '3');
  assert.equal(calls.at(-1)?.searchParams.get('query'), 'why');
  assert.deepEqual(
    r.text?.split('\n\n---\n\n').map((x) => x.length),
    [4000, 4000, 4000],
  );
  assert.match(r.note ?? '', /Unverified/);
  data = { success: true, paper, passages: [] };
  assert.ok((await adapter.read(id, 'other')).metadataOnly);
  await assert.rejects(adapter.read('arxiv:9999.11111'), /identity mismatch/);
  status = 429;
  await assert.rejects(adapter.search('"Attention"', 5), /quota/);
  status = 403;
  await assert.rejects(adapter.read(id), /access denied/);
});
