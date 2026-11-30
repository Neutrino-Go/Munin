'use strict';

const D = require('./domain.cjs');
const Closed = require('./closed-round.cjs');
const Seedream = require('../adapters/seedream-image.cjs');
const Gemini = require('../adapters/gemini-image.cjs');
const { requestImage, imageExtension } = require('../adapters/image-generation.cjs');
const ImageHistory = require('./image-history.cjs');

// Keep the existing Windows-encrypted Seedream key when upgrading a library.
const seedreamCredential = 'credential-5eed5eed-0464-4e50-a55a-500f1a5c0001';
const compatibleProvider = 'openai-compatible';
const imageSaveAction = 'cover.image.save';
const imageProfileSaveAction = 'cover.image.profile.save';
const imageTestAction = 'cover.image.test';
const imageTestRequestAction = 'cover.image.test.request';
const imageGenerateAction = 'cover.image.generate';
const seedreamGenerateAction = 'cover.seedream.generate';
const seedreamOrigin = new URL(Seedream.ENDPOINT).origin;
const openAIEndpoint = 'https://api.openai.com/v1/images/generations';
const untested = Object.freeze({ state: 'untested' });
const maxReferenceBytes = 5 * 1024 * 1024;
const profileId = value => typeof value === 'string' && /^image-profile-[a-f0-9-]{36}$/i.test(value);

function connectionInfo(provider, endpoint, model) {
  const seedream = endpoint === Seedream.ENDPOINT && model === Seedream.MODEL;
  const gemini = Gemini.isEndpoint(endpoint);
  const image25 = endpoint === openAIEndpoint && /^gpt-image-2\.5-(?:sunburst|flare)(?:-2026-09-08)?$/.test(model);
  const historyKey = D.hash({ provider, endpoint, model });
  return {
    provider,
    providerLabel: seedream ? '火山方舟' :
      gemini ? 'Google Gemini' : endpoint === openAIEndpoint ? 'OpenAI' : '自定义兼容接口',
    endpoint,
    model,
    label: seedream ? 'Seedream 5.0 Flash' : model,
    ...(gemini && { requestCapabilities: Gemini.requestCapabilities(model) }),
    ...(image25 && { requestCapabilities: { thinkingLevels: ['low', 'medium', 'high'], complexity: true } }),
    historyKey,
    fingerprint: historyKey
  };
}

const seedreamConnection = Object.freeze(connectionInfo('seedream', Seedream.ENDPOINT, Seedream.MODEL));
const emptyCompatibleConnection = Object.freeze(connectionInfo(compatibleProvider, '', ''));

