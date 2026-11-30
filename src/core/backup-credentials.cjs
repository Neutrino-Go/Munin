'use strict';

const D=require('./domain.cjs');
const Image=require('./seedream-covers.cjs').credentialMigration;

const VERSION=1;
const MAX_CONNECTIONS=512;
const MAX_SEALED=24*1024*1024;
const allCapabilities=new Set(['text','json-text','vision']);
const fingerprint=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const has=(value,key)=>Object.hasOwn(value||{},key);
const cleanString=(value,max,empty=false)=>typeof value==='string'&&(empty||!!value.trim())&&value.length<=max&&!/[\u0000-\u001f\u007f]/.test(value);
const identifier=value=>typeof value==='string'&&/^[a-z0-9_-]{1,200}$/i.test(value)&&!['__proto__','constructor','prototype'].includes(value);
const date=value=>cleanString(value,50)&&Number.isFinite(Date.parse(value));
const secretOK=(value,kind)=>kind==='image'?typeof value==='string'&&/^[\x21-\x7e]{1,512}$/.test(value):
 typeof value==='string'&&!!value&&value===value.trim()&&value.length<=16384;
const fail=()=>D.fail('BACKUP_CREDENTIALS','备份中的连接或凭据格式无效。');
const unavailable=()=>D.fail('CREDENTIAL_UNAVAILABLE','本机凭据服务不可用，无法迁移已保存的 API 密钥。');

function shape(value,fields,required=fields){
 return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(key=>fields.includes(key))&&required.every(key=>has(value,key));
}

function imagePass(test,connection){
 return test?.result?.state==='passed'&&date(test.result.at)&&fingerprint(test.fingerprint)&&test.fingerprint===connection?.fingerprint?
  {fingerprint:test.fingerprint,result:{state:'passed',at:test.result.at}}:null;
}

function textVerification(connection){
 const verified=D.connectionFingerprint(connection),known=connection.capabilities?.filter(capability=>allCapabilities.has(capability));
 if(connection.testedFingerprint!==verified||!known?.includes('text'))return null;
 return {fingerprint:verified,capabilities:[...new Set(known)]};
}

async function collect(service,state,{allowMissing=false}={}){
 const data={version:VERSION,text:[],imageConnection:null,imageKeys:{profiles:[]},missingCount:0};
 const keyCache=new Map();
 async function keyFor(reference,kind){
  if(!reference)return null;
  let secret;
  try{
   if(!service.vault||service.demo)unavailable();
   if(!keyCache.has(reference))keyCache.set(reference,await service.vault.get(reference));
   secret=keyCache.get(reference);
   if(!secretOK(secret,kind))fail();
  }catch{
   if(!allowMissing)D.fail('BACKUP_CREDENTIALS','至少一个已保存的 API 密钥无法读取，请恢复该连接的本机密钥后再创建完整备份。');
   data.missingCount++;
   return null;
  }
  return secret;
 }

 for(const connection of state.connections){
  const secret=await keyFor(connection.credentialRef,'text');
  if(!secret)continue;
  const verification=textVerification(connection);
  data.text.push({id:connection.id,secret,credentialVersion:connection.credentialVersion||0,fingerprint:D.connectionFingerprint(connection),...(verification&&{verification})});
 }

 const raw=state.system?.imageConnection;
 const seedreamRef=Image.seedreamReference(state.system);
 const legacyKeyExists=seedreamRef===Image.legacySeedreamReference&&typeof service.vault?.has==='function'&&service.vault.has(seedreamRef);
 if(seedreamRef&&(raw?.seedreamCredentialRef||legacyKeyExists)){
  const secret=await keyFor(seedreamRef,'image');
  if(secret)data.imageKeys.seedream=secret;
 }
 if(raw||data.imageKeys.seedream){
  const cloned={};
  if(raw?.provider!==undefined)cloned.provider=raw.provider;
  if(raw?.name!==undefined)cloned.name=raw.name;
  if(raw?.connectionRevision!==undefined)cloned.connectionRevision=raw.connectionRevision;
  if(raw?.custom){
   const {endpoint,model}=Image.normalizeCustom(raw.custom);
   cloned.custom={endpoint,model};
   const secret=await keyFor(raw.custom.credentialRef,'image');
   if(secret)data.imageKeys.custom=secret;
  }
  if(raw?.profiles!==undefined){
   if(!Array.isArray(raw.profiles)||raw.profiles.length>MAX_CONNECTIONS)fail();
   cloned.profiles=[];
   for(const profile of raw.profiles){
    const connection=Image.profileConnection(profile);
    if(!connection)fail();
    const {endpoint,model}=connection;
    const entry={id:profile.id,...(profile.name!==undefined&&{name:profile.name}),endpoint,model,revision:profile.revision};
    const secret=await keyFor(profile.credentialRef,'image');
    if(secret){
     data.imageKeys.profiles.push({id:entry.id,secret});
     const test=imagePass(profile.test,connection);
     if(test)entry.test=test;
    }
    cloned.profiles.push(entry);
   }
  }
  const primary=Image.configuredConnections({imageConnection:raw},!!data.imageKeys.seedream).connection;
  const usable=primary.provider==='seedream'?data.imageKeys.seedream:data.imageKeys.custom;
  const test=usable&&imagePass(raw?.test,primary);
  if(test)cloned.test=test;
  data.imageConnection=cloned;
 }
 validate({connections:state.connections.map(connection=>({...connection,credentialRef:null}))},data);
 return data;
}

