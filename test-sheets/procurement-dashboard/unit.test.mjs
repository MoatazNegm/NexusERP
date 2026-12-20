// Unit tests of shared/procurementDashboard.js (pure logic). Run: node --test test-sheets/procurement-dashboard/unit.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  compSlaState, slaLimitHrs, compMatchesProcFilter, procFilterIsEmpty, summarizeTrack, topSuppliersByOpenValue,
  buildActionQueue, contractEndDate, contractDaysLeft, isContractExpiring, formatHours, PURCHASE_STAGES, OUTSOURCING_STAGES,
} from '../../shared/procurementDashboard.js';

const require = createRequire(import.meta.url);
const { build, T0_MS, THRESHOLDS } = require('./seed.cjs');

const S = THRESHOLDS;
const hAgo = (h) => new Date(T0_MS - h * 3600000).toISOString();
const linesOf = (db, pred) => db.orders
  .filter((o) => !['LOGGED', 'TECHNICAL_REVIEW', 'REJECTED', 'FULFILLED'].includes(o.status))
  .flatMap((o) => o.items.filter(pred).flatMap((i) => (i.components || []).map((c) => ({ item: i, comp: c, order: o }))));
const db = build();
const purchases = linesOf(db, (i) => i.productionType !== 'OUTSOURCING');
const outsourcing = linesOf(db, (i) => i.productionType === 'OUTSOURCING');

test('PD-U01 SLA limit per status comes from the settings; contract and received statuses have none', () => {
  assert.equal(slaLimitHrs('PENDING_OFFER', S), 2);
  assert.equal(slaLimitHrs('RFP_SENT', S), 24);
  assert.equal(slaLimitHrs('AWARDED', S), 1); // the PO must be issued within issuePoLimitHrs, as the order-card badge does
  assert.equal(slaLimitHrs('ORDERED', S), 72);
  for (const st of ['RUNNING_CONTRACT', 'WAITING_CONTRACT_START', 'RECEIVED', 'STOCKED', 'CANCELLED', undefined]) assert.equal(slaLimitHrs(st, S), 0, String(st));
  assert.equal(slaLimitHrs('PENDING_OFFER', {}), 0, 'a missing setting is no SLA, not a crash');
  assert.equal(slaLimitHrs('PENDING_OFFER', null), 0);
});

test('PD-U02 SLA state boundaries: ok, risk at 25% left, overdue past the limit', () => {
  const st = (status, h) => compSlaState({ status, statusUpdatedAt: hAgo(h) }, S, T0_MS).state;
  assert.equal(st('PENDING_OFFER', 0), 'ok');
  assert.equal(st('PENDING_OFFER', 1.49), 'ok');
  assert.equal(st('PENDING_OFFER', 1.5), 'risk');   // exactly 25% left
  assert.equal(st('PENDING_OFFER', 1.99), 'risk');
  assert.equal(st('PENDING_OFFER', 2), 'risk');     // exactly at the limit: not yet past it
  assert.equal(st('PENDING_OFFER', 2.01), 'overdue');
  assert.equal(st('ORDERED', 54), 'risk');
  assert.equal(st('ORDERED', 72.5), 'overdue');
  assert.equal(st('RECEIVED', 500), 'none');
});

test('PD-U03 SLA clock falls back to procurementStartedAt, then to "just started"', () => {
  assert.equal(compSlaState({ status: 'RFP_SENT', procurementStartedAt: hAgo(30) }, S, T0_MS).state, 'overdue');
  assert.equal(compSlaState({ status: 'RFP_SENT', statusUpdatedAt: hAgo(1), procurementStartedAt: hAgo(30) }, S, T0_MS).state, 'ok', 'statusUpdatedAt wins');
  assert.equal(compSlaState({ status: 'RFP_SENT' }, S, T0_MS).state, 'ok', 'no timestamp: the clock has just started');
  assert.equal(compSlaState({ status: 'RFP_SENT', statusUpdatedAt: 'not a date' }, S, T0_MS).state, 'ok', 'bad date does not throw');
  assert.equal(compSlaState({ status: 'RFP_SENT', statusUpdatedAt: hAgo(-5) }, S, T0_MS).state, 'ok', 'a future timestamp is not overdue');
});

