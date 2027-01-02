# Open web recovery · 30 December 2026

[Sanitized observations and five ranked lists](../eval/fixtures/page-recovery-2026-12-30.json) cover only these public fixtures. Run `node scripts/bench-page-recovery.ts` from a local stdio environment with Playwright installed or PLAYWRIGHT_MODULE set to its file URL. Exa and Firecrawl require keys. The script contacts third parties, uses up to three Contents requests and five scrape credits at the tested rate, and waits for expiry. Browser Run requires the local account and token to replay. The recorded Cloudflare checks used the connected account separately. The Kitesurf trial used the public playground. The script restricts requests to three fixed public targets and caps attempts before dispatch. No automatic recovery on private material.

## Freshness

IANA example domains, cold, immediate repeat and after 68 seconds. Within each method the hashes matched across reads. This demonstrates cache behavior on a stable page. A cache miss alone cannot establish the age of a source.

| Method | Request settings | Latency in ms | Observable result |
| --- | --- | --- | --- |
| Local | 60 second application cache | 317 / 0 / 77 | miss, hit, miss. 727 characters without the exact title string |
| [Exa](https://exa.ai/docs/contents/quickstart) | maxAgeHours 0 / 1 / 0 | 498 / 101 / 445 | crawled, cached, crawled. $0.001 reported each |
| [Firecrawl](https://docs.firecrawl.dev/features/scrape) | maxAge 0 / 3600000 / 0 ms | 901 / 159 / 1291 | bypass, hit, bypass. One credit each. Origin 200 |
| [Browser Run](https://developers.cloudflare.com/browser-run/quick-actions/markdown-endpoint/) | cacheTTL query 0 / 60 / 60 seconds | 979 / 406 / 103 | All origin 200 and 2656 characters. No cache or browser-ms headers exposed by the connector |

The Cloudflare requests ran consecutively. The first preflight putting cacheTTL in the body was rejected. All successful results pointed at the expected URL. Exa and the local reader lack a separate origin status here. No inference of billable browser time from round-trip latency. Treat missing data as unknown. Never convert internal budget reservations directly into customer charges.

## JavaScript recovery

On two [JavaScript practice pages](https://quotes.toscrape.com/js/), native extraction produced no readable body on either page. Chromium (4125 / 444 ms), Kitesurf (1425 / 970 ms) and Firecrawl (1295 / 1148 ms, one credit each) all recovered the designated author on both pages. Chromium includes browser startup. For the public playground only the service status was available. These trials do not establish general engine superiority. No new default renderer.

## Developer Index

Five Firecrawl Developer Index queries returned five URLs each. Compare the matched text with actual releases before attributing a version.

- The Node 22.12.0 request returned version-specific ESM docs at rank 3 and the release source at 4. Current docs at rank 1 are insufficient. [Node release notes](https://nodejs.org/en/blog/release/v22.12.0) confirm require(esm) default enablement.
- The [tracking issue](https://github.com/nodejs/node/issues/52697) ranked first. Searches for #55217 and #54563 both found issue-style URLs at rank 1. GitHub reports both PRs closed without merge. The release lists commit 545c069eb5 for #54563. Code can ship by another path.
- The [merged TypeScript PR](https://github.com/microsoft/TypeScript/pull/57465) landed on March 15, 2024. The first hit was the [5.5 release notes](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-5.html), which confirm the feature. The exact merged PR did not appear in the top five. Resolve PR state from GitHub independently.
