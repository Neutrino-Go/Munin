import { documentBlocks } from './document-blocks.js';
import { scienceHtml, scientificRuns } from './science-text.js';
import { empty, h, icon, note, spinner } from './ui.js';

const actionIcons = {
  manual: 'Pencil',
  finish: 'Check',
  undo: 'RotateCcw',
  redo: 'RotateCcw',
  previous: 'ChevronRight',
  next: 'ChevronRight',
};

function wordButton(label, action, { primary = false, quiet = false, disabled = false, pressed } = {}) {
  const classes = ['action-button', 'word-action', primary ? 'primary' : '', quiet ? 'quiet' : ''];
  const glyph = actionIcons[action] ? icon(actionIcons[action], 'word-action-icon') : '';
  return '<button type="button" class="' + classes.filter(Boolean).join(' ') + '" data-word-action="' +
    action + '"' + (disabled ? ' disabled' : '') +
    (pressed === undefined ? '' : ' aria-pressed="' + pressed + '"') + '>' +
    (action === 'next' ? h(label) + glyph : glyph + h(label)) + '</button>';
}

const normalizeTitle = value => String(value ?? '').replace(/\s+/g, ' ').trim();

function renderSourceSection(section, chapter, sourceById, matched, query) {
  const paragraphs = section.paragraphs || [];
  const first = paragraphs.find(paragraph => (paragraph.displayText || paragraph.text || '').trim());
  const chapterTitle = normalizeTitle(section.title || chapter?.title);
  const titleIndex = first && !first.table && first.role !== 'document-instruction' &&
    (normalizeTitle(first.text) === chapterTitle || normalizeTitle(first.displayText) === chapterTitle)
    ? first.index
    : null;
  const level = Number(chapter?.headingLevel || section.headingLevel);
  const headingTag = level > 1 ? 'h3' : 'h2';
  function markSource(whole, tag, paragraphIndex, classes, body) {
    const ordinal = sourceById.get(section.id + ':' + paragraphIndex);
    if (ordinal === undefined) return whole;
    const title = Number(paragraphIndex) === titleIndex && tag === 'p';
    const element = title ? headingTag : tag;
    const sourceAttrs = ' data-word-source="' + ordinal + '" data-word-chapter="' +
      h(section.id) + '" data-word-paragraph="' + paragraphIndex + '"';
    return '<' + element + ' id="paragraph-' + paragraphIndex + '" class="' +
      [classes, title ? 'word-source-title' : 'word-source-paragraph'].filter(Boolean).join(' ') + '"' +
      sourceAttrs + '>' + (element === 'pre' ? '\n' : '') + body + '</' + element + '>';
  }

  const paragraphByIndex = new Map(paragraphs.map(paragraph => [paragraph.index, paragraph]));
  const restoredCaptions = new Set();
  let html = documentBlocks(section, matched, query)
    .replace(/<(p|pre) id="paragraph-(\d+)" class="([^"]*)">([\s\S]*?)<\/\1>/g, markSource)
    .replace(/<span id="paragraph-(\d+)"><\/span>/g, (whole, index) => {
      const paragraph = paragraphByIndex.get(Number(index));
      if (!paragraph || !sourceById.has(section.id + ':' + index)) return whole;
      restoredCaptions.add(paragraph.text.trim());
      const body = paragraph.runs?.length ? scientificRuns(paragraph.runs, query) :
        scienceHtml(paragraph.displayText || paragraph.text, query);
      return markSource(whole, 'p', index, 'word-caption-source', body);
    });
  if (restoredCaptions.size) {
    const duplicateCaptions = new Set(paragraphs.flatMap(paragraph => paragraph.figures || [])
      .filter(figure => restoredCaptions.has(figure.caption?.trim()))
      .map(figure => scienceHtml(figure.caption)));
    html = html.replace(/<figcaption>([\s\S]*?)<\/figcaption>/g, (whole, caption) =>
      duplicateCaptions.has(caption) ? '' : whole);
  }
  return '<section class="word-source-section" data-word-section="' + h(section.id) +
    '" aria-label="' + h(section.title || chapter?.title || '原文章节') + '">' + html + '</section>';
}

