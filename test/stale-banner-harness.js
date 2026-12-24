// Runs parts of the order screen with made-up data: the save error branch, and both banners as a plain element tree.
// An element is { tag, props, children }; text is a string. Needs Node 22.13 or newer. TREE=<app tree> tests another tree.
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
import { stripTypeScriptTypes } from 'module';

// A very small JSX-to-h() rewriter, enough for the regions (elements, fragments, attributes, {expressions}, text).
const skipString = (t, i) => { const c = t[i]; let j = i + 1;
  while (j < t.length && t[j] !== c && (c === '`' || t[j] !== '\n')) j += t[j] === '\\' ? 2 : 1;
  return t[j] === c ? j : i; };
const skipComment = (t, i) => {
  if (t[i] === '/' && t[i + 1] === '/') { const n = t.indexOf('\n', i); return n < 0 ? t.length - 1 : n - 1; }
  if (t[i] === '/' && t[i + 1] === '*') return t.indexOf('*/', i + 2) + 1;
  return -1; };
// index of the brace closing the one at `open`
export const closing = (t, open) => { let depth = 0;
  for (let i = open; i < t.length; i++) { const c = t[i], k = skipComment(t, i);
    if (k >= 0) i = k; else if (c === '"' || c === "'" || c === '`') i = skipString(t, i);
    else if (c === '{') depth++; else if (c === '}' && --depth === 0) return i; }
  throw new Error('brace is not closed'); };
