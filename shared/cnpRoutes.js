// R47 (user request 2026-12-10, amendments A1 + A2): server side of the CnP (Cost & Profit) accounts. Registered by server.js
// BEFORE every route of the same paths (it also keeps a reference to the handlers registered later for the paths a party entry
// books through, see captureRoutes). Design: agent-briefs/erp-cnp-design.md sections 1-5 and amendments A1, A2.
//  1. Gate on the five money routes (POST /api/v1/ledger, customers/:id/advance-payment, customers/:id/refund, supplierPayments,
//     supplierRefunds): a body with payer / receiver / nature / cnp is checked (pair, parties, lines, role), refused before anything
//     is booked, the four keys are removed from the body and the normalized stamp is kept in req.cnpStamp; the route's own ledger
//     push copies it onto its row. A request without the four keys behaves exactly as before.
//  2. D7: cnp on a money transfer or a direct payment is refused.
//  3. Party entry (A1 + A2): POST /api/v1/finance/cnp/party-entry books an entry between a customer or supplier and a cash box /
//     bank: the picked orders filled oldest first, the picked project wallet, else the party's general wallet. Every part goes
//     through the app's existing action (its own checks), inside ONE in-memory transaction (deps.tx): all parts or nothing.
//  4. CnP accounts (list / create / edit / disable), payer and receiver lists, preview, CnP edit of a ledger row, positions and
//     drill-down (analytics).
import { cnpAccountList, cnpNameRefusal, normalizeCnpLines, planEntry, planPartyDestination, partySideOf, partyStoredLabel,
  cnpOfEntry, computeCnpPositions, cnpEntriesOf, USER_LABEL_PREFIX,
  DIMENSION_KINDS, DIMENSION_LABELS, allDimensionValues, dimensionValues, kindOfValueId, isDimensionKind, computeCnpDimension, cnpDimensionEntries, lockedKindsOf,
  entryAutoOfPair, spreadLinesOverParts, R48_ONLY_KINDS, R47_LINE_KINDS, dimContext, tagsOfEvent, valueNameOf, isPartyRow, cnpRowOfEvent, cnpValueAccountList } from './cnp.js';
import { canonName, partyOfLedgerLabel } from './accountMoves.js';
import { findMoneyAccount } from './moneyAccounts.js';
import { computeOperationsLog, filterOperations } from './operationsLog.js';

const txt = (s) => String(s === undefined || s === null ? '' : s).trim();
const r2 = (x) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const T = (en, ar) => ({ en, ar });
const arr = (x) => (Array.isArray(x) ? x : []);
const isObj = (x) => Boolean(x) && typeof x === 'object' && !Array.isArray(x);
const refuse = (res, t, code = 400) => res.status(code).json({ error: t.en, errorAr: t.ar });
const R = (en, ar) => T(`Refused: ${en} Nothing was recorded.`, `مرفوض: ${ar} لم يُسجَّل شيء.`);
const CNP_KEYS = ['payer', 'receiver', 'nature', 'cnp'];
const FIN_ROLES = ['admin', 'management', 'finance'];
const NATURES = ['EXPENSE', 'INCOME'];
const userOf = (req) => txt(req.headers && req.headers['x-user']) || 'System';
const hasCnpKeys = (b) => isObj(b) && CNP_KEYS.some((k) => b[k] !== undefined);
const stripCnpKeys = (b) => { if (isObj(b)) CNP_KEYS.forEach((k) => { delete b[k]; }); };
const poOf = (o) => txt(o && (o.internalOrderNumber || o.customerReferenceNumber || o.id));
const isInternalCustomerName = (n) => txt(n).toLowerCase() === 'internal stock';

// The paths a party entry books through: their handlers (registered after this file) are kept so that a party entry can run
// them in-process, in order, exactly as a request to that path would (guards first, then the app's route).
const CAPTURED = ['/api/v1/ledger', '/api/v1/customers/:id/advance-payment', '/api/v1/customers/:id/refund', '/api/v1/supplierPayments', '/api/v1/supplierRefunds'];

