// section C, node c.mjs erp|qrp <tree>: a browser tab opened before the restore saves its old copy afterwards; then every server restarts.
import { begin, inst, data, cloud, zz, J, order } from './lib.mjs';
const [kind, src] = process.argv.slice(2); const cs = await begin(); const S = []; let n = 0, bad = 0; const live = data('L', 2);
const check = (name, got, want) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' got ' + J(got).slice(0, 220) + ' want ' + J(want).slice(0, 100)}`); };
const up = async (name, port, o = {}) => { const s = await inst(name, kind, src, port, { live, ...o }); S.push(s); await zz(1000); if (kind === 'qrp' && S.length > 1) s.cookie = S[0].cookie; else await s.login(); return s; };
const row = () => { const d = JSON.parse(cloud.db.prepare('select json_data j from nexus_state where id=?').get('sandbox.adm1').j); return d.orders.map(o => o.id + ':' + o.customerReferenceNumber).join(',') + '/' + (d.customers || []).map(c => c.name).join(','); };
const mk = (tag, ids, cust) => { const d = data(tag, 0); d.orders = ids.map(i => ({ ...order(i), customerReferenceNumber: tag + '-' + i })); d.customers = cust; return d; };
try {
  const A = await up('A', 7101); check('old in', (await A.call('POST', '/api/v1/restore', mk('OLD', ['same', 'gone'], [{ id: 'c1', name: 'Old name' }, { id: 'c2', name: 'Gone' }]))).code, 200); await zz(300);
  const B = await up('B', 7102);
  const tab = (await B.call('GET', '/api/v1/orders')).body, tabC = (await B.call('GET', '/api/v1/customers')).body;
  check('tab holds the old data', [tab.length, tabC.length, !!tab[0].recordRev], [2, 2, true]);
  await A.call('POST', '/api/v1/restore', mk('NEW', ['same'], [{ id: 'c1', name: 'New name' }])); await zz(200);
  const want = 'same:NEW-same/New name'; check('store after restore', row(), want);
  const by = id => tab.find(o => o.id === id);
  for (const [nm, s] of [['other server', B], ['restoring server', A]]) {
    const r1 = await s.call('PUT', '/api/v1/orders/same', { ...by('same'), customerName: 'Edited' }); check(nm + ': old copy of an order that also is in the backup is refused', r1.code, 409);
    const r2 = await s.call('PUT', '/api/v1/orders/gone', by('gone')); check(nm + ': old copy of an order that is gone', r2.code, 404);
    const r3 = await s.call('PUT', '/api/v1/customers/c2', tabC.find(c => c.id === 'c2')); check(nm + ': old copy of a customer that is gone', r3.code, 404);
    await zz(300); check(nm + ': store unchanged', row(), want);
  }
  const r4 = await B.call('PUT', '/api/v1/customers/c1', tabC.find(c => c.id === 'c1')); await zz(200); console.log('info stale save of one same customer: code ' + r4.code + ' store ' + row());
  await A.call('POST', '/api/v1/restore', mk('NEW2', ['same'], []));
  if (kind === 'erp') { for (const s of S.slice()) await s.stop(); const A2 = await inst('A', kind, src, 7104, { keep: true }), B2 = await inst('B', kind, src, 7105, { keep: true }); S.push(A2, B2); await zz(1500); await B2.login(); await A2.login(); check('after both restart', [await B2.orders(), await A2.orders(), row()], ['same', 'same', 'same:NEW2-same/']); }
  const E = await up('E', 7106), seen = new Set(); for (let i = 0; i < 14; i++) { seen.add((await E.call('GET', '/api/v1/orders')).body.map(o => o.customerReferenceNumber).join()); await zz(1000); } check('polling 14 s', [...seen], ['NEW2-same']);
} catch (e) { bad++; console.log('ERR', e.stack.slice(0, 500)); } finally { for (const s of S) await s.stop(); cs.close(); }
console.log(`${n - bad} of ${n} steps passed`); process.exit(bad ? 1 : 0);
