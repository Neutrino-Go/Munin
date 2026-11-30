'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const Demos = require('../src/core/interactive-demos.cjs');
const SearchMedia = require('../src/core/search-media.cjs');

const source = 'a'.repeat(64);
const revisions = { prior: 'b'.repeat(64), current: source };

function material(id, attributes = {}) {
 return { id, name: id, topic: 'topic', status: 'indexed', version: 2, hash: source,
  chapters: [{ id: 'chapter', title: '章' }], ...attributes };
}

function entry(id, materialId, attributes = {}) {
 return { id, materialId, adopted: true, needsSync: false, ...attributes };
}

test('search and the library report the same reason for outdated demo associations', () => {
 const materials = [material('old'), material('unavailable', {needsRebind: true}),
  material('review'), material('ready'), material('archived', {status: 'archived'})];
 const nodes = materials.map(item => entry('node-' + item.id, item.id, {needsSync: item.id === 'review'}));
 const interactiveDemos = materials.map((item, index) => ({
  id: String(index + 1).repeat(64), title: '共同演示 ' + item.id, sourceName: 'demo.html', html: '<p>内容</p>',
  bindings: [{ materialId: item.id, sourceHash: item.id === 'old' ? revisions.prior : revisions.current,
   sourceVersion: item.id === 'old' ? 1 : 2, nodeIds: ['node-' + item.id],
   anchors: [{ chapterId: 'chapter', paragraphIndex: 1 }] }]
 }));
 interactiveDemos.push({ id: 'f'.repeat(64), title: '本地演示', manual: true, bindings: [] });
 const state = { materials, galaxy: { nodes, interactiveDemos } };
 const service = { directory: __dirname, store: { db: { prepare: () => ({ all: () => [] }) } } };
 const results = SearchMedia.visualRows(service, state, nodes, {topic: '主题'}, '共同演示');
 const projected = Demos.redact(state);
 const reasons = { old: 'sourceChanged', unavailable: 'sourceUnavailable', review: 'knowledgePending' };
 assert.equal(results.length, 4);
 assert.equal(results.find(row => row.materialId === 'ready').current, true);
 assert.deepEqual(Object.fromEntries(results.filter(row => !row.current).map(row => [row.materialId, row.linkIssue])), reasons);
 assert.deepEqual(Object.fromEntries(projected.demoLinkIssues.map(row => [row.materialId, row.reason])), reasons);
 assert.deepEqual(projected.demoLinkIssues[0], {
  demoId: '1'.repeat(64), title: '共同演示 old', materialId: 'old', nodeId: 'node-old',
  reason: 'sourceChanged', sourceVersion: 1, currentVersion: 2
 });
 assert.ok(projected.galaxy.interactiveDemos.every(demo => !Object.hasOwn(demo, 'html')));
});

test('each document keeps its own warning even when the same demo has a usable association elsewhere', () => {
 const first = material('first'), second = material('second');
 const binds = [first, second].map(item => ({
  materialId: item.id, sourceHash: source, sourceVersion: item === first ? 1 : 2, nodeIds: ['node-' + item.id]
 }));
 const demo = {id: 'f'.repeat(64), title: '演示', bindings: binds};
 const state = {
  materials: [first, second],
  galaxy: {interactiveDemos: [demo]}
 };
 const nodes = [entry('node-first', 'first'), entry('node-second', 'second')];
 assert.equal(Demos.library(state)[0].current, true);
 assert.deepEqual(Demos.linkIssues(state, nodes).map(row => row.materialId), ['first']);
});

test('a reviewed association enables the same node without accepting its entire extraction', () => {
 const current = material('material');
 const node = entry('node', current.id, {needsSync: true, contentHash: 'c'.repeat(64)});
 const other = entry('other', current.id, {needsSync: true, contentHash: 'd'.repeat(64)});
 const binding = {materialId: current.id, sourceHash: current.hash, sourceVersion: current.version,
  kind: 'document-link', nodeIds: [node.id, other.id], anchors: [],
  reviewedNodeHashes: {[node.id]: node.contentHash}};
 const demo = Demos.createRegistration({title: '演示', sourceName: 'sample.html', html: '<p>演示</p>', bindings: [binding]});
 const state = {materials: [current], galaxy: {interactiveDemos: [demo]}};
 Demos.validateStored(state);
 assert.equal(Demos.bindingIssue(current, binding, [node, other]), null);
 assert.equal(Demos.forNode(state, node)[0].current, true);
 assert.equal(Demos.forNode(state, other)[0].current, false);
 assert.equal(node.needsSync, true);
 assert.equal(Demos.bindingIssue(current, binding, [{...node, contentHash: 'e'.repeat(64)}]), 'knowledgePending');
 assert.equal(Demos.bindingIssue(current, binding, [{...node, adopted: false}]), 'knowledgePending');
 assert.equal(Demos.bindingIssue({...current, version: 3}, binding, [node]), 'sourceChanged');
 assert.throws(() => Demos.validateStored({...state, galaxy:{interactiveDemos:[{
  ...demo, bindings: [{...binding, reviewedNodeHashes: {unlinked: node.contentHash}}]
 }]}}), /审核记录无效/);
});
