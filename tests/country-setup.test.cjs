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
  vm.runInNewContext(bundle, { module, exports: module.exports, window: { localStorage: storage }, process: { env: { NODE_ENV: 'production' } }, setTimeout, clearTimeout, performance, console })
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

test('Guest Mode hides a retained Jio session and switching back restores access', () => {
  const { Store, Catalog, navTabs } = appWithStorage({ countryCode: 'in', desktopJioConnected: '1', jioGuestMode: '1' })
  Catalog.all = [{ id: 'jio-channel', lang: 1 }]
  Catalog.playable.add('jio-channel')
  assert.equal(Store.jioConnected, true)
  assert.equal(Store.loggedIn, false)
  assert.equal(navTabs().some(([, name]) => name === 'jiotv'), false)
  assert.equal(Catalog.playableChannels().length, 0)
  Store.put('jioGuestMode', '0')
  assert.equal(Store.loggedIn, true)
  assert.equal(navTabs().some(([, name]) => name === 'jiotv'), true)
  assert.equal(Catalog.playableChannels().length, 1)
})

test('signing out clears the displayed identity and retained guest session', () => {
  const { Store } = appWithStorage({ desktopJioConnected: '1', jioGuestMode: '1', jioProfile: '{"phone":"9999990000"}' })
  Store.clear()
  assert.equal(Store.jioConnected, false)
  assert.equal(Store.str('jioProfile'), '')
  assert.equal(Store.str('jioGuestMode'), '')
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

test('the local display name persists across Guest, Jio, sign-out and country changes', () => {
  const { Store } = appWithStorage({ desktopJioConnected: '1', jioProfile: '{"name":"Provider name"}' })
  Store.displayName = '  Zuber   Khan  '
  assert.equal(Store.displayName, 'Zuber Khan')
  Store.put('jioGuestMode', '1')
  assert.equal(Store.displayName, 'Zuber Khan')
  Store.setCountry('fr')
  Store.clear()
  assert.equal(Store.displayName, 'Zuber Khan')
  assert.equal(Store.jioConnected, false)
})

test('the display name supports Unicode and stays within the onboarding limit', () => {
  const { Store } = appWithStorage()
  Store.displayName = '  जुबेर खान  '
  assert.equal(Store.displayName, 'जुबेर खान')
  Store.displayName = 'A'.repeat(80)
  assert.equal(Store.displayName.length, 40)
  Store.displayName = '   '
  assert.equal(Store.displayName, '')
})