export function renderWordOrganizer({
  material, sections = [], blocks = [], mode = 'full', chapterIndex = 0, manual = false,
  complete = false, loading = false, error = '', canUndo = false, canRedo = false,
  saving = false, stale = false, matched, query = '',
}) {
  const chapters = material.chapters || [];
  const activeChapter = chapters[chapterIndex];
  const inChapter = mode === 'chapter' && Boolean(activeChapter);
  const sourceById = new Map(blocks.map((block, ordinal) => [block.id, ordinal]));
  const chapterById = new Map(chapters.map(chapter => [chapter.id, chapter]));
  const visibleSections = inChapter ? sections.filter(section => section.id === activeChapter.id) : sections;
  const ready = !error && !loading;
  const text = error ? note(error, 'warn') : loading ? spinner('正在读取 Word 原文…') :
    visibleSections.length ? visibleSections.map(section => renderSourceSection(
      section, chapterById.get(section.id), sourceById, matched, query,
    )).join('') : empty('此资料暂无可读正文，请打开原文件查看。');

  return `
    <section class="word-organizer" data-word-organizer data-word-manual="${manual}" aria-label="Word 原文整理">
      <div class="word-toolbar">
        <div class="word-toolbar-status">
          ${icon('Layers', 'word-toolbar-icon')}
          <div>
            <strong>${manual ? '手动整理原文' : complete ? '整理已完成' : '阅读原文'}</strong>
            <p>${manual ? '拖动选中文字后归类。Shift 扩展选区，Ctrl 追加不连续选区。' :
              complete ? '可按章节阅读，也可回到全文继续整理。' : '先浏览全文，再选取原文片段逐层归类。'}</p>
          </div>
        </div>
        <div class="word-toolbar-actions">
          ${manual ? wordButton('撤销', 'undo', { disabled: !ready || !canUndo || saving }) +
            wordButton('重做', 'redo', { disabled: !ready || !canRedo || saving }) +
            wordButton('完成整理', 'finish', { primary: true, disabled: !ready || saving || stale }) : ''}
          <div class="word-view-switch" role="group" aria-label="阅读方式">
            ${wordButton('全文', 'full', { quiet: true, pressed: !inChapter, disabled: loading })}
            ${wordButton('章节', 'chapter', { quiet: true, pressed: inChapter, disabled: !ready || !complete || manual || !activeChapter })}
          </div>
        </div>
      </div>
      <div class="word-workbench">
        <aside class="word-outline" data-word-outline aria-label="归类目录"></aside>
        <section class="word-reader" aria-label="索引正文">
          <div class="word-reader-head">
            <strong>${icon('BookOpen')}${h(inChapter ? activeChapter.title : '原文全文')}</strong>
            ${manual ? wordButton('归类所选', 'classify-selection', { quiet: true, disabled: !ready || saving || stale }) : ''}
          </div>
          <div class="word-reader-scroll" data-word-reader tabindex="0" aria-label="正文阅读区">
            <article class="word-paper material-detail-document" data-word-paper>
              ${text}
              <div class="word-overlays" data-word-overlays aria-hidden="true"></div>
              <div class="word-marks" data-word-marks></div>
            </article>
          </div>
          ${inChapter ? `<div class="word-reader-footer">
            ${wordButton('上一章', 'previous', { disabled: chapterIndex <= 0 })}
            <output aria-label="当前章节">${chapterIndex + 1} / ${chapters.length}</output>
            ${wordButton('下一章', 'next', { disabled: chapterIndex >= chapters.length - 1 })}
          </div>` : ''}
        </section>
      </div>
      <div data-word-selection></div>
      <div data-word-manage></div>
    </section>`;
}

const sourceCache = new WeakMap();

function sourcePieces(source, canonical) {
  const cached = sourceCache.get(source);
  if (cached?.canonical === canonical) return cached.pieces;

  const pieces = [];
  let cursor = 0;
  let matched = true;

  function push(node, text, atom) {
    const start = cursor;
    const offsets = [start];
    for (let position = 0; position < text.length; position++) {
      const char = text[position];
      if (canonical[cursor] === char) {
        cursor++;
      } else if (char === '\n' && canonical[cursor] === '\r') {
        cursor += canonical[cursor + 1] === '\n' ? 2 : 1;
      } else if (char !== '\n' && char !== '\t') {
        matched = false;
        return;
      }
      offsets.push(cursor);
    }
    pieces.push({ node, atom, start, end: cursor, offsets });
  }

  function visit(node) {
    if (!matched) return;
    if (node.nodeType === 3) {
      if (node.data.length) push(node, node.data, false);
      return;
    }
    if (node.nodeType !== 1) return;
    if (node.matches('.science-text[data-original]')) {
      const original = node.getAttribute('data-original');
      if (node.textContent !== original) {
        push(node, original, true);
        return;
      }
    }
    for (const child of node.childNodes) visit(child);
  }

  visit(source);
  const result = matched && cursor === canonical.length ? pieces : null;
  sourceCache.set(source, { canonical, pieces: result });
  return result;
}

const textOfBlock = block => typeof block === 'string' ? block : block?.text;

function atomOffset(piece, boundary, edge) {
  if (edge === 'start') return piece.start;
  if (edge === 'end') return piece.end;
  const within = boundary.cloneRange();
  within.setStart(piece.node, 0);
  return within.toString().length * 2 < piece.node.textContent.length ? piece.start : piece.end;
}

export function wordSourceOffset(source, node, offset, block, edge = 'nearest') {
  const canonical = textOfBlock(block);
  if (typeof canonical !== 'string' || !source?.contains(node)) return null;
  const pieces = sourcePieces(source, canonical);
  if (!pieces) return null;
  const boundary = source.ownerDocument.createRange();
  boundary.setStart(source, 0);
  boundary.setEnd(node, offset);
  let preceding = 0;
  for (const piece of pieces) {
    if (piece.node === node && !piece.atom) return piece.offsets[offset] ?? null;
    if (piece.atom && piece.node.contains(node)) return atomOffset(piece, boundary, edge);
    const length = piece.atom ? piece.node.childNodes.length : piece.node.data.length;
    if (boundary.comparePoint(piece.node, length) > 0) break;
    preceding = piece.end;
  }
  return preceding;
}

function pointFor(piece, offset, end) {
  if (piece.atom) return null;
  const position = end ? piece.offsets.findIndex(value => value >= offset) :
    piece.offsets.findLastIndex(value => value <= offset);
  return position < 0 ? null : position;
}

export function wordSourceRange(source, start, end, block) {
  const canonical = textOfBlock(block);
  if (typeof canonical !== 'string' || start < 0 || end <= start || end > canonical.length) return null;
  const pieces = sourcePieces(source, canonical);
  if (!pieces) return null;
  const first = pieces.find(piece => piece.end > start);
  const last = pieces.findLast(piece => piece.start < end && piece.end > piece.start);
  if (!first || !last) return null;
  const range = source.ownerDocument.createRange();
  if (first.atom) range.setStartBefore(first.node);
  else range.setStart(first.node, pointFor(first, start, false));
  if (last.atom) range.setEndAfter(last.node);
  else range.setEnd(last.node, pointFor(last, end, true));
  return range;
}
