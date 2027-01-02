# Privacy policy

Alexandria is a Model Context Protocol server. It runs locally (or on
infrastructure you operate) and has no telemetry of its own; nothing about
your queries, results, or credentials is sent to the Alexandria project.

## What the server sends, and to whom

- **Queries and searches** go to the upstream public library sources the
  agent selects for a given request (arXiv, Project Gutenberg, PubMed,
  CourtListener, and the rest of the 152 sources in
  [docs/sources.md](docs/sources.md)), using each source's own public API
  under that source's own terms.
- **`library_ask`, `library_answer`, `library_research`, and
  hosted `library_ingest`**, when an `OPENAI_API_KEY` (or an OpenAI-compatible
  gateway configured through `ALEXANDRIA_BASE_URL`) is set, also send your
  query text and retrieved excerpts to that LLM and embeddings provider, as
  configured by whoever runs the server. See
  [docs/cloudflare.md](docs/cloudflare.md) for the Cloudflare AI Gateway
  routing path, and [docs/fetch-tier-runtime.md](docs/fetch-tier-runtime.md)
  for how outbound fetches to library sources are guarded.
- **Cloud storage** sends eligible document text, metadata and vectors to your configured PostgreSQL or Supabase database. Hosted similarity searches send query vectors to that database.
- **Local embeddings** download verified model files on first use. Selecting a hosted embedding service instead sends passages and queries to that provider, including when the library itself uses SQLite. A configured synthesis provider may receive matching passages when generating an answer.

## Local library

The operator's `ALEXANDRIA_LOCAL_DIR` (default `~/.alexandria`) holds cached model files and a persistent SQLite database with document text, attribution, identifiers and vectors. They persist across restarts. Use separate directories for separate users. Stop the server before moving or removing a library. Expired passages are excluded from retrieval and purged on subsequent corpus access. Operators remain responsible for retention deadlines and backups.

**Research history** is off by default. Local stdio requests with `save: true` retain the user question, objectives, claims, evidence references and timestamps in the local SQLite library. Restricted claims retain references and verification limits. Completed rounds can leave a partial checkpoint even after interruption. History persists across restarts without automatic expiration. Search and inspection read the active local library. Resuming with upstream work can send saved questions, objectives and claim excerpts to configured providers and derived queries to public sources. Optional daily accounting stores UTC dates, operator-assigned scope IDs, counts and estimated charges in a separate SQLite ledger. Usage events log service classes, attempt IDs and cost adjustments. When spending is unavailable, automatic searches can send the query to free public sources. See [cost controls](docs/research-costs.md). See [private storage](docs/private-storage.md).

## What the project stores

Nothing. The Alexandria project does not operate a hosted service, collect
analytics, or retain any data itself. Whatever the operator's own `data/`
directory holds (a local SQLite state file, a per-process read cache) stays
on the machine running the server, and is deleted like any other local
file.

## Questions

Report a privacy or security concern the same way as a vulnerability: see
[SECURITY.md](SECURITY.md).
