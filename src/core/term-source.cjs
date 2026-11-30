'use strict';

const { hash } = require('./domain.cjs');

const HAN = /\p{Script=Han}/u;
const ABBREVIATION = /^[A-Za-z][A-Za-z0-9]*(?:[-–][A-Za-z0-9]+)*$/u;
const clean = value => String(value ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim();
const key = value => clean(value).normalize('NFKC').toLowerCase().replace(/[–—]/gu, '-').replace(/\s+/gu, '');
const header = value => key(value).replace(/[\p{P}\p{S}]/gu, '');
const TERM_HEADERS = new Set(['术语', '缩写', '缩略语', '名词', '缩写术语', '术语缩写', '英文术语']);
// These standard Chinese names supplement unambiguous English expansions in the source.
// Keeping the lookup on the expansion avoids reusing a name for a factory-specific sense.
const TRANSLATIONS = new Map([
  ['Metal-Oxide-Semiconductor FET', '金属氧化物半导体场效应晶体管'],
  ['High Aspect Ratio Process', '高深宽比工艺'],
  ['Direct Liquid Injection', '直接液体注入'],
  ['Sulfuric Peroxide Mixture', '硫酸与过氧化氢混合液'],
  ['Standard Clean 1 / 2', '标准清洗 1 / 2'],
  ['Standard Clean 1', '标准清洗 1'],
  ['Standard Clean 2', '标准清洗 2'],
  ['Tetramethylammonium Hydroxide', '四甲基氢氧化铵'],
  ['Etching', '刻蚀'],
  ['Secondary Ion Mass Spectrometry', '二次离子质谱']
].map(([english, chinese]) => [key(english), chinese]));

function tableLayout(cells, title) {
  const names = cells.map(cell => header(cell));
  const [first, second, third, fourth, fifth] = names;
  if (first === '英文缩写' && second === '英文全称' && third === '术语' && fourth === '含义' && fifth === '出处') return 'split-dictionary';
  if (first === '英文术语' && second === '中文名称' && third === '符号' && /^含义/u.test(fourth)) return 'bilingual';
  if (TERM_HEADERS.has(first) && /^(?:英文|全称)/u.test(second) && /^(?:含义|中文释义|定义|解释)/u.test(third)) return fourth === '出处' ? 'dictionary' : 'appendix';
  if (TERM_HEADERS.has(first) && second === '全称或含义' && third === '阅读位置') return 'combined';
  if (first === '缩写' && second === '全称' && third === '时机' && fourth === '量的对象') return 'inspection';
  if (first === '指标' && second === '全称含义' && third === '为什么要管') return 'metric';
  if (first === '层' && second === '全称' && third === '位置' && fourth === '职责') return 'lithography';
  if (first === '名称' && second === '描述对象' && third === '本例怎样使用' && /通用缩写.*厂内定义/u.test(title)) return 'context';
  if (/^附录.*术语/u.test(title) && TERM_HEADERS.has(first) && /^(?:含义|定义|释义)/u.test(second)) return 'definition';
  return '';
}

function englishParts(value) {
  const text = clean(value);
  const at = text.search(HAN);
  if (at === 0) return {english: '', chinese: text};
  if (at < 0) return {english: text, chinese: ''};
  return {
    english: text.slice(0, at).replace(/[（(，,:：;；\s-]+$/u, ''),
    chinese: text.slice(at).replace(/[）)]$/u, '')
  };
}

function fullName(value) {
  const {english} = englishParts(value);
  if (!/[a-z]{2}/iu.test(english) || /^[A-Z0-9]+(?:[- /]+[A-Z0-9]+)*$/u.test(english)) return '';
  return english;
}

function abbreviationAndName(value) {
  const match = /^([A-Z][A-Z0-9-]{1,14})\s*[（(]([A-Za-z][A-Za-z -]{3,79})[）)]$/u.exec(clean(value));
  if (!match || !fullName(match[2])) return null;
  return { abbreviation: match[1], english: clean(match[2]) };
}

function chineseLabel(value, limit = 24) {
  const label = clean(value).replace(/[（(].*$/u, '').split(/[，,：:。；;、]/u)[0];
  return label.length >= 2 && label.length <= limit && HAN.test(label) && !/^(?:按|在|用|为|指|可|由|把|先|随|和|像|覆盖|用于|通过|采用|本例|本厂|主要|取决于|待确认|厂内模块称呼)/u.test(label) ? label : '';
}

function chineseNameFromDefinition(value) {
  // A glossary definition may start with its Chinese name, followed by a note.
  // Whole descriptions and process instructions belong in the meaning instead.
  const text = clean(value).replace(/^本资料指/u, '');
  const label = text.split(/\s+(?=名称|[A-Za-z][A-Za-z0-9]*\s*=)|[（(，,：:。；;、]/u)[0];
  if (!label || /(?:含义|[=≈]|之间|指定参照膜|常用硅源|去颗粒|后方|掺杂与组分|使用的技术|[前后]$)/u.test(label)) return '';
  if (/^(?:先进[\p{Script=Han}]+控制|覆盖层(?:或盖层)?|刻蚀后检查|清洗后检查)$/u.test(label)) return label;
  return chineseLabel(label, 18);
}

function displayTerm(name, expansion) {
  const value = clean(name);
  if (value.includes('/')) return value;
  const qualified = /^(\S+)\s*(?:[（(](?:厂内定义|通用定义)[)）]|厂内定义|通用设备缩写)$/u.exec(value);
  if (qualified && ABBREVIATION.test(qualified[1])) return qualified[1];
  const prefixed = /^(\S+)\s+([\p{Script=Han}]+.*)$/u.exec(value);
  if (prefixed && ABBREVIATION.test(prefixed[1]) && !expansion.startsWith(prefixed[1]+' ')) return prefixed[1];
  if (HAN.test(value) && /^[A-Z][A-Z0-9-]{1,14}$/u.test(expansion)) return expansion;
  return value;
}

function makeSource(material, chapter, paragraphs, label) {
  const paragraphIndexes = [...new Set(paragraphs.map(p => p.index).filter(Number.isSafeInteger))].sort((a,b) => a-b);
  if (!paragraphIndexes.length) return null;
  return {
    label: label || chapter.title || material.name,
    materialId: material.id,
    chapterId: chapter.id,
    paragraphIndex: paragraphIndexes[0],
    paragraphIndexes,
    version: material.version,
    materialVersion: material.version,
    sourceHash: material.hash
  };
}

function record(material, chapter, entries, rank, input) {
  const {name, expansion = '', explanation, label, zhName = '', alias = '', displayName = '', declaredContext = ''} = input;
  if (!name || !explanation) return null;
  const source = makeSource(material, chapter, entries, label);
  if (!source) return null;
  const combinedName = HAN.test(name) ? abbreviationAndName(expansion) : null;
  const term = combinedName?.abbreviation || displayTerm(name, expansion);
  const inline = englishParts(expansion);
  const contextual = declaredContext || /(?:厂内定义|厂内模块|通用设备缩写|通用定义)/u.exec(name)?.[0] || '';
  const context = contextual.replace('通用设备缩写','通用设备定义') || (term === 'VF' && /Vertical Furnace/u.test(expansion) ? '通用设备定义' : '');
  const explicitZh = contextual ? '' : chineseLabel(HAN.test(name) && !name.includes('/') ? englishParts(name).chinese || name : '');
  const namedControl = term === 'PID' && /比例-积分-微分控制/u.test(explanation);
  const chinese = namedControl ? '比例-积分-微分控制' : zhName || explicitZh || chineseLabel(inline.chinese) || chineseLabel(explanation);
  const publicExpansion = term === 'CMD' && /公开资料也称 Cut Metal Drain/u.test(explanation);
  const sourceCaution = (explanation+'。'+expansion).split(/(?<=[。；])/u).map(clean).find(line => /(?:尚待|仍待|尚未|待)确认/u.test(line)) || '';
  const caution = publicExpansion ? ['Cut Metal Drain 为公开资料叫法。',sourceCaution].filter(Boolean).join('') : sourceCaution;
  const meaning = publicExpansion ? /预先定义后续 MD 沟槽的断开位置。/u.exec(explanation)?.[0] || explanation : explanation;
  // The source sometimes uses the whole “英文术语” cell for the abbreviation
  // and puts the spelled-out English name before the comma in the definition.
  const inlineExpansion = /^[A-Z][A-Z0-9-]{1,14}$/u.test(expansion) ? /^([A-Z][A-Za-z -]{3,64})[，,：:]/u.exec(explanation)?.[1] : '';
  const expanded = publicExpansion ? 'Cut Metal Drain' : combinedName?.english || fullName(expansion) || fullName(inlineExpansion);
  const aliases = [...new Set([name, alias, publicExpansion ? expansion : '', !expanded && !HAN.test(expansion) ? expansion : ''].filter(value => value && key(value) !== key(term)))];
  const preferredChinese = publicExpansion ? '源漏金属接触切断图形' : term === 'MD' ? /源漏(?:金属|直接)接触层/u.exec(explanation)?.[0] : '';
  const explicitChinese = namedControl ? '比例-积分-微分控制' : zhName || explicitZh || chineseLabel(inline.chinese);
  const zhFullName = preferredChinese || explicitChinese || displayName || TRANSLATIONS.get(key(expanded))
    || (HAN.test(term) && !/[A-Za-z]/u.test(term) ? term : '') || chineseNameFromDefinition(explanation);
  return {
    term, fullName: expanded, zhName: preferredChinese || chinese, zhFullName, meaning,
    category: clean(chapter.title).replace(/^(?:[一二三四五六七八九十]+[、.．]|附录\s*[A-Z]?\s*)\s*/u, ''),
    documentTitle: material.name, topic: material.topic, source, aliases, rank,
    ...(caution ? {caution} : {}), ...(context ? {context} : {}),
    ...(term === 'MD' && expanded === 'Metal over Diffusion / Metal Drain' ? {fullNameAlternatives:['Metal over Diffusion','Metal Drain']} : {})
  };
}

function tableRecords(material, chapter, skipped) {
  const tables = new Map();
  for (const paragraph of chapter.paragraphs || []) {
    const table = paragraph.table;
    if (!table || table.covered || !Number.isSafeInteger(table.row) || !Number.isSafeInteger(table.col)) continue;
    if (!tables.has(table.table)) tables.set(table.table, new Map());
    const rows = tables.get(table.table);
    if (!rows.has(table.row)) rows.set(table.row, []);
    const cells = rows.get(table.row);
    (cells[table.col] ||= []).push(paragraph);
  }
  const terms = [];
  for (const rows of tables.values()) {
    const value = (cell, join = ' ') => clean((cell || []).map(p => p.displayText || p.text).join(join).replace(/\n+/gu, join));
    const headings = (rows.get(0) || []).map(cell => value(cell));
    const layout = tableLayout(headings, chapter.title);
    if (!layout) continue;
    for (const [rowNo, row] of rows) {
      if (rowNo === 0) continue;
      const [a = '', b = '', c = '', d = '', e = ''] = row.map((cell,column) => value(cell,
        (layout === 'dictionary' || layout === 'split-dictionary') && column === 1 ? ' / ' :
        (layout === 'dictionary' && column === 3 || layout === 'split-dictionary' && column === 4) ? ' · ' : ' '));
      const fields = {name: a, expansion: b, explanation: c};
      if (layout === 'dictionary') fields.label = d;
      if (layout === 'split-dictionary') {
        // A blank abbreviation is normal. The Chinese term supplies its display name,
        // and can also be the definition for a bilingual terminology row.
        const abbreviation = /^[-–—]+$/u.test(a) ? '' : a;
        const details = headings.flatMap((name, column) => column >= 5 && /^(?:为什么要管|本例怎样使用)$/u.test(header(name)) ? [value(row[column])] : []).filter(Boolean);
        const definition = d || c;
        Object.assign(fields, {
          name: abbreviation || c, expansion: b, zhName: c, label: e,
          alias: value(row[headings.findIndex(name => header(name) === '符号')]),
          explanation: details.length ? [definition.replace(/。$/u, ''), ...details].filter(Boolean).join('。') : definition,
          // VF is documented as both an equipment name and a factory module. The
          // split-table equivalent of the old qualified label is kept distinct.
          declaredContext: /厂内定义/u.test(c) || abbreviation === 'VF' && /厂内模块/u.test(c) ? '厂内定义' :
            /厂内[^）)]*模块/u.test(c) ? '厂内模块' : ''
        });
      }
      if (layout === 'bilingual') Object.assign(fields, {name: b, expansion: a, zhName: b, alias: c, explanation: d});
      if (layout === 'combined') Object.assign(fields, {explanation: englishParts(b).chinese || b, label: c});
      if (layout === 'inspection' || layout === 'lithography') fields.explanation = [c, d].filter(Boolean).join('。');
      if (layout === 'metric') Object.assign(fields, {zhName: chineseLabel(englishParts(b).chinese), explanation: [b,c].filter(Boolean).join('。')});
      if (layout === 'definition') Object.assign(fields, {expansion: '', explanation: b});
      if (layout === 'context') {
        const {english,chinese} = englishParts(b);
        Object.assign(fields, {expansion:english, explanation:[chinese||b,c].filter(Boolean).join('。'), zhName:chineseLabel(chinese)});
      }
      if (!fields.expansion || fields.expansion === '—') fields.expansion = '';
      const rank = layout === 'dictionary' || layout === 'split-dictionary' && /术语词典(?:\.docx)?$/iu.test(material.name) ? 0 :
        ['appendix','bilingual','split-dictionary'].includes(layout) ? 1 : 2;
      const candidate = record(material, chapter, row.flat(), rank, fields);
      if (candidate) terms.push(candidate);
      else skipped.push({materialId:material.id, documentTitle:material.name, chapterId:chapter.id, row:rowNo, reason:'词条名或释义未在原表行明确给出'});
    }
  }
  return terms;
}

function proseRecords(material, chapter) {
  const terms = [];
  for (const paragraph of chapter.paragraphs || []) {
    const text = clean(paragraph.text);
    if (paragraph.table || !text || text === chapter.title) continue;
    const dns = /^DNS(?:[（(]([^）)]+)[）)])?\s*(像通讯录，告诉应用[^。]+。)/u.exec(text);
    if (dns) {
      const rtc = /。WebRTC(?:[（(]([^）)]+)[）)])?\s*是([^，。]+)[，。]/u.exec(text);
      for (const [name,match,displayName] of [['DNS',dns,'域名系统'],['WebRTC',rtc,'Web 实时通信']]) {
        if (!match) continue;
        const [,expansion,explanation] = match;
        const entry = record(material, chapter, [paragraph], 3, {name,expansion,explanation,displayName});
        if (entry) terms.push(entry);
      }
    }
    if (/^术语速查$/u.test(chapter.title)) {
      for (const sentence of text.split('。')) {
        const quick = /^([A-Za-z][\w -]{1,34})[:：]\s*([^。；]{2,80})$/u.exec(sentence);
        if (quick && HAN.test(quick[2])) {
          const term = record(material, chapter, [paragraph], 3, {name:quick[1], zhName:chineseLabel(quick[2]), explanation:quick[2]});
          if (term) terms.push(term);
        }
      }
    }
    const definition = /^(?:[•·]\s*)?([^。；：:（）()]{2,30})\s*[（(]([^）)；]{2,85})[）)]\s*(?:[：:]|指的是|指|是|表示|。)\s*([^。]{3,150}(?:。|$))/u.exec(text);
    const expandedAbbreviation = /^([A-Z][A-Z0-9-]{1,16})\s*(?:全称(?:是|为)|是)\s*([A-Z][A-Za-z -]{2,80})[，,]\s*(?:即|指|表示)\s*([^。]{2,150}(?:。|$))/u.exec(text);
    const namedStep = /^([\p{Script=Han}]{2,24})[（(]([A-Za-z][A-Za-z -]{4,70})[）)]([^。]{4,150}?(?:记作|简称为)\s*([A-Za-z][\w-]{1,20})(?:。|$))/u.exec(text);
    const match = namedStep || definition || expandedAbbreviation;
    if (!match) continue;
    const [, name, expansion, explanation, abbreviation] = match;
    // Process labels such as WET_Clean describe steps and are not English expansions in prose.
    if (!abbreviation && /^[A-Za-z0-9]+(?:_[A-Za-z0-9]+)+$/u.test(expansion.trim())) continue;
    if (!HAN.test(explanation) || !fullName(expansion) || (!HAN.test(name) && !/^[A-Z][A-Z0-9-]{1,16}$/u.test(name.trim()))) continue;
    const implantationStep = /^CMD 第[一二]次离子注入$/u.test(name)
      ? /^(First|Second) Cut-MD Ion Implantation[，,]\s*(CMD-IMP[12])$/u.exec(expansion) : null;
    const candidate = implantationStep
      ? record(material, chapter, [paragraph], 3, {
          name:implantationStep[2], expansion:implantationStep[1] + ' Cut-MD Ion Implantation', explanation, zhName:name.slice(4)
        })
      : record(material, chapter, [paragraph], 3, {name:abbreviation || clean(name), expansion, explanation, zhName:abbreviation ? name : ''});
    if (candidate) terms.push(candidate);
  }
  return terms;
}

