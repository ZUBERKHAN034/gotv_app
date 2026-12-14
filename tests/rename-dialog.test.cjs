const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/rename.ts', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
function setup() {
  const actions = new Map(), listeners = {}, writes = [], exports = {};
  const ch = {id:'j1', name:'Original channel name that is longer than forty characters'};
  let cancelled = 0, saved = 0, onChange;
  const input = {value:'My channel', focus(){}, select(){}, addEventListener(key, fn){listeners[key]=fn;}};
  const h = (tag, props, ...children) => ({tag, props, children});
  vm.runInNewContext(code, {exports, require(path) {
    if (path === '../catalog') return {Catalog:{favourites:()=>[ch],label:()=>input.value,rename:(_,name)=>writes.push(name)}};
    if (path === '../dom') return {h};
    if (path === './app') return {App:{go(){throw new Error('Must remain in modal');}}};
    if (path === './widgets') return {logoBox:()=>h('logo')};
    if (path === './glass') return {
      glassTextInput(props, changed){onChange=changed;return {el:h('input'),input,setValue(value){input.value=value;}};},
      glassAction(label, fn){actions.set(label, fn);return {el:h('button'),setDisabled(){}};},
    };
    throw new Error(path);
  }});
  const screen = exports.renameScreen({id:'j1',modal:true,onDone(){saved++;},onCancel(){cancelled++;}});
  const restore = screen.el.children.find(child => child?.props?.class === 'rename-restore');
  return {actions,listeners,writes,input,screen,restore,edit(value){input.value=value;onChange(value);},get cancelled(){return cancelled;},get saved(){return saved;}};
}
test('rename Cancel and Escape discard edited and restored names', () => {
  const ui=setup(); ui.edit('Draft');ui.actions.get('Cancel')();
  ui.restore.props.onclick();ui.screen.onBack();
  assert.deepEqual(ui.writes,[]);assert.equal(ui.cancelled,2);
});
test('rename Save commits a trimmed name and Enter ignores composition', () => {
  const ui=setup();ui.edit('  My news  ');
  ui.listeners.keydown({key:'Enter',isComposing:true,preventDefault(){}});
  assert.deepEqual(ui.writes,[]);
  ui.listeners.keydown({key:'Enter',isComposing:false,preventDefault(){}});
  assert.deepEqual(ui.writes,['My news']);assert.equal(ui.saved,1);
});
test('restoring a long original name removes the alias only after Save', () => {
  const ui=setup();ui.restore.props.onclick();assert.deepEqual(ui.writes,[]);
  ui.actions.get('Save')();assert.deepEqual(ui.writes,['']);
  ui.edit('Edited after restore');ui.actions.get('Save')();
  assert.deepEqual(ui.writes,['','Edited after restore']);
});
