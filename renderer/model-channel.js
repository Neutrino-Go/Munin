import { h, pill, providerIcon } from './ui.js';

export const TEXT_TEST_HINT = '测试会向服务商发送一条短文本请求，可能计费。';
export const IMAGE_TEST_HINT = '测试会向服务商请求生成 1 张图片，可能计费。';

export function connectionStatus(kind, record) {
 const image = kind === 'image';
 const ready = image ? record?.configured : record?.hasCredential || record?.provider === '本地模型';
 const test = image ? record?.test : record?.testStatus;
 if (!ready) return '<strong class="connection-status status-missing">密钥待配置</strong>';
 if (test?.state === 'failed') {
  return '<strong class="connection-status status-failed" title="' + h(test.message) + '">检测不通过</strong>';
 }
 if (test?.state === 'passed' || !image && record.testedFingerprint) return pill('已检测', 'good');
 return '<strong class="connection-status status-pending">待检测</strong>';
}

export function imageIdentity(state) {
 const connection = state?.imageConnection;
 if (!connection) return null;
 return {
  name: connection.profileName || connection.label || connection.model,
  model: connection.model,
  provider: connection.providerLabel || connection.provider,
 };
}

export function imageConnectionProfiles(status, fallback) {
 const connection = status?.connection || fallback;
 const primary = connection?.model ? [{ id: 'primary', connection, configured: status?.configured, test: status?.test }] : [];
 return primary.concat(status?.profiles || []);
}

export const textModelKey = connection => connection?.id && connection.model ? JSON.stringify([connection.id, connection.model]) : '';

export function activeTextConnection(state, key = state?.assistantModel?.activeModelKey) {
 const options = state?.assistantModel?.requestConnections || [];
 return options.find(connection => textModelKey(connection) === key)
  || options.find(connection => connection.id === state?.assistantModel?.connectionId) || options[0];
}

export function textTaskIdentity(state, taskId, job) {
 if (job) {
  const run = job.runs?.at(-1), requested = job.modelIdentity;
  const model = run?.model || run?.requestedModel || requested?.model;
  if (!model) return null;
  return { name: run?.model || requested?.name || model, model, provider: requested?.provider };
 }
 const rule = state?.tasks?.find(task => task.id === taskId);
 const connection = rule?.capability === 'text' ? activeTextConnection(state) : state?.connections?.find(item => item.id === rule?.connectionId);
 if (!connection) return null;
 return {
  name: connection.modelDisplayName || connection.model,
  model: connection.model,
  provider: connection.provider,
 };
}

export function modelChannelBadge(channel, identity) {
 const isImage = channel === 'image';
 const channelLabel = isImage ? '图像生成 API' : '学习助手 API';
 const name = identity?.name || '未选择模型';
 const description = isImage && identity?.provider ? identity.provider + ' · ' + name : name;
 const title = [channelLabel, identity?.provider, identity?.model].filter(Boolean).join(' · ');
 return '<span class="model-channel-badge" data-model-channel="' + channel +
  '" title="' + h(title) + '">' + (isImage ? providerIcon({ provider: identity?.provider }, 'Image') : providerIcon(identity)) +
  '<span>' + channelLabel + ' · ' + h(description) + '</span></span>';
}