const legacyDemoExpansions = new Map([
  ['MOSFET', 'Metal-Oxide-Semiconductor Field-Effect Transistor'],
  ['ALD', 'Atomic Layer Deposition']
]);

function legacyDemoRecord(material, chapter) {
  if (material.name !== '00-半导体术语词典.docx' || material.topic !== 'mos') return null;
  const name = clean(chapter.title);
  const expansion = legacyDemoExpansions.get(name);
  if (!expansion) return null;

  const paragraphs = (chapter.paragraphs || []).filter(paragraph => {
    const text = clean(paragraph.text);
    return !paragraph.table && text && text !== name;
  });
  const first = clean(paragraphs[0]?.text);
  let explanation;
  if (name === 'MOSFET' && paragraphs.length === 2 && first === expansion + '。') {
    explanation = clean(paragraphs[1].text);
  } else if (name !== 'MOSFET' && paragraphs.length === 1 && first.startsWith(expansion + '，')) {
    explanation = first.slice(expansion.length + 1).trim();
  }
  if (!explanation || !HAN.test(explanation)) return null;
  const zhName = chineseLabel(explanation).replace(/^金属-氧化物-半导体场效应晶体管$/u, '金属氧化物半导体场效应晶体管');
  return record(material, chapter, paragraphs, 3, {name, expansion, explanation, zhName});
}

