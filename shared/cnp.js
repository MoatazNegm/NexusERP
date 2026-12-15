// R47 (user request 2026-12-10): CnP (Cost & Profit) accounts. A ledger entry = amount + PAYER + RECEIVER (customers, Settings
// accounts = money accounts + ledger accounts, suppliers, system users; no wallets, no POs) plus 0..20 CnP lines that inherit
// Expense / Income from the entry. CnP lines are analytics (positions per CnP account). Design: agent-briefs/erp-cnp-design.md.
// Amendments A1 + A2 (user 2026-12-10): on an entry between a customer or supplier and a cash box / bank ("party entry") the CnP
// picks also say WHERE the money goes: the picked orders of that party are filled oldest first, then the picked project wallet,
// else the party's general wallet (planPartyDestination; the server recomputes it and books all parts or nothing).
// ERP-UI-SUPPLIER-REFUND-ORDERS: on a refund the supplier pays us, one picked order of that supplier is an analysis line only (the money
// comes out of the supplier wallet as for any supplier refund).
// Pure functions, no I/O: imported by the server (shared/cnpRoutes.js) and by the screens.
import { planMove, canonName, partyOfLedgerLabel } from './accountMoves.js';
import { moneyAccountsOf, findMoneyAccount, moneyAccountOfRecord, UNASSIGNED_MONEY_ACCOUNT } from './moneyAccounts.js';
import { isVoidRefund, legacyVoidGroups } from './cashBank.js';
import { blanketRootOf, isRejectedStatus } from './orderMoney.js';
import { computeOperationsLog, filterOperations } from './operationsLog.js';

export const CNP_ORDER_PREFIX = 'ORDER:';
export const CNP_PROJECT_PREFIX = 'PROJECT:';
export const CNP_PARTY_PREFIX = 'PARTY:';
export const CNP_UNALLOCATED = 'UNALLOCATED';
export const CNP_MAX_LINES = 20;
export const USER_LABEL_PREFIX = 'User ';

const txt = (s) => String(s === undefined || s === null ? '' : s).trim();
const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const T = (en, ar) => ({ en, ar });
const arr = (x) => (Array.isArray(x) ? x : []);
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const fmt = (x) => r2(x).toFixed(2);
const refusal = (en, ar) => T(`Refused: ${en} Nothing was recorded.`, `مرفوض: ${ar} لم يُسجَّل شيء.`);
const UNALLOC_NAMES = ['unallocated', 'غير مخصص'];

const poOf = (o) => txt(o && (o.internalOrderNumber || o.customerReferenceNumber || o.id));
const projText = (p) => (typeof p === 'string' ? p : '');
// the project of an order: its own project name, else the project of its blanket contract (same rule as the server's wallets)
const projectOfOrder = (o, orders) => {
  let p = projText(o && o.projectName).trim();
  if (!p && o && o.blanketContractId) { const root = blanketRootOf(o, orders || []); if (root && projText(root.projectName)) p = projText(root.projectName).trim(); }
  return p;
};
const isInternalCustomerName = (n) => txt(n).toLowerCase() === 'internal stock';
const SELF_KEYS = ['(General Advance / Future Orders)', '(No Project)'];

export const orderCnpId = (orderId) => `${CNP_ORDER_PREFIX}${orderId}`;
export const projectCnpId = (customerId, project) => `${CNP_PROJECT_PREFIX}${customerId}:${encodeURIComponent(project)}`;
export const partyCnpId = (kind, id) => `${CNP_PARTY_PREFIX}${kind}:${id}`;

// CUSTOM accounts of db.cnpAccounts + one derived ORDER account per order that is not REJECTED + one derived PROJECT account per
// customer project (A1; same project list as the customer project wallets) + one PARTY account per customer and supplier (A2).
// opts.supplierIdsOf(order) (server only) names the suppliers with a committed PO component on the order.
// orderId -> Set of supplier ids whose supplier payments allocate money to that order now (allocations) or did before (allocationMoves:
// allocate / release on cancel, reopen, PO revert). An entry without orderId is matched by the order number.
const supplierMoneyOrders = (d) => {
  const byNo = new Map();
  arr(d.orders).forEach((o) => { if (isObj(o) && o.id && txt(o.internalOrderNumber)) byNo.set(txt(o.internalOrderNumber), String(o.id)); });
  const out = new Map();
  arr(d.supplierPayments).forEach((sp) => {
    if (!isObj(sp) || !txt(sp.supplierId) || sp.isRefund || Number(sp.amount) < 0) return;
    [...arr(sp.allocations), ...arr(sp.allocationMoves)].forEach((a) => {
      if (!isObj(a)) return;
      const oid = txt(a.orderId) || byNo.get(txt(a.orderNumber)) || '';
      if (!oid) return;
      if (!out.has(oid)) out.set(oid, new Set());
      out.get(oid).add(txt(sp.supplierId));
    });
  });
  return out;
};
export const cnpAccountList = (db, opts = {}) => {
  const d = isObj(db) ? db : {};
  const includeInactive = Boolean(opts && opts.includeInactive);
  const orders = arr(d.orders), customers = arr(d.customers), suppliers = arr(d.suppliers);
  const out = [];
  arr(d.cnpAccounts).forEach((a) => {
    if (!isObj(a) || !a.id) return;
    if (!includeInactive && a.active === false) return;
    out.push({ ...a, kind: 'CUSTOM', active: a.active !== false });
  });
  const custByName = new Map();
  customers.forEach((c) => { if (isObj(c) && c.name && !custByName.has(c.name)) custByName.set(c.name, c); });
  const moneyHist = opts && typeof opts.supplierIdsOf === 'function' ? supplierMoneyOrders(d) : null;
  orders.forEach((o) => {
    if (!isObj(o) || !o.id || isRejectedStatus(o.status)) return;
    const c = custByName.get(o.customerName);
    const po = poOf(o);
    const label = /^po[\s-]/i.test(po) ? po : `PO ${po}`;
    const acc = { id: orderCnpId(o.id), kind: 'ORDER', name: label, nameAr: `أمر شراء ${po}`, active: true, orderId: o.id, poNumber: po,
      orderDate: txt(o.orderDate || o.createdAt || ''), customerName: txt(o.customerName), ...(c ? { customerId: c.id } : {}) };
    if (opts && typeof opts.supplierIdsOf === 'function') { const s = arr(opts.supplierIdsOf(o)); if (s.length) acc.supplierIds = Array.from(new Set(s.map(String))); }
    // ERP-UI-SUPPLIER-REFUND-ORDERS: the suppliers whose refund may name this order = a committed PO part now, or money of that supplier
    // that was ever allocated to the order (also when a cancel / reopen / PO revert released it to the supplier general wallet)
    if (moneyHist) { const r = new Set([...arr(acc.supplierIds), ...(moneyHist.get(String(o.id)) || [])]); if (r.size) acc.refundSupplierIds = Array.from(r); }
    out.push(acc);
  });
  customers.forEach((c) => {
    if (!isObj(c) || !c.id || !c.name || isInternalCustomerName(c.name)) return;
    out.push({ id: partyCnpId('customer', c.id), kind: 'PARTY', name: `${c.name} (general wallet)`, nameAr: `${c.name} (المحفظة العامة)`, active: true, partyKind: 'customer', partyId: c.id, customerId: c.id, customerName: c.name });
    const projects = new Set();
    Object.keys(isObj(c.walletBalances) ? c.walletBalances : {}).forEach((k) => { const t = txt(k); if (t && !SELF_KEYS.includes(t)) projects.add(t); });
    orders.forEach((o) => { if (isObj(o) && o.customerName === c.name && !isRejectedStatus(o.status)) { const p = projectOfOrder(o, orders); if (p) projects.add(p); } });
    Array.from(projects).sort().forEach((p) => out.push({ id: projectCnpId(c.id, p), kind: 'PROJECT', name: `${c.name} / Project ${p}`, nameAr: `${c.name} / مشروع ${p}`, active: true, customerId: c.id, customerName: c.name, projectName: p }));
  });
  suppliers.forEach((s) => {
    if (!isObj(s) || !s.id || !s.name) return;
    out.push({ id: partyCnpId('supplier', s.id), kind: 'PARTY', name: `${s.name} (supplier wallet)`, nameAr: `${s.name} (محفظة المورد)`, active: true, partyKind: 'supplier', partyId: s.id });
  });
  return out;
};

// Name rule of a CUSTOM account (1.3); returns a refusal or null. others = the other CUSTOM accounts.
export const cnpNameRefusal = (name, nameAr, others) => {
  if (typeof name !== 'string') return refusal('a CnP account name is text.', 'اسم حساب التكلفة والربح نص.');
  const n = txt(name);
  if (n.length < 2 || n.length > 80) return refusal('a CnP account name has 2 to 80 characters.', 'اسم حساب التكلفة والربح من 2 إلى 80 حرفاً.');
  if (nameAr !== undefined && nameAr !== null && typeof nameAr !== 'string') return refusal('the Arabic name must be text.', 'الاسم العربي يجب أن يكون نصاً.');
  const na = txt(nameAr);
  if (na.length > 80) return refusal('the Arabic name has at most 80 characters.', 'الاسم العربي 80 حرفاً على الأكثر.');
  for (const x of [n, na]) {
    if (!x) continue;
    if (/^po\s/i.test(x) || x.startsWith('أمر شراء ')) return refusal(`"${x}" starts like an order account (PO ...); order accounts come from the orders.`, `"${x}" يبدأ مثل حساب أمر شراء؛ حسابات أوامر الشراء تأتي من الأوامر.`);
    if (UNALLOC_NAMES.includes(x.toLowerCase())) return refusal(`"${x}" is the name of the unallocated remainder.`, `"${x}" هو اسم الباقي غير المخصص.`);
  }
  const taken = new Set();
  arr(others).forEach((a) => { if (isObj(a)) { if (txt(a.name)) taken.add(canonName(a.name)); if (txt(a.nameAr)) taken.add(canonName(a.nameAr)); } });
  for (const x of [n, na]) if (x && taken.has(canonName(x))) return refusal(`a CnP account named "${x}" already exists.`, `يوجد بالفعل حساب تكلفة وربح باسم "${x}".`);
  return null;
};

const lineShapeRefusal = (lines) => {
  if (lines === undefined || lines === null) return null;
  if (!Array.isArray(lines)) return refusal('the CnP lines must be a list.', 'بنود التكلفة والربح يجب أن تكون قائمة.');
  if (lines.length > CNP_MAX_LINES) return refusal(`an entry has at most ${CNP_MAX_LINES} CnP lines (${lines.length} sent).`, `القيد له ${CNP_MAX_LINES} بنداً على الأكثر (أُرسل ${lines.length}).`);
  const seen = new Set();
  for (const l of lines) {
    if (!isObj(l) || typeof l.cnpId !== 'string' || !txt(l.cnpId)) return refusal('every CnP line names a CnP account.', 'كل بند يذكر حساب تكلفة وربح.');
    if (seen.has(l.cnpId)) return refusal(`the CnP account ${l.cnpId} is on the entry twice.`, `حساب التكلفة والربح ${l.cnpId} مكرر في القيد.`);
    seen.add(l.cnpId);
  }
  return null;
};
const valueOf = (l, amount, nm) => {
  const hasP = l.pct !== undefined && l.pct !== null && l.pct !== '';
  const hasA = l.amount !== undefined && l.amount !== null && l.amount !== '';
  if (hasP === hasA) return { r: refusal(`the CnP line ${nm} needs either a percent or an amount (exactly one).`, `بند ${nm} يحتاج نسبة أو مبلغاً (واحداً فقط).`) };
  if (hasP) {
    const p = typeof l.pct === 'number' ? l.pct : NaN;
    if (!Number.isFinite(p) || p <= 0 || p > 100 || r2(p) !== p) return { r: refusal(`the percent of ${nm} must be above 0 and at most 100, with at most 2 decimals.`, `نسبة ${nm} يجب أن تكون أكبر من 0 وحتى 100، بخانتين عشريتين على الأكثر.`) };
    return { pct: p, amount: r2(amount * p / 100), byPct: true };
  }
  const a = typeof l.amount === 'number' ? l.amount : NaN;
  if (!Number.isFinite(a) || a <= 0 || r2(a) !== a) return { r: refusal(`the amount of ${nm} must be above 0 with at most 2 decimals.`, `مبلغ ${nm} يجب أن يكون أكبر من 0 بخانتين عشريتين على الأكثر.`) };
  return { amount: a, pct: amount > 0 ? r2(a / amount * 100) : 0, byPct: false };
};
const accountName = (a) => (a ? (a.name || a.id) : '');
// the last pct line takes the rounding remainder when all lines are pct and add up to exactly 100
const remainderRule = (out, total) => {
  if (out.length && out.every((x) => x.byPct) && r2(out.reduce((t, x) => t + x.pct, 0)) === 100) {
    const others = r2(out.slice(0, -1).reduce((t, x) => t + x.amount, 0)); out[out.length - 1].amount = r2(total - others);
  }
};

