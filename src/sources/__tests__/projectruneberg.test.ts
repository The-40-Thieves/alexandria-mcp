import assert from 'node:assert/strict';
import test from 'node:test';
import { internetClassicsSearch } from '../internetclassics.ts';
import { runbergSearch } from '../projectruneberg.ts';
import { getAdapter } from '../registry.ts';

void test('Runeberg exposes only individually addressable Norwegian scenes', () => {
  const all = runbergSearch('  Henrik   IBsen ', 50);
  assert.equal(all.length, 38);
  assert.equal(all[0].language, 'no');
  assert.equal(all[0].id, 'ibsen-peer-gynt:1a');
  assert.equal(all.at(-1)?.id, 'ibsen-peer-gynt:5j');
  assert.equal(runbergSearch('Peer Gynt', 1).length, 1);
  assert.deepEqual(runbergSearch('  ', 10), []);
  assert.deepEqual(runbergSearch('Jerusalem', 10), []);
  assert.deepEqual(runbergSearch('Fairy Tales', 10), []);
  assert.deepEqual(runbergSearch('Henrik doll', 10), []);
});

void test('Internet Classics exposes verified HTTPS paths and rejects missing books', async () => {
  assert.equal(internetClassicsSearch('  ', 10).length, 0);
  assert.equal(internetClassicsSearch('Machiavelli', 10).length, 0);
  assert.equal(internetClassicsSearch('Dante', 10).length, 0);
  assert.equal(
    internetClassicsSearch('Sun Tzu', 10)[0].previewUrl,
    'https://classics.mit.edu/Tzu/artwar.1b.txt',
  );
  await assert.rejects(getAdapter('internetclassics').read('unknown-work'), /Unknown/);
});

void test('readers return the requested passage, never navigation or the wrong title', async (t) => {
  const responses = new Map<string, string>();
  t.mock.method(globalThis, 'fetch', async (url: RequestInfo | URL) => {
    const key = url instanceof Request ? url.url : String(url);
    const body = responses.get(key);
    assert.ok(body, key);
    return new Response(body);
  });
  const classics = getAdapter('internetclassics');
  const rune = getAdapter('projectruneberg');
  responses.set(
    'https://classics.mit.edu/Homer/iliad.mb.txt',
    'The Iliad\nBy Homer\nSing, O goddess\nTHE END',
  );
  responses.set(
    'https://classics.mit.edu/Sophocles/oedipus.pl.txt',
    '<table>navigation</table><pre>Oedipus the King By Sophocles\nScene\nTHE END</pre>',
  );
  responses.set('https://classics.mit.edu/Homer/odyssey.mb.txt', 'The Iliad By Homer\nTHE END');
  responses.set(
    'https://classics.mit.edu/Plato/republic.mb.txt',
    '<html><body>Internet Classics Archive</body></html>',
  );
  responses.set(
    'https://classics.mit.edu/Herodotus/history.mb.txt',
    'The History of Herodotus By Herodotus\nPartial',
  );
  assert.match((await classics.read('homer-iliad')).text ?? '', /Sing, O goddess/);
  assert.doesNotMatch((await classics.read('sophocles-oedipus')).text ?? '', /navigation/);
  await assert.rejects(classics.read('homer-odyssey'), /no matching book/);
  await assert.rejects(classics.read('plato-republic'), /no matching book/);
  assert.equal((await classics.read('herodotus-histories')).truncated, true);
  const html = `<title>Peer Gynt</title>menu<h2>Akt 1<br>Scene 1</h2><dl><dt>ÅSE<dd>Peer du lyver${' more dialogue'.repeat(10)}</dl><hr>footer`;
  responses.set('https://runeberg.org/peergynt/1a.html', html);
  responses.set('https://runeberg.org/peergynt/1b.html', html);
  const read = await rune.read('ibsen-peer-gynt:1a');
  assert.match(read.text ?? '', /Peer du lyver/);
  assert.doesNotMatch(read.text ?? '', /menu|footer/);
  await assert.rejects(rune.read('ibsen-peer-gynt:1b'), /no matching scene/);
  await assert.rejects(rune.read('ibsen-doll-house'), /Unknown/);
});
