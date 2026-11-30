const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.resolve(__dirname,'../renderer/app.js'),'utf8');
for(const action of ['session.start','session.repeat','galaxy.practice'])test(action+'先保存助手草稿，再建轮；保存失败则保留草稿并不建轮',async()=>{
 const code=source.split(/\r?\n/).find(line=>line.startsWith("handlers['"+action+"']="));assert(code);
 for(const failed of [false,true]){const calls=[],c={handlers:{},assistant:{flush:async()=>{calls.push('flush');if(failed)throw Error('draft storage failed');}},rpc:async a=>{calls.push(a);return {id:'ss'};},navigate:async()=>calls.push('navigate'),form:{types:['单选'],count:1,mode:'practice',topic:'a'},dirty:true,sessionById:()=>({questions:[{id:'q',type:'单选'}]}),scopeQuestions:()=>[{id:'q',status:'approved'}],state:{},route:{name:'map',topic:'a'},clone:x=>JSON.parse(JSON.stringify(x)),TYPES:['单选'],document:{getElementById:()=>null}};
 vm.createContext(c);vm.runInContext(code,c);if(failed){await assert.rejects(c.handlers[action]('old'),/draft storage failed/);assert.deepEqual(calls,['flush']);}else{await c.handlers[action]('old');assert.deepEqual(calls,['flush','session.start','navigate']);}}
});
