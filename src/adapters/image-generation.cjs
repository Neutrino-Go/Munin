'use strict';

const { AppError, fail } = require('../core/domain.cjs');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_BASE64_LENGTH = Math.ceil(MAX_IMAGE_BYTES / 3) * 4;
const MAX_RESPONSE_BYTES = MAX_BASE64_LENGTH + 64 * 1024;
const MAX_IMAGE_PIXELS = 4_624_220;
const TIMEOUT_MS = 120_000;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_END = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82]);

function jpegDimensions(bytes) {
  if (bytes.length < 12 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return null;

  let offset = 2;
  while (offset + 3 < bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1];
    if (marker === 0xff) {
      offset++;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null;
    const length = bytes.readUInt16BE(offset + 2);
    if (length < 2 || offset + 2 + length > bytes.length) return null;
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame && length >= 8) {
      return { width: bytes.readUInt16BE(offset + 7), height: bytes.readUInt16BE(offset + 5), extension: '.jpg' };
    }
    offset += 2 + length;
  }
  return null;
}

function imageDimensions(bytes) {
  if (bytes.length >= 45 && bytes.subarray(0, 8).equals(PNG_SIGNATURE) &&
      bytes.readUInt32BE(8) === 13 && bytes.toString('ascii', 12, 16) === 'IHDR' &&
      bytes.subarray(-12).equals(PNG_END)) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), extension: '.png' };
  }
  return jpegDimensions(bytes);
}

function imageExtension(bytes) {
  const dimensions = imageDimensions(bytes);
  if (!dimensions?.width || !dimensions.height || dimensions.width * dimensions.height > MAX_IMAGE_PIXELS) return null;
  return dimensions.extension;
}

function invalidResponse(message) {
  fail('RESPONSE', message, { uncertain: true });
}

function readCompatiblePart(result, provider) {
  const image = Array.isArray(result?.data) && result.data.length === 1 ? result.data[0] : null;
  if (image?.url || typeof image?.b64_json !== 'string' || !image.b64_json.length) {
    invalidResponse(provider + '未返回单张 Base64 图片。请确认接口支持 data[0].b64_json。');
  }
  return image.b64_json;
}

async function readImage(response, provider, readPart, onReceipt) {
  const tooLarge = provider + '返回的图片超过 5 MB 的素材大小上限。';
  if (Number(response.headers.get('content-length')) > MAX_RESPONSE_BYTES) {
    void response.body?.cancel().catch(() => {});
    invalidResponse(tooLarge);
  }
  const reader = response.body?.getReader();
  if (!reader) invalidResponse(provider + '没有返回图片数据。请核对服务端请求结果。');

  const chunks = [];
  let bytesRead = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > MAX_RESPONSE_BYTES) {
        void reader.cancel().catch(() => {});
        invalidResponse(tooLarge);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  let result;
  try {
    result = JSON.parse(Buffer.concat(chunks, bytesRead).toString('utf8'));
  } catch {
    invalidResponse(provider + '返回了无法解析的图片响应。请核对服务端请求结果。');
  }
  // Record server usage before validating the returned image payload.
  onReceipt?.(result, response.headers.get('x-gemini-service-tier'));
  const encoded = readPart(result, provider);
  if (encoded.length > MAX_BASE64_LENGTH) invalidResponse(tooLarge);
  const bytes = Buffer.from(encoded, 'base64');
  if (bytes.length > MAX_IMAGE_BYTES) invalidResponse(tooLarge);
  if (bytes.toString('base64') !== encoded) invalidResponse(provider + '返回的图片编码无效。');

  const extension = imageExtension(bytes);
  if (!extension) invalidResponse(provider + '返回的图片格式或尺寸无效。');
  return { bytes, extension };
}

function checkStatus(response, endpoint, provider) {
  if (response.ok && !response.redirected && (!response.url || response.url === endpoint)) return;

  void response.body?.cancel().catch(() => {});
  const { status } = response;
  const details = { httpStatus: status };
  if (response.redirected || (status >= 300 && status < 400) || (response.url && response.url !== endpoint)) {
    fail('NETWORK', provider + '返回了意外的跳转地址。请核对图像接口地址。', details);
  }
  if (status === 401) fail('AUTH', provider + '未接受此 API Key。请核对密钥后重新保存。', details);
  if (status === 403 || status === 404) fail('AUTH', provider + '未开放模型访问。请核对图像接口地址、模型 ID 和密钥权限。', details);
  if (status === 402) fail('HTTP', provider + '拒绝本次计费。请核对账户余额和计费状态。', details);
  if (status === 429) fail('RATE_LIMIT', provider + '已限流或额度不足。请核对服务端用量和配额。', details);
  if (status === 400 || status === 422) fail('HTTP', provider + '拒绝了生成请求。请核对模型和画面描述。', details);
  fail('HTTP', provider + '暂时无法完成图片生成。请核对服务端请求和用量后再试。', { ...details, uncertain: true });
}

async function requestImageJson({ endpoint, body, secret, provider, fetchImpl = fetch, readPart, credentialHeader, onReceipt }) {
  const key = typeof secret === 'string' ? secret.trim() : '';
  if (!/^[\x21-\x7e]{1,512}$/.test(key)) fail('CREDENTIAL', '请保存有效的图像 API Key。');
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal,
      headers: { 'Content-Type': 'application/json', ...credentialHeader(key) },
      body: JSON.stringify(body)
    });
    checkStatus(response, endpoint, provider);
    return await readImage(response, provider, readPart, onReceipt);
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (signal.aborted) fail('TIMEOUT', '图片生成等待超时。请先核对服务端请求和用量，再决定是否重新生成。', { uncertain: true });
    fail('NETWORK', '连接图像接口失败或响应中断。请检查网络，并核对服务端请求和用量。', { uncertain: true });
  }
}

async function requestImage(options) {
  const { body } = options;
  if (typeof body.prompt !== 'string' || !body.prompt.trim()) fail('VALIDATION', '请输入要生成的图片描述。');
  const image = await requestImageJson({
    ...options,
    body: { ...body, prompt: body.prompt.trim() },
    readPart: readCompatiblePart,
    credentialHeader: key => ({ Authorization: `Bearer ${key}` })
  });
  return { ...image, model: body.model };
}

module.exports = { requestImage, requestImageJson, imageExtension };
