# Alexandria evidence trials · 30 December 2026

[Sanitized results and work IDs](../eval/fixtures/evidence-trials-2026-12-30.json) cover three held-out seeds, two public PDFs, two public web URLs and a three-page synthetic site. These small samples measure retrieval and alignment. They do not establish research quality or production throughput.

## Citation discovery

Use `library_search` over local stdio with `source="firecrawl-research"`, a public title and `expand_graph=true`. The adapter sends the search text as ranking intent. It expands up to two seeds, with at most ten results in each of references, citers and similar. The tool's result limit still applies to the combined list. Check links, failures and conflicts separately. Only an explicit Firecrawl search uses these endpoints. Index excerpts remain ineligible for ingestion or independent support of a claim.

The resolver uses DOI, arXiv (including the arXiv DOI), PMID, PMCID and provider IDs. It keeps explicit versions in detailed identifiers. A shared identifier with conflicting values in another namespace keeps the component separate, even across an unversioned bridge. Matching titles alone cannot merge records.

All three native arXiv identifiers matched OpenAlex and the first quoted-title Firecrawl result. Graph verification required an OpenAlex record with matching DOI and normalized title. This favors OpenAlex and cannot determine whether a particular citation supports a claim. Repeated OpenAlex work IDs count once. The comparison uses the same ten-result bound per direction, including a third direction available only on Firecrawl. The script allows 30 combined results to avoid truncating the comparison.

| arXiv seed | Existing hops verified | Firecrawl verified | Additional versus that seed | Firecrawl duplicates |
| --- | ---: | ---: | ---: | ---: |
| 1409.3215 | 19 | 19 | 13 | 4/30 |
| 1502.03167 | 16 | 22 | 18 | 0/30 |
| 1409.0473 | 19 | 20 | 12 | 2/30 |

Across seeds, existing hops found 44 distinct verified works in 12 requests. Firecrawl found 50 in nine requests. Fourteen overlapped, giving 80 in the union and **36 additional works**. That is 4.0 additional works per discovery request, or 3.0 including the three additional OpenAlex verification batches. Within-seed duplicate rates were 0/60 and 6/90 (6.7%). Discovery cost estimates from the repository meter were $0.0006 for existing hops and $0 for Firecrawl Research. Six additional verification batches cost an estimated $0.0006 total. These figures exclude seed lookup, differ from billed amounts where allowances apply, and do not price a recurring monitor.

