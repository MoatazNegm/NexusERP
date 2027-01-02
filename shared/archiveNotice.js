// t267: what is missing in an archive, from the server (a response header) to the screen. Runs in a browser too: no imports.
const LIMIT = 3000;
const encode = (value) => encodeURIComponent(JSON.stringify(value));
const wellFormed = (t) => t.replace(/\p{Surrogate}/gu, '\ufffd'); // only half pairs match: a whole pair is one character

export function toHeader(missing) {
    if (!missing.length) return '';
    const count = missing.length, names = [];
    let length = encode({ count, names }).length;
    for (const one of missing) {
        const name = wellFormed(one);
        length += encode(name).length + (names.length ? encodeURIComponent(',').length : 0);
        if (length > LIMIT) break;
        names.push(name);
    }
    return encode({ count, names });
}

export function fromHeader(header) {
    if (typeof header !== 'string') return null;
    try {
        const { count, names } = JSON.parse(decodeURIComponent(header));
        if (!Number.isInteger(count) || count <= 0 || !Array.isArray(names) || !names.every((n) => typeof n === 'string')) return null;
        return { count, names };
    } catch { return null; }
}

const ARABIC = {
    text: (items) => `تم إنشاء الأرشيف، لكن ما يلي غير موجود فيه أو غير مكتمل (روابط إلى خارج المجلد أو إلى مكان غير موجود، أو بيانات تعذرت قراءتها): ${items}. احفظ هذه الملفات بشكل منفصل.`,
    more: (n) => `و${n} أخرى`,
    between: '، ',
};
const ENGLISH = {
    text: (items) => `The archive was made, but these are not, or not completely, in it (links that lead out of the folder or to nothing, or data that cannot be read): ${items}. Keep a copy of these files yourself.`,
    more: (n) => `and ${n} more`,
    between: ', ',
};

export function noticeText({ count, names }, language) {
    const words = language === 'ar' ? ARABIC : ENGLISH;
    const items = count > names.length ? [...names, words.more(count - names.length)] : names;
    return words.text(items.join(words.between));
}
