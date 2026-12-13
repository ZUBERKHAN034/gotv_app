import { build } from 'esbuild';
import { resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

await build({
  entryPoints: [resolve('renderer/src/ui/launch-snapshot-worker.ts')],
  outfile: resolve('renderer/launch-snapshot-worker.js'),
  bundle: true,
  format: 'iife',
  target: 'chrome130',
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
});

await build({
  entryPoints: [resolve('renderer/src/main.ts')],
  outfile: resolve('renderer/app.js'),
  bundle: true,
  format: 'iife',
  target: 'chrome130',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
});

await build({
  entryPoints: [resolve('renderer/src/free-pip.ts')],
  outfile: resolve('renderer/free-pip.js'),
  bundle: true,
  format: 'iife',
  target: 'chrome130',
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
});

await build({
  entryPoints: [resolve('renderer/src/v2/compatibility.tsx')],
  outfile: resolve('renderer/v2-probe.js'),
  bundle: true,
  format: 'iife',
  target: 'chrome130',
  jsx: 'automatic',
  define: { 'process.env.NODE_ENV': '"production"' },
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'info',
});

execFileSync(process.execPath, [
  resolve('node_modules/@tailwindcss/cli/dist/index.mjs'),
  '-i', resolve('src/renderer-assets/v2-probe.input.css'),
  '-o', resolve('renderer/v2-kit.css'),
  '--minify',
], { stdio: 'inherit' });
