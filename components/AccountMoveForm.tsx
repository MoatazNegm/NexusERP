// R46 (user order 2026-12-05): one money movement form for Ledger > Add entry, Treasury & Bank > Transfer and Move wallet money.
// It lists ALL accounts (cash boxes and banks, customers with their general wallet, project wallets and POs, suppliers, other
// ledger accounts), grouped and searchable, and books each pair through the app's existing action (shared/accountMoves.js planMove).
import React, { useEffect, useMemo, useState } from 'react';
import { dataService } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import { useMoneyAccounts } from './TreasuryBankView';
import { ACCOUNT_GROUPS, buildMoveAccounts, searchMoveAccounts, planMove, poDueLE, MoveAccount, MovePlan } from '../shared/accountMoves';
import { orderReceivableLE, orderPaidInLE, orderCommitmentGrossAP } from '../shared/arap';

const ARAP = { orderReceivableLE, orderPaidInLE, orderCommitmentGrossAP };
const fmt = (x: number) => (Math.round((Number(x) || 0) * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const localToday = () => { const d = new Date(); const p = (n: number) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

// Wallet balances (L.E.) from the server's own Account Status rows: CUST_SELF:<customer id>, CUST_PROJECT:<customer id>:<project>, PO:<order id>.
export const useWalletBalances = (reloadKey: number) => {
  const [rows, setRows] = useState<any[] | null>(null);
  useEffect(() => {
    let alive = true;
    const t = localToday();
    dataService.getAccountStatus(t, t).then((r: any) => { if (alive) setRows(Array.isArray(r && r.accounts) ? r.accounts : []); }).catch(() => { if (alive) setRows([]); });
    return () => { alive = false; };
  }, [reloadKey]);
  return rows;
};
const balanceOf = (rows: any[] | null, a: MoveAccount | undefined | null): number | null => {
  if (!rows || !a) return null;
  let key = '';
  if (a.kind === 'customer') key = 'CUST_SELF:' + a.customerId;
  else if (a.kind === 'customerProject') key = 'CUST_PROJECT:' + a.customerId + ':' + a.projectName;
  else return null;
  const r = rows.find((x: any) => x && x.key === key);
  return r ? Math.round((Number(r.currentBalance) || 0) * 100) / 100 : 0;
};

export const AccountMovePicker: React.FC<{ label: string; value: MoveAccount | null; onChange: (a: MoveAccount | null) => void; accounts: MoveAccount[]; testId: string; note?: (a: MoveAccount) => string }> = ({ label, value, onChange, accounts, testId, note }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const shown = useMemo(() => searchMoveAccounts(accounts, q), [accounts, q]);
  const groups = ['money', 'customer', 'supplier', 'ledger'];
  return (
    <div className="space-y-1.5 relative" data-testid={testId}>
      <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">{label}</label>
      <button type="button" data-testid={`${testId}-open`} onClick={() => { setOpen(!open); setQ(''); }} className={`w-full p-3 border-2 rounded-2xl text-start text-xs font-black min-h-[52px] ${value ? 'bg-blue-50/40 border-blue-400 text-slate-800' : 'bg-slate-50 border-slate-200 text-slate-400'}`}>
        {value ? (isAr ? value.labelAr : value.label) : (isAr ? 'اختر الحساب: خزينة، بنك، عميل، مشروع، أمر شراء، مورد...' : 'Choose: cash box, bank, customer, project, PO, supplier...')}
        {value && <span className="block text-[9px] font-bold text-slate-400 uppercase">{isAr ? ACCOUNT_GROUPS[value.group].ar : ACCOUNT_GROUPS[value.group].en}{note && note(value) ? ' - ' + note(value) : ''}</span>}
      </button>
      {open && (
        <div className="mt-1 bg-white rounded-2xl shadow-xl border border-slate-200 p-3 space-y-2 z-30">
          <input autoFocus data-testid={`${testId}-search`} value={q} onChange={e => setQ(e.target.value)} placeholder={isAr ? 'بحث بالاسم أو رقم أمر الشراء أو المشروع...' : 'Search name, PO # or project...'} className="w-full p-2 border rounded-xl text-xs font-bold" />
          <div className="max-h-64 overflow-y-auto space-y-2">
            {groups.map(g => {
              const list = shown.filter(a => a.group === g);
              if (!list.length) return null;
              return (
                <div key={g} data-testid={`${testId}-group-${g}`}>
                  <div className="text-[9px] font-black uppercase tracking-widest text-slate-400 px-1">{isAr ? ACCOUNT_GROUPS[g].ar : ACCOUNT_GROUPS[g].en} ({list.length})</div>
                  {list.map(a => (
                    <div key={a.key} data-testid={`${testId}-opt`} data-key={a.key} onClick={() => { onChange(a); setOpen(false); setQ(''); }}
                      className={`p-2 rounded-xl cursor-pointer text-xs font-bold ${value && value.key === a.key ? 'bg-blue-600 text-white' : 'hover:bg-slate-100 text-slate-700'} ${a.kind === 'customerProject' || a.kind === 'customerPO' ? (isAr ? 'pr-5' : 'pl-5') : ''}`}>
                      {isAr ? a.labelAr : a.label}{note && note(a) ? <span className="text-[9px] opacity-70"> - {note(a)}</span> : null}
                    </div>
                  ))}
                </div>
              );
            })}
            {!shown.length && <div className="text-xs text-slate-400 p-2">{isAr ? 'لا توجد حسابات مطابقة' : 'No matching account'}</div>}
          </div>
        </div>
      )}
    </div>
  );
};

// Books one planned movement through the app's existing action. Amount is L.E.
export const performMove = async (plan: MovePlan, from: MoveAccount, to: MoveAccount, amount: number, description: string, extra: { date?: string } = {}) => {
  const memo = description.trim();
  const nowIso = new Date().toISOString();
  switch (plan.action) {
    case 'moneyTransfer':
      return dataService.createMoneyTransfer({ fromAccount: from.moneyAccountId!, toAccount: to.moneyAccountId!, amount, date: extra.date, reason: memo });
    case 'customerAdvance':
      return dataService.customerAdvance(from.customerId!, amount, memo, plan.projectName, to.moneyAccountId);
    case 'poPayment':
      return dataService.ledgerMove({ type: 'ADDITION', amount, description: memo, fromAccount: `Customer ${from.customerName} / PO ${from.poNumber}`, toAccount: to.label, moneyAccount: to.moneyAccountId, orderId: from.orderId, poNumber: from.poNumber, date: nowIso });
    case 'customerRefund':
      return dataService.customerRefund(to.customerId!, amount, memo, from.moneyAccountId);
    case 'walletTransfer':
      return dataService.walletTransfer(plan.customerId!, { amount, from: plan.body!.from, to: plan.body!.to, memo });
    case 'supplierPayment':
      return dataService.supplierPaymentMove(to.supplierId!, amount, memo, from.moneyAccountId);
    case 'supplierRefund':
      return dataService.supplierRefundMove(from.supplierId!, amount, memo, to.moneyAccountId);
    case 'customerToSupplier': {
      // both records on "Unassigned" (no money account named): in, then out; no company cash box or bank moves
      if (from.kind === 'customerPO') await dataService.ledgerMove({ type: 'ADDITION', amount, description: `${memo} (paid directly to ${to.supplierName})`, fromAccount: `Customer ${from.customerName} / PO ${from.poNumber}`, toAccount: `Paid directly to supplier ${to.supplierName}`, orderId: from.orderId, poNumber: from.poNumber, date: nowIso });
      else await dataService.customerAdvance(from.customerId!, amount, `${memo} (paid directly to ${to.supplierName})`, plan.projectName);
      try {
        return await dataService.supplierPaymentMove(to.supplierId!, amount, `${memo} (paid directly by customer ${from.customerName})`);
      } catch (e: any) {
        throw Object.assign(new Error(`The customer side was recorded, the supplier payment was refused: ${e.message}`), { errorAr: `سُجل جانب العميل، ورُفضت دفعة المورد: ${e.errorAr || e.message}` });
      }
    }
    case 'ledgerCost':
      return dataService.ledgerMove({ type: 'COST', amount, description: memo, fromAccount: from.label, toAccount: to.label, moneyAccount: from.moneyAccountId, date: nowIso });
    case 'ledgerAddition':
      return dataService.ledgerMove({ type: 'ADDITION', amount, description: memo, fromAccount: from.label, toAccount: to.label, moneyAccount: to.moneyAccountId, date: nowIso });
    default:
      throw new Error('Refused');
  }
};

export interface AccountMoveModalProps {
  mode: 'entry' | 'transfer' | 'wallet';
  customers: any[]; orders: any[]; suppliers: any[]; ledgerAccounts: string[];
  onClose: () => void; onDone: () => void;
  walletCustomerId?: string; // mode wallet: only this customer's wallets and POs
  presetToOrderId?: string;  // mode wallet: the PO the window was opened from
}

export const AccountMoveModal: React.FC<AccountMoveModalProps> = ({ mode, customers, orders, suppliers, ledgerAccounts, onClose, onDone, walletCustomerId, presetToOrderId }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const [reload, setReload] = useState(0);
  const { list: moneyAccounts } = useMoneyAccounts(reload);
  const statusRows = useWalletBalances(reload);
  const projectWallets = useMemo(() => (statusRows || []).filter((r: any) => r && typeof r.key === 'string' && r.key.startsWith('CUST_PROJECT:')).map((r: any) => ({ customerName: r.customerName, projectName: r.projectName })), [statusRows]);
  const all = useMemo(() => buildMoveAccounts({ moneyAccounts: moneyAccounts || [], customers, orders, suppliers, ledgerAccounts, projectWallets }), [moneyAccounts, customers, orders, suppliers, ledgerAccounts, projectWallets]);
  const orderById = useMemo(() => { const m = new Map<string, any>(); (orders || []).forEach((o: any) => { if (o && o.id) m.set(String(o.id), o); }); return m; }, [orders]);
  const dueOf = (a: MoveAccount) => (a.kind === 'customerPO' && orderById.get(String(a.orderId))) ? poDueLE(orderById.get(String(a.orderId)), orders, ARAP) : null;
  const note = (a: MoveAccount) => {
    const b = balanceOf(statusRows, a);
    if (b !== null) return isAr ? `الرصيد ${fmt(b)} ج.م` : `holds ${fmt(b)} L.E.`;
    const d = dueOf(a);
    if (d !== null) {
      const o = orderById.get(String(a.orderId));
      const cur = (o && o.currency) || 'L.E.';
      const rate = Number(o && o.conversionRate) || 0;
      const oc = cur !== 'L.E.' && rate > 1 ? ` (${fmt(d / rate)} ${cur} @ ${rate})` : '';
      return isAr ? `المتبقي ${fmt(d)} ج.م${oc}` : `due ${fmt(d)} L.E.${oc}`;
    }
    return '';
  };
  const wallet = mode === 'wallet';
  const custOf = (a: MoveAccount) => !walletCustomerId || a.customerId === walletCustomerId;
  const fromList = useMemo(() => wallet ? all.filter(a => (a.kind === 'customer' || a.kind === 'customerProject') && custOf(a)) : mode === 'transfer' ? all : all, [all, wallet, mode, walletCustomerId]);
  const toList = useMemo(() => wallet ? all.filter(a => (a.kind === 'customer' || a.kind === 'customerProject' || (a.kind === 'customerPO' && (dueOf(a) || 0) > 0.004)) && custOf(a)) : all, [all, wallet, walletCustomerId, statusRows]);
  const [from, setFrom] = useState<MoveAccount | null>(null);
  const [to, setTo] = useState<MoveAccount | null>(null);
  const [amount, setAmount] = useState('');
  const [desc, setDesc] = useState('');
  const [date, setDate] = useState(localToday());
  const [err, setErr] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // presets of the wallet window: the customer's general wallet as source (the largest wallet when the general one is empty), the PO as target
  useEffect(() => {
    if (!wallet || from || !statusRows) return;
    const own = fromList.slice().sort((a, b) => (balanceOf(statusRows, b) || 0) - (balanceOf(statusRows, a) || 0));
    const gen = own.find(a => a.kind === 'customer' && (balanceOf(statusRows, a) || 0) > 0.004);
    setFrom(gen || own[0] || null);
  }, [wallet, fromList, statusRows]);
  useEffect(() => {
    if (!wallet || to || !presetToOrderId) return;
    const t = toList.find(a => a.kind === 'customerPO' && String(a.orderId) === String(presetToOrderId));
    if (t) setTo(t);
  }, [wallet, toList, presetToOrderId]);
  useEffect(() => { // wallet window: the amount starts at what the source can pay on the PO
    if (!wallet || !from || !to || amount) return;
    const b = balanceOf(statusRows, from); const d = dueOf(to);
    const v = d !== null && b !== null ? Math.min(b, d) : b;
    if (v !== null && v > 0) setAmount(String(Math.round(v * 100) / 100));
  }, [wallet, from, to, statusRows]);
  const plan = useMemo(() => planMove(from, to), [from, to]);
  const save = async () => {
    setErr(null); setOkMsg(null);
    const amt = Number(amount);
    if (!plan.ok) { setErr(isAr ? plan.refusal!.ar : plan.refusal!.en); return; }
    if (!Number.isFinite(amt) || amt <= 0) { setErr(isAr ? 'أدخل مبلغاً صحيحاً موجباً' : 'Enter a valid positive amount'); return; }
    if (Math.round(amt * 100) !== amt * 100 && Math.abs(Math.round(amt * 100) - amt * 100) > 1e-6) { setErr(isAr ? 'المبلغ بحد أقصى منزلتين عشريتين' : 'The amount has at most two decimals'); return; }
    if (!desc.trim() || (plan.action === 'moneyTransfer' && desc.trim().length < 3)) { setErr(isAr ? 'البيان إلزامي (3 أحرف على الأقل للتحويل)' : 'A description is required (3+ characters for a transfer)'); return; }
    const src = balanceOf(statusRows, from);
    if ((plan.action === 'walletTransfer' || plan.action === 'customerRefund') && src !== null && plan.action === 'walletTransfer' && amt > src + 0.004) { setErr(isAr ? `مرفوض: ${from!.labelAr} يحتوي ${fmt(src)} ج.م فقط.` : `Refused: ${from!.label} holds only ${fmt(src)} L.E.`); return; }
    const due = to ? dueOf(to) : null;
    if (plan.action === 'walletTransfer' && due !== null && amt > due + 0.004) { setErr(isAr ? `مرفوض: المتبقي على أمر الشراء ${to!.poNumber} هو ${fmt(due)} ج.م فقط.` : `Refused: PO ${to!.poNumber} has only ${fmt(due)} L.E. still due.`); return; }
    setBusy(true);
    try {
      await performMove(plan, from!, to!, amt, desc, { date: plan.action === 'moneyTransfer' ? date : undefined });
      setOkMsg(isAr ? 'تم التسجيل.' : 'Recorded.');
      setAmount(''); setDesc(''); setReload(r => r + 1);
      onDone();
      if (!wallet && mode !== 'transfer') onClose();
    } catch (e: any) {
      setErr(isAr && e && e.errorAr ? e.errorAr : (e && e.message) || 'Refused');
    } finally { setBusy(false); }
  };
  const title = wallet ? (isAr ? 'نقل أموال المحفظة' : 'Move wallet money') : mode === 'transfer' ? (isAr ? 'تحويل / حركة أموال' : 'Transfer / money movement') : (isAr ? 'إضافة قيد: حركة أموال' : 'Add entry: money movement');
  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[220] flex items-center justify-center p-4" dir={isAr ? 'rtl' : 'ltr'} data-testid={`acct-move-${mode}`}>
      <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-2xl p-6 sm:p-8 border border-slate-100 max-h-[92vh] overflow-y-auto">
        <h3 className="text-lg font-black text-slate-800 mb-1">{title}</h3>
        <p className="text-[11px] font-bold text-slate-500 mb-4">{wallet
          ? (isAr ? 'ينقل أموالاً موجودة في محفظة العميل (العامة أو محفظة مشروع) إلى أحد أوامر شرائه أو مشروعاته. لا تتحرك خزينة ولا بنك، ولا يضاف سطر في دفتر الأستاذ.' : 'Moves money already in the customer\'s wallet (general or a project wallet) to one of its POs or projects. No cash box or bank moves and no Ledger row is added.')
          : (isAr ? 'كل الحسابات: الخزائن والبنوك، العملاء (المحفظة العامة والمشروعات وأوامر الشراء)، الموردون، وحسابات الأستاذ الأخرى. المبالغ بالجنيه المصري.' : 'All accounts: cash boxes and banks, customers (general wallet, projects, POs), suppliers and the other ledger accounts. Amounts in L.E.')}</p>
        {err && <div data-testid="acct-move-error" className="mb-3 p-3 bg-rose-50 text-rose-600 rounded-xl text-xs font-bold border border-rose-100">{err}</div>}
        {okMsg && <div data-testid="acct-move-ok" className="mb-3 p-3 bg-emerald-50 text-emerald-700 rounded-xl text-xs font-bold border border-emerald-100">{okMsg}</div>}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <AccountMovePicker label={isAr ? 'من حساب' : 'From account'} value={from} onChange={setFrom} accounts={fromList} testId="acct-move-from" note={note} />
          <AccountMovePicker label={isAr ? 'إلى حساب' : 'To account'} value={to} onChange={setTo} accounts={toList} testId="acct-move-to" note={note} />
        </div>
        {from && to && (
          <div data-testid="acct-move-effect" className={`mt-3 p-3 rounded-xl text-[11px] font-bold border ${plan.ok ? 'bg-blue-50 text-blue-800 border-blue-100' : 'bg-rose-50 text-rose-700 border-rose-100'}`}>
            {plan.ok ? (isAr ? plan.effect!.ar : plan.effect!.en) : (isAr ? plan.refusal!.ar : plan.refusal!.en)}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          <div className="space-y-1.5">
            <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{isAr ? 'المبلغ (ج.م)' : 'Amount (L.E.)'}</label>
            <input data-testid="acct-move-amount" type="number" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} className="w-full p-3 border rounded-xl font-black text-lg" placeholder="0.00" />
          </div>
          {plan.ok && plan.action === 'moneyTransfer' && (
            <div className="space-y-1.5">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{isAr ? 'التاريخ' : 'Date'}</label>
              <input data-testid="acct-move-date" type="date" value={date} max={localToday()} onChange={e => setDate(e.target.value)} className="w-full p-3 border rounded-xl font-bold" />
            </div>
          )}
        </div>
        <div className="space-y-1.5 mt-4">
          <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{isAr ? 'البيان / السبب' : 'Description / reason'}</label>
          <input data-testid="acct-move-description" value={desc} onChange={e => setDesc(e.target.value)} className="w-full p-3 border rounded-xl text-sm font-bold" />
        </div>
        <div className="mt-6 flex gap-3">
          <button data-testid="acct-move-cancel" onClick={onClose} className="flex-1 py-3 bg-slate-100 text-slate-500 font-black rounded-xl uppercase text-[10px]">{isAr ? 'إغلاق' : 'Close'}</button>
          <button data-testid="acct-move-save" disabled={busy || !plan.ok} onClick={save} className="flex-[2] py-3 bg-slate-900 text-white rounded-xl font-black text-[10px] uppercase disabled:opacity-40">{busy ? '...' : (isAr ? 'تسجيل' : 'Record')}</button>
        </div>
      </div>
    </div>
  );
};
