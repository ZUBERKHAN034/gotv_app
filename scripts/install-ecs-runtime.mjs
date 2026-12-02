import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const installer = path.join(root, 'node_modules', 'electron', 'install.js');
const cache = path.join(root, '.cache', 'electron');
const result = spawnSync(process.execPath, [installer], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, electron_config_cache: cache },
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
