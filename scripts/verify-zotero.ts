import { writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { bibliography } from '../src/tools/citationAnalysis.ts';

const fixture = Array.from({ length: 20 }, (_, i) => ({
  id: String(10000 + i),
  source: ['openalex', 'courtlistener', 'govinfo', 'gutenberg', 'crossref'][i % 5],
  title: `Record ${i}`,
  authors: i % 5 === 1 ? [] : i % 5 === 2 ? ['Test Archive'] : ['O’Neil, J.', 'Sofía Test'],
  language: 'en',
  year: 2000 + i,
  hasFullText: false,
  url: `https://example.org/record/${i}`,
  ...(i % 5 === 0 || i % 5 === 4 ? { doi: `10.1000/${i}` } : {}),
  ...(i % 5 === 1 ? { reporter: '12 F.3d 3', subjects: ['Example Court'] } : {}),
}));
const originals = bibliography(fixture).map((x) => x.record);
if (process.argv[2] === 'fixture') {
  writeFileSync('eval/fixtures/zotero-input.json', JSON.stringify(originals, null, 2) + '\n');
  process.exit(0);
}
const port = process.argv[2] ?? '1969';
if (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)
  throw Error('Invalid local Zotero port');
async function send(path: 'import' | 'export?format=csljson', items: unknown) {
  const endpoint = new URL(path, 'http://127.0.0.1/');
  endpoint.port = port;
  const r = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': path === 'import' ? 'text/plain' : 'application/json' },
    redirect: 'error',
    body: JSON.stringify(items),
    signal: AbortSignal.timeout(20000),
  });
  const body = await r.text();
  if (!r.ok) throw Error(r.status + ' ' + body.slice(0, 160));
  return JSON.parse(body);
}
const items = await send('import', originals);
const exported = await send('export?format=csljson', items);
const changes: Record<string, number> = {};
for (const record of originals) {
  const r = exported.find((e: { title: string }) => e.title === record.title);
  for (const [field, value] of Object.entries(record))
    if (value !== undefined && JSON.stringify(value) !== JSON.stringify(r?.[field]))
      changes[field] = (changes[field] ?? 0) + 1;
}
const mismatches: string[] = [];
for (const row of originals) {
  const actual = exported.find((r: { title: string }) => r.title === row.title);
  if (!actual) {
    mismatches.push(row.title);
    continue;
  }
  for (const [field, value] of Object.entries(row)) {
    if (value === undefined) continue;
    if (field === 'id' && actual.note === value) continue;
    if (
      field === 'issued' &&
      String(actual.issued?.['date-parts']?.[0]?.[0]) === String(row.issued?.['date-parts'][0][0])
    )
      continue;
    if (field === 'author' && isDeepStrictEqual(actual.author ?? [], value)) continue;
    if (!isDeepStrictEqual(actual[field], value)) mismatches.push(row.title + ' ' + field);
  }
}
const report = {
  mismatches,
  input: originals.length,
  imported: items.length,
  exported: exported.length,
  changed: changes,
};
console.log(report);
if (mismatches.length || items.length !== 20 || exported.length !== 20)
  throw Error('Lost fields or records');
if (process.argv.includes('--record'))
  writeFileSync('eval/fixtures/zotero-results.json', JSON.stringify(report, null, 2) + '\n');
