// A small stand-in for the remote store: its JSON protocol (v2) over node:sqlite in memory. For live.mjs only.
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
const inn = a => a.type === 'null' ? null : a.type === 'integer' ? BigInt(a.value) : a.type === 'float' ? a.value : a.value;
const out = v => v === null || v === undefined ? { type: 'null' } : typeof v === 'bigint' || Number.isInteger(v) ? { type: 'integer', value: String(v) } : typeof v === 'number' ? { type: 'float', value: v } : { type: 'text', value: String(v) };
export const storeServer = async (port) => {
  const db = new DatabaseSync(':memory:'), sqls = new Map();
  const run = s => {
    const sql = s.sql ?? sqls.get(s.sql_id), args = (s.args || []).map(inn), q = db.prepare(sql);
    if (/^\s*(SELECT|WITH)|RETURNING/i.test(sql)) { const rows = q.all(...args), cols = rows[0] ? Object.keys(rows[0]) : []; return { cols: cols.map(name => ({ name })), rows: rows.map(r => cols.map(c => out(r[c]))), affected_row_count: /^\s*SELECT/i.test(sql) ? 0 : rows.length, last_insert_rowid: null }; }
    const r = q.run(...args); return { cols: [], rows: [], affected_row_count: Number(r.changes), last_insert_rowid: String(r.lastInsertRowid) };
  };
  const met = (c, res, err) => !c ? true : c.type === 'ok' ? !!res[c.step] : c.type === 'error' ? !!err[c.step] : c.type === 'not' ? !met(c.cond, res, err) : c.type === 'and' ? c.conds.every(x => met(x, res, err)) : c.type === 'or' ? c.conds.some(x => met(x, res, err)) : c.type === 'is_autocommit' ? true : false;
  const one = r => {
    if (r.type === 'store_sql') { sqls.set(r.sql_id, r.sql); return {}; }
    if (r.type === 'execute') return { result: run(r.stmt) };
    if (r.type === 'sequence') { db.exec(r.sql ?? sqls.get(r.sql_id)); return {}; }
    if (r.type === 'get_autocommit') return { is_autocommit: true };
    if (r.type === 'batch') { const res = [], err = []; for (const s of r.batch.steps) { res.push(null); err.push(null); if (!met(s.condition, res, err)) continue; try { res[res.length - 1] = run(s.stmt); } catch (e) { err[err.length - 1] = { message: e.message }; } } return { result: { step_results: res, step_errors: err } }; }
    return {};
  };
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', d => b += d); req.on('end', () => {
      if (!req.url.endsWith('/v2/pipeline')) { res.statusCode = req.url.endsWith('/v2') ? 200 : 404; return res.end(); }
      const results = JSON.parse(b).requests.map(r => { try { return { type: 'ok', response: { type: r.type, ...one(r) } }; } catch (e) { return { type: 'error', error: { message: e.message } }; } });
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ baton: null, base_url: null, results }));
    });
  });
  await new Promise(r => srv.listen(port, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${port}`, rows: () => { try { return db.prepare('SELECT * FROM nexus_state').all(); } catch { return []; } },
    set: (id, text, rev) => db.prepare('UPDATE nexus_state SET json_data = ?, revision = ? WHERE id = ?').run(text, rev, id), close: () => srv.close() };
};
