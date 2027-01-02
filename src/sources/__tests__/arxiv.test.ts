import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { arxivSearch, normalizeArxiv } from '../arxiv.ts';

const xml = readFileSync(path.resolve(process.cwd(), 'eval/fixtures/arxiv-search.xml'), 'utf8');

void test('arXiv title search uses one encoded phrase and preserves result identity', async (t) => {
  const requests: URL[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    requests.push(new URL(input instanceof Request ? input.url : String(input)));
    return new Response(xml);
  });
  for (const query of [
    '"PyramidTNT: α + β & C#?"',
    '  “PyramidTNT: α + β & C#?”  ',
    'ti: "PyramidTNT: α  +\nβ & C#?"',
  ]) {
    const rows = await arxivSearch(query, 5);
    assert.equal(rows[0].id, '2201.00978');
    assert.equal(rows[0].previewUrl, 'https://arxiv.org/abs/2201.00978');
    const sent = requests.at(-1);
    assert.ok(sent);
    assert.deepEqual(
      [...sent.searchParams],
      [
        ['search_query', 'ti:"PyramidTNT: α + β & C#?"'],
        ['max_results', '5'],
        ['sortBy', 'relevance'],
      ],
    );
  }
  assert.equal(requests.length, 3);
});

void test('unquoted topics and incomplete or embedded quotes keep the original request', async (t) => {
  const requests: string[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL) => {
    requests.push(input instanceof Request ? input.url : String(input));
    return new Response('<feed/>');
  });
  const inputs = [
    'machine learning',
    'neutron star mergers',
    'graph theory',
    'quantum optics',
    'climate change',
    'Bayesian inference',
    'Attention Is All You Need',
    '“missing end',
    '"half a phrase',
    'noise "quoted phrase"',
    '""',
    '"   "',
    '"A" OR "B"',
    'author:Euler',
    'quantum + classical & algorithms',
    'C++',
    'unmatched"',
    'a/b #1',
    'a\nb',
    '空間と時間',
  ];
  for (const query of inputs) {
    assert.deepEqual(await arxivSearch(query), []);
  }
  assert.deepEqual(
    requests,
    inputs.map(
      (q) =>
        `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(q)}&max_results=10&sortBy=relevance`,
    ),
  );
});

void test('a title miss stays empty without a second broad request', async (t) => {
  const request = t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(new Response('<feed/>')),
  );
  assert.deepEqual(await arxivSearch('"Known title with no results"'), []);
  assert.equal(request.mock.calls.length, 1);
});

test('normalizeArxiv', async (t) => {
  await t.test('parses <entry> elements from the Atom feed', () => {
    const out = normalizeArxiv(xml);
    assert.equal(out.length, 2);
    assert.equal(out[0].id, '2201.00978');
    assert.match(out[0].title, /PyramidTNT/);
    assert.equal(out[0].previewUrl, 'https://arxiv.org/abs/2201.00978');
    assert.equal(out[0].hasFullText, true);
  });

  await t.test('handles an empty feed', () => {
    assert.deepEqual(normalizeArxiv('<feed></feed>'), []);
  });

  // A <title> (or <id>/<summary>/<published>) leaf that carries an
  // attribute parses to { '@_type': ..., '#text': ... } rather than a bare
  // string; cleanField() must extract the text instead of throwing when it
  // tries to call .trim() on an object.
  await t.test('extracts text from an attributed <title type="html"> element', () => {
    const attributed = `<feed><entry>
      <id>http://arxiv.org/abs/1234.5678v1</id>
      <title type="html">Attributed Title</title>
      <summary>Some summary</summary>
      <published>2020-01-01T00:00:00Z</published>
    </entry></feed>`;
    const out = normalizeArxiv(attributed);
    assert.equal(out.length, 1);
    assert.equal(out[0].id, '1234.5678');
    assert.equal(out[0].title, 'Attributed Title');
  });

  // Final wave, B7: a self-closing <name/> (no attributes, no text) parses
  // to '', so cleanField() -> '' too - unfiltered, that added a spurious
  // empty-string author the pre-migration node-html-parser extraction
  // never produced.
  await t.test('drops an author with a self-closing, empty <name/>', () => {
    const withEmptyAuthor = `<feed><entry>
      <id>http://arxiv.org/abs/1234.5678v1</id>
      <title>A Paper</title>
      <summary>Some summary</summary>
      <published>2020-01-01T00:00:00Z</published>
      <author><name>Real Author</name></author>
      <author><name/></author>
    </entry></feed>`;
    const out = normalizeArxiv(withEmptyAuthor);
    assert.equal(out.length, 1);
    assert.deepEqual(out[0].authors, ['Real Author']);
  });
});
