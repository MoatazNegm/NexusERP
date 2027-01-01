// t224: shared/taxYear.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../shared/taxYear.js';

const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
test('latest invoice, whatever the order of the list', () => { assert.deepEqual(m.taxDay('2025-01-01', null, ['2027-01-02', ' 2027-01-04 ', '2026-12-31']), { day: '2027-01-04', year: 2027, from: 'invoice' }); });
test('an invoice older than the order still decides', () => assert.equal(m.taxDay('2027-01-05', null, ['2026-12-31']).year, 2026));
test('odd invoice days are skipped', () => { for (const l of [[], null, undefined, 'x', '2026-01-01', ['', null, 5, '2026-02-30', '2026-13-01', '2026-1-1', '2026-01-01T00:00:00Z', {}]]) assert.deepEqual(m.taxDay('2026-12-20', null, l), { day: '2026-12-20', year: 2026, from: 'order' }); assert.equal(m.taxDay(null, null, ['2026-02-30', '2024-02-29']).day, '2024-02-29'); });
test('times: the local day', () => { const t = '2026-12-31T23:30:00.000Z', d = new Date(t); for (const v of [t, d, d.getTime()]) assert.deepEqual(m.taxDay(v, null, []), { day: local(d), year: d.getFullYear(), from: 'order' }); });
test('a plain day stays in every time zone', () => assert.equal(m.taxDay('2027-01-01', null, []).day, '2027-01-01'));
test('falls back to the entry, then none', () => { for (const v of [undefined, null, '', ' ', 'x', NaN, {}, [], true, '2026-02-30', new Date('x')]) { assert.deepEqual(m.taxDay(v, '2026-03-04', []), { day: '2026-03-04', year: 2026, from: 'order' }); assert.deepEqual(m.taxDay(v, v, [v]), { day: '', year: null, from: 'none' }); } assert.deepEqual(m.taxDay(), { day: '', year: null, from: 'none' }); });
test('nothing is changed', () => { const l = ['2027-01-02', '2026-01-02']; m.taxDay('2026-01-01', null, l); assert.deepEqual(l, ['2027-01-02', '2026-01-02']); });
