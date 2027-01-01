// section D, node d.mjs erp|qrp <tree>: saves on two servers at the same moment, two sandboxes, a team member, a server that lost its copy while the store is away.
import fs from 'node:fs'; import path from 'node:path'; import { begin, inst, data, cloud, zz, J, users, PASS } from './lib.mjs';
const [kind, src] = process.argv.slice(2), many = kind === 'qrp'; const cs = await begin(); const S = []; let n = 0, bad = 0;
const check = (name, got, want) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' got ' + J(got).slice(0, 220) + ' want ' + J(want).slice(0, 120)}`); };
const live = data('L', 2); live.users.push({ ...users[0], id: 'u2', username: 'adm2', name: 'Second' });
const row = (o = 'adm1') => JSON.parse(cloud.db.prepare('select json_data j from nexus_state where id=?').get('sandbox.' + o).j);
const ids = (o) => row(o).orders.map(x => x.id).join(','), TWO = { 'x-user': 'adm2', 'x-sandbox-owner': 'adm2' };
const cookies = {};
const signIn = async (s, u, environment = 'self') => { const r = await s.call('POST', '/api/v1/login', { username: u, password: PASS, environment }, { cookie: '' }); if (r.set) cookies[s.name + u] = r.set.split(';')[0]; return r.code; };
const as = (s, u, owner = u) => ({ 'x-user': u, 'x-sandbox-owner': owner, cookie: cookies[s.name + u] || '' });
const seen = async (s, u, owner) => s.orders(as(s, u, owner));
try {
  const up = async (name, port) => { const s = await inst(name, kind, src, port, { live }); S.push(s); await zz(1000); return s; };
  const A = await up('A', 7101), B = await up('B', 7102);
  for (const s of [A, B]) for (const u of ['adm1', 'adm2']) check(`sign-in ${s.name} ${u}`, await signIn(s, u), 200);
  // two sandboxes
  await A.call('POST', '/api/v1/restore', data('two', 2), as(A, 'adm2')); await A.call('POST', '/api/v1/restore', data('one', 1), as(A, 'adm1'));
  check('a restore in one sandbox leaves the other alone, on both servers', [ids('adm1'), ids('adm2'), await seen(B, 'adm1'), await seen(B, 'adm2')], ['one0', 'two0,two1', 'one0', 'two0,two1']);
  // a team member of sandbox adm1
  const inv = await A.call('POST', '/api/v1/sandbox/adm1/members', { username: 'adm2' }, as(A, 'adm1')); check('invite a member', inv.code < 300, true);
  check('the member signs in on the other server', await signIn(B, 'adm2', 'adm1'), 200); check('and sees the restored data', await seen(B, 'adm2', 'adm1'), 'one0');
  await signIn(B, 'adm2');
  // saves on both servers at the same moment: every confirmed one is in the store, a refused one says so in both languages
  cloud.delay = 80; const ok = [], no = []; const txt = 'عميل تجريبي "1" \\ é ';
  for (let i = 0; i < 8; i++) { const r = await Promise.all([A, B].map(s => s.call('POST', '/api/v1/customers', { id: `${s.name}${i}`, name: txt + s.name + i }, as(s, 'adm1')))); r.forEach((x, k) => (x.code < 300 ? ok : no).push([['A', 'B'][k] + i, x])); }
  cloud.delay = 0; await zz(500); const have = (row().customers || []).map(c => c.name).sort();
  check('every confirmed save is in the store and no refused one', have, ok.map(([k]) => txt + k).sort());
  check('some were refused (the case was met)', no.length > 0 && ok.length >= 8, true);
  check('a refusal is 409 with English and Arabic text', no.every(([, x]) => x.code === 409 && x.body.error && x.body.errorAr), true);
  for (const s of [A, B]) check(`the same list on ${s.name}`, (await s.call('GET', '/api/v1/customers', null, as(s, 'adm1'))).body.map(c => c.name).sort(), have);
  // server B lost its copy (new disk) and the store is away: a sign-in makes an empty sandbox there; it must not replace the stored one
  const b4 = J(row()); for (const f of fs.readdirSync(B.sbDir).filter(x => x.startsWith('db.sandbox.adm1.'))) fs.renameSync(path.join(B.sbDir, f), path.join(B.dir, 'old-' + f));
  cloud.failAll = true; const c = await signIn(B, 'adm1'); check('sign-in while the store is away', c, many ? 503 : 200); cloud.failAll = false;
  if (many) await signIn(B, 'adm1');
  check('store back: the stored sandbox is kept and shown', [await seen(B, 'adm1'), ids('adm1'), row().customers.length], ['one0', 'one0', JSON.parse(b4).customers.length]);
} catch (e) { bad++; console.log('ERR', e.stack.slice(0, 500)); } finally { for (const s of S) await s.stop(); cs.close(); }
console.log(`${n - bad} of ${n} steps passed`); process.exit(bad ? 1 : 0);
