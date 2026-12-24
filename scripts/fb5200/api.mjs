// FB5200 checks (R50 inventory opening balance + admin switches for the opening tabs; API on the made-up data of seed.mjs).
// Env: BASE (server), SECTION (A,B,C,D,E,F,G,H,V,P|all). One 'PASS FB51nn name' / 'FAIL FB51nn name: detail' line per check.
// Every section runs on its own fresh server (run.sh), so a section never depends on another.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
let B = process.env.BASE; const SEC = process.env.SECTION || 'all';
const req = async (m, p, b, u = 'adm1') => { const h = { 'content-type': 'application/json' }; if (u !== null) h['x-user'] = u; const r = await fetch(B + p, { method: m, headers: h, ...(b === undefined ? {} : { body: typeof b === 'string' ? b : JSON.stringify(b) }) }); const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = null; } return { s: r.status, j, t }; };
const J = (x) => String(JSON.stringify(x));
const OB = '/api/v1/inventory/opening-balance';
// t100: an opening line names its supplier (Sup Y of seed.mjs), unless the check sends its own
const add = (b, u = 'inv1') => req('POST', OB, b && typeof b === 'object' && !Array.isArray(b) ? { supplierId: 's1', ...b } : b, u);
const edit = (id, b, u = 'inv1') => req('PUT', `${OB}/${encodeURIComponent(id)}`, b, u);
const del = (id, u = 'inv1') => req('DELETE', `${OB}/${encodeURIComponent(id)}`, undefined, u);
const list = async (u = 'inv1') => (await req('GET', OB, undefined, u)).j || {};
const invRows = async () => { const r = await req('GET', '/api/v1/inventory'); return (r.j && (r.j.data || r.j)) || []; };
const row = async (sku) => (await invRows()).find(x => String(x.sku).toLowerCase() === String(sku).toLowerCase());
const invSnap = async () => J((await invRows()).map(({ quantityIncoming, ...x }) => x));
const P = (pn, q = 10, o = {}) => ({ partNumber: pn, description: 'made-up part ' + pn, cost: 20, price: 35, quantity: q, ...o });
const settingsRow = async () => { const r = await req('GET', '/api/v1/settings'); const l = (r.j && (r.j.data || r.j)) || []; return Array.isArray(l) ? l[0] || {} : l; };
const setFlags = async (flags, u = 'adm1') => { const s = await settingsRow(); const { emailConfig, openaiConfig, aiProvider, ledgerAccounts, claudeConfig, ...rest } = s; return req('PUT', '/api/v1/settings/' + (s.id || 'system_settings'), { ...rest, ...flags }, u); };
const finOpen = async (amount = 100, u = 'fin1') => { const r1 = await req('POST', '/api/v1/finance/opening-balances/review', { accountKey: 'BANK', amount, reason: 'made-up start cash' }, u); if (r1.s !== 200) return { s: r1.s, j: r1.j, step: 'review' }; const r2 = await req('POST', '/api/v1/finance/opening-balances/confirm', { reviewToken: r1.j.reviewToken, confirm: true }, u); return { s: r2.s, j: r2.j, step: 'confirm' }; };
const pos = async () => (await req('GET', '/api/v1/finance/position', undefined, 'fin1')).j || {};
const stockItem = (p, sku) => { for (const c of ((p.stock || {}).categories || [])) { const it = (c.items || []).find(i => i.sku === sku); if (it) return { cat: c.key, ...it }; } return null; };
const act = (oid, action, payload, u = 'adm1') => req('POST', `/api/v1/orders/${oid}/dispatch-action`, { action, payload }, u);
const take = (oid, itemId, inv, qty, u = 'plan1') => act(oid, 'add-component', { itemId, component: { description: inv.description, quantity: qty, unit: inv.unit, unitCost: inv.lastCost, taxPercent: 14, source: 'STOCK', inventoryItemId: inv.id, status: 'RESERVED' } }, u);
const err = (r) => String((r.j && r.j.error) || r.t || '').slice(0, 200);
let failed = 0;
const check = async (id, name, fn) => {
  const errs = []; const ok = (cond, msg) => { if (!cond) errs.push(msg); };
  try { await fn(ok); } catch (e) { errs.push('exception ' + (e && e.message)); }
  if (errs.length) { failed++; console.log(`FAIL ${id} ${name}: ${errs.slice(0, 4).join(' | ').slice(0, 700)}`); } else console.log(`PASS ${id} ${name}`);
};
const on = (s) => SEC === 'all' || SEC.split(',').includes(s);

