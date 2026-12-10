// R47 (user request 2026-12-10): CnP (Cost & Profit) accounts. A ledger entry = amount + PAYER + RECEIVER (customers, Settings
// accounts = money accounts + ledger accounts, suppliers, system users; no wallets, no POs) plus 0..20 CnP lines that inherit
// Expense / Income from the entry. CnP is analytics only: it never moves money, pays a PO or changes a wallet (design D3).
// Design: /root/topstor/agent-briefs/erp-cnp-design.md. WP0 = interface only; WP1 fills the bodies.
export const CNP_ORDER_PREFIX = 'ORDER:';
export const CNP_PROJECT_PREFIX = 'PROJECT:';
export const CNP_UNALLOCATED = 'UNALLOCATED';
export const CNP_MAX_LINES = 20;
export const USER_LABEL_PREFIX = 'User ';

const pending = (name) => { throw new Error(`R47 WP1 pending: ${name}`); };

// CUSTOM accounts of db.cnpAccounts + one derived ORDER account per order that is not REJECTED + one derived PROJECT account per
// customer project (A1; same project list as the customer project wallets)
export const cnpAccountList = (db, opts = {}) => pending('cnpAccountList');
// 1.6 line rule -> { ok: true, lines } | { ok: false, refusal: { en, ar } }
export const normalizeCnpLines = (lines, amount, accounts) => pending('normalizeCnpLines');
// A1: where the money of a customer entry goes (PO / project wallet / customer general wallet) -> { ok, bookings, effect } | refusal
export const planCustomerDestination = (payer, receiver, amount, lines, accounts, orders = []) => pending('planCustomerDestination');
// 1.5 pair rule: planMove result + cnpAllowed + defaultNature + customerSide (A1)
export const planEntry = (payer, receiver) => pending('planEntry');
export const partyToMoveAccount = (p) => pending('partyToMoveAccount');
export const partyLabel = (p, isAr = false) => pending('partyLabel');
export const buildPartyGroups = (parties) => pending('buildPartyGroups');
// section 2 M0: read-time derivation, never writes
export const cnpOfEntry = (row, ordersById) => pending('cnpOfEntry');
export const defaultNatureOfEvent = (opsRow) => pending('defaultNatureOfEvent');
// section 4 analytics
export const computeCnpPositions = (db, opts = {}) => pending('computeCnpPositions');
export const cnpEntriesOf = (db, opts = {}) => pending('cnpEntriesOf');
