// R47 WP2 (user request 2026-12-10, design erp-cnp-design.md 3.1 + amendments A1 / A2): the Ledger "Add entry" popup.
// An entry = amount + PAYER + RECEIVER (customers, Settings accounts = cash boxes / banks + other ledger accounts, suppliers, system
// users; NO wallets, NO projects, NO POs in these lists) + 0..20 CnP lines that inherit Expense / Income from the selector on top.
// Ordinary pairs are booked through the app's existing action (shared/cnp.js planEntry -> R46 planMove) with the CnP stamp
// { payer, receiver, nature, cnp } riding along (analytics only, D3). A "party entry" (A1 / A2: a customer or supplier against a
// cash box / bank, plan.partySide) is booked by POST /api/v1/finance/cnp/party-entry: CUSTOM lines are carved first, the picked
// orders of that party are filled OLDEST first, the rest goes to the picked project wallet or else the party's general wallet. The
// popup shows the SERVER's preview (POST /api/v1/finance/cnp/preview: per-order fill, closed / partial / already paid, warning when
// the money does not cover every picked order) before saving; the server recomputes it on save. Money transfers between own
// accounts and direct payments carry no CnP (D7). Replaces AccountMoveModal mode="entry" on the Ledger (mounted by WP3);
// AccountMoveModal transfer / wallet modes are unchanged.
// R48 release 2 (WP-D): the CnP lines may name every analysis kind (CnP accounts, customers, suppliers, orders, projects, cash boxes
// and banks, ledger accounts, tax, system users; wallets only on a customer / supplier entry). The kinds the payer and receiver fix are
// shown as locked chips "from the document" and are not offered (R48-D2); each kind has its own 100 % limit and Unallocated rest
// (R48-D1). On a customer / supplier entry the lines of the other kinds never decide where the money goes (the server spreads them
// over the booked parts). Analysis only (D3).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { dataService } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import { canonName } from '../shared/accountMoves';
import { planEntry, partyToMoveAccount, partyLabel, buildPartyGroups, normalizeCnpLines, entryAutoOfPair } from '../shared/cnp';
import type { EntryPlan, PartyGroup } from '../shared/cnp';
import type { CnpAccount, CnpBooking, CnpLineInput, CnpNature, CnpPreview, CnpStamp, FinanceParties, PartyRef } from '../types';
import { CnpLinesEditor, CnpNatureSelector, SearchPicker, PickGroup, CnpDraftLine, cnpDraftToInput, checkCnpDraft, isPickKind, round2, fmtLE, CnpRefusal } from './CnpLinesEditor';

