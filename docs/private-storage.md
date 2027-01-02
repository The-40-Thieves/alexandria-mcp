# Private library storage

Use Node 24 and stdio for private libraries. With no provider settings or Supabase URL, the local default is SQLite with sqlite-vec and Nomic v1.5 q8 (768 values). After model setup inference works offline. A separate ALEXANDRIA_LOCAL_DIR selects a separate SQLite library. The corpus and local research history are private files. Protect that directory with the operating system's user access controls.

For optional cloud storage use Neon first. In a new database or disposable branch, apply [migration 001](sql/001_postgres.sql) once via a direct connection as the database owner. Install pgvector in the connection search path. For existing Supabase Postgres or self-hosted PostgreSQL use the same migration. Grant the server role usage on the alexandria schema and its sequences and select, insert and delete on its tables. Keep credentials on the server. Use separate databases or roles with appropriate grants for untrusted tenants. Library identifiers isolate queries within one trusted installation and do not implement authorization.

Set the following in the server environment. Replace placeholders through a secret manager.

```sh
VECTOR_STORE_PROVIDER=postgres
ALEXANDRIA_LIBRARY=research-a
EMBEDDING_PROVIDER=local
ALEXANDRIA_DATABASE_URL=postgresql://ROLE:PASSWORD@HOST:5432/DATABASE
```

* Neon — use the connection string for the chosen branch and database. Use a direct host for migrations. Pooled hosts also work for application transactions.
* Supabase Postgres — use the project's direct database host or a compatible session pooler and its role and port. This path is independent of the REST API.
* Self-hosted — use a PostgreSQL URL with a trusted TLS certificate. Remote TLS verification is mandatory. Loopback development connections default to plaintext and can request verified TLS.

The server and migration verifier accept `sslmode=require` or `sslmode=verify-full`, and `sslmode=disable` only for loopback. They accept `channel_binding=prefer`. The installed driver can negotiate channel binding when offered but cannot enforce `channel_binding=require`. A URL that requires it is rejected. Keep that requirement if your database policy mandates it. Duplicate or unknown options and fragments are rejected.

For a remote connection, provide a role and password in the URL or through `PGUSER` and `PGPASSWORD`. Choose the database and host in the URL. The application name is fixed to `alexandria`. Use a separate process without `PGOPTIONS` and `PGREPLICATION` for this provider. See the [advisory review](security-advisories.md) for the rationale.

Existing Supabase SDK users can keep SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, the legacy 1536-wide schema and match RPC. Apply [the atomic write function](sql/ingest_library_document.sql) before upgrading the writer. Stop old writers first. The new postgres namespace is separate. No import, automatic migration or failover occurs. Re-index explicitly into an empty library on any model change.

For either private backend, set EMBEDDING_PROVIDER=openai, ALEXANDRIA_EMBEDDINGS_MODEL, ALEXANDRIA_EMBEDDINGS_API_KEY and ALEXANDRIA_EMBEDDING_REVISION to select a pinned 1536-wide hosted deployment. The server records the endpoint/model/revision digest, expected float32 precision and width. The operator must update the revision when the service changes weights. Local Nomic checks its installed revision. A profile mismatch refuses reuse.

| Selection | Data leaving the machine |
| --- | --- |
| SQLite + local | Model download on first use, no remote embedding or database requests |
| SQLite + hosted | Embedding inputs including queries and passages go to the embedding endpoint |
| PostgreSQL + local | Document text, metadata, embeddings and query vectors go to the selected database |
| PostgreSQL + hosted or legacy Supabase | Both embedding and database traffic as above |

Source retrieval, routing and synthesis can contact other configured services in every mode. HTTP excludes private SQLite and postgres libraries. The health response reports provider kinds only. Never supply private library credentials to a public server.

## Research memory

Saving is off by default. To save an immutable snapshot on stdio, call `library_research` with `{"query":"When did the trial end?","save":true,"run_id":"trial-01","response_format":"detailed"}`. The response contains a save receipt. An identical retry reuses the row. A changed result needs a new ID. Retrying can repeat upstream calls. HTTP rejects saves before research begins.