function normalizeEndpoint(value) {
  const endpoint = typeof value === 'string' ? value.trim() : '';
  let url;
  try {
    if (!/^https:\/\//i.test(endpoint) || endpoint.length > 2048 || /[\s\\?#]/.test(endpoint)) throw Error('Invalid endpoint');
    url = new URL(endpoint);
    if (url.protocol !== 'https:' || url.username || url.password) throw Error('Invalid endpoint');
  } catch {
    D.fail('VALIDATION', '请填写 HTTPS 图像接口地址。地址中不能包含账号、密码、查询参数或片段。');
  }
  const inputPath = url.pathname.replace(/\/+$/, '');
  if (url.origin === Gemini.ORIGIN) {
    const nativeEndpoint = inputPath ? url.origin + inputPath : Gemini.BASE_URL;
    if (Gemini.isEndpoint(nativeEndpoint)) return nativeEndpoint;
  }
  const pathname = inputPath || (url.origin === seedreamOrigin ? '/api/v3' : '/v1');
  url.pathname = pathname.endsWith('/images/generations') ? pathname : pathname + '/images/generations';
  return url.href;
}

function normalizeCustom(input) {
  const endpoint = normalizeEndpoint(input.endpoint);
  const model = typeof input.model === 'string' ? input.model.trim() : '';
  if (!model || model.length > 160 || /[\u0000-\u001f\u007f]/.test(model)) {
    D.fail('VALIDATION', '请填写图像服务提供的模型 ID。');
  }
  if (Gemini.isEndpoint(endpoint)) Gemini.validateModel(model);
  return connectionInfo(compatibleProvider, endpoint, model);
}

function configuredConnections(system, hasLegacyKey) {
  const saved = system?.imageConnection;
  let custom = emptyCompatibleConnection;
  if (saved?.custom) {
    try {
      custom = normalizeCustom(saved.custom);
    } catch {
      // An unreadable local preference leaves this channel unconfigured.
    }
  }
  const connection = saved?.provider === compatibleProvider ? custom :
    saved?.provider === 'seedream' || hasLegacyKey ? seedreamConnection : emptyCompatibleConnection;
  const revision = saved?.connectionRevision;
  return {
    connection: {
      ...connection,
      ...(revision && { fingerprint: D.hash({ fingerprint: connection.fingerprint, revision }) }),
      ...(saved?.name && { profileName: saved.name })
    },
    presets: [seedreamConnection, custom]
  };
}

function publicConfig(service, system = service.store.readRuntimeSettings().system) {
  return configuredConnections(system, hasLegacyCredential(service,system)).connection;
}

function verifiedModelConnections(service, system, primary = publicConfig(service, system)) {
  if (service.demo || !service.vault) return [];
  const records = [[primary, system?.imageConnection?.test], ...profileRecords(system).map(profile => [profileConnection(profile), profile?.test])];
  return records.filter(([connection, test]) => {
    if (!connection?.model || test?.result?.state !== 'passed' || test.fingerprint !== connection.fingerprint) return false;
    const ref = credentialFor(connection, system);
    return ref && (typeof service.vault.has !== 'function' || service.vault.has(ref));
  }).map(([connection]) => connection);
}

function profileRecords(system) {
  const profiles = system?.imageConnection?.profiles;
  return Array.isArray(profiles) ? profiles : [];
}

function profileConnection(profile) {
  if (!profileId(profile?.id) || typeof profile.revision !== 'string') return null;
  try {
    const connection = normalizeCustom(profile);
    return {
      ...connection,
      profileId: profile.id,
      profileName: profile.name,
      historyKey: D.hash({ historyKey: connection.historyKey, profileId: profile.id }),
      fingerprint: D.hash({ fingerprint: connection.fingerprint, profileId: profile.id, revision: profile.revision })
    };
  } catch {
    return null;
  }
}

function selectedConnection(service, system, fingerprint) {
  const primary = publicConfig(service, system);
  if (fingerprint === undefined || fingerprint === primary.fingerprint) return primary;
  return profileRecords(system).map(profileConnection).find(connection=>connection?.fingerprint===fingerprint) || null;
}

function seedreamReference(system) {
  const config = system?.imageConnection;
  if (config === null || Object.hasOwn(config || {},'seedreamCredentialRef')) return config?.seedreamCredentialRef || null;
  return seedreamCredential;
}

function hasLegacyCredential(service,system) {
  if (service.demo || !service.vault) return false;
  const reference = seedreamReference(system);
  return !!reference && (typeof service.vault.has !== 'function' || service.vault.has(reference));
}

function credentialFor(connection, system) {
  if (connection.profileId) {
    const profile = profileRecords(system).find(item=>item?.id===connection.profileId);
    return profile?.endpoint === connection.endpoint ? profile.credentialRef || null : null;
  }
  if (connection.provider === 'seedream') return seedreamReference(system);
  const custom = system?.imageConnection?.custom;
  if (custom?.endpoint === connection.endpoint) return custom.credentialRef || null;
  return null;
}

async function configuredCredential(service, system, connection, available) {
  const ref = credentialFor(connection, system);
  if (!available || !ref) return false;
  try {
    return !!await service.vault.get(ref);
  } catch {
    return false;
  }
}

async function imageStatus(service, legacy = false) {
  const { system } = service.store.readRuntimeSettings();
  const choices = configuredConnections(system, hasLegacyCredential(service,system));
  const connection = legacy ? seedreamConnection : choices.connection;
  const available = !service.demo && !!service.vault && await service.vault.available();
  const configured = await configuredCredential(service, system, connection, available);
  const result = { available, configured };
  if (legacy) return result;
  if (!configured && !system.imageConnection?.provider) choices.connection = emptyCompatibleConnection;
  const lastTest = system.imageConnection?.test;
  const test = configured && lastTest?.fingerprint === connection.fingerprint ? lastTest.result : untested;
  const models = configured && connection.model ? [connection] : [];
  const profiles = [];
  for (const profile of profileRecords(system)) {
    const extra = profileConnection(profile);
    if (!extra) continue;
    const ready = await configuredCredential(service, system, extra, available);
    const test = ready && profile.test?.fingerprint === extra.fingerprint ? profile.test.result : untested;
    profiles.push({ id:extra.profileId, name:extra.profileName, connection:extra, configured:ready, test });
    if (ready) models.push(extra);
  }
  return { ...result, ...choices, test, models, profiles };
}

async function testedStatus(service, connection) {
  const status = await imageStatus(service);
  const test = connection.profileId ? status.profiles.find(item=>item.id===connection.profileId)?.test : status.test;
  return { ...status, testedConnection: { fingerprint:connection.fingerprint, test:test || untested } };
}

function requireVault(service) {
  if (!service.vault || service.demo) {
    D.fail('CREDENTIAL_UNAVAILABLE', '请在支持本机加密凭据的桌面应用中配置图像 API Key。');
  }
}

function validateSecret(secret) {
  if (typeof secret !== 'string' || !/^[\x21-\x7e]{1,512}$/.test(secret.trim())) {
    D.fail('VALIDATION', '请填写有效的图像 API Key。');
  }
  return secret.trim();
}

function requireIdle(service) {
  if (service.imageConnectionSaving || service.imageGenerationInFlight) {
    D.fail('BUSY', '图像连接正在保存、测试或生成图片，请等待当前操作完成。');
  }
}

function imageConnectionName(value) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.trim().length > 80 || /[\u0000-\u001f\u007f]/.test(value)) {
    D.fail('VALIDATION','连接名称最多 80 字。');
  }
  return value.trim();
}

