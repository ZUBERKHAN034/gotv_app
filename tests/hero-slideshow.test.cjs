const {test} = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const vm = require('node:vm');
const code = ts.transpileModule(fs.readFileSync('src/renderer/ui/hero-slideshow.ts', 'utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020},
}).outputText;
function setup(reduced=false) {
  const exports={}, timers=new Map(), listeners=new Map(), pageListeners=new Map();
  let serial=0, advanced=0, count=2, blocked=false, intersection;
  const feature={contains: node => node==='inside',addEventListener:(k,v)=>listeners.set(k,v),removeEventListener:k=>listeners.delete(k)};
  const document={hidden:false,addEventListener:(k,v)=>pageListeners.set(k,v),removeEventListener:k=>pageListeners.delete(k)};
  vm.runInNewContext(code, {exports,document,matchMedia:()=>({matches:reduced}),
    window:{setTimeout(fn,delay){assert.equal(delay,8000);timers.set(++serial,fn);return serial;},clearTimeout:id=>timers.delete(id)},
    IntersectionObserver:class { constructor(fn){intersection=fn;} observe(){} disconnect(){} },
  });
  const show=exports.createHeroSlideshow(feature,()=>advanced++,()=>count>1,()=>blocked);
  show.mount();
  return {show,timers,listeners,pageListeners,get advanced(){return advanced;},
    visible(value){intersection([{isIntersecting:value,intersectionRatio:value?1:0}]);},
    hidden(value){document.hidden=value;pageListeners.get('visibilitychange')();},
    count(value){count=value;show.sync();}, block(value){blocked=value;},
    event(name,relatedTarget=null){listeners.get(name)({relatedTarget});},
    tick(){const pending=[...timers.values()];timers.clear();pending.forEach(fn=>fn());},
  };
}
test('slideshow advances once per interval and stops offscreen, hidden or with one slide',()=>{
  const s=setup();assert.equal(s.timers.size,0);s.visible(true);assert.equal(s.timers.size,1);
  s.tick();assert.equal(s.advanced,1);assert.equal(s.timers.size,1);
  s.visible(false);assert.equal(s.timers.size,0);s.visible(true);
  s.hidden(true);assert.equal(s.timers.size,0);s.hidden(false);assert.equal(s.timers.size,1);
  s.count(1);assert.equal(s.timers.size,0);s.show.dispose();
});
test('hover and focus pause rotation, manual movement resets its timer',()=>{
  const s=setup();s.visible(true);const old=[...s.timers.keys()][0];s.show.restart();assert.ok(!s.timers.has(old));
  s.event('mouseenter');assert.equal(s.timers.size,0);s.event('mouseleave');assert.equal(s.timers.size,1);
  s.event('focusin');assert.equal(s.timers.size,0);s.event('focusout','inside');assert.equal(s.timers.size,0);
  s.event('focusout');assert.equal(s.timers.size,1);
  s.show.toggle();assert.equal(s.timers.size,0);s.show.toggle();assert.equal(s.timers.size,1);
  s.show.dispose();assert.equal(s.timers.size,0);assert.equal(s.listeners.size,0);assert.equal(s.pageListeners.size,0);
});
test('reduced motion starts paused and blocked startup never advances',()=>{
  const s=setup(true);s.visible(true);assert.equal(s.show.paused,true);assert.equal(s.timers.size,0);
  s.show.toggle();s.block(true);s.tick();assert.equal(s.advanced,0);
  s.block(false);s.tick();assert.equal(s.advanced,1);s.show.dispose();
});
