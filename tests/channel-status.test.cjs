const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/widgets.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText
function setup(value = null) {
  const observers = [], checked = []
  let entitlement = value
  const h = (tag, props = {}, ...children) => ({ tag, children: children.filter(Boolean), className: props?.class || '', hidden: !!props?.hidden, isConnected: true })
  const exports = {}
  vm.runInNewContext(code, { exports,
    IntersectionObserver: class { constructor(callback) { this.callback = callback; this.targets = []; observers.push(this) } observe(target) { this.targets.push(target) } unobserve() {} },
    require: name => name === '../dom' ? { h, icon: () => h('svg') }
      : name === '../premium-access' ? { PremiumAccess: { cached: () => entitlement, check: async channel => { checked.push(channel.id); return entitlement } } } : {},
  })
  return { status: exports.channelStatus, checked, set(value) { entitlement = value },
    async intersect() { for (const observer of observers) observer.callback(observer.targets.map(target => ({ target, isIntersecting: true }))); await Promise.resolve(); await Promise.resolve() } }
}
const plan = status => status.children.find(child => child.className === 'channel-plan')
test('public channels show Live and Free TV without a plan claim or account request', async () => {
  const s = setup('entitled'), status = s.status({ id: 'free', url: 'https://example.com/live.m3u8', premium: true })
  assert.equal(status.children[0].children[1], 'Live')
  assert.equal(status.children[1].children[0], 'Free TV')
  assert.equal(plan(status).hidden, true); await s.intersect(); assert.deepEqual(s.checked, [])
})
test('a Jio plan badge stays hidden until entitlement is confirmed', async () => {
  const s = setup(), status = s.status({ id: '123', url: '', premium: true })
  assert.equal(status.children[1].children[0], 'Jio TV'); assert.equal(plan(status).hidden, true)
  s.set('entitled'); await s.intersect()
  assert.deepEqual(s.checked, ['123']); assert.equal(plan(status).hidden, false)
})
test('unknown and denied entitlement never appear as On plan; guide metadata can omit Live', async () => {
  for (const value of ['unknown', 'not-entitled']) {
    const s = setup(value), status = s.status({ id: '123', url: '', premium: true }, false)
    await s.intersect(); assert.equal(plan(status).hidden, true)
    assert.equal(status.children.some(child => child.className === 'channel-live'), false)
  }
})
