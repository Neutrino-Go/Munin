'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const D = require('./domain.cjs');
const Closed = require('./closed-round.cjs');
const { atomicWrite } = require('../adapters/backup.cjs');
const { LIMITS } = require('../adapters/backup-bitmaps.cjs');

const action = 'cover.bind';
const candidateAssetId = id => 'home-cover:' + id;
const approvedAssetId = topic => 'home-approved:' + topic;
const hidden = (state, assetId) => state.system.assetGallery?.[assetId]?.deleted === true;
const version = selection => selection?.version || 0;
const activeId = selection => selection?.activeId || 'approved';
const previousId = selection => selection?.previousId || null;

function assertSelection(current, input) {
  if ((input.expectedVersion !== undefined && version(current) !== input.expectedVersion) ||
      (input.expectedActiveId !== undefined && activeId(current) !== input.expectedActiveId) ||
      (input.expectedPreviousId !== undefined && previousId(current) !== input.expectedPreviousId)) {
    D.fail('CONFLICT', '封面已变化，请重新打开后保存。');
  }
}

function select(state, topic, id, input) {
  const current = state.topicCovers[topic];
  assertSelection(current, input);
  if (activeId(current) === id) return current || { activeId: id, previousId: null, version: 0 };
  const next = { activeId: id, previousId: activeId(current), version: version(current) + 1 };
  state.topicCovers[topic] = next;
  return next;
}

function adopt(service, input) {
  return service.tx('cover.adopt', state => {
    const candidate = service.find(state, 'covers', input.id, '封面候选');
    if (!D.hasTopic(state.knowledge, candidate.topic) || (input.topic !== undefined && candidate.topic !== input.topic)) {
      D.fail('VALIDATION', '封面知识归属无效');
    }
    if (hidden(state, candidateAssetId(candidate.id))) D.fail('NOT_FOUND', '请先在图库恢复此封面。');
    select(state, candidate.topic, candidate.id, input);
    return { id: candidate.id };
  }, input);
}

function revert(service, input) {
  return service.tx('cover.revert', state => {
    if (!D.hasTopic(state.knowledge, input.topic)) D.fail('VALIDATION', '请选择知识主题');
    const current = state.topicCovers[input.topic];
    assertSelection(current, input);
    if (!current?.previousId) D.fail('NOT_FOUND', '没有上一版封面');
    if (current.previousId !== 'approved' && !state.covers.some(cover => cover.id === current.previousId && cover.topic === input.topic)) {
      D.fail('NOT_FOUND', '上一版封面已不可用。');
    }
    select(state, input.topic, current.previousId, input);
    return { id: state.topicCovers[input.topic].activeId };
  }, input);
}

function managedFile(service, cover) {
  const directory = path.join(service.directory, 'covers');
  if (typeof cover.filePath !== 'string') D.fail('NOT_FOUND', '封面文件已不可用。');
  const file = path.resolve(cover.filePath);
  if (path.relative(directory, path.dirname(file))) D.fail('VALIDATION', '封面文件不在本地素材目录。');
  return file;
}

function sourceFor(service, state, assetId, defaults) {
  if (hidden(state, assetId)) D.fail('NOT_FOUND', '请先在图库恢复此封面。');
  const label = state.system.assetGallery?.[assetId]?.name;
  if (assetId.startsWith('home-cover:')) {
    const cover = service.find(state, 'covers', assetId.slice('home-cover:'.length), '封面素材');
    return {
      topic: cover.topic, id: cover.id, file: managedFile(service, cover), hash: cover.hash,
      name: label || cover.name, origin: cover.copiedFromAssetId || assetId
    };
  }
  if (assetId.startsWith('home-approved:')) {
    const topic = assetId.slice('home-approved:'.length);
    if (Object.hasOwn(defaults, topic)) {
      const name = defaults[topic];
      return {
        topic, id: 'approved', file: path.join(service.backups.assetDirectory, 'topic-heroes', name),
        name: label || state.knowledge[topic] || name, origin: assetId
      };
    }
  }
  D.fail('NOT_FOUND', '未找到可绑定的首页图片。');
}