function verifyConnectionEdit(current, input) {
  if (input.expectedFingerprint !== undefined && current?.fingerprint !== input.expectedFingerprint ||
      input.expectedName !== undefined && (current?.profileName || '') !== input.expectedName) {
    D.fail('CONFLICT','图像连接已变化，请重新打开设置。');
  }
}

function invalidateTest(connection) {
  const next = { ...connection, connectionRevision: D.id('image-connection') };
  delete next.test;
  return next;
}

async function replaceSeedreamCredential(service, secret, action, input) {
  const ref = await service.vault.set(secret);
  let previousRef;
  try {
    service.tx(action, state => {
      Closed.enforce(state, action, input);
      previousRef = seedreamReference(state.system);
      const next = {...state.system.imageConnection,seedreamCredentialRef:ref};
      state.system.imageConnection = next.provider === compatibleProvider ? next : invalidateTest(next);
    });
  } catch(error) {
    await service.vault.remove(ref).catch(()=>{});
    throw error;
  }
  if (previousRef && previousRef !== seedreamCredential) await service.vault.remove(previousRef).catch(()=>{});
}

async function saveLegacyCredential(service, input) {
  requireVault(service);
  requireIdle(service);
  const secret = validateSecret(input.secret);
  service.imageConnectionSaving = true;
  try {
    await replaceSeedreamCredential(service, secret, 'cover.seedream.credential', input);
    return { available: true, configured: true };
  } finally {
    service.imageConnectionSaving = false;
  }
}

