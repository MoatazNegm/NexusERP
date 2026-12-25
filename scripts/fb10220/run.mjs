// FB10220 runner: node scripts/fb10220/run.mjs [app folder]. In memory, made-up data only; run it without network.
import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { load } from './load.mjs';
const app = process.argv[2] || path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');
const S = await load(app); const ap = await S.shared('arap.js');
const part = (m) => ({ id: 'c1', description: 'made-up bolt', componentNumber: 'BN1', source: 'PROCUREMENT', quantity: 2, unitCost: 100, taxPercent: 14, supplierId: 's1', supplierName: 'Made Up Co', poNumber: 'PO-1', sendPoId: 'b1', status: 'RECEIVED', inventoryItemId: 'r1', ...m });
const mk = (type, m = {}) => ({ orders: [{ id: 'o1', status: type === 'TRADING' ? 'WAITING_SUPPLIERS' : 'MANUFACTURING', internalOrderNumber: 'ORD-1', customerReferenceNumber: 'CR-1', customerName: 'Made Up Buyer', logs: [], payments: [], items: [{ id: 'i1', productionType: type, quantity: 2, description: 'made-up line', orderNumber: 'LN1', pricePerUnit: 300, hubReceivedQty: 0, components: [part(m)] }] }],
    inventory: [{ id: 'r1', sku: 'BN1', description: 'made-up bolt', quantityInStock: 10, quantityReserved: 5, lastCost: 100 }], suppliers: [{ id: 's1', name: 'Made Up Co' }], supplierPayments: [], customers: [{ id: 'k1', name: 'Made Up Buyer' }], settings: {}, users: [] });
const p = (db) => db.orders[0].items[0].components[0];
const owed = (db) => ap.computePayables({ orders: db.orders, supplierPayments: db.supplierPayments, suppliers: db.suppliers }).total;
const act = async (db, action, payload) => { const before = structuredClone(db); const r = await S.act(db, 'o1', action, payload); if (r.code !== 200) for (const k in before) db[k] = before[k]; return r.code; };
const cancel = (db) => act(db, 'cancel-component-po', { itemId: 'i1', compId: 'c1' });
const deliver = (db, qty, n) => { const i = db.orders[0].items[0]; i.shippedQty = 2; i.dispatchedQty = 2; i.approvedForDispatchQty = 2; return act(db, 'confirm-delivery', { items: [{ itemId: 'i1', qty }], podFilePath: `uploads/pod/pod-1-${n}.pdf` }); };
let pass = 0, total = 0; const failed = [];
const step = async (name, fn) => { total++; const got = []; const want = (label, a, b) => { if (a !== b) got.push(`${label} ${a} want ${b}`); };
    try { await fn(want); } catch (e) { got.push(e.message); } if (got.length) failed.push(`${name}: ${got.join('; ')}`); else pass++; };
const STAGES = ['RECEIVED', 'RESERVED', 'STOCKED'];
await step('1 cancel refused', async (want) => { for (const status of STAGES) for (const type of ['TRADING', 'MANUFACTURING']) { const db = mk(type, { status }); want('code', await cancel(db), 400); want('owed', owed(db), 228); want('status', p(db).status, status); } });
await step('2 batch cancel refused', async (want) => { for (const status of STAGES) { const db = mk('MANUFACTURING', { status }); await act(db, 'cancel-po-batch', { sendPoId: 'b1' }); want('owed', owed(db), 228); want('status', p(db).status, status); } });
await step('3 amend then cancel', async (want) => { for (const status of STAGES) { const db = mk('TRADING', { status }); want('amend', await act(db, 'amend-po-extension', { itemId: 'i1', compId: 'c1' }), 200); want('stored', p(db).receivedQty, 2); want('cancel', await cancel(db), 400); want('owed', owed(db), 228); } });
await step('4 production complete then cancel', async (want) => { const db = mk('MANUFACTURING'); db.orders[0].status = 'MANUFACTURING_COMPLETED'; await act(db, 'void-action', { message: 'made-up' }); want('status', p(db).status, 'Manufactured'); want('stored', p(db).receivedQty, 2); want('cancel', await cancel(db), 400); want('owed', owed(db), 228); });
await step('5 delivery of two units', async (want) => { const db = mk('TRADING'); want('code', await deliver(db, 2, 1), 200); want('on hand', db.inventory[0].quantityInStock, 8); want('reserved', db.inventory[0].quantityReserved, 3); want('owed', owed(db), 228); });
await step('6 delivery in two halves', async (want) => { const db = mk('TRADING'); want('first', await deliver(db, 1, 1), 200); want('on hand', db.inventory[0].quantityInStock, 9); want('second', await deliver(db, 1, 2), 200); want('on hand', db.inventory[0].quantityInStock, 8); want('reserved', db.inventory[0].quantityReserved, 3); want('owed', owed(db), 228); });
await step('7 not delivered still cancels', async (want) => { const db = mk('MANUFACTURING', { status: 'ORDERED' }); want('cancel', await cancel(db), 200); want('owed', owed(db), 0); want('stored', p(db).receivedQty, undefined); });
await step('8 taken from a stock order: nothing written', async (want) => { const db = mk('TRADING', { source: 'CONSUMED', allocatedFromStockOrderId: 'made-up-stock-order' }); await act(db, 'amend-po-extension', { itemId: 'i1', compId: 'c1' }); want('stored', p(db).receivedQty, undefined); });
console.log(`${pass} of ${total} steps passed${failed.length ? '; failed: ' + failed.join(' | ').slice(0, 600) : ''}`);
process.exit(failed.length ? 1 : 0);
