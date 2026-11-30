import { button, composerModelPicker, h, icon, providerIcon } from './ui.js';
import { uid } from './config.js';
import { imageIdentity, modelChannelBadge } from './model-channel.js';
import { groupHistory, historyModelIcon, historyTabId, historyTabs, historyTime, historyTools } from './chat-history-ui.js';
import { chatRichHtml, chatTitleHtml } from './chat-rich-text.js';

const sessionId = item => item.generation?.sessionId || 'legacy-' + item.id;
const sessionDate = session => session.items.at(-1).createdAt;
const sessionTitle = item => item.generation?.prompt || (item.model === 'local-import' ? item.name : '早期候选');
const dateLabel = item => {
 const date = new Date(item.createdAt);
 return Number.isNaN(+date) ? '' : date.toLocaleString('zh-CN', { hour12: false });
};

export function imageConversations(items) {
 const sessions = new Map();
 for (const item of items.filter(item => !item.historyRemoved).sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')))) {
  const id = sessionId(item);
  if (!sessions.has(id)) sessions.set(id, { id, items: [], title: sessionTitle(item), archivedAt: item.historyArchivedAt || null });
  sessions.get(id).items.push(item);
 }
 return Array.from(sessions.values()).sort((a, b) => String(sessionDate(b) || '').localeCompare(String(sessionDate(a) || '')));
}

function createImageConversation(items) {
 const latest = imageConversations(items).find(session => !session.archivedAt);
 return { prompt: '', selectedId: latest?.items.at(-1)?.id,
  sessionId: latest?.id || uid(), busy: false };
}

function modelChoices(connection, models) {
 return Array.isArray(models) ? models : connection?.model ? [connection] : [];
}

export const imageModelKey = connection => connection?.historyKey || connection?.fingerprint;

const thinkingLabels = { MINIMAL: '最少', HIGH: '深入', low: '低', medium: '中', high: '高' };
const savedThinkingLevels = new Map();
const preferenceKey = key => 'munin.image.thinkingLevel.' + key;

export function imageRequestPreferences(connection) {
 const key = imageModelKey(connection);
 const capabilities = connection?.requestCapabilities;
 const levels = capabilities?.thinkingLevels || [];
 if (key && levels.length && !savedThinkingLevels.has(key)) {
  let saved = '';
  try { saved = globalThis.localStorage?.getItem(preferenceKey(key)) || ''; } catch {}
  savedThinkingLevels.set(key, saved);
 }
 const selected = savedThinkingLevels.get(key);
 return {
  thinkingLevel: levels.includes(selected) ? selected : '',
  choices: levels.length ? [{ value: '', label: '默认' }, ...levels.map(value => ({ value, label: thinkingLabels[value] || value }))] : [],
  label: capabilities?.complexity ? '图像构思' : '推理强度',
  speedLabel: capabilities?.standardSpeed ? '标准 · 固定' : '固定速度'
 };
}

export function setImageThinkingLevel(connection, value) {
 const key = imageModelKey(connection);
 const { choices, thinkingLevel } = imageRequestPreferences(connection);
 if (!key || value === thinkingLevel || !choices.some(choice => choice.value === value)) return false;
 savedThinkingLevels.set(key, value);
 try {
  if (value) globalThis.localStorage?.setItem(preferenceKey(key), value);
  else globalThis.localStorage?.removeItem(preferenceKey(key));
 } catch {}
 return true;
}

export function createImageChatWorkspace() {
 return { activeKey: null, drafts: new Map(),
  history: { open: false, archived: false, query: '', modelKey: '', selection: null, confirming: null, scrollTop: 0 } };
}

