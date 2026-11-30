import {h, icon, showDialog} from './ui.js';

const weekdays = ['一','二','三','四','五','六','日'];
const presets = [7, 30, 90];
const todayInShanghai = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'Asia/Shanghai', year:'numeric', month:'2-digit', day:'2-digit'
});

function dateAt(year, month, day=1) {
  const date = new Date(0);
  date.setUTCFullYear(year, month, day);
  return date;
}

function keyFor(date) {
  const year = date.getUTCFullYear();
  return year >= 1 && year <= 9999 ? date.toISOString().slice(0,10) : '';
}

function readDate(raw) {
  const match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(raw.trim());
  if (!match) return '';
  const [, y, m, d] = match.map(Number);
  const date = dateAt(y,m-1,d);
  return date.getUTCFullYear()===y && date.getUTCMonth()===m-1 && date.getUTCDate()===d ? keyFor(date) : '';
}

function addDays(key, amount) {
  const date = new Date(key+'T00:00:00Z');
  date.setUTCDate(date.getUTCDate()+amount);
  return keyFor(date);
}

function addMonths(key, amount) {
  const [year, month, day] = key.split('-').map(Number);
  const lastDay = dateAt(year,month+amount,0).getUTCDate();
  return keyFor(dateAt(year,month-1+amount,Math.min(day,lastDay)));
}

const firstOfMonth = key=>key.slice(0,7)+'-01';
const weekdayOffset = key=>(new Date(key+'T00:00:00Z').getUTCDay()+6)%7;

function field(label, name) {
  const inputId = `report-range-${name}`;
  return `<div class="report-range-field" data-range-field="${name}">
    <label for="${inputId}">${label}</label>
    <div class="report-range-input">
      <input id="${inputId}" data-range-input="${name}" placeholder="YYYY-MM-DD" maxlength="10" autocomplete="off" spellcheck="false" aria-describedby="report-range-error">
      <button type="button" data-range-edit="${name}" aria-label="选择${label}">${icon('CalendarDays')}</button>
    </div>
  </div>`;
}

