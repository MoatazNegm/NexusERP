// R48 release 2 WP-E (FB3397): speed of the CnP read paths on a big made-up sandbox (no real data).
//   make the seed:  node scripts/cnp-r48/perf.mjs mk <out.json> <N movements>   (default 20000)
//   measure:        SEED=<out.json> NODE=<node> TMPDIR=<folder under /home> scripts/cnp-r48/run-private.sh 9250 scripts/cnp-r48/perf.mjs
// The seed mixes the shapes the app keeps: R48 ledger rows with lines of several kinds (with and without the stored cnpAuto stamp),
// R47 rows with CnP accounts / orders / projects, OLD rows written before CnP (tags derived at read), order payments without a
// ledger row. Timing = wall time of one HTTP answer from the private server (first call, then the best of 3) and of the pure
// functions in this process. Target (task): < 1 s for 20,000 events.
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { baseDb } from './seed.mjs';
const MODE = process.argv[2];
if (MODE === 'mk') {
  const out = process.argv[3]; const N = Number(process.argv[4] || 20000);
  const db = baseDb();
  const day = (i) => new Date(Date.UTC(2026, 0, 1) + (i % 340) * 86400000 + (i % 1440) * 60000).toISOString();
  const M = (ma) => ({ kind: 'money', id: ma, name: ma === 'ma_cash' ? 'Main Cash' : 'Bank A' });
  const G = (n) => ({ kind: 'ledger', id: n, name: n });
  for (let i = 0; i < N; i++) {
    const a = 100 + (i % 97) * 3; const k = i % 6; const id = `perf_${i}`;
    if (k === 0) db.ledger.push({ id, type: 'COST', amount: a, date: day(i), description: `made-up perf cost ${i}`, fromAccount: 'Main Cash', toAccount: 'Office Rent', moneyAccount: 'ma_cash', user: 'mu_fin',
      payer: M('ma_cash'), receiver: G('Office Rent'), nature: 'EXPENSE', cnpVersion: 1,
      cnp: [{ cnpId: 'CUSTOMER:cu1', amount: a, pct: 100 }, { cnpId: 'SUPPLIER:su1', amount: Math.round(a * 40) / 100, pct: 40 }, { cnpId: 'USER:ali', amount: 50 }, { cnpId: 'cnp_tr', amount: 20 }],
      ...(i % 12 === 0 ? {} : { cnpAuto: { v: 2, tags: [{ kind: 'LEDGER', id: 'LEDGER:office rent', name: 'Office Rent', amount: a }, { kind: 'MONEY', id: 'MONEY:ma_cash', name: 'Main Cash', amount: a }] } }) });
    else if (k === 1) db.ledger.push({ id, type: 'ADDITION', amount: a, date: day(i), description: `made-up perf income ${i}`, fromAccount: 'Misc Income', toAccount: 'Bank A', moneyAccount: 'ma_bank', user: 'mu_fin',
      payer: G('Misc Income'), receiver: M('ma_bank'), nature: 'INCOME', cnpVersion: 1, cnp: [{ cnpId: 'ORDER:o1', amount: a, pct: 100 }, { cnpId: 'TAX:SETTLEMENT', amount: 10 }] });
    else if (k === 2) db.ledger.push({ id, type: 'COST', amount: a, date: day(i), description: `made-up old cost ${i}`, fromAccount: 'Bank A', toAccount: 'Fuel', user: 'mu_fin' });
    else if (k === 3) db.orders[i % 3].payments = [...(db.orders[i % 3].payments || []), { amount: a, date: day(i), user: 'mu_fin', receiptNumber: `RCV-PERF-${i}`, memo: 'made-up' }];
    else if (k === 4) db.ledger.push({ id, type: 'COST', amount: a, date: day(i), description: `made-up perf r47 ${i}`, fromAccount: 'Bank A', toAccount: 'Utilities', moneyAccount: 'ma_bank', user: 'mu_fin',
      payer: M('ma_bank'), receiver: G('Utilities'), nature: 'EXPENSE', cnpVersion: 1, cnp: [{ cnpId: 'PROJECT:cu1:Tower', amount: Math.round(a * 30) / 100, pct: 30 }, { cnpId: 'cnp_mk', amount: 5 }] });
    else db.ledger.push({ id, type: 'ADDITION', amount: a, date: day(i), description: `made-up old income ${i}`, fromAccount: 'Misc Income', toAccount: 'Main Cash', user: 'mu_fin' });
  }
  fs.writeFileSync(out, JSON.stringify(db));
  console.log('seed', out, 'ledger', db.ledger.length, 'order payments', db.orders.reduce((s, o) => s + (o.payments || []).length, 0));
  process.exit(0);
}
const { call } = await import('./lib.mjs');
const APP = process.env.APP_DIR || path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const results = [];
const ck = (name, cond, info = '') => { results.push([name, Boolean(cond)]); console.log((cond ? 'PASS ' : 'FAIL ') + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 400))); };
const time = async (p) => { const t0 = performance.now(); const r = await call('GET', p); return { ms: Math.round(performance.now() - t0), r }; };
const best = async (p) => { const first = await time(p); let b = first.ms; for (let i = 0; i < 3; i++) b = Math.min(b, (await time(p)).ms); return { first: first.ms, best: b, r: first.r }; };
const sb = JSON.parse(fs.readFileSync(process.env.SBFILE, 'utf8'));
const owners = new Set((sb.ledger || []).map((l) => String(l.user || '').toLowerCase()));
ck(`FB3397 0: the sandbox is not empty: ${sb.ledger.length} ledger rows, owner tags lowercase (${[...owners].join(',')})`, sb.ledger.length >= 1000 && [...owners].every((u) => u === u.toLowerCase()), [sb.ledger.length, [...owners]]);
const ops = await best('/api/v1/finance/operations-log?from=2026-01-01&to=2026-12-31');
const nEv = ((ops.r.j && ops.r.j.rows) || []).length;
console.log(`events in the operations log 2026: ${nEv}; operations-log first ${ops.first} ms, best ${ops.best} ms`);
const kinds = ['', 'CUSTOM', 'CUSTOMER', 'SUPPLIER', 'ORDER', 'PROJECT', 'WALLET', 'MONEY', 'LEDGER', 'TAX', 'USER'];
const pos = {};
for (const k of kinds) { const x = await best(`/api/v1/finance/cnp/positions?from=2026-01-01&to=2026-12-31${k ? `&kind=${k}` : ''}`); pos[k || 'R47'] = [x.first, x.best, x.r.s]; }
console.log('positions per kind [first ms, best ms, status]: ' + JSON.stringify(pos));
const tags = await best('/api/v1/finance/cnp/ledger-tags');
const nTags = Object.keys((tags.r.j && tags.r.j.rows) || {}).length;
console.log(`ledger-tags: ${nTags} rows keyed, ${Math.round(JSON.stringify(tags.r.j || {}).length / 1024)} KB, first ${tags.first} ms, best ${tags.best} ms`);
{ // round 2 (information): the compact answer the Ledger uses, and one month of the year
  const cp = await best('/api/v1/finance/cnp/ledger-tags?compact=1');
  const mo = await best('/api/v1/finance/cnp/ledger-tags?compact=1&from=2026-03-01&to=2026-03-31');
  console.log(`ledger-tags compact: ${(cp.r.j && cp.r.j.items || []).length} items, ${Math.round(JSON.stringify(cp.r.j || {}).length / 1024)} KB, best ${cp.best} ms; one month: ${(mo.r.j && mo.r.j.items || []).length} items, ${Math.round(JSON.stringify(mo.r.j || {}).length / 1024)} KB, best ${mo.best} ms`);
}
const worstPos = Math.max(...Object.values(pos).map((v) => v[1]));
ck(`FB3397 a: ${nEv} events (>= 20,000) in the year`, nEv >= 20000, nEv);
ck(`FB3397 b: positions of every kind answer 200 in under 1 s each on ${nEv} events (worst best-of-3 ${worstPos} ms; first calls ${Math.max(...Object.values(pos).map((v) => v[0]))} ms)`, Object.values(pos).every((v) => v[2] === 200 && v[1] < 1000), pos);
ck(`FB3397 c: the Ledger tags of all rows answer 200 in under 1 s (best ${tags.best} ms, first ${tags.first} ms, ${nTags} rows)`, tags.r.s === 200 && tags.best < 1000 && nTags >= 20000, [tags.r.s, tags.best, nTags]);
// the pure read path in this process (no HTTP): operations log + tags of every event + positions of the 10 kinds
const C = await import(path.join(APP, 'shared', 'cnp.js'));
const O = await import(path.join(APP, 'shared', 'operationsLog.js'));
const t0 = performance.now();
const evs = O.computeOperationsLog(sb, {});
const t1 = performance.now();
const ctx = C.dimContext(sb);
let nTagged = 0;
for (const ev of evs) { if (ev && (ev.direction === 'in' || ev.direction === 'out')) { const r = C.tagsOfEvent(ev, C.cnpRowOfEvent(ev, ctx), ctx); nTagged += r && r.tags ? 1 : 0; } }
const t2 = performance.now();
console.log(`pure: operations log ${Math.round(t1 - t0)} ms (${evs.length} events), tags of ${nTagged} events ${Math.round(t2 - t1)} ms`);
ck(`FB3397 d: in-process, the operations log plus the tags of all ${nTagged} money events take ${Math.round(t2 - t0)} ms (< 1,000)`, t2 - t0 < 1000 && nTagged >= 20000, [t1 - t0, t2 - t1, nTagged]);
const f = results.filter((r) => !r[1]);
console.log(`TOTAL ${results.length} PASS ${results.length - f.length} FAIL ${f.length}`);
process.exit(f.length ? 1 : 0);
