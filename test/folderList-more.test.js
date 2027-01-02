import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { listFolder, usedNames } from '../shared/folderList.js';
import { fromHeader, noticeText, toHeader } from '../shared/archiveNotice.js';
import { make, shown } from './folderList-help.js';

const limit = { timeout: 10000 }, types = ['.pdf', '.png'];
const run = (m, used, more = {}) => listFolder({ folder: m.at('files'), name: 'files', used, types, ...more });
const list = async (m, used) => { const { entries, missing } = await run(m, used); return { entries: shown(entries), missing }; };
const pipe = (at) => { fs.mkdirSync(path.dirname(at), { recursive: true }); execFileSync('mkfifo', [at]); };
const oddName = (dir) => Buffer.concat([Buffer.from(`${dir}/bad`), Buffer.from([0xff])]);

// Root may look everywhere, so "no right to look" is made up: the call fails for one path.
function forbid(t, call, where, code = 'EACCES') {
    const real = fsp[call].bind(fsp);
    t.mock.method(fsp, call, async (p, ...rest) => {
        if (String(p) === where) throw Object.assign(new Error('made up'), { code });
        return real(p, ...rest);
    });
}

test('the order: a folder, what is in it, then the next; links are not walked into', limit, async (t) => {
    const m = make(t, { 'files/b/c/d.txt': 'd', 'files/b/e.txt': 'e', 'files/f.txt': 'f', 'files/.h': 'h', 'files/a': { raw: 'b' } });
    const { entries } = await run(m, []);
    const expected = [];
    const walk = (dir, as) => { for (const d of fs.readdirSync(dir, { withFileTypes: true })) { expected.push(`${as}/${d.name}`); if (d.isDirectory()) walk(path.join(dir, d.name), `${as}/${d.name}`); } };
    walk(m.at('files'), 'files');
    assert.deepEqual(entries.map((e) => e.name), expected);
});

test('the folder may be a link; a neighbour with a longer name is not inside', limit, async (t) => {
    const m = make(t, { 'files/a.pdf': 'a', 'files2/b.pdf': 'b', 'files/n': { to: 'files2' }, alias: { to: 'files' } });
    const got = await listFolder({ folder: m.at('alias'), name: 'files', used: ['files/n/b.pdf'], types });
    assert.deepEqual(shown(got.entries), { 'files/a.pdf': 'a', 'files/n/b.pdf': 'b' });
    assert.deepEqual(got.missing, []);
});

test('a folder below that cannot be listed stands in its place', limit, async (t) => {
    const m = make(t, { 'files/shut/a.pdf': 'a', 'files/z.pdf': 'z' });
    forbid(t, 'readdir', m.at('files/shut'));
    const got = await run(m, []);
    assert.deepEqual(got, { entries: [{ name: 'files/shut', folder: m.at('files/shut') }, { name: 'files/z.pdf', file: m.at('files/z.pdf') }], missing: [] });
});

test('a name through a link in a folder that cannot be listed is told', limit, async (t) => {
    const m = make(t, { 'outside/d/a.pdf': 'a', 'files/shut/disk': { to: 'outside/d' } });
    forbid(t, 'readdir', m.at('files/shut'));
    assert.deepEqual((await run(m, ['files/shut/disk/a.pdf'])).missing, ['files/shut/disk/a.pdf']);
});

test('after a link that stays inside; large endings; the real path is what goes in', limit, async (t) => {
    const m = make(t, { 'outside/d/A.PDF': 'a', 'outside/d/q.pdf': { raw: 'A.PDF' }, 'files/y/disk': { to: 'outside/d' }, 'files/now': { raw: 'y' } });
    const got = await run(m, ['files/now/disk/q.pdf', 'files/y/disk/A.PDF']);
    assert.deepEqual(got.entries.filter((e) => e.name.includes('PDF')), [{ name: 'files/y/disk/A.PDF', file: m.at('outside/d/A.PDF') }]);
    assert.deepEqual(got.missing, []);
});

test('inside after all: nothing to do', limit, async (t) => {
    const m = make(t, { 'files/in/a.txt': 'a', 'outside/d/back': { to: 'files/in' }, 'files/disk': { to: 'outside/d' } });
    assert.deepEqual((await list(m, ['files/disk/back/a.txt', 'files/disk/back'])).missing, []);
});