export function imageChatSelection(workspace, items, connection, models, preferredKey) {
 const configured = modelChoices(connection, models);
 const choices = new Map(configured.map(item => [imageModelKey(item), {
  key: imageModelKey(item), connection: item, provider: item.providerLabel,
  label: [...new Set([item.providerLabel, item.profileName, item.label || item.model].filter(Boolean))].join(' · '), items: []
 }]));
 for (const item of items) {
  if (item.historyRemoved) continue;
  const matching = item.generation?.historyKey ? [] : configured.filter(model =>
   model.model === item.model && (!item.providerLabel || model.providerLabel === item.providerLabel));
  const key = item.generation?.historyKey || (matching.length === 1 && imageModelKey(matching[0])) ||
   JSON.stringify(['archive', item.providerLabel, item.model || item.modelLabel]);
  if (!choices.has(key)) {
   const label = item.model === 'local-import' ? '本地素材' : item.modelLabel || item.model || '早期候选';
   choices.set(key, { key, provider: item.providerLabel, model: item.model, label: label + '（历史）', items: [] });
  }
  choices.get(key).items.push(item);
 }
 const preferred = workspace.selectedId && Array.from(choices.values()).find(choice =>
  choice.items.some(item => item.id === workspace.selectedId));
 const changedPreference = preferredKey !== workspace.preferredKey;
 workspace.preferredKey = preferredKey;
 const activePreference = choices.get(preferredKey)?.connection ? preferredKey : undefined;
 workspace.activeKey = preferred?.key || (changedPreference && activePreference) ||
  (choices.has(workspace.activeKey) ? workspace.activeKey : activePreference ||
   (choices.has(imageModelKey(connection)) ? imageModelKey(connection) : choices.keys().next().value));
 const active = choices.get(workspace.activeKey);
 const activeItems = active?.items || [];
 let draft = workspace.drafts.get(workspace.activeKey);
 if (!draft) {
  draft = createImageConversation(activeItems);
  workspace.drafts.set(workspace.activeKey, draft);
 }
 if (!draft.busy) {
  if (active?.connection && workspace.prompt !== undefined) {
   draft.prompt = workspace.prompt;
   delete workspace.prompt;
  }
  if (workspace.selectedId) draft.selectedId = workspace.selectedId;
  if (preferred) draft.sessionId = sessionId(preferred.items.find(item => item.id === workspace.selectedId));
 }
 delete workspace.selectedId;
 const sessions = imageConversations(activeItems);
 return { workspace, draft, items: activeItems, active, choices: Array.from(choices.values()), model: active?.connection,
  sessions, current: sessions.find(session => session.id === draft.sessionId) };
}

export function updateImageChatRequest({ workspace, choices, active, model, draft }, field, value) {
 if (field === 'modelKey') {
  if (value === active?.key || !choices.some(choice => choice.key === value)) return false;
  workspace.activeKey = value;
  return true;
 }
 if (field === 'thinkingLevel') {
  if (!draft.busy) setImageThinkingLevel(model, value);
 }
 return false;
}

function imageRequestControls(kind, choices, draft, active) {
 if (!active) return '';
 const key = 'imageChat.' + kind + '.';
 const options = choices.map(item => {
  const model = item.connection?.model || item.model;
  const provider = item.provider || (/^gemini-/i.test(model || '') ? 'Google Gemini' : undefined);
  return {
   value: item.key,
   label: item.connection?.label || item.connection?.model || item.label,
   detail: [...new Set([item.connection?.profileName, provider].filter(Boolean))].join(' · '),
   connection: { provider, model }
  };
 });
 return composerModelPicker({
  key: key + 'modelKey', value: active.key, options, fallback: 'Image',
  readSettings: () => {
   const { choices: levels, label, speedLabel, thinkingLevel } = imageRequestPreferences(active.connection);
   const controls = levels.length ? [{
    key: key + 'thinkingLevel', label, disabled: draft.busy, value: thinkingLevel, options: levels
   }] : [];
   return {controls, speed: {description: speedLabel}};
  }
 });
}

const modelIdentity = choice => {
 const model = choice.connection?.model || choice.model;
 return { provider: choice.provider || (/^gemini-/i.test(model || '') ? 'Google Gemini' : undefined), model };
};

const sameHistoryRef = (left, right) => left?.modelKey === right.modelKey && left?.sessionId === right.sessionId;
const historyRef = entry => ({ modelKey: entry.choice.key, sessionId: entry.id });
const historyPrefix = kind => 'image-chat-' + kind + '-history';

