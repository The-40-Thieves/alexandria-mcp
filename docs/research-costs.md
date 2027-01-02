# Research costs and limits

The MCP server accounts for upstream requests on the server that dispatches them. Limits are optional. Leaving the USD settings unset preserves normal provider access, including services with unknown charges. To allow public free calls and reject paid or unpriced services, set both limits to zero. No subscription balance or live billing account is consulted.

## Configuration

Example for one launcher on a deployment with a shared SQLite ledger. All clients in that deployment need the same ledger path and deployment settings. Replace the path with a persistent local file writable by the service.

```dotenv
ALEXANDRIA_RESEARCH_CLIENT=desk-a
ALEXANDRIA_RESEARCH_LEDGER=/var/lib/alexandria/usage.sqlite
ALEXANDRIA_RESEARCH_CLIENT_DAILY_USD=0.25
ALEXANDRIA_RESEARCH_DEPLOYMENT_DAILY_USD=1.00
ALEXANDRIA_RESEARCH_CLIENT_DAILY=200
ALEXANDRIA_RESEARCH_DEPLOYMENT_DAILY=500
```

The dollar amounts above are examples, not defaults. Use decimal strings with up to nine fractional digits. Each configured counter resets by UTC date. The default scope is local and the default file is research-usage.sqlite under ALEXANDRIA_LOCAL_DIR. Use a filesystem that supports SQLite locking. All callers of the same launcher share its client allowance. The client ID comes from operator configuration. A tool argument or forwarded header cannot select a different budget. A new ID for each invocation would defeat the client allowance.

Request caps cover attempted upstream operations, including retries. The per-run `max_calls` and `max_minutes` on `library_research` are additional limits. Configure the same server settings for initial runs, resume and refresh. `max_calls: 0` permits local checkpoint reuse. A refresh invalidates the prior confirmations even if there is no budget to replace them.

The operator can supply a maximum fixed charge per request for an otherwise unpriced service. For example, `ALEXANDRIA_RESEARCH_HOST_USD={"models.example.org":"0.002"}` charges every matching model request 0.002 USD. Use exact lower-case hostnames with no port. This setting trusts the operator's maximum across all endpoints on that host. Setting a value of "0" declares that service free. Do not assume that a local gateway is free if it forwards requests elsewhere.

## Price snapshot 2026-12-30.2

See [the versioned table](../src/utils/researchPrices.ts). The meter tracks gross list-price estimates. It does not subtract shared plan credits or forecast monthly invoices.

