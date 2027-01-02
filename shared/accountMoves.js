// R46 (user order 2026-12-05): every money movement form (Ledger > Add entry, Ledger > Correct, Treasury & Bank > Transfer) offers
// ALL accounts money can go from or to: the company cash boxes and banks (money accounts), every customer (general wallet, each
// project wallet, each PO), every supplier, and the other ledger accounts of Settings > Ledger accounts. Wallets are not separate
// entries: the customer (or its project / PO) IS the account. ONE pair rule (planMove) decides what a movement records; the
// screen sends it to the app's existing action for that pair (each action keeps its own server checks), and the server refuses a
// generic ledger entry that names a customer or supplier account (shared/accountMovesRoutes.js), so a customer or supplier
// movement can only be booked through its own action.
//
// Account keys: MA:<money account id> | CUST:<customer id> (general wallet) | CPRJ:<customer id>:<project> (project wallet) |
// CPO:<order id> (money on that PO); the project in a CPRJ key is URI-encoded | SUP:<supplier id> (supplier general wallet = unallocated advances) | LED:<ledger account name>.
const norm = (s) => String(s === undefined || s === null ? '' : s).trim().toLowerCase();
const txt = (s) => String(s === undefined || s === null ? '' : s).trim();
const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const REJECTED = 'REJECTED';
import { orderRateProblem } from './walletView.js';
import { contractValueLE } from './arap.js';
import { blanketRootOf, callOffsOfBlanket, isBlanketRootOrder, isRejectedStatus } from './orderMoney.js';

