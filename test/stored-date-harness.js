// Runs the date helpers, the date field and the Save button of the order form as a tiny model, with a fixed clock and
// made-up data. Needs Node 22.13 or newer. TREE=<app tree> tests another tree.
import fs from 'fs'; import vm from 'vm'; import path from 'path'; import { fileURLToPath } from 'url';
import { stripTypeScriptTypes } from 'module';
const root = process.env.TREE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = 'components/OrderManagement.tsx';
// The three places of the order form, found by their content.
export const region = (name) => {
  const t = fs.readFileSync(path.join(root, FILE), 'utf8').replace(/\r\n/g, '\n');
  const cut = (from, to) => {
    if (from < 0 || to < from) throw new Error('place not found: ' + name);
    return t.slice(from, to);
  };
  if (name === 'r01-date-helpers') {
    const from = t.indexOf("  const today = new Date()");
    return cut(from, t.indexOf('useState', from)).replace(/\n[^\n]*$/, '');
  }
  const warning = t.indexOf('Future dates are not allowed');
  if (name === 'r02-date-field') {
    const end = t.indexOf(')}', warning);
    return cut(t.lastIndexOf('<input', warning), end < 0 ? -1 : end + 2);
  }
  const from = t.lastIndexOf('<button', t.indexOf('type="submit"', warning));
  return cut(from, t.indexOf('</button>', from));
};
// The index of the brace that closes the one at `open` (strings, template strings and comments are skipped).
const closing = (t, open) => {
  let depth = 0;
  for (let i = open; i < t.length; i++) {
    const c = t[i];
    if (c === '/' && t[i + 1] === '/') { while (i < t.length && t[i] !== '\n') i++; }
    else if (c === '/' && t[i + 1] === '*') { i = t.indexOf('*/', i + 2) + 1; }
    else if (c === "'" || c === '"') { let j = i + 1; while (j < t.length && t[j] !== c && t[j] !== '\n') j += t[j] === '\\' ? 2 : 1; if (t[j] === c) i = j; }
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  throw new Error('brace is not closed');
};
// The expression of the first attribute `name={...}` in `t`.
const attr = (t, name) => {
  const m = new RegExp(`\\s${name}=\\{`).exec(t);
  if (!m) throw new Error('attribute not found: ' + name);
  const open = m.index + m[0].length - 1;
  return t.slice(open + 1, closing(t, open));
};
// The condition of the `{condition && (<div>Future dates are not allowed</div>)}` block.
const messageCondition = (t) => {
  const at = t.indexOf('Future dates are not allowed');
  if (at < 0) throw new Error('the message is gone');
  for (let i = t.indexOf('{'); i >= 0 && i < at; i = t.indexOf('{', i + 1)) {
    const end = closing(t, i);
    if (end > at) {
      const m = /^([\s\S]*?)&&\s*\(?\s*</.exec(t.slice(i + 1, end));
      if (!m) throw new Error('keep the message as {condition && (<div ...>)}');
      return m[1];
    }
  }
  throw new Error('the message is not inside {condition && (...)}');
};

export function makeForm(stored, opts = {}) {
  const now = new Date(opts.now || '2026-03-10T12:00:00.000Z').getTime();
  const Clock = class extends Date {
    constructor(...a) { super(...(a.length ? a : [now])); }
    static now() { return now; }
  };
  const today = new Clock().toISOString().split('T')[0];
  const state = { orderDate: stored || today, targetDeliveryDays: 30, targetDeliveryDate: '2026-04-09',
    deliveryInputMode: opts.deliveryInputMode || 'days', editingOrderId: 'editingOrderId' in opts ? opts.editingOrderId : 'o1',
    activeTab: opts.activeTab || 'new' };
  const field = region('r02-date-field'), button = region('r03-save-button');
  const run = (expr) => {
    const scope = { ...state, Date: Clock, editStatus: { isFrozen: !!opts.isFrozen },
      setOrderDate: (v) => { state.orderDate = v; }, setTargetDeliveryDays: (v) => { state.targetDeliveryDays = v; },
      setTargetDeliveryDate: (v) => { state.targetDeliveryDate = v; } };
    const code = stripTypeScriptTypes(`function __run() {\n${region('r01-date-helpers')}\nreturn (\n${expr}\n);\n}`);
    return vm.runInNewContext(`with (__scope) { (${code})() }`, { __scope: scope });
  };
  return {
    state,
    // what the user sees; canSave is what a click on Save would achieve in the browser
    view() {
      const raw = run(attr(field, 'value'));
      const shown = typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw) && !isNaN(new Date(raw).getTime()) ? raw : '';
      const max = run(attr(field, 'max'));
      const saveDisabled = !!run(attr(button, 'disabled'));
      return { field: shown, max, saveDisabled, message: !!run(messageCondition(field)),
        fieldClass: run(attr(field, 'className')), buttonClass: run(attr(button, 'className')),
        canSave: !saveDisabled && shown !== '' && !(max && shown > max) };
    },
    // the user picks a date ('' clears the field)
    pick(value) { run(attr(field, 'onChange'))({ target: { value } }); },
    // what Save sends
    sent: () => state.orderDate,
  };
}
