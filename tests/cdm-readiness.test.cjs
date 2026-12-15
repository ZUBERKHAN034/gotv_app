const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const source=fs.readFileSync('electron/main.ts','utf8');
const start=source.indexOf('async function waitForCdm(');
const end=source.indexOf('\n}',start)+2;
const code=ts.transpileModule(source.slice(start,end)+'\nexports.wait=waitForCdm;', {compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
function setup(ready=false){
 let finish, timeout, cleared=0;
 const context={exports:{},cdmState:{ready},cdmInitialization:new Promise(r=>finish=r),setTimeout:fn=>{timeout=fn;return 1},clearTimeout:()=>cleared++};
 vm.runInNewContext(code,context);
 return {wait:context.exports.wait,finish(ok=true){context.cdmState.ready=ok;finish()},timeout:()=>timeout(),cleared:()=>cleared};
}
test('protected playback waits until DRM initialization completes',async()=>{
 const s=setup();let opened=false;const request=s.wait().then(()=>opened=true);
 await Promise.resolve();assert.equal(opened,false);s.finish();await request;assert.equal(opened,true);assert.equal(s.cleared(),1);
});
test('ready DRM never delays opening a channel',async()=>{const s=setup(true);await s.wait();assert.equal(s.cleared(),0)});
test('failed or stalled DRM initialization fails cleanly',async()=>{
 const failed=setup();const a=failed.wait();failed.finish(false);await assert.rejects(a,/could not start/);
 const stalled=setup();const b=stalled.wait();stalled.timeout();await assert.rejects(b,/still starting/);assert.equal(stalled.cleared(),1);
});
test('a transient DASH media error gets one direct Jio retry before alternatives',()=>{
 const source=fs.readFileSync('src/renderer/ui/player.ts','utf8');
 const chunk=source.slice(source.indexOf('  function retryJioDash('),source.indexOf('  function retryJioHls('));
 const exports={},state={exports,attemptedJioDash:new Set(),attemptedJioHls:new Set(),disposed:false,jioFailureTimer:1,clearTimeout(){},embeddedPlayer:true,jioFrame:{src:'old'},index:0,tune(){state.calls++},calls:0};
 vm.runInNewContext(ts.transpileModule(chunk+'\nexports.retry=retryJioDash;',{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,state);
 assert.equal(exports.retry({id:'578',url:''}),true);assert.equal(state.calls,1);assert.equal(state.embeddedPlayer,false);assert.equal(state.jioFrame.src,'about:blank');
 assert.equal(exports.retry({id:'578',url:''}),false);state.attemptedJioHls.add('146');assert.equal(exports.retry({id:'146',url:''}),false);assert.equal(exports.retry({id:'free',url:'stream'}),false);
});
test('polling catches a media error even when the embedded frame sends no new event',async()=>{
 const source=fs.readFileSync('src/renderer/ui/player.ts','utf8');
 const chunk=source.slice(source.indexOf('  async function checkJioPlayback('),source.indexOf('  function applyJioState('));
 const exports={},calls=[];
 vm.runInNewContext(ts.transpileModule(chunk+'\nexports.check=checkJioPlayback;',{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{
  exports,gen:1,disposed:false,errorShown:false,embeddedPlayer:true,index:0,channels:[{id:'578'}],
  window:{goTvDesktop:{getJioPlayerState:async()=>({mediaError:3,playing:false})}},
  retryJioDash:()=>{calls.push('dash');return true},retryJioHls:()=>{calls.push('hls');return true},fallbackToFree:()=>{calls.push('free');return true},
  jioHealth:{stalled:()=>false},applyJioState(){},showError(){calls.push('error')},
 });
 assert.equal(await exports.check(1),false);assert.deepEqual(calls,['dash']);
 await exports.check(0);assert.deepEqual(calls,['dash'],'stale poll cannot restart another channel');
});
