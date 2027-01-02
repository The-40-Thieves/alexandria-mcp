import assert from 'node:assert/strict';
import { test } from 'node:test';
import { europeanaText } from './culturalReads.ts';

void test('Europeana requires a matching, independently licensed full page', async (t) => {
  const mark = 'http://creativecommons.org/publicdomain/mark/1.0/';
  const base = 'https://iiif.europeana.eu/presentation/7/example';
  const resource = 'https://api.europeana.eu/fulltext/7/example/p1';
  const page = base + '/annopage/p1?lang=fr';
  let link = page;
  let edmRights: string | undefined = mark;
  let target = resource;
  let transcriptCalls = 0;
  t.mock.method(globalThis, 'fetch', async (input: string) => {
    const url = String(input);
    if (url === base + '/manifest')
      return Response.json({
        rights: { id: mark },
        items: [{ annotations: [{ id: link }] }],
      });
    if (url === page)
      return Response.json({
        items: [{ body: { id: resource } }, { body: { id: resource + '#char=0,1' } }],
      });
    assert.equal(url, resource + '?lang=fr');
    transcriptCalls++;
    return Response.json({ id: target, type: 'FullTextResource', edmRights, value: 'First page.' });
  });
  const read = () => europeanaText('/7/example', 'fixture');
  assert.equal((await read())?.text, 'First page.');
  assert.equal(transcriptCalls, 1);
  edmRights = 'restricted';
  assert.equal(await read(), undefined);
  edmRights = undefined;
  assert.equal(await read(), undefined);
  edmRights = mark;
  target = resource + '2';
  assert.equal(await read(), undefined);
  link = page + '&other=1';
  assert.equal(await read(), undefined);
  link = 'https://example.org/annopage/p1';
  assert.equal(await read(), undefined);
  assert.equal(transcriptCalls, 4);
});
