'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const D = require('./domain.cjs');
const {atomicWrite} = require('../adapters/backup.cjs');
const {readStable} = require('../adapters/assistant-attachment-files.cjs');
const Envelope = require('../adapters/migration-envelope.cjs');
const LearningPackage = require('./learning-package.cjs');

const registryName = 'knowledge-workflow-backups.json';
const hashPattern = /^[a-f0-9]{64}$/;
const isObject = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));
const isPackageName = name => typeof name === 'string' && name.length <= 240 &&
  !/[<>:"/\\|?*\x00-\x1f\x7f]/.test(name) && /\.muninpack$/i.test(name);
const isDigest = value => typeof value === 'string' && hashPattern.test(value);
const invalidDelta = () => D.fail('IMPORT', '增量学习包的记录不完整或损坏。');

function encodeChanges(base, current, depth = 0) {
  if (Array.isArray(current) && Array.isArray(base)) {
    const entries = new Map();
    base.forEach((item, index) => {
      const hash = D.hash(item);
      if (!entries.has(hash)) entries.set(hash, []);
      entries.get(hash).push(index);
    });
    return {items: current.map(item => {
      const matching = entries.get(D.hash(item));
      return matching?.length ? {reuse: matching.pop()} : {value: item};
    })};
  }
  if (depth < 4 && isObject(current) && isObject(base)) {
    return {fields: Object.entries(current).filter(([, value]) => value !== undefined).map(([key, value]) =>
      [key, encodeChanges(Object.hasOwn(base, key) ? base[key] : undefined, value, depth + 1)])};
  }
  return base !== undefined && D.equal(base, current) ? {same: true} : {value: current};
}

function decodeChanges(base, change, depth = 0) {
  if (!isObject(change) || Object.keys(change).length !== 1 || depth > 5) invalidDelta();
  if (Object.hasOwn(change, 'value')) return change.value;
  if (change.same === true && base !== undefined) return base;
  if (Array.isArray(change.items) && Array.isArray(base)) {
    const used = new Set();
    return change.items.map(item => {
      if (!isObject(item) || Object.keys(item).length !== 1) invalidDelta();
      if (Object.hasOwn(item, 'value')) return item.value;
      const index = item.reuse;
      if (!Number.isInteger(index) || index < 0 || index >= base.length || used.has(index)) invalidDelta();
      used.add(index);
      return base[index];
    });
  }
  if (Array.isArray(change.fields) && isObject(base)) {
    const seen = new Set();
    return Object.fromEntries(change.fields.map(entry => {
      if (!Array.isArray(entry) || entry.length !== 2) invalidDelta();
      const [key, value] = entry;
      if (typeof key !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(key) || seen.has(key)) invalidDelta();
      seen.add(key);
      return [key, decodeChanges(Object.hasOwn(base, key) ? base[key] : undefined, value, depth + 1)];
    }));
  }
  invalidDelta();
}

async function records(service) {
  try {
    const result = D.safeJSON((await readStable(path.join(service.directory, registryName), {maxBytes: 64 * 1024})).toString('utf8'));
    if (Array.isArray(result)) return result.filter(record => isObject(record) && typeof record.id === 'string' &&
      isPackageName(record.name) && isDigest(record.checksum) && typeof record.filePath === 'string' &&
      path.isAbsolute(record.filePath) && path.basename(record.filePath) === record.name &&
      ['full', 'incremental'].includes(record.kind));
  } catch (error) {
    if (error.code !== 'ENOENT') D.fail('BACKUP_RECORD', '无法读取学习包记录。请检查数据目录权限与空间。');
  }
  return [];
}

function publicRecord(record) {
  const {id, name, createdAt, kind, checksum, size, includeOriginals, baseName, questionCount, sessionCount, sourceCount,
    sectionCount, missingDocumentCount, excludedSourceCount, credentialCount, bitmapCount} = record;
  return {id, name, createdAt, kind, checksum, size, includeOriginals, baseName, questionCount, sessionCount, sourceCount,
    sectionCount, missingDocumentCount, excludedSourceCount, credentialCount, bitmapCount};
}

async function matchingPackage(file, checksum) {
  try {
    const bytes = await readStable(file, {maxBytes: Envelope.maxFile});
    return D.hash(bytes) === checksum ? bytes : null;
  } catch {
    return null;
  }
}

async function openBase(service, base, password, candidate) {
  let bytes = await matchingPackage(candidate, base.fileHash);
  if (!bytes) {
    const picker = service.io.pickPackage || service.io.pickJSON;
    const selected = picker && await picker();
    if (selected) bytes = await matchingPackage(selected, base.fileHash);
  }
  if (!bytes) D.fail('BACKUP_BASE_REQUIRED', `请选择此增量所依据的完整学习包「${base.name}」。`);
  return LearningPackage.validateArchive(await Envelope.open(bytes, password));
}

async function expandIncremental(service, data, password, file) {
  const {version, base, packet, changes} = data.incremental || {};
  if (version !== 1 || !isObject(base) || !isPackageName(base.name) || !isDigest(base.fileHash) ||
      !isObject(packet) || packet.format !== 'zhifu-learning-package' || typeof packet.createdAt !== 'string' ||
      !isDigest(packet.checksum) || Object.hasOwn(packet, 'payload')) invalidDelta();
  const baseline = await openBase(service, base, password, path.join(path.dirname(file), base.name));
  const expanded = decodeChanges({payload: baseline.packet.payload, credentials: baseline.credentials}, changes);
  if (!isObject(expanded)) invalidDelta();
  return {packet: {...packet, payload: expanded.payload}, credentials: expanded.credentials};
}

async function sameFile(first, second) {
  if (path.relative(first, second) === '') return true;
  try {
    const [a, b] = await Promise.all([fs.stat(first, {bigint: true}), fs.stat(second, {bigint: true})]);
    return a.ino !== 0n && a.dev === b.dev && a.ino === b.ino;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return false;
  }
}

function archiveName(kind, now) {
  const time = now.toISOString().slice(0, 19).replace(/[T:-]/g, '');
  return `Munin_${kind === 'full' ? '完整' : '增量'}学习包_${time}.muninpack`;
}

async function create(service, {kind, includeOriginals = true, password} = {}) {
  if (!['full', 'incremental'].includes(kind) || typeof includeOriginals !== 'boolean') {
    D.fail('VALIDATION', '请选择备份类型和原文件范围。');
  }
  Envelope.checkPassword(password, true);
  if (!service.io.saveFile) D.fail('DESKTOP_ONLY', '请在桌面应用中选择学习包保存位置。');
  if (service.workflowBackupRunning) D.fail('BACKUP_RUNNING', '正在保存学习包，请稍候。');
  service.workflowBackupRunning = true;
  try {
    const previous = await records(service);
    const baseline = previous.find(item => item.kind === 'full');
    if (kind === 'incremental' && !baseline) D.fail('BACKUP_BASE_REQUIRED', '先保存一份完整学习包，再创建增量备份。');
    const createdAt = new Date();
    const selected = await service.io.saveFile({name: archiveName(kind, createdAt), extensions: ['muninpack']});
    if (!selected) return {cancelled: true};
    const file = path.resolve(selected);
    const name = path.basename(file);
    if (!isPackageName(name)) D.fail('VALIDATION', '学习包文件名须以 .muninpack 结尾。');
    for (const item of previous.filter(item => item.kind === 'full')) {
      if (await sameFile(item.filePath, file)) D.fail('BACKUP_BASE_REQUIRED', '请另选文件名，已有的完整学习包可能是增量备份的基准。');
    }
    let base, baseArchive;
    if (kind === 'incremental') {
      base = {name: baseline.name, fileHash: baseline.checksum};
      baseArchive = await openBase(service, base, password, baseline.filePath);
    }
    const archive = await LearningPackage.captureExport(service, {includeOriginals, allowMissing: true, requireManaged: true});
    const {packet, credentials} = archive;
    const {payload, ...metadata} = packet;
    const data = base ? {incremental: {
      version: 1, base, packet: metadata,
      changes: encodeChanges({payload: baseArchive.packet.payload, credentials: baseArchive.credentials}, {payload, credentials}),
    }} : archive;
    const bytes = await Envelope.seal(data, password);
    const record = {
      id: D.id('workflow-backup'), name, filePath: file, kind, createdAt: createdAt.toISOString(),
      includeOriginals, size: bytes.length, checksum: D.hash(bytes), baseName: base?.name,
      ...LearningPackage.describe(packet, credentials),
    };
    await atomicWrite(file, bytes);
    const recent = previous.filter(item => path.relative(item.filePath, file) !== '');
    const keep = [...recent.slice(0, 15)];
    if (baseline && !keep.includes(baseline)) keep.push(baseline);
    try {
      await atomicWrite(path.join(service.directory, registryName), JSON.stringify([record, ...keep]));
    } catch {
      return {saved: true, ...publicRecord(record), warning: '学习包已保存，但无法写入本机备份记录。'};
    }
    return {saved: true, ...publicRecord(record)};
  } finally {
    service.workflowBackupRunning = false;
  }
}

async function status(service) {
  const previous = await records(service);
  const baseline = previous.find(item => item.kind === 'full');
  return {baseName: baseline?.name || null, recent: previous.map(publicRecord)};
}

async function preview(service, {id} = {}) {
  const record = (await records(service)).find(item => item.id === id);
  if (!record) D.fail('BACKUP_RECORD', '找不到本机学习包记录。');
  if (!await matchingPackage(record.filePath, record.checksum)) {
    D.fail('BACKUP_RECORD', '学习包已移动或无法通过校验。仍可从备份迁移页面选择学习包导入。');
  }
  return publicRecord(record);
}

module.exports = {create, preview, status, expandIncremental};
