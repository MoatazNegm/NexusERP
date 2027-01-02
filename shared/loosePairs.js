// Which sent part stands for which stored part, for parts without an id. See CONTRACT.md.
// stored, sent: [{ part, line, place }]; checked: the stored parts the caller asks about. Returns Map(stored part -> index in sent).
// This file also runs in a browser: it stands alone and uses only what plain JavaScript has.

const KEY = ['poNumber', 'description'];
const SERVER = ['source', 'status', 'sendPoId', 'allocatedFromStockOrderId', 'allocatedFromStockCompId'];
const TERMS = ['quantity', 'unitCost', 'taxPercent', 'supplierId'];
const FIELDS = [...KEY, ...SERVER, ...TERMS];
const EMPTY = '~';

const isEmpty = (v) => v === undefined || v === null || v === '';

// The text of a value that holds no other values; undefined for the ones that do.
const single = (v) => {
    if (isEmpty(v)) return EMPTY;
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'bigint') return JSON.stringify(String(v));
    if (typeof v !== 'object') return `${typeof v}:${JSON.stringify(String(v))}`;
    if (v instanceof Date) return `date:${v.getTime()}`;
};

// The end of an object or list: what is written there, and which one is left.
class End {
    constructor(of, mark) {
        this.of = of;
        this.mark = mark;
    }
}

// A value as a text: two values are equal when their texts are. Walked with an own stack, so no depth of nesting throws.
const text = (value) => {
    let out = '';
    const open = new Map(); // the objects we are inside of
    // What is still to be written, the next one last: a text as it is, an object or list to walk, or its End.
    const todo = [single(value) ?? value];
    while (todo.length) {
        const v = todo.pop();
        if (typeof v === 'string') {
            out += v;
        } else if (v instanceof End) {
            out += v.mark;
            open.delete(v.of);
        } else if (open.has(v)) {
            out += `@${open.get(v)}`;
        } else {
            open.set(v, open.size);
            if (Array.isArray(v) || v instanceof Set || v instanceof Map) {
                out += `${v.constructor?.name}[`;
                todo.push(new End(v, ']'));
                const items = Array.from(v);
                for (let i = items.length - 1; i >= 0; i--) {
                    todo.push(single(items[i]) ?? items[i]);
                    if (i) todo.push(',');
                }
            } else {
                out += '{';
                todo.push(new End(v, '}'));
                const names = Object.keys(v).sort().filter((name) => !isEmpty(v[name]));
                for (let i = names.length - 1; i >= 0; i--) {
                    const x = v[names[i]];
                    todo.push(single(x) ?? x, `${i ? ',' : ''}${JSON.stringify(names[i])}:`);
                }
            }
        }
    }
    return out;
};

// The texts one entry is compared by: its whole part, its line, its spot, then one for each of FIELDS.
const textsOf = ({ part, line, place }) => {
    const plain = { ...part };
    for (const name of ['source', 'status']) {
        if (typeof plain[name] === 'string') plain[name] = plain[name].trim().toLowerCase();
    }
    const fields = FIELDS.map((name) => text(plain[name]));
    return [text(plain), JSON.stringify(line), JSON.stringify([line, place]), ...fields];
};

// A small number for each text, the same one for equal texts. It stands for the text in Map keys: a long text is never a
// key itself, as V8 hashes a text of more than 16383 characters by its length alone. Equal texts are found by sorting and
// comparing in full, without a hash of our own, so no made-up texts can make this slow.
const numbersOf = (texts) => {
    const order = texts.map((_, i) => i).sort((i, j) => (texts[i] === texts[j] ? 0 : texts[i] < texts[j] ? -1 : 1));
    const numbers = [];
    let number = 0;
    order.forEach((i, k) => {
        if (k && texts[i] !== texts[order[k - 1]]) number++;
        numbers[i] = number;
    });
    return numbers;
};

// What one part is compared by: its key, one text for each of the three steps, its line and its spot. All of them are
// short: they are made of the numbers of the texts that textsOf gives.
const describe = (part, [whole, line, spot, ...fields]) => {
    const first = (count) => fields.slice(0, count).join('|');
    return {
        part,
        key: first(KEY.length),
        steps: [whole, first(FIELDS.length), first(KEY.length + SERVER.length)],
        spot,
        line,
    };
};

// Both lists are numbered together, so equal texts get equal numbers.
const describeAll = (entries) => {
    const rows = entries.map(textsOf);
    const numbers = numbersOf(rows.flat());
    let at = 0;
    return entries.map(({ part }, i) => describe(part, numbers.slice(at, (at += rows[i].length))));
};

// Same line and place, then same line, then any line.
const ROUNDS = [(e) => e.spot, (e) => e.line, () => ''];

export const pairLooseParts = (stored, sent, checked) => {
    const out = new Map(), used = new Set();
    const all = describeAll([...stored, ...sent]);
    const from = all.slice(0, stored.length), to = all.slice(stored.length);

    // One round: each of `parts` that has no partner takes the first free sent part with the same bucket name.
    const round = (parts, name) => {
        const buckets = new Map();
        to.forEach((e, i) => {
            if (used.has(i)) return;
            const id = name(e);
            if (!buckets.has(id)) buckets.set(id, { list: [], next: 0 });
            buckets.get(id).list.push(i);
        });
        for (const e of parts) {
            const bucket = !out.has(e.part) && buckets.get(name(e));
            if (!bucket || bucket.next >= bucket.list.length) continue;
            const i = bucket.list[bucket.next++];
            used.add(i);
            out.set(e.part, i);
        }
    };

    for (let step = 0; step < 3; step++) {
        for (const at of ROUNDS) round(from, (e) => `${e.steps[step]}\n${at(e)}`);
    }

    // What is left: only the checked parts, by the key alone.
    const byPart = new Map(from.map((e) => [e.part, e]));
    const asked = checked.map((p) => byPart.get(p)).filter(Boolean);
    for (const at of ROUNDS) round(asked, (e) => `${e.key}\n${at(e)}`);
    return out;
};
