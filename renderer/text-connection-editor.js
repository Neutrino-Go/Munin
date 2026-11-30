import {h, field, combo, icon, pill, note, showDialog, dialogValue, toast} from './ui.js';
import {connectionStatus, TEXT_TEST_HINT} from './model-channel.js';

const providers = ['DeepSeek', 'OpenAI', '自定义兼容接口', '本地模型'];
const protocols = [
 {value:'chat-completions',label:'Chat Completions 兼容'},
 {value:'responses',label:'Responses 适配'},
 {value:'anthropic',label:'Anthropic Messages 适配'},
];
const baseUrls = {
 DeepSeek:'https://api.deepseek.com',
 OpenAI:'https://api.openai.com/v1',
 '本地模型':'http://127.0.0.1:11434/v1',
};
function serviceOrigin(value) {
 try { return new URL(value).origin; } catch { return null; }
}

export function openTextConnectionEditor({record, assistant, getState, rpc, capabilities, onClose}) {
 let saved = record, layer, changed = false, running = false;
 const state = getState();
 const task = state.tasks.find(item => item.id === 'assistant');
 const isDefault = !!saved && task?.connectionId === saved.id;
 const canSaveKey = capabilities.credentials && !capabilities.demo;
 const choices = {
  provider:saved?.provider || 'DeepSeek',
  protocol:saved?.protocol || 'chat-completions',
  jsonMode:saved?.jsonMode || 'prompt',
  thinking:saved?.thinking || 'default',
 };
 const markChanged = () => {
  changed = true;
  refresh();
 };
 const select = (label, key, options) => combo(label, 'text-connection-' + key, choices[key], options, {onChange:(_,value) => {
  if (key === 'provider') {
   const endpoint = layer.querySelector('[data-field="text-connection-url"]');
   if (!endpoint.value || endpoint.value === baseUrls[choices.provider]) endpoint.value = baseUrls[value] || '';
  }
  choices[key] = value;
  markChanged();
 }});
 const read = key => dialogValue(layer, 'text-connection-' + key).trim();
 const canTest = () => !running && !changed && !capabilities.demo && !!(saved?.hasCredential || saved?.provider === '本地模型');
 const setRunning = value => {
  running = value;
  layer.querySelector('[data-text-fields]').disabled = value;
  refresh();
 };
 const refresh = () => {
  if (!layer?.isConnected) return;
  const status = layer.querySelector('[data-text-status]');
  status.innerHTML = connectionStatus('text', changed?{hasCredential:saved?.hasCredential,provider:choices.provider}:saved);
  const details = layer.querySelector('[data-text-details]');
  details.innerHTML = saved ? (saved.modelDisplayName ? '<span>官方模型 · '+h(saved.modelDisplayName)+'</span>' : '') +
   (saved.lastResponseModel ? '<span>响应模型 · '+h(saved.lastResponseModel)+'</span>' : '') +
   (saved.capabilities || []).map(item => pill(item==='text'?'文本已验证':'JSON文本已验证','good')).join('') : '';
  const dialogBusy = !!layer.querySelector('[data-dialog][aria-busy="true"]');
  const blocked = !canTest() || dialogBusy;
  for (const button of layer.querySelectorAll('[data-dialog="secondary"],[data-text-operation]')) button.disabled = blocked;
  if (!dialogBusy) layer.querySelector('[data-dialog="confirm"]').disabled = running;
  layer.querySelector('[data-text-origin-warning]').hidden = !saved?.hasCredential || serviceOrigin(saved.baseUrl) === serviceOrigin(read('url'));
  layer.querySelector('[data-text-operation="models"]').hidden = choices.provider !== 'DeepSeek';
 };
 const updateSaved = () => {
  saved = getState().connections.find(item => item.id === saved?.id) || saved;
  refresh();
 };
 const test = async structured => {
  if (!canTest()) {
   toast('请先保存连接和密钥。', true);
   return false;
  }
  setRunning(true);
  try {
   await rpc('connection.test', {id:saved.id, structured, expectedVersion:saved.version});
   toast(structured ? 'JSON 文本测试通过。' : '连接检测通过。');
  } catch (error) {
   await rpc('state.get').catch(() => {});
   throw error;
  } finally {
   setRunning(false);
   updateSaved();
   setTimeout(refresh, 0);
  }
  return false;
 };
 const body = '<fieldset class="connection-editor text-connection-editor" data-text-fields aria-label="学习助手连接配置">'+
  '<div class="connection-editor-grid">'+select('服务商','provider',providers)+select('协议','protocol',protocols)+'</div>'+
  field('服务地址','text-connection-url',saved?.baseUrl || baseUrls[choices.provider],{type:'url',attrs:'placeholder="https://api.example.com/v1"'})+
  field('模型 ID','text-connection-model',saved?.model,{attrs:'placeholder="填写服务商提供的文本模型 ID"'})+
  field('连接名称','text-connection-name',saved?.name,{attrs:'placeholder="用于区分不同连接"'})+
  field('API Key','text-connection-key','',{type:'password',disabled:!canSaveKey,attrs:'autocomplete="new-password" placeholder="'+(saved?.hasCredential?'留空使用已保存密钥':'输入此连接的 API Key')+'"'})+
  '<div data-text-status role="status"></div>'+
  '<div class="connection-editor-notice">'+note((canSaveKey?'密钥由系统在本机加密保存。':capabilities.demo?'示例库暂不接收密钥。':'系统加密凭据服务暂不可用。')+' '+TEXT_TEST_HINT)+'</div>'+
  '<p class="muted connection-editor-hint" data-text-origin-warning hidden>服务域名已更改，请填写新服务的 API Key。</p>'+
  (task?'<label class="connection-editor-default"><input type="checkbox" data-text-default'+(isDefault || assistant && !task.connectionId?' checked':'')+(isDefault?' disabled':'')+'>设为学习助手默认连接</label>':'')+
  '<details class="connection-editor-advanced"><summary>高级设置 '+icon('ChevronDown')+'</summary>'+
  select('结构化输出','jsonMode',[{value:'prompt',label:'文本 JSON＋本地校验'},{value:'native',label:'原生 JSON＋本地校验'}])+
  select('思考模式','thinking',[{value:'default',label:'服务默认'},{value:'off',label:'关闭'},{value:'on',label:'开启'}])+
  '<div class="connection-editor-grid">'+
  field('请求超时（秒）','text-connection-timeout',saved?.timeout ?? 60,{type:'number',attrs:'min="1" max="600"'})+
  (task?field('助手输出上限（Token）','text-connection-tokens',task.maxTokens,{type:'number',attrs:'min="1"'}):'')+'</div>'+
  '<div class="connection-editor-tools"><button type="button" class="action-button" data-text-operation="json">测试 JSON 输出</button><button type="button" class="action-button" data-text-operation="models">获取官方模型信息</button></div>'+
  '<div data-text-details class="connection-editor-tools muted"></div></details></fieldset>';
 layer = showDialog({
  title:'学习助手 API',
  body,
  confirm:'保存连接',
  secondary:{label:'测试连接',onClick:()=>test(false)},
  onClose,
  onConfirm:async () => {
   const name = read('name'), baseUrl = read('url'), model = read('model'), secret = read('key');
   if (!baseUrl || !model || !name) throw Error('请填写服务地址、模型 ID 和连接名称。');
   const assign = layer.querySelector('[data-text-default]')?.checked;
   const maxTokens = Number(read('tokens'));
   if (assign && (!Number.isInteger(maxTokens) || maxTokens < 1)) throw Error('请输入有效的助手输出上限。');
   setRunning(true);
   try {
    if (!saved || changed) {
     const result = await rpc('connection.save',{
      connection:{...choices,id:saved?.id,name,baseUrl,model,timeout:Number(read('timeout'))},
      expectedVersion:saved?.version || 0,
      ...(secret?{secret}:{}),
     });
     saved = getState().connections.find(item => item.id === result.id);
     changed = false;
     layer.querySelector('[data-field="text-connection-key"]').value = '';
    }
    if (assign && task && (!isDefault || task.maxTokens !== maxTokens)) {
     try {
      await rpc('task.save',{id:task.id,connectionId:saved.id,maxTokens,runMode:task.runMode,expectedVersion:task.version});
     } catch (error) {
      await rpc('state.get').catch(() => {});
      throw Error('连接已保存，默认连接设置失败。'+error.message);
     }
    }
    toast('连接已保存。');
    return true;
   } finally {
    setRunning(false);
    setTimeout(refresh, 0);
   }
  },
 });
 layer.classList.add('model-connection-dialog');
 layer.addEventListener('input', event => {
  if (event.target.matches('[data-field]:not([data-field="text-connection-tokens"])')) markChanged();
 });
 layer.addEventListener('click', async event => {
  const button = event.target.closest('[data-text-operation]');
  if (!button || !canTest()) return;
  try {
   if (button.dataset.textOperation === 'json') await test(true);
   else {
    setRunning(true);
    await rpc('connection.models',{id:saved.id});
    updateSaved();
    toast('官方模型信息已更新。');
   }
  } catch (error) { toast(error.message,true); }
  finally { if (running) setRunning(false); }
 });
 refresh();
 return layer;
}
