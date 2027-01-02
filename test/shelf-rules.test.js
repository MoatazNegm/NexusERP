import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { putFile, sendAll } from '../shared/shelf.js';
import { makeBox } from './shelf-box.js';

const WHOLE = Buffer.from(Array.from({ length: 70000 }, (_, i) => (i * 7 + (i >> 8)) & 255)), CUT = WHOLE.subarray(0, 9000), OTHER = Buffer.from('other');
const folder = (files) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hid-')); return { dir, at: (n) => path.join(dir, n), list: Object.entries(files).map(([n, d]) => { const fullPath = path.join(dir, n); fs.mkdirSync(path.dirname(fullPath), { recursive: true }); if (d) fs.writeFileSync(fullPath, d); return { fullPath, relativePath: n }; }), read: (n) => fs.readFileSync(path.join(dir, n)), names: () => fs.readdirSync(dir, { recursive: true }).filter(n => fs.statSync(path.join(dir, n)).isFile()).sort() }; };
const same = (a, b, what = '') => assert(a && a.equals(b), `${what} ${a?.length} bytes, wanted ${b.length}`);
// A disk that looks after each call (step), can fail at one, and stores only a part at each writeSync, as a real one may.
const watched = ({ step = () => {}, fail = () => null, part = 4096 } = {}) => {
    const log = []; let inside = 0;
    const disk = new Proxy(fs, { get: (t, k) => {
        if (k === 'promises' || (typeof t[k] === 'function' && !/Sync$/.test(k) && !/^[A-Z]/.test(k))) throw new Error('only the Sync functions: ' + String(k));
        if (typeof t[k] !== 'function' || /^[A-Z]/.test(k)) return t[k];
        return (...a) => { const n = log.push([k, ...a.map(x => Buffer.isBuffer(x) ? 'DATA' + x.length : x)]); if (!inside) { const code = fail(k, a, n); if (code) { if (/^(writeFile|append)/.test(k) && Buffer.isBuffer(a[1])) t.writeSync(typeof a[0] === 'number' ? a[0] : t.openSync(a[0], 'w'), a[1], 0, 100); throw Object.assign(new Error(code), { code }); } }
            if (k === 'writeSync' && Buffer.isBuffer(a[1])) { const off = typeof a[2] === 'object' ? a[2]?.offset ?? 0 : a[2] ?? 0, len = typeof a[2] === 'object' ? a[2]?.length ?? a[1].length - off : a[3] ?? a[1].length - off; const r = t.writeSync(a[0], a[1], off, Math.min(len, part), typeof a[2] === 'object' ? a[2]?.position : a[4]); step(k, a); return r; }
            const r = t[k](...a); step(k, a); return r; };
    } });
    return { disk, log };
};
const A = async (start, name, data, opt) => { const box = makeBox(start); let out, err; try { out = await putFile(box.remote, name, data, opt); } catch (e) { err = e; } return { box, out, err, calls: box.calls.map(c => c[0]).join() }; };

test('A1 add answers: one call', async () => { const r = await A({}, 'p/a.pdf', WHOLE, { now: () => { throw new Error('not asked'); } }); assert.equal(r.err, undefined); assert.equal(r.out, null); assert.equal(r.calls, 'add'); });
for (const [n, bad] of Object.entries({ nothing: null, empty: {}, 'size a text': { name: 'a.pdf', rev: 'r', size: '5' }, 'size not whole': { name: 'a.pdf', rev: 'r', size: 1.5 }, 'size negative': { name: 'a.pdf', rev: 'r', size: -1 }, 'size NaN': { name: 'a.pdf', rev: 'r', size: NaN }, 'no rev': { name: 'a.pdf', size: 1 }, 'rev empty': { name: 'a.pdf', size: 1, rev: '' }, 'no name': { size: 1, rev: 'r' }, 'name empty': { size: 1, rev: 'r', name: '' }, 'no rev, longer': { name: 'a.pdf', size: 1e9 } }))
    test(`A2 look gives ${n}: throws`, async () => { const box = makeBox({ 'a.pdf': CUT }); box.on('look', () => bad); await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE, { wins: true })); same(box.data('a.pdf'), CUT); assert.equal(box.calls.length, 2); });
