import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { putFile, sendAll } from '../shared/shelf.js';
import { makeBox } from './shelf-box.js';

const B = (text) => Buffer.from(text);
const WHOLE = B('abcdefghij'.repeat(30)), CUT = WHOLE.subarray(0, 100), OTHER = B('z'.repeat(100));
const folder = (t, files) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slice-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const list = Object.entries(files).map(([n, d]) => { const fullPath = path.join(dir, n); if (d) fs.writeFileSync(fullPath, d); return { fullPath, relativePath: n }; });
    return { dir, list, at: (n) => path.join(dir, n), read: (n) => fs.readFileSync(path.join(dir, n)), names: () => fs.readdirSync(dir).sort() };
};
const calls = (box) => box.calls.map(c => c[0]);
const untouched = (box, name, data) => { assert(box.data(name).equals(data)); assert.equal(box.files.size, 1); };
// A disk that notes its calls and open files. `at(step, name, args)` may throw (the step fails) or return { value } to answer itself.
const disk = (at = () => undefined) => {
    const seen = [], open = new Set(), d = {};
    for (const name of Object.keys(fs).filter(n => n.endsWith('Sync') && typeof fs[n] === 'function')) d[name] = (...args) => {
        seen.push([name, ...args]);
        if (name === 'closeSync') { fs.closeSync(args[0]); open.delete(args[0]); } // as Linux does: closed also when it reports an error
        const own = at(seen.length, name, args);
        if (own) return own.value;
        if (name === 'closeSync') return undefined;
        const value = fs[name](...args);
        if (name === 'openSync') open.add(value);
        if (name === 'closeSync') open.delete(args[0]);
        return value;
    };
    return { d, seen, open };
};

test('A1: only true ends it at add', async () => {
    for (const odd of [false, 1, 'true', {}, null]) {
        const box = makeBox({ 'a.pdf': WHOLE });
        box.on('add', () => odd);
        assert.equal((await putFile(box.remote, 'a.pdf', CUT)).why, 'longer');
        assert.deepEqual(calls(box), ['add', 'look']);
    }
});

test('A2: what is not known is not replaced', async () => {
    const good = { name: 'a.pdf', size: 100, rev: 'r1' };
    const bad = [null, 0, 'x', {}, ...[-1, 1.5, '100', NaN, Infinity, undefined, null].map(size => ({ ...good, size })),
        ...[undefined, '', null, 7].flatMap(v => [{ ...good, rev: v }, { ...good, name: v }])];
    for (const answer of bad) {
        const box = makeBox({ 'a.pdf': CUT });
        box.on('look', () => answer);
        await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE, { wins: true }), /looked at/);
        assert.deepEqual(calls(box), ['add', 'look']);
        untouched(box, 'a.pdf', CUT);
    }
});

test('A3: the name counts exactly, before the lengths', async () => {
    for (const [there, here] of [['x/A.pdf', 'x/a.pdf'], ['X/a.pdf', 'x/a.pdf'], ['x/\u00e9.pdf', 'x/e\u0301.pdf']]) {
        const box = makeBox({ [there]: WHOLE });
        assert.deepEqual(await putFile(box.remote, here, CUT, { wins: true }), { file: here, local: 100, stored: 300, why: 'name' });
        assert.deepEqual(calls(box), ['add', 'look']);
        untouched(box, there, WHOLE);
    }
});

test('A4, A5: longer stays even with wins; equal length needs wins; empty files', async () => {
    const box = makeBox({ 'a.pdf': WHOLE });
    assert.equal((await putFile(box.remote, 'a.pdf', CUT, { wins: true })).why, 'longer');
    assert.equal((await putFile(box.remote, 'a.pdf', Buffer.alloc(0), { wins: true })).why, 'longer');
    untouched(box, 'a.pdf', WHOLE);
    const same = makeBox({ 'a.pdf': CUT });
    assert.equal((await putFile(same.remote, 'a.pdf', OTHER)).why, 'same-length');
    assert.deepEqual(calls(same), ['add', 'look']);
    const empty = makeBox({ 'a.pdf': Buffer.alloc(0) });
    const r = await putFile(empty.remote, 'a.pdf', CUT);
    assert.deepEqual(r, { file: 'a.pdf', local: 100, stored: 0, aside: r.aside });
});