async function readSource({ file, hash }) {
  const stat = await fs.lstat(file).catch(error => {
    if (error.code !== 'ENOENT') throw error;
    D.fail('NOT_FOUND', '封面文件已不可用。');
  });
  if (!stat.isFile() || stat.size < 1 || stat.size > LIMITS.fileBytes) {
    D.fail('IMAGE', '只接受 5 MB 以内的本地位图。');
  }
  const bytes = await fs.readFile(file);
  const extension = path.extname(file).toLowerCase();
  const png = extension === '.png' && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = ['.jpg', '.jpeg'].includes(extension) && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  const webp = extension === '.webp' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (bytes.length > LIMITS.fileBytes || !(png || jpeg || webp)) D.fail('IMAGE', '封面文件不是有效的 PNG、JPEG 或 WebP。');
  const digest = D.hash(bytes);
  if (hash && hash !== digest) D.fail('CONFLICT', '封面文件已变化，请重新导入后绑定。');
  return { bytes, extension, digest };
}

function resultFor(input, selection, inputHash) {
  const { topic } = input;
  const id = activeId(selection);
  return {
    id, topic, assetId: id === 'approved' ? approvedAssetId(topic) : candidateAssetId(id),
    activeId: id, previousId: previousId(selection), version: version(selection), inputHash
  };
}

function replay(receipt, expectedHash) {
  if (receipt.inputHash !== expectedHash) D.fail('OPERATION', '此操作键对应另一项封面绑定，请重新提交。');
  const { inputHash, ...result } = receipt;
  return result;
}

async function bind(service, input) {
  const { assetId, topic, expectedVersion, expectedActiveId, expectedPreviousId, operationKey } = input;
  if (typeof assetId !== 'string' || assetId.length > 320 ||
      !Number.isSafeInteger(expectedVersion) || expectedVersion < 0 ||
      typeof expectedActiveId !== 'string' || (expectedPreviousId !== null && typeof expectedPreviousId !== 'string') ||
      (operationKey !== undefined && (typeof operationKey !== 'string' || !/^[a-z0-9:_-]{1,160}$/i.test(operationKey)))) {
    D.fail('VALIDATION', '封面绑定信息不完整，请重新选择。');
  }
  const inputHash = D.hash([assetId, topic, expectedVersion, expectedActiveId, expectedPreviousId]);
  const cached = service.store.operation(operationKey, action);
  if (cached) return replay(cached, inputHash);

  const { HOME_TOPIC_ART } = await import('../../renderer/home-topic-art.js');
  const initial = service.read();
  if (!D.hasTopic(D.topicCatalog(initial), topic)) D.fail('VALIDATION', '请选择知识主题。');
  assertSelection(initial.topicCovers[topic], input);
  const source = sourceFor(service, initial, assetId, HOME_TOPIC_ART);
  const image = await readSource(source);
  const reusable = state => state.covers.filter(cover =>
    cover.topic === topic && cover.copiedFromAssetId === source.origin &&
    cover.hash === image.digest && !hidden(state, candidateAssetId(cover.id)));

  let reused = null;
  let staged = null;
  if (source.topic !== topic) {
    for (const cover of reusable(initial)) {
      try {
        await readSource({ file: managedFile(service, cover), hash: cover.hash });
        reused = cover;
        break;
      } catch (error) {
        if (!(error instanceof D.AppError)) throw error;
      }
    }
    if (!reused) {
      const id = D.id('cover');
      const filePath = path.join(service.directory, 'covers', id + image.extension);
      await atomicWrite(filePath, image.bytes);
      staged = {
        id, topic, filePath, name: source.name, hash: image.digest, createdAt: D.now(),
        copiedFromAssetId: source.origin
      };
    }
  }
  let keep = false;
  try {
    const receipt = service.tx(action, state => {
      Closed.enforce(state, action, input);
      if (!D.hasTopic(D.topicCatalog(state), topic)) D.fail('VALIDATION', '目标主题已变化，请重新选择。');
      assertSelection(state.topicCovers[topic], input);
      const currentSource = sourceFor(service, state, assetId, HOME_TOPIC_ART);
      if (currentSource.file !== source.file || currentSource.hash !== source.hash || currentSource.origin !== source.origin) {
        D.fail('CONFLICT', '封面素材已变化，请重新选择。');
      }
      let id = source.id;
      if (source.topic !== topic) {
        const available = reused && reusable(state).find(cover => cover.id === reused.id && cover.filePath === reused.filePath);
        if (!available && !staged) D.fail('CONFLICT', '目标主题的封面素材已变化，请重新提交。');
        if (!available) state.covers.push(staged);
        id = (available || staged).id;
      }
      return resultFor(input, select(state, topic, id, input), inputHash);
    }, input);
    const result = replay(receipt, inputHash);
    keep = result.id === staged?.id;
    return result;
  } finally {
    if (staged && !keep) await fs.unlink(staged.filePath).catch(() => {});
  }
}

module.exports = { adopt, revert, bind };
