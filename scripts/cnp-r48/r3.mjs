// Sheet FB3390 extended, section R3-1 (steps 44-51) - R48 release 2 round 3: a Correct that changes From and / or To gives the corrected
// entry the payer / receiver, automatic tags, locked kinds and cnpAuto stamp of its NEW accounts (before: the original's, e.g. Fuel).
// One private server on the made-up data of r3mk.mjs (old corrected rows as v1.0001322 and v1.0001321 wrote them):
//   node scripts/cnp-r48/r3mk.mjs scripts/cnp-r48/r3old.json; SEED=scripts/cnp-r48/r3old.json scripts/cnp-r48/run-private.sh 9602 scripts/cnp-r48/r3.mjs
import { call, sbDb, ck, done, near } from './lib.mjs';
const money = (id, name) => ({ kind: 'money', id, name }), ledger = (id) => ({ kind: 'ledger', id, name: id }), user = (id, name) => ({ kind: 'user', id, name });
const ar = (r) => Boolean(r && r.j && r.j.errorAr && /[؀-ۿ]/.test(r.j.errorAr));
const err = (r) => String((r && r.j && r.j.error) || '');
const last = () => { const d = sbDb(); return d.ledger[d.ledger.length - 1]; };
const byId = (id) => sbDb().ledger.find(l => l.id === id);
const corrOf = (id) => sbDb().ledger.find(l => l.correctionOf === id);
const lm = (row) => Object.fromEntries(((row && row.cnp) || []).map(l => [l.cnpId, l.amount]));
const autoIds = (row) => ((row && row.cnpAuto && row.cnpAuto.tags) || []).map(t => t.id).sort().join(',');
const same = (a, b) => JSON.stringify(a || null) === JSON.stringify(b || null);
const MA = { ma_cash: 'Main Cash', ma_bank: 'Bank A' };
// COST: From = the cash box, To = the counter account; ADDITION: From = the counter account, To = the cash box (as Ledger > Add entry)
const entry = (type, amount, desc, counter, cnp, ma = 'ma_cash') => {
  const cRef = counter.startsWith('User ') ? user(counter.slice(5), counter.slice(5)) : ledger(counter), mRef = money(ma, MA[ma]);
  const out = type === 'COST';
  return call('POST', '/api/v1/ledger', { type, amount, description: desc, fromAccount: out ? MA[ma] : counter, toAccount: out ? counter : MA[ma], moneyAccount: ma,
    ...(cnp ? { payer: out ? mRef : cRef, receiver: out ? cRef : mRef, nature: out ? 'EXPENSE' : 'INCOME', cnp } : {}) });
};
const correct = (id, o) => call('POST', `/api/v1/ledger/${id}/correct`, { reason: 'made-up correction', description: 'made-up corrected', ...o });
const tagsOf = async (id) => { const j = (await call('GET', '/api/v1/finance/cnp/ledger-tags')).j; return (j && j.rows && j.rows[id]) || { tags: [], locked: [] }; };
const autoOf = (it, kind) => it.tags.filter(t => t.kind === kind && t.source !== 'manual').map(t => t.id).join(',');
const pos = async (kind, id) => { const p = await call('GET', `/api/v1/finance/cnp/positions?kind=${kind}`); const x = ((p.j && p.j.rows) || []).find(r => r.cnpId === id); return x ? Number(x.net) : 0; };
const strip = (l) => { const { id, date, payer, receiver, nature, cnp, cnpVersion, cnpAuto, logs, createdAt, timestamp, correctionOf, description, ...rest } = l || {}; return JSON.stringify(rest); };
const d0 = sbDb();
if (!(d0.orders.length >= 3 && d0.customers.length >= 2 && d0.users.length >= 6 && d0.users.every(u => u.username === u.username.toLowerCase()) && d0.ledger.some(l => l.id === 'ledger_old1322_c'))) { console.log('EMPTY OR WRONG SANDBOX: stop'); process.exit(2); }

