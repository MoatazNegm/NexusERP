// R47 (user request 2026-12-10): CnP (Cost & Profit) accounts. A ledger entry = amount + PAYER + RECEIVER (customers, Settings
// accounts = money accounts + ledger accounts, suppliers, system users; no wallets, no POs) plus 0..20 CnP lines that inherit
// Expense / Income from the entry. CnP lines are analytics (positions per CnP account). Design: agent-briefs/erp-cnp-design.md.
// Amendments A1 + A2 (user 2026-12-10): on an entry between a customer or supplier and a cash box / bank ("party entry") the CnP
// picks also say WHERE the money goes: the picked orders of that party are filled oldest first, then the picked project wallet,
// else the party's general wallet (planPartyDestination; the server recomputes it and books all parts or nothing).
// Pure functions, no I/O: imported by the server (shared/cnpRoutes.js) and by the screens.
import { planMove, canonName } from './accountMoves.js';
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
  orders.forEach((o) => {
    if (!isObj(o) || !o.id || isRejectedStatus(o.status)) return;
    const c = custByName.get(o.customerName);
    const po = poOf(o);
    const label = /^po[\s-]/i.test(po) ? po : `PO ${po}`;
    const acc = { id: orderCnpId(o.id), kind: 'ORDER', name: label, nameAr: `أمر شراء ${po}`, active: true, orderId: o.id, poNumber: po,
      orderDate: txt(o.orderDate || o.createdAt || ''), customerName: txt(o.customerName), ...(c ? { customerId: c.id } : {}) };
    if (opts && typeof opts.supplierIdsOf === 'function') { const s = arr(opts.supplierIdsOf(o)); if (s.length) acc.supplierIds = Array.from(new Set(s.map(String))); }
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
    out.push({ cnpId: l.cnpId, amount: v.amount, pct: v.pct, byPct: v.byPct });
  }
  remainderRule(out, amt);
  const sum = r2(out.reduce((t, x) => t + x.amount, 0));
  if (sum > amt + 0.004) return { ok: false, refusal: refusal(`the CnP lines add up to ${fmt(sum)} L.E., more than the entry amount ${fmt(amt)} L.E.`, `مجموع البنود ${fmt(sum)} ج.م أكبر من مبلغ القيد ${fmt(amt)} ج.م.`) };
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
const orderOfParty = (acc, side) => (side.party === 'customer' ? (txt(acc.customerId) ? acc.customerId === txt(side.ref.id) : txt(acc.customerName) === txt(side.ref.name)) : arr(acc.supplierIds).includes(txt(side.ref.id)));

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
  const customs = [], orderPicks = [];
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
      if (side.dir === 'in' && side.party === 'supplier') return { ok: false, refusal: refusal(`a supplier refund comes out of the supplier's unallocated advance, not out of ${accountName(acc)}. Pick the supplier only.`, `يأتي رد المورد من دفعته المقدمة غير المخصصة، وليس من ${accountName(acc)}. اختر المورد فقط.`) };
      orderPicks.push({ cnpId: acc.id, orderId: acc.orderId, poNumber: acc.poNumber || txt(acc.orderId), orderDate: acc.orderDate || '', due: Number(isObj(dues) ? dues[acc.orderId] : 0) || 0 });
      continue;
    }
    return { ok: false, refusal: refusal(`the CnP account ${accountName(acc)} cannot be used here.`, `لا يمكن استخدام حساب ${accountName(acc)} هنا.`) };
  }
  if (project && partyLine) return { ok: false, refusal: refusal(`pick either the project wallet ${project.projectName} or ${pname}'s general wallet, not both.`, `اختر محفظة المشروع ${project.projectName} أو المحفظة العامة لـ ${pname}، وليس كليهما.`) };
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
    let lines = c.lines;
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
      addTo(tot, nature, sign * l.amount);
    });
    const rest = r2(amount - used);
    if (rest > 0.004) { addTo(un, nature, sign * rest); un.count += 1; addTo(tot, nature, sign * rest); }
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
