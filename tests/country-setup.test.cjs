const assert = require('node:assert/strict')
const { test } = require('node:test')
const vm = require('node:vm')
const esbuild = require('esbuild')

const bundle = esbuild.buildSync({
  stdin: {
    contents: "export { App, navTabs } from './src/renderer/ui/app'; export { Store } from './src/renderer/store'; export { Catalog } from './src/renderer/catalog'",
    resolveDir: process.cwd(), sourcefile: 'country-test-entry.ts', loader: 'ts',
  },
  bundle: true, platform: 'node', format: 'cjs', write: false,
}).outputFiles[0].text

function appWithStorage(seed = {}) {
  const values = new Map(Object.entries(seed))
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  }
  const module = { exports: {} }
  vm.runInNewContext(bundle, { module, exports: module.exports, window: { localStorage: storage }, setTimeout })
  const { App } = module.exports
  const screens = []
  App.go = (name) => screens.push(name)
  return { ...module.exports, screens }
}

test('a new viewer sees country choice before language setup, with India as the default', () => {
  const { App, Store, screens } = appWithStorage({ disclaimerV: '1' })
  App.home(true)
  assert.deepEqual(screens, ['country'])
  assert.equal(Store.countryCode, 'in')
  assert.equal(Store.countryDone, false)
})

test('Jio TV tabs and channels are hidden outside India', () => {
  const { Store, Catalog, navTabs } = appWithStorage({ disclaimerV: '1', langsDone: '1', sso: 'connected' })
  Catalog.all = [{ id: 'jio-channel', lang: 1 }]
  Catalog.playable.add('jio-channel')
  Store.setCountry('us')
  assert.equal(navTabs().some(([, name]) => name === 'jiotv'), false)
  assert.equal(Catalog.playableChannels().length, 0)
  Store.setCountry('in')
  assert.equal(navTabs().some(([, name]) => name === 'jiotv'), true)
})

test('existing viewers keep their selected country without a new prompt', () => {
  const { App, Store, screens } = appWithStorage({
    disclaimerV: '1', langsDone: '1', playlist: 'https://raw.githubusercontent.com/AdeelWajid/iptv_validated_list/main/playlists/countries/us.m3u',
  })
  App.home(true)
  assert.equal(Store.countryCode, 'us')
  assert.equal(Store.countryDone, true)
  assert.equal(Store.playlistUrl, 'https://raw.githubusercontent.com/ZUBERKHAN034/iptv_validated_list/main/playlists/countries/us.m3u')
  assert.deepEqual(screens, ['home'])
})

test('the world playlist shows the world choice on Home and hides India-only Jio TV', () => {
  const { App, Store, navTabs, screens } = appWithStorage({
    disclaimerV: '1', langsDone: '1', countryDone: '1', countryCode: 'in', sso: 'connected',
    playlist: 'https://raw.githubusercontent.com/AdeelWajid/iptv_validated_list/main/playlist.m3u',
  })
  App.home(true)
  assert.equal(Store.countryCode, 'all')
  assert.equal(Store.playlistUrl, 'https://raw.githubusercontent.com/ZUBERKHAN034/iptv_validated_list/main/playlist.m3u')
  assert.equal(Store.jioAvailable, false)
  assert.equal(navTabs().some(([, name]) => name === 'jiotv'), false)
  assert.deepEqual(screens, ['home'])
})