async function saveImageConnection(service, input) {
  requireVault(service);
  requireIdle(service);
  if (input.provider !== 'seedream' && input.provider !== compatibleProvider) {
    D.fail('VALIDATION', '请选择图像服务接口。');
  }
  const seedream = input.provider === 'seedream';
  const connection = seedream ? seedreamConnection : normalizeCustom(input);
  const secret = input.secret === undefined || input.secret === '' ? '' : validateSecret(input.secret);
  const name = imageConnectionName(input.name);
  const original = service.store.readRuntimeSettings().system;
  verifyConnectionEdit(publicConfig(service, original), input);
  if (input.expectedFingerprint !== undefined && !secret && !credentialFor(connection, original)) {
    D.fail('CREDENTIAL','请输入此图像连接的 API Key。');
  }
  service.imageConnectionSaving = true;
  try {
    const { system } = service.store.readRuntimeSettings();
    const current = system.imageConnection;
    const previousCustom = current?.custom;
    let custom = previousCustom;
    const newRef = secret ? await service.vault.set(secret) : null;
    if (!seedream) {
      custom = { endpoint: connection.endpoint, model: connection.model, credentialRef: newRef || credentialFor(connection, system) };
    }
    const next = { ...current, provider: connection.provider, ...(custom && { custom }), ...(name !== undefined && { name }),
      ...(seedream && newRef && {seedreamCredentialRef:newRef}) };
    const testChanged = !!newRef || current?.provider !== next.provider || !D.equal(current?.custom, next.custom);
    const expected = publicConfig(service, system);
    try {
      if (!D.equal(current, next)) service.tx(imageSaveAction, state => {
        Closed.enforce(state, imageSaveAction, input);
        verifyConnectionEdit(publicConfig(service,state.system),{expectedFingerprint:expected.fingerprint,expectedName:expected.profileName||''});
        state.system.imageConnection = testChanged ? invalidateTest(next) : next;
        return { saved: true };
      });
    } catch (error) {
      if (newRef) await service.vault.remove(newRef).catch(() => {});
      throw error;
    }
    const previousRef = previousCustom?.credentialRef;
    if (previousRef && previousRef !== custom?.credentialRef) {
      await service.vault.remove(previousRef).catch(() => {});
    }
    const previousSeedreamRef=seedream && newRef && seedreamReference(system);
    if (previousSeedreamRef && previousSeedreamRef !== seedreamCredential) await service.vault.remove(previousSeedreamRef).catch(()=>{});
    return await imageStatus(service);
  } finally {
    service.imageConnectionSaving = false;
  }
}

