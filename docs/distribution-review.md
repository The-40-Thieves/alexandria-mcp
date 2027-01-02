# Alexandria distribution review

30 December 2026 · THE-961 · local candidate only

The public name is [Alexandria](alexandria-naming.md). Keep npm at `@the-40-thieves/alexandria-mcp`, registry at `io.github.The-40-Thieves/alexandria-mcp` and CLI at `alexandria-mcp`. Version 11.0.0 remains unchanged. The local build includes unreleased work. Use a release-specific URL only after approval and publication.

## Rehearsal

Run from the feature checkout with installed dependencies and cached Nomic weights.

```sh
npm run build
node scripts/gen-docs.ts --check
npm pack --offline --dry-run --ignore-scripts --json | node scripts/check-distribution.mjs
node scripts/verify-local.ts
```

The package check compares registry, extension and plugin metadata with npm, checks the CLI entry point and selected required files, and rejects common private file types. It does not install from a public registry. The [companion skill](../skills/alexandria/SKILL.md) is a separate repository artifact. A fresh MCP SDK client used a synthetic library with the real local embedder, checked keyword and semantic matches, read the exact passage, saved a question and resumed it after restart with network disabled. Refresh and confirmed scoped forget passed. This covers the local workflows in THE-2259 and THE-2261. Hosted clients must not assume private storage is available.

## Directory disposition

| Channel | Verified state and next action |
| --- | --- |
| mcp.so | Hold the new submission for the approved scoped npm version and public README. |
| mcpservers.org | Hold until the released installation command is tested on a clean client. |
| cursor.directory | Hold until a clean Cursor install verifies the public package. |
| MCP Hunt | Defer launch until a stable release link and walkthrough are public. |
| Anthropic extension and plugin | Hold the MCPB URL and plugin forms. The hosted connector belongs to THE-2075. |
| [Cline #2443](https://github.com/cline/mcp-marketplace/issues/2443) | Open. Setup and stability boxes still unchecked. No Cline executable or VS Code extension found here. Verify setup from the README in Cline first. |
| [Docker #4920](https://github.com/docker/mcp-registry/pull/4920) | Open and unmerged. Follow the existing review and verify the published image reference before updating. |
| [Awesome #13685](https://github.com/punkpeye/awesome-mcp-servers/pull/13685) | Open and unmerged. Update the existing entry once release links are stable. |
| [Best-of #395](https://github.com/tolkonepiu/best-of-mcp-servers/pull/395) | Closed unmerged. No rename resubmission. Reassess current inclusion criteria and reviewer feedback after release. |
| Homebrew | Pending macOS. Run `brew audit --new --formula Formula/alexandria-mcp.rb` in the tap and install the formula there. Windows cannot establish this result. |

No external listing, checkbox, publication or release asset changed.
