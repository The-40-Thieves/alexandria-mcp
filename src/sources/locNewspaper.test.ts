import assert from 'node:assert/strict';
import test from 'node:test';
import { locText } from './culturalReads.ts';

const page =
  '/service/ndnp/khi/batch_khi_bender_ver01/data/sn82016014/00212474198/1919121001/0753.xml';
void test('LOC issue reads check the collection rights and edition before requesting OCR', async (t) => {
  const id = 'https://www.loc.gov/item/sn82016014/1919-12-10/ed-1/';
  let rights: string[] = [];
  let segment = page;
  let count = 0;
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    if (String(input).startsWith('https://www.loc.gov/resource/'))
      return Response.json({
        item: { rights, title: 'Topeka' },
        resource: {
          fulltext_file:
            'https://tile.loc.gov/text-services/word-coordinates-service?segment=' +
            segment +
            '&format=alto_xml&full_text=1',
        },
      });
    count++;
    return Response.json({ [page]: { full_text: 'one page' } });
  });
  assert.equal(await locText(id), undefined);
  rights = [
    'The Library of Congress believes that the newspapers in Chronicling America are in the public domain or have no known copyright restrictions.',
  ];
  segment = page.replace('1919', '1918');
  assert.equal(await locText(id), undefined);
  assert.equal(count, 0);
  segment = page;
  const item = await locText(id);
  assert.equal(item?.text, 'one page');
  assert.equal(item?.truncated, true);
  assert.equal(count, 1);
});

void test('LOC page OCR is tied to the specific issue and segment', async (t) => {
  const calls = t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = new URL(String(input));
    assert.equal(url.origin, 'https://tile.loc.gov');
    assert.equal(url.searchParams.get('segment'), page);
    assert.equal(url.searchParams.get('full_text'), '1');
    return Response.json({
      other: { full_text: 'wrong page' },
      [page]: { full_text: '  Test page ' },
    });
  });
  const item = await locText(page);
  assert.equal(item?.text, 'Test page');
  assert.equal(item?.externalUrl, 'https://www.loc.gov/item/sn82016014/1919-12-10/ed-1/');
  assert.match(item?.note ?? '', /one historical newspaper page/);
  assert.equal(calls.mock.callCount(), 1);
});
void test('LOC page reader declines newer and malformed segments before retrieval', async (t) => {
  const calls = t.mock.method(globalThis, 'fetch', () => Promise.resolve(Response.json({})));
  for (const id of [
    page.replace('1919', '1999'),
    page.replace('121001/', '023101/'),
    page + '?page=2',
    page.replace('/khi/', '/../'),
    page.replace('/ndnp/', '/books/'),
  ]) {
    assert.equal(await locText(id), undefined);
  }
  assert.equal(calls.mock.callCount(), 0);
});
void test('LOC never returns a different segment when the requested page is missing', async (t) => {
  t.mock.method(globalThis, 'fetch', () =>
    Promise.resolve(Response.json({ other: { full_text: 'wrong page' } })),
  );
  assert.equal(await locText(page), undefined);
});