test('A6: without the name of a copy nothing is replaced', async () => {
    for (const answer of ['', null, 5, {}, true]) {
        const box = makeBox({ 'a.pdf': CUT });
        box.on('setAside', () => answer);
        await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE), /set aside/);
        assert.deepEqual(calls(box), ['add', 'look', 'setAside']);
        assert(box.data('a.pdf').equals(CUT));
    }
});

test('A7: a changed, unreadable or oddly read local file is not sent', async () => {
    const gone = new Error('gone');
    for (const now of [() => OTHER, () => CUT, () => Buffer.alloc(0), () => { throw gone; }, () => 'text']) {
        const box = makeBox({ 'a.pdf': CUT });
        await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE, { now }));
        assert.deepEqual(calls(box), ['add', 'look', 'setAside']);
        assert(box.data('a.pdf').equals(CUT));
        assert.equal(box.files.size, 2);
    }
});

test('A8 and errors: the rev of look is used, every error comes through, each call once', async () => {
    const box = makeBox({ 'a.pdf': CUT }), revs = [], { setAside, replace } = box.remote;
    box.remote.setAside = (n, rev) => { revs.push(rev); return setAside(n, rev); };
    box.remote.replace = (n, d, rev) => { revs.push(rev); return replace(n, d, rev); };
    await putFile(box.remote, 'a.pdf', WHOLE, { now: () => Buffer.from(WHOLE) });
    assert.deepEqual(calls(box), ['add', 'look', 'setAside', 'replace']);
    assert.deepEqual(revs, ['r1', 'r1']);
    for (const [i, what] of ['add', 'look', 'setAside', 'replace'].entries()) {
        const bad = makeBox({ 'a.pdf': CUT }), error = new Error(what);
        bad.on(what, () => { throw error; });
        await assert.rejects(putFile(bad.remote, 'a.pdf', WHOLE), (e) => e === error);
        assert.equal(bad.calls.length, i + 1);
    }
});

test('B1, B3: one after the other, each read at its turn', async (t) => {
    const box = makeBox(), f = folder(t, { a: CUT, b: OTHER, c: WHOLE }), order = [];
    let running = 0, most = 0;
    const add = box.remote.add;
    box.remote.add = async (n, d) => { most = Math.max(most, ++running); order.push(`add ${n}`); const r = await add(n, d); running--; return r; };
    const { d } = disk((_, name, args) => { if (name === 'readFileSync') order.push(`read ${path.basename(args[0])}`); });
    assert.equal((await sendAll(box.remote, f.list, { disk: d })).count, 3);
    assert.equal(most, 1);
    assert.deepEqual(order, ['read a', 'add a', 'read b', 'add b', 'read c', 'add c']);
});

test('B2: only a file on its way is left out, in silence', async (t) => {
    const out = ['p.0123456789ab.tmp', 'abcdefabcdef.abcdefabcdef.tmp'];
    const sent = ['p.0123456789AB.tmp', 'p.0123456789a.tmp', 'p0123456789ab.tmp', 'p.0123456789ab.tmp.pdf', 'p.tmp'];
    const box = makeBox(), f = folder(t, Object.fromEntries([...out, ...sent].map((n, i) => [n, B('made up ' + i)]))), lines = [], names = [];
    const r = await sendAll(box.remote, f.list.map(x => ({ ...x, relativePath: 'd' + x.relativePath })), { log: (l) => lines.push(l), stored: (n) => names.push(n) });
    assert.deepEqual(r, { count: 5, errors: 0, kept: [], fetched: [], replaced: [] });
    assert.deepEqual(box.calls.map(c => c[1]), sent.map(n => 'd' + n));
    assert.deepEqual(names, sent.map(n => 'd' + n));
    assert.deepEqual(lines, []);
});

test('B5: whatever is thrown is one error and one line, and the next file goes on', async (t) => {
    for (const thrown of [null, undefined, 'text', 0, Object.create(null), new Error('two\nlines')]) {
        const box = makeBox({ 'a.pdf': CUT }), f = folder(t, { 'a.pdf': WHOLE, 'b.pdf': OTHER }), lines = [], names = [];
        box.on('look', () => { throw thrown; });
        const r = await sendAll(box.remote, f.list, { log: (l) => lines.push(l), stored: (n) => names.push(n) });
        assert.deepEqual([r.count, r.errors, r.kept, r.replaced], [1, 1, [], []]);
        assert.equal(lines.length, 1);
        assert(lines[0].includes('a.pdf') && !lines[0].includes('\n'));
        assert.deepEqual(names, ['b.pdf']);
    }
});

