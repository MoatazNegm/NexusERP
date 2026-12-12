// FB3610 API checks (sections A, B-server, D) on ONE private test server with made-up data (scripts/fb3610/seed.mjs).
// Started by launch.sh (BASE, OUT_DIR, APP_DIR, SECTION). Prints one PASS / FAIL line per check (step id first).
import fs from 'node:fs';
import path from 'node:path';
const B = process.env.BASE, SEC = (process.env.SECTION || 'all').toUpperCase(), APP = process.env.APP_DIR;
const UP = path.join(path.dirname(APP), 'data', 'uploads'), DBF = path.join(path.dirname(APP), 'data', 'db.json');
const want = (s) => SEC === 'ALL' || SEC.split(',').includes(s);
const results = [];
const check = (id, name, cond, info) => { results.push([id, !!cond]); console.log(`${cond ? 'PASS' : 'FAIL'} ${id} ${name}${cond ? '' : ' :: ' + String(info === undefined ? '' : (typeof info === 'string' ? info : JSON.stringify(info))).slice(0, 400)}`); };
const call = async (m, p, body, h = {}) => {
  const r = await fetch(B + p, { method: m, headers: { 'Content-Type': 'application/json', ...h }, body: body === undefined ? undefined : JSON.stringify(body) });
  const t = await r.text(); let j; try { j = JSON.parse(t); } catch { j = t; }
  return { s: r.status, j, h: r.headers };
};
const as = (u) => ({ 'x-user': u });
const custCount = () => JSON.parse(fs.readFileSync(DBF, 'utf8')).customers.length;
const hasCust = (n) => JSON.parse(fs.readFileSync(DBF, 'utf8')).customers.some(c => c.name === n);
const AR = /[؀-ۿ]/;