// 1.6 line rule (an entry that is not a party entry: lines are analytics only). PARTY lines are refused here (A2: a party wallet is
// picked only on an entry with that customer or supplier).
export const normalizeCnpLines = (lines, amount, accounts) => {
  const amt = Number(amount);
  const sh = lineShapeRefusal(lines);
  if (sh) return { ok: false, refusal: sh };
  const list = arr(lines);
  if (!list.length) return { ok: true, lines: [] };
  if (!Number.isFinite(amt) || amt <= 0) return { ok: false, refusal: refusal('the entry amount must be above 0 before CnP lines are added.', 'يجب أن يكون مبلغ القيد أكبر من 0 قبل إضافة البنود.') };
  const byId = new Map(arr(accounts).map((a) => [a && a.id, a]));
  const out = [];
  for (const l of list) {
    const acc = byId.get(l.cnpId);
    if (!acc) return { ok: false, refusal: refusal(`the CnP account ${l.cnpId} does not exist (or its order is cancelled).`, `حساب التكلفة والربح ${l.cnpId} غير موجود (أو أمره ملغى).`) };
    if (acc.active === false) return { ok: false, refusal: refusal(`the CnP account ${accountName(acc)} is disabled.`, `حساب التكلفة والربح ${accountName(acc)} معطل.`) };
    if (acc.kind === 'PARTY') return { ok: false, refusal: refusal(`${accountName(acc)} is a customer or supplier wallet; it is picked only on an entry with that customer or supplier as payer or receiver.`, `${accountName(acc)} محفظة عميل أو مورد؛ تُختار فقط في قيد يكون فيه ذلك العميل أو المورد دافعاً أو مستلماً.`) };
    const v = valueOf(l, amt, accountName(acc));
    if (v.r) return { ok: false, refusal: v.r };
    out.push({ cnpId: l.cnpId, amount: v.amount, pct: v.pct, byPct: v.byPct, kind: kindOfValueId(l.cnpId) });
  }
  // R48-D1 (Odoo multi-plan rule): the limit is per dimension kind; each kind may carry up to the entry amount (its own remainder
  // rule), different kinds never share a limit. Every R47 entry (one shared limit) stays valid under this rule.
  for (const k of DIMENSION_KINDS) {
    const g = out.filter((x) => x.kind === k);
    if (!g.length) continue;
    remainderRule(g, amt);
    const sum = r2(g.reduce((t, x) => t + x.amount, 0));
    if (sum > amt + 0.004) {
      const lb = DIMENSION_LABELS[k] || T(k, k);
      return { ok: false, refusal: refusal(`the CnP lines of the kind "${lb.en}" add up to ${fmt(sum)} L.E., more than the entry amount ${fmt(amt)} L.E. Each kind may carry at most the entry amount (100 %); lower a line or move it to another kind.`, `مجموع بنود النوع "${lb.ar}" ${fmt(sum)} ج.م أكبر من مبلغ القيد ${fmt(amt)} ج.م. كل نوع يحمل مبلغ القيد على الأكثر (100 %)؛ اخفض بنداً أو انقله إلى نوع آخر.`) };
    }
  }
  return { ok: true, lines: out.map(({ cnpId, amount: a, pct }) => ({ cnpId, amount: a, pct })) };
};

// PartyRef -> R46 MoveAccount (1.5): customer = its general wallet, supplier = its general wallet, user = ledger "User <username>".
export const partyToMoveAccount = (p) => {
  if (!isObj(p) || typeof p.kind !== 'string' || !txt(p.id)) return null;
  const id = txt(p.id), name = txt(p.name);
  switch (p.kind) {
    case 'customer': return { key: `CUST:${id}`, kind: 'customer', group: 'customer', label: `${name} / General wallet`, labelAr: `${name} / المحفظة العامة`, customerId: id, customerName: name };
    case 'supplier': return { key: `SUP:${id}`, kind: 'supplier', group: 'supplier', label: name, labelAr: name, supplierId: id, supplierName: name };
    case 'money': return { key: `MA:${id}`, kind: 'money', group: 'money', label: name || id, labelAr: name || id, moneyAccountId: id };
    case 'ledger': return { key: `LED:${id}`, kind: 'ledger', group: 'ledger', label: id, labelAr: id, ledgerName: id };
    case 'user': { const l = `${USER_LABEL_PREFIX}${id}`; return { key: `LED:${l}`, kind: 'ledger', group: 'ledger', label: l, labelAr: l, ledgerName: l }; }
    default: return null;
  }
};
// label of a party as the screens show it (a user party's id is its username)
export const partyLabel = (p, isAr = false) => {
  if (!isObj(p)) return '';
  if (p.kind === 'user') return `${USER_LABEL_PREFIX}${txt(p.id)}${txt(p.name) && txt(p.name) !== txt(p.id) ? ` (${txt(p.name)})` : ''}`;
  if (p.kind === 'ledger') return txt(p.name) || txt(p.id);
  return txt(p.name) || txt(p.id);
};
// the text stored in fromAccount / toAccount for a party (user: "User <username>")
export const partyStoredLabel = (p) => (isObj(p) && p.kind === 'user' ? `${USER_LABEL_PREFIX}${txt(p.id)}` : (isObj(p) && p.kind === 'ledger' ? txt(p.id) : partyLabel(p)));
// R48 release 2 round 3 (validator round 2 must-fix): a Correct may change From / To; the corrected entry's payer / receiver must name
// the account its NEW From / To text names. partyAgreesWithLabel: does a stored party still name the account of that text?
export const partyAgreesWithLabel = (p, label, moneyList) => {
  const l = canonName(label);
  if (!isObj(p) || !l) return false;
  if (p.kind === 'money') { const m = findMoneyAccount(arr(moneyList), txt(label)); return m ? String(m.id) === txt(p.id) : canonName(txt(p.name) || txt(p.id)) === l; }
  if (p.kind === 'user') return canonName(`${USER_LABEL_PREFIX}${txt(p.id)}`) === l;
  if (p.kind === 'ledger') return canonName(p.id) === l;
  return canonName(p.name) === l || canonName(partyStoredLabel(p)) === l;
};
// the party a From / To text names, as Ledger > Add entry stores it: a cash box / bank, a system user ("User <username>") or a Settings
// ledger account; null for anything else (the analysis then reads the text itself, as for any row without parties)
export const partyRefOfLabel = (db, label) => {
  const l = txt(label);
  if (!l || !isObj(db)) return null;
  const m = findMoneyAccount(moneyAccountsOf(db), l);
  if (m) return { kind: 'money', id: String(m.id), name: txt(m.name) };
  if (partyOfLedgerLabel(l, arr(db.customers), arr(db.suppliers))) return null;
  if (l.startsWith(USER_LABEL_PREFIX)) {
    const un = l.slice(USER_LABEL_PREFIX.length).trim();
    const u = arr(db.users).find((x) => isObj(x) && txt(x.username) === un);
    if (u) return { kind: 'user', id: txt(u.username), name: txt(u.name) || txt(u.username) };
  }
  const st = arr(db.settings)[0];
  const hit = arr(st && st.ledgerAccounts).find((a) => canonName(a) === canonName(l));
  return hit ? { kind: 'ledger', id: txt(hit), name: txt(hit) } : null;
};
// payer / receiver of a corrected entry: per side, the original's party while it still names the new From / To text, else the party
// the new text names (none when it names no cash box / bank, user or ledger account)
export const correctedPartiesOf = (db, orig, fromAccount, toAccount) => {
  const ml = moneyAccountsOf(db);
  const side = (ref, label) => (isObj(ref) && partyAgreesWithLabel(ref, label, ml) ? ref : partyRefOfLabel(db, label));
  const o = isObj(orig) ? orig : {};
  return { payer: side(o.payer, fromAccount), receiver: side(o.receiver, toAccount) };
};

const DEFAULT_NATURE = { customerAdvance: 'INCOME', customerRefund: 'INCOME', supplierPayment: 'EXPENSE', supplierRefund: 'EXPENSE', ledgerCost: 'EXPENSE', ledgerAddition: 'INCOME' };
const PARTY_ACTIONS = ['customerAdvance', 'customerRefund', 'supplierPayment', 'supplierRefund'];
// 1.5 pair rule: planMove result + cnpAllowed + defaultNature + partySide (A1/A2: book through the party-entry route)
export const planEntry = (payer, receiver) => {
  const from = partyToMoveAccount(payer), to = partyToMoveAccount(receiver);
  if (!from || !to) return { ok: false, refusal: T('Choose the payer and the receiver.', 'اختر الدافع والمستلم.'), cnpAllowed: false, defaultNature: null, partySide: false };
  const plan = planMove(from, to);
  if (!plan.ok) return { ...plan, cnpAllowed: false, defaultNature: null, partySide: false };
  const cnpAllowed = plan.action !== 'moneyTransfer' && plan.action !== 'directPayment';
  return { ...plan, cnpAllowed, defaultNature: DEFAULT_NATURE[plan.action] || null, partySide: PARTY_ACTIONS.includes(plan.action) };
};

// Groups of the payer / receiver pickers (1.4): Customers, Settings accounts (cash boxes and banks, other ledger accounts), Suppliers,
// System users. No wallets, projects or POs.
export const buildPartyGroups = (parties) => {
  const p = isObj(parties) ? parties : {};
  const customers = arr(p.customers).filter((c) => isObj(c) && c.id && !isInternalCustomerName(c.name)).map((c) => ({ kind: 'customer', id: String(c.id), name: txt(c.name) }));
  const money = arr(p.moneyAccounts).filter((m) => isObj(m) && m.id && m.active !== false).map((m) => ({ kind: 'money', id: String(m.id), name: txt(m.name) }));
  const ledger = arr(p.ledgerAccounts).map(txt).filter(Boolean).map((l) => ({ kind: 'ledger', id: l, name: l }));
  const suppliers = arr(p.suppliers).filter((s) => isObj(s) && s.id).map((s) => ({ kind: 'supplier', id: String(s.id), name: txt(s.name) }));
  const users = arr(p.users).filter((u) => isObj(u) && txt(u.username)).map((u) => ({ kind: 'user', id: txt(u.username), name: txt(u.name) || txt(u.username) }));
  return [
    { key: 'customer', label: T('Customers', 'العملاء'), parties: customers },
    { key: 'settings', label: T('Settings accounts', 'حسابات الإعدادات'), parties: [...money, ...ledger], subgroups: [
      { key: 'money', label: T('Cash boxes and banks', 'الخزائن والبنوك'), parties: money },
      { key: 'ledger', label: T('Other ledger accounts', 'حسابات أستاذ أخرى'), parties: ledger }] },
    { key: 'supplier', label: T('Suppliers', 'الموردون'), parties: suppliers },
    { key: 'user', label: T('System users', 'مستخدمو النظام'), parties: users },
  ];
};

// A2: fill the picked orders oldest first (orderDate, ties by order number); due <= 0 = fully paid, skipped; warning when the
// money does not close every picked order that still owes.
export const fillOrdersOldestFirst = (amount, picks) => {
  let rest = r2(Math.max(0, Number(amount) || 0));
  const sorted = arr(picks).slice().sort((a, b) => {
    // an order with no (or an unreadable) date counts as 0, so it sorts as the oldest and is filled first
    const da = Date.parse(a.orderDate || '') || 0, db = Date.parse(b.orderDate || '') || 0;
    if (da !== db) return da - db;
    return String(a.poNumber || '').localeCompare(String(b.poNumber || ''), undefined, { numeric: true });
  });
  const fills = sorted.map((p) => {
    const due = r2(Math.max(0, Number(p.due) || 0));
    if (due <= 0.004) return { ...p, due: 0, amount: 0, closed: true, skipped: 'PAID' };
    const take = r2(Math.min(due, rest));
    rest = r2(rest - take);
    return { ...p, due, amount: take, closed: take >= due - 0.004 };
  });
  const open = fills.filter((f) => !f.closed);
  const warning = open.length
    ? T(`Warning: the money does not cover all the selected orders. Not fully paid: ${open.map((f) => `PO ${f.poNumber} (${fmt(f.amount)} of ${fmt(f.due)} L.E.)`).join(', ')}.`,
      `تنبيه: المبلغ لا يغطي كل الأوامر المختارة. لم تُسدَّد بالكامل: ${open.map((f) => `أمر شراء ${f.poNumber} (${fmt(f.amount)} من ${fmt(f.due)} ج.م)`).join('، ')}.`)
    : null;
  return { fills, rest, warning };
};

// The party side of a party entry: which party, and whether money comes in (it pays us) or goes out (we pay it).
export const partySideOf = (payer, receiver) => {
  const k1 = isObj(payer) ? payer.kind : '', k2 = isObj(receiver) ? receiver.kind : '';
  if (k1 === 'customer' && k2 === 'money') return { party: 'customer', dir: 'in', ref: payer, money: receiver };
  if (k1 === 'money' && k2 === 'customer') return { party: 'customer', dir: 'out', ref: receiver, money: payer };
  if (k1 === 'supplier' && k2 === 'money') return { party: 'supplier', dir: 'in', ref: payer, money: receiver };
  if (k1 === 'money' && k2 === 'supplier') return { party: 'supplier', dir: 'out', ref: receiver, money: payer };
  return null;
};
// a supplier refund (money in from the supplier) may also name an order whose PO money of that supplier was released (refundSupplierIds)
const orderOfParty = (acc, side) => (side.party === 'customer' ? (txt(acc.customerId) ? acc.customerId === txt(side.ref.id) : txt(acc.customerName) === txt(side.ref.name))
  : arr(side.dir === 'in' && Array.isArray(acc.refundSupplierIds) ? acc.refundSupplierIds : acc.supplierIds).includes(txt(side.ref.id)));

