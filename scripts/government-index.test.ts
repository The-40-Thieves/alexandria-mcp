import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

type Row = { query: string; ms: number; urls: string[] };

const rows: Row[] = JSON.parse(
  readFileSync(new URL('../eval/fixtures/government-index.json', import.meta.url), 'utf8'),
).index;

// Score the record itself. Mentioning the target case or law in a snippet is insufficient.
function record(raw: string) {
  const url = new URL(raw);
  if (url.protocol !== 'https:') return;
  const path = url.pathname;
  if (url.hostname === 'www.loc.gov') {
    const id = /^\/item\/usrep(\d{3})(\d{3})\/$/.exec(path);
    if (id) return `${id[1]} U.S. ${Number(id[2])}`;
  }
  if (url.hostname === 'www.govinfo.gov') {
    const id =
      /^\/(?:app\/details|content\/pkg)\/USREPORTS-(\d+)\/(?:pdf\/)?USREPORTS-\1-(\d+)(?:\.pdf|\/context)?$/.exec(
        path,
      );
    if (id) return `${id[1]} U.S. ${id[2]}`;
  }
  return new Map([
    ['https://www.govinfo.gov/app/details/COMPS-342', 'Civil Rights Act of 1964'],
    ['https://www.epa.gov/clean-air-act-overview/clean-air-act-text', 'Clean Air Act'],
    ['https://www.archives.gov/milestone-documents/voting-rights-act', 'Voting Rights Act'],
  ]).get(url.origin + path);
}

function clusters(urls: string[]) {
  const groups = new Map<string, Set<string>>();
  for (const raw of urls) {
    const url = new URL(raw);
    const id = url.hostname === 'www.courtlistener.com' && /^\/opinion\/(\d+)\//.exec(url.pathname);
    if (!id) continue;
    const opinions = groups.get(id[1]) ?? new Set<string>();
    const opinion = url.searchParams.get('opinion');
    if (opinion && /^\d+$/.test(opinion)) opinions.add(opinion);
    groups.set(id[1], opinions);
  }
  return groups;
}

void test('six public Government Index queries return the expected first record', () => {
  assert.deepEqual(
    rows.map((r) => record(r.urls[0])),
    [
      '347 U.S. 483',
      '384 U.S. 436',
      '410 U.S. 113',
      'Civil Rights Act of 1964',
      'Clean Air Act',
      'Voting Rights Act',
    ],
  );
  assert.equal(record(rows[2].urls[2]), undefined);
  assert.equal(record(rows[4].urls[1]), undefined);
});

void test('Roe points to one CourtListener cluster and two distinct opinions', () => {
  const urls = rows[2].urls;
  const result = clusters([...urls, ...urls]);
  assert.equal(result.size, 1);
  assert.deepEqual([...(result.get('108713') ?? [])], ['108713', '9425159']);
});
