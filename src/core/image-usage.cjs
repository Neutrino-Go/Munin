'use strict';
const { now } = require('./domain.cjs');

const pricingDate = '2026-11-12';
const pricingSource = 'https://ai.google.dev/gemini-api/docs/pricing';
// USD / 1M tokens: input, text/thinking output, image output.
const standardRates = new Map([
  ['gemini-2.5-flash-image', [0.30, 2.50, 30]],
  ['gemini-3-pro-image', [2, 12, 120]],
  ['gemini-3.1-flash-image', [0.5, 3, 60]],
  ['gemini-3.1-flash-lite-image', [0.25, 1.5, 30]],
  ['gemini-nano-banana-2.1', [1.5, 7.5, 30]]
]);
const tokenCount = n => Number.isSafeInteger(n) && n >= 0 ? n : null;
const modelId = s => typeof s === 'string' && /^[a-z0-9][a-z0-9._:/-]{0,159}$/i.test(s) ? s : null;
const providerLabel = s => typeof s === 'string' && s.length <= 100 ? s : null;
const requests = Object.freeze({
  'cover.image.request': ['cover', 'image-cover', 'cover.image.generate'],
  'icon.image.request': ['icon', 'image-icon', 'icon.image.generate'],
  'cover.seedream.request': ['cover', 'seedream-cover', 'cover.seedream.generate'],
  'cover.image.test.request': ['test', 'image-test', 'cover.image.test']
});
const recordAction = 'image.usage.record';
const historyActions = [...new Set([recordAction, ...Object.keys(requests), ...Object.values(requests).map(([, , action]) => action)])];

function readTokens(meta) {
  if (!meta || typeof meta !== 'object') return null;
  const tokens = {
    input: tokenCount(meta.promptTokenCount),
    output: tokenCount(meta.candidatesTokenCount),
    thinking: tokenCount(meta.thoughtsTokenCount),
    total: tokenCount(meta.totalTokenCount),
    cached: tokenCount(meta.cachedContentTokenCount),
    tool: tokenCount(meta.toolUsePromptTokenCount),
    imageOutput: null,
    textOutput: null
  };
  const details = meta.candidatesTokensDetails;
  if (tokens.output === 0 && (!Array.isArray(details) || !details.length)) {
    tokens.imageOutput = tokens.textOutput = 0;
  } else if (Array.isArray(details) && details.length <= 16 && details.length &&
      details.every(row => ['TEXT', 'IMAGE'].includes(row?.modality) && tokenCount(row.tokenCount) !== null) &&
      details.reduce((sum, row) => sum + row.tokenCount, 0) === tokens.output) {
    tokens.imageOutput = details.reduce((sum, row) => sum + (row.modality === 'IMAGE' ? row.tokenCount : 0), 0);
    tokens.textOutput = tokens.output - tokens.imageOutput;
  }
  return Object.values(tokens).some(n => n !== null) ? tokens : null;
}

function effectiveTier(header, metadata) {
  const tier = typeof header === 'string' && header.trim() ? header.trim().toLowerCase() :
    typeof metadata === 'string' ? metadata.trim().toLowerCase() : '';
  if (!tier || ['standard', 'unspecified', 'service_tier_unspecified'].includes(tier)) return 'standard';
  return tier === 'priority' ? 'priority' : 'unknown';
}

function estimate(model, tier, tokens, images) {
  if (!tokens || tokens.cached > 0 || tokens.tool > 0) return null;
  const rate = tier === 'standard' ? standardRates.get(model) : null;
  // Google can omit zero thought tokens. The reported total proves zero only
  // when all reported prompt and candidate tokens already account for it.
  const thinking = tokens.thinking ?? (tokens.total !== null && tokens.input !== null && tokens.output !== null &&
    tokens.total === tokens.input + tokens.output ? 0 : null);
  if (!rate || tokens.input === null || thinking === null || tokens.output === null) return null;
  if (tokens.total !== null && tokens.total !== tokens.input + tokens.output + thinking) return null;
  let { imageOutput, textOutput } = tokens;
  let method = 'reported';
  // Flash Lite Image supports only 1K, priced at 1,120 tokens per image.
  // GenerateContent may report combined candidate tokens without a modality breakdown.
  if (imageOutput === null && textOutput === null && model === 'gemini-3.1-flash-lite-image' &&
      Number.isSafeInteger(images) && images > 0 && images * 1120 <= tokens.output) {
    imageOutput = images * 1120;
    textOutput = tokens.output - imageOutput;
    method = 'published-1k';
  }
  if (imageOutput === null || textOutput === null) return null;
  const usd = (tokens.input * rate[0] + (textOutput + thinking) * rate[1] + imageOutput * rate[2]) / 1e6;
  return { usd, method };
}

