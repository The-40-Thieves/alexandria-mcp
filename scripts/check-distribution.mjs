import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { checkPackedPath, checkTooling } from './distribution-policy.mjs';

const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const pkg = json('package.json');
checkTooling(json('package-lock.json').packages);
const sources = new Set(
  readdirSync('src', { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map(
      (entry) => relative(process.cwd(), entry.parentPath).replaceAll('\\', '/') + '/' + entry.name,
    ),
);
const registry = json('server.json');
const desktop = json('manifest.json');
const plugin = json('.claude-plugin/plugin.json');
const npm = registry.packages.find((entry) => entry.registryType === 'npm');
const result = json(0);
const packs = Array.isArray(result) ? result : Object.values(result);
assert.equal(packs.length, 1);
const [pack] = packs;
const paths = new Set(pack.files.map((entry) => entry.path));

assert.equal(pkg.name, '@the-40-thieves/alexandria-mcp');
assert.equal(pkg.mcpName, 'io.github.The-40-Thieves/alexandria-mcp');
assert.equal(registry.name, pkg.mcpName);
assert.equal(registry.title, 'Alexandria');
assert.equal(desktop.display_name, registry.title);
assert.equal(plugin.name, 'alexandria');
for (const surface of [registry, npm, desktop, plugin, pack])
  assert.equal(surface.version, pkg.version);
for (const name of [npm.identifier, desktop.name, pack.name]) assert.equal(name, pkg.name);
const cli = pkg.bin['alexandria-mcp'];
assert.equal(desktop.server.entry_point, cli);
for (const path of [cli, 'LICENSE', 'README.md', 'docs/sources.md', 'docs/private-storage.md']) {
  assert.ok(paths.has(path), path);
}
for (const path of paths) {
  checkPackedPath(path, sources);
  assert.doesNotMatch(
    path,
    /(^|\/)(\.env($|\.)|.*\.(db|sqlite|log|pem|key)$|eval\/|node_modules\/)/i,
  );
}
const count = readFileSync('docs/sources.md', 'utf8').match(/^(\d+) sources across /m)?.[1];
assert.ok(count);
for (const surface of [pkg, desktop, registry, plugin])
  assert.ok(surface.description.split(/\W+/).includes(count));
assert.ok(readFileSync('skills/alexandria/SKILL.md', 'utf8').includes(`npx -y ${pkg.name}`));
console.log(
  pkg.name,
  pkg.version,
  paths.size,
  'packed files,',
  count,
  'documented sources, identity consistent',
);