test('not there, a folder, another ending of name or real path: each name is told', limit, async (t) => {
    const m = make(t, { 'outside/d/a.pdf': 'a', 'outside/d/dir.pdf/': null, 'outside/d/k.key': 'k', 'outside/d/x.pdf': { raw: 'k.key' }, 'outside/d/a.txt': { raw: 'a.pdf' }, 'outside/d/round.pdf': { raw: 'round.pdf' }, 'files/disk': { to: 'outside/d' } });
    const wanted = ['files/disk/a.pdf', 'files/disk/a.txt', 'files/disk/x.pdf', 'files/disk/dir.pdf', 'files/disk/none.pdf', 'files/disk/round.pdf', 'files/disk/a.pdf/', 'files/disk/a.pdf/b.pdf', 'files/disk', 'files/disk/\ud800.pdf', 'files/disk/\0.pdf'];
    const got = await list(m, wanted);
    assert.equal(got.entries['files/disk/a.pdf'], 'a');
    assert.deepEqual(got.missing, [...wanted.slice(1), 'files/disk'].filter((n, i, all) => all.indexOf(n) === i).sort());
});

test('no right to look: the name is told', limit, async (t) => {
    const m = make(t, { 'outside/d/a.pdf': 'a', 'files/disk': { to: 'outside/d' } });
    forbid(t, 'lstat', m.at('outside/d/a.pdf'));
    assert.deepEqual((await run(m, ['files/disk/a.pdf'])).missing, ['files/disk', 'files/disk/a.pdf']);
});

test('ignored: names that do not lead through a link out', limit, async (t) => {
    const m = make(t, { 'outside/d/a.pdf': 'a', 'files/disk': { to: 'outside/d' }, 'files/in.pdf': 'i', 'files/old': { raw: 'nowhere' } });
    const got = await run(m, new Set([null, 7, {}, 'files', 'files/', 'other/disk/a.pdf', 'files/none/a.pdf', 'files/in.pdf/x', 'files/old/a.pdf', 'files/../files/disk/a.pdf', 'files/disk/../disk/a.pdf', '\0', 'files/\0/a.pdf', `files/${'x'.repeat(5000)}`]));
    assert.deepEqual(got.missing, ['files/disk', 'files/old']);
    await run(m, undefined);
});

test('the link that names the file: furthest up, then the smallest name; once for each real file', limit, async (t) => {
    const m = make(t, { 'outside/top/sub/a.pdf': 'a', 'files/a-low': { to: 'outside/top/sub' }, 'files/z-up': { to: 'outside/top' }, 'files/k-up': { to: 'outside/top' }, 'files/one.pdf': { to: 'outside/top/sub/a.pdf' } });
    assert.deepEqual(await list(m, ['files/a-low/a.pdf', 'files/one.pdf', 'files/z-up/sub/a.pdf']),
        { entries: { 'files/k-up/sub/a.pdf': 'a', 'files/a-low': 'LINK', 'files/z-up': 'LINK', 'files/one.pdf': 'LINK' }, missing: [] });
});

test('a link to a file with the smallest name keeps its own name for the file', limit, async (t) => {
    const m = make(t, { 'outside/s.pdf': 's', 'files/a': { to: 'outside/s.pdf' }, 'files/b.pdf': { to: 'outside/s.pdf' } });
    assert.deepEqual(await list(m, ['files/b.pdf']), { entries: { 'files/a': 's', 'files/b.pdf': 'LINK' }, missing: [] });
});

test('reached through a further link outside: the name from used, inside links replaced', limit, async (t) => {
    const m = make(t, { 'outside/d/more': { to: 'outside/e' }, 'outside/e/a.pdf': 'a', 'files/y/disk': { to: 'outside/d' }, 'files/now': { raw: 'y' } });
    assert.deepEqual(await list(m, ['files/now/disk/more/a.pdf', 'files/y/disk/./more//a.pdf']),
        { entries: { 'files/now': 'LINK', 'files/y': 'FOLDER', 'files/y/disk/more/a.pdf': 'a' }, missing: [] });
});