export function findImageHistorySession(choices, ref) {
 if (!ref) return null;
 const choice = choices.find(item => item.key === ref.modelKey);
 const session = choice && imageConversations(choice.items).find(item => item.id === ref.sessionId);
 return session ? { ...session, choice } : null;
}

function imageHistorySessions(choices, modelKey) {
 return choices.filter(choice => !modelKey || choice.key === modelKey)
  .flatMap(choice => imageConversations(choice.items).map(session => ({ ...session, choice })))
  .sort((a, b) => String(sessionDate(b) || '').localeCompare(String(sessionDate(a) || '')));
}

function historyThumbnail(item, kind) {
 const url = item.url === 'zhifu-asset://' + kind + '/' + item.id ? item.url : '';
 return url ? '<div class="assistant-history-preview-thumb" data-kind="' + kind + '">' +
  '<img src="' + h(url) + '" alt="最新生成的候选" loading="lazy"></div>' : '';
}

function imageHistoryPreview(entry, kind, placement, confirming) {
 if (!entry) return '';
 const item = entry.items.at(-1), identity = modelIdentity(entry.choice);
 const ref = historyRef(entry), when = historyTime(sessionDate(entry), true);
 const model = item.modelLabel || identity.model || identity.provider || '早期候选';
 const confirmation = confirming && sameHistoryRef(confirming, ref) ?
  '<div class="image-chat-delete-confirm" role="group" aria-label="确认彻底删除对话"><strong>彻底删除这段对话？</strong>' +
   '<p>对话记录将无法恢复，图片仍保留在素材库。</p><div class="assistant-history-preview-actions">' +
   button('取消', 'imageChat.history.cancelDelete') +
   button('彻底删除', 'imageChat.history.confirmDelete', ref, { cls: 'danger' }) + '</div></div>' :
  '<div class="assistant-history-preview-actions">' + button('打开对话', 'imageChat.history.select', ref, { primary: true }) + '</div>';
 return '<section class="assistant-history-preview assistant-history-preview-' + placement + '" aria-label="对话预览">' +
  '<p class="assistant-history-preview-label">对话预览</p><h3>' + chatTitleHtml(entry.title) + '</h3><div class="assistant-history-preview-meta">' +
  providerIcon(identity, historyModelIcon) + '<span>' + h(model) + (when ? '<time>' + h(when) + '</time>' : '') + '</span></div>' + historyThumbnail(item, kind) +
  confirmation + '</section>';
}

function imageHistoryRow(entry, kind, history) {
 const ref = historyRef(entry), identity = modelIdentity(entry.choice), time = historyTime(sessionDate(entry));
 const selected = sameHistoryRef(history.selection, ref);
 const action = (glyph, name, label, cls = '') => button(icon(glyph), 'imageChat.history.' + name, ref,
  { aria: label + '“' + entry.title + '”', cls: 'assistant-message-action ' + cls }).replace('<button ', '<button title="' + label + '" ');
 const controls = entry.archivedAt ?
  action('RotateCcw', 'restore', '恢复对话') + action('Trash2', 'delete', '彻底删除', 'assistant-history-delete') :
  action('Folder', 'archive', '归档对话');
 const label = '<span class="assistant-history-model-icon">' + providerIcon(identity, historyModelIcon) +
  '</span><span class="assistant-history-item-main"><strong class="assistant-history-item-title">' + chatTitleHtml(entry.title) +
  '</strong><small class="assistant-history-item-meta">' + entry.items.length + ' 张候选</small></span>' +
  (time ? '<time class="assistant-history-item-time">' + h(time) + '</time>' : '');
 return '<div class="assistant-history-row' + (selected ? ' is-active' : '') + '">' +
  button(label, 'imageChat.history.peek', ref, { cls: 'assistant-history-item', aria: entry.title + ' · ' + (identity.model || '早期候选') })
   .replace('<button ', '<button aria-pressed="' + selected + '" title="' + h(entry.title) + '" ') +
  '<div class="assistant-history-actions">' + controls + '</div></div>' +
  (selected ? imageHistoryPreview(entry, kind, 'inline', history.confirming) : '');
}

