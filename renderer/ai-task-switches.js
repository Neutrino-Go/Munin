import {button, icon} from './ui.js';

const tasks = [
 {id:'summary',name:'知识提取',icon:'Network'},
 {id:'questions',name:'出题',icon:'NotebookPen'},
 {id:'grading',name:'主观题批阅',icon:'CopyCheck'},
 {id:'round',name:'本轮讲评',icon:'GraduationCap'},
];

export const hasAiTaskSwitch = id => tasks.some(task => task.id === id);
export const aiTaskEnabled = (state,id) => state.tasks.find(task => task.id===id)?.enabled!==false;

export function aiTaskReadiness(state,key) {
 if(key)return '文本 API 已通过检测。关闭开关后，暂停发起对应的新任务。';
 if(state.connections.some(connection=>connection.hasCredential||connection.provider==='本地模型')){
  return '等待文本连接通过检测，任务开关可提前设置。';
 }
 return '等待配置文本 API，任务开关可提前设置。';
}

export function aiTaskSwitches(state,key) {
 const markup = tasks.map(({id,name,icon:glyph}) => {
  const task = state.tasks.find(item => item.id === id);
  if(!task) return '';
  const content = '<span class="ai-task-switch-top">'+icon(glyph)+'<span class="ai-task-switch-track" aria-hidden="true"></span></span><span>'+name+'</span>';
  return button(content,'connections.task.toggle',id,{cls:'ai-task-switch',aria:name})
   .replace('<button ','<button role="switch" aria-checked="'+aiTaskEnabled(state,id)+'" ');
 }).join('');
 const grading = state.tasks.find(task => task.id === 'grading');
 const mode = grading?.runMode === 'manual' ? '手动发起' : '交卷后批阅';
 const modeButton = grading ? '<div class="ai-task-grading-mode"><span>批阅时机</span>'+
  button('<span>'+mode+'</span>'+icon('ChevronDown'),'connections.task.gradingMode','',{cls:'ai-task-grading-select',aria:'批阅时机 · '+mode})
   .replace('<button ','<button aria-haspopup="menu" aria-expanded="false" ')+'</div>' : '';
 return '<section class="connection-ai-tasks" aria-labelledby="connection-ai-tasks-title">'+
  '<h3 id="connection-ai-tasks-title">AI 任务开关</h3>'+
  '<div class="ai-task-switches">'+markup+'</div>'+
  '<div class="connection-ai-task-footer"><p class="muted" data-ai-task-readiness role="status">'+aiTaskReadiness(state,key)+'</p>'+modeButton+'</div></section>';
}
