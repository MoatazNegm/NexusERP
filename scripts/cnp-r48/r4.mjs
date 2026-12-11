// Sheet FB3390 extended, section R4-1 (steps 54-63) - R48 release 2 round 4 (validator round 3 must-fix + two nice-to-haves):
// a corrected row and its reversal read the same way, so ORIGINAL + REVERSAL + CORRECTED net to zero per analysis value in every shape
// (old v1.0001321 rows without a stamp, v1.0001322 stamped rows, v1.0001323 rows; correction, reversal of a correction, correction of a
// correction, reversal of that); /entries refuses an impossible date; a void row matches its voided payment by RESOLVED cash box.
// One private server on the made-up data of r4mk.mjs:
//   node scripts/cnp-r48/r4mk.mjs scripts/cnp-r48/r4old.json; SEED=scripts/cnp-r48/r4old.json scripts/cnp-r48/run-private.sh 9802 scripts/cnp-r48/r4.mjs
import { call, sbDb, ck, done, near } from './lib.mjs';
const ar = (r) => Boolean(r && r.j && r.j.errorAr && /[؀-ۿ]/.test(r.j.errorAr));
const err = (r) => String((r && r.j && r.j.error) || '');
const byId = (id) => sbDb().ledger.find((l) => l.id === id);
const L = (n) => `LEDGER:${n.toLowerCase()}`;
const posAll = async (kind) => { const p = await call('GET', `/api/v1/finance/cnp/positions?kind=${kind}`); return { m: Object.fromEntries(((p.j && p.j.rows) || []).map((r) => [r.cnpId, Number(r.net)])), rc: Boolean(p.j && p.j.reconcile && p.j.reconcile.equal), s: p.s }; };
const tags = async () => ((await call('GET', '/api/v1/finance/cnp/ledger-tags')).j || {}).rows || {};
// the counter value a row reads (LEDGER / USER automatic tag), as the Ledger tags show it
const ctr = (rows, id) => (((rows[id] || {}).tags) || []).filter((t) => (t.kind === 'LEDGER' || t.kind === 'USER') && t.source !== 'manual').map((t) => t.id).join(',');
const zero = (m, ids) => ids.every((id) => near(m[id] || 0, 0));
const vals = (m, ids) => ids.map((id) => `${id}=${m[id] || 0}`).join(' ');
const reverse = (id) => call('POST', `/api/v1/ledger/${id}/reverse`, { reason: 'made-up reversal' });
const correct = (id, o) => call('POST', `/api/v1/ledger/${id}/correct`, { reason: 'made-up correction', description: 'made-up r4 corrected', ...o });
const last = () => { const d = sbDb(); return d.ledger[d.ledger.length - 1]; };
const d0 = sbDb();
if (!(d0.orders.length >= 3 && d0.customers.length >= 2 && d0.users.length >= 8 && d0.users.every((u) => u.username === u.username.toLowerCase()) && d0.ledger.some((l) => l.id === 'r4s1_c_rev'))) { console.log('EMPTY OR WRONG SANDBOX: stop'); process.exit(2); }
const OLD = d0.ledger.filter((l) => /^r4s/.test(l.id)).map((l) => l.id);
const oldSnap = () => JSON.stringify(OLD.map(byId));
const snap0 = oldSnap();
let rows = await tags();
let LG = await posAll('LEDGER'), US = await posAll('USER');

// 54: v1.0001321 correction (no stamp, stale receiver) reversed by v1.0001321: To a ledger account (S1), a user (S7), a cash box (S8)
ck('R4-1 54: old corrections written before R48 (no stamp, receiver still the original Fuel) that changed To to S1 Util / User r4ua / Bank A and were reversed by the same old version: the corrected row and its reversal show the same counter value in Ledger tags; LEDGER analysis S1 Fuel, S1 Util, S7 Fuel, S8 Fuel = 0.00 and USER analysis r4ua = 0.00 (before: S1 Util -250.00 / S1 Fuel +250.00, r4ua -270.00 / S7 Fuel +270.00, S8 Fuel +280.00)',
  ctr(rows, 'r4s1_c') === ctr(rows, 'r4s1_c_rev') && ctr(rows, 'r4s7_c') === ctr(rows, 'r4s7_c_rev') && ctr(rows, 'r4s8_c') === ctr(rows, 'r4s8_c_rev')
  && zero(LG.m, [L('S1 Fuel'), L('S1 Util'), L('S7 Fuel'), L('S8 Fuel')]) && zero(US.m, ['USER:r4ua']),
  [ctr(rows, 'r4s1_c'), ctr(rows, 'r4s1_c_rev'), ctr(rows, 'r4s7_c'), ctr(rows, 'r4s7_c_rev'), ctr(rows, 'r4s8_c'), ctr(rows, 'r4s8_c_rev'), vals(LG.m, [L('S1 Fuel'), L('S1 Util'), L('S7 Fuel'), L('S8 Fuel')]), vals(US.m, ['USER:r4ua'])]);

