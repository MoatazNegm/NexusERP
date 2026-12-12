// FB3710 section C (ERP-MFG-COMPLETE-UNBOUGHT-PARTS, older stored data): the read-only report script and "no repair by the fix".
// Started by launch.sh with SEED_VARIANT=stale (ORD-C1: parts an older version already set to 'Manufactured' although never bought).
// The report runs on a COPY of the private server's made-up db file, never on the live ERP data.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
const B = process.env.BASE, APP = process.env.APP_DIR, OUT = process.env.OUT_DIR, NODE = process.env.NODE || process.execPath;
const REPORT = process.env.STALE_REPORT || '/home/erp/runners/fb3700/report-stale-manufactured.mjs';
const results = [];
const check = (sid, name, cond, info = '') => { results.push([sid, !!cond]); console.log((cond ? 'PASS ' : 'FAIL ') + sid + ' ' + name + (cond ? '' : ' :: ' + JSON.stringify(info).slice(0, 700))); };
const H = (u) => ({ 'x-user': u, 'content-type': 'application/json' });
const get = async (p, u = 'fin1') => { const r = await fetch(B + p, { headers: H(u) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const act = async (id, action, payload, u = 'adm1') => { const r = await fetch(`${B}/api/v1/orders/${id}/dispatch-action`, { method: 'POST', headers: H(u), body: JSON.stringify({ action, payload }) }); let j = null; try { j = await r.json(); } catch { } return { s: r.status, j }; };
const ap = async () => { const r = await get('/api/v1/ap'); const by = {}; ((r.j && r.j.bySupplier) || []).forEach(x => { by[x.supplierName] = x.payable; }); return { total: r.j ? r.j.total : null, by }; };
const md5 = (f) => crypto.createHash('md5').update(fs.readFileSync(f)).digest('hex');

const src = path.join(path.dirname(APP), 'data', 'db.json');
const copy = path.join(OUT, 'db-copy.json'); fs.copyFileSync(src, copy);
const before = md5(copy);
const rj = spawnSync(NODE, [REPORT, copy, '--json'], { encoding: 'utf8' });
let rep = null; try { rep = JSON.parse(rj.stdout); } catch { }
const ids = rep ? rep.rows.map(r => r.partId).sort() : [];
const row = (id) => rep && rep.rows.find(r => r.partId === id);
check('FB3728', "C1 read-only report on a copy of the data (node report-stale-manufactured.mjs <copy> --json): lists ORD-C1 'never bought' (1 x 300 Beta Metals, no PO) and 'cancelled PO part' (1 x 400 Alpha Parts, PO-C1-9 cancelled in the order log), AP impact 342 + 456 = 798, report cost 700, input VAT 98; does not list the bought bracket (PO-C1-1, received) or the stock washer, nor any part of the other orders",
  rj.status === 0 && rep && JSON.stringify(ids) === JSON.stringify(['c_can', 'c_new']) && row('c_new').reason === 'no PO' && row('c_can').reason === 'PO, cancelled' && rep.totals.apImpact === 798 && rep.totals.costImpact === 700 && rep.totals.inputVatImpact === 98 && rep.orders === 1,
  { rc: rj.status, err: (rj.stderr || '').slice(0, 200), ids, totals: rep && rep.totals });
const txt = spawnSync(NODE, [REPORT, copy], { encoding: 'utf8' });
const refused = spawnSync(NODE, [REPORT, copy], { encoding: 'utf8', env: { ...process.env, STALE_REPORT_REFUSE: OUT } });
const noArg = spawnSync(NODE, [REPORT], { encoding: 'utf8' });
check('FB3729', 'C2 the report is read only and guarded: the copy is byte for byte the same after both runs (md5); the text output names the two parts and the totals; a file inside a refused data folder is refused (exit 3, nothing read; the live folder /home/erp/data is refused the same way and is not touched by this check); no file given: usage (exit 2)',
  md5(copy) === before && txt.status === 0 && /2 part\(s\) on 1 order/.test(txt.stdout) && /AP impact 798/.test(txt.stdout) && refused.status === 3 && /refused/.test(refused.stderr) && noArg.status === 2,
  { same: md5(copy) === before, txt: [txt.status, (txt.stdout || '').slice(0, 160)], refused: [refused.status, (refused.stderr || '').slice(0, 120)], noArg: noArg.status });
// the fixed app does not repair stored data: a pass over ORD-C1 leaves its stale parts as stored and the AP as it was
const ap0 = await ap();
const upd = await act('oc1', 'update-component', { itemId: 'ic1', compId: 'c_buy', updates: { notes: 'looked at after the fix' } });
const ap1 = await ap(); const o = ((await get('/api/v1/orders', 'adm1')).j || []).find(x => x.id === 'oc1');
const st = (id) => o && o.items[0].components.find(c => c.id === id).status;
check('FB3730', "C3 no data repair by the fix: a later pass over ORD-C1 (update-component note on the bracket) keeps 'never bought' and 'cancelled PO part' as stored ('Manufactured') and the AP exactly as before (Beta Metals and Alpha Parts payables unchanged; the user decides on a repair from the report)",
  upd.s === 200 && st('c_new') === 'Manufactured' && st('c_can') === 'Manufactured' && ap0.total === ap1.total && ap0.by['Beta Metals'] === ap1.by['Beta Metals'] && ap0.by['Alpha Parts'] === ap1.by['Alpha Parts'],
  { upd: upd.s, st: [st('c_new'), st('c_can')], ap: [ap0, ap1] });

const ok = results.filter(r => r[1]).length;
console.log(`API C ${ok} of ${results.length} checks passed`);
process.exit(ok === results.length ? 0 : 1);
