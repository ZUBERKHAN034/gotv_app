const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');

const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/search.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const channels = [{ id: 'premium', name: 'Sports Premium' }, { id: 'free', name: 'Sports Free', url: 'stream' }];

function setup(params, initial = channels) {
  let pool = initial, field, navigation, confirmation;
  const nodes = [], exports = {}, stored = {};
  const h = (tag, props = {}, ...children) => {
    const node = { tag, props: props || {}, children, scrollTop: 0, value: '',
      classList: { add() {}, toggle() {} }, style: { setProperty() {} },
      appendChild(child) { this.children.push(child); }, addEventListener() {}, focus() {} };
    nodes.push(node); return node;
  };
  const catalog = { onChange: null, start() {}, playableChannels: () => pool.filter(c => !c.url),
    label: c => c.name, isFav: () => false };
  vm.runInNewContext(code, { exports, require(path) {
    switch (path) {
      case './glass': return {
        glassAction: (_, click) => ({ el: h('button', { onclick: click }) }),
        glassTextInput: (props, changed) => {
          const input = h('input'); input.value = props.defaultValue;
          field = { input, el: input, setValue(value) { input.value = value; },
            type(value) { input.value = value; changed(value); } };
          return field;
        },
      };
      case '../catalog': return { Catalog: catalog, Epg: { cached: () => [], now: () => null } };
      case '../dom': return { h, clear(el) { el.children = []; } };
      case '../store': return { Store: { str: key => stored[key] || '', put: (key, value) => stored[key] = value } };
      case '../free': return { Free: { get shown() { return pool.filter(c => c.url); }, catName: () => 'Sports' } };
      case '../search-groups': return { searchGroups: () => [{ name: 'Sports', list: pool }] };
      case './app': return { App: { go(name, params) { navigation = JSON.parse(JSON.stringify({ name, params })); } },
        makeHeader: () => ({ el: h('header'), update() {} }),
        dialog: (...args) => { confirmation = args; } };
      case './widgets': return { langName: () => '', refreshPremiumBadges() {},
        channelCard: (channel, sub, open) => h('card', { channel, onclick: open }) };
      case './category-artwork': return { categoryArtwork: () => ({}) };
      default: throw new Error(path);
    }
  } });
  const screen = exports.searchScreen(params); screen.mount();
  const find = cls => nodes.find(n => n.props.class === cls);
  return { screen, field, results: find('desktop-search-results'), grid: find('gridin search-grid'),
    browse: find('search-browse-grid'), heading: find('desktop-search-heading'),
    clearRecent: find('desktop-search-clear'), recentSection: find('desktop-search-recent-section'), stored,
    get confirmation() { return confirmation; },
    get navigation() { return navigation; }, update(next) { pool = next; catalog.onChange(); } };
}

test('returning from a channel restores the search and allows opening another match', () => {
  const first = setup(); first.field.type('Sports'); first.results.scrollTop = 380;
  first.grid.children[0].props.onclick();
  assert.equal(first.navigation.name, 'player');
  const route = first.navigation.params.from;
  assert.equal(route.name, 'search');
  first.screen.unmount();
  const returned = setup(route.params);
  assert.equal(returned.field.input.value, 'Sports');
  assert.equal(returned.heading.textContent, 'Results · 2');
  assert.equal(returned.results.scrollTop, 380);
  returned.grid.children[1].props.onclick();
  assert.equal(returned.navigation.params.id, 'free');
  assert.equal(returned.navigation.params.from.params.query, 'Sports');
  assert.equal(setup().field.input.value, '', 'sidebar Search still starts a fresh search');
});

test('category browsing survives the player round trip', () => {
  const first = setup(); first.browse.children[0].props.onclick();
  first.grid.children[0].props.onclick();
  const returned = setup(first.navigation.params.from.params);
  assert.equal(returned.heading.textContent, 'Sports');
  assert.equal(returned.grid.children.length, 2);
});

test('return scroll waits for the catalogue and survives catalogue refreshes', () => {
  const returned = setup({ query: 'Sports', scrollTop: 380 }, []);
  assert.equal(returned.field.input.value, 'Sports');
  returned.update(channels);
  assert.equal(returned.results.scrollTop, 380);
  returned.results.scrollTop = 200;
  returned.update(channels);
  assert.equal(returned.results.scrollTop, 200);
});

test('editing the search cancels a pending return position', () => {
  const returned = setup({ query: 'Sports', scrollTop: 380 }, []);
  returned.field.type('Free'); returned.update(channels);
  assert.equal(returned.grid.children.length, 1);
  assert.equal(returned.results.scrollTop, 0);
});

 test('clearing recent searches waits for confirmation and preserves other preferences', () => {
  const view = setup();
  view.stored.queries = 'Sports|News';
  view.stored.recent = 'watched-channel';
  view.update(channels);
  view.clearRecent.props.onclick();
  assert.equal(view.confirmation[0], 'Clear Searches?');
  assert.equal(view.confirmation[1], 'Clearing your searches will remove your search history from this device.');
  assert.equal(view.confirmation[6], 'blue');
  assert.equal(view.stored.queries, 'Sports|News', 'opening or dismissing the dialog leaves history intact');
  view.confirmation[4]();
  assert.equal(view.stored.queries, '');
  assert.equal(view.recentSection.hidden, true);
  assert.equal(view.stored.recent, 'watched-channel');
});