const localToday = () => { const d = new Date(); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
// shared/cnp.js bodies come with WP1; until then (or on any throw) the popup degrades to a message instead of crashing.
const safe = <T,>(fn: () => T, fallback: T): T => { try { return fn(); } catch { return fallback; } };
const pkey = (p: PartyRef) => `${p.kind}:${p.id}`;
const refusalOf = (e: any, isAr: boolean) => (isAr && e && e.errorAr) ? e.errorAr : (e && e.message) || 'Refused';
const twoDec = (v: number) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6;
// UI 1335a: does this ORDER / PROJECT account belong to that customer (its own orders and projects) or supplier (orders it has a PO component on;
// for a refund the supplier pays us also an order whose PO money of that supplier was released: refundSupplierIds)?
const ownsOrderOrProject = (a: CnpAccount, p: PartyRef, refund = false): boolean => {
  if (p.kind === 'customer') {
    if (a.kind !== 'ORDER' && a.kind !== 'PROJECT') return false;
    return a.customerId ? String(a.customerId) === String(p.id) : canonName(a.customerName || '') === canonName(p.name);
  }
  if (p.kind === 'supplier') return a.kind === 'ORDER' && ((refund && a.refundSupplierIds ? a.refundSupplierIds : a.supplierIds) || []).map(String).includes(String(p.id));
  return false;
};
// which side of a party entry: the customer / supplier, and whether money comes in (it pays us) or goes out (we pay it)
type Side = { party: 'customer' | 'supplier'; dir: 'in' | 'out'; ref: PartyRef };
const sideOf = (payer: PartyRef | null, receiver: PartyRef | null): Side | null => {
  if (!payer || !receiver) return null;
  if ((payer.kind === 'customer' || payer.kind === 'supplier') && receiver.kind === 'money') return { party: payer.kind, dir: 'in', ref: payer };
  if (payer.kind === 'money' && (receiver.kind === 'customer' || receiver.kind === 'supplier')) return { party: receiver.kind, dir: 'out', ref: receiver };
  return null;
};

export interface LedgerEntryModalProps {
  customers?: any[]; orders?: any[]; suppliers?: any[]; ledgerAccounts?: string[];   // accepted for a drop-in swap of AccountMoveModal; the lists come from the server
  onClose: () => void;
  onDone: () => void;
}

type PreviewState = { status: 'idle' | 'loading' | 'ok' | 'refused'; data?: CnpPreview; refusal?: string };

export const LedgerEntryModal: React.FC<LedgerEntryModalProps> = ({ onClose, onDone }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const [parties, setParties] = useState<FinanceParties | null>(null);
  const [accounts, setAccounts] = useState<CnpAccount[] | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [payer, setPayer] = useState<PartyRef | null>(null);
  const [receiver, setReceiver] = useState<PartyRef | null>(null);
  const [nature, setNature] = useState<CnpNature | null>(null);
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const [date, setDate] = useState(localToday());
  const [lines, setLines] = useState<CnpDraftLine[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<PreviewState>({ status: 'idle' });
  const previewSeq = useRef(0);
  // UI 1335a: the user's own amounts per picked order (text by order id); null = the automatic oldest-first default of the server preview
  const [orderAmts, setOrderAmts] = useState<Record<string, string> | null>(null);
  const [partialDone, setPartialDone] = useState(false);

  useEffect(() => {
    let alive = true;
    // R48: the values of every kind (kinds=all); an older server without it gives the R47 accounts only
    Promise.all([dataService.getFinanceParties(), dataService.getCnpDimensionValues(false).catch(() => dataService.getCnpAccounts(false))])
      .then(([p, a]: any[]) => {
        if (!alive) return;
        setParties(p || ({} as FinanceParties));
        const r47 = Array.isArray(a && a.accounts) ? a.accounts : [];
        const more = (Array.isArray(a && a.values) ? a.values : []).filter((v: any) => v && ['CUSTOMER', 'SUPPLIER', 'MONEY', 'LEDGER', 'TAX', 'USER'].includes(v.kind) && v.id !== 'MONEY:UNASSIGNED')
          .map((v: any) => ({ id: v.id, kind: v.kind, name: v.name, nameAr: v.nameAr, active: v.active !== false } as CnpAccount));
        setAccounts([...r47, ...more]);
      })
      .catch((e: any) => { if (alive) setLoadErr(refusalOf(e, isAr)); });
    return () => { alive = false; };
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [busy, onClose]);

  // ---- payer / receiver pick lists (design 1.4: Customers, Settings accounts, Suppliers, System users) ----
  const groups: PartyGroup[] = useMemo(() => parties ? safe(() => buildPartyGroups(parties), [] as PartyGroup[]) : [], [parties]);
  const arOfMoney = useMemo(() => { const m = new Map<string, string>(); ((parties && parties.moneyAccounts) || []).forEach(x => { if (x && x.nameAr) m.set(String(x.id), x.nameAr); }); return m; }, [parties]);
  const labelOf = (p: PartyRef, ar: boolean) => (ar && p.kind === 'money' && arOfMoney.get(String(p.id))) || safe(() => partyLabel(p, ar), '') || p.name;
  const byKey = useMemo(() => { const m = new Map<string, PartyRef>(); groups.forEach(g => { (g.parties || []).forEach(p => m.set(pkey(p), p)); (g.subgroups || []).forEach(s => s.parties.forEach(p => m.set(pkey(p), p))); }); return m; }, [groups]);
  const pickGroups: PickGroup[] = useMemo(() => {
    const opt = (p: PartyRef) => ({ key: pkey(p), label: labelOf(p, isAr), search: [p.name, labelOf(p, false), labelOf(p, true)].join(' ') });
    // a group with sub-headings lists its parties only under them (no double rows)
    return groups.map(g => ({ key: g.key, label: isAr ? g.label.ar : g.label.en, options: (g.subgroups && g.subgroups.length) ? [] : (g.parties || []).map(opt), subgroups: (g.subgroups || []).map(s => ({ key: s.key, label: isAr ? s.label.ar : s.label.en, options: s.parties.map(opt) })) }));
  }, [groups, isAr, arOfMoney]);
  const groupLabelOf = (p: PartyRef) => { const g = groups.find(x => (x.parties || []).some(y => pkey(y) === pkey(p)) || (x.subgroups || []).some(s => s.parties.some(y => pkey(y) === pkey(p)))); return g ? (isAr ? g.label.ar : g.label.en) : ''; };

  // ---- the pair ----
  const plan: EntryPlan | null = useMemo(() => (payer && receiver) ? safe(() => planEntry(payer, receiver), null as EntryPlan | null) : null, [payer, receiver]);
  const planBroken = !!(payer && receiver && !plan);
  const cnpOn = !!(plan && plan.ok && plan.cnpAllowed);
  const side = useMemo(() => sideOf(payer, receiver), [payer, receiver]);
  const partyEntry = !!(cnpOn && plan!.partySide && side);
  // R48-D2: the automatic tags of this pair (cash box / bank, ledger account, user, customer, supplier) and the kinds they lock
  const auto = useMemo(() => (payer && receiver) ? safe(() => entryAutoOfPair(payer, receiver), null as any) : null, [payer, receiver]);
  const lockedKinds: string[] = (auto && auto.cnpAllowed && Array.isArray(auto.locked)) ? auto.locked : [];
  useEffect(() => { setNature(plan && plan.ok && plan.cnpAllowed ? (plan.defaultNature || null) : null); }, [plan]);   // default per pair (1.5); the user may switch after
  const amt = Number(amount);
  const amtOk = Number.isFinite(amt) && amt > 0;

  // ---- CnP accounts offered on this entry. Party entry (A1 / A2): CUSTOM + that party's general wallet + its orders (customer: its
  // POs; supplier: the orders it has a PO component on) + the customer's project wallets. Orders and projects are not offered where
  // the server refuses them (paying a customer back: general wallet only). A supplier refund may name one order (analysis). Other entries: CUSTOM,
  // ORDER, PROJECT for analytics; never a PARTY wallet. ----
  const pickable = useMemo(() => (accounts || []).filter(a => {
    if (a.active === false) return false;
    if (a.kind === 'CUSTOM') return true;
    if (['CUSTOMER', 'SUPPLIER', 'MONEY', 'LEDGER', 'TAX', 'USER'].includes(a.kind)) return !lockedKinds.includes(a.kind);   // R48: free kinds only
    // UI 1335a: only the orders / projects of the customer or supplier on the entry are offered, never another party's
    if (!partyEntry || !side) {
      if (a.kind !== 'ORDER' && a.kind !== 'PROJECT') return false;
      const named = [payer, receiver].filter(p => p && (p.kind === 'customer' || p.kind === 'supplier')) as PartyRef[];
      return named.length === 0 || named.some(p => ownsOrderOrProject(a, p));
    }
    const id = String(side.ref.id);
    if (a.kind === 'PARTY') return a.partyKind === side.party && String(a.partyId || '') === id;
    if (side.party === 'customer') {
      if (side.dir === 'out') return false;
      return (a.kind === 'ORDER' || a.kind === 'PROJECT') && ownsOrderOrProject(a, side.ref);
    }
    // ERP-UI-SUPPLIER-REFUND-ORDERS: a refund the supplier pays us may name one of our orders to it (analysis; the money comes out of its wallet)
    return a.kind === 'ORDER' && ownsOrderOrProject(a, side.ref, side.dir === 'in');
  }), [accounts, partyEntry, side, payer, receiver, lockedKinds.join('|')]);
  // lines whose account is no longer offered (the pair changed) are dropped; pick lines follow the entry kind
  useEffect(() => {
    if (!accounts) return;
    setLines(ls => ls.filter(l => !l.cnpId || pickable.some(a => a.id === l.cnpId)).map(l => {
      const a = pickable.find(x => x.id === l.cnpId);
      if (partyEntry && a && isPickKind(a.kind) && l.mode !== 'auto') return { ...l, mode: 'auto', value: '' };
      if ((!partyEntry || (a && !isPickKind(a.kind))) && l.mode === 'auto') return { ...l, mode: 'pct', value: '' };
      return l;
    }));
  }, [pickable, partyEntry]);

  const draftRefusal: CnpRefusal | null = useMemo(() => cnpOn && amtOk ? checkCnpDraft(lines, amt, pickable, partyEntry, partyEntry ? lockedKinds.filter(k => !['ORDER', 'PROJECT', 'WALLET'].includes(k)) : lockedKinds) : null, [cnpOn, amtOk, lines, amt, pickable, partyEntry, lockedKinds.join('|')]);
  const incomplete = lines.some(l => !l.cnpId || (l.mode !== 'auto' && l.value === ''));
  // ordinary entries: the shared line rule (the server checks the same); null while shared/cnp.js is not ready
  const normalized = useMemo(() => {
    if (!cnpOn || partyEntry || !amtOk || draftRefusal) return null;
    return safe(() => normalizeCnpLines(cnpDraftToInput(lines), round2(amt), pickable), null as any);
  }, [cnpOn, partyEntry, amtOk, draftRefusal, lines, amt, pickable]);

  // ---- A1 / A2 server preview of a party entry (debounced; a stale answer is ignored) ----
  const previewKey = partyEntry && amtOk && twoDec(amt) && !draftRefusal && !incomplete && nature
    ? JSON.stringify({ p: payer, r: receiver, a: round2(amt), n: nature, c: cnpDraftToInput(lines) }) : '';
  useEffect(() => {
    const seq = ++previewSeq.current;
    if (!previewKey) { setPreview({ status: 'idle' }); return; }
    setPreview(p => ({ ...p, status: 'loading' }));
    const t = setTimeout(() => {
      dataService.previewCnpEntry({ payer: payer!, receiver: receiver!, amount: round2(amt), nature: nature!, cnp: cnpDraftToInput(lines) })
        .then(d => { if (seq !== previewSeq.current) return; const dest: any = d && d.destination; if (dest && dest.ok === false) setPreview({ status: 'refused', refusal: isAr ? dest.refusal.ar : dest.refusal.en }); else setPreview({ status: 'ok', data: d }); })
        .catch((e: any) => { if (seq === previewSeq.current) setPreview({ status: 'refused', refusal: refusalOf(e, isAr) }); });
    }, 300);
    return () => clearTimeout(t);
  }, [previewKey, isAr]);
  useEffect(() => { setOrderAmts(null); }, [previewKey]);   // a new amount / pair / pick starts again from the automatic default
  const dest = preview.status === 'ok' && preview.data && preview.data.destination && preview.data.destination.ok ? preview.data.destination : null;
  const byId = useMemo(() => new Map((accounts || []).map(a => [a.id, a] as [string, CnpAccount])), [accounts]);
  // the locked chips: names in the screen's language (values list), else the party's own name
  const autoChips = useMemo(() => (auto && auto.cnpAllowed ? auto.tags : []).map((t: any) => { const v = byId.get(t.id); return { kind: t.kind, id: t.id, name: v ? ((isAr && v.nameAr) ? v.nameAr : v.name) : t.name }; })
    .concat(partyEntry ? [{ kind: 'ORDER', id: 'PICKS', name: isAr ? 'الأوامر / المشروع / المحفظة: حسب اختيارك أدناه (أين تذهب الأموال)' : 'orders / project / wallet: by your picks below (where the money goes)' }] : []), [auto, byId, isAr, partyEntry]);
  const autoSummary = useMemo(() => {
    if (!partyEntry || !dest) return null;
    const pl = (preview.data && preview.data.lines && preview.data.lines.length ? preview.data.lines : dest.lines) || [];
    const toPicks = round2(pl.filter(l => isPickKind((byId.get(l.cnpId) || ({} as CnpAccount)).kind)).reduce((s, l) => s + (Number(l.amount) || 0), 0));
    const all = round2(pl.reduce((s, l) => s + (Number(l.amount) || 0), 0));
    return { toPicks, unallocated: round2(round2(amt) - all) };
  }, [partyEntry, dest, preview, byId, amt]);

  const who = side ? labelOf(side.ref, isAr) : '';
  const bookingLabel = (b: CnpBooking) => {
    if (b.target === 'ORDER') return `${isAr ? 'أمر الشراء' : 'PO'} ${b.poNumber || b.orderId || ''}`;
    if (b.target === 'PROJECT') return `${isAr ? 'محفظة المشروع' : 'Project wallet'} ${b.projectName || ''}${who ? ' - ' + who : ''}`;
    if (side && side.party === 'supplier' && b.refundOrderId) return `${isAr ? 'من محفظة المورد' : 'Out of the supplier wallet of'} ${who}${isAr ? '، على أمر الشراء' : ', about PO'} ${b.refundPoNumber || b.refundOrderId}`;
    return side && side.party === 'supplier'
      ? `${isAr ? 'محفظة المورد' : 'Supplier wallet of'} ${who}`
      : `${isAr ? 'المحفظة العامة لـ' : 'General wallet of'} ${who}`;
  };
  // UI 1335a: the picked orders with their amounts. Default = the server's oldest-first fill (editable); the user may change any amount.
  const fillRows = useMemo(() => (dest ? (dest.fills || []).filter(f => f.skipped !== 'PAID') : []), [dest]);
  const rawOf = (f: { orderId: string; amount: number }) => (orderAmts && orderAmts[f.orderId] !== undefined) ? orderAmts[f.orderId] : String(f.amount);
  const effFills = useMemo(() => fillRows.map(f => { const a = orderAmts ? round2(Number(rawOf(f)) || 0) : f.amount; return { ...f, amount: a, closed: a >= f.due - 0.004 }; }), [fillRows, orderAmts]);
  const orderSum = round2(effFills.reduce((t, f) => t + f.amount, 0));
  const ordersChanged = !!orderAmts && fillRows.some(f => round2(Number(rawOf(f)) || 0) !== f.amount);
  const hasCustomLines = lines.some(l => { const a = (accounts || []).find(x => x.id === l.cnpId); return !(a && isPickKind(a.kind)); });
  const ordersRefusal: string | null = useMemo(() => {
    if (!ordersChanged) return null;
    for (const f of fillRows) {
      const raw = rawOf(f); const v = Number(raw);
      const po = f.poNumber || f.orderId;
      if (raw.trim() === '' || !Number.isFinite(v) || v < 0) return isAr ? `مبلغ أمر الشراء ${po} غير صحيح` : `The amount of PO ${po} is not valid`;
      if (!twoDec(v)) return isAr ? `مبلغ أمر الشراء ${po} بحد أقصى منزلتين عشريتين` : `The amount of PO ${po} has at most two decimals`;
      if (v > f.due + 0.004) return isAr ? `مبلغ أمر الشراء ${po} أكبر من المستحق (${fmtLE(f.due)})` : `The amount of PO ${po} is more than what is due (${fmtLE(f.due)})`;
    }
    if (orderSum > round2(amt) + 0.004) return isAr ? 'مجموع مبالغ الأوامر أكبر من مبلغ القيد' : 'The order amounts add up to more than the entry amount';
    if (hasCustomLines) return isAr ? 'عند تعديل مبالغ الأوامر احذف سطور التكلفة والربح الأخرى (النسب والمبالغ) أو أعد التوزيع التلقائي.' : 'To change the order amounts, remove the other CnP lines (percent / amount lines) or go back to the automatic split.';
    return null;
  }, [ordersChanged, fillRows, orderAmts, orderSum, amt, hasCustomLines, isAr]);
  const restAmt = round2(round2(amt) - orderSum);
  // when we pay a supplier with its orders picked, say whether each order will be paid in full (a status, not a warning)
  const poOf = (f: any) => f.poNumber || f.orderId;
  const orderStatus = useMemo(() => {
    if (!dest || !side || !effFills.length) return null;
    const open = effFills.filter(f => !f.closed);
    const done = effFills.filter(f => f.closed);
    const doneTxt = done.length ? (isAr ? `سيُسدَّد بالكامل: ${done.map(poOf).join('، ')}. ` : `Will be paid in full: ${done.map(poOf).join(', ')}. `) : '';
    if (!open.length) return { all: true, text: doneTxt.trim() };
    const notTxt = open.map(f => isAr ? `${poOf(f)} (${fmtLE(f.amount)} من ${fmtLE(f.due)})` : `${poOf(f)} (${fmtLE(f.amount)} of ${fmtLE(f.due)})`).join(isAr ? '، ' : ', ');
    return { all: false, text: doneTxt + (isAr ? `لن يُسدَّد بالكامل: ${notTxt}.` : `Will not be paid in full: ${notTxt}.`) };
  }, [dest, side, effFills, isAr]);
  const hasOrderPicks = lines.some(l => (byId.get(l.cnpId) || ({} as CnpAccount)).kind === 'ORDER');

  // ---- save ----
  const book = async (p: EntryPlan, a: number, memo: string, stamp: CnpStamp | undefined) => {
    if (partyEntry) return dataService.postCnpPartyEntry({ payer: payer!, receiver: receiver!, amount: a, description: memo, nature: nature!, cnp: cnpDraftToInput(lines) });
    const from = partyToMoveAccount(payer); const to = partyToMoveAccount(receiver);
    if (!from || !to) throw new Error(isAr ? 'مرفوض: الحساب غير معروف.' : 'Refused: unknown account.');
    const nowIso = new Date().toISOString();
    switch (p.action) {
      case 'moneyTransfer': return dataService.createMoneyTransfer({ fromAccount: from.moneyAccountId!, toAccount: to.moneyAccountId!, amount: a, date, reason: memo });   // D7: no CnP
      case 'directPayment': return dataService.directPayment({ customerId: from.customerId!, supplierId: to.supplierId!, amount: a, memo, from: p.source! });            // D7: no CnP
      case 'customerAdvance': return dataService.customerAdvance(from.customerId!, a, memo, undefined, to.moneyAccountId, stamp);
      case 'customerRefund': return dataService.customerRefund(to.customerId!, a, memo, from.moneyAccountId, stamp);
      case 'supplierPayment': return dataService.supplierPaymentMove(to.supplierId!, a, memo, from.moneyAccountId, stamp);
      case 'supplierRefund': return dataService.supplierRefundMove(from.supplierId!, a, memo, to.moneyAccountId, stamp);
      case 'ledgerCost': return dataService.ledgerMove({ type: 'COST', amount: a, description: memo, fromAccount: from.label, toAccount: to.label, moneyAccount: from.moneyAccountId, date: nowIso }, stamp);
      case 'ledgerAddition': return dataService.ledgerMove({ type: 'ADDITION', amount: a, description: memo, fromAccount: from.label, toAccount: to.label, moneyAccount: to.moneyAccountId, date: nowIso }, stamp);
      default: throw new Error(isAr ? 'مرفوض: هذه الحركة غير مسموحة.' : 'Refused: this movement is not allowed.');
    }
  };
  // UI 1335a: the user changed the order amounts. The server fills picked orders oldest first only, so each order with an amount becomes
  // its own entry (that order only, amount <= what is due) and the rest goes in one last entry (project / general wallet). Every part is
  // previewed first; nothing is booked unless all parts pass. The parts are then booked one after the other; if one is refused, the ones
  // already booked stay and the screen says so (no second try that could book twice).
  const saveByOrders = async () => {
    const memo = desc.trim();
    const parts: { amount: number; cnp: CnpLineInput[]; label: string; order: boolean }[] = [];
    effFills.filter(f => f.amount > 0.004).forEach(f => parts.push({ amount: f.amount, cnp: [{ cnpId: f.cnpId }], label: `${isAr ? 'أمر الشراء' : 'PO'} ${poOf(f)}`, order: true }));
    const others = lines.filter(l => { const a = byId.get(l.cnpId); return a && isPickKind(a.kind) && a.kind !== 'ORDER'; });
    if (restAmt > 0.004) parts.push({ amount: restAmt, cnp: cnpDraftToInput(others), label: isAr ? 'الباقي' : 'the rest', order: false });
    if (!parts.length) { setErr(isAr ? 'لا يوجد مبلغ لتسجيله.' : 'There is no amount to record.'); return; }
    setBusy(true);
    try {
      for (const pt of parts) {
        const pv: any = await dataService.previewCnpEntry({ payer: payer!, receiver: receiver!, amount: pt.amount, nature: nature!, cnp: pt.cnp });
        const d: any = pv && pv.destination;
        if (!d || d.ok === false) throw new Error(d && d.refusal ? (isAr ? d.refusal.ar : d.refusal.en) : (isAr ? 'مرفوض' : 'Refused'));
        if (pt.order) {
          const got = (d.fills || []).find((x: any) => x.cnpId === pt.cnp[0].cnpId);
          if (!got || Math.abs(Number(got.amount) - pt.amount) > 0.004) throw new Error(isAr ? `مستحق ${pt.label} تغير؛ أعد فتح القيد.` : `What is due on ${pt.label} has changed; open the entry again.`);
        }
      }
    } catch (e: any) { setErr(refusalOf(e, isAr)); setBusy(false); return; }
    let done = 0;
    try {
      for (const pt of parts) {
        await dataService.postCnpPartyEntry({ payer: payer!, receiver: receiver!, amount: pt.amount, description: parts.length > 1 ? `${memo} - ${pt.label}` : memo, nature: nature!, cnp: pt.cnp });
        done++;
      }
      onDone();
      onClose();
    } catch (e: any) {
      if (done > 0) {
        setPartialDone(true); onDone();
        setErr((isAr ? `تم تسجيل ${done} من ${parts.length} قيد فقط. لم يُسجَّل الباقي: ` : `Only ${done} of ${parts.length} entries were recorded. The rest was NOT recorded: `) + refusalOf(e, isAr) + (isAr ? ' (لا تعد المحاولة؛ راجع القيود في السجل.)' : ' (Do not try again; check the entries in the ledger.)'));
      } else setErr(refusalOf(e, isAr));
    } finally { setBusy(false); }
  };
  const save = async () => {
    setErr(null);
    if (!payer || !receiver) { setErr(isAr ? 'اختر الدافع والمستلم' : 'Choose the payer and the receiver'); return; }
    if (!plan) { setErr(isAr ? 'لا يمكن تسجيل هذا القيد الآن.' : 'This entry cannot be recorded now.'); return; }
    if (!plan.ok) { setErr(isAr ? plan.refusal!.ar : plan.refusal!.en); return; }
    if (!amtOk) { setErr(isAr ? 'أدخل مبلغاً صحيحاً موجباً' : 'Enter a valid positive amount'); return; }
    if (!twoDec(amt)) { setErr(isAr ? 'المبلغ بحد أقصى منزلتين عشريتين' : 'The amount has at most two decimals'); return; }
    if (!desc.trim() || (plan.action === 'moneyTransfer' && desc.trim().length < 3)) { setErr(isAr ? 'البيان إلزامي (3 أحرف على الأقل للتحويل)' : 'A description is required (3+ characters for a transfer)'); return; }
    let stamp: CnpStamp | undefined;
    if (cnpOn) {
      if (!nature) { setErr(isAr ? 'اختر مصروف أو إيراد' : 'Choose Expense or Income'); return; }
      if (draftRefusal) { setErr(isAr ? draftRefusal.ar : draftRefusal.en); return; }
      if (normalized && !normalized.ok) { setErr(isAr ? normalized.refusal.ar : normalized.refusal.en); return; }
      if (partyEntry && preview.status === 'refused') { setErr(preview.refusal || (isAr ? 'مرفوض' : 'Refused')); return; }
      if (partyEntry && preview.status !== 'ok') { setErr(isAr ? 'انتظر معاينة أين تذهب الأموال.' : 'Wait for the preview of where the money goes.'); return; }
      stamp = { payer, receiver, nature, cnp: cnpDraftToInput(lines) };
    }
    if (partyEntry && ordersRefusal) { setErr(ordersRefusal); return; }
    if (partyEntry && ordersChanged) { await saveByOrders(); return; }
    setBusy(true);
    try {
      await book(plan, round2(amt), desc.trim(), stamp);
      onDone();
      onClose();
    } catch (e: any) {
      setErr(refusalOf(e, isAr));
    } finally { setBusy(false); }
  };

  const saveDisabled = busy || partialDone || !!ordersRefusal || !plan || !plan.ok || !!draftRefusal || (cnpOn && !nature) || (partyEntry && amtOk && preview.status !== 'ok');
  // UI 1331ui: when the payer is a CUSTOMER the receiver choices are the cash boxes / banks only (the screen filter; the request keeps its shape)
  const receiverMoneyOnly = !!(payer && payer.kind === 'customer');
  const receiverGroups: PickGroup[] = useMemo(() => receiverMoneyOnly
    ? pickGroups.filter(g => g.key === 'settings').map(g => ({ ...g, options: [], subgroups: (g.subgroups || []).filter(s => s.key === 'money') }))
    : pickGroups, [pickGroups, receiverMoneyOnly]);
  useEffect(() => { if (receiverMoneyOnly && receiver && receiver.kind !== 'money') setReceiver(null); }, [receiverMoneyOnly, receiver]);
  const partyPicker = (role: 'payer' | 'receiver') => {
    const v = role === 'payer' ? payer : receiver;
    return (
      <SearchPicker testId={`cnp-${role}`} label={role === 'payer' ? (isAr ? 'الدافع' : 'Payer') : (isAr ? 'المستلم' : 'Receiver')}
        valueLabel={v ? labelOf(v, isAr) : null} valueSub={v ? groupLabelOf(v) : undefined}
        placeholder={isAr ? 'اختر: عميل، خزينة أو بنك، حساب أستاذ، مورد، مستخدم...' : 'Choose: customer, cash box or bank, ledger account, supplier, user...'}
        searchPlaceholder={isAr ? 'بحث بأي جزء من الاسم...' : 'Search any part of the name...'}
        groups={role === 'receiver' ? receiverGroups : pickGroups} disabled={!parties}
        onPick={k => { const p = byKey.get(k) || null; role === 'payer' ? setPayer(p) : setReceiver(p); setErr(null); }} />
    );
  };
  const cnpNote = partyEntry
    ? (side!.party === 'customer'
      ? (isAr ? 'اختر أوامر هذا العميل لتسديدها (الأقدم أولاً)، أو محفظة مشروع، أو المحفظة العامة. بدون أمر ولا مشروع تذهب الأموال إلى المحفظة العامة للعميل. سطور الأنواع الأخرى (الموردون، المستخدمون، الضرائب...) للتحليل فقط ولا تغير أين تذهب الأموال.'
              : 'Pick this customer\'s orders to pay them (oldest first), a project wallet, or the general wallet. With no order and no project the money goes to the customer\'s general wallet. Lines of the other kinds (suppliers, users, tax...) are for analysis only and do not change where the money goes.')
      : side!.dir === 'in'
        ? (isAr ? 'رد من المورد: يخرج المال دائماً من محفظة المورد (الدفعة المقدمة غير المخصصة). يمكنك اختيار أمر واحد من أوامرنا لهذا المورد ليبين سبب الرد (للتحليل فقط؛ لا يتغير ما يستحقه المورد على الأمر). سطور الأنواع الأخرى للتحليل فقط.'
                : 'Refund from the supplier: the money always comes out of the supplier\'s wallet (unallocated advance). You may pick one of our orders to this supplier to say what the refund is about (analysis only; what we owe the supplier on that order does not change). Lines of the other kinds are for analysis only.')
        : (isAr ? 'اختر أوامر هذا المورد لتسديدها (الأقدم أولاً)، أو المورد فقط. بدون أمر تذهب الأموال إلى محفظة المورد. سطور الأنواع الأخرى (العملاء، المستخدمون، الضرائب...) للتحليل فقط ولا تغير أين تذهب الأموال.'
              : 'Pick this supplier\'s orders to pay them (oldest first), or the supplier only. With no order the money goes to the supplier\'s wallet. Lines of the other kinds (customers, users, tax...) are for analysis only and do not change where the money goes.'))
    : (isAr ? 'حسابات التكلفة والربح للتحليل فقط؛ لا تسدد أمر شراء ولا تحرك محفظة.' : 'CnP is for analysis only; it does not pay a PO or move a wallet.');

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[220] flex items-center justify-center p-4" dir={isAr ? 'rtl' : 'ltr'} data-testid="ledger-entry-modal" role="dialog" aria-modal="true" aria-labelledby="cnp-entry-title">
      <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-3xl p-6 sm:p-8 border border-slate-100 max-h-[92vh] overflow-y-auto">
        <h3 id="cnp-entry-title" className="text-lg font-black text-slate-800 mb-1">{isAr ? 'إضافة قيد' : 'Add entry'}</h3>
        <p className="text-[11px] font-bold text-slate-500 mb-4">{isAr
          ? 'القيد = مبلغ + دافع + مستلم (عملاء، حسابات الإعدادات: الخزائن والبنوك وحسابات الأستاذ، موردون، مستخدمو النظام). المبالغ بالجنيه المصري.'
          : 'An entry = amount + payer + receiver (customers, Settings accounts: cash boxes, banks and ledger accounts, suppliers, system users). Amounts in L.E.'}</p>
        {loadErr && <div data-testid="cnp-load-error" className="mb-3 p-3 bg-rose-50 text-rose-600 rounded-xl text-xs font-bold border border-rose-100">{loadErr}</div>}
        {err && <div data-testid="cnp-error" role="alert" className="mb-3 p-3 bg-rose-50 text-rose-600 rounded-xl text-xs font-bold border border-rose-100">{err}</div>}
        {cnpOn && (
          <div className="mb-4">
            <CnpNatureSelector value={nature} onChange={n => setNature(n)} />
          </div>
        )}
        {/* UI 1335a: payer first, then receiver, each on its own full-width line (long company names stay readable) */}
        <div className="grid grid-cols-1 gap-4">
          {partyPicker('payer')}
          {partyPicker('receiver')}
        </div>
        {payer && receiver && (
          <div data-testid="cnp-effect" data-ok={plan && plan.ok ? '1' : '0'} className={`mt-3 p-3 rounded-xl text-[11px] font-bold border ${plan && plan.ok ? 'bg-blue-50 text-blue-800 border-blue-100' : 'bg-rose-50 text-rose-700 border-rose-100'}`}>
            {planBroken ? (isAr ? 'قواعد القيد غير متاحة بعد.' : 'The entry rules are not available yet.') : plan!.ok ? (isAr ? plan!.effect!.ar : plan!.effect!.en) : (isAr ? plan!.refusal!.ar : plan!.refusal!.en)}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          <div className="space-y-1.5">
            <label htmlFor="cnp-amount" className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{isAr ? 'المبلغ (ج.م)' : 'Amount (L.E.)'}</label>
            <input id="cnp-amount" data-testid="cnp-amount" type="number" step="0.01" min="0" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value)} className="w-full p-3 border rounded-xl font-black text-lg" placeholder="0.00" />
          </div>
          {plan && plan.ok && plan.action === 'moneyTransfer' && (
            <div className="space-y-1.5">
              <label htmlFor="cnp-date" className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{isAr ? 'التاريخ' : 'Date'}</label>
              <input id="cnp-date" data-testid="cnp-date" type="date" value={date} max={localToday()} onChange={e => setDate(e.target.value)} className="w-full p-3 border rounded-xl font-bold" />
            </div>
          )}
        </div>
        <div className="space-y-1.5 mt-4">
          <label htmlFor="cnp-description" className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{isAr ? 'البيان / السبب' : 'Description / reason'}</label>
          <input id="cnp-description" data-testid="cnp-description" value={desc} onChange={e => setDesc(e.target.value)} className="w-full p-3 border rounded-xl text-sm font-bold" />
        </div>
        {cnpOn && (
          <CnpLinesEditor lines={lines} onChange={setLines} accounts={pickable} allAccounts={accounts || []} amount={amtOk ? amt : 0} nature={nature}
            partyEntry={partyEntry} autoSummary={autoSummary} note={cnpNote} locked={lockedKinds} autoTags={autoChips} />
        )}
        {cnpOn && draftRefusal && <div data-testid="cnp-lines-refusal" role="alert" className="mt-2 p-2 rounded-lg bg-rose-50 border border-rose-100 text-rose-700 text-[11px] font-bold">{isAr ? draftRefusal.ar : draftRefusal.en}</div>}
        {partyEntry && amtOk && (
          <div data-testid="cnp-destination" data-status={preview.status} className="mt-3 p-3 rounded-xl border border-indigo-100 bg-indigo-50/60 text-[11px] font-bold text-indigo-900 space-y-1" aria-live="polite">
            <div className="text-[10px] font-black uppercase tracking-widest text-indigo-500">{isAr ? 'أين تذهب الأموال' : 'Where the money goes'}</div>
            {/* UI 1335a: the picked orders, filled oldest first by default; every amount can be edited (not locked) */}
            {dest && effFills.length > 0 && <div data-testid="cnp-orders-hint" className="text-[10px] font-bold text-indigo-600">{isAr ? 'تُسدَّد الأوامر تلقائياً من الأقدم، ويمكنك تعديل أي مبلغ.' : 'The orders are paid oldest first automatically; you can change any amount.'}</div>}
            {dest && effFills.map(f => {
              const st = f.closed ? 'CLOSED' : 'PARTIAL';
              return (
                <div key={f.orderId} data-testid="cnp-destination-row" data-target="ORDER" data-order-id={f.orderId} data-state={st} className="flex justify-between items-center gap-2">
                  <span>{isAr ? 'أمر الشراء' : 'PO'} {poOf(f)}
                    <span data-testid="cnp-destination-state" className="ms-1 text-[10px] opacity-75">({st === 'CLOSED' ? (isAr ? 'يُسدَّد بالكامل' : 'fully paid, closed') : (isAr ? `جزئي: ${fmtLE(f.amount)} من ${fmtLE(f.due)}` : `partial: ${fmtLE(f.amount)} of ${fmtLE(f.due)}`)})</span>
                  </span>
                  <span className="flex items-center gap-1">
                    <input data-testid="cnp-destination-order-amount" aria-label={`${isAr ? 'مبلغ أمر الشراء' : 'Amount for PO'} ${poOf(f)}`} type="number" step="0.01" min="0" inputMode="decimal" disabled={busy || partialDone}
                      value={rawOf(f)} onChange={e => { const v = e.target.value; setOrderAmts(prev => ({ ...(prev || Object.fromEntries(fillRows.map(x => [x.orderId, String(x.amount)]))), [f.orderId]: v })); }}
                      className="w-28 p-1.5 border border-indigo-200 rounded-lg text-xs font-black text-end bg-white text-slate-800" />
                    <span className="font-black text-[10px]">{isAr ? 'ج.م' : 'L.E.'}</span>
                  </span>
                </div>
              );
            })}
            {dest && ordersChanged && <div className="flex items-center justify-between gap-2"><span data-testid="cnp-orders-changed" className="text-[10px] text-indigo-700">{isAr ? 'المبالغ معدلة يدوياً: تُسجَّل كل أمر في قيد مستقل.' : 'Amounts changed by hand: each order is booked as its own entry.'}</span>
              <button type="button" data-testid="cnp-orders-reset" onClick={() => setOrderAmts(null)} disabled={busy || partialDone} className="px-2 py-1 rounded-lg bg-white border border-indigo-200 text-[10px] font-black text-indigo-700">{isAr ? 'العودة للتوزيع التلقائي' : 'Back to automatic'}</button></div>}
            {dest && ordersRefusal && <div data-testid="cnp-orders-refusal" role="alert" className="p-2 rounded-lg bg-rose-50 border border-rose-100 text-rose-700">{ordersRefusal}</div>}
            {dest && dest.bookings.filter(b => b.target !== 'ORDER').map((b, i) => {
              const amtShown = ordersChanged ? restAmt : b.amount;
              if (ordersChanged && amtShown <= 0.004) return null;
              const rest = b.target === 'WALLET' && hasOrderPicks && !b.refundOrderId;
              return (
                <div key={i} data-testid="cnp-destination-row" data-target={b.target} className="flex justify-between gap-2">
                  <span>{bookingLabel(b)}
                    {rest ? <span data-testid="cnp-destination-rest" className="ms-1 text-[10px] opacity-75">({isAr ? 'الباقي بعد تسديد الأوامر' : 'the rest after the orders'})</span> : null}
                  </span>
                  <span className="font-black">{fmtLE(amtShown)} {isAr ? 'ج.م' : 'L.E.'}</span>
                </div>
              );
            })}
            {dest && ordersChanged && !ordersRefusal && !dest.bookings.some(b => b.target !== 'ORDER') && restAmt > 0.004 && (
              <div data-testid="cnp-destination-row" data-target="WALLET" className="flex justify-between gap-2">
                <span>{side && side.party === 'supplier' ? `${isAr ? 'محفظة المورد' : 'Supplier wallet of'} ${who}` : `${isAr ? 'المحفظة العامة لـ' : 'General wallet of'} ${who}`} <span className="ms-1 text-[10px] opacity-75">({isAr ? 'الباقي بعد تسديد الأوامر' : 'the rest after the orders'})</span></span>
                <span className="font-black">{fmtLE(restAmt)} {isAr ? 'ج.م' : 'L.E.'}</span>
              </div>
            )}
            {dest && (dest.fills || []).filter(f => f.skipped === 'PAID').map(f => (
              <div key={`s${f.orderId}`} data-testid="cnp-destination-row" data-target="SKIPPED" data-order-id={f.orderId} className="flex justify-between gap-2 text-indigo-500">
                <span>{isAr ? 'أمر الشراء' : 'PO'} {f.poNumber || f.orderId} <span className="text-[10px]">({isAr ? 'مسدد بالكامل من قبل، تم تخطيه' : 'already fully paid, skipped'})</span></span>
                <span className="font-black">0.00 {isAr ? 'ج.م' : 'L.E.'}</span>
              </div>
            ))}
            {dest && dest.effect && !ordersChanged && <div data-testid="cnp-destination-effect" className="text-[10px] text-indigo-700">{isAr ? dest.effect.ar : dest.effect.en}</div>}
            {/* UI 1335a: the "money does not cover the orders" warning belongs to money coming IN from a customer only. When WE pay a supplier the same facts are shown as a plain status line. */}
            {dest && side && side.dir === 'in' && (ordersChanged ? (orderStatus && !orderStatus.all) : !!dest.warning) && <div data-testid="cnp-destination-warning" role="status" className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-amber-800">{ordersChanged ? (orderStatus ? orderStatus.text : '') : (dest.warning ? (isAr ? dest.warning.ar : dest.warning.en) : '')}</div>}
            {dest && side && side.dir === 'out' && side.party === 'supplier' && orderStatus && <div data-testid="cnp-supplier-fulfilment" data-state={orderStatus.all ? 'ALL' : 'SOME'} role="status" className="p-2 rounded-lg bg-white/70 border border-indigo-200 text-indigo-900">{orderStatus.text}</div>}
            {preview.status === 'refused' && <div data-testid="cnp-destination-refusal" className="text-rose-700">{preview.refusal}</div>}
            {preview.status === 'loading' && <div data-testid="cnp-destination-loading" className="text-indigo-500">{isAr ? 'جارٍ حساب المعاينة...' : 'Working out the preview...'}</div>}
            {preview.status === 'idle' && <div data-testid="cnp-destination-pending" className="text-indigo-500">{draftRefusal ? (isAr ? 'صحح السطور لعرض المعاينة.' : 'Correct the lines to see the preview.') : (isAr ? 'أكمل المبلغ والسطور لعرض المعاينة.' : 'Complete the amount and the lines to see the preview.')}</div>}
          </div>
        )}
        <div className="mt-6 flex gap-3">
          <button type="button" data-testid="cnp-cancel" onClick={onClose} className="flex-1 py-3 bg-slate-100 text-slate-500 font-black rounded-xl uppercase text-[10px]">{isAr ? 'إغلاق' : 'Close'}</button>
          <button type="button" data-testid="cnp-save" disabled={saveDisabled} onClick={save} className="flex-[2] py-3 bg-slate-900 text-white rounded-xl font-black text-[10px] uppercase disabled:opacity-40">{busy ? '...' : (isAr ? 'تسجيل' : 'Record')}</button>
        </div>
      </div>
    </div>
  );
};

export default LedgerEntryModal;
