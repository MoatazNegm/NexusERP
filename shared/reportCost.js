// R38 batch B6 (user ruling 6 of 2026-11-26): a component that was not bought is NO cost in the profit reports
// (/api/v1/reports/orders and the Profitability screen, both tabs).
// "Not bought" uses the same test as Accounts Payable (shared/arap.js, an issued supplier PO line): a supplier component
// (any source other than STOCK) whose status is NEW, PENDING_OFFER, RFP_SENT or AWARDED has no issued supplier PO yet.
// A CANCELLED component is no cost either (its PO was cancelled). A STOCK component was bought into stock earlier, so it
// counts (unless CANCELLED). Every other status (ORDERED, RECEIVED, RESERVED, RUNNING_..., a missing status, ...) counts.
export const UNBOUGHT_COMPONENT_STATUSES = ['NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];

const statusOf = (c) => String((c && c.status) || '').toUpperCase();

// true when the component is a supplier part that is not on an issued supplier PO yet
export const isUnboughtComponent = (c) => Boolean(c) && c.source !== 'STOCK' && UNBOUGHT_COMPONENT_STATUSES.includes(statusOf(c));

// true when the component's value is part of the order cost in the profit reports
export const countsAsReportCost = (c) => Boolean(c) && statusOf(c) !== 'CANCELLED' && !isUnboughtComponent(c);
