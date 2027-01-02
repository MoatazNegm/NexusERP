// A stand-in for the remote file store: a folder (/tmp/box), loaded into the server by live.mjs (--import); no network. Longer than the one of t268: it keeps what the real one promises
// (its type file, "WriteMode"): names count without upper / lower case, the name of the first upload is kept; the modes add, update (only when the rev still fits) and overwrite;
// the same content is never a conflict and nothing is written; autorename "a (1).pdf"; list in pages; rev and size in every answer;
// copy_v2 as its type file says (RelocationPath, RelocationError): a new file with a rev of its own, missing folders are made, a file or folder that stands there is 'to/conflict/...'.
// /tmp/box-rules.json: [{ call, match, times, answer: 429 | 500 | 'odd' | 'break' | 'hang' | 'lost' (done, but no answer comes), after: [{ file, size, fill } or { file, text }] }] - faults, and files that change right after a call. /tmp/box-log.txt: every call.
import https from 'node:https'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { Readable } from 'node:stream'; import { EventEmitter } from 'node:events'; import { syncBuiltinESMExports } from 'node:module';
const ROOT = '/tmp/box', RULES = '/tmp/box-rules.json', real = globalThis.fetch, fold = s => s.normalize('NFC').toLowerCase();
const at = p => { let d = ROOT; for (const part of p.split('/').filter(Boolean)) { const n = fs.existsSync(d) && fs.statSync(d).isDirectory() ? fs.readdirSync(d).find(x => fold(x) === fold(part)) : null; d = path.join(d, n ?? part); } return d; };
const info = f => { const s = fs.statSync(f, { bigint: true }), p = f.slice(ROOT.length); return { '.tag': 'file', id: 'id:' + crypto.createHash('sha1').update(fold(p)).digest('hex').slice(0, 12), name: path.basename(f), path_display: p, path_lower: fold(p), size: Number(s.size), rev: s.mtimeNs.toString(16) + s.size.toString(16) }; };
const rule = (call, p) => { let all; try { all = JSON.parse(fs.readFileSync(RULES, 'utf8')); } catch { return null; } const r = all.find(x => x.call === call && p.includes(x.match || '') && (x.times ?? 1e9) > 0); if (r) { r.times = (r.times ?? 1e9) - 1; fs.writeFileSync(RULES, JSON.stringify(all)); } return r; };
const after = r => { for (const w of r?.after || []) { fs.mkdirSync(path.dirname(w.file), { recursive: true }); fs.writeFileSync(w.file, w.text ?? Buffer.alloc(w.size, w.fill)); } };
const log = (...a) => fs.appendFileSync('/tmp/box-log.txt', a.join('\t') + '\n');
globalThis.fetch = async (u, init = {}) => {
  const url = String(u?.url ?? u); if (!/dropbox/.test(url)) return real(u, init);
  const J = (b, s = 200) => new Response(typeof b === 'string' ? b : JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
  const no = (tag, s = 409) => J({ error_summary: tag + '/..', error: { '.tag': tag.split('/')[0] } }, s);
  if (/oauth2\/token/.test(url)) return J({ access_token: 'made-up', expires_in: 9999, token_type: 'bearer' });
  const call = url.split('/').pop(), body = typeof init.body === 'string' && init.body && !init.headers?.['Dropbox-API-Arg'] ? JSON.parse(init.body) : {}, arg = init.headers?.['Dropbox-API-Arg'] ? JSON.parse(init.headers['Dropbox-API-Arg']) : body;
  const r = rule(call, arg.path || arg.from_path || ''), data = call === 'upload' ? Buffer.from(init.body) : null;
  log(call, arg.mode?.['.tag'] || '-', arg.path || arg.from_path || arg.cursor || '', data ? data.length : '');
  if (r?.answer === 429) return no('too_many_requests', 429); if (r?.answer === 500) return J('down', 500); if (r?.answer === 'odd') return J({});
  const never = () => new Promise((_, x) => init.signal?.addEventListener('abort', () => x(new Error('aborted'))));
  if (r?.answer === 'hang') return never();
  try {
    if (call === 'upload') {
      let f = at(arg.path); const there = fs.existsSync(f), mode = arg.mode?.['.tag'] || 'add';
      if (there && fs.statSync(f).isDirectory()) return no('path/conflict/folder');
      if (there && fs.readFileSync(f).equals(data)) return J(info(f));
      if (there && (mode === 'add' || (mode === 'update' && info(f).rev !== arg.mode.update))) { if (!arg.autorename) return no('path/conflict/file'); const e = path.extname(f), b = f.slice(0, f.length - e.length); let i = 1; while (fs.existsSync(`${b} (${i})${e}`)) i++; f = `${b} (${i})${e}`; }
      if (there && mode === 'add' && f === at(arg.path)) return no('path/conflict/file');
      fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, data); return J(info(f));
    }
    if (call === 'get_metadata') { const f = at(arg.path); return fs.existsSync(f) ? J(fs.statSync(f).isDirectory() ? { '.tag': 'folder', name: path.basename(f) } : info(f)) : no('path/not_found'); }
    if (call === 'copy_v2') {
      const f = at(arg.from_path); let g = at(arg.to_path); if (!fs.existsSync(f)) return no('from_lookup/not_found');
      for (let d = path.dirname(g); d.length > ROOT.length; d = path.dirname(d)) if (fs.existsSync(d) && !fs.statSync(d).isDirectory()) return no('to/conflict/file_ancestor');
      if (fs.existsSync(g)) { if (!arg.autorename) return no(fs.statSync(g).isDirectory() ? 'to/conflict/folder' : 'to/conflict/file'); const e = path.extname(g), b = g.slice(0, g.length - e.length); let i = 1; while (fs.existsSync(`${b} (${i})${e}`)) i++; g = `${b} (${i})${e}`; }
      fs.mkdirSync(path.dirname(g), { recursive: true }); fs.cpSync(f, g, { recursive: true }); return r?.answer === 'lost' ? never() : J({ metadata: info(g) });
    }
    if (call === 'delete_v2') { const f = at(arg.path); if (!fs.existsSync(f)) return no('path_lookup/not_found'); fs.rmSync(f, { recursive: true }); return J({ metadata: {} }); }
    if (/list_folder/.test(url)) { const p = arg.path ?? Buffer.from(arg.cursor.split(':')[0], 'hex').toString(), from = arg.path === undefined ? Number(arg.cursor.split(':')[1]) : 0, d = at(p); if (!fs.existsSync(d)) return no('path/not_found');
      const all = fs.readdirSync(d, { recursive: true }).map(n => path.join(d, n)).filter(n => fs.statSync(n).isFile()).sort(), page = 50; return J({ entries: all.slice(from, from + page).map(info), has_more: all.length > from + page, cursor: `${Buffer.from(p).toString('hex')}:${from + page}` }); }
    return J({});
  } finally { after(r); }
};
const req0 = https.request;
https.request = (u, opt, cb) => {
  if (!/dropboxapi/.test(String(u?.href ?? u))) return req0(u, opt, cb);
  const q = new EventEmitter(); q.setTimeout = () => q; q.destroy = () => {};
  const head = opt.headers['Dropbox-API-Arg']; if (/[^\t\x20-\x7e\x80-\xff]/.test(head)) throw new TypeError('Invalid character in header content'); // as node:http does
  q.end = () => setImmediate(() => { if (/[\x80-\xff]/.test(head)) return cb(Object.assign(Readable.from([]), { statusCode: 400 })); const p = JSON.parse(head).path, f = at(p), r = rule('download', p); log('download', '-', p, '');
    const none = s => cb(Object.assign(Readable.from([]), { statusCode: s })); if (typeof r?.answer === 'number') return none(r.answer); if (!fs.existsSync(f)) return none(409);
    const all = fs.readFileSync(f); after(r);
    if (r?.answer === 'break') { const half = new Readable({ read() {} }); half.push(all.subarray(0, all.length / 2)); setTimeout(() => half.destroy(), 50); return cb(Object.assign(half, { statusCode: 200 })); }
    if (r?.answer === 'short') return cb(Object.assign(Readable.from([all.subarray(0, all.length / 2)]), { statusCode: 200 }));
    cb(Object.assign(Readable.from([all]), { statusCode: 200 })); });
  return q;
};
syncBuiltinESMExports();