// R46 fix round (validator G2, supervisor decision 2026-12-05): ONE customer match for the money movement list AND the server.
// The app's wallet-transfer action finds a PO only when the order's stored customer name is EXACTLY the customer's name (seen through
// the app's own requests: a trailing space, a leading space or another letter case is "not found"). So a PO belongs to a customer
// for a money movement only when exactly one customer carries exactly that name. A PO whose stored name differs only in spaces or
// letter case is still listed under the customer it resembles, with the reason, and cannot be chosen.
export const exactCustomersOf = (order, customers = []) => {
  const n = order && typeof order.customerName === 'string' ? order.customerName : null;
  if (n === null) return [];
  return (customers || []).filter((c) => c && typeof c.name === 'string' && c.name === n);
};
export const poCustomerProblem = (order, customer, customers = []) => {
  const ex = exactCustomersOf(order, customers);
  const po = txt(order && (order.internalOrderNumber || order.customerReferenceNumber || order.id));
  if (ex.length === 1 && customer && ex[0].id === customer.id) return null;
  const stored = String(order && order.customerName === undefined ? '' : order && order.customerName);
  if (ex.length > 1) return T(`PO ${po} cannot be chosen: ${ex.length} customers carry exactly the name "${stored}", so the PO does not name one customer for certain. Rename one of those customers first.`,
    `لا يمكن اختيار أمر الشراء ${po}: يحمل ${ex.length} عملاء الاسم "${stored}" نفسه تماماً، فلا يحدد أمر الشراء عميلاً واحداً بيقين. غيّر اسم أحد هؤلاء العملاء أولاً.`);
  return T(`PO ${po} cannot be chosen: its customer name is stored as "${stored}", not exactly "${txt(customer && customer.name)}" (spaces or letter case differ). Correct the customer name on the order first.`,
    `لا يمكن اختيار أمر الشراء ${po}: اسم العميل مسجل عليه "${stored}" وليس "${txt(customer && customer.name)}" بالضبط (تختلف المسافات أو حالة الأحرف). صحح اسم العميل على الأمر أولاً.`);
};
// G1: an L.E. amount is never put on (or taken off) a PO in another currency without a usable rate (rate missing, 0 or 1 = the
// order form's "not set yet" value; shared/walletView.js orderRateProblem, the same rule Receive Payment applies).
export const poRateProblem = (order) => {
  const p = orderRateProblem(order || {});
  if (!p) return null;
  const po = txt(order.internalOrderNumber || order.customerReferenceNumber || order.id);
  const cur = txt(order.currency);
  return T(`Refused: PO ${po} is in ${cur} and has no usable conversion rate (${p === 'missing' ? 'none is stored' : 'the stored rate 1 is the "not set yet" value'}), so an L.E. amount cannot be put on it or taken off it. Enter the order's conversion rate first. Nothing was moved.`,
    `مرفوض: أمر الشراء ${po} بعملة ${cur} وليس له سعر تحويل صالح (${p === 'missing' ? 'لا يوجد سعر مسجل' : 'السعر المسجل 1 يعني "لم يُحدد بعد"'})، فلا يمكن وضع مبلغ بالجنيه عليه أو أخذه منه. أدخل سعر تحويل الأمر أولاً. لم يُنقل شيء.`);
};
// G3 (ruling R27): a blanket contract and its call-offs are ONE account until finance settles (closes) the contract. Value = the
// contract's gross in L.E. (closed: the called-off gross, shared/arap.js contractValueLE); paid = money on the contract plus money on
// its live call-offs (arap.orderPaidInLE, surplus / cancel moves taken off). Room = value - paid: nothing may be paid above it.
export const contractRootOf = (order, orders = []) => {
  if (!order) return null;
  if (isBlanketRootOrder(order)) return order;
  return blanketRootOf(order, orders) || null;
};
export const contractRoomLE = (root, orders, arap) => {
  if (!root) return null;
  const fx = Number(root.conversionRate) > 0 && (root.currency || 'L.E.') !== 'L.E.' ? Number(root.conversionRate) : 1;
  const calls = callOffsOfBlanket(root, orders || []);
  const paid = r2(arap.orderPaidInLE(root) + calls.reduce((s, c) => s + arap.orderPaidInLE(c), 0));
  const value = contractValueLE(root, fx, paid); // t271: full at the older figure stays full
  return { value, paid, room: r2(Math.max(0, value - paid)), calls };
};
export const contractOverRefusal = (root, room, amountLE) => {
  const k = txt(root.internalOrderNumber || root.customerReferenceNumber || root.id);
  return T(`Refused: blanket contract ${k} and its call-offs may be paid at most the contract value ${room.value.toFixed(2)} L.E.; ${room.paid.toFixed(2)} L.E. is already paid on them, so at most ${room.room.toFixed(2)} L.E. more (asked ${r2(amountLE).toFixed(2)} L.E.). Nothing was recorded.`,
    `مرفوض: لا يجوز أن يُسدد على العقد الإطاري ${k} وطلبات السحب منه أكثر من قيمة العقد ${room.value.toFixed(2)} ج.م؛ المسدد عليها ${room.paid.toFixed(2)} ج.م، فالمتاح ${room.room.toFixed(2)} ج.م فقط (المطلوب ${r2(amountLE).toFixed(2)} ج.م). لم يُسجل شيء.`);
};
export const contractLockedRefusal = (order, root) => {
  const po = txt(order.internalOrderNumber || order.customerReferenceNumber || order.id);
  const k = txt(root.internalOrderNumber || root.customerReferenceNumber || root.id);
  return T(`Refused: PO ${po} belongs to blanket contract ${k}, which finance has not settled (closed) yet; blanket contract money stays with its contract until finance settles it (ruling R27). Nothing was moved.`,
    `مرفوض: أمر الشراء ${po} تابع للعقد الإطاري ${k} الذي لم تسوّه (تغلقه) المالية بعد؛ تبقى أموال العقد الإطاري معه حتى تسويته (القاعدة R27). لم يُنقل شيء.`);
};
export const isOpenContractFamily = (order, orders = []) => {
  const root = contractRootOf(order, orders);
  return Boolean(root && !root.contractClosed && !isRejectedStatus(root.status));
};

export const ACCOUNT_GROUPS = {
  money: { en: 'Cash boxes and banks', ar: 'الخزائن والبنوك' },
  customer: { en: 'Customers (general wallet, projects, POs)', ar: 'العملاء (المحفظة العامة، المشروعات، أوامر الشراء)' },
  supplier: { en: 'Suppliers', ar: 'الموردون' },
  ledger: { en: 'Other ledger accounts', ar: 'حسابات أستاذ أخرى' },
};

// The project of an order as the server books it (spaces around the name do not count; see shared/walletView.js projectKey).
const projKey = (p) => (typeof p === 'string' ? p.trim() : ''); // ERP-PROJ-TEXT: a project name that is not text is an empty name
const T = (en, ar) => ({ en, ar });

