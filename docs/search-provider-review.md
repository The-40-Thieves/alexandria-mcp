# Search, evidence and extraction options for Alexandria 12.0

30 December 2026 · Review of the standalone Node server, native Rust reader and private stdio launcher

## What to test first

| Retrieval problem | First choice | Why this is the next useful comparison |
| --- | --- | --- |
| Identify a known paper | Existing quoted arXiv search, then a stable identifier | Titles can be ambiguous. This checkout already has inexpensive exact lookups. |
| Get evidence for a specific question | Firecrawl Research by ID, then a permitted original or local copy | The new adapter retrieved 18 passages on six papers. Scores and snippets alone cannot establish exact source positions. |
| Trace evidence to a page | GROBID and Google LangExtract | One gives scholarly structure and coordinates. The other proposes text spans. Independently validate both against the stored version. |
| Find public pages that current search misses | Parallel Fast and Brave LLM Context | One tests cheap targeted queries with source controls. The other tests a separate search index and compact chunks. Measure incremental matches over Exa and SearXNG. |
| Reproduce an older claim | Linkup Rewind against Exa Snapshot | Both offer dated retrieval. Test the same cutoff, missing pages and later corrections. |
| Recover difficult pages | Existing direct reader and Crawl4AI, followed by an explicit opt-in render trial | Separate discovery from extraction. A page can be found by every engine yet remain unreadable or point to the wrong edition. |

These are recommendations from documentation and code review. Only the Firecrawl and Exa calls in the [new fixture](../eval/fixtures/provider-upgrades-2026-12-30.json) were measured live during this upgrade. No external service received private research. No Google account, third-party trial, recurring monitor or hosted index was created.

### Evidence from this checkout

- In the [previous catalog trial](research-trials.md), quoted arXiv found 6/6 papers at rank one and SearXNG found 11/12 catalog targets. Earlier [authenticated results](local-benchmarks.md) put Exa’s named-catalog objective at 12/12 top-five targets compared with 5/12 for general wording. Different runs and sample sizes preclude a provider leaderboard.
- In the new live stdio check, Firecrawl matched 3/6 plain and 5/6 quoted titles by arXiv ID. All six known IDs matched titles and source URLs. Three excerpts came back for each question. Direct ID inspection starts with a known answer, so it measures resolution rather than discovery. The Vision Transformer paper was absent from both title searches.
- For held-out Exa queries, Gutenberg #35 ranked first and arXiv 1810.04805 ranked second. No claims about improved general web recall follow from two hits.
- Browser Run’s new path, destination, title, origin error handling and metering passed local tests. The checkout lacked a live Cloudflare account ID and token. Browser Run remains a fallback in `fetchAsText`. Exa’s `fetchOpenWeb` still uses guarded direct extraction.

## Google options

