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

export const ACCOUNT_GROUPS = {
  money: { en: 'Cash boxes and banks', ar: 'الخزائن والبنوك' },
  customer: { en: 'Customers (general wallet, projects, POs)', ar: 'العملاء (المحفظة العامة، المشروعات، أوامر الشراء)' },
  supplier: { en: 'Suppliers', ar: 'الموردون' },
  ledger: { en: 'Other ledger accounts', ar: 'حسابات أستاذ أخرى' },
};

// The project of an order as the server books it (spaces around the name do not count; see shared/walletView.js projectKey).
const projKey = (p) => txt(p);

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
      add({ key: 'CPO:' + o.id, kind: 'customerPO', group: 'customer', label: `${name} / PO ${po}${ref}${kindTxt}`, labelAr: `${name} / أمر شراء ${po}${ref}${kindAr}`, customerId: c.id, customerName: name, orderId: o.id, poNumber: po, currency: o.currency || 'L.E.', projectName: projKey(o.projectName) });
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

const T = (en, ar) => ({ en, ar });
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
//  customerToSupplier customerAdvance or poPayment + supplierPayment, both on "Unassigned" (no company cash box or bank moves)
//  ledgerCost / ledgerAddition  POST /api/v1/ledger COST / ADDITION             cash box / bank <-> other ledger account
export const planMove = (from, to) => {
  if (!from || !to) return { ok: false, refusal: T('Choose the From account and the To account.', 'اختر الحساب المحوَّل منه والحساب المحوَّل إليه.') };
  if (from.key === to.key) return { ok: false, refusal: T('Refused: the From account and the To account are the same.', 'مرفوض: الحساب المحوَّل منه هو نفسه الحساب المحوَّل إليه.') };
  const fk = from.kind, tk = to.kind;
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
  if (isCust(from) && tk === 'supplier') return { ok: true, action: 'customerToSupplier', customerId: from.customerId, supplierId: to.supplierId, projectName: fk === 'customerProject' ? from.projectName : undefined, effect: T(`${from.customerName} paid ${to.supplierName} directly: ${fk === 'customerPO' ? 'PO ' + from.poNumber + ' is paid' : 'the customer ' + (fk === 'customerProject' ? 'project wallet ' + from.projectName : 'general wallet') + ' goes up'} and the supplier is paid (its general wallet goes up). No company cash box or bank moves (both records are on "Unassigned", in and out).`, `دفع ${from.customerName} إلى ${to.supplierName} مباشرة: ${fk === 'customerPO' ? 'يُسدد أمر الشراء ' + from.poNumber : 'تزيد ' + (fk === 'customerProject' ? 'محفظة المشروع ' + from.projectName : 'المحفظة العامة') + ' للعميل'} ويُسدد للمورد (تزيد محفظته العامة). لا تتحرك أي خزينة أو بنك للشركة (السجلان على "غير محدد" دخولاً وخروجاً).`) };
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
export const poDueLE = (order, orders, arap) => {
  if (!order) return 0;
  if (order.blanketOrder) {
    const fx = Number(order.conversionRate) > 0 && (order.currency || 'L.E.') !== 'L.E.' ? Number(order.conversionRate) : 1;
    return Math.max(0, r2(arap.orderCommitmentGrossAP(order) * fx - arap.orderPaidInLE(order)));
  }
  return Math.max(0, r2(arap.orderReceivableLE(order, orders)));
};

// Ledger labels that name a customer or a supplier account (the From / To texts of a generic ledger entry). The Add entry form
// wrote "Customer: <name>" before R46; the server writes "Customer <name> / Self|PO n|Project p" and "Supplier <name> / ...".
export const partyOfLedgerLabel = (label, customers = [], suppliers = []) => {
  const s = txt(label);
  if (!s) return null;
  const n = norm(s);
  const m1 = /^customer:\s*(.+)$/i.exec(s);
  if (m1) return { kind: 'customer', name: txt(m1[1]) };
  const m2 = /^(customer|supplier)\s+(.+?)\s+\/\s+(.+)$/i.exec(s);
  if (m2) {
    const who = norm(m2[1]);
    const name = txt(m2[2]);
    if (who === 'customer' && norm(m2[3]).startsWith('withholding')) return null; // withholding held by the customer is no wallet
    if (who === 'customer' && (customers || []).some((c) => c && norm(c.name) === norm(name))) return { kind: 'customer', name };
    if (who === 'supplier' && (suppliers || []).some((x) => x && norm(x.name) === norm(name))) return { kind: 'supplier', name };
  }
  const c = (customers || []).find((x) => x && norm(x.name) === n);
  if (c) return { kind: 'customer', name: txt(c.name) };
  const sp = (suppliers || []).find((x) => x && norm(x.name) === n);
  if (sp) return { kind: 'supplier', name: txt(sp.name) };
  return null;
};
