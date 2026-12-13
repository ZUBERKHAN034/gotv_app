const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const compile = path => ts.transpileModule(fs.readFileSync(path, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
const access = {}
vm.runInNewContext(compile('src/renderer/channel-access.ts'), { exports: access })
const code = compile('src/renderer/ui/widgets.ts')
function setup(value = null, match = false, loaded = true) {
  const observers = [], checked = []
  let entitlement = value, freeMatch = match
  const free = { loadedUrl: loaded ? 'playlist' : '', loading: !loaded }
  const h = (tag, props = {}, ...children) => ({ tag, children: children.filter(Boolean), className: props?.class || '', hidden: !!props?.hidden, isConnected: true, dataset: {},
    replaceChildren(...children) { this.children = children }, setAttribute(key, value) { this[key] = value } })
  const exports = {}
  vm.runInNewContext(code, { exports,
    IntersectionObserver: class { constructor(callback) { this.callback = callback; this.targets = []; observers.push(this) } observe(target) { this.targets.push(target) } unobserve() {} },
    require: name => name === '../dom' ? { h, icon: name => ({ glyph: name }) }
      : name === '../channel-access' ? access
      : name === '../catalog' ? { Catalog: { freeTwinOf: () => freeMatch ? { url: 'https://example.com/live.m3u8' } : null } }
      : name === '../free' ? { Free: free }
      : name === '../premium-access' ? { PremiumAccess: { cached: () => entitlement, check: async channel => { checked.push(channel.id); return entitlement } } } : {},
  })
  return { ...exports, checked, free, set(value) { entitlement = value }, match(value) { freeMatch = value },
    async intersect() { for (const observer of observers) observer.callback(observer.targets.map(target => ({ target, isIntersecting: true }))); await Promise.resolve(); await Promise.resolve() } }
}
const premium = { id: '123', url: '', premium: true }
const plan = status => status.children.find(child => child.className === 'channel-plan')
const text = el => typeof el === 'string' ? el : (el.children || []).map(text).join(' ')
const glyphs = el => el.glyph ? [el.glyph] : (el.children || []).flatMap(glyphs)
test('public channels show a play route without claiming premium or checking a Jio plan', async () => {
  const s = setup('entitled'), status = s.channelStatus({ id: 'free', url: 'https://example.com/live.m3u8', premium: true })
  assert.match(text(status), /Live.*Go TV/)
  assert.equal(plan(status).hidden, true)
  assert.deepEqual(glyphs(status), ['play'])
  await s.intersect(); assert.deepEqual(s.checked, [])
})
test('premium access starts neutral and changes to playable after confirmation', async () => {
  const s = setup(), status = s.channelStatus(premium)
  assert.equal(plan(status).dataset.access, 'unknown')
  assert.deepEqual(glyphs(plan(status)), ['crown', 'info'])
  s.set('entitled'); await s.intersect()
  assert.deepEqual(s.checked, ['123'])
  assert.equal(plan(status).dataset.access, 'included')
  assert.deepEqual(glyphs(plan(status)), ['crown', 'play'])
})
test('a Go TV match keeps a denied premium channel playable in both hero and cards', async () => {
  const s = setup('not-entitled', true), status = s.channelStatus(premium), hero = s.premiumBadge(premium)
  await s.intersect()
  for (const badge of [plan(status), hero]) {
    assert.equal(badge.dataset.access, 'go-tv')
    assert.deepEqual(glyphs(badge), ['crown', 'play'])
    assert.match(text(badge), /Premium.*Go TV/)
    assert.doesNotMatch(text(badge), /Not on plan|On plan/)
  }
})
test('confirmed denial locks only after the Go TV catalogue has loaded without a match', () => {
  const s = setup('not-entitled', false, false), status = s.channelStatus(premium, false)
  assert.equal(plan(status).dataset.access, 'unknown')
  assert.equal(status.children.some(child => child.className === 'channel-live'), false)
  s.free.loading = false; s.free.loadedUrl = 'playlist'
  s.refreshPremiumBadges({ querySelectorAll: () => [status] })
  assert.equal(plan(status).dataset.access, 'locked')
  assert.deepEqual(glyphs(plan(status)), ['crown', 'lock'])
  s.match(true); s.refreshPremiumBadges({ querySelectorAll: () => [status] })
  assert.equal(plan(status).dataset.access, 'go-tv')
})
test('unknown access stays neutral and entitled Jio playback takes priority over an alternative', () => {
  assert.equal(access.channelAccess(premium, 'unknown', false).state, 'unknown')
  assert.equal(access.channelAccess(premium, 'unknown', true).state, 'go-tv')
  assert.equal(access.channelAccess(premium, 'entitled', true).state, 'included')
})