// A1 + A2: the bookings of a party entry (customer or supplier against a cash box / bank). dues[orderId] = what that order still
// owes this party side in L.E. (customer: still due on the PO; supplier: still open on its PO components of that order).
// Order: CUSTOM lines are carved first (their money stays in the party's general wallet, tagged); the picked orders are filled
// oldest first from the rest; what is left goes to the picked project wallet, else the general wallet.
export const planPartyDestination = (payer, receiver, amount, lines, accounts, dues) => {
  const side = partySideOf(payer, receiver);
  if (!side) return { ok: false, refusal: refusal('this payer and receiver are not a customer or supplier against a cash box or bank.', 'هذا الدافع والمستلم ليسا عميلاً أو مورداً مقابل خزينة أو بنك.') };
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0 || r2(amt) !== amt) return { ok: false, refusal: refusal('the amount must be above 0 with at most 2 decimals.', 'المبلغ يجب أن يكون أكبر من 0 بخانتين عشريتين على الأكثر.') };
  const sh = lineShapeRefusal(lines);
  if (sh) return { ok: false, refusal: sh };
  const byId = new Map(arr(accounts).map((a) => [a && a.id, a]));
  const pname = txt(side.ref.name) || txt(side.ref.id);
  const customs = [], orderPicks = [], refundOrders = [];
  let project = null, partyLine = null;
  for (const l of arr(lines)) {
    const acc = byId.get(l.cnpId);
    if (!acc) return { ok: false, refusal: refusal(`the CnP account ${l.cnpId} does not exist (or its order is cancelled).`, `حساب التكلفة والربح ${l.cnpId} غير موجود (أو أمره ملغى).`) };
    if (acc.active === false) return { ok: false, refusal: refusal(`the CnP account ${accountName(acc)} is disabled.`, `حساب التكلفة والربح ${accountName(acc)} معطل.`) };
    if (acc.kind === 'CUSTOM') { customs.push({ l, acc }); continue; }
    if (acc.kind === 'PARTY') {
      if (acc.partyKind !== side.party || acc.partyId !== txt(side.ref.id)) return { ok: false, refusal: refusal(`${accountName(acc)} is the wallet of another customer or supplier, not of ${pname}.`, `${accountName(acc)} محفظة عميل أو مورد آخر، وليست محفظة ${pname}.`) };
      partyLine = acc; continue;
    }
    if (acc.kind === 'PROJECT') {
      if (side.party !== 'customer' || acc.customerId !== txt(side.ref.id)) return { ok: false, refusal: refusal(`the project ${accountName(acc)} is not a project of ${pname}.`, `المشروع ${accountName(acc)} ليس مشروعاً لـ ${pname}.`) };
      if (side.dir === 'out') return { ok: false, refusal: refusal(`money is paid back to a customer only out of its general wallet. Move the project money of ${acc.projectName} to the general wallet first (Move wallet money), then pay it back.`, `تُرد الأموال للعميل من محفظته العامة فقط. انقل أموال المشروع ${acc.projectName} إلى المحفظة العامة أولاً (نقل أموال المحفظة) ثم ردها.`) };
      if (project) return { ok: false, refusal: refusal('pick at most one project wallet on an entry.', 'اختر محفظة مشروع واحدة على الأكثر في القيد.') };
      project = acc; continue;
    }
    if (acc.kind === 'ORDER') {
      if (!orderOfParty(acc, side)) return { ok: false, refusal: refusal(`${accountName(acc)} is not an order of ${pname}.`, `${accountName(acc)} ليس أمراً خاصاً بـ ${pname}.`) };
      if (side.dir === 'out' && side.party === 'customer') return { ok: false, refusal: refusal(`money paid on ${accountName(acc)} is not paid back from a cash box or bank here. Use Void payment on the PO, or move the PO money to ${pname}'s general wallet first and pay it back from there.`, `لا تُرد الأموال المدفوعة على ${accountName(acc)} من خزينة أو بنك هنا. استخدم إلغاء الدفعة على أمر الشراء، أو انقل أموال الأمر إلى المحفظة العامة لـ ${pname} أولاً ثم ردها.`) };
      if (side.dir === 'in' && side.party === 'supplier') { refundOrders.push(acc); continue; } // ERP-UI-SUPPLIER-REFUND-ORDERS: analysis, see below
      orderPicks.push({ cnpId: acc.id, orderId: acc.orderId, poNumber: acc.poNumber || txt(acc.orderId), orderDate: acc.orderDate || '', due: Number(isObj(dues) ? dues[acc.orderId] : 0) || 0 });
      continue;
    }
    return { ok: false, refusal: refusal(`the CnP account ${accountName(acc)} cannot be used here.`, `لا يمكن استخدام حساب ${accountName(acc)} هنا.`) };
  }
  if (project && partyLine) return { ok: false, refusal: refusal(`pick either the project wallet ${project.projectName} or ${pname}'s general wallet, not both.`, `اختر محفظة المشروع ${project.projectName} أو المحفظة العامة لـ ${pname}، وليس كليهما.`) };
  // ERP-UI-SUPPLIER-REFUND-ORDERS (user request 2026-12-13): money a supplier pays us back (e.g. after a cancellation) always comes out of
  // its supplier wallet = unallocated advance (R23 C17, G4 limit; a cancel / reopen / PO revert already released that order's PO money
  // there; ruling 2026-10-21: no refund out of a PO, AP stays as ordered). A picked order of that supplier says which order the refund is
  // about: ONE refund, one analysis line ORDER:<id> (CnP), never a change of what the order owes the supplier, of its PO wallet or of any
  // allocation. At most one order per entry (no rule says how to split one refund over several orders).
  if (refundOrders.length) {
    const o1 = refundOrders[0], oName = accountName(o1), oNameAr = o1.nameAr || oName;
    if (refundOrders.length > 1) return { ok: false, refusal: refusal(`a supplier refund names at most one order (${refundOrders.map(accountName).join(', ')} picked). Record one entry per order.`, `رد المورد يذكر أمراً واحداً على الأكثر (اخترت ${refundOrders.map((a) => a.nameAr || accountName(a)).join('، ')}). سجل قيداً لكل أمر.`) };
    if (partyLine) return { ok: false, refusal: refusal(`pick either ${oName} or ${pname}'s supplier wallet, not both: the money comes out of the supplier wallet either way, the order only says what the refund is about.`, `اختر ${oNameAr} أو محفظة المورد ${pname}، وليس كليهما: المال يخرج من محفظة المورد في الحالتين، والأمر يبين فقط سبب الرد.`) };
    const rcl = [];
    for (const { l, acc } of customs) {
      const v = valueOf(l, amt, accountName(acc));
      if (v.r) return { ok: false, refusal: v.r };
      rcl.push({ cnpId: l.cnpId, amount: v.amount, pct: v.pct });
    }
    const rSum = r2(rcl.reduce((t, x) => t + x.amount, 0));
    if (rSum > amt + 0.004) return { ok: false, refusal: refusal(`the CnP lines add up to ${fmt(rSum)} L.E., more than the entry amount ${fmt(amt)} L.E.`, `مجموع البنود ${fmt(rSum)} ج.م أكبر من مبلغ القيد ${fmt(amt)} ج.م.`) };
    const onOrder = r2(amt - rSum);
    if (onOrder <= 0.004) return { ok: false, refusal: refusal(`the other CnP lines take the whole amount; nothing is left to book against ${oName}. Lower them or remove the order.`, `البنود الأخرى تأخذ المبلغ كله؛ لا يبقى شيء على ${oNameAr}. اخفضها أو احذف الأمر.`) };
    const pctR = (a) => r2(a / amt * 100);
    const rLines = [...rcl.map((x) => ({ cnpId: x.cnpId, amount: x.amount, pct: x.pct })), { cnpId: o1.id, amount: onOrder, pct: pctR(onOrder) }];
    const wN = T(`${pname}'s supplier wallet (unallocated advance)`, `محفظة المورد ${pname} (دفعة مقدمة غير مخصصة)`);
    return { ok: true, fills: [], warning: null, lines: rLines,
      bookings: [{ target: 'WALLET', party: side.party, amount: r2(amt), lines: rLines.map((x) => ({ ...x, pct: pctR(x.amount) })), refundOrderId: o1.orderId, refundPoNumber: o1.poNumber || txt(o1.orderId) }],
      refundOrder: { cnpId: o1.id, orderId: o1.orderId, poNumber: o1.poNumber || txt(o1.orderId), amount: onOrder },
      effect: T(`Where the money goes: ${fmt(amt)} L.E. out of ${wN.en}, booked against ${oName} (${fmt(onOrder)} L.E., analysis only: what we owe ${pname} on ${oName} and the PO money of ${oName} do not change).`,
        `وجهة المال: ${fmt(amt)} ج.م من ${wN.ar}، مسجلة على ${oNameAr} (${fmt(onOrder)} ج.م، للتحليل فقط: لا يتغير المستحق لـ ${pname} على ${oNameAr} ولا أموال أمر الشراء).`) };
  }
  const cl = [];
  for (const { l, acc } of customs) {
    const v = valueOf(l, amt, accountName(acc));
    if (v.r) return { ok: false, refusal: v.r };
    cl.push({ cnpId: l.cnpId, amount: v.amount, pct: v.pct, byPct: v.byPct });
  }
  if (!orderPicks.length && !project && !partyLine) remainderRule(cl, amt);
  const customSum = r2(cl.reduce((t, x) => t + x.amount, 0));
  if (customSum > amt + 0.004) return { ok: false, refusal: refusal(`the CnP lines add up to ${fmt(customSum)} L.E., more than the entry amount ${fmt(amt)} L.E.`, `مجموع البنود ${fmt(customSum)} ج.م أكبر من مبلغ القيد ${fmt(amt)} ج.م.`) };
  const fill = fillOrdersOldestFirst(r2(amt - customSum), orderPicks);
  const rest = fill.rest;
  const bookings = [];
  const pctOf = (a, of) => (of > 0 ? r2(a / of * 100) : 0);
  const paid = fill.fills.filter((f) => f.amount > 0.004);
  paid.forEach((f) => bookings.push({ target: 'ORDER', party: side.party, amount: f.amount, orderId: f.orderId, poNumber: f.poNumber, lines: [{ cnpId: f.cnpId, amount: f.amount, pct: 100 }] }));
  if (project && rest > 0.004) bookings.push({ target: 'PROJECT', party: side.party, amount: rest, projectName: project.projectName, lines: [{ cnpId: project.id, amount: rest, pct: 100 }] });
  const walletAmt = r2(customSum + (project ? 0 : rest));
  if (walletAmt > 0.004) {
    const wl = cl.map((x) => ({ cnpId: x.cnpId, amount: x.amount, pct: pctOf(x.amount, walletAmt) }));
    if (partyLine && rest > 0.004) wl.push({ cnpId: partyLine.id, amount: rest, pct: pctOf(rest, walletAmt) });
    bookings.push({ target: 'WALLET', party: side.party, amount: walletAmt, lines: wl });
  }
  const entryLines = [
    ...cl.map((x) => ({ cnpId: x.cnpId, amount: x.amount, pct: x.pct })),
    ...paid.map((f) => ({ cnpId: f.cnpId, amount: f.amount, pct: pctOf(f.amount, amt) })),
    ...(project && rest > 0.004 ? [{ cnpId: project.id, amount: rest, pct: pctOf(rest, amt) }] : []),
    ...(partyLine && !project && rest > 0.004 ? [{ cnpId: partyLine.id, amount: rest, pct: pctOf(rest, amt) }] : []),
  ];
  const wName = side.party === 'customer' ? T(`${pname}'s general wallet`, `المحفظة العامة لـ ${pname}`) : T(`${pname}'s supplier wallet (unallocated advance)`, `محفظة المورد ${pname} (دفعة مقدمة غير مخصصة)`);
  const parts = bookings.map((b) => (b.target === 'ORDER' ? T(`${fmt(b.amount)} L.E. on PO ${b.poNumber}`, `${fmt(b.amount)} ج.م على أمر الشراء ${b.poNumber}`)
    : b.target === 'PROJECT' ? T(`${fmt(b.amount)} L.E. to the project wallet ${b.projectName}`, `${fmt(b.amount)} ج.م إلى محفظة المشروع ${b.projectName}`)
      : T(`${fmt(b.amount)} L.E. ${side.dir === 'in' ? 'to' : 'out of'} ${wName.en}`, `${fmt(b.amount)} ج.م ${side.dir === 'in' ? 'إلى' : 'من'} ${wName.ar}`)));
  const skipped = fill.fills.filter((f) => f.skipped === 'PAID');
  const skipEn = skipped.length ? ` Already fully paid, skipped: ${skipped.map((f) => `PO ${f.poNumber}`).join(', ')}.` : '';
  const skipAr = skipped.length ? ` مسددة بالكامل وتم تخطيها: ${skipped.map((f) => `أمر شراء ${f.poNumber}`).join('، ')}.` : '';
  const effect = T(`Where the money goes: ${parts.map((p) => p.en).join('; ')}.${skipEn}`,
    `وجهة المال: ${parts.map((p) => p.ar).join('؛ ')}.${skipAr}`);
  return { ok: true, bookings, fills: fill.fills, lines: entryLines, warning: fill.warning, effect };
};