if (on('A')) {
  let r1;
  await check('FB5200', 'A1 keeper adds a new part NP-1 (10 at cost 20, price 35): 201, Inventory row made with the part number, description, 10 on hand, cost 20, price 35, nothing reserved', async (ok) => {
    const before = (await invRows()).length;
    r1 = await add(P('NP-1'));
    ok(r1.s === 201, `add ${r1.s} ${err(r1)}`);
    const it = await row('NP-1');
    ok(it && it.description === 'made-up part NP-1' && it.quantityInStock === 10 && it.lastCost === 20 && it.sellingPrice === 35 && (it.quantityReserved || 0) === 0, `row ${J(it)}`);
    ok((await invRows()).length === before + 1, 'one new row');
    ok(r1.j && r1.j.createdPart === true, 'createdPart');
  });
  await check('FB5201', 'A2 the opening line carries the opening marker, who and when, and the line values', async (ok) => {
    const l = r1 && r1.j && r1.j.line;
    ok(l && l.opening === true && l.user === 'inv1' && !isNaN(Date.parse(l.date)) && l.partNumber === 'NP-1' && l.quantity === 10 && l.cost === 20 && l.price === 35 && /^obl_/.test(l.id), `line ${J(l)}`);
    const it = await row('NP-1');
    ok(Array.isArray(it.openingLots) && it.openingLots.length === 1 && it.openingLots[0].id === l.id, 'stored on the row');
  });
  await check('FB5202', 'A3 the opening list shows the line, its totals (1 line, 10 units, cost value 200) and that the keeper may edit', async (ok) => {
    const L = await list();
    ok((L.lines || []).length === 1 && L.lines[0].partNumber === 'NP-1' && L.lines[0].locked === false, `lines ${J(L.lines)}`);
    ok(L.totals && L.totals.lines === 1 && L.totals.quantity === 10 && L.totals.cost === 200, `totals ${J(L.totals)}`);
    ok(L.canEdit === true && L.visible === true && L.closed === false, `flags ${J([L.canEdit, L.visible, L.closed])}`);
  });
  await check('FB5203', 'A4 text numbers and spaces: " NP-2 " with cost "12.50", price "0", quantity "3" is stored as NP-2, 12.5, 0, 3, unit pcs', async (ok) => {
    const r = await add({ partNumber: ' NP-2 ', description: ' spacer ', cost: '12.50', price: '0', quantity: '3' });
    ok(r.s === 201, `add ${r.s} ${err(r)}`);
    const it = await row('NP-2');
    ok(it && it.sku === 'NP-2' && it.description === 'spacer' && it.lastCost === 12.5 && it.sellingPrice === 0 && it.quantityInStock === 3 && it.unit === 'pcs', `row ${J(it)}`);
  });
  await check('FB5204', 'A5 the row log names the opening (+10 of NP-1 from Sup Y at cost 20, price 35, on hand 0 -> 10) and the keeper', async (ok) => {
    const it = await row('NP-1');
    const lg = (it.logs || []).find(x => /Inventory opening balance: \+10 pcs of NP-1 from Sup Y at cost 20, price 35 \(on hand 0 -> 10\)/.test(x.message));
    ok(lg && lg.user === 'inv1', `logs ${J(it.logs)}`);
  });
  await check('FB5205', 'A6 management and an admin may also add (NP-3 by mgr1, NP-4 by adm1, unit box kept)', async (ok) => {
    const a = await add(P('NP-3', 2), 'mgr1'); const b = await add(P('NP-4', 1, { unit: 'box' }), 'adm1');
    ok(a.s === 201 && b.s === 201, `mgr ${a.s} ${err(a)} adm ${b.s} ${err(b)}`);
    ok((await row('NP-4')).unit === 'box', 'unit');
    ok((await list()).lines.length === 4, 'four lines');
  });
}

if (on('B')) {
  await check('FB5210', 'B1 opening on an existing part EX-100 (5 on hand, cost 10): +7 gives 12, no second row, the row keeps cost 10 and says so', async (ok) => {
    const before = (await invRows()).length;
    const r = await add({ partNumber: 'EX-100', description: 'bolt as counted', cost: 11, price: 18, quantity: 7 });
    ok(r.s === 201 && r.j.createdPart === false, `add ${r.s} ${err(r)}`);
    const it = await row('EX-100');
    ok(it.quantityInStock === 12 && it.lastCost === 10 && it.description === 'existing bolt', `row ${J([it.quantityInStock, it.lastCost, it.description])}`);
    ok((await invRows()).length === before, 'no new row');
    ok((r.j.notes || []).some(n => /keeps its cost 10/.test(n)), `notes ${J(r.j.notes)}`);
  });
  await check('FB5211', 'B2 the existing part had no price: the opening price 18 becomes its price; the line keeps cost 11 and the log names both', async (ok) => {
    const it = await row('EX-100');
    ok(it.sellingPrice === 18, `price ${it.sellingPrice}`);
    ok(it.openingLots[0].cost === 11 && it.openingLots[0].createdPart === false, `lot ${J(it.openingLots)}`);
    ok((it.logs || []).some(l => /on hand 5 -> 12/.test(l.message) && /keeps its cost 10/.test(l.message)), 'log');
  });
  await check('FB5212', 'B3 the part number is matched without case: "ex-200" (0 on hand, cost 0) gets 4 units and the opening cost 9 as its cost', async (ok) => {
    const r = await add({ partNumber: 'ex-200', description: 'nut', cost: 9, price: 12, quantity: 4 });
    ok(r.s === 201 && r.j.createdPart === false, `add ${r.s} ${err(r)}`);
    const it = await row('EX-200');
    ok(it.id === 'ex200' && it.quantityInStock === 4 && it.lastCost === 9, `row ${J(it)}`);
    ok(!(await invRows()).some(x => x.sku === 'ex-200'), 'no lower-case copy');
  });
  await check('FB5213', 'B4 opening on EX-300 (4 on hand, 2 reserved for orders): on hand 7, reserved still 2; the line shows locked (stock in use)', async (ok) => {
    const r = await add({ partNumber: 'EX-300', description: 'washer', cost: 3, price: 5, quantity: 3 });
    ok(r.s === 201, `add ${r.s} ${err(r)}`);
    const it = await row('EX-300');
    ok(it.quantityInStock === 7 && it.quantityReserved === 2, `row ${J([it.quantityInStock, it.quantityReserved])}`);
    ok(r.j.line.locked === true && /reserved/.test(r.j.line.lockReason || ''), `line ${J(r.j.line)}`);
  });
  await check('FB5214', 'B5 a second opening line for the same part (EX-100, or "Ex-100") is refused 409 and nothing changes', async (ok) => {
    const s0 = await invSnap();
    const a = await add({ partNumber: 'EX-100', description: 'again', cost: 1, price: 1, quantity: 1 });
    const b = await add({ partNumber: 'Ex-100', description: 'again', cost: 1, price: 1, quantity: 1 }, 'mgr1');
    ok(a.s === 409 && b.s === 409 && /already has an opening line/.test(err(a)), `${a.s} ${b.s} ${err(a)}`);
    ok((await invSnap()) === s0, 'inventory changed');
  });
}

