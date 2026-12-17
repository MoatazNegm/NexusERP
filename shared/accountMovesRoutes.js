// R46 (user order 2026-12-05): server checks for money movements between accounts. Registered by server.js BEFORE the app's own
// routes of the same paths, so they run first; when a check passes (or the request is not one they judge) they hand the request
// on with next(), and the app's own route does the work and keeps all of its own checks (role gate, wallet limits, ...).
// A request the app's role gate refuses is handed on untouched, so that caller gets the app's own refusal.
//  1. POST /api/v1/customers/:id/wallet-transfer: into a PO never above what is still due (L.E.); fix round: a PO that does not name
//     exactly this one customer (G2), a foreign PO without a usable rate (G1, both directions) and money taken OUT of an unsettled
//     blanket contract or its call-off (G3, ruling R27) are refused with the reason in English and Arabic.
//  2. POST /api/v1/orders/:id/dispatch-action: record-payment on a blanket contract or call-off never above the contract value
//     (G3); cancel-payment of a direct payment is refused (it is undone with Reverse on its Ledger row).
//  3. POST /api/v1/supplierRefunds without correctionOf: never above the supplier's unallocated advance (G4); a correction of a
//     direct payment's supplier side is refused (Reverse undoes both sides).
//  4. POST /api/v1/ledger and the ledger correction (G8): only what the screens post: a COST out of a cash box / bank to a
//     Settings ledger account, an ADDITION from a Settings ledger account into a cash box / bank, and the customer payment ADDITION
//     naming one known PO of one customer (exact name). Everything else naming a customer, supplier or wallet (any spelling),
//     bank to bank, the same account twice, another type, or an unknown PO is refused.
//  5. Direct payments (G5-G7): POST /api/v1/finance/direct-payments records "the customer paid the supplier directly" in ONE
//     step (both sides or nothing): the customer side (general wallet, project wallet or one PO) and the supplier side (its
//     unallocated advance). No company cash box, bank or "Unassigned" moves. Reverse (POST /api/v1/ledger/:id/reverse on its row,
//     or POST /api/v1/finance/direct-payments/:id/reverse) undoes both sides exactly once. The records carry directPayment = the
//     direct payment's id; shared/cashBank.js leaves them out of Cash / Bank, the Ledger tab shows ONE row that no total counts.
import { findCustomerOrder, poDueLE, partyOfLedgerLabel, poCustomerProblem, poRateProblem, contractRootOf, contractRoomLE,
  contractOverRefusal, contractLockedRefusal, isOpenContractFamily, canonName } from './accountMoves.js';
import { findMoneyAccount, isGenericCashLabel } from './moneyAccounts.js';
import { isWalletAccountLabel, GENERAL_WALLET_KEY } from './walletView.js';
import { directPaymentIds, isDirectRecord } from './cashBank.js';
import { orderFxRate, isRejectedStatus } from './orderMoney.js';

const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const fmt = (x) => r2(x).toFixed(2);
const txt = (s) => String(s === undefined || s === null ? '' : s).trim();
const T = (en, ar) => ({ en, ar });
const refuse = (res, t, code = 400) => res.status(code).json({ error: t.en, errorAr: t.ar });
const userOf = (req) => String((req.headers && req.headers['x-user']) || '').trim() || 'System';
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const arr = (x) => (Array.isArray(x) ? x : []);
const poOf = (o) => txt(o.internalOrderNumber || o.customerReferenceNumber || o.id);
// ERP-LEDGER-TYPE-TRIM (v1.0001317): a type sent as text is judged and stored trimmed and in upper case (' Addition ' = 'ADDITION'),
// the same way the app's own ledger route stores it, before any check reads it. A type that is only spaces is left as sent (refused).
const normType = (x) => { if (isObj(x) && typeof x.type === 'string' && x.type.trim()) x.type = x.type.trim().toUpperCase(); };

// The order a wallet move / direct payment names for this customer: by id, internal number or customer reference, among the
// orders whose customer name is this customer's name in any spelling (so a PO under another spelling is found and refused WITH
// its reason instead of "not found"). Orders of other customers are never found.
const orderOfCustomer = (orders, cust, ref) => {
  const r = txt(ref);
  if (!r || !cust) return null;
  const mine = arr(orders).filter((o) => o && canonName(o.customerName) === canonName(cust.name));
  const exact = mine.filter((o) => o.customerName === cust.name);
  const pick = (list) => list.find((o) => String(o.id) === r) || list.find((o) => txt(o.internalOrderNumber) === r) || list.find((o) => txt(o.customerReferenceNumber) === r) || null;
  return pick(exact) || pick(mine);
};

// unallocated advance of one supplier (L.E.) = what Account Status shows on its general wallet (SUP_GEN:<id>):
//  - the sum the app keeps on its supplier payments (unallocatedAdvance; refunds carry a negative figure), plus
//  - R46 round 3 (Q1): an opening advance written before 940498e (2026-11-08) exists ONLY as an OPENING ledger row with accountKey
//    SUP_GEN:<id>, without the sp_open supplier payment that later openings also write. Such a row counts in full (signed: a later
//    lowering of the opening is a negative OPENING row); the app's own refund books its take-back as a negative unallocatedAdvance,
//    so it is never counted twice. An OPENING row that an isOpening supplier payment points at (openingLedgerId) is already in the
//    first sum and is skipped (also when the row names that payment in supplierPaymentId); an isOpening payment without either
//    link is matched to one unlinked OPENING row of the same amount, so that row is not counted a second time.
const supplierAdvanceLE = (db, supplierId) => {
  const sid = String(supplierId);
  const sps = arr(db.supplierPayments).filter((p) => p && String(p.supplierId) === sid);
  const fromPayments = sps.reduce((s, p) => s + (Number(p.unallocatedAdvance) || 0), 0);
  const linked = new Set(sps.filter((p) => p.isOpening && p.openingLedgerId).map((p) => String(p.openingLedgerId)));
  const spIds = new Set(sps.map((p) => String(p.id)));
  const unlinkedOpenPays = sps.filter((p) => p.isOpening && !p.openingLedgerId).map((p) => r2(Number(p.amount) || 0));
  let oldOpenings = 0;
  arr(db.ledger).forEach((e) => {
    if (!e || txt(e.type).toUpperCase() !== 'OPENING' || txt(e.accountKey) !== 'SUP_GEN:' + sid || linked.has(String(e.id))
      || (e.supplierPaymentId && spIds.has(String(e.supplierPaymentId)))) return; // linked either way (the app writes both links)
    const amt = r2(Number(e.amount) || 0);
    const i = unlinkedOpenPays.indexOf(amt);
    if (i >= 0) { unlinkedOpenPays.splice(i, 1); return; }
    oldOpenings += amt;
  });
  return r2(fromPayments + oldOpenings);
};

