// R36 B3 (finance user request 2026-11-28 point 3; GAP D1 / D2; QUEUE-PLAN-R38 batch B3): money accounts (cash boxes and banks).
// The money accounts only SPLIT the one Cash / Bank account: its formula (shared/cashBank.js computeCashBank) is unchanged, so the sum
// of all money accounts equals Cash / Bank on every day. Every Cash / Bank event of cashBankMovements is given to exactly one money
// account: the account stored on the record (moneyAccount), else the money account a ledger row names in its From (money out) or To
// (money in) text, else "Unassigned / غير محدد". Old records are never changed (supervisor decision, USER_REQUESTS R36: old payments
// stay Unassigned and are moved only by a dated transfer). A transfer between money accounts (db.moneyTransfers) moves money from one
// money account to another on its date and never changes Cash / Bank, a wallet or any other account.
import { cashBankMovements } from './cashBank.js';

export const UNASSIGNED_MONEY_ACCOUNT = 'UNASSIGNED';
export const UNASSIGNED_LABEL = { name: 'Unassigned', nameAr: 'غير محدد' };
// Seed (supervisor decision, USER_REQUESTS R36 / QUEUE-PLAN-R38 decision 8): the default account names and the tax dialog options.
// Used while the admin has not saved a list of his own (db.moneyAccounts absent).
export const DEFAULT_MONEY_ACCOUNTS = [
    { id: 'MA_TREASURY', kind: 'cash', name: 'Company Treasury', nameAr: 'حساب الخزينة', aliases: ['Company Treasury', 'حساب الخزينة'], active: true },
    { id: 'MA_CIB', kind: 'bank', name: 'CIB Bank Account', nameAr: 'حساب بنك CIB', aliases: ['CIB Bank Account'], active: true },
    { id: 'MA_NBE', kind: 'bank', name: 'NBE Bank Account', nameAr: 'حساب البنك الأهلي المصري', aliases: ['NBE Bank Account'], active: true },
    { id: 'MA_QNB', kind: 'bank', name: 'QNB Al Ahli Bank Account', nameAr: 'حساب بنك قطر الاهلي الوطني', aliases: ['حساب بنك قطر الاهلي الوطني'], active: true }
];

const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const norm = (s) => String(s || '').trim().toLowerCase();

export const moneyAccountsOf = (db) => (db && Array.isArray(db.moneyAccounts)) ? db.moneyAccounts : DEFAULT_MONEY_ACCOUNTS;

// The money account a value names: its id, name, Arabic name or one of its earlier names (aliases). null = none.
export const findMoneyAccount = (list, value) => {
    const v = norm(value);
    if (!v) return null;
    const l = Array.isArray(list) ? list : [];
    return l.find(a => a && norm(a.id) === v) || l.find(a => a && (norm(a.name) === v || norm(a.nameAr) === v || (a.aliases || []).some(x => norm(x) === v))) || null;
};
export const isMoneyAccountLabel = (list, label) => Boolean(findMoneyAccount(list, label));

// The money account of one Cash / Bank record (kind: 'payment', 'void', 'ledger', 'legacyVoid', 'supplier', 'opening').
export const moneyAccountOfRecord = (list, kind, x, ledgerById) => {
    if (!x) return UNASSIGNED_MONEY_ACCOUNT;
    const own = findMoneyAccount(list, x.moneyAccount);
    if (own) return own.id;
    if (kind === 'payment' && x.ledgerEntryId && ledgerById && ledgerById.get) {
        const e = ledgerById.get(x.ledgerEntryId);
        if (e) return moneyAccountOfRecord(list, 'ledger', e, null);
    }
    if (kind === 'ledger') {
        const t = String(x.type || '').toUpperCase();
        const lbl = t === 'ADDITION' ? x.toAccount : (t === 'COST' || t === 'REFUND') ? x.fromAccount : null;
        const a = findMoneyAccount(list, lbl);
        if (a) return a.id;
    }
    return UNASSIGNED_MONEY_ACCOUNT;
};