test('out of the folder, back in and out again: the last link of the folder counts', limit, async (t) => {
    const m = make(t, { 'outside/d/back': { to: 'files/sub' }, 'outside/e/more': { to: 'outside/g' }, 'outside/g/a.pdf': 'a', 'files/disk': { to: 'outside/d' }, 'files/sub/two': { to: 'outside/e' } });
    const got = await list(m, ['files/disk/back/two/more/a.pdf']);
    assert.equal(got.entries['files/sub/two/more/a.pdf'], 'a');
    assert.deepEqual(got.missing, []); // behind `disk` there is only a way back in
});

test('a link to the folder above: only what is outside is taken', limit, async (t) => {
    const m = make(t, { 'files/in.pdf': 'i', 'outside/a.pdf': 'a', 'files/up': { raw: '..' } });
    assert.deepEqual(await list(m, ['files/up/outside/a.pdf', 'files/up/files/in.pdf']), { entries: { 'files/in.pdf': 'i', 'files/up/outside/a.pdf': 'a' }, missing: [] });
});

test('more behind a link: any file, through links; empty folders, dead links and what is inside do not count', limit, async (t) => {
    const empty = make(t, { 'outside/d/e/f/': null, 'outside/d/dead': { raw: 'nowhere' }, 'outside/d/self': { raw: 'self' }, 'outside/d/round': { raw: '..' }, 'outside/d/in': { to: 'files' }, 'files/n.txt': 'n', 'files/disk': { to: 'outside/d' } });
    assert.deepEqual((await list(empty, [])).missing, []);
    const far = make(t, { 'outside/d/next': { to: 'outside/e' }, 'outside/e/deep/n.txt': 'n', 'files/disk': { to: 'outside/d' } });
    assert.deepEqual((await list(far, [])).missing, ['files/disk']);
    const piped = make(t, { 'files/disk': { to: 'outside/d' }, 'outside/d/': null });
    pipe(piped.at('outside/d/p.pdf'));
    assert.deepEqual((await list(piped, ['files/disk/p.pdf'])).missing, ['files/disk', 'files/disk/p.pdf']);
});

// A link's text that the system calls too long: one part of it has more than 255 bytes.
const tooLong = 'x'.repeat(300);

for (const [code, text] of [['ENOENT', 'nowhere'], ['ELOOP', 'dead'], ['ENAMETOOLONG', tooLong], ['ENOTDIR', '../../files/in.txt/x']]) {
    test(`behind a link out, a link that leads to nothing does not count: ${code}`, limit, async (t) => {
        const m = make(t, { 'files/in.txt': 'i', 'files/disk': { to: 'outside/d' }, 'outside/d/dead': { raw: text } });
        assert.throws(() => fs.statSync(m.at('outside/d/dead')), { code });
        assert.deepEqual((await list(m, [])).missing, []);
    });
}

test('a link in the folder whose text is too long stays, and is told; a name through it is ignored', limit, async (t) => {
    const m = make(t, { 'files/old': { raw: tooLong } });
    assert.deepEqual(await list(m, ['files/old/a.pdf']), { entries: { 'files/old': 'LINK' }, missing: ['files/old'] });
});

test('behind a link out, a name through a link whose text is too long is told', limit, async (t) => {
    const m = make(t, { 'files/disk': { to: 'outside/d' }, 'outside/d/dead.pdf': { raw: tooLong } });
    assert.deepEqual((await list(m, ['files/disk/dead.pdf'])).missing, ['files/disk/dead.pdf']);
});

test('behind a link out: a real path that is too long, while the target is there, counts', limit, async (t) => {
    const m = make(t, { 'outside/e/': null, 'files/disk': { to: 'outside/d' }, 'outside/d/far': { to: 'outside/e' } });
    forbid(t, 'realpath', m.at('outside/d/far'), 'ENAMETOOLONG');
    assert.deepEqual((await run(m, [])).missing, ['files/disk']);
});

