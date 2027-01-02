# Local hosted MCP rehearsal

THE-2075 · 30 December 2026 · Windows · MCP client 2.6.0

Run `node scripts/verify-local.ts` with the real Nomic model cached. The restarted process runs [the loopback check](../scripts/check-hosted.ts) before forgetting the synthetic library. The normal eleven-tool server includes ingestion and mutable research. Do not expose it as this restricted tier. The rehearsal passes an explicit server factory into the existing HTTP handler, binds an ephemeral IPv4 loopback port and closes it after the test. No CLI setting enables this preview.

| Local surface | Scope | Observations |
| --- | --- | --- |
| Node HTTP | Only library_ask, Crossref metadata, bounded query, three results maximum. Uses the actual adapter with a synthetic response. | One read-only tool with no private resources. An unexpected origin returned 403. Trusted proxy off. Metrics and health hidden. Pause returned 503 in 0.6 ms, then the same client recovered. |
| Lite Worker | Only library_ask for CourtListener. The website test uses the browser quota source table and real Worker MCP and relay handlers in process. | Invalid Turnstile proof and absent session refused. After a synthetic proof the read succeeded. Pause skipped the upstream, recovery succeeded and the eleventh call hit the visitor quota. No secret in the tool result. |

Run the website worktree's `workers/mcp/tests/alexandria-lite.test.ts` with Vitest. The provider, Turnstile response, session environment, quota store and pause signal are fixtures. The rehearsal adds no deployed route. All 94 Worker tests passed.

The Node test first finds a saved investigation and its exact passage in private SQLite. Public search, passage read, direct resource, ingestion, save, resume, refresh and forget attempts were rejected. The public lookup returned only its fixture, even after private lookup. It executed again after recovery. The private client then inspected and resumed the original checkpoint and confirmed its own scoped deletion. See THE-2264 for independent library checks.

This is local evidence. It does not measure distributed KV propagation, persistent shared caches, Cave storage permissions, a real tunnel or remote client behavior. Those checks and the Claude connector submission remain on hold. See THE-1703 for browser readiness.
