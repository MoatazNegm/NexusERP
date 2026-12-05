// R46 (user order 2026-12-05): server checks for money movements between accounts. Registered by server.js BEFORE the app's own
// routes of the same paths, so they run first; when a check passes (or the request is not one they judge) they hand the request
// on with next(), and the app's own route does the work and keeps all of its own checks (role gate, wallet limits, ...).
//  1. POST /api/v1/customers/:id/wallet-transfer into a PO: never above what is still due on that PO (L.E.). Before R46 the
//     part above the due moved on to the customer general wallet, so money taken from a project wallet could land in the general
//     wallet. Ownership, the source balance and a second screen spending the same money are checked by the app's route itself
//     (one request at a time, the balance is read again for each request).
//  2. POST /api/v1/ledger and the ledger correction: a generic ledger entry may not name a customer or a supplier account
//     (its wallet would not change while a cash box or bank did); such money is booked through the customer / supplier action.
//     Both sides a cash box or bank is a transfer (Treasury & Bank), refused here.
import { findCustomerOrder, poDueLE, partyOfLedgerLabel } from './accountMoves.js';
import { findMoneyAccount } from './moneyAccounts.js';

const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const fmt = (x) => r2(x).toFixed(2);
const refuse = (res, error, errorAr) => res.status(400).json({ error, errorAr });

export const registerAccountMoveGuards = (app, deps) => {
  // deps are functions so that server.js bindings declared later in the file are read at request time
  const { getDb, gate, arap, moneyAccountsOf } = deps;

  app.post('/api/v1/customers/:id/wallet-transfer', (req, res, next) => {
    try {
      if (gate(req, 'a customer wallet transfer')) return next(); // the app's route answers the role refusal
      const b = req.body || {};
      const to = b.to && typeof b.to === 'object' ? b.to : null;
      if (!to || String(to.type || '').toUpperCase() !== 'ORDER') return next();
      const amount = Number(b.amount);
      if (!Number.isFinite(amount) || amount <= 0) return next();
      const db = getDb(req);
      const cust = (db.customers || []).find((c) => c && String(c.id) === String(req.params.id));
      if (!cust) return next();
      const order = findCustomerOrder(db.orders || [], cust.name, to.ref);
      if (!order || order.status === 'REJECTED') return next(); // the app's route refuses these with its own text
      const due = poDueLE(order, db.orders || [], arap);
      if (amount > due + 0.004) {
        const po = order.internalOrderNumber || order.id;
        return refuse(res,
          `Refused: PO ${po} has only ${fmt(due)} L.E. still due; a wallet move may pay at most that (asked ${fmt(amount)} L.E.). Nothing was moved.`,
          `مرفوض: المتبقي على أمر الشراء ${po} هو ${fmt(due)} ج.م فقط؛ لا يجوز أن يسدد نقل المحفظة أكثر من ذلك (المطلوب ${fmt(amount)} ج.م). لم يُنقل شيء.`);
      }
      return next();
    } catch (e) {
      return next();
    }
  });

  const ledgerPairRefusal = (req, body) => {
    const db = getDb(req);
    const e = body || {};
    const from = e.fromAccount, to = e.toAccount;
    const typ = String(e.type || '').toUpperCase();
    const customers = db.customers || [], suppliers = db.suppliers || [];
    const fromParty = partyOfLedgerLabel(from, customers, suppliers);
    const toParty = partyOfLedgerLabel(to, customers, suppliers);
    // the ledger payment naming a PO (ADDITION that the app turns into the order payment) stays as before
    const namesPO = typ === 'ADDITION' && (e.orderId || e.poNumber) && findCustomerOrder(db.orders || [], (fromParty && fromParty.name) || '', e.poNumber || e.orderId);
    const isPoPayment = Boolean(namesPO) || (typ === 'ADDITION' && (e.orderId || e.poNumber) && /\/\s*po\s/i.test(String(from || '')));
    if (!isPoPayment) {
      const p = fromParty || toParty;
      if (p) {
        const who = p.kind === 'customer' ? 'customer' : 'supplier';
        const whoAr = p.kind === 'customer' ? 'العميل' : 'المورد';
        return {
          error: `Refused: this ledger entry names the ${who} account of ${p.name}; a plain ledger row would move a cash box or bank without changing that ${who}'s wallet. Use Finance > Ledger > Add entry with the ${who} as From or To (it records the advance, refund or payment), or Move wallet money.`,
          errorAr: `مرفوض: هذا القيد يذكر حساب ${whoAr} ${p.name}؛ القيد العادي يحرك خزينة أو بنكاً دون أن تتغير محفظة ${whoAr}. استخدم المالية > دفتر الأستاذ > إضافة قيد مع ${whoAr} في "من" أو "إلى" (يسجل الدفعة المقدمة أو الرد أو الدفعة)، أو نقل أموال المحفظة.`,
        };
      }
    }
    const list = moneyAccountsOf(db);
    if (from && to && findMoneyAccount(list, from) && findMoneyAccount(list, to) && ['COST', 'ADDITION'].includes(typ)) {
      return {
        error: 'Refused: both sides of this entry are cash boxes or banks; that is a transfer. Use Treasury & Bank > Transfer (or Add entry with both accounts), which moves no Ledger total.',
        errorAr: 'مرفوض: طرفا هذا القيد خزائن أو بنوك؛ هذا تحويل. استخدم الخزينة والبنوك > تحويل (أو إضافة قيد بالحسابين)، ولا يتغير أي إجمالي في دفتر الأستاذ.',
      };
    }
    if (from && to && String(from).trim() && String(from).trim().toLowerCase() === String(to).trim().toLowerCase()) {
      return { error: 'Refused: the From account and the To account are the same.', errorAr: 'مرفوض: الحساب المحوَّل منه هو نفسه الحساب المحوَّل إليه.' };
    }
    return null;
  };

  app.post('/api/v1/ledger', (req, res, next) => {
    try {
      if (gate(req, 'a ledger entry')) return next(); // the app's route answers the role refusal
      const r = ledgerPairRefusal(req, req.body);
      if (r) return refuse(res, r.error, r.errorAr);
    } catch (e) { /* the app's route decides */ }
    return next();
  });
  app.post('/api/v1/ledger/:id/correct', (req, res, next) => {
    try {
      if (gate(req, 'a ledger correction')) return next();
      const r = ledgerPairRefusal(req, req.body);
      if (r) return refuse(res, r.error, r.errorAr);
    } catch (e) { /* the app's route decides */ }
    return next();
  });
};
