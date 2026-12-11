import { build } from 'esbuild';
import { resolve } from 'node:path';

await build({
  entryPoints: [resolve('renderer/src/main.ts')],
  outfile: resolve('renderer/app.js'),
  bundle: true,
  format: 'iife',
  target: 'chrome130',
  minify: false,
  sourcemap: true,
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
