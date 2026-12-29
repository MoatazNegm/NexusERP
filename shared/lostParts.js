// Which guarded stored parts were replaced? The parts are opaque here: `rules` holds the relations between a stored and a sent part.

// Looks for a free sent part for the stored part `from`, moving already paired stored parts to another sent part of theirs where that
// helps. `owner` holds for each sent part the stored part it is paired with, or -1. Sent parts in `seen` are skipped, and the ones
// looked at are added to it. Returns the free sent part, or -1, and in `asker` who asked for each sent part.
const search = (from, options, owner, seen, asker) => {
    const asking = [from];
    for (const was of asking) {
        for (const now of options[was]) {
            if (seen.has(now)) continue;
            seen.add(now);
            asker[now] = was;
            if (owner[now] < 0) return now;
            asking.push(owner[now]);
        }
    }
    return -1;
};

// The largest one to one pairing: { owner, left }, with `left` the stored parts without a sent part.
const pairMost = (options, sentCount) => {
    const owner = new Array(sentCount).fill(-1);
    const given = new Array(options.length).fill(-1); // the sent part of each stored part
    const asker = new Array(sentCount);
    let dead = new Set(); // what a search in vain has seen leads to no free sent part later either
    const left = options.map((_, was) => was).filter((was) => {
        const seen = new Set(dead);
        let now = search(was, options, owner, seen, asker);
        if (now < 0) {
            dead = seen;
            return true;
        }
        while (now >= 0) {
            const by = asker[now], before = given[by];
            owner[now] = by;
            given[by] = now;
            now = before;
        }
        return false;
    });
    return { owner, left };
};

// The pairs that are allowed, by place: `ordinary` and `replacing` hold for each stored part the places of its sent parts.
const pairsOf = (stored, sent, rules) => {
    const guarded = stored.map((was) => Boolean(rules.guarded(was)));
    const marked = sent.map(() => false); // carries the mark of a guarded part, and then only goes with a part whose mark it carries
    const continuation = sent.map(() => false); // a guarded part resent or raised
    const held = sent.map(() => false); // a guarded part could keep it
    const facts = stored.map((was, i) => guarded[i] && sent.map((now, j) => {
        const carried = Boolean(rules.carried(was, now)), continues = Boolean(rules.continues(was, now));
        const keeps = Boolean(rules.keeps(was, now)), stays = Boolean(rules.copy(was, now)) || continues;
        marked[j] ||= carried;
        continuation[j] ||= continues;
        held[j] ||= continues || keeps;
        return { carried, ordinary: stays || keeps, replacing: !stays && Boolean(rules.replaces(was, now)) };
    }));

    const places = (test) => sent.flatMap((now, j) => (test(now, j) ? [j] : []));
    const ordinary = stored.map((was, i) => {
        if (guarded[i]) return places((now, j) => facts[i][j].ordinary && (!marked[j] || facts[i][j].carried));
        const owing = Boolean(rules.owing(was));
        const mayOwn = (j) => !continuation[j] && (!held[j] || owing);
        return places((now, j) => (rules.copy(was, now) || (mayOwn(j) && rules.owns(was, now))) && (!marked[j] || rules.carried(was, now)));
    });
    const replacing = stored.map((was, i) =>
        (guarded[i] ? places((now, j) => facts[i][j].replacing && (!marked[j] || facts[i][j].carried)) : []));
    return { ordinary, replacing };
};

// Returns [storedPart, sentPart] for every guarded stored part that a sent part replaces, or [] when the replacements explain no sent
// part more than the parts that are still there do: then what looks like a replacement was added. Changes nothing.
export function lostParts(stored, sent, rules) {
    const { ordinary, replacing } = pairsOf(stored, sent, rules);
    if (!replacing.some((places) => places.length)) return [];
    const { owner, left } = pairMost(ordinary, sent.length);
    // The pairing can only grow with the replacements if a stored part that is left finds a free sent part through them.
    const all = ordinary.map((places, i) => [...places, ...replacing[i]]);
    const seen = new Set();
    if (!left.some((was) => search(was, all, owner, seen, []) >= 0)) return [];
    return stored.flatMap((was, i) => (replacing[i].length ? [[was, sent[replacing[i][0]]]] : []));
}
