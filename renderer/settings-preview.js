import {APP_NAME} from './config.js';
import {button as b, combo, field, h, icon, nav} from './ui.js';

const weekdays = [1, 2, 3, 4, 5, 6, 0];
const dayNames = ['日', '一', '二', '三', '四', '五', '六'];
const cycles = ['每天', '工作日', '周末', '每周指定日', '仅一次', '不提醒'];
const priorities = ['到期复习与薄弱知识点', '优先到期', '优先薄弱'];
const missedOptions = [
 {value:'once',label:'恢复后提示一次'},
 {value:'skip',label:'跳过过期提醒'},
];

function appIcon() {
 return '<img class="settings-preview-app-icon" src="assets/app.ico" alt="">';
}

function row(label, content, detail='', labelIcon='') {
 return '<div class="settings-preview-row"><div class="settings-preview-label"><strong>'+labelIcon+h(label)+'</strong>'+
  (detail?'<small>'+h(detail)+'</small>':'')+'</div><div class="settings-preview-control">'+content+'</div></div>';
}

function section(title, glyph, content) {
 return '<section class="settings-preview-section"><h2>'+icon(glyph)+h(title)+'</h2>'+content+'</section>';
}

function segments(label, key, selected, options) {
 const current = Array.isArray(selected)?selected:[selected];
 const choices = options.map(([value, name])=>b(h(name), 'settings.choice', {key,value}, {cls:'settings-segment-button'})
  .replace('<button ', '<button aria-pressed="'+current.includes(value)+'" ')).join('');
 return '<div class="settings-segments" role="group" aria-label="'+h(label)+'">'+choices+'</div>';
}

function toggle(key, label, checked) {
 return '<label class="settings-switch"><input type="checkbox" role="switch" data-check="'+key+'" aria-label="'+h(label)+'"'+
  (checked?' checked':'')+'><span aria-hidden="true"></span></label>';
}

function preview(title, content) {
 return '<aside class="settings-preview-card" aria-label="'+h(title)+'"><h2>'+h(title)+'</h2>'+content+'</aside>';
}

function appearance(form) {
 const inputs = section('外观与阅读','Palette',
  row('主题',segments('主题','theme',form.theme,['浅色','深色','跟随系统'].map(theme=>[theme,theme])))+
  row('界面字号',segments('界面字号','fontSize',Number(form.fontSize),[[15,'小'],[17,'标准'],[19,'大']])));
 const display = preview('显示预览','<div class="settings-preview-sample"><header>'+appIcon()+'<strong>'+h(APP_NAME)+'</strong></header>'+
  '<div><strong>今日复习</strong><small>按计划复习到期题目与薄弱知识点</small></div></div>');
 return [inputs, display, 'Windows 桌面版'];
}

function numericalOptions(values, current, suffix) {
 return [...new Set([...values, Number(current)])].sort((a,b)=>a-b).map(value=>[value,value+suffix]);
}

export function planPreview(form) {
 if(form.reminderCycle==='不提醒')return '提醒已关闭';
 const time=form.reminderTime||'请选择时间';
 if(form.reminderCycle==='仅一次')return form.reminderOnce?form.reminderOnce+' · '+time:'请选择提醒日期';
 if(form.reminderCycle==='每周指定日'){
  const days=weekdays.filter(day=>form.reminderDays?.includes(day));
  return days.length?days.map(day=>'周'+dayNames[day]).join('、')+' · '+time:'请选择星期';
 }
 return form.reminderCycle+' · '+time;
}

