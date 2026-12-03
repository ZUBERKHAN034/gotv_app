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

// Vistaar uses a fixed 16:9 canvas. On desktop fullscreen, scale both axes to
// the actual viewport so non-16:9 displays do not leave a black footer band.
const mainPath = path.join(output, 'src/main.ts');
let main = readFileSync(mainPath, 'utf8');
main = main.replace("  const k = Math.min(window.innerWidth / 1920, window.innerHeight / 1080)\n  app.style.transformOrigin = '0 0'; app.style.transform = k === 1 ? '' : 'scale(' + k + ')'", "  const scaleX = window.innerWidth / 1920\n  const scaleY = window.innerHeight / 1080\n  app.style.transformOrigin = '0 0'; app.style.transform = scaleX === 1 && scaleY === 1 ? '' : `scale(${scaleX}, ${scaleY})`");
if (!main.includes('const scaleY = window.innerHeight / 1080')) throw new Error('Desktop fullscreen canvas sizing patch did not apply');
writeFileSync(mainPath, main);

const appUiPath = path.join(output, 'src/ui/app.ts');
let appUi = readFileSync(appUiPath, 'utf8');
appUi = appUi.replace("const ap = hh >= 12 ? 'pm' : 'am'; hh = hh % 12 || 12; clock.textContent = hh + ':' + ('0' + d.getMinutes()).slice(-2) + ' ' + ap", "const ap = hh >= 12 ? 'PM' : 'AM'; hh = hh % 12 || 12; clock.textContent = hh + ':' + ('0' + d.getMinutes()).slice(-2) + ' ' + ap");
if (!appUi.includes("hh >= 12 ? 'PM' : 'AM'")) throw new Error('Desktop clock casing patch did not apply');
writeFileSync(appUiPath, appUi);

