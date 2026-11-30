import {Marked, Renderer} from './assets/vendor/marked/marked.esm.js';
import {scienceHtml} from './science-text.js';

const escape = value => String(value ?? '').replace(/[&<>"']/g, mark => (
 {'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[mark]
));

// API citation markers are display scaffolding. The application renders the
// actual citation links from the structured references alongside the message.
const providerCitation = /\uE200cite\uE202turn\d+(?:[a-z]+\d+)?(?:\uE202turn\d+(?:[a-z]+\d+)?)*\uE201/gu;
export function chatDisplayText(value) {
 return String(value ?? '').replace(providerCitation, '');
}

const boxLine = /^[ \t]*(?:[┌┏╔][─━═┬┳╦]{2,}|\+(?:[-=]{2,}\+)+)[^\n]*/;
const boxContinuation = /^[ \t]*(?:[│┃║└┗╚├┝┣╠┤┥┫╣┼╋╬]|\||\+(?:[-=]{2,}\+)+)/;
const plainDiagram = {
 name: 'plainDiagram',
 level: 'block',
 start(source) {
  const index = source.search(/(?:^|\n)[ \t]*(?:[┌┏╔][─━═┬┳╦]{2,}|\+(?:[-=]{2,}\+)+)/);
  if (index >= 0) return source[index] === '\n' ? index + 1 : index;
 },
 tokenizer(source) {
  const first = boxLine.exec(source);
  if (!first) return;
  const rows = [first[0]];
  let consumed = first[0].length;
  while (source[consumed] === '\n') {
   const line = /^[^\n]*/.exec(source.slice(consumed + 1))[0];
   if (!boxContinuation.test(line)) break;
   rows.push(line);
   consumed += line.length + 1;
  }
  if (rows.length < 2) return;
  return {type:'plainDiagram', raw:source.slice(0, consumed), text:rows.join('\n')};
 },
 renderer({text}) {
  return '<pre class="chat-code" tabindex="0" aria-label="文本图示"><code>' + escape(text) + '</code></pre>';
 }
};

function formatLinkLabel(parser, tokens, address) {
 const label = parser.parseInline(tokens);
 if (!/^https?:\/\//iu.test(address)) return label;
 return '<span class="chat-link-reference" title="' + escape(address) + '">' + label + '</span>';
}

function makeMarkdown(sourceLink) {
 const parser = new Marked({gfm:true, breaks:true});
 parser.use({
 extensions:[plainDiagram],
 renderer:{
  text({tokens, text}) {
   return tokens ? this.parser.parseInline(tokens) : scienceHtml(text);
  },
  // Model text never creates active markup, navigation, or remote image loads.
  html({text}) { return escape(text); },
  link({href, tokens}) {
   if (sourceLink && href.startsWith('munin-source:')) {
    const label = this.parser.parseInline(tokens);
    return sourceLink(href, label) ?? label;
   }
   return formatLinkLabel(this.parser, tokens, href);
  },
  image({text}) { return escape(text); },
  heading({tokens, depth}) {
   const level = Math.min(depth + 2, 6);
   return '<h' + level + '>' + this.parser.parseInline(tokens) + '</h' + level + '>';
  },
  table(token) {
   return '<div class="chat-table-scroll" tabindex="0" role="region" aria-label="表格">' +
    Renderer.prototype.table.call(this, token) + '</div>';
  },
  code({text, lang}) {
   const label = lang?.trim().split(/\s+/, 1)[0];
   const language = label ? '<div class="chat-code-language" data-language="' + escape(label) + '" aria-hidden="true"></div>' : '';
   return '<div class="chat-code-block">' + language +
    '<pre class="chat-code" tabindex="0" aria-label="代码"><code>' + escape(text) + '</code></pre></div>';
  }
 }
 });
 return parser;
}
const markdown = makeMarkdown();

const recentMessages = new Map();
export function chatRichHtml(value, {filterCitations = true, sourceLink} = {}) {
 const source = filterCitations ? chatDisplayText(value) : String(value ?? '');
 if (!source.trim()) return '';
 const found = sourceLink ? undefined : recentMessages.get(source);
 if (found !== undefined) {
  recentMessages.delete(source);
  recentMessages.set(source, found);
  return found;
 }
 let content;
 try { content = (sourceLink ? makeMarkdown(sourceLink) : markdown).parse(source); }
 catch { content = '<p>' + scienceHtml(source).replace(/\r?\n/g, '<br>') + '</p>'; }
 const html = '<div class="chat-rich-text">' + content + '</div>';
 if (!sourceLink && source.length <= 8000 && html.length <= 24000) {
  recentMessages.set(source, html);
  if (recentMessages.size > 64) recentMessages.delete(recentMessages.keys().next().value);
 }
 return html;
}

export function chatTitleHtml(value) {
 const source = String(value ?? '').trim().replace(/\s+/gu, ' ');
 if (!/[*_`~\[<]/u.test(source)) return escape(source);
 try { return markdown.parseInline(source); }
 catch { return escape(source); }
}
