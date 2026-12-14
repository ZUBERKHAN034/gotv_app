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
      const response = responses[url]
      const text = typeof response === 'function' ? await response() : response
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

const languageIndexUrl = 'https://iptv-org.github.io/iptv/index.language.m3u'
const languagePlaylist = (code, language, category = 'News') => `#EXTM3U\n#EXTINF:-1 tvg-id="Example.${code}@SD" tvg-language="${language}" group-title="${category}",${language} TV\nhttps://example.org/${code}.m3u8`
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }

test('changing country replaces loaded languages and categories instead of reusing the previous playlist', async () => {
  const { Free, values } = freeWithResponses({
    [validated('fr')]: languagePlaylist('fr', 'French', 'News'),
    [validated('de')]: languagePlaylist('de', 'German', 'Movies'),
    [languageIndexUrl]: '#EXTM3U',
  }, validated('fr'))
  values.set('countryCode', 'fr')
  await Free.load(false, () => {})
  await Free.loadCountryLanguages(() => {})
  assert.equal(Free.availableLanguages[0][0], 'French')
  values.set('countryCode', 'de'); values.set('playlist', validated('de'))
  const pending = Free.load(false, () => {})
  assert.equal(Free.availableLanguages.length, 0)
  assert.equal(Free.channels.length, 0)
  await pending; await Free.loadCountryLanguages(() => {})
  assert.deepEqual(Array.from(Free.availableLanguages, ([name]) => name), ['German'])
  assert.deepEqual(Array.from(Free.cats), ['Movies'])
})

test('a slow previous country cannot overwrite the newer country response', async () => {
  const slow = deferred()
  const { Free, values } = freeWithResponses({
    [validated('fr')]: () => slow.promise,
    [validated('de')]: languagePlaylist('de', 'German'),
    [languageIndexUrl]: '#EXTM3U',
  }, validated('fr'))
  const first = Free.load(false, () => {})
  values.set('playlist', validated('de'))
  await Free.load(false, () => {})
  slow.resolve(languagePlaylist('fr', 'French'))
  await first; await Free.loadCountryLanguages(() => {})
  assert.equal(Free.loadedUrl, validated('de'))
  assert.equal(Free.availableLanguages[0][0], 'German')
})

test('language metadata arriving after a country change only populates the current country', async () => {
  const slow = deferred()
  const { Free, values } = freeWithResponses({
    [validated('fr')]: languagePlaylist('fr', 'French'),
    [validated('de')]: languagePlaylist('de', 'German'),
    [languageIndexUrl]: () => slow.promise,
  }, validated('fr'))
  await Free.load(false, () => {})
  const first = Free.loadCountryLanguages(() => {})
  values.set('playlist', validated('de'))
  await Free.load(false, () => {})
  const second = Free.loadCountryLanguages(() => {})
  slow.resolve('#EXTM3U')
  await Promise.all([first, second])
  assert.equal(Free.availableLanguages[0][0], 'German')
  assert.equal(Free.languageForUrl, validated('de'))
})

test('concurrent callers wait for the same playlist and fallback stays cached for its requested country', async () => {
  const slow = deferred()
  const { Free, requests } = freeWithResponses({ [iptvOrg('us')]: () => slow.promise }, validated('us'))
  let finished = false
  const first = Free.load(false, () => {})
  const second = Free.load(false, () => {}).then(() => { finished = true })
  await Promise.resolve()
  assert.equal(finished, false)
  slow.resolve(playlist('us'))
  await Promise.all([first, second])
  await Free.load(false, () => {})
  assert.deepEqual(requests, [validated('us'), iptvOrg('us')])
})

test('India also exposes real language counts and filters using the metadata', async () => {
  const hindi = languagePlaylist('in', 'Hindi')
  const tamil = languagePlaylist('in2', 'Tamil').replace('#EXTM3U', '')
  const { Free, values } = freeWithResponses({ [validated('in')]: hindi + '\n' + tamil, [languageIndexUrl]: '#EXTM3U' }, validated('in'))
  values.set('countryCode', 'in')
  await Free.load(false, () => {})
  await Free.loadCountryLanguages(() => {})
  assert.deepEqual(Array.from(Free.availableLanguages, pair => Array.from(pair)), [['Hindi', 1], ['Tamil', 1]])
  values.set('langs', '8')
  assert.deepEqual(Array.from(Free.shown, channel => channel.name), ['Tamil TV'])
})

const optionsModule = { exports: {} }
vm.runInNewContext(esbuild.buildSync({ entryPoints: ['src/renderer/selection-options.ts'], bundle: true, platform: 'node', format: 'cjs', write: false }).outputFiles[0].text,
  { module: optionsModule, exports: optionsModule.exports })

test('choice counts include India Free TV and Jio channels, and omit categories absent from the country', () => {
  const { selectionOptions } = optionsModule.exports
  const free = [{ name: 'A', category: 'News' }, { name: 'B', category: 'Documentary' }]
  const india = selectionOptions(free, [{ lang: 1, cat: 12 }], [['Hindi', 1], ['Tamil', 1]], c => c.category, false)
  assert.deepEqual(Array.from(india.languages, row => Array.from(row)), [['1', 'Hindi', 2], ['8', 'Tamil', 1]])
  assert.deepEqual(Array.from(india.categories, row => Array.from(row)), [['12', 'News', 2], ['10', 'Knowledge', 1]])
  assert.equal(india.total, 3)
  assert.equal(india.languageCounts.get('1').jio, 1)
  assert.equal(india.languageCounts.get('1').go, 1)
  assert.equal(india.languageCounts.get('8').jio, 0)
  assert.equal(india.languageCounts.get('8').go, 1)
  assert.equal(india.providerCounts.jio, 1)
  assert.equal(india.providerCounts.go, 2)
  assert.equal(india.categoryCounts.get('12').jio, 1)
  assert.equal(india.categoryCounts.get('12').go, 1)
  assert.equal(india.categoryCounts.get('10').jio, 0)
  assert.equal(india.categoryCounts.get('10').go, 1)
  const germany = selectionOptions([{ category: 'Movies' }], [], [['German', 1]], c => c.category, true)
  assert.deepEqual(Array.from(germany.languages, row => Array.from(row)), [['German', 'German', 1]])
  assert.deepEqual(Array.from(germany.categories, row => Array.from(row)), [['6', 'Movies', 1]])
  assert.equal(germany.categoryCounts.get('6').jio, 0)
  assert.equal(germany.categoryCounts.get('6').go, 1)
})

test('Go TV combines genre and language filters without an all-channel fallback', async () => {
  const list = '#EXTM3U\n#EXTINF:-1 group-title="News",News\nhttps://example.org/news.m3u8\n#EXTINF:-1 group-title="Movies",Movies\nhttps://example.org/movies.m3u8';
  const { Free, values } = freeWithResponses({ [validated('us')]: list }, validated('us'));
  values.set('countryCode', 'us');
  await Free.load(false, () => {});
  values.set('genreFilter.us', JSON.stringify(['news']));
  assert.deepEqual(Array.from(Free.shown, ch => ch.name), ['News']);
  values.set('genreFilter.us', JSON.stringify(['sports']));
  assert.equal(Free.shown.length, 0);
  values.set('genreFilter.us', '[]');
  assert.equal(Free.shown.length, 2);
});