export const registerCnpRoutes = (app, deps) => {
  const { getDb, saveDb, finRolesOf, moneyAccountsOf, supplierIdsOf, customerOrderDueLE, supplierOrderDueLE, asoLeftOutOf, tx } = deps;

  // --- capture of the handlers registered later on the booking paths ---
  const captured = new Map(CAPTURED.map((p) => [p, []]));
  const origPost = app.post.bind(app);
  app.post = (path, ...handlers) => {
    if (typeof path === 'string' && captured.has(path)) captured.get(path).push(...handlers.flat(Infinity).filter((h) => typeof h === 'function'));
    return origPost(path, ...handlers);
  };

  const finGate = (req, what) => {
    const r = finRolesOf(req);
    if (r.some((x) => FIN_ROLES.includes(x))) return null;
    const who = txt(req.headers && req.headers['x-user']) || 'this user';
    return T(`Refused: ${what} is for finance / management / admin; ${who} (role ${r.length ? r.join(', ') : 'none'}) is refused.`,
      `مرفوض: ${what === 'CnP' ? 'حسابات التكلفة والربح' : what} للمالية / الإدارة / المسؤول فقط؛ ${who} (الدور ${r.length ? r.join('، ') : 'لا يوجد'}) مرفوض.`);
  };
  const accountsOf = (db, includeInactive = false) => cnpAccountList(db, { includeInactive, supplierIdsOf: (o) => supplierIdsOf(db, o) });

  // A party as stored in the database (never the client's name): { ref, refusal }
  const resolveParty = (db, p, label) => {
    if (!isObj(p) || typeof p.kind !== 'string' || !txt(p.id)) return { refusal: R(`choose the ${label}.`, `اختر ${label === 'payer' ? 'الدافع' : 'المستلم'}.`) };
    const id = txt(p.id);
    const nf = () => ({ refusal: R(`the ${label} (${p.kind} ${id}) was not found.`, `${label === 'payer' ? 'الدافع' : 'المستلم'} (${id}) غير موجود.`) });
    switch (p.kind) {
      case 'customer': { const c = arr(db.customers).find((x) => isObj(x) && String(x.id) === id); if (!c || isInternalCustomerName(c.name)) return nf(); return { ref: { kind: 'customer', id: String(c.id), name: txt(c.name) } }; }
      case 'supplier': { const s = arr(db.suppliers).find((x) => isObj(x) && String(x.id) === id); if (!s) return nf(); return { ref: { kind: 'supplier', id: String(s.id), name: txt(s.name) } }; }
      case 'money': { const m = findMoneyAccount(moneyAccountsOf(db), id); if (!m || String(m.id) !== id) return nf(); if (m.active === false) return { refusal: R(`the cash box / bank ${txt(m.name)} is closed.`, `الخزينة / البنك ${txt(m.name)} مغلق.`) }; return { ref: { kind: 'money', id: String(m.id), name: txt(m.name) } }; }
      case 'ledger': {
        const st = arr(db.settings)[0];
        const list = st && Array.isArray(st.ledgerAccounts) ? st.ledgerAccounts : null;
        const hit = list ? list.find((a) => canonName(a) === canonName(id)) : id;
        if (!hit) return nf();
        if (partyOfLedgerLabel(txt(hit), arr(db.customers), arr(db.suppliers))) return { refusal: R(`"${txt(hit)}" names a customer or supplier; choose that customer or supplier instead.`, `"${txt(hit)}" يذكر عميلاً أو مورداً؛ اختر ذلك العميل أو المورد.`) };
        return { ref: { kind: 'ledger', id: txt(hit), name: txt(hit) } };
      }
      case 'user': {
        const u = arr(db.users).find((x) => isObj(x) && txt(x.username) === id);
        if (!u) return nf();
        const l = `${USER_LABEL_PREFIX}${txt(u.username)}`;
        if (partyOfLedgerLabel(l, arr(db.customers), arr(db.suppliers))) return { refusal: R(`the user label "${l}" is also the name of a customer or supplier; rename the user first.`, `اسم المستخدم "${l}" هو أيضاً اسم عميل أو مورد؛ غيّر اسم المستخدم أولاً.`) };
        return { ref: { kind: 'user', id: txt(u.username), name: txt(u.name) || txt(u.username) } };
      }
      default: return { refusal: R(`the ${label} kind "${txt(p.kind)}" is not one of customer, supplier, cash box / bank, ledger account or system user.`, `نوع ${label === 'payer' ? 'الدافع' : 'المستلم'} "${txt(p.kind)}" غير معروف.`) };
    }
  };
  const natureOf = (n, plan) => {
    if (n === undefined || n === null || n === '') return { nature: plan.defaultNature };
    if (!NATURES.includes(n)) return { refusal: R('the nature must be EXPENSE or INCOME.', 'النوع يجب أن يكون مصروفاً أو إيراداً.') };
    return { nature: n };
  };
  // dues of the picked orders, computed here (the client's figures are never used)
  const duesOf = (db, side, lines) => {
    const out = {};
    const byId = new Map(arr(db.orders).filter(isObj).map((o) => [String(o.id), o]));
    arr(lines).forEach((l) => {
      const id = isObj(l) ? txt(l.cnpId) : '';
      if (!id.startsWith('ORDER:')) return;
      const oid = id.slice(6), o = byId.get(oid);
      if (!o) return;
      out[oid] = side.party === 'customer' ? r2(customerOrderDueLE(db, o)) : r2(supplierOrderDueLE(db, side.ref.id, oid));
    });
    return out;
  };
  // full check of an entry body: { payer, receiver, plan, nature, lines, destination? } | { refusal, code }
  const checkEntry = (db, b) => {
    const pa = resolveParty(db, b.payer, 'payer'); if (pa.refusal) return { refusal: pa.refusal };
    const re = resolveParty(db, b.receiver, 'receiver'); if (re.refusal) return { refusal: re.refusal };
    const plan = planEntry(pa.ref, re.ref);
    if (!plan.ok) return { refusal: plan.refusal };
    const amount = Number(b.amount);
    if (!Number.isFinite(amount) || amount <= 0 || r2(amount) !== amount) return { refusal: R('the amount must be above 0 with at most 2 decimals.', 'المبلغ يجب أن يكون أكبر من 0 بخانتين عشريتين على الأكثر.') };
    // ERP-1347-NONCRIT (1e12 cap): the limit of the money entry routes (MONEY_AMOUNT_MAX in server.js)
    if (amount > 1e12) return { refusal: R('the amount is above the limit 1,000,000,000,000.', 'المبلغ أكبر من الحد 1,000,000,000,000.') };
    if (!plan.cnpAllowed) {
      if (arr(b.cnp).length || (b.nature !== undefined && b.nature !== null && b.nature !== '')) return { refusal: R('a money transfer between own accounts and a direct payment (customer paid supplier) carry no CnP and no Expense / Income.', 'التحويل بين حسابات الشركة والدفع المباشر (العميل دفع للمورد) بلا بنود تكلفة وربح وبلا مصروف / إيراد.') };
      return { payer: pa.ref, receiver: re.ref, plan, nature: null, lines: [], amount };
    }
    const nt = natureOf(b.nature, plan); if (nt.refusal) return { refusal: nt.refusal };
    if (b.cnp !== undefined && b.cnp !== null && !Array.isArray(b.cnp)) return { refusal: R('the CnP lines must be a list.', 'بنود التكلفة والربح يجب أن تكون قائمة.') };
    const accounts = accountsOf(db, true); // disabled ones included so the refusal says "disabled"
    // R48 release 2 (WP-D): every analysis kind may be linked on an entry (customers, suppliers, orders, projects, cash boxes / banks,
    // ledger accounts, tax, users, CnP accounts; wallets only on a customer / supplier entry, A2). The kinds the payer and receiver fix
    // (R48-D2) are filled automatically: a line of such a kind is accepted only as that same value (it is already there, 100 %, and
    // is not stored twice); another value of a locked kind is refused. Each kind may carry up to the entry amount (R48-D1).
    const auto = entryAutoOfPair(pa.ref, re.ref);
    const sent = arr(b.cnp);
    const kept = [];
    for (const l of sent) {
      const k = isObj(l) ? kindOfValueId(txt(l.cnpId)) : '';
      const pick = plan.partySide && ['ORDER', 'PROJECT', 'WALLET'].includes(k);
      if (!isObj(l) || pick || !auto.locked.includes(k)) { kept.push(l); continue; }
      if (auto.tags.some((x) => x.id === txt(l.cnpId))) continue;
      const lb = DIMENSION_LABELS[k] || T(k, k);
      const fact = auto.tags.filter((x) => x.kind === k).map((x) => x.name).join(', ') || (k === 'ORDER' || k === 'PROJECT' || k === 'WALLET' ? 'where the money goes' : k);
      return { refusal: R(`the ${lb.en} of this entry comes from its payer / receiver (${fact}) and is filled automatically (100 %). Remove that line or pick a value of another kind.`,
        `${lb.ar} في هذا القيد يأتي من الدافع / المستلم (${fact}) ويُملأ تلقائياً (100 %). احذف هذا البند أو اختر قيمة من نوع آخر.`) };
    }
    const values = R48_ONLY_KINDS.flatMap((k) => dimensionValues(db, k, { includeInactive: true }));
    if (plan.partySide) {
      const side = partySideOf(pa.ref, re.ref);
      const r47 = kept.filter((l) => !isObj(l) || R47_LINE_KINDS.includes(kindOfValueId(txt(l.cnpId))));
      const extraIn = kept.filter((l) => isObj(l) && !R47_LINE_KINDS.includes(kindOfValueId(txt(l.cnpId))));
      if (r47.length + extraIn.length > 20) return { refusal: R(`an entry has at most 20 CnP lines (${r47.length + extraIn.length} sent).`, `القيد له 20 بنداً على الأكثر (أُرسل ${r47.length + extraIn.length}).`) };
      const dest = planPartyDestination(pa.ref, re.ref, amount, r47, accounts, duesOf(db, side, r47));
      if (!dest.ok) return { refusal: dest.refusal };
      // analysis lines of the other kinds: never part of where the money goes (planPartyDestination does not see them)
      const ex = normalizeCnpLines(extraIn, amount, values);
      if (!ex.ok) return { refusal: ex.refusal };
      return { payer: pa.ref, receiver: re.ref, plan, nature: nt.nature, lines: dest.lines, extra: ex.lines, amount, destination: dest, side, auto };
    }
    const nl = normalizeCnpLines(kept, amount, [...accounts, ...values]);
    if (!nl.ok) return { refusal: nl.refusal };
    return { payer: pa.ref, receiver: re.ref, plan, nature: nt.nature, lines: nl.lines, extra: [], amount, auto };
  };
  const stampOf = (c, extra = {}) => ({ payer: c.payer, receiver: c.receiver, nature: c.nature, cnp: [...c.lines, ...arr(c.extra)], cnpVersion: 1, ...extra });

  // --- 1. gate on the five money routes (direct use with a CnP stamp) ---
  // The body's own money fields must be the parties' (the route books them); a party pick that would send money to an order or
  // project goes through the party entry (it fills the orders), so only a wallet-only destination is stamped here.
  const directGate = (route) => (req, res, next) => {
    if (!hasCnpKeys(req.body)) { if (isObj(req.body)) delete req.cnpStamp; return next(); }
    try {
      const g = finGate(req, 'CnP'); if (g) return refuse(res, g, 403);
      const db = getDb(req);
      const b = req.body;
      const amount = r2(parseFloat(b.amount));
      const c = checkEntry(db, { ...b, amount });
      if (c.refusal) return refuse(res, c.refusal);
      const a = c.plan.action;
      const ma = (p) => (p && p.kind === 'money' ? p.id : '');
      const wrong = () => refuse(res, R('the payer and receiver do not match this action; use Finance > Ledger > Add entry.', 'الدافع والمستلم لا يطابقان هذا الإجراء؛ استخدم المالية > دفتر الأستاذ > إضافة قيد.'));
      if (route === 'ledger') {
        if (a !== 'ledgerCost' && a !== 'ledgerAddition') return refuse(res, R('a customer or supplier entry with CnP is booked through the party entry (Finance > Ledger > Add entry), which fills the picked orders.', 'قيد العميل أو المورد مع البنود يُسجَّل عبر إضافة قيد (المالية > دفتر الأستاذ)، التي تملأ الأوامر المختارة.'));
        const typ = txt(b.type).toUpperCase(); // ERP-LEDGER-TYPE-TRIM
        const money = a === 'ledgerCost' ? c.payer : c.receiver, other = a === 'ledgerCost' ? c.receiver : c.payer;
        const otherSide = a === 'ledgerCost' ? b.toAccount : b.fromAccount;
        if (typ !== (a === 'ledgerCost' ? 'COST' : 'ADDITION') || txt(b.moneyAccount) !== money.id || canonName(otherSide) !== canonName(partyStoredLabel(other))) return wrong();
        if (b.orderId || b.poNumber) return wrong();
      } else {
        const want = { advance: 'customerAdvance', refund: 'customerRefund', supplierPayment: 'supplierPayment', supplierRefund: 'supplierRefund' }[route];
        if (a !== want) return wrong();
        const side = c.side;
        const pid = route === 'advance' || route === 'refund' ? String(req.params.id || '') : txt(b.supplierId);
        if (pid !== side.ref.id || txt(b.moneyAccount) !== ma(side.money) || r2(amount) !== c.amount) return wrong();
        if (b.orderId || b.poNumber || txt(b.projectName) || c.destination.bookings.some((x) => x.target !== 'WALLET')) {
          return refuse(res, R('CnP orders or a project wallet on a customer or supplier entry are booked through the party entry (Finance > Ledger > Add entry), which fills them.', 'أوامر أو محفظة مشروع في قيد عميل أو مورد تُسجَّل عبر إضافة قيد (المالية > دفتر الأستاذ) التي تملؤها.'));
        }
      }
      stripCnpKeys(req.body);
      req.cnpStamp = stampOf(c);
      return next();
    } catch (e) {
      return res.status(500).json({ error: `CnP check failed: ${e.message || e}` });
    }
  };
  origPost('/api/v1/ledger', directGate('ledger'));
  origPost('/api/v1/customers/:id/advance-payment', directGate('advance'));
  origPost('/api/v1/customers/:id/refund', directGate('refund'));
  origPost('/api/v1/supplierPayments', directGate('supplierPayment'));
  origPost('/api/v1/supplierRefunds', directGate('supplierRefund'));
  // reverse / correct: the original's CnP is carried by the server (server.js writeLedgerReversal); a correction may send new lines
  origPost('/api/v1/ledger/:id/correct', (req, res, next) => {
    delete req.cnpCorrect;
    if (!hasCnpKeys(req.body)) return next();
    if (req.body.payer !== undefined || req.body.receiver !== undefined) return refuse(res, R('a correction keeps the payer and receiver of the original entry.', 'التصحيح يحتفظ بدافع ومستلم القيد الأصلي.'));
    if (req.body.nature !== undefined && !NATURES.includes(req.body.nature)) return refuse(res, R('the nature must be EXPENSE or INCOME.', 'النوع يجب أن يكون مصروفاً أو إيراداً.'));
    if (req.body.cnp !== undefined && !Array.isArray(req.body.cnp)) return refuse(res, R('the CnP lines must be a list.', 'بنود التكلفة والربح يجب أن تكون قائمة.'));
    req.cnpCorrect = { ...(req.body.nature !== undefined ? { nature: req.body.nature } : {}), ...(req.body.cnp !== undefined ? { cnp: req.body.cnp } : {}) };
    stripCnpKeys(req.body);
    return next();
  });
  origPost('/api/v1/ledger/:id/reverse', (req, res, next) => { if (hasCnpKeys(req.body)) stripCnpKeys(req.body); return next(); });

  // --- 2. D7 ---
  const d7 = (req, res, next) => {
    if (isObj(req.body) && (req.body.cnp !== undefined || req.body.nature !== undefined)) return refuse(res, R('a money transfer between own accounts and a direct payment (customer paid supplier) carry no CnP and no Expense / Income.', 'التحويل بين حسابات الشركة والدفع المباشر (العميل دفع للمورد) بلا بنود تكلفة وربح وبلا مصروف / إيراد.'));
    return next();
  };
  origPost('/api/v1/finance/money-transfers', d7);
  origPost('/api/v1/finance/direct-payments', d7);

  // --- 4. CnP accounts ---
  app.get('/api/v1/finance/cnp-accounts', (req, res) => {
    const g = finGate(req, 'CnP'); if (g) return refuse(res, g, 403);
    const inc = ['1', 'true'].includes(String(req.query.includeInactive || ''));
    const db = getDb(req);
    // R48: kinds=all adds every value of every analysis kind (3.1); without it the answer is exactly the R47 list
    if (String(req.query.kinds || '') === 'all') return res.json({ accounts: accountsOf(db, inc), kinds: DIMENSION_KINDS.map((k) => ({ kind: k, label: DIMENSION_LABELS[k] })), values: allDimensionValues(db, { includeInactive: inc }) });
    return res.json({ accounts: accountsOf(db, inc) });
  });
  app.post('/api/v1/finance/cnp-accounts', (req, res) => {
    const g = finGate(req, 'CnP'); if (g) return refuse(res, g, 403);
    const b = isObj(req.body) ? req.body : {};
    const db = getDb(req);
    const list = arr(db.cnpAccounts);
    const nr = cnpNameRefusal(b.name, b.nameAr, list); if (nr) return refuse(res, nr);
    if (b.note !== undefined && b.note !== null && (typeof b.note !== 'string' || b.note.length > 500)) return refuse(res, R('the note is text of at most 500 characters.', 'الملاحظة نص بحد أقصى 500 حرف.'));
    const now = new Date().toISOString(), user = userOf(req);
    const acc = { id: `cnp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, kind: 'CUSTOM', name: txt(b.name), ...(txt(b.nameAr) ? { nameAr: txt(b.nameAr) } : {}),
      ...(txt(b.note) ? { note: txt(b.note) } : {}), active: true, createdAt: now, createdBy: user, logs: [{ date: now, user, action: `Created "${txt(b.name)}"` }] };
    db.cnpAccounts = [...list, acc];
    if (!saveDb(req, db)) return res.status(503).json({ error: 'Refused: the database cannot be written now (read-only); nothing was recorded.', errorAr: 'مرفوض: لا يمكن الكتابة في قاعدة البيانات الآن؛ لم يُسجَّل شيء.' });
    return res.status(201).json({ account: acc });
  });
  app.put('/api/v1/finance/cnp-accounts/:id', (req, res) => {
    const g = finGate(req, 'CnP'); if (g) return refuse(res, g, 403);
    const id = String(req.params.id || '');
    if (/^(ORDER|PROJECT|PARTY):/.test(id)) return refuse(res, R('order, project and wallet CnP accounts come from the orders, projects and parties; they are not edited here.', 'حسابات الأوامر والمشروعات والمحافظ تأتي من الأوامر والمشروعات والأطراف؛ لا تُعدَّل هنا.'));
    const db = getDb(req);
    const list = arr(db.cnpAccounts);
    const acc = list.find((a) => isObj(a) && a.id === id);
    if (!acc) return refuse(res, T('Refused: CnP account not found.', 'مرفوض: حساب التكلفة والربح غير موجود.'), 404);
    const b = isObj(req.body) ? req.body : {};
    const allowed = ['name', 'nameAr', 'note', 'active'];
    const extra = Object.keys(b).filter((k) => !allowed.includes(k));
    if (extra.length) return refuse(res, R(`only name, Arabic name, note and active can change (sent: ${extra.join(', ')}).`, `يمكن تغيير الاسم والاسم العربي والملاحظة والتفعيل فقط (أُرسل: ${extra.join('، ')}).`));
    const next = { ...acc };
    if (b.name !== undefined) next.name = typeof b.name === 'string' ? txt(b.name) : b.name;
    if (b.nameAr !== undefined) next.nameAr = typeof b.nameAr === 'string' ? txt(b.nameAr) : b.nameAr;
    if (b.note !== undefined) { if (b.note !== null && (typeof b.note !== 'string' || b.note.length > 500)) return refuse(res, R('the note is text of at most 500 characters.', 'الملاحظة نص بحد أقصى 500 حرف.')); next.note = txt(b.note); }
    if (b.active !== undefined) { if (typeof b.active !== 'boolean') return refuse(res, R('active is true or false.', 'التفعيل صح أو خطأ.')); next.active = b.active; }
    const nr = cnpNameRefusal(next.name, next.nameAr, list.filter((a) => a !== acc)); if (nr) return refuse(res, nr);
    const changes = [];
    ['name', 'nameAr', 'note', 'active'].forEach((k) => { if (JSON.stringify(acc[k]) !== JSON.stringify(next[k])) changes.push(`${k}: ${JSON.stringify(acc[k] === undefined ? '' : acc[k])} -> ${JSON.stringify(next[k])}`); });
    if (!changes.length) return res.json({ account: acc });
    const now = new Date().toISOString();
    next.logs = [...arr(acc.logs), { date: now, user: userOf(req), action: `Changed ${changes.join('; ')}` }];
    if (!txt(next.nameAr)) delete next.nameAr;
    if (!txt(next.note)) delete next.note;
    db.cnpAccounts = list.map((a) => (a === acc ? next : a));
    if (!saveDb(req, db)) return res.status(503).json({ error: 'Refused: the database cannot be written now (read-only); nothing was recorded.', errorAr: 'مرفوض: لا يمكن الكتابة في قاعدة البيانات الآن؛ لم يُسجَّل شيء.' });
    return res.json({ account: next });
  });

  // payer / receiver lists (1.4): no wallets, projects or POs; users: id, username and name only
  app.get('/api/v1/finance/parties', (req, res) => {
    const g = finGate(req, 'CnP'); if (g) return refuse(res, g, 403);
    const db = getDb(req);
    const customers = arr(db.customers).filter((c) => isObj(c) && c.id && c.name && !isInternalCustomerName(c.name)).map((c) => ({ id: String(c.id), name: txt(c.name) }));
    const suppliers = arr(db.suppliers).filter((s) => isObj(s) && s.id).map((s) => ({ id: String(s.id), name: txt(s.name) }));
    const users = arr(db.users).filter((u) => isObj(u) && txt(u.username)).map((u) => ({ id: String(u.id || u.username), username: txt(u.username), name: txt(u.name) || txt(u.username) }));
    const mas = arr(moneyAccountsOf(db)).filter((m) => isObj(m) && m.id && m.active !== false);
    const moneyAccounts = mas.map((m) => ({ id: String(m.id), name: txt(m.name), nameAr: txt(m.nameAr) || txt(m.name), kind: txt(m.kind) }));
    const maNames = new Set();
    arr(moneyAccountsOf(db)).forEach((m) => { if (isObj(m)) { maNames.add(canonName(m.name)); if (m.nameAr) maNames.add(canonName(m.nameAr)); arr(m.earlierNames).forEach((x) => maNames.add(canonName(x))); } });
    const st = arr(db.settings)[0];
    const ledgerAccounts = (st && Array.isArray(st.ledgerAccounts) ? st.ledgerAccounts : []).map(txt).filter((n) => n && !maNames.has(canonName(n)) && !partyOfLedgerLabel(n, arr(db.customers), arr(db.suppliers)));
    return res.json({ customers, suppliers, users, moneyAccounts, ledgerAccounts });
  });

  // preview (A1 + A2): what the entry would book, computed by the server
  app.post('/api/v1/finance/cnp/preview', (req, res) => {
    const g = finGate(req, 'CnP'); if (g) return refuse(res, g, 403);
    const b = isObj(req.body) ? req.body : {};
    const db = getDb(req);
    const c = checkEntry(db, b);
    if (c.refusal) return refuse(res, c.refusal);
    return res.json({ cnpAllowed: c.plan.cnpAllowed, partySide: c.plan.partySide, defaultNature: c.plan.defaultNature || null, nature: c.nature, effect: c.destination ? c.destination.effect : c.plan.effect,
      lines: c.lines, ...(c.destination ? { destination: c.destination } : {}),
      // R48 release 2: the automatic tags the entry will carry (locked kinds) and the analysis lines of the other kinds
      autoTags: (c.auto ? c.auto.tags : []), lockedKinds: (c.auto ? c.auto.locked : []), extraLines: arr(c.extra) });
  });

  // --- 3. party entry (A1 + A2) ---
  const mkRes = () => {
    const r = { statusCode: 200, body: undefined, done: false, headers: {}, locals: {}, headersSent: false };
    r.status = (s) => { r.statusCode = s; return r; };
    r.json = (x) => { r.body = x; r.done = true; return r; };
    r.send = (x) => { r.body = x; r.done = true; return r; };
    r.end = () => { r.done = true; return r; };
    r.set = r.header = r.setHeader = (k, v) => { if (typeof k === 'string') r.headers[k.toLowerCase()] = v; return r; };
    r.get = r.getHeader = (k) => r.headers[String(k).toLowerCase()];
    r.type = () => r;
    return r;
  };
  // runs the captured handlers of one path, synchronously; { status, body }
  const runBooking = (req, path, params, body, stamp) => {
    const hs = captured.get(path) || [];
    const sub = Object.create(req);
    Object.defineProperty(sub, 'params', { value: params, writable: true, enumerable: true, configurable: true });
    Object.defineProperty(sub, 'body', { value: body, writable: true, enumerable: true, configurable: true });
    Object.defineProperty(sub, 'cnpStamp', { value: stamp, writable: true, enumerable: true, configurable: true });
    const res = mkRes();
    let i = 0, asyncSeen = false, err = null;
    const next = (e) => {
      if (e && e !== 'route') { err = e; return; }
      const h = hs[i++];
      if (!h) return;
      const out = h(sub, res, next);
      if (out && typeof out.then === 'function' && !res.done) asyncSeen = true;
    };
    next();
    if (err) return { status: 500, body: { error: `Failed: ${err.message || err}` } };
    if (!res.done) return { status: 500, body: { error: asyncSeen ? 'Failed: the booking did not finish at once; nothing was recorded.' : 'Failed: no route answered the booking; nothing was recorded.' } };
    return { status: res.statusCode, body: res.body };
  };
  app.post('/api/v1/finance/cnp/party-entry', (req, res) => {
    const g = finGate(req, 'CnP'); if (g) return refuse(res, g, 403);
    const b = isObj(req.body) ? req.body : {};
    const description = typeof b.description === 'string' ? txt(b.description) : '';
    if (!description) return refuse(res, R('a description / reason is required.', 'الوصف / السبب مطلوب.'));
    if (b.date !== undefined && b.date !== null && b.date !== '' && (typeof b.date !== 'string' || !Number.isFinite(Date.parse(b.date)))) return refuse(res, R('the date is not a date.', 'التاريخ غير صالح.'));
    const db0 = getDb(req);
    const c = checkEntry(db0, b);
    if (c.refusal) return refuse(res, c.refusal);
    if (!c.plan.partySide) return refuse(res, R('this entry has no customer or supplier against a cash box or bank; book it with Finance > Ledger > Add entry (its normal action).', 'هذا القيد ليس عميلاً أو مورداً مقابل خزينة أو بنك؛ سجله بالإجراء العادي.'));
    const side = c.side, dest = c.destination;
    const cust = side.party === 'customer' ? arr(db0.customers).find((x) => isObj(x) && String(x.id) === side.ref.id) : null;
    const ma = findMoneyAccount(moneyAccountsOf(db0), side.money.id);
    const ordersById = new Map(arr(db0.orders).filter(isObj).map((o) => [String(o.id), o]));
    const cnpEntryId = `cnpe_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const date = txt(b.date) || undefined;
    const results = [];
    let lastMs = 0;
    // R48 release 2: analysis lines of the other kinds go on every booked part with the same percent (they never decide where the
    // money goes)
    const spread = spreadLinesOverParts(arr(c.extra), dest.bookings.map((x) => x.amount), c.amount);
    const outcome = tx(req, () => {
      for (const [bi, bk] of dest.bookings.entries()) {
        const stamp = stampOf(c, { cnp: [...bk.lines, ...(spread[bi] || [])], cnpEntryId });
        let path, params = {}, body;
        if (side.party === 'customer' && side.dir === 'in' && bk.target === 'ORDER') {
          const o = ordersById.get(String(bk.orderId));
          path = '/api/v1/ledger';
          body = { type: 'ADDITION', amount: bk.amount, description, fromAccount: `Customer ${cust.name} / PO ${poOf(o)}`, toAccount: txt(ma.name), moneyAccount: String(ma.id), orderId: String(o.id), poNumber: poOf(o), ...(date ? { date } : {}) };
        } else if (side.party === 'customer' && side.dir === 'in') {
          path = '/api/v1/customers/:id/advance-payment'; params = { id: side.ref.id };
          body = { amount: bk.amount, memo: description, moneyAccount: String(ma.id), ...(bk.target === 'PROJECT' ? { projectName: bk.projectName } : {}), ...(date ? { date } : {}) };
        } else if (side.party === 'customer') {
          path = '/api/v1/customers/:id/refund'; params = { id: side.ref.id };
          body = { amount: bk.amount, memo: description, moneyAccount: String(ma.id) };
        } else if (side.dir === 'out') {
          path = '/api/v1/supplierPayments';
          body = { supplierId: side.ref.id, amount: bk.amount, memo: description, moneyAccount: String(ma.id), ...(bk.target === 'ORDER' ? { orderId: String(bk.orderId) } : {}), ...(date ? { date } : {}) };
        } else {
          path = '/api/v1/supplierRefunds';
          body = { supplierId: side.ref.id, amount: bk.amount, memo: description, moneyAccount: String(ma.id), ...(date ? { date } : {}) };
        }
        // the app's routes name rows by the clock (e.g. adv_cust_<customer>_<ms>, ledger_<ms>): each part starts in a new millisecond
        // so two parts never get the same row id
        if (lastMs) { while (Date.now() <= lastMs) { /* wait < 1 ms */ } }
        const ledgerBefore = arr(getDb(req).ledger);
        const before = new Set(ledgerBefore.map((e) => isObj(e) && e.id));
        const beforeLen = ledgerBefore.length;
        const r = runBooking(req, path, params, body, stamp);
        lastMs = Date.now();
        if (!(r.status >= 200 && r.status < 300)) return { ok: false, status: r.status, body: r.body, booking: bk };
        const after = arr(getDb(req).ledger).filter((e) => isObj(e) && !before.has(e.id) && e.cnpEntryId === cnpEntryId).map((e) => e.id);
        const fresh = arr(getDb(req).ledger).slice(beforeLen);
        if (fresh.some((e) => isObj(e) && before.has(e.id))) return { ok: false, status: 500, body: { error: 'Failed: two ledger rows got the same id; nothing was recorded.' }, booking: bk };
        if (!after.length) return { ok: false, status: 500, body: { error: 'Failed: a part of the entry was booked without its ledger row; nothing was recorded.' }, booking: bk };
        results.push({ target: bk.target, amount: bk.amount, ...(bk.orderId ? { orderId: bk.orderId, poNumber: bk.poNumber } : {}), ...(bk.projectName ? { projectName: bk.projectName } : {}), ...(bk.refundOrderId ? { refundOrderId: bk.refundOrderId, refundPoNumber: bk.refundPoNumber } : {}), ledgerIds: after });
      }
      return { ok: true };
    });
    if (!outcome.ok) {
      const bd = isObj(outcome.body) ? outcome.body : {};
      const part = outcome.booking ? (outcome.booking.target === 'ORDER' ? ` (part: PO ${outcome.booking.poNumber})` : outcome.booking.target === 'PROJECT' ? ` (part: project ${outcome.booking.projectName})` : ' (part: wallet)') : '';
      return res.status(outcome.status || 400).json({ error: `${txt(bd.error) || 'Refused.'}${part} Nothing was recorded.`, ...(bd.errorAr ? { errorAr: `${bd.errorAr} لم يُسجَّل شيء.` } : {}) });
    }
    return res.status(201).json({ cnpEntryId, ledgerIds: results.flatMap((r) => r.ledgerIds), bookings: results, warning: dest.warning || null, destination: dest });
  });

  // --- CnP edit of one ledger row (3.3) ---
  const partyRow = (row) => {
    if (isObj(row.payer) && ['customer', 'supplier'].includes(row.payer.kind)) return true;
    if (isObj(row.receiver) && ['customer', 'supplier'].includes(row.receiver.kind)) return true;
    const cat = String(row.category || '').toLowerCase(), typ = String(row.type || '').toUpperCase(), id = String(row.id || '');
    return cat === 'customer advance' || cat === 'customer refunds' || cat === 'supplier payment' || cat === 'supplier refund' || id.startsWith('adv_cust_') || id.startsWith('sp_ledg_') || typ === 'REFUND' || (typ === 'ADDITION' && Boolean(row.orderId));
  };
  app.put('/api/v1/finance/cnp/entries/:ledgerId', (req, res) => {
    const g = finGate(req, 'CnP'); if (g) return refuse(res, g, 403);
    const b = isObj(req.body) ? req.body : {};
    const reason = typeof b.reason === 'string' ? txt(b.reason) : '';
    if (!reason) return refuse(res, R('a reason is required to change the CnP of an entry.', 'السبب مطلوب لتغيير بنود القيد.'));
    if (!NATURES.includes(b.nature)) return refuse(res, R('the nature must be EXPENSE or INCOME.', 'النوع يجب أن يكون مصروفاً أو إيراداً.'));
    if (b.cnp !== undefined && b.cnp !== null && !Array.isArray(b.cnp)) return refuse(res, R('the CnP lines must be a list.', 'بنود التكلفة والربح يجب أن تكون قائمة.'));
    const extra = Object.keys(b).filter((k) => !['nature', 'cnp', 'reason'].includes(k));
    if (extra.length) return refuse(res, R(`only the nature and the CnP lines change here (sent: ${extra.join(', ')}).`, `يتغير هنا النوع والبنود فقط (أُرسل: ${extra.join('، ')}).`));
    const db = getDb(req);
    const row = arr(db.ledger).find((e) => isObj(e) && String(e.id) === String(req.params.ledgerId));
    if (!row) return refuse(res, T('Refused: ledger row not found.', 'مرفوض: قيد الأستاذ غير موجود.'), 404);
    const typ = String(row.type || '').toUpperCase();
    if (typ === 'OPENING' || row.accountStatusOnly || row.directPayment || row.walletTransfer || row.voidOfPayment || row.voidRecorded || typ === 'TRANSFER' || row.isOpening) {
      return refuse(res, R('this row moves no company money (opening, wallet move, direct payment, transfer or payment void); it carries no CnP.', 'هذا القيد لا يحرك مال الشركة (افتتاحي أو نقل محفظة أو دفع مباشر أو تحويل أو إلغاء دفعة)؛ لا بنود له.'));
    }
    // the row must be a counted money event (direction in or out) of the operations log
    const ops = computeOperationsLog(db, { asoLeftOut: asoLeftOutOf(db) });
    const id = String(row.id);
    const ev = ops.find((e) => e && (String(e.ledgerId || '') === id || e.id === `led_${id}` || (id.startsWith('sp_ledg_') && e.id === `sp_${id.slice(8)}`)) && (e.direction === 'in' || e.direction === 'out'));
    if (!ev) return refuse(res, R('this row is not a money event of the company (it is not counted in or out in the operations log); it carries no CnP.', 'هذا القيد ليس حركة مال للشركة (لا يُحسب داخلاً أو خارجاً في سجل العمليات)؛ لا بنود له.'));
    const amount = r2(Math.abs(Number(row.amount) || 0));
    const ordersById = new Map(arr(db.orders).filter(isObj).map((o) => [o.id, o]));
    // R48 release 2 (replaces R47 fix1): a row booked by a customer / supplier party entry (cnpEntryId) may be re-tagged in the
    // kinds its document does not fix; its order / project / wallet lines (where the money went), customer or supplier and cash box
    // stay as they are (locked kinds below; the fixed lines are kept). Nothing here moves money.
    const old = cnpOfEntry(row, ordersById, ev);
    // R48-D2: the kinds the entry's document fixes (customer who paid, order, project, wallet, cash box / bank, ledger account, tax,
    // user) are locked: a line of a locked kind is accepted only as that same automatic value (passed through, unchanged); any other
    // value of a locked kind is refused. Manual lines of the other kinds are checked per kind (R48-D1: each kind up to the amount).
    const lk = lockedKindsOf(db, row, ev);
    const sent = arr(b.cnp);
    const manual = [];
    for (const l of sent) {
      if (!isObj(l)) { manual.push(l); continue; }
      const k = kindOfValueId(txt(l.cnpId));
      if (!lk.locked.has(k)) { manual.push(l); continue; }
      if (lk.tags.some((x) => x.id === txt(l.cnpId) && x.source !== 'manual')) continue; // the entry's own automatic value: unchanged
      const fact = lk.tags.filter((x) => x.kind === k && x.source !== 'manual').map((x) => x.name || x.id).join(', ');
      const lb = DIMENSION_LABELS[k] || T(k, k);
      return refuse(res, R(`the ${lb.en} of this entry comes from its document (${fact}) and is fixed in CnP. Correct it with the money action (void the payment, reverse or correct the entry), not here; you can still add lines of other kinds.`,
        `${lb.ar} في هذا القيد يأتي من مستنده (${fact}) وهو ثابت في التكلفة والربح. صححه بإجراء المال (إلغاء الدفعة أو عكس القيد أو تصحيحه) وليس هنا؛ يمكنك إضافة بنود من أنواع أخرى.`));
    }
    // R47 lines that said where the money of a customer / supplier row went (order / project / wallet) stay stored with the row
    const fixedKinds = ['ORDER', 'PROJECT', 'WALLET'];
    const fixed = partyRow(row) ? old.lines.filter((l) => fixedKinds.includes(kindOfValueId(l.cnpId)) && lk.locked.has(kindOfValueId(l.cnpId))) : [];
    // ERP-CNP-PARTY-EDIT (judge J30): on a customer / supplier party row, where the money went (order / project / wallet) and its
    // nature come from the party entry. A manual order / project / wallet line (e.g. ORDER on the wallet part: CnP positions then showed
    // the order while the money sat in the general wallet) and a nature switch (INCOME <-> EXPENSE) are refused; other kinds stay editable.
    if (partyRow(row)) {
      const odd = manual.find((l) => isObj(l) && fixedKinds.includes(kindOfValueId(txt(l.cnpId))) && !fixed.some((f) => f.cnpId === txt(l.cnpId)));
      if (odd) {
        const kOdd = kindOfValueId(txt(odd.cnpId)); const lbO = DIMENSION_LABELS[kOdd] || T(kOdd, kOdd);
        return refuse(res, R(`the ${lbO.en} of a customer / supplier entry is where its money went and is fixed by the party entry; it cannot be added here. Correct it with the money action (reverse or correct the entry); you can still add lines of other kinds.`,
          `${lbO.ar} في قيد عميل / مورد هو المكان الذي ذهب إليه المال ويحدده قيد الطرف؛ لا يمكن إضافته هنا. صححه بإجراء المال (عكس القيد أو تصحيحه)؛ يمكنك إضافة بنود من أنواع أخرى.`));
      }
      if (old.nature && b.nature !== old.nature) {
        return refuse(res, R(`the nature of a customer / supplier entry follows its money direction (${old.nature}) and cannot be changed here.`,
          `نوع قيد العميل / المورد يتبع اتجاه المال (${old.nature === 'INCOME' ? 'إيراد' : 'مصروف'}) ولا يمكن تغييره هنا.`));
      }
    }
    const valueAccounts = cnpValueAccountList(db, { supplierIdsOf: (o) => supplierIdsOf(db, o) }); // the same resolver as Correct (server.js)
    const nl = normalizeCnpLines(manual, amount, valueAccounts); // fix1: a disabled account is refused by its name
    if (!nl.ok) return refuse(res, nl.refusal);
    const lines = [...fixed, ...nl.lines.filter((l) => !fixed.some((f) => f.cnpId === l.cnpId))];
    const fmtL = (ls) => (ls.length ? ls.map((l) => `${l.cnpId} ${Number(l.amount).toFixed(2)}`).join(', ') : 'none');
    const now = new Date().toISOString();
    const oldTxt = `${old.nature || '-'} [${fmtL(old.lines)}]${old.derived ? ' (derived)' : ''}`, newTxt = `${b.nature} [${fmtL(lines)}]`;
    // R48 round 2: the first edit of an older row that names an order (no stamp, no R47 lines) keeps the facts it had: its derived
    // tags (order, the order's customer / project, cash box / bank, counter account) are written as its automatic stamp, because the
    // read-time derivation of the order stops once the row carries R47 lines (cnpVersion 1, R47 M0)
    if (!isObj(row.cnpAuto) && row.cnpVersion !== 1 && row.orderId && !partyRow(row) && lk.tags.some((x) => x.kind === 'ORDER' && x.source === 'derived')) {
      const f = amount > 0 && Math.abs(Number(ev.amount) || 0) > 0 ? amount / Math.abs(Number(ev.amount)) : 1;
      row.cnpAuto = { v: 2, tags: lk.tags.filter((x) => x.source === 'derived' && !x.byAllocation).map((x) => ({ kind: x.kind, id: x.id, name: x.name, amount: r2(x.amount * f), ...(x.ofOrder ? { ofOrder: true } : {}) })) };
    }
    row.nature = b.nature; row.cnp = lines; row.cnpVersion = 1;
    row.logs = [...arr(row.logs), { timestamp: now, user: userOf(req), message: `CnP changed from ${oldTxt} to ${newTxt} (${reason})` }];
    if (!saveDb(req, db)) return res.status(503).json({ error: 'Refused: the database cannot be written now (read-only); nothing was recorded.', errorAr: 'مرفوض: لا يمكن الكتابة في قاعدة البيانات الآن؛ لم يُسجَّل شيء.' });
    return res.json({ entry: row });
  });

  // R48 release 2 (WP-D): the analysis tags of the rows the Ledger list shows (chips: from the document / manual / derived), keyed by
  // ledger row id, supp_<supplier payment id> and cust_<order id>_<index> (an older order payment without a ledger row). editId = the
  // ledger row Edit CnP may change (a company money event with its own ledger row; never a payment void or an opening).
  // Round 2: the void row of a voided payment (its DEDUCTION, flag voidOfPayment) shows the mirrored tags of the void event
  // (void_<order>_<i>: the voided payment's tags, the amount of the void); the refund rows of a void out of a customer general wallet
  // (voidg_, linked by ledgerId) the same. Neither has Edit CnP (editId null; the PUT refuses them). The DEDUCTION row has no link
  // to its voided payment, so it is matched by order, amount and time (within 60 s of the void; the closest unused row wins).
  // Optional from / to (YYYY-MM-DD, tz minutes as the CnP views): only the events of those days (the Ledger screen's date range);
  // without them the answer is as before. compact=1: { items, index } (each item once; index: key -> item position), the same
  // content as { rows } without writing an item under its 2-3 keys.
  app.get('/api/v1/finance/cnp/ledger-tags', (req, res) => {
    const g = finGate(req, 'CnP'); if (g) return refuse(res, g, 403);
    const rg = rangeOf(req);
    if ((req.query.from && !rg.from) || (req.query.to && !rg.to)) return refuse(res, T('Refused: dates are YYYY-MM-DD.', 'مرفوض: التواريخ بصيغة YYYY-MM-DD.'));
    const db = getDb(req);
    const isAr = String(req.query.lang || '') === 'ar';
    const all = computeOperationsLog(db, { asoLeftOut: asoLeftOutOf(db) });
    const ops = rg.from || rg.to ? filterOperations(all, { from: rg.from, to: rg.to, tzMin: rg.tzMin }) : all;
    const ctx = dimContext(db);
    const ordersById = new Map(arr(db.orders).filter(isObj).map((o) => [o.id, o]));
    const NOT = ['OPENING', 'INVOICE', 'WALLET_TRANSFER', 'WALLET_MOVE', 'DIRECT_PAYMENT'];
    const voidRows = arr(db.ledger).filter((l) => isObj(l) && l.voidOfPayment && String(l.type || '').toUpperCase() === 'DEDUCTION' && l.orderId);
    const usedVoid = new Set();
    const boxIdOf = (v) => { const m = findMoneyAccount(ctx.moneyList, txt(v)); return m && String(m.id).toUpperCase() !== 'UNASSIGNED' ? String(m.id) : ''; };
    const voidRowOf = (ev) => {
      const at = Date.parse(String(ev.date || '')); let best = null, bd = Infinity;
      voidRows.forEach((l) => {
        if (usedVoid.has(l.id) || String(l.orderId) !== String(ev.orderId || '') || Math.abs(Math.abs(Number(l.amount) || 0) - Math.abs(Number(ev.amount) || 0)) > 0.005) return;
        // round 3 (validator nice-to-have): when both name a cash box / bank, it must be the same one; round 4: compared by RESOLVED
        // box id (a record naming its box by label, "Bank A", matches a row naming it by id, ma_bank); a text that names no known box
        // does not narrow the match
        const ma1 = boxIdOf(l.moneyAccount), ma2 = boxIdOf(ev.moneyAccount);
        if (ma1 && ma2 && ma1 !== ma2) return;
        const dt = Math.abs(Date.parse(String(l.date || '')) - at);
        if (Number.isFinite(dt) && dt <= 60000 && dt < bd) { best = l; bd = dt; }
      });
      if (best) usedVoid.add(best.id);
      return best;
    };
    const items = [], index = {};
    const put = (key, i) => { index[key] = i; };
    ops.forEach((ev) => {
      if (!ev || (ev.direction !== 'in' && ev.direction !== 'out')) return;
      const t = String(ev.type || '').toUpperCase();
      if (NOT.includes(t)) return;
      const amount = r2(Math.abs(Number(ev.amount) || 0));
      if (!(amount > 0)) return;
      const row = cnpRowOfEvent(ev, ctx);
      const r = tagsOfEvent(ev, row, ctx);
      const eid = String(ev.id || '');
      const own = row && t !== 'PAYMENT_VOID' && (String(ev.ledgerId || '') === String(row.id) || eid === `led_${row.id}` || (eid.startsWith('sp_') && String(row.id) === `sp_ledg_${eid.slice(3)}`));
      const typ = row ? String(row.type || '').toUpperCase() : '';
      const editable = own && !(typ === 'OPENING' || typ === 'TRANSFER' || row.accountStatusOnly || row.directPayment || row.walletTransfer || row.voidOfPayment || row.voidRecorded || row.isOpening);
      const party = row ? isPartyRow(row) : false;
      const lines = row && row.cnpVersion === 1 ? cnpOfEntry(row, ordersById, ev).lines.filter((l) => !(party && ['ORDER', 'PROJECT', 'WALLET'].includes(kindOfValueId(l.cnpId)))) : [];
      const item = { eventId: eid, amount, direction: ev.direction, nature: r.nature, derived: !(row && row.cnpVersion === 1),
        tags: r.tags.map((x) => ({ kind: x.kind, id: x.id, name: valueNameOf(ctx, x.id, x.name, isAr), amount: x.amount, source: x.source, ...(x.byAllocation ? { byAllocation: true } : {}) })),
        lines, locked: DIMENSION_KINDS.filter((k) => r.tags.some((x) => x.kind === k && x.source !== 'manual')), editId: editable ? String(row.id) : null };
      const i = items.push(item) - 1;
      if (row && t !== 'PAYMENT_VOID' && (own || index[String(row.id)] === undefined)) put(String(row.id), i);
      if (eid.startsWith('sp_')) put(`supp_${eid.slice(3)}`, i);
      const pm = eid.match(/^pay_(.+)_(\d+)$/);
      if (pm) put(`cust_${pm[1]}_${pm[2]}`, i);
      if (t === 'PAYMENT_VOID') {
        const vr = eid.startsWith('voidg_') ? (ev.ledgerId ? arr(db.ledger).find((l) => isObj(l) && String(l.id) === String(ev.ledgerId)) : null) : (eid.startsWith('void_') ? voidRowOf(ev) : null);
        if (vr && index[String(vr.id)] === undefined) put(String(vr.id), i);
      }
    });
    if (['1', 'true'].includes(String(req.query.compact || ''))) {
      const used = [...new Set(Object.values(index))].sort((x, y) => x - y), pos = new Map(used.map((v, k) => [v, k]));
      return res.json({ items: used.map((v) => items[v]), index: Object.fromEntries(Object.entries(index).map(([k, v]) => [k, pos.get(v)])) });
    }
    const rows = {};
    Object.entries(index).forEach(([k, v]) => { rows[k] = items[v]; });
    return res.json({ rows });
  });

  // --- analytics ---
  const rangeOf = (req) => {
    // round 3 (validator nice-to-have): a real calendar day only (2026-13-45 or 2026-02-30 is refused, not read as no limit)
    const day = (s) => { const v = String(s || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return ''; const d = new Date(`${v}T00:00:00Z`); return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v ? v : ''; };
    const tzRaw = req.query.tz;
    const tzMin = tzRaw !== undefined && tzRaw !== '' && Number.isFinite(Number(tzRaw)) && Math.abs(Number(tzRaw)) <= 900 ? Number(tzRaw) : 0;
    return { from: day(req.query.from), to: day(req.query.to), tzMin };
  };
  app.get('/api/v1/finance/cnp/positions', (req, res) => {
    const g = finGate(req, 'CnP'); if (g) return refuse(res, g, 403);
    const db = getDb(req);
    const rg = rangeOf(req);
    if ((req.query.from && !rg.from) || (req.query.to && !rg.to)) return refuse(res, T('Refused: dates are YYYY-MM-DD.', 'مرفوض: التواريخ بصيغة YYYY-MM-DD.'));
    const incl = ['1', 'true'].includes(String(req.query.includeInactive || ''));
    // R48 (3.5): kind = one analysis kind (rows per value, its Unallocated, Total, reconcile line), slice = only entries tagged with a
    // value of another kind, includeZero = every value of the kind (paged by 200, q = search). Without kind: the R47 answer, unchanged.
    if (req.query.kind !== undefined) {
      const kind = txt(req.query.kind).toUpperCase();
      if (!isDimensionKind(kind)) return refuse(res, T(`Refused: the analysis kind "${txt(req.query.kind)}" is not one of ${DIMENSION_KINDS.join(', ')}. Pick one of the kinds in the list.`, `مرفوض: نوع التحليل "${txt(req.query.kind)}" ليس من الأنواع المعروفة. اختر نوعاً من القائمة.`));
      const slice = txt(req.query.slice);
      if (slice && kindOfValueId(slice) === kind) return refuse(res, T('Refused: the slice must be a value of another kind than the one the table groups by. Pick a value of another kind, or no slice.', 'مرفوض: التصفية يجب أن تكون قيمة من نوع آخر غير نوع الجدول. اختر قيمة من نوع آخر أو بدون تصفية.'));
      return res.json(computeCnpDimension(db, { ...rg, kind, slice, includeZero: ['1', 'true'].includes(String(req.query.includeZero || '')), q: txt(req.query.q), page: req.query.page, includeInactive: incl, isAr: String(req.query.lang || '') === 'ar', asoLeftOut: asoLeftOutOf(db) }));
    }
    // R48 (A8): the R47 answer plus one additive field, the reconcile line against the operations log's counted money of the range
    const aso = asoLeftOutOf(db);
    const lp = computeCnpPositions(db, { ...rg, asoLeftOut: aso, includeInactive: incl });
    const rc = computeCnpDimension(db, { ...rg, kind: 'CUSTOM', asoLeftOut: aso, includeInactive: true }).reconcile;
    return res.json({ ...lp, reconcile: { ...rc, equal: Math.abs(Number(rc.net) - Number(lp.totals.net)) < 0.005 } });
  });
  app.get('/api/v1/finance/cnp/entries', (req, res) => {
    const g = finGate(req, 'CnP'); if (g) return refuse(res, g, 403);
    const db = getDb(req);
    const rg = rangeOf(req);
    // round 4 (validator round 3 nice-to-have): the same real-day check as positions and ledger-tags (2026-13-45 is refused, not "no limit")
    if ((req.query.from && !rg.from) || (req.query.to && !rg.to)) return refuse(res, T('Refused: dates are YYYY-MM-DD.', 'مرفوض: التواريخ بصيغة YYYY-MM-DD.'));
    const cnpId = txt(req.query.cnpId);
    if (!cnpId) return refuse(res, T('Refused: cnpId is required.', 'مرفوض: حساب التكلفة والربح مطلوب.'));
    if (req.query.kind !== undefined) { // R48 drill-down of one value of a kind (money account, counter account, all tags)
      const kind = txt(req.query.kind).toUpperCase();
      if (!isDimensionKind(kind)) return refuse(res, T(`Refused: the analysis kind "${txt(req.query.kind)}" is not one of ${DIMENSION_KINDS.join(', ')}. Pick one of the kinds in the list.`, `مرفوض: نوع التحليل "${txt(req.query.kind)}" ليس من الأنواع المعروفة. اختر نوعاً من القائمة.`));
      return res.json(cnpDimensionEntries(db, { ...rg, kind, cnpId, slice: txt(req.query.slice), asoLeftOut: asoLeftOutOf(db) }));
    }
    return res.json({ rows: cnpEntriesOf(db, { ...rg, cnpId, asoLeftOut: asoLeftOutOf(db) }) });
  });
};