// Every dated row of every money account: the Cash / Bank events (cashBankMovements, unchanged), the openings booked on Cash / Bank
// (Finance > Initial Balances; the same dated rows Account Status lists for Cash / Bank) and both sides of every transfer.
export const moneyAccountMovements = (db) => {
    const list = moneyAccountsOf(db);
    const ledger = Array.isArray(db.ledger) ? db.ledger : [];
    const ledgerById = new Map(ledger.filter(e => e && e.id).map(e => [e.id, e]));
    const tagOf = (kind, x) => moneyAccountOfRecord(list, kind, x, ledgerById);
    const rows = cashBankMovements(db.orders || [], ledger, db.supplierPayments || [], tagOf).map(m => ({ ...m, moneyAccount: m.moneyAccount || UNASSIGNED_MONEY_ACCOUNT }));
    ledger.forEach(e => {
        if (!e || e.type !== 'OPENING' || e.accountKey !== 'BANK') return;
        const amt = r2(Number(e.amount) || 0);
        if (Math.abs(amt) > 0.004) rows.push({ date: e.date || '', amount: amt, source: 'OPENING', description: e.description || 'Opening balance', ref: e.id, moneyAccount: moneyAccountOfRecord(list, 'opening', e, null) });
    });
    (Array.isArray(db.moneyTransfers) ? db.moneyTransfers : []).forEach(t => {
        if (!t) return;
        const amt = r2(Number(t.amount) || 0);
        if (Math.abs(amt) <= 0.004) return;
        const f = findMoneyAccount(list, t.fromAccount), to = findMoneyAccount(list, t.toAccount);
        const fid = f ? f.id : UNASSIGNED_MONEY_ACCOUNT, tid = to ? to.id : UNASSIGNED_MONEY_ACCOUNT;
        const desc = `Transfer ${t.id}: ${t.fromName || fid} -> ${t.toName || tid}${t.reason ? ' - ' + t.reason : ''}`;
        rows.push({ date: t.date || '', amount: -amt, source: 'MONEY_TRANSFER', description: desc, ref: t.id, moneyAccount: fid, counterpart: tid });
        rows.push({ date: t.date || '', amount: amt, source: 'MONEY_TRANSFER', description: desc, ref: t.id, moneyAccount: tid, counterpart: fid });
    });
    return rows;
};

