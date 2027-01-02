import test from 'node:test';
import assert from 'node:assert/strict';
import { fromHeader, noticeText, toHeader } from '../shared/archiveNotice.js';

// t293: the notice of an archive that holds the own sandbox only
test('the header with onlySandbox: told also when nothing is missing', () => {
    assert.equal(toHeader([]), '');
    assert.deepEqual(fromHeader(toHeader([], true)), { count: 0, names: [], onlySandbox: true });
    assert.deepEqual(fromHeader(toHeader(['uploads/عربي.pdf'], true)), { count: 1, names: ['uploads/عربي.pdf'], onlySandbox: true });
    assert.deepEqual(fromHeader(toHeader(['a'])), { count: 1, names: ['a'] });
});
test('the header with onlySandbox: never longer than 3000', () => {
    for (const one of ['a', 'ab', 'abc', 'رقم']) {
        const header = toHeader(Array.from({ length: 900 }, (_, i) => one + i), true), got = fromHeader(header);
        assert.ok(header.length <= 3000 && header.length > 2900, `${header.length}`);
        assert.equal(got.count, 900);
    }
});
test('fromHeader: only the mark itself lets a count of 0 pass', () => {
    for (const bad of [{ count: 0, names: [] }, { count: 0, names: [], onlySandbox: 'yes' }, { count: -1, names: [], onlySandbox: true }, { names: [], onlySandbox: true }]) assert.equal(fromHeader(encodeURIComponent(JSON.stringify(bad))), null);
});
test('the text with onlySandbox, English and Arabic', () => {
    const only = { count: 0, names: [], onlySandbox: true }, more = { count: 3, names: ['a', 'b'], onlySandbox: true };
    assert.equal(noticeText(only, 'en'), 'This archive holds only the data and files of your sandbox, because your access is limited to it.');
    assert.match(noticeText(more, 'en'), /limited to it\. These are not, .*files outside your sandbox.*: a, b, and 1 more\.$/);
    assert.match(noticeText(only, 'ar'), /^يحتوي هذا الأرشيف على بيانات وملفات بيئة الاختبار الخاصة بك فقط[^:]*\.$/);
    assert.match(noticeText(more, 'ar'), /: a، b، و1 أخرى\.$/);
});
