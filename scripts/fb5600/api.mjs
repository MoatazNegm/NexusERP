// FB5600 checks (critical t98: ERP-ORDER-STALE-SAVE: a save made from an old copy of an order silently reverted another user's change),
// identity gate ON. Env: BASE, DBFILE, SECTION (A..F), PHASE (1 or 2; section E only). Made-up users and data only (seed.mjs).
// Prints one 'PASS FBnnnn title' or 'FAIL FBnnnn title: why' line per check; detail lines start with '  '.
import fs from 'node:fs';
const BASE = process.env.BASE, DBF = process.env.DBFILE, SEC = process.env.SECTION || 'A', PHASE = process.env.PHASE || '1';
const db = () => JSON.parse(fs.readFileSync(DBF, 'utf8'));
const cookies = {};
async function login(u) {
  if (cookies[u] !== undefined) return cookies[u];
  const r = await fetch(BASE + '/api/v1/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: u, password: 'FB5600made-' + u, environment: 'live' }) });
  cookies[u] = (r.headers.getSetCookie ? r.headers.getSetCookie() : []).map(c => c.split(';')[0]).filter(c => c.split('=')[1]).join('; ');
  console.log(`  login ${u} -> ${r.status} cookie=${cookies[u] ? 'yes' : 'no'}`);
  return cookies[u];
}
// who: a user name (session cookie) or { key, owner } = an API key of the throwaway server
async function call(who, method, path, body, extra = {}) {
  const h = { 'content-type': 'application/json', ...extra };
  if (typeof who === 'object') h['x-api-key'] = who.key; else h.cookie = await login(who);
  const r = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = null; }
  console.log(`  ${typeof who === 'object' ? 'key:' + who.owner : who} ${method} ${path} -> ${r.status} ${path.includes('api-keys') ? '(key reply not printed)' : t.slice(0, 200).replace(/\s+/g, ' ')}`);
  return { s: r.status, j };
}
const U = (k) => `/api/v1/orders/o${k}`;
const open = async (u, k) => (await call(u, 'GET', U(k))).j || {};              // what the user has on screen
const put = (u, k, body) => call(u, 'PUT', U(k), body);
const form = (o, change = {}, head = {}) => ({ customerName: o.customerName, customerReferenceNumber: o.customerReferenceNumber, orderDate: o.orderDate, items: (o.items || []).map(i => ({ ...i, ...change })), recordRev: o.recordRev, ...head }); // the edit form sends the whole order
const stored = (k) => (db().orders || []).find(o => o && o.id === 'o' + k) || {};
const l0 = (k) => (stored(k).items || [])[0] || {};
const NEW = { description: 'added line', quantity: 1, unit: 'pcs', pricePerUnit: 5, taxPercent: 14, productionType: 'TRADING', components: [] };
const check = async (id, title, fn) => {
  const errs = []; const ok = (c, m) => { if (!c) errs.push(m); };
  try { await fn(ok); } catch (e) { errs.push('error ' + String(e && e.message || e)); }
  console.log(errs.length ? `FAIL ${id} ${title}: ${errs.slice(0, 5).join(' | ').slice(0, 600)}` : `PASS ${id} ${title}`);
};
const fine = (ok, what, r, code = 200) => ok(r.s === code, `${what}: http ${r.s} ${r.j && r.j.error}`);
// a refused old copy: 409, code STALE_COPY, an English and an Arabic text, every stored order byte for byte as before
const stale = async (ok, what, fn) => {
  const b = JSON.stringify(db().orders), r = await fn();
  ok(r.s === 409, `${what}: http ${r.s}`); ok(r.j && r.j.code === 'STALE_COPY', `${what}: no code`);
  ok(r.j && /open the order again/.test(r.j.error || '') && /[\u0600-\u06FF]/.test(r.j.errorAr || ''), `${what}: texts`);
  ok(JSON.stringify(db().orders) === b, `${what}: stored orders changed`); return r;
};
const noMark = (ok) => ok(!JSON.stringify(db().orders).includes('recordRev'), 'recordRev is stored');

