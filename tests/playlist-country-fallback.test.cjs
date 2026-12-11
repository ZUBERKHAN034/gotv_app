const assert = require('node:assert/strict')
const { test } = require('node:test')
const vm = require('node:vm')
const esbuild = require('esbuild')

const bundle = esbuild.buildSync({
  entryPoints: ['src/renderer/free.ts'], bundle: true, platform: 'node', format: 'cjs', write: false,
}).outputFiles[0].text

function freeWithResponses(responses, selected) {
  const values = new Map([['playlist', selected]])
  const requests = []
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  }
  const module = { exports: {} }
  vm.runInNewContext(bundle, {
    module, exports: module.exports, window: { localStorage: storage },
    fetch: async (url) => {
      requests.push(url)
      const text = responses[url]
      return { ok: !!text, status: text ? 200 : 404, text: async () => text || '' }
    },
  })
  return { Free: module.exports.Free, requests, values }
}

const validated = (code) => `https://raw.githubusercontent.com/ZUBERKHAN034/iptv_validated_list/main/playlists/countries/${code}.m3u`
const iptvOrg = (code) => `https://iptv-org.github.io/iptv/countries/${code}.m3u`
const playlist = (code) => `#EXTM3U\n#EXTINF:-1 tvg-id="Example.${code}@SD" group-title="General",Example TV\nhttps://example.org/live.m3u8`

test('a missing validated country list loads the matching IPTV-org country', async () => {
  const { Free, requests } = freeWithResponses({ [iptvOrg('us')]: playlist('us') }, validated('us'))
  await Free.load(false, () => {})
  assert.deepEqual(requests, [validated('us'), iptvOrg('us')])
  assert.equal(Free.catalogSource, 'iptv-org')
  assert.equal(Free.loadedUrl, iptvOrg('us'))
  assert.equal(Free.channels.length, 1)
})

test('an available validated country list remains the loaded source', async () => {
  const { Free, requests } = freeWithResponses({ [validated('uk')]: playlist('uk') }, validated('uk'))
  await Free.load(false, () => {})
  assert.deepEqual(requests, [validated('uk')])
  assert.equal(Free.catalogSource, 'validated')
  assert.equal(Free.loadedUrl, validated('uk'))
})

test('an empty validated country list also falls back to IPTV-org', async () => {
  const { Free, requests } = freeWithResponses({
    [validated('ca')]: '#EXTM3U\n',
    [iptvOrg('ca')]: playlist('ca'),
  }, validated('ca'))
  await Free.load(false, () => {})
  assert.deepEqual(requests, [validated('ca'), iptvOrg('ca')])
  assert.equal(Free.catalogSource, 'iptv-org')
  assert.equal(Free.channels.length, 1)
})

test('Free TV language choices follow the selected country playlist', async () => {
  const fr = `#EXTM3U\n#EXTINF:-1 tvg-id="French.fr@SD" group-title="News",French TV\nhttps://example.org/fr.m3u8\n#EXTINF:-1 tvg-id="English.fr@SD" group-title="News",English TV\nhttps://example.org/en.m3u8`
  const byLanguage = `#EXTM3U\n#EXTINF:-1 tvg-id="French.fr@SD" group-title="French",French TV\nhttps://example.org/fr.m3u8\n#EXTINF:-1 tvg-id="English.fr@SD" group-title="English",English TV\nhttps://example.org/en.m3u8`
  const { Free, values } = freeWithResponses({
    [validated('fr')]: fr,
    'https://iptv-org.github.io/iptv/index.language.m3u': byLanguage,
  }, validated('fr'))
  values.set('countryCode', 'fr')
  await Free.load(false, () => {})
  await Free.loadCountryLanguages(() => {})
  assert.deepEqual(Array.from(Free.availableLanguages, ([name]) => name).sort(), ['English', 'French'])
  values.set('freeLangs.fr', '["French"]')
  assert.deepEqual(Array.from(Free.shown, (channel) => channel.name), ['French TV'])
  values.set('countryCode', 'de')
  assert.equal(Free.shown.length, 2)
})