function track(store, { requestId, connection, kind }) {
  const row = {
    at: now(), kind, status: 'submitted', model: modelId(connection.model),
    provider: providerLabel(connection.providerLabel), images: null, tokens: null, usd: null
  };
  // A ledger write cannot make the paid request retryable or hide its result.
  const persist = () => { try { store.recordImageUsage(requestId, recordAction, row); } catch { /* reservation remains */ } };
  persist();
  return {
    onReceipt(result, tierHeader) {
      const candidates = result?.candidates;
      if (Array.isArray(candidates) && candidates.length <= 16) {
        row.images = candidates.reduce((count, candidate) => count + (Array.isArray(candidate?.content?.parts) ?
          candidate.content.parts.filter(part => !part?.thought && /^image\/(?:png|jpeg|webp)$/i.test(part?.inlineData?.mimeType) &&
            typeof part.inlineData.data === 'string' && part.inlineData.data.length).length : 0), 0);
      } else if (result?.promptFeedback?.blockReason) row.images = 0;
      row.model = modelId(result?.modelVersion) || row.model;
      row.tokens = readTokens(result?.usageMetadata);
      row.tier = effectiveTier(tierHeader, result?.usageMetadata?.serviceTier);
      const price = estimate(row.model, row.tier, row.tokens, row.images);
      row.usd = price?.usd ?? null;
      if (price) Object.assign(row, { pricingDate, pricingMethod: price.method });
      row.status = 'received';
      persist();
    },
    received() {
      if (!row.images) { row.images = 1; row.status = 'received'; persist(); }
    },
    finish(status) { row.status = status; persist(); }
  };
}

function billing(store) {
  const { operations, candidates } = store.readImageUsage(historyActions);
  const indexed = new Map(operations.map(({ operation_key, ...row }) => [operation_key, row]));
  const candidatesById = new Map(candidates.map(candidate => [candidate.id, candidate]));
  const linked = new Set();
  const requestRows = [];
  for (const [key, row] of indexed) {
    const mapping = requests[row.action];
    if (!mapping) continue;
    const [kind, prefix, resultAction] = mapping;
    const start = `${prefix}-request:`;
    if (!key.startsWith(start)) continue;
    const resultRecord = indexed.get(`${prefix}-result:${key.slice(start.length)}`);
    const result = resultRecord?.action === resultAction ? resultRecord.result : null;
    if (result?.id) linked.add(result.id);
    const receipt = indexed.get('image-usage:' + row.result?.requestId);
    if (receipt?.action === recordAction && receipt.result) {
      const usage = receipt.result;
      const status = result?.id ? 'saved' : result?.state || usage.status;
      const price = usage.usd === null && estimate(usage.model, usage.tier, usage.tokens, usage.images);
      requestRows.push({ ...usage, ...(price && { usd: price.usd, pricingDate, pricingMethod: price.method }), status });
      continue;
    }
    const candidate = candidatesById.get(result?.id);
    const legacySeedream = prefix === 'seedream-cover';
    requestRows.push({
      at: row.created_at, kind, status: result?.id ? 'saved' : result?.state || 'unknown',
      model: modelId(candidate?.model),
      provider: providerLabel(candidate?.providerLabel) || (legacySeedream ? '火山引擎' : null),
      images: result?.id || result?.state === 'passed' ? 1 : null,
      tokens: null, usd: null
    });
  }
  const recovered = candidates.filter(c => !linked.has(c.id) && (c.generated || c.model) && c.model !== 'local-import' &&
    !c.name?.endsWith(' · 透明修正版')).map(c => ({
    at: c.createdAt, kind: c.kind, status: 'candidate', model: modelId(c.model),
    provider: providerLabel(c.providerLabel), images: 1, tokens: null, usd: null
  }));
  const rows = [...requestRows, ...recovered].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const priced = requestRows.filter(r => r.usd !== null && r.usd !== undefined);
  const totals = Object.fromEntries(['input', 'output', 'thinking', 'total'].map(key => {
    const values = requestRows.map(row => row.tokens?.[key]).filter(Number.isSafeInteger);
    return [key, { count: values.length, value: values.reduce((sum, n) => sum + n, 0) }];
  }));
  return {
    requests: requestRows.length, recovered: recovered.length,
    images: rows.reduce((sum, r) => sum + (r.images || 0), 0),
    unknownImageRequests: requestRows.filter(r => r.images === null).length,
    totals, priced: priced.length, usd: priced.reduce((sum, r) => sum + r.usd, 0),
    pricingDate, pricingSource, rowCount: rows.length, rows: rows.slice(0, 50)
  };
}

module.exports = { track, billing };
