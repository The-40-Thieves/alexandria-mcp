import assert from 'node:assert/strict';
import test from 'node:test';
import '../sources/gutenberg.ts';
import { getAdapter, readForIndex } from '../sources/registry.ts';
import type { Chunk } from '../types.ts';
import { chunkSemantic, indexText, ingestText } from './index.ts';

const meta = { source: 'gutenberg', sourceId: 'book', title: 'Book', authors: [] };
void test('paragraphs on either side of both chunk limits retain their text', () => {
  for (const words of [349, 350, 351]) {
    const body = 'tree '.repeat(words).trim() + '\n\noak';
    const chunks = chunkSemantic(body, meta);
    assert.equal(chunks.length, words === 349 ? 1 : 2);
    assert.equal(
      chunks
        .map((c) => c.text)
        .join(' ')
        .replace(/\s+/g, ' '),
      body.replace(/\s+/g, ' '),
    );
  }
  for (const size of [4095, 4096, 4097]) {
    const body = 'z'.repeat(size);
    const chunks = chunkSemantic(body, meta);
    assert.equal(chunks.length, size <= 4096 ? 1 : 2);
    assert.equal(chunks.map((c) => c.text).join(''), body);
  }
});

void test('bounded chunks preserve paragraphs, Unicode, headings and ordinal data', () => {
  for (const [body, separator] of [
    ['first '.repeat(1000).trim(), ' '],
    ['文字📚'.repeat(3000), ''],
    ['a'.repeat(4097), ''],
  ]) {
    const chunks = chunkSemantic(body, meta);
    assert.equal(chunks.map((c) => c.text).join(separator), body);
    for (const [i, c] of chunks.entries()) {
      assert.ok(c.text.length <= 4096 && c.text.split(/\s+/).length <= 350);
      assert.equal(c.metadata.chunkIndex, i);
      assert.equal(c.metadata.totalChunks, chunks.length);
    }
  }
  for (const size of [2, 300]) {
    const chunks = chunkSemantic(
      '# First\n\n' +
        'first '.repeat(size) +
        '\n\n# Second\n\n' +
        'second '.repeat(200) +
        '\n\n## Nested\n\nthird',
      meta,
    );
    assert.deepEqual(
      chunks.map((c) => c.metadata.section),
      ['# First', '# Second', '## Nested'],
    );
    assert.deepEqual(
      chunks.map((c) => c.embedText?.split('\n')[0]),
      ['Book > First', 'Book > Second', 'Book > Second > Nested'],
    );
  }
});

void test('guarded Gutenberg read keeps previews separate from complete index and ingest inputs', async (t) => {
  const adapter = getAdapter('gutenberg');
  let book = '';
  t.mock.method(globalThis, 'fetch', (input: RequestInfo | URL) =>
    Promise.resolve(
      String(input).includes('gutendex')
        ? Response.json({
            title: 'Book',
            authors: [],
            languages: ['en'],
            formats: { 'text/plain': 'https://example.org/book' },
          })
        : new Response(book),
    ),
  );
  for (const size of [200000, 200001, 241609]) {
    const id = String(size);
    book = `${'The river is wide and the water is still. '.repeat(6000).slice(0, size - 10)} FINALMARK`;
    const preview = await adapter.read(id);
    assert.equal(preview.text?.length, 200000);
    assert.equal(preview.truncated, size > 200000);
    const first = await readForIndex(adapter, id);
    const second = await readForIndex(adapter, id);
    assert.equal(first.text, book);
    assert.equal(second.text, book);
    const index = indexText(first.text, 'gutenberg', id, 'Book', []);
    const saved: Chunk[] = [];
    const result = await ingestText(
      second.text,
      'gutenberg',
      id,
      'Book',
      [],
      undefined,
      undefined,
      undefined,
      undefined,
      {
        embedder: {
          dimensions: 1,
          embed(texts) {
            return Promise.resolve(texts.map(() => [1]));
          },
        },
        store: {
          query() {
            return Promise.resolve([]);
          },
          isDuplicate() {
            return Promise.resolve(false);
          },
          async upsert(chunks) {
            saved.push(...chunks);
            return chunks.length;
          },
        },
      },
    );
    assert.equal(index.totalChunks, result.chunksWritten);
    assert.equal(result.chunksDropped, 0);
    assert.equal(saved.map((c) => c.text).join(' '), book);
    assert.equal((await adapter.read(id)).text?.length, 200000);
  }
});
void test('a flagged partial or inconsistent source can retry the same ID', async () => {
  const adapter = {
    ...getAdapter('gutenberg'),
    read() {
      return Promise.resolve({
        title: 'Book',
        authors: [],
        text: 'prefix',
        truncated: true,
        charCount: 6,
      });
    },
  };
  await assert.rejects(readForIndex(adapter, 'book'), /truncated/);
  adapter.read = () =>
    Promise.resolve({
      title: 'Book',
      authors: [],
      text: 'prefix',
      truncated: false,
      charCount: 10,
    });
  await assert.rejects(readForIndex(adapter, 'book'), /truncated/);
  adapter.read = async () => ({
    title: 'Book',
    authors: [],
    text: 'prefix end',
    truncated: false,
    charCount: 10,
  });
  assert.equal((await readForIndex(adapter, 'book')).text, 'prefix end');
});
