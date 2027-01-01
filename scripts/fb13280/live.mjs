// node live.mjs <tree> <port> [filter]: FB13280, units taken from a stock order's contract (t157 group 1, money). CH=k/n runs one part. Made-up data; the units are taken by the app's own actions.
// giveIdLink: a new id and no link is a new part of the order; the units went back to the stock order. Kind T: only the money is judged.
// Nothing may be owed for the units of a contract (kind O); units of a bought part (kind T) stay owed to s1 as before. The units are never in two places.
import path from 'node:path'; import fs from 'node:fs'; import { mk, part, line, order, J } from './srv.mjs';
const S = await mk(path.resolve(process.argv[2]), Number(process.argv[3])), O = 'OUTSOURCING', M = 'MANUFACTURING', T = 'TRADING', V = process.env.V;
const LINK = ['allocatedFromStockOrderId', 'allocatedFromStockOrderRef', 'allocatedFromStockCompId', 'allocatedFromStockItemId'];
const sup = (id, name) => (e) => { if (id) e.supplierId = id; if (name) e.supplierName = name; }, dropLink = (e) => LINK.forEach(f => { delete e[f]; });
const E = { nothing: () => {}, supId: sup('s1'), supName: sup('', 'Alpha'), supBoth: sup('s1', 'Alpha'), sup2: sup('s2', 'Beta'), supBlank: (e) => { e.supplierId = ''; e.supplierName = ''; }, supNone: (e) => { delete e.supplierId; delete e.supplierName; },
 supNoMark: (e) => { sup('s1', 'Alpha')(e); delete e.issuedPoNumber; }, mark: (e) => { e.issuedPoNumber = 'PO-Y'; }, noMark: (e) => { delete e.issuedPoNumber; }, markAndPo: (e) => { e.issuedPoNumber = e.poNumber = 'PO-X'; },
 po: (e) => { e.poNumber = 'PO-X'; }, noPo: (e) => { delete e.poNumber; }, poNull: (e) => { e.poNumber = null; }, poBlank: (e) => { e.poNumber = ''; }, poSup: (e) => { e.poNumber = 'PO-X'; sup('s1', 'Alpha')(e); }, group: (e) => { e.sendPoId = 'G-9'; },
 ordered: (e) => { e.status = 'ORDERED'; }, back: (e) => { e.status = 'PENDING_OFFER'; }, source: (e) => { e.source = 'STOCK'; },
 link: dropLink, linkPo: (e) => { dropLink(e); e.poNumber = 'PO-X'; }, linkNoPo: (e) => { dropLink(e); delete e.poNumber; }, linkOther: (e) => { e.allocatedFromStockOrderId = 'S-none'; }, linkPart: (e) => { e.allocatedFromStockCompId = 'x'; }, linkRef: (e) => { e.allocatedFromStockOrderRef = 'other'; }, linkOne: (e) => { delete e.allocatedFromStockOrderId; }, linkOtherPo: (e) => { e.allocatedFromStockOrderId = 'S-none'; e.poNumber = 'PO-X'; },
 rename: (e) => { e.description = 'other'; }, renamePo: (e) => { e.description = 'other'; e.poNumber = 'PO-X'; }, renameLink: (e) => { e.description = 'other'; dropLink(e); }, giveId: (e) => { e.id = 'new' + Math.random(); }, giveIdPo: (e) => { e.id = 'new' + Math.random(); e.poNumber = 'PO-X'; }, giveIdLink: (e) => { e.id = 'new' + Math.random(); dropLink(e); }, move: 'move', movePo: 'movePo', swap: 'swap', twoPo: 'twoPo' };
