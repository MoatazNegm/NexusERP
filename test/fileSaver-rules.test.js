import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createFileSaver, isFull, saveFile, copyFile } from '../shared/fileSaver.js';
import { makeDisk, fault, noNewFile } from './fileSaver-disk.js';

const OLD = 'old é ' + 'o'.repeat(3000), NEW = 'new ü ' + 'n'.repeat(5000), LEN = (t) => Buffer.byteLength(t);
const TEMP = /^cards\.json\.[0-9a-f]{12}\.tmp$/;
const text = (f) => fs.readFileSync(f, 'utf8');
const make = (opts = {}, more = {}) => { const { old = OLD, ...d } = opts, disk = makeDisk(d), file = disk.at('cards.json'); if (old !== null) fs.writeFileSync(file, old); disk.calls.length = 0; return { disk, file, saver: createFileSaver({ fs: disk.fs, windows: false, wait: () => { throw new Error('no wait here'); }, ...more }) }; };
const beside = (code) => noNewFile(code, 'cards.json');
const noRename = (code) => (c) => (c === 'renameSync' ? code : null);
const named = (disk, re) => disk.calls.filter(([n]) => re.test(n));
// every moment: the place holds all of the old or all of the new content
const alwaysWhole = (run, opts = {}) => { let bad = 0, steps = 0; const m = make({ ...opts, after: () => { steps++; const now = fs.existsSync(m.file) ? text(m.file) : null; if (now !== OLD && now !== NEW) bad++; } }); run(m); assert.equal(bad, 0, 'the file was not whole at some moment'); assert.ok(steps > 1); return m; };