// 55: v1.0001321 correction reversed by v1.0001322 (the reversal carries a stamp derived from the stale receiver S2 Fuel)
ck('R4-1 55: an old correction without a stamp (To S2 Util, receiver S2 Fuel) reversed by v1.0001322 (stamp S2 Fuel): both read S2 Fuel; LEDGER S2 Fuel and S2 Util = 0.00 (before: S2 Util -260.00 / S2 Fuel +260.00)',
  ctr(rows, 'r4s2_c') === ctr(rows, 'r4s2_c_rev') && ctr(rows, 'r4s2_c_rev') === L('S2 Fuel') && zero(LG.m, [L('S2 Fuel'), L('S2 Util')]),
  [ctr(rows, 'r4s2_c'), ctr(rows, 'r4s2_c_rev'), vals(LG.m, [L('S2 Fuel'), L('S2 Util')])]);

// 56: correction of a correction (S4 both 1321, S10 second one by 1322 stamped): the live row keeps its stored / stale value, the rest nets
ck('R4-1 56: correction of a correction written by old versions (S4: both v1.0001321, last one To S4 Rent 410.00; S10: v1.0001321 then v1.0001322 To S10 Rent 420.00 stamped S10 Fuel): S4 Util, S4 Rent, S10 Util, S10 Rent = 0.00; S4 Fuel = -410.00 and S10 Fuel = -420.00 (the live row as stored, like a v1.0001322 stamp, D5); each corrected row reads like its reversal (before: S4 Util -250.00, S4 Rent -410.00, S4 Fuel +250.00)',
  zero(LG.m, [L('S4 Util'), L('S4 Rent'), L('S10 Util'), L('S10 Rent')]) && near(LG.m[L('S4 Fuel')], -410) && near(LG.m[L('S10 Fuel')], -420)
  && ctr(rows, 'r4s4_c') === ctr(rows, 'r4s4_c_rev') && ctr(rows, 'r4s10_c') === ctr(rows, 'r4s10_c_rev'),
  [vals(LG.m, [L('S4 Fuel'), L('S4 Util'), L('S4 Rent'), L('S10 Fuel'), L('S10 Util'), L('S10 Rent')]), ctr(rows, 'r4s4_c'), ctr(rows, 'r4s4_c_rev'), ctr(rows, 'r4s10_c'), ctr(rows, 'r4s10_c_rev')]);

// 57: the tip reverses an old correction without a stamp (S3) and a v1.0001322 stamped one (S5) and an old corrected-again row (S9)
const r3 = await reverse('r4s3_c'), r5 = await reverse('r4s5_c'), r9 = await reverse('r4s9_c_c');
rows = await tags(); LG = await posAll('LEDGER');
const ca = (r) => (((r.j && r.j.reversal && r.j.reversal.cnpAuto && r.j.reversal.cnpAuto.tags) || []).filter((t) => t.kind === 'LEDGER' || t.kind === 'USER').map((t) => t.id).join(','));
ck('R4-1 57: Reverse now of an old correction without a stamp (S3, To S3 Util, receiver S3 Fuel), of a v1.0001322 correction (S5, To S5 Rent, stamp S5 Fuel) and of an old corrected-again row (S9, To S9 Rent 330.00) is done (201); each reversal is stamped with the value its original reads; every S3 / S5 / S9 account = 0.00',
  r3.s === 201 && r5.s === 201 && r9.s === 201 && ca(r3) === ctr(rows, 'r4s3_c') && ca(r5) === ctr(rows, 'r4s5_c') && ca(r9) === ctr(rows, 'r4s9_c_c')
  && zero(LG.m, ['S3', 'S5', 'S9'].flatMap((k) => [L(`${k} Fuel`), L(`${k} Util`), L(`${k} Rent`)])),
  [r3.s, err(r3), ca(r3), ctr(rows, 'r4s3_c'), r5.s, ca(r5), r9.s, ca(r9), ctr(rows, 'r4s9_c_c'), vals(LG.m, ['S3', 'S5', 'S9'].flatMap((k) => [L(`${k} Fuel`), L(`${k} Util`), L(`${k} Rent`)]))]);

