const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/language.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;

async function setup(initial = [], first = false) {
  const nodes = [], choices = new Map(), actions = new Map(), exports = {};
  const store = { genres: initial, genreFilter: [], langs: [], freeLangs: [], playlistUrl: 'list', jioAvailable: true,
    setGenreFilter(value) { this.genreFilter = [...value]; }, setLangs(value) { this.langs = [...value]; this.langsDone = true; }, setFreeLangs(value) { this.freeLangs = [...value]; },
    loggedIn: true, setGenres(value) { this.genres = [...value]; } };
  const h = (tag, props, ...children) => {
    const node = { tag, props: props || {}, children, dataset: {}, classList: { toggle() {} }, scrollTop: 0,
      addEventListener() {}, setAttribute() {}, contains() { return false; }, querySelector() { return null; },
      appendChild(child) { this.children = this.children.filter(c => c !== child); this.children.push(child); } };
    nodes.push(node); return node;
  };
  vm.runInNewContext(code, { exports, document: { body: {}, activeElement: null }, require(path) {
    switch (path) {
      case './glass': return {
        glassGetStartedAction(accept, done) { actions.set('Get started', () => { accept(); done(); }); return h('button'); },
        glassSegments(label, value, options, changed) { actions.set('Mode', changed); return h('segments'); },
        glassChoice(label, click) { const choice = { el: h('choice'), click,
          setSelected(selected, rank) { this.selected = selected; this.rank = rank; } }; choices.set(label, choice); return choice; },
        glassAction(label, click) { const el = h('button'); actions.set(label, click); return { el, button: el, setLabel() {}, setDisabled() {} }; },
      };
      case '../dom': return { h, icon: () => h('icon'), clear: el => { el.children = []; } };
      case '../nav/focus': return { focusFirst() {}, setFocus() {} };
      case '../store': return { Store: store };
      case '../free': return { Free: { loadedRequestUrl: 'list', channels: [], availableLanguages: [], load: async () => {}, loadCountryLanguages: async () => {} } };
      case '../catalog': return { Catalog: { all: [] } };
      case '../search-groups': return { searchGroups: () => [{name:'News',list:[{id:'j1'},{id:'f1',url:'stream'}]}, {name:'Movies',list:[{id:'j2'}]}] };
      case '../selection-options': return { selectionOptions: () => ({ categories: [['1', 'News', 20], ['2', 'Movies', 10], ['3', 'Sports', 5]], languages: [], categoryCounts: new Map([['1', { jio: 8, go: 12 }], ['2', { jio: 4, go: 6 }], ['3', { jio: 2, go: 3 }]]), total: 35 }) };
      case './app': return { App: { go() {}, home() {} } };
      case './widgets': return { artBg: () => '' };
      default: throw new Error(path);
    }
  } });
  const screen = exports.languageScreen(first ? {first:true} : { modal: true, categories: true, settingsBack: true });
  screen.mount(); await new Promise(resolve => setImmediate(resolve));
  return { screen, choices, actions, store, heading: nodes.find(n => n.tag === 'h1'), button: label => nodes.find(n => n.props['aria-label'] === label),
    grid: nodes.find(n => n.props.class === 'chips language-options') };
}

test('Home categories save priority changes immediately', async () => {
  const view = await setup();
  view.actions.get('Mode')('custom');
  view.button('Prioritize Sports').props.onclick(); view.button('Prioritize News').props.onclick();
  assert.deepEqual(view.store.genres, [3, 1]);
  assert.equal(view.grid.children[0].children[2].children[0], 'Jio TV 2 • Go TV 3 = 5');
  assert.equal(view.button('Prioritize Sports').children[0].textContent, '1');
  view.button('Move News up').props.onclick();
  assert.equal(view.button('Prioritize News').children[0].textContent, '1');
  assert.equal(view.button('Move News up').disabled, true);
  assert.equal(view.button('Move Sports down').disabled, true);
  assert.equal(view.grid.children[0].children[0], view.button('Prioritize News'));
  assert.deepEqual(view.store.genres, [1, 3]);
  view.screen.onBack();
  assert.deepEqual(view.store.genres, [1, 3]);
});

test('Auto saves the reset immediately and Back retains it', async () => {
  const view = await setup([2, 1]);
  view.actions.get('Mode')('auto');
  assert.equal(view.button('Prioritize Movies').disabled, true);
  assert.equal(view.button('Prioritize News').children[0].textContent, '1');
  assert.equal(view.button('Prioritize Movies').children[0].textContent, '2');
  assert.equal(view.button('Prioritize Sports').children[0].textContent, '3');
  view.screen.onBack();
  assert.deepEqual(view.store.genres, []);
  assert.deepEqual(view.store.genres, []);
});


test('onboarding replaces category ordering with app-wide Genre choices', async () => {
  const view = await setup([2,1], true);
  assert.equal(view.heading.textContent, 'Languages');
  view.actions.get('Continue')();
  assert.equal(view.heading.textContent, 'Genre');
  assert.equal(view.actions.has('Mode'), false, 'no Auto/Custom ordering control in onboarding');
  assert.equal(view.choices.get('All genres').selected, true);
  view.choices.get('News').click();
  assert.deepEqual(view.store.genreFilter, [], 'choice remains a draft');
  view.screen.onBack();assert.equal(view.heading.textContent, 'Languages');
  view.actions.get('Continue')();
  assert.equal(view.choices.get('News').selected, true, 'Back retains the draft');
  view.actions.get('Get started')();
  assert.deepEqual(view.store.genreFilter, ['news']);
  assert.deepEqual(view.store.genres, [2,1], 'Home order remains independent');
  assert.equal(view.store.langsDone, true);
});
test('onboarding All genres clears the app-wide draft', async () => {
  const view = await setup([], true);view.actions.get('Continue')();
  view.choices.get('Movies').click();view.choices.get('All genres').click();
  view.actions.get('Get started')();assert.deepEqual(view.store.genreFilter, []);
});
