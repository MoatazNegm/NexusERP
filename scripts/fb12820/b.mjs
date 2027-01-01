// section B, node b.mjs erp|qrp <tree>: the archive restore on two servers, one server without the cloud, a cloud that hangs.
import fs from 'node:fs'; import path from 'node:path'; import { begin, inst, data, cloud, zz, J } from './lib.mjs';
const [kind, src] = process.argv.slice(2); const cs = await begin(); const S = []; let n = 0, bad = 0; const live = data('L', 2);
const check = (name, got, want) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' got ' + J(got).slice(0, 200)}`); };
const up = async (name, port, o = {}) => { const s = await inst(name, kind, src, port, { live, ...o }); S.push(s); await zz(1000); if (kind === 'qrp' && S.length > 1) s.cookie = S[0].cookie; else await s.login(); return s; };
try {
  const A = await up('A', 7101); await A.call('POST', '/api/v1/restore', data('arch', 2));
  const ar = Buffer.from(await (await fetch('http://127.0.0.1:7101/api/v1/full-backup?password=p1', { headers: { cookie: A.cookie, 'x-user': 'adm1', 'x-sandbox-owner': 'adm1' } })).arrayBuffer());
  await A.call('POST', '/api/v1/restore', data('old', 3)); await zz(200); const B = await up('B', 7102); await B.orders();
  const f = new FormData(); f.append('password', 'p1'); f.append('archive', new Blob([ar]), 'a.nxarchive');
  const r = await fetch('http://127.0.0.1:7101/api/v1/full-restore', { method: 'POST', body: f, headers: { cookie: A.cookie, 'x-user': 'adm1', 'x-sandbox-owner': 'adm1' } }); check('archive restore answers', r.status, 200); await zz(200);
  check('archive restore on both', [await B.orders(), await A.orders(), await B.orders()], Array(3).fill('arch0,arch1'));
  cloud.delay = 20000; const t = Date.now(); const o = await B.orders(); const s = (Date.now() - t) / 1000; check('a hanging cloud: answer within 7 s', [s < 7, kind === 'qrp' ? /^503/.test(o) : o === 'arch0,arch1'], [true, true]); cloud.delay = 0;
  const N = await inst('N', kind, src, 7105, { live, env: { TURSO_ENABLED: '0' } }); S.push(N); await N.login(); await N.call('POST', '/api/v1/restore', data('x', 1)); await N.call('POST', '/api/v1/restore', data('y', 2));
  check('without the cloud: as before, no note file', [await N.orders(), fs.readdirSync(N.sbDir).some(x => x.endsWith('.sync'))], ['y0,y1', false]);
} catch (e) { bad++; console.log('ERR', e.stack.slice(0, 400)); } finally { for (const s of S) await s.stop(); cs.close(); }
console.log(`${n - bad} of ${n} steps passed`); process.exit(bad ? 1 : 0);
