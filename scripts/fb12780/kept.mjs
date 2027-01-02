// FB12780-FB12785 (t225): node kept.mjs erp|qrp <app tree with node_modules>. A restore keeps the sandbox copy it replaces in the store; a normal save
// keeps none. Private servers on one made-up cloud store (scripts/fb12820), loopback only, made-up data.
import http from 'node:http'; import fs from 'node:fs'; import { begin, inst, data, cloud, zz, J, CP } from '../fb12820/lib.mjs';
const [kind, src] = process.argv.slice(2), many = kind === 'qrp'; const cs = await begin(); const live = data('L', 1); const S = []; let n = 0, bad = 0;
const check = (name, got, want) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' got ' + J(got).slice(0, 220) + ' want ' + J(want).slice(0, 120)}`); };
// The way to the store: `loseWhole` = whole saves are stored, their answer is lost; `beforeWhole` = something that happens just before the next one arrives.
const way = { loseWhole: false, beforeWhole: null, lost: 0 }, WAY = CP - 1;
const proxy = http.createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', async () => {
  const whole = /ON CONFLICT\(id\) DO UPDATE/.test(b) && b.includes('sandbox.');
  if (whole && way.beforeWhole) { const f = way.beforeWhole; way.beforeWhole = null; await f(); }
  const a = await fetch(`http://127.0.0.1:${CP}${q.url}`, { method: q.method, headers: { 'content-type': 'application/json' }, body: b || undefined }); const t = await a.text();
  if (whole && way.loseWhole) { way.lost++; r.statusCode = 500; return r.end('lost'); }
  r.statusCode = a.status; r.setHeader('content-type', 'application/json'); r.end(t); }); });
