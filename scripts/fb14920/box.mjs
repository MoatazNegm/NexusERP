// A small stand-in for the remote file store: a folder (/tmp/box). Loaded into the server by live.mjs (--import); no network.
// A file named break-once...: the first time the connection ends after half of it.
import https from 'node:https'; import fs from 'node:fs'; import path from 'node:path'; import { Readable } from 'node:stream'; import { EventEmitter } from 'node:events'; import { syncBuiltinESMExports } from 'node:module';
const ROOT = '/tmp/box', real = globalThis.fetch;
globalThis.fetch = async (u, init = {}) => {
  const url = String(u?.url ?? u); if (!/dropbox/.test(url)) return real(u, init);
  const J = (b, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
  if (/oauth2\/token/.test(url)) return J({ access_token: 'made-up', expires_in: 9999, token_type: 'bearer' });
  const arg = init.headers?.['Dropbox-API-Arg'] ? JSON.parse(init.headers['Dropbox-API-Arg']) : {};
  if (/files\/upload$/.test(url)) { const f = ROOT + arg.path; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(init.body)); return J({ name: path.basename(f), path_display: arg.path, size: init.body.length }); }
  if (/delete_v2/.test(url)) { const a = JSON.parse(init.body); fs.rmSync(ROOT + a.path, { recursive: true, force: true }); return J({ metadata: {} }); }
  if (/list_folder/.test(url)) return J({ entries: [], has_more: false, cursor: 'c' });
  return J({});
};
const req0 = https.request, broken = new Set();
https.request = (u, opt, cb) => {
  if (!/dropboxapi/.test(String(u?.href ?? u))) return req0(u, opt, cb);
  const r = new EventEmitter(); r.setTimeout = () => r; r.destroy = () => {};
  r.end = () => setImmediate(() => { const f = ROOT + JSON.parse(opt.headers['Dropbox-API-Arg']).path; if (!fs.existsSync(f)) return cb(Object.assign(Readable.from([]), { statusCode: 409 })); 
    if (/break-once/.test(f) && !broken.has(f)) { broken.add(f); const all = fs.readFileSync(f), half = new Readable({ read() {} }); half.push(all.subarray(0, all.length / 2)); setTimeout(() => half.destroy(), 100); return cb(Object.assign(half, { statusCode: 200 })); }
    cb(Object.assign(fs.createReadStream(f), { statusCode: 200 })); });
  return r;
};
syncBuiltinESMExports();