// Build every account a money movement can name. Inputs are the lists the Finance screen already loads.
//  moneyAccounts: [{id, kind, name, nameAr, active}] (GET /api/v1/finance/money-accounts .accounts)
//  customers: [{id, name}]  orders: CustomerOrder[]  suppliers: [{id, name}]  ledgerAccounts: string[]
//  projectWallets (optional): [{customerName, projectName}] project wallets that exist (Account Status rows), so a project with
//  money but no order is listed too.
export const buildMoveAccounts = ({ moneyAccounts = [], customers = [], orders = [], suppliers = [], ledgerAccounts = [], projectWallets = [] } = {}) => {
  const out = [];
  const seen = new Set();
  const add = (a) => { if (!seen.has(a.key)) { seen.add(a.key); out.push(a); } };
  (moneyAccounts || []).forEach((m) => {
    if (!m || !m.id || m.active === false) return;
    add({ key: 'MA:' + m.id, kind: 'money', group: 'money', label: txt(m.name), labelAr: txt(m.nameAr) || txt(m.name), moneyAccountId: m.id, cashKind: m.kind || '' });
  });
  const custByName = new Map();
  (customers || []).forEach((c) => { if (c && c.id && txt(c.name)) custByName.set(norm(c.name), c); });
  (customers || []).forEach((c) => {
    if (!c || !c.id || !txt(c.name) || norm(c.name) === 'internal stock') return;
    const name = txt(c.name);
    add({ key: 'CUST:' + c.id, kind: 'customer', group: 'customer', label: `${name} / General wallet`, labelAr: `${name} / المحفظة العامة`, customerId: c.id, customerName: name });
    const projects = new Map();
    (orders || []).forEach((o) => { if (o && norm(o.customerName) === norm(name) && projKey(o.projectName)) projects.set(projKey(o.projectName), true); });
    (projectWallets || []).forEach((w) => { if (w && norm(w.customerName) === norm(name) && projKey(w.projectName)) projects.set(projKey(w.projectName), true); });
    [...projects.keys()].sort((a, b) => a.localeCompare(b)).forEach((p) => {
      add({ key: 'CPRJ:' + c.id + ':' + encodeURIComponent(p), kind: 'customerProject', group: 'customer', label: `${name} / Project ${p}`, labelAr: `${name} / مشروع ${p}`, customerId: c.id, customerName: name, projectName: p });
    });
    (orders || []).forEach((o) => {
      if (!o || !o.id || norm(o.customerName) !== norm(name) || o.status === REJECTED) return;
      const po = txt(o.internalOrderNumber) || txt(o.customerReferenceNumber) || String(o.id);
      const ref = txt(o.customerReferenceNumber) && txt(o.customerReferenceNumber) !== po ? ` (${txt(o.customerReferenceNumber)})` : '';
      const kindTxt = o.blanketOrder ? ' [blanket contract]' : (o.blanketContractId ? ' [call-off]' : '');
      const kindAr = o.blanketOrder ? ' [عقد إطاري]' : (o.blanketContractId ? ' [طلب سحب]' : '');
      // fix round G2 / G1: a PO that does not name exactly this one customer, or a foreign PO without a usable rate, is listed with
      // its reason and cannot be chosen (the picker shows it greyed; planMove refuses it with the same text the server gives)
      const blocked = poCustomerProblem(o, c, customers) || poRateProblem(o) || null;
      // G3: money on an unsettled blanket contract or its call-off cannot be moved out (it can still be paid in, up to the room)
      const noOut = isOpenContractFamily(o, orders) ? contractLockedRefusal(o, contractRootOf(o, orders)) : null;
      add({ key: 'CPO:' + o.id, kind: 'customerPO', group: 'customer', label: `${name} / PO ${po}${ref}${kindTxt}`, labelAr: `${name} / أمر شراء ${po}${ref}${kindAr}`, customerId: c.id, customerName: name, orderId: o.id, poNumber: po, currency: o.currency || 'L.E.', projectName: projKey(o.projectName), ...(blocked ? { blocked } : {}), ...(noOut ? { noOut } : {}) });
    });
  });
  (suppliers || []).forEach((s) => {
    if (!s || !s.id || !txt(s.name)) return;
    add({ key: 'SUP:' + s.id, kind: 'supplier', group: 'supplier', label: `${txt(s.name)} (supplier)`, labelAr: `${txt(s.name)} (مورد)`, supplierId: s.id, supplierName: txt(s.name) });
  });
  const maNames = new Set();
  (moneyAccounts || []).forEach((m) => { if (m) { maNames.add(norm(m.name)); maNames.add(norm(m.nameAr)); (m.earlierNames || []).forEach((x) => maNames.add(norm(x))); } });
  (ledgerAccounts || []).forEach((l) => {
    const n = txt(l);
    if (!n || maNames.has(norm(n))) return; // a money account name is listed once, as the money account
    if (partyOfLedgerLabel(n, customers, suppliers)) return; // fix round G8: a Settings name that names a customer or supplier is no ledger account
    add({ key: 'LED:' + n, kind: 'ledger', group: 'ledger', label: n, labelAr: n, ledgerName: n });
  });
  return out;
};

