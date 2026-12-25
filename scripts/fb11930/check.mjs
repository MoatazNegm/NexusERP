import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const g = await import(pathToFileURL(process.argv[2]).href);
let failed = 0;
const step = (name, fn) => {
  try { fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`); }
};
const odd = () => ({ toString: 1 });
const order = () => ({ id: 'o1', status: odd(), items: [{ id: 'i1', status: true, components: [{ id: 'c1', status: [odd()] }] }] });

step('A odd status on order, item and component is a dash', () => {
  const [r] = g.guardReply(['orders'], [order()]);
  assert.deepEqual([r.status, r.items[0].status, r.items[0].components[0].status], ['-', '-', '-']);
});
step('B number is digits; text, empty and null stay', () => {
  const r = g.guardReply(['orders', 'o2'], { id: 'o2', status: 7, items: [{ id: 'a', status: '' }, { id: 'b', status: null }, { id: 'c', status: 'X' }] });
  assert.deepEqual([r.status, ...r.items.map(i => i.status)], ['7', '', null, 'X']);
});
step('C part history rows', () => {
  const rows = g.guardReply(['procurement', 'history'], [{ status: odd(), orderStatus: 'LOGGED' }, {}]);
  assert.equal(rows[0].status, '-');
  assert.equal(rows[0].orderStatus, 'LOGGED');
  assert.ok(!('status' in rows[1]));
});
step('D unchanged order save sends the stored values; a changed status is sent', () => {
  const shown = g.guardReply(['orders', 'o1'], order());
  const back = JSON.parse(g.guardSave(['orders', 'o1'], JSON.stringify(shown)));
  assert.deepEqual([back.status, back.items[0].status, back.items[0].components[0].status], [odd(), true, [odd()]]);
  shown.status = 'FULFILLED';
  assert.equal(JSON.parse(g.guardSave(['orders', 'o1'], JSON.stringify(shown))).status, 'FULFILLED');
});
step('E unchanged component edit leaves the status out', () => {
  g.guardReply(['orders', 'o1'], order());
  const body = JSON.stringify({ action: 'update-component', payload: { itemId: 'i1', compId: 'c1', updates: { status: '-', quantity: 2 } } });
  assert.deepEqual(JSON.parse(g.guardComponentEdit('o1', body)).payload.updates, { quantity: 2 });
});
step('F orderStatus of other records is shown safe and saved back as stored', () => {
  for (const collection of ['ledger', 'contracts', 'customers']) {
    const shown = g.guardReply([collection], [{ id: 'r1', orderStatus: odd(), status: true }])[0];
    assert.equal(shown.orderStatus, '-');
    const back = JSON.parse(g.guardSave([collection, 'r1'], JSON.stringify(shown)));
    assert.deepEqual(back.orderStatus, odd());
    assert.equal(back.status, true);
  }
});
step('G status of other collections and other addresses is not touched', () => {
  for (const parts of [['suppliers'], ['inventory'], ['ledger'], ['procurement', 'other']]) {
    assert.deepEqual(g.guardReply(parts, [{ id: 'z', status: { a: 1 } }])[0].status, { a: 1 });
  }
});
step('H dash badge exists and is not listed', () => {
  assert.equal(g.STATUS_CONFIG['-'].label, '-');
  assert.ok(!Object.keys(g.STATUS_CONFIG).includes('-'));
  assert.ok(Object.keys(g.STATUS_CONFIG).includes('LOGGED'));
});

console.log(failed ? `${failed} FAILED` : 'ALL OK');
process.exit(failed ? 1 : 0);