test('A2 look throws: the same error', async () => { const box = makeBox({ 'a.pdf': CUT }), e = new Error('429'); box.on('look', () => { throw e; }); await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE), (x) => x === e); assert.equal(box.calls.length, 2); });
test('A1 add throws: the same error, no further call', async () => { const box = makeBox({ 'a.pdf': CUT }), e = new Error('down'); box.on('add', () => { throw e; }); await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE), (x) => x === e); assert.equal(box.calls.length, 1); });
test('A1 only true counts as stored', async () => { for (const odd of [{}, 1, 'true', null]) { const box = makeBox({ 'a.pdf': WHOLE }); box.on('add', () => odd); assert.equal((await putFile(box.remote, 'a.pdf', CUT)).why, 'longer', String(odd)); } });
test('A3 the name comes first, before the length', async () => {
    for (const [stored, name, data] of [['x/A.pdf', 'x/a.pdf', WHOLE], ['x/A.pdf', 'x/a.pdf', OTHER], ['x/cafe\u0301.pdf', 'x/caf\u00e9.pdf', WHOLE], ['İ.pdf'.toLowerCase(), 'i̇.PDF', WHOLE]]) { const r = await A({ [stored]: CUT }, name, data, { wins: true }); assert.deepEqual(r.out, { file: name, local: data.length, stored: 9000, why: 'name' }); assert.equal(r.calls, 'add,look'); same(r.box.data(name), CUT); }
});
test('A3 folders count too', async () => { for (const [stored, name] of [['X/Y/a.pdf', 'x/y/a.pdf'], ['x/Y/a.pdf', 'x/y/a.pdf'], ['x/y/a.pdf', 'X/y/a.pdf'], ['caf\u00e9/a.pdf', 'cafe\u0301/a.pdf']]) for (const data of [WHOLE, OTHER]) { const r = await A({ [stored]: CUT }, name, data, { wins: true }); assert.deepEqual(r.out, { file: name, local: data.length, stored: 9000, why: 'name' }); assert.equal(r.calls, 'add,look'); same(r.box.data(name), CUT); assert.equal(r.box.files.size, 1); } });
test('A6 what stood there is set aside first, with the rev of the look; the answer names it', async () => {
    for (const [there, data, wins] of [[CUT, WHOLE], [OTHER, WHOLE, true], [Buffer.alloc(9000, 1), CUT, true], [Buffer.alloc(0), OTHER]]) {
        const box = makeBox({ 'x/a b.pdf': there }), rev = (await box.remote.look('x/a b.pdf')).rev, seen = [], raw = { ...box.remote }; box.calls.length = 0;
        for (const k of ['setAside', 'replace']) box.remote[k] = (...a) => { seen.push([k, a.at(-1)]); return raw[k](...a); };
        const r = await putFile(box.remote, 'x/a b.pdf', data, { wins, now: () => data }); assert(r.aside); assert.deepEqual(r, { file: 'x/a b.pdf', local: data.length, stored: there.length, aside: r.aside });
        assert.deepEqual(seen, [['setAside', rev], ['replace', rev]]); same(box.data(r.aside), there); same(box.data('x/a b.pdf'), data); assert.equal(box.files.size, 2);
    }
});
test('A6 no copy, no replacing: an error is the same error, an odd answer throws, no second try', async () => {
    const e = new Error('429'); let box = makeBox({ 'a.pdf': CUT }); box.on('setAside', () => { throw e; }); await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE, { wins: true }), (x) => x === e); same(box.data('a.pdf'), CUT); assert.deepEqual(box.calls.map(c => c[0]), ['add', 'look', 'setAside']);
    for (const odd of [null, '', {}, 5, true]) { box = makeBox({ 'a.pdf': CUT }); box.on('setAside', () => odd); await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE, { wins: true }), undefined, String(odd)); same(box.data('a.pdf'), CUT); assert.equal(box.calls.length, 3); }
});
test('A7 now is asked after the copy, too', async () => { let local = WHOLE; const box = makeBox({ 'a.pdf': CUT }); box.on('setAside', () => { local = OTHER; }); await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE, { now: () => local })); same(box.data('a.pdf'), CUT); });
test('A8 the stored file is changed while it is set aside: it stays', async () => { const box = makeBox({ 'a.pdf': CUT }); box.on('setAside', () => { box.set('a.pdf', OTHER); }); await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE, { now: () => WHOLE })); same(box.data('a.pdf'), OTHER); });
test('A the same file again and again: every former content stays', async () => { const box = makeBox({ 'a.pdf': OTHER }), all = [OTHER]; for (let i = 1; i < 6; i++) { const d = Buffer.alloc(10 + i, i), r = await putFile(box.remote, 'a.pdf', d); same(box.data(r.aside), all.at(-1)); all.push(d); } for (const d of all) assert([...box.files.values()].some(f => f.data.equals(d))); assert.equal(box.files.size, 6); });
test('A4 longer by one byte stays, also with wins; now is not needed', async () => { for (const wins of [true, false]) { const r = await A({ 'a.pdf': WHOLE }, 'a.pdf', WHOLE.subarray(0, 69999), { wins, now: () => { throw new Error('not asked'); } }); assert.deepEqual(r.out, { file: 'a.pdf', local: 69999, stored: 70000, why: 'longer' }); assert.equal(r.calls, 'add,look'); } });
test('A4 an empty local file', async () => { const r = await A({ 'a.pdf': Buffer.from('x') }, 'a.pdf', Buffer.alloc(0), { wins: true }); assert.deepEqual(r.out, { file: 'a.pdf', local: 0, stored: 1, why: 'longer' }); });
test('A5 a stored file of 0 bytes is replaced', async () => { const r = await A({ 'a.pdf': Buffer.alloc(0) }, 'a.pdf', CUT); assert.equal(r.err, undefined); assert.equal(r.out.stored, 0); same(r.box.data('a.pdf'), CUT); });
test('A7 now: other content of the same length, longer, throwing', async () => { const x = Buffer.from(WHOLE); x[69999] ^= 1; for (const now of [() => x, () => Buffer.concat([WHOLE, OTHER]), () => CUT, () => { throw new Error('gone'); }]) { const r = await A({ 'a.pdf': CUT }, 'a.pdf', WHOLE, { now }); assert(r.err); assert.equal(r.calls, 'add,look,setAside'); same(r.box.data('a.pdf'), CUT); } });
test('A8 the rev of the look goes along; a file changed since then stays', async () => {
    const box = makeBox({ 'a.pdf': CUT }); box.on('look', () => { box.set('a.pdf', Buffer.concat([WHOLE, WHOLE])); });
    await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE)); assert.equal(box.data('a.pdf').length, 140000);
});
test('A7 now is asked after the look', async () => { let local = WHOLE; const box = makeBox({ 'a.pdf': CUT }); box.on('look', () => { local = OTHER; }); await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE, { now: () => local })); same(box.data('a.pdf'), CUT); });
test('A8 one call of each; an error of replace is the same error, no second try', async () => {
    const ok = await A({ 'a.pdf': CUT }, 'a.pdf', WHOLE, { now: () => WHOLE }); assert.equal(ok.calls, 'add,look,setAside,replace');
    const box = makeBox({ 'a.pdf': CUT }), e = new Error('conflict'), raw = box.remote.replace; let n = 0; box.remote.replace = async (...a) => { if (!n++) throw e; return raw(...a); };
    await assert.rejects(putFile(box.remote, 'a.pdf', WHOLE), (x) => x === e); assert.equal(n, 1); assert.deepEqual(box.calls.map(c => c[0]), ['add', 'look', 'setAside']);
});

