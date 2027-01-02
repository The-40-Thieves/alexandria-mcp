// Gross list prices. Do not assume the account still has shared free allowances.
// Rates are integer billionths of a US dollar. Sources and scope in docs/research-costs.md.
import { config } from '../config.ts';

export const PRICE_VERSION = '2026-12-30.2';
export const MAX_COMPLETION = 4096;
const browserPerMs = 25;
const rates = new Map<string, readonly [number, number]>([
  // Use the higher long-context standard tier for the full call.
  ['gpt-6-luna', [200, 750]],
  ['text-embedding-3-small', [20, 0]],
  ['text-embedding-3-large', [130, 0]],
  ['@cf/meta/llama-3.1-8b-instruct-fp8-fast', [45, 384]],
]);
export type Quote = { service: string; reserve: number | null; rates?: readonly [number, number] };
const usdPattern = /^(?:0|[1-9]\d{0,5}|0\.\d{1,9}|[1-9]\d{0,5}\.\d{1,9})$/;
export function nanos(usd: string) {
  if (!usdPattern.test(usd)) throw Error('Invalid budget amount');
  const [whole, fraction = ''] = usd.split('.');
  return Number(whole) * 1e9 + Number(fraction.padEnd(9, '0'));
}
function override(host: string): number | null {
  const json = config.ALEXANDRIA_RESEARCH_HOST_USD;
  if (!json) return null;
  let map: unknown;
  try {
    map = JSON.parse(json);
  } catch {
    throw Error('Invalid host pricing configuration');
  }
  if (!map || typeof map !== 'object' || Array.isArray(map))
    throw Error('Invalid host pricing configuration');
  const price = Object.getOwnPropertyDescriptor(map, host)?.value;
  if (price === undefined) return null;
  if (typeof price !== 'string') throw Error('Expected decimal USD strings for host prices');
  return nanos(price);
}

export function modelQuote(
  baseURL: string,
  model: string,
  input: unknown,
  embedding = false,
): Quote {
  const host = new URL(baseURL).hostname;
  const service = embedding ? 'embeddings' : 'chat';
  const cf = model.startsWith('@cf/');
  const trusted = cf
    ? ['api.cloudflare.com', 'gateway.ai.cloudflare.com'].includes(host)
    : host === 'api.openai.com';
  const rate = trusted ? rates.get(model) : undefined;
  if (!rate || embedding !== (rate[1] === 0)) return { service, reserve: override(host) };
  // A conservative UTF-8 byte bound plus framing space for the two plain text messages.
  const bytes = Buffer.byteLength(JSON.stringify(input)) + 256;
  return {
    service: cf ? 'workers-ai' : service,
    reserve: bytes * rate[0] + (embedding ? 0 : MAX_COMPLETION * rate[1]),
    rates: rate,
  };
}

const variableHosts = new Set([
  'api.supadata.ai',
  'api.rentcast.io',
  's.jina.ai',
  'api.twelvedata.com',
  'newsdata.io',
  'api.context7.com',
  'context7.com',
  'pro-api.coingecko.com',
]);
export function httpQuote(url: string, headers?: HeadersInit, remote = false): Quote {
  const { hostname: host, pathname: path, searchParams: q } = new URL(url);
  if (remote) return { service: 'remote-mcp', reserve: override(host) };
  if (
    host === 'api.firecrawl.dev' &&
    (path === '/v2/search/research/papers' ||
      /^\/v2\/search\/research\/papers\/[^/]+(?:\/similar)?$/.test(path))
  )
    return { service: 'firecrawl-research', reserve: 0 };
  if (host === 'api.openalex.org') {
    const search =
      q.has('search') ||
      q.has('search.semantic') ||
      q.getAll('filter').some((v) => v.includes('.search:'));
    const singleton = /^\/(works|authors|sources|institutions|topics|publishers|funders)\/.+/.test(
      path,
    );
    const base = search ? 1_000_000 : singleton ? 0 : 100_000;
    return { service: 'openalex', reserve: base + (q.get('rerank') === 'true' ? 1_000_000 : 0) };
  }
  if (
    host === 'api.cloudflare.com' &&
    (path.includes('/browser-run/') || path.includes('/browser-rendering/'))
  )
    return { service: 'browser-run', reserve: 60_000 * browserPerMs };
  if (host === 'api.tavily.com' && path === '/search')
    return { service: 'tavily-basic', reserve: 8_000_000 };
  const fixed = override(host);
  if (fixed !== null) return { service: 'operator-priced', reserve: fixed };
  const keyed = [...new Headers(headers).keys(), ...q.keys()].some((k) =>
    /authorization|api[-_]?key|^key$|token|subscription-key/i.test(k),
  );
  if (variableHosts.has(host) || keyed) return { service: 'unpriced-api', reserve: null };
  return { service: 'public-http', reserve: 0 };
}

export function measuredHttp(quote: Quote, response: Response) {
  const name =
    quote.service === 'openalex'
      ? 'x-ratelimit-credits-used'
      : quote.service === 'browser-run'
        ? 'x-browser-ms-used'
        : undefined;
  if (!name || !response.ok) return;
  const raw = response.headers.get(name);
  if (!raw || !/^\d+$/.test(raw)) return;
  return Number(raw) * (quote.service === 'openalex' ? 100_000 : browserPerMs);
}
