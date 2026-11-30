const TYPING_WINDOW = 700;
const MAX_STEPS = 100;
const MAX_UNDO_CHARS = 1_200_000;
const shortcuts = new Map([['historyUndo', 'undo'], ['historyRedo', 'redo']]);
const caretKeys = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', 'Tab']);

function locator(control) {
 if (control?.matches?.('[data-history-native]')) return null;
 if (control?.dataset.historyKey) return {attribute:'data-history-key', key:control.dataset.historyKey};
 if (control?.dataset.field) return {attribute:'data-field', key:control.dataset.field};
 return null;
}

function controlSelection(control) {
 const address = locator(control);
 if (!address) return null;
 if (typeof control.selectionStart !== 'number') return address;
 return {...address, start:control.selectionStart, end:control.selectionEnd, direction:control.selectionDirection};
}

function focusSelection(root, selection) {
 const control = Array.from(root.querySelectorAll('[data-history-key], [data-field]'))
  .find(item => item.getAttribute(selection.attribute) === selection.key);
 if (!control) return;
 for (let panel = control.closest('details'); panel && root.contains(panel); panel = panel.parentElement?.closest('details')) {
  panel.open = true;
 }
 control.focus({preventScroll:true});
 if (typeof selection.start === 'number') control.setSelectionRange?.(selection.start, selection.end, selection.direction || 'none');
}

export function createPointHistory(root, {
 capture, restore, captureSelection=controlSelection, restoreSelection=selection=>focusSelection(root, selection), onChange
}) {
 const past = [], future = [];
 const readSelection = (control=root.ownerDocument.activeElement) =>
  root.contains(control) ? captureSelection(control) : null;
 const record = () => JSON.stringify(capture());
 let current = {data:record(), selection:readSelection()};
 let pastChars = 0, lastTyping = null, restoring = false, composing = false, finishingComposition = false;
 const canUndo = () => past.length > 0;
 const canRedo = () => future.length > 0;
 const notify = () => onChange?.({canUndo:canUndo(), canRedo:canRedo()});

 function rememberCaret(control) {
  const selection = readSelection(control);
  if (selection&&!restoring) current.selection = selection;
 }

 function begin() {
  rememberCaret();
  lastTyping = null;
 }

 function commit({group}={}) {
  if (restoring||composing) return false;
  if (finishingComposition) {
   finishingComposition = false;
   group = undefined;
  }
  const data = record();
  const selection = readSelection();
  if (data === current.data) {
   if (selection) current.selection = selection;
   return false;
  }
  const now = performance.now();
  const merge = group&&lastTyping?.group===group&&now-lastTyping.time<=TYPING_WINDOW&&!canRedo();
  if (!merge) {
   past.push(current);
   pastChars += current.data.length;
   while (past.length>1&&(past.length>MAX_STEPS||pastChars>MAX_UNDO_CHARS)) pastChars -= past.shift().data.length;
  }
  future.length = 0;
  current = {data, selection:selection||current.selection};
  lastTyping = group ? {group,time:now} : null;
  notify();
  return true;
 }

 function apply(entry) {
  restoring = true;
  try {
   restore(JSON.parse(entry.data));
   if (entry.selection) restoreSelection(entry.selection);
  } finally {
   restoring = false;
  }
 }

 function step(action,{nativeChanged=false}={}) {
  if (restoring||composing) return false;
  if (finishingComposition) commit();
  const undoing = action==='undo';
  const stack = undoing ? past : future;
  const entry = stack.at(-1);
  lastTyping = null;
  if (!entry) {
   if (nativeChanged) apply(current);
   return false;
  }
  if (!nativeChanged) rememberCaret();
  apply(entry);
  stack.pop();
  if (undoing) {
   future.push(current);
   pastChars -= entry.data.length;
  } else {
   past.push(current);
   pastChars += current.data.length;
  }
  current = entry;
  notify();
  return true;
 }

 function accepts(control) {
  return Boolean(locator(control))||!control?.matches?.('input, textarea, [contenteditable]:not([contenteditable="false"])');
 }

 function intercept(event) {
  event.preventDefault();
  event.stopImmediatePropagation();
 }

 root.addEventListener('focusout', event => rememberCaret(event.target));
 root.addEventListener('pointerdown', begin, true);
 root.addEventListener('beforeinput', event => {
  if (!accepts(event.target)||composing||event.isComposing) return;
  const action = shortcuts.get(event.inputType);
  if (action) {
   if (event.cancelable) {
    intercept(event);
    step(action);
   }
   return;
  }
  const prior = current.selection, incoming = readSelection(event.target);
  if (prior&&incoming&&
      (prior.key!==incoming.key||prior.start!==incoming.start||prior.end!==incoming.end)) lastTyping = null;
  rememberCaret(event.target);
 }, true);
 root.addEventListener('input', event => {
  const action = shortcuts.get(event.inputType);
  if (!action||!accepts(event.target)||composing||event.isComposing) return;
  intercept(event);
  step(action,{nativeChanged:true});
 }, true);
 root.addEventListener('compositionstart', event => {
  if (!accepts(event.target)) return;
  begin();
  composing = true;
 });
 root.addEventListener('compositionend', () => {
  if (!composing) return;
  composing = false;
  finishingComposition = true;
  queueMicrotask(() => {
   if (finishingComposition) commit();
  });
 });
 root.addEventListener('keydown', event => {
  if (caretKeys.has(event.key)) lastTyping = null;
  if ((!event.ctrlKey&&!event.metaKey)||event.altKey||event.isComposing||event.keyCode===229||
      composing||!accepts(event.target)) return;
  const key = event.key.toLowerCase();
  if (key!=='z'&&key!=='y') return;
  intercept(event);
  step(key==='y'||event.shiftKey?'redo':'undo');
 }, true);

 return {begin, commit, canUndo, canRedo, undo:()=>step('undo'), redo:()=>step('redo')};
}
