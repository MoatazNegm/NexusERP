// t260: supplier invoices over the API. The rules are in supplierInvoices.js (invoices) and supplierCover.js (payments on them); here only who may, reading and saving.
import { purchaseState, recordInvoice, cancelInvoice, purchaseChangeRefusal, isLive } from './supplierInvoices.js';
import { scheduleInput, supplierSchedule, planNewPayment, planTie, shortTies } from './supplierCover.js';
import { supplierPurchases, purchasesWithMoney, invoicesFit } from './supplierPos.js';

const list = (v) => (Array.isArray(v) ? v : []).filter(x => x !== null && typeof x === 'object');
const txt = (v) => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const FINANCE = ['admin', 'management', 'finance'];
const FILE = /^\/?(?:api\/v1\/)?uploads\/[A-Za-z0-9_\-./]{1,300}$/;

export function registerSupplierInvoiceRoutes(app, d) {
    const say = (res, r) => res.status(r.status).json({ error: r.error, errorAr: r.errorAr });
    const no = (res, status, en, ar) => say(res, { status, error: `Refused: ${en}`, errorAr: `مرفوض: ${ar}` });
    // the same people as for recording a supplier payment
    const mayNot = (req, res) => {
        const nr = d.noRoleRefusal(req, req.roles || []);
        if (nr) { res.status(403).json({ error: nr }); return true; }
        if ((req.roles || []).length && !req.roles.some(r => FINANCE.includes(r))) { no(res, 403, 'supplier invoices are recorded by finance and management.', 'فواتير الموردين تسجلها المالية والإدارة.'); return true; }
        return false;
    };
    const mayPay = (req) => d.finRolesOf(req).some(r => FINANCE.includes(r));
    const supplierOf = (db, id, res) => {
        const s = list(db.suppliers).find(x => txt(x.id) === txt(id));
        if (!s) no(res, 404, 'the supplier was not found.', 'المورد غير موجود.');
        return s;
    };
    const poOf = (db, supplierId, poNumber, res) => {
        const po = txt(poNumber) && supplierPurchases(db.orders).find(p => p.supplierId === txt(supplierId) && p.poNumber === txt(poNumber));
        if (!po) no(res, 404, `no issued PO ${txt(poNumber).slice(0, 60) || '?'} of this supplier was found.`, `لا يوجد أمر شراء صادر ${txt(poNumber).slice(0, 60) || '?'} لهذا المورد.`);
        return po || null;
    };
    const term = (s) => { const n = Number(s.paymentTermDays); return Number.isInteger(n) && n > 0 && n <= 3650 ? n : 30; };
    const save = (req, res, db, answer) => (d.writeDb(db, d.getDbPath(req)) ? res.json(answer) : res.status(500).json({ error: 'Failed to save data' }));
    const free = (db, supplierId) => Math.max(0, r2(list(db.supplierPayments).filter(p => p.supplierId === supplierId).reduce((t, p) => t + (Number(p.unallocatedAdvance) || 0), 0)));

    // what the invoices window of one PO shows
    app.get('/api/v1/supplier-invoices', (req, res) => {
        const db = d.getDb(req), s = supplierOf(db, req.query.supplierId, res); if (!s) return;
        const po = poOf(db, s.id, req.query.poNumber, res); if (!po) return;
        const st = purchaseState(po, db.supplierInvoices), { today } = d.clock(req, req.query.tz), may = mayPay(req);
        const named = (l) => ({ ...l, name: l.description || String(l.lineId) });
        res.json({ supplierId: s.id, supplierName: s.name, poNumber: po.poNumber, reference: po.reference, currency: st.currency, value: st.value, invoiced: st.invoiced, open: st.open, today, seen: st.seen, withholding: false, termDays: term(s),
            lines: st.lines.map(l => ({ lineId: l.lineId, name: named(l).name, unit: l.unit, ordered: l.qty, invoiced: l.invoiced, open: l.open })),
            invoices: st.invoices.map(i => ({ ...i, wht: 0, parts: list(i.parts).map(named) })), basis: st.basis, canRecord: may, canCancel: may,
            cancelled: list(db.supplierInvoices).filter(r => !isLive(r) && txt(r.supplierId) === txt(s.id) && txt(r.poNumber) === po.poNumber) });
    });
    app.post('/api/v1/supplier-invoices', (req, res) => {
        if (mayNot(req, res)) return;
        const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {}, db = d.getDb(req);
        const s = supplierOf(db, body.supplierId, res); if (!s) return;
        const po = poOf(db, s.id, body.poNumber, res); if (!po) return;
        if (body.file !== undefined && body.file !== null && body.file !== '' && !(typeof body.file === 'string' && FILE.test(body.file) && !body.file.includes('..'))) return no(res, 400, 'the document must be a file uploaded here. Nothing was changed.', 'يجب أن يكون المستند ملفًا مرفوعًا هنا. لم يتغير شيء.');
        const { today } = d.clock(req, body.tz);
        const r = recordInvoice({ ...po, supplierId: s.id, supplierName: s.name }, db.supplierInvoices, body, { id: `sinv_${d.newId()}`, today, now: new Date().toISOString(), user: req.headers['x-user'] || 'System', termDays: term(s) });
        if (!r.ok) return say(res, r);
        if (r.repeated) return res.json(r.record);
        if (!Array.isArray(db.supplierInvoices)) db.supplierInvoices = [];
        db.supplierInvoices.push(r.record);
        save(req, res, db, r.record);
    });
    app.post('/api/v1/supplier-invoices/:id/cancel', (req, res) => {
        if (mayNot(req, res)) return;
        const db = d.getDb(req), now = new Date().toISOString(), user = req.headers['x-user'] || 'System';
        const r = cancelInvoice(db.supplierInvoices, { invoiceId: req.params.id, reason: req.body && req.body.reason }, { now, user });
        if (!r.ok) return say(res, r);
        db.supplierInvoices = db.supplierInvoices.map(x => (x && x.id === r.record.id ? r.record : x));
        // the payment stays as it is, only its tie ends
        list(db.supplierPayments).forEach(sp => list(sp.invoiceLinks).forEach(l => { if (l.invoiceId === r.record.id && !l.freedAt) Object.assign(l, { freedAt: now, freedBy: user }); }));
        save(req, res, db, r.record);
    });

    app.get('/api/v1/supplier-invoices/payment-schedule', (req, res) => {
        const db = d.getDb(req), s = supplierOf(db, req.query.supplierId, res); if (!s) return;
        const po = poOf(db, s.id, req.query.poNumber, res); if (!po) return;
        res.json(supplierSchedule(purchasesWithMoney(db, s.id, po.poNumber), 0, d.clock(req, req.query.tz).today));
    });
    app.get('/api/v1/finance/supplier-payment-schedule', (req, res) => {
        if (!mayPay(req)) return no(res, 403, 'the payment schedule of a supplier is for finance and management', 'جدول سداد المورد متاح للمالية والإدارة');
        const db = d.getDb(req), s = supplierOf(db, req.query.supplierId, res); if (!s) return;
        res.json(supplierSchedule(purchasesWithMoney(db, s.id), free(db, s.id), d.clock(req, req.query.tz).today));
    });
    // for the payment forms: the invoices with something open, and the POs that still have parts without an invoice
    app.get('/api/v1/supplier-invoices/open', (req, res) => {
        if (!mayPay(req)) return no(res, 403, 'the open invoices of a supplier are for finance and management', 'الفواتير المفتوحة للمورد متاحة للمالية والإدارة');
        const db = d.getDb(req), s = supplierOf(db, req.query.supplierId, res); if (!s) return;
        const pos = purchasesWithMoney(db, s.id, txt(req.query.poNumber) || undefined).filter(p => p.poNumber), today = d.clock(req, req.query.tz).today;
        res.json({ invoices: supplierSchedule(pos, 0, today).rows.filter(r => r.outstanding > 0).map(r => ({ id: r.id, number: r.number, poNumber: r.orderNumber, dueDate: r.dueDate, outstanding: r.outstanding, state: r.state, days: r.days })),
            purchases: pos.map(p => ({ poNumber: p.poNumber, notInvoiced: p.state.open })) });
    });

    // A chosen invoice that was cancelled meanwhile is named by the number the supplier gave it (the rules below only know the live ones).
    const cancelledChosen = (db, supplierId, chosen) => {
        const ids = new Set(list(chosen).map(x => txt(x.id)).filter(Boolean)), r = list(db.supplierInvoices).find(x => ids.has(txt(x.id)) && !isLive(x) && txt(x.supplierId) === txt(supplierId));
        if (!r) return null;
        const number = txt(r.number) || '?';
        return { ok: false, status: 409, error: `Refused: the supplier invoice ${number} was cancelled. Choose another invoice. Nothing was changed.`, errorAr: `مرفوض: فاتورة المورد ${number} أُلغيت. اختر فاتورة أخرى. لم يتغير شيء.` };
    };

    // A payment goes on the parts of the invoice first, then on the rest of its PO; what cannot be placed there stays in the payment.
    const place = (db, sp, link, dated) => {
        const po = supplierPurchases(db.orders).find(p => p.key === link.key), st = purchaseState(po, db.supplierInvoices);
        const lines = new Set(list(st.invoices.find(i => i.id === link.invoiceId)?.parts).map(p => p.lineId)), on = new Set(po.parts.filter(p => lines.has(p.lineId)).map(p => p.comp));
        const entries = d.poComponentEntries(db, sp.supplierId, { poNumber: po.parts[0].comp.poNumber });
        const r = d.allocateToEntries(db, sp.supplierId, [...entries.filter(e => on.has(e.comp)), ...entries.filter(e => !on.has(e.comp))], link.fromFree ?? link.amount);
        if (dated) r.allocations.forEach(a => { a.date = dated; d.recordMove(sp, -(Number(a.amount) || 0), { date: dated, kind: 'ALLOCATE', orderId: a.orderId, orderNumber: a.orderNumber, componentId: a.componentId }); });
        sp.allocations = (sp.allocations || []).concat(r.allocations);
        sp.unallocatedAdvance = Math.max(0, r2((Number(sp.unallocatedAdvance) || 0) - r.allocations.reduce((t, a) => t + a.amount, 0)));
    };
    const tie = (sp, links, user) => { const at = new Date().toISOString(); sp.invoiceLinks = (Array.isArray(sp.invoiceLinks) ? sp.invoiceLinks : []).concat(links.map(l => ({ invoiceId: l.invoiceId, poNumber: l.poNumber, amount: l.amount, at, user }))); };

    // a payment recorded before its invoice: choose the invoice afterwards (money of the payment on that PO first, then what it holds unallocated)
    app.post('/api/v1/supplierPayments/:id/invoices', (req, res) => {
        if (mayNot(req, res)) return;
        const db = d.getDb(req), sp = list(db.supplierPayments).find(x => x.id === req.params.id);
        if (!sp || sp.isRefund) return no(res, 404, 'the supplier payment was not found.', 'دفعة المورد غير موجودة.');
        const pos = purchasesWithMoney(db, sp.supplierId), plan = cancelledChosen(db, sp.supplierId, req.body?.invoices) || planTie(pos, { id: sp.id, free: Math.min(Number(sp.unallocatedAdvance) || 0, free(db, sp.supplierId)) }, req.body);
        if (!plan.ok) return say(res, plan);
        const now = new Date().toISOString(), user = req.headers['x-user'] || 'System';
        // What is chosen last stays: an older tie whose money left the PO would take the money back as soon as it is on the PO again.
        pos.filter(p => plan.links.some(l => l.key === p.key)).flatMap(p => shortTies(p, sp.id)).forEach(({ link, holds }) => Object.assign(link, holds > 0 ? { amount: holds, was: link.was ?? link.amount, cutAt: now, cutBy: user } : { freedAt: now, freedBy: user }));
        plan.links.forEach(l => { if (l.fromFree > 0) place(db, sp, l, now); });
        tie(sp, plan.links, user);
        save(req, res, db, sp);
    });

    return {
        // POST /supplierPayments with `invoices`: null (none asked), a refusal, or the plan
        plan: (db, supplierId, amount, body) => {
            if (body.invoices === undefined || body.invoices === null) return null;
            const cancelled = cancelledChosen(db, supplierId, body.invoices);
            if (cancelled) return cancelled;
            const plan = planNewPayment(purchasesWithMoney(db, supplierId, txt(body.poNumber) || undefined).filter(p => p.poNumber), { amount, invoices: body.invoices });
            const named = plan.ok ? [...new Set(plan.links.map(l => l.poNumber))] : [];
            return plan.ok ? { ...plan, poNumber: named.length === 1 ? named[0] : undefined, poNumbers: named.length > 1 ? named : undefined } : plan;
        },
        // the new payment (already in db, nothing allocated yet) on the invoices of the plan
        cover: (db, sp, plan, user) => { plan.links.forEach(l => place(db, sp, l)); tie(sp, plan.links, user); },
        // A save that takes invoiced parts off a PO or prices them anew is refused (null = fine). `stored` is read only when something looks short.
        changeRefusal: (after, stored) => {
            const records = list(after.supplierInvoices).filter(isLive);
            if (!records.length) return null;
            const now = supplierPurchases(after.orders);
            return invoicesFit(now, records) ? null : purchaseChangeRefusal(supplierPurchases(stored().orders), now, records);
        },
    };
}
