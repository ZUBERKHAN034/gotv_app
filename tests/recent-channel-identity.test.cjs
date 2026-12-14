const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const vm=require('node:vm');
const compile=source=>ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText;
function catalog(initial=''){
 const data=new Map([['recent',initial]]),exports={};
 vm.runInNewContext(compile(fs.readFileSync('src/renderer/catalog.ts','utf8')),{exports,require:name=>name==='./store'?{Store:{str:key=>data.get(key)||'',put:(key,value)=>data.set(key,value)}}:{}});
 return exports.Catalog;
}
test('Jio fallback records only the selected Jio channel and removes an older duplicate alternative',()=>{
 const c=catalog('f-twin,unrelated,123');
 c.pushRecent('123');c.pushRecent('123','f-twin');c.pushRecent('123','f-twin');
 assert.deepEqual(Array.from(c.recentIds()),['123','unrelated']);
});
test('Direct Go TV watches retain their own identity and history stays bounded',()=>{
 const c=catalog();for(let i=0;i<20;i++)c.pushRecent('f'+i);
 c.pushRecent('f3');
 assert.equal(c.recentIds()[0],'f3');assert.equal(c.recentIds().length,12);
 assert.equal(c.recentIds().filter(id=>id==='f3').length,1);
});
test('Fallback replaces a private playback slot without changing the selected history identity or caller list',()=>{
 const source=ts.createSourceFile('player.ts',fs.readFileSync('src/renderer/ui/player.ts','utf8'),ts.ScriptTarget.Latest,true);
 const fn=source.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name.text==='playerScreen');
 const declarations=fn.body.statements.filter(node=>ts.isVariableStatement(node)&&node.declarationList.declarations.some(d=>['channels','selectedChannelIds'].includes(d.name.getText(source))));
 const fallback=fn.body.statements.find(node=>ts.isFunctionDeclaration(node)&&node.name.text==='fallbackToFree');
 const original=[{id:'123',url:''},{id:'456',url:''}],c=catalog('f-twin,other');
 const context={p:{chs:original},want:'123',index:0,Catalog:{...c,freeTwinOf:()=>({id:'f-twin',url:'https://example.org/live.m3u8'}),label:ch=>ch.id},clearTimeout(){},jioFailureTimer:0,lastId:'',activeFreeBackup:false,pendingFallbackNotice:'',tune(){}};
 let record;
 function visit(node){if(ts.isCallExpression(node)&&node.expression.getText(source)==='Catalog.pushRecent')record=node.getText(source);ts.forEachChild(node,visit)}visit(fn);
 vm.runInNewContext(compile(declarations.map(n=>n.getText(source)).join('\n')+'\n'+fallback.getText(source)+'\nfallbackToFree(channels[0]);\nconst ch=channels[0];\n'+record+';'),context);
 assert.equal(original[0].id,'123');
 assert.deepEqual(Array.from(c.recentIds()),['123','other']);
});