test('PD-U04 contract end date, days left and expiring window', () => {
  const comp = (start, dur, status = 'RUNNING_CONTRACT') => ({ status, contractStartDate: start, contractDuration: dur });
  assert.equal(contractEndDate(comp('2026-01-31', '1 Months')).getMonth(), 2); // Feb 31 rolls to March, as the Outsourcing tab does
  assert.equal(contractEndDate(comp('2026-01-05', '1 Years')).getFullYear(), 2027);
  assert.equal(contractEndDate(comp('x', '12 Months')), null);
  assert.equal(contractEndDate(comp('2026-01-05', 'forever')), null);
  assert.equal(contractEndDate({}), null);
  const day = (d) => new Date(T0_MS + d * 86400000).toISOString().slice(0, 10);
  assert.equal(isContractExpiring(comp(day(-350), '12 Months'), T0_MS), true);   // ~15 days left
  assert.equal(isContractExpiring(comp(day(-60), '12 Months'), T0_MS), false);
  assert.equal(isContractExpiring(comp(day(-370), '12 Months'), T0_MS), true);   // ended ~5 days ago: still flagged
  assert.equal(isContractExpiring(comp(day(-420), '12 Months'), T0_MS), false);  // ended long ago
  assert.equal(isContractExpiring(comp(day(-350), '12 Months', 'PENDING_OFFER'), T0_MS), false, 'only live contract lines expire');
  assert.equal(contractDaysLeft({ status: 'PENDING_OFFER' }, T0_MS), null);
});

test('PD-U05 filter rule: statuses, sla (incl. attention), supplier, expiring all combine', () => {
  const c = { status: 'AWARDED', statusUpdatedAt: hAgo(3), supplierName: ' Supplier One ' };
  assert.equal(compMatchesProcFilter(c, null, S, T0_MS), true);
  assert.equal(compMatchesProcFilter(c, {}, S, T0_MS), true);
  assert.equal(compMatchesProcFilter(c, { statuses: ['AWARDED'] }, S, T0_MS), true);
  assert.equal(compMatchesProcFilter(c, { statuses: ['ORDERED'] }, S, T0_MS), false);
  assert.equal(compMatchesProcFilter(c, { sla: 'overdue' }, S, T0_MS), true);
  assert.equal(compMatchesProcFilter(c, { sla: 'ok' }, S, T0_MS), false);
  assert.equal(compMatchesProcFilter(c, { sla: 'attention' }, S, T0_MS), true);
  assert.equal(compMatchesProcFilter({ status: 'AWARDED', statusUpdatedAt: hAgo(0.1) }, { sla: 'attention' }, S, T0_MS), false);
  assert.equal(compMatchesProcFilter(c, { supplier: 'supplier one' }, S, T0_MS), true, 'supplier match ignores case and spaces');
  assert.equal(compMatchesProcFilter(c, { supplier: 'Supplier Two' }, S, T0_MS), false);
  assert.equal(compMatchesProcFilter(c, { statuses: ['AWARDED'], sla: 'overdue', supplier: 'Supplier One' }, S, T0_MS), true);
  assert.equal(compMatchesProcFilter(c, { statuses: ['AWARDED'], sla: 'ok' }, S, T0_MS), false);
  assert.equal(compMatchesProcFilter({ status: undefined }, { statuses: ['AWARDED'] }, S, T0_MS), false, 'a line with no status never matches a status filter');
  assert.equal(procFilterIsEmpty(null), true);
  assert.equal(procFilterIsEmpty({ statuses: [] }), true);
  assert.equal(procFilterIsEmpty({ sla: 'ok' }), false);
});

