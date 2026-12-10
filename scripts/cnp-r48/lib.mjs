// own API helper: x-user header, sandbox mu_adm with invited made-up members (identity gate off in the throwaway copy only)
import fs from 'node:fs';
export const B = process.env.BASE;
export const SB = process.env.SB === '0' ? '' : 'mu_adm';
export const call = async (method, path, body, user = 'mu_fin') => {
  const h = { 'Content-Type': 'application/json' }; if (user) h['x-user'] = user; if (SB && user) h['x-sandbox-owner'] = SB;
  const r = await fetch(B + path, { method, headers: h, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = t; }
  return { s: r.status, j };
};
export const sbDb = () => JSON.parse(fs.readFileSync(process.env.SBFILE, 'utf8'));
export const results = [];
export const ck = (id, cond, info = '') => { results.push({ id, pass: Boolean(cond) }); console.log(`${cond ? 'PASS' : 'FAIL'} ${id}${cond ? '' : ' :: ' + String(typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 400)}`); };
export const done = () => { const f = results.filter(r => !r.pass).length; console.log(`TOTAL ${results.length} PASS ${results.length - f} FAIL ${f}`); process.exitCode = f ? 1 : 0; };
export const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
export const near = (a, b) => Math.abs(Number(a) - Number(b)) < 0.005;
