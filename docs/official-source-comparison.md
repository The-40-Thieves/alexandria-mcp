# Official source comparisons

30 December 2026 · THE-2079 · Windows, opt-in public queries

Keep the REST adapters for all three sources. The OpenAlex connector improves the first rank on one query but costs more in this sample. It can return the wrong article when the supplied title and DOI conflict. No automatic delegation or production routing changed.

| Source | REST hits at 5 and median latency | MCP hits at 5 and median latency | Usage evidence |
| --- | --- | --- | --- |
| OpenAlex | 6/6, 377 ms, five first | 6/6, 162.5 ms, six first | REST reported $0.006. The daily allowance fell by $0.012 across the six MCP calls. |
| CourtListener | 2/3, 586 ms | 2/3, 331 ms | Three completed queries per route. No per-call USD data. Both missed Brown. |
| GovInfo | 0/3, 221 ms | 0/3, 224 ms | Three completed queries per route. No per-call USD data. All three MCP title hits were an amendment or Congressional Record entries. |

The paired searches use the same queries within each provider and exclude discovery and sign-in. Samples are small and sequential. Medians describe these runs only. [OpenAlex](https://help.openalex.org/access/example-costs/) uses a REST key and separate MCP OAuth consent. [CourtListener](https://courtlistener.com/help/mcp) uses a token and account-specific quotas. [GovInfo](https://www.govinfo.gov/developers) uses an API key. The latter two comparisons use [the recorded paired run](../eval/fixtures/official-recheck.json). Use completed requests as the observable usage measure when a price is unavailable. Unknown dollars must stay unknown.

[Government Index replay](../eval/fixtures/government-index.json) returned the authoritative target first on six of six queries. Median 1,556.5 ms. The Roe results contain one CourtListener cluster and two separate opinions. No per-query dollars were supplied. A prior CourtListener rate limit is separate from the final completed run. Keep this as comparison evidence.

## Citation verification

[Matched results](../eval/fixtures/reference-controls.json) use six published arXiv titles, six matching DOIs, six deliberate title/DOI conflicts, six invented variations and one invented identifier. Compare normalized titles independently of the provider label. A title match alone does not verify authors, year or identifier.

- Both routes returned the expected titles for all 12 clean cases. Two title-only cases carried uncertain labels.
- REST returned the printed title and flagged the identifier conflict in 6/6 cases. MCP labeled all six exact while the supplied title differed from the returned work. An exact DOI lookup cannot certify a citation.
- Each route returned candidates on 2/7 invented references, including one uncertain candidate. Do not auto-accept these.
- The REST batch took 2,623 ms and reported $0.025. The MCP batch took 844 ms. Its observed account change was $0.026. A 26th input caused validation rejection and no observed additional usage.

Run `npm run bench:openalex-oauth -- --rest-controls` with the configured REST key, followed by `npm run bench:openalex-oauth` on Windows for the query-only OAuth flow. Use the same account and keep other requests idle. [Budget readings](https://help.openalex.org/api/authentication/) bracket individual calls, exclude the polling time from latency and can include other account activity. They do not establish cash charges. Tool-level MCP prices were unavailable. The OAuth session stays in memory.

Run `node --test scripts/reference-controls.test.mjs scripts/government-index.test.ts` for offline checks.
