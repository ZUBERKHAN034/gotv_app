const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/channel-browser.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText

function setup(indexReady = true) {
  const nodes = [], stored = { liveByGenre: '0' }, exports = {}
  let choose, requested = 0, finish, updates = 0
  const channels = [
    { id: 'a', name: 'One', url: 'a', lang: -1, languages: ['English', 'Hindi', 'Hindi'] },
    { id: 'b', name: 'Two', url: 'b', lang: -2, languages: ['Hindi'] },
    { id: 'c', name: 'Three', url: 'c', lang: -1 },
  ]
  const h = (tag, props, ...children) => {
    const n = { tag, props: props || {}, children: children.filter(Boolean), scrollTop: 0,
      addEventListener() {}, setAttribute(k, v) { this.props[k] = v }, getAttribute(k) { return this.props[k] },
      appendChild(c) { this.children.push(c) }, classList: { add() {} } }
    nodes.push(n); return n
  }
  const free = { channels, cats: ['News', 'Movies'], catName: n => ['News', 'Movies'][-n - 1],
    loadedUrl: 'playlist', loadedRequestUrl: 'playlist', channelLanguages: new Map(),
    languageForUrl: indexReady ? 'playlist' : '', languageLoading: false, languageError: '',
    loadCountryLanguages(done) { requested++; this.languageLoading = true; done(); return new Promise(resolve => {
      finish = () => { this.channelLanguages.set('c', ['French']); this.languageForUrl = this.loadedUrl; this.languageLoading = false; done(); resolve() }
    }) },
  }
  const catalog = { freeChannels: () => free.channels, playableChannels: () => [], start() {}, onChange: null }
  vm.runInNewContext(code, { exports, IntersectionObserver: class { observe() {} disconnect() {} }, require(name) {
    switch (name) {
      case '../catalog': return { Catalog: catalog }
      case '../dom': return { h, clear: n => { n.children = [] } }
      case '../free': return { Free: free }
      case '../store': return { Store: { str: k => stored[k] || '', put: (k, v) => { stored[k] = v }, playlistUrl: 'playlist' } }
      case '../types': return { GENRES: [] }
      case '../nav/focus': return { focused() {}, focusFirst() {}, setFocus() {} }
      case './app': return { App: {}, makeHeader: () => ({ el: h('header'), update: () => { updates++ } }) }
      case './widgets': return { channelCard: c => h('card', { id: c.id }), langName: String, refreshPremiumBadges() {} }
      case './glass': return { glassSegments: (label, value, options, onChange) => { choose = onChange; return h('tabs', { value }) } }
      case './reorder': return { Order: { arrange: list => list } }
      case './card-preview': return { stopCardPreview() {} }
      default: throw new Error(name)
    }
  } })
  const screen = exports.channelBrowserScreen('free'); screen.mount()
  const find = cls => nodes.find(n => n.props.class === cls)
  const rail = find('channel-browser-categories'), grid = find('channel-grid')
  return { screen, free, stored, choose, grid, rail, finish: () => finish(),
    counts: () => Object.fromEntries(rail.children.map(n => [n.props['data-category'], n.children[1].children[0]])),
    select: key => rail.children.find(n => n.props['data-category'] === key).props.onclick(),
    refresh: () => catalog.onChange(), requested: () => requested, updates: () => updates }
}

test('Go TV groups multilingual channels in each language without duplicating All channels', () => {
  const s = setup()
  assert.equal(s.counts().News, 2)
  s.choose('language')
  assert.deepEqual(s.counts(), { '*': 3, Hindi: 2, English: 1, 'Other languages': 1 })
  s.select('Hindi'); assert.deepEqual(s.grid.children.map(n => n.props.id), ['a', 'b'])
  s.select('English'); assert.deepEqual(s.grid.children.map(n => n.props.id), ['a'])
  s.select('Other languages'); assert.deepEqual(s.grid.children.map(n => n.props.id), ['c'])
  assert.equal(s.stored.freeByGenre, '0')
  s.choose('genre')
  assert.equal(s.counts().Movies, 1)
  assert.equal(s.stored.freeByGenre, '1')
  assert.equal(s.stored.liveByGenre, '0', 'Jio grouping preference stays independent')
})

test('Go TV loads missing language metadata once and refreshes groups when it arrives', async () => {
  const s = setup(false)
  s.choose('language'); s.refresh(); s.refresh()
  assert.equal(s.requested(), 1)
  assert.equal(s.counts()['Other languages'], 1)
  s.finish(); await Promise.resolve()
  assert.equal(s.counts().French, 1)
  assert.equal(s.counts()['Other languages'], undefined)
  s.select('French'); assert.deepEqual(s.grid.children.map(n => n.props.id), ['c'])
})

test('late language results do not update an unmounted browser', async () => {
  const s = setup(false); s.choose('language'); s.screen.unmount()
  const updates = s.updates(); s.finish(); await Promise.resolve()
  assert.equal(s.updates(), updates)
})
