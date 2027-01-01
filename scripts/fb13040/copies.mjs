// FB13040-FB13045 (t226): the store keeps the newest 10 automatic safety copies of the live data and the last one of every day (UTC); nothing else of it is ever
// deleted. Private servers on one made-up cloud store (scripts/fb12820), loopback only, made-up data.
import { begin, inst, data, cloud, zz, J } from '../fb12820/lib.mjs';
const [kind, src] = process.argv.slice(2), many = kind === 'qrp'; const cs = await begin(); const S = []; let n = 0, bad = 0; const db = cloud.db;
const check = (name, got, want) => { n++; const ok = J(got) === J(want); if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ' got ' + J(got).slice(0, 300) + ' want ' + J(want).slice(0, 200)}`); };
const LIVE = { 'x-sandbox-owner': '' }, rows = () => db.prepare('select id, json_data j, updated_at u, revision r from nexus_state order by id').all().map(r => ({ ...r })), ids = () => rows().map(r => r.id);
const live = () => rows().find(r => r.id === 'live'), names = (r) => (JSON.parse(r.j).customers || []).map(c => c.name);
const copies = () => ids().filter(i => /^live\.\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z$/.test(i) && !i.includes("-02-31T"));
const put = (id, j = '{"made":"up"}') => db.prepare('insert into nexus_state values (?, ?, ?, ?)').run(id, j, '2026-03-01 10:00:00', 1);
const lost = (before) => { const now = new Map(rows().map(r => [r.id, r])); return before.filter(r => r.id !== 'live' && J(now.get(r.id)) !== J(r)).map(r => r.id); }; // gone or changed
const buy = async (s, id, name) => { const c = (await s.call('POST', '/api/v1/customers', { id, name }, LIVE)).code; for (let i = 0; i < 100 && !names(live() || { j: '{}' }).includes(name); i++) await zz(20); return c; };
const up = async (name, port, o = {}) => { const s = await inst(name, kind, src, port, { live: data('L', 2), ...o }); S.push(s); await zz(800); if (many && S.length > 1) s.cookie = S[0].cookie; else check(name + ' signed in to the live data', await s.login('live'), 200); return s; };
const day = (d, n) => Array.from({ length: n }, (_, i) => `live.${d}T10-${String(i).padStart(2, '0')}-00-000Z`);
const OTHER = ['live.before-move', 'live.2026-03-02', 'live.2026-02-31T10-00-00-000Z', 'live.2026-03-02T10-00-00-000Z.old', 'LIVE.2026-03-02T10-01-00-000Z', 'kept.sandbox.adm1.2026-03-02T10-00-00-000Z.made-up', 'kept.live.2026-03-02T10-01-00-000Z.made-up', 'sandbox.other'];
const run = async () => {
  const A = await up('A', 7101); for (let i = 0; i < 50 && !live(); i++) await zz(100);
  // 1 many saves in one day
  const made = new Map(); let codes = new Set(); for (let i = 0; i < 40; i++) { const was = live().j; codes.add(await buy(A, 'c' + i, 'Buyer ' + i)); for (const r of rows()) if (/^live\./.test(r.id) && !made.has(r.id)) made.set(r.id, r.j === was); }
  await zz(300); const all = [...made.keys()].sort(), oneDay = new Set(all.map(x => x.slice(0, 15))).size === 1;
  check('1 40 saves stored, every copy held the data before its save', [[...codes], names(live()).length, [...made.values()].every(Boolean), all.length >= 40], [[201], 40, true, true]);
  check('1 the newest 10 copies are left', oneDay ? copies() : copies().slice(-10), all.slice(-10));
  // 2 several days, a day with one copy, 3 rows that are no such copy
  const d1 = day('2026-03-01', 5), d2 = day('2026-03-02', 12), d3 = day('2026-03-04', 1), d4 = day('2025-12-31', 2); [...d1, ...d2, ...d3, ...d4, ...OTHER].forEach(i => put(i)); let before = rows().filter(r => !copies().slice(-10).includes(r.id));
  codes = new Set([await buy(A, 'd1', 'Day one')]); await zz(200);
  check('2 of each day the last copy stays, also the only one of a day', copies().filter(i => i < 'live.2026-12'), [d4[1], d1[4], d2[11], d3[0]].sort());
  check('3 rows that are no such copy are unchanged: unreadable names, other rows, the copies kept of a replaced save', OTHER.filter(i => lost(before).includes(i) || !ids().includes(i)), []);
  before = rows().filter(r => /^live\.202[56]-(12-31|03)/.test(r.id) || OTHER.includes(r.id)); for (let i = 0; i < 15; i++) codes.add(await buy(A, 'e' + i, 'Later ' + i)); await zz(200); check('2 15 saves later they are all still there, unchanged', [[...codes], lost(before)], [[201], []]);
  // 4 the store refuses to delete
  day('2026-03-06', 3).forEach(i => put(i)); db.exec("create trigger no before delete on nexus_state begin select raise(abort, 'made-up fault'); end"); let c = copies().length, r0 = live().r; const f = [await buy(A, 'f1', 'While it fails'), await buy(A, 'f2', 'Again')]; await zz(200);
  const h = (await A.call('GET', '/api/health')).body; check('4 deleting fails: both saves are stored, nothing is gone, the server still writes', [f, names(live()).slice(-2), live().r - r0, copies().length - c, !!h.readOnly], [[201, 201], ['While it fails', 'Again'], 2, 2, false]);
  db.exec('drop trigger no'); await buy(A, 'f3', 'Works again'); await zz(200); check('4 the next save makes up for it', copies().filter(i => i.startsWith('live.2026-03-06')), ['live.2026-03-06T10-02-00-000Z']);
  // 5 two servers
  const keepers = rows().filter(r => /^live\.202[56]-(12-31|03)/.test(r.id) || OTHER.includes(r.id)); const B = await up('B', 7102); let stored = new Set(names(live())), sent = [];
  for (let k = 0; k < 8; k++) await Promise.all([A, B].map(async (s, i) => { const name = `Both ${k} ${i}`; const q = await s.call('POST', '/api/v1/customers', { id: `b${k}${i}`, name }, LIVE); sent.push(q.code); await zz(30); }));
  await zz(1000); check('5 two servers saving at once: day copies and other rows unchanged, at least 10 copies of now', [lost(keepers), copies().filter(i => i > 'live.2026-12').length >= 10, [...stored].every(x => names(live()).includes(x)), sent.includes(201)], [[], true, true, true]);
  // 6 a start with a smaller number in the setting, and a restore
  for (const s of S.splice(0)) await s.stop(); day('2026-03-08', 14).forEach(i => put(i)); before = rows(); const C = await up('C', 7103, { env: { TURSO_SNAPSHOT_KEEP: '2' } }); check('6 a start deletes nothing', before.filter(r => !ids().includes(r.id)).length, 0);
  await C.call('POST', '/api/v1/customers', { id: 'g', name: 'Small number' }, LIVE); await zz(800); check('6 a smaller number still leaves 10', [names(live()).includes('Small number'), copies().filter(i => i > 'live.2026-12').length >= 10, copies().filter(i => i.startsWith('live.2026-03-08')).length], [true, true, 1]);
// 7 a restore, a wipe: what they replace gets a name the rule never takes out
  const keptLive = () => rows().filter(r => /^kept\.live\.\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z\.[0-9a-f-]{36}$/.test(r.id)), k0 = keptLive().length;
  let was = live().j; before = rows(); const rr = await C.call('POST', '/api/v1/restore', data('R', 1), LIVE); await zz(800);
  check('7 a restore of the live data: the data before it is kept as kept.live.*, nothing is deleted', [rr.code, live().j.includes('"R0"'), keptLive().length - k0, keptLive().some(r => r.j === was), before.filter(r => !ids().includes(r.id)).length], [200, true, 1, true, 0]);
  const forEver = keptLive(); for (let i = 0; i < 14; i++) await buy(C, 'h' + i, 'After ' + i); await zz(200); check('7 14 saves later it is still there, unchanged', lost(forEver), []);
  was = live().j; const wr = await C.call('POST', '/api/v1/wipe', {}, LIVE); await zz(800); check('7 a wipe of the live data: the data before it is kept too', [wr.code, names(live()).length, keptLive().some(r => r.j === was), lost(forEver), lost(keepers)], [200, 0, true, [], []]);
  // 8 a restore right behind saves that still wait for a slow store
  await buy(C, 'w0', 'Before the slow store'); cloud.delay = 150; const fast = []; for (let i = 0; i < 4; i++) fast.push(C.call('POST', '/api/v1/customers', { id: 'w1' + i, name: 'Waiting ' + i }, LIVE)); let wc;
  if (many) { wc = (await Promise.all(fast)).map(r => r.code); } else { wc = []; for (const f of fast) wc.push((await f).code); }
  const r2 = await C.call('POST', '/api/v1/restore', data('Q', 1), LIVE); cloud.delay = 0; await zz(1200);
  check('8 saves that were answered before a restore are in what the restore keeps', [r2.code, live().j.includes('"Q0"'), wc.map((c, i) => c === 201 && !rows().some(r => /^(kept\.live|live)\./.test(r.id) && names(r).includes('Waiting ' + i))).filter(Boolean).length, keptLive().some(r => wc.every((c, i) => c !== 201 || names(r).includes('Waiting ' + i)))], [200, true, 0, true]);
  // 9 no safety copies switched on: a restore keeps what it replaces all the same
  await C.stop(); S.length = 0; const D = await up('D', 7104, { env: { TURSO_SNAPSHOT_KEEP: '0' } }); before = rows(); await buy(D, 'z', 'No copies'); await zz(300); const n0 = ids().length - before.length; was = live().j; const r3 = await D.call('POST', '/api/v1/restore', data('Z', 1), LIVE); await zz(800);
  check('9 with the setting 0 a save makes no copy, a restore still keeps what it replaces', [n0, r3.code, keptLive().some(r => r.j === was), before.filter(r => !ids().includes(r.id)).length], [0, 200, true, 0]);
  // 10 one server with its own disk: its copy has more orders than the store and wins at the start
  if (!many) { await D.stop(); S.length = 0; was = live().j; before = rows(); await up('E', 7105, { live: data('E', 5) }); await zz(1000); check('10 a local copy that wins at the start: the row it replaces is kept for ever', [live().j.includes('"E4"'), keptLive().some(r => r.j === was), before.filter(r => !ids().includes(r.id)).length], [true, true, 0]); }
};
try { await run(); } catch (e) { bad++; console.log('ERR', e.stack.slice(0, 500)); } finally { for (const s of S) await s.stop(); cs.close(); }
console.log(`${n - bad} of ${n} steps passed`); process.exit(bad ? 1 : 0);