async function saveImageProfile(service, input) {
  requireVault(service);
  requireIdle(service);
  if (input.id !== undefined && !profileId(input.id)) D.fail('VALIDATION','图像连接标识无效。');
  const connection = normalizeCustom(input);
  const secret = input.secret === undefined || input.secret === '' ? '' : validateSecret(input.secret);
  const requestedName = imageConnectionName(input.name);
  if (input.operationKey !== undefined && (typeof input.operationKey !== 'string' || !/^[a-z0-9_-]{16,120}$/i.test(input.operationKey))) {
    D.fail('VALIDATION','连接保存标识无效，请重新打开设置。');
  }
  const operationKey = input.operationKey && 'image-profile-save:' + input.operationKey;
  const inputHash = D.hash({ id:input.id, endpoint:connection.endpoint, model:connection.model, name:requestedName, hasSecret:!!secret });
  const existing = service.store.operation(operationKey,imageProfileSaveAction);
  if (existing) {
    if (existing.inputHash !== inputHash) D.fail('CONFLICT','此操作已用于另一图像连接。');
    return { ...await imageStatus(service), savedProfileId:existing.id };
  }
  const { system } = service.store.readRuntimeSettings();
  const records = profileRecords(system);
  const primary = publicConfig(service, system);
  const first = !input.id && !primary.model && !records.length;
  const previous = input.id ? records.find(item=>item?.id===input.id) : null;
  if (input.id && !previous) D.fail('NOT_FOUND','图像连接已变化，请重新打开设置。');
  verifyConnectionEdit(profileConnection(previous), input);
  const existingRef = previous?.endpoint === connection.endpoint ? previous.credentialRef : null;
  if (!existingRef && !secret) D.fail('CREDENTIAL','请输入此图像连接的 API Key。');

  service.imageConnectionSaving = true;
  try {
    const newRef = secret ? await service.vault.set(secret) : null;
    const id = first ? null : previous?.id || D.id('image-profile');
    const name = (requestedName ?? previous?.name) || '图像连接 ' + (records.length + 2);
    const changed = !previous || !!newRef || previous.endpoint !== connection.endpoint || previous.model !== connection.model;
    const next = {
      id, name, endpoint:connection.endpoint, model:connection.model, credentialRef:newRef || existingRef,
      revision:changed ? D.id('image-profile-revision') : previous.revision,
      ...(!changed && previous.test && { test:previous.test })
    };
    const saveId = D.id('image-profile-save');
    let result;
    try {
      result = service.tx(imageProfileSaveAction,state=>{
        Closed.enforce(state,imageProfileSaveAction,input);
        const current = profileRecords(state.system);
        if (previous && !current.some(item=>item?.id===id&&item.revision===previous.revision&&item.name===previous.name)) {
          D.fail('CONFLICT','图像连接已变化，请重新打开设置。');
        }
        if (first) {
          if (publicConfig(service,state.system).model || current.length) D.fail('CONFLICT','图像连接已变化，请重新打开设置。');
          state.system.imageConnection = invalidateTest({ ...state.system.imageConnection, provider:compatibleProvider, name:requestedName || '',
            custom:{ endpoint:next.endpoint, model:next.model, credentialRef:next.credentialRef } });
        } else {
          state.system.imageConnection = { ...state.system.imageConnection,
            profiles:previous ? current.map(item=>item?.id===id?next:item) : [...current,next] };
        }
        return { id,inputHash,saveId };
      },{operationKey});
    } catch (error) {
      if (newRef) await service.vault.remove(newRef).catch(()=>{});
      throw error;
    }
    if (result.saveId !== saveId) {
      if (newRef) await service.vault.remove(newRef).catch(()=>{});
      if (result.inputHash !== inputHash) D.fail('CONFLICT','此操作已用于另一图像连接。');
    } else if (previous?.credentialRef && previous.credentialRef !== next.credentialRef) {
      await service.vault.remove(previous.credentialRef).catch(()=>{});
    }
    return { ...await imageStatus(service), savedProfileId:result.id };
  } finally {
    service.imageConnectionSaving = false;
  }
}

function previouslyGenerated(service, requestKey, resultKey, inputHash, { requestAction, action, candidateExists, legacy }) {
  const request = service.store.operation(requestKey, requestAction);
  if (!request) return null;
  if (request.inputHash !== inputHash) D.fail('CONFLICT', '此操作已用于另一条生图请求。');
  const result = service.store.operation(resultKey, action);
  if (result && candidateExists(result)) return result;
  D.fail(legacy ? 'SEEDREAM_REQUEST_USED' : 'IMAGE_REQUEST_USED', '本次请求已提交过。请先核对服务端用量，再决定是否重新生成。');
}

function generateImage(connection, secret, prompt, kind, fetchImpl, { referenceImage, thinkingLevel, onReceipt } = {}) {
  if (connection.endpoint === Seedream.ENDPOINT && connection.model === Seedream.MODEL) {
    return Seedream.generate({ secret, prompt, kind, fetchImpl });
  }
  if (Gemini.isEndpoint(connection.endpoint)) {
    return Gemini.generate({ endpoint: connection.endpoint, model: connection.model, secret, prompt, kind, fetchImpl,
      referenceImage, thinkingLevel, onReceipt });
  }
  return requestImage({
    endpoint: connection.endpoint,
    provider: connection.providerLabel,
    body: { model: connection.model, prompt, n: 1, size: kind === 'icon' ? '1024x1024' : '1536x1024',
      ...(connection.requestCapabilities?.complexity && thinkingLevel !== undefined && { complexity: thinkingLevel }) },
    secret,
    fetchImpl
  });
}