// a: correct To (the validator's failing request): COST 410 Main Cash -> Fuel with Transport 100 % corrected to Office Rent sending Office Rent 100 % + Transport 100 %
const ea = await entry('COST', 410, 'made-up r3 a fuel', 'Fuel', [{ cnpId: 'cnp_tr', pct: 100 }]); const EA = last();
const ca = await correct(EA.id, { type: 'COST', amount: 410, fromAccount: 'Main Cash', toAccount: 'Office Rent', nature: 'EXPENSE', cnp: [{ cnpId: 'LEDGER:office rent', pct: 100 }, { cnpId: 'cnp_tr', pct: 100 }] });
const CA = corrOf(EA.id); const ta = await tagsOf(CA && CA.id);
const eda = CA ? await call('PUT', `/api/v1/finance/cnp/entries/${encodeURIComponent(CA.id)}`, { nature: 'EXPENSE', reason: 'made-up', cnp: [{ cnpId: 'LEDGER:fuel', pct: 100 }] }) : { s: 0 };
ck('R3-1 a: Correct of COST 410.00 Main Cash -> Fuel (Transport 100 %) to To Office Rent sending Office Rent 100 % + Transport 100 % is done (201): receiver Office Rent, cnpAuto LEDGER office rent + Main Cash (no Fuel), Office Rent not stored as a line (automatic), Transport 410.00; Ledger tags show Office Rent from the document and Ledger account locked; Edit CnP to Fuel 100 % is refused (400 EN/AR) naming Office Rent',
  ea.s === 201 && ca.s === 201 && CA && same(CA.receiver, ledger('Office Rent')) && same(CA.payer, money('ma_cash', 'Main Cash')) && autoIds(CA) === 'LEDGER:office rent,MONEY:ma_cash'
  && !('LEDGER:office rent' in lm(CA)) && near(lm(CA)['cnp_tr'], 410) && autoOf(ta, 'LEDGER') === 'LEDGER:office rent' && (ta.locked || []).includes('LEDGER')
  && eda.s === 400 && /Office Rent/.test(err(eda)) && ar(eda), [ca.s, err(ca), CA && CA.receiver, autoIds(CA), lm(CA), ta.tags, eda.s, err(eda)]);

// b: correct From: ADDITION Misc Income -> Main Cash (Transport 50 %) corrected to From Utilities; and COST Main Cash -> Fuel corrected to From Bank A (cash box Bank A)
const eb = await entry('ADDITION', 300, 'made-up r3 b misc', 'Misc Income', [{ cnpId: 'cnp_tr', pct: 50 }]); const EB = last();
const cb = await correct(EB.id, { type: 'ADDITION', amount: 300, fromAccount: 'Utilities', toAccount: 'Main Cash' }); const CB = corrOf(EB.id);
const eb2 = await entry('COST', 200, 'made-up r3 b2 fuel', 'Fuel', [{ cnpId: 'cnp_mk', pct: 100 }]); const EB2 = last();
const cb2 = await correct(EB2.id, { type: 'COST', amount: 200, fromAccount: 'Bank A', toAccount: 'Fuel', moneyAccount: 'ma_bank' }); const CB2 = corrOf(EB2.id);
ck('R3-1 b: Correct that changes From: ADDITION 300.00 Misc Income -> Main Cash to From Utilities gives payer Utilities, cnpAuto LEDGER utilities (no Misc Income), Transport 150.00 carried; COST 200.00 Main Cash -> Fuel to From Bank A (cash box Bank A) gives payer Bank A, receiver Fuel kept, cnpAuto Bank A + Fuel',
  eb.s === 201 && cb.s === 201 && CB && same(CB.payer, ledger('Utilities')) && same(CB.receiver, money('ma_cash', 'Main Cash')) && autoIds(CB) === 'LEDGER:utilities,MONEY:ma_cash' && near(lm(CB)['cnp_tr'], 150)
  && eb2.s === 201 && cb2.s === 201 && CB2 && same(CB2.payer, money('ma_bank', 'Bank A')) && same(CB2.receiver, ledger('Fuel')) && autoIds(CB2) === 'LEDGER:fuel,MONEY:ma_bank' && CB2.moneyAccount === 'ma_bank',
  [cb.s, err(cb), CB && CB.payer, autoIds(CB), cb2.s, err(cb2), CB2 && CB2.payer, autoIds(CB2)]);

