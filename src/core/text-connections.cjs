'use strict';

const D = require('./domain.cjs');
const Closed = require('./closed-round.cjs');

function connectionOrigin(endpoint) {
  try { return new URL(endpoint).origin; } catch { return null; }
}

function prepare(service, state, raw, expectedVersion) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) D.fail('VALIDATION','请填写文本连接配置。');
  const existing = state.connections.find(item => item.id === raw.id);
  if (existing) service.assertVersion(existing.version, expectedVersion);
  else if (expectedVersion !== 0) D.fail('NOT_FOUND','连接不存在');
  const connection = {
    id:existing?.id || D.id('connection'), name:typeof raw.name === 'string' ? raw.name.trim() : raw.name,
    provider:raw.provider, protocol:raw.protocol,
    baseUrl:typeof raw.baseUrl === 'string' ? raw.baseUrl.trim().replace(/\/+$/,'') : '',
    model:typeof raw.model === 'string' ? raw.model.trim() : '', timeout:Number(raw.timeout),
    jsonMode:raw.jsonMode || 'prompt', thinking:raw.thinking || 'default', version:(existing?.version || 0) + 1
  };
  const errors = D.validateConnection(connection);
  if (errors.length) D.fail('VALIDATION',errors.join('；'));
  return { existing, connection };
}

async function mutateCredential(service, action, input, secret, update) {
  if (secret && (!service.vault || service.demo)) {
    D.fail('UNAVAILABLE',service.demo?'体验模式不接收真实API密钥':'当前环境没有系统凭据服务');
  }
  const ref = secret ? await service.vault.set(secret) : null;
  let previousRef, applied = false, result;
  try {
    result = service.tx(action,state=>{
      Closed.enforce(state, action, input);
      const change = update(state, ref);
      previousRef = change.previousRef;
      applied = true;
      return change.result;
    },input);
  } catch (error) {
    if (ref) await service.vault.remove(ref).catch(()=>{});
    throw error;
  }
  if (!applied && ref) await service.vault.remove(ref).catch(()=>{});
  if (applied && previousRef && previousRef !== ref && service.vault) await service.vault.remove(previousRef).catch(()=>{});
  return result;
}

function optionalSecret(secret) {
  if (secret === undefined) return '';
  if (typeof secret !== 'string' || secret.length > 16384) D.fail('VALIDATION','密钥过长或格式无效。');
  return secret.trim();
}

async function save(service, input) {
  const action = 'connection.save';
  const cached = service.store.operation(input.operationKey, action);
  if (cached) return cached;
  const secret = optionalSecret(input.secret);
  if (secret) prepare(service, service.read(), input.connection, input.expectedVersion);
  return mutateCredential(service, action, input, secret, (state, ref) => {
    const {existing, connection} = prepare(service, state, input.connection, input.expectedVersion);
    const origin = connectionOrigin(existing?.baseUrl);
    const sameService = !origin || origin === connectionOrigin(connection.baseUrl);
    const oldRef = existing?.credentialRef || null;
    connection.credentialRef = ref || (sameService ? oldRef : null);
    connection.credentialVersion = (existing?.credentialVersion || 0) + Number(connection.credentialRef !== oldRef);
    if (existing && D.connectionFingerprint(existing) === D.connectionFingerprint(connection)) {
      connection.testedFingerprint = existing.testedFingerprint;
      connection.capabilities = existing.capabilities || [];
    } else {
      Object.assign(connection,{ testedFingerprint:null,capabilities:[],modelDisplayName:null,modelDiscoveredAt:null,
        lastResponseModel:null,lastVerifiedAt:null,modelInputModalities:null,modelMetadataFingerprint:null });
    }
    if (existing) Object.assign(existing,connection);
    else state.connections.push(connection);
    return { result:{id:connection.id,version:connection.version}, previousRef:connection.credentialRef === oldRef ? null : oldRef };
  });
}

async function saveCredential(service, input) {
  const action = 'connection.credential';
  const cached = service.store.operation(input.operationKey, action);
  if (cached) return cached;
  const secret = optionalSecret(input.secret);
  if (!secret) D.fail('VALIDATION','密钥不能为空或过长');
  const current = service.find(service.read(),'connections',input.id,'连接');
  service.assertVersion(current.version,input.expectedVersion);
  return mutateCredential(service, action, input, secret, (state, ref) => {
    const connection = service.find(state,'connections',input.id,'连接');
    service.assertVersion(connection.version,input.expectedVersion);
    const previousRef = connection.credentialRef;
    connection.credentialRef = ref;
    connection.credentialVersion = (connection.credentialVersion || 0) + 1;
    connection.version++;
    connection.testedFingerprint = null;
    connection.capabilities = [];
    return { result:{id:connection.id,version:connection.version},previousRef };
  });
}

function publicConnections(state) {
  const connections = new Map(state.connections.map(connection=>[connection.id,{ connection,fingerprint:D.connectionFingerprint(connection) }]));
  const terminal = new Set(['succeeded','failed','uncertain','interrupted']);
  for (let index=state.jobs.length-1;index>=0;index--) {
    const job = state.jobs[index];
    if (job.kind !== 'connectionTest' || !terminal.has(job.status)) continue;
    const target = connections.get(job.connectionId);
    if (!target || target.checked || target.fingerprint !== job.connectionFingerprint) continue;
    target.checked = true;
    const passed = job.status === 'succeeded';
    if (passed && target.connection.testedFingerprint !== target.fingerprint) continue;
    target.testStatus = {
      state:passed?'passed':'failed',at:job.updatedAt || job.createdAt,
      structured:job.connectionTestStructured === true || job.result?.capability === 'json-text',
      ...(!passed && { message:job.error?.message || '连接测试尚未确认，请重试。' })
    };
  }
  return [...connections.values()].map(({connection,testStatus})=>{
    const {credentialRef,...publicConnection}=connection;
    return {...publicConnection,hasCredential:!!credentialRef,...(testStatus && { testStatus })};
  });
}

module.exports = { save, saveCredential, publicConnections };
