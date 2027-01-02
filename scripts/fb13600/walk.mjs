// FB13608: node walk.mjs <app tree with npm packages> [port] [seed] [steps] [file for the figures | twins]. One order; its lines, its parts and the order itself hold
// cost sheets, typed texts and cell marks. At random: upload, replace, clear, remove, new text, roll back to Logged, a line deleted, added, moved or sent with
// another place, a part deleted, moved to another line or given another file, saves from the newest and from older copies (two people in turn, an older browser).
// With twins: all lines have one of two ids and all parts one of two (FB13609).
// After every step each record, file, text and mark the order ever had is still stored on it.
import fs from 'node:fs';
import { line, order, part, rec, start } from '../fb13590/server.mjs';
const [, , app, port = '5493', seed = '1', steps = '300', more] = process.argv;
const twins = more === 'twins', out = twins ? undefined : more;
let n = Number(seed) * 104729; const rnd = k => (n = (n * 48271) % 2147483647) % k, pick = l => l[rnd(l.length)];
const S = 'uploads/cost_sheets/', odd = (v, plain) => (out ? plain : v); // with figures: plain histories only, so that an older version can walk along
const lid = id => (twins ? ['L', 'L', 7, '7'][rnd(4)] : id), pid = id => (twins ? ['P', 'Q'][rnd(2)] : id);
const held = (k, m) => ({ costSheetFile: `${S}${k}.csv`, costSheetFileName: k + '.csv', costSheets: [rec(k + 'r')], ...m });
const s = await start(app, Number(port), [order('w', [
  line(lid('l1'), { ...held('old'), costSheetText: 'TEXT one', costSheetEditableCells: ['MARK1'] }, part(pid('p1'), held('part1')), part(pid('p2'))),
  line(lid('l2'), { ...held('p'), costSheets: odd([null, rec('2a'), S + 'plain.csv'], [rec('2a')]), removedCostSheets: odd([null, rec('g')]) }, part(pid('p3'), { costSheetFile: S + 'part3.csv', costSheets: odd([null, rec('p3r'), S + 'partplain.csv'], [rec('p3r')]) })),
  line(lid('l3'), { costSheets: odd({ note: 'by hand', fileData: S + 'hand.csv' }) }, part(pid('p4'), held('part4'))),
], { ...held('ord'), costSheetText: 'TEXT order', costSheetEditableCells: ['MARKo'] }), order('untouched', [line('u1', held('b'), part('pu', held('pub')))])]);
// everything to be found again: paths, records (id and path), typed texts, marks
const bag = o => { const f = new Set(); const walk = v => { if (typeof v === 'string') { if (/^(uploads\/cost_sheets\/|TEXT |MARK)/.test(v)) f.add(v); } else if (v && typeof v === 'object') { if (!Array.isArray(v) && v.id && v.fileData && !/^cs_\d/.test(v.id)) f.add(v.id + '|' + v.fileData); Object.values(v).forEach(walk); } }; walk({ ...o, logs: [] }); return f; };
const ROUTES = ['/api/v1/ap', '/api/v1/ar', '/api/v1/suppliers', '/api/v1/customers', '/api/v1/inventory'];
const clean = v => JSON.stringify(v, (k, x) => (k === 'removedCostSheets' || k === 'id' || /At$|[dD]ate|[tT]ime|rev$/i.test(k) ? undefined : x));
const seen = bag(s.o('w')), copies = [s.o('w')], done = {}, figures = [], untouched = JSON.stringify(s.o('untouched')); let lost = 0, bad = 0, k = 0;
const put = (o, more) => s.http('PUT', '/api/v1/orders/w', { ...o, status: s.o('w').status, ...more });
const change = f => { const o = s.o('w'); f(o); return put(o); };
const parts = l => (l.components ||= []);
try {
  for (k = 1; k <= Number(steps); k++) {
    if (!s.o('w').items.length) await put(copies.findLast(c => c.items.length)); // the last line was deleted: an older copy brings lines back
    const o = s.o('w'), i = rnd(Math.min(rnd(2) ? 2 : 99, o.items.length)), it = o.items[i], j = rnd(o.items.length), act = (a, p) => s.act('w', a, { itemId: it.id, ...p });
    const old = () => structuredClone(pick(copies)), older = h => { ['costSheets', 'costSheetFile', 'costSheetFileName', 'costSheetText', 'costSheetEditableCells'].forEach(f => { const r = rnd(7); if (r === 0) delete h[f]; else if (r === 1) h[f] = null; }); if (rnd(2)) delete h.removedCostSheets; else if (rnd(2)) h.removedCostSheets = []; return h; };
    const file = `${S}n${k}.csv`, comp = pick([...parts(it), null]);
    const [name, run] = pick([
      ['upload', () => act('upload-cost-sheet', { costSheetFile: file, costSheetFileName: `n${k}.csv`, costSheetEditableCells: rnd(2) ? ['MARK' + k] : undefined })],
      ['upload', () => act('upload-cost-sheet', { costSheetFile: file, costSheetFileName: `n${k}.csv`, costSheetEditableCells: rnd(2) ? ['MARK' + k] : undefined })],
      ['replace', () => act('upload-cost-sheet', { costSheetFile: file, costSheetFileName: `n${k}.csv`, replaceWrongData: true })], ['clear', () => act('upload-cost-sheet', {})],
      ['remove a record', () => act('delete-cost-sheet-record', { recordId: (Array.isArray(it.costSheets) ? it.costSheets : []).filter(Boolean).pop()?.id })],
      ['new text', () => act('update-cost-sheet-text', { costSheetText: rnd(4) ? 'TEXT ' + k : '' })],
      ['line deleted', () => s.http('DELETE', `/api/v1/orders/w/items/${it.id}`)], ['saved without a line', () => change(x => { if (x.items.length > 1) x.items.splice(i, 1); })],
      ['line added', () => change(x => { x.items.splice(j, 0, line(lid('n' + k), held('line' + k, { costSheetText: 'TEXT line ' + k }), part(pid('np' + k), held('newpart' + k)))); })], ['line added', () => s.http('POST', '/api/v1/orders/w/items', line(lid('m' + k), held('mline' + k), part(pid('mp' + k), held('mpart' + k))))],
      ['lines in another order', () => change(x => { x.items.push(x.items.splice(i, 1)[0]); })],
      ['a line in the place of another', () => change(x => { x.items[i] = line(lid('r' + k), held('swap' + k), part(pid('rp' + k), held('swappart' + k))); })],
      ['part deleted', () => (comp ? act('remove-component', { compId: comp.id }) : change(x => { parts(x.items[i]).pop(); }))],
      ['part moved', () => change(x => { const c = parts(x.items[i]).pop(); if (c) parts(x.items[j]).push(c); })],
      ['part gets another file', () => change(x => { const c = parts(x.items[i])[0]; if (c) Object.assign(c, rnd(2) ? { costSheetFile: file, costSheetFileName: 'x' } : { costSheetFile: null, costSheets: [] }); })],
      ['older copy saved', () => put(old())], ['older copy saved', () => put(old())], ['older browser', () => { const c = older(old()); c.items.forEach(l => { older(l); parts(l).forEach(p => p && older(p)); }); return put(c); }],
      ['line saved', () => s.http('PUT', `/api/v1/orders/w/items/${it.id}`, older(structuredClone(copies.flatMap(c => c.items).filter(l => l.id === it.id).pop() || it)))],
      ['order itself', () => put({ ...o, costSheetFile: file, costSheetText: 'TEXT own ' + k, costSheetEditableCells: ['MARKown' + k], costSheets: rnd(2) ? [] : [rec('own' + k)] })],
      ['roll back', async () => { const r = await s.act('w', 'rollback-to-logged', { reason: 'walk ' + k }); if (r.s === 200) await put(s.o('w'), { status: 'TECHNICAL_REVIEW' }); return r; }],
    ].filter(c => c[0] !== 'roll back' || rnd(2)));
    const r = await run(), okay = r.s >= 200 && r.s < 300; (done[name] ||= [0, 0])[okay ? 0 : 1]++;
    if (!okay && /undefined|null|not a function|is not iterable|TypeError/.test(JSON.stringify(r.j ?? '')) && !/not found|must remain/.test(JSON.stringify(r.j))) { bad++; console.log('PROGRAM ERROR', k, name, JSON.stringify(r.j).slice(0, 200)); }
    const now = s.o('w'), b = bag(now), gone = [...seen].filter(f => !b.has(f)); b.forEach(f => seen.add(f));
    if (gone.length) { lost += gone.length; console.log(`LOST step ${k} ${name}:`, gone.slice(0, 4).join(', ')); gone.forEach(f => seen.delete(f)); }
    copies.push(now); if (copies.length > 7) copies.splice(rnd(7), 1);
    if (out) { const row = [k, name, r.s, clean(now)]; for (const u of ROUTES) row.push(clean((await s.http('GET', u)).j)); figures.push(row.join(' ')); }
  }
  if (JSON.stringify(s.o('untouched')) !== untouched) { bad++; console.log('the order nobody touched was changed'); }
  const o = s.o('w'), kept = [o, ...o.items].flatMap(h => (h.removedCostSheets || []).filter(Boolean)), unmarked = kept.filter(r => r.id !== 'cs_g' && !(r.removedAt && r.removedBy)).length;
  const errors = s.out().split('\n').filter(l => /TypeError|ReferenceError/.test(l));
  console.log(Object.entries(done).map(([a, [y, x]]) => `${a} ${y}${x ? ' (refused ' + x + ')' : ''}`).join(', '));
  console.log(`things to find again ${seen.size}, kept entries ${kept.length}, without a mark ${unmarked}, server errors ${errors.length}${errors[0] ? ' ' + errors[0].slice(0, 160) : ''}`);
  if (out) fs.writeFileSync(out, figures.join('\n') + '\n');
  const ok = !lost && !bad && !unmarked && !errors.length; console.log(`lost ${lost}, program errors ${bad}`); console.log(ok ? 'ALL OK' : 'FAILED'); process.exitCode = ok ? 0 : 1;
} finally { s.stop(); }
