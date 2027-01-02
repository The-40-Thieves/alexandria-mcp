// Run from the server checkout. Pass the site checkout to compare its actual pure contracts.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { InMemoryTransport } from '@modelcontextprotocol/server';
import { createServer } from '../src/index.ts';
import { utcDay } from '../src/utils/quotaLedger.ts';

const site = process.argv[2] ? realpathSync(process.argv[2]) : undefined;
function load(
  root: string,
  file: 'workers/relay/src/quota.ts' | 'packages/manifest/src/webmcp.ts',
) {
  const resolved = realpathSync(resolve(root, file));
  const path = relative(root, resolved);
  if (isAbsolute(path) || path === '..' || path.startsWith('..' + sep))
    throw Error('Contract outside site checkout');
  return import(pathToFileURL(resolved).href);
}
const quota = site ? await load(site, 'workers/relay/src/quota.ts') : undefined;
const browser = site ? await load(site, 'packages/manifest/src/webmcp.ts') : undefined;
const fixtures = [
  ['2026-01-01T00:00:00Z', '2026-01-01', 86400],
  ['2026-01-01T01:59:59.999+02:00', '2025-12-31', 1],
  ['2026-12-31T23:59:59.999Z', '2026-12-31', 1],
  ['2027-01-01T00:00:00Z', '2027-01-01', 86400],
] as const;
for (const [stamp, expected, seconds] of fixtures) {
  const date = new Date(stamp);
  assert.equal(utcDay(date), expected);
  if (quota) {
    assert.equal(quota.utcDay(date.valueOf()), expected);
    assert.equal(quota.secondsToReset(date.valueOf()), seconds);
  }
}
const names = { search_library: 'library_search', read_source: 'library_read' };
if (browser) {
  assert.deepEqual(browser.webmcpToolsFor('/alexandria/try/'), Object.keys(names));
  for (const name of Object.keys(names)) assert.ok(!browser.WEBMCP_TOOL_NAMES.includes(name));
}
const client = new Client({ name: 'contract-fixture', version: '1' });
const server = createServer();
const [a, b] = InMemoryTransport.createLinkedPair();
try {
  await server.connect(a);
  await client.connect(b);
  const { tools } = await client.listTools();
  const expected = JSON.parse(
    readFileSync(new URL('../eval/fixtures/mcp-schema-hashes.json', import.meta.url), 'utf8'),
  );
  assert.equal(tools.length, Object.keys(expected).length);
  for (const tool of tools) {
    const digest = createHash('sha256')
      .update(JSON.stringify([tool.inputSchema, tool.outputSchema]))
      .digest('hex');
    assert.equal(digest, expected[tool.name], tool.name);
  }
  const listed = await client.callTool({ name: 'library_list_sources', arguments: {} });
  assert.ok(!listed.isError);
  assert.ok(listed.structuredContent);
  for (const name of Object.values(names)) assert.ok(tools.some((t) => t.name === name));
  const research = tools.find((t) => t.name === 'library_research');
  for (const key of ['run_id', 'resume_id', 'save', 'max_calls'])
    assert.ok(research?.inputSchema.properties?.[key]);
  console.log(
    JSON.stringify({
      utc: fixtures.length,
      browser: Object.keys(names),
      mcp: tools.length,
      websiteCompared: !!site,
    }),
  );
} finally {
  await client.close();
  await server.close();
}
