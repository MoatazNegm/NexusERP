// Round 1325 sheet runner FB3410-FB3417 (ERP-STOCK-DUPPART-ALLOC): one check line per sheet point, made-up data (scripts/r1325/seed.mjs).
// Run with scripts/r1325/run-private.sh PORT scripts/r1325/sheets.mjs (APP=<tree> for the base). x-user header, sandbox mu_adm.
import { call, ord, disp, save, ck, done, isAr, short, sbDb } from '../r1324/lib.mjs';
const cl = (x) => JSON.parse(JSON.stringify(x));
const alloc = (oid, so, n, user = 'mu_adm') => disp(oid, 'allocate-stock-component', { itemId: `it-${oid}-0`, stockOrderId: so, stockCompId: so + 'C', allocateQty: n }, user);
// what the allocations of all orders (not rejected) hold from stock order so
const linked = (so) => { let t = 0; sbDb().orders.forEach(o => { if (o.status === 'REJECTED') return; (o.items || []).forEach(it => (it.components || []).forEach(c => { if (c && c.allocatedFromStockOrderId === so) t += Number(c.quantity) || 0; })); }); return t; };
const copies = (so) => { const o = ord(so); const out = []; (o.items || []).forEach(it => (it.components || []).forEach(c => { if (c && c.id === so + 'C') out.push(c); })); return out; };
const fig = (so) => copies(so).map(c => `${c.quantity}/${c.allocatedQty ?? '-'}/${c.originalQuantity ?? '-'}/${String(c.status).slice(0, 5)}`).join(' ');
const allocPart = (oid) => (ord(oid).items[0].components || []).find(c => c && c.allocatedFromStockOrderId);
const remPart = (oid) => (ord(oid).items[0].components || []).find(c => c && !c.allocatedFromStockOrderId && c.source === 'PROCUREMENT' && c.status !== 'NEW');
const nothingLeft = (r) => r.s === 400 && /^Nothing left to allocate in this stock order component/.test(String(r.j && r.j.error)) && isAr(r.j && r.j.errorAr);
const dupRefused = (r, id) => r.s === 400 && /would hold the same part more than once on one line/.test(String(r.j && r.j.error)) && String(r.j.error).includes(`id ${id}`) && /Nothing was changed/.test(String(r.j.error)) && isAr(r.j.errorAr);
const main = async () => {
    const d0 = sbDb(); console.log(`SB orders=${d0.orders.length} users=${JSON.stringify(d0.users.map(u => u.username))}`);
    if (!d0.orders.length || !d0.users.every(u => u.username === u.username.toLowerCase())) { console.log('EMPTY or bad sandbox; stop'); process.exitCode = 3; return; }

    // ---- FB3410 normal: a copy of the stock part on its own line is refused; the next allocation takes only what is left
    { const a = await alloc('TA1', 'DA', 3); const it = cl(ord('DA').items); const real = it[0].components[0];
      it[0].components.unshift({ id: 'DAC', description: 'Copy DA', status: 'PENDING_OFFER', quantity: 10, supplierId: 's1', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT' });
      const r = await save('DA', it, 'mu_adm'); const n = copies('DA').length;
      console.log(`FB3410 a ${a.s} save ${JSON.stringify(short(r))} | ${fig('DA')}`);
      ck('FB3410.1 allocate 3 HTTP 200', a.s === 200, short(a));
      ck('FB3410.2 save with a copy of DAC on its line: 400 EN/AR, names id DAC, nothing changed', dupRefused(r, 'DAC') && n === 1 && real.quantity === 7, { r: short(r), n, f: fig('DA') });
      const b = await alloc('TA2', 'DA', 10); console.log(`FB3410 b ${JSON.stringify(short(b))} | ${fig('DA')} linked=${linked('DA')}`);
      ck('FB3410.3 allocate 10 more: 200, 7 allocated + remainder 3, DA linked 10 of 10, part 0/10 DEPLETED', b.s === 200 && allocPart('TA2')?.quantity === 7 && remPart('TA2')?.quantity === 3 && linked('DA') === 10 && fig('DA') === '0/10/10/DEPLE', { b: short(b), f: fig('DA'), l: linked('DA') });
      const c = await alloc('TA3', 'DA', 1); ck('FB3410.4 allocate 1 more: 400 Nothing left (EN/AR), linked stays 10', nothingLeft(c) && linked('DA') === 10, { c: short(c), l: linked('DA') }); }

    // ---- FB3411 older data, same line [copy 10 no PO, real 7/3 of 10]: allocate 10 more takes only 7
    { console.log(`FB3411 start ${fig('DB')} linked=${linked('DB')}`);
      const b = await alloc('TB1', 'DB', 10); console.log(`FB3411 b ${JSON.stringify(short(b))} | ${fig('DB')} linked=${linked('DB')} TB1 ${JSON.stringify(allocPart('TB1'))?.slice(0, 160)}`);
      const ap = allocPart('TB1');
      ck('FB3411.1 allocate 10: 200, 7 allocated (from the real part: ORDERED on SPO-DB) + remainder 3', b.s === 200 && ap?.quantity === 7 && ap?.poNumber === 'SPO-DB' && ap?.status === 'ORDERED' && remPart('TB1')?.quantity === 3, { b: short(b), ap });
      ck('FB3411.2 DB linked 10 of 10; both copies 0 / 10 allocated / base 10 DEPLETED in the same write', linked('DB') === 10 && fig('DB') === '0/10/10/DEPLE 0/10/10/DEPLE', { f: fig('DB'), l: linked('DB') });
      const c = await alloc('TB2', 'DB', 1); console.log(`FB3411 c ${JSON.stringify(short(c))}`);
      ck('FB3411.3 allocate 1 more: 400 Nothing left, text names the 2 copies, linked stays 10', nothingLeft(c) && /2 times/.test(c.j.error) && linked('DB') === 10, { c: short(c), l: linked('DB') }); }

    // ---- FB3412 older data, copy 50 on line 1 and real 10 on line 2: allocations across the two copies never pass 10
    { const a = await alloc('TC1', 'DC', 6); const b = await alloc('TC2', 'DC', 6); console.log(`FB3412 a ${a.s} b ${JSON.stringify(short(b))} | ${fig('DC')} linked=${linked('DC')}`);
      ck('FB3412.1 allocate 6 then 6: both 200; the second gives 4 + remainder 2; DC linked 10', a.s === 200 && b.s === 200 && allocPart('TC1')?.quantity === 6 && allocPart('TC2')?.quantity === 4 && remPart('TC2')?.quantity === 2 && linked('DC') === 10, { a: short(a), b: short(b), l: linked('DC') });
      ck('FB3412.2 the allocation parts carry the real part PO SPO-DC', allocPart('TC1')?.poNumber === 'SPO-DC' && allocPart('TC2')?.poNumber === 'SPO-DC', [allocPart('TC1')?.poNumber, allocPart('TC2')?.poNumber]);
      const c = await alloc('TC3', 'DC', 1); ck('FB3412.3 allocate 1 more: 400 Nothing left (EN/AR), linked stays 10', nothingLeft(c) && linked('DC') === 10, { c: short(c), l: linked('DC') });
      const it = cl(ord('TC1').items); const p = it[0].components.find(x => x.allocatedFromStockOrderId); p.quantity = 9; const r = await save('TC1', it, 'mu_adm');
      console.log(`FB3412 raise ${JSON.stringify(short(r))} linked=${linked('DC')}`);
      ck('FB3412.4 save raising TC1 allocation 6 -> 9: 400 "holds only 0 more" (EN/AR), linked stays 10', r.s === 400 && /holds only 0 more/.test(String(r.j.error)) && isAr(r.j.errorAr) && linked('DC') === 10, { r: short(r), l: linked('DC') }); }

    // ---- FB3413 older data, same line [copy 10, real 6 of 10 with 4 allocated to TD1]: remove gives the 4 back to the real part
    { const r = await disp('TD1', 'remove-component', { itemId: 'it-TD1-0', compId: 'TD1A' });
      console.log(`FB3413 rm ${JSON.stringify(short(r))} | ${fig('DD')} linked=${linked('DD')}`);
      const cs = copies('DD'); const real = cs.find(c => c.poNumber === 'SPO-DD'); const cp = cs.find(c => !c.poNumber);
      ck('FB3413.1 remove-component of TD1A: 200; linked 0; the real part back to 10 / 0 ORDERED; the copy keeps 10 and holds no allocation', r.s === 200 && linked('DD') === 0 && real && real.quantity === 10 && !(Number(real.allocatedQty) > 0) && real.status === 'ORDERED' && cp && cp.quantity === 10 && !(Number(cp.allocatedQty) > 0), { r: short(r), f: fig('DD') });
      const b = await alloc('TD2', 'DD', 10); const c = await alloc('TD3', 'DD', 1); console.log(`FB3413 b ${JSON.stringify(short(b))} c ${JSON.stringify(short(c))} | ${fig('DD')} linked=${linked('DD')}`);
      ck('FB3413.2 allocate 10: 200 all 10; allocate 1 more: 400 Nothing left; linked 10 of 10', b.s === 200 && allocPart('TD2')?.quantity === 10 && nothingLeft(c) && linked('DD') === 10, { b: short(b), c: short(c), l: linked('DD') }); }

    // ---- FB3414 older data read / save: same line [real 10 on SPO-DE, copy 2]
    { const g = await call('GET', '/api/v1/orders/DE');
      ck('FB3414.1 GET DE: 200 with both entries of DEC', g.s === 200 && (g.j.items[0].components || []).filter(c => c.id === 'DEC').length === 2, short(g));
      const e = await save('DE', cl(ord('DE').items), 'mu_adm'); const le = await call('PUT', '/api/v1/orders/DE/items/it-DE-0', { components: cl(ord('DE').items[0].components) }, 'mu_adm');
      ck('FB3414.2 unchanged save and unchanged line edit: both 200, two copies kept', e.s === 200 && le.s === 200 && copies('DE').length === 2, { e: short(e), le: short(le) });
      const it3 = cl(ord('DE').items); it3[0].components.push({ ...cl(it3[0].components[1]), description: 'Third DE' }); const t = await save('DE', it3, 'mu_adm');
      ck('FB3414.3 save adding a third copy: 400 EN/AR naming DEC, still two copies', dupRefused(t, 'DEC') && copies('DE').length === 2, { t: short(t), n: copies('DE').length });
      const it = cl(ord('DE').items); it[0].components = it[0].components.filter(c => c.poNumber === 'SPO-DE'); const rm = await save('DE', it, 'mu_adm');
      const a = await alloc('TE1', 'DE', 10); console.log(`FB3414 rmcopy ${JSON.stringify(short(rm))} a ${JSON.stringify(short(a))} | ${fig('DE')} linked=${linked('DE')}`);
      ck('FB3414.4 way out: save without the copy: 200 (one DEC left, 10 on SPO-DE); then allocate 10: 200, all 10; linked 10', rm.s === 200 && copies('DE').length === 1 && a.s === 200 && allocPart('TE1')?.quantity === 10 && linked('DE') === 10, { rm: short(rm), a: short(a), l: linked('DE'), f: fig('DE') });
      const b = await alloc('TE3', 'DE2', 10); const c = await alloc('TE4', 'DE2', 1); console.log(`FB3414 DE2 b ${JSON.stringify(short(b))} c ${JSON.stringify(short(c))} | ${fig('DE2')} linked=${linked('DE2')}`);
      ck('FB3414.5 copy kept (DE2 [real 10, copy 2]): allocate 10 gives 2 (the smallest copy) + remainder 8; allocate 1 more: 400 Nothing left; linked 2', b.s === 200 && allocPart('TE3')?.quantity === 2 && remPart('TE3')?.quantity === 8 && nothingLeft(c) && linked('DE2') === 2, { b: short(b), c: short(c), l: linked('DE2'), f: fig('DE2') }); }

    // ---- FB3415 creating a duplicate on one line is refused on every client route; other orders unchanged
    { const mk = (cs) => ({ id: 'DN', internalOrderNumber: 'DN', customerReferenceNumber: 'STOCK-DN', customerName: 'Internal Stock', orderDate: '2026-11-05T09:00:00.000Z', status: 'LOGGED', currency: 'L.E.', paymentSlaDays: 30,
          items: [{ id: 'it-DN-0', description: 'Bolts', quantity: 5, unit: 'pcs', pricePerUnit: 10, taxPercent: 14, productionType: 'TRADING', isAccepted: true, components: cs }], payments: [], logs: [], history: [] });
      const pc = (d, q) => ({ id: 'DNP', description: d, status: 'NEW', quantity: q, unit: 'pcs', supplierId: 's1', unitCost: 10, taxPercent: 14, source: 'PROCUREMENT' });
      const c1 = await call('POST', '/api/v1/orders', mk([pc('Bolt a', 5), pc('Bolt b', 5)]), 'mu_adm');
      ck('FB3415.1 new stock order with id DNP twice on its line: 400 EN/AR, no order DN', dupRefused(c1, 'DNP') && !ord('DN'), short(c1));
      const la = await call('POST', '/api/v1/orders/DF/items', { description: 'New DF', unit: 'pcs', quantity: 4, productionType: 'TRADING', components: [pc('x', 2), pc('y', 2)] }, 'mu_adm');
      const it = cl(ord('DF').items); it[0].components.push({ ...cl(it[0].components[1]), description: 'copy K' }); const sv = await save('DF', it, 'mu_adm');
      const le = await call('PUT', '/api/v1/orders/DF/items/it-DF-0', { components: [...cl(ord('DF').items[0].components), { ...cl(ord('DF').items[0].components[0]), status: 'PENDING_OFFER', poNumber: undefined, description: 'copy C' }] }, 'mu_adm');
      const uc = await disp('DF', 'update-component', { itemId: 'it-DF-0', compId: 'DFK', updates: { id: 'DFC' } });
      console.log(`FB3415 la ${JSON.stringify(short(la))} sv ${JSON.stringify(short(sv))} le ${JSON.stringify(short(le))} uc ${JSON.stringify(short(uc))}`);
      const dfOk = ord('DF').items.length === 1 && ord('DF').items[0].components.map(c => c.id).join(',') === 'DFC,DFK';
      ck('FB3415.2 line add with two parts DNP, save adding a copy of DFK, line edit adding a copy of DFC: each 400 EN/AR; DF unchanged', dupRefused(la, 'DNP') && dupRefused(sv, 'DFK') && dupRefused(le, 'DFC') && dfOk, { la: short(la), sv: short(sv), le: short(le), df: ord('DF').items.map(i => i.components.map(c => c.id)) });
      ck('FB3415.3 update-component giving DFK the id DFC: 400 EN/AR; DF unchanged', dupRefused(uc, 'DFC') && dfOk, short(uc));
      const nit = cl(ord('NF').items); nit[0].components[1].id = 'NF1'; const nf = await save('NF', nit, 'mu_adm');
      ck('FB3415.4 neighbour: a customer order (not stock) saved with id NF1 twice on a line answers 200 as before', nf.s === 200 && ord('NF').items[0].components.filter(c => c.id === 'NF1').length === 2, short(nf));
      const ok = await call('POST', '/api/v1/orders', mk([pc('Bolt a', 5), { ...pc('Bolt b', 5), id: 'DNQ' }]), 'mu_adm');
      ck('FB3415.5 new stock order with two different part ids: 201', ok.s === 201 && Boolean(ord('DN')), short(ok)); }

    // ---- FB3416 normal stock allocation, removal and texts unchanged
    { const a = await alloc('TG1', 'DG', 4); const b = await alloc('TG2', 'DG', 10); console.log(`FB3416 ${a.s} ${b.s} | ${fig('DG')} linked=${linked('DG')}`);
      ck('FB3416.1 allocate 4 then 10: 200 / 200; 4 and 6 (+ remainder 4); DG 0 / 10 / 10 DEPLETED; linked 10', a.s === 200 && b.s === 200 && allocPart('TG1')?.quantity === 4 && allocPart('TG2')?.quantity === 6 && remPart('TG2')?.quantity === 4 && fig('DG') === '0/10/10/DEPLE' && linked('DG') === 10, { f: fig('DG') });
      const c = await alloc('TG3', 'DG', 1);
      ck('FB3416.2 allocate 1 more: 400 with the exact text "Nothing left to allocate in this stock order component" and an Arabic text', c.s === 400 && c.j.error === 'Nothing left to allocate in this stock order component' && isAr(c.j.errorAr), short(c));
      const r = await disp('TG1', 'remove-component', { itemId: 'it-TG1-0', compId: allocPart('TG1').id });
      ck('FB3416.3 remove TG1 allocation: 200; DG 4 / 6 / 10 back to ORDERED; linked 6', r.s === 200 && fig('DG') === '4/6/10/ORDER' && linked('DG') === 6, { r: short(r), f: fig('DG') });
      const d = await alloc('TG3', 'DG', 4); ck('FB3416.4 allocate 4 again: 200, DG 0 / 10 DEPLETED, linked 10', d.s === 200 && fig('DG') === '0/10/10/DEPLE' && linked('DG') === 10, { d: short(d), f: fig('DG') }); }

    // ---- FB3417 older data, partly received: [copy 10 received 0, real 10 received 4] on SPO-DH
    { const inv0 = JSON.stringify(sbDb().inventory || []);
      const r10 = await disp('DH', 'receive-component', { itemId: 'it-DH-0', compId: 'DHC', qty: 10 });
      console.log(`FB3417 r10 ${JSON.stringify(short(r10))} | ${fig('DH')}`);
      ck('FB3417.1 receive 10 more: 400 "Cannot receive more than ordered (Left: 6)" EN/AR; nothing received, inventory unchanged', r10.s === 400 && /Left: 6\)/.test(String(r10.j.error)) && isAr(r10.j.errorAr) && JSON.stringify(sbDb().inventory || []) === inv0 && copies('DH').map(c => c.receivedQty).join(',') === '0,4', { r10: short(r10), rq: copies('DH').map(c => c.receivedQty) });
      const r6 = await disp('DH', 'receive-component', { itemId: 'it-DH-0', compId: 'DHC', qty: 6 }); const r1 = await disp('DH', 'receive-component', { itemId: 'it-DH-0', compId: 'DHC', qty: 1 });
      const inv = (sbDb().inventory || []).reduce((t, i) => t + (String(i.name || i.description || '').includes('DH') ? Number(i.quantityInStock) || 0 : 0), 0);
      console.log(`FB3417 r6 ${JSON.stringify(short(r6))} r1 ${JSON.stringify(short(r1))} | rq ${copies('DH').map(c => c.receivedQty)} inv ${inv}`);
      ck('FB3417.2 receive 6: 200 (copies received 10 in all); receive 1 more: 400 Left: 0 (EN/AR)', r6.s === 200 && copies('DH').reduce((t, c) => t + (Number(c.receivedQty) || 0), 0) === 10 && r1.s === 400 && /Left: 0\)/.test(String(r1.j.error)) && isAr(r1.j.errorAr), { r6: short(r6), r1: short(r1), rq: copies('DH').map(c => c.receivedQty) });
      const a = await alloc('TH1', 'DH', 3); console.log(`FB3417 a ${JSON.stringify(short(a))} | ${fig('DH')} linked=${linked('DH')}`);
      ck('FB3417.3 allocate 3: 200, 3 allocated, linked 3, every copy shows 3 allocated', a.s === 200 && allocPart('TH1')?.quantity === 3 && linked('DH') === 3 && copies('DH').every(c => Number(c.allocatedQty) === 3), { a: short(a), f: fig('DH') }); }
    console.log(`SBEND orders=${sbDb().orders.length}`);
    done();
};
main().catch(x => { console.log('EXC ' + x.stack); process.exitCode = 2; });