if (SEC === 'A') {
  await check('FB5600', 'A saves price 110, B saves the old copy with quantity 12: refused (409), 10 x 110 stays', async ok => {
    const a = await open('sales1', 'price'), b = await open('adm1', 'price');
    fine(ok, 'A', await put('sales1', 'price', form(a, { pricePerUnit: 110 })));
    await stale(ok, 'B', () => put('adm1', 'price', form(b, { quantity: 12 }))); ok(l0('price').quantity === 10 && l0('price').pricePerUnit === 110, `stored ${l0('price').quantity} x ${l0('price').pricePerUnit}`); });
  await check('FB5601', 'B opens the order again and saves quantity 12: stored 12 x 110', async ok => {
    const b = await open('adm1', 'price'); fine(ok, 'B', await put('adm1', 'price', form(b, { quantity: 12 }))); ok(l0('price').quantity === 12 && l0('price').pricePerUnit === 110, `stored ${l0('price').quantity} x ${l0('price').pricePerUnit}`); });
  await check('FB5602', 'a normal save, and a second one with the revision of the first reply, both work', async ok => {
    const r = await put('sales1', 'again', form(await open('sales1', 'again'), { quantity: 11 })); fine(ok, 'first', r); ok(r.j && r.j.recordRev, 'reply has no recordRev');
    fine(ok, 'second', await put('sales1', 'again', form(r.j || {}, { quantity: 13 }))); ok(l0('again').quantity === 13, 'stored ' + l0('again').quantity); });
  await check('FB5603', 'another user changed only a header field: the old copy is refused (409)', async ok => {
    const b = await open('om1', 'head'); fine(ok, 'A', await put('sales1', 'head', { notes: 'call before delivery' })); await stale(ok, 'B', () => put('om1', 'head', form(b, { quantity: 12 }))); ok(stored('head').notes === 'call before delivery', 'note lost'); });
  await check('FB5604', 'the whole order object of an old copy (logs, status, all fields) is refused (409)', async ok => {
    const b = await open('adm1', 'whole'); fine(ok, 'A', await put('sales1', 'whole', form(b, { pricePerUnit: 110 }))); await stale(ok, 'B', () => put('adm1', 'whole', { ...b, projectName: '' })); });
  await check('FB5605', 'the list and the single order carry the same recordRev; it is never stored, also not from a create', async ok => {
    const l = (await call('sales1', 'GET', '/api/v1/orders')).j || []; ok(l.length > 0 && l.every(o => typeof o.recordRev === 'string' && o.recordRev), 'an order without recordRev');
    ok((l.find(o => o.id === 'orev') || {}).recordRev === (await open('adm1', 'rev')).recordRev, 'list and single differ');
    const r = await call('sales1', 'POST', '/api/v1/orders', { customerName: 'Alpha Trading', customerReferenceNumber: 'NEW-1', orderDate: new Date().toISOString(), items: [NEW], recordRev: 'made-up' }); fine(ok, 'create', r, 201); ok(r.j && r.j.recordRev && r.j.recordRev !== 'made-up', 'create reply'); noMark(ok); });
}
if (SEC === 'B') {
  const route = async (ok, k, method, path, body, code, hdr) => {
    const old = await open('adm1', k); fine(ok, 'A', await put('sales1', k, form(old, { pricePerUnit: 110 })));
    const send = (rev) => hdr ? call('adm1', method, path, undefined, { 'x-record-rev': rev }) : call('adm1', method, path, { ...body, recordRev: rev });
    await stale(ok, 'old copy', () => send(old.recordRev || 'old')); fine(ok, 'fresh copy', await send((await open('adm1', k)).recordRev), code); noMark(ok); };
  await check('FB5610', 'add a line from an old copy: refused (409); from a fresh copy: added', async ok => { await route(ok, 'add', 'POST', U('add') + '/items', NEW, 201); ok(stored('add').items.length === 2, 'lines ' + stored('add').items.length); });
  await check('FB5611', 'change a line from an old copy: refused (409); from a fresh copy: 12 x 110', async ok => { await route(ok, 'chg', 'PUT', U('chg') + '/items/ichg', { quantity: 12 }, 200); ok(l0('chg').quantity === 12 && l0('chg').pricePerUnit === 110, 'stored line'); });
  await check('FB5612', 'delete a line from an old copy, recordRev in the header x-record-rev: refused (409); from a fresh copy: deleted', async ok => {
    fine(ok, 'second line', await call('adm1', 'POST', U('del') + '/items', NEW), 201); const id = stored('del').items[1].id; await route(ok, 'del', 'DELETE', U('del') + '/items/' + id, null, 200, true); ok(stored('del').items.length === 1, 'lines ' + stored('del').items.length); });
  await check('FB5613', 'delete a line, recordRev in the body: old copy refused (409), fresh copy deleted', async ok => {
    fine(ok, 'second line', await call('adm1', 'POST', U('del') + '/items', NEW), 201); const id = stored('del').items[1].id; await route(ok, 'del', 'DELETE', U('del') + '/items/' + id, {}, 200); ok(stored('del').items.length === 1, 'lines ' + stored('del').items.length); });
  await check('FB5614', 'A adds a line, B saves the old copy without it: refused (409), the line of A stays', async ok => {
    const a = await open('sales1', 'drop'), b = await open('adm1', 'drop'); fine(ok, 'A', await put('sales1', 'drop', { ...form(a), items: [...a.items, { ...NEW, id: 'temp_2' }] })); await stale(ok, 'B', () => put('adm1', 'drop', form(b, { quantity: 12 }))); ok(stored('drop').items.length === 2, 'line of A lost'); });
  await check('FB5615', 'A removes a line, B saves the old copy that still has it: refused (409), the line stays removed', async ok => {
    fine(ok, 'second line', await call('adm1', 'POST', U('back') + '/items', NEW), 201); const a = await open('sales1', 'back'), b = await open('adm1', 'back');
    fine(ok, 'A', await put('sales1', 'back', { ...form(a), items: a.items.slice(0, 1) })); await stale(ok, 'B', () => put('adm1', 'back', form(b, { quantity: 12 }))); ok(stored('back').items.length === 1, 'line came back'); });
}
if (SEC === 'C') {
  await check('FB5620', 'reading the orders changes no stored record; old records get a recordRev in the reply', async ok => { const b = JSON.stringify(db().orders); await call('sales1', 'GET', '/api/v1/orders'); for (const k of ['old1', 'old2']) ok((await open('sales1', k)).recordRev, k + ': no recordRev'); ok(JSON.stringify(db().orders) === b, 'stored orders changed'); });
  await check('FB5621', 'an old order without the marker loads and saves; then its old copy is refused (409)', async ok => {
    for (const k of ['old1', 'old2']) { const o = await open('om1', k); fine(ok, k, await put('om1', k, form(o, { quantity: 7 }))); ok(l0(k).quantity === 7, k + ': not stored'); await stale(ok, k, () => put('adm1', k, form(o, { quantity: 8 }))); } noMark(ok); });
  await check('FB5622', 'a save without recordRev (or null, or empty) works as before', async ok => { for (const [n, x] of [['n1', {}], ['n2', { recordRev: null }], ['n3', { recordRev: '' }]]) { fine(ok, n, await put('sales1', 'plain', { notes: n, ...x })); ok(stored('plain').notes === n, n + ': not stored'); } fine(ok, 'line', await call('sales1', 'PUT', U('plain') + '/items/iplain', { quantity: 9 })); noMark(ok); });
  await check('FB5623', 'every made-up order saves from a fresh copy', async ok => { for (const o of db().orders) { const k = o.id.slice(1), f = await open('adm1', k); ok(f.recordRev, k + ': no recordRev'); fine(ok, k, await put('adm1', k, { notes: 'z', recordRev: f.recordRev })); } });
}
if (SEC === 'D') {
  await check('FB5630', 'a locked order: the 403 comes before the 409, on the save and the three line routes', async ok => {
    const b = JSON.stringify(db().orders), x = { recordRev: 'old' };
    for (const [n, r] of [['save', () => put('sales1', 'locked', { items: [], ...x })], ['add', () => call('sales1', 'POST', U('locked') + '/items', { ...NEW, ...x })], ['change', () => call('sales1', 'PUT', U('locked') + '/items/ilocked', { quantity: 3, ...x })], ['delete', () => call('sales1', 'DELETE', U('locked') + '/items/ilocked', x)]]) { const a = await r(); ok(a.s === 403, `${n}: http ${a.s}`); }
    ok(JSON.stringify(db().orders) === b, 'stored orders changed'); });
  await check('FB5631', 'a role that may not write lines gets the 403, not the 409', async ok => { for (const [n, r] of [['save', () => put('shp1', 'plain', { items: [], recordRev: 'old' })], ['add', () => call('shp1', 'POST', U('plain') + '/items', { ...NEW, recordRev: 'old' })]]) { const a = await r(); ok(a.s === 403, `${n}: http ${a.s}`); } });
  await check('FB5632', 'finance puts the order on hold: the reply carries the current recordRev, a save of the copy from before is refused (409)', async ok => {
    const b = await open('adm1', 'hold'), r = await call('fin1', 'POST', U('hold') + '/dispatch-action', { action: 'toggle-hold', payload: { hold: true, reason: 'made up' } }); fine(ok, 'hold', r);
    const rev = r.j && (r.j.recordRev || (r.j.order && r.j.order.recordRev)); ok(rev && rev === (await open('adm1', 'hold')).recordRev, 'reply revision'); await stale(ok, 'B', () => put('adm1', 'hold', form(b, { quantity: 12 }))); });
  await check('FB5633', 'five saves of the same copy at the same time: one is stored, four are refused (409)', async ok => {
    const c = await open('adm1', 'race'); const r = await Promise.all([21, 22, 23, 24, 25].map(q => put('adm1', 'race', form(c, { quantity: q })))); const good = r.filter(x => x.s === 200);
    ok(good.length === 1 && r.filter(x => x.s === 409).length === 4, r.map(x => x.s).join(' ')); ok(good[0] && good[0].j.items[0].quantity === l0('race').quantity, 'the stored save is not the accepted one'); });
  await check('FB5634', 'other records are not touched: a customer reply has no recordRev', async ok => { const r = await call('adm1', 'GET', '/api/v1/customers'); ok(r.s === 200 && Array.isArray(r.j) && r.j.length && !JSON.stringify(r.j).includes('recordRev'), 'customers'); });
}
const KEEP = DBF + '.fb5600-copy.json'; // the copy of an open screen, kept over the restart
const newKey = async (ok, allowLive) => { const r = await call('adm1', 'POST', '/api/v1/api-keys', { name: 'made-up key ' + allowLive, username: 'adm1', allowLive }); const key = r.j && (r.j.secret || r.j.key || r.j.apiKey); ok(key, `no key (${r.s})`); return { key, owner: 'adm1' }; };
if (SEC === 'E' && PHASE === '1') {
  await check('FB5640', 'with an API key: an old copy is refused (409), a fresh copy is saved', async ok => { const k = await newKey(ok, true), o = await open(k, 'key'); fine(ok, 'A', await put('sales1', 'key', form(o, { pricePerUnit: 110 }))); await stale(ok, 'key', () => put(k, 'key', form(o, { quantity: 12 }))); fine(ok, 'fresh', await put(k, 'key', form(await open(k, 'key'), { quantity: 12 }))); });
  await check('FB5641', 'in a sandbox: an old copy is refused (409), a fresh copy is saved, the live orders stay as they are', async ok => {
    const b = JSON.stringify(db().orders), k = await newKey(ok, false);
    fine(ok, 'customer', await call(k, 'POST', '/api/v1/customers', { id: 'cs1', name: 'Sand Trading' }), 201);
    const c = await call(k, 'POST', '/api/v1/orders', { customerName: 'Sand Trading', customerReferenceNumber: 'SB-1', orderDate: new Date().toISOString(), items: [NEW] }); fine(ok, 'create', c, 201); const p = '/api/v1/orders/' + (c.j && c.j.id);
    const o = (await call(k, 'GET', p)).j || {}; ok(o.recordRev, 'no recordRev'); fine(ok, 'A', await call(k, 'PUT', p, form(o, { pricePerUnit: 6 }))); const r = await call(k, 'PUT', p, form(o, { quantity: 2 })); ok(r.s === 409, `old copy: http ${r.s}`);
    const f = (await call(k, 'GET', p)).j || {}; ok(f.items && f.items[0].quantity === 1 && f.items[0].pricePerUnit === 6, 'sandbox order changed'); fine(ok, 'fresh', await call(k, 'PUT', p, form(f, { quantity: 2 }))); ok(JSON.stringify(db().orders) === b, 'live orders changed'); });
  await check('FB5642', 'before the restart: two users open the order, one saves price 110', async ok => { const o = await open('adm1', 'boot'); const r = await put('sales1', 'boot', form(o, { pricePerUnit: 110 })); fine(ok, 'A', r); ok(o.recordRev && r.j.recordRev, 'no recordRev'); fs.writeFileSync(KEEP, JSON.stringify({ old: o, fresh: r.j })); });
}
if (SEC === 'E' && PHASE === '2') {
  const { old, fresh } = JSON.parse(fs.readFileSync(KEEP, 'utf8'));
  await check('FB5643', 'after the restart: the order has the same recordRev as before', async ok => { const o = await open('adm1', 'boot'); ok(fresh.recordRev && o.recordRev === fresh.recordRev, 'recordRev changed'); });
  await check('FB5644', 'after the restart: the copy opened before the change is still refused (409)', ok => stale(ok, 'B', () => put('adm1', 'boot', form(old, { quantity: 12 }))));
  await check('FB5645', 'after the restart: a current copy opened before the restart is saved: 12 x 110', async ok => { fine(ok, 'A', await put('sales1', 'boot', form(fresh, { quantity: 12 }))); ok(l0('boot').quantity === 12 && l0('boot').pricePerUnit === 110, 'stored line'); noMark(ok); });
}
if (SEC === 'F') {
  // a request without a body: the clean refusal of each route, never a 500; the stored orders stay byte for byte as before
  const bare = async (ok, what, who, method, path, code, text) => {
    const b = JSON.stringify(db().orders), r = await call(who, method, path); ok(r.s === code, `${what}: http ${r.s}`);
    ok(r.j && text.test(r.j.error || ''), `${what}: text ${r.j && r.j.error}`); ok(JSON.stringify(db().orders) === b, `${what}: stored orders changed`); };
  await check('FB5650', 'the general save without a body: a missing order or customer is 404', async ok => {
    await bare(ok, 'order', 'adm1', 'PUT', U('none'), 404, /not found/i); await bare(ok, 'customer', 'adm1', 'PUT', '/api/v1/customers/none', 404, /not found/i); });
  await check('FB5651', 'add a line without a body: a missing order is 404, a call-off of a closed contract 400', async ok => {
    await bare(ok, 'missing order', 'adm1', 'POST', U('none') + '/items', 404, /Order not found/); await bare(ok, 'call-off', 'adm1', 'POST', U('call') + '/items', 400, /closed blanket contract/); });
  await check('FB5652', 'change a line without a body: a missing order or line is 404, a call-off of a closed contract 400', async ok => {
    await bare(ok, 'missing order', 'adm1', 'PUT', U('none') + '/items/iplain', 404, /Order not found/); await bare(ok, 'missing line', 'adm1', 'PUT', U('plain') + '/items/none', 404, /Order item not found/);
    await bare(ok, 'call-off', 'adm1', 'PUT', U('call') + '/items/icall', 400, /closed blanket contract/); });
  await check('FB5653', 'without a body the 403 of the order lock and of the role still come first', async ok => {
    await bare(ok, 'lock, add', 'sales1', 'POST', U('locked') + '/items', 403, /./); await bare(ok, 'lock, change', 'sales1', 'PUT', U('locked') + '/items/none', 403, /./);
    await bare(ok, 'role, add', 'shp1', 'POST', U('call') + '/items', 403, /./); });
  // a record that exists: 400 in English and Arabic; the whole data file stays as before. Sent without a body and without a content type
  // (call() names JSON, and the server reads an empty body named JSON as {}), then with a plain text body.
  const none = async (ok, name, method, path, text = /no JSON body/) => {
    const cookie = await login('adm1');
    for (const [kind, x] of [['no body', { headers: { cookie } }], ['text', { headers: { cookie, 'content-type': 'text/plain' }, body: 'hello' }]]) {
      const what = `${name}, ${kind}`, b = JSON.stringify(db()), r = await fetch(BASE + path, { method, ...x }), t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { j = null; }
      console.log(`  adm1 ${method} ${path} (${kind}) -> ${r.status} ${t.slice(0, 200).replace(/\s+/g, ' ')}`); ok(r.status === 400, `${what}: http ${r.status}`);
      ok(j && text.test(j.error || '') && /[\u0600-\u06ff]/.test(j.errorAr || ''), `${what}: text ${j && j.error}`); ok(JSON.stringify(db()) === b, `${what}: stored data changed`); } };
  await check('FB5654', 'without a body: a new order, the save of an order and the save of a customer that exist are 400', async ok => {
    const c = db().customers[0]; ok(c && c.id, 'no made-up customer');
    await none(ok, 'new order', 'POST', '/api/v1/orders', /Customer name is required/); await none(ok, 'order', 'PUT', U('plain')); await none(ok, 'customer', 'PUT', '/api/v1/customers/' + (c && c.id)); });
  await check('FB5655', 'without a body: add a line to an order that exists and change a line that exists are 400', async ok => {
    await none(ok, 'add', 'POST', U('plain') + '/items'); await none(ok, 'change', 'PUT', U('plain') + '/items/iplain'); });
}