if (on('C')) {
  const bad = [
    ['no part number', { description: 'x', cost: 1, price: 1, quantity: 1 }, /part number is required/],
    ['blank part number', { partNumber: '   ', description: 'x', cost: 1, price: 1, quantity: 1 }, /part number is required/],
    ['no description', { partNumber: 'V-1', cost: 1, price: 1, quantity: 1 }, /description is required/],
    ['negative cost', { partNumber: 'V-1', description: 'x', cost: -1, price: 1, quantity: 1 }, /cost must be/],
    ['text price', { partNumber: 'V-1', description: 'x', cost: 1, price: 'abc', quantity: 1 }, /price must be a number/],
    ['true as price', { partNumber: 'V-1', description: 'x', cost: 1, price: true, quantity: 1 }, /price must be a number/],
    ['quantity 0', { partNumber: 'V-1', description: 'x', cost: 1, price: 1, quantity: 0 }, /more than zero/],
    ['quantity -2', { partNumber: 'V-1', description: 'x', cost: 1, price: 1, quantity: -2 }, /quantity must be/],
    ['quantity 1.5', { partNumber: 'V-1', description: 'x', cost: 1, price: 1, quantity: 1.5 }, /whole number/],
    ['cost 3 decimals', { partNumber: 'V-1', description: 'x', cost: 1.234, price: 1, quantity: 1 }, /more than 2 decimals/],
    ['part number object', { partNumber: { a: 1 }, description: 'x', cost: 1, price: 1, quantity: 1 }, /must be text/],
    ['part number 101 chars', { partNumber: 'P'.repeat(101), description: 'x', cost: 1, price: 1, quantity: 1 }, /longer than 100/],
    ['cost 1e3 text', { partNumber: 'V-1', description: 'x', cost: '1e3', price: 1, quantity: 1 }, /cost must be a number/],
    ['body is a list', [1, 2], /send the part number/],
  ];
  const run = async (ok, from, to) => {
    const s0 = await invSnap();
    for (const [n, b, re] of bad.slice(from, to)) { const r = await add(b); ok(r.s === 400 && re.test(err(r)), `${n}: ${r.s} ${err(r)}`); }
    ok((await invSnap()) === s0, 'inventory changed');
    ok(((await list()).lines || []).length === 0, 'a line was stored');
  };
  await check('FB5220', 'C1 part number missing or blank, or description missing: 400 with a clear text, nothing stored', async (ok) => run(ok, 0, 3));
  await check('FB5221', 'C2 cost below zero or with 3 decimals, or written 1e3: 400, nothing stored', async (ok) => { await run(ok, 3, 4); await run(ok, 9, 10); await run(ok, 12, 13); });
  await check('FB5222', 'C3 price as text "abc" or true: 400 "price must be a number", nothing stored', async (ok) => run(ok, 4, 6));
  await check('FB5223', 'C4 quantity 0, -2 or 1.5 (whole units only): 400, nothing stored', async (ok) => run(ok, 6, 9));
  await check('FB5224', 'C5 part number as an object or over 100 characters, or a list as the body: 400, nothing stored', async (ok) => { await run(ok, 10, 12); await run(ok, 13, 14); });
  await check('FB5225', 'C6 edit with a bad value (quantity 0, cost "x") or an unknown line: 400 / 404 and the line is unchanged', async (ok) => {
    const a = await add(P('V-OK', 5)); ok(a.s === 201, 'setup');
    const id = a.j.line.id; const s0 = await invSnap();
    const e1 = await edit(id, { quantity: 0 }); const e2 = await edit(id, { cost: 'x' }); const e3 = await edit('obl_nope', { quantity: 2 }); const e4 = await del('obl_nope'); const e5 = await edit(id, {});
    ok(e1.s === 400 && e2.s === 400 && e3.s === 404 && e4.s === 404 && e5.s === 400, `${e1.s} ${e2.s} ${e3.s} ${e4.s} ${e5.s}`);
    ok((await invSnap()) === s0, 'changed');
  });
}

