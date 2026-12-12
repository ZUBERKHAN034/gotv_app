import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

// Keep this identity stable inside the built app so subsequent launches retain settings.
const id = `${Date.now()}-${randomUUID().slice(0, 8)}`;
execFileSync(path.resolve('node_modules/.bin/electron-builder'), [
  '--dir',
  '-c.directories.output=release-go-tv-fresh',
  `-c.extraMetadata.goTvFreshStartId=${id}`,
], { stdio: 'inherit' });