// section 4.2: default nature of an operations-log event without an explicit CnP
export const defaultNatureOfEvent = (opsRow) => {
  const t = String((opsRow && opsRow.type) || '').toUpperCase();
  if (t === 'CUSTOMER_PAYMENT' || t === 'CUSTOMER_ADVANCE' || t === 'PAYMENT_VOID' || t === 'CUSTOMER_REFUND') return 'INCOME';
  if (t === 'SUPPLIER_PAYMENT' || t === 'TAX_SETTLEMENT' || t === 'SUPPLIER_REFUND') return 'EXPENSE';
  return opsRow && opsRow.direction === 'in' ? 'INCOME' : 'EXPENSE';
};
const natureOfLedgerRow = (row) => {
  const typ = String((row && row.type) || '').toUpperCase(), cat = String((row && row.category) || '').toLowerCase();
  if (cat === 'supplier payment' || cat === 'supplier refund' || cat === 'tax settlement') return 'EXPENSE';
  if (typ === 'COST' || typ === 'DEDUCTION') return 'EXPENSE';
  return 'INCOME';
};

// section 2 M0: read-time derivation, never writes. opsRow (optional) = the operations-log event, for its default nature and amount.
export const cnpOfEntry = (row, ordersById, opsRow) => {
  if (isObj(row) && row.cnpVersion === 1) return { nature: row.nature === 'EXPENSE' || row.nature === 'INCOME' ? row.nature : natureOfLedgerRow(row), lines: arr(row.cnp).filter(isObj).map((l) => ({ cnpId: String(l.cnpId), amount: r2(l.amount), pct: r2(l.pct) })), derived: false };
  const nature = opsRow ? defaultNatureOfEvent(opsRow) : (isObj(row) ? natureOfLedgerRow(row) : null);
  const oid = (isObj(row) && row.orderId) || (opsRow && opsRow.orderId) || '';
  const has = Boolean(oid) && (ordersById instanceof Map ? ordersById.has(oid) : Boolean(ordersById && ordersById[oid]));
  const amount = r2(Math.abs(Number(opsRow && opsRow.amount !== undefined && opsRow.amount !== null ? opsRow.amount : (row && row.amount)) || 0));
  return { nature, lines: has ? [{ cnpId: orderCnpId(oid), amount, pct: 100 }] : [], derived: true };
};

const COUNTED_DIRS = ['in', 'out'];
const NOT_COUNTED_TYPES = ['OPENING', 'INVOICE', 'WALLET_TRANSFER', 'WALLET_MOVE', 'DIRECT_PAYMENT'];
// The ledger row of an operations-log event: its ledgerId, else the ledger row named by the event id (led_<id>, sp_<id> -> sp_ledg_<id>)
const ledgerRowOf = (ev, ledgerById) => {
  if (ev.ledgerId && ledgerById.has(String(ev.ledgerId))) return ledgerById.get(String(ev.ledgerId));
  const id = String(ev.id || '');
  if (id.startsWith('led_') && ledgerById.has(id.slice(4))) return ledgerById.get(id.slice(4));
  if (id.startsWith('sp_') && ledgerById.has(`sp_ledg_${id.slice(3)}`)) return ledgerById.get(`sp_ledg_${id.slice(3)}`);
  return null;
};
// counted events with their CnP: [{ ev, row, nature, lines (scaled to the event amount), derived, sign (+1/-1), amount }]
const countedEvents = (db, { from, to, tzMin, asoLeftOut } = {}) => {
  const d = isObj(db) ? db : {};
  const ledgerById = new Map(arr(d.ledger).filter((e) => isObj(e) && e.id).map((e) => [String(e.id), e]));
  const ordersById = new Map(arr(d.orders).filter((o) => isObj(o) && o.id).map((o) => [o.id, o]));
  const aso = asoLeftOut instanceof Set ? asoLeftOut : new Set(arr(asoLeftOut).map(String));
  const all = computeOperationsLog(d, { asoLeftOut: aso });
  const tz = tzMin !== undefined && tzMin !== null && tzMin !== '' && Number.isFinite(Number(tzMin)) ? Number(tzMin) : null;
  const rows = filterOperations(all, { from: from || '', to: to || '', tzMin: tz });
  const out = [];
  rows.forEach((ev) => {
    if (!ev || !COUNTED_DIRS.includes(ev.direction) || NOT_COUNTED_TYPES.includes(String(ev.type || '').toUpperCase())) return;
    const amount = r2(Math.abs(Number(ev.amount) || 0));
    if (!(amount > 0)) return;
    const row = ledgerRowOf(ev, ledgerById);
    const c = cnpOfEntry(row || {}, ordersById, ev);
    // R48 release 2: the "CnP accounts" view (no kind) counts the R47 kinds only; a line of an R48 kind (customer, supplier, cash box,
    // ledger account, tax, user) is analysed under its own kind and never takes part of this view's Unallocated
    let lines = c.lines.filter((l) => R47_LINE_KINDS.includes(kindOfValueId(l.cnpId)));
    if (!c.derived && row) {
      const rowAmt = r2(Math.abs(Number(row.amount) || 0));
      if (rowAmt > 0 && Math.abs(rowAmt - amount) > 0.004) lines = lines.map((l) => ({ ...l, amount: r2(l.amount * amount / rowAmt) }));
    }
    const sign = (c.nature === 'EXPENSE' && ev.direction === 'out') || (c.nature === 'INCOME' && ev.direction === 'in') ? 1 : -1;
    out.push({ ev, row, nature: c.nature, lines, derived: c.derived, sign, amount });
  });
  return out;
};

const kindOfId = (id) => (id.startsWith(CNP_ORDER_PREFIX) ? 'ORDER' : id.startsWith(CNP_PROJECT_PREFIX) ? 'PROJECT' : id.startsWith(CNP_PARTY_PREFIX) ? 'PARTY' : 'CUSTOM');
// section 4: positions per CnP account over a date range (operations-log days). Signed: + when the money direction matches the
// nature (EXPENSE out, INCOME in), - otherwise. Unallocated = event amount - its lines.
export const computeCnpPositions = (db, opts = {}) => {
  const o = opts || {};
  const d = isObj(db) ? db : {};
  const accById = new Map(cnpAccountList(d, { includeInactive: true }).map((a) => [a.id, a]));
  const pos = new Map();
  const un = { income: 0, expense: 0, net: 0, count: 0 };
  const tot = { income: 0, expense: 0 };
  const addTo = (bucket, nature, signed) => { if (nature === 'INCOME') bucket.income = r2(bucket.income + signed); else bucket.expense = r2(bucket.expense + signed); };
  countedEvents(d, o).forEach(({ nature, lines, sign, amount }) => {
    let used = 0;
    lines.forEach((l) => {
      const acc = accById.get(l.cnpId);
      if (!pos.has(l.cnpId)) pos.set(l.cnpId, { cnpId: l.cnpId, kind: acc ? acc.kind : kindOfId(l.cnpId), name: acc ? acc.name : l.cnpId, nameAr: acc ? (acc.nameAr || acc.name) : l.cnpId, active: acc ? acc.active !== false : false, income: 0, expense: 0, net: 0, count: 0 });
      const b = pos.get(l.cnpId);
      addTo(b, nature, sign * l.amount); b.count += 1; used = r2(used + l.amount);
    });
    const rest = r2(amount - used);
    if (rest > 0.004) { addTo(un, nature, sign * rest); un.count += 1; }
    // R48: the Total is the counted money itself (lines + rest of each event): identical to before for every R47 entry (lines <=
    // amount), and no double count for an entry whose lines of several kinds each reach 100 % (R48-D1)
    addTo(tot, nature, sign * amount);
  });
  let rows = Array.from(pos.values()).map((b) => ({ ...b, net: r2(b.income - b.expense) }));
  if (!o.includeInactive) rows = rows.filter((b) => b.active !== false);
  rows.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  un.net = r2(un.income - un.expense);
  return { from: o.from || '', to: o.to || '', rows, unallocated: un, totals: { income: r2(tot.income), expense: r2(tot.expense), net: r2(tot.income - tot.expense) } };
};

// drill-down: the events of one CnP account (or UNALLOCATED) with their line amount
export const cnpEntriesOf = (db, opts = {}) => {
  const o = opts || {};
  const cnpId = String(o.cnpId || '');
  const out = [];
  countedEvents(db, o).forEach(({ ev, row, nature, lines, derived, sign, amount }) => {
    let lineAmount = 0;
    if (cnpId === CNP_UNALLOCATED) lineAmount = r2(amount - lines.reduce((t, l) => t + l.amount, 0));
    else { const l = lines.find((x) => x.cnpId === cnpId); lineAmount = l ? l.amount : 0; }
    if (!(lineAmount > 0.004)) return;
    out.push({ eventId: String(ev.id || ''), ...(row && row.id ? { ledgerId: String(row.id) } : {}), date: ev.date || '', description: ev.description || '',
      payerLabel: row && isObj(row.payer) ? partyLabel(row.payer) : (ev.fromAccount || ''), receiverLabel: row && isObj(row.receiver) ? partyLabel(row.receiver) : (ev.toAccount || ''),
      nature, direction: ev.direction, amount, lineAmount, signed: r2(sign * lineAmount), derived });
  });
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
};

// =====================================================================================================================================
// R48 (user request 2026-12-11, design agent-briefs/erp-cnp-r48-design.md): analysis DIMENSIONS, best practice as Odoo analytic plans /
// SAP CO objects / Oracle segments. A fixed set of kinds; every master record is automatically a value of its kind (only CUSTOM values
// are made by hand); one entry carries many tags, each kind distributed on its own up to 100 % (R48-D1); tags of the document are
// derived when the entry is written (cnpAuto, stamped by the server) and, for rows written before R48, when read (D5: nothing stored
// is ever rewritten). Analysis only (D3): nothing here books, moves or changes money.
// =====================================================================================================================================
export const DIMENSION_KINDS = ['CUSTOM', 'CUSTOMER', 'SUPPLIER', 'ORDER', 'PROJECT', 'WALLET', 'MONEY', 'LEDGER', 'TAX', 'USER'];
export const DIMENSION_LABELS = {
  CUSTOM: T('Custom CnP accounts', 'حسابات التكلفة والربح المخصصة'),
  CUSTOMER: T('Customers', 'العملاء'),
  SUPPLIER: T('Suppliers', 'الموردون'),
  ORDER: T('Orders (POs)', 'أوامر الشراء'),
  PROJECT: T('Projects', 'المشاريع'),
  WALLET: T('Wallets', 'المحافظ'),
  MONEY: T('Cash boxes and banks', 'الخزائن والبنوك'),
  LEDGER: T('Ledger accounts', 'حسابات دفتر الأستاذ'),
  TAX: T('Tax accounts', 'حسابات الضرائب'),
  USER: T('System users', 'مستخدمو النظام'),
};
export const CNP_TAX_SETTLEMENT = 'TAX:SETTLEMENT';
export const CNP_MONEY_UNASSIGNED = `MONEY:${UNASSIGNED_MONEY_ACCOUNT}`;
const TAX_NAME = T('Tax authority (VAT / tax settlement)', 'مصلحة الضرائب (ضريبة القيمة المضافة / تسوية الضريبة)');
const UNASSIGNED_MONEY_NAME = T('Unassigned (older rows)', 'غير محدد (قيود قديمة)');
export const customerCnpId = (id) => `CUSTOMER:${id}`;
export const supplierCnpId = (id) => `SUPPLIER:${id}`;
export const moneyCnpId = (id) => `MONEY:${id}`;
export const ledgerCnpId = (name) => `LEDGER:${canonName(name)}`;
export const userCnpId = (username) => `USER:${txt(username)}`;
// the kind of a value id (R47 ids kept: ORDER:, PROJECT:, PARTY: = WALLET; anything else is a CUSTOM account id)
export const kindOfValueId = (id) => {
  const s = String(id || '');
  if (s.startsWith(CNP_ORDER_PREFIX)) return 'ORDER';
  if (s.startsWith(CNP_PROJECT_PREFIX)) return 'PROJECT';
  if (s.startsWith(CNP_PARTY_PREFIX)) return 'WALLET';
  const m = s.match(/^(CUSTOMER|SUPPLIER|MONEY|LEDGER|TAX|USER):/);
  return m ? m[1] : 'CUSTOM';
};
export const isDimensionKind = (k) => DIMENSION_KINDS.includes(String(k || ''));
const AUTO_KINDS_OF_PARTY_ROW = ['ORDER', 'PROJECT', 'WALLET'];

// Settings ledger accounts that are not a cash box / bank and do not name a customer or supplier (the same filter as the payer /
// receiver list GET /finance/parties): { canon -> display name }
const ledgerAccountMap = (d) => {
  const st = arr(d.settings)[0];
  const maNames = new Set();
  arr(moneyAccountsOf(d)).forEach((m) => { if (isObj(m)) { maNames.add(canonName(m.name)); if (m.nameAr) maNames.add(canonName(m.nameAr)); arr(m.earlierNames).forEach((x) => maNames.add(canonName(x))); arr(m.aliases).forEach((x) => maNames.add(canonName(x))); } });
  const out = new Map();
  (st && Array.isArray(st.ledgerAccounts) ? st.ledgerAccounts : []).map(txt).forEach((n) => {
    if (!n || maNames.has(canonName(n)) || partyOfLedgerLabel(n, arr(d.customers), arr(d.suppliers))) return;
    if (!out.has(canonName(n))) out.set(canonName(n), n);
  });
  return out;
};

