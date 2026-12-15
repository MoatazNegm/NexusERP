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
// Wallet use fix 2 (validator V2-G1, 2026-12-05): ONE project-name comparison for every place of the screens that reads or
// spends a project wallet. It is the comparison the server was SEEN to use through the app's own requests (server code not
// opened): spaces before and after the name do not count; everything else does (letter case, inner spaces, accents, Arabic
// digits). The app keeps two spellings that differ only in letter case apart: the project is free text on the order and on the
// advance, the server books a separate CUST_PROJECT account per spelling (Account Status lists both), Project Wallets lists
// both, and the server refuses to spend one spelling's money on an order of the other. So the window offers, and the tabs add
// up, only the money of the order's own spelling; the other spelling's money is named in the grey "cannot use" text. A name
// that is not text keeps its older handling (String of it), a separate known fault not fixed here.
export const projectKey = (p) => String(p === undefined || p === null ? '' : p).trim();
export const sameProject = (a, b) => projectKey(a) === projectKey(b);
const pairKey = (customerName, projectName) => norm(customerName) + '\u0000' + projectKey(projectName);

// A blanket contract or one of its call-offs: its PO wallet belongs to the project wallet (wallet model).
export const isBlanketLinkedOrder = (o) => Boolean(o && (o.blanketOrder || o.contractId || o.blanketContractId));
export const isRealProjectName = (p) => Boolean(norm(p)) && norm(p) !== norm(GENERAL_WALLET_KEY) && norm(p) !== norm(NO_PROJECT_KEY);