Run `node scripts/bench-evidence.ts` in a fresh local stdio environment with `OPENALEX_API_KEY` and `FIRECRAWL_API_KEY`. The script makes live requests. See [Firecrawl Research](https://docs.firecrawl.dev/features/research) and [rate limits](https://docs.firecrawl.dev/rate-limits). Check current quotas before repeating.

## Local PDF extraction

[GROBID](https://github.com/grobidOrg/grobid) 0.9.1-crf returned paragraph coordinates for 82/82 paragraphs in arXiv 1706.03762v7 and 127/127 in 1810.04805v2, with 40 and 55 bibliography entries. This measures presence of coordinates, not bounding-box accuracy. [Google LangExtract](https://github.com/google/langextract) 1.7.3 used local Qwen2.5 3B Instruct Q4_K_M on the first paragraph of each paper. Three unique quotes passed Alexandria's exact UTF-16 slice, hash, complete passage and revision checks. Only BERT returned the requested first sentence. Attention produced two other sentences. The script tests an emoji, repeated text and a changed quote. Human review remains necessary.

Use Python 3.12 with `scripts/requirements-evidence.txt`, Node 24+, a local GROBID service and an optional loopback OpenAI-compatible model named `qwen2.5`. Only run on PDFs you may process. The helper sends the PDF to local GROBID with consolidation off and only the first paragraph to the selected local model. The server does not start either process.

```sh
python scripts/evidence_spans.py --summary --grobid-port 8070 --model-port 51768 paper.pdf
```

Omit the model flag for coordinates alone. Full output includes source text, so handle it as private. The PDF hash identifies the file. Character positions address a single normalized TEI paragraph, and coordinates describe that paragraph. Never reuse these offsets in another reader. The helper invokes `scripts/bench-spans.ts` for model candidates and uses the existing claim checker in memory. It saves no claims.

## Historical checks and monitoring

The UTC cutoff was 2026-12-15 00:00. [Exa Snapshot](https://exa.ai/products/snapshot) returned HTTP 403 for this free account. Local fixtures exercise before, equal, missing, invalid, future and timezone-offset captures. The stored observation separates cutoff, retrieval and provider time. An unavailable capture stays unavailable. Run `node scripts/bench-history.ts` for two manual IANA checks and two [Common Crawl](https://index.commoncrawl.org/) index lookups. Setting `EXA_API_KEY` also requests the dated page and can incur a charge.

The index API returned 504. A separate `node scripts/bench-common-crawl.ts` trial read 847,304 bytes in 26 bounded range requests against CC-MAIN-2026-51. The sampled block contained 52 successful exact matches for https://example.com/. The latest eligible record was 2026-12-14 06:23:14 UTC. Its WARC target, date, digest header and HTTP 200 matched the index. The IANA block had zero successful exact matches. One block per key cannot rule out records elsewhere. No live content filled either historical gap.

Two manual reads of [IANA example domains](https://www.iana.org/help/example-domains) matched. A [Firecrawl page monitor](https://docs.firecrawl.dev/features/monitoring-page) used one credit for its first page, reported one new page, and returned 404 after deletion. That run establishes a baseline only. [Exa URL monitors](https://exa.ai/docs/monitors/url-monitors) required a public callback. DNS validation failed for the temporary Quick Tunnel. The Exa list showed no matching monitor, and the isolated receivers and tunnels stopped. Subsequent change, removal and no-change paths use local fixtures.

For a verified public-page observation, use `library_research` with `action="review"`, the run's `resume_id` and the following edit. Manually confirm the observation corresponds to the selected work revision. There is no public webhook or automatic subscription.

```json
{"op":"flag_change","claim":"<claim ID>","evidence":"<evidence ID>","observation":{"provider":"firecrawl","status":"changed"}}
```

Manual input takes previous and current SHA-256 hashes. Exa takes hasChange, previousFetchedAt and fetchedAt. Baselines and unchanged pages do nothing. A change invalidates the corresponding revision and dependent findings in the run. The existing history holds the earlier evidence. Recheck and review the original before approving replacement evidence. Preview and confirm forget as usual. A late event cannot recreate the run.

Recurring quota is **zero by default**. Before enabling any recurring work, obtain explicit approval of public URLs, provider, interval, maximum checks, cost ceiling and stop date. Firecrawl used one credit per page check here. Verify Exa entitlement and per-run pricing before scheduling. A provider can retain baselines, diffs and run history. Confirm the applicable retention period and deletion policy first. Local forget does not erase external records. Never submit private sources, library IDs, tokens or personal URLs. No recurring task was enabled.

## Follow-up with Common Crawl and Firecrawl

For a private stdio reader with `ALEXANDRIA_OPEN_WEB=1`, call `library_read` with `{"source":"openweb","id":"https://example.com/","as_of":"2026-12-15T00:00:00Z","collection":"CC-MAIN-2026-51"}`. Both archive arguments are required. Only simple public URLs are accepted. This reads one index block from one collection and checks WARC headers before returning text. A gap reports `archive.available=false` and no text. Errors never invoke a live reader. The latest eligible result is scoped to that block. Rerun with `node scripts/bench-common-crawl.ts` under the same settings. [Live MCP results](../eval/fixtures/archive-2268.json) include a 172-character hit and a missing capture.

Two manual reads and two [on-demand changeTracking scrapes](https://docs.firecrawl.dev/features/change-tracking) of the public httpbin UUID generator ran on 30 December. Both pairs changed. Firecrawl returned new followed by changed with a diff, at one credit each. The provider retains tagged snapshots indefinitely. Use only permitted public test material and never send private evidence. No recurring monitor is required. The MCP regression test replays these [sanitized statuses](../eval/fixtures/change-2268.json) on a synthetic saved claim through review, history and confirmed erasure. Manual mapping from the provider's changeStatus to observation.status remains deliberate.

## Crawler comparison

[Spider](https://github.com/spider-rs/spider) 2.55.2 and [Crawlee](https://crawlee.dev/) Cheerio 4.0.2 each visited all three loopback fixtures once despite a repeated fragment link. [Trafilatura](https://trafilatura.readthedocs.io/) 2.4.0 recovered both static facts and excluded the footer in each run. Both static readers missed the JavaScript-only fact. [Lightpanda](https://github.com/lightpanda-io/browser) rendered the isolated dynamic page and Trafilatura recovered its fact. Startup-inclusive times were 902 ms, 4,022 ms and 740 ms respectively. The last run covered one page. These are separate optional experiments with no automatic routing, installation or production crawling.

From the repository root, use the Python environment above, Rust, Node and Docker. The script pins the Lightpanda digest and uses a local Node 24 fixture container with no external network.

```sh
cargo build --locked --manifest-path scripts/spider-trial/Cargo.toml --target-dir data/2268-target
npm install --prefix data/2268-js --ignore-scripts --no-audit --no-fund --save-exact @crawlee/cheerio@4.0.2
python scripts/bench-crawlers.py
```
