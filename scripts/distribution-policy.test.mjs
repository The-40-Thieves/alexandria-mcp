import assert from 'node:assert/strict';
import test from 'node:test';
import { checkPackedPath, checkTooling } from './distribution-policy.mjs';

void test('transitive development tools stay out of the runtime graph', () => {
  checkTooling({ 'node_modules/axios': { dev: true }, 'node_modules/pg': {} });
  for (const packages of [
    { 'node_modules/plugin/node_modules/axios': {} },
    { 'node_modules/picomatch': { dev: false } },
    { 'node_modules/alias': { name: 'picomatch' } },
    { 'node_modules/@codspeed/core': { devOptional: true } },
  ])
    assert.throws(() => checkTooling(packages), /development-only/);
});
void test('pack policy accepts only public files and expected compiled modules', () => {
  const sources = new Set(['src/index.ts', 'src/web/extract.ts', 'src/foo.test.ts']);
  for (const path of [
    'package.json',
    'dist/web/extract.js',
    'dist/index.d.ts.map',
    'docs/sql/002_research.sql',
  ])
    checkPackedPath(path, sources);
  for (const path of [
    '.env',
    'dist/.env.js',
    'dist/../index.js',
    'dist/index.js\n',
    'dist/index\r.js',
    'dist/index.js\u2028',
    'dist/unknown.js',
    'dist/foo.test.js',
    'docs/sql/private.sql',
    'dist/index.ts',
    'bench/demo.js',
    'dist/web/extract.js.bak',
  ])
    assert.throws(() => checkPackedPath(path, sources));
});
