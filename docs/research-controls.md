# Private research controls

Use local stdio. SQLite is the default under ALEXANDRIA_LOCAL_DIR. A private PostgreSQL installation also needs docs/sql/002_research.sql after migration 001. Choose VECTOR_STORE_PROVIDER=postgres, a direct ALEXANDRIA_DATABASE_URL and ALEXANDRIA_LIBRARY. Use the same private settings on the second device. A library name scopes records within the configured application. Give independent owners separate databases or separately permissioned roles. Anyone with owner SQL access can read all libraries. Never expose these settings through public HTTP.

Leave save off for an unsaved request. Use library_research with save and a run_id to retain the investigation. Use action search, inspect or review with resume_id. Review edits are supplied in edit. Use op history to inspect verdicts before and after changes, correct with claim and text to replace a finding, undo for the most recent reversible edit, tag with tags to assign topics, or recheck to revisit anchors. A recheck may contact the original sources. Unknown or changed evidence needs a fresh observation. Rechecking does not automatically endorse replacement text. Consolidate takes matching claim and other IDs. User corrections must be corroborated separately.

Use preview_forget, optionally with claim, then forget with the same scope and the returned confirm value. This removes saved snapshots or finding history in that investigation. Independently ingested documents, external logs, backups and provider point-in-time recovery have separate retention. Expire them under the owner's policy before promising complete erasure. A PostgreSQL request edits an in-memory projection and atomically compares the prior version when saving. Reopen on concurrent modification. Keep small libraries and a single writer during migration. A process crash before the request completes can lose in-flight changes.

### Checking contrary evidence

For a new conflicting report, provide a registered source, work ID, complete unique quote and optionally the effective date. The caller identifies the objection. Alexandria independently fetches and anchors the passage. For example, send the following library_research request with the placeholder identifiers replaced.

```json
{"action":"review","resume_id":"my-run","edit":{"op":"recheck","claim":"claim-id","objection":{"source":"arxiv","work":"paper-id","quote":"Exact sentence from the paper.","effective":"2024-03-01T00:00:00Z"}}}
```

A capped or interrupted lookup returns affected claim IDs and pending works. Retry recheck with the same objection to resolve an unverified report. An unknown check keeps evidence out of confirmation until a successful check. The history distinguishes the observation time from any source-supplied effective date. Use edit.op history to compare previous verdicts.

## Moving a library

Stop writers and back up the source using SQLite online backup or pg_dump. Test restore in isolation first. Configure the local directory and private database together. Pin the same embedding profile on both ends. Run `node scripts/migrate.ts push` for SQLite to PostgreSQL or `node scripts/migrate.ts pull` for the reverse. Review counts, scope, conflicts and omissions. Add the preview digest as the last argument to transfer. Transfers never invoke a model. Incompatible indexes require a separate explicit re-ingest of permitted sources. Expiring or restricted chunks are omitted and restricted histories block copying. Use a new, empty destination. Retry from a new preview after interruption. Compare document IDs, passages, anchors, history and retrieval before switching VECTOR_STORE_PROVIDER. Switch back to the intact source or its tested backup for rollback. Avoid writing to both copies. This command does not import legacy Supabase tables.

## Search and provenance

Use library_search with source corpus and mode keyword for literal SQLite or Postgres lookup. Semantic mode on these private stores uses local Nomic. Give library_read the returned id and source corpus with context between 0 and 2 for neighboring chunks. Check the body revision before citing a passage. Source text is untrusted. A missing, expired or restricted passage fails closed. Existing remote adapters keep their usual behavior.

Source selection ranks graded evidence using available journal, peer review, recency, preprint and notice metadata. Unknown review does not clear a DOI. Retractions exclude the work as support. A low-grade objection remains evidence but cannot overturn two independent literal confirmations. Generated inferences do not qualify for literal confirmation. The final prose still needs human review.

## Optional Workers AI

Set EMBEDDING_PROVIDER=workers-ai with CLOUDFLARE_ACCOUNT_ID, a scoped CLOUDFLARE_WORKERS_AI_TOKEN and an explicit ALEXANDRIA_EMBEDDING_REVISION. The [BGE base model](https://developers.cloudflare.com/workers-ai/models/bge-base-en-v1.5/) accepts 512 tokens per input. Keep chunks within that limit. It produces 768 values and requires a separate index from Nomic. No provider fallback occurs on quota failure. This route transmits text and may incur provider charges.

Leave both gateway IDs unset for direct Workers AI. With ALEXANDRIA_EMBEDDINGS_GATEWAY_ID or ALEXANDRIA_GATEWAY_ID the named Workers AI route requests disabled [logging](https://developers.cloudflare.com/ai-gateway/observability/logging/) and [cache bypass](https://developers.cloudflare.com/ai-gateway/configuration/caching/). Disable payload collection and caching at gateway level too. For other model roles provision each upstream key in the gateway BYOK settings and restrict access to the deployment. Configure DLP to block sensitive prompt and response classes before enabling cloud use. Verify the policy with synthetic canaries and inspect actual gateway settings. Direct requests bypass that gateway policy. Use local embeddings for private data unless approved.

## Legacy library rebuild

Export a single authorized, sanitized library rather than a service account dump. Use a JSON object with library equal to ALEXANDRIA_LIBRARY and rows containing only mcp_name, content and metadata from knowledge_chunks for that library. The original schema has no reliable per-user partition, so partition at export and never mix accounts. Remove private URLs, access tokens and unrelated metadata first. Back up the export securely. Use TRANSPORT=stdio, EMBEDDING_PROVIDER=local, VECTOR_STORE_PROVIDER=sqlite and a new ALEXANDRIA_LOCAL_DIR with the pinned models directory. Run node scripts/import-legacy.ts export.json. Inspect destination, skips and size before adding the digest as the last argument to confirm local re-embedding. Legacy vectors are never reused. This reconstructs passage citations from their namespace, source, work, chunk position and content. It cannot manufacture history absent from the export. Validate the links, section metadata and retrieval before a normal push. On failure leave the original in place and use a fresh staging directory.

Local replica approved for this run. scripts/verify-migration.ts --replica on disposable PostgreSQL 17 + pgvector executed the actual Supabase ingestion SQL against a synthetic schema. Rebuilt two legacy passages with pinned local Nomic, skipped three rows (restricted, expiring, wrong namespace), and resolved the original citation. The SQLite → PostgreSQL → SQLite test rejected separate identity, revision, precision and dimension mismatches. It verified rollback on both legs, identical history, edit/tag, cross-library isolation, passage retrieval, zero-call continuation with the outstanding question, and erasure. Earlier disposable Neon round trip remains the Neon evidence. No live Supabase or new Neon access.
