# Local research launcher and authenticated benchmarks

December 30, 2026 · Windows feature checkout · [Recorded observations](../eval/fixtures/authenticated-2026-12-30.json)

## Run the separate MCP server

Run `npm run build` in the feature checkout after source changes. Give a local stdio client this command and arguments under the Windows account that saved the keys.

```powershell
pwsh.exe -NoProfile -NonInteractive -File "E:\wt\ref-alexandria-mcp\scripts\start-research.ps1"
```

The [launcher](../scripts/start-research.ps1) waits for MCP messages on stdin. It loads `openalex.dpapi` and `exa.dpapi` from `%LOCALAPPDATA%\Alexandria\credentials` for the child process, skips dotenv, excludes the Trove key and keeps server state in memory. State ends with the process. Claude Desktop needs no edits. Exa searches send the query to an outside provider and can consume credits. Use public queries only.

The live MCP client found 11 tools and received three results for each of these `library_search` calls. Both sets contained the target title.

```json
{"source":"openalex","query":"Attention Is All You Need","limit":3,"response_format":"detailed"}
{"source":"openweb","query":"Pride and Prejudice original book Project Gutenberg","limit":3,"response_format":"detailed"}
```

## Provider upgrades verified through the launcher

The launcher also loads `firecrawl.dpapi` from the same directory when present. Existing Exa and OpenAlex setups continue to start without it. A separate stdio client can supply `FIRECRAWL_API_KEY` directly in its child environment. The explicit `firecrawl-research` source is hidden from automatic routing. Only send public titles and questions. The tool returns discovery records or unverified excerpts. Shared result caches and ingestion are disabled for this source.

Send the first example to `library_search` and the others to `library_read`.

```json
[
  {"source":"firecrawl-research","query":"\"Attention Is All You Need\"","limit":5},
  {"source":"firecrawl-research","id":"arxiv:1706.03762"},
  {"source":"firecrawl-research","id":"arxiv:1706.03762","question":"What is scaled dot-product attention?"}
]
```

The live [launcher observations](../eval/fixtures/provider-upgrades-2026-12-30.json) cover six papers with plain and quoted titles. Firecrawl Research matched 3/6 and 5/6 by arXiv ID in the top five respectively. Direct IDs matched all six paper records, including the missing Vision Transformer paper. Six questions each returned three passages. A passage without verified source offsets does not qualify as a saved citation. The [index](https://docs.firecrawl.dev/features/research) has [request limits](https://docs.firecrawl.dev/rate-limits) even for free calls.

Two additional `openweb` queries with explicit catalog prefixes returned Gutenberg #35 first and arXiv 1810.04805 second. Browser Run is a separate optional fetch tier. Its response handling was tested with fixtures. A live Cloudflare account and token were unavailable here.

## What the Exa guidance changed

The dashboard prompt points to the [build-with-exa skill](https://github.com/exa-labs/agent-skills/blob/main/skills/build-with-exa/SKILL.md). We tested its advice to state a source preference in natural language. No skill installation or domain restriction was needed.

For six books and six papers from [web coverage](../eval/fixtures/web-coverage.json), we kept the title query identical, alternated which arm ran first and changed the Exa objective. Each search requested five results. We ranked and deduplicated the candidates, then checked the catalog host and work ID. The search input never included the target ID. Rank zero means no match in the returned set.

| Search objective | First result | Top five | Median search time | Reported cost |
| --- | ---: | ---: | ---: | ---: |
| General primary sources | 0/12 | 5/12 | 572.5 ms | $0.084 |
| Name the catalog | 7/12 | 12/12 | 393 ms | $0.084 |

The catalog arm found all six Gutenberg titles and all six arXiv papers. The general arm found five papers. Exa reported $0.007 per search across these 24 calls. The $0.168 excludes setup, retries outside this run and launcher checks. These are exact-title lookups in a small known set. They do not establish broad web recall.

The benchmark used this objective for books and substituted “arXiv paper abstract page” for papers.

> Find the exact original Project Gutenberg book catalog entry for this title. Prefer its canonical landing page over commentary, mirrors or other editions.

The launcher now selects the catalog objective on explicit requests such as `Project Gutenberg: The Time Machine` or `arXiv: BERT`. It retains the general objective for ambiguous requests and passes the original query through. The comparison above varied only the objective.

## Page reads

We tested fixed canonical URLs independently of search. Alexandria returned attributed text for 12/12 pages with identical text on immediate repeat. The normalized title appeared in the title or extracted text for 10/12. Firecrawl returned HTTP 200 and matched all 12 titles for 12 credits. We requested Markdown from the main content with the basic proxy, zero maximum cache age and cache storage disabled. Local reads had a 22 ms median and hosted connector calls a 4,898.5 ms median. Caches and connector overhead differ. No conclusion about freshness or equivalent end-to-end speed follows.

## Official services

| Provider | REST | Official MCP | Decision for this sample |
| --- | --- | --- | --- |
| OpenAlex | 6/6 title matches at rank one, 321.5 ms median | Discovery returned HTTP 401. [Connector sign-in](https://help.openalex.org/access/connector/) is separate from the REST key. | Keep REST. Reference resolution remains untested. |
| CourtListener | 2/3 exact citations in the top five, 240 ms median | 1/2 completed searches matched, 318.5 ms median. The third returned HTTP 429. | Keep REST. Both completed pairs agreed. |
| GovInfo | Two HTTP 500 responses. The one successful search missed the title phrase. | Discovery worked, then all three tool calls failed. | Keep REST provisionally. No reliable comparison yet. |

Medians exclude discovery and failed calls. We matched CourtListener by U.S. Reports citation, GovInfo by title phrase and OpenAlex by normalized title. Miranda ranked third on both services. Roe ranked fourth on REST. Neither service found the intended Brown citation in five results. The official providers supplied no comparable per-call costs. Errors remain separate from misses.

## Collection reads

Four of ten top results returned matching metadata only (HathiTrust, DPLA, Europeana and EUR-Lex). CourtListener returned 16,144 characters for a different Brown case. The loose title check passed, so this cannot count as verified text for the intended 1954 opinion. Library of Congress and Gutenberg timed out, Gallica returned 403, GovInfo returned 500 and Trove was disabled. The direct Gutenberg page test above bypassed catalog search. No collection rights were expanded.

In five extra controls, IMF and OECD returned metadata, OpenAlex returned 1,136 characters and the USPTO and EPO checks lacked credentials.

## Repeat the trials

Use Node 24 from the repository root with credentials supplied by a local broker to the benchmark process. The launcher only loads keys for its own server. The benchmarks send public fixture queries to live services and can use quota.

- `npm run bench:exa` uses `EXA_API_KEY`. Set `TRANSPORT=stdio` and `ALEXANDRIA_OPEN_WEB=1` in the benchmark process to allow public reads. For the same ranking setup, follow [Native web source](research-trials.md#native-web-source). Use `npm run bench:exa -- --reads-only` to repeat only the direct reads. Firecrawl requires a separate authorized connector.
- `npm run bench:official` uses `OPENALEX_API_KEY`, `COURTLISTENER_API_KEY` and `GOVINFO_API_KEY`. It probes discovery on all three and compares available search tools. It does not implement the OpenAlex OAuth flow.
- `node scripts/bench-public-reads.ts --catalog` uses those REST credentials plus `DPLA_API_KEY` and `EUROPEANA_API_KEY`. Keep Trove disabled pending approval.
