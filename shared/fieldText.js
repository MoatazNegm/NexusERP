// Field value rules. See CONTRACT.md. No other imports than ./textGuard.js.
import { makeTextSafe } from './textGuard.js';

const HEAD_FIELDS = ['customerName', 'customerReferenceNumber', 'internalOrderNumber'];
const PART_FIELDS = ['unit', 'supplierName', 'supplierId', 'poNumber', 'componentNumber', 'description', 'source'];
// "/<id>" or "/<id>/items/<lineId>", with one optional "/" at the end.
const RECORD_PATH = /^\/([^/]+)(?:\/items\/([^/]+))?\/?$/i;

const isObject = (v) => v !== null && typeof v === 'object';
const listOf = (v) => (Array.isArray(v) ? v : []);
const isHeadText = (v) => typeof v === 'string';
const isPartText = (v) => typeof v === 'string' || Number.isFinite(v);

function decodeId(text) {
    try {
        return decodeURIComponent(text);
    } catch {
        return text;
    }
}

// True when both values have the same JSON. Uses an own list, so that a very deep value cannot overflow the stack.
function sameJson(left, right) {
    const list = [[left, right]];
    while (list.length) {
        const [a, b] = list.pop();
        if (a === b) continue;
        if (!isObject(a) || !isObject(b) || Array.isArray(a) !== Array.isArray(b)) return false;
        const keys = Object.keys(a);
        const otherKeys = Object.keys(b);
        if (keys.length !== otherKeys.length || keys.some((key, i) => key !== otherKeys[i])) return false;
        for (const key of keys) list.push([a[key], b[key]]);
    }
    return true;
}

// The first field of entry that is given, is not text and is not what one of the stored entries already holds.
function firstBadField(entry, fields, isText, storedEntries) {
    return fields.find((field) => {
        const value = entry[field];
        if (value === undefined || value === null || isText(value)) return false;
        return !storedEntries.some((stored) => isObject(stored) && sameJson(value, stored[field]));
    });
}

function badPartField(parts, record, lineId) {
    const line = listOf(record?.items).find((item) => isObject(item) && item.id === lineId);
    const storedParts = listOf(line?.components).filter(isObject);
    for (const part of parts) {
        if (!isObject(part)) continue;
        const hasId = part.id !== undefined && part.id !== null;
        const same = hasId ? storedParts.filter((stored) => stored.id === part.id) : [];
        const field = firstBadField(part, PART_FIELDS, isPartText, same);
        if (field) return field;
    }
    return undefined;
}

// The name of the first field of the request that must be refused, or undefined.
function badField(req, findStored) {
    const { method, path, body } = req;
    if (!isObject(body)) return undefined;
    if (method === 'POST' && path === '/') return firstBadField(body, HEAD_FIELDS, isHeadText, []);
    const match = method === 'PUT' ? RECORD_PATH.exec(path) : null;
    if (!match) return undefined;
    const id = decodeId(match[1]);
    if (match[2] === undefined) return firstBadField(body, HEAD_FIELDS, isHeadText, [findStored(req, id)]);
    return badPartField(listOf(body.components), findStored(req, id), decodeId(match[2]));
}

// Request gate, mounted in front of the record routes.
export function fieldTextGate(findStored) {
    return (req, res, next) => {
        const field = badField(req, findStored);
        if (!field) return next();
        return res.status(400).json({
            error: `Refused: ${field} must be a text value; nothing was changed.`,
            errorAr: `مرفوض: يجب أن تكون قيمة الحقل ${field} نصًا؛ لم يتغير شيء.`,
        });
    };
}

// The copy of a record taken before a write changes it. Every value in it can be turned into text.
export function jsonCopy(record) {
    return makeTextSafe(JSON.parse(JSON.stringify(record)));
}

// The next free internal number for a new record.
export function nextInternalNumber(records) {
    const maxNum = records.reduce((max, o) => {
        const number = typeof o.internalOrderNumber === 'string' ? o.internalOrderNumber : '';
        const match = number.match(/INT-2024-(\d{4,})/);
        return match ? Math.max(max, parseInt(match[1], 10)) : max;
    }, 0);
    return `INT-2024-${String(maxNum + 1).padStart(4, '0')}`;
}
