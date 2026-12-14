const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const esbuild = require('esbuild');
const bundle = esbuild.buildSync({entryPoints:['src/renderer/genre-filter.ts'],bundle:true,platform:'node',format:'cjs',write:false}).outputFiles[0].text;
const moduleValue = {exports:{}};
vm.runInNewContext(bundle, {module:moduleValue,exports:moduleValue.exports});
const {matchesGenre, channelGenre} = moduleValue.exports;

test('genre filtering supports public aliases and Jio genres without falling back to unrelated channels', () => {
  assert.equal(matchesGenre({cat:12}, ['news']), true);
  assert.equal(matchesGenre({cat:6}, ['news']), false);
  assert.equal(matchesGenre({url:'stream'}, ['devotional'], 'Religious'), true);
  assert.equal(matchesGenre({url:'stream'}, ['knowledge'], 'Documentary'), true);
  assert.equal(matchesGenre({url:'stream'}, ['news'], 'Movies'), false);
  assert.equal(channelGenre({url:'stream'}, 'undefined'), 'more channels');
  assert.equal(matchesGenre({url:'stream'}, ['more channels'], 'Unknown'), true);
  assert.equal(matchesGenre({url:'stream'}, [], 'Movies'), true);
});

const storeBundle = esbuild.buildSync({entryPoints:['src/renderer/store.ts'],bundle:true,platform:'node',format:'cjs',write:false}).outputFiles[0].text;
test('genre filters persist per country independently of Home ordering', () => {
  const state = {exports:{}};
  vm.runInNewContext(storeBundle, {module:state,exports:state.exports});
  const {Store} = state.exports;
  Store.setCountry('in'); Store.setGenres([6,12]); Store.setGenreFilter(['news']);
  Store.setCountry('us'); assert.deepEqual(Array.from(Store.genreFilter), []);
  Store.setGenreFilter(['movies']);
  Store.setCountry('in'); assert.deepEqual(Array.from(Store.genreFilter), ['news']);
  assert.deepEqual(Array.from(Store.genres), [6,12]);
  Store.setGenreFilter([]); assert.deepEqual(Array.from(Store.genreFilter), []);
});

const ts = require('typescript');
const fs = require('node:fs');
const uiCode = ts.transpileModule(fs.readFileSync('src/renderer/ui/genre.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
test('Genre Cancel discards the draft and Done applies it', () => {
  const choices = new Map(), actions = new Map(), exports = {};
  let closed = 0;
  const store = { genreFilter: ['news'], jioAvailable: true, loggedIn: true, playlistUrl: 'list',
    setGenreFilter(value) { this.genreFilter = [...value]; } };
  const h = () => ({ children: [], scrollTop: 0, appendChild(child) { this.children.push(child); } });
  vm.runInNewContext(uiCode, { exports, require(path) {
    switch (path) {
      case '../catalog': return { Catalog: { all: [{cat:12}], onChange: null } };
      case '../dom': return { h, clear: node => { node.children = []; } };
      case '../free': return { Free: { loadedRequestUrl: 'list', channels: [], catName() {}, load: async () => {} } };
      case '../store': return { Store: store };
      case '../nav/focus': return { focusFirst() {} };
      case '../search-groups': return { searchGroups: () => [{name:'News',list:[{cat:12}]}, {name:'Movies',list:[{cat:6}]}] };
      case './app': return { App: { go() {} } };
      case './glass': return {
        glassAction(name, click) { actions.set(name, click); return {el:h()}; },
        glassChoice(name, click, _, description) { choices.set(name, {click, description}); return {el:h(),setSelected() {}}; },
      };
      default: throw new Error(path);
    }
  } });
  let screen = exports.genreScreen({onClose: () => { closed++; }}); screen.mount();
  assert.equal(choices.get('News').description, 'Jio TV 1 • Go TV 0 = 1');
  choices.get('All genres').click(); actions.get('Cancel')(); screen.unmount();
  assert.deepEqual(store.genreFilter, ['news']);
  screen = exports.genreScreen({onClose: () => { closed++; }}); screen.mount();
  choices.get('Movies').click(); actions.get('Done')(); screen.unmount();
  assert.deepEqual(store.genreFilter, ['news','movies']);
  assert.equal(closed, 2);
});
