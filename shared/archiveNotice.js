// t267: what is missing in an archive, from the server (a response header) to the screen. Runs in a browser too: no imports.
const LIMIT = 3000;
const encode = (value) => encodeURIComponent(JSON.stringify(value));
const wellFormed = (t) => t.replace(/\p{Surrogate}/gu, '\ufffd'); // only half pairs match: a whole pair is one character

// t293: `onlySandbox`: the archive of a caller without live access, who gets the own sandbox only. It is told also when nothing is missing.
export function toHeader(missing, onlySandbox = false) {
    if (!missing.length && !onlySandbox) return '';
    const count = missing.length, names = [], more = onlySandbox ? { onlySandbox } : {};
    let length = encode({ count, names, ...more }).length;
    for (const one of missing) {
        const name = wellFormed(one);
        length += encode(name).length + (names.length ? encodeURIComponent(',').length : 0);
        if (length > LIMIT) break;
        names.push(name);
    }
    return encode({ count, names, ...more });
}

export function fromHeader(header) {
    if (typeof header !== 'string') return null;
    try {
        const { count, names, onlySandbox } = JSON.parse(decodeURIComponent(header)), only = onlySandbox === true;
        if (!Number.isInteger(count) || count < (only ? 0 : 1) || !Array.isArray(names) || !names.every((n) => typeof n === 'string')) return null;
        return { count, names, ...(only ? { onlySandbox: true } : {}) };
    } catch { return null; }
}

const ARABIC = {
    text: (items) => `تم إنشاء الأرشيف، لكن ما يلي غير موجود فيه أو غير مكتمل (روابط إلى خارج المجلد أو إلى مكان غير موجود، أو بيانات تعذرت قراءتها): ${items}. احفظ هذه الملفات بشكل منفصل.`,
    only: 'يحتوي هذا الأرشيف على بيانات وملفات بيئة الاختبار الخاصة بك فقط، لأن صلاحيتك مقصورة عليها.',
    away: (items) => `ما يلي غير موجود فيه أو غير مكتمل (ملفات خارج بيئة الاختبار الخاصة بك، أو ملفات أو بيانات تعذرت قراءتها أو لم يُعثر عليها فيها): ${items}.`,
    more: (n) => `و${n} أخرى`,
    between: '، ',
};
const ENGLISH = {
    text: (items) => `The archive was made, but these are not, or not completely, in it (links that lead out of the folder or to nothing, or data that cannot be read): ${items}. Keep a copy of these files yourself.`,
    only: 'This archive holds only the data and files of your sandbox, because your access is limited to it.',
    away: (items) => `These are not, or not completely, in it (files outside your sandbox, or files or data that could not be found or read in it): ${items}.`,
    more: (n) => `and ${n} more`,
    between: ', ',
};

export function noticeText({ count, names, onlySandbox }, language) {
    const words = language === 'ar' ? ARABIC : ENGLISH;
    const items = count > names.length ? [...names, words.more(count - names.length)] : names;
    const list = items.join(words.between);
    return onlySandbox ? [words.only, ...(count ? [words.away(list)] : [])].join(' ') : words.text(list);
}
