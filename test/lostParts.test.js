import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lostParts } from '../shared/lostParts.js';

// A small world: stored parts are { id, guarded, owing }, and `relations` lists as 'G.u' which pairs each rule is true for.
const RELATIONS = ['copy', 'continues', 'carried', 'keeps', 'owns', 'replaces'];
const world = (parts, sentIds, relations) => {
    const stored = Object.entries(parts).map(([id, kind]) => ({ id, guarded: kind === 'guarded', owing: kind === 'owing' }));
    const sent = sentIds.map((id) => ({ id }));
    const rules = { guarded: (was) => was.guarded, owing: (was) => was.owing };
    for (const name of RELATIONS) {
        const pairs = new Set(relations[name] ?? []);
        if (name === 'continues') for (const pair of relations.copy ?? []) pairs.add(pair);
        rules[name] = (was, now) => pairs.has(`${was.id}.${now.id}`);
    }
    return { stored, sent, rules };
};
const orders = (items) => (items.length < 2 ? [items] :
    items.flatMap((item, i) => orders([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest])));
// The ids of the reported stored parts, the same in every order of both lists.
const reported = ({ stored, sent, rules }) => {
    const answers = new Set();
    for (const s of orders(stored)) {
        for (const n of orders(sent)) {
            const pairs = lostParts(s, n, rules);
            assert.deepEqual(pairs.map(([was]) => was), s.filter((was) => pairs.some((pair) => pair[0] === was)), 'in the order of stored');
            for (const [was, now] of pairs) assert.ok(n.includes(now) && rules.guarded(was) && rules.replaces(was, now));
            answers.add(pairs.map(([was]) => was.id).sort().join());
        }
    }
    assert.equal(answers.size, 1, [...answers].join(' / '));
    return [...answers][0];
};
const check = (name, wanted, ...given) => test(name, () => assert.equal(reported(world(...given)), wanted));

test('empty lists', () => {
    const { stored, sent, rules } = world({ G: 'guarded' }, ['y'], { replaces: ['G.y'] });
    assert.deepEqual(lostParts([], [], rules), []);
    assert.deepEqual(lostParts(stored, [], rules), []);
    assert.deepEqual(lostParts([], sent, rules), []);
    assert.deepEqual(lostParts(stored, sent, rules), [[stored[0], sent[0]]]);
});

check('both kept by price', '', { A: 'guarded', B: 'guarded' }, ['x', 'y'], { keeps: ['A.x', 'B.x', 'B.y'] });
check('a copy and an addition', '', { A: 'guarded' }, ['x', 'y'], { copy: ['A.x'], replaces: ['A.y'] });
for (const how of ['copy', 'continues', 'keeps']) {
    check(`a part that owes nothing does not take what a guarded one ${how}`, '', { G: 'guarded', P: 'plain' }, ['u', 'y'],
        { [how]: ['G.u'], owns: ['P.u'], replaces: ['G.y'] });
}
check('a part that owes may take what a guarded one keeps', 'G', { G: 'guarded', P: 'owing' }, ['u', 'y'],
    { keeps: ['G.u'], owns: ['P.u'], replaces: ['G.y'] });
check('a part that owes may not take a continuation', '', { G: 'guarded', P: 'owing' }, ['u', 'y'],
    { continues: ['G.u'], owns: ['P.u'], replaces: ['G.y'] });
check('a copy of a plain part counts for it', 'A', { A: 'guarded', P: 'plain' }, ['x', 'y'], { copy: ['A.x', 'P.x'], replaces: ['A.y'] });
check('every replaced part is reported, also one that could be paired otherwise', 'G,H', { G: 'guarded', H: 'guarded', P: 'plain' },
    ['x', 'y', 'z'], { keeps: ['G.x', 'H.x'], owns: ['P.y', 'P.z'], replaces: ['G.y', 'G.z', 'H.z'] });
check('look-alikes: one sent part never stands for two', 'A,B', { A: 'guarded', B: 'guarded' }, ['x', 'y'],
    { copy: ['A.x', 'B.x'], replaces: ['A.y', 'B.y'] });

check('a marked sent part does not stand for a part without its mark', 'G', { G: 'guarded', H: 'guarded' }, ['u', 'y'],
    { carried: ['H.u'], keeps: ['G.u', 'H.u'], replaces: ['G.y'] });
check('a marked sent part is no replacement of a part without its mark', '', { G: 'guarded', H: 'guarded' }, ['u'],
    { carried: ['H.u'], replaces: ['G.u'] });
check('a marked sent part may replace the part whose mark it carries', 'G', { G: 'guarded' }, ['u'], { carried: ['G.u'], replaces: ['G.u'] });
check('a plain part takes a marked sent part only with its mark', '', { G: 'guarded', H: 'guarded', P: 'plain' }, ['u'],
    { carried: ['H.u', 'P.u'], owns: ['P.u'], replaces: ['G.u'] });