// Lookup context of one database (built once per request / write)
export const dimContext = (db) => {
  const d = isObj(db) ? db : {};
  const customers = arr(d.customers).filter((c) => isObj(c) && c.id && c.name);
  const suppliers = arr(d.suppliers).filter((s) => isObj(s) && s.id);
  const orders = arr(d.orders).filter((o) => isObj(o) && o.id);
  const ctx = {
    d, orders,
    custById: new Map(customers.map((c) => [String(c.id), c])),
    custByName: new Map(), custByCanon: new Map(),
    supById: new Map(suppliers.map((s) => [String(s.id), s])),
    supByName: new Map(), supByCanon: new Map(),
    ordersById: new Map(orders.map((o) => [String(o.id), o])),
    moneyList: arr(moneyAccountsOf(d)),
    ledgerAccounts: ledgerAccountMap(d),
    usersByName: new Map(arr(d.users).filter((u) => isObj(u) && txt(u.username)).map((u) => [txt(u.username), u])),
    ledgerById: new Map(arr(d.ledger).filter((e) => isObj(e) && e.id).map((e) => [String(e.id), e])),
    spById: new Map(arr(d.supplierPayments).filter((p) => isObj(p) && p.id).map((p) => [String(p.id), p])),
    payRowByPayId: new Map(),
    cnpById: new Map(arr(d.cnpAccounts).filter((a) => isObj(a) && a.id).map((a) => [String(a.id), a])),
  };
  customers.forEach((c) => { if (!ctx.custByName.has(c.name)) ctx.custByName.set(c.name, c); const k = canonName(c.name); if (!ctx.custByCanon.has(k)) ctx.custByCanon.set(k, c); });
  suppliers.forEach((s) => { if (!s.name) return; if (!ctx.supByName.has(s.name)) ctx.supByName.set(s.name, s); const k = canonName(s.name); if (!ctx.supByCanon.has(k)) ctx.supByCanon.set(k, s); });
  // the cash ADDITION row of a customer payment, by its payment id (the row Receive Payment writes; R48 links pay_ events to it)
  arr(d.ledger).forEach((e) => {
    if (!isObj(e) || !e.payId || e.accountStatusOnly || e.walletTransfer || e.voidOfPayment || String(e.type || '').toUpperCase() !== 'ADDITION' || !e.orderId) return;
    const k = `${e.orderId}|${e.payId}`;
    ctx.payRowByPayId.set(k, ctx.payRowByPayId.has(k) ? null : e); // two rows with one id: no single row (left out)
  });
  return ctx;
};
const findCustomer = (ctx, name) => { const n = txt(name); if (!n || isInternalCustomerName(n)) return null; return ctx.custByName.get(n) || ctx.custByCanon.get(canonName(n)) || null; };
const findSupplier = (ctx, id, name) => (id && ctx.supById.get(String(id))) || (txt(name) && (ctx.supByName.get(txt(name)) || ctx.supByCanon.get(canonName(name)))) || null;
const orderLabel = (o) => { const po = poOf(o); return /^po[\s-]/i.test(po) ? po : `PO ${po}`; };

// The values of one kind ("show all"): [{ id, kind, name, nameAr, active }]
export const dimensionValues = (db, kind, opts = {}) => {
  const d = isObj(db) ? db : {};
  const k = String(kind || '');
  const inc = Boolean(opts && opts.includeInactive);
  const mk = (id, name, nameAr, extra = {}) => ({ id, kind: k, name: txt(name) || id, nameAr: txt(nameAr) || txt(name) || id, active: true, ...extra });
  switch (k) {
    case 'CUSTOM': return arr(d.cnpAccounts).filter((a) => isObj(a) && a.id && (inc || a.active !== false)).map((a) => ({ id: String(a.id), kind: k, name: txt(a.name) || a.id, nameAr: txt(a.nameAr) || txt(a.name) || a.id, active: a.active !== false }));
    case 'CUSTOMER': return arr(d.customers).filter((c) => isObj(c) && c.id && c.name && !isInternalCustomerName(c.name)).map((c) => mk(customerCnpId(c.id), c.name, c.nameAr || c.name));
    case 'SUPPLIER': return arr(d.suppliers).filter((s) => isObj(s) && s.id).map((s) => mk(supplierCnpId(s.id), s.name || s.id, s.nameAr || s.name));
    case 'ORDER': case 'PROJECT': return cnpAccountList(d, {}).filter((a) => a.kind === k).map((a) => mk(a.id, a.name, a.nameAr, a.customerName ? { customerName: a.customerName } : {}));
    case 'WALLET': return cnpAccountList(d, {}).filter((a) => a.kind === 'PARTY').map((a) => mk(a.id, a.name, a.nameAr));
    case 'MONEY': return [...arr(moneyAccountsOf(d)).filter((m) => isObj(m) && m.id).map((m) => ({ ...mk(moneyCnpId(m.id), m.name, m.nameAr), active: m.active !== false })),
      mk(CNP_MONEY_UNASSIGNED, UNASSIGNED_MONEY_NAME.en, UNASSIGNED_MONEY_NAME.ar)];
    case 'LEDGER': return Array.from(ledgerAccountMap(d).entries()).map(([c, n]) => mk(`LEDGER:${c}`, n, n));
    case 'TAX': return [mk(CNP_TAX_SETTLEMENT, TAX_NAME.en, TAX_NAME.ar)];
    case 'USER': return arr(d.users).filter((u) => isObj(u) && txt(u.username)).map((u) => mk(userCnpId(u.username), `${txt(u.name) || txt(u.username)} (${txt(u.username)})`, `${txt(u.name) || txt(u.username)} (${txt(u.username)})`));
    default: return [];
  }
};
// every value of every kind (GET /finance/cnp-accounts?kinds=all)
export const allDimensionValues = (db, opts = {}) => DIMENSION_KINDS.flatMap((k) => dimensionValues(db, k, opts));

// --- automatic tags of a movement (3.3) ---
// mv: { kind: 'customerPayment' | 'customerAdvance' | 'customerRefund' | 'supplierPayment' | 'supplierRefund' | 'taxSettlement' |
//       'manual', amount, customerName, supplierId, supplierName, orderId, projectName, walletGeneral, walletSupplier, moneyAccount,
//       counterLabel, counterParty }. Every tag carries the whole amount (100 %) of its kind.
const customerTag = (ctx, c, amount) => ({ kind: 'CUSTOMER', id: customerCnpId(c.id), name: txt(c.name), amount });
const supplierTag = (ctx, s, amount) => ({ kind: 'SUPPLIER', id: supplierCnpId(s.id), name: txt(s.name) || String(s.id), amount });
const orderTag = (o, amount) => ({ kind: 'ORDER', id: orderCnpId(o.id), name: orderLabel(o), amount });
const projectTag = (c, p, amount) => ({ kind: 'PROJECT', id: projectCnpId(c.id, p), name: `${c.name} / Project ${p}`, amount });
const customerWalletTag = (c, amount) => ({ kind: 'WALLET', id: partyCnpId('customer', c.id), name: `${c.name} (general wallet)`, amount });
const supplierWalletTag = (s, amount) => ({ kind: 'WALLET', id: partyCnpId('supplier', s.id), name: `${txt(s.name) || s.id} (supplier wallet)`, amount });
const moneyTag = (ctx, ma, amount) => {
  const m = ma && String(ma) !== UNASSIGNED_MONEY_ACCOUNT ? findMoneyAccount(ctx.moneyList, ma) : null;
  return m ? { kind: 'MONEY', id: moneyCnpId(m.id), name: txt(m.name) || String(m.id), amount } : { kind: 'MONEY', id: CNP_MONEY_UNASSIGNED, name: UNASSIGNED_MONEY_NAME.en, amount };
};
// the counter account of a manual entry: a Settings ledger account, a system user ("User <username>"), or a customer / supplier the
// label names (partyOfLedgerLabel)
const counterTags = (ctx, mv, amount) => {
  const p = isObj(mv.counterParty) ? mv.counterParty : null;
  if (p && p.kind === 'user' && ctx.usersByName.has(txt(p.id))) return [{ kind: 'USER', id: userCnpId(p.id), name: txt(p.id), amount }];
  if (p && p.kind === 'customer') { const c = ctx.custById.get(String(p.id)); if (c) return [customerTag(ctx, c, amount)]; }
  if (p && p.kind === 'supplier') { const s = ctx.supById.get(String(p.id)); if (s) return [supplierTag(ctx, s, amount)]; }
  const label = txt(p && p.kind === 'ledger' ? p.id : mv.counterLabel);
  if (!label) return [];
  if (label.startsWith(USER_LABEL_PREFIX)) { const u = label.slice(USER_LABEL_PREFIX.length).trim(); if (ctx.usersByName.has(u)) return [{ kind: 'USER', id: userCnpId(u), name: u, amount }]; }
  if (ctx.ledgerAccounts.has(canonName(label))) return [{ kind: 'LEDGER', id: ledgerCnpId(label), name: ctx.ledgerAccounts.get(canonName(label)), amount }];
  const party = partyOfLedgerLabel(label, Array.from(ctx.custById.values()), Array.from(ctx.supById.values()));
  if (party && party.kind === 'customer') { const c = findCustomer(ctx, party.name); if (c) return [customerTag(ctx, c, amount)]; }
  if (party && party.kind === 'supplier') { const s = findSupplier(ctx, null, party.name); if (s) return [supplierTag(ctx, s, amount)]; }
  return [];
};
export const autoTagsOfMovement = (mv, ctx) => {
  if (!isObj(mv) || !ctx) return [];
  const amount = r2(Math.abs(Number(mv.amount) || 0));
  if (!(amount > 0)) return [];
  const tags = [];
  const o = mv.orderId ? ctx.ordersById.get(String(mv.orderId)) : null;
  const c = findCustomer(ctx, mv.customerName) || (o ? findCustomer(ctx, o.customerName) : null);
  const s = findSupplier(ctx, mv.supplierId, mv.supplierName);
  const proj = txt(mv.projectName) || (o ? projectOfOrder(o, ctx.orders) : '');
  switch (mv.kind) {
    case 'customerPayment':
      if (c) tags.push(customerTag(ctx, c, amount));
      if (o) tags.push(orderTag(o, amount));
      if (o && proj) { const oc = findCustomer(ctx, o.customerName) || c; if (oc) tags.push(projectTag(oc, proj, amount)); }
      break;
    case 'customerAdvance':
      if (c) { tags.push(customerTag(ctx, c, amount)); tags.push(proj ? projectTag(c, proj, amount) : customerWalletTag(c, amount)); }
      break;
    case 'customerRefund':
      if (c) tags.push(customerTag(ctx, c, amount));
      if (o) tags.push(orderTag(o, amount));
      if (c && proj) tags.push(projectTag(o ? (findCustomer(ctx, o.customerName) || c) : c, proj, amount));
      if (c && mv.walletGeneral) tags.push(customerWalletTag(c, amount));
      break;
    case 'supplierPayment':
      if (s) tags.push(supplierTag(ctx, s, amount));
      break;
    case 'supplierRefund':
      if (s) tags.push(supplierTag(ctx, s, amount));
      if (o) tags.push(orderTag(o, amount));
      else if (s) tags.push(supplierWalletTag(s, amount));
      break;
    case 'taxSettlement':
      tags.push({ kind: 'TAX', id: CNP_TAX_SETTLEMENT, name: TAX_NAME.en, amount });
      break;
    case 'manual': {
      const ct = counterTags(ctx, mv, amount);
      tags.push(...ct);
      if (o) {
        // the order's customer (unless the counter account already is a customer), the order and its project (R47 M0 ORDER)
        const oc = findCustomer(ctx, o.customerName);
        if (oc && !ct.some((x) => x.kind === 'CUSTOMER')) tags.push({ ...customerTag(ctx, oc, amount), ofOrder: true }); // not the counter account
        tags.push(orderTag(o, amount));
        if (oc && proj) tags.push(projectTag(oc, proj, amount));
      }
      break;
    }
    default: return [];
  }
  tags.push(moneyTag(ctx, mv.moneyAccount, amount));
  return tags;
};