// 58: v1.0001323 plain correction (To a new ledger account) and its reversal; correction of a correction and a reversal of that
const e1 = await call('POST', '/api/v1/ledger', { type: 'COST', amount: 300, description: 'made-up r4 S6 a', fromAccount: 'Main Cash', toAccount: 'S6 Fuel', moneyAccount: 'ma_cash' }); const E1 = last();
const c1 = await correct(E1.id, { type: 'COST', amount: 300, fromAccount: 'Main Cash', toAccount: 'S6 Util' }); const C1 = last();
const LGa = await posAll('LEDGER');
const v1 = await reverse(C1.id);
const e2 = await call('POST', '/api/v1/ledger', { type: 'COST', amount: 150, description: 'made-up r4 S6 b', fromAccount: 'Main Cash', toAccount: 'S6 Fuel', moneyAccount: 'ma_cash' }); const E2 = last();
const c2 = await correct(E2.id, { type: 'COST', amount: 150, fromAccount: 'Main Cash', toAccount: 'S6 Util' }); const C2 = last();
const c3 = await correct(C2.id, { type: 'COST', amount: 175, fromAccount: 'Main Cash', toAccount: 'S6 Rent' }); const C3 = last();
const v3 = await reverse(C3.id);
LG = await posAll('LEDGER'); rows = await tags();
const auto = (r) => ((r && r.cnpAuto && r.cnpAuto.tags) || []).filter((t) => t.kind === 'LEDGER' || t.kind === 'USER').map((t) => t.id).join(',');
ck('R4-1 58: v1.0001323: COST 300.00 Main Cash -> S6 Fuel corrected To S6 Util is stamped S6 Util (LEDGER S6 Util -300.00, S6 Fuel 0.00) and reversed (S6 Util 0.00); COST 150.00 -> S6 Fuel corrected To S6 Util, corrected again 175.00 To S6 Rent (stamped S6 Rent) and reversed: S6 Fuel, S6 Util, S6 Rent all 0.00',
  e1.s === 201 && c1.s === 201 && auto(C1) === L('S6 Util') && near(LGa.m[L('S6 Util')], -300) && near(LGa.m[L('S6 Fuel')] || 0, 0) && v1.s === 201
  && e2.s === 201 && c2.s === 201 && c3.s === 201 && auto(C3) === L('S6 Rent') && v3.s === 201 && zero(LG.m, [L('S6 Fuel'), L('S6 Util'), L('S6 Rent')]),
  [e1.s, c1.s, err(c1), auto(C1), vals(LGa.m, [L('S6 Fuel'), L('S6 Util')]), v1.s, c2.s, c3.s, err(c3), auto(C3), v3.s, vals(LG.m, [L('S6 Fuel'), L('S6 Util'), L('S6 Rent')])]);

// 59: v1.0001323 correction To a user and To a cash box, each reversed
const e4 = await call('POST', '/api/v1/ledger', { type: 'COST', amount: 120, description: 'made-up r4 S6 user', fromAccount: 'Main Cash', toAccount: 'S6 Fuel', moneyAccount: 'ma_cash' }); const E4 = last();
const c4 = await correct(E4.id, { type: 'COST', amount: 120, fromAccount: 'Main Cash', toAccount: 'User r4ub' }); const C4 = last();
const US1 = await posAll('USER');
const v4 = await reverse(C4.id);
const e5 = await call('POST', '/api/v1/ledger', { type: 'COST', amount: 90, description: 'made-up r4 S6 box', fromAccount: 'Main Cash', toAccount: 'S6 Fuel', moneyAccount: 'ma_cash' }); const E5 = last();
const c5 = await correct(E5.id, { type: 'COST', amount: 90, fromAccount: 'Main Cash', toAccount: 'Bank A' }); const C5 = last();
const E5b = byId(E5.id);
const v5 = await reverse(E5.id);
LG = await posAll('LEDGER'); const US2 = await posAll('USER');
ck('R4-1 59: v1.0001323: COST 120.00 Main Cash -> S6 Fuel corrected To "User r4ub" is stamped USER r4ub (USER r4ub -120.00) and reversed (0.00); COST 90.00 -> S6 Fuel corrected To the cash box Bank A is refused as a transfer (400, English and Arabic, nothing written, entry neither reversed nor corrected) and the entry is then reversed: S6 Fuel 0.00 and r4ub 0.00 at the end',
  e4.s === 201 && c4.s === 201 && auto(C4) === 'USER:r4ub' && near(US1.m['USER:r4ub'], -120) && v4.s === 201 && near(US2.m['USER:r4ub'] || 0, 0)
  && e5.s === 201 && c5.s === 400 && ar(c5) && C5.id === E5.id && !E5b.reversedBy && !E5b.correctedBy && v5.s === 201 && zero(LG.m, [L('S6 Fuel'), L('S6 Util'), L('S6 Rent')]),
  [c4.s, err(c4), auto(C4), US1.m['USER:r4ub'], v4.s, US2.m['USER:r4ub'], c5.s, err(c5).slice(0, 80), ar(c5), v5.s, vals(LG.m, [L('S6 Fuel')])]);