function reviewPlan(form) {
 const enabled=form.reminderCycle!=='不提醒';
 const termsPerRound=Number(form.termsPerRound ?? 15);
 const extra=form.reminderCycle==='每周指定日'?
  row('指定星期',segments('指定星期','reminderDays',form.reminderDays||[],weekdays.map(day=>[day,'周'+dayNames[day]]))):
  form.reminderCycle==='仅一次'?row('提醒日期',field('提醒日期','reminderOnce',form.reminderOnce,{type:'date'})):'';
 const questions = section('题目复习','NotebookPen',
  row('每日复习时长',segments('每日复习时长','minutes',Number(form.minutes),numericalOptions([10,15,20],form.minutes,'分钟')))+
  row('每日最多题数',segments('每日最多题数','maxQuestions',Number(form.maxQuestions),numericalOptions([8,12,16,20],form.maxQuestions,'题')))+
  row('优先安排',combo('优先安排','priority',form.priority,priorities)));
 const terms = section('词条复习','BookOpen',
  row('每轮词卡',segments('每轮词卡','termsPerRound',termsPerRound,numericalOptions([10,15,20,30],termsPerRound,'张'))));
 const schedule = section('提醒计划','CalendarDays',
  row('提醒周期',combo('提醒周期','reminderCycle',form.reminderCycle,cycles))+
  row('提醒时间',field('提醒时间','reminderTime',form.reminderTime,{type:'time',disabled:!enabled}))+
  extra+row('休眠错过提醒',combo('休眠错过提醒','missedReminder',form.missedReminder,missedOptions,{disabled:!enabled})));
 const timezone=form.timezone==='Asia/Shanghai'?'北京时间':form.timezone;
 const schedulePreview=preview('提醒预览','<div class="settings-preview-date">'+icon('Clock')+'<div>'+
  '<strong id="plan-preview" aria-live="polite">'+h(planPreview(form))+'</strong><div class="settings-preview-meta"><small>'+
  h([timezone,form.notifications?'系统通知已启用':'系统通知未启用'].filter(Boolean).join(' · '))+'</small>'+
  (form.notifications?'':nav('设置通知',{name:'reminders'},{cls:'settings-preview-link'}))+'</div></div></div>'+
  '<dl class="settings-preview-metrics"><div><dt>每日时长</dt><dd><strong>'+h(form.minutes)+'</strong> 分钟</dd></div>'+
  '<div><dt>每日题目</dt><dd><strong>'+h(form.maxQuestions)+'</strong> 题</dd></div>'+
  '<div><dt>每轮词卡</dt><dd><strong>'+h(termsPerRound)+'</strong> 张</dd></div></dl>');
 return [questions+terms+schedule, schedulePreview, '保存后按新计划安排复习与提醒。'];
}

export function reminderStatus(form) {
 return form.notifications?'系统通知已启用':'系统通知未启用';
}

function reminders(form, capabilities) {
 const system=section('系统提醒','Bell',
  row('启用系统通知',toggle('notifications','启用系统通知',form.notifications))+
  row('关闭窗口时最小化到托盘',toggle('minimizeToTray','关闭窗口时最小化到托盘',form.minimizeToTray))+
  row('通知测试',b(icon('Bell')+'测试系统通知','reminder.test','',{disabled:!capabilities.notifications}),'显示一条示例通知'));
 const integrationIcon='<img class="settings-integration-icon" src="assets/lingji.png" alt="" width="22" height="22">';
 const integration=section('外部联动','Link',
  row('铃记','<span class="settings-integration-status">同步今日复习计划</span>','',integrationIcon));
 const notification=preview('通知预览','<div class="settings-preview-sample settings-preview-notification"><header>'+
  appIcon()+'<strong>'+h(APP_NAME)+'</strong></header><div><strong>今日复习</strong><small>打开今日复习任务</small></div></div>'+
  '<small id="settings-reminder-status" aria-live="polite">'+reminderStatus(form)+'</small>');
 return [system+integration, notification, '系统通知在 '+APP_NAME+' 运行时调度。'];
}

export function settingsPreviewPage(page, form, capabilities, appVersion) {
 const [inputs, panel, hint] = page==='general'?appearance(form):page==='plan'?reviewPlan(form):reminders(form,capabilities);
 const version = page==='general'&&appVersion?'<span class="settings-app-version">'+h(appVersion)+'</span>':'';
 return '<div class="settings-preview-layout"><div class="settings-preview-sections">'+inputs+'</div>'+panel+'</div>'+
  '<div class="form-footer settings-preview-footer"><small>'+h(hint)+version+'</small><div>'+
  b('取消','discard',{name:'home'})+b('保存设置','form.save','',{primary:true})+'</div></div>';
}
