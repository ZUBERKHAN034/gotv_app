const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript');
const fs=require('node:fs');
const vm=require('node:vm');
const code=ts.transpileModule(fs.readFileSync('src/renderer/ui/guide-previews.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
function setup(deferred=false){
 const exports={},timers=new Map(),engines=[],resolves=[];let serial=0;
 const node=()=>({classList:{add(){},remove(){}},remove(){this.removed=true}});
 vm.runInNewContext(code,{exports,clearTimeout:id=>timers.delete(id),window:{setTimeout:fn=>{timers.set(++serial,fn);return serial}},require(path){
  if(path==='../dom')return {h:node};
  if(path==='./preview-popup')return {trackPopupPreview(){}};
  if(path==='../playback')return {resolve:()=>deferred?new Promise(resolve=>resolves.push(resolve)):Promise.resolve({}),Engine:class {constructor(){engines.push(this)}load(ch){this.id=ch.id}stop(){this.stopped=true}}};
  throw Error(path);
 }});
 const items=Array.from({length:10},(_,i)=>({ch:{id:String(i)},host:{appendChild(video){video.parentElement=this;this.video=video}}}));
 return {pool:new exports.GuidePreviews(),items,engines,resolves,timers,async flush(){const tasks=[...timers.values()];timers.clear();await Promise.all(tasks.map(fn=>fn()))}};
}
test('Guide preview pool caps streams at five and reuses streams across row redraws',async()=>{
 const v=setup();v.pool.sync(v.items);assert.equal(v.timers.size,5);await v.flush();
 assert.equal(v.engines.length,5);
 const replacements=v.items.slice(0,5).map(item=>({...item,host:{appendChild(video){video.parentElement=this;this.video=video}}}));
 v.pool.sync(replacements);assert.equal(v.timers.size,0);assert.ok(replacements.every(item=>item.host.video));
 v.pool.sync(v.items.slice(5));assert.ok(v.engines.every(engine=>engine.stopped));await v.flush();
 assert.equal(v.engines.filter(engine=>!engine.stopped).length,5);
 v.pool.clear();assert.ok(v.engines.every(engine=>engine.stopped));
});
test('Guide cancels pending previews and ignores late stream resolutions after leaving',async()=>{
 const v=setup(true);v.pool.sync(v.items);const pending=v.flush();
 v.pool.clear();v.resolves.forEach(resolve=>resolve({}));await pending;
 assert.equal(v.engines.length,0);
 v.pool.sync(v.items);v.pool.clear();assert.equal(v.timers.size,0);
});
