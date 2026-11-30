'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {CredentialVault}=require('../src/adapters/credentials.cjs'),{AppService}=require('../src/core/service.cjs');
const root=path.resolve(__dirname,'../.local/credential-save-tests'),ref='credential-1234-abcd',secret='fixture-only-key with interior spaces',oldBytes=Buffer.from('old-fixture-cipher');
async function fixture(t,overrides={}){
 await fs.mkdir(root,{recursive:true});const directory=await fs.mkdtemp(path.join(root,'case-')),vaultDirectory=path.join(directory,'credentials'),file=path.join(vaultDirectory,ref+'.bin'),cipher=Buffer.from('new-fixture-cipher');await fs.mkdir(vaultDirectory);await fs.writeFile(file,oldBytes);
 const reads=[],storage={isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async plain=>{assert.equal(plain,secret);return cipher;},decryptStringAsync:async bytes=>{reads.push(Buffer.from(bytes));assert.deepEqual(bytes,cipher);return {result:secret,shouldReEncrypt:false};},...overrides},vault=new CredentialVault(vaultDirectory,storage);
 t.after(async()=>{const relative=path.relative(root,directory);assert(relative&&!relative.startsWith('..'));await fs.rm(directory,{recursive:true,force:true,maxRetries:3});});return {directory,vaultDirectory,file,cipher,storage,reads,vault};
}
function safeFailure(error){assert.equal(error.code,'CREDENTIAL_UNAVAILABLE');assert.deepEqual(error.details,{kind:'credential',reason:'unavailable'});assert(error.message.includes('原凭据记录已保留'));assert(!String(error.stack).includes(secret));assert(!String(error.stack).includes('PRIVATE_PROVIDER_FIXTURE'));return true;}
async function oldPreserved(f){assert.deepEqual(await fs.readFile(f.file),oldBytes);assert.deepEqual(await fs.readdir(f.vaultDirectory),[ref+'.bin']);}

test('保存先验证OS回读，再验证落盘字节和OS回读，最后才替换旧cipher',async t=>{
 const f=await fixture(t),rename=fs.rename;let renames=0;t.mock.method(fs,'rename',async(from,to)=>{renames++;assert.equal(to,f.file);assert.equal(f.reads.length,2);assert.deepEqual(await fs.readFile(f.file),oldBytes);assert.deepEqual(await fs.readFile(from),f.cipher);return rename(from,to);});
 assert.equal(await f.vault.set(' \t'+secret+'\r\n',ref),ref);assert.equal(renames,1);assert.equal(f.reads.length,2);assert.deepEqual(await fs.readFile(f.file),f.cipher);assert.deepEqual(await fs.readdir(f.vaultDirectory),[ref+'.bin']);
});

test('OS首次回读错误、空值或异常均不替换旧cipher，错误不携带secret',async t=>{
 for(const [name,result] of [['wrong','wrong-fixture-key'],['empty',''],['blank',' '],['null',null],['object',{}],['number',{result:123}],['throw',undefined]])await t.test(name,async sub=>{
  const f=await fixture(sub,{decryptStringAsync:async()=>{if(name==='throw')throw Error('PRIVATE_PROVIDER_FIXTURE '+secret);return typeof result==='string'?{result}:result;}});await assert.rejects(f.vault.set(secret,ref),safeFailure);await oldPreserved(f);
 });
});

test('OS落盘后第二次回读失败会清自己临时文件并保留旧cipher',async t=>{
 for(const throws of [false,true])await t.test(throws?'provider rejects':'provider changes plaintext',async sub=>{let count=0;const f=await fixture(sub,{decryptStringAsync:async()=>{if(++count===1)return {result:secret};if(throws)throw Error('PRIVATE_PROVIDER_FIXTURE '+secret);return {result:'wrong-after-write'};}});await assert.rejects(f.vault.set(secret,ref),safeFailure);assert.equal(count,2);await oldPreserved(f);});
});