// No call takes a path of more than 4095 bytes, so the link is made near the top and its folder is then moved far down.
test('behind a link out: a link whose own path is too long to be looked at counts', limit, async (t) => {
    const m = make(t, { 'outside/e/f.pdf': 'f', 'outside/d/': null, 'outside/stage/': null, 'files/disk': { to: 'outside/d' } });
    let deep = m.at('outside/d');
    while (deep.length < 3750) deep += `/${'p'.repeat(200)}`;
    const far = `${deep}/${'h'.repeat(3999 - deep.length)}`, link = 'l'.repeat(200);
    fs.mkdirSync(deep, { recursive: true });
    fs.symlinkSync(m.at('outside/e/f.pdf'), m.at(`outside/stage/${link}`));
    fs.renameSync(m.at('outside/stage'), far);
    try {
        assert.throws(() => fs.lstatSync(`${far}/${link}`), { code: 'ENAMETOOLONG' });
        assert.deepEqual((await run(m, [])).missing, ['files/disk']);
    } finally { fs.renameSync(far, m.at('outside/stage')); } // back up, so that it can be removed
});

test('behind a link out: a link that may not be followed counts', limit, async (t) => {
    const m = make(t, { 'outside/d/shut': { raw: 'nowhere' }, 'files/disk': { to: 'outside/d' } });
    forbid(t, 'realpath', m.at('outside/d/shut'));
    forbid(t, 'stat', m.at('outside/d/shut'));
    assert.deepEqual((await run(m, [])).missing, ['files/disk']);
});

test('more behind a link: a folder or link that may not be looked at', limit, async (t) => {
    const m = make(t, { 'outside/d/shut/': null, 'files/disk': { to: 'outside/d' } });
    assert.deepEqual((await run(m, [])).missing, []);
    forbid(t, 'readdir', m.at('outside/d/shut'));
    assert.deepEqual((await run(m, [])).missing, ['files/disk']);
});

test('names that are no valid UTF-8 count, inside and behind a link', limit, async (t) => {
    const m = make(t, { 'outside/d/': null, 'files/disk': { to: 'outside/d' } });
    fs.mkdirSync(oddName(m.at('outside/d')));
    assert.deepEqual((await run(m, [])).missing, ['files/disk']);
    fs.writeFileSync(oddName(m.at('files')), 'x');
    fs.symlinkSync(oddName(m.at('outside/d')), m.at('files/to-odd'));
    const got = await run(m, []);
    assert.deepEqual(got.missing, ['files/bad\ufffd', 'files/disk']); // `to-odd` lies in the target of `disk`
    assert.deepEqual(got.entries.map((e) => e.name).sort(), ['files/disk', 'files/to-odd']);
});

test('a target in the target of another link is not looked at', limit, async (t) => {
    const m = make(t, { 'outside/d/sub/n.txt': 'n', 'files/b': { to: 'outside/d/sub' }, 'files/c': { to: 'outside/d' }, 'files/d': { to: 'outside/d' } });
    assert.deepEqual((await list(m, [])).missing, ['files/c']);
});

test('links to the same shared folders: each one is told, or none', limit, async (t) => {
    const tree = { 'outside/shared/s/t/': null, 'outside/a/go': { to: 'outside/shared' }, 'outside/b/go': { to: 'outside/shared/s' }, 'files/a': { to: 'outside/a' }, 'files/b': { to: 'outside/b' } };
    assert.deepEqual((await list(make(t, tree), [])).missing, []);
    assert.deepEqual((await list(make(t, { ...tree, 'outside/shared/s/t/n': 'n' }), [])).missing, ['files/a', 'files/b']);
});

test('it stops at the first find', limit, async (t) => {
    const m = make(t, { 'outside/d/n.txt': 'n', 'files/disk': { to: 'outside/d' } });
    for (let i = 0; i < 300; i++) fs.mkdirSync(m.at(`outside/d/s${i}`));
    const real = fsp.readdir.bind(fsp), asked = t.mock.method(fsp, 'readdir', (...a) => real(...a));
    await run(m, []);
    assert.equal(asked.mock.callCount(), 2);
});

test('many entries and many names', limit, async (t) => {
    const m = make(t, { 'outside/d/': null, 'files/disk': { to: 'outside/d' } });
    for (let i = 0; i < 3000; i++) { fs.writeFileSync(m.at(`outside/d/${i}.pdf`), ''); fs.writeFileSync(m.at(`files/${i}.pdf`), ''); }
    const got = await run(m, Array.from({ length: 3000 }, (_, i) => [`files/disk/${i}.pdf`, `files/${i}.pdf`]).flat());
    assert.equal(got.entries.length, 6000);
    assert.deepEqual(got.missing, []);
});

