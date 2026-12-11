// Round 1324 own API helper: x-user header, sandbox mu_adm with invited made-up members (identity gate off in the throwaway copy only)
import fs from 'node:fs';
export const B = process.env.BASE;
export const SB = 'mu_adm';
export const call = async (method, path, body, user = 'mu_adm') => {
    const h = { 'Content-Type': 'application/json', 'x-user': user, 'x-sandbox-owner': SB };
    const r = await fetch(B + path, { method, headers: h, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = t; }
    return { s: r.status, j };
};
export const sbDb = () => JSON.parse(fs.readFileSync(process.env.SBFILE, 'utf8'));
export const ord = (id) => sbDb().orders.find(o => o.id === id);
export const ln = (id, n = 0) => (ord(id).items || [])[n];
export const pt = (id, pid, n = 0) => (ln(id, n).components || []).find(c => c && c.id === pid);
export const disp = (id, action, payload, user = 'mu_adm') => call('POST', `/api/v1/orders/${id}/dispatch-action`, { action, payload }, user);
export const lineEdit = (id, body, user = 'mu_proc', n = 0) => call('PUT', `/api/v1/orders/${id}/items/it-${id}-${n}`, body, user);
export const save = (id, items, user = 'mu_proc') => call('PUT', `/api/v1/orders/${id}`, { items }, user);
export const alter = (id, newQty, user = 'mu_plan', n = 0) => disp(id, 'alter-line-item-qty', { itemId: `it-${id}-${n}`, newQty, reason: 'made-up test' }, user);
export const results = [];
export const ck = (id, cond, info = '') => { results.push({ id, pass: Boolean(cond) }); console.log(`${cond ? 'PASS' : 'FAIL'} ${id}${cond ? '' : ' :: ' + String(typeof info === 'string' ? info : JSON.stringify(info)).slice(0, 300)}`); };
export const done = () => { const f = results.filter(r => !r.pass).length; console.log(`TOTAL ${results.length} PASS ${results.length - f} FAIL ${f}`); process.exitCode = f ? 1 : 0; };
export const isAr = (s) => typeof s === 'string' && /[؀-ۿ]/.test(s);
export const refused = (r, ...words) => r.s === 400 && typeof r.j === 'object' && isAr(r.j.errorAr) && words.every(w => String(r.j.error || '').includes(w)) && /Nothing was changed/.test(String(r.j.error || ''));
export const whole = (o) => { const bad = []; (o.items || []).forEach(it => { if (it && Number.isFinite(Number(it.alteredQty)) && !Number.isInteger(Number(it.alteredQty))) bad.push(it.alteredQty);
    (it && Array.isArray(it.components) ? it.components : []).forEach(c => { if (c && typeof c === 'object' && Number.isFinite(Number(c.quantity)) && !Number.isInteger(Number(c.quantity))) bad.push(c.quantity); }); }); return bad; };
export const short = (r) => ({ s: r.s, e: typeof r.j === 'object' && r.j ? String(r.j.error || '').slice(0, 160) : String(r.j).slice(0, 160) });