if (on('D')) {
  await check('FB5230', 'D1 sales, crm and warehouse users may not add: 403, nothing stored', async (ok) => {
    const s0 = await invSnap();
    for (const u of ['sales1', 'crm1', 'wh1']) { const r = await add(P('R-' + u), u); ok(r.s === 403 && /inventory roles/.test(err(r)), `${u} ${r.s} ${err(r)}`); }
    ok((await invSnap()) === s0, 'changed');
  });
  await check('FB5231', 'D2 finance may read the list but not add, edit or remove (403)', async (ok) => {
    const a = await add(P('R-F', 2)); ok(a.s === 201, 'setup');
    const g = await req('GET', OB, undefined, 'fin1'); ok(g.s === 200 && (g.j.lines || []).length === 1 && g.j.canEdit === false, `get ${g.s} ${J(g.j && g.j.canEdit)}`);
    const p = await add(P('R-F2'), 'fin1'); const e = await edit(a.j.line.id, { quantity: 3 }, 'fin1'); const d = await del(a.j.line.id, 'fin1');
    ok(p.s === 403 && e.s === 403 && d.s === 403, `${p.s} ${e.s} ${d.s}`);
    ok((await row('R-F')).quantityInStock === 2, 'changed');
  });
  await check('FB5232', 'D3 (sign-in gate off, as in this runner) a user whose only inventory role comes from his group (grp1, group Store team) may add, edit and remove; with the sign-in gate on this group-only role is refused (older behaviour, board item)', async (ok) => {
    const a = await add(P('R-G', 4), 'grp1'); ok(a.s === 201, `add ${a.s} ${err(a)}`);
    const e = await edit(a.j.line.id, { quantity: 6 }, 'grp1'); ok(e.s === 200 && (await row('R-G')).quantityInStock === 6, `edit ${e.s}`);
    const d = await del(a.j.line.id, 'grp1'); ok(d.s === 200 && (await row('R-G')).quantityInStock === 0, `del ${d.s}`);
  });
  await check('FB5233', 'D4 an admin through a group (grpadm, group Admins) may add', async (ok) => {
    const a = await add(P('R-GA', 1), 'grpadm'); ok(a.s === 201, `add ${a.s} ${err(a)}`);
  });
  await check('FB5234', 'D5 no user name (401 / 403) or an unknown user (403): list and add refused', async (ok) => {
    const s0 = await invSnap();
    const a = await req('POST', OB, P('R-N'), null); const b = await add(P('R-U'), 'ghost9'); const c = await req('GET', OB, undefined, 'ghost9'); const d = await req('GET', OB, undefined, 'sales1');
    ok([401, 403].includes(a.s) && b.s === 403 && c.s === 403 && d.s === 403, `${a.s} ${b.s} ${c.s} ${d.s}`);
    ok((await invSnap()) === s0, 'changed');
  });
  await check('FB5235', 'D6 when Settings maps the Inventory screen to warehouse, wh1 may add and inv1 may not', async (ok) => {
    const s = await settingsRow();
    const w = await setFlags({ roleMappings: { ...(s.roleMappings || {}), inventory: ['warehouse'] } }); ok(w.s === 200, `settings ${w.s} ${err(w)}`);
    const a = await add(P('R-W', 1), 'wh1'); const b = await add(P('R-I', 1), 'inv1');
    ok(a.s === 201 && b.s === 403, `wh1 ${a.s} ${err(a)} inv1 ${b.s}`);
  });
}