await new Promise(ok => proxy.listen(WAY, '127.0.0.1', ok));
const text = (j) => { const d = JSON.parse(j); return d.orders.map(o => o.id).join() + '/' + (d.customers || []).map(c => c.name).join(); };
const raw = () => cloud.db.prepare("select json_data j, revision r, updated_at u from nexus_state where id='sandbox.adm1'").get(), row = () => text(raw().j);
const kept = () => cloud.db.prepare("select id, json_data j, revision r, updated_at u from nexus_state where id like 'kept.%' order by revision, id").all();
const restore = (s, d) => s.call('POST', '/api/v1/restore', d), buy = async (s, id, name) => (await s.call('POST', '/api/v1/customers', { id, name })).code;
const up = async (name, port, o = {}) => { const s = await inst(name, kind, src, port, { live, ...o, env: { TURSO_DATABASE_URL: `http://127.0.0.1:${WAY}`, ...o.env } }); S.push(s); await zz(1000); if (many && S.length > 1 && !o.own) s.cookie = S[0].cookie; else await s.login(); return s; };
const run = async () => {
  const A = await up('A', 7101); await restore(A, data('old', 2)); await zz(300); const B = await up('B', 7102); await B.orders(); let c0 = kept().length;
  // 1 restore sent again after a lost answer, somebody else saved in between
  way.loseWhole = true; await restore(A, data('new', 2)); way.loseWhole = false; check('1 the answer of the restore was lost, the store has it', [way.lost > 0, row()], [true, 'new0,new1/']);
  await B.orders(); check('1 a save on the other server is confirmed', await buy(B, 'k1', 'Confirmed buyer'), 201); const was = { ...raw() };
  await A.orders(); await zz(300); check('1 the restore was sent again and wins', row(), 'new0,new1/');
  const brief = () => kept().slice(c0).map(k => text(k.j));
  check('1 kept: the data before the restore and the confirmed save, each once', brief(), ['old0,old1/', 'new0,new1/Confirmed buyer']);
  check('1 the confirmed save is kept as it was', kept().slice(-1).map(k => [k.r, k.u, k.j === was.j]), [[was.r, was.u, true]]);
  c0 = kept().length; way.loseWhole = true; const lost0 = way.lost; await restore(A, data('again', 1)); way.loseWhole = false; const r1 = raw().r; await A.orders(); await zz(300);
  check('1 sent again with nothing saved in between: only the copy of the first time', [way.lost > lost0, raw().r >= r1, row(), brief()], [true, true, 'again0/', ['new0,new1/']]); c0 = kept().length;
  // 2 normal saves
  let r0 = raw().r, codes = new Set(); for (let i = 0; i < 100; i++) codes.add(await buy(A, 'n' + i, 'Buyer ' + i));
  check('2 100 normal saves: all stored, no copy', [[...codes], raw().r - r0 >= 100, JSON.parse(raw().j).customers.length, kept().length - c0], [[201], true, 100, 0]);
  for (let i = 0; i < 10; i++) codes.add(await buy(i % 2 ? A : B, 'm' + i, 'Other ' + i)); check('2 10 more on two servers in turn: no copy', [[...codes], JSON.parse(raw().j).customers.length, kept().length - c0], [[201], 110, 0]);
  // 3 a restore over what the server has loaded, then over a save of another server that it has not seen
  const full = text(raw().j); await restore(B, data('seen', 1)); check('3 a restore over loaded data: exactly one copy, with all 110 customers', [row(), brief().length, brief()[0] === full, full.split(',').length], ['seen0/', 1, true, 110]); c0 = kept().length;
  await restore(B, data('seen', 1)); await restore(A, data('seen', 1)); check('3 the same backup restored again, also on the other server: no copy', [row(), kept().length - c0], ['seen0/', 0]); c0 = kept().length;
  for (let i = 0; i < 3; i++) { const [X, Y] = i % 2 ? [B, A] : [A, B]; let code; way.beforeWhole = async () => { code = await buy(Y, 'r' + i, 'Racer ' + i); }; const a = await restore(X, data('win' + i + '_', 1)); await zz(200);
    check(`3 round ${i + 1}: both confirmed, the restore wins, exactly one more copy, with the other save`, [a.code, code, row(), kept().length - c0, text(kept().at(-1)?.j ?? J(live)).endsWith('/Racer ' + i)], [200, 201, `win${i}_0/`, i + 1, true]); }
  check('3 every kept id is its own and none looks like a sandbox', [new Set(kept().map(k => k.id)).size === kept().length, cloud.db.prepare("select count(*) c from nexus_state where id like 'sandbox.%'").get().c], [true, 1]);
  // 4 a write that fails halfway
  c0 = kept().length; let other; await A.orders(); way.beforeWhole = async () => { await buy(B, 'f', 'Before the fault'); other = J(raw()); cloud.db.exec("create trigger no before update on nexus_state when NEW.id like 'sandbox.%' begin select raise(abort, 'made-up fault'); end"); };
  const f = await restore(A, data('fail', 1)); check('4 answer while the store fails', f.code, many ? 503 : 200); check('4 row unchanged, nothing half kept', [J(raw()) === other, kept().length - c0], [true, 0]);
  cloud.db.exec('drop trigger no'); cloud.db.exec("create trigger no2 before insert on nexus_state when NEW.id like 'kept.%' begin select raise(abort, 'made-up fault'); end");
  await A.orders(); await zz(300); check('4 when the other save cannot be kept it is not replaced', [J(raw()) === other, kept().length - c0], [true, 0]);
  cloud.db.exec('drop trigger no2'); await A.orders(); await zz(300); check('4 sent when the store works again, the other save kept', [row(), kept().length - c0, text(kept().at(-1)?.j ?? J(live))], ['fail0/', 1, 'win2_0/Before the fault']);
  // 5 a server started later, live data
  const C = await up('C', 7103); check('5 a new server shows the sandbox', await C.orders(), 'fail0'); check('5 no kept row became a sandbox file', fs.readdirSync(C.sbDir).filter(x => /^db\..*kept/.test(x)), []);
  check('5 the live row is untouched', text(cloud.db.prepare("select json_data j from nexus_state where id='live'").get()?.j ?? J(live)), 'L0/'); check('5 starting it kept no copy and dropped none', kept().length - c0, 1);
  // 6 the live store switch is off and the sandbox settings hold an address: a sandbox uses the store of live only, so its saves stay on this server (t301)
  const env = { TURSO_ENABLED: undefined, TURSO_DATABASE_URL: `http://127.0.0.1:${WAY}` }, D0 = await inst('D', kind, src, 7104, { live, env }); await D0.stop();
  fs.writeFileSync(`${D0.sbDir}/db.sandbox.adm1.json`, J(data('own', 1, { useTurso: true, tursoUrl: `http://127.0.0.1:${WAY}` })));
  c0 = kept().length; const before = J(raw()); const D = await up('D', 7105, { keep: true, env, own: true }); codes = new Set([await buy(D, 'o', 'Own')]); await zz(500);
  const here = () => text(fs.readFileSync(`${D0.sbDir}/db.sandbox.adm1.json`, 'utf8')); check('6 a save is stored on this server, the store is not touched', [[...codes], here(), J(raw()) === before, kept().length - c0], [[201], 'own0/Own', true, 0]);
  for (let i = 0; i < 20; i++) codes.add(await buy(D, 'o' + i, 'Own ' + i)); await zz(500); check('6 20 more saves: the same', [[...codes], here().split(',').length, J(raw()) === before, kept().length - c0], [[201], 21, true, 0]);
  await restore(D, data('back', 1)); await zz(500); check('6 a restore there: the same', [here(), J(raw()) === before, kept().length - c0], ['back0/', true, 0]);
};
try { await run(); } catch (e) { bad++; console.log('ERR', e.stack.slice(0, 500)); } finally { for (const s of S) await s.stop(); proxy.close(); cs.close(); }
console.log(`${n - bad} of ${n} steps passed`); process.exit(bad ? 1 : 0);
