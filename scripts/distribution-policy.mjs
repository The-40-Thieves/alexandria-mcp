import assert from 'node:assert/strict';

// Lockfile v3 marks packages that are reachable only from the dev graph.
// Check nested installations and aliases as well as the hoisted copy.
const devOnly = new Set(['axios', 'picomatch', '@codspeed/core', '@codspeed/vitest-plugin']);
export function checkTooling(packages) {
  for (const [path, entry] of Object.entries(packages)) {
    const name = entry.name ?? path.split('node_modules/').at(-1);
    if (devOnly.has(name)) assert.equal(entry.dev, true, `${name} must stay development-only`);
  }
}

const explicit = new Set([
  'package.json',
  'LICENSE',
  'README.md',
  'CHANGELOG.md',
  'docs/private-storage.md',
  'docs/security-advisories.md',
  'docs/sources.md',
  'docs/runtime-audit.md',
  'docs/technology-stack.md',
  'docs/sql/001_postgres.sql',
  'docs/sql/002_research.sql',
  'docs/sql/ingest_library_document.sql',
  'docs/sql/match_chunks.sql',
  'docs/sql/quota_ledger.sql',
]);

// Validate npm's actual pack list independently of glob matching. Only accept
// TypeScript outputs corresponding to application sources and named public files.
export function checkPackedPath(path, sources) {
  if (explicit.has(path)) return;
  const parts = path.split('/');
  assert.ok(
    parts[0] === 'dist' &&
      parts.length >= 2 &&
      parts.every((p) => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(p)),
    'Invalid distribution path',
  );
  assert.ok(
    !parts.includes('__tests__') && !parts.includes('node_modules') && !path.includes('.test.'),
    'Private distribution path',
  );
  const suffix = ['.d.ts.map', '.d.ts', '.js.map', '.js'].find((ext) => path.endsWith(ext));
  assert.ok(suffix, 'Unexpected distribution file type');
  const src = 'src/' + path.slice('dist/'.length, -suffix.length) + '.ts';
  assert.ok(sources.has(src), 'Unexpected build artifact ' + path);
}
