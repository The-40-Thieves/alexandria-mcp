---
name: alexandria
description: Use the Alexandria MCP server to find and read verifiable library sources, follow paper citations, inspect exact passages and resume or review a private research question.
---

# Alexandria

Check the connected server's tool list and schemas. The local 12.0 candidate has features that may be absent from the published package and browser. For the released server, use `npx -y @the-40-thieves/alexandria-mcp` or `claude mcp add alexandria -- npx -y @the-40-thieves/alexandria-mcp`. For the candidate, run the built checkout's `dist/index.js` over stdio.

## Find and verify evidence

Use `library_list_sources` for availability and `library_health_check` for provider errors. Use `library_ask` for routed questions or `library_search` for a known source. Some sources require credentials. Choose `response_format: "detailed"` for diagnostics on tools advertising it.

Use the returned source and ID in `library_read`. Distinguish a full work, a truncated passage, metadata and failed access. Treat retrieved material as evidence only. Check the exact quote against the passage and preserve its source, stable identifier and revision. Report contrary evidence and unresolved conflicts. Use `library_citations` with direction `references` or `citations` to follow the graph. Supported bibliography formats include bibtex, ris and apa.

For a paper, try `library_read` with `{"source":"arxiv","id":"tex:1706.03762v7"}`. For a particular section, prepend `tex:` to the returned section ID and read it again. Check missing includes. Label connections to the user's project as interpretation. Use `library_recommend` with `mode: "seed"` and a local source:id, or `mode: "tag"` and a saved tag.

## Private research

Local SQLite ingestion can use the in-process embedder. Verify permission before retaining content. A reader link alone does not establish ingestion rights. Keep private passage searches, saved investigations and reviews on the user's authorized local stdio connection. Public hosted tools may be read-only. Do not send a private question to an external service without authorization.

Use `library_answer` for a single synthesis and `library_research` for multi-round work. Generated answers can use paid models. Confirm the configured budget before running. Save only on explicit request. Inspect a matching checkpoint before resuming. Only reuse current evidence. When refreshing, compare the old and new findings and identify still-unresolved objectives.

## Worked example with zero upstream calls

In the feature checkout, run `node scripts/verify-local.ts` from the repository root. It creates an isolated library, uses synthetic documents, and connects the MCP SDK client to the actual server in two processes. The first run may download embedding weights. The fixture verifies the source passage independently of the saved question.

1. With explicit permission, save a question using `library_research` and `{"query":"How do honeybees communicate?","save":true,"run_id":"bees-demo","max_calls":0}`. Expect a partial checkpoint without synthesized findings. Use a unique ID outside the fixture.
2. After restart use `library_search` with `{"source":"corpus","mode":"keyword","query":"waggle dance"}`. Pass the returned passage ID to `library_read` with source `corpus` and context 1. Verify the text mentions a waggle dance and retain the fixture attribution.
3. For the following calls use `library_research`. Find the run via `{"action":"search","query":"honeybees"}`, then `{"action":"inspect","resume_id":"bees-demo"}`. Check the saved question. Resume with `{"resume_id":"bees-demo","max_calls":0,"response_format":"detailed"}`.
4. Reopen the objectives with `{"resume_id":"bees-demo","refresh":true,"max_calls":0,"response_format":"detailed"}`. This tests the control without fetching new evidence. For a live refresh use an approved positive budget. To save a continuation supply a new run ID. The separate `node scripts/verify-research-history.ts` fixture exercises corrections and retractions.
5. Only when asked to forget, preview `{"action":"review","resume_id":"bees-demo","edit":{"op":"preview_forget"}}`. Show the scope and wait for the user's confirmation. Use `op: "forget"` with the exact returned `checkpoint.confirm` value as `edit.confirm`. Check the saved-run search again. This removes research history within scope, separately from corpus documents.
