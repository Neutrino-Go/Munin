'use strict';

const { fail } = require('../core/domain.cjs');
const { requestImageJson } = require('./image-generation.cjs');

const ORIGIN = 'https://generativelanguage.googleapis.com';
const BASE_URL = ORIGIN + '/v1';
const BETA_BASE_URL = ORIGIN + '/v1beta';

function isEndpoint(endpoint) {
  return endpoint === BASE_URL || endpoint === BETA_BASE_URL;
}

function validateModel(model) {
  if (typeof model !== 'string' || !/^gemini-[a-z0-9][a-z0-9.-]{0,151}$/.test(model)) {
    fail('VALIDATION', '请填写支持图片输出的 Gemini 模型 ID。');
  }
}

function requestCapabilities(model) {
  // Google documents MINIMAL/HIGH for these two image models. Their
  // synchronous API only offers standard service, not Flex or Priority.
  if (['gemini-3.1-flash-lite-image', 'gemini-3.1-flash-image'].includes(model)) {
    return { thinkingLevels: ['MINIMAL', 'HIGH'], standardSpeed: true };
  }
  return { thinkingLevels: [], standardSpeed: model === 'gemini-3-pro-image' };
}

function readImagePart(result) {
  const candidate = Array.isArray(result?.candidates) && result.candidates.length === 1 ? result.candidates[0] : null;
  const parts = candidate?.content?.parts;
  const images = Array.isArray(parts) ? parts.filter(part => part?.inlineData && part.thought !== true) : [];
  const image = images.length === 1 ? images[0].inlineData : null;
  if (result?.promptFeedback?.blockReason || (candidate?.finishReason && candidate.finishReason !== 'STOP') ||
      !['image/png', 'image/jpeg'].includes(image?.mimeType) || typeof image?.data !== 'string' || !image.data.length) {
    fail('RESPONSE', 'Google Gemini 未返回单张 PNG 或 JPEG 图片。请核对模型、画面描述和服务端用量。', { uncertain: true });
  }
  return image.data;
}

function generate({ endpoint = BASE_URL, model, secret, prompt, kind, fetchImpl, referenceImage, thinkingLevel, onReceipt }) {
  if (!isEndpoint(endpoint)) fail('VALIDATION', '请填写 Google Gemini 图像接口地址。');
  validateModel(model);
  if (typeof prompt !== 'string' || !prompt.trim()) fail('VALIDATION', '请输入要生成的图片描述。');
  if (thinkingLevel !== undefined && !requestCapabilities(model).thinkingLevels.includes(thinkingLevel)) {
    fail('VALIDATION', '当前 Gemini 图像模型不支持所选推理级别。');
  }
  return requestImageJson({
    endpoint: `${endpoint}/models/${encodeURIComponent(model)}:generateContent`,
    provider: 'Google Gemini',
    secret,
    fetchImpl,
    credentialHeader: key => ({ 'x-goog-api-key': key }),
    readPart: readImagePart,
    onReceipt,
    body: {
      contents: [{ parts: referenceImage ? [{ inlineData: referenceImage }, { text: prompt }] : [{ text: prompt.trim() }] }],
      generationConfig: {
        responseModalities: ['IMAGE'],
        imageConfig: { aspectRatio: kind === 'icon' ? '1:1' : '21:9', imageSize: '1K' },
        ...(thinkingLevel !== undefined && { thinkingConfig: { thinkingLevel } })
      }
    }
  });
}

module.exports = { ORIGIN, BASE_URL, isEndpoint, validateModel, requestCapabilities, generate };