// c: both sides + booking identical to a plain correction (apart from the analysis fields)
const ec = await entry('COST', 500, 'made-up r3 c fuel', 'Fuel', [{ cnpId: 'cnp_tr', amount: 100 }]); const EC = last();
const ecp = await entry('COST', 500, 'made-up r3 c plain', 'Fuel'); const ECP = last();
const both = { type: 'COST', amount: 450, fromAccount: 'Bank A', toAccount: 'Utilities', moneyAccount: 'ma_bank' };
const cc = await correct(EC.id, both); const CC = corrOf(EC.id);
const ccp = await correct(ECP.id, both); const CCP = corrOf(ECP.id);
ck('R3-1 c: Correct that changes both From and To (COST 500.00 Main Cash -> Fuel, Transport 100.00, to 450.00 Bank A -> Utilities) gives payer Bank A, receiver Utilities, cnpAuto Bank A + Utilities, Transport 90.00; the booking equals the plain correction of the same entry without CnP (type, amount, From, To, cash box, category) and that plain correction is stamped the same',
  ec.s === 201 && cc.s === 201 && CC && same(CC.payer, money('ma_bank', 'Bank A')) && same(CC.receiver, ledger('Utilities')) && autoIds(CC) === 'LEDGER:utilities,MONEY:ma_bank' && near(lm(CC)['cnp_tr'], 90)
  && ccp.s === 201 && CCP && strip(CC) === strip(CCP) && autoIds(CCP) === autoIds(CC), [cc.s, err(cc), CC && [CC.payer, CC.receiver], autoIds(CC), lm(CC), strip(CC), strip(CCP), autoIds(CCP)]);

// d: to a user account (a kind the correction newly locks): the carried manual line of another user (ali) is dropped, not counted twice
const ed = await entry('COST', 400, 'made-up r3 d fuel', 'Fuel', [{ cnpId: 'USER:ali', pct: 100 }, { cnpId: 'cnp_tr', pct: 50 }]); const ED = last();
const aliBefore = await pos('USER', 'USER:ali');
const cd = await correct(ED.id, { type: 'COST', amount: 400, fromAccount: 'Main Cash', toAccount: 'User mu_sales' }); const CD = corrOf(ED.id);
const td = await tagsOf(CD && CD.id);
const aliAfter = await pos('USER', 'USER:ali'), sales = await pos('USER', 'USER:mu_sales');
ck('R3-1 d: Correct of COST 400.00 Main Cash -> Fuel (ali 100 %, Transport 50 %) to To "User mu_sales" (no CnP keys, as the screen sends it) is done (201): receiver user mu_sales, cnpAuto USER mu_sales + Main Cash, the ali line is dropped (the user now comes from the document; the log says so), Transport 200.00 kept; USER analysis: mu_sales -400.00, ali back to its value before the original (net 0 change from this pair)',
  ed.s === 201 && cd.s === 201 && CD && same(CD.receiver, user('mu_sales', 'Sales Made')) && autoIds(CD) === 'MONEY:ma_cash,USER:mu_sales' && !('USER:ali' in lm(CD)) && near(lm(CD)['cnp_tr'], 200)
  && (CD.logs || []).some(x => /ali/.test(String(x.message || ''))) && autoOf(td, 'USER') === 'USER:mu_sales' && !td.tags.some(t => t.id === 'USER:ali')
  && near(sales, -400) && near(aliAfter, aliBefore + 400), [cd.s, err(cd), CD && CD.receiver, autoIds(CD), lm(CD), (CD && CD.logs || []).map(x => x.message), td.tags, aliBefore, aliAfter, sales]);

// e: to the same account (no change): parties and stamp unchanged; the entry's own value accepted, another value of that kind refused
const ee = await entry('COST', 300, 'made-up r3 e fuel', 'Fuel', [{ cnpId: 'cnp_tr', pct: 100 }]); const EE = last();
const n0 = sbDb().ledger.length;
const ce1 = await correct(EE.id, { type: 'COST', amount: 280, fromAccount: 'Main Cash', toAccount: 'Fuel', cnp: [{ cnpId: 'LEDGER:office rent', pct: 100 }] });
const n1 = sbDb().ledger.length;
const ce = await correct(EE.id, { type: 'COST', amount: 280, fromAccount: 'Main Cash', toAccount: 'Fuel', cnp: [{ cnpId: 'LEDGER:fuel', pct: 100 }, { cnpId: 'cnp_tr', pct: 100 }] }); const CE = corrOf(EE.id);
ck('R3-1 e: Correct with the same From and To (Main Cash -> Fuel, 300.00 to 280.00): sending Office Rent 100 % is refused (400 EN/AR, names Fuel, nothing written); sending Fuel 100 % + Transport 100 % is done (201) with the original payer and receiver kept as they were, cnpAuto Fuel + Main Cash, Fuel not stored as a line',
  ee.s === 201 && ce1.s === 400 && /Fuel/.test(err(ce1)) && ar(ce1) && n1 === n0 && ce.s === 201 && CE && same(CE.payer, EE.payer) && same(CE.receiver, EE.receiver) && autoIds(CE) === 'LEDGER:fuel,MONEY:ma_cash'
  && !('LEDGER:fuel' in lm(CE)) && near(lm(CE)['cnp_tr'], 280), [ce1.s, err(ce1), n0, n1, ce.s, err(ce), CE && [CE.payer, CE.receiver], autoIds(CE), lm(CE)]);

