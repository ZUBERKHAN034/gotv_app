const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const ts = require('typescript');
const vm = require('node:vm');
const compile = file => ts.transpileModule(fs.readFileSync(file,'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
const timeline = {exports:{}};
vm.runInNewContext(compile('src/renderer/timeline.ts'), {exports:timeline.exports});
const code = compile('src/renderer/ui/guide.ts');
function setup(count = 1, noPoster = false, includePast = false, premium = false) {
  const nodes = [], exports = {}, actions = new Map();
  let selection = null, route, previewCandidates = [];
  const intervals = new Map();
  const now = Date.now();
  const programmes = [{title:'Current show',start:now-1200000,end:now+2400000,poster:'https://example.org/poster.jpg',desc:'Description'}, {title:'Next show',start:now+2400000,end:now+6000000,desc:''}];
  if (includePast) {
    const boundary=timeline.exports.floorStep(now);
    programmes.splice(0,programmes.length,{title:'Already aired',start:boundary-3600000,end:boundary},{title:'On now',start:boundary,end:boundary+3600000});
  }
  if (noPoster) programmes.forEach(programme => delete programme.poster);
  const h = (tag, props, ...children) => {
    const classes = new Set((props?.class || '').split(' '));
    const node = {tag, props:props || {}, children:children.flat(), dataset:{}, style:{...(props?.style || {})}, clientHeight:408,clientWidth:800,scrollTop:0,listeners:{},
      classList:{add(value){classes.add(value)},remove(value){classes.delete(value)},contains(value){return classes.has(value)},toggle(value,on){if(on ?? !classes.has(value))classes.add(value);else classes.delete(value)}},addEventListener(name, fn){this.listeners[name]=fn},appendChild(child){if(child.parentElement) child.parentElement.children=child.parentElement.children.filter(item=>item!==child);this.children.push(child);child.parentElement=this},remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(item=>item!==this)},contains(child){return this.children.includes(child)}};
    nodes.push(node); return node;
  };
  const catalog = {onChange:null,scanning:false,start(){},playableChannels:()=>Array.from({length:count}, (_, i)=>({id:'j'+(i+1),name:'News '+(i+1),premium,url:''})),freeChannels:()=>[],recents:()=>[],label:ch=>ch.name,numberOf:()=>1};
  vm.runInNewContext(code, {exports,document:{hidden:false,addEventListener(){},removeEventListener(){}},Node:class {}, ResizeObserver:class {observe(){} disconnect(){}}, clearTimeout(){}, clearInterval(id){intervals.delete(id)},cancelAnimationFrame(){},
    window:{setTimeout:()=>0,setInterval:fn=>{intervals.set(1,fn);return 1}}, require(path) {
      switch(path){
        case './guide-previews': return {GuidePreviews:class {sync(items){previewCandidates=items} clear(){previewCandidates=[]}}};
        case '../catalog': return {Catalog:catalog,Epg:{cached:()=>programmes}};
        case '../dom': return {h,clear:el=>{el.children=[]},icon:()=>h('icon')};
        case '../nav/focus':return {focused:()=>selection,setFocus:el=>{selection=el}};
        case '../timeline':return timeline.exports;
        case './app':return {App:{go:(name,params)=>{route={name,params}}},makeHeader:()=>({el:h('header'),update(){}})};
        case '../playback':return {};
        case '../store':return {Store:{loggedIn:true}};
        case '../free':return {Free:{loading:false,channels:[],channelLanguages:new Map()}};
        case './widgets':return {premiumCrown:()=>h('span',{class:'premium-crown'}),langName:()=> 'Hindi',artBg:()=>'',fmtTime:()=> '12:00',liveBadge:()=>h('live'),logoBox:()=>h('logo'),channelAmbient:()=>h('div',{class:'channel-art-ambient'}),channelStatus:()=>null,refreshPremiumBadges(){}};
        case './glass':return {glassGuideCard:nodes=>h('div',{class:'guide-glass-slot'},nodes),glassAction:(label,click)=>{actions.set(label,click);return {el:h('button'),setDisabled(){}}},glassPrimaryAction:(label,click)=>{actions.set(label,click);return h('button',{class:'watch-live'})}};
        default:throw Error(path);
      }
    }
  });
  const screen = exports.guideScreen(); screen.mount();
  return {screen,nodes,actions,intervals,get previewCandidates(){return previewCandidates},get route(){return route}};
}
test('Guide renders logo, portrait artwork, proportional programme cards and live progress',()=>{
  const view=setup();
  const row=view.nodes.find(n=>n.props.class==='grow');
  assert.deepEqual(row.children.map(n=>n.props.class),['gcell','guide-row-poster','gtl']);
  assert.equal(row.children[1].children[0].props.src,'https://example.org/poster.jpg');
  const block=view.nodes.find(n=>n.props.class==='gblk air');
  assert.equal(block.tag,'button');
  assert.match(block.props.style.width,/%$/);
  const progress=view.nodes.find(n=>n.props.class==='guide-live-progress');
  assert.equal(progress.props.role,'progressbar');
  assert.ok(progress.props['aria-valuenow']>=33 && progress.props['aria-valuenow']<=34);
  block.props.onclick(); assert.equal(view.route.params.id,'j1');
  view.screen.unmount();
});
test('Guide retains day navigation and future programme details without playing them',()=>{
  const view=setup();
  const upcoming = view.nodes.find(n=>n.props.title?.startsWith('Next show'))
  upcoming.props.onclick();
  assert.equal(view.route, undefined);
  view.actions.get('Next day')();
  const blocks=view.nodes.filter(n=>n.props.class?.startsWith('gblk'));
  assert.ok(blocks.length>=2);
  view.actions.get('Now')();
  view.screen.unmount();
});

test('Guide keeps the selected channel action available while scrolling and cleans up its clock', () => {
  const view = setup(20);
  const spacer = view.nodes.find(n => n.props.class === 'guide-scroll-spacer');
  assert.equal(spacer.style.height, '2400px');
  const future = view.nodes.find(n => n.props.title?.startsWith('Next show'));
  future.props.onclick();
  const title = view.nodes.find(n => n.props.class === 'gtitle');
  assert.equal(title.textContent, 'Next show');
  const grid = view.nodes.find(n => n.props.class === 'ggrid');
  grid.scrollTop = 1200; grid.listeners.scroll();
  assert.equal(title.textContent, 'Next show');
  const watch=view.nodes.find(n=>n.props.class==='watch-live');
  assert.equal(watch.classList.contains('hide'),false);
  view.actions.get('Watch Live')();
  assert.equal(view.route.params.id,'j1');
  assert.equal(view.intervals.size, 1);
  view.screen.unmount();
  assert.equal(view.intervals.size, 0);
});

test('Guide uses the live preview in a missing poster slot and retains Watch Live for upcoming shows', () => {
  const view=setup(1,true);
  const future=view.nodes.find(n=>n.props.title?.startsWith('Next show'));
  future.props.onclick();
  const host=view.nodes.find(n=>n.props.class==='guide-row-host');
  const poster=host.children[0].children[1];
  assert.equal(view.previewCandidates[0].host,poster);
  const watch=view.nodes.find(n=>n.props.class==='watch-live');
  assert.equal(watch.classList.contains('hide'),false);
  view.actions.get('Watch Live')();
  assert.equal(view.route.params.id,'j1');
  view.screen.unmount();
});

test('Guide requests previews only for visible rows without artwork', () => {
  const withArt=setup(20);
  assert.equal(withArt.previewCandidates.length,0);
  withArt.screen.unmount();
  const view=setup(20,true);
  assert.deepEqual(Array.from(view.previewCandidates, item=>item.ch.id),['j1','j2','j3','j4']);
  const grid=view.nodes.find(n=>n.props.class==='ggrid');
  grid.scrollTop=480;grid.listeners.scroll();
  assert.deepEqual(Array.from(view.previewCandidates, item=>item.ch.id),['j5','j6','j7','j8']);
  view.screen.unmount();
  assert.equal(view.previewCandidates.length,0);
});

test('Guide preserves visible row elements while scrolling instead of recreating previews', () => {
 const view=setup(20,true);
 const host=view.nodes.find(n=>n.props.class==='guide-row-host');
 const retained=host.children[1];
 const grid=view.nodes.find(n=>n.props.class==='ggrid');
 grid.scrollTop=120;grid.listeners.scroll();
 assert.ok(host.children.includes(retained));
 assert.equal(host.children.length,5);
 view.screen.unmount();
});

test('Now restores the timeline after browsing later without replacing channel rows', () => {
 const view=setup();
 const host=view.nodes.find(n=>n.props.class==='guide-row-host');
 const row=host.children[0], timeline=row.children[2];
 const before=timeline.children[0].props.style.width;
 view.actions.get('Later programmes')();
 assert.notEqual(timeline.children[0].props.style.width,before);
 view.actions.get('Now')();
 assert.equal(host.children[0],row);
 assert.equal(timeline.children[0].props.style.width,before);
 view.screen.unmount();
});

test('Guide keeps the last five minutes of an already aired programme at the left edge', () => {
 const view=setup(1,false,true);
 const previous=view.nodes.find(node=>node.props.title?.startsWith('Already aired'));
 assert.ok(previous);
 assert.equal(previous.props.style.left,'0%');
 assert.ok(parseFloat(previous.props.style.width)>0);
 view.screen.unmount();
});

test('Guide clips short edge programmes without dropping them or extending past its 90-minute window', () => {
 const minute=60000,start=10000000;
 const left=timeline.exports.block(start,start-30*minute,start+5*minute,90,0);
 const right=timeline.exports.block(start,start+88*minute,start+120*minute,90,0);
 assert.ok(left);assert.equal(left.x,0);assert.equal(left.cutLeft,true);
 assert.ok(right);assert.equal(right.cutRight,true);
 assert.ok(right.x+right.w<=90*timeline.exports.PPM+1);
 assert.equal(timeline.exports.block(start,start-30*minute,start,90,0),null);
});

test('Guide marks premium channels with the shared crown without marking regular channels',()=>{
 const premium=setup(1,false,false,true);
 assert.ok(premium.nodes.find(node=>node.props.class==='guide-premium-mark'));
 assert.match(premium.nodes.find(node=>node.props.class==='gcell').props['aria-label'],/premium channel/);
 premium.screen.unmount();
 const regular=setup();
 assert.equal(regular.nodes.some(node=>node.props.class==='guide-premium-mark'),false);
 regular.screen.unmount();
});