check('the mark of a plain part alone does not count', 'G', { G: 'guarded', P: 'plain' }, ['u'], { carried: ['P.u'], replaces: ['G.u'] });
check('a copy or a continuation is no replacement', '', { G: 'guarded', H: 'guarded' }, ['u', 'v'],
    { copy: ['G.u'], continues: ['H.v'], replaces: ['G.u', 'H.v'] });

// By the text of the rule: the maxima by trying every pairing.
const byTrying = ({ stored, sent, rules: r }) => {
    const guarded = stored.filter((was) => r.guarded(was));
    const some = (name, now) => guarded.some((g) => r[name](g, now));
    const allowed = (was, now) => !some('carried', now) || r.carried(was, now);
    const ordinary = (was, now) => allowed(was, now) && (r.guarded(was) ? r.copy(was, now) || r.continues(was, now) || r.keeps(was, now) :
        r.copy(was, now) || (r.owns(was, now) && !some('continues', now) && (!some('keeps', now) || r.owing(was))));
    const replacing = (was, now) => allowed(was, now) && r.guarded(was) && r.replaces(was, now) && !r.copy(was, now) && !r.continues(was, now);
    const most = (ok, i = 0, used = []) => (i === stored.length ? 0 : Math.max(most(ok, i + 1, used),
        ...sent.filter((now) => !used.includes(now) && ok(stored[i], now)).map((now) => 1 + most(ok, i + 1, [...used, now]))));
    if (most((was, now) => ordinary(was, now) || replacing(was, now)) === most(ordinary)) return '';
    return guarded.filter((was) => sent.some((now) => replacing(was, now))).map((was) => was.id).sort().join();
};
const random = (seed) => () => { // mulberry32
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
test('small random cases agree with trying every pairing, in any order', () => {
    const next = random(127);
    const seen = { none: 0, some: 0 };
    for (let round = 0; round < 6000; round += 1) {
        const kinds = ['guarded', 'guarded', 'plain', 'owing'];
        const parts = Object.fromEntries(['A', 'B', 'C', 'D'].slice(0, 1 + Math.floor(next() * 4)).map((id) => [id, kinds[Math.floor(next() * 4)]]));
        const sentIds = ['u', 'v', 'w', 'x'].slice(0, 1 + Math.floor(next() * 4));
        const density = { copy: 0.1, continues: 0.1, carried: 0.1, keeps: 0.25, owns: 0.4, replaces: 0.4 };
        const relations = Object.fromEntries(RELATIONS.map((name) => [name,
            Object.keys(parts).flatMap((was) => sentIds.map((now) => `${was}.${now}`)).filter(() => next() < density[name])]));
        relations.replaces = relations.replaces.filter((pair) => !relations.keeps.includes(pair));
        const given = world(parts, sentIds, relations);
        const wanted = byTrying(given);
        seen[wanted ? 'some' : 'none'] += 1;
        const shuffle = (items) => items.map((item) => [next(), item]).sort((a, b) => a[0] - b[0]).map((pair) => pair[1]);
        for (let turn = 0; turn < 3; turn += 1) {
            const pairs = lostParts(shuffle(given.stored), shuffle(given.sent), given.rules);
            assert.equal(pairs.map(([was]) => was.id).sort().join(), wanted, JSON.stringify({ parts, sentIds, relations }));
        }
    }
    assert.ok(seen.none > 500 && seen.some > 500, JSON.stringify(seen));
});

test('600 by 600 with many relations true: quick, and each relation asked once for a pair', () => {
    const stored = Array.from({ length: 600 }, (_, i) => ({ i, guarded: i % 3 > 0 }));
    const sent = Array.from({ length: 600 }, (_, j) => ({ j }));
    const asked = {};
    const ask = (name, answer) => (was, now) => { asked[name] = (asked[name] ?? 0) + 1; return answer(was, now); };
    const rules = {
        guarded: (was) => was.guarded,
        owing: () => true,
        copy: ask('copy', () => false),
        continues: ask('continues', () => false),
        carried: ask('carried', () => false),
        keeps: ask('keeps', (was, now) => now.j < 300 + was.i / 6),
        owns: ask('owns', (was, now) => now.j < 500),
        replaces: ask('replaces', (was, now) => now.j >= 300 + was.i / 6),
    };
    const start = Date.now();
    const pairs = lostParts(stored, sent, rules);
    assert.ok(Date.now() - start < 3000);
    assert.equal(pairs.length, 400);
    for (const [name, count] of Object.entries(asked)) assert.ok(count <= 360000, `${name}: ${count}`);
});

test('nothing is changed', () => {
    const { stored, sent, rules } = world({ G: 'guarded', P: 'plain' }, ['x', 'y'], { copy: ['G.x', 'P.x'], replaces: ['G.y'] });
    const all = [stored, sent, ...stored, ...sent, rules].map(Object.freeze);
    assert.equal(all.length, 7);
    assert.equal(lostParts(stored, sent, rules).length, 1);
});