// Keep Vistaar's spatial arrow navigation, but use desktop interaction modality
// so mouse focus does not look like a TV remote's oversized selection state.
const focusPath = path.join(output, 'src/nav/focus.ts');
let focus = readFileSync(focusPath, 'utf8');
focus = focus.replace("  document.addEventListener('keydown', (e) => {\n    const a = keyAction(e.keyCode)", "  document.addEventListener('keydown', (e) => {\n    if (document.documentElement.classList.contains('desktop-ui') && e.target instanceof HTMLElement && e.target.matches('input, textarea, select, [contenteditable=\"true\"]') && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Enter'].includes(e.key)) return\n    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') { document.documentElement.classList.add('keyboard-nav'); document.documentElement.classList.remove('pointer-nav') }\n    const a = keyAction(e.keyCode)");
focus = focus.replace("  document.addEventListener('keyup', (e) => {\n    const a = keyAction(e.keyCode)", "  document.addEventListener('keyup', (e) => {\n    if (document.documentElement.classList.contains('desktop-ui') && e.key === 'Enter' && e.target instanceof HTMLElement && e.target.matches('input, textarea, select, [contenteditable=\"true\"]')) return\n    const a = keyAction(e.keyCode)");
focus = focus.replace("if (!e.repeat) { held = false; holdTimer = window.setTimeout(() => { held = true; if (current) current.dispatchEvent(new CustomEvent('vhold')) }, 600) }", "if (!document.documentElement.classList.contains('desktop-ui') && !e.repeat) { held = false; holdTimer = window.setTimeout(() => { held = true; if (current) current.dispatchEvent(new CustomEvent('vhold')) }, 600) }");
focus = focus.replace("  // Magic Remote pointer: hovering focuses, clicking activates (click is native).\n  document.addEventListener('mouseover',", "  // Desktop pointer hover focuses items; native click handlers activate them.\n  document.addEventListener('pointermove', () => { document.documentElement.classList.add('pointer-nav'); document.documentElement.classList.remove('keyboard-nav') }, { passive: true });\n  document.addEventListener('mouseover',");
focus = focus.replace("keyHandler(action, e))) move(dir)", "keyHandler(action, new KeyboardEvent('keydown', { key: dir === 'down' ? 'ArrowDown' : 'ArrowUp' })))) move(dir)");
focus = focus.replace(/  document\.addEventListener\('mouseover', \(e\) => \{[\s\S]*?\n  \}\)/, `  // Pointer hover never moves focus. Wheel gestures navigate vertically when the content has no native scroller.\n  let wheelRemainder = 0, wheelDirection = 0\n  document.addEventListener('wheel', (e) => {\n    const target = e.target instanceof Element ? e.target : null\n    if (!target || target.closest('.screen.player')) return\n    const nativeScroller = target.closest('.cats, .fbox, .grid, .set-main') as HTMLElement | null\n    if (nativeScroller && nativeScroller.scrollHeight > nativeScroller.clientHeight) return\n    const dir: Dir = e.deltaY > 0 ? 'down' : 'up'\n    const sign = dir === 'down' ? 1 : -1\n    if (wheelDirection !== sign) wheelRemainder = 0\n    wheelDirection = sign\n    wheelRemainder += Math.abs(e.deltaY)\n    e.preventDefault()\n    while (wheelRemainder >= 56) {\n      const action: Action = { type: 'dir', dir }\n      if (!(keyHandler && keyHandler(action, new KeyboardEvent('keydown', { key: dir === 'down' ? 'ArrowDown' : 'ArrowUp' })))) move(dir)\n      wheelRemainder -= 56\n    }\n  }, { passive: false })`);
focus = focus.replace('  let wheelRemainder = 0, wheelDirection = 0', '  let wheelRemainder = 0, wheelDirection = 0, wheelTimer = 0, lastWheelStep = 0');
focus = focus.replace(`  document.addEventListener('wheel', (e) => {\n    const target = e.target instanceof Element ? e.target : null\n    if (!target || target.closest('.screen.player')) return\n    const nativeScroller = target.closest('.cats, .fbox, .grid, .set-main') as HTMLElement | null\n    if (nativeScroller && nativeScroller.scrollHeight > nativeScroller.clientHeight) return\n    const dir: Dir = e.deltaY > 0 ? 'down' : 'up'\n    const sign = dir === 'down' ? 1 : -1\n    if (wheelDirection !== sign) wheelRemainder = 0\n    wheelDirection = sign\n    wheelRemainder += Math.abs(e.deltaY)\n    e.preventDefault()\n    while (wheelRemainder >= 56) {\n      const action: Action = { type: 'dir', dir }\n      if (!(keyHandler && keyHandler(action, new KeyboardEvent('keydown', { key: dir === 'down' ? 'ArrowDown' : 'ArrowUp' })))) move(dir)\n      wheelRemainder -= 56\n    }\n  }, { passive: false })`, `  const flushWheel = () => {\n    wheelTimer = 0\n    if (wheelRemainder < 90) return\n    const delay = Math.max(0, 135 - (Date.now() - lastWheelStep))\n    if (delay) { wheelTimer = window.setTimeout(flushWheel, delay); return }\n    const action: Action = { type: 'dir', dir: wheelDirection > 0 ? 'down' : 'up' }\n    if (!(keyHandler && keyHandler(action, new KeyboardEvent('keydown', { key: action.dir === 'down' ? 'ArrowDown' : 'ArrowUp' })))) move(action.dir)\n    wheelRemainder -= 90\n    lastWheelStep = Date.now()\n    if (wheelRemainder >= 90) wheelTimer = window.setTimeout(flushWheel, 135)\n  }\n  document.addEventListener('wheel', (e) => {\n    const target = e.target instanceof Element ? e.target : null\n    if (!target || target.closest('.screen.player')) return\n    const nativeScroller = target.closest('.cats, .fbox, .grid, .set-main') as HTMLElement | null\n    if (nativeScroller && nativeScroller.scrollHeight > nativeScroller.clientHeight) return\n    const sign = e.deltaY > 0 ? 1 : -1\n    if (wheelDirection !== sign) wheelRemainder = 0\n    wheelDirection = sign\n    wheelRemainder = Math.min(360, wheelRemainder + Math.abs(e.deltaY))\n    e.preventDefault()\n    if (!wheelTimer) wheelTimer = window.setTimeout(flushWheel, 24)\n  }, { passive: false })`);
focus = focus.replace(/  let wheelRemainder = 0,[\s\S]*?  \}, \{ passive: false \}\)/, '  // Pointer hover never changes keyboard focus; scroll areas handle wheel input directly.');
if (!focus.includes("classList.add('keyboard-nav')") || !focus.includes("classList.add('pointer-nav')") || !focus.includes("!document.documentElement.classList.contains('desktop-ui')") || focus.includes("setFocus(el)") || focus.includes("addEventListener('wheel'")) throw new Error('Desktop navigation patch did not apply');
writeFileSync(focusPath, focus);

