// Run explicitly on Windows for a one-session OpenAlex benchmark. No persistent tokens.

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { auth, Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { controls, delta, restControls, score, usage } from './reference-controls.mjs';

const base = 'https://mcp.openalex.org';
const serverUrl = base + '/mcp';
const state = randomUUID();
const callback = createServer();
const client = new Client(
  { name: 'alexandria-local-benchmark', version: '1.0.0' },
  { capabilities: {} },
);
let stage = 'discovery';
async function run() {
  callback.listen(0, '127.0.0.1');
  await once(callback, 'listening');
  const local = '127.0.0.1:' + callback.address().port;
  const redirectUrl = 'http://' + local + '/callback';
  let creds, tokens, discovery, verifier;
  const provider = {
    redirectUrl,
    clientMetadata: {
      client_name: 'Alexandria local research benchmark',
      redirect_uris: [redirectUrl],
      application_type: 'native',
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code'],
      response_types: ['code'],
      scope: 'openalex:query',
    },
    state: () => state,
    clientInformation: (ctx) => (ctx?.issuer === base ? creds : undefined),
    saveClientInformation: (info, ctx) => {
      if (ctx?.issuer !== base) throw Error('issuer');
      creds = info;
    },
    tokens: () => tokens,
    saveTokens: (v) => {
      tokens = v;
    },
    discoveryState: () => discovery,
    saveDiscoveryState: (v) => {
      discovery = v;
    },
    codeVerifier: () => verifier,
    saveCodeVerifier: (v) => {
      verifier = v;
    },
    redirectToAuthorization(url) {
      if (
        url.origin !== base ||
        url.pathname !== '/authorize' ||
        url.searchParams.get('state') !== state
      )
        throw Error('unexpected redirect');
      execFileSync(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', 'Start-Process -FilePath $env:ALEX_SIGN_IN'],
        { windowsHide: true, env: { ...process.env, ALEX_SIGN_IN: url.href }, stdio: 'ignore' },
      );
      console.log('Waiting for OpenAlex consent in the default browser.');
    },
  };
  const approved = Promise.withResolvers();
  callback.on('request', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const u = new URL(req.url, redirectUrl);
    if (
      req.method !== 'GET' ||
      req.headers.host !== local ||
      u.pathname !== '/callback' ||
      u.searchParams.get('state') !== state
    ) {
      res.writeHead(400);
      res.end('Invalid callback');
      return;
    }
    if (!u.searchParams.get('code')) {
      res.end('OpenAlex authorization was declined.');
      approved.reject(new Error('declined'));
      return;
    }
    res.end('OpenAlex callback received. You can close this tab and return to Codex.');
    approved.resolve(u.searchParams);
  });
  if ((await auth(provider, { serverUrl, scope: 'openalex:query' })) !== 'REDIRECT')
    throw Error('auth');
  stage = 'consent';
  const timer = setTimeout(() => approved.reject(new Error('timeout')), 600000);
  let params;
  try {
    params = await approved.promise;
  } finally {
    clearTimeout(timer);
    callback.close();
  }
  stage = 'exchange';
  const status = await auth(provider, {
    serverUrl,
    authorizationCode: params.get('code'),
    iss: params.get('iss') ?? undefined,
    scope: 'openalex:query',
  });
  if (status !== 'AUTHORIZED') throw Error('no authorization');
  stage = 'connection';
  const transport = new StreamableHTTPClientTransport(new URL(serverUrl), {
    authProvider: provider,
    requestInit: { redirect: 'error' },
  });
  await client.connect(transport);
  const { tools } = await client.listTools();
  for (const t of tools.filter((t) => ['search_works', 'resolve_references'].includes(t.name)))
    console.log(
      t.name,
      JSON.stringify(Object.keys(t.inputSchema.properties)),
      t.inputSchema.required,
    );
  stage = 'benchmark';
  await measure(client, tools);
}
async function measure(client, tools) {
  const titles = JSON.parse(
    readFileSync(new URL('../eval/fixtures/web-coverage.json', import.meta.url), 'utf8'),
  )
    .rows.filter((r) => r.provider === 'catalog' && r.catalog === 'arxiv')
    .map((r) => r.query);
  const props = (name) => tools.find((t) => t.name === name)?.inputSchema.properties ?? {};
  const lookup = props('search_works');
  const key = ['query', 'search', 'q', 'keywords'].find((k) => lookup[k]);
  const limit = ['per_page', 'limit', 'max_results', 'perPage'].find((k) => lookup[k]);
  if (process.env.OPENALEX_API_KEY && !((await usage())?.left >= 0.1))
    throw Error('Unconfirmed allowance');
  async function call(name, args, label) {
    const before = await usage();
    const start = performance.now();
    try {
      const result = await client.callTool({ name, arguments: args });
      const ms = Math.round(performance.now() - start);
      const output = result.content
        .filter((c) => c.type === 'text')
        .map((c) => c.text)
        .join(' ');
      const data = result.structuredContent ?? (output.startsWith('{') ? JSON.parse(output) : null);
      const txt = JSON.stringify(data ?? output);
      const log = {
        label,
        ms,
        budgetDelta: delta(before, await usage()),
        error: !!result.isError,
        cost: data?.cost_usd ?? data?.meta?.cost_usd ?? null,
        credits: data?.credits_used ?? data?.meta?.credits_used ?? null,
      };
      if (name === 'search_works') {
        const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
        log.titlePresent = norm(txt).includes(norm(label));
        log.rank =
          data?.results?.findIndex((r) => norm(r.title ?? r.display_name ?? '') === norm(label)) ??
          null;
        if (log.rank !== null) log.rank++;
      }
      if (name === 'resolve_references') {
        log.shape = Object.keys(data ?? {}).slice(0, 12);
        const rows = data?.results ?? data?.references ?? data?.matches;
        if (Array.isArray(rows)) {
          log.count = rows.length;
          if (!result.isError && rows.length === 25) log.rows = score(rows, controls(titles));
          log.firstFields = Object.keys(rows[0] ?? {}).slice(0, 14);
          log.control = rows.slice(-2).map((r) => ({
            matched:
              r.matched ??
              r.found ??
              r.status ??
              (typeof r.match === 'boolean' ? r.match : undefined),
            confidence: r.confidence ?? r.match_p,
            doi: r.doi ?? r.work?.doi ?? r.match?.doi,
          }));
        }
        if (result.isError) log.validationError = output.includes('-32602');
      }
      console.log(JSON.stringify(log));
    } catch (e) {
      console.log(label, 'tool request failed', e.data?.status ?? e.name);
    }
  }
  if (key)
    for (const title of titles)
      await call('search_works', { [key]: title, ...(limit ? { [limit]: 5 } : {}) }, title);
  const refs = props('resolve_references');
  const field = ['references', 'refs', 'citations'].find((k) => refs[k]?.type === 'array');
  if (!field) return;
  const list = controls(titles).map((x) => x.text);
  await call('resolve_references', { [field]: list }, '25 references');
  await call('resolve_references', { [field]: [...list, '10.1038/nature14539'] }, '26 references');
}
try {
  if (process.argv.includes('--rest-controls')) {
    const titles = JSON.parse(
      readFileSync(new URL('../eval/fixtures/web-coverage.json', import.meta.url), 'utf8'),
    )
      .rows.filter((r) => r.provider === 'catalog' && r.catalog === 'arxiv')
      .map((r) => r.query);
    console.log(JSON.stringify(await restControls(titles)));
  } else await run();
} catch (e) {
  console.error('OpenAlex stopped at', stage, e.name, e.data?.status ?? e.code ?? '');
  process.exitCode = 1;
} finally {
  callback.close();
  await client.close().catch(() => {
    console.error('Could not close OpenAlex client');
    process.exitCode = 1;
  });
}
