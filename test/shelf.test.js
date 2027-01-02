import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { putFile, sendAll, notes } from '../shared/shelf.js';
import { makeBox } from './shelf-box.js';

const WHOLE = Buffer.from('0123456789'.repeat(50)), CUT = WHOLE.subarray(0, 123), OTHER = Buffer.from('other');
const folder = (files) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shelf-')); return { dir, list: Object.entries(files).map(([n, d]) => { const fullPath = path.join(dir, n); fs.mkdirSync(path.dirname(fullPath), { recursive: true }); if (d) fs.writeFileSync(fullPath, d); return { fullPath, relativePath: n }; }), read: (n) => fs.readFileSync(path.join(dir, n)), names: () => fs.readdirSync(dir) }; };

test('a new file and the same content: stored', async () => {
    const box = makeBox({ 'b.pdf': WHOLE });
    assert.equal(await putFile(box.remote, 'a.pdf', CUT), null);
    assert.equal(await putFile(box.remote, 'b.pdf', WHOLE), null);
    assert(box.data('a.pdf').equals(CUT));
    assert.deepEqual(box.calls, [['add', 'a.pdf'], ['add', 'b.pdf']]);
});
test('a longer local file goes over the stored one, which is set aside', async () => {
    const box = makeBox({ 'a.pdf': CUT });
    const r = await putFile(box.remote, 'a.pdf', WHOLE, { now: () => WHOLE });
    assert.deepEqual(r, { file: 'a.pdf', local: 500, stored: 123, aside: r.aside });
    assert(box.data('a.pdf').equals(WHOLE) && box.data(r.aside).equals(CUT));
});
test('a longer stored file stays', async () => {
    const box = makeBox({ 'x/a.pdf': WHOLE });
    assert.deepEqual(await putFile(box.remote, 'x/a.pdf', CUT), { file: 'x/a.pdf', local: 123, stored: 500, why: 'longer' });
    assert(box.data('x/a.pdf').equals(WHOLE));
});
test('the same length: stays, or goes over it with wins', async () => {
    const box = makeBox({ 'a.pdf': Buffer.from('OTHER') });
    assert.deepEqual(await putFile(box.remote, 'a.pdf', OTHER), { file: 'a.pdf', local: 5, stored: 5, why: 'same-length' });
    assert.equal(box.data('a.pdf').toString(), 'OTHER');
    assert.equal(box.data((await putFile(box.remote, 'a.pdf', OTHER, { wins: true })).aside).toString(), 'OTHER');
    assert.equal(box.data('a.pdf').toString(), 'other');
});
test('a stored name in other letters stays', async () => {
    const box = makeBox({ 'x/A.PDF': CUT });
    assert.deepEqual(await putFile(box.remote, 'x/a.pdf', WHOLE), { file: 'x/a.pdf', local: 500, stored: 123, why: 'name' });
    assert(box.data('x/a.pdf').equals(CUT));
});
test('a stored folder in other letters: another file, it stays', async () => {
    const box = makeBox({ 'X/a.pdf': CUT });
    assert.deepEqual(await putFile(box.remote, 'x/a.pdf', WHOLE), { file: 'x/a.pdf', local: 500, stored: 123, why: 'name' });
    assert(box.data('x/a.pdf').equals(CUT));
});
test('what cannot be set aside is not replaced', async () => {
    const box = makeBox({ 'a.pdf': CUT });
    box.on('setAside', () => { throw new Error('no room'); });
    await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE));
    assert(box.data('a.pdf').equals(CUT));
});
test('a stored file that cannot be looked at is not replaced', async () => {
    const box = makeBox({ 'a.pdf': CUT });
    box.on('look', () => ({}));
    await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE));
    assert(box.data('a.pdf').equals(CUT));
});
test('a local file that was changed meanwhile is not sent', async () => {
    const box = makeBox({ 'a.pdf': CUT });
    await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE, { now: () => OTHER }));
    assert(box.data('a.pdf').equals(CUT));
});
test('sendAll: numbers, lists and lines', async () => {
    const box = makeBox({ 'same.pdf': WHOLE, 'short.pdf': WHOLE, 'long.pdf': CUT }), f = folder({ 'new.pdf': OTHER, 'same.pdf': WHOLE, 'short.pdf': OTHER, 'gone.pdf': null, 'long.pdf': WHOLE }), lines = [], stored = [];
    const r = await sendAll(box.remote, f.list, { log: (l) => lines.push(l), stored: (n) => stored.push(n) });
    assert.deepEqual(r, { count: 3, errors: 1, kept: [{ file: 'short.pdf', local: 5, stored: 500, why: 'longer' }], fetched: [], replaced: [{ file: 'long.pdf', local: 500, stored: 123, aside: r.replaced[0]?.aside }] });
    assert(box.data(r.replaced[0].aside).equals(CUT));
    assert.deepEqual(stored, ['new.pdf', 'same.pdf', 'short.pdf', 'long.pdf']);
    assert.equal(lines.length, 3);
    assert(lines[0].includes('short.pdf') && lines[1].includes('gone.pdf') && lines[2].includes(r.replaced[0].aside));
    assert(f.read('short.pdf').equals(OTHER));
});
test('a cut-off local copy is fetched again', async () => {
    const box = makeBox({ 'a.pdf': WHOLE }), f = folder({ 'a.pdf': CUT });
    const r = await sendAll(box.remote, f.list);
    assert.deepEqual(r, { count: 0, errors: 0, kept: [], fetched: ['a.pdf'], replaced: [] });
    assert(f.read('a.pdf').equals(WHOLE) && box.data('a.pdf').equals(WHOLE));
    assert.deepEqual(f.names(), ['a.pdf']);
});
test('just restored: not fetched, named; the same length wins, only for these files', async () => {
    const box = makeBox({ 'a.pdf': WHOLE, 'b.pdf': Buffer.from('OTHER'), 'c.pdf': Buffer.from('OTHER') }), f = folder({ 'a.pdf': CUT, 'b.pdf': OTHER, 'c.pdf': OTHER });
    for (const x of f.list) x.restored = x.relativePath !== 'c.pdf';
    const r = await sendAll(box.remote, f.list);
    assert.deepEqual([r.count, r.errors, r.kept, r.fetched], [1, 0, [{ file: 'a.pdf', local: 123, stored: 500, why: 'longer' }, { file: 'c.pdf', local: 5, stored: 5, why: 'same-length' }], []]);
    assert.equal(box.data(r.replaced[0].aside).toString(), 'OTHER');
    assert(box.data('b.pdf').equals(OTHER) && box.data('c.pdf').toString() === 'OTHER');
    assert(f.read('a.pdf').equals(CUT) && box.data('a.pdf').equals(WHOLE));
});
test('the whole file cannot be had: the local one stays, nothing is left behind', async () => {
    for (const answer of [null, WHOLE.subarray(0, 300), Buffer.concat([WHOLE, OTHER])]) {
        const box = makeBox({ 'a.pdf': WHOLE }), f = folder({ 'a.pdf': CUT });
        box.on('fetch', () => answer);
        const r = await sendAll(box.remote, f.list);
        assert.deepEqual([r.count, r.errors, r.kept.length, r.fetched.length], [0, 0, 1, 0]);
        assert(f.read('a.pdf').equals(CUT));
        assert.deepEqual(f.names(), ['a.pdf']);
    }
});
test('a file on its way is left out', async () => {
    const box = makeBox(), f = folder({ 'a.pdf.0123456789ab.tmp': OTHER, 'b.tmp': OTHER });
    assert.equal((await sendAll(box.remote, f.list)).count, 1);
    assert.deepEqual(box.calls, [['add', 'b.tmp']]);
});
test('the texts (ready)', () => {
    assert.deepEqual(notes({ errors: 0, kept: [], fetched: [], replaced: [] }), { en: '', ar: '' });
    const t = notes({ errors: 2, kept: [{ file: 'a.pdf', local: 5, stored: 9, why: 'longer' }], fetched: ['b.pdf'], replaced: Array.from({ length: 12 }, (_, i) => ({ file: `c${i}.pdf`, local: 7, stored: 6, aside: `old/c${i}` })) });
    for (const x of [t.en, t.ar]) assert(x.includes('a.pdf (5 / 9)') && x.includes('b.pdf') && x.includes('c9.pdf (7 / 6, old/c9)') && !x.includes('c10.pdf') && x.includes('2'));
    assert(t.en.includes(' and 2 more') && t.ar.includes('و2 أخرى'));
});
