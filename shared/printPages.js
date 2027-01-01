// Which strips of a long printed sheet go on which page. All figures are mm. See TASK.md and CONTRACT.md.
const EPS = 0.000001; // allowed for rounding
const MOST_PAGES = 100000; // so that an absurd figure cannot run for ever; the last one then takes the rest

const get = (object, key) => { try { return object[key]; } catch { return undefined; } };
const above0 = (value, other) => (Number.isFinite(value) && value > 0 ? value : other);

// A sorted copy of the usable row ends.
const rowEnds = (rows) => {
    try {
        if (!Array.isArray(rows)) return [];
        return Object.keys(rows).filter((key) => /^\d+$/.test(key)).map((key) => above0(get(rows, key), 0))
            .filter((row) => row > 0).sort((a, b) => a - b);
    } catch { return []; }
};

export const printPages = (input) => {
    const allRows = rowEnds(get(input, 'rows'));
    const page = above0(get(input, 'page'), 297);
    const top = above0(get(input, 'top'), 0);
    const bottom = above0(get(input, 'bottom'), 0);
    const end = above0(get(input, 'end'), allRows[allRows.length - 1] ?? page);
    const rows = allRows.filter((row) => row <= end); // rows beyond the end are not part of the sheet
    const lastRow = rows[rows.length - 1] ?? 0;
    const head = get(input, 'head');
    const headFrom = get(head, 'from');
    const headTo = get(head, 'to');
    const hasHead = Number.isFinite(headFrom) && Number.isFinite(headTo) && headTo > headFrom;

    const pages = [];
    let from = 0;
    let next = 0; // first row not yet passed
    do {
        const strips = [];
        let at = 0;
        if (pages.length > 0) {
            at = top;
            if (hasHead && from >= headTo && lastRow > from) {
                strips.push({ from: headFrom, to: headTo, at });
                at += headTo - headFrom;
            }
        }
        const space = page - bottom - at; // what the margins leave, perhaps nothing
        const room = Math.max(1, space); // the height of a cut when no row end fits in the space
        let to = end;
        if (end - from > space + EPS && pages.length < MOST_PAGES - 1 && from + room > from) {
            while (next < rows.length && rows[next] < end && rows[next] - from <= space + EPS) next += 1;
            if (rows[next - 1] - from > EPS) to = rows[next - 1];
            else if (end - from > room + EPS) to = from + room;
        }
        strips.push({ from, to, at });
        pages.push(strips);
        from = to;
    } while (from < end);
    return pages;
};
