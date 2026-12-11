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
      ck('FB3414.5 copy kept (DE2 [real 10 on SPO-DE2, copy 2 no PO]): allocate 10 gives all 10 (the copy holding the PO gives the base; round 2), no remainder; allocate 1 more: 400 Nothing left; linked 10', b.s === 200 && allocPart('TE3')?.quantity === 10 && allocPart('TE3')?.poNumber === 'SPO-DE2' && !remPart('TE3') && nothingLeft(c) && linked('DE2') === 10, { b: short(b), c: short(c), l: linked('DE2'), f: fig('DE2') }); }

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
    // ======== round 2 (validator must-fix): the copy holding the PO gives the base; a small stray copy never limits it
    // ---- FB3418 copy of 1 on another line (the validator request): a client line add of it answers 201 as before (a copy on another
    //      line is not refused); allocate 5 then gives 5; older data DI: allocate 5 gives 5, then 9 gives 5 + 4
    { const la = await call("POST", "/api/v1/orders/DJ/items", { id: "it-DJ-1", description: "more", quantity: 1, unit: "pcs", pricePerUnit: 1, taxPercent: 14, productionType: "TRADING", components: [{ id: "DJC", description: "copy small", status: "PENDING_OFFER", quantity: 1, supplierId: "s1", unitCost: 5, taxPercent: 14, source: "PROCUREMENT" }] }, "mu_adm");
      console.log(`FB3418 la ${JSON.stringify(short(la))} | ${fig("DJ")}`);
      ck("FB3418.1 clean stock order DJ (10 on SPO-DJ): line add of a line holding a copy of DJC with quantity 1: 201, DJ holds DJC twice (lines 1 and 2)", la.s === 201 && copies("DJ").length === 2 && ord("DJ").items.length === 2, { la: short(la), f: fig("DJ") });
      const aj = await alloc("TJ1", "DJ", 5); console.log(`FB3418 aj ${JSON.stringify(short(aj))} | ${fig("DJ")} linked=${linked("DJ")}`);
      ck("FB3418.2 DJ allocate 5: 200, all 5 from the real part (SPO-DJ), no procurement remainder, linked 5", aj.s === 200 && allocPart("TJ1")?.quantity === 5 && allocPart("TJ1")?.poNumber === "SPO-DJ" && !remPart("TJ1") && linked("DJ") === 5, { aj: short(aj), f: fig("DJ") });
      const e = await save('DI', cl(ord('DI').items), 'mu_adm'); ck('FB3418.3 older data DI (copy of 1 on line 2): unchanged save 200, both copies kept', e.s === 200 && copies('DI').length === 2, short(e));
      const a = await alloc('TI1', 'DI', 5); console.log(`FB3418 a ${JSON.stringify(short(a))} | ${fig('DI')} linked=${linked('DI')}`);
      ck('FB3418.4 DI allocate 5: 200, all 5 from the real part (SPO-DI), no procurement remainder, linked 5', a.s === 200 && allocPart('TI1')?.quantity === 5 && allocPart('TI1')?.poNumber === 'SPO-DI' && !remPart('TI1') && linked('DI') === 5, { a: short(a), f: fig('DI') });
      const b = await alloc('TI2', 'DI', 9); const c = await alloc('TI3', 'DI', 1); console.log(`FB3418 b ${JSON.stringify(short(b))} c ${JSON.stringify(short(c))} | ${fig('DI')} linked=${linked('DI')}`);
      ck('FB3418.5 DI allocate 9: 200, 5 + remainder 4; allocate 1 more: 400 Nothing left (EN/AR); linked 10 of 10', b.s === 200 && allocPart('TI2')?.quantity === 5 && remPart('TI2')?.quantity === 4 && nothingLeft(c) && linked('DI') === 10, { b: short(b), c: short(c), l: linked('DI') }); }
    // ---- FB3419 older data same line [copy 3 no PO, real 10 on SPO-DK]: allocate 10 gives 10
    { const a = await alloc('TK1', 'DK', 10); const c = await alloc('TK2', 'DK', 1); console.log(`FB3419 a ${JSON.stringify(short(a))} c ${JSON.stringify(short(c))} | ${fig('DK')} linked=${linked('DK')}`);
      ck('FB3419.1 DK allocate 10: 200, all 10 (from SPO-DK), no remainder; allocate 1 more: 400 Nothing left; linked 10', a.s === 200 && allocPart('TK1')?.quantity === 10 && allocPart('TK1')?.poNumber === 'SPO-DK' && !remPart('TK1') && nothingLeft(c) && linked('DK') === 10, { a: short(a), c: short(c), l: linked('DK') }); }
    // ---- FB3420 older data [copy 20 no PO on line 1, real 10 on SPO-DL on line 2]: never more than the PO's 10
    { const a = await alloc('TL1', 'DL', 15); const c = await alloc('TL2', 'DL', 1); console.log(`FB3420 a ${JSON.stringify(short(a))} c ${JSON.stringify(short(c))} | ${fig('DL')} linked=${linked('DL')}`);
      ck('FB3420.1 DL allocate 15: 200, 10 (SPO-DL) + remainder 5; allocate 1 more: 400 Nothing left; linked 10', a.s === 200 && allocPart('TL1')?.quantity === 10 && allocPart('TL1')?.poNumber === 'SPO-DL' && remPart('TL1')?.quantity === 5 && nothingLeft(c) && linked('DL') === 10, { a: short(a), c: short(c), l: linked('DL') }); }
    // ---- FB3421 older data, no copy holds a PO number [10, copy 4]: the smallest base (4) stays the limit
    { const a = await alloc('TO1', 'DO', 10); const c = await alloc('TO2', 'DO', 1); console.log(`FB3421 a ${JSON.stringify(short(a))} c ${JSON.stringify(short(c))} | ${fig('DO')} linked=${linked('DO')}`);
      ck('FB3421.1 DO allocate 10: 200, 4 + remainder 6; allocate 1 more: 400 Nothing left; linked 4', a.s === 200 && allocPart('TO1')?.quantity === 4 && remPart('TO1')?.quantity === 6 && nothingLeft(c) && linked('DO') === 4, { a: short(a), c: short(c), l: linked('DO') }); }
    // ---- FB3422 older data, partly received [real 10 on SPO-DQ received 4, copy 2 on line 2]
    { const inv0 = JSON.stringify(sbDb().inventory || []);
      const r7 = await disp('DQ', 'receive-component', { itemId: 'it-DQ-0', compId: 'DQC', qty: 7 });
      ck('FB3422.1 receive 7 on the real part: 400 "Cannot receive more than ordered (Left: 6)" with an Arabic text; inventory unchanged', r7.s === 400 && /^Cannot receive more than ordered \(Left: 6\)/.test(String(r7.j.error)) && isAr(r7.j.errorAr) && JSON.stringify(sbDb().inventory || []) === inv0, short(r7));
      const r6 = await disp('DQ', 'receive-component', { itemId: 'it-DQ-0', compId: 'DQC', qty: 6 }); const r1 = await disp('DQ', 'receive-component', { itemId: 'it-DQ-1', compId: 'DQC', qty: 1 });
      console.log(`FB3422 r6 ${JSON.stringify(short(r6))} r1 ${JSON.stringify(short(r1))} | rq ${copies('DQ').map(c => c.receivedQty)}`);
      ck('FB3422.2 receive 6: 200 (10 received of 10); receive 1 on the copy line: 400 Left: 0 (EN/AR)', r6.s === 200 && copies('DQ').reduce((t, c) => t + (Number(c.receivedQty) || 0), 0) === 10 && r1.s === 400 && /Left: 0\)/.test(String(r1.j.error)) && isAr(r1.j.errorAr), { r6: short(r6), r1: short(r1) });
      const a = await alloc('TQ1', 'DQ', 10); console.log(`FB3422 a ${JSON.stringify(short(a))} | ${fig('DQ')} linked=${linked('DQ')}`);
      ck('FB3422.3 allocate 10: 200, all 10 received units allocated, no remainder, linked 10', a.s === 200 && allocPart('TQ1')?.quantity === 10 && !remPart('TQ1') && linked('DQ') === 10, { a: short(a), f: fig('DQ') }); }
    // ---- FB3423 older data [real 4 of 10 on SPO-DR with 6 allocated to TR0, copy 1 on line 2]: a removal gives the 6 back to the PO part
    { const r = await disp('TR0', 'remove-component', { itemId: 'it-TR0-0', compId: 'TR0A' }); const real = () => copies('DR').find(c => c.poNumber === 'SPO-DR');
      console.log(`FB3423 rm ${JSON.stringify(short(r))} | ${fig('DR')} linked=${linked('DR')}`);
      ck('FB3423.1 remove TR0 allocation: 200; linked 0; the real part back to 10 ORDERED with nothing allocated', r.s === 200 && linked('DR') === 0 && real()?.quantity === 10 && !(Number(real()?.allocatedQty) > 0) && real()?.status === 'ORDERED', { r: short(r), f: fig('DR') });
      const a = await alloc('TR1', 'DR', 10); const c = await alloc('TR2', 'DR', 1); console.log(`FB3423 a ${JSON.stringify(short(a))} c ${JSON.stringify(short(c))} | ${fig('DR')} linked=${linked('DR')}`);
      ck('FB3423.2 allocate 10: 200, all 10 (SPO-DR), no remainder; allocate 1 more: 400 Nothing left; linked 10', a.s === 200 && allocPart('TR1')?.quantity === 10 && allocPart('TR1')?.poNumber === 'SPO-DR' && !remPart('TR1') && nothingLeft(c) && linked('DR') === 10, { a: short(a), c: short(c), l: linked('DR') }); }
    // ---- round 3 (validator 2 must-fix, money): a PO number counts only when the server stored or issued it; a client-sent PO number /
    // PO group on a NEW part (create, line add, save of a new line, add-component) or on a stored part that has none is not stored
    const la = (so, n, comp) => call('POST', `/api/v1/orders/${so}/items`, { id: `it-${so}-${n}`, description: 'forged line', quantity: comp.quantity, unit: 'pcs', pricePerUnit: 1, taxPercent: 14, productionType: 'TRADING', components: [comp] }, 'mu_adm');
    const fc = (id, q, po, o = {}) => ({ id, description: 'forged copy', status: 'ORDERED', quantity: q, supplierId: 's1', unitCost: 5, taxPercent: 14, source: 'PROCUREMENT', poNumber: po, sendPoId: 'fakegrp', ...o });
    const poOf = (so) => copies(so).map(c => `${c.quantity}:${c.poNumber ?? '-'}:${c.sendPoId ?? '-'}`).join(' ');
    const noPo = (so) => copies(so).every(c => !c.poNumber && !c.sendPoId);
    const cap = (oid, so, a, n, rem) => a.s === 200 && allocPart(oid)?.quantity === n && (rem ? remPart(oid)?.quantity === rem : !remPart(oid)) && linked(so) === 10;
    // FB3424 line add of a copy of 50 with a made-up PO number on a stock part of 10 that has no PO yet (validator case H1)
    { const r = await la('DS', 1, fc('DSC', 50, 'FAKE-DS')); console.log(`FB3424 la ${JSON.stringify(short(r))} | ${poOf('DS')}`);
      ck('FB3424.1 line add of a copy of 50 with PO number FAKE-DS: 201, DS holds DSC twice, neither copy has a PO number or PO group', r.s === 201 && copies('DS').length === 2 && noPo('DS'), { r: short(r), p: poOf('DS') });
      const a = await alloc('TS1', 'DS', 13); console.log(`FB3424 a ${JSON.stringify(short(a))} | ${fig('DS')} linked=${linked('DS')}`);
      ck('FB3424.2 allocate 13: 200, 10 allocated + remainder 3, DS linked 10 (never 13 of 10)', cap('TS1', 'DS', a, 10, 3), { a: short(a), f: fig('DS'), l: linked('DS') });
      const c = await alloc('TS2', 'DS', 1); ck('FB3424.3 allocate 1 more: 400 Nothing left (EN/AR), linked stays 10', nothingLeft(c) && linked('DS') === 10, { c: short(c), l: linked('DS') }); }
    // FB3425 PUT save: a new line with a copy of 50 carrying FAKE-DU, and FAKE-DU0 put on the stored part that has no PO
    { const it = cl(ord('DU').items); it[0].components[0].poNumber = 'FAKE-DU0'; it[0].components[0].sendPoId = 'fakegrp0';
      it.push({ id: 'it-DU-1', orderNumber: '2', description: 'forged line', quantity: 50, unit: 'pcs', pricePerUnit: 1, taxPercent: 14, productionType: 'TRADING', isAccepted: true, components: [fc('DUC', 50, 'FAKE-DU')] });
      const r = await save('DU', it, 'mu_adm'); console.log(`FB3425 save ${JSON.stringify(short(r))} | ${poOf('DU')}`);
      ck('FB3425.1 save with a new line holding a copy (FAKE-DU) and FAKE-DU0 on the stored part: 200, two copies, neither has a PO number or PO group', r.s === 200 && copies('DU').length === 2 && noPo('DU'), { r: short(r), p: poOf('DU') });
      const a = await alloc('TU1', 'DU', 13); const c = await alloc('TU2', 'DU', 1); console.log(`FB3425 a ${JSON.stringify(short(a))} | ${fig('DU')} linked=${linked('DU')}`);
      ck('FB3425.2 allocate 13: 200, 10 + remainder 3; allocate 1 more: 400 Nothing left; linked 10', cap('TU1', 'DU', a, 10, 3) && nothingLeft(c), { a: short(a), c: short(c), l: linked('DU') }); }
    // FB3426 update-component puts a PO number on a stored part that has none (older data: copy of 50 on line 2, real 10 on line 1)
    { const u = await disp('DV', 'update-component', { itemId: 'it-DV-1', compId: 'DVC', updates: { poNumber: 'FAKE-DV', sendPoId: 'fakegrp', supplierPartNumber: 'SPN-DV' } });
      const a = await alloc('TV1', 'DV', 13); const c = await alloc('TV2', 'DV', 1); console.log(`FB3426 a ${JSON.stringify(short(a))} | ${fig('DV')} linked=${linked('DV')}`);
      const u0 = await disp('DV', 'update-component', { itemId: 'it-DV-0', compId: 'DVC', updates: { poNumber: 'FAKE-DV0' } }); console.log(`FB3426 u ${JSON.stringify(short(u))} u0 ${JSON.stringify(short(u0))} | ${poOf('DV')}`);
      ck('FB3426.1 update-component {poNumber FAKE-DV, sendPoId, supplierPartNumber SPN-DV} on the copy, then (after the allocations) {poNumber FAKE-DV0} on the real part: 200, the other change stored, no PO number or PO group stored', u.s === 200 && u0.s === 200 && noPo('DV') && copies('DV').some(c => c.supplierPartNumber === 'SPN-DV'), { u: short(u), u0: short(u0), p: poOf('DV') });
      ck('FB3426.2 allocate 13: 200, 10 + remainder 3; allocate 1 more: 400 Nothing left; linked 10', cap('TV1', 'DV', a, 10, 3) && nothingLeft(c), { a: short(a), c: short(c), l: linked('DV') }); }
    // FB3427 a real PO (10 on SPO-DW) and a bigger client copy (50) with the made-up PO number FAKE-DW
    { const r = await la('DW', 1, fc('DWC', 50, 'FAKE-DW')); console.log(`FB3427 la ${JSON.stringify(short(r))} | ${poOf('DW')}`);
      ck('FB3427.1 line add of a copy of 50 with FAKE-DW: 201, the copy has no PO number or PO group, the real part keeps SPO-DW', r.s === 201 && copies('DW').length === 2 && copies('DW').filter(c => c.poNumber).map(c => c.poNumber).join() === 'SPO-DW' && copies('DW').filter(c => c.sendPoId).length === 0, { r: short(r), p: poOf('DW') });
      const a = await alloc('TW1', 'DW', 13); const c = await alloc('TW2', 'DW', 1); console.log(`FB3427 a ${JSON.stringify(short(a))} | ${fig('DW')} linked=${linked('DW')}`);
      ck('FB3427.2 allocate 13: 200, 10 on SPO-DW + remainder 3; allocate 1 more: 400 Nothing left; linked 10', cap('TW1', 'DW', a, 10, 3) && allocPart('TW1')?.poNumber === 'SPO-DW' && nothingLeft(c), { a: short(a), c: short(c), l: linked('DW') }); }
    // FB3428 a made-up PO copy, then the allocation in two steps (6 then 6)
    { const r = await la('DX', 1, fc('DXC', 50, 'FAKE-DX')); const a = await alloc('TX1', 'DX', 6); const b = await alloc('TX2', 'DX', 6); const c = await alloc('TX3', 'DX', 1);
      console.log(`FB3428 la ${r.s} a ${a.s} b ${JSON.stringify(short(b))} | ${fig('DX')} ${poOf('DX')} linked=${linked('DX')}`);
      ck('FB3428.1 line add of a copy of 50 with FAKE-DX: 201, no PO number stored', r.s === 201 && noPo('DX'), { r: short(r), p: poOf('DX') });
      ck('FB3428.2 allocate 6 then 6: both 200; the second gives 4 + remainder 2; allocate 1 more: 400 Nothing left; linked 10', a.s === 200 && allocPart('TX1')?.quantity === 6 && cap('TX2', 'DX', b, 4, 2) && nothingLeft(c), { b: short(b), c: short(c), l: linked('DX') }); }
    // FB3429 the server-issued PO still works: issue-po-batch sets PO number and group; an unchanged save keeps them; changing it is refused
    { const r = await disp('DY', 'issue-po-batch', { components: ['DYC'], poNumber: 'PO-2026-7001' }); const p = copies('DY')[0] || {}; console.log(`FB3429 issue ${JSON.stringify(short(r))} | ${poOf('DY')} ${p.status}`);
      ck('FB3429.1 issue-po-batch {components [DYC], poNumber PO-2026-7001}: 200, DYC ORDERED on PO-2026-7001 with a PO group', r.s === 200 && p.status === 'ORDERED' && p.poNumber === 'PO-2026-7001' && Boolean(p.sendPoId), { r: short(r), p: poOf('DY') });
      const s = await save('DY', cl(ord('DY').items), 'mu_adm'); const ch = await disp('DY', 'update-component', { itemId: 'it-DY-0', compId: 'DYC', updates: { poNumber: 'PO-OTHER' } });
      ck('FB3429.2 unchanged save: 200, PO number and group kept; update-component changing the PO number: 400, PO-2026-7001 kept', s.s === 200 && ch.s === 400 && copies('DY')[0].poNumber === 'PO-2026-7001' && copies('DY')[0].sendPoId === p.sendPoId, { s: short(s), ch: short(ch), p: poOf('DY') });
      const n = await la('NF', 1, fc('NF9', 2, 'FAKE-NF', { status: 'PENDING_OFFER' })); const nf = (ord('NF').items[1]?.components || [])[0] || {};
      ck('FB3429.3 normal order NF: line add of a new part carrying FAKE-NF: 201, stored without PO number or PO group', n.s === 201 && !nf.poNumber && !nf.sendPoId, { n: short(n), nf: `${nf.poNumber}/${nf.sendPoId}` });
      // FB3430 (nice-to-have) a copy of 1 carrying the SAME PO number as the real PO: it is a new part, so it gets no PO number and never caps the real figure
      const sp = copies('DY')[0].sendPoId; const r2 = await la('DY', 1, fc('DYC', 1, 'PO-2026-7001', { sendPoId: sp })); const po2 = poOf('DY');
      const a = await alloc('TY1', 'DY', 10); const c = await alloc('TY2', 'DY', 1); console.log(`FB3430 la ${r2.s} a ${JSON.stringify(short(a))} | ${fig('DY')} ${poOf('DY')} linked=${linked('DY')}`);
      ck('FB3430.1 line add of a copy of 1 with the same PO number PO-2026-7001: 201, the copy has no PO number, the real part keeps it', r2.s === 201 && copies('DY').length === 2 && copies('DY').filter(c => c.poNumber === 'PO-2026-7001').length === 1 && po2 === `10:PO-2026-7001:${sp} 1:-:-`, { r2: short(r2), p: po2 });
      ck('FB3430.2 allocate 10: 200, all 10 on PO-2026-7001, no remainder; allocate 1 more: 400 Nothing left; linked 10', cap('TY1', 'DY', a, 10, 0) && allocPart('TY1')?.poNumber === 'PO-2026-7001' && nothingLeft(c), { a: short(a), c: short(c), l: linked('DY') }); }
    console.log(`SBEND orders=${sbDb().orders.length}`);
    done();
};
main().catch(x => { console.log('EXC ' + x.stack); process.exitCode = 2; });
