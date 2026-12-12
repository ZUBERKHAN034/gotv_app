const assert = require('node:assert/strict')
const { test } = require('node:test')
const { buildSync } = require('esbuild')
const vm = require('node:vm')
const moduleUnderTest = { exports: {} }
const bundle = buildSync({ entryPoints: ['src/renderer/search-groups.ts'], bundle: true, platform: 'node', format: 'cjs', write: false }).outputFiles[0].text
vm.runInNewContext(bundle, { module: moduleUnderTest, exports: moduleUnderTest.exports })
const { searchGroups } = moduleUnderTest.exports
const groups = (jio, free) => JSON.parse(JSON.stringify(searchGroups(jio, free, c => c.category)))

test('missing category labels collect in More channels after named categories', () => {
  const labels = [undefined, '', '  ', ' Unknown ', 'Unknowns', 'undefined', 'No categories', 'Uncategorized', 'Free', 'null', 'N/A']
  const missing = labels.map((category, i) => ({ id: `missing-${i}`, category }))
  const result = groups([], [...missing, { id: 'travel', category: 'Travel' }, { id: 'news', category: 'News' }])
  assert.deepEqual(result.map(row => row.name), ['News', 'Travel', 'More channels'])
  assert.deepEqual(result.at(-1).list.map(c => c.id), missing.map(c => c.id))
})

test('unclassified Jio channels remain available alongside Free TV', () => {
  const result = groups([{ id: 'jio-unknown', cat: 0 }, { id: 'jio-news', cat: 12 }], [{ id: 'free-unknown' }])
  assert.deepEqual(result.map(row => row.name), ['News', 'More channels'])
  assert.deepEqual(result.at(-1).list.map(c => c.id), ['jio-unknown', 'free-unknown'])
})

test('named categories keep aliases and do not create an empty More channels tile', () => {
  const result = groups([], [{ id: 'kids', category: ' Animation ' }, { id: 'travel-a', category: 'Travel' }, { id: 'travel-b', category: 'travel' }])
  assert.deepEqual(result.map(row => row.name), ['Kids', 'Travel'])
  assert.equal(result[1].list.length, 2)
})
