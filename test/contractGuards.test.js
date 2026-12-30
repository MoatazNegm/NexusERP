// The guards of shared/contractGuards.js (t204): run with `node --test test/contractGuards.test.js`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { linkWriteRefusal, makeDeleteContract } from '../shared/contractGuards.js';
import { trimRef, blanketRootOf } from '../shared/orderMoney.js';

// The margin hold as t193 describes it (a reference frees an order only when it names a stored record), 15 % minimum, short form.
const list = (v) => (Array.isArray(v) ? v : []).filter(Boolean);
const namesRecord = (o, store) => [o.contractId, o.blanketContractId].map(trimRef).filter(Boolean).some(ref => list(store.contracts).some(k => trimRef(k.id) === ref)
    || Boolean(blanketRootOf({ id: o.id, customerName: o.customerName, blanketContractId: ref }, list(store.orders))));
const totals = (o) => list(o.items).reduce((t, i) => [t[0] + i.quantity * i.pricePerUnit, list(i.components).reduce((c, p) => c + p.quantity * p.unitCost, t[1])], [0, 0]);
const sig = (o) => totals(o).join('|');
const isHeld = (store, o) => {
    if (o.blanketOrder || namesRecord(o, store)) return false;
    if (o.marginHoldOpen) return true;
    const [revenue, cost] = totals(o);
    return o.marginReleasedSig !== sig(o) && cost > 0 && (revenue - cost) / cost * 100 < 15;
};

// A store in memory with the writes that ask the guards.
const copy = (v) => JSON.parse(JSON.stringify(v));

const makeApp = (start) => {
    let disk = copy(start), writes = 0, last = null;
    // like the real read: an order under the rule gets its hold noted, and the note stays until a release
    const getDb = () => {
        const db = copy(disk);
        (db.orders || []).forEach(o => { try { if (o && isHeld(db, o)) o.marginHoldOpen = true; } catch { /* broken record */ } });
        last = { db, before: JSON.stringify(db) };
        return db;
    };
    const writeDb = (db) => { disk = copy(db); writes++; return true; };
    const run = (fn, req) => {
        const out = { status: 200, body: undefined };
        const res = { status(s) { out.status = s; return res; }, json(b) { out.body = b; return res; } };
        fn(req, res);
        return out;
    };
    const create = (kind) => (req, res) => {
        const db = getDb();
        if (!Array.isArray(db[kind])) db[kind] = [];
        const next = { id: `${kind}_${db[kind].length + 1}`, ...req.body };
        const refusal = linkWriteRefusal(db, kind, null, next, isHeld);
        if (refusal) return res.status(400).json(refusal);
        db[kind].push(next);
        writeDb(db);
        return res.status(201).json(next);
    };
    const edit = (kind) => (req, res) => {
        const db = getDb();
        const at = (db[kind] || []).findIndex(r => r && r.id === req.params.id);
        if (at === -1) return res.status(404).json({ error: 'Item not found' });
        const next = { ...db[kind][at], ...req.body };
        const refusal = linkWriteRefusal(db, kind, db[kind][at], next, isHeld);
        if (refusal) return res.status(400).json(refusal);
        db[kind][at] = next;
        writeDb(db);
        return res.json(next);
    };
    const remove = makeDeleteContract({ getDb, writeDb, getDbPath: () => 'store' });
    return {
        post: (kind, body) => run(create(kind), { params: {}, body }),
        put: (kind, id, body) => run(edit(kind), { params: { id }, body }),
        deleteContract: (id) => run(remove, { params: { id }, body: {} }),
        // a purchase for the order: 400 while it is held
        buy: (id) => { const db = getDb(); return isHeld(db, db.orders.find(o => o && o.id === id)) ? 400 : 200; },
        // a management release
        release: (id) => {
            const db = getDb(), o = db.orders.find(x => x && x.id === id);
            delete o.marginHoldOpen;
            o.marginReleasedSig = sig(o);
            writeDb(db);
        },
        store: () => copy(disk),
        writes: () => writes,
        // true when the store read by the last request was changed in memory
        lastReadChanged: () => JSON.stringify(last.db) !== last.before
    };
};

const line = (price, cost) => [{ id: 'l1', quantity: 1, pricePerUnit: price, components: [{ id: 'p1', quantity: 1, unitCost: cost }] }];
const order = (extra) => ({ id: 'o1', internalOrderNumber: 'N-1', customerName: 'Customer A', status: 'LOGGED', items: line(110, 100), ...extra });
const store = (orders, contracts = []) => ({ settings: [{ minimumMarginPct: 15 }], customers: [{ id: 'c1', name: 'Customer A' }], contracts, orders });
const freeze = (v) => {
    if (v && typeof v === 'object') { Object.values(v).forEach(freeze); Object.freeze(v); }
    return v;
};
const refused = (r, ...names) => {
    assert.ok(r, 'expected a refusal');
    for (const n of names) { assert.ok(r.error.includes(n)); assert.ok(r.errorAr.includes(n)); }
};

test('every held order is named, by number or id, whatever its status, blanks around the reference ignored', () => {
    const db = freeze(store([
        order({ contractId: ' K-1 ' }),
        order({ id: 'o2', internalOrderNumber: undefined, status: 'REJECTED', blanketContractId: 'K-1' }),
        order({ id: 'o3', internalOrderNumber: 'N-3', contractId: 'K-1', blanketContractId: 'K-1' }),
    ]));
    const r = linkWriteRefusal(db, 'contracts', null, freeze({ id: 'K-1' }), isHeld);
    refused(r, 'N-1', 'o2', 'N-3');
    assert.equal(r.error.split('N-3').length, 2);
});