function checkTest(test,connection,secret){
 if(!shape(test,['fingerprint','result'])||!shape(test.result,['state','at'])||!secret||!imagePass(test,connection))fail();
}

function checkImageEndpoint(value){
 try{
  const normalized=Image.normalizeCustom(value);
  if(normalized.endpoint===value.endpoint&&normalized.model===value.model)return;
 }catch{}
 fail();
}

function validateStructure(data){
 if(!shape(data,['version','text','imageConnection','imageKeys','missingCount'])||data.version!==VERSION||
  !Number.isSafeInteger(data.missingCount)||data.missingCount<0||!Array.isArray(data.text)||data.text.length>MAX_CONNECTIONS)fail();
 const ids=new Set();
 for(const record of data.text){
  if(!shape(record,['id','secret','credentialVersion','fingerprint','verification'],['id','secret','credentialVersion','fingerprint'])||!identifier(record.id)||ids.has(record.id)||
   !secretOK(record.secret,'text')||!Number.isSafeInteger(record.credentialVersion)||record.credentialVersion<0||!fingerprint(record.fingerprint))fail();
  ids.add(record.id);
  if(has(record,'verification')){
   const check=record.verification;
   if(!shape(check,['fingerprint','capabilities'])||check.fingerprint!==record.fingerprint||!Array.isArray(check.capabilities)||
    !check.capabilities.includes('text')||new Set(check.capabilities).size!==check.capabilities.length||
    check.capabilities.some(capability=>!allCapabilities.has(capability)))fail();
  }
 }
 const keys=data.imageKeys,config=data.imageConnection;
 if(!shape(keys,['seedream','custom','profiles'],['profiles'])||!Array.isArray(keys.profiles)||keys.profiles.length>MAX_CONNECTIONS||
  ['seedream','custom'].some(slot=>has(keys,slot)&&!secretOK(keys[slot],'image')))fail();
 if(config===null){
  if(has(keys,'seedream')||has(keys,'custom')||keys.profiles.length)fail();
  return;
 }
 if(!shape(config,['provider','name','connectionRevision','custom','profiles','test'],[])||
  has(config,'provider')&&!['seedream','openai-compatible'].includes(config.provider)||
  has(config,'name')&&!cleanString(config.name,80,true)||has(config,'connectionRevision')&&!identifier(config.connectionRevision))fail();
 if(has(config,'custom')){
  if(!shape(config.custom,['endpoint','model']))fail();
  checkImageEndpoint(config.custom);
 }else if(has(keys,'custom'))fail();
 const profiles=has(config,'profiles')?config.profiles:[];
 if(!Array.isArray(profiles)||profiles.length>MAX_CONNECTIONS)fail();
 const profileIds=new Set();
 const keyByProfile=new Map();
 for(const entry of keys.profiles){
  if(!shape(entry,['id','secret'])||!identifier(entry.id)||keyByProfile.has(entry.id)||!secretOK(entry.secret,'image'))fail();
  keyByProfile.set(entry.id,entry.secret);
 }
 for(const profile of profiles){
  if(!shape(profile,['id','name','endpoint','model','revision','test'],['id','endpoint','model','revision'])||
    has(profile,'name')&&!cleanString(profile.name,80,true)||!identifier(profile.revision)||profileIds.has(profile.id))fail();
  checkImageEndpoint(profile);
  const connection=Image.profileConnection(profile);
  if(!connection)fail();
  if(has(profile,'test'))checkTest(profile.test,connection,keyByProfile.get(profile.id));
  profileIds.add(profile.id);
 }
 if(keys.profiles.some(entry=>!profileIds.has(entry.id)))fail();
 if(has(config,'test')){
  const connection=Image.configuredConnections({imageConnection:config},has(keys,'seedream')).connection;
  checkTest(config.test,connection,connection.provider==='seedream'?keys.seedream:keys.custom);
 }
}