const newId = (p) => `${p}${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

export const registerAccountMoveGuards = (app, deps) => {
  // deps are functions so that server.js bindings declared later in the file are read at request time
  const { getDb, gate, arap, moneyAccountsOf, saveDb, roleRefused } = deps;
  // ERP-GROUPADMIN-GUARD: hand on untouched only when the app's own route refuses this caller by role (server.js accountMoveRoleRefused,
  // the same role reading as that route: an admin through a user group is an admin). The guard no longer judges "who" with its own list.
  const handOn = (req, kind, body) => roleRefused(req, kind, body);

  app.post('/api/v1/customers/:id/wallet-transfer', (req, res, next) => {
    try {
      const b = req.body || {};
      normType(b.from); normType(b.to); // ERP-LEDGER-TYPE-TRIM: ' order ' is the ORDER side for this check and for the app's route
      if (handOn(req, 'wallet-transfer', b)) return next(); // the app's route answers the role refusal
      const db = getDb(req);
      const cust = arr(db.customers).find((c) => c && String(c.id) === String(req.params.id));
      if (!cust) return next();
      const orders = arr(db.orders);
      const amount = Number(b.amount);
      for (const side of ['from', 'to']) {
        const s = isObj(b[side]) ? b[side] : null;
        if (!s || txt(s.type).toUpperCase() !== 'ORDER') continue;
        const o = orderOfCustomer(orders, cust, s.ref);
        if (!o || o.status === 'REJECTED') continue; // the app's route refuses these with its own text
        const pc = poCustomerProblem(o, cust, db.customers);
        if (pc) return refuse(res, pc);
        const rp = poRateProblem(o);
        if (rp) return refuse(res, rp);
        if (side === 'from' && isOpenContractFamily(o, orders)) return refuse(res, contractLockedRefusal(o, contractRootOf(o, orders)));
        if (side === 'to' && Number.isFinite(amount) && amount > 0) {
          const root = contractRootOf(o, orders);
          if (root && !isRejectedStatus(root.status) && !root.contractClosed) {
            const room = contractRoomLE(root, orders, arap);
            if (amount > room.room + 0.004) return refuse(res, contractOverRefusal(root, room, amount));
          }
          const due = poDueLE(o, orders, arap);
          if (amount > due + 0.004) {
            const po = poOf(o);
            return refuse(res, T(`Refused: PO ${po} has only ${fmt(due)} L.E. still due; a wallet move may pay at most that (asked ${fmt(amount)} L.E.). Nothing was moved.`,
              `مرفوض: المتبقي على أمر الشراء ${po} هو ${fmt(due)} ج.م فقط؛ لا يجوز أن يسدد نقل المحفظة أكثر من ذلك (المطلوب ${fmt(amount)} ج.م). لم يُنقل شيء.`));
          }
        }
      }
      return next();
    } catch (e) {
      return next();
    }
  });

  app.post('/api/v1/orders/:id/dispatch-action', (req, res, next) => {
    try {
      const b = req.body || {};
      const action = String(b.action || '');
      if (action !== 'record-payment' && action !== 'cancel-payment') return next();
      const db = getDb(req);
      const orders = arr(db.orders);
      const o = orders.find((x) => x && String(x.id) === String(req.params.id));
      if (!o) return next();
      const pl = isObj(b.payload) ? b.payload : {};
      if (action === 'cancel-payment') {
        if (handOn(req, 'cancel-payment', b)) return next();
        const p = arr(o.payments)[Number(pl.index)];
        if (isObj(p) && p.directPayment) {
          return refuse(res, T(`Refused: this payment on PO ${poOf(o)} is the customer's direct payment to supplier ${txt(p.supplierName)}; it is undone with Reverse on its Ledger row (Finance > Ledger, row "Paid directly"), which undoes both sides once. Nothing was changed.`,
            `مرفوض: هذه الدفعة على أمر الشراء ${poOf(o)} هي دفع العميل مباشرة للمورد ${txt(p.supplierName)}؛ تُلغى بـ "عكس القيد" على سطرها في دفتر الأستاذ (المالية > دفتر الأستاذ، سطر "مدفوع مباشرة")، فيُلغى الجانبان مرة واحدة. لم يتغير شيء.`));
        }
        return next();
      }
      if (handOn(req, 'record-payment', b)) return next();
      const amount = Number(pl.amount);
      if (!Number.isFinite(amount) || amount <= 0) return next();
      const root = contractRootOf(o, orders);
      if (!root || isRejectedStatus(root.status) || root.contractClosed || o.status === 'REJECTED') return next();
      const room = contractRoomLE(root, orders, arap);
      const amountLE = r2(amount * orderFxRate(o));
      if (amountLE > room.room + 0.004) return refuse(res, contractOverRefusal(root, room, amountLE));
      return next();
    } catch (e) {
      return next();
    }
  });

  app.post('/api/v1/supplierRefunds', (req, res, next) => {
    try {
      const b = req.body || {};
      if (handOn(req, 'supplier-refund', b)) return next();
      const db = getDb(req);
      if (b.correctionOf !== undefined && b.correctionOf !== null && b.correctionOf !== '') {
        const sp = arr(db.supplierPayments).find((p) => p && String(p.id) === String(b.correctionOf));
        if (sp && sp.directPayment) {
          return refuse(res, T('Refused: this supplier payment is the supplier side of a customer\'s direct payment; undo it with Reverse on its Ledger row ("Paid directly"), which undoes both sides once. Nothing was changed.',
            'مرفوض: هذه الدفعة هي جانب المورد من دفع عميل مباشر؛ ألغها بـ "عكس القيد" على سطرها في دفتر الأستاذ ("مدفوع مباشرة")، فيُلغى الجانبان مرة واحدة. لم يتغير شيء.'));
        }
        return next(); // the correction of a known supplier payment keeps the app's own rules
      }
      const amount = Number(b.amount);
      if (!Number.isFinite(amount) || amount <= 0) return next();
      const sup = arr(db.suppliers).find((s) => s && String(s.id) === String(b.supplierId));
      if (!sup) return next();
      const adv = Math.max(0, supplierAdvanceLE(db, sup.id));
      if (amount > adv + 0.004) {
        return refuse(res, T(`Refused: ${txt(sup.name)} holds only ${fmt(adv)} L.E. of unallocated advance (its general wallet); money paid back by the supplier into a cash box or bank may be at most that (asked ${fmt(amount)} L.E.). To correct a known supplier payment use Correct on that payment. Nothing was recorded.`,
          `مرفوض: لدى ${txt(sup.name)} دفعة مقدمة غير مخصصة قدرها ${fmt(adv)} ج.م فقط (محفظته العامة)؛ لا يجوز أن يزيد المبلغ المردود من المورد إلى خزينة أو بنك عن ذلك (المطلوب ${fmt(amount)} ج.م). لتصحيح دفعة مورد معروفة استخدم "تصحيح" على تلك الدفعة. لم يُسجل شيء.`));
      }
      return next();
    } catch (e) {
      return next();
    }
  });

  // ---- G8: the generic ledger entry ----
  // R46 round 3 (N1): every account label a real screen sends to POST /api/v1/ledger by itself (found one caller at a time:
  // dataService.ledgerMove / addLedgerEntry / recordTaxSettlement / correctLedgerEntry; no other component, service or server flow
  // posts to this route - the server's own money actions write their rows directly and never pass this check):
  //  - Finance > Ledger > Add entry (AccountMoveForm): a cash box / bank by its name (with moneyAccount), a Settings ledger account,
  //    and the PO payment "Customer <name> / PO <number>" (with orderId and poNumber);
  //  - Finance > Ledger > Correct: the same cash box / bank and Settings ledger account labels;
  //  - Tax Clearances > Record Tax Payment (recordTaxSettlement): COST From the chosen cash box / bank name (or "Cash/Bank" when the
  //    dialog has no money account) To the fixed system account below, category "Tax Settlement", optional receipt number and file.
  // The fixed system account is accepted whatever Settings > Ledger accounts holds (it is not one of its names in the built-in list,
  // and the user cannot add or remove it there); only as that COST shape.
  const TAX_AUTHORITY_LABEL = 'Tax Authority / مصلحة الضرائب';
  const isTaxCostShape = (e, isMoney) => txt(e.type).toUpperCase() === 'COST' && isMoney(e.fromAccount) && canonName(e.toAccount) === canonName(TAX_AUTHORITY_LABEL);
  // R46 round 4 (N1b): the dialog's exact payment (that COST shape WITH category "Tax Settlement", no PO) is judged before the
  // customer / supplier name check: a customer or supplier named "Tax Authority" (or the whole label) must not block it. The row moves
  // a cash box or bank to the fixed tax account only; no party wallet, order or AR/AP figure reads it as that party's.
  const isTaxDialogPayment = (e, isMoney) => isTaxCostShape(e, isMoney) && txt(e.category).replace(/\s+/g, ' ').toLowerCase() === 'tax settlement';
  // R46 round 3 (N2): fields that only the server writes and that server or shared code trusts (Cash / Bank, the operations log, the
  // Ledger tab, Account Status, the Reverse / Correct rules and the direct-payment records). A client may never send them on a new
  // ledger entry or a correction; the app's own route already refused part of them, this list holds every one (directPayment, the
  // link and party fields a direct payment or a supplier / customer action writes, display-only and void markers, opening links, ids).
  const LEDGER_SERVER_FIELDS = ['directPayment', 'reversalOf', 'reversedBy', 'correctionOf', 'correctedBy', 'accountStatusOnly', 'asoLeftOut',
    'voidOfPayment', 'voidRecorded', 'voidedAt', 'payId', 'isOpening', 'accountKey', 'openingLedgerId', 'supplierPaymentId', 'supplierId',
    'supplierName', 'customerId', 'customerName', 'account', 'refundOf', 'isRefund', 'ledgerEntryId', 'orderNotFound', 'needsReview',
    'walletTransfer', 'journalAction', 'transfer', 'fromWallet', 'walletPart', 'walletPartLE', 'surplusBackLE', 'history', 'logs', 'id',
    'reviewMark', 'heldFor', 'contractId', 'blanketContractId'];
  // categories only the app's own money actions write (Cash / Bank, the Source column and the reversal rules read them)
  const SYSTEM_CATEGORIES = ['customer payment', 'customer advance', 'customer refunds', 'customer refund', 'customer payment reversal',
    'account transfer', 'withholding tax', 'supplier payment', 'supplier refund', 'tax settlement', 'tax payment', 'opening balance',
    'direct payment', 'direct payment reversal'];
  // the fields a screen sends; anything else that is not a server field is dropped before the app's route stores the row
  const LEDGER_CLIENT_FIELDS = ['type', 'amount', 'description', 'fromAccount', 'toAccount', 'moneyAccount', 'date', 'user', 'notes',
    'orderId', 'poNumber', 'category', 'receiptNumber', 'receiptFile'];
  const sent = (v) => v !== undefined && v !== null && v !== '' && v !== false;
  const markerRefusal = (b, isCorrect, isMoney) => {
    const bad = LEDGER_SERVER_FIELDS.filter((f) => Object.prototype.hasOwnProperty.call(b, f) && sent(b[f]));
    const tax = !isCorrect && isTaxCostShape(b, isMoney);
    if (!tax) ['receiptNumber', 'receiptFile'].forEach((f) => { if (sent(b[f])) bad.push(f); });
    const cat = txt(b.category).replace(/\s+/g, ' ').toLowerCase();
    if (cat && SYSTEM_CATEGORIES.includes(cat) && !(tax && cat === 'tax settlement')) bad.push(`category "${txt(b.category)}"`);
    if (!bad.length) return null;
    return T(`Refused: ${bad.join(', ')} ${bad.length > 1 ? 'are' : 'is'} written only by the app's own money actions (the direct payment, Reverse / Correct, the customer and supplier actions, the tax dialog); a ${isCorrect ? 'correction' : 'ledger entry'} sent here cannot carry ${bad.length > 1 ? 'them' : 'it'}. Nothing was recorded.`,
      `مرفوض: ${bad.join('، ')} تكتبها الإجراءات المالية للنظام فقط (الدفع المباشر، عكس القيد / تصحيحه، إجراءات العملاء والموردين، نافذة سداد الضرائب)؛ لا يجوز أن ${isCorrect ? 'يحملها التصحيح' : 'يحملها القيد'} المرسل هنا. لم يُسجل شيء.`);
  };
  const dropUnknown = (b, isCorrect) => {
    Object.keys(b).forEach((k) => { if (!LEDGER_CLIENT_FIELDS.includes(k) && !(isCorrect && k === 'reason')) delete b[k]; });
  };
  const partyRefusal = (p, label) => {
    const who = p && p.kind === 'supplier' ? 'supplier' : 'customer';
    const whoAr = who === 'supplier' ? 'المورد' : 'العميل';
    const nm = p ? p.name : txt(label);
    return T(`Refused: this ledger entry names the ${who} account of ${nm}; a plain ledger row would move a cash box or bank without changing that ${who}'s wallet. Use Finance > Ledger > Add entry with the ${who} as From or To (it records the advance, refund or payment), or Move wallet money.`,
      `مرفوض: هذا القيد يذكر حساب ${whoAr} ${nm}؛ القيد العادي يحرك خزينة أو بنكاً دون أن تتغير محفظة ${whoAr}. استخدم المالية > دفتر الأستاذ > إضافة قيد مع ${whoAr} في "من" أو "إلى" (يسجل الدفعة المقدمة أو الرد أو الدفعة)، أو نقل أموال المحفظة.`);
  };
  const ledgerRefusal = (req, body, isCorrect) => {
    const db = getDb(req);
    const e = isObj(body) ? body : {};
    const typ = txt(e.type).toUpperCase(); // ERP-LEDGER-TYPE-TRIM: padded types are judged as the app stores them
    const customers = arr(db.customers), suppliers = arr(db.suppliers), orders = arr(db.orders);
    const list = moneyAccountsOf(db);
    const isMoney = (s) => typeof s === 'string' && Boolean(txt(s)) && (Boolean(findMoneyAccount(list, s)) || isGenericCashLabel(s));
    const from = e.fromAccount, to = e.toAccount;
    const mk = markerRefusal(e, isCorrect, isMoney); // N2 first: a server-only field is refused whatever the rest of the entry
    if (mk) return mk;
    if (typ !== 'COST' && typ !== 'ADDITION') {
      return T(`Refused: a ledger entry made here is a COST (money out of a cash box or bank) or an ADDITION (money into one); type "${txt(e.type)}" is not one of them. A move between two cash boxes or banks is a Treasury & Bank transfer.`,
        `مرفوض: القيد هنا إما تكلفة (مال يخرج من خزينة أو بنك) أو إضافة (مال يدخل إليها)؛ النوع "${txt(e.type)}" ليس منهما. النقل بين خزينتين أو بنكين تحويل من الخزينة والبنوك.`);
    }
    if (typeof from !== 'string' || typeof to !== 'string' || !txt(from) || !txt(to)) {
      return T('Refused: the From account and the To account are both required as text.', 'مرفوض: الحساب المحوَّل منه والحساب المحوَّل إليه مطلوبان نصاً.');
    }
    if (canonName(from) === canonName(to)) return T('Refused: the From account and the To account are the same.', 'مرفوض: الحساب المحوَّل منه هو نفسه الحساب المحوَّل إليه.');
    if (isMoney(from) && isMoney(to)) {
      return T('Refused: both sides of this entry are cash boxes or banks; that is a transfer. Use Treasury & Bank > Transfer (or Add entry with both accounts), which moves no Ledger total.',
        'مرفوض: طرفا هذا القيد خزائن أو بنوك؛ هذا تحويل. استخدم الخزينة والبنوك > تحويل (أو إضافة قيد بالحسابين)، ولا يتغير أي إجمالي في دفتر الأستاذ.');
    }
    const namesPO = (e.orderId !== undefined && e.orderId !== null && e.orderId !== '') || (e.poNumber !== undefined && e.poNumber !== null && e.poNumber !== '');
    if (namesPO) {
      // the customer payment ADDITION naming one PO ("Customer <exact name> / PO <n>" into a cash box or bank), as Add entry posts it
      const m = /^Customer (.+) \/ PO (.+)$/.exec(String(from));
      const cust = m ? customers.find((c) => c && c.name === m[1]) : null;
      const o = cust ? orders.find((x) => x && String(x.id) === String(e.orderId === undefined ? '' : e.orderId)) : null;
      const good = !isCorrect && typ === 'ADDITION' && isMoney(to) && cust && o && o.customerName === cust.name && poOf(o) === txt(m[2])
        && (e.poNumber === undefined || e.poNumber === null || txt(e.poNumber) === poOf(o));
      if (!good) {
        return T('Refused: a ledger entry may name a PO only as the customer payment that Add entry writes (From "Customer <name> / PO <number>" of an existing PO of that customer, To a cash box or bank, type ADDITION). This one names no such PO.',
          'مرفوض: لا يذكر القيد أمر شراء إلا كدفعة العميل التي تكتبها "إضافة قيد" (من "Customer <الاسم> / PO <الرقم>" لأمر شراء قائم لذلك العميل، إلى خزينة أو بنك، نوع إضافة). هذا القيد لا يذكر أمراً كهذا.');
      }
      if (o.status === 'REJECTED') return null; // the app's own route refuses a cancelled PO with its text
      const pc = poCustomerProblem(o, cust, customers);
      if (pc) return pc;
      const rp = poRateProblem(o);
      if (rp) return rp;
      const root = contractRootOf(o, orders);
      const amount = Number(e.amount);
      if (root && !isRejectedStatus(root.status) && !root.contractClosed && Number.isFinite(amount) && amount > 0) {
        const room = contractRoomLE(root, orders, arap);
        if (amount > room.room + 0.004) return contractOverRefusal(root, room, amount);
      }
      return null;
    }
    const moneySide = typ === 'COST' ? from : to;
    const other = typ === 'COST' ? to : from;
    if (!isCorrect && isTaxDialogPayment(e, isMoney)) return null; // N1b: before the party check (a party may carry that name)
    // a side naming a customer or supplier (any spelling) is refused with that reason first, whatever its position
    for (const side of [from, to]) {
      if (isMoney(side)) continue;
      const ps = partyOfLedgerLabel(side, customers, suppliers);
      if (ps || isWalletAccountLabel(side)) return partyRefusal(ps, side);
    }
    if (!isMoney(moneySide)) {
      return T(`Refused: a ${typ === 'COST' ? 'COST is paid FROM' : 'ADDITION is received INTO'} a cash box or bank; "${txt(moneySide)}" is not one. Choose the cash box or bank as ${typ === 'COST' ? 'From' : 'To'}.`,
        `مرفوض: ${typ === 'COST' ? 'التكلفة تُدفع من' : 'الإضافة تُستلم في'} خزينة أو بنك؛ "${txt(moneySide)}" ليس كذلك. اختر الخزينة أو البنك في ${typ === 'COST' ? '"من"' : '"إلى"'}.`);
    }
    // allow-list: the other side must be one of Settings > Ledger accounts (what the Add entry and Correct lists offer). When no list
    // is stored at all (a fresh install before Settings was saved) the screens show the built-in list, which the server does not hold:
    // then only the refusals above apply.
    if (!isCorrect && isTaxCostShape(e, isMoney)) return null; // N1: the tax dialog's fixed system account (see TAX_AUTHORITY_LABEL)
    const st = arr(db.settings)[0];
    const accts = st && Array.isArray(st.ledgerAccounts) ? st.ledgerAccounts : null;
    // R47 (CnP): a system user is an account too: "User <username>" of an existing user (exact username after trim). A label that
    // also names a customer or supplier was refused above.
    const um = /^User (.+)$/.exec(txt(other));
    if (um && arr(db.users).some((u) => isObj(u) && txt(u.username) === txt(um[1]))) return null;
    if (accts && !accts.some((a) => canonName(a) === canonName(other))) {
      return T(`Refused: "${txt(other)}" is not one of the ledger accounts in Settings > Ledger accounts. Add it there first, or choose a listed account.`,
        `مرفوض: "${txt(other)}" ليس من حسابات الأستاذ في الإعدادات > حسابات الأستاذ. أضفه هناك أولاً أو اختر حساباً من القائمة.`);
    }
    return null;
  };

  app.post('/api/v1/ledger', (req, res, next) => {
    try {
      normType(req.body); // ERP-LEDGER-TYPE-TRIM: the stored row gets the trimmed type as well
      if (handOn(req, 'ledger', req.body)) return next(); // the app's route answers the role refusal
      const r = ledgerRefusal(req, req.body, false);
      if (r) return refuse(res, r);
      if (isObj(req.body)) dropUnknown(req.body, false); // N2: only the fields a screen sends reach the stored row
    } catch (e) { /* the app's route decides */ }
    return next();
  });
  app.post('/api/v1/ledger/:id/correct', (req, res, next) => {
    try {
      normType(req.body); // ERP-LEDGER-TYPE-TRIM
      if (handOn(req, 'ledger-correct', req.body)) return next();
      const db = getDb(req);
      const row = arr(db.ledger).find((x) => x && String(x.id) === String(req.params.id));
      // ERP-OLDER-GUARD-GAPS (v1.0001328): a correction that sends no type keeps the original entry's type, as the app's route does
      // (type = sent type || original type); before, this guard judged the empty type and refused every such correction. A type
      // that is sent (also one of spaces only) is judged as sent.
      if (isObj(req.body) && row && (req.body.type === undefined || req.body.type === null || req.body.type === '') && typeof row.type === 'string') {
        req.body.type = row.type; normType(req.body);
      }
      if (isDirectRecord(row, directPaymentIds(db.supplierPayments))) return refuse(res, directNoEdit());
      const r = ledgerRefusal(req, req.body, true);
      if (r) return refuse(res, r);
      if (isObj(req.body)) dropUnknown(req.body, true);
    } catch (e) { /* the app's route decides */ }
    return next();
  });
  const directNoEdit = () => T('Refused: this row records a customer\'s direct payment to a supplier (no company account). It cannot be corrected or edited; use Reverse (it undoes both sides once) and record it again.',
    'مرفوض: هذا السطر يسجل دفع عميل مباشرة لمورد (دون حساب للشركة). لا يُصحح ولا يُعدل؛ استخدم "عكس القيد" (يلغي الجانبين مرة واحدة) ثم سجله من جديد.');
  const guardDirectRow = (req, res, next) => {
    try {
      const db = getDb(req);
      const row = arr(db.ledger).find((x) => x && String(x.id) === String(req.params.id));
      if (isDirectRecord(row, directPaymentIds(db.supplierPayments))) return refuse(res, directNoEdit());
    } catch (e) { /* the app's route decides */ }
    return next();
  };
  app.put('/api/v1/ledger/:id', guardDirectRow);
  app.delete('/api/v1/ledger/:id', guardDirectRow);

  // ---- G5-G7: the customer paid the supplier directly ----
  const DIRECT_ROLES = ['admin', 'management', 'finance', 'crm']; // the roles of the two actions it replaces (advance, supplier payment)
  const directRecords = (db, id) => ({
    led: arr(db.ledger).filter((x) => x && x.directPayment === id),
    sps: arr(db.supplierPayments).filter((x) => x && x.directPayment === id),
    pays: arr(db.orders).flatMap((o) => (o ? arr(o.payments).filter((p) => isObj(p) && p.directPayment === id).map((p) => ({ o, p })) : [])),
  });

  const recordDirect = (req, res) => {
    const g = gate(req, 'a direct payment from a customer to a supplier', DIRECT_ROLES);
    if (g) return res.status(403).json({ error: g });
    const b = isObj(req.body) ? req.body : {};
    const db = getDb(req);
    const amount = Number(b.amount);
    // ERP-1347-NONCRIT (1e12 cap): above 1,000,000,000,000 is refused as on the money entry routes (MONEY_AMOUNT_MAX in server.js)
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12 || Math.abs(Math.round(amount * 100) - amount * 100) > 1e-6) {
      return refuse(res, T('Refused: the amount must be a positive L.E. figure with at most two decimals.', 'مرفوض: يجب أن يكون المبلغ رقماً موجباً بالجنيه بحد أقصى منزلتين عشريتين.'));
    }
    const memo = txt(b.memo);
    if (!memo) return refuse(res, T('Refused: a description is required.', 'مرفوض: البيان إلزامي.'));
    const cust = arr(db.customers).find((c) => c && String(c.id) === String(b.customerId));
    const sup = arr(db.suppliers).find((s) => s && String(s.id) === String(b.supplierId));
    if (!cust || typeof cust.name !== 'string' || !txt(cust.name)) return refuse(res, T('Refused: customer not found.', 'مرفوض: العميل غير موجود.'), 404);
    if (!sup || !txt(sup.name)) return refuse(res, T('Refused: supplier not found.', 'مرفوض: المورد غير موجود.'), 404);
    const src = isObj(b.from) ? b.from : { type: 'SELF' };
    const st = txt(src.type || 'SELF').toUpperCase();
    const orders = arr(db.orders);
    const C = cust.name, S = txt(sup.name);
    const now = new Date().toISOString();
    const id = newId('dp_');
    const user = userOf(req);
    let custSide;
    if (st === 'SELF' || st === 'PROJECT') {
      let bucket = GENERAL_WALLET_KEY;
      if (st === 'PROJECT') {
        const p = txt(src.ref);
        const known = p && (Object.keys(isObj(cust.walletBalances) ? cust.walletBalances : {}).some((k) => txt(k) === p)
          || orders.some((o) => o && o.customerName === C && (typeof o.projectName === 'string' ? o.projectName.trim() : '') === p)); // ERP-PROJ-TEXT
        if (!known) return refuse(res, T(`Refused: "${p}" is not a project of ${C}. Choose one of its projects.`, `مرفوض: "${p}" ليس مشروعاً لـ ${C}. اختر أحد مشروعاته.`));
        bucket = p;
      }
      if (cust.walletBalances !== undefined && cust.walletBalances !== null && !isObj(cust.walletBalances)) {
        return refuse(res, T(`Refused: the stored wallet of ${C} is not in the usual form; nothing was recorded.`, `مرفوض: المحفظة المسجلة لـ ${C} ليست بالشكل المعتاد؛ لم يُسجل شيء.`));
      }
      custSide = { kind: st === 'SELF' ? 'self' : 'project', bucket, label: st === 'SELF' ? `Customer ${C} / Self` : `Customer ${C} / Project ${bucket}` };
    } else if (st === 'ORDER') {
      const o = orderOfCustomer(orders, cust, src.ref);
      if (!o) return refuse(res, T(`Refused: PO "${txt(src.ref)}" is not a PO of ${C}.`, `مرفوض: "${txt(src.ref)}" ليس أمر شراء لـ ${C}.`));
      if (o.status === 'REJECTED') return refuse(res, T(`Refused: PO ${poOf(o)} is cancelled; its money is in the customer general wallet.`, `مرفوض: أمر الشراء ${poOf(o)} ملغى؛ أمواله في المحفظة العامة للعميل.`));
      const pc = poCustomerProblem(o, cust, db.customers);
      if (pc) return refuse(res, pc);
      const rp = poRateProblem(o);
      if (rp) return refuse(res, rp);
      if (o.payments !== undefined && o.payments !== null && !Array.isArray(o.payments)) {
        return refuse(res, T(`Refused: the stored payments of PO ${poOf(o)} are not a list; nothing was recorded.`, `مرفوض: دفعات أمر الشراء ${poOf(o)} المسجلة ليست قائمة؛ لم يُسجل شيء.`));
      }
      const root = contractRootOf(o, orders);
      if (root && !isRejectedStatus(root.status) && !root.contractClosed) {
        const room = contractRoomLE(root, orders, arap);
        if (amount > room.room + 0.004) return refuse(res, contractOverRefusal(root, room, amount));
      }
      const due = poDueLE(o, orders, arap);
      if (amount > due + 0.004) {
        return refuse(res, T(`Refused: PO ${poOf(o)} has only ${fmt(due)} L.E. still due; a direct payment may pay at most that (asked ${fmt(amount)} L.E.). Nothing was recorded.`,
          `مرفوض: المتبقي على أمر الشراء ${poOf(o)} هو ${fmt(due)} ج.م فقط؛ لا يجوز أن يسدد الدفع المباشر أكثر من ذلك (المطلوب ${fmt(amount)} ج.م). لم يُسجل شيء.`));
      }
      custSide = { kind: 'po', order: o, label: `Customer ${C} / PO ${poOf(o)}` };
    } else {
      return refuse(res, T('Refused: the customer side must be its general wallet, one of its projects or one of its POs.', 'مرفوض: يجب أن يكون جانب العميل محفظته العامة أو أحد مشروعاته أو أحد أوامر شرائه.'));
    }
    if (db.supplierPayments !== undefined && !Array.isArray(db.supplierPayments)) return refuse(res, T('Refused: stored supplier payments are not a list.', 'مرفوض: دفعات الموردين المسجلة ليست قائمة.'));
    if (db.ledger !== undefined && !Array.isArray(db.ledger)) return refuse(res, T('Refused: the stored ledger is not a list.', 'مرفوض: دفتر الأستاذ المسجل ليس قائمة.'));
    // ---- every check passed: write both sides, then save ONCE (one synchronous step, no other request runs in between) ----
    const note = `paid directly by customer ${C} to supplier ${S} (no company account)`;
    const noteAr = `دفعه العميل ${C} مباشرة للمورد ${S} (دون حساب للشركة)`;
    let ledgerId = null;
    if (custSide.kind === 'po') {
      const o = custSide.order;
      const fx = orderFxRate(o);
      if (!Array.isArray(o.payments)) o.payments = [];
      o.payments.push({ amount: fx === 1 ? amount : r2(amount / fx), ...(fx !== 1 ? { amountLE: amount, conversionRate: fx } : {}), date: now, user,
        memo: `Direct payment ${fmt(amount)} L.E.: ${note} - ${memo}`, receiptNumber: 'DP-' + id.slice(3), transfer: true, directPayment: id, supplierId: sup.id, supplierName: S });
      if (Array.isArray(o.logs)) o.logs.push({ timestamp: now, message: `Direct payment ${fmt(amount)} L.E. on PO ${poOf(o)}: ${note} - ${memo}`, user });
    } else {
      const wb = isObj(cust.walletBalances) ? cust.walletBalances : (cust.walletBalances = {});
      wb[custSide.bucket] = r2((Number(wb[custSide.bucket]) || 0) + amount);
      cust.walletBalance = r2((Number(cust.walletBalance) || 0) + amount);
      ledgerId = `adv_cust_${cust.id}_${Date.now()}_dp`;
      if (!Array.isArray(db.ledger)) db.ledger = [];
      db.ledger.push({ id: ledgerId, date: now, type: 'ADDITION', amount, description: `Direct payment: ${note} - ${memo}`, category: 'Direct Payment',
        fromAccount: 'Customer Deposit', toAccount: `Supplier ${S} / Advance`, customerName: C, account: custSide.label, user,
        directPayment: id, supplierId: sup.id, supplierName: S, customerId: cust.id });
    }
    if (!Array.isArray(db.supplierPayments)) db.supplierPayments = [];
    db.supplierPayments.push({ id: newId('sp_'), supplierId: sup.id, supplierName: S, amount, date: now, memo: `Direct payment: ${note} (${custSide.label}) - ${memo}`, user,
      unallocatedAdvance: amount, allocations: [], directPayment: id, customerId: cust.id, customerName: C });
    if (Array.isArray(cust.logs) || cust.logs === undefined) {
      if (!Array.isArray(cust.logs)) cust.logs = [];
      cust.logs.push({ timestamp: now, message: `Direct payment ${fmt(amount)} L.E. (${custSide.label}): ${note} - ${memo}`, status: 'DIRECT_PAYMENT', user });
    }
    if (!saveDb(req, db)) return res.status(500).json({ error: 'Save failed; nothing was recorded.', errorAr: 'تعذر الحفظ؛ لم يُسجل شيء.' });
    return res.status(201).json({ ok: true, id, amount, customer: C, supplier: S, customerSide: custSide.label, ledgerId,
      message: `Recorded: ${note}.`, messageAr: `تم التسجيل: ${noteAr}.` });
  };

  const reverseDirect = (req, res, id) => {
    const g = gate(req, 'a reversal of a direct payment', DIRECT_ROLES);
    if (g) return res.status(403).json({ error: g });
    const db = getDb(req);
    const recs = directRecords(db, id);
    const origLed = recs.led.find((x) => !x.reversalOf);
    const origSp = recs.sps.find((x) => !x.reversalOf);
    const origPay = recs.pays.find((x) => !x.p.reversalOf);
    if (!origSp || (!origLed && !origPay)) return refuse(res, T('Refused: direct payment not found.', 'مرفوض: الدفع المباشر غير موجود.'), 404);
    if (recs.led.some((x) => x.reversalOf) || recs.sps.some((x) => x.reversalOf) || recs.pays.some((x) => x.p.reversalOf)) {
      return refuse(res, T('Refused: this direct payment is already reversed.', 'مرفوض: هذا الدفع المباشر معكوس بالفعل.'));
    }
    const amount = r2(Number(origSp.amount) || 0);
    const reason = txt((req.body || {}).reason);
    if (!reason) return refuse(res, T('Refused: a reason is required.', 'مرفوض: السبب إلزامي.'));
    const S = txt(origSp.supplierName);
    if ((Number(origSp.unallocatedAdvance) || 0) < amount - 0.004) {
      return refuse(res, T(`Refused: ${S} has already used ${fmt(amount - (Number(origSp.unallocatedAdvance) || 0))} L.E. of this money (allocated to a supplier PO or paid back); take that back first. Nothing was changed.`,
        `مرفوض: استخدم ${S} بالفعل ${fmt(amount - (Number(origSp.unallocatedAdvance) || 0))} ج.م من هذا المبلغ (خُصص لأمر شراء مورد أو رُد)؛ استرده أولاً. لم يتغير شيء.`));
    }
    const cust = arr(db.customers).find((c) => c && String(c.id) === String(origSp.customerId));
    if (!cust) return refuse(res, T('Refused: the customer of this direct payment no longer exists.', 'مرفوض: عميل هذا الدفع المباشر لم يعد موجوداً.'));
    const C = cust.name;
    const now = new Date().toISOString();
    const user = userOf(req);
    let bucket = null;
    if (origLed) {
      const m = / \/ (Self|Project (.+))$/.exec(String(origLed.account || ''));
      bucket = m && m[1] === 'Self' ? GENERAL_WALLET_KEY : (m ? m[2] : null);
      const wb = isObj(cust.walletBalances) ? cust.walletBalances : null;
      const holds = wb && bucket !== null ? r2(Number(wb[bucket]) || 0) : 0;
      if (bucket === null || holds < amount - 0.004) {
        return refuse(res, T(`Refused: ${C}'s ${bucket === GENERAL_WALLET_KEY ? 'general wallet' : 'project wallet ' + bucket} holds only ${fmt(holds)} L.E.; the customer has already used part of this money. Nothing was changed.`,
          `مرفوض: ${bucket === GENERAL_WALLET_KEY ? 'المحفظة العامة' : 'محفظة المشروع ' + bucket} لـ ${C} بها ${fmt(holds)} ج.م فقط؛ استخدم العميل جزءاً من هذا المال. لم يتغير شيء.`));
      }
    } else {
      const o = origPay.o;
      if (o.status === 'REJECTED') return refuse(res, T(`Refused: PO ${poOf(o)} is cancelled; its money moved to the customer general wallet. Nothing was changed.`, `مرفوض: أمر الشراء ${poOf(o)} ملغى؛ انتقلت أمواله إلى المحفظة العامة للعميل. لم يتغير شيء.`));
    }
    // ---- write the reversal of both sides, then save ONCE ----
    const note = `reversal of the direct payment by ${C} to ${S} - ${reason}`;
    origSp.unallocatedAdvance = r2((Number(origSp.unallocatedAdvance) || 0) - amount);
    db.supplierPayments.push({ id: newId('sp_'), supplierId: origSp.supplierId, supplierName: S, amount: -amount, isRefund: true, date: now, memo: `Direct payment ${note}`, user,
      unallocatedAdvance: 0, allocations: [], refundOf: [{ supplierPaymentId: origSp.id, amount, isOpening: false }], directPayment: id, reversalOf: id, customerId: cust.id, customerName: C });
    if (origLed) {
      const wb = cust.walletBalances;
      wb[bucket] = r2((Number(wb[bucket]) || 0) - amount);
      cust.walletBalance = r2((Number(cust.walletBalance) || 0) - amount);
      db.ledger.push({ id: `led_${Date.now()}_dpr`, date: now, type: 'REFUND', amount, description: `Direct payment ${note}`, category: 'Direct Payment Reversal',
        fromAccount: origLed.account, toAccount: `Supplier ${S} / Advance`, customerName: C, user, directPayment: id, reversalOf: id, supplierId: origSp.supplierId, supplierName: S, customerId: cust.id });
    } else {
      const { o, p } = origPay;
      o.payments.push({ amount: -(Number(p.amount) || 0), ...(p.amountLE !== undefined ? { amountLE: -(Number(p.amountLE) || 0), conversionRate: p.conversionRate } : {}), date: now, user,
        memo: `Direct payment ${note}`, receiptNumber: String(p.receiptNumber || 'DP') + '-R', transfer: true, directPayment: id, reversalOf: id, supplierId: origSp.supplierId, supplierName: S });
      if (Array.isArray(o.logs)) o.logs.push({ timestamp: now, message: `Direct payment ${fmt(amount)} L.E. on PO ${poOf(o)}: ${note}`, user });
    }
    if (Array.isArray(cust.logs)) cust.logs.push({ timestamp: now, message: `Direct payment ${fmt(amount)} L.E.: ${note}`, status: 'DIRECT_PAYMENT', user });
    if (!saveDb(req, db)) return res.status(500).json({ error: 'Save failed; nothing was changed.', errorAr: 'تعذر الحفظ؛ لم يتغير شيء.' });
    return res.json({ ok: true, id, reversed: amount, message: 'Reversed: both sides undone.', messageAr: 'تم العكس: أُلغي الجانبان.' });
  };

  app.post('/api/v1/finance/direct-payments', (req, res) => {
    try { return recordDirect(req, res); } catch (e) { return res.status(500).json({ error: 'Direct payment failed; nothing was recorded.', errorAr: 'فشل الدفع المباشر؛ لم يُسجل شيء.' }); }
  });
  app.post('/api/v1/finance/direct-payments/:id/reverse', (req, res) => {
    try { return reverseDirect(req, res, String(req.params.id)); } catch (e) { return res.status(500).json({ error: 'Reverse failed; nothing was changed.', errorAr: 'فشل العكس؛ لم يتغير شيء.' }); }
  });
  // Reverse on the Ledger row of a direct payment (the row's id is its ledger id, or the direct payment id for a PO payment)
  app.post('/api/v1/ledger/:id/reverse', (req, res, next) => {
    try {
      const db = getDb(req);
      const id = String(req.params.id);
      const row = arr(db.ledger).find((x) => x && String(x.id) === id);
      if (isDirectRecord(row, directPaymentIds(db.supplierPayments))) { // round 3 (N2): a flag naming no direct payment = ordinary row
        if (row.reversalOf) return refuse(res, T('Refused: this row is itself the reversal of a direct payment.', 'مرفوض: هذا السطر هو نفسه عكس لدفع مباشر.'));
        return reverseDirect(req, res, row.directPayment);
      }
      if (!row && id.startsWith('dp_') && directRecords(db, id).sps.length) return reverseDirect(req, res, id);
    } catch (e) { /* the app's route decides */ }
    return next();
  });
};