Snapshots live in the research_runs table of the active local corpus.sqlite even when vector search is hosted. Nothing is automatically copied to cloud storage. A snapshot identifies the local stdio actor, question, objectives, claims, uncertainty, work identifiers, observed dates, available publication dates, excerpt fingerprints and zero-based UTF-16 spans with exclusive end offsets in the retrieved excerpt. The question is user input. A model paraphrase stays provisional. Corroboration means the same literal statement was observed in at least two distinct works without an active contrary span. It cannot prove independent authorship or factual truth. Claims relying on timeboxed, forbidden or unknown sources retain references only and require another read. Source text, generated reports and prompts are not archived as documents. Existing operational caches are separate.

Use separate ALEXANDRIA_LOCAL_DIR directories for distinct private libraries. All clients launched against a directory share its research history. Use OS permissions to control access. Correction and forgetting are separate work. Do not use a sync folder for private records unless you intend to share its contents.

### Resume from a new stdio client

Call `library_research` with these argument objects in sequence. Reconnect to the same library between calls as needed.

```json
{"query":"What did Birch record?","save":true,"run_id":"birch-1","max_calls":20}
```
```json
{"action":"search","query":"Birch","limit":5}
```
```json
{"action":"inspect","resume_id":"birch-1"}
```
```json
{"resume_id":"birch-1","save":true,"run_id":"birch-2","max_calls":20,"response_format":"detailed"}
```

Search returns up to ten IDs, question previews and dates. Inspect shows the last checkpoint, claims, uncertainty, evidence spans, citations, remaining objectives and last observation time. Neither operation calls a model. A missing, unreadable or incompatible ID has the same unavailable response. Completed rounds are checkpointed in research_pending only with save enabled. A final save commits the immutable result and removes that run's pending row. A continuation gets a new ID. Its parent stays unchanged.

Resume uses the saved question and objectives, with up to 16 claim summaries of 500 characters each in the planning context. A claim needs current corroboration. References older than 24 hours, with restricted access or superseded by a later observed revision in this library, require fresh evidence. This does not detect unseen upstream changes. Use `{"resume_id":"birch-1","refresh":true,"max_calls":20}` to reopen all objectives. Omit resume_id to start independently. No memory writes occur unless save is true. Inspect continuation.reused and continuation.reopened for the initial decision and remaining for the unresolved work after this run.

### Research limits

`max_calls` limits upstream attempts per run, including retries. Zero permits local reuse only. An optional operator-assigned ALEXANDRIA_RESEARCH_CLIENT, ALEXANDRIA_RESEARCH_CLIENT_DAILY and ALEXANDRIA_RESEARCH_DEPLOYMENT_DAILY apply daily UTC request limits. Launch each client with a stable ID and the same ALEXANDRIA_RESEARCH_LEDGER path for a shared limit. Defaults are the local scope and research-usage.sqlite under the library directory. Use a local filesystem with SQLite locking. A denial or ledger failure stops new requests and returns usage.partial. In-flight requests may finish. With save enabled, a partial result can be resumed.

Counts cover model and embedding requests, shared HTTP attempts and metered adapter calls. Tokens sum provider-reported totals only. Cached and local computation can differ from billable work. ALEXANDRIA_RESEARCH_CLIENT_DAILY_USD and ALEXANDRIA_RESEARCH_DEPLOYMENT_DAILY_USD set optional spending limits. See [cost accounting](research-costs.md) for prices, reservations, free-source fallback, credential handling and relay boundaries.

## Conformance

Run `node scripts/verify-local.ts`. On a **disposable** migrated database only, set ALEXANDRIA_TEST_POSTGRES and run `node scripts/verify-postgres.ts`. This writes synthetic rows in random libraries. Remove the test database afterward. The script uses a loopback OpenAI-compatible fixture and real Nomic inference. Times below cover the whole database exercise including connections, retries, rollback and filtered queries after embedding. They are single runs, not per-query latency estimates.

| Storage | 768 local (ms) | 1536 fixture (ms) |
| --- | ---: | ---: |
| SQLite beside local Postgres | 73 | 118 |
| Local PostgreSQL 17 | 235 | 206 |
| Neon PostgreSQL 17 | 3445 | 3327 |

Each run retrieved 52 synthetic rows after a forced failure at chunk 51, concurrent retry and reopening. A second Neon client counted 104 rows in two libraries. The chunk relation including indexes used 1,040,384 bytes before the optional index experiment. Exact cosine and a forced HNSW scan with ef_search 100 returned the same permitted work for a single filtered 768-wide query. Production uses exact search. This tiny check cannot estimate large-corpus index recall. Legacy SDK verification uses injected responses and local SQL rollback tests. No paid embedding calls. Database infrastructure charges depend on the host and are excluded from the API meter.