function decodeReferenceImage(referenceImage) {
  const { mimeType, data } = referenceImage || {};
  if (!['image/png', 'image/jpeg'].includes(mimeType) || typeof data !== 'string' || !data.length) {
    D.fail('IMAGE_REFERENCE', '请选择有效的 PNG 或 JPEG 参考图。');
  }
  if (data.length > Math.ceil(maxReferenceBytes / 3) * 4) D.fail('LIMIT', '参考图大小不能超过 5 MB。');
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length > maxReferenceBytes) D.fail('LIMIT', '参考图大小不能超过 5 MB。');
  if (bytes.toString('base64') !== data || imageExtension(bytes) !== (mimeType === 'image/png' ? '.png' : '.jpg')) {
    D.fail('IMAGE_REFERENCE', '参考图的格式、编码或尺寸无效，请重新选择。');
  }
  return { bytes, inlineData: { mimeType, data } };
}

function trackImageRequest(service, requestId, connection, kind) {
  return require('./image-usage.cjs').track(service.store, { requestId, connection, kind });
}

async function testImageConnection(service, { operationKey, connectionFingerprint }) {
  requireVault(service);
  if (typeof operationKey !== 'string' || !/^[a-z0-9_-]{16,120}$/i.test(operationKey) ||
      typeof connectionFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(connectionFingerprint)) {
    D.fail('VALIDATION', '图像连接测试标识无效，请重新打开连接设置。');
  }
  const { system } = service.store.readRuntimeSettings();
  const connection = selectedConnection(service, system, connectionFingerprint);
  if (!connection) {
    D.fail('CONFLICT', '图像连接已变化，请重新打开连接设置后测试。');
  }
  const ref = credentialFor(connection, system);
  if (!ref || !connection.model) D.fail('CREDENTIAL', '请先保存图像 API 的服务地址、模型和密钥。');

  const requestKey = 'image-test-request:' + operationKey;
  const resultKey = 'image-test-result:' + operationKey;
  const replay = reservation => {
    if (reservation.fingerprint !== connectionFingerprint) {
      D.fail('CONFLICT', '此操作已用于另一图像连接的测试。');
    }
    if (!service.store.operation(resultKey, imageTestAction)) {
      D.fail('IMAGE_TEST_REQUEST_USED', '本次测试已提交过，结果尚未确认。请核对服务端用量后再测试。');
    }
    return testedStatus(service, connection);
  };
  requireIdle(service);
  const previous = service.store.operation(requestKey, imageTestRequestAction);
  if (previous) return replay(previous);

  service.imageGenerationInFlight = true;
  try {
    const secret = await service.vault.get(ref);
    const requestId = D.id('image-test');
    const checkConnection = state => {
      if (!selectedConnection(service, state.system, connectionFingerprint)) {
        D.fail('CONFLICT', '图像连接已变化，请重新打开连接设置后测试。');
      }
    };
    const reservation = service.tx(imageTestRequestAction, state => {
      Closed.enforce(state, imageTestAction, {});
      checkConnection(state);
      return { fingerprint: connectionFingerprint, requestId };
    }, { operationKey: requestKey });
    if (reservation.requestId !== requestId) return await replay(reservation);

    const accounting = trackImageRequest(service, requestId, connection, 'test');
    let result;
    try {
      const { bytes } = await generateImage(connection, secret,
        'A single blue circle on a plain white background, without text.', 'icon', service.fetchImpl,
        { onReceipt: accounting.onReceipt });
      accounting.received();
      if (service.io.validateAssistantImage && !await service.io.validateAssistantImage(bytes)) {
        D.fail('IMAGE', '服务端返回的图片无法解码。请核对接口、模型及服务端用量。');
      }
      result = { state: 'passed', at: D.now() };
    } catch (error) {
      const appError = error instanceof D.AppError ? error : null;
      const message = [400, 422].includes(appError?.details?.httpStatus)
        ? '服务端拒绝了测试请求。请核对图像接口地址、模型 ID 和 API Key。'
        : appError?.message || '无法验证服务端返回的图片。请核对服务端用量后再测试。';
      result = { state: 'failed', at: D.now(), code: appError?.code || 'IMAGE', message };
    }
    accounting.finish(result.state);
    service.tx(imageTestAction, state => {
      checkConnection(state);
      const test = { fingerprint: connectionFingerprint, result };
      if (connection.profileId) profileRecords(state.system).find(item=>item?.id===connection.profileId).test = test;
      else state.system.imageConnection = { ...state.system.imageConnection, test };
      return result;
    }, { operationKey: resultKey });
    return await testedStatus(service, connection);
  } finally {
    service.imageGenerationInFlight = false;
  }
}

