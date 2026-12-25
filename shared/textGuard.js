// Guards against a stored or requested `status` that is not text. No imports.

const isObject = (v) => v !== null && typeof v === 'object';
const hasBadStatus = (o) => Object.hasOwn(o, 'status') && o.status !== undefined && o.status !== null && typeof o.status !== 'string';
const hasId = (o) => typeof o.id === 'string' && o.id !== '';
const asText = () => '[object Object]';

// Calls visit for every object and array in value, using an own list so that deep input cannot overflow the stack.
function walk(value, visit) {
    const list = [value];
    const seen = new Set();
    while (list.length) {
        const item = list.pop();
        if (!isObject(item) || seen.has(item)) continue;
        seen.add(item);
        visit(item);
        for (const child of Object.values(item)) {
            if (isObject(child)) list.push(child);
        }
    }
}

// JSON text, or undefined when there is none (too deep for JSON.stringify); undefined never counts as a match.
const jsonText = (v) => {
    try { return JSON.stringify(v); } catch { return undefined; }
};

export function makeTextSafe(value) {
    walk(value, (o) => {
        if (!Array.isArray(o) && Object.hasOwn(o, 'toString')) {
            Object.defineProperty(o, Symbol.toPrimitive, { value: asText, enumerable: false, configurable: true });
        }
    });
    return value;
}

// True when JSON text may hold a key toString: written plainly, or with any escape that could spell one of its
// letters (\u0050 to \u007f). May say true without such a key; never says false with one.
export function mayHoldToString(text) {
    return /"toString"\s*:/.test(text) || /\\u00[567]/.test(text);
}

export function refusedStatus(body, stored) {
    const bad = [];
    walk(body, (o) => { if (hasBadStatus(o)) bad.push(o); });
    if (!bad.length) return false;

    // What `stored` already holds, collected in one pass. Only bad stored statuses count:
    // a number too large for JSON has the same JSON text as null.
    const pairs = new Set();   // [id, status] of stored objects
    const wholes = new Set();  // whole stored objects
    const byId = bad.some(hasId);
    const byText = !bad.every(hasId);
    walk(stored, (s) => {
        if (!hasBadStatus(s)) return;
        if (byId && typeof s.id === 'string') pairs.add(jsonText([s.id, s.status]));
        if (byText) wholes.add(jsonText(s));
    });
    pairs.delete(undefined);
    wholes.delete(undefined);

    return bad.some((o) => !(hasId(o) ? pairs.has(jsonText([o.id, o.status])) : wholes.has(jsonText(o))));
}

export function statusGate(findStored) {
    return (req, res, next) => {
        if (!['POST', 'PUT', 'PATCH'].includes(req.method)) return next();
        makeTextSafe(req.body);
        let anyBad = false;
        walk(req.body, (o) => { anyBad ||= hasBadStatus(o); });
        if (!anyBad) return next();
        let id = req.path.split('/')[1] ?? '';
        try { id = decodeURIComponent(id); } catch {}
        const stored = id ? findStored(req, id) : undefined;
        if (refusedStatus(req.body, stored)) {
            return res.status(400).json({
                error: 'Refused: a status must be a text value; nothing was changed.',
                errorAr: 'مرفوض: يجب أن تكون الحالة نصًا؛ لم يتغير شيء.',
            });
        }
        return next();
    };
}