test('B1 one after the other, in order', async () => {
    const f = folder({ 'c.pdf': WHOLE, 'a.pdf': CUT, 'b.pdf': WHOLE, 'd.pdf': OTHER }), box = makeBox({ 'a.pdf': WHOLE, 'b.pdf': CUT, 'd.pdf': CUT }); let open = 0, most = 0;
    const remote = Object.fromEntries(Object.entries(box.remote).map(([k, g]) => [k, async (...a) => { most = Math.max(most, ++open); try { return await g(...a); } finally { open--; } }]));
    await sendAll(remote, f.list); assert.equal(most, 1); assert.deepEqual([...new Set(box.calls.map(c => c[1]))], ['c.pdf', 'a.pdf', 'b.pdf', 'd.pdf']);
});
test('B2 which names are left out', async () => { const f = folder({ 'a.0123456789ab.tmp': OTHER, 'x/b.pdf.ffffffffffff.tmp': OTHER, 'c.0123456789AB.tmp': OTHER, 'd.0123456789a.tmp': OTHER, 'e.0123456789ab.tmp.pdf': OTHER, 'f0123456789ab.tmp': OTHER, 'g.tmp': OTHER, 'h.0123456789abc.tmp': OTHER }), box = makeBox(), stored = [], lines = []; const r = await sendAll(box.remote, f.list, { stored: n => stored.push(n), log: l => lines.push(l) }); assert.equal(r.count, 6); assert.deepEqual(lines, []); assert.deepEqual(stored.sort(), ['c.0123456789AB.tmp', 'd.0123456789a.tmp', 'e.0123456789ab.tmp.pdf', 'f0123456789ab.tmp', 'g.tmp', 'h.0123456789abc.tmp']); assert.equal(f.names().length, 8); });
test('B3 a file is read at its turn and again before it is replaced', async () => {
    const f = folder({ 'a.pdf': CUT, 'b.pdf': CUT }), box = makeBox({ 'b.pdf': OTHER }); box.on('add', ({ name }) => { if (name === 'a.pdf') fs.writeFileSync(f.at('b.pdf'), WHOLE); });
    await sendAll(box.remote, f.list); same(box.data('b.pdf'), WHOLE);
    const g = folder({ 'a.pdf': WHOLE }), box2 = makeBox({ 'a.pdf': CUT }); box2.on('look', () => { fs.writeFileSync(g.at('a.pdf'), OTHER); }); g.list[0].restored = true; const r = await sendAll(box2.remote, g.list); assert.equal(r.errors, 1); same(box2.data('a.pdf'), CUT); same(g.read('a.pdf'), OTHER);
});
test('B4-B8 numbers, lists, lines, stored', async () => {
    for (const restored of [false, true]) {
        const f = folder({ 'first.pdf': CUT, 'down.pdf': CUT, 'len.pdf': CUT, 'gone.pdf': null, 'cut.pdf': CUT, 'case.pdf': CUT, 'oth.pdf': OTHER, 'grown.pdf': WHOLE }), x = Buffer.from(CUT); x[0] ^= 1; for (const e of f.list) e.restored = restored;
        const box = makeBox({ 'len.pdf': x, 'cut.pdf': WHOLE, 'CASE.pdf': WHOLE, 'oth.pdf': WHOLE, 'grown.pdf': x }), lines = [], stored = []; box.on('add', ({ name }) => { if (name === 'down.pdf') throw new Error('down'); });
        const r = await sendAll(box.remote, f.list, { log: (...l) => lines.push(l.join(' ')), stored: (...n) => stored.push(n[0]) });
        const k = (file, local, why, s = 70000) => ({ file, local, stored: s, why });
        assert.deepEqual(r.kept, [...(restored ? [] : [k('len.pdf', 9000, 'same-length', 9000)]), ...(restored ? [k('cut.pdf', 9000, 'longer')] : []), k('case.pdf', 9000, 'name'), k('oth.pdf', 5, 'longer')]);
        assert.deepEqual([r.count, r.errors, r.fetched], restored ? [3, 2, []] : [2, 2, ['cut.pdf']]);
        assert.deepEqual(r.replaced.map(({ aside, ...o }) => { same(box.data(aside), x); assert(lines.some(l => l.includes(o.file) && l.includes(aside))); return o; }), [...(restored ? [{ file: 'len.pdf', local: 9000, stored: 9000 }] : []), { file: 'grown.pdf', local: 70000, stored: 9000 }]);
        assert.deepEqual(stored, ['first.pdf', 'len.pdf', 'cut.pdf', 'case.pdf', 'oth.pdf', 'grown.pdf']);
        assert.deepEqual(lines.map(l => f.list.map(e => e.relativePath).filter(n => l.includes(n)).join()), restored ? ['down.pdf', 'len.pdf', 'gone.pdf', 'cut.pdf', 'case.pdf', 'oth.pdf', 'grown.pdf'] : ['down.pdf', 'len.pdf', 'gone.pdf', 'case.pdf', 'oth.pdf', 'grown.pdf']);
        assert(!restored || !box.calls.some(c => c[0] === 'fetch')); same(box.data('cut.pdf'), WHOLE); same(f.read('oth.pdf'), OTHER);
    }
});
test('B restored counts for its own file only, in any order', async () => {
    for (const order of [[1, 0, 1, 0], [0, 1, 0, 1]]) { const f = folder({ 'a.pdf': CUT, 'b.pdf': CUT, 'c.pdf': CUT, 'd.pdf': CUT }), x = Buffer.alloc(9000, 9), box = makeBox({ 'a.pdf': x, 'b.pdf': x, 'c.pdf': WHOLE, 'd.pdf': WHOLE }); f.list.forEach((e, i) => { if (order[i]) e.restored = true; });
        const r = await sendAll(box.remote, f.list), won = order[0] ? 'a.pdf' : 'b.pdf', lost = order[0] ? 'b.pdf' : 'a.pdf', stays = order[2] ? 'c.pdf' : 'd.pdf', whole = order[2] ? 'd.pdf' : 'c.pdf';
        assert.deepEqual([r.count, r.errors, r.replaced.map(e => e.file), r.kept.map(e => e.file), r.fetched], [1, 0, [won], [lost, stays], [whole]]); same(box.data(won), CUT); same(box.data(lost), x); same(f.read(stays), CUT); same(f.read(whole), WHOLE); }
});
test('B the given disk is used for everything', async () => {
    const f = folder({ 'a.pdf': CUT, 'b.pdf': WHOLE }), to = (x) => typeof x === 'string' && x.startsWith('/not/there/') ? f.at(x.slice(11)) : x, disk = new Proxy(fs, { get: (t, k) => typeof t[k] === 'function' && /Sync$/.test(k) ? (...a) => t[k](...a.map(to)) : t[k] });
    const box = makeBox({ 'a.pdf': WHOLE, 'b.pdf': CUT }), r = await sendAll(box.remote, ['a.pdf', 'b.pdf'].map(n => ({ fullPath: '/not/there/' + n, relativePath: n })), { disk }); assert.deepEqual([r.count, r.errors, r.fetched], [1, 0, ['a.pdf']]); same(f.read('a.pdf'), WHOLE); same(box.data('b.pdf'), WHOLE);
});
test('B no options, no files', async () => assert.deepEqual(await sendAll(makeBox().remote, []), { count: 0, errors: 0, kept: [], fetched: [], replaced: [] }));

