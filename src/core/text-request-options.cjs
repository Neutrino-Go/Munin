'use strict';
const {connectionFingerprint,fail,hash}=require('./domain.cjs');
const {reasoningOptions,serviceTierOptions}=require('../adapters/models.cjs');

function verified(connection){
 return !!connection&&(connection.provider==='本地模型'||!!connection.credentialRef)&&connection.testedFingerprint===connectionFingerprint(connection)&&connection.capabilities?.includes('text');
}
function target(connection){
 const {provider,protocol,baseUrl,model}=connection;
 return hash({provider,protocol,baseUrl,model});
}
function choices(state){
 return state.connections.filter(verified).map(connection=>({
  id:connection.id,name:connection.name,model:connection.model,modelDisplayName:connection.modelDisplayName||connection.model,
  provider:connection.provider,fingerprint:connectionFingerprint(connection),
  reasoningOptions:reasoningOptions(connection),serviceTierOptions:serviceTierOptions(connection)
 }));
}
const modelKey=connection=>connection?.id&&connection.model?JSON.stringify([connection.id,connection.model]):'';
function activeConnection(state){
 const draft=state.assistantDraft;
 const stored=state.system.activeTextModel||draft?.modelScopes?.selected?.[draft.mode==='product'?'product':'study'];
 const ready=state.connections.filter(verified);
 const assistant=state.tasks.find(task=>task.id==='assistant');
 return ready.find(connection=>modelKey(connection)===stored)
  || ready.find(connection=>connection.id===assistant?.connectionId) || ready[0];
}
function defaultConnection(state,rule){
 if(rule?.capability==='text'||['summary','questions','grading','round','analysis','assistant'].includes(rule?.id)){
  return activeConnection(state);
 }
 return state.connections.find(connection=>connection.id===rule?.connectionId);
}
function selectActive(service,input){
 const key=input.key;
 if(typeof key!=='string'||!key||key.length>1024)fail('VALIDATION','请选择已检测的文本模型');
 const connections=service.store.readTextConnections();
 if(!connections.some(connection=>modelKey(connection)===key&&verified(connection)))fail('CAPABILITY','所选模型连接需要完成文本测试');
 service.store.runtime({activeTextModel:key});
 return {key};
}
function resolve(state,options){
 if(options===undefined)return null;
 if(!options||typeof options.connectionId!=='string'||typeof options.connectionFingerprint!=='string'||typeof options.reasoningEffort!=='string'||options.serviceTier!==undefined&&typeof options.serviceTier!=='string')fail('VALIDATION','模型请求选项无效，请重新选择');
 const connection=state.connections.find(item=>item.id===options.connectionId);
 if(!verified(connection))fail('CAPABILITY','所选模型连接需要完成文本测试');
 const fingerprint=connectionFingerprint(connection);
 if(fingerprint!==options.connectionFingerprint)fail('CAPABILITY','所选模型连接配置已更新，请重新选择');
 const serviceTier=options.serviceTier==='auto'?undefined:options.serviceTier;
 validateOptions(connection,options.reasoningEffort,serviceTier);
 const preferences={reasoningEffort:options.reasoningEffort,...(serviceTier!==undefined&&{serviceTier})};
 return {connection,requestOptions:{connectionId:connection.id,connectionFingerprint:fingerprint,...preferences},
  fields:{textRequestOptions:{target:target(connection),...preferences}}};
}
function validateOptions(connection,effort,tier){
 if(effort!=='default'&&!reasoningOptions(connection).includes(effort))fail('CAPABILITY','所选模型不支持此推理强度');
 if(tier!==undefined&&!serviceTierOptions(connection).includes(tier))fail('CAPABILITY','所选模型不支持此速度档位');
}
function retryConnection(state,job){
 const connection=state.connections.find(item=>item.id===job.connectionId);
 if(!verified(connection))fail('CAPABILITY','请重新测试本次请求所用的模型连接后再重试');
 if(target(connection)!==job.textRequestOptions.target)fail('CAPABILITY','本次请求所选模型已修改，请从输入处重新选择后发送');
 validateOptions(connection,job.textRequestOptions.reasoningEffort,job.textRequestOptions.serviceTier);
 return connection;
}

module.exports={choices,resolve,retryConnection,verified,activeConnection,defaultConnection,modelKey,selectActive};
