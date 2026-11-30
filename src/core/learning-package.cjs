'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const D = require('./domain.cjs');
const {productName} = require('../../package.json');
const {atomicWrite, validate:validatePacket} = require('../adapters/backup.cjs');
const Envelope = require('../adapters/migration-envelope.cjs');
const Documents = require('./backup-documents.cjs');
const Credentials = require('./backup-credentials.cjs');

const legacyLimit = 80 * 1024 * 1024;
const previewLifetime = 15 * 60 * 1000;

async function createLocal(service, state, options) {
 const extra = {};
 extra.documentAssets = await Documents.collect(service, state, {allowMissing:true});
 const credentials = await Credentials.collect(service, state, {allowMissing:true});
 Credentials.validate({connections:state.connections.map(({credentialRef,...connection})=>connection)}, credentials);
 extra.localCredentials = await Credentials.sealLocal(service, credentials);
 extra.missingCredentialCount = credentials.missingCount || 0;
 return service.backups.create(state, {...options, allowMissing:true, extra});
}

function validateDocuments(payload) {
 if (payload.documentAssets) Documents.validate(payload, payload.documentAssets);
}

function describe(packet, credentials) {
 const {payload} = packet;
 const documents = payload.documentAssets;
 const credentialCount = credentials ?
  credentials.text.length + Number(!!credentials.imageKeys.custom) +
  Number(!!credentials.imageKeys.seedream) + credentials.imageKeys.profiles.length : null;
 return {
  questionCount:payload.questions.length, sessionCount:payload.sessions.length,
  bitmapCount:payload.bitmapAssets?.files.length || 0, hasBitmaps:!!payload.bitmapAssets,
  full:!!documents, sourceCount:documents?.sources.length || 0,
  sectionCount:documents?.sections.length || 0,
  missingDocumentCount:documents?.missing.filter(item=>item.reason !== 'excluded').length || 0,
  excludedSourceCount:documents?.missing.filter(item=>item.reason === 'excluded').length || 0,
  changedDocumentCount:documents?.sources.filter(source=>source.changed).length || 0,
  credentialCount, hasLocalCredentials:payload.localCredentials?.mode === 'dpapi',
  missingCredentialCount:payload.missingCredentialCount || 0,
 };
}

async function exportPackage(service, {password}) {
 Envelope.checkPassword(password, true);
 if (!service.io.saveFile) D.fail('DESKTOP_ONLY', '请在桌面应用中选择学习包保存位置');
 const file = await service.io.saveFile({
  name:productName+'_学习包_'+D.dateKey()+'.muninpack', extensions:['muninpack'],
 });
 if (!file) return {cancelled:true};
 await atomicWrite(file, await Envelope.seal(await captureExport(service), password));
 return {saved:true, name:path.basename(file)};
}

async function captureExport(service, options) {
 const state = service.read();
 const documentAssets = await Documents.collect(service, state, options);
 const credentials = await Credentials.collect(service, state);
 const {packet} = await service.backups.capture(state, {kind:'learning-package', extra:{documentAssets}});
 return validateArchive({packet, credentials});
}

function discard(service, key) {
 if (key && service.learningPackage?.id !== key) return;
 clearTimeout(service.learningPackage?.timer);
 service.learningPackage = null;
}

function hold(service, id, data) {
 discard(service);
 const timer = setTimeout(() => discard(service, id), previewLifetime);
 timer.unref();
 service.learningPackage = {id, ...data, timer};
}

function stage(service, packet, credentials) {
 const id = D.id('learning-package');
 const expectedRevision = service.store.readRevision();
 hold(service, id, {packet, credentials, expectedRevision});
 return {preview:{id, expectedRevision, ...describe(packet, credentials)}};
}

async function pick(service) {
 const picker = service.io.pickPackage || service.io.pickJSON;
 if (!picker) D.fail('DESKTOP_ONLY', '请在桌面应用中选择学习包');
 const file = await picker();
 if (!file) return {cancelled:true};
 const handle = await fs.open(file, 'r');
 try {
  const stat = await handle.stat();
  if (!stat.isFile() || stat.size > Envelope.maxFile) D.fail('IMPORT', '学习包超过容量上限。');
  const header = Buffer.alloc(Envelope.magicLength);
  await handle.read(header, 0, header.length, 0);
  if (Envelope.isEnvelope(header)) {
   const unlockId = D.id('learning-package');
   hold(service, unlockId, {file});
   return {unlockId};
  }
  if (stat.size > legacyLimit) D.fail('IMPORT', '旧版 JSON 学习包超过 80 MB。请使用本机备份列表恢复，或导出新学习包。');
  return service.previewPackage(await handle.readFile('utf8'));
 } finally { await handle.close(); }
}

async function unlock(service, {unlockId, password}) {
 const selected = service.learningPackage;
 if (!selected?.file || selected.id !== unlockId) D.fail('IMPORT', '学习包选择已失效，请重新选择。');
 const stat = await fs.stat(selected.file);
 if (!stat.isFile() || stat.size > Envelope.maxFile) D.fail('IMPORT', '学习包超过容量上限。');
 const bytes = await fs.readFile(selected.file);
 let data = await Envelope.open(bytes, password);
 if (data?.incremental) {
  data = await require('./knowledge-workflow-backup.cjs').expandIncremental(service, data, password, selected.file);
 }
 validateArchive(data);
 if (service.learningPackage !== selected) D.fail('IMPORT', '学习包选择已失效，请重新选择。');
 return stage(service, data.packet, data.credentials);
}

function validateArchive(data) {
 const packet = data?.packet;
 validatePacket(packet);
 if (packet.format !== 'zhifu-learning-package' || !packet.payload.documentAssets ||
     !packet.payload.bitmapAssets || packet.payload.localCredentials || !data.credentials) {
  D.fail('IMPORT', '完整学习包缺少必需内容。');
 }
 validateDocuments(packet.payload);
 Credentials.validate(packet.payload, data.credentials);
 return data;
}

function previewLocal(service, packet) {
 validateDocuments(packet.payload);
 return stage(service, packet);
}

async function credentialsFor(service, payload, supplied) {
 const data = supplied || (payload.localCredentials && await Credentials.openLocal(service, payload.localCredentials));
 if (data) Credentials.validate(payload, data);
 return data;
}

async function commit(service, input) {
 const selected = service.learningPackage;
 if (!selected?.packet || selected.id !== input.batchId ||
     input.expectedRevision !== selected.expectedRevision) D.fail('IMPORT', '学习包预览已失效，请重新导入。');
 const result = await service.applySnapshot(selected.packet.payload, {
  name:'导入前保护备份', expectedRevision:selected.expectedRevision, operationKey:input.operationKey,
  credentials:selected.credentials,
 });
 discard(service, selected.id);
 return result;
}

module.exports = {createLocal, describe, exportPackage, captureExport, validateArchive, pick, unlock, previewLocal, credentialsFor, validateDocuments, commit, discard};