// C: after every step on the disk the local file is the whole old or the whole stored one.
const fetched = async ({ local = CUT, name = 'x/a b.pdf', mode, fail, before } = {}) => {
    const f = folder({ [name]: null }), file = f.at(name), box = makeBox({ [name]: WHOLE }); fs.writeFileSync(file, local); if (mode) fs.chmodSync(file, mode);
    fs.writeFileSync(file + '.0123456789ab.tmp', 'mine'); const wrong = [];
    const w = watched({ fail, step: (k) => { const d = fs.existsSync(file) ? fs.readFileSync(file) : null; if (!d || !(d.equals(local) || d.equals(WHOLE))) wrong.push(`${k}: ${d?.length}`); } }); before?.({ box, file, f });
    const r = await sendAll(box.remote, f.list, { disk: w.disk }); same(box.data(name), WHOLE, 'stored'); assert.deepEqual(wrong, []);
    assert.equal(fs.readFileSync(file + '.0123456789ab.tmp', 'utf8'), 'mine'); fs.rmSync(file + '.0123456789ab.tmp'); return { f, r, w, file, box };
};
test('C fetched: whole, rights, flush before the rename, beside', async () => {
    for (const mode of [0o600, 0o664, 0o644]) { const { f, r, w, file } = await fetched({ mode }); assert.deepEqual(r.fetched, ['x/a b.pdf']); same(f.read('x/a b.pdf'), WHOLE); assert.equal((fs.statSync(file).mode & 0o777).toString(8), mode.toString(8)); assert.deepEqual(f.names(), ['x/a b.pdf']);
        const calls = w.log.map(c => c[0]), ren = w.log.find(c => c[0] === 'renameSync'); assert(ren, 'no rename'); assert.match(ren[1].slice(file.length), /^\.[0-9a-f]{12}\.tmp$/); assert.equal(ren[2], file); assert(calls.indexOf('fsyncSync') >= 0 && calls.indexOf('fsyncSync') < calls.indexOf('renameSync'), 'flushed too late or never'); assert(calls.lastIndexOf('writeSync') < calls.indexOf('fsyncSync') && calls.lastIndexOf('writeFileSync') < calls.indexOf('fsyncSync'), 'written after the flush'); assert(w.log.some(c => c[0] === 'openSync' && /x/.test(String(c[2])) || c[0] === 'writeFileSync' && /x/.test(String(c[2]?.flag ?? ''))), 'not made with wx'); }
});
test('C an empty local file; names differ each time', async () => { const seen = new Set(); for (let i = 0; i < 20; i++) { const { r, w } = await fetched({ local: Buffer.alloc(0) }); assert.equal(r.fetched.length, 1); seen.add(w.log.find(c => c[0] === 'renameSync')[1].slice(-16)); } assert.equal(seen.size, 20); });
test('C not the first part: one byte differs at the start, the end, in the middle', async () => { for (const i of [0, 4500, 8999]) { const local = Buffer.from(CUT); local[i] ^= 1; const { f, r } = await fetched({ local }); assert.deepEqual(r, { count: 0, errors: 0, kept: [{ file: 'x/a b.pdf', local: 9000, stored: 70000, why: 'longer' }], fetched: [], replaced: [] }); same(f.read('x/a b.pdf'), local); assert.deepEqual(f.names(), ['x/a b.pdf']); } });
for (const [n, hook] of Object.entries({ throws: () => { throw new Error('broken'); }, 'null': () => null, shorter: () => WHOLE.subarray(0, 69999), longer: () => Buffer.concat([WHOLE, OTHER]), 'only the local part': () => CUT, 'not a buffer': () => WHOLE.toString('latin1') }))
    test(`C fetch: ${n}`, async () => { const { f, r, box } = await fetched({ before: ({ box }) => box.on('fetch', hook) }); assert.deepEqual([r.count, r.errors, r.kept.length, r.fetched.length], [0, 0, 1, 0]); same(f.read('x/a b.pdf'), CUT); assert.deepEqual(f.names(), ['x/a b.pdf']); assert.equal(box.calls.filter(c => c[0] === 'fetch').length, 1); });
