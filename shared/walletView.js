// R38 batch B7 (v1.0001306): wallet figures for the Finance screens, on the wallet model (erp-rules 2026-10-23) and ruling 7
// (a customer's project money is used first, then general money).
//
// GET /api/v1/customers PRESENTS `walletBalance` as the company wallet of the customer (stored general + project buckets + the
// PO wallets of its orders) and groups the PO wallets in `walletBalances` under each order's project ('(No Project)' when none).
// Those grouped figures are not the project wallets of the model: a normal (non-blanket) order that names a project would add
// the money already paid on it to that project's figure. The true per-account figures are the server's own Account Status rows
// (`GET /api/v1/finance/account-status`, `currentBalance`): CUST_SELF (general wallet), CUST_PROJECT (project general wallet),
// PO (PO wallet). These helpers read them; nothing here changes a stored figure.
import { orderPaidInLE } from './arap.js';
import { isRejectedStatus, orderFxRate } from './orderMoney.js';

export const GENERAL_WALLET_KEY = '(General Advance / Future Orders)';
export const NO_PROJECT_KEY = '(No Project)';
const norm = (s) => String(s === undefined || s === null ? '' : s).trim().toLowerCase();
const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const pairKey = (customerName, projectName) => norm(customerName) + '\u0000' + norm(projectName);

// A blanket contract or one of its call-offs: its PO wallet belongs to the project wallet (wallet model).
export const isBlanketLinkedOrder = (o) => Boolean(o && (o.blanketOrder || o.contractId || o.blanketContractId));
export const isRealProjectName = (p) => Boolean(norm(p)) && norm(p) !== norm(GENERAL_WALLET_KEY) && norm(p) !== norm(NO_PROJECT_KEY);

// Index of the Account Status rows: general wallet per customer, project general wallet per customer + project, PO wallet per order id.
export const walletAccountsIndex = (accounts) => {
  const self = new Map();
  const project = new Map();
  const po = new Map();
  (Array.isArray(accounts) ? accounts : []).forEach((a) => {
    if (!a || typeof a.key !== 'string') return;
    const bal = Number(a.currentBalance) || 0;
    if (a.key.startsWith('CUST_SELF:')) {
      self.set(norm(a.customerName), r2((self.get(norm(a.customerName)) || 0) + bal));
    } else if (a.key.startsWith('CUST_PROJECT:')) {
      const k = pairKey(a.customerName, a.projectName);
      project.set(k, r2((project.get(k) || 0) + bal));
    } else if (a.key.startsWith('PO:')) {
      po.set(a.key.slice(3), { balance: bal, customerName: a.customerName || '', projectName: a.projectName || '' });
    }
  });
  return { self, project, po, loaded: true };
};

// Money a pay-from-wallet on this order can really use: the customer's general wallet plus the project general wallet of the
// order's own project (the server draws the own project first, then general; never another project, never money on a PO).
export const spendableWalletCredit = (index, customerName, projectName) => {
  if (!index || !index.loaded) return null;
  const general = Number(index.self.get(norm(customerName))) || 0;
  const proj = isRealProjectName(projectName) ? (Number(index.project.get(pairKey(customerName, projectName))) || 0) : 0;
  return { general: r2(Math.max(0, general)), project: r2(Math.max(0, proj)), total: r2(Math.max(0, general) + Math.max(0, proj)) };
};

// Dollar wallet fix (2026-12-03): wallet money is kept in L.E. (Account Status, stored buckets). A pay-from-wallet on an order in
// another currency is typed in the order currency, and the server takes amount x the order rate from the wallet (stored
// walletPart / walletPartLE). So the credit offered on such an order is the L.E. credit / the order rate, cut DOWN to whole cents:
// applying that figure never asks for more L.E. than the wallet holds, so no part of it is booked as cash. A foreign-currency
// order without a usable rate (missing, 0, negative, not a number) cannot be converted: usable is false and nothing is offered
// (the server would read the rate as 1). An L.E. order keeps its figures exactly (rate 1, no cut).
const floorCents = (x) => Math.floor(Math.round(Number(x) * 1e6) / 1e4) / 100;
export const orderHasUsableRate = (order) => {
  const cur = order && order.currency ? String(order.currency) : 'L.E.';
  if (cur === 'L.E.') return true;
  const r = Number(order.conversionRate);
  return Number.isFinite(r) && r > 0;
};
export const walletCreditInOrderCurrency = (creditLE, order) => {
  const cur = order && order.currency ? String(order.currency) : 'L.E.';
  const le = r2(Math.max(0, Number(creditLE) || 0));
  if (cur === 'L.E.') return { foreign: false, usable: true, rate: 1, currency: cur, creditLE: le, creditOC: le };
  if (!orderHasUsableRate(order)) return { foreign: true, usable: false, rate: null, currency: cur, creditLE: le, creditOC: 0 };
  const rate = orderFxRate(order);
  return { foreign: true, usable: true, rate, currency: cur, creditLE: le, creditOC: floorCents(le / rate) };
};

// Project wallet of the model for one customer: project general wallet + the PO wallets of the blanket orders (and call-offs)
// of that project. Normal orders that name the project are NOT in it (their money is on their own PO wallet).
export const customerProjectWallet = (index, customerName, projectName, orders) => {
  if (!index || !index.loaded) return null;
  let total = Number(index.project.get(pairKey(customerName, projectName))) || 0;
  (orders || []).forEach((o) => {
    if (!o || isRejectedStatus(o.status) || !isBlanketLinkedOrder(o)) return;
    if (norm(o.customerName) !== norm(customerName)) return;
    const row = index.po.get(String(o.id));
    if (!row || norm(row.projectName) !== norm(projectName)) return;
    total += Number(row.balance) || 0;
  });
  return r2(total);
};

// R38 B7 gap G2: a content fingerprint of the Finance data a wallet reading (Account Status rows) was fetched for. The app reloads
// Finance every 5 seconds and every reload makes new arrays, so the reading is tied to this text instead of to the array
// objects: a reload with the same content keeps it, a reload with changed content (a payment, an advance, a void, another
// user's change ...) drops it until the new answer is in. Strings longer than 256 characters (attached files) are shortened to
// their length and ends; they carry no money figure. A list that cannot be turned into text gives a key that never matches.
const FP_LONG_TEXT = 256;
let fpUnmatched = 0;
export const walletDataFingerprint = (lists) => {
  try {
    return JSON.stringify(Array.isArray(lists) ? lists : [], (k, v) => (typeof v === 'string' && v.length > FP_LONG_TEXT
      ? '\u0001' + v.length + ':' + v.slice(0, 24) + ':' + v.slice(-24) : v));
  } catch (e) {
    fpUnmatched += 1;
    return '\u0002unmatched:' + fpUnmatched;
  }
};

// Money received from a customer to date (L.E.): what is on its orders (surplus and cancelled money moved to the wallet taken
// off, shared/arap.js orderPaidInLE, the same reading as Accounts Receivable) plus the wallet money it has not spent (stored
// general + project buckets). Test 121 step 33: 'customer paid total = gross A + gross B + leftover credit'.
export const customerMoneyReceivedLE = (customer, orders) => {
  if (!customer) return 0;
  const onOrders = (orders || []).filter((o) => o && norm(o.customerName) === norm(customer.name))
    .reduce((s, o) => s + orderPaidInLE(o), 0);
  const stored = customer.storedWalletBalance !== undefined && customer.storedWalletBalance !== null
    ? Number(customer.storedWalletBalance) : Number(customer.walletBalance);
  return r2(onOrders + (Number(stored) || 0));
};