function compatibleSense(first, second) {
  if (first.context && second.context && first.context !== second.context) return false;
  if (first.context && first.context === second.context && !first.fullName && !second.fullName) return true;
  if (key(first.meaning) === key(second.meaning)) return true;
  if (first.fullName && second.fullName) {
    const expandedKey = value => key(value.replace(/[（(][\p{L}0-9Φχ /]+[)）]$/u,'').replace(/[，,]\s*[A-Z]{2,8}$/u,'')).replace(/-/gu,'').replace(/^cduniformity$/u,'criticaldimensionuniformity');
    const a = expandedKey(first.fullName), b = expandedKey(second.fullName);
    return a === b || (!!first.zhName && key(first.zhName) === key(second.zhName) && a.replace(/processing$/u,'') === b.replace(/processing$/u,''));
  }
  const chineseKey = value => key(value).replace(/cvd/gu,'化学气相沉积').replace(/ald/gu,'原子层沉积');
  if (first.term?.includes('/') && !first.context && !second.context && (!first.zhName || !second.zhName)) return true;
  return !!first.zhName && !!second.zhName && chineseKey(first.zhName) === chineseKey(second.zhName);
}

function merge(entries) {
  const byTerm = new Map();
  for (const entry of entries.sort((a,b) => a.rank-b.rank)) {
    const { rank, ...member } = entry;
    const plain = key(entry.term);
    const existing = byTerm.get(plain);
    if (!existing) {
      byTerm.set(plain, {...member, id:'term-'+hash({term:plain}).slice(0,24)});
      continue;
    }
    const equal = [existing,...(existing.senses || [])].find(sense => compatibleSense(sense, member));
    if (equal) {
      existing.aliases = [...new Set([...existing.aliases,...member.aliases])];
      if (!equal.fullName && member.fullName) {
        equal.fullName = member.fullName;
        equal.fullNameSource = member.source;
      }
      if (!equal.zhName && member.zhName) {
        equal.zhName = member.zhName;
        equal.zhNameSource = member.source;
      }
      if (!equal.zhFullName && member.zhFullName) {
        equal.zhFullName = member.zhFullName;
        equal.zhFullNameSource = member.source;
      }
      if (equal.source.materialId !== member.source.materialId && !(equal.sources || []).some(source => source.materialId === member.source.materialId && source.chapterId === member.source.chapterId)) {
        (equal.sources ||= []).push(member.source);
      }
      continue;
    }
    const {fullName, zhName, zhFullName, meaning, source, caution, category, documentTitle, topic, context} = member;
    (existing.senses ||= []).push({fullName,zhName,zhFullName,meaning,source,category,documentTitle,topic,...(caution ? {caution} : {}),...(context ? {context} : {})});
  }
  return [...byTerm.values()];
}

