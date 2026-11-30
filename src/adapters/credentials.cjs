'use strict';
const fs=require('node:fs/promises'),{existsSync}=require('node:fs'),path=require('node:path');
const {fail,id}=require('../core/domain.cjs');
const details=reason=>({kind:'credential',reason});
const temporaryDecryptionMessage='safeStorage.decryptStringAsync is temporarily unavailable. Please try again.';
class CredentialVault{
 constructor(directory,safeStorage){this.directory=directory;this.safeStorage=safeStorage;}
 has(reference){return typeof reference==='string'&&/^credential-[a-f0-9-]+$/.test(reference)&&existsSync(path.join(this.directory,reference+'.bin'));}
 async available(){if(!this.safeStorage)return false;try{return this.safeStorage.isAsyncEncryptionAvailable?await this.safeStorage.isAsyncEncryptionAvailable():this.safeStorage.isEncryptionAvailable();}catch{return false;}}
 async set(secret,reference){
  if(!await this.available())fail('CREDENTIAL_UNAVAILABLE','系统加密凭据服务不可用，密钥未保存。',details('unavailable'));
  if(typeof secret!=='string'||!secret.trim()||secret.length>16384)fail('VALIDATION','密钥不能为空或过长');
  if(reference&&!/^credential-[a-f0-9-]+$/.test(reference))fail('VALIDATION','凭据记录标识无效');
  secret=secret.trim();const ref=reference||id('credential'),file=path.join(this.directory,ref+'.bin'),tmp=file+'.'+id('save')+'.tmp';let handle,ownsTemporary=false;
  const verify=async bytes=>{
   const result=typeof this.safeStorage.decryptStringAsync==='function'?await this.safeStorage.decryptStringAsync(bytes):this.safeStorage.decryptString(bytes),plain=typeof result==='string'?result:result?.result;
   if(typeof plain!=='string'||plain!==secret)throw Error('Credential verification failed');
  };
  try{
   const encrypted=typeof this.safeStorage.encryptStringAsync==='function'?await this.safeStorage.encryptStringAsync(secret):this.safeStorage.encryptString(secret);
   if(!Buffer.isBuffer(encrypted)||!encrypted.length)throw Error('Invalid encrypted credential');
   // Verify with the selected OS-backed reader before replacing any record.
   // A failed async check must not silently fall back to another provider.
   await verify(encrypted);await fs.mkdir(this.directory,{recursive:true});
   handle=await fs.open(tmp,'wx',0o600);ownsTemporary=true;await handle.writeFile(encrypted);await handle.sync();await handle.close();handle=null;
   const persisted=await fs.readFile(tmp);if(!persisted.equals(encrypted))throw Error('Credential write verification failed');await verify(persisted);
   await fs.rename(tmp,file);ownsTemporary=false;return ref;
  }catch{
   fail('CREDENTIAL_UNAVAILABLE','本机凭据保存校验未通过，密钥未保存，原凭据记录已保留。请完整退出应用后重新保存。',details('unavailable'));
  }finally{
   if(handle)await handle.close().catch(()=>{});
   if(ownsTemporary)await fs.unlink(tmp).catch(()=>{});
  }
 }
 async get(reference){
  if(!reference||!/^credential-[a-f0-9-]+$/.test(reference))fail('CREDENTIAL','请先配置此连接的密钥',details('not-configured'));
  if(!await this.available())fail('CREDENTIAL_UNAVAILABLE','系统加密凭据服务不可用，请完整退出应用（包括托盘）后重开再试。原加密记录已保留，本次尚未向模型发送请求。',details('unavailable'));
  let bytes;try{bytes=await fs.readFile(path.join(this.directory,reference+'.bin'));}catch{fail('CREDENTIAL','密钥记录缺失，请在此连接重新保存密钥。',details('record-missing'));}
  const asynchronous=typeof this.safeStorage.decryptStringAsync==='function';
  try{
   const result=asynchronous?await this.safeStorage.decryptStringAsync(bytes):this.safeStorage.decryptString(bytes),secret=typeof result==='string'?result:result?.result;
   if(typeof secret!=='string'||!secret.trim())throw Error('Invalid decrypted credential');return secret;
  }catch(error){
   // Electron 45 can expose both OS-backed readers. Try the exact same bytes
   // once with the legacy reader; never rewrite or migrate a credential here.
   if(asynchronous&&typeof this.safeStorage.decryptString==='function')try{const compatible=this.safeStorage.decryptString(bytes);if(typeof compatible==='string'&&compatible.trim())return compatible;}catch{}
   const temporary=error?.message===temporaryDecryptionMessage;
   fail('CREDENTIAL',temporary?'本机凭据服务暂时无法解密，请完整退出应用（包括托盘）后重开再试。原加密记录已保留，本次尚未向模型发送请求。':'本机已保存的密钥无法解密。请完整退出应用（包括托盘）后重开；若仍失败，请在此连接的密码框重新保存密钥。原加密记录已保留，本次尚未向模型发送请求。',details(temporary?'temporary':'decrypt-failed'));
  }
 }

 async remove(reference){if(reference&&/^credential-[a-f0-9-]+$/.test(reference))await fs.unlink(path.join(this.directory,reference+'.bin')).catch(error=>{if(error.code!=='ENOENT')throw error;});}

 async sealBackup(value){
  if(!await this.available())fail('CREDENTIAL_UNAVAILABLE','本机凭据服务不可用，无法加密备份中的密钥。',details('unavailable'));
  let encrypted;
  try{
   encrypted=typeof this.safeStorage.encryptStringAsync==='function'?await this.safeStorage.encryptStringAsync(value):this.safeStorage.encryptString(value);
  }catch{fail('CREDENTIAL_UNAVAILABLE','备份中的密钥无法用本机系统加密。',details('unavailable'));}
  if(!Buffer.isBuffer(encrypted)||!encrypted.length||await this.openBackup(encrypted)!==value)fail('CREDENTIAL_UNAVAILABLE','备份密钥加密校验失败。',details('unavailable'));
  return encrypted;
 }

 async openBackup(encrypted){
  if(!await this.available())fail('CREDENTIAL_UNAVAILABLE','本机凭据服务不可用，无法读取备份中的密钥。',details('unavailable'));
  try{
   const result=typeof this.safeStorage.decryptStringAsync==='function'?await this.safeStorage.decryptStringAsync(encrypted):this.safeStorage.decryptString(encrypted);
   const value=typeof result==='string'?result:result?.result;
   if(typeof value==='string'&&value.length)return value;
  }catch{}
  if(typeof this.safeStorage.decryptStringAsync==='function'&&typeof this.safeStorage.decryptString==='function')try{
   const value=this.safeStorage.decryptString(encrypted);
   if(typeof value==='string'&&value.length)return value;
  }catch{}
  fail('CREDENTIAL','此备份中的密钥无法由当前电脑解密。请在原电脑导出加密迁移包。',details('decrypt-failed'));
 }
}
module.exports={CredentialVault};