// Treasury & Bank report for a day range [from, to] (YYYY-MM-DD). dayOf(date) gives the local day (the Account Status rule, the same
// time-zone offset); bankBalance is the current Cash / Bank balance of Balances & Stock Value (with its openings). Per money account:
// current = its rows; Unassigned = Cash / Bank minus the named accounts, so the sum is Cash / Bank exactly. Closing = current minus the
// rows after the range; opening = closing - in + out (the Account Status rule), so adjacent ranges chain.
export const computeTreasuryReport = (db, { from, to, dayOf, bankBalance }) => {
    const list = moneyAccountsOf(db);
    const rows = moneyAccountMovements(db).map(m => ({ ...m, day: dayOf(m.date) }));
    const ids = list.map(a => a.id);
    const out = [];
    let namedCurrent = 0;
    const build = (a, current) => {
        const own = rows.filter(m => m.moneyAccount === a.id);
        const dated = own.filter(m => m.day);
        const after = r2(dated.filter(m => m.day > to).reduce((s, m) => s + m.amount, 0));
        const inRange = dated.filter(m => m.day >= from && m.day <= to).sort((x, y) => String(x.date).localeCompare(String(y.date)) || (x.amount - y.amount));
        const entered = r2(inRange.filter(m => m.amount > 0).reduce((s, m) => s + m.amount, 0));
        const paid = r2(inRange.filter(m => m.amount < 0).reduce((s, m) => s - m.amount, 0));
        const closing = r2(current - after);
        const opening = r2(closing - entered + paid);
        let run = opening;
        return {
            id: a.id, kind: a.kind || 'other', name: a.name, nameAr: a.nameAr || a.name, active: a.active !== false,
            currentBalance: r2(current), openingBalance: opening, entered, paid, closingBalance: closing, movementCount: inRange.length,
            movements: inRange.map(m => { run = r2(run + m.amount); return { date: m.date, day: m.day, amount: m.amount, entered: m.amount > 0 ? m.amount : 0, paid: m.amount < 0 ? r2(-m.amount) : 0, balance: run, source: m.source, description: m.description, ref: m.ref, counterpart: m.counterpart }; })
        };
    };
    list.forEach(a => {
        const cur = r2(rows.filter(m => m.moneyAccount === a.id).reduce((s, m) => s + m.amount, 0));
        namedCurrent = r2(namedCurrent + cur);
        const r = build(a, cur);
        // an inactive account with no money and no movement in the range is not listed
        if (r.active || r.movementCount || Math.abs(r.openingBalance) > 0.004 || Math.abs(r.closingBalance) > 0.004) out.push(r);
    });
    const un = build({ id: UNASSIGNED_MONEY_ACCOUNT, kind: 'unassigned', name: UNASSIGNED_LABEL.name, nameAr: UNASSIGNED_LABEL.nameAr }, r2((Number(bankBalance) || 0) - namedCurrent));
    out.push(un);
    const sum = (f) => r2(out.reduce((s, a) => s + (Number(f(a)) || 0), 0));
    // Cash / Bank itself for the same range (transfers excluded: they net to 0 on their day)
    const cb = rows.filter(m => m.source !== 'MONEY_TRANSFER' && m.day);
    const cbAfter = r2(cb.filter(m => m.day > to).reduce((s, m) => s + m.amount, 0));
    const cbIn = cb.filter(m => m.day >= from && m.day <= to);
    const cbClosing = r2((Number(bankBalance) || 0) - cbAfter);
    const cbEntered = r2(cbIn.filter(m => m.amount > 0).reduce((s, m) => s + m.amount, 0));
    const cbPaid = r2(cbIn.filter(m => m.amount < 0).reduce((s, m) => s - m.amount, 0));
    return {
        accounts: out,
        totals: { openingBalance: sum(a => a.openingBalance), entered: sum(a => a.entered), paid: sum(a => a.paid), closingBalance: sum(a => a.closingBalance) },
        cashBank: { openingBalance: r2(cbClosing - cbEntered + cbPaid), entered: cbEntered, paid: cbPaid, closingBalance: cbClosing, currentBalance: r2(Number(bankBalance) || 0) },
        knownIds: ids
    };
};

// The lowest end-of-day balance of a money account from `day` on (that day and every later day with a row), for the transfer check:
// a transfer may not take a money account below zero on its day or on any later day.
export const lowestBalanceFrom = (db, accountId, day, dayOf, bankBalance) => {
    const rep = computeTreasuryReport(db, { from: day, to: day, dayOf, bankBalance });
    const a = rep.accounts.find(x => x.id === accountId);
    if (!a) return 0;
    const own = moneyAccountMovements(db).filter(m => m.moneyAccount === accountId).map(m => ({ day: dayOf(m.date), amount: m.amount })).filter(m => m.day);
    const days = Array.from(new Set([day, ...own.filter(m => m.day > day).map(m => m.day)]));
    return Math.min(...days.map(d => r2(a.currentBalance - own.filter(m => m.day > d).reduce((s, m) => s + m.amount, 0))));
};