const widgetsPath = path.join(output, 'src/ui/widgets.ts');
let widgets = readFileSync(widgetsPath, 'utf8');
widgets = widgets.replace("export const liveBadge = () => h('span', { class: 'live' }, 'LIVE')", "export const liveBadge = () => h('span', { class: 'live' }, 'LIVE')\nexport const sourceBadge = (ch: Channel) => h('span', { class: 'source-badge ' + (ch.url ? 'free-source' : 'jio-source') }, ch.url ? 'Free TV' : 'Jio TV')");
widgets = widgets.replace("h('div', { class: 'shade' }), h('div', { class: 'tl' }, liveBadge()), star,", "h('div', { class: 'shade' }), h('div', { class: 'card-badges' }, liveBadge(), sourceBadge(ch)), star,");
widgets = widgets.replace("const ap = hh >= 12 ? 'pm' : 'am'; hh = hh % 12 || 12; return hh + ':' + (m < 10 ? '0' : '') + m + ' ' + ap", "const ap = hh >= 12 ? 'PM' : 'AM'; hh = hh % 12 || 12; return hh + ':' + (m < 10 ? '0' : '') + m + ' ' + ap");
widgets = widgets.replace("    this.el = h('div', { class: 'list' }, this.inner)\n", "    this.el = h('div', { class: 'list' }, this.inner)\n    this.el.addEventListener('wheel', (e) => { e.preventDefault(); this.scrollBy(e.deltaY) }, { passive: false })\n");
widgets = widgets.replace("  private draw() {", "  private scrollBy(delta: number) {\n    const hasFocus = !!focused() && this.el.contains(focused()!)\n    const max = Math.max(0, this.items.length * this.o.rowH - this.viewH)\n    this.offset = Math.max(0, Math.min(max, this.offset + delta))\n    this.inner.style.transform = `translateY(${-this.offset}px)`\n    this.draw()\n    const visibleIndex = Math.max(0, Math.min(this.items.length - 1, Math.floor(this.offset / this.o.rowH)))\n    if (hasFocus && this.items.length) this.focusIndex(visibleIndex, false)\n  }\n\n  private draw() {");
if (!widgets.includes("this.el.addEventListener('wheel'") || !widgets.includes('private scrollBy(delta: number)') || !widgets.includes('sourceBadge(ch)') || !widgets.includes("? 'Free TV' : 'Jio TV'")) throw new Error('Desktop channel card patch did not apply');
writeFileSync(widgetsPath, widgets);

const guidePath = path.join(output, 'src/ui/guide.ts');
let guide = readFileSync(guidePath, 'utf8');
guide = guide.replace("  const grid = h('div', { class: 'ggrid' })", "  const grid = h('div', { class: 'ggrid' })\n  let wheelPixels = 0\n  grid.addEventListener('wheel', (e) => {\n    e.preventDefault()\n    wheelPixels += e.deltaY\n    const rowsToMove = Math.trunc(wheelPixels / ROW_STEP)\n    if (!rowsToMove) return\n    wheelPixels -= rowsToMove * ROW_STEP\n    top = Math.max(0, Math.min(Math.max(0, channels.length - ROWS), top + rowsToMove))\n    drawRows()\n  }, { passive: false })");
guide = guide.replace(".replace(' pm', '').replace(' am', '')", ".replace(/ (AM|PM)$/, '')");
if (!guide.includes('let wheelPixels = 0') || !guide.includes('top + rowsToMove')) throw new Error('Desktop guide scrolling patch did not apply');
writeFileSync(guidePath, guide);

const homePath = path.join(output, 'src/ui/home.ts');
let home = readFileSync(homePath, 'utf8');
home = home.replace("const rows = h('div', { style: { position: 'absolute', left: '0', top: '790px', width: '1920px' } })", "const rows = h('div', { style: { position: 'relative', left: '0', top: '0', width: '1920px', marginTop: '40px' } })");
if (!home.includes("position: 'relative', left: '0', top: '0'")) throw new Error('Desktop home scroll layout patch did not apply');
home = home.replace("const col = h('div', { class: 'hcol', style: { paddingTop: '0' } }", "const col = h('div', { class: 'hcol', style: { paddingTop: '140px' } }");
if (!home.includes("paddingTop: '140px'")) throw new Error('Desktop home header spacing patch did not apply');
home = home.replace("    const x = cd.offsetLeft\n    st.style.transition = 'transform .2s'; st.style.transform = `translateX(${-Math.max(0, x - 96 - 400)}px)`\n    const sec = st.parentElement as HTMLElement\n    const y = sec.offsetTop + 790\n    col.style.transform = `translateY(${-Math.max(0, y - 150)}px)`\n    setHeader(true)", "    const x = cd.offsetLeft\n    const sec = st.parentElement as HTMLElement\n    if (document.documentElement.classList.contains('desktop-ui')) {\n      st.scrollTo({ left: Math.max(0, x - (st.clientWidth - cd.clientWidth) / 2), behavior: 'smooth' })\n      const y = sec.getBoundingClientRect().top - scroll.getBoundingClientRect().top + scroll.scrollTop\n      scroll.scrollTo({ top: Math.max(0, y - 150), behavior: 'smooth' })\n      setHeader(false)\n      return\n    }\n    st.style.transition = 'transform .2s'; st.style.transform = `translateX(${-Math.max(0, x - 96 - 400)}px)`\n    const y = sec.offsetTop + 790\n    col.style.transform = `translateY(${-Math.max(0, y - 150)}px)`\n    setHeader(true)");
if (!home.includes("st.scrollTo({ left:") || !home.includes("scroll.scrollTo({ top:")) throw new Error('Desktop home carousel behavior patch did not apply');
writeFileSync(homePath, home);

