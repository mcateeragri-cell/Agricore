import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const tests = readdirSync(join(root, 'tests')).filter(x => x.endsWith('.test.mjs')).sort();
if (!tests.length) throw new Error('No regression tests found');
function run(args) {
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
run(['--test', ...tests.map(x => join('tests', x))]);
run([join('node_modules', 'next', 'dist', 'bin', 'next'), 'build']);
console.log('Local release checks passed. Staging, security and workflow sign-off still required.');