function validate(payload,data){
 validateStructure(data);
 if(!Array.isArray(payload?.connections))fail();
 const byId=new Map();
 for(const connection of payload.connections){
  if(!connection||!identifier(connection.id)||byId.has(connection.id)||connection.credentialRef||connection.apiKey||connection.api_key)fail();
  byId.set(connection.id,connection);
 }
 for(const record of data.text){
  const connection=byId.get(record.id);
  if(!connection||!cleanString(connection.provider,200)||
    D.validateConnection(connection).length||record.verification&&D.validateConnection(connection,{complete:true}).length||
    D.connectionFingerprint({...connection,credentialVersion:record.credentialVersion})!==record.fingerprint)fail();
 }
 return data;
}

async function stage(service,payload,data){
 validate(payload,data);
 const references=new Set();
 const rollback=async()=>{
  const pending=[...references];references.clear();
  const results=await Promise.allSettled(pending.map(ref=>Promise.resolve().then(()=>service.vault.remove(ref))));
  if(results.some(result=>result.status==='rejected'))D.fail('RECOVERY','已暂存的系统凭据未能全部清理。');
 };
 async function save(secret){
  if(!secret)return null;
  if(!service.vault||service.demo)unavailable();
  const ref=await service.vault.set(secret);
  if(!/^credential-[a-f0-9-]+$/i.test(ref||'')||references.has(ref))unavailable();
  references.add(ref);
  return ref;
 }
 try{
  const textRecords=new Map(data.text.map(record=>[record.id,record]));
  const connections=[];
  for(const connection of payload.connections){
   const record=textRecords.get(connection.id),verification=record?.verification;
   connections.push({...D.clone(connection),credentialRef:await save(record?.secret),credentialVersion:record?.credentialVersion||0,
    testedFingerprint:verification?.fingerprint||null,capabilities:verification?.capabilities||[]});
  }
  const imageConnection=D.clone(data.imageConnection);
  if(imageConnection){
   const {imageKeys:keys}=data;
   imageConnection.seedreamCredentialRef=await save(keys.seedream);
   if(imageConnection.custom)imageConnection.custom.credentialRef=await save(keys.custom);
   const profiles=new Map(keys.profiles.map(entry=>[entry.id,entry.secret]));
   for(const profile of imageConnection.profiles||[])profile.credentialRef=await save(profiles.get(profile.id));
  }
  return {connections,imageConnection,rollback};
 }catch(error){await rollback();throw error;}
}

function hasSecrets(data){return !!(data.text.length||data.imageKeys.seedream||data.imageKeys.custom||data.imageKeys.profiles.length);}

async function sealLocal(service,data){
 validateStructure(data);
 if(!hasSecrets(data))return {version:VERSION,mode:'metadata',data:D.clone(data)};
 if(typeof service.vault?.sealBackup!=='function')unavailable();
 const bytes=await service.vault.sealBackup(JSON.stringify(data));
 if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>MAX_SEALED)fail();
 return {version:VERSION,mode:'dpapi',ciphertext:bytes.toString('base64')};
}

async function openLocal(service,sealed){
 if(sealed?.version!==VERSION)fail();
 if(sealed.mode==='metadata'){
  if(!shape(sealed,['version','mode','data']))fail();
  validateStructure(sealed.data);
  if(hasSecrets(sealed.data))fail();
  return D.clone(sealed.data);
 }
 if(sealed.mode!=='dpapi'||!shape(sealed,['version','mode','ciphertext'])||typeof sealed.ciphertext!=='string'||
  !sealed.ciphertext.length||sealed.ciphertext.length>Math.ceil(MAX_SEALED/3)*4||sealed.ciphertext.length%4||!/^[A-Za-z0-9+/]+={0,2}$/.test(sealed.ciphertext))fail();
 if(typeof service.vault?.openBackup!=='function')unavailable();
 const bytes=Buffer.from(sealed.ciphertext,'base64');
 if(bytes.length>MAX_SEALED||bytes.toString('base64')!==sealed.ciphertext)fail();
 const value=await service.vault.openBackup(bytes);
 if(typeof value!=='string'||Buffer.byteLength(value)>MAX_SEALED)fail();
 let data;
 try{data=JSON.parse(value,(key,entry)=>{
  if(['__proto__','prototype','constructor'].includes(key))fail();
  return entry;
 });}catch{fail();}
 validateStructure(data);
 return data;
}

module.exports={collect,validate,stage,sealLocal,openLocal};
