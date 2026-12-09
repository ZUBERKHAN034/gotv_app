import { createHash } from 'node:crypto';
import { chmod, copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const version = 'v3.22.0';
const checksums = {
  'darwin-arm64': 'ccec8bfbde5e1a05ac36db1563075a5702f3c72eea56279f4a2630dbfc47d857',
  'darwin-x64': '4142c1ee7515e681633785628b4c4b6ab50fef6e8e68e1c5739d0752a7460edd',
  'linux-arm': '788705cdcdc2cd2e18f621c0f825396c14502513602612fecd2d3f3d7f033f6b',
  'linux-arm64': '360d3eaa692514fba8d6e1b864d769f9cc0a91b56fe5a3ef6dcef0763c31b469',
  'linux-ia32': '7e7e0ae5643fd5d2b1c27a75aad010890f8f1ff45e440bf3f3f701630e9c3fec',
  'linux-x64': 'cbaec3c9a3c04e54b8689a990a49b1dd35b5d20310e69dfd137d54e54652ef34',
  'win32-arm64': 'a9ace6be8280749abcf203aebce671f7e90612c99c52bf7b0f87a20b6af7a95b',
  'win32-ia32': 'f9add306e47181468aea682a754d90020b62a76ce0adc95cdf64463bcd427b89',
  'win32-x64': 'e90b1f7a0a39cc8795ec332b72ed58068616212b51e69a3bbe634b63bb9d543f',
};

const platform = process.env.JIOTV_GO_TARGET_PLATFORM || process.platform;
const arch = process.env.JIOTV_GO_TARGET_ARCH || process.arch;
const key = `${platform}-${arch}`;
const digest = checksums[key];
if (!digest) {
  throw new Error(`No pinned JioTV Go ${version} binary for ${key}. Supported desktop targets: ${Object.keys(checksums).join(', ')}`);
}
if (digest.length !== 64) throw new Error(`Invalid pinned SHA-256 digest for ${key}.`);

const assetPlatform = platform === 'win32' ? 'windows' : platform;
const assetArch = arch === 'x64' ? 'amd64' : arch === 'ia32' ? '386' : arch;
const assetName = `jiotv_go-${assetPlatform}-${assetArch}${platform === 'win32' ? '.exe' : ''}`;
const url = `https://github.com/JioTV-Go/jiotv_go/releases/download/${version}/${assetName}`;
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = path.join(projectRoot, 'build', 'jiotv_go');
const outputPath = path.join(outputDirectory, platform === 'win32' ? 'jiotv_go.exe' : 'jiotv_go');
let bytes;
try {
  const cached = await readFile(outputPath);
  if (createHash('sha256').update(cached).digest('hex') === digest) bytes = cached;
} catch {
  // No cached binary; fetch the pinned official release asset below.
}
if (!bytes) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) throw new Error(`Official JioTV Go download failed: HTTP ${response.status}`);
  bytes = Buffer.from(await response.arrayBuffer());
  const actualDigest = createHash('sha256').update(bytes).digest('hex');
  if (actualDigest !== digest) {
    throw new Error(`JioTV Go SHA-256 verification failed for ${assetName}; refusing to package it.`);
  }
  await rm(outputDirectory, { recursive: true, force: true });
  await mkdir(outputDirectory, { recursive: true });
  await writeFile(outputPath, bytes, { mode: 0o755 });
  if (platform !== 'win32') await chmod(outputPath, 0o755);
}
await writeFile(path.join(outputDirectory, 'NOTICE.txt'), [
  `JioTV Go ${version} official prebuilt binary`,
  `Asset: ${assetName}`,
  `Source: ${url}`,
  `SHA-256: ${digest}`,
  'Upstream repository states its source is licensed under Creative Commons Attribution 4.0 International (CC BY 4.0): https://creativecommons.org/licenses/by/4.0/.',
  'Confirm the release executable is covered by the same license and retain required attribution before redistribution.',
  '',
].join('\n'));
await copyFile(path.join(projectRoot, 'licenses', 'jiotv-go-CC-BY-4.0.txt'), path.join(outputDirectory, 'LICENSE.txt'));

console.log(`Prepared official JioTV Go ${version} for ${key}; SHA-256 verified (${digest}).`);