test('C the local file is changed while it is fetched: the new content stays', async () => { for (const now of [OTHER, Buffer.alloc(9000, 3), Buffer.concat([CUT, OTHER])]) { const f = folder({ 'a.pdf': CUT }), box = makeBox({ 'a.pdf': WHOLE }); box.on('fetch', () => { fs.writeFileSync(f.at('a.pdf'), now); }); const r = await sendAll(box.remote, f.list); assert.equal(r.kept.length, 1); same(f.read('a.pdf'), now); assert.deepEqual(f.names(), ['a.pdf']); } });
test('C another program changes the local file while the whole one is written: the new content stays', async () => { const f = folder({ 'a.pdf': CUT }), box = makeBox({ 'a.pdf': WHOLE }); let once = true; const w = watched({ step: (k) => { if (k === 'fsyncSync' && once) { once = false; fs.writeFileSync(f.at('a.pdf'), OTHER); } } }); const r = await sendAll(box.remote, f.list, { disk: w.disk }); assert.equal(once, false, 'not flushed'); assert.equal(r.kept.length, 1); same(f.read('a.pdf'), OTHER); assert.deepEqual(f.names(), ['a.pdf']); });
test('C the local file is gone after the fetch: it is not made again', async () => { const f = folder({ 'a.pdf': CUT }), box = makeBox({ 'a.pdf': WHOLE }); box.on('fetch', () => { fs.rmSync(f.at('a.pdf')); }); const r = await sendAll(box.remote, f.list); assert.deepEqual([r.errors, r.kept.length], [0, 1]); assert.deepEqual(f.names(), []); });
test('C the disk fails at each single step: kept, whole, nothing left behind', async () => {
    const open = () => fs.readdirSync('/proc/self/fd').length, steps = (await fetched()).w.log.length, was = open(); let kept = 0;
    for (const code of ['ENOSPC', 'EIO', 'EACCES']) for (let n = 1; n <= steps; n++) { let what, box, late; const { f, r } = await fetched({ before: (x) => { box = x.box; }, fail: (k, a, i) => (i === n && !/^(unlink|rm|close)/.test(k) ? (what = k, late = box.calls.some(c => c[0] === 'fetch'), code) : null) }); if (!what) continue; same(f.read('x/a b.pdf'), r.fetched.length ? WHOLE : CUT, what); assert.deepEqual(f.names(), ['x/a b.pdf'], `${what} ${code}: left behind`); if (late && !/^(exists|access)/.test(what)) { assert.deepEqual([r.errors, r.kept.length, r.fetched.length], [0, 1, 0], `step ${n}, ${what}`); kept++; } }
    assert(kept >= 9); assert(open() <= was + 2, `${open() - was} files left open`);
});
test('C the name of the new file is taken: that file stays as it is', async () => {
    let taken; const { f, r } = await fetched({ fail: (k, a) => { if (!taken && typeof a[0] === 'string' && /x\/a b\.pdf\.(?!0123456789ab)[0-9a-f]{12}\.tmp$/.test(a[0]) && /^(open|writeFile)Sync$/.test(k)) { taken = a[0]; fs.writeFileSync(taken, 'not mine'); } } });
    assert(taken, 'no new file'); assert.equal(fs.readFileSync(taken, 'utf8'), 'not mine'); assert.deepEqual(f.names(), r.fetched.length ? ['x/a b.pdf', taken.slice(f.dir.length + 1)] : [taken.slice(f.dir.length + 1), 'x/a b.pdf'].sort()); same(f.read('x/a b.pdf'), r.fetched.length ? WHOLE : CUT);
});
test('C the next file goes on after a failure', async () => { const f = folder({ 'a.pdf': CUT, 'b.pdf': CUT }), box = makeBox({ 'a.pdf': WHOLE, 'b.pdf': WHOLE }); box.on('fetch', ({ name }) => { if (name === 'a.pdf') throw new Error('x'); }); const r = await sendAll(box.remote, f.list); assert.deepEqual([r.kept.map(k => k.file), r.fetched], [['a.pdf'], ['b.pdf']]); });
test('C two at the same moment', async () => { const names = Array.from({ length: 12 }, (_, i) => `f${i}.pdf`), f = folder(Object.fromEntries(names.map(n => [n, CUT]))), box = makeBox(Object.fromEntries(names.map(n => [n, WHOLE]))); const r = await Promise.all([1, 2, 3].map(() => sendAll(box.remote, f.list))); for (const n of names) { same(f.read(n), WHOLE); same(box.data(n), WHOLE); } assert.deepEqual(f.names(), [...names].sort()); assert.deepEqual(r.map(x => x.errors), [0, 0, 0]); });

