// FB14600 (t269): the Finance Dashboard on the real server. node live.mjs <tree> <port> ; run.sh starts it without network. Made-up data, own folder, external database, file storage and mail off. Figures are worked out by hand in test-sheets/FB14600.md.
import { spawn } from 'node:child_process'; import assert from 'node:assert/strict'; import crypto from 'node:crypto'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { PASS, ROLES, nameOf, day, shell, groups, big } from './seed.mjs';
const app = path.resolve(process.argv[2]), port = Number(process.argv[3] || 19480), B = `http://127.0.0.1:${port}/api/v1`, J = JSON.stringify, same = assert.deepEqual;
const VERSION = Number(/CURRENT_SCHEMA_VERSION = (\d+)/.exec(fs.readFileSync(path.join(app, 'server.js'), 'utf8'))[1]), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb14600-')), file = path.join(dir, 'db.json');
const put = (d) => { fs.writeFileSync(file + '.n', J(d, null, 2)); fs.renameSync(file + '.n', file); }, db = () => JSON.parse(fs.readFileSync(file, 'utf8')), print = () => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
put(shell(VERSION)); let log = '';
const srv = spawn(process.execPath, ['server.js'], { cwd: app, env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, PORT: String(port), DB_PATH: file, UPLOADS_PATH: path.join(dir, 'up'), TURSO_ENABLED: '0', STRICT_REMOTE: '0', TZ: 'UTC', QRP_SECRET: 'made-up-secret-text' } });
for (const s of [srv.stdout, srv.stderr]) s.on('data', d => { log = (log + d).slice(-4000); }); process.on('exit', () => srv.kill());
for (let i = 0; ; i++) { try { if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) break; } catch { /* not up yet */ } if (i > 200 || srv.exitCode !== null) { console.log('SERVER did not start', log); process.exit(2); } await new Promise(r => setTimeout(r, 200)); }
const cookies = {}, login = async (u, environment = 'live') => { const r = await fetch(B + '/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: J({ username: u, password: PASS, environment }) }); assert.equal(r.status, 200, u + ' ' + (await r.clone().text()).slice(0, 200)); return (r.headers.getSetCookie?.() || []).map(c => c.split(';')[0]).join('; '); };
const ask = async (method, url, body, { u = 'fin2', cookie, headers = {} } = {}) => { const c = cookie ?? (cookies[u] ??= await login(u)), r = await fetch(B + url, { method, headers: { 'content-type': 'application/json', ...(c ? { cookie: c } : {}), ...headers }, body: body && J(body) }), t = await r.text(); let b; try { b = JSON.parse(t); } catch { b = t; } return { code: r.status, body: b, text: t }; };
const ok = (r) => { assert.equal(r.code, 200, r.text.slice(0, 300)); return r.body; }, board = async (o) => ok(await ask('GET', '/finance/dashboard?tz=0', null, o));
const shown = (slices) => Object.fromEntries(Object.entries(slices).filter(([, s]) => s.count).map(([k, s]) => [k, [s.count, s.amount, s.late]])), ids = (s) => (s.orderIds || s.poKeys).map(x => x.replace(/^o_/, '')).sort().join(' ');
const invoice = (supplierId, poNumber, number, issued, lines) => ask('POST', '/supplier-invoices', { supplierId, poNumber, number, issueDate: day(issued), ...(lines ? { lines } : {}) }), owed = (s) => s.overdue.amount + s.not_due.amount + (s.partially_paid?.amount || 0), near = (a, b) => assert.ok(Math.abs(a - b) < 0.005, `${a} is not ${b}`);
const steps = {
  'customers, with contracts and their call-offs': async () => {
    put(shell(VERSION, { orders: groups.contracts() })); const { slices } = await board(); same(shown(slices), { fully_paid: [3, 3420, 0], partially_paid: [1, 999.5, 0], not_due: [3, 59280, 0] });
    same([ids(slices.fully_paid), ids(slices.partially_paid), ids(slices.not_due)], ['call2 call3 paid', 'part', 'call1 new usd']); near(owed(slices), ok(await ask('GET', '/ar')).total); },
  'late and unpaid, also after the release and when finished': async () => {
    put(shell(VERSION, { orders: groups.late() })); const { slices } = await board(); same(shown(slices), { overdue: [7, 6840, 6042], not_due: [2, 2280, 0] });
    same([ids(slices.overdue), ids(slices.not_due)], ['done hold late0 late1 late2 late3 two', 'term today']); near(owed(slices), ok(await ask('GET', '/ar')).total); },
  'suppliers: nothing invoiced, then invoices with the payment term of each supplier': async () => {
    put(shell(VERSION, { orders: groups.suppliers() })); same(shown((await board()).supplierSlices), { not_due: [6, 3990, 0] });
    for (const [s, po, n] of [['s30', 'PO-LATE', 'L'], ['s60', 'PO-TERM', 'T'], ['s30', 'PO-X', 'X'], ['s30', 'PO-Y', 'Y']]) ok(await invoice(s, po, n, 40));
    ok(await invoice('s30', 'PO-SPLIT', 'S1', 40, [{ lineId: 'o_p3::c_c', qty: 10 }])); ok(await invoice('s30', 'PO-SPLIT', 'S2', 0, [{ lineId: 'o_p4::c_d', qty: 10 }]));
    same(db().supplierInvoices.map(i => [i.number, i.dueDate]), [['L', day(10)], ['T', day(-20)], ['X', day(10)], ['Y', day(10)], ['S1', day(10)], ['S2', day(-30)]]);
    const s = (await board()).supplierSlices; same(shown(s), { overdue: [4, 2850, 2280], not_due: [2, 1140, 0] }); same(ids(s.not_due), 's30|PO-NOINV s60|PO-TERM'); },
  'suppliers: two payments on one PO, one payment over two POs': async () => {
    for (const amount of [200, 300]) ok(await ask('POST', '/supplierPayments', { supplierId: 's30', amount, poNumber: 'PO-SPLIT', date: day(1), moneyAccount: 'ma_cash' }));
    const of = (n) => db().supplierInvoices.find(i => i.number === n).id; ok(await ask('POST', '/supplierPayments', { supplierId: 's30', amount: 800, date: day(1), moneyAccount: 'ma_cash', invoices: [{ id: of('X') }, { id: of('Y') }] }));
    const s = (await board()).supplierSlices; same(shown(s), { paid: [1, 570, 0], overdue: [3, 1550, 980], not_due: [2, 1140, 0] }); same([ids(s.paid), ids(s.overdue)], ['s30|PO-X', 's30|PO-LATE s30|PO-SPLIT s30|PO-Y']);
    near(owed(s), ok(await ask('GET', '/ap')).total); },
  'a receipt moves the order to the next slice': async () => {
    put(shell(VERSION, { orders: groups.contracts() })); const receipt = async (amount) => ok(await ask('POST', '/orders/o_new/dispatch-action', { action: 'record-payment', payload: { amount, paymentMethod: 'cash', moneyAccountId: 'ma_cash', memo: 'made up' } }));
    await receipt(140); let s = (await board()).slices; same(shown(s), { fully_paid: [3, 3420, 0], partially_paid: [2, 1999.5, 0], not_due: [2, 58140, 0] }); await receipt(1000); s = (await board()).slices; same(shown(s), { fully_paid: [4, 4560, 0], partially_paid: [1, 999.5, 0], not_due: [2, 58140, 0] }); },
  'who may see it: finance and admin, asked on the server': async () => {
    put(shell(VERSION, { orders: groups.contracts() })); for (const k of Object.keys(cookies)) delete cookies[k]; const before = print(), wrong = [];
    for (const u of [...ROLES.map(nameOf), 'norole', 'grpfin']) { const r = await ask('GET', '/finance/dashboard', null, { u }), may = ['r_finance', 'r_admin'].includes(u); if (u === 'grpfin') { const p = await ask('GET', '/finance/position', null, { u }); if (p.code !== r.code) wrong.push([u, r.code, p.code]); continue; }
      if (r.code !== (may ? 200 : 403) || (!may && (/amount|o_/.test(r.text) || !/^Refused/.test(r.body.error) || !/^مرفوض/.test(r.body.errorAr)))) wrong.push([u, r.code, r.text.slice(0, 80)]); }
    same(wrong, []); same([(await ask('GET', '/finance/dashboard', null, { cookie: '' })).code, (await ask('GET', '/finance/dashboard', null, { cookie: 'nexus_sid=abc' })).code, (await ask('GET', '/finance/dashboard', null, { cookie: '', headers: { 'x-user': 'r_finance' } })).code], [401, 401, 401]);
    assert.ok([401, 403].includes((await ask('GET', '/finance/dashboard', null, { u: 'r_sales', headers: { 'x-user': 'r_finance', 'x-roles': 'admin' } })).code)); for (const m of ['POST', 'PUT', 'DELETE']) assert.ok((await ask(m, '/finance/dashboard', m === 'DELETE' ? null : {})).code >= 400); same(print(), before); },
  'a sandbox shows its own orders only': async () => { const before = print(), cookie = await login('fin2', 'self'), r = ok(await ask('GET', '/finance/dashboard', null, { cookie, headers: { 'x-sandbox-owner': 'fin2' } })); assert.ok(!/o_(new|part|paid|usd)/.test(J(r)), J(r).slice(0, 300)); same(print(), before); },
  'opened twice: the stored data is the same byte for byte, and an order opened before is still saved': async () => {
    delete cookies.fin2; put(shell(VERSION, { orders: [...groups.contracts(), ...groups.late(), ...groups.suppliers(), ...groups.old()] })); await ask('GET', '/orders'); const open = ok(await ask('GET', '/orders', null, { u: 'r_admin' })).find(o => o.id === 'o_old'), before = print(), text = J(db());
    const one = await board(), two = await board(); same(two.slices, one.slices); same(two.supplierSlices, one.supplierSlices); same(print(), before); same(J(db()), text);
    ok(await ask('PUT', '/orders/o_new', { ...db().orders.find(o => o.id === 'o_new'), projectName: 'P2' }, { u: 'r_admin' })); await board(); // somebody else's save changes only that order
    const now = db().orders; for (const o of JSON.parse(text).orders) if (o.id !== 'o_new') same(now.find(x => x.id === o.id), o); ok(await ask('PUT', '/orders/o_old', { ...open, projectName: 'P3' }, { u: 'r_admin' })); },
  'older and odd data is counted, not fatal': async () => {
    put(shell(VERSION, { orders: groups.old(), supplierPayments: [null], supplierInvoices: [null] })); let r = await board(); same([shown(r.slices), shown(r.supplierSlices)], [{ overdue: [1, 1140, 1140] }, { not_due: [1, 570, 0] }]);
    put(shell(VERSION, { orders: undefined, supplierPayments: undefined, supplierInvoices: undefined })); r = await board(); same([shown(r.slices), shown(r.supplierSlices)], [{}, {}]); assert.ok(!/null|NaN/.test(J(r))); },
  '5,000 orders and 5,000 supplier POs: answered within 3 seconds, the figures add up': async () => {
    put(big(VERSION, 5000)); await board(); const t = Date.now(), r = await board(), took = Date.now() - t; console.log(`note: 5,000 orders in ${took} ms, ${Math.round(J(r).length / 1024)} KB`);
    same(shown(r.slices), { fully_paid: [1250, 1425000, 0], overdue: [1250, 1425000, 1425000], partially_paid: [1250, 1250000, 0], not_due: [1250, 1425000, 0] }); same(shown(r.supplierSlices), { overdue: [2500, 1300000, 1300000], not_due: [2500, 1300000, 0] }); assert.ok(took < 3000, `${took} ms`); } };
let n = 0, good = 0; for (const [name, run] of Object.entries(steps)) { const id = 'FB' + (14600 + n++); try { await run(); good++; console.log(`PASS ${id} ${name}`); } catch (e) { console.log(`FAIL ${id} ${name}: ${String(e.message).replace(/\s+/g, ' ').slice(0, 700)}`); } }
if (srv.exitCode !== null) console.log('SERVER ended by itself', log.slice(-600)); srv.kill(); console.log(`FB14600 server: ${good} of ${n} steps passed`); process.exit(good === n ? 0 : 1);