**Google’s strongest fit here is source alignment.** Run [LangExtract](https://github.com/google/langextract) on text already permitted for local processing. It supports local models via Ollama. Its [resolver](https://github.com/google/langextract/blob/main/langextract/resolver.py) can align extracted material to character intervals. Treat approximate matches as proposals. Recheck the exact substring, offsets, version and quote hash. Explicitly convert Python code-point offsets to JavaScript UTF-16 indices and include non-ASCII, repeated phrases and OCR errors in tests.

| Google capability | Useful comparison | Limit for this project |
| --- | --- | --- |
| [Gemini Google Search](https://aistudio.google.com/docs/google-search) | Compare answer-level coverage and inline URL annotations on difficult public questions | Model-selected searches and synthesized text differ from ranked raw records. Preserve required source attribution and [search suggestions](https://cloud.google.com/vertex-ai/generative-ai/docs/grounding/grounding-with-google-search) in supported clients. |
| [URL Context](https://aistudio.google.com/docs/url-context) | Compare a small, explicit set of public URLs and PDFs | Retrieval checks an index before live fetch. Keep Alexandria’s separately timestamped copy for evidence. |
| [File Search](https://aistudio.google.com/docs/file-search) | Hosted search and file citations on an explicitly approved public corpus | Uploading documents creates a second storage lifecycle. Keep SQLite and optional Neon as the authoritative stores. |
| [Gemini Deep Research](https://aistudio.google.com/docs/deep-research) | Compare complete research reports for completeness and unsupported claims | Preview, background Interactions API. Measure actual costs and timeouts separately from search. |
| [Web Grounding for Enterprise](https://docs.cloud.google.com/gemini/platform/models/tools/grounding/web-grounding-enterprise) | Evaluate if managed controls are a requirement | Uses a subset of Google Search. Confirm coverage and conditions in the intended environment. |
| [Gemini grounding with Exa](https://docs.cloud.google.com/gemini/platform/models/tools/grounding/grounding-with-exa) | Optional model-side comparison if Gemini is selected later | Requires passing an Exa key to Gemini. It would duplicate the current direct route and add another processor. No key was transferred. |

Avoid starting on the [Custom Search JSON API](https://developers.google.com/custom-search/v1/overview). It is closed to new customers, with migration by January 1, 2027 for existing customers. [Scholar help](https://scholar.google.com/intl/en-US/scholar/help.html) says bulk access is unavailable. Continue to rely on explicit scholarly APIs and licensed sources.

## Hosted alternatives

The following are public list prices or feature descriptions at review time. Prices exclude model costs, retrieval extras and negotiated terms. Check storage and citation terms for the selected plan before retaining content.

| Provider | What it adds | Decision |
| --- | --- | --- |
| [Parallel](https://docs.parallel.ai/search/modes) | Turbo and Fast list $1 per 1,000 requests. Basic and Advanced list $5. [Source policies](https://docs.parallel.ai/resources/source-policy) support paths, domains and date constraints. | First search challenger. Score exact identifiers, valid dates and useful passages. |
| [Brave](https://api-dashboard.search.brave.com/documentation/services/llm-context) | Ranked chunks and source metadata. [Search pricing](https://api-dashboard.search.brave.com/documentation/pricing) lists $5 per 1,000 requests. | Best independent discovery comparison here. Measure unique primary sources missed by Exa. |
| [Linkup Rewind](https://docs.linkup.so/pages/documentation/endpoints/rewind/search) | Search and [fetch](https://docs.linkup.so/pages/documentation/endpoints/rewind/fetch) by UTC day. [Pricing](https://docs.linkup.so/pages/documentation/platform/pricing) lists $1 per 1,000 successful requests for each operation. | Compare matching UTC boundaries. A revision on a later day is not a valid replacement. |
| [Perplexity Search](https://docs.perplexity.ai/docs/search/overview) | Ranked JSON with extracted snippets. [Pricing](https://docs.perplexity.ai/docs/getting-started/pricing) lists $5 per 1,000 search requests. | Useful control for search without synthesis. |
| [You.com](https://you.com/docs/guides/search) | Web and news results, snippets and optional page text | Compare on recent news where publication time matters. |
| [Tavily](https://docs.tavily.com/documentation/api-reference/endpoint/extract) | Existing search adapter. Basic and advanced extraction have different coverage and credit costs. | Measure extraction on failed pages before introducing a second Tavily route. |
| [Jina Reader](https://jina.ai/reader/) | Search and direct URL conversion with token-based usage | Already represented in the project. Compare snippets against full reads and account for returned text volume. |
| [Browserbase](https://docs.browserbase.com/welcome/what-is-browserbase) | Managed search, fetch and browser sessions | Reserve for public dynamic sites where static extraction fails. Require evidence that an extra browser actually recovers the requested work. |
| [Semantic Scholar](https://api.semanticscholar.org/api-docs/) | Paper metadata, references, citations and recommendations | Existing academic source. Use as the control when comparing Firecrawl graph expansion. |

## Open-source shortlist

Projects below were ranked by fit with the existing server. Licenses describe the upstream repositories. Model weights, external services, datasets and redistribution obligations require separate checks.

| Tool | Best use | Integration trade-off |
| --- | --- | --- |
| [GROBID](https://github.com/grobidOrg/grobid) · Apache-2.0 | Scholarly PDF structure, bibliographies, citation contexts and page coordinates | Highest priority for locating evidence. Benchmark as an isolated service on difficult PDFs. Retain unpdf for ordinary pages. |
| [LangExtract](https://github.com/google/langextract) · Apache-2.0 | Structured extraction with source alignment | Highest priority for auditing saved claims. Test local inference and compare exact span recovery with current checks. |
| [Spider](https://github.com/spider-rs/spider) · MIT | HTTP-first crawling with optional browser rendering | Best fit for the existing Rust module. Start with an isolated bounded crawl. Preserve the server’s URL, DNS, redirect, byte and deadline rules. |
| [Crawlee](https://github.com/apify/crawlee) · Apache-2.0 | Node-native request queues, HTTP and Playwright crawling | Useful if resumable crawling is the bottleneck. Test separately from Spider rather than adding both browser stacks. |
| [Crawl4AI](https://github.com/unclecode/crawl4ai) | Existing self-hosted Markdown fallback | Compare structured page recovery and content duplication. Verify the pinned release’s license and attribution guidance before packaging. |
| [Trafilatura](https://github.com/adbar/trafilatura) · Apache-2.0 | Metadata and boilerplate extraction on articles | Low-cost Python benchmark against the current Rust and Defuddle paths. Test navigation removal and missing paragraphs. |
| [Docling](https://github.com/docling-project/docling) · MIT | Complex PDFs, tables, OCR and [page provenance](https://docling-project.github.io/docling/reference/docling_document/) | The project’s [CPU comparison](extraction-trial.md) found high latency on two papers. Use selectively on layout failures. |
| [SearXNG](https://github.com/searxng/searxng) · AGPL-3.0 | Existing self-hosted metasearch control | Keep the service boundary. Report each engine’s availability separately. |
| [Lightpanda](https://github.com/lightpanda-io/browser) · [AGPL-3.0-only by default](https://github.com/lightpanda-io/browser/blob/main/LICENSING.md) | Lightweight JavaScript rendering experiment | Compare content fidelity to full Chromium on a fixed public set before relying on it. |
| [Hugging Face Text Embeddings Inference](https://github.com/huggingface/text-embeddings-inference) | Local cross-encoder reranking | Compare with the current fused order using identical candidates. Include memory and cold-start time. |

[Common Crawl’s URL index](https://www.commoncrawl.org/url-index) is a separate public data resource. Use it to locate historical captures and record capture times. Test coverage on known URLs. A missing capture is an unknown outcome, and archive availability alone does not determine reuse rights.

## Decision tests

1. **Discovery.** Freeze an unseen set of 60 public queries across scholarly works, primary legal records, software releases, books, recent news and ambiguous titles. Use author-reviewed work IDs or versioned source URLs. Keep test queries out of prompt tuning. Run the same result limit and alternate provider order. Record rank one, recall at five, duplicate clusters, genuinely new correct sources and per-source failures.
2. **Read quality.** Feed identical fixed URLs to the readers. Include server-rendered pages, JavaScript apps, redirects, 404s, tables and scans. Score the final destination, evidence completeness, quality of recovered text and unsupported citations. Report recovery on local failures separately from overall performance.
3. **Evidence.** On the same permitted snapshots, compare supported, unsupported and contradictory claims. Verify literal spans and page anchors. Treat a high similarity score as a reason to inspect. A saved claim requires an independent evidence check.
4. **Time.** Include a date before publication, an initial edition, a correction and an unavailable revision. Exclude records after the cutoff. Report stale hits, missing history and incorrect substitutions separately. No silent fallback from historical to live search.
5. **Cost.** Count billable operations, including searches with no valid answer, redirects that require another call, pages, browser time and model tokens. Report median and p95 latency, costs per verified new source and access errors. Start with existing access. Introduce a new provider only if it adds correct evidence or measurably reduces cost at equivalent quality.

The comparison set is a proposed experiment. No third-party provider was declared a measured winner on the basis of its own documentation.
