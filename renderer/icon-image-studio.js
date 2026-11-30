import { h, icon, button, nav, card, heading, pill } from './ui.js';
import { topicIcon } from './topic-icons.js';
import { modelChannelBadge } from './model-channel.js';
import { appearanceIcon } from './galaxy-palette.js';
import { activeIconImage, iconImageSource } from './asset-ref.js';
import { hasPreviousTopicIcon } from './asset-topic-binding.js';
import { imageConversation } from './image-conversation.js';
import { HIERARCHY_ICON_TARGETS, hierarchyIcon } from './knowledge-group-icon.js';

const categoryFor = { field:'domain', subject:'subject', topic:'topic', hierarchy:'hierarchy' };

export function iconImageTargets(state, category) {
 const scopes = category ? Object.keys(categoryFor).filter(scope=>categoryFor[scope]===category) : Object.keys(categoryFor);
 return scopes.flatMap(scope=>{
  if (scope === 'topic') return Object.entries(state.knowledge || {}).map(([key,name])=>({scope,key,targetKey:'topic:'+key,name}));
  if (scope === 'hierarchy') return HIERARCHY_ICON_TARGETS;
  const items = scope === 'field' ? state.galaxy?.fields : state.galaxy?.subjects;
  return (items||[]).map(item=>({...item,scope,targetKey:item.key}));
 });
}

export function iconImageTarget(state, route) {
 const value = route.iconTarget || { scope: 'topic', key: route.topic || state.materials?.find(item => item.id === route.materialId)?.topic };
 const category = categoryFor[value.scope];
 return category ? iconImageTargets(state,category).find(item=>item.key===value.key)||null : null;
}

const scopes = { field: '领域', subject: '学科', topic: '主题', hierarchy:'层级' };

export function iconImageChoices(state, target) {
 const binding = state.iconImageBindings?.[target.targetKey];
 return (state.iconImages || []).filter(item => item.targetKey === target.targetKey ||
   target.scope === 'topic' && item.scope === 'topic' && [binding?.activeId,binding?.previousId].includes(item.id))
  .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function picture(item, fallback, size) {
 const src = iconImageSource(item);
 const markup = src
  ? '<img src="' + h(src) + '" alt="" width="' + size + '" height="' + size + '" draggable="false">'
  : fallback;
 return '<span class="icon-image-size" style="--icon-image-size:' + size + 'px">' + markup + '</span>';
}

function comparison(item, fallback) {
 return '<div class="icon-image-comparison">' + [['light', '浅色'], ['dark', '深色']].map(([theme, label]) =>
  '<div class="icon-image-surface" data-preview-theme="' + theme + '"><strong>' + label + '</strong><div>' +
  [24, 32, 48].map(size => '<figure>' + picture(item, fallback, size) + '<figcaption>' + size + ' px</figcaption></figure>').join('') +
  '</div></div>').join('') + '</div>';
}

export function iconImageStudio({ state, route, iconImageChat }) {
 const target = iconImageTarget(state, route);
 const back = nav(icon('ArrowLeft') + '返回', route.returnLocation || { name: 'assets', category: categoryFor[target?.scope]||'topic' }, { cls: 'quiet icon-image-back' });
 if (!target) return back + heading('图标定制') + '<p class="muted">请在知识图标中选择要定制的领域、学科、主题或层级。</p>';
 const candidates = iconImageChoices(state, target);
 const binding = state.iconImageBindings?.[target.targetKey];
 const activeId = binding?.activeId || null;
 const selectedId = iconImageChat ? iconImageChat.draft.selectedId : route.imageId;
 const selected = candidates.find(item => item.id === selectedId) || activeIconImage(state, target.targetKey);
 const isCandidate = selected && selected.id !== activeId;
 const busy = !!iconImageChat?.draft.busy;
 const title = scopes[target.scope] + '图标 · ' + target.name;
 const fallback = target.scope === 'topic' ? topicIcon(state, target.key) :
  target.scope === 'hierarchy' ? hierarchyIcon(state,target.asset) : appearanceIcon(state, target);
 const request = card('生成图标', imageConversation({ kind: 'icon', items: [], draft: {}, ...iconImageChat }), 'icon-image-request');
 const provenance = selected?.model==='local-import' ? pill('本地导入') :
  selected ? modelChannelBadge('image', { name: selected.modelLabel || selected.model, model: selected.model, provider: selected.providerLabel }) : '';
 const preview = card(isCandidate ? '候选预览' : '当前图标',
  '<div class="icon-image-focus" aria-hidden="true">' + picture(selected, fallback, 104) + '</div>' + comparison(selected, fallback) +
  '<div class="icon-image-preview-meta">' + provenance + (selected?.id === activeId ? pill('使用中', 'good') : '') + '</div>' +
  (selected?.canNormalize ? '<p class="muted icon-image-normalize-note">此候选为不透明位图。修正会另存为透明紫色图标。</p>' : '') +
  '<div class="actions">' +
  (selected?.canNormalize ? button('修正为透明图标', 'iconImage.normalize', selected.id, { primary: true, disabled: busy }) :
   isCandidate ? button('采用此图标', 'iconImage.adopt', selected.id, { primary: true, disabled: busy }) : '') +
  ((target.scope === 'topic' ? hasPreviousTopicIcon(state, target.key) : binding?.previousId) ?
   button('恢复上一版', 'iconImage.revert', '', { disabled: busy }) : '') +
  '</div>', 'icon-image-preview'
 );
 return '<section class="icon-image-studio" data-icon-image-studio="' + h(target.targetKey) + '">' + back + heading(title) +
  '<div class="icon-image-grid">' + request + preview + '</div></section>';
}
