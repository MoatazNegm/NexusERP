// Loads the app's own action handler from the text of server.js, with memory-only data. No server, no sign-in, no network, no store.
import path from 'node:path'; import { pathToFileURL } from 'node:url'; import { readFileSync } from 'node:fs'; import crypto from 'node:crypto';
export async function load(app, extra = []) {
  app = path.resolve(app);
  const src = readFileSync(path.join(app, 'server.js'), 'utf8').replace(/\r\n/g, '\n');
  const lines = src.split('\n');
  const starts = []; lines.forEach((l, i) => { if (/^(const|let|var|function|async|class|import|export|app\.|if|\/\/|\/\*|setInterval|process|try|for|\(|await|[A-Za-z_$][\w$.]*\()/.test(l)) starts.push(i); });
  const st = starts.map((s, k) => ({ line: s, text: lines.slice(s, starts[k + 1] ?? lines.length).join('\n') }));
  const defs = new Map();
  for (const x of st) { const m = x.text.match(/^(?:const|let|var|function|async function|class)\*? +([A-Za-z_$][\w$]*)/); if (m && !defs.has(m[1])) defs.set(m[1], x); else { const d = x.text.match(/^const \{([^}]+)\} =/); if (d) d[1].split(',').forEach(n => defs.set(n.split(':').pop().trim(), x)); } }
  const imports = new Map();
  for (const m of src.matchAll(/^import ([^;']+?) from '(\.\/[^']+)';/gm)) { const f = m[2]; const ns = await import(pathToFileURL(path.join(app, f)).href);
    const b = m[1].match(/\{([\s\S]*)\}/); if (b) b[1].split(',').map(s => s.trim()).filter(Boolean).forEach(s => { const [a, c] = s.split(/\s+as\s+/); imports.set((c || a).trim(), ns[a.trim()]); });
    const star = m[1].match(/\* as (\w+)/); if (star) imports.set(star[1], ns); }
  const hs = lines.findIndex(l => l.startsWith("app.post('/api/v1/orders/:id/dispatch-action'"));
  const he = lines.findIndex((l, i) => i > hs && l === '});');
  const handler = lines.slice(hs, he + 1).join('\n').replace(/^app\.post\([^,]+, /, '').replace(/\);\s*$/, '');
  const dropped = [];
  const stubs = { path, fs: { existsSync: () => false, readFileSync() { throw new Error('no file'); }, writeFileSync() {} }, process: { env: {} }, getDb: (r) => r.db, writeDb: () => true, getDbPath: () => '', console: { log() {}, warn() {}, error() {} }, crypto, isSandbox: () => true, sendEmail: async () => ({ success: true }) };
  const bare = (t) => t.replace(/^\s*\/\/.*$/gm, '').replace(/ \/\/ .*$/gm, '');
  for (const [n, x] of [...defs]) if (/import\.meta|express\(\)|multer\(|createRequire|process\.exit/.test(x.text) || (/\b(path|fs|process|https|os)\.|__dirname/.test(x.text) && !/=>|function/.test(x.text))) { defs.delete(n); stubs[n] = /^(__|DB_PATH|UPLOADS)/.test(n) ? '/made-up' : undefined; dropped.push(n); }
  const need = new Set(), q = [handler, ...extra];
  while (q.length) { const t = q.pop(); for (const m of bare(t).matchAll(/[A-Za-z_$][\w$]*/g)) { const n = m[0]; if (n in stubs || imports.has(n) || need.has(n) || !defs.has(n)) continue; need.add(n); q.push(defs.get(n).text); } }
  const texts = [...new Set([...need].map(n => defs.get(n)))].sort((a, b) => a.line - b.line).map(x => x.text);
  const names = [...Object.keys(stubs), ...imports.keys()].filter((n, i, a) => a.indexOf(n) === i && !need.has(n));
  const code = texts.join('\n') + `\nreturn { handler: ${handler}, ${extra.join(', ')} };`;
  const out = new Function(...names, code)(...names.map(n => n in stubs ? stubs[n] : imports.get(n)));
  out.act = async (db, id, action, payload, user = 'tester') => { let code = 200, body; const req = { params: { id }, body: { action, payload }, headers: { 'x-user': user }, db, user: { username: user, roles: ['super_admin'] }, query: {} };
    const res = { status(c) { code = c; return res; }, json(b) { body = b; return res; } }; await out.handler(req, res); return { code, body }; };
  out.shared = (f) => import(pathToFileURL(path.join(app, 'shared', f)).href);
  out.need = need.size; out.dropped = dropped.filter(n => texts.concat(handler).some(t => new RegExp('\\b' + n + '\\b').test(bare(t)))); return out;
}