// Random shelves against the rule written a second time.
const mulberry32 = (a) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
test('random shelves', async () => {
    for (let seed = 1; seed <= 300; seed++) {
        const rnd = mulberry32(seed), pick = (a) => a[Math.floor(rnd() * a.length)], text = () => Buffer.from(pick(['aaaaaaaa', 'aaaabbbb', 'baaaaaaa']).slice(0, Math.floor(rnd() * 9)));
        const local = {}, shelf = {}, want = { count: 0, errors: 0, kept: [], fetched: [], replaced: [] }, disk = {}, after = {}, restored = {}, olds = [], faults = {};
        for (let i = 0; i < 6; i++) { const n = `d${i % 2}/f${i}.pdf`; if (rnd() < 0.9) local[n] = text(); if (rnd() < 0.8) shelf[rnd() < 0.1 ? n.replace(pick(['f', 'd']), (c) => c.toUpperCase()) : n] = text(); if (rnd() < 0.15) faults[n] = pick(['add', 'look', 'fetch', 'replace', 'setAside']); restored[n] = rnd() < 0.4; }
        for (const [n, d] of Object.entries(shelf)) after[n.toLowerCase()] = d;
        for (const [n, d] of Object.entries(local)) {
            disk[n] = d; const key = n, name = Object.keys(shelf).find(x => x.toLowerCase() === n), there = name && shelf[name], bad = faults[n], keep = (why) => want.kept.push({ file: n, local: d.length, stored: there.length, why });
            if (bad === 'add') { want.errors++; continue; }
            if (!there) { after[key] = d; want.count++; continue; }
            if (there.equals(d)) { want.count++; continue; }
            if (bad === 'look') { want.errors++; continue; }
            if (name !== n) { keep('name'); continue; }
            if (there.length > d.length) { if (!restored[n] && bad !== 'fetch' && there.toString().startsWith(d.toString())) { disk[n] = there; want.fetched.push(n); } else keep('longer'); continue; }
            if (there.length === d.length && !restored[n]) { keep('same-length'); continue; }
            if (bad === 'setAside') { want.errors++; continue; }
            olds.push([n, there]); if (bad === 'replace') { want.errors++; continue; }
            after[key] = d; want.count++; want.replaced.push({ file: n, local: d.length, stored: there.length });
        }
        const f = folder(local), box = makeBox(shelf), raw = { ...box.remote }; for (const k of Object.keys(raw)) box.remote[k] = (n, ...a) => faults[n] === k ? Promise.reject(new Error(k)) : raw[k](n, ...a);
        for (const e of f.list) e.restored = restored[e.relativePath];
        const r = await sendAll(box.remote, f.list), at = r.replaced.map(e => e.aside); for (const e of r.replaced) delete e.aside; assert.deepEqual(r, want, 'seed ' + seed);
        want.replaced.forEach((e, i) => same(box.data(at[i]), olds.find(o => o[0] === e.file)[1], `seed ${seed} former ${e.file}`));
        for (const [n, d] of Object.entries(after)) same(box.data(n), d, `seed ${seed} stored ${n}`); assert.equal(box.files.size, Object.keys(after).length + olds.length);
        for (const [n, d] of Object.entries(disk)) same(f.read(n), d, `seed ${seed} local ${n}`); assert.deepEqual(f.names(), Object.keys(disk).sort());
    }
});
test('B4 the line of a replaced file has its own name too, not only the name of the copy', async () => { const box = makeBox({ 'x/a.pdf': CUT }), f = folder({ 'x/a.pdf': WHOLE }), lines = []; box.on('setAside', () => 'former-1'); await sendAll(box.remote, f.list, { log: (l) => lines.push(l) }); assert.equal(lines.length, 1); assert(lines[0].includes('x/a.pdf') && lines[0].includes('former-1'), lines[0]); });
