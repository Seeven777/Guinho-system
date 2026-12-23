import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const removed = new RegExp(['wal', 'let|pass', 'kit|pk', 'pass|ap', 'ns|node', '-forge'].join(''), 'i');
const allowed = new Set(['neon/004_remove_wallet.sql', 'tests/removed-feature.test.mjs']);
const skipDirs = new Set(['node_modules', '.next', '.git']);

function walk(dir) {
  const files = [];
  for (const entry of readdirSync(dir)) {
    if (skipDirs.has(entry)) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) files.push(...walk(full));
    else files.push(full);
  }
  return files;
}

test('recurso removido não volta em UI, API, env, deps ou schema novo', () => {
  const offenders = [];
  for (const file of walk(root)) {
    const rel = relative(root, file);
    if (allowed.has(rel) || rel === 'package-lock.json') continue;
    if (!/\.(ts|tsx|js|mjs|json|md|sql|css|example)$/.test(rel) && !rel.endsWith('.env.example')) continue;
    const text = readFileSync(file, 'utf8');
    if (removed.test(rel) || removed.test(text)) offenders.push(rel);
  }
  assert.deepEqual(offenders, []);
  assert.equal(existsSync(join(root, 'app/api/wallet')), false);
  assert.equal(existsSync(join(root, 'lib/wallet')), false);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.equal(pkg.dependencies['passkit-generator'], undefined);
  assert.equal(pkg.dependencies['node-forge'], undefined);
  const migration = readFileSync(join(root, 'neon/004_remove_wallet.sql'), 'utf8');
  assert.match(migration, /DROP TABLE IF EXISTS wallet_passes/);
  assert.match(migration, /DROP TABLE IF EXISTS wallet_devices/);
});