function collectChineseNames(material, chapter, names) {
  for (const paragraph of chapter.paragraphs || []) {
    if (paragraph.table || paragraph.role === 'document-instruction') continue;
    const text = clean(paragraph.text);
    const pairs = [];
    // Keep exact bilingual names written together in the source, such as
    //「Flowable CVD（可流动 CVD）」or「SiHCl3（TCS，三氯硅烷，…）」.
    if (text === clean(chapter.title)) {
      const heading = /^(?:\d+(?:\.\d+)*\s+)?([A-Za-z][A-Za-z0-9 -]{2,64})[（(]([\p{Script=Han}][\p{Script=Han}A-Za-z0-9 -]{1,24})[）)]/u.exec(text);
      if (heading) pairs.push([heading[1], heading[2]]);
    }
    for (const match of text.matchAll(/[（(]([A-Z][A-Z0-9-]{1,14})[，,]\s*(\p{Script=Han}{2,16})(?=[），,)])/gu)) {
      if (chineseNameFromDefinition(match[2])) pairs.push([match[1], match[2]]);
    }
    for (const [english, chinese] of pairs) {
      const alias = key(english);
      const source = makeSource(material, chapter, [paragraph]);
      if (!source) continue;
      if (!names.has(alias)) names.set(alias, []);
      names.get(alias).push({chinese, source});
    }
  }
}