| Service | Reservation and settlement | Published reference |
| --- | --- | --- |
| Firecrawl Research paper search and reads | Zero monetary reserve on the free paper endpoints. Calls count toward provider limits and local request budgets. | [Index quotas](https://docs.firecrawl.dev/rate-limits) |
| OpenAlex | Single record free, list/filter USD 0.0001, search USD 0.001, rerank adds USD 0.001. Use returned credit usage when available. | [Example costs](https://help.openalex.org/access/example-costs/) and [key allowances](https://help.openalex.org/api/authentication/). A free key has USD 1/day. |
| Browser Run Quick Actions | USD 0.09/hour, reserve 60 seconds for the default markdown action. Reconcile X-Browser-Ms-Used at 25 billionths of a dollar per ms. | [Pricing](https://developers.cloudflare.com/browser-run/pricing/) and [timeouts](https://developers.cloudflare.com/browser-run/reference/timeouts/). Free plan includes 10 minutes/day, paid includes 10 hours/month. |
| Workers AI | @cf/meta/llama-3.1-8b-instruct-fp8-fast at USD 0.045 input and 0.384 output per million tokens. | [Model-specific rates](https://developers.cloudflare.com/workers-ai/platform/pricing/). The shared daily allowance is 10,000 neurons. |
| Hosted embeddings | OpenAI text-embedding-3-small at USD 0.02 and text-embedding-3-large at 0.13 per million input tokens. Local inference has no provider token charge. | [Embedding prices](https://developers.openai.com/api/docs/models/text-embedding-3-small) |
| Chat | OpenAI gpt-6-luna at the conservative standard long-context rate of USD 0.20 input and 0.75 output per million. No prompt-cache discount assumed. | [Standard prices](https://developers.openai.com/api/docs/pricing) |
| Tavily | Basic search is one credit. Reserve USD 0.008 at the pay-as-you-go rate. | [Credits](https://docs.tavily.com/documentation/api-credits). Free allocation is 1,000 credits/month. |

Known token-priced requests reserve the UTF-8 size of the serialized input plus 256 framing units, and up to 4,096 completion tokens for chat. With a monetary limit the server sends that completion cap. Valid prompt and completion counts replace the estimate at the listed rates. Missing, inconsistent or ambiguous usage retains the entire reservation. A higher observed charge is recorded as an overrun and stops further dispatch in that run. An external price change, unexpected provider behavior or a mispriced host can exceed an estimate. Set vendor-side limits as well.

Other keyed HTTP APIs, remote MCP tools, custom model aliases and variable-price providers such as Supadata and RentCast are unpriced unless explicitly declared. Monetary limits block them before tool dispatch. Ordinary anonymous HTTP requests are classified as free. Application-level cache hits, shared in-flight searches and reused checkpoints avoid a new charge. Transport caches invisible to the application can leave a conservative reservation. This meter covers model calls, embeddings, shared HTTP attempts and adapter operations. Database storage, compute, service subscriptions, self-hosting, connection setup and relay fees have no per-call price here.

## Behavior and audit

SQLite reserves the client and deployment amounts and counts in a single immediate transaction. A denied reservation rolls back both scopes. Reconciliation targets the original UTC day and runs once per attempt. Crashes leave the reserved amount charged. A ledger failure stops dispatch. Concurrent identical searches within one request share a single upstream operation. Paid transport retries and automatic paid gateway failover are suppressed under a monetary cap. A schema correction is a separate, metered model call. A paid 429 prevents further paid work in the request.

When spending is blocked, automatic research and routing look for eligible matching non-realtime search cache entries. If none are found and attempts remain, local BM25 ranks public metadata sources and the server tries at most two. These results remain unverified. Explicit source lookups keep their requested source. A hard time or request limit stops new upstream work, including free calls. In-flight work can finish. Research returns warnings, `usage.partial`, and a resumable partial checkpoint when saving is enabled.

Research responses include calls, reported tokens, cacheHits, costUsd, unpriced, partial and priceVersion. Unpriced calls have no known dollar value and are excluded from costUsd. Structured upstream usage logs record the service class, attempt ID, retry number, event and cost. Sum deltaUsd to account for refunds without double-counting settlements. The event fields omit prompts, URLs, credentials and responses. Use a protected logging destination and an appropriate retention period.

## Credentials and quota boundaries

Each user supplies their own authorized credentials to their launcher. Keep them outside prompts, tool input, logs and the ledger. Use separate processes and private library directories for separate users. Do not pool or rotate users' free OpenAlex keys to increase an allowance. THE-1153 owns future scoped credential handles, revocation and brokered injection. A budget ID does not grant data access or handle credential rotation.

The browser relay's operator keys, per-source counters and IP quotas belong to THE-1749. This server cannot read the relay's remaining balance or override its limits. Existing adapter pacing and source quotas remain independent. The stricter applicable limit can still reject a request.

## Verification

Run `node --import ./scripts/test-env.ts --test src/utils/researchBudget.test.ts src/tools/researchResume.test.ts` and `node scripts/bench-resume.ts`. The latter assigns a synthetic USD 0.001 per loopback chat call, with no real charges. The fixture checks 14 calls and 0.011 simulated USD fresh, 9 and 0.007 to continue, 0 and 0 for full reuse, and 13 and 0.010 for refresh. The interrupted prefix consumed five calls including four chat calls. All complete arms must recover the same four anchors. The one-call refresh must save a partial checkpoint.