let html = readFileSync(path.join(source, 'index.html'), 'utf8');
html = html.replace('<html', '<html class="desktop-ui pointer-nav"');
html = html.replace('<head>', '<head><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; img-src \'self\' data: https: http:; connect-src \'self\' https: http:; media-src \'self\' data: blob: https: http:; frame-src http://127.0.0.1:5001;">');
html = html.replace('</head>', '<link rel="stylesheet" href="desktop.css"></head>');
html = html.replace('width=1920, height=1080', 'width=device-width, initial-scale=1');
writeFileSync(path.join(output, 'index.html'), html);
cpSync(path.join(source, 'theme.css'), path.join(output, 'theme.css'));
writeFileSync(path.join(output, 'desktop.css'), `
.screen.player iframe.jio-player{position:absolute;inset:0;width:100%;height:100%;border:0;background:#000;z-index:1}
.screen.player video{z-index:0}
.screen.player video{transition:opacity .35s ease}
.screen.player .hud,.screen.player .panel,.screen.player .errcard,.screen.player>div:not(.jio-player){z-index:2}
.screen.player .fallback-toast{position:absolute;left:50%;bottom:48px;max-width:min(780px,80vw);padding:14px 22px;border:1px solid rgba(255,255,255,.14);border-radius:22px;background:rgba(18,21,27,.9);color:#f5f6f8;font-size:18px;font-weight:500;text-align:center;box-shadow:0 12px 36px rgba(0,0,0,.32);opacity:0;transform:translate(-50%,12px);transition:opacity .28s ease,transform .28s ease;pointer-events:none;z-index:10}
.screen.player .fallback-toast.visible{opacity:1;transform:translate(-50%,0)}
.desktop-login-actions{display:flex;gap:14px;margin-top:30px}
.desktop-login-error{min-height:28px;margin-top:14px;color:var(--amber);font-size:18px;white-space:pre-line}
html.desktop-ui [data-f]{cursor:pointer;transition:background-color .12s ease,border-color .12s ease,outline-color .12s ease}
html.desktop-ui [data-f]:hover{outline:2px solid rgba(90,169,255,.72);outline-offset:2px;z-index:3}
html.desktop-ui .cats,html.desktop-ui .fbox,html.desktop-ui .grid,html.desktop-ui .set-main{overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.24) transparent}
html.desktop-ui .cats,html.desktop-ui .fbox,html.desktop-ui .grid,html.desktop-ui .set-main{scroll-behavior:smooth}
html.desktop-ui .list .inner{transition:transform 160ms cubic-bezier(.2,.7,.2,1)}
html.desktop-ui .hscroll{overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain;scroll-behavior:smooth;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.24) transparent}
html.desktop-ui .hcol{position:relative;height:auto;padding-top:140px;padding-bottom:80px;transform:none!important;transition:none}
html.desktop-ui .hcol .hero{position:relative;left:96px;top:0}
html.desktop-ui .hero .big{font-size:64px;line-height:1.08;margin-top:14px}
html.desktop-ui .hero .hs{font-size:22px;margin-top:6px}
html.desktop-ui .hero .until{margin-top:14px;font-size:20px}
html.desktop-ui .hero .hd{font-size:20px;line-height:1.25;margin-top:14px}
html.desktop-ui .hero .ht{margin-top:14px}
html.desktop-ui .hero .hb{margin-top:20px}
html.desktop-ui .hero .hb .btn{height:60px;font-size:21px;margin-right:16px}
html.desktop-ui .hscroll .strip{overflow-x:auto;overflow-y:hidden;transform:none!important;transition:none!important;scroll-behavior:auto;overscroll-behavior-x:contain;scrollbar-width:none}
html.desktop-ui .hscroll .strip::-webkit-scrollbar{display:none}
.card-badges{position:absolute;left:16px;top:16px;display:flex;align-items:center;gap:8px;z-index:2}
.source-badge{display:inline-flex;align-items:center;height:30px;padding:0 9px;border:1px solid rgba(255,255,255,.18);border-radius:7px;background:rgba(7,8,10,.72);color:#fff;font-size:13px;font-weight:700;letter-spacing:.02em;white-space:nowrap}
.source-badge.free-source{border-color:rgba(103,214,151,.5)}
.source-badge.jio-source{border-color:rgba(90,169,255,.55)}
html.desktop-ui .row .source-badge{margin-left:8px;flex:none}
html.desktop-ui .ggrid .grow{transition:top 140ms ease-out}
.desktop-login-intro{top:310px;width:720px}
.desktop-login-panel{position:absolute;right:96px;top:110px;width:820px;min-height:820px;padding:54px 56px;border:1px solid var(--hair);border-radius:32px;background:rgba(14,16,20,.92);box-shadow:0 28px 90px rgba(0,0,0,.35)}
.desktop-login-title{font-size:40px;font-weight:600;letter-spacing:-.02em}
.desktop-login-copy{font-size:21px;line-height:1.4;color:var(--text2);margin:12px 0 38px}
.desktop-login-label{display:block;font-size:20px;font-weight:500;color:var(--muted);margin:18px 0 10px}
.desktop-login-input{width:100%;height:68px;padding:0 20px;border:1px solid rgba(255,255,255,.14);border-radius:14px;background:var(--surface);color:var(--text);font-family:inherit;font-size:22px;outline:none}
.desktop-login-input:focus{border-color:var(--accent);box-shadow:0 0 0 3px rgba(90,169,255,.2)}
.desktop-login-message{font-size:18px;color:var(--muted);margin-top:14px;min-height:26px}
.desktop-otp-section{margin-top:24px}
.desktop-login-panel .bigbtn{height:64px;padding:0 24px;flex:1;border:0;cursor:pointer}
.desktop-login-panel .bigbtn:disabled{opacity:.5;cursor:default}
.desktop-login-panel>.bigbtn{margin-top:14px;width:100%}
.desktop-login-privacy{font-size:16px;line-height:1.4;color:var(--dim);margin-top:34px}
html.desktop-ui.keyboard-nav [data-f].focus{outline:2px solid var(--accent);outline-offset:3px;transform:none!important;box-shadow:none!important;z-index:3}
html.desktop-ui.pointer-nav [data-f].focus{outline:none;transform:none!important;box-shadow:none!important}
html.desktop-ui .focus.pill{background:transparent!important;color:var(--muted)!important}
html.desktop-ui .focus.pill.on{background:var(--sel)!important;color:var(--text)!important}
html.desktop-ui .focus.row{background:transparent!important;color:var(--text)!important}
html.desktop-ui .focus.key,html.desktop-ui .focus.srow,html.desktop-ui .focus.sitem,html.desktop-ui .focus.popt{background:var(--surface)!important;color:var(--text)!important}
html.desktop-ui .focus.btn,html.desktop-ui .focus.bigbtn{background:var(--fill)!important;color:var(--text)!important}
html.desktop-ui .focus.cat{background:transparent!important;color:var(--muted)!important}
html.desktop-ui .focus.cat.on,html.desktop-ui .focus.chip.on,html.desktop-ui .focus.tab.on{background:var(--sel)!important;color:var(--text)!important}
html.desktop-ui .focus.chip,html.desktop-ui .focus.tab{background:var(--surface)!important;color:var(--text)!important}
html.desktop-ui .focus.circle{background:var(--glass)!important;color:var(--muted)!important}
html.desktop-ui .focus.card,html.desktop-ui .focus.fcard{background:transparent!important;border-color:transparent!important}
html.desktop-ui .focus.gblk{background:var(--surface)!important}
html.desktop-ui .focus.gblk .gt{color:var(--text)!important}
html.desktop-ui .focus.gblk .gs{color:var(--muted)!important}
html.desktop-ui .focus .p,html.desktop-ui .focus .s,html.desktop-ui .focus .a,html.desktop-ui .focus .m{color:inherit!important}
`);