function extract(materials, readSections, {includeLegacyDemo = false} = {}) {
  const entries = [], skipped = [], names = new Map(), documents = new Map();
  for (const material of materials) {
    const sections = readSections(material) || [];
    documents.set(material.name, {material, chapters:sections});
    const before = entries.length;
    for (const chapter of sections) {
      entries.push(...tableRecords(material, chapter, skipped), ...proseRecords(material, chapter));
      if (includeLegacyDemo) {
        const legacy = legacyDemoRecord(material, chapter);
        if (legacy) entries.push(legacy);
      }
      collectChineseNames(material, chapter, names);
    }
    if (before === entries.length) skipped.push({materialId:material.id,documentTitle:material.name,reason:sections.length?'未识别到可直接核对的词条行':'没有当前版本的资料索引'});
  }
  const terms = require('./term-sense-evidence.cjs').apply(merge(entries), documents);
  for (const term of terms) {
    for (const sense of [term,...(term.senses || [])]) {
      if (sense.zhFullName && sense.zhFullName !== chineseNameFromDefinition(sense.meaning)) continue;
      const candidates = names.get(key(sense.fullName)) || (!term.senses?.length && names.get(key(term.term))) || [];
      if (candidates.length && new Set(candidates.map(name=>key(name.chinese))).size === 1) {
        sense.zhFullName = candidates[0].chinese;
        sense.zhFullNameSource = candidates[0].source;
      }
    }
  }
  return {terms, skipped};
}

module.exports = {extract};