if (want('A')) {
  // A1 (FB3610): the CRM and order roles create customers
  const a1 = [];
  for (const u of ['crm1', 'om1', 'sales1']) { const r = await call('POST', '/api/v1/customers', { name: `A1 Cust ${u}`, email: `${u}@example.invalid` }, as(u)); a1.push([u, r.s, hasCust(`A1 Cust ${u}`)]); }
  check('FB3610', 'crm1, om1 and sales1 each create a customer (201, stored)', a1.every(x => x[1] === 201 && x[2]), a1);
  // A2 (FB3611): admin, management, admin through a group
  const a2 = [];
  for (const u of ['adm1', 'mgr1', 'gadm1']) { const r = await call('POST', '/api/v1/customers', { name: `A2 Cust ${u}` }, as(u)); a2.push([u, r.s, hasCust(`A2 Cust ${u}`)]); }
  check('FB3611', 'adm1, mgr1 and gadm1 (planning + Admins group) each create a customer (201, stored)', a2.every(x => x[1] === 201 && x[2]), a2);
  // A3 (FB3612): other roles refused, nothing stored
  const n0 = custCount(); const a3 = [];
  for (const u of ['fin1', 'ship1', 'tech1', 'proc1', 'inv1']) {
    const r = await call('POST', '/api/v1/customers', { name: `A3 Cust ${u}` }, as(u));
    a3.push([u, r.s, String(r.j && r.j.error).startsWith('Refused: creating a customer is for the CRM and order roles') && String(r.j.error).includes(u), AR.test(String(r.j && r.j.errorAr)), hasCust(`A3 Cust ${u}`)]);
  }
  check('FB3612', 'fin1, ship1, tech1, proc1, inv1 refused 403 (English names the user, Arabic errorAr), nothing stored', a3.every(x => x[1] === 403 && x[2] && x[3] && !x[4]) && custCount() === n0, a3);
  // A4 (FB3613): no role at all
  const a4 = [];
  for (const u of ['norole1', 'norole2']) { const r = await call('POST', '/api/v1/customers', { name: `A4 Cust ${u}` }, as(u)); a4.push([u, r.s, String(r.j && r.j.error).includes('has no role assigned'), hasCust(`A4 Cust ${u}`)]); }
  check('FB3613', 'norole1 (roles []) and norole2 (no roles field) refused 403 "has no role assigned", nothing stored', a4.every(x => x[1] === 403 && x[2] && !x[3]), a4);
  // A5 (FB3614): roles from the user's groups count as on the screen menu
  const g1 = await call('POST', '/api/v1/customers', { name: 'A5 Cust gcrm1' }, as('gcrm1'));
  const g2 = await call('POST', '/api/v1/customers', { name: 'A5 Cust gfin1' }, as('gfin1'));
  check('FB3614', 'gcrm1 (inventory + CRM team group) 201; gfin1 (shipment + Finance team group) 403', g1.s === 201 && hasCust('A5 Cust gcrm1') && g2.s === 403 && !hasCust('A5 Cust gfin1'), [g1.s, g2.s, g2.j]);
  // A6 (FB3615): API keys carry their owner's roles
  const kf = await call('POST', '/api/v1/api-keys', { name: 'A6 fin1 key', username: 'fin1', allowLive: true }, as('adm1'));
  const kc = await call('POST', '/api/v1/api-keys', { name: 'A6 crm1 key', username: 'crm1', allowLive: true }, as('adm1'));
  const keyOf = (r) => r.j && (r.j.key || r.j.apiKey || r.j.plainKey || r.j.token || (r.j.record && r.j.record.key));
  const kF = keyOf(kf), kC = keyOf(kc);
  const viaF = kF ? await call('POST', '/api/v1/customers', { name: 'A6 Cust fin1 key' }, { 'x-api-key': kF }) : { s: 'no key' };
  const viaC = kC ? await call('POST', '/api/v1/customers', { name: 'A6 Cust crm1 key' }, { 'x-api-key': kC }) : { s: 'no key' };
  check('FB3615', 'API key owned by fin1 refused 403; key owned by crm1 creates (201)', viaF.s === 403 && !hasCust('A6 Cust fin1 key') && viaC.s === 201 && hasCust('A6 Cust crm1 key'), [kf.s, kc.s, viaF.s, viaC.s, viaF.j]);
  // A7 (FB3616): neighbours unchanged
  const d1 = await call('POST', '/api/v1/customers', { name: '  a1 cust CRM1 ' }, as('crm1'));
  const d2 = await call('POST', '/api/v1/customers', { name: '   ' }, as('om1'));
  const w = await call('POST', '/api/v1/customers', { name: 'A7 Wallet Try', walletBalance: 500, walletBalances: { X: 5 } }, as('crm1'));
  const wRec = JSON.parse(fs.readFileSync(DBF, 'utf8')).customers.find(c => c.name === 'A7 Wallet Try') || {};
  const e1 = await call('PUT', '/api/v1/customers/cu1', { phone: '0100 made up' }, as('fin1'));
  const m1 = await call('POST', '/api/v1/customers/merge', { primaryId: 'cu1', secondaryIds: ['cu1'] }, as('fin1'));
  check('FB3616', 'duplicate name 400, blank name 400, wallet figures of a create dropped (wallet 0), fin1 still edits a customer (200), merge gate unchanged (fin1 reaches the 400 self-merge check)',
    d1.s === 400 && /duplicate/i.test(JSON.stringify(d1.j)) && d2.s === 400 && w.s === 201 && !Number(wRec.walletBalance) && e1.s === 200 && m1.s === 400, [d1.s, d2.s, w.s, wRec.walletBalance, e1.s, m1.s]);
}

if (want('B')) {
  // B5 (FB3624): a new part the server makes from a line takes the line's stored percent (0 stays 0, missing = 14)
  const body = { customerName: 'Alpha Co', customerReferenceNumber: 'REF-B5', internalOrderNumber: 'ORD-B5', orderDate: '2026-12-01T09:00:00.000Z', items: [
    { id: 'ib5a', orderNumber: '1', description: 'outsourced zero', quantity: 2, unit: 'pcs', pricePerUnit: 100, taxPercent: 0, productionType: 'OUTSOURCING', components: [] },
    { id: 'ib5b', orderNumber: '2', description: 'outsourced five', quantity: 2, unit: 'pcs', pricePerUnit: 100, taxPercent: 5, productionType: 'OUTSOURCING', components: [] },
    { id: 'ib5c', orderNumber: '3', description: 'outsourced none', quantity: 2, unit: 'pcs', pricePerUnit: 100, productionType: 'OUTSOURCING', components: [] } ] };
  const r = await call('POST', '/api/v1/orders', body, as('om1'));
  const o = JSON.parse(fs.readFileSync(DBF, 'utf8')).orders.find(x => x.internalOrderNumber === 'ORD-B5');
  const pct = o ? o.items.map(i => (i.components || []).map(c => c.taxPercent)) : null;
  check('FB3624', 'order create: outsourcing lines at 0 / 5 / no percent get parts at 0 / 5 / 14', r.s < 300 && pct && pct[0][0] === 0 && pct[1][0] === 5 && pct[2][0] === 14, [r.s, pct]);
}

