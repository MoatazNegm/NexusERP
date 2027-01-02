// FB14750 (t272, details hidden on the simpler screens): the made-up data of FB14600 and a few orders more; node seed.mjs <db.json> <schema version>.
import fs from 'node:fs'; import { makeDb, order, day } from '../fb14600/seed.mjs';
const db = makeDb(Number(process.argv[3])), made = { productionType: 'MANUFACTURING' };
db.orders.push(
  order('full', { status: 'INVOICED', invoiceNumber: 'TAX-777', payments: [{ id: 'pay_full', amount: 321, date: day(3) + 'T10:00:00.000Z', memo: '', user: 'fin2' }] }),
  order('held', { status: 'IN_HOLD', statusBeforeHold: 'LOGGED', holdReason: 'Waiting for the bank letter', holdKind: 'strategic' }),
  order('loss', { status: 'NEGATIVE_MARGIN' }, { m: { ...made, components: [{ id: 'c_loss', componentNumber: 'N-loss', description: 'dear part', quantity: 10, unit: 'pcs', unitCost: 500, taxPercent: 14, source: 'PROCUREMENT', status: 'NEW', receivedQty: 0 }] } }),
  order('over', { status: 'HUB_RELEASED' }, { m: { manufacturedQty: 10, hubReceivedQty: 10, approvedForDispatchQty: 10 } }), // released for 1,140.00, nothing paid
  order('asked', { einvoiceRequested: true }), order('nowallet', { customerName: 'Customer Not On File' }),
  order('crew', { status: 'WAITING_SUPPLIERS' }, { m: { productionType: 'OUTSOURCING', components: [{ id: 'c_crew', componentNumber: 'N-crew', description: 'made-up crew', quantity: 1, unit: 'pcs', unitCost: 50, taxPercent: 14, source: 'PROCUREMENT', status: 'PENDING_OFFER', contractDuration: '3 months', scopeOfWork: 'made-up crew', receivedQty: 0 }] } }));
// for the warnings: a customer in debt on a project, a voided payment, a payment to a supplier without a PO, a stock order not ordered yet
db.customers.push({ id: 'k2', name: 'Customer Owing', logs: [] });
db.orders.push(order('void', { voidedPayments: [{ amount: 75, date: day(4) + 'T10:00:00.000Z', receiptNumber: 'RCP-75', voidedAt: day(2) + 'T10:00:00.000Z', reason: 'typed twice', user: 'fin2' }] }),
  order('stk', { customerName: 'Internal Stock', customerReferenceNumber: 'STOCK-2', isStockOrder: true }, { m: { ...made, components: [{ id: 'c_stk', componentNumber: 'N-stk', description: 'bolt', quantity: 10, unit: 'pcs', unitCost: 50, taxPercent: 14, source: 'PROCUREMENT', status: 'NEW', receivedQty: 0 }] } }));
// a running contract with one invoice 30 days late and one not due yet, 100.00 paid; a running contract counts as invoiced in full: 1,140.00 - 100.00 = 1,040.00 owed (o_done of FB14600: fulfilled, 100.00 owed)
const two = db.orders.find(o => o.id === 'o_two'), runs = JSON.parse(JSON.stringify(two).replace(/\b(o_|i_|v_|INT-|REF-|INV-)two/g, '$1runs').replace(/pay_f\b/g, 'pay_runs'));
Object.assign(runs, { status: 'RUNNING_OUTSOURCING_CONTRACT', logs: [{ timestamp: new Date().toISOString(), message: 'step', status: 'RUNNING_OUTSOURCING_CONTRACT', user: 'u' }] }); runs.items[0].productionType = 'OUTSOURCING'; db.orders.push(runs);
db.supplierPayments.push({ id: 'sp_free', supplierId: 's30', amount: 40, date: day(3), unallocatedAdvance: 40, allocations: [] });
db.inventory.push({ id: 'n1', sku: 'SKU-1', description: 'free bolt', category: 'Raw', unit: 'pcs', quantityInStock: 5, quantityReserved: 0, lastCost: 25, location: 'A1', logs: [] });
fs.writeFileSync(process.argv[2], JSON.stringify(db, null, 1));