test('B3, B4, B7: a change during setAside, another name, a restored file', async (t) => {
    const box = makeBox({ 'a.pdf': CUT, 'B.pdf': WHOLE, 'c.pdf': OTHER }), f = folder(t, { 'a.pdf': WHOLE, 'b.pdf': CUT, 'c.pdf': CUT }), lines = [], names = [];
    box.on('setAside', ({ name }) => { if (name === 'a.pdf') fs.writeFileSync(f.at('a.pdf'), 'new words'); });
    f.list[2].restored = true;
    const r = await sendAll(box.remote, f.list, { log: (l) => lines.push(l), stored: (n) => names.push(n) });
    assert.deepEqual([r.count, r.errors, r.kept, r.fetched], [1, 1, [{ file: 'b.pdf', local: 100, stored: 300, why: 'name' }], []]);
    assert(box.data('a.pdf').equals(CUT) && box.data(r.replaced[0].aside).equals(OTHER));
    assert.deepEqual(names, ['b.pdf', 'c.pdf']);
    assert.equal(lines.length, 3);
    assert(lines[2].includes('c.pdf') && lines[2].includes(r.replaced[0].aside));
    assert(!calls(box).includes('fetch'));
});

const fetchCase = async (t, { local = CUT, answer, hook, at } = {}) => {
    const box = makeBox({ 'a.pdf': WHOLE }), f = folder(t, { 'a.pdf': local }), lines = [], names = [];
    if (answer) box.on('fetch', answer);
    if (hook) box.on('fetch', () => hook(f));
    const spy = disk(at && ((...a) => at(f, ...a)));
    const result = await sendAll(box.remote, f.list, { disk: spy.d, log: (l) => lines.push(l), stored: (n) => names.push(n) });
    return { box, f, lines, names, result, ...spy };
};
const stayed = (x, local = CUT, names = ['a.pdf']) => {
    assert.deepEqual(x.result, { count: 0, errors: 0, kept: [{ file: 'a.pdf', local: local.length, stored: 300, why: 'longer' }], fetched: [], replaced: [] });
    assert(x.f.read('a.pdf').equals(local));
    assert.deepEqual(x.f.names(), names);
    assert.equal(x.open.size, 0);
    assert.equal(x.lines.length, 1);
    assert(x.lines[0].includes('a.pdf'));
    assert.deepEqual(x.names, ['a.pdf']);
    assert(x.box.data('a.pdf').equals(WHOLE));
};

test('C1: only a Buffer of the exact length that starts with the local content is used', async (t) => {
    const odd = [null, 'abc', 5, WHOLE.toString(), new Uint8Array(WHOLE), WHOLE.subarray(0, 299), Buffer.concat([WHOLE, B('x')]), Buffer.alloc(0)];
    for (const value of odd) stayed(await fetchCase(t, { answer: () => value === null ? Promise.resolve(null) : value }));
    stayed(await fetchCase(t, { answer: () => { throw new Error('no connection'); } }));
    stayed(await fetchCase(t, { local: OTHER }), OTHER);
});

test('C1-C3: an empty file is a first part; pieces, rights, flush, name, no log line', async (t) => {
    for (const local of [Buffer.alloc(0), CUT]) {
        const box = makeBox({ 'a.pdf': WHOLE }), f = folder(t, { 'a.pdf': local }), lines = [], names = [];
        fs.chmodSync(f.at('a.pdf'), 0o666);
        const spy = disk((_, name, [fd, data, offset, length]) => name === 'writeSync' ? { value: fs.writeSync(fd, data, offset, Math.min(length, 7)) } : undefined);
        const r = await sendAll(box.remote, f.list, { disk: spy.d, log: (l) => lines.push(l), stored: (n) => names.push(n) });
        assert.deepEqual(r, { count: 0, errors: 0, kept: [], fetched: ['a.pdf'], replaced: [] });
        assert(f.read('a.pdf').equals(WHOLE));
        assert.equal(fs.statSync(f.at('a.pdf')).mode & 0o777, 0o666);
        assert.deepEqual([lines, names, f.names()], [[], ['a.pdf'], ['a.pdf']]);
        assert.equal(spy.open.size, 0);
        const order = spy.seen.map(s => s[0]);
        assert(order.indexOf('fsyncSync') > order.lastIndexOf('writeSync') && order.indexOf('fsyncSync') < order.indexOf('renameSync'));
        assert.deepEqual(order.slice(-2), ['readFileSync', 'renameSync']);
        const [, temp, flag] = spy.seen.find(s => s[0] === 'openSync');
        assert.equal(flag, 'wx');
        assert(temp.startsWith(f.at('a.pdf') + '.') && /\.[0-9a-f]{12}\.tmp$/.test(temp));
    }
});

