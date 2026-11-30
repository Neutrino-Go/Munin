'use strict';

const crypto = require('node:crypto');
const {promisify} = require('node:util');
const zlib = require('node:zlib');
const {fail} = require('../core/domain.cjs');

const magic = Buffer.from('MUNINPK1');
const saltSize = 16;
const nonceSize = 12;
const tagSize = 16;
const headerSize = magic.length + saltSize + nonceSize;
const maxPayload = 384 * 1024 * 1024;
const maxFile = maxPayload + 1024 * 1024;
const scrypt = promisify(crypto.scrypt);
const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

function isEnvelope(bytes) {
 return bytes.subarray(0, magic.length).equals(magic);
}

function checkPassword(password, creating = false) {
 if (typeof password !== 'string' || !password.length || password.length > 256 ||
     (creating && ([...password].length < 8 || !password.trim()))) {
  fail('PACKAGE_PASSWORD', creating ? '请设置 8 至 256 个字符的学习包密码。' : '请输入学习包密码。');
 }
}

function derive(password, salt) {
 return scrypt(password, salt, 32, {N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024});
}

async function seal(data, password) {
 checkPassword(password, true);
 let body;
 try { body = Buffer.from(JSON.stringify(data)); }
 catch (error) {
  if (error instanceof RangeError) fail('PACKAGE_LIMIT', '资料超过单个学习包的容量。');
  throw error;
 }
 if (body.length > maxPayload) fail('PACKAGE_LIMIT', '资料超过单个学习包的容量（384 MB 解压数据）。');
 const salt = crypto.randomBytes(saltSize), nonce = crypto.randomBytes(nonceSize);
 const header = Buffer.concat([magic, salt, nonce]);
 let compressed;
 try { compressed = await gzip(body, {level: 4}); }
 finally { body.fill(0); }
 let key;
 try {
  key = await derive(password, salt);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(header);
  return Buffer.concat([header, cipher.update(compressed), cipher.final(), cipher.getAuthTag()]);
 } finally { compressed.fill(0); key?.fill(0); }
}

async function open(bytes, password) {
 checkPassword(password);
 if (!isEnvelope(bytes) || bytes.length <= headerSize + tagSize || bytes.length > maxFile) {
  fail('IMPORT', '此学习包的格式或大小无效。');
 }
 const header = bytes.subarray(0, headerSize);
 const key = await derive(password, header.subarray(magic.length, magic.length + saltSize));
 let compressed;
 try {
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, header.subarray(magic.length + saltSize));
  decipher.setAAD(header);
  decipher.setAuthTag(bytes.subarray(-tagSize));
  compressed = Buffer.concat([decipher.update(bytes.subarray(headerSize, -tagSize)), decipher.final()]);
 } catch {
  fail('PACKAGE_UNLOCK', '密码不正确，或学习包已损坏。');
 } finally { key.fill(0); }
 let cleartext;
 try {
  cleartext = await gunzip(compressed, {maxOutputLength: maxPayload});
  return JSON.parse(cleartext.toString('utf8'), (key, value) => {
   if (key === '__proto__' || key === 'constructor' || key === 'prototype') throw Error('Invalid property');
   return value;
  });
 }
 catch { fail('IMPORT', '学习包内容损坏或超过容量上限。'); }
 finally { compressed.fill(0); cleartext?.fill(0); }
}

module.exports = {isEnvelope, checkPassword, seal, open, maxFile, magicLength: magic.length};
