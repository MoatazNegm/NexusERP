import test from 'node:test';
import assert from 'node:assert/strict';
import { listFolder, usedNames } from '../shared/folderList.js';
import { fromHeader, noticeText, toHeader } from '../shared/archiveNotice.js';
import { make, shown } from './folderList-help.js';

const limit = { timeout: 10000 }, types = ['.pdf', '.png'];
const list = async (m, used) => { const { entries, missing } = await listFolder({ folder: m.at('files'), name: 'files', used, types }); return { entries: shown(entries), missing }; };

test('a folder without links: everything, and nothing is missing', limit, async (t) => {
    const m = make(t, { 'files/a.pdf': 'a', 'files/.b/c.txt': 'c', 'files/empty/': null });
    assert.deepEqual(await list(m, ['files/gone.pdf']), { entries: { 'files/a.pdf': 'a', 'files/.b': 'FOLDER', 'files/.b/c.txt': 'c', 'files/empty': 'FOLDER' }, missing: [] });
});

test('used files behind links out are in the list, once, at the place of the link', limit, async (t) => {
    const m = make(t, { 'outside/docs/a.pdf': 'a', 'outside/docs/sub/b.png': 'b', 'outside/scan.pdf': 's', 'files/disk': { to: 'outside/docs' }, 'files/scan.pdf': { to: 'outside/scan.pdf' }, 'files/twin': { to: 'outside/docs' } });
    assert.deepEqual(await list(m, ['files/disk/a.pdf', 'files/twin/a.pdf', 'files/twin/sub/b.png', 'files/scan.pdf']),
        { entries: { 'files/disk/a.pdf': 'a', 'files/disk/sub/b.png': 'b', 'files/scan.pdf': 's', 'files/twin': 'LINK' }, missing: [] });
});

test('what is not used stays out, and the answer says so', limit, async (t) => {
    const m = make(t, { 'outside/docs/a.pdf': 'a', 'outside/docs/other.txt': 'o', 'outside/made-up.key': 'k', 'files/disk': { to: 'outside/docs' }, 'files/x.pdf': { to: 'outside/made-up.key' } });
    assert.deepEqual(await list(m, ['files/disk/a.pdf', 'files/disk/lost.pdf', 'files/x.pdf']), { entries: { 'files/disk/a.pdf': 'a', 'files/x.pdf': 'LINK' }, missing: ['files/disk', 'files/disk/lost.pdf', 'files/x.pdf'] });
});

test('links that lead inside, in a circle or to nothing', limit, async (t) => {
    const m = make(t, { 'files/in/a.pdf': 'a', 'files/same': { raw: 'in' }, 'files/in/round': { raw: '..' }, 'files/loop': { raw: 'loop' }, 'files/old': { raw: 'nowhere' }, 'outside/c/back': { to: 'outside/c' }, 'files/c': { to: 'outside/c' } });
    assert.deepEqual(await list(m, ['files/same/a.pdf']), { entries: { 'files/in': 'FOLDER', 'files/in/a.pdf': 'a', 'files/in/round': 'LINK', 'files/same': 'LINK', 'files/loop': 'LINK', 'files/old': 'LINK', 'files/c': 'LINK' }, missing: ['files/loop', 'files/old'] });
});

test('a folder that cannot be listed is handed on', limit, async (t) => {
    const m = make(t, {});
    assert.deepEqual(await listFolder({ folder: m.at('none'), name: 'files', used: [], types }), { entries: [{ name: 'files', folder: m.at('none') }], missing: [] });
});

test('usedNames: whole paths at any depth', limit, () => {
    const data = { a: [{ doc: 'files/x/a.pdf' }, { doc: ' /srv/files//x/./b.pdf ' }, 7, null], 'files/key.pdf': 1, t: 'see files/c.pdf', u: 'files/../d.pdf', v: 'files/x/', w: 'files\\x\\e.pdf', z: 'files2/f.pdf' };
    assert.deepEqual([...usedNames(data, ['files', '/srv/files'], 'files')].sort(), ['files/x/a.pdf', 'files/x/b.pdf', 'files/x/e.pdf']);
});

test('the header: there and back', limit, () => {
    assert.equal(toHeader([]), '');
    const header = toHeader(['files/a b.pdf', 'files/ملف.pdf']);
    assert.match(header, /^[\x21-\x7e]+$/);
    assert.deepEqual(fromHeader(header), { count: 2, names: ['files/a b.pdf', 'files/ملف.pdf'] });
    assert.equal(fromHeader(null), null);
    assert.equal(fromHeader('%'), null);
});

test('the header: never longer than 3000, the count stays', limit, () => {
    const header = toHeader(Array.from({ length: 500 }, (_, i) => `files/رقم ${i}.pdf`)), { count, names } = fromHeader(header);
    assert.ok(header.length <= 3000 && header.length > 2900, `${header.length}`);
    assert.equal(count, 500);
    assert.equal(names[0], 'files/رقم 0.pdf');
});

test('the text for the screen', limit, () => {
    assert.equal(noticeText({ count: 2, names: ['a', 'b'] }, 'en'), 'The archive was made, but these are not, or not completely, in it (links that lead out of the folder or to nothing, or data that cannot be read): a, b. Keep a copy of these files yourself.');
    assert.match(noticeText({ count: 5, names: ['a', 'b'] }, 'en'), /: a, b, and 3 more\. Keep/);
    assert.match(noticeText({ count: 5, names: ['a', 'b'] }, 'ar'), /: a، b، و3 أخرى\. احفظ/);
});