// Text search over the account list (label, Arabic label, PO, project, customer / supplier name), any case.
export const searchMoveAccounts = (list, q) => {
  const s = norm(q);
  if (!s) return list || [];
  return (list || []).filter((a) => [a.label, a.labelAr, a.poNumber, a.projectName, a.customerName, a.supplierName].some((x) => norm(x).includes(s)));
};

const isCust = (a) => a && (a.kind === 'customer' || a.kind === 'customerProject' || a.kind === 'customerPO');
const walletRef = (a) => a.kind === 'customer' ? { type: 'SELF' } : a.kind === 'customerProject' ? { type: 'PROJECT', ref: a.projectName } : { type: 'ORDER', ref: a.orderId };

// The pair rule. from / to are accounts of buildMoveAccounts. Returns { ok: true, action, effect: {en, ar}, ... } or
// { ok: false, refusal: {en, ar} }. Actions (each is an existing app action with its own server checks):
//  moneyTransfer      POST /api/v1/finance/money-transfers                      cash box / bank -> cash box / bank
//  customerAdvance    POST /api/v1/customers/:id/advance-payment (projectName)  customer general / project wallet -> cash box / bank
//  poPayment          POST /api/v1/ledger ADDITION naming the PO (L.E.)         customer PO -> cash box / bank
//  customerRefund     POST /api/v1/customers/:id/refund                         cash box / bank -> customer general wallet
//  walletTransfer     POST /api/v1/customers/:id/wallet-transfer                between one customer's own wallets and POs
//  supplierPayment    POST supplier payment (no PO: supplier general wallet)    cash box / bank -> supplier
//  supplierRefund     POST /api/v1/supplierRefunds                              supplier -> cash box / bank
//  directPayment      POST /api/v1/finance/direct-payments (shared/accountMovesRoutes.js): the customer paid the supplier directly;
//                     one server action writes both sides or nothing; no company cash box, bank or "Unassigned" moves
//  ledgerCost / ledgerAddition  POST /api/v1/ledger COST / ADDITION             cash box / bank <-> other ledger account
export const planMove = (from, to) => {
  if (!from || !to) return { ok: false, refusal: T('Choose the From account and the To account.', 'اختر الحساب المحوَّل منه والحساب المحوَّل إليه.') };
  if (from.key === to.key) return { ok: false, refusal: T('Refused: the From account and the To account are the same.', 'مرفوض: الحساب المحوَّل منه هو نفسه الحساب المحوَّل إليه.') };
  if (from.blocked) return { ok: false, refusal: from.blocked };
  if (to.blocked) return { ok: false, refusal: to.blocked };
  const fk = from.kind, tk = to.kind;
  if (fk === 'customerPO' && from.noOut && isCust(to)) return { ok: false, refusal: from.noOut };
  if (fk === 'money' && tk === 'money') return { ok: true, action: 'moneyTransfer', effect: T(`Transfer between the company's own accounts: ${from.label} goes down, ${to.label} goes up. No customer, supplier or Ledger total changes.`, `تحويل بين حسابات الشركة: ينقص ${from.labelAr} ويزيد ${to.labelAr}. لا يتغير أي عميل أو مورد أو إجمالي في دفتر الأستاذ.`) };
  if (isCust(from) && isCust(to)) {
    if (norm(from.customerName) !== norm(to.customerName)) return { ok: false, refusal: T(`Refused: money never moves from one customer to another (${from.customerName} -> ${to.customerName}).`, `مرفوض: لا تنتقل الأموال من عميل إلى عميل آخر (${from.customerName} -> ${to.customerName}).`) };
    return { ok: true, action: 'walletTransfer', customerId: from.customerId, body: { from: walletRef(from), to: walletRef(to) }, effect: T(`Moves ${from.customerName}'s money between its own accounts (${from.label} -> ${to.label}). No cash box or bank moves and no Ledger row is added; the wallet history shows the move.${tk === 'customerPO' ? ' It pays that PO, never above what is still due.' : ''}`, `ينقل أموال ${from.customerName} بين حساباته (${from.labelAr} -> ${to.labelAr}). لا تتحرك أي خزينة أو بنك ولا يضاف سطر في دفتر الأستاذ؛ يظهر النقل في سجل المحفظة.${tk === 'customerPO' ? ' يسدد أمر الشراء دون تجاوز المتبقي عليه.' : ''}`) };
  }
  if (isCust(from) && tk === 'money') {
    if (fk === 'customerPO') return { ok: true, action: 'poPayment', effect: T(`Money received from ${from.customerName} on PO ${from.poNumber} into ${to.label}: the PO is paid (a part above what is due goes to the customer general wallet), ${to.label} goes up, one Ledger addition row.`, `مبلغ مستلم من ${from.customerName} على أمر الشراء ${from.poNumber} في ${to.labelAr}: يُسدد أمر الشراء (وما يزيد عن المستحق يذهب إلى المحفظة العامة للعميل)، ويزيد ${to.labelAr}، وسطر إضافة واحد في دفتر الأستاذ.`) };
    return { ok: true, action: 'customerAdvance', customerId: from.customerId, projectName: fk === 'customerProject' ? from.projectName : undefined, effect: T(`Money received from ${from.customerName} into ${to.label}: it goes to the customer's ${fk === 'customerProject' ? 'project wallet ' + from.projectName : 'general wallet'} (an advance), ${to.label} goes up, one Ledger addition row.`, `مبلغ مستلم من ${from.customerName} في ${to.labelAr}: يذهب إلى ${fk === 'customerProject' ? 'محفظة المشروع ' + from.projectName : 'المحفظة العامة'} للعميل (دفعة مقدمة)، ويزيد ${to.labelAr}، وسطر إضافة واحد في دفتر الأستاذ.`) };
  }
  if (fk === 'money' && isCust(to)) {
    if (tk === 'customer') return { ok: true, action: 'customerRefund', customerId: to.customerId, effect: T(`Money paid back to ${to.customerName} out of its general wallet from ${from.label}: the general wallet and ${from.label} go down (never more than the wallet holds), one Ledger refund row.`, `مبلغ مردود إلى ${to.customerName} من محفظته العامة من ${from.labelAr}: تنقص المحفظة العامة و${from.labelAr} (دون تجاوز رصيد المحفظة)، وسطر رد واحد في دفتر الأستاذ.`) };
    if (tk === 'customerProject') return { ok: false, refusal: T(`Refused: money is paid back to a customer only out of its general wallet. Move the project money of ${to.projectName} to ${to.customerName}'s general wallet first (From: the project, To: the general wallet), then pay it back.`, `مرفوض: يُرد المال إلى العميل من محفظته العامة فقط. انقل أموال المشروع ${to.projectName} إلى المحفظة العامة لـ ${to.customerName} أولاً، ثم ردها.`) };
    return { ok: false, refusal: T(`Refused: money paid on PO ${to.poNumber} is not paid back from a cash box or bank here. Use Void payment on the PO, or move the PO money to ${to.customerName}'s general wallet first and pay it back from there.`, `مرفوض: لا يُرد المال المدفوع على أمر الشراء ${to.poNumber} من خزينة أو بنك هنا. استخدم إلغاء الدفعة على أمر الشراء، أو انقل أموال أمر الشراء إلى المحفظة العامة لـ ${to.customerName} أولاً ثم ردها من هناك.`) };
  }
  if (fk === 'money' && tk === 'supplier') return { ok: true, action: 'supplierPayment', supplierId: to.supplierId, effect: T(`Money paid to ${to.supplierName} from ${from.label}: ${from.label} goes down, the supplier's general wallet (unallocated advance) goes up; allocate it to a supplier PO in Suppliers AP & Reporting. One Ledger cost row.`, `مبلغ مدفوع إلى ${to.supplierName} من ${from.labelAr}: ينقص ${from.labelAr} وتزيد المحفظة العامة للمورد (دفعة غير مخصصة)؛ خصصها لأمر شراء المورد من حسابات الموردين. سطر تكلفة واحد في دفتر الأستاذ.`) };
  if (fk === 'supplier' && tk === 'money') return { ok: true, action: 'supplierRefund', supplierId: from.supplierId, effect: T(`Money paid back by ${from.supplierName} into ${to.label}: ${to.label} goes up, the supplier's unallocated advance goes down.`, `مبلغ مردود من ${from.supplierName} في ${to.labelAr}: يزيد ${to.labelAr} وتنقص الدفعة غير المخصصة للمورد.`) };
  // fix round G5-G7: ONE server action records both sides or nothing (POST /api/v1/finance/direct-payments)
  if (isCust(from) && tk === 'supplier') return { ok: true, action: 'directPayment', customerId: from.customerId, supplierId: to.supplierId, source: walletRef(from), projectName: fk === 'customerProject' ? from.projectName : undefined, effect: T(`${from.customerName} paid ${to.supplierName} directly: ${fk === 'customerPO' ? 'PO ' + from.poNumber + ' is paid (never above what is still due)' : 'the customer ' + (fk === 'customerProject' ? 'project wallet ' + from.projectName : 'general wallet') + ' goes up'} and the supplier's general wallet (unallocated advance) goes up. No company cash box, bank or "Unassigned" moves; the Ledger shows ONE row "Paid directly (no company account)" that is not counted in any total; Reverse on that row undoes both sides once.`, `دفع ${from.customerName} إلى ${to.supplierName} مباشرة: ${fk === 'customerPO' ? 'يُسدد أمر الشراء ' + from.poNumber + ' (دون تجاوز المتبقي عليه)' : 'تزيد ' + (fk === 'customerProject' ? 'محفظة المشروع ' + from.projectName : 'المحفظة العامة') + ' للعميل'} وتزيد المحفظة العامة للمورد (دفعة غير مخصصة). لا تتحرك أي خزينة أو بنك أو "غير محدد"؛ يظهر في دفتر الأستاذ سطر واحد "مدفوع مباشرة (دون حساب للشركة)" لا يدخل في أي إجمالي؛ و"عكس" على هذا السطر يلغي الجانبين مرة واحدة.`) };
  if (fk === 'money' && tk === 'ledger') return { ok: true, action: 'ledgerCost', effect: T(`Cost / expense paid from ${from.label} to ${to.label}: ${from.label} goes down, one Ledger cost row.`, `تكلفة / مصروف مدفوع من ${from.labelAr} إلى ${to.labelAr}: ينقص ${from.labelAr}، وسطر تكلفة واحد في دفتر الأستاذ.`) };
  if (fk === 'ledger' && tk === 'money') return { ok: true, action: 'ledgerAddition', effect: T(`Income received from ${from.label} into ${to.label}: ${to.label} goes up, one Ledger addition row.`, `إيراد مستلم من ${from.labelAr} في ${to.labelAr}: يزيد ${to.labelAr}، وسطر إضافة واحد في دفتر الأستاذ.`) };
  if (fk === 'supplier' && tk === 'supplier') return { ok: false, refusal: T('Refused: money does not move from one supplier to another. To put a supplier\'s unallocated payment on its PO use Allocate in Suppliers AP & Reporting.', 'مرفوض: لا تنتقل الأموال من مورد إلى آخر. لتخصيص دفعة مورد غير مخصصة على أمر شرائه استخدم "تخصيص" في حسابات الموردين.') };
  if (fk === 'supplier' && isCust(to)) return { ok: false, refusal: T('Refused: money from a supplier to a customer is not a movement the app records. Record the supplier refund into a cash box or bank, then pay the customer from there.', 'مرفوض: لا يسجل النظام أموالاً من مورد إلى عميل. سجل رد المورد في خزينة أو بنك ثم ادفع للعميل من هناك.') };
  return { ok: false, refusal: T('Refused: one side of this movement must be a cash box or bank (or both sides the same customer, or a customer paying a supplier). Ledger accounts, customers and suppliers are not moved against each other here.', 'مرفوض: يجب أن يكون أحد طرفي الحركة خزينة أو بنكاً (أو الطرفان لنفس العميل، أو عميل يدفع لمورد). لا تُنقل حسابات الأستاذ والعملاء والموردون مقابل بعضها هنا.') };
};