if (on('E')) {
  await check('FB5240', 'E1 edit before use: NP-E quantity 10 -> 6 lowers on hand to 6; the line keeps who entered it and records who edited', async (ok) => {
    const a = await add(P('NP-E', 10)); ok(a.s === 201, 'setup');
    const e = await edit(a.j.line.id, { quantity: 6 }, 'mgr1'); ok(e.s === 200, `edit ${e.s} ${err(e)}`);
    const it = await row('NP-E');
    ok(it.quantityInStock === 6 && it.openingLots[0].quantity === 6 && it.openingLots[0].user === 'inv1' && it.openingLots[0].editedBy === 'mgr1' && it.openingLots[0].edits === 1, `row ${J(it)}`);
    ok((it.logs || []).some(l => /quantity 10 -> 6 \(on hand 10 -> 6\)/.test(l.message) && l.user === 'mgr1'), 'log');
  });
  await check('FB5241', 'E2 edit cost, price and description of a part the opening created: the Inventory row follows (cost 25, price 40)', async (ok) => {
    const a = await add(P('NP-F', 3)); const e = await edit(a.j.line.id, { cost: 25, price: 40, description: 'renamed part' });
    ok(e.s === 200, `edit ${e.s} ${err(e)}`);
    const it = await row('NP-F'); ok(it.lastCost === 25 && it.sellingPrice === 40 && it.description === 'renamed part', `row ${J(it)}`);
  });
  await check('FB5242', 'E3 edit cost of a line on a part that existed before (EX-100): the line changes, the row keeps cost 10 and description', async (ok) => {
    const a = await add({ partNumber: 'EX-100', description: 'bolt', cost: 11, price: 15, quantity: 2 });
    const e = await edit(a.j.line.id, { cost: 30, quantity: 4 });
    ok(e.s === 200, `edit ${e.s} ${err(e)}`);
    const it = await row('EX-100'); ok(it.lastCost === 10 && it.description === 'existing bolt' && it.quantityInStock === 9 && it.openingLots[0].cost === 30, `row ${J(it)}`);
  });
  await check('FB5243', 'E4 the part number of a line is not changed (400) and nothing moves', async (ok) => {
    const a = await add(P('NP-G', 2)); const s0 = await invSnap();
    const e = await edit(a.j.line.id, { partNumber: 'NP-X', quantity: 5 });
    ok(e.s === 400 && /part number of an opening line is not changed/.test(err(e)), `${e.s} ${err(e)}`);
    ok((await invSnap()) === s0, 'changed');
  });
  await check('FB5244', 'E5 remove before use: NP-H line gone, on hand back to 0, the row stays with the removal in its log', async (ok) => {
    const a = await add(P('NP-H', 8)); const d = await del(a.j.line.id);
    ok(d.s === 200, `del ${d.s} ${err(d)}`);
    const it = await row('NP-H'); ok(it && it.quantityInStock === 0 && (it.openingLots || []).length === 0, `row ${J(it)}`);
    ok((it.logs || []).some(l => /opening line of NP-H removed: -8 \(on hand 8 -> 0\)/.test(l.message)), 'log');
    ok(!((await list()).lines || []).some(l => l.partNumber === 'NP-H'), 'still listed');
    const again = await add(P('NP-H', 2)); ok(again.s === 201 && (await row('NP-H')).quantityInStock === 2, 'add again after removal');
  });
  await check('FB5245', 'E6 after stock moved out (Inventory adjust -1) the line is locked: edit and remove refused 409, nothing changes', async (ok) => {
    const a = await add(P('NP-K', 5)); const it0 = await row('NP-K');
    const adj = await req('POST', '/api/v1/inventory/adjust', { id: it0.id, delta: -1, reason: 'made-up breakage' }); ok(adj.s === 200, `adjust ${adj.s}`);
    const s0 = await invSnap();
    const e = await edit(a.j.line.id, { quantity: 9 }); const d = await del(a.j.line.id);
    ok(e.s === 409 && d.s === 409 && /stock moved out/.test(err(e)), `${e.s} ${d.s} ${err(e)}`);
    ok((await invSnap()) === s0, 'changed');
  });
  await check('FB5246', 'E7 the opening line cannot be written through the plain Inventory save: PUT with other openingLots and POST with openingLots are ignored', async (ok) => {
    const a = await add(P('NP-L', 3)); const it = await row('NP-L');
    const p = await req('PUT', '/api/v1/inventory/' + it.id, { ...it, openingLots: [{ id: 'obl_fake', partNumber: 'NP-L', quantity: 999 }], openingBaseline: 999 });
    ok(p.s === 200, `put ${p.s} ${err(p)}`);
    const it2 = await row('NP-L'); ok(it2.openingLots.length === 1 && it2.openingLots[0].id === a.j.line.id && it2.openingBaseline === 3, `row ${J(it2.openingLots)}`);
    const n = await req('POST', '/api/v1/inventory', { sku: 'NP-M', description: 'plain', quantityInStock: 1, supplierId: 's1', unit: 'pcs', lastCost: 1, category: 'Mechanical', openingLots: [{ id: 'obl_fake2', quantity: 5 }] });
    ok(n.s === 200 || n.s === 201, `post ${n.s}`);
    const it3 = await row('NP-M'); ok(it3 && it3.openingLots === undefined, `row ${J(it3)}`);
    ok(!((await list()).lines || []).some(l => l.id === 'obl_fake' || l.id === 'obl_fake2'), 'fake line listed');
  });
}

if (on('F')) {
  let line, inv;
  await check('FB5250', 'F1 opening stock is taken by a Technical Review stock take: NP-S 10 on hand, 4 taken for order ORD-M1 -> reserved 4, part RESERVED from stock', async (ok) => {
    const a = await add(P('NP-S', 10)); ok(a.s === 201, 'setup'); line = a.j.line; inv = await row('NP-S');
    const t = await take('om1', 'im1', inv, 4); ok(t.s === 200, `take ${t.s} ${err(t)}`);
    const it = await row('NP-S'); ok(it.quantityInStock === 10 && it.quantityReserved === 4, `row ${J([it.quantityInStock, it.quantityReserved])}`);
    const o = (await req('GET', '/api/v1/orders/om1')).j; const od = (o && (o.data || o)) || {};
    const c = ((od.items || [])[0] || {}).components || []; ok(c.some(x => x.inventoryItemId === inv.id && x.source === 'STOCK' && x.status === 'RESERVED' && x.quantity === 4), `comps ${J(c)}`);
  });
  await check('FB5251', 'F2 the opening line now shows locked, naming order ORD-M1', async (ok) => {
    const l = ((await list()).lines || []).find(x => x.id === line.id);
    ok(l && l.locked === true && /ORD-M1/.test(l.lockReason || ''), `line ${J(l)}`);
  });
  await check('FB5252', 'F3 edit and remove of that line are refused 409 and nothing changes (on hand 10, reserved 4)', async (ok) => {
    const s0 = await invSnap();
    const e = await edit(line.id, { quantity: 2 }); const d = await del(line.id); const e2 = await edit(line.id, { cost: 1 }, 'adm1');
    ok(e.s === 409 && d.s === 409 && e2.s === 409 && /taken by order ORD-M1/.test(err(e)), `${e.s} ${d.s} ${e2.s} ${err(e)}`);
    ok((await invSnap()) === s0, 'changed');
  });
  await check('FB5253', 'F4 a second take for ORD-M2 above what is free (7 of 6 free) is refused by the normal stock check; 6 is taken', async (ok) => {
    const t1 = await take('om2', 'im2', inv, 7); ok(t1.s !== 200 && /Insufficient stock/.test(err(t1)), `over ${t1.s} ${err(t1)}`);
    const t2 = await take('om2', 'im2', inv, 6); ok(t2.s === 200, `take ${t2.s} ${err(t2)}`);
    const it = await row('NP-S'); ok(it.quantityReserved === 10, `reserved ${it.quantityReserved}`);
  });
  await check('FB5254', 'F5 an untouched opening line (NP-T) stays editable beside the used one; after its stock is taken it locks too', async (ok) => {
    const a = await add(P('NP-T', 3)); const it = await row('NP-T');
    const L1 = ((await list()).lines || []).find(x => x.id === a.j.line.id); ok(L1 && L1.locked === false, 'unlocked first');
    const t = await take('om3', 'im3', it, 1); ok(t.s === 200, `take ${t.s} ${err(t)}`);
    const L2 = ((await list()).lines || []).find(x => x.id === a.j.line.id); ok(L2 && L2.locked === true, `line ${J(L2)}`);
  });
}