test('C3: a local file that changed meanwhile stays as it is then', async (t) => {
    const during = await fetchCase(t, { hook: (f) => { fs.writeFileSync(f.at('a.pdf'), OTHER); } });
    assert(during.f.read('a.pdf').equals(OTHER));
    const late = await fetchCase(t, { at: (f, _, name) => { if (name === 'fsyncSync') fs.writeFileSync(f.at('a.pdf'), OTHER); } });
    for (const x of [during, late]) {
        assert.deepEqual([x.result.kept.length, x.result.fetched, x.result.errors, x.f.names(), x.open.size], [1, [], 0, ['a.pdf'], 0]);
        assert(x.f.read('a.pdf').equals(OTHER));
    }
});

test('C4: a disk that fails at any single step leaves the old or the whole file, nothing else', async (t) => {
    const clean = await fetchCase(t);
    assert(clean.seen.length >= 9);
    for (let step = 1; step <= clean.seen.length; step++) {
        const x = await fetchCase(t, { at: (f, n) => { if (n === step) throw Object.assign(new Error('no space left'), { code: 'ENOSPC' }); } });
        assert.deepEqual(x.f.names(), ['a.pdf']);
        assert.equal(x.open.size, 0);
        assert(x.f.read('a.pdf').equals(CUT));
        assert.deepEqual(x.result.fetched, []);
        // Step 1 is the read for sending (an error); every later step is one of part C (kept).
        assert.equal(x.result.errors + x.result.kept.length, 1);
    }
});

test('C4: a full disk that stores nothing ends, and the local file stays', async (t) => {
    stayed(await fetchCase(t, { at: (f, _, name) => name === 'writeSync' ? { value: 0 } : undefined }));
});

test('kept files of others: also one with the very name of the new file', async (t) => {
    let theirs;
    const x = await fetchCase(t, { at: (f, _, name, [file]) => { if (name === 'openSync') { theirs = file; fs.writeFileSync(file, 'not ours'); } } });
    stayed(x, CUT, ['a.pdf', path.basename(theirs)]);
    assert.equal(fs.readFileSync(theirs, 'utf8'), 'not ours');
    assert(!x.seen.some(s => s[0] === 'unlinkSync'));
});

test('random shelves: no stored content and no local content is lost from its place', async (t) => {
    let seed = 7;
    const pick = (list) => list[(seed = (seed * 48271) % 2147483647) % list.length];
    const contents = [Buffer.alloc(0), CUT, OTHER, WHOLE, B('abc')];
    for (let round = 0; round < 60; round++) {
        const names = ['a.pdf', 'b.pdf', 'c.pdf'], start = {}, local = {};
        for (const n of names) { const s = pick([null, ...contents]); if (s) start[pick([n, n.toUpperCase()])] = s; local[n] = pick(contents); }
        const box = makeBox(start), f = folder(t, local);
        for (const x of f.list) x.restored = pick([true, false]);
        const r = await sendAll(box.remote, f.list);
        assert.equal(r.errors, 0);
        const shelf = [...box.files.values()].map(v => v.data);
        for (const data of Object.values(start)) assert(shelf.some(d => d.equals(data)));
        for (const n of names) {
            const after = f.read(n);
            assert(r.fetched.includes(n) ? after.subarray(0, local[n].length).equals(local[n]) && after.equals(box.data(n)) : after.equals(local[n]));
            assert(r.kept.some(k => k.file === n) || box.data(n).equals(after));
        }
        assert.deepEqual(f.names(), names);
    }
});

test('C4: a file is closed once only, also when closing reports an error (its number may belong to another file by then)', async (t) => {
    const x = await fetchCase(t, { at: (f, _, name) => { if (name === 'closeSync') throw new Error('EIO'); } });
    assert.equal(x.seen.filter(s => s[0] === 'closeSync').length, 1);
    stayed(x);
});