const SELF_LABEL_RE = /^Customer (.+) \/ Self$/;
const PROJECT_LABEL_RE = /^Customer (.+) \/ Project (.+)$/;
// The movement of a ledger row as written (server stamp, write time). kindHint names it when the route knows it.
export const movementOfLedgerRow = (row, ctx, kindHint) => {
  if (!isObj(row)) return null;
  const typ = String(row.type || '').toUpperCase(), cat = String(row.category || ''), id = String(row.id || '');
  if (row.accountStatusOnly || row.walletTransfer || row.directPayment || row.voidOfPayment || row.voidRecorded || row.isOpening || typ === 'OPENING' || typ === 'TRANSFER') return null;
  const amount = row.amount;
  const base = { amount, moneyAccount: row.moneyAccount || '' };
  const k = kindHint || (cat === 'Customer Advance' || id.startsWith('adv_cust_') ? 'customerAdvance'
    : typ === 'REFUND' ? 'customerRefund'
      : typ === 'COST' && cat === 'Tax Settlement' ? 'taxSettlement'
        : id.startsWith('sp_ledg_') || cat === 'Supplier Payment' ? 'supplierPayment'
          : cat === 'Supplier Refund' ? 'supplierRefund'
            : typ === 'ADDITION' && row.orderId && ctx.ordersById.has(String(row.orderId)) && !row.orderNotFound ? 'customerPayment'
              : typ === 'ADDITION' || typ === 'COST' || typ === 'DEDUCTION' ? 'manual' : null);
  if (!k) return null;
  if (k === 'customerAdvance') {
    const pm = txt(row.account).match(PROJECT_LABEL_RE);
    return { ...base, kind: k, customerName: row.customerName || (pm ? pm[1] : ''), projectName: pm ? pm[2] : '' };
  }
  if (k === 'customerRefund') return { ...base, kind: k, customerName: row.customerName, orderId: row.orderId || '', walletGeneral: SELF_LABEL_RE.test(txt(row.fromAccount)) };
  if (k === 'customerPayment') return { ...base, kind: k, customerName: row.customerName, orderId: row.orderId };
  if (k === 'supplierPayment' || k === 'supplierRefund') return { ...base, kind: k, supplierId: row.supplierId, supplierName: row.supplierName, orderId: k === 'supplierRefund' ? (row.orderId || '') : '' };
  if (k === 'taxSettlement') return { ...base, kind: k };
  // manual: money on one side, the counter account on the other (R47 parties when the row has them)
  const out = typ === 'COST' || typ === 'DEDUCTION';
  // R48 round 4 (validator round 3 must-fix): the stored payer / receiver are read AS STORED on every row, corrected or not. A corrected
  // row and its reversal must read the same way so ORIGINAL + REVERSAL + CORRECTED net to zero per value: a reversal (any version) swaps
  // the corrected row's payer / receiver (or copies its stamp), so reading the corrected row from its From / To text instead (round 3)
  // split an old pair (e.g. Utilities -250 / Fuel +250). A correction written by v1.0001323 already stores the parties of its NEW
  // From / To (correctedPartiesOf at write time) and its stamp; one written before (stale parties, stamped by v1.0001322 or not) reads
  // its stored party, the same as a v1.0001322 stamp of it (D5).
  const pr = [row.payer, row.receiver].find((p) => isObj(p) && p.kind !== 'money') || null;
  // R48 round 2 (validator GAP2): a row without R47 lines that names an existing order keeps that order as R47 section 2 M0 did
  // (cnpOfEntry: ORDER = the row's orderId), plus the order's customer and project
  const oid = row.cnpVersion !== 1 && row.orderId && ctx.ordersById.has(String(row.orderId)) ? String(row.orderId) : '';
  return { ...base, kind: 'manual', counterParty: pr, counterLabel: out ? row.toAccount : row.fromAccount, ...(oid ? { orderId: oid } : {}) };
};
// write-time stamp of a ledger row: { v: 2, tags } | null (server.js: Object.assign(row, { cnpAuto }) after the existing write)
export const cnpAutoOfRow = (db, row, kindHint, ctxIn) => {
  const ctx = ctxIn || dimContext(db);
  const mv = movementOfLedgerRow(row, ctx, kindHint);
  if (!mv) return null;
  const tags = autoTagsOfMovement(mv, ctx).map(({ kind, id, name, amount, ofOrder }) => ({ kind, id, name, amount, ...(ofOrder ? { ofOrder: true } : {}) }));
  return tags.length ? { v: 2, tags } : null;
};
// write-time stamp of a supplier payment / refund record (the operations log reads these events from db.supplierPayments): SUPPLIER
// and MONEY (and for a refund ORDER when named, else the supplier wallet). A payment's ORDER / PROJECT / WALLET follow its CURRENT
// allocations and are derived when read (R48-D4).
export const cnpAutoOfSupplierRecord = (db, sp, ctxIn) => {
  if (!isObj(sp)) return null;
  const ctx = ctxIn || dimContext(db);
  const refund = Boolean(sp.isRefund) || Number(sp.amount) < 0;
  const tags = autoTagsOfMovement({ kind: refund ? 'supplierRefund' : 'supplierPayment', amount: sp.amount, supplierId: sp.supplierId, supplierName: sp.supplierName,
    orderId: refund ? (sp.orderId || '') : '', moneyAccount: sp.moneyAccount || '' }, ctx).map(({ kind, id, name, amount }) => ({ kind, id, name, amount }));
  return tags.length ? { v: 2, tags } : null;
};
// a reversal carries the original's automatic tags (stored, else derived now from the original) so the two net to zero
export const cnpAutoCopyOf = (db, orig) => {
  if (!isObj(orig)) return null;
  if (isObj(orig.cnpAuto) && Array.isArray(orig.cnpAuto.tags)) return { v: 2, tags: orig.cnpAuto.tags.map((t) => ({ ...t })) };
  return cnpAutoOfRow(db, orig);
};

// --- read time: the tags of one counted event ---
// The movement of an operations-log event (read time; also for rows written before R48)
const SP_PREFIX = 'sp_';
// R48 round 2 (validator GAP1): the cash box / bank of an event = Treasury's attribution of the same record (cashBankMovements tagOf
// -> moneyAccountOfRecord): a payment its own account, else its ledger row (ledgerEntryId: party entry / Ledger booked payments);
// a voided payment (vpay_ / void_ / voidg_) the void record's own account; a ledger row its own account, else the money account its
// To (in) / From (out) text names (an old void refund row: its own only); a supplier record its own. null when the event names no
// record (the caller then uses the event / row fields). 'UNASSIGNED' is the Treasury answer "none" and stays Unassigned.
const treasuryMoneyOfEvent = (ev, ctx) => {
  const id = String(ev.id || ''), oid = String(ev.orderId || '');
  const list = ctx.moneyList;
  const vr = voidRecordOf(ev, ctx);
  if (vr) return moneyAccountOfRecord(list, 'void', vr.v, null);
  if (oid && id.startsWith(`pay_${oid}_`)) {
    const o = ctx.ordersById.get(oid);
    const p = o && Array.isArray(o.payments) ? o.payments[parseInt(id.slice(`pay_${oid}_`.length), 10)] : null;
    return isObj(p) ? moneyAccountOfRecord(list, 'payment', p, ctx.ledgerById) : null;
  }
  if (id.startsWith(SP_PREFIX) && ctx.spById.has(id.slice(SP_PREFIX.length))) return moneyAccountOfRecord(list, 'supplier', ctx.spById.get(id.slice(SP_PREFIX.length)), null);
  const e = id.startsWith('led_') ? ctx.ledgerById.get(id.slice(4)) : null;
  if (isObj(e)) {
    // R48 round 3 (validator r2 must-fix 1): the ADDITION of a payment voided before order.voidedPayments existed is booked by
    // Treasury on its void row's account (cashBankMovements: the 'legacyVoid' row books the payment and the void, both on that row's
    // own account), so it takes the account of the void the shared matching rule (legacyVoidGroups) gave it, not its own or label one
    const g = legacyVoidGroupOfAddition(e, ctx);
    if (g) return legacyVoidGroupAccount(g, list);
    // R48 round 4 (validator r3 must-fix): an ADDITION of an existing order that no live payment owns and no old void matched (the
    // operations log's 'payment removed before voids were kept') has no Treasury row (cashBankMovements: an order's ADDITION is never
    // a LEDGER_ADDITION; its money is booked only through a payment or a void), so it is counted under Unassigned, never on the cash box
    // its field or To text names (that box would then differ from Treasury). An advance (adv_cust_) keeps its own account (Treasury books it).
    if (e.type === 'ADDITION' && !String(e.id || '').startsWith('adv_cust_') && e.orderId && ctx.ordersById.has(String(e.orderId))) return UNASSIGNED_MONEY_ACCOUNT;
    return moneyAccountOfRecord(list, isVoidRefund(e) && !e.voidRecorded ? 'legacyVoid' : 'ledger', e, null);
  }
  return null;
};
// the legacyVoidGroups void whose ADDITION is this ledger row (the map is built once per context; null when none)
const legacyVoidGroupOfAddition = (e, ctx) => {
  if (!ctx.lvgByAddition) {
    ctx.lvgByAddition = new Map();
    legacyVoidGroups(ctx.orders, arr(ctx.d.ledger)).byOrder.forEach((groups) => arr(groups).forEach((g) => { if (g && g.addition) ctx.lvgByAddition.set(g.addition, g); }));
  }
  return ctx.lvgByAddition.get(e) || null;
};
// the account of an old void: its rows' own account (Treasury 'legacyVoid'). The rows of one old void request were written together
// with the same fields; rows on two accounts (no version wrote them) give the account of the largest row.
const legacyVoidGroupAccount = (g, list) => {
  const rows = arr(g.rows).filter(isObj).slice().sort((a, b) => Math.abs(Number(b.amount) || 0) - Math.abs(Number(a.amount) || 0));
  return rows.length ? moneyAccountOfRecord(list, 'legacyVoid', rows[0], null) : UNASSIGNED_MONEY_ACCOUNT;
};
const eventMovement = (ev, row, ctx) => {
  const t = String(ev.type || '').toUpperCase();
  const amount = ev.amount;
  const tma = treasuryMoneyOfEvent(ev, ctx);
  const evMa = ev.moneyAccount && String(ev.moneyAccount) !== UNASSIGNED_MONEY_ACCOUNT ? ev.moneyAccount : '';
  const ma = tma !== null ? tma : (evMa || (row && row.moneyAccount) || '');
  if (t === 'CUSTOMER_PAYMENT' || t === 'PAYMENT_VOID') return { kind: 'customerPayment', amount, customerName: ev.customerName, orderId: ev.orderId, moneyAccount: ma };
  if (t === 'CUSTOMER_ADVANCE') { const m = row ? movementOfLedgerRow(row, ctx, 'customerAdvance') : null; return { ...(m || { kind: 'customerAdvance', customerName: ev.customerName }), amount, moneyAccount: ma }; }
  if (t === 'CUSTOMER_REFUND') { const m = row ? movementOfLedgerRow(row, ctx, 'customerRefund') : null; return { ...(m || { kind: 'customerRefund', customerName: ev.customerName, orderId: ev.orderId }), amount, moneyAccount: ma }; }
  if (t === 'SUPPLIER_PAYMENT' || t === 'SUPPLIER_REFUND') {
    const sp = ctx.spById.get(String(ev.id || '').slice(SP_PREFIX.length)) || null;
    return { kind: t === 'SUPPLIER_PAYMENT' ? 'supplierPayment' : 'supplierRefund', amount, supplierId: sp ? sp.supplierId : '', supplierName: (sp && sp.supplierName) || ev.supplierName, orderId: t === 'SUPPLIER_REFUND' && sp ? (sp.orderId || '') : '', moneyAccount: ma };
  }
  if (t === 'TAX_SETTLEMENT') return { kind: 'taxSettlement', amount, moneyAccount: ma };
  if (t === 'MANUAL_ENTRY') {
    // R47 M0 took the order from the row, else from the event
    const evOid = ev.orderId && ctx.ordersById.has(String(ev.orderId)) && !(row && row.cnpVersion === 1) ? { orderId: String(ev.orderId) } : {};
    if (row) { const m = movementOfLedgerRow(row, ctx, 'manual'); if (m) return { ...evOid, ...m, amount, moneyAccount: ma }; }
    return { kind: 'manual', amount, moneyAccount: ma, counterLabel: ev.direction === 'out' ? ev.toAccount : ev.fromAccount, ...evOid };
  }
  return null;
};
// a supplier payment's ORDER / PROJECT / WALLET by its CURRENT allocations (R48-D4), scaled to the event amount
const allocationTags = (ctx, sp, amount) => {
  const total = r2(Math.abs(Number(sp.amount) || 0));
  if (!(total > 0)) return [];
  const byOrder = new Map();
  arr(sp.allocations).forEach((a) => { if (!isObj(a) || !a.orderId) return; const v = Number(a.amount) || 0; byOrder.set(String(a.orderId), r2((byOrder.get(String(a.orderId)) || 0) + v)); });
  const tags = [];
  let used = 0;
  const f = amount / total;
  const projAmt = new Map();
  byOrder.forEach((v, oid) => {
    if (!(v > 0.004)) return;
    const a = r2(Math.min(v, r2(total - used)) * f);
    if (!(a > 0.004)) return;
    used = r2(used + v);
    const o = ctx.ordersById.get(oid);
    tags.push(o ? { ...orderTag(o, a), source: 'auto', byAllocation: true } : { kind: 'ORDER', id: orderCnpId(oid), name: `PO ${oid}`, amount: a, source: 'auto', byAllocation: true });
    const p = o ? projectOfOrder(o, ctx.orders) : '';
    const oc = o ? findCustomer(ctx, o.customerName) : null;
    if (p && oc) { const pid = projectCnpId(oc.id, p); const prev = projAmt.get(pid); projAmt.set(pid, prev ? { ...prev, amount: r2(prev.amount + a) } : { ...projectTag(oc, p, a), source: 'auto', byAllocation: true }); }
  });
  tags.push(...projAmt.values());
  const s = findSupplier(ctx, sp.supplierId, sp.supplierName);
  const rest = r2(amount - r2(Math.min(used, total) * f));
  if (s && rest > 0.004) tags.push({ ...supplierWalletTag(s, rest), source: 'auto', byAllocation: true });
  return tags;
};
// party rows (customer / supplier entries): their stored ORDER / PROJECT / WALLET lines chose where the money went (A1 / A2): facts
export const isPartyRow = (row) => {
  if (!isObj(row)) return false;
  if (isObj(row.payer) && ['customer', 'supplier'].includes(row.payer.kind)) return true;
  if (isObj(row.receiver) && ['customer', 'supplier'].includes(row.receiver.kind)) return true;
  const cat = String(row.category || '').toLowerCase(), typ = String(row.type || '').toUpperCase(), id = String(row.id || '');
  return cat === 'customer advance' || cat === 'customer refunds' || cat === 'supplier payment' || cat === 'supplier refund' || id.startsWith('adv_cust_') || id.startsWith('sp_ledg_') || typ === 'REFUND' || (typ === 'ADDITION' && Boolean(row.orderId));
};
const scaleTags = (tags, f) => (Math.abs(f - 1) > 1e-9 ? tags.map((t) => ({ ...t, amount: r2(t.amount * f) })) : tags);
// The ledger row of an event for the dimension view: as R47 (ledgerId, led_<id>, sp_ -> sp_ledg_), and the cash row of a voided
// payment (vpay_ / void_ / voidg_: the payment's own ADDITION by its payment id).
const voidRecordOf = (ev, ctx) => {
  const id = String(ev.id || ''), oid = String(ev.orderId || '');
  const m = id.match(/^(vpay|void|voidg)_/);
  if (!m || !oid) return null;
  const rest = id.slice(m[0].length);
  if (!rest.startsWith(`${oid}_`)) return null;
  const idx = parseInt(rest.slice(oid.length + 1), 10);
  const o = ctx.ordersById.get(oid);
  const v = o && Array.isArray(o.voidedPayments) ? o.voidedPayments[idx] : null;
  return isObj(v) ? { o, v, kind: m[1] } : null;
};
const rowOfEvent = (ev, ctx) => {
  const id = String(ev.id || '');
  if (ev.ledgerId && ctx.ledgerById.has(String(ev.ledgerId)) && !id.startsWith('voidg_')) return ctx.ledgerById.get(String(ev.ledgerId));
  if (id.startsWith('led_') && ctx.ledgerById.has(id.slice(4))) return ctx.ledgerById.get(id.slice(4));
  if (id.startsWith(SP_PREFIX) && ctx.ledgerById.has(`sp_ledg_${id.slice(3)}`)) return ctx.ledgerById.get(`sp_ledg_${id.slice(3)}`);
  const vr = voidRecordOf(ev, ctx);
  if (vr && vr.v.payId) return ctx.payRowByPayId.get(`${vr.o.id}|${vr.v.payId}`) || null;
  return null;
};
export const cnpRowOfEvent = (ev, ctx) => rowOfEvent(ev, ctx); // R48 release 2: the ledger row of an event (Ledger list chips)
// tagsOfEvent: { nature, tags: [{ kind, id, name, amount, source: 'auto' | 'manual' | 'derived', byAllocation? }] }, amounts of the
// event (stored amounts re-scaled to the event amount). Per kind: the entry's stored lines of that kind win (manual tags, and the
// A1 / A2 lines of a party row), else its stamped automatic tags, else the read-time derivation.
export const tagsOfEvent = (ev, rowIn, ctx) => {
  const amount = r2(Math.abs(Number(ev && ev.amount) || 0));
  const row = rowIn === undefined ? rowOfEvent(ev, ctx) : rowIn;
  const rowAmt = row ? r2(Math.abs(Number(row.amount) || 0)) : 0;
  const f = rowAmt > 0 ? amount / rowAmt : 1;
  const t = String(ev.type || '').toUpperCase();
  const vr = t === 'PAYMENT_VOID' || t === 'CUSTOMER_PAYMENT' ? voidRecordOf(ev, ctx) : null;
  // stored lines (R47)
  let nature = null;
  const stored = [];
  if (row && row.cnpVersion === 1) {
    nature = row.nature === 'EXPENSE' || row.nature === 'INCOME' ? row.nature : null;
    const party = isPartyRow(row);
    arr(row.cnp).filter(isObj).forEach((l) => {
      const k = kindOfValueId(l.cnpId);
      stored.push({ kind: k, id: String(l.cnpId), amount: r2(Number(l.amount) * f), source: party && AUTO_KINDS_OF_PARTY_ROW.includes(k) ? 'auto' : 'manual' });
    });
  }
  if (!nature) nature = defaultNatureOfEvent(ev);
  // automatic tags: stamped on the supplier record / ledger row, else derived now
  const sp = t === 'SUPPLIER_PAYMENT' || t === 'SUPPLIER_REFUND' ? ctx.spById.get(String(ev.id || '').slice(SP_PREFIX.length)) : null;
  const stamp = (sp && isObj(sp.cnpAuto) && Array.isArray(sp.cnpAuto.tags) ? { src: sp, tags: sp.cnpAuto.tags } : null)
    || (row && isObj(row.cnpAuto) && Array.isArray(row.cnpAuto.tags) ? { src: row, tags: row.cnpAuto.tags } : null);
  let auto;
  if (stamp) {
    const base = r2(Math.abs(Number(stamp.src.amount) || 0));
    const g = base > 0 ? amount / base : 1;
    auto = stamp.tags.filter(isObj).map((x) => ({ kind: String(x.kind), id: String(x.id), name: txt(x.name), amount: r2(Number(x.amount) * g), source: 'auto', ...(x.ofOrder ? { ofOrder: true } : {}) }));
  } else {
    let mv = eventMovement(ev, vr ? null : row, ctx);
    if (mv && vr && t === 'PAYMENT_VOID') {
      // a void mirrors the voided payment (its payer, order, project and cash box); voidg_: the part refunded out of the holder's
      // general wallet also carries that wallet
      const payer = (String(ev.toAccount || '').match(/^Customer (.+)$/) || [])[1];
      mv = { ...mv, customerName: txt(payer) || ev.customerName };
    }
    auto = mv ? autoTagsOfMovement(mv, ctx).map((x) => ({ ...x, source: 'derived' })) : [];
  }
  if (vr && t === 'PAYMENT_VOID' && vr.kind === 'voidg') {
    const holder = findCustomer(ctx, ev.customerName);
    if (holder && !auto.some((x) => x.kind === 'WALLET')) auto.push({ ...customerWalletTag(holder, amount), source: 'derived' });
  }
  if (sp && !(sp.isRefund || Number(sp.amount) < 0)) auto = [...auto.filter((x) => !AUTO_KINDS_OF_PARTY_ROW.includes(x.kind)), ...allocationTags(ctx, sp, amount)];
  const storedKinds = new Set(stored.map((x) => x.kind));
  const tags = [...stored, ...auto.filter((x) => !storedKinds.has(x.kind))];
  // one value at most once per entry (the first wins)
  const seen = new Set();
  return { nature, tags: tags.filter((x) => (seen.has(x.id) ? false : (seen.add(x.id), true))) };
};

