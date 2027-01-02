import assert from 'node:assert/strict';
import test from 'node:test';
import { getAdapter } from './registry.ts';
import './culturalReads.ts';

void test('HathiTrust joins each volume to its own record and keeps reader rights separate from API access', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    assert.equal(String(url), 'https://catalog.hathitrust.org/api/volumes/full/lccn/12016406.json');
    return Response.json({
      records: { '001': { titles: ['Restricted'] }, '002': { titles: ['Open'] } },
      items: [
        { htid: 'lib.1', fromRecord: '002', rightsCode: 'pd', usRightsString: 'Full view' },
        { htid: 'lib.2', fromRecord: '001', rightsCode: 'ic', usRightsString: 'Limited' },
        { htid: 'lib.3', fromRecord: '003' },
      ],
    });
  });
  const a = getAdapter('hathitrust');
  assert.equal(a.ingestPolicy, 'forbidden');
  assert.equal(a.supportsIngest, false);
  const rows = await a.search('lccn:12016406', 3);
  assert.deepEqual(
    rows.map((r) => r.title),
    ['Open', 'Restricted', 'lib.3'],
  );
  for (const [i, row] of rows.entries()) {
    const read = await a.read(row.id);
    assert.equal(read.metadataOnly, true);
    assert.equal(read.text, undefined);
    assert.equal(read.title, row.title);
    assert.equal(read.externalUrl, `https://babel.hathitrust.org/cgi/pt?id=lib.${i + 1}`);
    assert.ok(
      read.note?.includes(
        [
          'pd · US reader access: Full view',
          'ic · US reader access: Limited',
          'unknown · US reader access: unknown',
        ][i],
      ),
    );
  }
  await assert.rejects(a.read('lccn:12016406#lib.4'), /Volume not found/);
});
