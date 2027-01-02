# Alexandria publication timeline

**Decision, 30 December 2026.** Keep **Alexandria** as the public name and `@the-40-thieves/alexandria-mcp` as the install package. See the [naming and compatibility decision](alexandria-naming.md) and [THE-2074](https://linear.app/the-13th-letter/issue/THE-2074).

**The 40 Thieves published Alexandria MCP 11.0.0 on September 5, 2026.** That was 8 calendar days before Firecrawl’s first Alexandria CLI beta on npm and 17 days before Firecrawl’s launch announcement. The earliest public Firecrawl reference to the name found in this review was on September 10.

## Evidence by date

All dates are in 2026. Times are UTC. The comparison uses calendar dates and distinguishes development, public activity and releases.

| Date and time | Record | What it establishes |
| --- | --- | --- |
| May 9, 00:43:45 and 00:45:23 | Private predecessor, repository creation and first commit | Work began on May 8 in US Eastern time. These internal dates establish project history only. |
| May 9, 04:47:46 and 04:50:42 | [The 40 Thieves repository metadata](https://api.github.com/repos/The-40-Thieves/alexandria-mcp) and [first commit](https://github.com/The-40-Thieves/alexandria-mcp/commit/f769ef1a0b2a909e019450e6ad83dff8ecc240f0) | The first commit in this repository already used the name Alexandria MCP. The date the repository became public is unknown. |
| September 2, 23:59:00 | [Alexandria MCP PR 21](https://github.com/The-40-Thieves/alexandria-mcp/pull/21) | The merge is the earliest event found for this repository in the public GitHub event archive. |
| September 5, 08:49:47 and 08:57:05 | [Scoped npm version history](https://registry.npmjs.org/@the-40-thieves%2Falexandria-mcp) | The registry records 0.0.0 first, then [11.0.0](https://www.npmjs.com/package/@the-40-thieves/alexandria-mcp/v/11.0.0). The comparison uses 11.0.0. |
| September 5, 08:58:24 | [Alexandria MCP v11.0.0 release](https://github.com/The-40-Thieves/alexandria-mcp/releases/tag/v11.0.0) | GitHub published the release on the same day as npm. |
| September 10, 20:20:12 and 20:30:14 | [Firecrawl commit 2244c14](https://github.com/firecrawl/firecrawl/commit/2244c14f3a4fe509793aad863ff86c9843d1a277) and [public review of its Alexandria documentation](https://github.com/firecrawl/firecrawl/pull/4582#discussion_r3983216630) | The commit added `apps/api/docs/alexandria.md`. The review provides a separately timestamped public reference to that file. Earlier commits in the PR used the name Exchange. |
| September 13, 23:50:03 | [Firecrawl CLI npm history](https://registry.npmjs.org/firecrawl-cli) and [beta PR 223](https://github.com/firecrawl/cli/pull/223) | `1.23.4-alexandria-beta.0` is the earliest version found with Alexandria in the CLI version string. |
| September 22, 01:04:58 | [Firecrawl MCP npm history](https://registry.npmjs.org/firecrawl-mcp) and [3.25.0 README](https://unpkg.com/firecrawl-mcp@3.25.0/README.md) | This published version documented Alexandria search and provider discovery. Firecrawl’s MCP server existed before that feature. |
| September 22 | [Firecrawl launch announcement](https://www.firecrawl.dev/blog/introducing-alexandria-series-b) | Firecrawl formally introduced Alexandria. |

## Why the August pull request is excluded

[Firecrawl OpenCode PR 3](https://github.com/firecrawl/opencode-firecrawl/pull/3) opened on August 31 for developer index search. The [Alexandria commit](https://github.com/firecrawl/opencode-firecrawl/commit/42f4dc1dcac97ecd3645064991597f06bcc8110a) arrived on October 1 at 15:09:20 UTC. The [PR timeline](https://api.github.com/repos/firecrawl/opencode-firecrawl/issues/3/timeline) records the title change 14 seconds later. Using the current title with the original opening date would backdate that evidence by a month.

## How to check the dates

- In the npm documents above, look up the exact version in `time`. The registry’s `modified` field changes on later updates. For the two releases compared, `versions[version].gitHead` points to [Alexandria 11.0.0](https://github.com/The-40-Thieves/alexandria-mcp/commit/22fc26745ed7b4445187f1a348df76f9452ecc14) and [Firecrawl CLI beta.0](https://github.com/firecrawl/cli/commit/51d28080a4fe38cdb1eeb4d262195cc3289811d9).
- Compare GitHub’s repository `created_at`, commit `committer.date`, PR `merged_at` and [release metadata](https://api.github.com/repos/The-40-Thieves/alexandria-mcp/releases/tags/v11.0.0) `published_at` separately. In the [public GitHub event dataset](https://clickhouse.com/demos/explore-github-with-clickhouse-powered-real-time-analytics), sort `github_events` by `created_at` for `The-40-Thieves/alexandria-mcp`. For `firecrawl/%`, check the title, ref and body for Alexandria and verify matches against the original commits and reviews. The archive can have gaps.
- This comparison covers the two projects above. The [unrelated unscoped npm package](https://registry.npmjs.org/alexandria) dates to January 16, 2014. These records cannot establish who conceived the name first, whether either project influenced the other, or who holds trademark rights.
