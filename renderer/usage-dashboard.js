import {button, h, icon} from './ui.js';

const DAY = 86400000;
const BEIJING_OFFSET = 8 * 3600000;
const ROWS_PER_PAGE = 12;
const CHANNELS = {all: '全部', text: '学习助手', image: '图像 API'};
const FEATURE_NAMES = {
  apiVerification: 'API 验收',
  assistant: '学习助手',
  connectionTest: '连接能力测试',
  feedback: '反馈',
};
const IMAGE_FEATURES = {cover: '首页图片', icon: '知识图标', test: '图像连接测试'};
const COLORS = ['#5575df', '#399775', '#9872d7', '#d87b3b', '#d46c9c', '#4696a6'];
const OTHER_COLOR = '#8795ad';
const wholeNumber = new Intl.NumberFormat('zh-CN');
const yuan = new Intl.NumberFormat('zh-CN', {style: 'currency', currency: 'CNY', minimumFractionDigits: 2, maximumFractionDigits: 8});
const dollars = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', minimumFractionDigits: 4, maximumFractionDigits: 8});
const timestamp = new Intl.DateTimeFormat('zh-CN', {timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
const formatNumber = value => wholeNumber.format(value);
const dateValue = value => value ? +new Date(value) : NaN;
const beijingDay = at => Math.floor((at + BEIJING_OFFSET) / DAY);

function dateLabel(day, full = false) {
  const date = new Date(day * DAY);
  const month = date.getUTCMonth() + 1;
  const number = date.getUTCDate();
  return full ? date.getUTCFullYear() + '/' + month + '/' + number : month + '月' + number + '日';
}

function usageEntries(state, imageUsage, channel) {
  const entries = [];
  if (channel !== 'image') {
    const tasks = new Map(state.tasks.map(task => [task.id, task.name]));
    for (const job of state.jobs) {
      for (const run of job.runs || []) {
        const started = dateValue(run.startedAt);
        entries.push({
          channel: 'text',
          at: Number.isFinite(started) ? started : dateValue(run.createdAt),
          feature: Object.hasOwn(FEATURE_NAMES, job.kind) ? FEATURE_NAMES[job.kind] : tasks.get(job.taskId) || '其他功能',
          model: run.model || run.tariff?.model || run.requestedModel,
          tokens: count(run.usage?.totalTokens),
          amounts: run.usage,
          fee: Number.isFinite(run.billedCny) ? run.billedCny : null,
        });
      }
    }
  }
  if (channel !== 'text') {
    for (const row of imageUsage?.rows || []) {
      entries.push({
        channel: 'image', at: dateValue(row.at), feature: IMAGE_FEATURES[row.kind] || '图片请求',
        model: row.model, provider: row.provider, tokens: count(row.tokens?.total),
        amounts: row.tokens, images: count(row.images), recovered: row.status === 'candidate',
        fee: Number.isFinite(row.usd) ? row.usd : null,
      });
    }
  }
  return entries;
}

function add(map, key, value) {
  map.set(key, (map.get(key) || 0) + value);
}

export function usageSeries(state, route, now = new Date(), imageUsage) {
  const days = route.usageDays === 30 ? 30 : 7;
  const group = route.usageGroup === 'model' ? 'model' : 'function';
  const channel = ['text', 'image'].includes(route.usageChannel) ? route.usageChannel : 'all';
  const today = beijingDay(+now);
  const entries = usageEntries(state, imageUsage, channel);
  let earliest = today;
  for (const entry of entries) {
    entry.day = beijingDay(entry.at);
    if (Number.isFinite(entry.day) && entry.day <= today) earliest = Math.min(earliest, entry.day);
  }

  const maxOffset = Math.floor((today - earliest) / days);
  const requestedOffset = Number.isSafeInteger(route.usageOffset) ? route.usageOffset : 0;
  const offset = Math.min(maxOffset, Math.max(0, requestedOffset));
  const end = today - offset * days;
  const start = end - days + 1;
  const rows = entries.filter(entry => !Number.isFinite(entry.day) ? offset === 0 : entry.day >= start && entry.day <= end)
    .sort((a, b) => (Number.isFinite(b.at) ? b.at : -Infinity) - (Number.isFinite(a.at) ? a.at : -Infinity));
  const timeline = Array.from({length: days}, (_, index) => ({day: start + index, tokens: 0, byGroup: new Map()}));
  const totals = new Map();
  let unknown = 0;
  let total = 0;
  for (const entry of rows) {
    if (entry.tokens === null) {
      if (!entry.recovered) unknown++;
      continue;
    }
    if (!entry.tokens || !Number.isFinite(entry.day)) continue;
    const day = timeline[entry.day - start];
    const name = group === 'model' ? entry.model || '未记录模型' : entry.feature;
    const label = channel === 'all' && CHANNELS[entry.channel] !== name ? CHANNELS[entry.channel] + ' · ' + name : name;
    day.tokens += entry.tokens;
    total += entry.tokens;
    add(day.byGroup, label, entry.tokens);
    add(totals, label, entry.tokens);
  }

  const ranked = [...totals].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'));
  const visible = ranked.slice(0, COLORS.length);
  const overflow = ranked.slice(COLORS.length);
  const groups = visible.map(([label, tokens], index) => ({label, tokens, color: COLORS[index]}));
  if (overflow.length) {
    groups.push({label: '其余项目', tokens: overflow.reduce((sum, [, tokens]) => sum + tokens, 0), color: OTHER_COLOR, other: true});
  }
  const shownNames = new Set(visible.map(([label]) => label));
  for (const day of timeline) {
    day.parts = groups.map(group => ({
      ...group,
      tokens: group.other
        ? [...day.byGroup].reduce((sum, [label, tokens]) => shownNames.has(label) ? sum : sum + tokens, 0)
        : (day.byGroup.get(group.label) || 0)
    })).filter(part => part.tokens > 0);
  }
  return {days, group, channel, offset, maxOffset, start, end, timeline, groups, unknown, total, rows};
}

function compactTokens(value) {
  if (value < 10000) return formatNumber(value);
  return (value / 10000).toLocaleString('zh-CN', {maximumFractionDigits: 1}) + '万';
}

function historyButton(label, patch, options, pressed) {
  const result = button(label, 'usage.history', patch, options);
  return typeof pressed === 'boolean' ? result.replace('<button ', '<button aria-pressed="' + pressed + '" ') : result;
}

function arrow(glyph, fallback, label, patch, disabled) {
  return historyButton(icon(glyph) || fallback, patch, {aria: label, disabled});
}

function usagePlot(series) {
  const max = Math.max(...series.timeline.map(day => day.tokens));
  const quarter = Math.max(1, max / 4);
  const magnitude = 10 ** Math.floor(Math.log10(quarter));
  const step = Math.ceil(quarter / magnitude) * magnitude;
  const bars = series.timeline.map(day => {
    const summary = dateLabel(day.day) + ' · ' + formatNumber(day.tokens) + ' Token';
    const breakdown = day.parts.map(part => part.label + ' ' + formatNumber(part.tokens));
    const label = h([summary, ...breakdown].join('\n'));
    return '<div class="usage-day" role="img" aria-label="' + label + '" title="' + label + '"><div class="usage-day-stack" style="height:' +
      day.tokens / (4 * step) * 100 + '%">' + day.parts.map(part => '<span style="height:' + part.tokens / day.tokens * 100 +
        '%;background:' + part.color + '"></span>').join('') + '</div></div>';
  }).join('');
  const axis = [4, 3, 2, 1, 0].map(index => '<span>' + compactTokens(index * step) + '</span>').join('');
  const dates = [series.start, series.start + Math.floor((series.days - 1) / 2), series.end];
  return '<div class="usage-chart"><div class="usage-axis" aria-hidden="true">' + axis + '</div><div class="usage-plot">' +
    '<div class="usage-bars" style="--usage-days:' + series.days + '">' + bars + '</div></div>' +
    '<div class="usage-dates" aria-hidden="true">' + dates.map(day => '<span>' + dateLabel(day) + '</span>').join('') + '</div></div>';
}

function trend(series) {
  const chart = series.total || series.rows.some(row => row.tokens === 0)
    ? usagePlot(series)
    : '<p class="usage-trend-empty">该时段暂无可绘制的 Token 用量。</p>';
  const legend = series.groups.map(group => '<li><span class="usage-color" style="background:' + group.color +
    '"></span><span class="usage-legend-text">' + h(group.label) + '</span></li>').join('');
  return '<div class="usage-trend"><div class="usage-controls"><strong>每日 Token</strong>' +
    '<div class="usage-segment" role="group" aria-label="趋势统计方式">' +
    [['function', '按功能'], ['model', '按模型']].map(([group, label]) =>
      historyButton(label, {usageGroup: group}, {}, series.group === group)).join('') + '</div></div>' +
    chart + (legend ? '<ul class="usage-legend" aria-label="趋势分类">' + legend + '</ul>' : '') + '</div>';
}

function summaryMetric(label, value, unit, missingLabel) {
  return '<div class="usage-metric"><dt>' + h(label) + '</dt><dd>' +
    (value === null ? missing(missingLabel) : '<strong>' + h(value) + '</strong><span>' + h(unit) + '</span>') +
    '</dd></div>';
}

function summaryGroup(title, metrics, notes) {
  return '<div class="usage-summary"><h3>' + title + '</h3><dl class="usage-metrics">' + metrics.join('') + '</dl>' +
    (notes ? '<p class="usage-summary-note">' + h(notes) + '</p>' : '') + '</div>';
}

function overview(channel, billing) {
  const priced = (billing?.rows?.length || 0) > (billing?.unpriced || 0);
  const pendingText = billing?.unpriced ? formatNumber(billing.unpriced) + ' 次费用待核对' : '';
  const text = channel !== 'image' ? summaryGroup('学习助手 · 本月费用', [
    summaryMetric('估算费用', priced ? yuan.format(billing.amount) : null, 'CNY', billing ? '暂无计价记录' : '费用加载中'),
  ], pendingText) : '';
  const usage = billing?.images;
  const total = usage?.totals?.total;
  const pendingImage = [
    usage?.requests > usage?.priced ? formatNumber(usage.requests - usage.priced) + ' 次费用待核对' : '',
    usage?.unknownImageRequests ? formatNumber(usage.unknownImageRequests) + ' 次张数未知' : '',
    usage?.recovered ? '含 ' + formatNumber(usage.recovered) + ' 张历史候选' : '',
  ].filter(Boolean).join(' · ');
  const image = channel !== 'text' ? summaryGroup('图像 API · 本机累计', [
    summaryMetric('请求', usage ? formatNumber(usage.requests || 0) : null, '次', '用量加载中'),
    summaryMetric('图片', usage ? formatNumber(usage.images || 0) : null, '张', '用量加载中'),
    summaryMetric('总 Token', total?.count ? formatNumber(total.value) : null, 'Token', usage ? '暂无 Token 记录' : '用量加载中'),
    summaryMetric('估算费用', usage?.priced ? dollars.format(usage.usd) : null, 'USD', usage ? '暂无计价记录' : '费用加载中'),
  ], pendingImage) : '';
  return '<section class="usage-overview" aria-label="API 用量汇总" data-usage-scope="' + channel + '">' + text + image + '</section>';
}

function missing(label) {
  return '<span class="usage-missing" aria-label="' + label + '" title="' + label + '">—</span>';
}

function tokenDetails(row) {
  if (!row.amounts) return '';
  const {input, output, thinking, inputTokens, outputTokens, cachedInputTokens} = row.amounts;
  const amounts = row.channel === 'image' ? [['输入', input], ['输出', output], ['推理', thinking]] :
    [['输入', inputTokens], ['输出', outputTokens], ['缓存命中', cachedInputTokens]];
  const details = amounts.filter(([, value]) => count(value) !== null)
    .map(([label, value]) => label + ' ' + formatNumber(value)).join(' · ');
  return details ? ' title="' + h(details) + '"' : '';
}

function receiptRow(row) {
  const at = Number.isFinite(row.at) ? h(timestamp.format(new Date(row.at))) : missing('时间未记录');
  const model = h(row.model || '模型未记录');
  const provider = row.provider ? '<small>' + h(row.provider) + '</small>' : '';
  const tokens = row.tokens === null ? missing('Token 用量未返回') : formatNumber(row.tokens);
  const images = row.channel === 'text' ? missing('张数仅适用于图像 API') :
    row.images === null ? missing('张数未确认') : formatNumber(row.images);
  const fee = row.fee === null ? '<span class="usage-missing">待核对</span>' :
    row.channel === 'text' ? h(yuan.format(row.fee)) + ' <small>CNY</small>' : h(dollars.format(row.fee)) + ' <small>USD</small>';
  return '<tr data-usage-channel="' + row.channel + '"><td>' + at + '</td><td><span class="usage-channel-badge">' +
    CHANNELS[row.channel] + '</span></td><th scope="row">' + h(row.feature) +
    (row.recovered ? '<small>历史候选</small>' : '') + '</th><td class="usage-model">' + model + provider +
    '</td><td class="usage-amount"' + tokenDetails(row) + '>' + tokens + '</td><td class="usage-amount">' + images +
    '</td><td class="usage-fee">' + fee + '</td></tr>';
}

function historyTable(series, route, imageUsage) {
  const pageCount = Math.max(1, Math.ceil(series.rows.length / ROWS_PER_PAGE));
  const requested = Number.isSafeInteger(route.usagePage) ? route.usagePage : 0;
  const page = Math.min(pageCount - 1, Math.max(0, requested));
  const rows = series.rows.slice(page * ROWS_PER_PAGE, (page + 1) * ROWS_PER_PAGE).map(receiptRow).join('');
  const paging = pageCount === 1 ? '' : '<div class="usage-table-pagination"><span tabindex="-1">' + (page + 1) + ' / ' + pageCount +
    '</span><div class="usage-period-actions">' +
    arrow('ArrowLeft', '‹', '上一页请求', {usagePage: Math.max(0, page - 1)}, page === 0) +
    arrow('ArrowRight', '›', '下一页请求', {usagePage: page + 1}, page + 1 >= pageCount) + '</div></div>';
  const visibleImageRows = imageUsage?.rows?.length || 0;
  const limited = series.channel !== 'text' && imageUsage?.rowCount > visibleImageRows;
  const notes = [
    series.unknown ? formatNumber(series.unknown) + ' 次请求未返回 Token' : '',
    limited ? '图像历史显示最近 ' + formatNumber(visibleImageRows) + ' 条记录' : '',
  ].filter(Boolean).join(' · ');
  return '<div class="usage-table-wrap" tabindex="0" role="region" aria-label="API 用量记录"><table class="usage-table">' +
    '<thead><tr><th scope="col">时间</th><th scope="col">通道</th><th scope="col">功能</th><th scope="col">模型</th>' +
    '<th scope="col">总 Token</th><th scope="col">图片</th><th scope="col">估算费用</th></tr></thead><tbody>' +
    (rows || '<tr><td class="usage-empty" colspan="7">该时段暂无请求记录。</td></tr>') +
    '</tbody></table></div>' + paging + (notes ? '<p class="usage-unknown">' + h(notes) + '</p>' : '');
}

export function usageDashboard(state, route, billing) {
  const series = usageSeries(state, route, new Date(), billing?.images);
  const period = dateLabel(series.start, true) + ' – ' + dateLabel(series.end, true);
  const budget = button(icon('BanknotesFan'), 'budget.open', '', {cls: 'usage-budget', aria: '设置学习助手月度预算'});
  const snapshot = series.channel !== 'text' ? '<p class="usage-statement">Gemini 历史账单 · 2026/11/1–11（全部模型） · ' +
    '<span title="11 月 11 日（PDT）账单明细为 $0.1366 USD">$0.14 USD</span></p>' : '';
  return '<div class="usage-dashboard"><div class="usage-toolbar"><div class="usage-segment" role="group" aria-label="API 通道">' +
    Object.entries(CHANNELS).map(([channel, label]) => historyButton(label, {usageChannel: channel, usageOffset: 0}, {},
      series.channel === channel)).join('') + '</div>' + budget + '</div>' + overview(series.channel, billing) +
    '<section aria-labelledby="usage-history-title"><div class="usage-history-heading"><div><h2 id="usage-history-title">用量历史</h2>' +
    '<p>北京时间 · 金额为估算</p></div><div class="usage-segment" role="group" aria-label="统计天数">' +
    [7, 30].map(days => historyButton(days + ' 天', {usageDays: days, usageOffset: 0}, {}, series.days === days)).join('') + '</div></div>' +
    '<div class="usage-history-panel"><div class="usage-period"><strong tabindex="-1">' + period + '</strong>' +
    '<div class="usage-period-actions">' +
    arrow('ArrowLeft', '‹', '上一时段', {usageOffset: series.offset + 1}, series.offset >= series.maxOffset) +
    arrow('ArrowRight', '›', '下一时段', {usageOffset: Math.max(0, series.offset - 1)}, series.offset === 0) +
    '</div></div>' + trend(series) + '<div class="usage-details"><h3>请求明细</h3>' +
    historyTable(series, route, billing?.images) + '</div></div>' + snapshot + '</section></div>';
}

