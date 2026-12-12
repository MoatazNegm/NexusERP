// FB3650 server checks (section A, ERP-LEDGER-VAT-UNBOUGHT) against ONE private test server (made-up data, scripts/fb3650/seed.mjs).
// Started by launch.sh (BASE, SECTION). Read-only: nothing is written. One PASS / FAIL line per check (step id first).
const B = process.env.BASE;
const results = [];
const check = (sid, name, cond, info = '') => { results.push([sid, !!cond]); console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 500))); };
const get = async (p, u) => { const r = await fetch(B + p, { headers: { 'x-user': u } }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const acc = (pos, key) => { const a = ((pos.j && pos.j.accounts) || []).find(x => x && x.key === key); return a ? Number(a.balance) : null; };

const fin = await get('/api/v1/finance/position', 'fin1');
const vat = acc(fin, 'TAX_VAT'), wht = acc(fin, 'TAX_WHT');
const taxes = fin.j && fin.j.summary ? Number(fin.j.summary.taxes) : null;
check('FB3650', 'server Net VAT (GET /api/v1/finance/position as fin1): TAX_VAT 1,303 = output 2,100 - input 697 (bought, received and STOCK parts only) - tax paid 100; summary taxes = TAX_VAT + TAX_WHT',
  fin.s === 200 && vat === 1303 && taxes !== null && Math.abs(taxes - (vat + (wht || 0))) < 0.005, { s: fin.s, vat, wht, taxes });

const mgr = await get('/api/v1/finance/position', 'mgr1');
const adm = await get('/api/v1/finance/position', 'adm1');
const sal = await get('/api/v1/finance/position', 'sales1');
check('FB3651', 'role variant: mgr1 (management) and adm1 (admin) read the same TAX_VAT 1,303; sales1 (sales) is refused 403 as before',
  mgr.s === 200 && adm.s === 200 && acc(mgr, 'TAX_VAT') === 1303 && acc(adm, 'TAX_VAT') === 1303 && sal.s === 403 && String(sal.j && sal.j.error).startsWith('Refused: the financial position is for finance and management'), { mgr: [mgr.s, acc(mgr, 'TAX_VAT')], adm: [adm.s, acc(adm, 'TAX_VAT')], sales: [sal.s, sal.j && sal.j.error] });

// neighbours: the figures that were right before stay as they are
const ledger = await get('/api/v1/ledger', 'fin1');
const rows = Array.isArray(ledger.j) ? ledger.j : ((ledger.j && (ledger.j.entries || ledger.j.ledger)) || []);
const tax1 = rows.find(e => e && e.id === 'lg_tax1');
const ap = await get('/api/v1/ap', 'fin1');
const apTotal = ap.j ? Number(ap.j.total) : null;
const bank = acc(fin, 'BANK');
check('FB3652', 'neighbours unchanged: the booked tax payment lg_tax1 (COST 100, Tax Settlement) is stored as it was; Cash / Bank -100; AP total 5,427 (issued POs gross: 2,280 + 525 + 684 + 798 + 1,140); summary payables = AP total',
  tax1 && Number(tax1.amount) === 100 && tax1.category === 'Tax Settlement' && bank === -100 && apTotal === 5427 && fin.j && Math.abs(Number(fin.j.summary.payables) - apTotal) < 0.005,
  { tax1: tax1 && [tax1.amount, tax1.category], bank, apTotal, payables: fin.j && fin.j.summary && fin.j.summary.payables });

const ok = results.filter(r => r[1]).length;
console.log(`API ${ok} of ${results.length} checks passed`);
process.exit(ok === results.length ? 0 : 1);
