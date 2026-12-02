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
