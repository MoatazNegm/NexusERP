// Put into the app's test/ folder. The full validation's cases z3, z5, z6, nsDesc and the taken-out part, with the real supplierOwed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dropSupplierOnOutsourcing as drop } from '../shared/outsourceSupplier.js';

const B = (x = {}) => ({ id: 'c', quantity: 1, unit: 'pcs', unitCost: 100, taxPercent: 14, source: 'PROCUREMENT', supplierId: 's1', supplierName: 'One', description: 'nut', status: 'ORDERED', poNumber: 'PO', ...x });
const noPo = (x) => { const p = B(x); delete p.poNumber; if (p.status === undefined) delete p.status; return p; };
const due = noPo({ status: undefined }), asked = noPo({ status: 'RFP_SENT', description: 'x' }), awarded = noPo({ status: 'AWARDED', description: 'x' }), open = noPo({ status: 'PENDING_OFFER', description: 'y' });
const edited = { ...due, description: 'new text', quantity: 2, unitCost: 110 };
const cases = {
  'z3 owed part edited beside an RFP_SENT part': [[due, asked], [edited, asked], ['s1', 's1']],
  'z3 with AWARDED': [[due, awarded], [edited, awarded], ['s1', 's1']],
  'z5 owed part edited beside a part not bought': [[due, open], [edited, open], ['s1', null]],
  'z6 three parts': [[due, awarded, open], [edited, awarded, open], ['s1', 's1', null]],
  'nsDesc a copy added while the owed part is renamed': [[due, asked], [{ ...due, status: 'PENDING_OFFER' }, { ...due, description: 'new text' }, asked], [null, 's1', 's1']],
  'RFP_SENT part taken out': [[asked, open], [open], [null]],
  'AWARDED part taken out': [[awarded, open], [open], [null]],
};
for (const [name, [stored, sent, want]] of Object.entries(cases)) for (const ids of [true, false]) for (const apart of [false, true]) {
  test(`${name}, ${ids ? 'one id' : 'no ids'}, stored order ${apart ? 'a copy' : 'itself'}`, () => {
    const strip = (list) => list.map((p) => { const q = { ...p }; if (!ids) delete q.id; return q; });
    const order = (type, list) => ({ id: 'o', status: 'WAITING_SUPPLIERS', items: [{ id: 'l', productionType: type, quantity: 1, components: strip(list) }] });
    const before = order('MANUFACTURING', stored), after = order('OUTSOURCING', sent);
    drop(before.items[0], after.items[0], apart ? structuredClone(before) : before, after);
    assert.deepEqual(after.items[0].components.map((p) => p.supplierId ?? null), want);
  });
}