// display name of a value id (current master name; the stored name with "(removed)" when the record is gone)
export const valueNameOf = (ctx, id, storedName, isAr = false) => {
  const s = String(id || '');
  const k = kindOfValueId(s);
  const rem = (n) => `${n || s}${isAr ? ' (محذوف)' : ' (removed)'}`;
  const after = (p) => s.slice(p.length);
  switch (k) {
    case 'CUSTOMER': { const c = ctx.custById.get(after('CUSTOMER:')); return c ? txt(c.name) : rem(storedName); }
    case 'SUPPLIER': { const x = ctx.supById.get(after('SUPPLIER:')); return x ? (txt(x.name) || x.id) : rem(storedName); }
    case 'ORDER': { const o = ctx.ordersById.get(after(CNP_ORDER_PREFIX)); return o ? (isAr ? `أمر شراء ${poOf(o)}` : orderLabel(o)) : rem(storedName); }
    case 'PROJECT': { const m = s.match(/^PROJECT:([^:]*):(.*)$/); const c = m ? ctx.custById.get(m[1]) : null; const p = m ? decodeURIComponent(m[2]) : ''; return c ? (isAr ? `${c.name} / مشروع ${p}` : `${c.name} / Project ${p}`) : rem(storedName); }
    case 'WALLET': { const m = s.match(/^PARTY:(customer|supplier):(.*)$/); if (m && m[1] === 'customer') { const c = ctx.custById.get(m[2]); return c ? (isAr ? `${c.name} (المحفظة العامة)` : `${c.name} (general wallet)`) : rem(storedName); } const x = m ? ctx.supById.get(m[2]) : null; return x ? (isAr ? `${x.name} (محفظة المورد)` : `${x.name} (supplier wallet)`) : rem(storedName); }
    case 'MONEY': { if (s === CNP_MONEY_UNASSIGNED) return isAr ? UNASSIGNED_MONEY_NAME.ar : UNASSIGNED_MONEY_NAME.en; const m = findMoneyAccount(ctx.moneyList, after('MONEY:')); return m && String(m.id) === after('MONEY:') ? (isAr ? (txt(m.nameAr) || txt(m.name)) : txt(m.name)) : rem(storedName); }
    case 'LEDGER': { const n = ctx.ledgerAccounts.get(after('LEDGER:')); return n || (storedName ? txt(storedName) : after('LEDGER:')); }
    case 'TAX': return isAr ? TAX_NAME.ar : TAX_NAME.en;
    case 'USER': { const u = ctx.usersByName.get(after('USER:')); return u ? `${txt(u.name) || txt(u.username)} (${txt(u.username)})` : rem(storedName || after('USER:')); }
    default: { const a = ctx.cnpById.get(s); return a ? (isAr ? (txt(a.nameAr) || txt(a.name)) : txt(a.name)) : rem(storedName); }
  }
};

// counted events with their R48 tags (one pass over the operations log): [{ ev, row, nature, sign, amount, tags }]
const countedEventsR48 = (db, o = {}) => {
  const d = isObj(db) ? db : {};
  const ctx = o.ctx || dimContext(d);
  const aso = o.asoLeftOut instanceof Set ? o.asoLeftOut : new Set(arr(o.asoLeftOut).map(String));
  const all = computeOperationsLog(d, { asoLeftOut: aso });
  const tz = o.tzMin !== undefined && o.tzMin !== null && o.tzMin !== '' && Number.isFinite(Number(o.tzMin)) ? Number(o.tzMin) : null;
  const out = [];
  filterOperations(all, { from: o.from || '', to: o.to || '', tzMin: tz }).forEach((ev) => {
    if (!ev || !COUNTED_DIRS.includes(ev.direction) || NOT_COUNTED_TYPES.includes(String(ev.type || '').toUpperCase())) return;
    const amount = r2(Math.abs(Number(ev.amount) || 0));
    if (!(amount > 0)) return;
    const row = rowOfEvent(ev, ctx);
    const { nature, tags } = tagsOfEvent(ev, row, ctx);
    const sign = (nature === 'EXPENSE' && ev.direction === 'out') || (nature === 'INCOME' && ev.direction === 'in') ? 1 : -1;
    out.push({ ev, row, nature, sign, amount, tags });
  });
  return { ctx, events: out };
};
const matchesQ = (v, q) => { const s = canonName(q); if (!s) return true; return canonName(v.name).includes(s) || canonName(v.nameAr).includes(s) || canonName(v.id).includes(s); };
export const CNP_PAGE_SIZE = 200;

