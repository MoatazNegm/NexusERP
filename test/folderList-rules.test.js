import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { listFolder, usedNames } from '../shared/folderList.js';
import { fromHeader, noticeText, toHeader } from '../shared/archiveNotice.js';
import { make, shown } from './folderList-help.js';

const limit = { timeout: 15000 }, types = ['.pdf', '.png'], root = process.getuid?.() === 0;
const raw = (m, used, more) => listFolder({ folder: m.at('files'), name: 'files', used, types, ...more });
const list = async (m, used, more) => { const { entries, missing } = await raw(m, used, more); return { entries: shown(entries), missing }; };

test('H1 a folder beside it with a longer name is outside', limit, async (t) => {
    const m = make(t, { 'files2/a.pdf': 'a', 'files/x': { to: 'files2' } });
    assert.deepEqual(await list(m, ['files/x/a.pdf']), { entries: { 'files/x/a.pdf': 'a' }, missing: [] });
});
test('H2 the folder itself is reached through a link', limit, async (t) => {
    const m = make(t, { 'real/p/a.pdf': 'a', 'real/same': { raw: 'p' }, 'real/abs': { to: 'real/p/a.pdf' }, 'outside/b.pdf': 'b', 'real/b.pdf': { to: 'outside/b.pdf' }, 'way': { to: 'real' } });
    const { entries, missing } = await listFolder({ folder: m.at('way'), name: 'files', used: ['files/b.pdf', 'files/same/a.pdf'], types });
    assert.deepEqual([shown(entries), missing], [{ 'files/p': 'FOLDER', 'files/p/a.pdf': 'a', 'files/same': 'LINK', 'files/abs': 'LINK', 'files/b.pdf': 'b' }, []]);
});
test('H3 a link to the folder above: what is inside is not taken again and not told', limit, async (t) => {
    const m = make(t, { 'box/files/a.pdf': 'a', 'box/files/up': { to: 'box' } });
    const run = (used) => listFolder({ folder: m.at('box/files'), name: 'files', used, types });
    let got = await run(['files/up/files/a.pdf', 'files/up/files/up/files/a.pdf']);
    assert.deepEqual([shown(got.entries), got.missing], [{ 'files/a.pdf': 'a', 'files/up': 'LINK' }, []]);
    fs.writeFileSync(m.at('box/b.pdf'), 'b');
    got = await run(['files/up/b.pdf']);
    assert.deepEqual([shown(got.entries), got.missing], [{ 'files/a.pdf': 'a', 'files/up/b.pdf': 'b' }, []]);
    got = await run([]);
    assert.deepEqual([shown(got.entries), got.missing], [{ 'files/a.pdf': 'a', 'files/up': 'LINK' }, ['files/up']]);
});
test('H4 links into one another: each file once, below the link that leads furthest up', limit, async (t) => {
    const m = make(t, { 'outside/p/sub/a.pdf': 'a', 'outside/p/b.pdf': 'b', 'files/a1': { to: 'outside/p/sub' }, 'files/a2.pdf': { to: 'outside/p/sub/a.pdf' }, 'files/z': { to: 'outside/p' } });
    assert.deepEqual(await list(m, ['files/a1/a.pdf', 'files/a2.pdf']), { entries: { 'files/a1': 'LINK', 'files/a2.pdf': 'LINK', 'files/z/sub/a.pdf': 'a' }, missing: ['files/z'] });
    assert.deepEqual(await list(m, ['files/z/b.pdf', 'files/z/sub/a.pdf', 'files/a2.pdf']), { entries: { 'files/a1': 'LINK', 'files/a2.pdf': 'LINK', 'files/z/sub/a.pdf': 'a', 'files/z/b.pdf': 'b' }, missing: [] });
    fs.writeFileSync(m.at('outside/p/sub/c.txt'), 'c'); // only the one furthest up tells it
    assert.deepEqual((await list(m, ['files/z/b.pdf', 'files/a1/a.pdf'])).missing, ['files/z']);
});
test('H5 the same target: the smallest name, whatever the order on the disk or in used; a link to a link too', limit, async (t) => {
    for (const order of [['m', 'b', 'k'], ['k', 'm', 'b'], ['b', 'k', 'm']]) {
        const m = make(t, { 'outside/p/a.pdf': 'a', ...Object.fromEntries(order.map((n) => [`files/${n}`, { to: 'outside/p' }])), 'files/c': { raw: 'm' } });
        assert.deepEqual(await list(m, ['files/m/a.pdf', 'files/c/a.pdf']), { entries: { 'files/b/a.pdf': 'a', 'files/k': 'LINK', 'files/m': 'LINK', 'files/c': 'LINK' }, missing: [] });
    }
    const n = make(t, { 'outside/p/a.pdf': 'a', 'files/a/z': { to: 'outside/p' }, 'files/a-b': { to: 'outside/p' } });
    assert.deepEqual((await list(n, ['files/a/z/a.pdf'])).entries, { 'files/a': 'FOLDER', 'files/a/z': 'LINK', 'files/a-b/a.pdf': 'a' });
    const names = ['peach', 'apple pie', 'quince', 'fig', 'aaa', 'melon 2', 'cherry', 'grape', 'banana', 'lime', 'date', 'kiwi'];
    for (const order of [names, [...names].reverse()]) {
        const m = make(t, { 'outside/p/a.pdf': 'a', 'outside/p/o.txt': 'o', ...Object.fromEntries(order.map((n) => [`files/${n}`, { to: 'outside/p' }])) }), got = await list(m, ['files/kiwi/a.pdf']);
        assert.deepEqual([got.entries['files/aaa/a.pdf'], Object.keys(got.entries).length, got.missing], ['a', 12, ['files/aaa']]);
    }
});
test('H6 through a further link outside: under the name from used; once; what is left there is told', limit, async (t) => {
    const m = make(t, { 'outside/q/x.pdf': 'x', 'outside/p/on': { to: 'outside/q' }, 'outside/p/in.pdf': { to: 'files/i.pdf' }, 'files/i.pdf': 'i', 'files/p': { to: 'outside/p' } });
    assert.deepEqual(await list(m, ['files/p/on/x.pdf', 'files/p/in.pdf']), { entries: { 'files/i.pdf': 'i', 'files/p/on/x.pdf': 'x' }, missing: [] });
    fs.writeFileSync(m.at('outside/q/y.txt'), 'y');
    assert.deepEqual(await list(m, ['files/p/on/x.pdf']), { entries: { 'files/i.pdf': 'i', 'files/p/on/x.pdf': 'x' }, missing: ['files/p'] });
});
test('H7 circles outside end, and do not count', limit, async (t) => {
    const m = make(t, { 'outside/p/a.pdf': 'a', 'outside/p/me': { to: 'outside/p' }, 'outside/p/d/up': { raw: '../..' }, 'outside/p/back': { to: 'files' }, 'outside/p/loop': { raw: 'loop' }, 'outside/p/gone': { raw: 'nowhere' }, 'outside/p/none/': null, 'files/p': { to: 'outside/p' } });
    assert.deepEqual(await list(m, ['files/p/a.pdf', 'files/p/me/me/a.pdf', 'files/p/d/up/p/me/a.pdf']), { entries: { 'files/p/a.pdf': 'a' }, missing: [] });
});
test('H8 endings: both the name and the real path, large letters too; else it is told and stays a link', limit, async (t) => {
    const m = make(t, { 'outside/A.PDF': 'A', 'outside/made-up.key': 'k', 'outside/c.pdf': 'c', 'outside/noend': 'n', 'outside/x.pdf.conf': 'x', 'outside/d/made-up.key': 'k2', 'outside/d/ok.png': 'o', 'files/a.PDF': { to: 'outside/A.PDF' }, 'files/k.pdf': { to: 'outside/made-up.key' }, 'files/c.key': { to: 'outside/c.pdf' }, 'files/n.pdf': { to: 'outside/noend' }, 'files/x.pdf': { to: 'outside/x.pdf.conf' }, 'files/d': { to: 'outside/d' } });
    const got = await list(m, ['files/a.PDF', 'files/k.pdf', 'files/c.key', 'files/n.pdf', 'files/x.pdf', 'files/d/made-up.key', 'files/d/ok.png']);
    assert.deepEqual(got, { entries: { 'files/a.PDF': 'A', 'files/k.pdf': 'LINK', 'files/c.key': 'LINK', 'files/n.pdf': 'LINK', 'files/x.pdf': 'LINK', 'files/d/ok.png': 'o' }, missing: ['files/c.key', 'files/d', 'files/d/made-up.key', 'files/k.pdf', 'files/n.pdf', 'files/x.pdf'] });
});
test('H9 only regular files; a pipe holds nothing up; a folder with such an ending is none', limit, async (t) => {
    const m = make(t, { 'outside/p/dir.pdf/': null, 'files/p': { to: 'outside/p' } });
    execFileSync('mkfifo', [m.at('outside/p/pipe.pdf')]);
    assert.deepEqual(await list(m, ['files/p/pipe.pdf', 'files/p/dir.pdf', 'files/p']), { entries: { 'files/p': 'LINK' }, missing: ['files/p', 'files/p/dir.pdf', 'files/p/pipe.pdf'] });
});
test('H10 used may hold anything; names that go through no link out are ignored', limit, async (t) => {
    const m = make(t, { 'files/a.pdf': 'a', 'files/in': { raw: '.' }, 'files/off': { raw: 'nowhere' }, 'outside/p/a.pdf': 'p', 'files/p': { to: 'outside/p' } });
    const used = new Set(['', '/', '.', 'files', 'files/', 'other/a.pdf', 'files/not.pdf', 'files/in/not.pdf', 'files/off/x.pdf', '/files/p/a.pdf', 'files/p/\0.pdf', 'files/pp/a.pdf', `files/p/${'x'.repeat(300)}.pdf`, 'files/p/a.pdf', 'files/p/a.pdf/b.pdf']);
    const got = await list(m, used);
    assert.deepEqual(got.entries, { 'files/a.pdf': 'a', 'files/in': 'LINK', 'files/off': 'LINK', 'files/p/a.pdf': 'p' });
    assert.deepEqual(got.missing, ['files/off', 'files/p/\0.pdf', 'files/p/a.pdf/b.pdf', `files/p/${'x'.repeat(300)}.pdf`]);
});
test('H11 a taken file is given by its real path: nobody who reads the list meets a link', limit, async (t) => {
    const m = make(t, { 'outside/store/1.pdf': 'one', 'outside/p/a.pdf': { to: 'outside/store/1.pdf' }, 'files/p': { to: 'outside/p' }, 'files/s.pdf': { to: 'outside/p/a.pdf' } });
    const { entries, missing } = await raw(m, ['files/p/a.pdf']);
    assert.deepEqual(entries, [{ name: 'files/p', file: m.at('files/p') }, { name: 'files/s.pdf', file: m.at('outside/store/1.pdf') }].sort((a, b) => entries.findIndex((e) => e.name === a.name) - entries.findIndex((e) => e.name === b.name)));
    assert.deepEqual(missing, []);
    const o = make(t, { 'outside/store/1.pdf': 'one', 'outside/p/a.pdf': { to: 'outside/store/1.pdf' }, 'files/p': { to: 'outside/p' } });
    assert.deepEqual(await raw(o, ['files/p/a.pdf']), { entries: [{ name: 'files/p/a.pdf', file: o.at('outside/store/1.pdf') }], missing: [] });
});
test('H12 order: as fs.readdir gives it, a folder before its content, the files at the place of their link', limit, async (t) => {
    const m = make(t, { 'outside/p/a.pdf': 'a', 'outside/p/b.pdf': 'b', 'files/z/1.txt': '1', 'files/z/2.txt': '2', 'files/p': { to: 'outside/p' }, 'files/m.txt': 'm', 'files/c/d/e.txt': 'e' });
    const want = []; (function walk(dir, as) { for (const n of fs.readdirSync(dir)) { if (as === 'files' && n === 'p') want.push('files/p/?', 'files/p/?'); else { want.push(`${as}/${n}`); if (fs.statSync(path.join(dir, n)).isDirectory()) walk(path.join(dir, n), `${as}/${n}`); } } })(m.at('files'), 'files');
    const { entries } = await raw(m, ['files/p/b.pdf', 'files/p/a.pdf']);
    assert.deepEqual(entries.map((e) => e.name.replace(/^files\/p\/.*/, 'files/p/?')), want);
});
test('H13 folders that cannot be listed: handed on inside, told outside', { ...limit, skip: root && 'not as root' }, async (t) => {
    const m = make(t, { 'files/shut/a.pdf': 'a', 'files/b.txt': 'b', 'outside/p/shut/c.txt': 'c', 'files/p': { to: 'outside/p' }, 'outside/deep/in/d.pdf': 'd', 'files/deep': { to: 'outside/deep/in' }, 'outside/r/on': { to: 'outside/deep/in' }, 'files/r': { to: 'outside/r' } });
    for (const d of ['files/shut', 'outside/p/shut', 'outside/deep']) fs.chmodSync(m.at(d), 0);
    try {
        const { entries, missing } = await raw(m, ['files/deep/d.pdf']);
        assert.deepEqual(shown(entries.filter((e) => e.name !== 'files/shut' || e.folder)), { 'files/shut': 'NOT LISTED', 'files/b.txt': 'b', 'files/p': 'LINK', 'files/deep': 'LINK', 'files/r': 'LINK' });
        assert.deepEqual(missing, ['files/deep', 'files/p', 'files/r']);
    } finally { for (const d of ['files/shut', 'outside/p/shut', 'outside/deep']) fs.chmodSync(m.at(d), 0o755); }
});
test('H14 it only looks: no file is opened or changed, none is left open', limit, async (t) => {
    const m = make(t, { 'outside/p/a.pdf': 'a', 'outside/p/o.txt': 'o', 'files/p': { to: 'outside/p' }, 'files/b.pdf': 'b' });
    const see = () => JSON.stringify(fs.readdirSync(m.dir, { recursive: true }).sort().map((f) => { const s = fs.lstatSync(m.at(f)); return [f, s.ino, s.size, s.mtimeMs, s.ctimeMs, s.isFile() && s.atimeMs]; }));
    const fds = () => fs.readdirSync('/proc/self/fd').filter((f) => { try { return fs.readlinkSync(`/proc/self/fd/${f}`).startsWith(m.dir); } catch { return false; } }).length;
    const before = see(); await raw(m, ['files/p/a.pdf']);
    assert.equal(see(), before); assert.equal(fds(), 0);
});
test('H15 a large tree outside: the look for more stops at the first find', limit, async (t) => {
    const m = make(t, { 'files/p': { to: 'outside/p' } });
    for (let i = 0; i < 300; i++) { fs.mkdirSync(m.at(`outside/p/d${i}`), { recursive: true }); fs.writeFileSync(m.at(`outside/p/d${i}/x.txt`), 'x'); }
    let asked = 0; const kept = [], count = (at, name) => { const fn = at[name]; kept.push(() => { at[name] = fn; }); at[name] = function (...a) { if (String(a[0]).startsWith(m.at('outside'))) asked++; return fn.apply(this, a); }; };
    for (const at of [fs, fs.promises]) for (const name of ['readdir', 'readdirSync', 'opendir', 'opendirSync']) if (at[name]) count(at, name);
    syncBuiltinESMExports();
    try {
        const fresh = await import('../shared/folderList.js?counted');
        assert.deepEqual((await fresh.listFolder({ folder: m.at('files'), name: 'files', used: [], types })).missing, ['files/p']);
    } finally { kept.forEach((back) => back()); syncBuiltinESMExports(); }
    assert.ok(asked > 0);
    assert.ok(asked < 20, `${asked} folders were listed`);
});
test('H16 missing: sorted, none twice', limit, async (t) => {
    const m = make(t, { 'outside/k.key': 'k', 'files/z.pdf': { to: 'outside/k.key' }, 'files/a': { raw: 'nowhere' }, 'files/M': { raw: 'nowhere' } });
    assert.deepEqual((await raw(m, ['files/z.pdf', 'files/z.pdf'])).missing, ['files/M', 'files/a', 'files/z.pdf']);
});
test('H17 usedNames: spellings, ends, depth, no wrong ones', limit, () => {
    let deep = { doc: 'files/deep.pdf' }; for (let i = 0; i < 3000; i++) deep = i % 2 ? [deep] : { deep };
    const data = [{ a: '/files/a.pdf' }, 'C:\\data\\files\\b c.pdf', './files/c.pdf', 'xfiles/d.pdf', 'files', 'files/', 'files/.', 'files//', '../files/e.pdf', 'files/f/../../g.pdf', 'files/..h.pdf', 'files/عربي.pdf', '\tfiles/i.pdf\n', undefined, true, deep, 'https://x/files/j.pdf', { 'files/k.pdf': 'files/k2.pdf' }];
    const got = usedNames(data, ['files', '/files', './files', 'C:\\data\\files\\'], 'up');
    assert.ok(got instanceof Set);
    assert.deepEqual([...got].sort(), ['up/..h.pdf', 'up/a.pdf', 'up/b c.pdf', 'up/c.pdf', 'up/deep.pdf', 'up/i.pdf', 'up/k2.pdf', 'up/عربي.pdf'].sort());
    assert.equal(usedNames(null, ['files'], 'files').size, 0);
});
test('H18 toHeader: as many names as fit, exactly; half a pair; too long ones', limit, () => {
    const size = (v) => encodeURIComponent(JSON.stringify(v)).length;
    for (const one of ['files/aa.pdf', 'files/ملف "x".pdf']) {
        const all = Array.from({ length: 900 }, (_, i) => one + i), header = toHeader(all), got = fromHeader(header);
        assert.deepEqual(got, { count: 900, names: all.slice(0, got.names.length) });
        assert.ok(header.length <= 3000); assert.ok(size({ count: 900, names: all.slice(0, got.names.length + 1) }) > 3000);
    }
    const even = (n) => 'a'.repeat(n - size({ count: 1, names: [''] }));
    assert.deepEqual(fromHeader(toHeader([even(3000)])).names.length, 1);
    assert.deepEqual(fromHeader(toHeader([even(3001)])), { count: 1, names: [] });
    assert.deepEqual(fromHeader(toHeader(['x'.repeat(4000), 'b'])), { count: 2, names: [] });
    assert.deepEqual(fromHeader(toHeader(['files/\ud800.pdf', 'b'])), { count: 2, names: ['files/\ufffd.pdf', 'b'] });
    const given = ['b', 'a']; toHeader(given); assert.deepEqual(given, ['b', 'a']);
});
test('H19 fromHeader: everything else is null', limit, () => {
    for (const bad of ['', 'x', '%', '%7B', 'null', '1', '[]', '{}', undefined, ...[{ count: 0, names: [] }, { count: -1, names: [] }, { count: 1.5, names: [] }, { count: '2', names: [] }, { count: 1 }, { count: 1, names: 'a' }, { count: 1, names: [1] }].map((v) => encodeURIComponent(JSON.stringify(v)))]) assert.equal(fromHeader(bad), null, String(bad));
});
test('H20 noticeText without any name that fitted', limit, () => {
    assert.match(noticeText({ count: 7, names: [] }, 'en'), /nothing, or data that cannot be read\): and 7 more\. Keep/);
    assert.equal(noticeText({ count: 1, names: ['files/x'] }, 'ar'), 'تم إنشاء الأرشيف، لكن ما يلي غير موجود فيه أو غير مكتمل (روابط إلى خارج المجلد أو إلى مكان غير موجود، أو بيانات تعذرت قراءتها): files/x. احفظ هذه الملفات بشكل منفصل.');
});
test('H21 through a link that stays inside, then a link out: taken at its real place, or told', limit, async (t) => {
    const now = { 'files/now': { to: 'files/y' }, 'files/y/disk': { to: 'outside/p' } }, kept = { 'files/now': 'LINK', 'files/y': 'FOLDER' };
    let m = make(t, { 'files/y/': null, 'outside/p/a.pdf': 'a', ...now });
    assert.deepEqual(await list(m, ['files/now/disk/a.pdf']), { entries: { ...kept, 'files/y/disk/a.pdf': 'a' }, missing: [] });
    m = make(t, { 'files/y/': null, 'outside/p/': null, ...now }); // a disk that is not there
    assert.deepEqual(await list(m, ['files/now/disk/a.pdf', 'files/now/gone.pdf']), { entries: { ...kept, 'files/y/disk': 'LINK' }, missing: ['files/now/disk/a.pdf'] });
    m = make(t, { 'files/y/': null, 'outside/s.pdf': 's', 'files/now': { to: 'files/y' }, 'files/y/s.pdf': { to: 'outside/s.pdf' } });
    assert.deepEqual(await list(m, ['files/now/s.pdf']), { entries: { ...kept, 'files/y/s.pdf': 's' }, missing: [] });
    m = make(t, { 'files/y/': null, 'outside/q/x.pdf': 'x', 'outside/p/on': { to: 'outside/q' }, ...now }); // never a file below a name that is a link in the list
    assert.deepEqual(await list(m, ['files/now/disk/on/x.pdf']), { entries: { ...kept, 'files/y/disk/on/x.pdf': 'x' }, missing: [] });
    m = make(t, { 'files/a/b/up': { to: 'files/a' }, 'outside/p/a.pdf': 'a', 'files/a/p': { to: 'outside/p' }, 'files/c1': { to: 'files/c2' }, 'files/c2': { to: 'files/a/b' }, 'files/.top': { raw: '.' } });
    assert.deepEqual(await list(m, ['files/.top/c1/up/b/up/p/a.pdf']), { entries: { 'files/a': 'FOLDER', 'files/a/b': 'FOLDER', 'files/a/b/up': 'LINK', 'files/a/p/a.pdf': 'a', 'files/c1': 'LINK', 'files/c2': 'LINK', 'files/.top': 'LINK' }, missing: [] });
    fs.mkdirSync(m.at('outside/q')); fs.writeFileSync(m.at('outside/q/x.pdf'), 'x'); fs.symlinkSync(m.at('outside/q'), m.at('outside/p/on'));
    const got = await list(m, ['files/.top/c1/up/b/up/p/on/x.pdf', 'files/.top/c1/gone.pdf']);
    assert.deepEqual([got.entries['files/a/p/on/x.pdf'], got.missing], ['x', ['files/a/p']]);
});
test('H22 used: what is no text and a name with .. are ignored', limit, async (t) => {
    const m = make(t, { 'outside/p/q/a.pdf': 'a', 'outside/p/made-up.pdf': 'k', 'files/p': { to: 'outside/p/q' } });
    assert.deepEqual(await list(m, [5, null, undefined, {}, ['files/p/a.pdf'], true, 'files/p/../made-up.pdf', 'files/p/a.pdf']), { entries: { 'files/p/a.pdf': 'a' }, missing: [] });
});
test('H23 behind a link, a name that is no UTF-8 is told', limit, async (t) => {
    for (const end of [[], [0x2f]]) {
        const m = make(t, { 'outside/p/a.pdf': 'a', 'files/p': { to: 'outside/p' } }), odd = Buffer.concat([Buffer.from(m.at('outside/p') + '/'), Buffer.from([0x63, 0xe9])]);
        if (end.length) { fs.mkdirSync(odd); fs.writeFileSync(Buffer.concat([odd, Buffer.from('/b.txt')]), 'b'); } else fs.writeFileSync(odd, 'b');
        assert.deepEqual(await list(m, ['files/p/a.pdf']), { entries: { 'files/p/a.pdf': 'a' }, missing: ['files/p'] });
    }
});
test('H24 another name with a wrong ending for a taken file is told, in any order', limit, async (t) => {
    const m = make(t, { 'outside/a.pdf': 'a', 'files/a.pdf': { to: 'outside/a.pdf' }, 'files/b.key': { to: 'outside/a.pdf' } }), used = ['files/a.pdf', 'files/b.key'];
    for (const names of [used, [...used].reverse()]) assert.deepEqual(await list(m, names), { entries: { 'files/a.pdf': 'a', 'files/b.key': 'LINK' }, missing: ['files/b.key'] });
});