export function imageHistoryResults(kind, { workspace, choices, draft }) {
 const history = workspace.history, query = history.query.trim().toLowerCase();
 const items = imageHistorySessions(choices, history.modelKey).filter(entry => !!entry.archivedAt === history.archived &&
  (!query || [entry.title, entry.choice.label, ...entry.items.map(item => item.generation?.prompt)].filter(Boolean).some(value => value.toLowerCase().includes(query))));
 const selected = items.find(entry => sameHistoryRef(history.selection, historyRef(entry))) ||
  items.find(entry => entry.id === draft.sessionId && entry.choice.key === workspace.activeKey) || items[0];
 history.selection = selected ? historyRef(selected) : null;
 const rows = [...groupHistory(items, sessionDate)].map(([date, entries]) =>
  '<section class="assistant-history-group"><h3 class="assistant-history-group-label">' + h(date) +
  '</h3><div class="assistant-history-group-list">' + entries.map(entry => imageHistoryRow(entry, kind, history)).join('') +
  '</div></section>').join('');
 const empty = query ? '没有匹配的对话' : history.archived ? '暂无已归档对话' : '暂无历史对话';
 return '<div class="assistant-history-list">' + (rows || '<p class="assistant-history-empty">' + empty + '</p>') + '</div>' +
  (selected ? '<div class="assistant-history-preview-wide">' + imageHistoryPreview(selected, kind, 'side', history.confirming) + '</div>' : '');
}

function imageHistoryBrowser(kind, context) {
 const { workspace, choices } = context, history = workspace.history, prefix = historyPrefix(kind);
 if (history.modelKey && !choices.some(choice => choice.key === history.modelKey)) history.modelKey = '';
 const count = imageHistorySessions(choices, history.modelKey).filter(entry => entry.archivedAt).length;
 const options = [{ value: '', label: choices.some(choice => choice.connection) ? '全部模型' : '未接入模型' },
  ...choices.map(choice => ({ value: choice.key, label: choice.label, connection: modelIdentity(choice) }))];
 const back = button(icon('ArrowLeft'), 'imageChat.history', '', { cls: 'assistant-icon', aria: '返回对话' });
 return '<section class="assistant-history-page image-chat-history-page" aria-label="对话历史"><header>' + back +
  '<h3>对话历史</h3></header><section class="assistant-history-browser" aria-label="图像助手历史">' +
  historyTabs(prefix, history.archived, count, 'imageChat.history.scope') +
  historyTools({ query: history.query, inputKey: 'imageChat.' + kind + '.historyQuery', value: history.modelKey, options,
   modelKey: 'imageChat.' + kind + '.historyModel', clearAction: 'imageChat.history.clear' }) +
  '<div class="assistant-history-body" id="' + prefix + '-results" role="tabpanel" aria-labelledby="' +
   historyTabId(prefix, history.archived ? 'archived' : 'history') + '">' + imageHistoryResults(kind, context) + '</div></section></section>';
}

function userMessage(prompt, reference) {
 return '<div class="image-chat-user"><div class="image-chat-message-label">我</div>' +
  chatRichHtml(prompt, {filterCitations:false}) +
  (reference ? '<small>参考图 · ' + h(reference) + '</small>' : '') + '</div>';
}

function result(item, kind, draft) {
 const model = item.modelLabel || item.model || item.providerLabel;
 const label = item.model==='local-import' ? '本地素材' : '生成结果';
 const prompt = item.generation?.prompt;
 const reference = item.generation?.referenceName;
 const time = dateLabel(item);
 const matchesUrl = item.url === 'zhifu-asset://' + kind + '/' + item.id;
 const image = matchesUrl ? '<img class="image-chat-result-' + kind + '" src="' + h(item.url) + '" alt="' + label + '" loading="lazy">' : '';
 return '<article class="image-chat-turn">' + (prompt ? userMessage(prompt, reference) : '') +
  '<div class="image-chat-reply"><div class="image-chat-message-label">' + label + '</div>' +
  '<div class="image-chat-result">' + image + '<small>' + h([model, time].filter(Boolean).join(' · ')) + '</small>' +
  button(kind === 'cover' ? '在图库预览' : '查看尺寸预览', 'imageChat.preview', item.id, { disabled: draft.busy }) + '</div></div></article>';
}