if (on('G')) {
  await check('FB5260', 'G1 Finance > Balances & Stock Value lists the opening part as free stock at cost (NP-V 10 x 20 = 200) and the on-hand total rises by 200', async (ok) => {
    const p0 = await pos(); const t0 = (p0.stock || {}).totalOnHand;
    const a = await add(P('NP-V', 10)); ok(a.s === 201, 'setup');
    const p1 = await pos(); const si = stockItem(p1, 'NP-V');
    ok(si && si.cat === 'components_free' && si.quantity === 10 && si.value === 200, `stock ${J(si)}`);
    ok(Math.round((p1.stock.totalOnHand - t0) * 100) === 20000, `total ${t0} -> ${p1.stock.totalOnHand}`);
  });
  await check('FB5261', 'G2 no money moves: ledger, supplier payments and the Cash / Bank balance are unchanged after openings, an edit and a removal', async (ok) => {
    const l0 = J((await req('GET', '/api/v1/ledger')).j); const sp0 = J((await req('GET', '/api/v1/supplierPayments')).j);
    const bank0 = ((await pos()).accounts || []).find(x => x.key === 'BANK');
    const a = await add(P('NP-W', 4)); await edit(a.j.line.id, { quantity: 5, cost: 7 }); const b = await add(P('NP-W2', 1)); await del(b.j.line.id);
    ok(J((await req('GET', '/api/v1/ledger')).j) === l0, 'ledger changed');
    ok(J((await req('GET', '/api/v1/supplierPayments')).j) === sp0, 'supplier payments changed');
    const bank1 = ((await pos()).accounts || []).find(x => x.key === 'BANK'); ok(J(bank0) === J(bank1), `bank ${J(bank0)} ${J(bank1)}`);
  });
  await check('FB5262', 'G3 customer and supplier balances are untouched (receivables, payables and the customer record the same)', async (ok) => {
    const ar0 = J((await req('GET', '/api/v1/ar', undefined, 'fin1')).j); const ap0 = J((await req('GET', '/api/v1/ap', undefined, 'fin1')).j); const c0 = J((await req('GET', '/api/v1/customers/c1')).j);
    await add(P('NP-X', 6));
    ok(J((await req('GET', '/api/v1/ar', undefined, 'fin1')).j) === ar0, 'AR changed');
    ok(J((await req('GET', '/api/v1/ap', undefined, 'fin1')).j) === ap0, 'AP changed');
    ok(J((await req('GET', '/api/v1/customers/c1')).j) === c0, 'customer changed');
  });
  await check('FB5263', 'G4 the Inventory list shows the opening part with its stock, cost and price and an opening marker on its row', async (ok) => {
    await add(P('NP-Y', 9, { cost: 4, price: 6 }));
    const it = await row('NP-Y'); ok(it && it.quantityInStock === 9 && it.lastCost === 4 && it.sellingPrice === 6 && it.openingLots[0].opening === undefined && it.openingLots.length === 1 && it.quantityIncoming === 0, `row ${J(it)}`);
    const L = ((await list()).lines || []).find(x => x.partNumber === 'NP-Y'); ok(L && L.opening === true && L.onHand === 9 && L.itemCost === 4 && L.itemPrice === 6, `line ${J(L)}`);
  });
  await check('FB5264', 'G5 the finance opening balances list (ledger OPENING entries) stays empty: an inventory opening is no finance opening', async (ok) => {
    await add(P('NP-Z', 1));
    const r = await req('GET', '/api/v1/finance/opening-balances', undefined, 'fin1'); ok(r.s === 200 && Array.isArray(r.j) && r.j.length === 0, `${r.s} ${J(r.j)}`);
  });
}