// The PO of an account move on the server side: one of the customer's orders by id, internal number or customer reference.
export const findCustomerOrder = (orders, customerName, ref) => {
  const r = txt(ref);
  if (!r) return null;
  const mine = (orders || []).filter((o) => o && norm(o.customerName) === norm(customerName));
  return mine.find((o) => String(o.id) === r) || mine.find((o) => txt(o.internalOrderNumber) === r) || mine.find((o) => txt(o.customerReferenceNumber) === r) || null;
};

// What is still due on a PO in L.E. (the amount a wallet move may pay at most). Normal orders and call-offs: the receivable
// (shared/arap.js orderReceivableLE, the same figure as Accounts Receivable). A blanket contract commits nothing in AR, so its due
// is its own gross in L.E. minus what is paid on it (a contract can be paid ahead of its call-offs).
// Fix round G3 (ruling R27): a contract and its call-offs are one account until finance settles it, so the contract's due is the
// room left of the contract value after what is paid on the contract AND on its call-offs, and a call-off's due is never above that
// room either. A settled (closed) contract keeps the app's closing rules (orderReceivableLE).
export const poDueLE = (order, orders, arap) => {
  if (!order) return 0;
  const root = contractRootOf(order, orders || []);
  if (root && !isRejectedStatus(root.status)) {
    const room = contractRoomLE(root, orders || [], arap);
    if (order === root || order.id === root.id) return root.contractClosed ? Math.max(0, r2(arap.orderReceivableLE(order, orders))) : room.room;
    return Math.max(0, Math.min(r2(arap.orderReceivableLE(order, orders)), room.room));
  }
  if (order.blanketOrder) {
    const fx = Number(order.conversionRate) > 0 && (order.currency || 'L.E.') !== 'L.E.' ? Number(order.conversionRate) : 1;
    const paid = arap.orderPaidInLE(order);
    return Math.max(0, r2(contractValueLE(order, fx, paid) - paid));
  }
  return Math.max(0, r2(arap.orderReceivableLE(order, orders)));
};

