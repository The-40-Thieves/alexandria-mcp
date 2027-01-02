// Fixed public targets. Never accepts arbitrary URLs or retries a paid request.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';
import { pageReader } from '../src/sources/openweb.ts';
import { stripHtml } from '../src/utils/text-clean.ts';
import { tryBrowserRun } from '../src/web/browserRun.ts';
import { fetchOpenWeb } from '../src/web/fetchTier.ts';
import { trialBudget } from './page-trial-budget.ts';

const accept = trialBudget();
const site = 'https://www.iana.org/help/example-domains';
const pages = ['https://quotes.toscrape.com/js/', 'https://quotes.toscrape.com/js/page/2/'];
let reads = 0;
const local = pageReader(async (url) => {
  reads++;
  return fetchOpenWeb(url);
});
async function probe(engine: string, url: string, warm = false) {
  accept(engine, url);
  const before = reads,
    started = Date.now();
  const data: Record<string, unknown> = { engine, url, warm, at: new Date().toISOString() };
  let body = '';
  try {
    if (engine === 'local' || engine === 'cloudflare') {
      const r = engine === 'local' ? await local(url) : await tryBrowserRun(url, warm ? 60 : 0);
      body = r.text ?? '';
      data.finalUrl = 'externalUrl' in r ? r.externalUrl : 'url' in r ? r.url : undefined;
      if (engine === 'local') data.cache = before === reads ? 'hit' : 'miss';
    } else if (engine === 'kitesurf') {
      const r = await fetch('https://kitesurf.dev/html?url=' + encodeURIComponent(url), {
        signal: AbortSignal.timeout(25000),
        redirect: 'error',
      });
      data.http = r.status;
      body = stripHtml(await r.text());
    } else if (engine === 'chromium') {
      const location = new URL(process.env.PLAYWRIGHT_MODULE ?? import.meta.url);
      if (location.protocol !== 'file:' || location.hostname)
        throw Error('Expected a local Playwright installation');
      const { chromium } = createRequire(location)('playwright');
      const browser = await chromium.launch({ headless: true });
      try {
        const ctx = await browser.newContext({ serviceWorkers: 'block' });
        await ctx.route(
          '**/*',
          (route: {
            request: () => { url: () => string };
            continue: () => Promise<void>;
            abort: () => Promise<void>;
          }) =>
            new URL(route.request().url()).origin === new URL(url).origin
              ? route.continue()
              : route.abort(),
        );
        const page = await ctx.newPage();
        const r = await page.goto(url, { timeout: 16000, waitUntil: 'domcontentloaded' });
        data.origin = r?.status();
        data.finalUrl = page.url();
        body = await page.locator('body').innerText({ timeout: 4000 });
      } finally {
        await browser.close();
      }
    } else {
      const exa = engine === 'exa';
      const key = exa ? process.env.EXA_API_KEY : process.env.FIRECRAWL_API_KEY;
      if (!key) throw Error('config');
      const r = await fetch(
        exa ? 'https://api.exa.ai/contents' : 'https://api.firecrawl.dev/v2/scrape',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(exa ? { 'x-api-key': key } : { Authorization: 'Bearer ' + key }),
          },
          redirect: 'error',
          signal: AbortSignal.timeout(30000),
          body: JSON.stringify(
            exa
              ? { urls: [url], maxAgeHours: warm ? 1 : 0, text: { maxCharacters: 8000 } }
              : { url, maxAge: warm ? 3600000 : 0, formats: ['markdown'], timeout: 20000 },
          ),
        },
      );
      data.http = r.status;
      const j = await r.json();
      const d = exa ? j.results?.[0] : j.data,
        m = exa ? j.statuses?.[0] : d?.metadata;
      data.origin = exa ? m?.httpStatusCode : m?.statusCode;
      data.cache = exa ? m?.source : m?.cacheState;
      data.credits = m?.creditsUsed;
      data.usd = j.costDollars?.total;
      data.status = m?.status;
      data.finalUrl = exa ? d?.url : m?.url;
      body = d?.text ?? d?.markdown ?? '';
    }
  } catch (e) {
    data.failure = e instanceof Error ? e.name : 'unavailable';
  }
  data.ms = Date.now() - started;
  data.chars = body.length;
  data.match = body.includes(
    url === site ? 'Example Domains' : url === pages[0] ? 'Albert Einstein' : 'Marilyn Monroe',
  );
  data.hash = body ? createHash('sha256').update(body).digest('hex') : null;
  console.log(JSON.stringify(data));
}
const start = Date.now();
for (const warm of [false, true]) {
  for (const engine of [
    'local',
    'exa',
    'firecrawl',
    ...(process.env.CLOUDFLARE_BROWSER_RUN_TOKEN ? ['cloudflare'] : []),
  ])
    await probe(engine, site, warm);
}
for (const page of pages)
  for (const engine of ['local', 'chromium', 'kitesurf', 'firecrawl']) await probe(engine, page);
await sleep(Math.max(0, start + 68000 - Date.now()));
for (const engine of ['local', 'exa', 'firecrawl']) await probe(engine, site);