const jsxAllowed = (out) => { const s = out.trimEnd(); return s === '' || /(?:[(&|?:={},>\[;]|\breturn)$/.test(s); };
function rewrite(code) {
  let out = '';
  for (let i = 0; i < code.length; i++) {
    const c = code[i], k = skipComment(code, i);
    if (k >= 0) { i = k; out += ' '; continue; }
    if (c === '"' || c === "'" || c === '`') { const j = skipString(code, i); out += code.slice(i, j + 1); i = j; continue; }
    if (c === '<' && /[A-Za-z>]/.test(code[i + 1] || '') && jsxAllowed(out)) { const [js, end] = element(code, i); out += js; i = end - 1; continue; }
    out += c;
  }
  return out;
}
function element(t, i) {
  const tag = /^<([\w.-]*)/.exec(t.slice(i))[1]; i += 1 + tag.length;
  const props = []; const kids = [];
  const type = tag === '' ? 'Fragment' : /^[a-z]/.test(tag) ? JSON.stringify(tag) : tag;
  for (;;) {
    while (/\s/.test(t[i])) i++;
    const k = skipComment(t, i); if (k >= 0) { i = k + 1; continue; }
    if (t[i] === '/' && t[i + 1] === '>') return [`h(${type}, {${props.join(',')}})`, i + 2];
    if (t[i] === '>') { i++; break; }
    if (t[i] === '{') { const e = closing(t, i); props.push(rewrite(t.slice(i + 1, e))); i = e + 1; continue; }
    const name = /^[\w:-]+/.exec(t.slice(i))[0]; i += name.length;
    let value = 'true';
    if (t[i] === '=') { i++;
      if (t[i] === '{') { const e = closing(t, i); value = rewrite(t.slice(i + 1, e)); i = e + 1; }
      else { const e = skipString(t, i); value = JSON.stringify(t.slice(i + 1, e)); i = e + 1; } }
    props.push(`${JSON.stringify(name)}: (${value})`);
  }
  for (;;) {
    if (i >= t.length) throw new Error('element is not closed: ' + tag);
    if (t[i] === '<' && t[i + 1] === '/') return [`h(${type}, {${props.join(',')}}${kids.map(k => ', ' + k).join('')})`, t.indexOf('>', i) + 1];
    if (t[i] === '<') { const [js, e] = element(t, i); kids.push(js); i = e; continue; }
    if (t[i] === '{') { const e = closing(t, i); const x = rewrite(t.slice(i + 1, e)).trim(); if (x) kids.push(`(${x})`); i = e + 1; continue; }
    let j = i; while (j < t.length && t[j] !== '<' && t[j] !== '{') j++;
    const lines = t.slice(i, j).split('\n');
    const text = lines.map((l, n) => { if (n > 0) l = l.trimStart(); if (n < lines.length - 1) l = l.trimEnd(); return l; }).filter(Boolean).join(' ');
    if (text) kids.push(JSON.stringify(text));
    i = j;
  }
}

const root = process.env.TREE || path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = 'components/OrderManagement.tsx';
const between = (t, from, to, name) => {
  const a = t.indexOf(from), b = t.indexOf(to, a);
  if (a < 0 || b < 0) throw new Error('place not found: ' + name);
  return t.slice(a, b + to.length);
};
// The four places of the order screen, found by their content.
export const region = (name) => {
  const t = fs.readFileSync(path.join(root, FILE), 'utf8').replace(/\r\n/g, '\n');
  if (name === 'r01-message-state') {
    const from = t.indexOf('  const [message, setMessage] = useState');
    const to = t.indexOf('  const [contractListMessage', from);
    if (from < 0 || to < 0) throw new Error('place not found: ' + name);
    return t.slice(from, to);
  }
  if (name === 'r02-save-error') return between(t, "      if (err && err.code === 'STALE_COPY') {", "'Transaction failed.' });", name);
  const blocks = [];
  for (let i = t.indexOf('{message && ('); i >= 0; i = t.indexOf('{message && (', i + 1)) blocks.push(t.slice(i, closing(t, i) + 1));
  const found = blocks.filter(b => b.includes('data-message-type') === (name === 'r03-form-banner'));
  if (blocks.length !== 2 || found.length !== 1) throw new Error('place not found: ' + name);
  return found[0];
};
const Fragment = Symbol('Fragment');
const flat = (x) => Array.isArray(x) ? x.flatMap(flat) : (x === null || x === undefined || x === '' || typeof x === 'boolean') ? [] : [typeof x === 'number' ? String(x) : x];
const h = (type, props, ...kids) => {
  const children = flat(kids.length ? kids : props.children);
  if (typeof type === 'function') return type({ ...props, children });
  if (type === Fragment) return children;
  return { tag: type, props, children };
};
const React = { createElement: (t, p, ...k) => h(t, p || {}, ...k), Fragment };
const compile = (params, body, isAsync) => {
  const src = `${isAsync ? 'async ' : ''}function __run() {\n${body}\n}`;
  const js = stripTypeScriptTypes(rewrite(src));
  return new Function(...params, `${js}\nreturn __run();`);
};

// Runs the catch body with the error `err`; returns what was set as the message (last call) and the reload count.
export async function saveError(err) {
  let message = null, reloads = 0;
  const setMessage = (v) => { message = typeof v === 'function' ? v(message) : v; };
  const run = compile(['h', 'Fragment', 'React', 'useState', 'err', 'fetchData'],
    `return (async () => {\n${region('r01-message-state')}\n${region('r02-save-error')}\n})();`);
  await run(h, Fragment, React, () => [message, setMessage], err, async () => { reloads++; });
  return { message, reloads };
}

// The two banners for a given message: { form, second }, each an element or null.
export function banners(message) {
  const one = (name) => {
    const block = region(name).trim().replace(/^\{/, '').replace(/\}$/, '');
    const run = compile(['h', 'Fragment', 'React', 'useState'], `${region('r01-message-state')}\nreturn (${block});`);
    const out = flat([run(h, Fragment, React, () => [message, () => {}])]);
    return out[0] || null;
  };
  return { form: one('r03-form-banner'), second: one('r04-second-banner') };
}

export const textOf = (node) => typeof node === 'string' ? node : node ? node.children.map(textOf).join('') : '';
// every element of the tree with its parent: [{ node, parent }]
export const elements = (node, parent = null) => !node || typeof node === 'string' ? []
  : [{ node, parent }, ...node.children.flatMap(c => elements(c, node))];