test('case differs, or nothing held names the record: allowed', () => {
    const db = freeze(store([order({ contractId: 'k-1' }), order({ id: 'o2', items: line(200, 100), contractId: 'K-1' })]));
    assert.equal(linkWriteRefusal(db, 'contracts', null, { id: 'K-1' }, isHeld), null);
});

test('a released order or one that stays held for another reason does not block', () => {
    const app = makeApp(store([order({ contractId: 'K-1' })]));
    app.release('o1');
    assert.equal(app.post('contracts', { id: 'K-1' }).status, 201);
    const stays = () => true;
    assert.equal(linkWriteRefusal(store([order({ contractId: 'K-1' })]), 'contracts', null, { id: 'K-1' }, stays), null);
});

test('renaming a contract to a named id is refused; editing another one is not', () => {
    const app = makeApp(store([order({ contractId: 'K-1' })], [{ id: 'K-2' }]));
    assert.equal(app.put('contracts', 'K-2', { customerName: 'Customer A' }).status, 200);
    assert.equal(app.put('contracts', 'K-2', { id: 'K-1' }).status, 400);
    assert.equal(app.writes(), 1);
});

test('a stored record given as a copy is still replaced, not added', () => {
    const db = freeze(store([order({ contractId: 'K-1' })], [{ id: 'K-2' }]));
    refused(linkWriteRefusal(db, 'contracts', { id: 'K-2' }, { id: 'K-1' }, isHeld), 'N-1');
});

test('a new or edited blanket order that another held order names is refused', () => {
    const blanket = { id: 'b1', internalOrderNumber: 'BL-9', customerName: 'Customer A', status: 'LOGGED', blanketOrder: true, items: [] };
    const app = makeApp(store([order({ blanketContractId: 'BL-9' })]));
    assert.equal(app.post('orders', blanket).status, 400);
    const app2 = makeApp(store([order({ blanketContractId: 'BL-9' }), { ...blanket, status: 'REJECTED' }]));
    assert.equal(app2.put('orders', 'b1', { status: 'LOGGED' }).status, 400);
    assert.equal(app2.put('orders', 'b1', { internalOrderNumber: 'BL-10', status: 'LOGGED' }).status, 200);
});

test('the order being written is not judged itself', () => {
    const app = makeApp(store([order({ contractId: 'free text' })], [{ id: 'K-1' }]));
    assert.equal(app.put('orders', 'o1', { contractId: 'K-1' }).status, 200);
});

test('isHeld throwing, null orders and missing lists', () => {
    const throwsAfter = (s) => { if (s.contracts?.length) throw new Error('broken'); return true; };
    assert.equal(linkWriteRefusal({ orders: [null, order()] }, 'contracts', null, { id: 'K-1' }, throwsAfter), null);
    assert.equal(linkWriteRefusal({ orders: [order()] }, 'contracts', null, { id: 'K-1' }, () => { throw new Error('x'); }), null);
    assert.equal(linkWriteRefusal({}, 'contracts', null, { id: 'K-1' }, isHeld), null);
    assert.equal(linkWriteRefusal({}, 'orders', null, { id: 'x' }, isHeld), null);
    refused(linkWriteRefusal({ orders: [null, order({ contractId: 'K-1' })] }, 'contracts', null, { id: 'K-1' }, isHeld), 'N-1');
});

test('delete: both fields, blanks, any status, counted once, store order, nothing stored', () => {
    const app = makeApp(store([
        null,
        order({ contractId: ' K-1', blanketContractId: 'K-1 ', status: 'REJECTED' }),
        order({ id: 'o2', internalOrderNumber: undefined, blanketContractId: 'K-1' }),
        order({ id: 'o3', internalOrderNumber: 'N-3', contractId: 'k-1' }),
    ], [{ id: 'K-1' }, { id: ' K-1 ' }]));
    for (const id of ['K-1', ' K-1 ']) {
        const r = app.deleteContract(id);
        assert.equal(r.status, 400);
        assert.deepEqual(r.body.linkedOrders, ['N-1', 'o2']);
    }
    assert.equal(app.writes(), 0);
});

test('delete: unknown, unnamed and blank ids', () => {
    const app = makeApp(store([order()], [{ id: 'K-1' }, { id: ' ' }]));
    assert.equal(app.deleteContract('nope').status, 404);
    assert.equal(app.deleteContract('K-1').status, 200);
    assert.equal(app.deleteContract(' ').status, 200);
});

const store1 = (extra) => store([order(extra)]);
test('creating a contract no held order names works', () => {
    const app = makeApp(store1({ contractId: 'free text' }));
    assert.equal(app.buy('o1'), 400);
    assert.equal(app.post('contracts', { id: 'K-1', customerName: 'Customer A' }).status, 201);
    assert.equal(app.buy('o1'), 400);
});

test('creating the contract a held order names is refused and the order stays held', () => {
    const app = makeApp(store1({ contractId: 'K-1' }));
    const r = app.post('contracts', { id: 'K-1', customerName: 'Customer A' });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /N-1/);
    assert.equal(app.buy('o1'), 400);
});

test('a contract named only in blanketContractId cannot be deleted', () => {
    const app = makeApp({ ...store1({ blanketContractId: 'K-1' }), contracts: [{ id: 'K-1' }] });
    assert.equal(app.deleteContract('K-1').status, 400);
});