// f: old rows: the v1.0001322 correction (stale stamp Fuel) reads as stored (nothing rewritten); the pre-R48 correction (no stamp, stale
// receiver) reads its stored receiver (Fuel) like its reversal does (round 4, validator round 3 must-fix; round 3 read the To text);
// a new correction of the 1322 row is stamped from its own To (Office Rent)
const old0 = JSON.stringify(['ledger_old1322_o', 'ledger_old1322_r', 'ledger_old1322_c', 'ledger_old1321_o', 'ledger_old1321_r', 'ledger_old1321_c'].map(byId));
const t22 = await tagsOf('ledger_old1322_c'), t21 = await tagsOf('ledger_old1321_c');
const old1 = JSON.stringify(['ledger_old1322_o', 'ledger_old1322_r', 'ledger_old1322_c', 'ledger_old1321_o', 'ledger_old1321_r', 'ledger_old1321_c'].map(byId));
const cf = await correct('ledger_old1322_c', { type: 'COST', amount: 300, fromAccount: 'Main Cash', toAccount: 'Office Rent' }); const CF = corrOf('ledger_old1322_c');
ck('R3-1 f: old rows: the correction written by v1.0001322 (To Office Rent, stored stamp Fuel) reads its stored stamp unchanged (Fuel); the correction written before R48 (To Utilities, receiver Fuel, no stamp) reads its stored receiver Fuel, the same as its reversal (round 4); the reads write nothing; correcting the 1322 row again (300.00, To Office Rent) is done (201) and the new row has receiver Office Rent and cnpAuto Office Rent + Main Cash',
  autoOf(t22, 'LEDGER') === 'LEDGER:fuel' && autoOf(t21, 'LEDGER') === 'LEDGER:fuel' && old0 === old1 && cf.s === 201 && CF && same(CF.receiver, ledger('Office Rent')) && autoIds(CF) === 'LEDGER:office rent,MONEY:ma_cash' && near(lm(CF)['cnp_tr'], 300),
  [t22.tags, t21.tags, old0 === old1, cf.s, err(cf), CF && CF.receiver, autoIds(CF)]);

// g: mixed kinds: lines of five kinds corrected to To "User ali" (the ali line becomes the automatic value: not stored twice)
const L5 = [{ cnpId: 'CUSTOMER:cu2', pct: 50 }, { cnpId: 'SUPPLIER:su1', pct: 100 }, { cnpId: 'USER:ali', amount: 250 }, { cnpId: 'TAX:SETTLEMENT', pct: 100 }, { cnpId: 'cnp_tr', pct: 40 }];
const eg = await entry('COST', 1000, 'made-up r3 g five kinds', 'Fuel', L5); const EG = last();
const aliG0 = await pos('USER', 'USER:ali');
const cg = await correct(EG.id, { type: 'COST', amount: 800, fromAccount: 'Main Cash', toAccount: 'User ali' }); const CG = corrOf(EG.id); const mg = lm(CG);
const aliG1 = await pos('USER', 'USER:ali');
ck('R3-1 g: mixed kinds: COST 1,000.00 Main Cash -> Fuel with Beta Ltd 50 %, Supplier One 100 %, ali 250.00, tax 100 %, Transport 40 % corrected to 800.00 To "User ali" (no CnP keys) is done (201): Beta Ltd 400.00, Supplier One 800.00, tax 800.00, Transport 320.00 carried; ali is the automatic tag (USER ali 800.00, not 800 + 200); USER analysis ali moves by -800.00 + 250.00 = -550.00',
  eg.s === 201 && cg.s === 201 && CG && near(mg['CUSTOMER:cu2'], 400) && near(mg['SUPPLIER:su1'], 800) && near(mg['TAX:SETTLEMENT'], 800) && near(mg['cnp_tr'], 320) && !('USER:ali' in mg)
  && autoIds(CG) === 'MONEY:ma_cash,USER:ali' && same(CG.receiver, user('ali', 'Ali Made')) && near(aliG1 - aliG0, -550), [cg.s, err(cg), mg, autoIds(CG), aliG0, aliG1]);

