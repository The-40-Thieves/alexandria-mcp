# Alexandria 12.0 naming and compatibility

Owner decision on 30 December 2026 · [THE-2074](https://linear.app/the-13th-letter/issue/THE-2074)

Alexandria is the public name. Use **Alexandria MCP by The 40 Thieves** where readers need to distinguish it from other software. Keep the current scoped package for installation while a voluntary transfer of the unscoped name is pending. A transfer would require a separate compatibility decision before publication.

| Surface | Canonical identity |
| --- | --- |
| npm and CLI | `@the-40-thieves/alexandria-mcp` and `alexandria-mcp` |
| MCP Registry and package mcpName | `io.github.The-40-Thieves/alexandria-mcp` with that capitalization |
| Source and docs | [The-40-Thieves/alexandria-mcp](https://github.com/The-40-Thieves/alexandria-mcp), [README](../README.md) and [docs](./) |
| Website | [Project](https://the40thieves.dev/alexandria-mcp/) and [playground](https://the40thieves.dev/alexandria/try/) |
| Client and tools | Keep the local server label `alexandria`, MCP `library_*`, and WebMCP `search_library` and `read_source` |

## Evidence and alternatives

The [publication timeline and supporting evidence](publication-timeline.md) record our September 5, 2026 release, Firecrawl’s September 13 Alexandria CLI beta and its September 22 launch. The timeline also distinguishes earlier repository activity from publication.

The December 30 registry check found the scoped name maintained by suavecito, with 11.0.0 active on npm and in the [MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.The-40-Thieves%2Falexandria-mcp/versions/latest). The unrelated [alexandria](https://registry.npmjs.org/alexandria) storage library dates to January 16, 2014. Its maintainers are maheshyellai and dyoder. The two alternatives `alexandria-mcp` and `mcp-server-alexandria` belong to finwitz. The shorter scoped `@the-40-thieves/alexandria` returned 404. No reservation is implied.

[Firecrawl also uses Alexandria](https://github.com/firecrawl/firecrawl-mcp-server/blob/main/CHANGELOG.md). A preliminary search found a [COMPanion ALEXANDRIA record for library software](https://furm.com/trademarks/alexandria-74566173), [US serial 74566173](https://tsdr.uspto.gov/#caseNumber=74566173&caseSearchType=US_APPLICATION&caseType=DEFAULT&searchType=statusSearch). Review overlap and current status before a commercial launch. This search does not establish trademark clearance. See [USPTO guidance](https://www.uspto.gov/trademarks/search/comprehensive-clearance-search-similar-trademarks).

## Migration

1. Keep existing installs, dist-tags, tool names, package and registry entry intact. Existing clients can pin `@the-40-thieves/alexandria-mcp@11.0.0` for rollback. Verify a clean install and upgrade with the actual release candidate before changing tags.
2. Do not redirect installs of the unrelated storage package to the MCP server. If transferred, preserve old versions and document old client behavior, explicit opt-in, version and tag policy, rollback and user notice before any use. Keep the scoped install working even if an additional name is later approved.
3. No path changed, so no redirects are needed today. If a URL changes, retain its old path, verify deep links and add a permanent redirect to its equivalent. No second project-owned entry appeared in the current MCP search. Verify exact ownership and install parity before deprecating any confirmed legacy listing. Do not deprecate names owned by others.
4. Use this identity for [hosted verification](https://linear.app/the-13th-letter/issue/THE-2075) and [distribution](https://linear.app/the-13th-letter/issue/THE-961). No endpoint, listing, DNS, redirect, tag, or package was changed by this decision.
