const fixed = new Set([
  'https://www.iana.org/help/example-domains',
  'https://quotes.toscrape.com/js/',
  'https://quotes.toscrape.com/js/page/2/',
]);
export function trialBudget() {
  const remaining = new Map(
    Object.entries({ local: 5, firecrawl: 5, exa: 3, chromium: 2, kitesurf: 2, cloudflare: 2 }),
  );
  return (engine: string, url: string) => {
    if (!fixed.has(url)) throw Error('Outside the public benchmark');
    const n = remaining.get(engine) ?? 0;
    if (n < 1) throw Error('Benchmark provider budget exhausted');
    remaining.set(engine, n - 1);
  };
}