test('A2 whole at every step, also on a full disk and for the copy', () => {
    alwaysWhole(({ saver, file }) => saver.saveFile(file, NEW));
    for (const room of [0, 1, 10, 2000, 5000, LEN(NEW) - 1]) alwaysWhole(({ disk, saver, file }) => { disk.fill(room); assert.throws(() => saver.saveFile(file, NEW), { code: 'ENOSPC' }); assert.deepEqual(disk.names(), ['cards.json']); });
    alwaysWhole(({ disk, saver, file }) => { disk.fill(LEN(NEW)); saver.saveFile(file, NEW); assert.equal(text(file), NEW); });
    alwaysWhole(({ disk, saver, file }) => { fs.writeFileSync(disk.at('from'), NEW); saver.copyFile(disk.at('from'), file); assert.equal(text(file), NEW); });
    alwaysWhole(({ disk, saver, file }) => { fs.writeFileSync(disk.at('from'), NEW); disk.fill(50); assert.throws(() => saver.copyFile(disk.at('from'), file), { code: 'ENOSPC' }); assert.equal(text(file), OLD); assert.deepEqual(disk.names(), ['cards.json', 'from']); });
});
test('A2 the name of the new file, one rename in the same folder, another name every time', () => {
    const { disk, file, saver } = make(); saver.saveFile(file, NEW); saver.saveFile(file, OLD); saver.copyFile(file, disk.at('cards.json'.replace('cards', 'cards')));
    const r = named(disk, /^renameSync$/); assert.equal(r.length, 3);
    for (const [, from, to] of r) { assert.equal(to, file); assert.equal(path.dirname(from), disk.dir); assert.match(path.basename(from), TEMP); }
    assert.equal(new Set(r.map((x) => x[1])).size, 3);
    assert.ok(!named(disk, /^(unlink|rm)Sync$/).some(([, f]) => f === file), 'the file itself was removed');
});
test('A1 links: in a chain, to another folder, and to a file that is not there yet', () => {
    const { disk, saver } = make(); fs.mkdirSync(disk.at('far')); fs.writeFileSync(disk.at('far/real'), OLD);
    fs.symlinkSync('far/real', disk.at('l1')); fs.symlinkSync(disk.at('l1'), disk.at('l2')); fs.symlinkSync('../none', disk.at('far/l3'));
    saver.saveFile(disk.at('l2'), NEW); assert.equal(text(disk.at('far/real')), NEW);
    for (const l of ['l1', 'l2']) assert.ok(fs.lstatSync(disk.at(l)).isSymbolicLink());
    assert.equal(path.dirname(named(disk, /^renameSync$/)[0][1]), disk.at('far'));
    saver.saveFile(disk.at('far/l3'), NEW); assert.ok(fs.lstatSync(disk.at('far/l3')).isSymbolicLink()); assert.equal(text(disk.at('none')), NEW);
    saver.copyFile(disk.at('none'), disk.at('l2')); assert.ok(fs.lstatSync(disk.at('l2')).isSymbolicLink()); assert.equal(text(disk.at('far/real')), NEW);
});
const linked = (more) => { const m = make({}, more), { disk } = m; for (const d of ['vol', 'vol/data', 'vol/real', 'real']) fs.mkdirSync(disk.at(d)); fs.writeFileSync(disk.at('vol/real/db'), OLD); fs.symlinkSync('vol/data', disk.at('d')); fs.symlinkSync('../real/db', disk.at('vol/data/db')); return m; };
test('A1 a relative link counts from the folder it really lies in, also beside a folder of the same name', () => {
    for (const windows of [false, true]) for (const how of ['saveFile', 'copyFile']) for (const room of [Infinity, 10]) {
        const { disk, saver } = linked({ windows }); fs.writeFileSync(disk.at('from'), NEW); if (room === 10) disk.fill(room);
        const run = () => (how === 'saveFile' ? saver.saveFile(disk.at('d/db'), NEW) : saver.copyFile(disk.at('from'), disk.at('d/db')));
        if (room === 10) assert.throws(run, { code: 'ENOSPC' }); else run();
        assert.equal(text(disk.at('vol/real/db')), room === 10 ? OLD : NEW); assert.ok(fs.lstatSync(disk.at('vol/data/db')).isSymbolicLink());
        assert.deepEqual([fs.readdirSync(disk.at('real')), fs.readdirSync(disk.at('vol/real')), fs.readdirSync(disk.at('vol/data'))], [[], ['db'], ['db']]);
    }
});
test('A1 `..` behind a linked folder goes up from the real one: in the name itself, in a link, through two linked folders, and for the leftovers', () => {
    for (const name of ['d/../real/db', 'l', 'e/db', 'e/../real/db']) {
        const { disk, saver } = linked(), at = `${disk.dir}/${name}`; fs.symlinkSync('d/../real/db', disk.at('l')); fs.symlinkSync('d', disk.at('e'));
        for (const f of ['vol/real/db.tmp', 'vol/real/db.0123456789ab.tmp', 'real/db.tmp']) { fs.writeFileSync(disk.at(f), 'h'); fs.utimesSync(disk.at(f), 1, 1); }
        saver.saveFile(at, NEW); assert.equal(text(disk.at('vol/real/db')), NEW, name); assert.deepEqual([fs.readdirSync(disk.at('real')), fs.readdirSync(disk.at('vol/real'))], [['db.tmp'], ['db']], name);
        saver.copyFile(disk.at('cards.json'), at); assert.equal(text(disk.at('vol/real/db')), OLD, name);
    }
});
test('A1 a link, full disk: nothing changes', () => {
    const { disk, file, saver } = make(); fs.symlinkSync('cards.json', disk.at('l')); disk.fill(10);
    assert.throws(() => saver.saveFile(disk.at('l'), NEW), { code: 'ENOSPC' }); assert.equal(text(file), OLD); assert.deepEqual(disk.names(), ['cards.json', 'l']);
});
test('A2 the disk takes only a part at a time, without an error', () => {
    for (const way of ['saveFile', 'copyFile']) for (const fail of [() => null, noRename('EBUSY')]) for (const t of [NEW, 'short ü', Buffer.from(Array.from({ length: 4000 }, (_, i) => i % 256))]) {
        const m = make({ fail }); fs.writeFileSync(m.disk.at('from'), t);
        const slow = new Proxy(m.disk.fs, { get: (d, n) => (n === 'writeSync' ? (fd, b, off, len, pos) => { if (typeof b === 'string') { b = Buffer.from(b); [off, pos] = [0, off]; len = b.length; } if (off && typeof off === 'object') ({ offset: off, length: len, position: pos } = off); off ??= 0; return d.writeSync(fd, b, off, Math.min(len ?? b.length - off, 700), pos); } : d[n]) });
        const s = createFileSaver({ fs: slow, windows: false, wait: () => {} }); if (way === 'saveFile') s.saveFile(m.file, t); else s.copyFile(m.disk.at('from'), m.file);
        assert.ok(fs.readFileSync(m.file).equals(Buffer.from(t)), 'not all of it was written'); assert.deepEqual(m.disk.names(), ['cards.json', 'from']);
    }
});
test('bytes are stored as they are, beside and in place', () => {
    const bytes = Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7) % 256));
    for (const fail of [() => null, noRename('EBUSY'), beside('EROFS')]) for (const b of [bytes, Buffer.alloc(0), bytes.subarray(100, 300)]) { const m = make({ fail }); m.saver.saveFile(m.file, b); assert.ok(fs.readFileSync(m.file).equals(b)); assert.deepEqual(m.disk.names(), ['cards.json']); }
    const m = make(); m.disk.fill(100); assert.throws(() => m.saver.saveFile(m.file, bytes), { code: 'ENOSPC' }); assert.equal(text(m.file), OLD); assert.deepEqual(m.disk.names(), ['cards.json']);
});
test('A3 rights: kept, of a new file the usual ones, and never open while it is written', () => {
    for (const mode of [0o600, 0o644, 0o664, 0o440]) {
        const seen = []; const m = make({ after: () => { for (const n of m.disk.names()) if (TEMP.test(n)) seen.push(fs.statSync(m.disk.at(n))); } });
        fs.chmodSync(m.file, mode); m.saver.saveFile(m.file, NEW);
        assert.equal(fs.statSync(m.file).mode & 0o777, mode);
        assert.ok(seen.length); if (mode === 0o600) assert.ok(seen.every((s) => (s.mode & 0o077) === 0), 'others could read it');
        if (mode === 0o664) assert.equal(seen[0].mode & 0o777, 0o600);
    }
    const was = process.umask(0o027); try { const { disk, saver } = make(); saver.saveFile(disk.at('fresh'), NEW); assert.equal(fs.statSync(disk.at('fresh')).mode & 0o777, 0o640); } finally { process.umask(was); }
});
test('A3 the copy has the rights of its source, both ways', () => {
    for (const [from, to] of [[0o600, 0o644], [0o644, 0o600]]) { const { disk, file, saver } = make(); fs.writeFileSync(disk.at('c'), 'x'); fs.chmodSync(file, from); fs.chmodSync(disk.at('c'), to); saver.copyFile(file, disk.at('c')); assert.equal(fs.statSync(disk.at('c')).mode & 0o777, from); assert.equal(text(disk.at('c')), OLD); assert.equal(text(file), OLD); }
});
test('A3 the owner is set before the rename, and a refusal is ignored', () => {
    for (const how of ['saveFile', 'copyFile']) for (const code of [null, 'EPERM']) {
        const m = make({ fail: (c) => (/chown/.test(c) ? code : null) }); fs.writeFileSync(m.disk.at('from'), NEW);
        // the place belongs to somebody else
        const other = new Proxy(m.disk.fs, { get: (t, n) => (n === 'statSync' || n === 'lstatSync' ? (f, ...a) => { const s = t[n](f, ...a); if (s && path.basename(String(f)) === 'cards.json') { s.uid = 1234; s.gid = 4321; } return s; } : t[n]) });
        const saver = createFileSaver({ fs: other, windows: false, wait: () => {} });
        if (code === null) m.disk.fail = (c) => { if (/chown/.test(c)) return 'EPERM'; };
        if (how === 'saveFile') saver.saveFile(m.file, NEW); else saver.copyFile(m.disk.at('from'), m.file);
        assert.equal(text(m.file), NEW);
        const own = m.disk.calls.findIndex(([n]) => /chown/.test(n)), ren = m.disk.calls.findIndex(([n]) => n === 'renameSync');
        assert.ok(own >= 0 && own < ren, 'no owner before the rename'); assert.deepEqual(m.disk.calls[own].slice(2), [1234, 4321]);
    }
});
test('A4 flushed before the rename; a full disk may show only there', () => {
    const { disk, file, saver } = make(); saver.saveFile(file, NEW); const n = disk.calls.map((c) => c[0]); assert.ok(n.indexOf('fsyncSync') >= 0 && n.indexOf('fsyncSync') < n.indexOf('renameSync'));
    for (const code of ['ENOSPC', 'EDQUOT', 'EIO']) { const m = make({ fail: (c) => (/^f(data)?syncSync$/.test(c) ? code : null) }); assert.throws(() => m.saver.saveFile(m.file, NEW), { code }); assert.equal(text(m.file), OLD); assert.deepEqual(m.disk.names(), ['cards.json']); }
    { const { disk, file, saver } = make(); saver.copyFile(file, disk.at('c')); const n = disk.calls.map((c) => c[0]), s = n.findIndex((c) => /^f(data)?syncSync$/.test(c)); assert.ok(s >= 0 && s < n.indexOf('renameSync'), 'the copy is not flushed before the rename'); }
    for (const code of ['ENOSPC', 'EDQUOT', 'EIO']) { const m = make({ fail: (c) => (/^f(data)?syncSync$/.test(c) ? code : null) }); fs.writeFileSync(m.disk.at('c'), 'older'); assert.throws(() => m.saver.copyFile(m.file, m.disk.at('c')), { code }); assert.equal(text(m.disk.at('c')), 'older'); assert.deepEqual(m.disk.names(), ['c', 'cards.json']); }
    { const m = make({ fail: (c, a) => (c === 'openSync' && /\.tmp$/.test(a[0]) && /^r\+?$|^undefined$/.test(String(a[1])) ? 'EACCES' : null) }); m.saver.copyFile(m.file, m.disk.at('c')); assert.equal(text(m.disk.at('c')), OLD); assert.equal(named(m.disk, /^renameSync$/).length, 1); }
    { const m = make({ fail: (c) => (/^f(data)?syncSync$/.test(c) ? 'EINVAL' : null) }); m.saver.copyFile(m.file, m.disk.at('c')); assert.equal(text(m.disk.at('c')), OLD); assert.equal(named(m.disk, /^renameSync$/).length, 1); }
    for (const code of ['EINVAL', 'ENOSYS', 'ENOTSUP', 'EROFS', 'EACCES']) { const m = make({ fail: (c) => (/^f(data)?syncSync$/.test(c) ? code : null) }); m.saver.saveFile(m.file, NEW); assert.equal(text(m.file), NEW); assert.deepEqual(m.disk.names(), ['cards.json']); assert.equal(named(m.disk, /^renameSync$/).length, 1); }
});
test('A5 each call that can fail: the error comes out, the file is as before, nothing is left', () => {
    for (const code of ['ENOSPC', 'EDQUOT', 'EIO', 'EMFILE', 'ENAMETOOLONG']) for (const re of [/^(open|writeFile)Sync$/, /^(write|writeFile|appendFile)Sync$/, /^renameSync$/, /^(copyFile|open|writeFile|write)Sync$/]) for (const how of ['saveFile', 'copyFile']) {
        let hit = 0; const m = make(); fs.writeFileSync(m.disk.at('from'), NEW);
        m.disk.fail = (c, a) => { if (re.test(c) && !(c === 'openSync' && /^r$|^undefined$/.test(String(a[1])))) { hit++; return code; } };
        const run = () => (how === 'saveFile' ? m.saver.saveFile(m.file, NEW) : m.saver.copyFile(m.disk.at('from'), m.file));
        let err; try { run(); } catch (e) { err = e; }
        if (!hit || (how === 'copyFile' && !err && /open/.test(re.source))) { /* an opening only for the flush may fail */ assert.equal(text(m.file), NEW); continue; }
        assert.equal(err?.code, code, `${how} ${re}`); assert.equal(text(m.file), OLD); assert.deepEqual(m.disk.names(), ['cards.json', 'from']);
    }
    const m = make({ fail: (c, a) => (/^(unlink|rm)Sync$/.test(c) ? 'EIO' : null) }); m.disk.fill(5); assert.throws(() => m.saver.saveFile(m.file, NEW), { code: 'ENOSPC' }); // the first error, not the one of the cleaning
});
test('A5 a folder that is not there, and a place that is a folder', () => {
    const { disk, saver } = make(); assert.throws(() => saver.saveFile(disk.at('no/file'), NEW), { code: 'ENOENT' });
    fs.mkdirSync(disk.at('dir')); fs.writeFileSync(disk.at('dir/x'), 'x'); assert.throws(() => saver.saveFile(disk.at('dir'), NEW)); assert.deepEqual(disk.names(), ['cards.json', 'dir']); assert.equal(text(disk.at('dir/x')), 'x');
    assert.throws(() => saver.copyFile(disk.at('none'), disk.at('cards.json')), { code: 'ENOENT' }); assert.equal(text(disk.at('cards.json')), OLD);
});
test('A6 only what is surely a leftover of this file goes', () => {
    const { disk, file, saver } = make(), T = Date.now(), age = (n, ms, body = 'half') => { fs.writeFileSync(disk.at(n), body); const d = new Date(T - ms); fs.utimesSync(disk.at(n), d, d); };
    const go = ['cards.json.tmp', 'cards.json.0123456789ab.tmp', 'cards.json.ffffffffffff.tmp'], stay = ['cards.json.0123456789AB.tmp', 'cards.json.0123456789a.tmp', 'cards.json.0123456789abc.tmp', 'cards.json.copy', 'cards.json.copy.tmp', 'cards.json.copy.0123456789ab.tmp', 'xcards.json.tmp', 'cards.json.tmp.x', 'cards_json.tmp', 'cards.json.old.tmp', 'cards.jsontmp', 'cards.json2.tmp', 'other.json.0123456789ab.tmp', 'tmp'];
    go.forEach((n) => age(n, 61500)); stay.forEach((n) => age(n, 9e6)); age('cards.json.abcabcabcabc.tmp', 50000); age('cards.json.abcabcabcabd.tmp', -50000); age('cards.json.abcabcabcabe.tmp', -70000);
    fs.mkdirSync(disk.at('cards.json.dddddddddddd.tmp')); fs.utimesSync(disk.at('cards.json.dddddddddddd.tmp'), 1, 1); age('target', 9e6); fs.symlinkSync('target', disk.at('cards.json.eeeeeeeeeeee.tmp')); fs.lutimesSync(disk.at('cards.json.eeeeeeeeeeee.tmp'), 1, 1);
    saver.saveFile(file, NEW);
    assert.deepEqual(disk.names(), ['cards.json', ...stay, 'cards.json.abcabcabcabc.tmp', 'cards.json.abcabcabcabd.tmp', 'cards.json.dddddddddddd.tmp', 'cards.json.eeeeeeeeeeee.tmp', 'target'].sort());
});
test('A6 they go first, so their room can be used, and beside the file behind a link', () => {
    const { disk, file, saver } = make(); fs.writeFileSync(disk.at('cards.json.0123456789ab.tmp'), 'h'.repeat(6000)); fs.utimesSync(disk.at('cards.json.0123456789ab.tmp'), 1, 1); disk.fill(0);
    fs.symlinkSync('cards.json', disk.at('l')); saver.saveFile(disk.at('l'), NEW); assert.equal(text(file), NEW); assert.deepEqual(disk.names(), ['cards.json', 'l']);
});
test('A6 an error while cleaning is ignored; the copy cleans its own', () => {
    for (const re of [/^readdirSync$/, /^(unlink|rm)Sync$/]) { const m = make(); fs.writeFileSync(m.disk.at('cards.json.tmp'), 'h'); fs.utimesSync(m.disk.at('cards.json.tmp'), 1, 1); m.disk.fail = (c) => (re.test(c) ? 'EACCES' : null); m.saver.saveFile(m.file, NEW); assert.equal(text(m.file), NEW); }
    const { disk, file, saver } = make(); for (const n of ['c.tmp', 'c.0123456789ab.tmp']) { fs.writeFileSync(disk.at(n), 'h'); fs.utimesSync(disk.at(n), 1, 1); } saver.copyFile(file, disk.at('c')); assert.deepEqual(disk.names(), ['c', 'cards.json']);
});
test('A7 Windows: ten tries, short waits, then in place; elsewhere one try', () => {
    for (const code of ['EACCES', 'EPERM', 'EBUSY']) {
        const waits = [], m = make({ fail: (c) => (c === 'renameSync' ? code : null) }, { windows: true, wait: (ms) => waits.push(ms) });
        m.saver.saveFile(m.file, NEW); assert.equal(text(m.file), NEW); assert.equal(named(m.disk, /^renameSync$/).length, 10); assert.equal(waits.length, 9); assert.ok(waits.every((w) => w > 0) && waits.reduce((a, b) => a + b) <= 1000); assert.deepEqual(m.disk.names(), ['cards.json']);
        const l = make({ fail: (c) => (c === 'renameSync' ? code : null) }); l.saver.saveFile(l.file, NEW); assert.equal(named(l.disk, /^renameSync$/).length, 1); assert.equal(text(l.file), NEW);
    }
    let n = 0; const m = make({ fail: (c) => (c === 'renameSync' && ++n < 10 ? 'EBUSY' : null) }, { windows: true, wait: () => {} }); m.saver.copyFile(m.file, m.disk.at('c')); assert.equal(n, 10); assert.equal(text(m.disk.at('c')), OLD); assert.equal(named(m.disk, /^ftruncateSync$/).length, 0);
    const w = make({ fail: (c) => (c === 'renameSync' ? 'ENOSPC' : null) }, { windows: true, wait: () => { throw new Error('waited'); } }); assert.throws(() => w.saver.saveFile(w.file, NEW), { code: 'ENOSPC' }); assert.equal(text(w.file), OLD);
});
// Files that cannot be replaced
test('A8 written in place: longer, shorter, as long, empty; by every one of the codes', () => {
    for (const code of ['EACCES', 'EPERM', 'EROFS', 'EBUSY', 'EXDEV']) for (const fail of [noRename(code), beside(code)]) for (const t of [NEW, 'short', '', OLD.replace('old', 'neu')]) {
        const m = make({ fail }); fs.chmodSync(m.file, 0o640); const ino = fs.statSync(m.file).ino; m.saver.saveFile(m.file, t); assert.equal(text(m.file), t); assert.deepEqual(m.disk.names(), ['cards.json']); assert.equal(fs.statSync(m.file).ino, ino); assert.equal(fs.statSync(m.file).mode & 0o777, 0o640);
        fs.writeFileSync(m.disk.at('from'), t); const k = make({ fail }); fs.writeFileSync(k.disk.at('from'), t); k.saver.copyFile(k.disk.at('from'), k.file); assert.equal(text(k.file), t); assert.equal(text(k.disk.at('from')), t);
    }
});
test('A8 never emptied: the old content, old and spaces, or the text being written from the start', () => {
    const sizes = [], m = make({ fail: noRename('EBUSY'), after: () => { const now = text(m.file); sizes.push(now.length); const b = Buffer.from(now), n = Buffer.from(NEW), padded = Buffer.from(OLD.padEnd(OLD.length + LEN(NEW) - LEN(OLD))); let i = 0; while (i < b.length && b[i] === n[i]) i++; assert.ok(now === OLD || b.equals(Buffer.concat([n.subarray(0, i), padded.subarray(i)])), 'cut or odd: ' + now.length); } }); m.saver.saveFile(m.file, NEW); assert.ok(Math.min(...sizes) >= OLD.length); assert.equal(text(m.file), NEW);
});
test('A8 no room to grow: refused, as before', () => {
    for (const mounted of [true, false]) for (const extra of [0, 1, 500, LEN(NEW) - LEN(OLD) - 1]) {
        const m = make();
        if (mounted) m.disk.fail = (c, a) => { if (c !== 'renameSync') return null; m.disk.limit = LEN(OLD) + extra; return 'EBUSY'; }; // the new file fits on its disk, the place lies on another one that is full
        else { m.disk.fail = beside('EROFS'); m.disk.fill(extra); }
        assert.throws(() => m.saver.saveFile(m.file, NEW), { code: 'ENOSPC' }); assert.equal(text(m.file), OLD); assert.deepEqual(m.disk.names(), ['cards.json']);
    }
    const m = make({ fail: beside('EROFS') }); m.disk.fill(LEN(NEW) - LEN(OLD)); m.saver.saveFile(m.file, NEW); assert.equal(text(m.file), NEW);
    const z = make({ fail: beside('EROFS') }); z.disk.fill(0); z.saver.saveFile(z.file, 'shorter'); assert.equal(text(z.file), 'shorter');
});
test('A8 the flush of the room says full: cut back; a failed write puts the old bytes back', () => {
    for (const nth of [1, 2]) { let n = 0; const m = make({ fail: (c, a) => (beside('EACCES')(c, a) || (/^f(data)?syncSync$/.test(c) && ++n === nth ? 'ENOSPC' : null)) }); assert.throws(() => m.saver.saveFile(m.file, NEW), { code: 'ENOSPC' }); assert.equal(text(m.file), OLD); }
    for (const t of [NEW, 'short']) { let once = true; const m = make({ fail: (c, a) => { const b = beside('EACCES')(c, a); if (b) return b; if (c === 'ftruncateSync' && once) { once = false; return 'EIO'; } } }); let err; try { m.saver.saveFile(m.file, t); } catch (e) { err = e; } assert.ok(err ? text(m.file) === OLD && err.code === 'EIO' : text(m.file) === t); }
    { const m = make({ fail: (c, a) => (beside('EACCES')(c, a) || (/^f(data)?syncSync$/.test(c) ? 'EINVAL' : null)) }); m.saver.saveFile(m.file, NEW); assert.equal(text(m.file), NEW); }
});
test('A8 the room is taken first: a refused save never writes over an old byte, also when the text has as many characters as the file has bytes', () => {
    for (const code of ['EBUSY', 'EROFS']) for (const t of [NEW, 'é'.repeat(LEN(OLD)), 'é'.repeat(LEN(OLD) - 100)]) for (const extra of [0, 1, 500, LEN(t) - LEN(OLD) - 1]) for (const how of ['saveFile', 'copyFile']) {
        let bad = 0; const m = make(); fs.writeFileSync(m.disk.at('from'), t); m.disk.fail = beside(code); m.disk.fill(extra);
        m.disk.after = () => { if (!text(m.file).startsWith(OLD)) bad++; };
        assert.throws(() => (how === 'saveFile' ? m.saver.saveFile(m.file, t) : m.saver.copyFile(m.disk.at('from'), m.file)), { code: 'ENOSPC' }); assert.equal(text(m.file), OLD); assert.equal(bad, 0, 'written over before there was room');
    }
});
test('A8 a copy in place: the place keeps its own rights', () => {
    for (const fail of [noRename('EBUSY'), beside('EROFS')]) { const m = make({ fail }); fs.writeFileSync(m.disk.at('from'), NEW); fs.chmodSync(m.disk.at('from'), 0o644); fs.chmodSync(m.file, 0o600); m.saver.copyFile(m.disk.at('from'), m.file); assert.equal(text(m.file), NEW); assert.equal(fs.statSync(m.file).mode & 0o777, 0o600); }
});
test('A4 Windows: the copy is open for writing when it is flushed', () => {
    const { disk, file, saver } = make({}, { windows: true }); saver.copyFile(file, disk.at('c'));
    const at = disk.calls.findIndex(([n]) => /^f(data)?syncSync$/.test(n)), opened = disk.calls.slice(0, at).filter(([n, f]) => n === 'openSync' && /\.tmp$/.test(String(f))); assert.ok(at >= 0 && opened.length); assert.ok(!/^r?$/.test(String(opened.at(-1)[2] ?? 'r')), 'opened to read only');
});
test('A8 not for other errors, and not when the place is not there', () => {
    for (const code of ['ENOSPC', 'EDQUOT', 'EIO', 'EMFILE']) for (const fail of [noRename(code), beside(code)]) { const m = make({ fail }); assert.throws(() => m.saver.saveFile(m.file, NEW), { code }); assert.equal(text(m.file), OLD); assert.ok(!m.disk.calls.some(([c, f, how]) => (c === 'openSync' && f === m.file && how !== 'r') || (/^(write|append)FileSync$/.test(c) && f === m.file) || (c === 'truncateSync')), 'the place itself was opened to write'); }
    const m = make({ old: null, fail: noRename('EACCES') }); assert.throws(() => m.saver.saveFile(m.file, NEW), { code: 'EACCES' }); assert.deepEqual(m.disk.names(), []);
    const d = make({ old: null, fail: noRename('EBUSY') }); fs.mkdirSync(d.file); assert.throws(() => d.saver.saveFile(d.file, NEW), { code: 'EBUSY' }); assert.deepEqual(d.disk.names(), ['cards.json']);
});
test('A8 copyFile: `from` cannot be read: nothing changes', () => {
    const m = make(); fs.writeFileSync(m.disk.at('from'), NEW); m.disk.fail = (c, a) => ((/^(copyFile|readFile)Sync$/.test(c) || (c === 'openSync' && /^r$|^undefined$/.test(String(a[1])))) && path.basename(String(a[0])) === 'from' ? 'EACCES' : null);
    assert.throws(() => m.saver.copyFile(m.disk.at('from'), m.file), { code: 'EACCES' }); assert.equal(text(m.file), OLD); assert.deepEqual(m.disk.names(), ['cards.json', 'from']);
});
test('only saveFile without a read of the file, and the ready-made functions work', () => {
    const { disk, file, saver } = make(); saver.saveFile(file, NEW); assert.ok(!disk.calls.some(([c, f]) => /^(readFile|copyFile)Sync$/.test(c) && f === file), 'the file was read');
    saveFile(file, 'x€'); assert.equal(text(file), 'x€'); copyFile(file, disk.at('c')); assert.equal(text(disk.at('c')), 'x€'); assert.deepEqual(disk.names(), ['c', 'cards.json']);
    assert.deepEqual([fault('ENOSPC'), fault('EDQUOT'), fault('EFBIG'), fault('EIO'), new Error('ENOSPC'), null, undefined, 'ENOSPC', {}].map((e) => isFull(e)), [true, true, false, false, false, false, false, false, false]);
});
test('time: 20 MB, 10 saves', () => { const { disk } = make(), big = 'x'.repeat(2e7), t = performance.now(), plain = createFileSaver(); for (let i = 0; i < 10; i++) plain.saveFile(disk.at('big'), big); assert.ok(performance.now() - t < 15000); });