test('临时文件读取失败或字节不一致，不rename、不保留新cipher',async t=>{
 for(const corrupt of [false,true])await t.test(corrupt?'corrupt bytes':'read rejects',async sub=>{const f=await fixture(sub),read=fs.readFile;sub.mock.method(fs,'readFile',async(file,...args)=>{if(String(file).endsWith('.tmp')){if(corrupt)return Buffer.from('corrupt-fixture-cipher');throw Error('PRIVATE_PROVIDER_FIXTURE '+secret);}return read(file,...args);});await assert.rejects(f.vault.set(secret,ref),safeFailure);assert.equal(f.reads.length,1);await oldPreserved(f);});
});

test('临时文件部分写入失败也清理自己文件，不误删其他临时记录',async t=>{
 const f=await fixture(t),foreign=f.file+'.tmp',open=fs.open;await fs.writeFile(foreign,'foreign-fixture');t.mock.method(fs,'open',async(file,...args)=>{const handle=await open(file,...args);if(!String(file).endsWith('.tmp'))return handle;return {writeFile:async bytes=>{await handle.writeFile(bytes.subarray(0,3));throw Error('PRIVATE_PROVIDER_FIXTURE '+secret);},sync:()=>handle.sync(),close:()=>handle.close()};});await assert.rejects(f.vault.set(secret,ref),safeFailure);assert.deepEqual(await fs.readFile(f.file),oldBytes);assert.equal(await fs.readFile(foreign,'utf8'),'foreign-fixture');assert.deepEqual((await fs.readdir(f.vaultDirectory)).sort(),[ref+'.bin',ref+'.bin.tmp'].sort());
});

test('异步校验失败不能通过sync回退通过保存，sync-only仍可两次验证',async t=>{
 let fallbacks=0;const f=await fixture(t,{decryptStringAsync:async()=>{throw Error('PRIVATE_PROVIDER_FIXTURE');},decryptString:()=>{fallbacks++;return secret;}});await assert.rejects(f.vault.set(secret,ref),safeFailure);assert.equal(fallbacks,0);await oldPreserved(f);
 let reads=0;const sync=await fixture(t,{isAsyncEncryptionAvailable:undefined,isEncryptionAvailable:()=>true,encryptStringAsync:undefined,encryptString:()=>Buffer.from('sync-fixture'),decryptStringAsync:undefined,decryptString:bytes=>{reads++;assert.equal(bytes.toString(),'sync-fixture');return secret;}});assert.equal(await sync.vault.set(secret,ref),ref);assert.equal(reads,2);assert.equal((await fs.readFile(sync.file)).toString(),'sync-fixture');
});

test('encrypt返回非Buffer或空Buffer不能被当成成功保存',async t=>{
 for(const value of [{result:Buffer.from('shape-fixture')},'',Buffer.alloc(0)])await t.test(typeof value==='string'?'string':Buffer.isBuffer(value)?'empty Buffer':'object',async sub=>{const f=await fixture(sub,{encryptStringAsync:async()=>value});await assert.rejects(f.vault.set(secret,ref),safeFailure);assert.equal(f.reads.length,0);await oldPreserved(f);});
});

test('连接换密钥校验失败，连接ref、版本和旧cipher全部保持',async t=>{
 const f=await fixture(t,{decryptStringAsync:async()=>({result:'wrong-fixture-key'})}),service=new AppService({directory:f.directory,vault:f.vault});service.seeding=true;
 try{service.tx('fixture.connection',state=>{state.connections=[{id:'connection-fixture',name:'fixture',provider:'DeepSeek',credentialRef:ref,credentialVersion:3,version:4,capabilities:['text'],testedFingerprint:'original-fixture'}];});const before=structuredClone(service.read().connections[0]);await assert.rejects(service.execute('connection.credential',{id:before.id,expectedVersion:before.version,secret}),safeFailure);assert.deepEqual(service.read().connections[0],before);await oldPreserved(f);}finally{await service.close();}
});