// Index of the Account Status rows: general wallet per customer, project general wallet per customer + project, PO wallet per order id.
export const walletAccountsIndex = (accounts) => {
  const self = new Map();
  const project = new Map();
  const projectNames = new Map(); // wallet-use gap fix (G2): pairKey -> the project name as the rows give it, for the screen text
  const po = new Map();
  (Array.isArray(accounts) ? accounts : []).forEach((a) => {
    if (!a || typeof a.key !== 'string') return;
    const bal = Number(a.currentBalance) || 0;
    if (a.key.startsWith('CUST_SELF:')) {
      self.set(norm(a.customerName), r2((self.get(norm(a.customerName)) || 0) + bal));
    } else if (a.key.startsWith('CUST_PROJECT:')) {
      const k = pairKey(a.customerName, a.projectName);
      project.set(k, r2((project.get(k) || 0) + bal));
      if (!projectNames.has(k)) projectNames.set(k, String(a.projectName === undefined || a.projectName === null ? '' : a.projectName).trim());
    } else if (a.key.startsWith('PO:')) {
      po.set(a.key.slice(3), { balance: bal, customerName: a.customerName || '', projectName: a.projectName || '' });
    }
  });
  return { self, project, projectNames, po, loaded: true };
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
//
// Dollar wallet gap fix (usdwfix, 2026-12-03, supervisor decision): the app itself never stores a missing rate. The server
// writes rate 1 for a missing, 0, negative or text rate, and the order form always sends 1 ("Default 1 = no conversion"). No
// currency the app offers (USD, EUR, SAR, AED, GBP) is near 1 L.E., so on an order whose currency is not L.E. a rate of exactly 1
// is the "not set yet" value and counts as NO usable rate (reason 'placeholder'): nothing is offered from the wallet until the
// finance user enters the order's conversion rate. L.E. orders are not affected (their rate is always 1).
export const floorCents = (x) => Math.floor(Math.round(Number(x) * 1e6) / 1e4) / 100; // also the server's pay-from-wallet cut (crit A)
const orderCurrencyOf = (order) => (order && order.currency ? String(order.currency) : 'L.E.');
export const orderRateProblem = (order) => {
  if (orderCurrencyOf(order) === 'L.E.') return null;
  const r = Number(order.conversionRate);
  if (!Number.isFinite(r) || r <= 0) return 'missing';
  if (r === 1) return 'placeholder';
  return null;
};
export const orderHasUsableRate = (order) => orderRateProblem(order) === null;
export const walletCreditInOrderCurrency = (creditLE, order) => {
  const cur = orderCurrencyOf(order);
  const le = r2(Math.max(0, Number(creditLE) || 0));
  if (cur === 'L.E.') return { foreign: false, usable: true, rate: 1, currency: cur, creditLE: le, creditOC: le, rateProblem: null };
  const problem = orderRateProblem(order);
  if (problem) return { foreign: true, usable: false, rate: null, currency: cur, creditLE: le, creditOC: 0, rateProblem: problem };
  const rate = orderFxRate(order);
  return { foreign: true, usable: true, rate, currency: cur, creditLE: le, creditOC: floorCents(le / rate), rateProblem: null };
};

// usdwfix observation O2: what a pay-from-wallet of `typedOC` (order currency) books when it is more than the converted credit,
// worked out the way the server was SEEN to book it through the app's own requests (server code not opened): the wallet part is
// the smaller of the typed amount and wallet L.E. / rate rounded to cents; its L.E. figure is that x rate rounded to cents, never
// more than the wallet; the rest of typed x rate is booked as cash received. Checked against the server's stored walletPart /
// walletPartLE and the Cash / Bank movement on 11 cases (rates 30.7, 33.123456789, 40, 47.3, 48.65, 49.99, 50; project plus
// general wallets): 9 of 10 equal to the cent; on a half-cent case (6.35 at 47.3) the Cash / Bank movement was 0.01 higher, the
// server's own sub-cent rounding (validator O1). Only used for the warning text; nothing is sent to the server from it.
// crit A: the server now cuts the wallet part DOWN to whole cents (never above the credit) and books the cash part as
// typed x rate minus the wallet L.E., rounded once; this helper does the same, so the warning equals what is booked.
export const walletPayBooking = (typedOC, creditLE, rate) => {
  const t = Number(typedOC) || 0;
  const le = r2(Math.max(0, Number(creditLE) || 0));
  const fx = Number(rate) || 0;
  if (!(t > 0) || !(fx > 0)) return { walletOC: 0, walletLE: 0, cashLE: 0, cashOC: 0 };
  const walletOC = Math.min(t, floorCents(le / fx));
  const walletLE = Math.round(Math.min(le, walletOC * fx) * 100) / 100;
  const cashLE = walletOC >= t ? 0 : Math.max(0, Math.round((t * fx - walletLE) * 100) / 100);
  return { walletOC, walletLE, cashLE, cashOC: r2(cashLE / fx) };
};

// usdwfix: what the wallet credit of an open Receive Payment window depends on besides the wallet figures: the order, its
// currency, its rate as stored, its customer and project. A tick of Apply from Wallet on a foreign order is only good for the
// key it was given under.
// v1.0001347 (ERP-USDWALLET-OBS O1): the rate is part of the key only on an order in another currency (an L.E. order uses no rate; the
// server writing rate 1 onto an older L.E. order stored without a rate cleared the tick for nothing)
export const walletRateKey = (order, projectName) => (order ? [String(order.id), orderCurrencyOf(order), orderCurrencyOf(order) === 'L.E.' ? '' : String(order.conversionRate),
  norm(order.customerName), projectKey(projectName)].join('\u0000') : '');

// Project wallet of the model for one customer: project general wallet + the PO wallets of the blanket orders (and call-offs)
// of that project. Normal orders that name the project are NOT in it (their money is on their own PO wallet).
export const customerProjectWallet = (index, customerName, projectName, orders) => {
  if (!index || !index.loaded) return null;
  let total = Number(index.project.get(pairKey(customerName, projectName))) || 0;
  (orders || []).forEach((o) => {
    if (!o || isRejectedStatus(o.status) || !isBlanketLinkedOrder(o)) return;
    if (norm(o.customerName) !== norm(customerName)) return;
    const row = index.po.get(String(o.id));
    if (!row || !sameProject(row.projectName, projectName)) return;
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

// R39 (2026-12-03, user request: "money paid on an order counts only as paid on that order"): the customer CREDIT a screen may show
// as "wallet / advances" = the wallets of the model that money can be spent from: the general wallet + the project general wallets
// + the PO wallets of the customer's blanket contracts and call-offs (they belong to the project wallet). The PO wallet of a normal
// order is money paid ON that order, not credit, so it is left out (GET /api/v1/customers walletBalance keeps it: it is the company
// wallet total of the customer, read by the balance sheet; nothing here changes a stored or served figure).
// `index` = walletAccountsIndex of the Account Status rows; until they are in (or when they are refused) the stand-in is the served
// total minus the money on the customer's normal orders (paid in L.E. minus supplier payments allocated to them), as B7 does for a
// project; PO openings are then not known.
export const customerCreditTotal = (index, customer, orders, supplierPayments) => {
  if (!customer) return 0;
  const cn = norm(customer.name);
  const live = (orders || []).filter((o) => o && norm(o.customerName) === cn && !isRejectedStatus(o.status));
  if (index && index.loaded) {
    let t = Number(index.self.get(cn)) || 0;
    index.project.forEach((v, k) => { if (k.split('\u0000')[0] === cn) t += Number(v) || 0; });
    live.filter(isBlanketLinkedOrder).forEach((o) => { const row = index.po.get(String(o.id)); if (row) t += Number(row.balance) || 0; });
    return r2(t);
  }
  const supplierOn = (o) => (supplierPayments || []).reduce((s, sp) => s + ((sp && sp.allocations) || [])
    .filter((a) => a && (a.orderId === o.id || (a.orderNumber && a.orderNumber === o.internalOrderNumber)))
    .reduce((u, a) => u + (Number(a.amount) || 0), 0), 0);
  const onNormal = live.filter((o) => !isBlanketLinkedOrder(o)).reduce((s, o) => s + orderPaidInLE(o) - supplierOn(o), 0);
  return r2((Number(customer.walletBalance) || 0) - onNormal);
};

// Wallet use (user order 2026-12-05): wallet accounts are not real accounts. The server writes a ledger TRANSFER between two
// wallet accounts when money moves only inside the customer's wallets: "Wallet applied to PO n" (Customer X / Self or the
// project wallet -> Customer X / PO n), a payment above the PO gross moved to the general wallet (PO n -> Self), the wallet part
// of a void. No cash box or bank moves in such a row; the money came in once, on its own ADDITION row. The Ledger tab leaves
// these rows and the wallet account names out (rows, account list, filters, totals, print, Excel); the stored rows stay as they
// are (Account Status, Cash / Bank and the operations log read them) and the wallet tabs show the wallets as before.
// Labels the server writes for wallet accounts: "Customer <name> / Self", "Customer <name> / PO <n>", "Customer <name> / Project
// <p>", "Supplier <name> / Advance", "Supplier <name> / PO <n>". "Customer <name> / Withholding held by customer" is no wallet.
const WALLET_LABEL_RE = /^(customer .+ \/ (self|po .+|project .+)|supplier .+ \/ (advance|po .+))$/;
export const isWalletAccountLabel = (label) => {
  if (typeof label !== 'string') return false;
  return WALLET_LABEL_RE.test(label.trim().toLowerCase());
};
// A ledger entry that moves money only between wallet accounts (both sides wallet labels, type TRANSFER). TRANSFER rows are not
// counted in the Ledger totals, so leaving them out changes no total.
export const isWalletOnlyLedgerEntry = (e) => Boolean(e && typeof e === 'object'
  && String(e.type || '').toUpperCase() === 'TRANSFER'
  && isWalletAccountLabel(e.fromAccount) && isWalletAccountLabel(e.toAccount));

// Wallet-use gap fix (validator G1, 2026-12-05): Finance > Initial Balances writes an OPENING ledger entry for each opening it
// books, with the account's key in `accountKey` (server's own keys, the same ones the balance sheet reads): CUST_SELF:<customer>
// (customer general wallet), CUST_PROJECT:<customer>:<project> (customer project general wallet), PO:<order> (customer PO
// wallet), SUP_GEN:<supplier> (supplier general wallet = unallocated advances). These are wallet accounts: their opening rows
// move no cash box or bank (counterpart "Opening Balance Equity"), so the Ledger tab leaves them out like the wallet-only
// TRANSFER rows. The decision reads the KEY, never the label: a label is "<name> / General wallet", "<name> / Project <p>
// (general)", "<name> / PO <n>", and a customer, supplier or project name may itself hold "/", "General wallet" or "Project".
// Openings on BANK (a cash box or bank, with its money account), AR:, AP:, TAX_VAT, TAX_WHT and LEDGER: stay. OPENING rows are
// not counted in the Ledger totals (additions / costs), so leaving them out changes no total; the balance-sheet card reads the
// stored entries and is not affected. An OPENING entry without an accountKey is kept (it cannot be told apart for certain).
export const WALLET_OPENING_KEY_PREFIXES = ['CUST_SELF:', 'CUST_PROJECT:', 'PO:', 'SUP_GEN:'];
export const isWalletOpeningLedgerEntry = (e) => {
  if (!e || typeof e !== 'object' || String(e.type || '').toUpperCase() !== 'OPENING') return false;
  const k = typeof e.accountKey === 'string' ? e.accountKey.trim() : '';
  return WALLET_OPENING_KEY_PREFIXES.some((p) => k.startsWith(p) && k.length > p.length);
};
// A ledger row the Ledger tab leaves out: a wallet-only TRANSFER or a wallet account's opening.
export const isWalletLedgerEntry = (e) => isWalletOnlyLedgerEntry(e) || isWalletOpeningLedgerEntry(e);

// Wallet-use gap fix (validator O1): an order payment that has no ledger entry of its own (older data) is shown on the Ledger tab
// from the order. A pay-from-wallet or an account transfer was listed there as a TRANSFER (never counted). Only a purely wallet
// movement leaves the view: an account transfer, or a pay-from-wallet whose recorded wallet part (walletPartLE, else walletPart x
// the order rate) covers the whole payment in L.E. A pay-from-wallet with a cash or bank part, or one whose wallet part is not
// recorded (it cannot be told for certain), stays listed exactly as before (fb40fdb). `amountLE` = the payment in L.E.
export const paymentIsWalletOnly = (p, amountLE, rate) => {
  if (!p || typeof p !== 'object') return false;
  if (p.transfer && !p.fromWallet) return true;
  if (!p.fromWallet) return false;
  const hasLE = p.walletPartLE !== undefined && p.walletPartLE !== null && p.walletPartLE !== '' && Number.isFinite(Number(p.walletPartLE));
  const hasOC = p.walletPart !== undefined && p.walletPart !== null && p.walletPart !== '' && Number.isFinite(Number(p.walletPart));
  if (!hasLE && !hasOC) return false;
  const fx = Number(rate) > 0 ? Number(rate) : 1;
  const walletLE = hasLE ? Number(p.walletPartLE) : Number(p.walletPart) * fx;
  const le = Number(amountLE);
  if (!Number.isFinite(le)) return false;
  return r2(le - walletLE) <= 0.004;
};

// Wallet-use gap fix (validator G2): wallet money of the customer that a pay-from-wallet on THIS order cannot use, for the grey
// "no credit available for this order" text (it makes nothing usable): the project general wallets of the customer's OTHER
// projects (or all of them when the order names no project), and the PO wallets of the customer's blanket contracts and
// call-offs (blanket money stays with its contract; R27 / wallet model). Positive figures only, in L.E., from the same Account
// Status rows the window reads (index). [] when the rows are not in.
export const walletCreditElsewhere = (index, customerName, projectName, orders, orderId) => {
  if (!index || !index.loaded) return [];
  const cn = norm(customerName);
  const own = isRealProjectName(projectName) ? projectKey(projectName) : null; // fix 2: the other spelling's money is "elsewhere"
  const out = [];
  index.project.forEach((v, k) => {
    const parts = k.split('\u0000');
    if (parts[0] !== cn || (own !== null && parts[1] === own)) return;
    const amt = r2(Number(v) || 0);
    if (amt <= 0.004) return;
    const shown = (index.projectNames && index.projectNames.get(k)) || parts[1];
    out.push({ kind: 'project', name: shown, amount: amt });
  });
  (orders || []).forEach((o) => {
    if (!o || isRejectedStatus(o.status) || !isBlanketLinkedOrder(o)) return;
    if (norm(o.customerName) !== cn || (orderId !== undefined && orderId !== null && String(o.id) === String(orderId))) return;
    const row = index.po.get(String(o.id));
    const amt = row ? r2(Number(row.balance) || 0) : 0;
    if (amt <= 0.004) return;
    out.push({ kind: 'blanket', name: String(o.internalOrderNumber || o.id), project: isRealProjectName(row.projectName) ? String(row.projectName) : '', amount: amt });
  });
  return out;
};