// mulberry32
const rnd = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
test('random disks: saved and whole, or refused and as before; the rule written a second time', () => {
    const R = rnd(268), pick = (l) => l[Math.floor(R() * l.length)];
    for (let i = 0; i < 400; i++) {
        const a = 'a'.repeat(R() * 4000), b = 'b'.repeat(R() * 4000), room = Math.floor(R() * 5000), code = pick([null, null, null, 'EBUSY', 'EROFS', 'EXDEV', 'ENOSPC', 'EMFILE']), where = pick(['rename', 'new']), windows = R() < 0.3, copy = R() < 0.4, link = R() < 0.3, stale = R() < 0.3 ? Math.floor(R() * 2000) : 0;
        const m = make({ old: a }, { windows, wait: () => {} }); if (copy) fs.writeFileSync(m.disk.at('from'), b); if (link) fs.symlinkSync('cards.json', m.disk.at('l'));
        m.disk.fill(room); if (stale) { fs.writeFileSync(m.disk.at('cards.json.tmp'), 's'.repeat(stale)); fs.utimesSync(m.disk.at('cards.json.tmp'), 1, 1); }
        if (code) m.disk.fail = where === 'rename' ? noRename(code) : beside(code);
        const names = m.disk.names().filter((n) => n !== 'cards.json.tmp'), target = link ? m.disk.at('l') : m.file;
        let err = null; try { if (copy) m.saver.copyFile(m.disk.at('from'), target); else m.saver.saveFile(target, b); } catch (e) { err = e.code; }
        const fitsNew = b.length <= room, inPlace = ['EBUSY', 'EROFS', 'EXDEV'].includes(code), grows = Math.max(0, b.length - a.length) <= room;
        const want = code && where === 'new' ? (inPlace ? (grows ? null : 'ENOSPC') : code) : !fitsNew ? 'ENOSPC' : !code ? null : inPlace ? (grows ? null : 'ENOSPC') : code;
        assert.equal(err, want, JSON.stringify({ i, a: a.length, b: b.length, room, code, where, copy })); assert.ok(text(m.file) === (err ? a : b), `content ${i}`); assert.deepEqual(m.disk.names(), names, `names ${i}`);
    }
});

// Part B
