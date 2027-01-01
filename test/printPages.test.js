// t224: shared/printPages.js
import test from 'node:test';
import assert from 'node:assert/strict';
import * as m from '../shared/printPages.js';

const P = (o) => m.printPages({ head: { from: 80, to: 90 }, page: 260, top: 10, bottom: 10, ...o });
test('only the totals on the last page: margin, no headings', () => assert.deepEqual(P({ rows: [100, 200, 245], end: 290 }), [[{ from: 0, to: 245, at: 0 }], [{ from: 245, to: 290, at: 10 }]]));
test('exactly full fits', () => { assert.equal(P({ rows: [100, 200], end: 250 }).length, 1); assert.equal(P({ rows: [100, 200], end: 250.01 }).length, 2); });
test('three pages, every strip joins the one before, nothing below the margin', () => { const rows = Array.from({ length: 50 }, (_, i) => 100 + 10 * i), pages = P({ rows: [...rows].reverse().concat(rows), end: 630 }); let at = 0; pages.forEach((p, n) => { const b = p[p.length - 1]; assert.equal(b.from, at); at = b.to; assert.ok(b.at + b.to - b.from <= 250 + 1e-6); assert.ok(b.to > b.from); if (n) assert.equal(p.length, 2); }); assert.equal(at, 630); assert.deepEqual(pages.map(p => p[p.length - 1].to), [250, 480, 630]); });
test('no head, or an empty one', () => { for (const head of [null, undefined, { from: 90, to: 90 }, { from: 90, to: 80 }, {}, 'x']) assert.deepEqual(P({ rows: [200, 300], end: 300, head }), [[{ from: 0, to: 200, at: 0 }], [{ from: 200, to: 300, at: 10 }]]); });
test('a row taller than the page is cut at the margin', () => assert.deepEqual(P({ rows: [100, 700], end: 700, head: null }), [[{ from: 0, to: 100, at: 0 }], [{ from: 100, to: 340, at: 10 }], [{ from: 340, to: 580, at: 10 }], [{ from: 580, to: 700, at: 10 }]]));
test('headings not repeated on a page that starts above them', () => assert.deepEqual(P({ rows: [400], end: 400, head: { from: 300, to: 310 } })[1], [{ from: 250, to: 400, at: 10 }].map(s => ({ ...s, to: 400 }))));
test('missing figures', () => { assert.deepEqual(m.printPages({ rows: [50, 120] }), [[{ from: 0, to: 120, at: 0 }]]); assert.deepEqual(m.printPages({}), [[{ from: 0, to: 297, at: 0 }]]); assert.deepEqual(m.printPages({ end: 300, page: -5, top: -3, bottom: NaN }), [[{ from: 0, to: 297, at: 0 }], [{ from: 297, to: 300, at: 0 }]]); });
test('rows below the end and odd rows do not count', () => assert.deepEqual(P({ rows: [null, 'x', NaN, -4, 0, Infinity, 100, 240, 500], end: 280 }), [[{ from: 0, to: 240, at: 0 }], [{ from: 240, to: 280, at: 10 }]]));
test('no room at all still ends', () => { const r = m.printPages({ rows: [], end: 5, page: 10, top: 20, bottom: 20 }); assert.equal(r.length, 5); assert.equal(r[4][0].to, 5); });
test('odd input never throws, nothing is changed', () => { for (const v of [undefined, null, 5, 'x']) assert.deepEqual(m.printPages(v), [[{ from: 0, to: 297, at: 0 }]]); const q = { rows: [300, 100], end: 300 }, was = structuredClone(q); m.printPages(q); assert.deepEqual(q, was); });