if (on('H')) {
  let line;
  await check('FB5270', 'H1 the admin closes the inventory opening balance in Settings: the list says closed, nobody may edit; the Settings log names it', async (ok) => {
    const a = await add(P('NP-C', 5)); line = a.j.line; ok(a.s === 201, 'setup');
    const w = await setFlags({ inventoryOpeningClosed: true }); ok(w.s === 200, `settings ${w.s} ${err(w)}`);
    const L = await list(); ok(L.closed === true && L.canEdit === false && L.lines.length === 1, `list ${J([L.closed, L.canEdit])}`);
    const s = await settingsRow(); ok((s.logs || []).some(l => /Inventory opening balance closed by adm1/.test(l.message)), `logs ${J((s.logs || []).slice(-2))}`);
  });
  await check('FB5271', 'H2 while closed: add, edit and remove are refused 409 for the keeper, management and the admin; nothing changes', async (ok) => {
    const s0 = await invSnap();
    for (const u of ['inv1', 'mgr1', 'adm1']) {
      const a = await add(P('NP-C2'), u); const e = await edit(line.id, { quantity: 1 }, u); const d = await del(line.id, u);
      ok(a.s === 409 && e.s === 409 && d.s === 409 && /closed by the administrator/.test(err(a)), `${u} ${a.s} ${e.s} ${d.s}`);
    }
    ok((await invSnap()) === s0, 'changed');
  });
  await check('FB5272', 'H3 the keeper, management and finance cannot close or reopen it (Settings save 403), the flag stays', async (ok) => {
    for (const u of ['inv1', 'mgr1', 'fin1']) { const w = await setFlags({ inventoryOpeningClosed: false }, u); ok(w.s === 403, `${u} ${w.s}`); }
    ok((await list()).closed === true, 'reopened');
  });
  await check('FB5273', 'H4 the stock of the closed opening stays usable: a stock take of 2 for ORD-M1 works', async (ok) => {
    const it = await row('NP-C'); const t = await take('om1', 'im1', it, 2); ok(t.s === 200, `take ${t.s} ${err(t)}`);
    ok((await row('NP-C')).quantityReserved === 2, 'reserved');
  });
  await check('FB5274', 'H5 the admin reopens it: the keeper may add again (NP-C3); the Settings log names the reopening', async (ok) => {
    const w = await setFlags({ inventoryOpeningClosed: false }); ok(w.s === 200, `settings ${w.s}`);
    const a = await add(P('NP-C3', 1)); ok(a.s === 201, `add ${a.s} ${err(a)}`);
    const s = await settingsRow(); ok((s.logs || []).some(l => /Inventory opening balance open by adm1/.test(l.message)), 'log');
  });
}

if (on('V')) {
  await check('FB5280', 'V1 default (switches never saved): both opening tabs shown; the keeper adds a part and finance books an opening on Cash / Bank', async (ok) => {
    const s = await settingsRow(); ok(s.showFinanceOpeningTab === undefined && s.showInventoryOpeningTab === undefined, 'flags stored');
    ok((await list()).visible === true, 'inventory visible');
    const a = await add(P('VS-1', 2)); ok(a.s === 201, `add ${a.s}`);
    const f = await finOpen(100); ok(f.s === 200, `finance ${f.step} ${f.s} ${J(f.j)}`);
  });
  await check('FB5281', 'V2 the admin hides only the inventory tab: inventory add / edit / remove refused 403 "hidden", finance opening still works', async (ok) => {
    const a = await add(P('VS-2', 2)); ok(a.s === 201, 'setup');
    const w = await setFlags({ showInventoryOpeningTab: false }); ok(w.s === 200, `settings ${w.s} ${err(w)}`);
    const s0 = await invSnap();
    const p = await add(P('VS-3')); const e = await edit(a.j.line.id, { quantity: 1 }); const d = await del(a.j.line.id, 'adm1');
    ok(p.s === 403 && e.s === 403 && d.s === 403 && /hidden by the administrator/.test(err(p)), `${p.s} ${e.s} ${d.s} ${err(p)}`);
    ok((await invSnap()) === s0, 'changed');
    ok((await list()).visible === false, 'visible flag');
    const f = await finOpen(50); ok(f.s === 200, `finance ${f.step} ${f.s}`);
  });
  await check('FB5282', 'V3 the admin hides both: the finance review and confirm are refused 403 "hidden" too, no ledger entry is written', async (ok) => {
    const r1 = await req('POST', '/api/v1/finance/opening-balances/review', { accountKey: 'BANK', amount: 10, reason: 'made-up start cash' }, 'fin1'); ok(r1.s === 200, 'review before');
    const w = await setFlags({ showFinanceOpeningTab: false, showInventoryOpeningTab: false }); ok(w.s === 200, `settings ${w.s}`);
    const l0 = J((await req('GET', '/api/v1/ledger')).j);
    const c = await req('POST', '/api/v1/finance/opening-balances/confirm', { reviewToken: r1.j.reviewToken, confirm: true }, 'fin1');
    const r2 = await req('POST', '/api/v1/finance/opening-balances/review', { accountKey: 'BANK', amount: 10, reason: 'made-up start cash' }, 'fin1');
    ok(c.s === 403 && r2.s === 403 && /hidden by the administrator/.test(err(c)), `${c.s} ${r2.s} ${err(c)}`);
    ok(J((await req('GET', '/api/v1/ledger')).j) === l0, 'ledger changed');
  });
  await check('FB5283', 'V4 hidden data stays and keeps working: the inventory lines still listed, the finance openings still listed and in Cash / Bank, the stock value still counts them', async (ok) => {
    const L = await list(); ok((L.lines || []).length === 2, `lines ${(L.lines || []).length}`);
    const fo = await req('GET', '/api/v1/finance/opening-balances', undefined, 'fin1'); ok(fo.s === 200 && fo.j.length === 2, `fin list ${fo.s} ${J(fo.j && fo.j.length)}`);
    const p = await pos(); const bank = (p.accounts || []).find(x => x.key === 'BANK'); ok(bank && bank.openingTotal === 150, `bank ${J(bank)}`);
    ok(stockItem(p, 'VS-1') && stockItem(p, 'VS-2'), 'stock value');
  });
  await check('FB5284', 'V5 the keeper, management and finance cannot change the switches (Settings save 403), the switches stay hidden', async (ok) => {
    for (const u of ['inv1', 'mgr1', 'fin1']) { const w = await setFlags({ showFinanceOpeningTab: true, showInventoryOpeningTab: true }, u); ok(w.s === 403, `${u} ${w.s}`); }
    const s = await settingsRow(); ok(s.showFinanceOpeningTab === false && s.showInventoryOpeningTab === false, 'changed');
  });
  await check('FB5285', 'V6 the admin shows only the finance tab again: finance works, inventory still refused; the Settings log names each change', async (ok) => {
    const w = await setFlags({ showFinanceOpeningTab: true }); ok(w.s === 200, `settings ${w.s}`);
    const f = await finOpen(5); ok(f.s === 200, `finance ${f.s}`);
    const a = await add(P('VS-4')); ok(a.s === 403, `inv ${a.s}`);
    const s = await settingsRow(); const msgs = (s.logs || []).map(l => l.message).join(' | ');
    ok(/Inventory opening balance tab hidden by adm1/.test(msgs) && /Finance opening balance tab hidden by adm1/.test(msgs) && /Finance opening balance tab shown by adm1/.test(msgs), msgs.slice(-300));
  });
  await check('FB5286', 'V7 the admin shows the inventory tab again: the keeper adds, edits and removes as before', async (ok) => {
    const w = await setFlags({ showInventoryOpeningTab: true }); ok(w.s === 200, `settings ${w.s}`);
    const a = await add(P('VS-5', 3)); const e = await edit(a.j.line.id, { quantity: 4 }); const d = await del(a.j.line.id);
    ok(a.s === 201 && e.s === 200 && d.s === 200, `${a.s} ${e.s} ${d.s}`);
    ok((await list()).visible === true, 'visible');
  });
}