async function generateAsset(service, { prompt, operationKey, connectionFingerprint, referenceImage, generationSessionId, referenceName, thinkingLevel, serviceTier }, options) {
  const { kind, targetKey, action, verifyTarget, saveCandidate, candidateExists, legacy = false } = options;
  const requestAction = legacy ? 'cover.seedream.request' : kind + '.image.request';
  const replayOptions = { requestAction, action, candidateExists, legacy };
  requireVault(service);
  if (typeof targetKey !== 'string' || !targetKey) {
    D.fail('VALIDATION', kind === 'cover' ? '请选择知识主题。' : '请选择要生成图标的知识条目。');
  }
  const hasReference = referenceImage !== undefined;
  const description = typeof prompt === 'string' ? (hasReference ? prompt : prompt.trim()) : '';
  if (!description.trim() || description.length > 300) D.fail('VALIDATION', '请输入 1 至 300 字的图片描述。');
  if (typeof operationKey !== 'string' || !/^[a-z0-9_-]{16,120}$/i.test(operationKey)) {
    D.fail('VALIDATION', '生图操作标识无效，请重新打开生成窗口。');
  }
  const generation = ImageHistory.generationMetadata({
    sessionId: generationSessionId === undefined ? operationKey : generationSessionId,
    prompt: description,
    referenceName: hasReference ? referenceName : undefined
  });
  if (!legacy && connectionFingerprint !== undefined &&
      (typeof connectionFingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(connectionFingerprint))) {
    D.fail('VALIDATION', '图像连接标识无效，请重新打开生成窗口。');
  }
  const { system } = service.store.readRuntimeSettings();
  const connection = legacy ? seedreamConnection : selectedConnection(service, system, connectionFingerprint) || publicConfig(service, system);
  if (thinkingLevel !== undefined && !connection.requestCapabilities?.thinkingLevels.includes(thinkingLevel)) {
    D.fail('VALIDATION', '当前图像模型不支持所选推理级别。');
  }
  if (serviceTier !== undefined) D.fail('VALIDATION', '当前图像模型不支持切换生成速度。');
  const requestControls = thinkingLevel === undefined ? {} : { thinkingLevel };
  if (hasReference && !Gemini.isEndpoint(connection.endpoint)) D.fail('IMAGE_REFERENCE', '参考图仅支持 Google Gemini 图像连接。');
  const reference = hasReference ? decodeReferenceImage(referenceImage) : null;
  const fingerprint = legacy ? connection.fingerprint : connectionFingerprint ?? connection.fingerprint;
  const target = kind === 'cover' ? { topic: targetKey } : { kind, targetKey };
  // Preserve existing retry hashes for callers that omitted history metadata.
  const inputHash = D.hash({
    ...target,
    prompt: description,
    ...(!legacy && { fingerprint }),
    ...(reference && { referenceHash: D.hash(reference.bytes) }),
    ...(generationSessionId !== undefined && { generationSessionId: generation.sessionId }),
    ...(generation.referenceName && { referenceName: generation.referenceName }),
    ...requestControls
  });
  const keyPrefix = legacy ? 'seedream-cover' : 'image-' + kind;
  const requestKey = keyPrefix + '-request:' + operationKey;
  const resultKey = keyPrefix + '-result:' + operationKey;
  const replay = previouslyGenerated(service, requestKey, resultKey, inputHash, replayOptions);
  if (replay) return replay;
  if (fingerprint !== connection.fingerprint) {
    D.fail('CONFLICT', '图像连接已变化。请重新打开生成窗口，核对将使用的模型。');
  }
  const ref = credentialFor(connection, system);
  if (!ref || !connection.model) D.fail('CREDENTIAL', '请先在「图像 API」中配置服务和密钥。');
  requireIdle(service);

  service.imageGenerationInFlight = true;
  try {
    if (reference && !await service.io.validateAssistantImage?.(reference.bytes)) {
      D.fail('IMAGE_REFERENCE', '参考图无法解码，请重新选择。');
    }
    const secret = await service.vault.get(ref);
    const requestId = D.id('image');
    const reservation = service.tx(requestAction, state => {
      Closed.enforce(state, action, {});
      verifyTarget(state);
      ImageHistory.assertGenerationOpen(state, kind, targetKey, generation.sessionId, connection);
      if (!legacy && !selectedConnection(service, state.system, fingerprint)) {
        D.fail('CONFLICT', '图像连接已变化。请重新打开生成窗口，核对将使用的模型。');
      }
      return { inputHash, requestId };
    }, { operationKey: requestKey });
    if (reservation.requestId !== requestId) {
      return previouslyGenerated(service, requestKey, resultKey, inputHash, replayOptions);
    }

    const accounting = trackImageRequest(service, requestId, connection, kind);
    try {
      const { bytes, extension } = await generateImage(connection, secret, description, kind, service.fetchImpl,
        { referenceImage: reference?.inlineData, ...requestControls, onReceipt: accounting.onReceipt });
      accounting.received();
      let saved;
      try {
        if (service.io.validateAssistantImage && !await service.io.validateAssistantImage(bytes)) {
          D.fail('IMAGE', '服务端返回的图片无法解码。请核对请求和用量。');
        }
        saved = await saveCandidate({ bytes, extension, connection, operationKey: resultKey,
          generation: { ...generation, historyKey: connection.historyKey } });
      } catch (error) {
        if (error instanceof D.AppError) throw error;
        D.fail('IMAGE_SAVE', '服务端已返回图片，但本机保存候选失败。请检查资料库目录和可用空间。');
      }
      accounting.finish('saved');
      return saved;
    } catch (error) {
      accounting.finish('failed');
      throw error;
    }
  } finally {
    service.imageGenerationInFlight = false;
  }
}