if (want('D')) {
  const up = async (route, field, fname, type, body, user = 'fin1') => {
    const fd = new FormData(); fd.append(field, new Blob([body], { type }), fname);
    const r = await fetch(B + route, { method: 'POST', headers: as(user), body: fd });
    const t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { j = { raw: t.slice(0, 80) }; }
    return { s: r.status, j, p: j.filePath || '' };
  };
  const get = async (p) => { const g = await fetch(B + '/' + String(p).replace(/^\/+/, ''), { headers: as('fin1') }); const buf = Buffer.from(await g.arrayBuffer()); return { s: g.status, type: g.headers.get('content-type') || '', disp: g.headers.get('content-disposition') || '', nos: g.headers.get('x-content-type-options') || '', csp: g.headers.get('content-security-policy') || '', body: buf.toString('utf8') }; };
  const listFiles = () => { const out = []; const walk = (d) => { if (!fs.existsSync(d)) return; for (const f of fs.readdirSync(d)) { const p = path.join(d, f); fs.statSync(p).isDirectory() ? walk(p) : out.push(p); } }; walk(UP); return out.sort(); };
  const ROUTES = [['/api/upload-pod', 'podFile'], ['/api/upload-einvoice', 'einvoiceFile'], ['/api/upload-wht-certificate', 'whtFile'], ['/api/upload-supplier-receipt', 'receiptFile'], ['/api/upload-cost-sheet', 'costSheetFile']];
  // D1 (FB3630): the screen file types are accepted and come back unchanged (PDF / image inline with nosniff)
  const d1 = [];
  for (const [route, field] of ROUTES) {
    const fname = route.includes('cost-sheet') ? 'sheet.pdf' : 'doc.PDF';
    const u = await up(route, field, fname, 'application/pdf', '%PDF-1.4 made-up ' + route);
    const g = u.p ? await get(u.p) : {};
    d1.push([route, u.s, g.s, g.type, g.nos, g.disp, g.body === '%PDF-1.4 made-up ' + route]);
  }
  const png = await up('/api/upload-wht-certificate', 'whtFile', 'stamp.png', 'image/png', 'PNGmadeup'); const gp = png.p ? await get(png.p) : {};
  const webp = await up('/api/upload-supplier-receipt', 'receiptFile', 'photo.webp', 'image/webp', 'RIFFmadeup'); const gw = webp.p ? await get(webp.p) : {};
  check('FB3630', 'PDF on all 5 upload routes (also .PDF upper case) and PNG / WEBP where the screen offers images: 200, served 200 inline with their type and nosniff, body unchanged',
    d1.every(x => x[1] === 200 && x[2] === 200 && x[3].startsWith('application/pdf') && x[4] === 'nosniff' && !x[5] && x[6]) && png.s === 200 && gp.type.startsWith('image/png') && gp.nos === 'nosniff' && !gp.disp && webp.s === 200 && gw.s === 200 && gw.nos === 'nosniff', [d1, png.s, gp.type, webp.s, gw.type]);
  // D2 (FB3631): executable types refused on every route, nothing written
  const before = listFiles(); const d2 = [];
  for (const [route, field] of ROUTES) for (const [fname, type, body] of [['x.html', 'text/html', '<script>1</script>'], ['x.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'], ['x.js', 'text/javascript', 'alert(1)'], ['x.htm', 'text/html', '<b>1</b>'], ['x.xhtml', 'application/xhtml+xml', '<html/>']]) {
    const u = await up(route, field, fname, type, body);
    d2.push([route, fname, u.s, u.j.code === 'UPLOAD_TYPE' && String(u.j.error).includes(fname.slice(1)) && AR.test(String(u.j.errorAr))]);
  }
  check('FB3631', '.html .svg .js .htm .xhtml refused 400 UPLOAD_TYPE (English + Arabic) on all 5 routes; no file written', d2.every(x => x[2] === 400 && x[3]) && JSON.stringify(listFiles()) === JSON.stringify(before), d2.filter(x => !(x[2] === 400 && x[3])).slice(0, 6));
  // D3 (FB3632): tricks on the name and types the screen does not offer
  const d3 = [];
  for (const [route, field, fname, type] of [['/api/upload-wht-certificate', 'whtFile', 'cert.pdf.html', 'application/pdf'], ['/api/upload-pod', 'podFile', 'proof.HTML', 'image/png'], ['/api/upload-einvoice', 'einvoiceFile', 'noextension', 'application/pdf'],
    ['/api/upload-wht-certificate', 'whtFile', 'notes.txt', 'text/plain'], ['/api/upload-supplier-receipt', 'receiptFile', 'logo.svg', 'image/svg+xml'], ['/api/upload-cost-sheet', 'costSheetFile', 'sheet.xml', 'application/xml'], ['/api/upload-pod', 'podFile', 'scan.pdf ', 'application/pdf']]) {
    const u = await up(route, field, fname, type, 'made-up'); d3.push([fname, u.s, u.j.code]);
  }
  const ok3 = await up('/api/upload-cost-sheet', 'costSheetFile', 'cost.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'PKmadeup');
  const gx = ok3.p ? await get(ok3.p) : {};
  check('FB3632', 'cert.pdf.html, proof.HTML, no extension, notes.txt (WHT), logo.svg (receipt), sheet.xml (cost sheet), "scan.pdf " refused 400; cost.xlsx accepted and served as a download (attachment, nosniff)',
    d3.every(x => x[1] === 400 && x[2] === 'UPLOAD_TYPE') && ok3.s === 200 && gx.s === 200 && /attachment/.test(gx.disp) && gx.nos === 'nosniff' && gx.body === 'PKmadeup', [d3, ok3.s, gx.disp]);
  // D4 (FB3633): files stored before this version (written straight into the uploads folder) are never served as a page or script
  const old = [['wht_certificates/old-wht.html', '<script>document.title="x"</script>'], ['pod/old-pod.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'], ['supplier_receipts/old.js', 'alert(1)'], ['einvoices/old.txt', 'plain made-up text']];
  for (const [p, b] of old) { fs.mkdirSync(path.join(UP, path.dirname(p)), { recursive: true }); fs.writeFileSync(path.join(UP, p), b); }
  const d4 = [];
  for (const [p, b] of old) { const g = await get('uploads/' + p); d4.push([p, g.s, g.type, /attachment/.test(g.disp), g.nos, /sandbox/.test(g.csp), g.body === b]); }
  check('FB3633', 'old .html / .svg / .js served 200 as application/octet-stream attachment with nosniff and a sandbox CSP; old .txt keeps text/plain but as attachment; bodies unchanged',
    d4.slice(0, 3).every(x => x[1] === 200 && x[2].startsWith('application/octet-stream') && x[3] && x[4] === 'nosniff' && x[5] && x[6]) && d4[3][1] === 200 && d4[3][2].startsWith('text/plain') && d4[3][3] && d4[3][4] === 'nosniff' && d4[3][6], d4);
  // D5 (FB3634): neighbours unchanged: unsafe paths refused, a missing file 404 JSON, the 10 MB limit, a sandbox-free JSON 404 type
  const t1 = await get('uploads/%2e%2e%2fdb.json'); const t2 = await get('uploads/..%2fdb.json'); const t3 = await get('uploads/pod/missing.pdf');
  const big = await up('/api/upload-wht-certificate', 'whtFile', 'big.pdf', 'application/pdf', 'x'.repeat(10 * 1024 * 1024 + 10));
  check('FB3634', 'path tricks still 400, a missing file 404 JSON, an 11 MB PDF still refused by the 10 MB limit',
    t1.s === 400 && t2.s === 400 && t3.s === 404 && t3.type.startsWith('application/json') && big.s === 400 && /10 MB/.test(JSON.stringify(big.j)), [t1.s, t2.s, t3.s, t3.type, big.s, big.j]);
}

const pass = results.filter(r => r[1]).length;
fs.writeFileSync(path.join(process.env.OUT_DIR || '.', 'api-results.json'), JSON.stringify(results));
console.log(`API ${pass} of ${results.length} checks passed`);
process.exit(pass === results.length ? 0 : 1);
