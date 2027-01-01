// section A, node a.mjs erp|qrp <app tree with node_modules>. Two or three servers of one app on one made-up cloud store. Made-up data only.
import fs from 'node:fs'; import path from 'node:path';
import { begin, inst, data, cloud, zz, J, order } from './lib.mjs';
const [kind, src] = process.argv.slice(2), many = kind === 'qrp'; const cs = await begin(); const live = data('L', 2); const S = []; let n = 0, bad = 0;
const check = (name, got, want) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' got ' + J(got).slice(0, 200) + ' want ' + J(want).slice(0, 120)}`); };
const row = (id = 'sandbox.adm1') => { const r = cloud.db.prepare('select json_data j from nexus_state where id=?').get(id); return r ? JSON.parse(r.j).orders.map(o => o.id).join(',') : null; };
const ids = (t, k) => Array.from({ length: k }, (_, i) => t + i).join(',');
const restore = (s, d, h) => s.call('POST', '/api/v1/restore', d, h);
const polls = async (list, k, h) => { const seen = new Set(); for (let i = 0; i < k; i++) { seen.add(await list[i % list.length].orders(h)); await zz(120); } return [...seen]; };
const LIVE = { 'x-sandbox-owner': '' };
try {
  const up = async (name, port, o = {}) => { const s = await inst(name, kind, src, port, { live, ...o }); S.push(s); await zz(1200); if (S.length > 1 && many) s.cookie = S[0].cookie; else await s.login(); return s; };
  const A = await up('A', 7101); await restore(A, data('old', 3)); await zz(300);
  const B = await up('B', 7102);
  check('1 both servers show the data of the sandbox', await polls([A, B], 4), [ids('old', 3)]);
  check('2 restore answers', (await restore(A, data('new', 2))).code, 200);
  check('2 only the restored data on both servers, 12 looks', await polls([B, A], 12), [ids('new', 2)]);
  check('3 the shared store holds the restored data', row(), ids('new', 2));
  const c = await B.call('POST', '/api/v1/customers', { name: 'Made-up buyer', id: 'cust1' });
  check('4 a save on the other server works', c.code < 300, true); await zz(300);
  check('4 and does not bring the old data back', [row(), ...(await polls([A, B], 4))], [ids('new', 2), ids('new', 2)]);
  check('4 the save is seen on the first server', (await A.call('GET', '/api/v1/customers')).body.length, 1);
  check('5 sign-in on the other server keeps it', [await B.login(), await B.orders(), row()], [200, ids('new', 2), ids('new', 2)]);
  const C = await up('C', 7103); check('6 a server started later', await polls([C, A, B], 6), [ids('new', 2)]);
  check('7 live data untouched', [await A.orders(LIVE), await B.orders(LIVE)], [ids('L', 2), ids('L', 2)]);
  // a save on B races with a restore on A
  cloud.delay = 60; for (let i = 0; i < 4; i++) { await Promise.all([restore(A, data('r' + i + '_', 2)), B.call('POST', '/api/v1/customers', { name: 'Racer ' + i }), C.orders()]); }
  cloud.delay = 0; await zz(500); check('8 save and restore at the same moment: the restore stands everywhere', [row(), ...(await polls([A, B, C], 6))], [ids('r3_', 2), ids('r3_', 2)]);
  // the backup carries settings of its own
  await restore(B, data('own', 2, { useTurso: false })); await zz(300); check('9 a backup whose own cloud switch is off', [row(), ...(await polls([A, B], 4))], [ids('own', 2), ids('own', 2)]);
  // cloud away
  cloud.failPush = true; const d = await restore(A, data('late', 2)); check('10 restore while the store takes nothing', d.code, many ? 503 : 200);
  if (!many) { check('10 the server shows it', await A.orders(), ids('late', 2)); await A.stop(); const A2 = await inst('A', kind, src, 7104, { keep: true }); S.push(A2); await zz(1000); await A2.login(); check('10 also after a restart', await A2.orders(), ids('late', 2)); cloud.failPush = false; await A2.orders(); await zz(300); check('10 it is sent when the store is back', [row(), await B.orders()], [ids('late', 2), ids('late', 2)]); A2.cookie && (S[0] = A2); }
  cloud.failPush = false; const X = S[0]; if (many) { await restore(X, data('late', 2)); await zz(200); }
  // restore in live with bundled sandboxes, and live itself
  check('11 live restore with a bundled sandbox', (await restore(X, { ...data('LV', 3), _sandboxes: { adm1: data('sb', 2) } }, LIVE)).code, 200); await zz(2000);
  check('11 sandbox on every server', await polls([B, X, C], 6), [ids('sb', 2)]);
  if (many) check('11 live on every server', await polls([B, X, C], 6, LIVE), [ids('LV', 3)]);
  await restore(X, data('last', 1)); check('12 a sandbox restore leaves live alone', [row('live'), await X.orders(LIVE)], [ids('LV', 3), ids('LV', 3)]);
} catch (e) { bad++; console.log('ERR', e.stack.slice(0, 500)); } finally { for (const s of S) await s.stop(); cs.close(); }
console.log(`${n - bad} of ${n} steps passed`); process.exit(bad ? 1 : 0);
