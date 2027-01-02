# Research tools on the 12.0 feature branch

See [search, evidence and extraction options](search-provider-review.md) for the Google, hosted and open-source comparison.

See [the separate Windows launcher and authenticated search results](local-benchmarks.md) for the December 30 follow-up.

These are local development results. No release, hosted rollout or infrastructure change is required. Read [Private research controls](research-controls.md) before enabling private memory or migrating.

## Reading and recommendations

For a pinned arXiv source use `library_read` with source `arxiv` and id `tex:1706.03762v7`. A versioned abstract or PDF URL may follow the prefix. For a direct section read, prepend tex: to the returned passage ID and call library_read again with source arxiv. Stale section hashes are rejected. Check the reported missing includes. The summary is an extract with a section ID. Preserve the equation text when quoting. The reader expands simple TeX includes in memory, visits each file once and never executes macros. It supports plain, gzip and common tar submissions up to 8 MiB unpacked and 200,000 rendered characters. For unavailable or unsupported archives remove the prefix for the usual HTML or abstract route. Versioned extracts stay in a bounded eight-entry process cache. A live read of that paper yielded 24 passages and 47,254 characters with no missing include.

For retained material, first confirm source permissions, use library_ingest on the pinned ID, and search the indexed corpus. Cite the chunk ID, its revision, and the versioned paper. Run library_research with save enabled to retain admitted evidence. Inspect the saved source links before relying on them. A section link by itself does not save a finding or force the researcher to select that paper. Keep project interpretation in a separately marked user correction or note.

Use `library_recommend` with mode `seed` and a source:id or mode `tag` and a saved research tag. No mode retains Semantic Scholar. Local mode examines at most 2,000 indexed chunks and 1,000 recent saved runs. It uses title, authors and first passage as a proxy for an abstract. Missing seeds or no overlap return an empty list. One matching work gives binary TF-IDF similarity. Multiple positives use a linear centroid score with the current candidate left out of the negative sum. Scores and influential terms are in description. Tag membership is rebuilt on demand. Forgetting an investigation removes its tag membership. Independently indexed papers remain candidates.

## Retrieval and citation trials

Run `node scripts/bench-passages.ts` with local model weights. Six synthetic held-out questions from eval/research-v1.json used 20 passages. Each timing is a single warm run across all six questions. Keyword uses the study identifier. Semantic and baseline use the question.

| Method | Required hits | Direct reads checked | Elapsed ms |
| --- | --- | --- | --- |
| Existing corpus retrieval | 14/14 | 0 | 114 |
| Keyword | 14/14 | 20/20 | 62 |
| Semantic | 14/14 | 27/27 | 249 |
| Seed recommendation, top three | 8/8 other works | 0 | 10 |

Six corroborated findings remained confirmed with and without an injected D-tier objection. This is a verdict check. The separate scripted bench-research replay retrieved all required documents for four clean and two conflicting tasks. Faithfulness was unscored. No improvement over an already perfect retrieval baseline can be inferred. The bench-resume Birch replay took 14 fixture calls fresh, nine on resumption and zero on complete reuse. Saving disabled made 14 calls. No paid providers were used.

Use `expand_graph` in library_search to request references and citing works from the first two scholarly seeds. Links retain their parent and direction. Missing graph results leave the original search intact. Use `export_format` set to `csl-json` for search or `format` set to `csl-json` for library_citations. The bibliography wraps source-derived CSL records with grade and retraction metadata. Pass a cited sentence in `passage` for an optional lexical stance label. Negation, quotation and multiple cited works can confound this heuristic. It has no role in answer ranking.