if (on('P')) {
  const restart = async () => {
    process.kill(Number(process.env.SERVER_PID), 'SIGTERM');
    await new Promise(r => setTimeout(r, 1500));
    const env = { PATH: '/usr/bin:/bin', HOME: process.env.OUT_DIR, PORT: process.env.PORT, DB_PATH: process.env.DB_PATH, UPLOADS_PATH: process.env.UPLOADS_PATH, TURSO_ENABLED: '0' };
    const out = fs.openSync(process.env.OUT_DIR + '/server2.log', 'a');
    const ch = spawn(process.env.NODE, ['server.js'], { cwd: process.env.APP_DIR, env, stdio: ['ignore', out, out], detached: false });
    fs.writeFileSync(process.env.OUT_DIR + '/server2.pid', String(ch.pid));
    for (let i = 0; i < 80; i++) { try { const r = await fetch(B + '/api/health'); if (r.ok) return true; } catch {} await new Promise(r => setTimeout(r, 500)); }
    return false;
  };
  let a, b, t, before;
  a = await add(P('PS-1', 6)); b = await add({ partNumber: 'EX-100', description: 'bolt', cost: 11, price: 15, quantity: 3 });
  await edit(a.j.line.id, { quantity: 8, price: 44 }, 'mgr1');
  t = await add(P('PS-2', 5)); const it2 = await row('PS-2'); await take('om1', 'im1', it2, 2);
  await setFlags({ inventoryOpeningClosed: true, showFinanceOpeningTab: false });
  before = { list: J((await list()).lines), rows: await invSnap() };
  const up = await restart();
  await check('FB5290', 'P1 after a server restart the opening lines are the same (ids, values, who / when, the edit)', async (ok) => {
    ok(up, 'server did not come back');
    const L = await list(); ok(J(L.lines) === before.list, 'lines differ');
    const l = L.lines.find(x => x.id === a.j.line.id); ok(l && l.quantity === 8 && l.price === 44 && l.editedBy === 'mgr1' && l.user === 'inv1', `line ${J(l)}`);
  });
  await check('FB5291', 'P2 after the restart the Inventory rows are the same (PS-1 8 on hand, EX-100 8 on hand cost 10, logs kept)', async (ok) => {
    ok((await invSnap()) === before.rows, 'rows differ');
    const r1 = await row('PS-1'); const r2 = await row('EX-100');
    ok(r1.quantityInStock === 8 && r2.quantityInStock === 8 && r2.lastCost === 10 && (r1.logs || []).some(x => /Inventory opening/.test(x.message)), `rows ${J([r1.quantityInStock, r2.quantityInStock, r2.lastCost])}`);
  });
  await check('FB5292', 'P3 after the restart the used line (PS-2, taken by ORD-M1) is still locked', async (ok) => {
    const l = ((await list()).lines || []).find(x => x.id === t.j.line.id); ok(l && l.locked === true && /ORD-M1/.test(l.lockReason || ''), `line ${J(l)}`);
  });
  await check('FB5293', 'P4 after the restart the switches hold: inventory opening closed (409), finance tab hidden (403)', async (ok) => {
    const x = await add(P('PS-3')); ok(x.s === 409, `inv ${x.s}`);
    const f = await finOpen(5); ok(f.s === 403, `fin ${f.s}`);
    const L = await list(); ok(L.closed === true && L.visible === true, 'flags');
  });
  await check('FB5294', 'P5 after the restart the admin reopens and the keeper edits the PS-1 line (8 -> 9); a second restart keeps it', async (ok) => {
    await setFlags({ inventoryOpeningClosed: false });
    const e = await edit(a.j.line.id, { quantity: 9 }); ok(e.s === 200, `edit ${e.s} ${err(e)}`);
    const up2 = await (async () => { process.env.SERVER_PID = fs.readFileSync(process.env.OUT_DIR + '/server2.pid', 'utf8').trim(); return restart(); })();
    ok(up2, 'second restart');
    ok((await row('PS-1')).quantityInStock === 9, 'stock');
  });
}
process.exit(failed ? 1 : 0);