// Positions of ONE kind (3.5): rows per value of the kind, the kind's Unallocated, the Total (the same for every kind) and the
// reconcile line against the operations log (A8). slice = a value id of another kind: only entries tagged with it, amounts scaled by
// that tag's share (Odoo pivot rule). includeZero lists every value of the kind (paged by 200, q = search in English / Arabic).
export const computeCnpDimension = (db, opts = {}) => {
  const o = opts || {};
  const kind = String(o.kind || 'CUSTOM');
  if (!isDimensionKind(kind)) return { refusal: T(`Refused: the kind "${txt(o.kind)}" is not one of ${DIMENSION_KINDS.join(', ')}.`, `مرفوض: النوع "${txt(o.kind)}" ليس من الأنواع المعروفة.`) };
  const slice = txt(o.slice);
  const isAr = Boolean(o.isAr);
  const { ctx, events } = countedEventsR48(db, o);
  const pos = new Map();
  const un = { income: 0, expense: 0, net: 0, count: 0 };
  const tot = { income: 0, expense: 0 };
  const ops = { in: 0, out: 0 };
  const addTo = (b, nature, signed) => { if (nature === 'INCOME') b.income = r2(b.income + signed); else b.expense = r2(b.expense + signed); };
  events.forEach(({ ev, nature, sign, amount, tags }) => {
    let w = 1, weight = amount;
    if (slice) {
      const st = tags.find((x) => x.id === slice);
      if (!st) return;
      w = amount > 0 ? st.amount / amount : 0; weight = st.amount;
    }
    let used = 0;
    tags.filter((x) => x.kind === kind).forEach((x) => {
      const a = r2(x.amount * w);
      if (!pos.has(x.id)) pos.set(x.id, { cnpId: x.id, kind, name: valueNameOf(ctx, x.id, x.name, false), nameAr: valueNameOf(ctx, x.id, x.name, true), active: true, income: 0, expense: 0, net: 0, count: 0 });
      const b = pos.get(x.id); addTo(b, nature, sign * a); b.count += 1; used = r2(used + a);
    });
    const rest = r2(weight - used);
    if (rest > 0.004) { addTo(un, nature, sign * rest); un.count += 1; }
    addTo(tot, nature, sign * weight);
    if (ev.direction === 'in') ops.in = r2(ops.in + weight); else ops.out = r2(ops.out + weight);
  });
  const values = new Map(dimensionValues(ctx.d, kind, { includeInactive: true }).map((v) => [v.id, v]));
  pos.forEach((b) => { const v = values.get(b.cnpId); if (v) b.active = v.active !== false; });
  let rows = Array.from(pos.values()).map((b) => ({ ...b, net: r2(b.income - b.expense) }));
  if (o.includeZero) values.forEach((v) => { if (!pos.has(v.id) && (v.active !== false || o.includeInactive)) rows.push({ cnpId: v.id, kind, name: v.name, nameAr: v.nameAr, active: v.active !== false, income: 0, expense: 0, net: 0, count: 0 }); });
  // a disabled CUSTOM account is hidden unless includeInactive (the R47 rule of the tab); a closed cash box / bank with movement stays
  if (!o.includeInactive) rows = rows.filter((b) => b.active !== false || (kind !== 'CUSTOM' && b.count > 0));
  if (o.q) rows = rows.filter((b) => matchesQ(b, o.q));
  rows.sort((a, b) => String(isAr ? a.nameAr : a.name).localeCompare(String(isAr ? b.nameAr : b.name)));
  const totalRows = rows.length;
  const pageSize = o.includeZero ? CNP_PAGE_SIZE : Math.max(totalRows, 1);
  const pages = Math.max(1, Math.ceil(totalRows / pageSize));
  const page = Math.min(Math.max(1, parseInt(o.page, 10) || 1), pages);
  if (o.includeZero) rows = rows.slice((page - 1) * pageSize, page * pageSize);
  un.net = r2(un.income - un.expense);
  const totals = { income: r2(tot.income), expense: r2(tot.expense), net: r2(tot.income - tot.expense) };
  const opsNet = r2(ops.in - ops.out);
  const sv = slice ? { id: slice, kind: kindOfValueId(slice), name: valueNameOf(ctx, slice, '', false), nameAr: valueNameOf(ctx, slice, '', true) } : null;
  return { from: o.from || '', to: o.to || '', kind, slice: sv, includeZero: Boolean(o.includeZero), q: txt(o.q), page, pages, pageSize, totalRows,
    rows, unallocated: un, totals, reconcile: { totalIn: r2(ops.in), totalOut: r2(ops.out), net: opsNet, equal: Math.abs(opsNet - totals.net) < 0.005 } };
};

// drill-down of one value of a kind (or UNALLOCATED of that kind): every entry with its money account, counter account, order,
// project, nature, entry amount, counted amount and all its tags (auto / manual / derived)
export const cnpDimensionEntries = (db, opts = {}) => {
  const o = opts || {};
  const kind = String(o.kind || 'CUSTOM');
  if (!isDimensionKind(kind)) return { refusal: T(`Refused: the kind "${txt(o.kind)}" is not one of ${DIMENSION_KINDS.join(', ')}.`, `مرفوض: النوع "${txt(o.kind)}" ليس من الأنواع المعروفة.`) };
  const cnpId = String(o.cnpId || '');
  const slice = txt(o.slice);
  const { ctx, events } = countedEventsR48(db, o);
  const rows = [];
  events.forEach(({ ev, row, nature, sign, amount, tags }) => {
    let w = 1;
    if (slice) { const st = tags.find((x) => x.id === slice); if (!st) return; w = amount > 0 ? st.amount / amount : 0; }
    const mine = tags.filter((x) => x.kind === kind);
    let lineAmount;
    if (cnpId === CNP_UNALLOCATED) lineAmount = r2((amount - mine.reduce((t, x) => t + x.amount, 0)) * w);
    else { const x = mine.find((y) => y.id === cnpId); lineAmount = x ? r2(x.amount * w) : 0; }
    if (!(lineAmount > 0.004)) return;
    const first = (k) => tags.find((x) => x.kind === k) || null;
    const nm = (x) => (x ? { id: x.id, name: valueNameOf(ctx, x.id, x.name, false), nameAr: valueNameOf(ctx, x.id, x.name, true) } : null);
    const money = first('MONEY');
    // the order's customer on a manual cost / addition (ofOrder) is not its counter account
    const counter = ['CUSTOMER', 'SUPPLIER', 'LEDGER', 'TAX', 'USER'].map((k) => tags.find((x) => x.kind === k && !x.ofOrder) || null).find(Boolean) || null;
    const counterLabel = counter ? nm(counter) : (() => { const l = ev.direction === 'out' ? ev.toAccount : ev.fromAccount; return { id: '', name: txt(l), nameAr: txt(l) }; })();
    const ords = tags.filter((x) => x.kind === 'ORDER'), prjs = tags.filter((x) => x.kind === 'PROJECT');
    rows.push({ eventId: String(ev.id || ''), ...(row && row.id ? { ledgerId: String(row.id) } : {}), date: ev.date || '', description: ev.description || '', type: ev.type || '',
      moneyAccount: money ? nm(money) : { id: CNP_MONEY_UNASSIGNED, name: UNASSIGNED_MONEY_NAME.en, nameAr: UNASSIGNED_MONEY_NAME.ar },
      counterAccount: counterLabel,
      order: ords.length ? { id: ords.map((x) => x.id).join(','), name: ords.map((x) => valueNameOf(ctx, x.id, x.name, false)).join(', '), nameAr: ords.map((x) => valueNameOf(ctx, x.id, x.name, true)).join('، ') } : null,
      project: prjs.length ? { id: prjs.map((x) => x.id).join(','), name: prjs.map((x) => valueNameOf(ctx, x.id, x.name, false)).join(', '), nameAr: prjs.map((x) => valueNameOf(ctx, x.id, x.name, true)).join('، ') } : null,
      payerLabel: row && isObj(row.payer) ? partyLabel(row.payer) : (ev.fromAccount || ''), receiverLabel: row && isObj(row.receiver) ? partyLabel(row.receiver) : (ev.toAccount || ''),
      nature, direction: ev.direction, amount, lineAmount, signed: r2(sign * lineAmount),
      derived: tags.some((x) => x.source === 'derived'),
      tags: tags.map((x) => ({ kind: x.kind, id: x.id, name: valueNameOf(ctx, x.id, x.name, false), nameAr: valueNameOf(ctx, x.id, x.name, true), amount: x.amount, source: x.source, ...(x.byAllocation ? { byAllocation: true } : {}) })) });
  });
  return { kind, cnpId, slice: slice || null, rows: rows.sort((a, b) => String(b.date).localeCompare(String(a.date))) };
};

// R48 release 2 (WP-D): the kinds R47 knew (the no-kind "CnP accounts" view counts only these); every other kind is R48 analysis
export const R47_LINE_KINDS = ['CUSTOM', 'ORDER', 'PROJECT', 'WALLET'];
export const R48_ONLY_KINDS = ['CUSTOMER', 'SUPPLIER', 'MONEY', 'LEDGER', 'TAX', 'USER'];
// R48 release 2 round 2: every value a stored CnP line may name (CnP accounts, orders, projects, wallets AND the values of the new
// kinds: customers, suppliers, cash boxes / banks, ledger accounts, tax, users), disabled ones included so a refusal names them.
// The one resolver of Edit CnP and of Reverse / Correct (server.js), so a line accepted on an entry is accepted again there.
export const cnpValueAccountList = (db, opts = {}) => [...cnpAccountList(db, { ...opts, includeInactive: true }), ...R48_ONLY_KINDS.flatMap((k) => dimensionValues(db, k, { includeInactive: true }))];
// The automatic tags of an entry PLANNED in Ledger > Add entry (before it is written), from its payer and receiver: the cash box /
// bank, the ledger account or system user, the customer or supplier. They are what the server stamps when the entry is written
// (cnpAutoOfRow), so their kinds are locked for manual lines (R48-D2). A customer / supplier entry (A1 / A2) also fixes the order,
// project and wallet kinds: its picks decide where the money goes. { cnpAllowed, partySide, tags: [{ kind, id, name }], locked }
export const entryAutoOfPair = (payer, receiver) => {
  const plan = planEntry(payer, receiver);
  if (!plan.ok || !plan.cnpAllowed) return { cnpAllowed: false, partySide: false, tags: [], locked: [] };
  const tags = [];
  [payer, receiver].forEach((p) => {
    if (!isObj(p) || !txt(p.id)) return;
    const id = txt(p.id), name = txt(p.name) || id;
    if (p.kind === 'money') tags.push({ kind: 'MONEY', id: moneyCnpId(id), name });
    else if (p.kind === 'ledger') tags.push({ kind: 'LEDGER', id: ledgerCnpId(id), name: id });
    else if (p.kind === 'user') tags.push({ kind: 'USER', id: userCnpId(id), name: id });
    else if (p.kind === 'customer') tags.push({ kind: 'CUSTOMER', id: customerCnpId(id), name });
    else if (p.kind === 'supplier') tags.push({ kind: 'SUPPLIER', id: supplierCnpId(id), name });
  });
  const locked = new Set(tags.map((t) => t.kind));
  if (plan.partySide) ['ORDER', 'PROJECT', 'WALLET'].forEach((k) => locked.add(k));
  return { cnpAllowed: true, partySide: Boolean(plan.partySide), tags, locked: DIMENSION_KINDS.filter((k) => locked.has(k)) };
};
// R48 release 2: lines of one entry split over the booked parts of a customer / supplier entry (each part gets the same percent of
// each line). Round 2: exact to the cent: every line keeps its whole amount over the parts (largest remainder), a part never
// carries more than its own amount in one kind (the lines of a kind are placed one after the other into what the part has left),
// so no cent is lost or added and no kind goes above 100 % of a part.
export const spreadLinesOverParts = (lines, partAmounts, total) => {
  const P = arr(partAmounts).map((x) => Math.max(0, Math.round(Number(x) * 100) || 0));
  const sumP = P.reduce((t, x) => t + x, 0);
  const T = Math.round(Number(total) * 100) || 0;
  const out = P.map(() => []);
  if (!(T > 0) || !(sumP > 0)) return out;
  const used = new Map(); // kind -> cents used per part
  arr(lines).forEach((l) => {
    const k = kindOfValueId(String((l && l.cnpId) || ''));
    if (!used.has(k)) used.set(k, P.map(() => 0));
    const u = used.get(k);
    const a0 = Math.max(0, Math.round(Number(l && l.amount) * 100) || 0);
    const a = Math.min(sumP, sumP === T ? a0 : Math.round(a0 * sumP / T));
    const ideal = P.map((p) => (a * p) / sumP);
    const cap = P.map((p, i) => Math.max(0, p - u[i]));
    const al = ideal.map((x, i) => Math.min(cap[i], Math.floor(x + 1e-9)));
    let rest = a - al.reduce((t, x) => t + x, 0);
    const order = P.map((_, i) => i).sort((x, y) => ((ideal[y] - al[y]) - (ideal[x] - al[x])) || (P[y] - P[x]) || (x - y));
    while (rest > 0) {
      let moved = false;
      for (const i of order) { if (rest > 0 && al[i] < cap[i]) { al[i] += 1; rest -= 1; moved = true; } }
      if (!moved) break; // no room left (only when the parts do not hold the line; never for a valid entry)
    }
    al.forEach((c, i) => {
      u[i] += c;
      if (c > 0) out[i].push({ cnpId: l.cnpId, amount: c / 100, pct: P[i] > 0 ? r2((c / P[i]) * 100) : 0 });
    });
  });
  return out;
};

// Edit CnP (R48): the kinds an entry's document fixes (auto tags; R48-D2: locked) and the entry's manual tags
export const lockedKindsOf = (db, row, ev) => {
  const ctx = dimContext(db);
  const r = tagsOfEvent(ev || { amount: row && row.amount, type: '', direction: '' }, row, ctx);
  return { ctx, locked: new Set(r.tags.filter((x) => x.source !== 'manual').map((x) => x.kind)), tags: r.tags };
};

// Dry-run counts (scripts/cnp_dryrun.cjs): events per source and tags per kind, no names, no amounts per value
export const cnpDimensionCounts = (db) => {
  const { events } = countedEventsR48(db, {});
  const perKind = Object.fromEntries(DIMENSION_KINDS.map((k) => [k, { events: 0, auto: 0, manual: 0, derived: 0 }]));
  let stamped = 0;
  events.forEach(({ row, tags }) => {
    if (row && isObj(row.cnpAuto)) stamped += 1;
    const seen = new Set();
    tags.forEach((x) => { const p = perKind[x.kind]; if (!p) return; p[x.source] = (p[x.source] || 0) + 1; if (!seen.has(x.kind)) { p.events += 1; seen.add(x.kind); } });
  });
  const totals = DIMENSION_KINDS.map((k) => computeCnpDimension(db, { kind: k }).totals.net);
  return { countedEvents: events.length, stampedRows: stamped, perKind, totalsEqualForAllKinds: totals.every((t) => Math.abs(t - totals[0]) < 0.005), totalNet: totals[0] };
};