Unauthenticated discovery using the existing client pool failed against [OpenAlex](https://help.openalex.org/access/connector/), [CourtListener](https://mcp.courtlistener.com/) and [GovInfo](https://github.com/usgpo/api/blob/main/docs/mcp.md) in 354, 472 and 789 ms respectively. OpenAlex REST rate-limited the request. The other REST clients require keys. OpenAlex requires sign-in and GovInfo expects an API key. Keep REST until authenticated runs measure recall, cost and latency on identical questions. No resolve_references quality claim is supported.

The revised CSL fixture passes the official draft-07 input schema. A fresh local Zotero translation server imported and exported 20/20 articles, cases, reports, books and journal articles. All supported fields matched, including literal authors, language, reporter references, court, DOI, URLs and original source identifiers in notes. Zotero regenerated 20 IDs, stringified 20 years and omitted four empty author arrays. It cannot store archive fields on cases, so those use source:id in note only. Run node scripts/verify-zotero.ts <loopback-port> --record with image zotero/translation-server@sha256:a80abfaaab0d84c8cc4b0ef79e4fde94b391420ee3a1e69d680fc89a18bff115. See eval/fixtures/zotero-input.json and zotero-results.json.

### 11.0.0 comparison and memory replay

On six fixed scripted tasks at 11.0.0 revision 8433a70 and the local feature branch, required sources recovered rose from 12/14 to 14/14. Both conflicting questions improved from two of three required works to all three. The four clean questions retained full coverage. Retrieval requests fell from 20 to 18, chat calls from 66 to 62 and estimated tokens from 17,749 to 17,237. Summed single-run latency rose from 168 to 291 ms. The synthetic loopback responses do not establish generated answer quality. Birch used 14 calls fresh, 9 resumed and 0 on complete reuse. A five-process replay preserved seven cited works, a contested location, an unresolved question and a preliminary claim across restart, correction, withdrawal and repeat inspection. See scripts/verify-research-history.ts, scripts/bench-resume.ts and scripts/bench-research.ts.

## Public adapters

The new adapters are hidden from routing. They accept explicit source selection. None grants permission to ingest the underlying material. Review provider access and reuse terms before enabling any broad collection.

- [USPTO Open Data Portal](https://data.uspto.gov/) uses USPTO_API_KEY. [EPO OPS](https://developers.epo.org/apis/ops-v32) uses a current EPO_OPS_TOKEN. They expose metadata only and require separate accounts. The adapters use fixture-tested application and publication identifiers. Neither is live-certified.
- [OECD](https://sdmx.oecd.org/public/) and [IMF](https://data.imf.org/en/Resource-Pages/IMF-API) expose versioned dataset metadata. Public search and read passed for education and export. Confirm unit, revision and frequency externally before using observations.
- The Library of Congress path reads up to three recognized plain-text files with an explicit rights statement. [Europeana](https://europeana.atlassian.net/wiki/spaces/EF/pages/1627914244) reads up to three IIIF annotation pages marked public domain or CC0. Otherwise return metadata. HathiTrust accepts isbn, oclc or lccn prefixes and returns metadata and the volume reader link only. The ISBN 9780679783268 lookup returned a record.

This earlier smoke run predates the paired replay below. Unavailable results were not scored as empty text. No cultural full-text success was verified on live data. Synthetic restricted manifests caused zero text downloads.

| Source | Query | Result |
| --- | --- | --- |
| Library of Congress | Benjamin Franklin | Timeout |
| Gallica | Les Misérables | HTTP 403 |
| DPLA | Lincoln | Needs key |
| Europeana | Faust | Needs key |
| Trove | Sydney Gazette | Needs key |
| Gutenberg | Pride and Prejudice | Search timeout |
| CourtListener | Brown v. Board | Needs key |
| GovInfo | Civil Rights Act of 1964 | Needs key |
| EUR-Lex | privacy | Metadata |
| HathiTrust | isbn:9780679783268 | Metadata |

## Native web source

Build from native with `cargo build --release` and copy the platform library from target/release to native/alexandria_web.node. For WASM install the wasm32-unknown-unknown target, build with `cargo build --release --target wasm32-unknown-unknown` and copy alexandria_web.wasm into native. Run `npm run doctor:web` at the repository root. Binaries are local build outputs. No native dependency is required for normal startup.

Set ALEXANDRIA_OPEN_WEB=1 on private stdio. The default requires SEARXNG_URL. To use the [public Exa provider](https://docs.exa.ai/reference/exa-mcp) instead, explicitly set ALEXANDRIA_WEB_SEARCH=exa. This sends web queries to an external service. There is no automatic switch between providers. Use source openweb or pass open_web to library_answer with the configured synthesis role. Rust ranks results and deduplicates canonical URLs. The server prefetches up to two distinct pages from at most four ranked candidates through the guarded reader and compares hashes of normalized extracted text. HTML tries native, WASM, then Defuddle on the extraction worker. The in-memory cache holds up to 20 reads for 60 seconds. No recursive crawling or persistent ingestion. Confirm rights before quoting.

Selected existing-server native integration. On three public-domain book targets (Gutenberg IDs 1342, 11, 84), disposable SearXNG and keyless Exa each located all three in the top five, yielding six attributed landing-page reads via the native extraction path. Each arm returned 15 distinct canonical URLs over three five-result lists, with no within-list duplicates. Median search times were 672 ms and 282 ms. Immediate repeated reads were stable at 0 ms rounded. The 60-second shared cache also served two cross-engine hits. All three direct Gutenberg searches timed out at 15 seconds. Treat the difference as availability on this run. Freshness beyond the cache interval is untested. No paid calls. See scripts/bench-openweb.ts and eval/fixtures/web-trial.json.

A separate public Exa adapter check read 2,572 characters of catalog text and 200,000 characters from the book. A scripted loopback synthesis cited the correct public URL after a warm retry. The first attempt returned no full text. No claim of live model quality. Firecrawl public MCP discovery required an OAuth token. No authenticated comparison, production deployment, arbitrary proxy or durable crawl. The disposable search container was removed. Native Rust test, Node and Bun diagnostics, and 25 focused tests passed.

Reproduce with loopback SearXNG JSON search enabled, image searxng/searxng@sha256:98cd9865379b7e9140baffe5f2f6682a707ace5360c1f8dc4b47ae94f3790fa8, and DuckDuckGo, Wikipedia, Brave and Bing enabled. Run node scripts/bench-openweb.ts in the opted-in environment. The script sends public queries to both providers, uses title-only queries on the registered book source and adds author and target number to web queries. These measure targeted lookup, not open-ended discovery.

## Held-out recommendations

scripts/bench-recommend.ts freezes 144 public arXiv IDs across six categories. The first six works per category supply positives. Rank the remaining 108 interleaved candidates without category features. Count matching-category results at ten per question. The existing reranker with backend off found 10/60 (0.012 ms mean on six-seed tasks). TF-IDF found 22/60 with one seed (5.62 ms) and 41/60 with six (4.28 ms). The tag classifier found 40/60 with six (4.51 ms). No model calls. The tag model gained one hit each on superconductivity and economics and lost three across IR and algebraic geometry. No general superiority claim. Use library_recommend mode seed or tag for indexed papers. First-passage text approximates an abstract locally. Keep Semantic Scholar discovery for cold starts or papers outside the library.

Reproduce with the first 24 results from https://export.arxiv.org/api/query?search_query=cat:cs.IR&start=0&max_results=24&sortBy=submittedDate&sortOrder=ascending for each label in the script. Save each feed as data/<category>.xml and run node scripts/bench-recommend.ts. The ID check rejects corpus drift. Category is a proxy for relevance. These six paired questions are descriptive.

## Public-only replay

eval/public-reads.json and scripts/bench-public-reads.ts replayed ten identical public top-one queries on 11.0.0 and the working branch. Matching readable metadata rose from 1/10 to 2/10 (EUR-Lex plus HathiTrust). Full text 0/10 on both. LOC timed out then returned 503, Gallica 403, Gutenberg timeout, five providers lacked credentials. HathiTrust provided a rights-coded catalog result and reader link only. LOC and Europeana permit/restrict fixtures passed. No authorized HathiTrust text API was verified. See eval/fixtures/public-reads.json.

Public-only retest with the existing MCP pool. Discovery failed for OpenAlex in 247 ms, CourtListener in 360 ms and GovInfo in 637 ms. OpenAlex REST found Attention Is All You Need and returned 1,136 characters in 733 ms. CourtListener and GovInfo REST stopped at missing credentials. Keep REST on all three. Missing authenticated discovery prevents tool comparison, resolve_references, relative cost, delegated-route and fallback verification. No call was made with a private account.

The checked-in weekly probe now has explicit queries. December 30 public run via scripts/probe.ts --source=<name> returned OECD OK 194 ms, IMF OK 843 ms, USPTO and EPO KEY_MISSING before network access. All four search/read fixture contracts passed. Generated inventory is current. All four prohibit ingestion. The initial probe covered dataset definitions only. See the follow-up below for exact observations and credential handling.

### Access and retention

| Source | Local access and usage limits | Scope |
| --- | --- | --- |
| [USPTO ODP](https://www.uspto.gov/subscription-center/2026/register-access-usptos-open-data-portal) | Register for USPTO_API_KEY. Observe [website terms](https://www.uspto.gov/terms-use-uspto-websites) and account limits. Numeric allowance unverified. | Individual application metadata and search, no bulk download |
| [EPO OPS](https://www.epo.org/en/service-support/ordering/terms-and-conditions/ops-terms-and-conditions) | Supply a current EPO_OPS_TOKEN bearer token. Renew outside the adapter. Observe [fair use](https://www.epo.org/en/service-support/ordering/fair-use) and the 4 GB weekly free threshold. | Publication metadata. Preserve family IDs when supplied. |
| [OECD](https://www.oecd.org/en/data/insights/data-explainers/2024/11/Api-best-practices-and-recommendations.html) | Public. Respect 60 downloads per hour, attribution and dataset-specific terms. | Versioned catalog and exact annual CPI series |
| [IMF](https://www.imf.org/en/about/copyright-and-terms) | Public. Credit the source and vintage. Check commercial reuse restrictions and exceptions for third-party material. Numeric quota unverified. | Versioned catalog and exact annual WEO series |

All four return metadata only and forbid ingestion. No durable corpus index or bulk redistribution. Normal search caching and a ten-minute read cache window for daily sources can apply. Expiry determines reuse, not physical erasure. The public observation examples below are retained as reproducibility fixtures.

The local patent credential broker accepts only a source and a search or read operation with its parameters. It selects the fixed endpoint, resolves the launcher grant through shared REST auth at dispatch and refuses redirects. The adapters never receive the grant. Tests use stand-ins for header placement, rotation, absent grants, redirects and reflected credentials. This local scope does not implement the separate multi-client credential service in THE-1153. Authenticated patent and family lookups still need live verification.

### Public observation checks on December 30, 2026

Use library_read with the indicated source and ID. The metadata note records the exact flow, dimensions, period, value, unit, frequency and available scale, status and revision. A missing revision stays null. The check time is separate.

* oecd `obs:OECD.SDD.TPS/DSD_PRICES@DF_PRICES_ALL/1.0/USA.A.N.CPI.PA._T.N.GY/2022` returned 8.0028 PA, frequency A. No revision supplied.
* imf `obs:IMF.RES/WEO/9.0.0/USA.NGDP_RPCH.A/2022` returned 2.429602 PT, frequency A, scale 0, source update 9/30/2026.

See [captured observations](../eval/fixtures/sdmx-observations.json). These are checks of two exact series. No wildcard or cross-dataset interpretation. Validate the period even if the server returns additional years.

## Matched web lookup on December 30, 2026

With the same loopback SearXNG setup, run `node scripts/bench-web-coverage.ts` then `node scripts/bench-web-quoted.ts`. The first sends public titles to both web providers and the matching catalog. The second reruns the six paper titles with quotes. Both overwrite result fixtures. The target is a known identifier in the first five results. Times exclude reading.

| Route | Matched targets | Median search | Availability |
| --- | ---: | ---: | --- |
| SearXNG with native ranking | 5/6 books and 6/6 papers | 700.5 ms | All 12 searches returned |
| Direct Gutenberg | Unknown | — | All six unavailable |
| Direct arXiv, unquoted | 0/6 | — | Six responses |
| Direct arXiv, quoted | 6/6 | 201.5 ms | Each ranked first |
| Public Exa | First book found | — | Rate-limited on query two, ten skipped |

SearXNG returned 60 URLs with no duplicate within a ranked list. All 11 matching pages were readable with attribution and stable on immediate repeat. Landing pages count here. This does not establish book full-text access, production freshness or a typical availability advantage. Keep quoted arXiv for known titles. The web added five book targets during the catalog outage. Exa and Firecrawl lack a complete paired comparison.

The bounded prefetch replaces failed or duplicate candidates within its attempt budget. Unit tests cover expiry, concurrent reads and failure recovery. There is no recursive crawl. See [coverage](../eval/fixtures/web-coverage.json) and [quoted lookups](../eval/fixtures/web-quoted.json).

### HathiTrust volume controls

The [catalogue](https://catalog.hathitrust.org/api/volumes/full/lccn/12016406.json) returned *When mother lets us travel in Italy* (nyp.33433082322490) and the [HTID control](https://catalog.hathitrust.org/api/volumes/full/htid/nyp.33433082524681.json) returned *Three little kittens* (nyp.33433082524681). Both reported pd and US Full view. The [ISBN control](https://catalog.hathitrust.org/api/volumes/full/isbn/9780679783268.json) returned *Pride and prejudice* (uc1.31822029802618), ic and search only. An unauthenticated [page OCR request](https://babel.hathitrust.org/cgi/htd/pageocr/nyp.33433082524681/5) for the kittens book returned HTTP 403 and HTML. No text was retained. Reader availability alone does not grant automated access. These three controls are separate from the ten-query benchmark.

The adapter joins titles by fromRecord, preserves the individual US rights label and links to the exact reader volume. Missing joins fall back to the volume identifier. All three access classes remain metadata-only with ingestion disabled. A permitted Data API grant or an explicitly licensed text source and a successful page check are still required.
