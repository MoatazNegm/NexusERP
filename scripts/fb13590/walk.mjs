// FB13598: node walk.mjs <app tree with npm packages> [port] [seed] [steps] [file for the figures]. One order whose lines and whose own fields hold cost
// sheets, also odd older ones. At random: upload, replace, clear, remove, roll back to Logged, order and line saves with the newest or an older copy
// (two people in turn, an older browser without the kept list). After every step each record and file the order ever had is still stored on it.
import fs from 'node:fs';
import { line, order, part, rec, start } from './server.mjs';
const [, , app, port = '5492', seed = '1', steps = '250', out] = process.argv;
let n = Number(seed) * 7919; const rnd = k => (n = (n * 48271) % 2147483647) % k, pick = l => l[rnd(l.length)];
const S = 'uploads/cost_sheets/', odd = (v, plain) => (out ? plain : v); // the run that writes figures starts from plain histories, so that an older version can walk along
const s = await start(app, Number(port), [order('w', [
  line('l1', { costSheetFile: S + 'old.csv', costSheetFileName: 'old.csv', costSheets: [rec('a'), rec('b')] }, part('p1')),
  line('l2', { costSheetFile: S + 'p.csv', costSheetFileName: 'p.csv', costSheets: odd([null, rec('a', { id: 'cs_2a', fileData: S + 'a2.csv' }), S + 'plain.csv'], [rec('a')]), removedCostSheets: odd([null, rec('g')]) }, part('p2')),
  line('l3', { costSheets: odd({ note: 'by hand', fileData: S + 'hand.csv' }) }, part('p3')),
], { costSheetFile: S + 'ord.csv', costSheetFileName: 'ord.csv', costSheets: [rec('o1'), rec('o2')] }), order('untouched', [line('u1', { costSheetFile: S + 'b.csv', costSheets: [rec('b')] }, part('pu'))])]);
const marks = ['removedAt', 'removedBy', 'removedReason'];
const bag = (o, live) => { const f = new Set(); const walk = (v, k) => { if (typeof v === 'string') { if (v.startsWith(S)) f.add(v); } else if (v && typeof v === 'object') { if (!Array.isArray(v) && v.id && v.fileData) f.add(v.id + '|' + v.fileData); Object.entries(v).forEach(([kk, x]) => { if (!live || kk !== 'removedCostSheets') walk(x, kk); }); } }; walk({ ...o, logs: [] }); return f; };
const seen = new Map(['', 0, 1, 2].map(k => [k, new Set()])), at = (o, k) => (k === '' ? { ...o, items: [] } : o.items[k]);
const ROUTES = ['/api/v1/ap', '/api/v1/ar', '/api/v1/suppliers', '/api/v1/customers', '/api/v1/inventory'];
const clean = v => JSON.stringify(v, (k, x) => (k === 'removedCostSheets' || k === 'id' || /At$|[dD]ate|[tT]ime|rev$/i.test(k) ? undefined : x));
const copies = [s.o('w')], done = {}, figures = []; let lost = 0, bad = 0, k = 0;
const untouched = JSON.stringify(s.o('untouched'));
const wipe = h => { ['costSheets', 'costSheetFile', 'costSheetFileName'].forEach(f => { const r = rnd(6); if (r === 0) delete h[f]; else if (r === 1) h[f] = null; else if (r === 2 && Array.isArray(h[f])) h[f] = h[f].slice(1); }); if (rnd(3) === 0) delete h.removedCostSheets; else if (rnd(3) === 0) h.removedCostSheets = []; return h; };
const check = name => { const o = s.o('w'); for (const [key, was] of seen) { bag(at(o, key)).forEach(f => was.add(f)); const now = bag(at(o, key)); const gone = [...was].filter(f => !now.has(f)); if (gone.length) { lost += gone.length; console.log(`LOST step ${k} ${name}, ${key === '' ? 'order' : 'line ' + key}:`, gone.slice(0, 4).join(', ')); gone.forEach(f => was.delete(f)); } } return o; };
check('start');
try {
  for (k = 1; k <= Number(steps); k++) {
    const o = s.o('w'), i = rnd(3), it = o.items[i], act = (a, p) => s.act('w', a, { itemId: it.id, ...p }), copy = structuredClone(pick([o, pick(copies)]));
    const [name, run] = pick([
      ['upload', () => act('upload-cost-sheet', { costSheetFile: `${S}n${k}.csv`, costSheetFileName: `n${k}.csv` })], ['upload', () => act('upload-cost-sheet', { costSheetFile: `${S}n${k}.csv`, costSheetFileName: `n${k}.csv` })],
      ['replace', () => act('upload-cost-sheet', { costSheetFile: `${S}r${k}.csv`, costSheetFileName: `r${k}.csv`, replaceWrongData: true })], ['clear', () => act('upload-cost-sheet', {})],
      ['remove', () => act('delete-cost-sheet-record', { recordId: pick((Array.isArray(it.costSheets) ? it.costSheets : []).concat({})).id })], ['remove', () => act('delete-cost-sheet-record', { recordId: (Array.isArray(it.costSheets) ? it.costSheets : []).filter(Boolean).pop()?.id })],
      ['order save', () => s.http('PUT', '/api/v1/orders/w', { ...copy, status: o.status })], ['order save, fields left out', () => { wipe(copy); copy.items.forEach(wipe); return s.http('PUT', '/api/v1/orders/w', { ...copy, status: o.status }); }],
      ['line save', () => s.http('PUT', `/api/v1/orders/w/items/${it.id}`, wipe(structuredClone(copy.items[i])))],
      ['roll back', async () => { const r = await s.act('w', 'rollback-to-logged', { reason: 'walk ' + k }); if (r.s === 200) await s.http('PUT', '/api/v1/orders/w', { ...s.o('w'), status: 'TECHNICAL_REVIEW' }); return r; }],
    ].filter(c => c[0] !== 'roll back' || rnd(3) === 0));
    const r = await run(); (done[name] ||= [0, 0])[r.s === 200 ? 0 : 1]++;
    if (r.s !== 200 && /undefined|null|not a function|is not|TypeError/.test(JSON.stringify(r.j ?? '')) && !/not found|must remain/.test(JSON.stringify(r.j))) { bad++; console.log('PROGRAM ERROR', k, name, JSON.stringify(r.j).slice(0, 200)); }
    const now = check(name); copies.push(now); if (copies.length > 6) copies.shift();
    if (out) { const line = [k, name, r.s, clean(now)]; for (const u of ROUTES) line.push(clean((await s.http('GET', u)).j)); figures.push(line.join(' ')); }
  }
  if (JSON.stringify(s.o('untouched')) !== untouched) { bad++; console.log('the order nobody touched was changed'); }
  const kept = [s.o('w'), ...s.o('w').items].flatMap(h => (h.removedCostSheets || []).filter(Boolean)); const unmarked = kept.filter(r => r.id !== 'cs_g' && !(r.removedAt && r.removedBy)).length;
  const errors = s.out().split('\n').filter(l => /TypeError|ReferenceError/.test(l));
  console.log(Object.entries(done).map(([a, [y, x]]) => `${a} ${y}${x ? ' (refused ' + x + ')' : ''}`).join(', ')); console.log(`kept entries ${kept.length}, without a mark ${unmarked}, server errors ${errors.length}${errors[0] ? ' ' + errors[0].slice(0, 160) : ''}`);
  if (out) fs.writeFileSync(out, figures.join('\n') + '\n');
  const ok = !lost && !bad && !unmarked && !errors.length; console.log(`lost ${lost}, program errors ${bad}`); console.log(ok ? 'ALL OK' : 'FAILED'); process.exitCode = ok ? 0 : 1;
} finally { s.stop(); }
