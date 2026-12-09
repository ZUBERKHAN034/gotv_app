import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const token = (process.env.IPINFO_TOKEN || '').trim();
if (token && !/^[a-z0-9]{8,128}$/i.test(token)) throw new Error('IPINFO_TOKEN is invalid');

const buildDirectory = path.join(process.cwd(), 'build');
mkdirSync(buildDirectory, { recursive: true });
writeFileSync(path.join(buildDirectory, 'ipinfo-token'), token, { mode: 0o600 });