// 60: every kind still reconciles, the reads wrote nothing to the old rows (apart from the reversals of step 57 linking back)
const kinds = ['LEDGER', 'USER', 'MONEY', 'CUSTOM', 'CUSTOMER', 'SUPPLIER', 'ORDER', 'PROJECT', 'WALLET', 'TAX'];
const rcs = []; for (const k of kinds) { const p = await posAll(k); rcs.push(`${k}:${p.s}/${p.rc}`); }
const snapNow = JSON.parse(oldSnap()).filter((r) => !['r4s3_c', 'r4s5_c', 'r4s9_c_c'].includes(r.id));
const snapBefore = JSON.parse(snap0).filter((r) => !['r4s3_c', 'r4s5_c', 'r4s9_c_c'].includes(r.id));
ck('R4-1 60: positions of all 10 analysis kinds answer 200 and reconcile (equal = true); reading old rows wrote nothing to them',
  rcs.every((x) => x.endsWith(':200/true')) && JSON.stringify(snapNow) === JSON.stringify(snapBefore), [rcs.join(' '), JSON.stringify(snapNow) === JSON.stringify(snapBefore)]);

// 61-62 (validator nice-to-have n1): /entries refuses an impossible date; real and empty dates unchanged
const n1a = await call('GET', '/api/v1/finance/cnp/entries?cnpId=cnp_tr&to=2026-13-45');
const n1b = await call('GET', '/api/v1/finance/cnp/entries?cnpId=cnp_tr&from=2026-02-30');
const n1c = await call('GET', `/api/v1/finance/cnp/entries?kind=LEDGER&cnpId=${encodeURIComponent(L('S6 Fuel'))}&to=2026-13-45`);
ck('R4-1 61: Cost & Profit entries with to=2026-13-45, from=2026-02-30, and the LEDGER drill-down with to=2026-13-45 are refused (400, "dates are YYYY-MM-DD", English and Arabic), before they answered every row as if no limit was set',
  n1a.s === 400 && /YYYY-MM-DD/.test(err(n1a)) && ar(n1a) && n1b.s === 400 && ar(n1b) && n1c.s === 400 && ar(n1c), [n1a.s, err(n1a), n1b.s, n1c.s]);
const all = await call('GET', '/api/v1/finance/cnp/entries?cnpId=cnp_tr');
const emp = await call('GET', '/api/v1/finance/cnp/entries?cnpId=cnp_tr&from=&to=');
const rng = await call('GET', '/api/v1/finance/cnp/entries?cnpId=cnp_tr&from=2024-02-29&to=2027-12-31&tz=120');
const nar = await call('GET', '/api/v1/finance/cnp/entries?cnpId=cnp_tr&from=2026-11-20&to=2026-11-20');
const n = (r) => ((r.j && r.j.rows) || []).length;
ck('R4-1 62: Cost & Profit entries of Transport without dates, with empty dates, and with a real range 2024-02-29 .. 2027-12-31 (tz 120) give the same rows (200); one real day (2026-11-20) gives fewer rows',
  all.s === 200 && emp.s === 200 && rng.s === 200 && nar.s === 200 && n(all) > 0 && n(emp) === n(all) && n(rng) === n(all) && n(nar) < n(all), [all.s, n(all), emp.s, n(emp), rng.s, n(rng), nar.s, n(nar)]);

// 63 (validator nice-to-have n2): voided payments whose stored records name the cash box by label match their void rows by resolved box
const rw = await tags();
const mOf = (id) => ((rw[id] && rw[id].tags) || []).filter((t) => t.kind === 'MONEY').map((t) => t.id).join(',');
const evOf = (id) => { const t = (rw[id] && rw[id].tags) || []; return t.length; };
ck('R4-1 63: Ledger tags of two void rows of PO-101 (400.00 each, rows ma_bank / ma_cash, stored payments naming "Bank A" / "Main Cash" by label) and two of PO-102 (300.00 each, rows naming "Bank A" / "Main Cash" by label, payments ma_bank / ma_cash), each row dated 1 ms from the OTHER void: every Bank A void row shows MONEY Bank A and every Main Cash row MONEY Main Cash',
  mOf('led_r4_void_bank') === 'MONEY:ma_bank' && mOf('led_r4_void_cash') === 'MONEY:ma_cash' && mOf('led_r4_void2_bank') === 'MONEY:ma_bank' && mOf('led_r4_void2_cash') === 'MONEY:ma_cash',
  [mOf('led_r4_void_bank'), mOf('led_r4_void_cash'), mOf('led_r4_void2_bank'), mOf('led_r4_void2_cash'), evOf('led_r4_void2_bank')]);
done();