// Ledger labels that name a customer or a supplier account (the From / To texts of a generic ledger entry). The Add entry form
// wrote "Customer: <name>" before R46; the server writes "Customer <name> / Self|PO n|Project p" and "Supplier <name> / ...".
// Fix round G8: names are compared canonically (Unicode NFKC, every run of spaces one space, no spaces at the ends, any letter
// case), and the label is also read without the prefixes and suffixes the app and its screens write in English or Arabic
// ("Customer: X", "Customer X", "Supplier: X", "العميل: X", "X (supplier)", "X (مورد)", "X / General wallet", "X / Project p",
// "X / PO n", "Customer X / Self", their Arabic forms ...). "<...> / Withholding ..." is the tax withholding, no wallet.
export const canonName = (s) => String(s === undefined || s === null ? '' : s).normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();
const LABEL_PREFIXES = ['customer:', 'supplier:', 'customer ', 'supplier ', 'العميل:', 'المورد:', 'عميل:', 'مورد:', 'العميل ', 'المورد ', 'عميل ', 'مورد '];
const LABEL_SUFFIX_RE = /\s*\((supplier|customer|مورد|عميل)\)$/;
const isWithholdingPart = (x) => x.startsWith('withholding') || x.startsWith('ضريبة') || x.startsWith('خصم');
export const labelNameCandidates = (label) => {
  const s = canonName(label);
  const out = new Set();
  if (!s) return out;
  const add = (x) => { const y = canonName(x); if (y) out.add(y); };
  const strip = () => {
    [...out].forEach((x) => { add(x.replace(LABEL_SUFFIX_RE, '')); LABEL_PREFIXES.forEach((p) => { if (x.startsWith(p)) add(x.slice(p.length)); }); });
  };
  add(s);
  strip();
  [...out].forEach((x) => {
    const i = x.indexOf('/'), j = x.lastIndexOf(' / ');
    [[i, 1], [j, 3]].forEach(([k, w]) => { if (k > 0 && !isWithholdingPart(canonName(x.slice(k + w)))) add(x.slice(0, k)); });
  });
  strip();
  strip();
  return out;
};
export const partyOfLedgerLabel = (label, customers = [], suppliers = []) => {
  const cands = labelNameCandidates(label);
  if (!cands.size) return null;
  const c = (customers || []).find((x) => x && canonName(x.name) && cands.has(canonName(x.name)));
  if (c) return { kind: 'customer', name: txt(c.name) };
  const sp = (suppliers || []).find((x) => x && canonName(x.name) && cands.has(canonName(x.name)));
  if (sp) return { kind: 'supplier', name: txt(sp.name) };
  return null;
};
