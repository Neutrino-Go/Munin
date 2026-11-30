'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const D = require('../core/domain.cjs');
const {atomicWrite} = require('./backup.cjs');

const fileName = 'munin-review-today.json';

async function todayReviewFeed(state, now = new Date()) {
  const date = D.dateKey(now);
  const {todayReviewTopics} = await import(pathToFileURL(path.resolve(__dirname, '../../renderer/home-progress-data.js')).href);
  const knowledge = D.topicCatalog(state);
  const items = todayReviewTopics({...state, knowledge, reviewPlan:D.reviewPlan(state, now)});
  return {version:1, date, items};
}

function createPublisher(service, {directory, now = () => new Date()}) {
  const target = path.join(directory, fileName);
  let currentWrite = null, queued = false, savedStamp = null, savedText = null;

  async function publish() {
    const clock = now();
    const stamp = `${D.dateKey(clock)}/${service.store.readRevision()}`;
    const parent = await fs.lstat(directory).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (!parent?.isDirectory() || parent.isSymbolicLink()) return;
    const file = await fs.lstat(target).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
    if (file && (!file.isFile() || file.isSymbolicLink())) return;
    if (file && stamp === savedStamp) return;
    const state = service.store.readTodayReviewInput();
    const text = JSON.stringify(await todayReviewFeed(state, clock));
    if (!file || text !== savedText) await atomicWrite(target, text);
    savedStamp = `${D.dateKey(clock)}/${state.revision}`;
    savedText = text;
  }

  return function refresh() {
    if (currentWrite) { queued = true; return currentWrite; }
    currentWrite = (async () => {
      do { queued = false; await publish(); } while (queued && !service.closed);
    })().finally(() => { currentWrite = null; });
    return currentWrite;
  };
}

module.exports = {createPublisher, todayReviewFeed, fileName};
