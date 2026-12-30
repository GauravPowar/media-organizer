import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';

const require = createRequire(import.meta.url);
const electronExe = require('electron');
const vitestEntry = path.resolve(process.cwd(), 'node_modules', 'vitest', 'vitest.mjs');

const args = [vitestEntry, 'run', ...process.argv.slice(2)];
const result = spawnSync(electronExe, args, {
  stdio: 'inherit',
  env: {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
  },
});

process.exit(result.status ?? 1);