export function imageConversation(context) {
 const { kind, draft, active, choices = [], model, pending, current, workspace } = context;
 const busy = !!draft.busy;
 const historyOpen = !!workspace?.history.open;
 const reference = draft.referenceFile;
 const attach = model?.providerLabel === 'Google Gemini';
 const title = current?.title || '新对话';
 const thread = '<div class="image-chat-thread" aria-label="生成对话" tabindex="0">' +
  (current ? current.items.map(item => result(item, kind, draft)).join('') : !busy ? '<p class="muted image-chat-empty">输入画面描述，发送后生成一张候选。</p>' : '') +
  (busy ? userMessage(draft.prompt, reference?.name) + '<p class="muted image-chat-state" role="status">正在生成…</p>' : '') +
  (draft.error ? '<p class="image-chat-error" role="alert">' + h(draft.error) + '</p>' : '') + '</div>';
 const chip = reference ? '<div class="image-chat-chip">' +
  (draft.referenceUrl ? '<img src="' + h(draft.referenceUrl) + '" alt="">' : '') + '<span title="' + h(reference.name) + '">' + h(reference.name) + '</span>' +
  button(icon('X'), 'imageChat.attachment.clear', '', { cls: 'image-chat-chip-clear', aria: '移除参考图', disabled: busy }) + '</div>' : '';
 const attachment = attach ? '<input type="file" data-image-reference accept="image/png,image/jpeg" hidden>' +
  button(icon('Plus'), 'imageChat.attachment.pick', '', { cls: 'image-chat-attach', aria: '添加参考图（PNG 或 JPEG，最多 5 MB）', disabled: busy }) : '';
 const controls = imageRequestControls(kind, choices, draft, active);
 const composer = current?.archivedAt ? '<div class="image-chat-archived"><span>已归档</span>' +
  button('恢复对话', 'imageChat.history.restore', { modelKey: active.key, sessionId: current.id }) + '</div>' : model ? '<div class="image-chat-compose">' + (busy ? '' : chip) +
  '<textarea data-image-chat-prompt maxlength="300" rows="3" aria-label="画面描述" placeholder="' + (attach ? '描述画面，或粘贴参考图…' : '描述画面…') + '"' + (busy ? ' disabled' : '') + '>' + h(busy ? '' : draft.prompt || '') + '</textarea>' +
  '<div class="image-chat-compose-tools">' + attachment + '<span class="muted">每次生成 1 张候选，可能计费</span>' +
  '<div class="image-chat-send-tools">' + controls + button(icon('ArrowUp'), 'imageChat.send', '', { primary: true, cls: 'image-chat-send', aria: '发送并生成一张候选', disabled: pending || busy || !draft.prompt?.trim() }) + '</div></div></div>' :
  '<div class="image-chat-compose-tools image-chat-readonly"><span class="muted">' + (active ? '此连接未配置，仅查看历史' : '生成图片前需配置图像助手 API') + '</span>' + controls +
   (workspace&&!choices.some(choice=>choice.connection)?button(icon('Settings')+'配置图像助手 API','imageChat.settings'):'') + '</div>';
 return '<div class="image-chat" data-image-chat="' + kind + '">' +
  '<div class="image-chat-model">' + modelChannelBadge('image', model ? imageIdentity({ imageConnection: model }) : active ? { provider: active.provider, name: active.label } : null) +
  button(icon('Settings'), 'imageChat.settings', '', { cls: 'image-chat-attach', aria: '生图设置', disabled: busy }) + '</div>' +
  '<div class="image-chat-bar"><strong title="' + h(title) + '">' + chatTitleHtml(title) + '</strong>' +
  button(icon('Clock') + '历史', 'imageChat.history', '', { aria: '历史对话', disabled: busy })
   .replace('<button ', '<button aria-expanded="' + historyOpen + '" ') +
  button(icon('Plus'), 'imageChat.new', '', { aria: '新对话', disabled: busy || !model }) + '</div>' +
  (historyOpen ? imageHistoryBrowser(kind, context) : thread + composer) + '</div>';
}
