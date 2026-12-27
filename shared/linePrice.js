// Which unit prices a request may send. Nothing here calls Number() on an object or recurses,
// so no parsed JSON value can make it throw.

const MAX_PRICE = 1e12;
const PLAIN_DECIMAL = /^[+-]?(\d+(\.\d*)?|\.\d+)$/;

const isGood = value => {
    if (typeof value === 'string' && !PLAIN_DECIMAL.test(value.trim())) return false;
    if (typeof value !== 'string' && typeof value !== 'number') return false;
    return Number(value) >= 0 && Number(value) <= MAX_PRICE;
};

const isEmpty = value => value === null || (typeof value === 'string' && value.trim() === '');

const storedPrice = line => line?.pricePerUnit ?? line?.unitPrice ?? line?.price;

const hasNoFigure = price => price === undefined || price === null || isEmpty(price)
    || ((typeof price === 'string' || typeof price === 'number') && Number(price) === 0);

function sameJson(a, b) {
    const pairs = [[a, b]];
    while (pairs.length) {
        const [x, y] = pairs.pop();
        if (x === y) continue;
        if (!x || !y || typeof x !== 'object' || typeof y !== 'object') return false;
        const keys = Object.keys(x);
        if (Array.isArray(x) !== Array.isArray(y) || keys.length !== Object.keys(y).length) return false;
        for (const key of keys) {
            if (!Object.hasOwn(y, key)) return false;
            pairs.push([x[key], y[key]]);
        }
    }
    return true;
}

// `line` is the stored line the value would replace, or undefined for a new line.
export function acceptsPrice(sent, line) {
    const stored = storedPrice(line);
    return isGood(sent)
        || sameJson(sent, sent === null ? line?.pricePerUnit : stored)
        || (isEmpty(sent) && hasNoFigure(stored));
}

export const priceRefusal = () => ({
    error: 'Unit price must be a number, 0 or more. Nothing was changed.',
    errorAr: 'يجب أن يكون سعر الوحدة رقمًا، صفرًا أو أكثر. لم يتم تغيير أي شيء.'
});