// h: locked-kind refusal after the change: To becomes "User mu_sales" and the request sends ali 100 % -> refused, nothing written
const eh = await entry('COST', 250, 'made-up r3 h fuel', 'Fuel', [{ cnpId: 'cnp_tr', pct: 100 }]); const EH = last();
const nh = sbDb().ledger.length;
const ch = await correct(EH.id, { type: 'COST', amount: 250, fromAccount: 'Main Cash', toAccount: 'User mu_sales', cnp: [{ cnpId: 'USER:ali', pct: 100 }] });
const EHb = byId(EH.id);
const ch2 = await correct(EH.id, { type: 'COST', amount: 250, fromAccount: 'Main Cash', toAccount: 'User mu_sales', cnp: [{ cnpId: 'USER:mu_sales', pct: 100 }, { cnpId: 'cnp_mk', pct: 10 }] }); const CH = corrOf(EH.id);
ck('R3-1 h: locked kind after the change: Correct of COST 250.00 Main Cash -> Fuel to To "User mu_sales" sending ali 100 % is refused (400 EN/AR, names mu_sales, nothing written, original neither reversed nor corrected); sending mu_sales 100 % + Marketing 10 % is done (201), mu_sales not stored as a line (automatic), Marketing 25.00',
  eh.s === 201 && ch.s === 400 && /mu_sales/.test(err(ch)) && ar(ch) && sbDb().ledger.length - 2 === nh && !EHb.reversedBy && !EHb.correctedBy && ch2.s === 201 && CH && !('USER:mu_sales' in lm(CH)) && near(lm(CH)['cnp_mk'], 25) && autoIds(CH) === 'MONEY:ma_cash,USER:mu_sales',
  [ch.s, err(ch), EHb.reversedBy, ch2.s, err(ch2), lm(CH), autoIds(CH)]);

// i (validator nice-to-have n1): a void row is matched to the voided payment of the same cash box, not only the nearest in time
const lt = (await call('GET', '/api/v1/finance/cnp/ledger-tags')).j || {}; const rw = lt.rows || {};
const mOf = (id) => ((rw[id] && rw[id].tags) || []).filter(t => t.kind === 'MONEY').map(t => t.id).join(',');
ck('R3-1 i: Ledger tags of two void rows of PO-101 (400.00 each, Bank A and Main Cash, each row dated 1 ms from the OTHER void): the Bank A void row shows the Bank A void (MONEY Bank A), the Main Cash row the Main Cash void',
  mOf('led_r3_void_bank') === 'MONEY:ma_bank' && mOf('led_r3_void_cash') === 'MONEY:ma_cash', [mOf('led_r3_void_bank'), mOf('led_r3_void_cash')]);

// j (validator nice-to-have n2): a date that is not a real calendar day is refused (before: 2026-13-45 matched the pattern and returned every row)
const bad1 = await call('GET', '/api/v1/finance/cnp/ledger-tags?to=2026-13-45'), bad2 = await call('GET', '/api/v1/finance/cnp/ledger-tags?from=2026-02-30');
const bad3 = await call('GET', '/api/v1/finance/cnp/positions?kind=USER&to=2026-13-45');
const good = await call('GET', '/api/v1/finance/cnp/ledger-tags?from=2024-02-29&to=2026-12-31');
ck('R3-1 j: ledger-tags with to=2026-13-45 or from=2026-02-30 and positions with to=2026-13-45 are refused (400, "dates are YYYY-MM-DD", English and Arabic); a real range (2024-02-29 .. 2026-12-31) is answered (200)',
  bad1.s === 400 && /YYYY-MM-DD/.test(err(bad1)) && ar(bad1) && bad2.s === 400 && bad3.s === 400 && good.s === 200 && good.j && good.j.rows && Object.keys(good.j.rows).length > 0, [bad1.s, err(bad1), bad2.s, bad3.s, good.s]);
done();