test('PD-U06 purchases summary: stage counts and SLA split on the seeded data', () => {
  const sum = summarizeTrack(purchases, 'purchases', S, T0_MS);
  assert.equal(sum.total, 12);
  const by = Object.fromEntries(sum.stages.map((s) => [s.key, s]));
  assert.deepEqual(['PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'ORDERED', 'RECEIVED'], sum.stages.map((s) => s.key));
  for (const k of ['PENDING_OFFER', 'RFP_SENT', 'AWARDED']) assert.deepEqual([by[k].ok, by[k].risk, by[k].overdue, by[k].total], [1, 1, 1, 3], k);
  assert.deepEqual([by.ORDERED.ok, by.ORDERED.risk, by.ORDERED.overdue, by.ORDERED.total], [1, 0, 1, 2]);
  assert.deepEqual([by.RECEIVED.none, by.RECEIVED.total], [1, 1]);
  assert.deepEqual([sum.sla.ok, sum.sla.risk, sum.sla.overdue, sum.sla.none, sum.sla.total], [4, 3, 4, 0, 11]); // the SLA donut counts only lines that carry an SLA (the received line has none)
  assert.equal(sum.stages.reduce((a, s) => a + s.total, 0), sum.total, 'every line sits in exactly one stage');
});

test('PD-U07 outsourcing summary: contract stages carry no SLA colour; one expiring contract', () => {
  const sum = summarizeTrack(outsourcing, 'outsourcing', S, T0_MS);
  assert.equal(sum.total, 5);
  assert.deepEqual(OUTSOURCING_STAGES.map((s) => s.key), sum.stages.map((s) => s.key));
  const by = Object.fromEntries(sum.stages.map((s) => [s.key, s]));
  assert.deepEqual([by.PENDING_OFFER.ok, by.RFP_SENT.overdue, by.WAITING_CONTRACT_START.none, by.RUNNING_CONTRACT.none], [1, 1, 1, 2]);
  assert.deepEqual([sum.sla.ok, sum.sla.risk, sum.sla.overdue], [1, 0, 1]);
  assert.equal(sum.expiring, 1);
});

test('PD-U08 summaries of nothing are all zero and never throw', () => {
  for (const track of ['purchases', 'outsourcing']) {
    const sum = summarizeTrack([], track, S, T0_MS);
    assert.equal(sum.total, 0); assert.equal(sum.sla.total, 0); assert.equal(sum.expiring, 0);
    assert.ok(sum.stages.every((s) => s.total === 0));
  }
  assert.equal(summarizeTrack(undefined, 'purchases', S, T0_MS).total, 0);
  assert.deepEqual(topSuppliersByOpenValue([], 5), []);
  assert.deepEqual(buildActionQueue([], 'purchases', S, T0_MS), []);
  assert.deepEqual(summarizeTrack([{ comp: undefined }], 'purchases', S, T0_MS).total, 1, 'a malformed line is counted, not a crash');
});

test('PD-U09 open commitments by supplier: awarded + ordered value, ranked, capped', () => {
  const top = topSuppliersByOpenValue(purchases, 5);
  assert.deepEqual(top.map((r) => [r.supplier, r.value, r.lines]), [['Supplier One', 1900, 4], ['Supplier Two', 1000, 1]]);
  assert.deepEqual(topSuppliersByOpenValue(outsourcing, 5), [], 'running contracts are not open commitments');
  const many = Array.from({ length: 9 }, (_, i) => ({ comp: { status: 'ORDERED', supplierName: `S${i}`, quantity: 1, unitCost: i + 1 } }));
  assert.equal(topSuppliersByOpenValue(many, 5).length, 5);
  assert.equal(topSuppliersByOpenValue(many, 5)[0].supplier, 'S8');
  assert.deepEqual(topSuppliersByOpenValue([{ comp: { status: 'ORDERED', quantity: 1, unitCost: 5 } }], 5), [], 'a line with no supplier name is skipped');
});

test('PD-U10 action queue: overdue first (longest first), then at risk, then expiring contracts', () => {
  const q = [...buildActionQueue(purchases, 'purchases', S, T0_MS, 100), ...buildActionQueue(outsourcing, 'outsourcing', S, T0_MS, 100)];
  const p = buildActionQueue(purchases, 'purchases', S, T0_MS, 100);
  assert.equal(p.length, 7);
  assert.deepEqual(p.map((r) => r.state), ['overdue', 'overdue', 'overdue', 'overdue', 'risk', 'risk', 'risk']);
  assert.deepEqual(p.slice(0, 4).map((r) => r.description), ['D2 ordered overdue', 'B2 rfp overdue', 'C3 awarded overdue', 'A2 pending overdue']);
  assert.deepEqual(p.slice(4).map((r) => r.description), ['C2 awarded risk', 'A3 pending risk', 'B3 rfp risk']);
  assert.deepEqual(p.slice(0, 4).map((r) => r.action), ['followDelivery', 'awardTender', 'issuePo', 'sendRfp']);
  const o = buildActionQueue(outsourcing, 'outsourcing', S, T0_MS, 100);
  assert.deepEqual(o.map((r) => [r.description, r.state, r.action]), [['E2 out rfp overdue', 'overdue', 'awardTender'], ['E3 contract expiring', 'expiring', 'renewContract']]);
  assert.equal(q.length, 9);
  assert.equal(buildActionQueue(purchases, 'purchases', S, T0_MS, 3).length, 3, 'the limit is honoured');
});

test('PD-U11 hours text', () => {
  assert.equal(formatHours(0.2), '12m');
  assert.equal(formatHours(-1.5), '1h 30m');
  assert.equal(formatHours(30), '1d 6h');
  assert.equal(formatHours(0), '0m');
});

test('PD-U12 the dashboard never counts a rejected or logged order (the tabs do not list them)', () => {
  const all = linesOf(db, () => true);
  assert.equal(all.length, purchases.length + outsourcing.length);
  assert.ok(!all.some((l) => /rejected order|logged order/.test(l.comp.description)));
  assert.deepEqual(PURCHASE_STAGES.map((s) => s.key), ['PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'ORDERED', 'RECEIVED']);
});