function generateCover(service, input, legacy = false) {
  const { topic } = input;
  const action = legacy ? seedreamGenerateAction : imageGenerateAction;
  let topicName;
  return generateAsset(service, input, {
    kind: 'cover',
    targetKey: topic,
    action,
    legacy,
    verifyTarget(state) {
      if (!D.hasTopic(state.knowledge, topic)) D.fail('VALIDATION', '请选择知识主题。');
      topicName = state.knowledge[topic];
    },
    candidateExists(result) {
      return !!service.store.readCover(result.id);
    },
    saveCandidate({ bytes, extension, connection, operationKey, generation }) {
      const timestamp = new Date().toLocaleString('zh-CN', { hour12: false });
      return service.saveCoverCandidate({ topic, operationKey }, {
        bytes,
        extension,
        name: `${topicName} · AI 候选 · ${connection.label} · ${timestamp}`,
        connection,
        generation,
        action
      });
    }
  });
}

function commands(service) {
  return {
    'image.history.update': input => ImageHistory.update(service, input),
    'cover.image.status': () => imageStatus(service),
    'model.image.select': async input => {
      const status = await imageStatus(service);
      if (typeof input.key !== 'string' || !input.key || !status.models?.some(model => (model.historyKey || model.fingerprint) === input.key)) {
        D.fail('CAPABILITY', '请选择已配置密钥的图像模型');
      }
      service.store.runtime({activeImageModel:input.key});
      return {key:input.key};
    },
    [imageSaveAction]: input => saveImageConnection(service, input),
    [imageProfileSaveAction]: input => saveImageProfile(service, input),
    [imageTestAction]: input => testImageConnection(service, input),
    [imageGenerateAction]: input => generateCover(service, input),
    'cover.seedream.status': () => imageStatus(service, true),
    'cover.seedream.credential': input => saveLegacyCredential(service, input),
    [seedreamGenerateAction]: input => generateCover(service, input, true)
  };
}

module.exports = { commands, publicConfig, generateAsset, verifiedModelConnections,
  credentialMigration: {configuredConnections,normalizeCustom,profileConnection,seedreamReference,legacySeedreamReference:seedreamCredential} };
