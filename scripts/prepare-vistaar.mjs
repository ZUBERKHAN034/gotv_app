import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const source = path.join(root, 'vendor/vistaar/web/src');
const output = path.join(root, 'renderer');
const overrides = path.join(root, 'desktop/renderer-overrides');

rmSync(output, { recursive: true, force: true });
mkdirSync(output, { recursive: true });
cpSync(source, path.join(output, 'src'), { recursive: true });
cpSync(path.join(overrides, 'src'), path.join(output, 'src'), { recursive: true, force: true });
cpSync(path.join(root, 'vendor/vistaar/LICENSE'), path.join(output, 'Vistaar-LICENSE.txt'));

// Vistaar owns UI/preferences; the desktop owns Jio authentication in JioTV Go.
const storePath = path.join(output, 'src/store.ts');
let store = readFileSync(storePath, 'utf8');
store = store.replace("get loggedIn() { return this.sso !== '' },", "get loggedIn() { return this.sso !== '' || get('desktopJioConnected') === '1' },");
store = store.replace("clear() { del('sso'); del('auth'); del('refresh') },", "clear() { del('sso'); del('auth'); del('refresh'); del('desktopJioConnected') },");
if (!store.includes("get('desktopJioConnected') === '1'")) throw new Error('Vistaar Store integration patch did not apply');
writeFileSync(storePath, store);

const platformPath = path.join(output, 'src/platform.ts');
let platform = readFileSync(platformPath, 'utf8');
platform = platform.replace("get name(): string { return this.isTizen ? 'Samsung Tizen' : this.isWebOS ? 'LG webOS' : 'Browser' },", "get name(): string { return 'Electron Desktop' },");
writeFileSync(platformPath, platform);

let html = readFileSync(path.join(source, 'index.html'), 'utf8');
html = html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data: https: http:; connect-src \'self\' https: http:; media-src \'self\' data: blob: https: http:; frame-src http://127.0.0.1:5001;">');
html = html.replace('</head>', '<link rel="stylesheet" href="desktop.css"></head>');
html = html.replace('width=1920, height=1080', 'width=device-width, initial-scale=1');
writeFileSync(path.join(output, 'index.html'), html);
cpSync(path.join(source, 'theme.css'), path.join(output, 'theme.css'));
writeFileSync(path.join(output, 'desktop.css'), `
.screen.player iframe.jio-player{position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;z-index:1}
.screen.player video{z-index:0}
.screen.player .hud,.screen.player .panel,.screen.player .errcard,.screen.player>div:not(.jio-player){z-index:2}
.desktop-login-frame{position:absolute;left:920px;top:90px;width:860px;height:900px;border:1px solid rgba(255,255,255,.12);border-radius:24px;background:#101318}
.desktop-login-note{position:absolute;left:96px;top:260px;width:720px;color:var(--text2);font-size:24px;line-height:1.4}
.desktop-login-actions{position:absolute;left:96px;top:590px;display:flex;gap:14px}
.desktop-login-error{position:absolute;left:96px;top:690px;width:740px;color:var(--amber);font-size:20px;white-space:pre-line}
`);