const jobs = []; const only = new RegExp(process.argv[4] || '.');
for (const kind of ['O', 'T']) for (const t of [O, M, T]) for (const st of ['waiting', 'started']) for (const id of ['id', 'noid']) for (const way of ['order', 'line', 'update']) for (const e in E) {
 if (/^giveId/.test(e) && id === 'id') continue; if (way === 'update' && (id === 'noid' || typeof E[e] === 'string')) continue; if (typeof E[e] === 'string' && way === 'line' && /^move/.test(e)) continue; if (kind === 'T' && st === 'started') continue;
 const k = `${kind} ${t.slice(0, 3)} ${st} ${id} ${way} ${e}`; if (only.test(k)) jobs.push({ kind, t, st, id, way, e, k }); }
{ const [k, m] = (process.env.CH || '0/1').split('/').map(Number); jobs.splice(0, jobs.length, ...jobs.filter((_, x) => x % m === k)); }
let n = 0, bad = 0; const sum = {};
for (let a = 0; a < jobs.length; a += 60) { const js = jobs.slice(a, a + 60); await S.run(js.flatMap((j, i) => [
  order('S' + i, [line('T', j.kind === 'O' ? O : T, [part('a' + i, { status: 'AWARDED', awardId: 'aw1', quantity: 5, description: 'thing' + i })], { quantity: 5 })], { isStockOrder: true, customerName: 'Internal Stock' }),
  order('W' + i, [line('L', j.t, [part('own' + i, { status: 'NEW', supplierId: undefined, supplierName: undefined, description: 'own' })], { description: 'goods' }), line('L2', j.t, [part('own2' + i, { status: 'NEW', supplierId: undefined, supplierName: undefined, description: 'own2' })], { description: 'goods2' })])]), [], async (h) => { for (const [i, j] of js.entries()) {
  const act = (o, c, p) => h.call('POST', `/api/v1/orders/${o}${i}/dispatch-action`, { action: c, payload: p }), U = '/api/v1/orders/W' + i, notes = [];
  const owed = () => { const d = h.db(), v = S.computePayables({ ...d, orders: d.orders.filter(o => o.id === 'S' + i || o.id === 'W' + i) }); return Math.round(v.total); };
  const who = () => { const d = h.db(), v = S.computePayables({ ...d, orders: d.orders.filter(o => o.id === 'S' + i || o.id === 'W' + i) }); return (v.bySupplier || []).filter(r => Math.round(r.committed)).map(r => `${r.supplierId || '-'}:${Math.round(r.committed)}`).sort().join(','); };
  const ent = () => h.order('W' + i).items.flatMap(l => l.components || []).filter(c => LINK.some(f => c[f]) || (/^thing|^other/.test(c.description) && (c.poNumber || !/^(NEW|PENDING_OFFER|RUNNING_OUTSOURCING_CONTRACT)$/.test(c.status)))), sp = () => h.order('S' + i).items[0].components[0];
  const must = async (name, r) => { r = await r; if (r.code > 201) notes.push(`SETUP ${name} ${r.code} ${String(r.body.error).slice(0, 90)}`); };
  await must('issue', act('S', 'issue-po-batch', { components: ['a' + i], poNumber: 'PO-S' + i, contractNumber: 'CN', contractStartDate: '2026-01-01' }));
  const alloc = (q) => act('W', 'allocate-stock-component', { itemId: 'L', stockOrderId: 'S' + i, stockItemId: 'T', stockCompId: 'a' + i, stockComponentId: 'a' + i, quantity: q, allocateQty: q, remainderQty: 0 });
  await must('alloc', alloc(2)); if (j.e === 'twoPo' || j.e === 'swap') await must('alloc2', alloc(1));
  if (j.st === 'started' || j.id === 'noid') { const d = h.db(); for (const c of d.orders.flatMap(o => ['S' + i, 'W' + i].includes(o.id) ? o.items.flatMap(l => l.components) : [])) if (/^thing/.test(c.description)) { if (j.st === 'started') c.status = 'RUNNING_CONTRACT'; if (j.id === 'noid' && c.allocatedFromStockOrderId) delete c.id; }
   fs.writeFileSync(h.file, J(d)); await new Promise(k => setTimeout(k, 25)); }
  const seen = () => J(ent().map(c => [c.status, c.poNumber ?? '', c.quantity, c.source, c.supplierId ?? '', c.supplierName ?? '', c.sendPoId ?? '', c.issuedPoNumber ?? '', ...LINK.map(f => c[f] ?? '')]).sort());
  const b0 = owed(), w0 = who(), s0 = seen(), q0 = sp().quantity, o = structuredClone(h.order('W' + i)), l = o.items[0], es = l.components.filter(c => /^thing/.test(c.description)); let r;
  if (typeof E[j.e] === 'string') { if (/^move/.test(j.e)) { l.components = l.components.filter(c => c !== es[0]); o.items[1].components.push(es[0]); } if (j.e === 'movePo' || j.e === 'twoPo') es[0].poNumber = 'PO-X'; if (j.e === 'swap') l.components.reverse(); } else if (j.way !== 'update') E[j.e](es[0]);
  if (j.way === 'order') r = await h.call('PUT', U, o); if (j.way === 'line') r = await h.call('PUT', U + '/items/L', l);
  if (j.way === 'update') { const e = structuredClone(es[0]); E[j.e](e); const u = {}; for (const f of new Set([...Object.keys(e), ...Object.keys(es[0])])) if (J(e[f]) !== J(es[0][f])) u[f] = e[f] === undefined ? null : e[f]; r = await act('W', 'update-component', { itemId: 'L', compId: es[0].id, updates: u }); }
  const check = (at) => { const held = ent().reduce((t, c) => t + Number(c.quantity), 0), q = Number(sp().quantity), want = 5;
   if (owed() !== b0) notes.push(`${at}: owed ${b0} -> ${owed()} (${who()})`); else if (who() !== w0) notes.push(`${at}: owed to ${w0} -> ${who()}`); if (j.kind === 'O' && j.e !== 'giveIdLink' && q + held !== want) notes.push(`${at}: stock ${q} + order ${held} is not 5`); };
  check('edit'); if (j.kind === 'O' && j.e !== 'giveIdLink' && seen() !== s0) notes.push(`unit changed${r.code > 201 ? ' though refused' : ''}`); await h.call('PUT', U, h.order('W' + i)); check('next save');
  n++; if (notes.length) { bad++; const g = `${j.kind} ${j.id} ${j.way} ${j.e}`; (sum[g] ??= []).push(j.t.slice(0, 1) + j.st[0]); }
  if (V || notes.length) console.log(`${notes.length ? 'BAD' : 'ok '} ${j.k}: ${r.code}${seen() !== s0 ? ' changed' : ''} ${notes.join('; ')}${r.code > 201 ? ' | ' + String(r.body.error).slice(0, 100) : ''}`); } }); }
console.log('--'); for (const g in sum) console.log('BAD', g, sum[g].join(' ')); console.log(`${n - bad} of ${n} passed`); process.exit(0);