test('stored files are only looked at, and a pipe holds nothing up', limit, async (t) => {
    const m = make(t, { 'files/a.pdf': 'a', 'files/disk': { to: 'outside/d' }, 'outside/d/b.pdf': 'b' });
    pipe(m.at('files/p.pdf'));
    const state = () => fs.readdirSync(m.dir, { recursive: true }).sort().map((n) => { const s = fs.lstatSync(m.at(n)); return [n, s.size, s.mtimeMs, s.ctimeMs]; });
    const before = state();
    for (const call of ['open', 'readFile', 'writeFile', 'unlink', 'rm', 'rename', 'mkdir', 'symlink', 'link']) t.mock.method(fsp, call, () => { throw new Error(call); });
    const got = await run(m, ['files/disk/b.pdf', 'files/p.pdf']);
    assert.deepEqual(got.missing, []);
    assert.deepEqual(state(), before);
});

test('usedNames: ends, dots, spellings, depth and circles', limit, () => {
    let deep = 'files/deep.pdf';
    for (let i = 0; i < 100000; i++) deep = [deep];
    const circle = { a: 'files/circle.pdf' };
    circle.self = circle;
    const data = [deep, circle, '  files/sp ace.pdf  ', 'files/', 'files/.', 'files/./', 'files//.//', 'files', 'files/a/../b', 'filesx/a', './files/a', 'D:\\data\\files\\win.pdf', '/srv/data/files/s.pdf', 'files/..a', true, undefined];
    assert.deepEqual([...usedNames(data, ['files', '/files/', '/srv/data/files', 'D:\\data\\files'], 'docs')].sort(),
        ['docs/..a', 'docs/circle.pdf', 'docs/deep.pdf', 'docs/s.pdf', 'docs/sp ace.pdf', 'docs/win.pdf']);
});

test('the header: the first name that does not fit ends it; half pairs; nothing else is a value', limit, () => {
    const long = 'x'.repeat(4000);
    assert.deepEqual(fromHeader(toHeader([long, 'a'])), { count: 2, names: [] });
    assert.deepEqual(fromHeader(toHeader(['a', long, 'b'])), { count: 3, names: ['a'] });
    assert.deepEqual(fromHeader(toHeader(['\ud800', 'a\udc00b', '😀'])), { count: 3, names: ['\ufffd', 'a\ufffdb', '😀'] });
    const room = 3000 - encodeURIComponent(JSON.stringify({ count: 2, names: ['', ''] })).length;
    assert.equal(toHeader(['a'.repeat(room - 1), 'b']).length, 3000);
    assert.deepEqual(fromHeader(toHeader(['a'.repeat(room), 'b'])).names, ['a'.repeat(room)]);
    for (const value of [null, undefined, 5, '', 'x', '%E0%A4%A', 'null', '[]', '"a"', '{}', ...[{ count: 0, names: [] }, { count: 1.5, names: [] }, { count: '1', names: [] }, { count: 1, names: 'a' }, { count: 1, names: [1] }].map((v) => encodeURIComponent(JSON.stringify(v)))]) {
        assert.equal(fromHeader(value), null, String(value));
    }
});

test('names that meet no link are not looked up on the disk again, there or not', limit, async (t) => {
    const m = make(t, { 'outside/d/a.pdf': 'a', 'files/disk': { to: 'outside/d' }, 'files/in/b.pdf': 'b', 'files/in/way': { to: 'files/in' } });
    const calls = [];
    for (const call of ['lstat', 'realpath']) { const real = fsp[call].bind(fsp); t.mock.method(fsp, call, (p, ...rest) => { calls.push(String(p)); return real(p, ...rest); }); }
    await run(m, []);
    const without = calls.splice(0).length;
    await run(m, ['files/in/b.pdf', 'files/in/none.pdf', 'files/none/c.pdf', 'files/in/b.pdf/x', 'files/in']);
    assert.equal(calls.splice(0).length, without);
    const got = await run(m, ['files/in/way/b.pdf', 'files/disk/a.pdf']);
    assert.ok(calls.length > without);
    assert.equal(got.entries.find((e) => e.name === 'files/disk/a.pdf').file, m.at('outside/d/a.pdf'));
});