export function showReportDateRange({days, start='', end='', onApply, onClose}) {
  const today = todayInShanghai.format(new Date());
  let shortcut = presets.includes(Number(days)) ? Number(days) : 30;
  let custom = Boolean(readDate(start)&&readDate(end));
  let endpoint = 'start';
  let cursor;
  const body = `<div class="report-range">
    <div class="report-range-presets" role="group" aria-label="快捷范围">
      ${presets.map(value=>`<button type="button" data-range-preset="${value}">${value} 天</button>`).join('')}
      <button type="button" data-range-preset="custom">自定义</button>
    </div>
    <div class="report-range-fields">${field('开始日期','start')}${field('结束日期','end')}</div>
    <div class="report-range-calendar" role="group" aria-label="选择日期">
      <div class="report-range-month-row">
        <button type="button" data-range-month="-1" aria-label="上个月">${icon('ArrowLeft')}</button>
        <strong data-range-month-label aria-live="polite"></strong>
        <button type="button" data-range-month="1" aria-label="下个月">${icon('ArrowRight')}</button>
        <button type="button" data-range-today>今天</button>
      </div>
      <div class="report-range-weekdays" aria-hidden="true">${weekdays.map(day=>'<span>'+day+'</span>').join('')}</div>
      <div class="report-range-days" data-range-days></div>
    </div>
    <p id="report-range-error" class="report-range-error" role="alert" hidden></p>
  </div>`;
  const layer = showDialog({title:'报告日期范围',body,confirm:'应用',onClose,onConfirm:async()=>{
    if (!custom) await onApply({days:shortcut,start:undefined,end:undefined});
    else {
      const begin = readDate(inputs.start.value);
      const finish = readDate(inputs.end.value);
      if (!begin||!finish||begin>finish) {
        const invalid = begin ? 'end' : 'start';
        inputs[invalid].setAttribute('aria-invalid','true');
        inputs[invalid].focus();
        error.textContent = !begin||!finish ? '请输入有效的起止日期' : '结束日期应在开始日期当天或之后';
        error.hidden = false;
        return false;
      }
      await onApply({days:shortcut,start:begin,end:finish});
    }
    return true;
  }});
  layer.querySelector('.dialog').classList.add('report-range-dialog');
  const root = layer.querySelector('.report-range');
  const inputs = {start:root.querySelector('[data-range-input="start"]'),end:root.querySelector('[data-range-input="end"]')};
  const error = root.querySelector('.report-range-error');
  const calendar = root.querySelector('[data-range-days]');
  const monthLabel = root.querySelector('[data-range-month-label]');
  const monthArrows = [...root.querySelectorAll('[data-range-month]')];
  inputs.start.value = custom ? readDate(start) : addDays(today,1-shortcut);
  inputs.end.value = custom ? readDate(end) : today;
  cursor = inputs.end.value;

  function clearError() {
    inputs.start.removeAttribute('aria-invalid');
    inputs.end.removeAttribute('aria-invalid');
    error.hidden = true;
  }

  function draw(focusDay=false) {
    for (const button of root.querySelectorAll('[data-range-preset]')) {
      button.setAttribute('aria-pressed',String(custom ? button.dataset.rangePreset==='custom' : Number(button.dataset.rangePreset)===shortcut));
    }
    for (const entry of root.querySelectorAll('[data-range-field]')) {
      entry.classList.toggle('is-active',entry.dataset.rangeField===endpoint);
    }
    calendar.parentElement.setAttribute('aria-label',endpoint==='start'?'选择开始日期':'选择结束日期');
    const first = firstOfMonth(cursor);
    const [year, month] = first.split('-').map(Number);
    const label = `${year} 年 ${month} 月`;
    if (monthLabel.textContent!==label) monthLabel.textContent = label;
    for (const button of monthArrows) button.disabled = !addMonths(first,Number(button.dataset.rangeMonth));
    const offset = weekdayOffset(first);
    const length = dateAt(year,month,0).getUTCDate();
    const begin = readDate(inputs.start.value);
    const finish = readDate(inputs.end.value);
    calendar.innerHTML = '<span aria-hidden="true"></span>'.repeat(offset)+Array.from({length},(_, index)=>{
      const key = addDays(first,index);
      const selected = key===begin||key===finish;
      const between = key>begin&&key<finish;
      const description = `${year}年${month}月${index+1}日${key===begin?'，开始日期':''}${key===finish?'，结束日期':''}`;
      return `<button type="button" data-range-day="${key}" class="${between?'in-range':''}" aria-label="${h(description)}" aria-pressed="${selected}"${key===today?' aria-current="date"':''} tabindex="${key===cursor?0:-1}">${index+1}</button>`;
    }).join('');
    if (focusDay) calendar.querySelector('[tabindex="0"]').focus({preventScroll:true});
  }

  function focusEndpoint(name, focusCalendar=false) {
    endpoint = name;
    cursor = readDate(inputs[name].value)||cursor;
    draw(focusCalendar);
  }

  function pick(key) {
    clearError();
    custom = true;
    inputs[endpoint].value = key;
    if (endpoint==='start') endpoint = 'end';
    cursor = key;
    draw(true);
  }

  for (const [name,input] of Object.entries(inputs)) {
    input.addEventListener('focus',()=>focusEndpoint(name));
    input.addEventListener('input',()=>{clearError();custom = true;focusEndpoint(name);});
    input.addEventListener('blur',()=>{input.value = readDate(input.value)||input.value;});
  }

  root.addEventListener('click',event=>{
    const control = event.target.closest('button');
    if (!control) return;
    const {rangePreset,rangeMonth,rangeDay,rangeEdit,rangeToday} = control.dataset;
    if (rangePreset) {
      clearError();
      custom = rangePreset==='custom';
      if (!custom) {
        shortcut = Number(rangePreset);
        inputs.start.value = addDays(today,1-shortcut);
        inputs.end.value = today;
        cursor = today;
        endpoint = 'start';
      }
      draw();
      if (custom) inputs.start.focus();
    } else if (rangeEdit) focusEndpoint(rangeEdit,true);
    else if (rangeMonth) {
      cursor = addMonths(cursor,Number(rangeMonth))||cursor;
      draw();
    } else if (rangeDay||rangeToday!==undefined) pick(rangeDay||today);
  });

  calendar.addEventListener('keydown',event=>{
    const date = event.target.dataset.rangeDay;
    if (!date) return;
    const steps = {ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-weekdayOffset(date),End:6-weekdayOffset(date)};
    const monthSteps = {PageUp:-1,PageDown:1};
    if (!(event.key in steps)&&!(event.key in monthSteps)) return;
    event.preventDefault();
    event.stopPropagation();
    cursor = (event.key in steps ? addDays(date,steps[event.key]) : addMonths(date,monthSteps[event.key]*(event.shiftKey?12:1)))||cursor;
    draw(true);
  });

  draw();
}
