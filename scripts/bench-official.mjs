import '../src/sources/all.ts';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { getAdapter } from '../src/sources/registry.ts';
import { pool } from '../src/utils/mcpClientPool.ts';

const papers = JSON.parse(readFileSync('eval/fixtures/web-coverage.json', 'utf8'))
  .rows.filter((r) => r.provider === 'catalog' && r.catalog === 'arxiv')
  .map((r) => [r.query, r.query]);
const sources = {
  courtlistener: {
    url: 'https://mcp.courtlistener.com/',
    headers: { Authorization: 'Token ' + process.env.COURTLISTENER_API_KEY },
    tests: [
      ['Brown v. Board', '347 U.S. 483'],
      ['Miranda v. Arizona', '384 U.S. 436'],
      ['Roe v. Wade', '410 U.S. 113'],
    ],
  },
  govinfo: {
    url: 'https://api.govinfo.gov/mcp',
    headers: { 'x-api-key': process.env.GOVINFO_API_KEY },
    tests: [
      ['Civil Rights Act of 1964', 'Civil Rights Act'],
      ['Clean Air Act', 'Clean Air Act'],
      ['Voting Rights Act', 'Voting Rights Act'],
    ],
  },
  openalex: { url: 'https://mcp.openalex.org/mcp', tests: papers },
};
const clean = (s) =>
  String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
const err = (e) => {
  const status = e?.data?.status ?? String(e).match(/HTTP (\d+)/)?.[1];
  return status
    ? 'HTTP ' + status
    : String(e).includes('tool error:')
      ? 'tool error'
      : 'unavailable';
};
async function run([name, data]) {
  const adapter = getAdapter(name);
  const config = { name, url: data.url, headers: data.headers, timeoutMs: 18000 };
  let enabled = false;
  const now = performance.now();
  try {
    const names = await pool.tools(config);
    enabled = names.includes(
      name === 'courtlistener'
        ? 'search'
        : name === 'govinfo'
          ? 'searchGovInfo'
          : 'resolve_references',
    );
    console.log(
      JSON.stringify({ name, discovery: enabled, ms: Math.round(performance.now() - now) }),
    );
  } catch (e) {
    console.log(
      JSON.stringify({ name, discovery: err(e), ms: Math.round(performance.now() - now) }),
    );
  }
  for (const [idx, [query, gold]] of data.tests.entries()) {
    for (const mode of idx % 2 ? ['mcp', 'rest'] : ['rest', 'mcp']) {
      if (mode === 'mcp' && (!enabled || name === 'openalex')) continue;
      const started = performance.now(),
        row = { name, query, mode };
      try {
        let hits;
        if (mode === 'rest')
          hits = (await adapter.search(query, 5)).map((r) => [r.title, r.reporter]);
        else {
          const court = name === 'courtlistener';
          const r = await pool.call(
            config,
            court ? 'search' : 'searchGovInfo',
            court
              ? { q: query, type: 'o', num_results: 5, fields: ['caseName', 'citation'] }
              : { userQuery: query, pageSize: '5' },
          );
          let payload = r.structured;
          if (!payload) {
            try {
              payload = JSON.parse(r.text);
            } catch {
              payload = {};
            }
          }
          // GovInfo can wrap the tool result inside a JSON text block.
          if (name === 'govinfo' && !Array.isArray(payload?.results))
            payload = payload?.structuredContent;
          if (!Array.isArray(payload?.results)) throw Error('Unexpected response');
          hits = payload.results.map((r) => [
            r.caseName ?? r.title,
            Array.isArray(r.citation)
              ? (r.citation.find((c) => /^\d+\s+U\.S\.\s+\d+$/i.test(c)) ?? r.citation[0])
              : undefined,
          ]);
        }
        row.count = hits.length;
        row.rank =
          hits
            .slice(0, 5)
            .findIndex((hit) =>
              hit.some((v) =>
                name === 'courtlistener'
                  ? clean(v) === clean(gold)
                  : clean(v).includes(clean(gold)),
              ),
            ) + 1;
      } catch (e) {
        row.error = err(e);
      }
      console.log(JSON.stringify({ ...row, ms: Math.round(performance.now() - started) }));
      if (name === 'courtlistener') await sleep(13200);
    }
  }
}
const selected = process.argv.slice(2);
if (selected.some((name) => !Object.hasOwn(sources, name)))
  throw Error('Expected courtlistener, govinfo or openalex');
await Promise.all(
  Object.entries(sources)
    .filter(([name]) => !selected.length || selected.includes(name))
    .map(run),
);
process.exit(0);