// ---- R39 (user request 2026-12-03, "choose the company account ... flexible ... bank account names, cash"): show the cash side of a
// movement by its money account's NAME. Stored rows keep their texts ("Bank Account", "Cash/Bank", "Cash / Bank": other code reads
// them, e.g. finLabelToKey and the operations log); only what a screen, print or Excel shows changes. A record written before money
// accounts existed (or through the API without one) shows "<its text> (Unassigned)"; nothing stored is rewritten.
export const GENERIC_CASH_LABELS = ['bank account', 'cash/bank', 'cash / bank', 'cash / bank account', 'النقدية / البنك'];
export const isGenericCashLabel = (s) => GENERIC_CASH_LABELS.includes(norm(s));
export const moneyAccountLabel = (list, id, isAr) => {
    const a = id && String(id) !== UNASSIGNED_MONEY_ACCOUNT ? findMoneyAccount(list, id) : null;
    if (!a) return isAr ? UNASSIGNED_LABEL.nameAr : UNASSIGNED_LABEL.name;
    return isAr ? (a.nameAr || a.name) : a.name;
};
// the text shown in place of a generic cash label
export const cashSideText = (list, id, raw, isAr) => {
    const a = id && String(id) !== UNASSIGNED_MONEY_ACCOUNT ? findMoneyAccount(list, id) : null;
    if (a) return isAr ? (a.nameAr || a.name) : a.name;
    return `${String(raw || (isAr ? 'النقدية / البنك' : 'Cash / Bank')).trim()} (${isAr ? UNASSIGNED_LABEL.nameAr : UNASSIGNED_LABEL.name})`;
};
// Links from ledger rows to the payment records that carry the money account: payments by payId and by receipt number, voided
// payments by order + void time (a void's ledger rows written before R39 carry no account of their own but the void record does).
export const paymentLinks = (orders) => {
    const byPayId = new Map(), byReceipt = new Map(), byVoid = new Map();
    (Array.isArray(orders) ? orders : []).forEach(o => {
        if (!o) return;
        (Array.isArray(o.payments) ? o.payments : []).forEach(p => {
            if (!p) return;
            if (p.payId) byPayId.set(String(p.payId), p);
            if (p.receiptNumber) byReceipt.set(String(p.receiptNumber), p);
        });
        (Array.isArray(o.voidedPayments) ? o.voidedPayments : []).forEach(v => {
            if (!v) return;
            if (v.voidedAt) byVoid.set(`${o.id}|${v.voidedAt}`, v);
            if (v.payId && !byPayId.has(String(v.payId))) byPayId.set(String(v.payId), v);
            if (v.receiptNumber && !byReceipt.has(String(v.receiptNumber))) byReceipt.set(String(v.receiptNumber), v);
        });
    });
    return { byPayId, byReceipt, byVoid };
};
// The money account of a ledger row for display: stored on the row, else its payment (payId, receipt), else its void record (order +
// void time), else the account its From / To text names (moneyAccountOfRecord); UNASSIGNED when none.
export const ledgerRowMoneyAccount = (list, e, links) => {
    if (!e) return UNASSIGNED_MONEY_ACCOUNT;
    const own = findMoneyAccount(list, e.moneyAccount);
    if (own) return own.id;
    const L = links || {};
    const rec = (e.payId && L.byPayId && L.byPayId.get(String(e.payId)))
        || (e.receiptNumber && L.byReceipt && L.byReceipt.get(String(e.receiptNumber)))
        || (e.voidOfPayment && e.orderId && L.byVoid && L.byVoid.get(`${e.orderId}|${e.date}`)) || null;
    const viaRec = rec ? findMoneyAccount(list, rec.moneyAccount) : null;
    if (viaRec) return viaRec.id;
    return moneyAccountOfRecord(list, 'ledger', e, null);
};
// From / To of a row as shown: a generic cash label becomes the money account name (or "<text> (Unassigned)")
export const shownCashSides = (list, e, id, isAr) => ({
    fromAccount: isGenericCashLabel(e && e.fromAccount) ? cashSideText(list, id, e.fromAccount, isAr) : (e ? e.fromAccount : ''),
    toAccount: isGenericCashLabel(e && e.toAccount) ? cashSideText(list, id, e.toAccount, isAr) : (e ? e.toAccount : '')
});
