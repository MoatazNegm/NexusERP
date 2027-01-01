// A stand-in for the cloud store: the SQL-over-HTTP protocol of the client library, on loopback, over an in-memory SQLite.
import http from 'node:http'; import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(':memory:'); export const log = [];
const dec = v => v.type === 'null' ? null : v.type === 'integer' ? BigInt(v.value) : v.type === 'float' ? v.value : v.type === 'blob' ? Buffer.from(v.base64, 'base64') : v.value;
const enc = v => v === null || v === undefined ? { type: 'null' } : typeof v === 'bigint' ? { type: 'integer', value: String(v) } : typeof v === 'number' ? { type: 'float', value: v } : typeof v === 'string' ? { type: 'text', value: v } : { type: 'blob', base64: Buffer.from(v).toString('base64') };
const kept = new Map();
const exec = (s) => {
  const st = db.prepare(s.sql ?? kept.get(s.sql_id)); st.setReadBigInts(true); const args = (s.args || []).map(dec); const named = Object.fromEntries((s.named_args || []).map(a => [a.name, dec(a.value)]));
  const cols = st.columns(); const a = Object.keys(named).length ? [named, ...args] : args;
  if (cols.length) { const rows = st.all(...a); return { cols: cols.map(c => ({ name: c.name, decltype: c.type })), rows: rows.map(r => cols.map(c => enc(r[c.name]))), affected_row_count: 0, last_insert_rowid: null, rows_read: 0, rows_written: 0, query_duration_ms: 0 }; }
  const r = st.run(...a); return { cols: [], rows: [], affected_row_count: Number(r.changes), last_insert_rowid: String(r.lastInsertRowid), rows_read: 0, rows_written: 0, query_duration_ms: 0 };
};
const cond = (c, res, err) => !c ? true : c.type === 'ok' ? res[c.step] != null : c.type === 'error' ? err[c.step] != null : c.type === 'not' ? !cond(c.cond, res, err) : c.type === 'and' ? c.conds.every(x => cond(x, res, err)) : c.type === 'or' ? c.conds.some(x => cond(x, res, err)) : c.type === 'is_autocommit' ? !db.isTransaction : true;
const one = (q) => {
  if (q.type === 'execute') return { type: 'execute', result: exec(q.stmt) };
  if (q.type === 'batch') { const R = [], E = []; for (const s of q.batch.steps) { if (!cond(s.condition, R, E)) { R.push(null); E.push(null); continue; } try { R.push(exec(s.stmt)); E.push(null); } catch (e) { R.push(null); E.push({ message: e.message }); } } return { type: 'batch', result: { step_results: R, step_errors: E } }; }
  if (q.type === 'store_sql') { kept.set(q.sql_id, q.sql); return { type: 'store_sql' }; }
  if (q.type === 'sequence') { db.exec(q.sql); return { type: 'sequence' }; }
  if (q.type === 'get_autocommit') return { type: 'get_autocommit', is_autocommit: !db.isTransaction };
  return { type: q.type };
};
export const cloud = { delay: 0, fail: 0, failPush: false, failAll: false, count: 0, db };
export const start = (port) => new Promise(ok => { const s = http.createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', async () => {
  if (!/pipeline/.test(q.url)) { r.statusCode = /v3-protobuf/.test(q.url) ? 404 : 200; return r.end(); }
  cloud.count++; if (cloud.delay) await new Promise(k => setTimeout(k, cloud.delay));
  if (cloud.failAll) { r.statusCode = 500; return r.end('down'); }
  if (cloud.failPush && /INSERT INTO nexus_state/.test(b)) { r.statusCode = 500; return r.end('down'); }
  const results = JSON.parse(b).requests.map(x => { try { return { type: 'ok', response: one(x) }; } catch (e) { return { type: 'error', error: { message: e.message } }; } });
  if (db.isTransaction) db.exec('ROLLBACK');
  r.setHeader('content-type', 'application/json'); r.end(JSON.stringify({ baton: null, base_url: null, results })); }); }); s.listen(port, '127.0.0.1', () => ok(s)); });
