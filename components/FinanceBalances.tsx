import React, { useEffect, useMemo, useState } from 'react';
import { dataService } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import { DashboardCard } from './DashboardCard';
import { accountMatches } from '../shared/accountSearch';
import { movementText } from '../shared/ledgerCorrection'; // R36 batch B2: Arabic movement descriptions
import { useTableSort, SortTh, asDate } from './useTableSort';
import { printReport, exportReportExcel, ReportMeta, ReportTable, fileStamp } from '../utils/reportExport';
import { MoneyAccountSelect } from './TreasuryBankView'; // R36 B3
import { PaymentScheduleButton } from './OrderInvoices'; // t224
import { SupplierScheduleButton } from './SupplierInvoices'; // t260
import { plainText } from '../utils'; // blank page gap fix: a stored description shows as text only

// R34 (user order 2026-11-08): Finance "Initial Balances" tab, Finance "Balances & Stock Value" report and the
// Dashboard cards. Figures come from GET /api/v1/finance/position (server computes every account and the stock value).

type Group = 'all' | 'company' | 'customer' | 'supplier' | 'ledger';

interface Account {
  key: string;
  group: 'company' | 'customer' | 'supplier' | 'ledger';
  kind: string;
  walletType?: string;
  label: string;
  labelAr: string;
  customerName?: string;
  supplierName?: string;
  balance: number;
  openingTotal: number;
  openingCount: number;
}

interface Position {
  generatedAt: string;
  accounts: Account[];
  summary: { cashBank: number; taxes: number; customerWallets: number; customerWalletsOutsidePOs?: number; poWallets?: number; receivables: number; supplierWallets: number; payables: number; otherLedger: number; openingTotal: number; openingCount: number };
  stock: { categories: { key: string; label: string; labelAr: string; onHand: boolean; value: number; quantity: number; lines: number; items: any[] }[]; totalOnHand: number; totalInTransit: number; totalWithTransit: number };
  canEnterOpening: boolean;
}

const fmt = (n: number) => (Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const useCur = () => { const { language } = useLanguage(); return language === 'ar' ? 'ج.م' : 'L.E.'; };

const GROUP_LABELS: Record<Group, [string, string]> = {
  all: ['All accounts', 'كل الحسابات'],
  company: ['Company', 'الشركة'],
  customer: ['Customers', 'العملاء'],
  supplier: ['Suppliers', 'الموردون'],
  ledger: ['Other ledger accounts', 'حسابات دفتر أخرى'],
};

const usePosition = (refreshKey?: number) => {
  const [pos, setPos] = useState<Position | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    dataService.getFinancePosition()
      .then(p => { if (alive) { setPos(p); setError(null); } })
      .catch(e => { if (alive) setError(e.message || 'Failed to load'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [refreshKey, tick]);
  return { pos, error, loading, reload: () => setTick(x => x + 1) };
};

const SearchBox: React.FC<{ value: string; onChange: (v: string) => void; placeholder: string }> = ({ value, onChange, placeholder }) => (
  <div className="relative w-full xl:w-96">
    <input
      type="text" placeholder={placeholder}
      className="w-full px-5 py-3 pl-12 bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold transition-all shadow-sm"
      value={value} onChange={e => onChange(e.target.value)}
    />
    <i className="fa-solid fa-magnifying-glass absolute left-5 top-1/2 -translate-y-1/2 text-slate-300"></i>
  </div>
);

const GroupPills: React.FC<{ value: Group; onChange: (g: Group) => void; counts: Record<Group, number> }> = ({ value, onChange, counts }) => {
  const { language } = useLanguage();
  return (
    <div className="flex gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto w-full xl:w-auto max-w-full" style={{ scrollbarWidth: 'thin' }}>
      {(Object.keys(GROUP_LABELS) as Group[]).map(g => (
        <button
          key={g}
          data-testid={`ob-group-${g}`}
          onClick={() => onChange(g)}
          className={`px-5 py-2 min-h-[44px] rounded-lg text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap shrink-0 ${value === g ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
        >
          {language === 'ar' ? GROUP_LABELS[g][1] : GROUP_LABELS[g][0]}
          <span className="ml-1.5 px-1.5 py-0.5 bg-slate-700 text-white rounded-full text-[8px]">{counts[g] || 0}</span>
        </button>
      ))}
    </div>
  );
};

const groupBadge = (a: Account, language: string) => {
  const map: Record<string, [string, string, string]> = {
    company: ['Company', 'الشركة', 'bg-blue-50 text-blue-600 border-blue-100'],
    customer: ['Customer', 'عميل', 'bg-emerald-50 text-emerald-600 border-emerald-100'],
    supplier: ['Supplier', 'مورد', 'bg-rose-50 text-rose-600 border-rose-100'],
    ledger: ['Ledger', 'دفتر', 'bg-slate-50 text-slate-600 border-slate-200'],
  };
  const m = map[a.group] || map.ledger;
  return <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase border ${m[2]}`}>{language === 'ar' ? m[1] : m[0]}</span>;
};

// M4 (validator 2026-11-08): hints under accounts whose opening does not move a neighbouring account.
const accountHint = (a: Account, isAr: boolean): string | null => {
  if (a.walletType === 'po') return isAr
    ? `رصيد محفظة الأمر هو مال محتجز لهذا الأمر ولا يخفض الذمم المدينة له؛ لتعديل المستحق استخدم "${a.customerName || ''} / ذمم مدينة".`
    : `A PO wallet opening is money held for this PO; it does not reduce this PO's receivable. To change what the customer owes, use "${a.customerName || ''} / Accounts receivable".`;
  if (a.walletType === 'supplier_general') return isAr
    ? 'يسجل كدفعة مقدمة للمورد تغطي أوامر الشراء اللاحقة تلقائياً (أو بالتخصيص).'
    : 'Stored as a supplier advance: it covers the supplier\'s later POs automatically (or by Allocate).';
  return null;
};

// Accounts table (desktop) / card list (phone). With onAdjust it shows the entry button per account.
const AccountsList: React.FC<{ accounts: Account[]; onAdjust?: (a: Account) => void }> = ({ accounts, onAdjust }) => {
  const { language } = useLanguage();
  const cur = useCur();
  const isAr = language === 'ar';
  const sorter = useTableSort();
  const groupLabel = (g: string) => { const l = (GROUP_LABELS as any)[g]; return l ? (isAr ? l[1] : l[0]) : g; };
  const sortedAccounts = sorter.sort('accounts', accounts, {
    account: (a: any) => (isAr ? a.labelAr : a.label), group: (a: any) => groupLabel(a.group),
    opening: (a: any) => (a.openingCount > 0 ? a.openingTotal : null), balance: (a: any) => a.balance,
  });
  if (accounts.length === 0) {
    return (
      <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm px-8 py-20 text-center text-slate-300 italic font-black uppercase tracking-widest text-xs">
        {isAr ? 'لا توجد حسابات مطابقة' : 'No matching accounts'}
      </div>
    );
  }
  return (
    <>
      <div className="hidden lg:block bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-start" dir={isAr ? 'rtl' : 'ltr'}>
            <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest border-b border-slate-100">
              <tr>
                <SortTh sorter={sorter} table="accounts" col="account" className="px-8 py-5">{isAr ? 'الحساب' : 'Account'}</SortTh>
                <SortTh sorter={sorter} table="accounts" col="group" className="px-8 py-5">{isAr ? 'المجموعة' : 'Group'}</SortTh>
                <SortTh sorter={sorter} table="accounts" col="opening" className="px-8 py-5 text-end">{isAr ? 'أرصدة افتتاحية' : 'Opening balances'}</SortTh>
                <SortTh sorter={sorter} table="accounts" col="balance" className="px-8 py-5 text-end">{isAr ? 'الرصيد الحالي' : 'Current balance'}</SortTh>
                {onAdjust && <th className="px-8 py-5 text-end">{isAr ? 'إجراء' : 'Action'}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {sortedAccounts.map(a => (
                <tr key={a.key} data-testid={`ob-row-${a.key}`} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-8 py-5">
                    <div className="font-black text-slate-800 text-sm">{isAr ? a.labelAr : a.label}</div>
                    {accountHint(a, isAr) && <div className="text-[10px] font-bold text-slate-400 mt-1 max-w-xl" data-testid={`ob-hint-${a.key}`}>{accountHint(a, isAr)}</div>}
                  </td>
                  <td className="px-8 py-5">{groupBadge(a, language)}</td>
                  <td className="px-8 py-5 text-end text-xs font-bold text-slate-500">
                    {a.openingCount > 0 ? <>{a.openingTotal > 0 ? '+' : ''}{fmt(a.openingTotal)} {cur} <span className="text-[9px] text-slate-400">({a.openingCount})</span></> : '-'}
                  </td>
                  <td className={`px-8 py-5 text-end font-black text-sm ${a.balance < 0 ? 'text-rose-600' : 'text-slate-800'}`} data-testid={`ob-balance-${a.key}`}>
                    {fmt(a.balance)} {cur}
                  </td>
                  {onAdjust && (
                    <td className="px-8 py-5 text-end">
                      <button
                        onClick={() => onAdjust(a)}
                        data-testid={`ob-adjust-${a.key}`}
                        className="px-4 py-2.5 min-h-[44px] bg-slate-900 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-black transition-all shadow-lg inline-flex items-center gap-2"
                      >
                        <i className="fa-solid fa-plus-minus"></i> {isAr ? 'رصيد افتتاحي' : 'Opening balance'}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <div className="lg:hidden grid grid-cols-1 sm:grid-cols-2 gap-3">
        {sortedAccounts.map(a => (
          <div key={a.key} data-testid={`ob-card-${a.key}`} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <div className="flex justify-between items-start gap-3">
              <div className="font-black text-slate-800 text-sm break-words min-w-0">{isAr ? a.labelAr : a.label}</div>
              <div className="shrink-0">{groupBadge(a, language)}</div>
            </div>
            {accountHint(a, isAr) && <div className="text-[10px] font-bold text-slate-400 break-words" data-testid={`ob-card-hint-${a.key}`}>{accountHint(a, isAr)}</div>}
            <div className="flex justify-between items-baseline gap-3">
              <span className="text-[10px] font-black text-slate-400 uppercase">{isAr ? 'الرصيد الحالي' : 'Current balance'}</span>
              <span className={`text-sm font-black ${a.balance < 0 ? 'text-rose-600' : 'text-slate-800'}`}>{fmt(a.balance)} {cur}</span>
            </div>
            {a.openingCount > 0 && (
              <div className="flex justify-between items-baseline gap-3 pt-2 border-t border-slate-100">
                <span className="text-[10px] font-black text-slate-400 uppercase">{isAr ? 'أرصدة افتتاحية' : 'Opening balances'}</span>
                <span className="text-xs font-bold text-slate-500">{a.openingTotal > 0 ? '+' : ''}{fmt(a.openingTotal)} {cur} ({a.openingCount})</span>
              </div>
            )}
            {onAdjust && (
              <button
                onClick={() => onAdjust(a)}
                className="w-full py-3 min-h-[44px] bg-slate-900 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-black transition-all shadow-lg flex items-center justify-center gap-2"
              >
                <i className="fa-solid fa-plus-minus"></i> {isAr ? 'رصيد افتتاحي' : 'Opening balance'}
              </button>
            )}
          </div>
        ))}
      </div>
    </>
  );
};

const useFilteredAccounts = (pos: Position | null) => {
  const [group, setGroup] = useState<Group>('all');
  const [search, setSearch] = useState('');
  const accounts = pos?.accounts || [];
  const counts = useMemo(() => {
    const c: Record<Group, number> = { all: accounts.length, company: 0, customer: 0, supplier: 0, ledger: 0 };
    accounts.forEach(a => { c[a.group] = (c[a.group] || 0) + 1; });
    return c;
  }, [accounts]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter(a => (group === 'all' || a.group === group) && (!q || `${a.label} ${a.labelAr} ${a.key}`.toLowerCase().includes(q)));
  }, [accounts, group, search]);
  return { group, setGroup, search, setSearch, counts, filtered };
};

// --- Finance > Initial Balances ---
export const InitialBalancesView: React.FC<{ refreshKey?: number; onChanged?: () => void }> = ({ refreshKey, onChanged }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const cur = useCur();
  const { pos, error, loading, reload } = usePosition(refreshKey);
  const f = useFilteredAccounts(pos);
  const [history, setHistory] = useState<any[]>([]);
  const [target, setTarget] = useState<Account | null>(null);
  const [direction, setDirection] = useState<'+' | '-'>('+');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [obMoney, setObMoney] = useState(''); // R36 B3: the money account of an opening on Cash / Bank
  const [review, setReview] = useState<any | null>(null);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const histSort = useTableSort();
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => { dataService.getOpeningBalances().then(setHistory).catch(() => setHistory([])); }, [refreshKey, pos]);

  const openEntry = (a: Account) => { setTarget(a); setDirection('+'); setAmount(''); setReason(''); setObMoney(''); setReview(null); setFormError(null); setDone(null); };
  const closeEntry = () => { setTarget(null); setReview(null); setFormError(null); };

  const handleReview = async () => {
    if (!target) return;
    const raw = amount.trim();
    const n = Number(raw);
    if (!raw || !/^\d+(\.\d+)?$/.test(raw) || !Number.isFinite(n) || n <= 0) { setFormError(isAr ? 'أدخل مبلغاً موجباً' : 'Enter a positive amount'); return; }
    if (!Number.isInteger(n)) { setFormError(isAr ? `مرفوض: الكسر ${n} غير مسموح (وحدات صحيحة فقط).` : `Rejected: fraction ${n} is not allowed (whole units only).`); return; }
    if (reason.trim().length < 3) { setFormError(isAr ? 'السبب إلزامي (3 أحرف على الأقل)' : 'A reason is required (at least 3 characters)'); return; }
    if (target.key === 'BANK' && !obMoney) { setFormError(isAr ? 'اختر حساب النقدية (الخزينة أو البنك) لهذا الرصيد الافتتاحي، أو "غير محدد"' : 'Choose the money account (cash box or bank) of this opening, or "Unassigned"'); return; }
    setBusy(true); setFormError(null);
    try {
      const r = await dataService.reviewOpeningBalance(target.key, direction === '-' ? -n : n, reason.trim(), target.key === 'BANK' && obMoney !== 'UNASSIGNED' ? obMoney : undefined);
      setReview(r);
    } catch (e: any) { setFormError(e.message || 'Review failed'); }
    finally { setBusy(false); }
  };

  const handleConfirm = async () => {
    if (!review) return;
    setBusy(true); setFormError(null);
    try {
      const r = await dataService.confirmOpeningBalance(review.reviewToken);
      setDone(isAr
        ? `تم تسجيل الرصيد الافتتاحي: ${review.account} الرصيد الجديد ${fmt(r.newBalance)} ${cur}`
        : `Opening balance booked: ${review.account}, new balance ${fmt(r.newBalance)} ${cur}`);
      closeEntry();
      reload();
      onChanged && onChanged();
    } catch (e: any) { setFormError(e.message || 'Confirmation failed'); setReview(null); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="initial-balances-view">
      <div className="bg-white p-6 md:p-8 rounded-[2.5rem] border border-slate-200 shadow-sm space-y-4">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center text-xl shrink-0">
            <i className="fa-solid fa-scale-unbalanced-flip"></i>
          </div>
          <div className="min-w-0">
            <h3 className="text-lg font-black text-slate-800 uppercase tracking-tight">{isAr ? 'الأرصدة الافتتاحية' : 'Initial Balances'}</h3>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">
              {isAr ? 'المبلغ المؤكد يضاف إلى الرصيد الحالي للحساب (زيادة أو نقص) ويسجل في الدفتر' : 'The confirmed amount is added to the account\'s current balance (plus or minus) and recorded in the ledger'}
            </p>
          </div>
        </div>
        {pos && !pos.canEnterOpening && (
          <div className="p-4 bg-amber-50 text-amber-700 rounded-2xl text-xs font-bold border border-amber-100 flex items-center gap-3" data-testid="ob-readonly-note">
            <i className="fa-solid fa-lock"></i>{isAr ? 'إدخال الأرصدة الافتتاحية لمستخدمي المالية فقط. العرض للقراءة فقط.' : 'Only finance users may enter opening balances. This view is read-only for you.'}
          </div>
        )}
        {done && (
          <div className="p-4 bg-emerald-50 text-emerald-700 rounded-2xl text-xs font-bold border border-emerald-100 flex items-center gap-3" data-testid="ob-done">
            <i className="fa-solid fa-circle-check"></i>{done}
          </div>
        )}
        {error && <div className="p-4 bg-rose-50 text-rose-600 rounded-2xl text-xs font-bold border border-rose-100 flex items-center gap-3"><i className="fa-solid fa-circle-exclamation"></i>{error}</div>}
      </div>

      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
        <GroupPills value={f.group} onChange={f.setGroup} counts={f.counts} />
        <SearchBox value={f.search} onChange={f.setSearch} placeholder={isAr ? 'ابحث باسم الحساب، العميل، المورد، الأمر...' : 'Search account, customer, supplier, PO...'} />
      </div>

      {loading && !pos ? (
        <div className="py-20 text-center text-slate-300"><i className="fa-solid fa-spinner fa-spin text-2xl"></i></div>
      ) : (
        <AccountsList accounts={f.filtered} onAdjust={pos?.canEnterOpening ? openEntry : undefined} />
      )}

      {/* Audit trail of opening balances */}
      <div className="space-y-4">
        <h3 className="text-sm font-black text-slate-800 uppercase tracking-tight flex items-center gap-2">
          <i className="fa-solid fa-clock-rotate-left text-slate-400"></i> {isAr ? 'سجل الأرصدة الافتتاحية' : 'Opening balance history'}
        </h3>
        {history.length === 0 ? (
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm px-8 py-12 text-center text-slate-300 italic font-black uppercase tracking-widest text-xs" data-testid="ob-history-empty">
            {isAr ? 'لم يتم تسجيل أرصدة افتتاحية بعد' : 'No opening balances booked yet'}
          </div>
        ) : (
          <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start min-w-[720px]" dir={isAr ? 'rtl' : 'ltr'} data-testid="ob-history">
                <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest border-b border-slate-100">
                  <tr>
                    <SortTh sorter={histSort} table="obHistory" col="date" className="px-6 py-4">{isAr ? 'التاريخ' : 'Date'}</SortTh>
                    <SortTh sorter={histSort} table="obHistory" col="account" className="px-6 py-4">{isAr ? 'الحساب' : 'Account'}</SortTh>
                    <SortTh sorter={histSort} table="obHistory" col="oldBalance" className="px-6 py-4 text-end">{isAr ? 'الرصيد السابق' : 'Old balance'}</SortTh>
                    <SortTh sorter={histSort} table="obHistory" col="amount" className="px-6 py-4 text-end">{isAr ? 'المبلغ' : 'Amount'}</SortTh>
                    <SortTh sorter={histSort} table="obHistory" col="newBalance" className="px-6 py-4 text-end">{isAr ? 'الرصيد الجديد' : 'New balance'}</SortTh>
                    <SortTh sorter={histSort} table="obHistory" col="reason" className="px-6 py-4">{isAr ? 'السبب' : 'Reason'}</SortTh>
                    <SortTh sorter={histSort} table="obHistory" col="user" className="px-6 py-4">{isAr ? 'المستخدم' : 'User'}</SortTh>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {histSort.sort('obHistory', history, {
                    date: (h: any) => asDate(h.date), account: (h: any) => h.account, oldBalance: (h: any) => Number(h.oldBalance), amount: (h: any) => Number(h.amount),
                    newBalance: (h: any) => Number(h.newBalance), reason: (h: any) => h.reason, user: (h: any) => h.user,
                  }).map(h => (
                    <tr key={h.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="px-6 py-4 text-xs font-bold text-slate-500 whitespace-nowrap">{new Date(h.date).toLocaleString()}</td>
                      <td className="px-6 py-4 font-black text-slate-800 text-xs">{h.account}</td>
                      <td className="px-6 py-4 text-end text-xs font-bold text-slate-500 whitespace-nowrap">{fmt(h.oldBalance)}</td>
                      <td className={`px-6 py-4 text-end font-black text-sm whitespace-nowrap ${h.amount < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{h.amount > 0 ? '+' : ''}{fmt(h.amount)} {cur}</td>
                      <td className="px-6 py-4 text-end font-black text-slate-800 text-sm whitespace-nowrap">{fmt(h.newBalance)}</td>
                      <td className="px-6 py-4 text-xs font-bold text-slate-500">{h.reason}</td>
                      <td className="px-6 py-4 text-xs font-bold text-slate-500">{h.user}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {target && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[200] flex items-center justify-center p-4" data-testid="ob-modal">
          <div className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-2xl p-6 sm:p-10 animate-in zoom-in-95 border border-slate-100 max-h-[90vh] overflow-y-auto custom-scrollbar">
            <div className="flex items-center gap-4 sm:gap-6 mb-8">
              <div className={`w-12 h-12 sm:w-16 sm:h-16 shrink-0 rounded-3xl flex items-center justify-center text-2xl sm:text-3xl shadow-inner ${review ? 'bg-amber-50 text-amber-600' : 'bg-blue-50 text-blue-600'}`}>
                <i className={`fa-solid ${review ? 'fa-clipboard-check' : 'fa-scale-unbalanced-flip'}`}></i>
              </div>
              <div className="min-w-0">
                <h3 className="text-lg sm:text-xl font-black text-slate-800 uppercase tracking-tight">
                  {review ? (isAr ? 'مراجعة وتأكيد (الخطوة 2 من 2)' : 'Review and confirm (step 2 of 2)') : (isAr ? 'رصيد افتتاحي (الخطوة 1 من 2)' : 'Opening balance (step 1 of 2)')}
                </h3>
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest break-words">{isAr ? target.labelAr : target.label}</p>
              </div>
            </div>

            {accountHint(target, isAr) && (
              <div className="mb-6 p-4 bg-blue-50 text-blue-700 rounded-2xl text-xs font-bold border border-blue-100 flex items-start gap-3" data-testid="ob-modal-hint">
                <i className="fa-solid fa-circle-info mt-0.5"></i><span className="break-words min-w-0">{accountHint(target, isAr)}</span>
              </div>
            )}

            {formError && <div className="mb-6 p-4 bg-rose-50 text-rose-600 rounded-2xl text-xs font-bold border border-rose-100 flex items-center gap-3" data-testid="ob-error"><i className="fa-solid fa-circle-exclamation"></i>{formError}</div>}

            {!review ? (
              <div className="space-y-6">
                <div className="flex justify-between items-baseline p-4 rounded-2xl bg-slate-50 border border-slate-100">
                  <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{isAr ? 'الرصيد الحالي' : 'Current balance'}</span>
                  <span className="font-black text-slate-800">{fmt(target.balance)} {cur}</span>
                </div>
                <div className="flex gap-3 sm:gap-4">
                  <button
                    onClick={() => setDirection('+')}
                    data-testid="ob-dir-plus"
                    className={`flex-1 py-4 min-h-[44px] rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all border-2 ${direction === '+' ? 'bg-emerald-50 border-emerald-500 text-emerald-700' : 'bg-slate-50 border-slate-100 text-slate-400'}`}
                  >
                    <i className="fa-solid fa-plus-circle mr-2"></i> {isAr ? 'زيادة (+)' : 'Increase (+)'}
                  </button>
                  <button
                    onClick={() => setDirection('-')}
                    data-testid="ob-dir-minus"
                    className={`flex-1 py-4 min-h-[44px] rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all border-2 ${direction === '-' ? 'bg-rose-50 border-rose-500 text-rose-700' : 'bg-slate-50 border-slate-100 text-slate-400'}`}
                  >
                    <i className="fa-solid fa-minus-circle mr-2"></i> {isAr ? 'نقص (-)' : 'Decrease (-)'}
                  </button>
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">{isAr ? 'المبلغ' : 'Amount'} ({cur}) - {isAr ? 'وحدات صحيحة فقط' : 'whole units only'}</label>
                  <input
                    type="number" step="1" min="1" inputMode="numeric" autoFocus
                    data-testid="ob-amount"
                    className="w-full p-4 border rounded-2xl bg-slate-50 font-black text-2xl outline-none focus:ring-4 focus:ring-blue-50 focus:bg-white"
                    value={amount} onChange={e => setAmount(e.target.value)}
                    placeholder="0"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">{isAr ? 'السبب' : 'Reason'}</label>
                  <input
                    type="text"
                    data-testid="ob-reason"
                    className="w-full p-4 border rounded-2xl bg-slate-50 text-sm font-bold outline-none focus:ring-4 focus:ring-blue-50 focus:bg-white"
                    value={reason} onChange={e => setReason(e.target.value)}
                    placeholder={isAr ? 'مثال: رصيد البنك في بداية التشغيل' : 'e.g. bank balance at go-live'}
                  />
                </div>
                {target && target.key === 'BANK' && <MoneyAccountSelect value={obMoney} onChange={setObMoney} allowUnassigned testId="ob-money-account" />}
              </div>
            ) : (
              <div className="space-y-3" data-testid="ob-review">
                {[
                  [isAr ? 'الحساب' : 'Account', review.account, 'text-slate-800'],
                  [isAr ? 'الرصيد الحالي' : 'Old balance', `${fmt(review.oldBalance)} ${cur}`, 'text-slate-800'],
                  [isAr ? 'المبلغ المضاف' : 'Delta', `${review.delta > 0 ? '+' : ''}${fmt(review.delta)} ${cur}`, review.delta < 0 ? 'text-rose-600' : 'text-emerald-600'],
                  [isAr ? 'الرصيد الجديد' : 'New balance', `${fmt(review.newBalance)} ${cur}`, 'text-blue-700'],
                  [isAr ? 'السبب' : 'Reason', review.reason, 'text-slate-600'],
                ].map(([k, v, cls], i) => (
                  <div key={i} className="flex justify-between items-baseline gap-4 p-4 rounded-2xl bg-slate-50 border border-slate-100">
                    <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest shrink-0">{k}</span>
                    <span className={`font-black text-end break-words min-w-0 ${cls}`} data-testid={`ob-review-${i}`}>{v}</span>
                  </div>
                ))}
                <div className="p-4 bg-amber-50 text-amber-700 rounded-2xl text-xs font-bold border border-amber-100 flex items-center gap-3">
                  <i className="fa-solid fa-triangle-exclamation"></i>
                  {isAr ? 'لا يمكن تعديل الرصيد الافتتاحي بعد التأكيد؛ للتصحيح سجل مبلغاً عكسياً.' : 'An opening balance cannot be edited after confirmation; to correct it, book a reverse amount.'}
                </div>
              </div>
            )}

            <div className="mt-10 flex flex-col-reverse sm:flex-row gap-3">
              <button
                onClick={review ? () => setReview(null) : closeEntry}
                data-testid="ob-cancel"
                className="flex-1 py-4 min-h-[44px] bg-slate-100 text-slate-500 font-black rounded-2xl uppercase text-[10px] tracking-widest hover:bg-slate-200"
              >
                {review ? (isAr ? 'رجوع' : 'Back') : (isAr ? 'إلغاء' : 'Cancel')}
              </button>
              <button
                onClick={review ? handleConfirm : handleReview}
                disabled={busy}
                data-testid={review ? 'ob-confirm' : 'ob-review-btn'}
                className="flex-[2] py-4 min-h-[44px] bg-slate-900 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl flex items-center justify-center gap-2 hover:bg-black transition-all"
              >
                {busy ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className={`fa-solid ${review ? 'fa-check-double' : 'fa-eye'}`}></i>}
                {review ? (isAr ? 'تأكيد الرصيد الافتتاحي' : 'Confirm opening balance') : (isAr ? 'مراجعة' : 'Review')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// Stock value block shared by the Finance report.
const StockValueBlock: React.FC<{ stock: Position['stock'] }> = ({ stock }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const cur = useCur();
  const [open, setOpen] = useState<string | null>(null);
  const stockSort = useTableSort();
  return (
    <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden" data-testid="fp-stock">
      <div className="p-6 md:p-8 border-b border-slate-100 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <h3 className="text-lg font-black text-slate-800 uppercase tracking-tight flex items-center gap-2"><i className="fa-solid fa-boxes-stacked text-slate-400"></i>{isAr ? 'قيمة المخزون الحالية' : 'Current Stock Value'}</h3>
          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-0.5"><span data-testid="fp-stock-basis">{isAr ? 'مقيم بالتكلفة: المكونات بآخر تكلفة، المنتجات بالتكلفة الفعلية أو تكلفة المكونات (سعر البيع فقط عند عدم وجود تكلفة)' : 'Valued at cost: components at last cost, products at real or component cost (selling price only when no cost is known)'}</span></p>
        </div>
        <div className="text-end">
          <div className="text-2xl font-black text-slate-800" data-testid="fp-stock-total">{fmt(stock.totalOnHand)} {cur}</div>
          <div className="text-[10px] text-slate-400 font-bold uppercase mt-1">{isAr ? 'إجمالي المخزون الفعلي' : 'Total on hand'}</div>
        </div>
      </div>
      <div className="divide-y divide-slate-50">
        {stock.categories.map(c => (
          <div key={c.key} data-testid={`fp-stock-${c.key}`}>
            <button onClick={() => setOpen(open === c.key ? null : c.key)} className="w-full px-6 md:px-8 py-4 min-h-[44px] flex justify-between items-center gap-4 hover:bg-slate-50/50 transition-colors text-start">
              <div className="min-w-0">
                <div className="font-black text-slate-800 text-sm break-words">{isAr ? c.labelAr : c.label}</div>
                <div className="text-[9px] font-bold text-slate-400 uppercase mt-0.5">
                  {c.lines} {isAr ? 'بند' : 'lines'} · {isAr ? 'الكمية' : 'qty'} {c.quantity.toLocaleString()}
                  {!c.onHand && <span className="ml-2 px-1.5 py-0.5 rounded text-[8px] font-black uppercase border bg-amber-50 text-amber-600 border-amber-100">{isAr ? 'خارج الإجمالي' : 'not in total'}</span>}
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-black text-sm text-slate-800">{fmt(c.value)} {cur}</span>
                <i className={`fa-solid fa-chevron-${open === c.key ? 'up' : 'down'} text-slate-300 text-xs`}></i>
              </div>
            </button>
            {open === c.key && (
              <div className="px-6 md:px-8 pb-4">
                {c.items.length === 0 ? (
                  <div className="text-[10px] font-bold text-slate-300 italic uppercase">{isAr ? 'لا توجد بنود' : 'No items'}</div>
                ) : (
                  <div className="overflow-x-auto rounded-2xl border border-slate-100">
                    <table className="w-full text-start min-w-[560px]" dir={isAr ? 'rtl' : 'ltr'}>
                      <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest">
                        <tr>
                          <SortTh sorter={stockSort} table={`stockItems-${c.key}`} col="item" className="px-4 py-3">{isAr ? 'البند' : 'Item'}</SortTh>
                          <SortTh sorter={stockSort} table={`stockItems-${c.key}`} col="ref" className="px-4 py-3">{isAr ? 'المرجع' : 'Ref'}</SortTh>
                          <SortTh sorter={stockSort} table={`stockItems-${c.key}`} col="qty" className="px-4 py-3 text-end">{isAr ? 'الكمية' : 'Qty'}</SortTh>
                          <SortTh sorter={stockSort} table={`stockItems-${c.key}`} col="unitValue" className="px-4 py-3 text-end">{isAr ? 'قيمة الوحدة' : 'Unit value'}</SortTh>
                          <SortTh sorter={stockSort} table={`stockItems-${c.key}`} col="value" className="px-4 py-3 text-end">{isAr ? 'القيمة' : 'Value'}</SortTh>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {stockSort.sort(`stockItems-${c.key}`, c.items, {
                          item: (it: any) => [it.sku, plainText(it.description)].filter(Boolean).join(' ') /* v1.0001247: as shown (SKU then description) */, ref: (it: any) => it.ref, qty: (it: any) => Number(it.quantity),
                          unitValue: (it: any) => Number(it.unitValue), value: (it: any) => Number(it.value),
                        }).map((it: any) => (
                          <tr key={it.id}>
                            <td className="px-4 py-3 text-xs font-bold text-slate-700">{it.sku ? <span className="font-mono text-slate-400 mr-2">{it.sku}</span> : null}{plainText(it.description)}</td>
                            <td className="px-4 py-3 text-xs font-bold text-slate-500">{it.ref}</td>
                            <td className="px-4 py-3 text-end text-xs font-bold text-slate-700">{Number(it.quantity).toLocaleString()}</td>
                            <td className="px-4 py-3 text-end text-xs font-bold text-slate-500">{fmt(it.unitValue)}</td>
                            <td className="px-4 py-3 text-end text-xs font-black text-slate-800">{fmt(it.value)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
        <div className="px-6 md:px-8 py-4 flex justify-between items-center gap-4 bg-slate-50">
          <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{isAr ? 'الإجمالي مع البضائع في الطريق' : 'Total incl. in transit'}</span>
          <span className="font-black text-sm text-slate-800" data-testid="fp-stock-total-transit">{fmt(stock.totalWithTransit)} {cur}</span>
        </div>
      </div>
    </div>
  );
};

const SUMMARY_TILES: { key: keyof Position['summary']; en: string; ar: string; icon: string; color: string }[] = [
  { key: 'cashBank', en: 'Cash / Bank', ar: 'النقدية / البنك', icon: 'fa-building-columns', color: 'text-emerald-600' },
  // R39 gap fix: the company wallet total of the wallet model (general + project + PO wallets, i.e. incl. money paid on orders);
  // the figure is unchanged, the label no longer reads as spendable credit (Dashboard "Account Balances" and Balances & Stock Value)
  { key: 'customerWallets', en: 'Customer money held (incl. paid on orders)', ar: 'أموال العملاء المحتفظ بها (تشمل المدفوع على الأوامر)', icon: 'fa-wallet', color: 'text-teal-600' },
  { key: 'receivables', en: 'Accounts receivable', ar: 'ذمم مدينة', icon: 'fa-file-invoice', color: 'text-sky-600' },
  { key: 'supplierWallets', en: 'Supplier general wallets', ar: 'محافظ الموردين العامة', icon: 'fa-truck-ramp-box', color: 'text-indigo-600' },
  { key: 'payables', en: 'Accounts payable', ar: 'ذمم دائنة', icon: 'fa-hand-holding-dollar', color: 'text-rose-600' },
  { key: 'taxes', en: 'Taxes', ar: 'الضرائب', icon: 'fa-landmark', color: 'text-violet-600' },
  { key: 'otherLedger', en: 'Other ledger accounts', ar: 'حسابات دفتر أخرى', icon: 'fa-book', color: 'text-slate-700' },
];

// --- Finance > Balances & Stock Value (one report: stock value + all account balances) ---
export const FinancialPositionView: React.FC<{ refreshKey?: number }> = ({ refreshKey }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const cur = useCur();
  const { pos, error, loading } = usePosition(refreshKey);
  const f = useFilteredAccounts(pos);
  if (loading && !pos) return <div className="py-20 text-center text-slate-300"><i className="fa-solid fa-spinner fa-spin text-2xl"></i></div>;
  if (error || !pos) return <div className="p-4 bg-rose-50 text-rose-600 rounded-2xl text-xs font-bold border border-rose-100 flex items-center gap-3"><i className="fa-solid fa-circle-exclamation"></i>{error || 'No data'}</div>;
  return (
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="financial-position-view">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {SUMMARY_TILES.map(tile => (
          <div key={tile.key} className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm" data-testid={`fp-sum-${tile.key}`}>
            <div className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2 flex items-center gap-2"><i className={`fa-solid ${tile.icon}`}></i>{isAr ? tile.ar : tile.en}</div>
            <div className={`text-2xl font-black tracking-tight break-words ${tile.color}`}>{fmt(pos.summary[tile.key] as number)} <span className="text-sm">{cur}</span></div>
            {tile.key === 'customerWallets' && pos.summary.customerWalletsOutsidePOs !== undefined && (
              <div className="text-[10px] font-bold text-slate-400 mt-2 break-words" data-testid="fp-sum-customerWallets-split">
                {isAr ? `خارج أوامر الشراء ${fmt(pos.summary.customerWalletsOutsidePOs)} (= دفتر الأستاذ) · محافظ الأوامر ${fmt(pos.summary.poWallets || 0)}` : `Outside POs ${fmt(pos.summary.customerWalletsOutsidePOs)} (= Ledger) · PO wallets ${fmt(pos.summary.poWallets || 0)}`}
              </div>
            )}
          </div>
        ))}
        <div className="bg-white p-6 rounded-[2rem] border border-slate-200 shadow-sm" data-testid="fp-sum-stock">
          <div className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2 flex items-center gap-2"><i className="fa-solid fa-boxes-stacked"></i>{isAr ? 'قيمة المخزون' : 'Stock value'}</div>
          <div className="text-2xl font-black tracking-tight text-amber-600 break-words">{fmt(pos.stock.totalOnHand)} <span className="text-sm">{cur}</span></div>
        </div>
      </div>

      <StockValueBlock stock={pos.stock} />

      <div className="space-y-4">
        <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-4">
          <h3 className="text-sm font-black text-slate-800 uppercase tracking-tight flex items-center gap-2"><i className="fa-solid fa-scale-balanced text-slate-400"></i>{isAr ? 'أرصدة كل الحسابات' : 'All account balances'}</h3>
          <SearchBox value={f.search} onChange={f.setSearch} placeholder={isAr ? 'ابحث باسم الحساب...' : 'Search account...'} />
        </div>
        <GroupPills value={f.group} onChange={f.setGroup} counts={f.counts} />
        <AccountsList accounts={f.filtered} />
        <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">{isAr ? 'آخر تحديث' : 'As of'} {new Date(pos.generatedAt).toLocaleString()}</div>
      </div>
    </div>
  );
};

// --- Finance > Account Status (R35, user order 2026-11-15) ---
// Per money account: opening balance before the range, Entered (money in), Paid (money out) and the balance at the end of the
// range; default range = the current month; search by any part of the account name (English, Arabic or any other language).
// R36 round 3j: an older record the server cannot tie to one payment for certain carries a 'needs review' mark (order and receipt)
interface ReviewMark { en: string; ar: string; order?: string; receipt?: string }
interface StatusMove { date: string; day: string; amount: number; entered: number; paid: number; balance?: number; source: string; description: string; ref: string; needsReview?: ReviewMark }
// ACCT-STATUS-TOTAL: the rows a printed total must add up. The per-account money rows (key MONEY:<id>) break the 'Cash / Bank' row
// (key BANK) down; when BANK is among the rows shown they are left out of the sum, otherwise (BANK hidden) they are summed instead.
export const statusTotalRows = <T extends { key: string }>(rows: T[]): T[] =>
  rows.some(a => a.key === 'BANK') ? rows.filter(a => !String(a.key).startsWith('MONEY:')) : rows;

// t260: the account keys of a supplier are '<kind>:<supplier id>'
const supplierIdOf = (a: { key: string }) => /^[A-Z_]+:(.+)$/.exec(a.key)?.[1] || '';
interface StatusAccount { key: string; group: Account['group']; walletType?: string; label: string; labelAr: string; customerName?: string; supplierName?: string; orderNumber?: string; customerReference?: string; projectName?: string; currentBalance: number; openingBalance: number; entered: number; paid: number; net: number; closingBalance: number; movementCount: number; undated: number; needsReview?: ReviewMark[]; movements: StatusMove[] }

const pad2 = (n: number) => String(n).padStart(2, '0');
export const currentMonthRange = (d = new Date()) => {
  const y = d.getFullYear(), m = d.getMonth();
  return { from: `${y}-${pad2(m + 1)}-01`, to: `${y}-${pad2(m + 1)}-${pad2(new Date(y, m + 1, 0).getDate())}` };
};

export const AccountStatusView: React.FC<{ refreshKey?: number; companyName?: string; printedBy?: string }> = ({ refreshKey, companyName, printedBy }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const cur = useCur();
  const month = useMemo(() => currentMonthRange(), []);
  const [from, setFrom] = useState(month.from);
  const [to, setTo] = useState(month.to);
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<Group>('all');
  const [data, setData] = useState<{ from: string; to: string; accounts: StatusAccount[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const asSort = useTableSort();
  // R35 follow-up: the date inputs are a draft; the list only changes when the range is applied
  // (Apply button, Enter in a date input, or "This month"). `applied` is the range the list was asked for.
  const [applied, setApplied] = useState<{ from: string; to: string }>({ from: month.from, to: month.to });

  const rangeError = !from || !to
    ? (isAr ? 'اختر تاريخ البداية وتاريخ النهاية' : 'Choose a start and an end date')
    : from > to ? (isAr ? `تاريخ البداية ${from} بعد تاريخ النهاية ${to}` : `The start date ${from} is after the end date ${to}`) : null;

  const pending = from !== applied.from || to !== applied.to;
  const applyRange = () => { if (!rangeError) setApplied({ from, to }); };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    dataService.getAccountStatus(applied.from, applied.to)
      .then(r => { if (alive) { setData(r); setError(null); } })
      .catch(e => { if (alive) setError(e.message || 'Failed to load'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [applied, refreshKey]);

  const all = data?.accounts || [];
  const matched = useMemo(() => all.filter(a => accountMatches(a, search)), [all, search]);
  const counts = useMemo(() => {
    const c: Record<Group, number> = { all: matched.length, company: 0, customer: 0, supplier: 0, ledger: 0 };
    matched.forEach(a => { c[a.group] = (c[a.group] || 0) + 1; });
    return c;
  }, [matched]);
  const shown = matched.filter(a => group === 'all' || a.group === group);
  const name = (a: StatusAccount) => isAr ? a.labelAr : a.label;
  const asGroupLabel = (g: string) => { const l = (GROUP_LABELS as any)[g]; return l ? (isAr ? l[1] : l[0]) : g; };
  const sortedShown = asSort.sort('asAccounts', shown, {
    account: (a: any) => name(a), group: (a: any) => asGroupLabel(a.group), opening: (a: any) => a.openingBalance,
    entered: (a: any) => a.entered, paid: (a: any) => a.paid, closing: (a: any) => a.closingBalance,
  });
  // the part of the current balance no dated movement explains (it sits in every opening balance)
  const undatedNote = (u: number) => isAr ? `يشمل ${fmt(u)} ${cur} بدون حركة مؤرخة (ضمن رصيد أول الفترة)` : `Includes ${fmt(u)} ${cur} with no dated movement (in the opening balance)`;
  const reviewText = (r?: ReviewMark) => r ? (isAr ? r.ar : r.en) : '';
  const reviewNote = (a: StatusAccount) => (a.needsReview || []).map(reviewText).join(' | ');
  // R36 batch B2 (screen check): the app writes movement descriptions in English; an Arabic screen shows the known phrases in Arabic
  const moveDesc = (m: StatusMove) => movementText(m.description, isAr ? 'ar' : 'en');
  const moveText = (m: StatusMove) => m.needsReview ? `${moveDesc(m)} [${reviewText(m.needsReview)}]` : moveDesc(m);
  const money = (n: number, cls = 'text-slate-800') => <span className={n < 0 ? 'text-rose-600' : cls}>{fmt(n)} {cur}</span>;
  const movesWord = (n: number) => isAr ? 'حركة' : (n === 1 ? 'movement' : 'movements');
  // R36 item A (finance user request 2026-11-28): print and Excel of the list and of one account (a dated account statement with a
  // running balance). The rows are the screen figures: the same accounts in the same order, the same opening / entered / paid /
  // balance at end, the same movements in date order; the running balance is the server's (opening + the movements up to that row).
  // Only the printed list adds a totals line, the plain sum of the rows shown.
  const rr2 = (x: number) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
  const rangeText = data ? `${data.from} → ${data.to}` : `${applied.from} → ${applied.to}`;
  const metaFor = (title: string, account?: string): ReportMeta => ({ company: companyName || 'Nexus ERP', title, account, range: rangeText, printedBy: printedBy || '', isAr });
  const listTitle = isAr ? 'حالة الحسابات' : 'Account Status';
  const stmtTitle = isAr ? 'كشف حساب' : 'Account statement';
  const listTable = (): ReportTable => {
    // ACCT-STATUS-TOTAL: the MONEY:<id> rows are a breakdown of the 'Cash / Bank' row (BANK), so the totals count them only when that row
    // is not shown (a filter or a search hides it); with both shown the cash would be counted twice. The rows themselves stay listed.
    const totalRows = statusTotalRows(sortedShown);
    const tot = (f: (a: StatusAccount) => number) => rr2(totalRows.reduce((s, a) => s + (Number(f(a)) || 0), 0));
    return {
      sheetName: isAr ? 'الحسابات' : 'Accounts',
      columns: [{ label: isAr ? 'الحساب' : 'Account' }, { label: isAr ? 'المجموعة' : 'Group' }, { label: isAr ? 'رصيد أول الفترة' : 'Opening balance', align: 'end' },
        { label: isAr ? 'وارد' : 'Entered (in)', align: 'end' }, { label: isAr ? 'منصرف' : 'Paid (out)', align: 'end' }, { label: isAr ? 'رصيد آخر الفترة' : 'Balance at end', align: 'end' },
        { label: isAr ? 'عدد الحركات' : 'Movements', align: 'end', money: false }],
      rows: sortedShown.map(a => [name(a) + (a.customerReference ? ` (${isAr ? 'أمر شراء العميل' : 'Customer PO'}: ${a.customerReference})` : '') + (a.needsReview && a.needsReview.length ? ` [${reviewNote(a)}]` : ''), asGroupLabel(a.group), a.openingBalance, a.entered, a.paid, a.closingBalance, a.movementCount]),
      footer: sortedShown.length ? [[isAr ? `الإجمالي (${sortedShown.length} حساب)` : `Total (${sortedShown.length} accounts shown)`, '', tot(a => a.openingBalance), tot(a => a.entered), tot(a => a.paid), tot(a => a.closingBalance), tot(a => a.movementCount)]] : [],
      emptyText: isAr ? 'لا توجد حسابات مطابقة' : 'No matching accounts',
    };
  };
  const stmtColumns = [{ label: isAr ? 'التاريخ' : 'Date' }, { label: isAr ? 'البيان' : 'Description' }, { label: isAr ? 'وارد' : 'Entered', align: 'end' as const },
    { label: isAr ? 'منصرف' : 'Paid', align: 'end' as const }, { label: isAr ? 'الرصيد' : 'Balance', align: 'end' as const }];
  const stmtRows = (a: StatusAccount) => {
    const rows: (string | number | null)[][] = [[data?.from || applied.from, isAr ? 'رصيد أول الفترة' : 'Opening balance', null, null, a.openingBalance]];
    if (!a.movements.length) rows.push(['', isAr ? 'لا توجد حركات في هذه الفترة' : 'No movements in this range', null, null, null]);
    if (a.needsReview && a.needsReview.length) rows.push(['', reviewNote(a), null, null, null]);
    a.movements.forEach(m => rows.push([m.day, moveText(m), m.entered || null, m.paid || null, m.balance ?? null]));
    return rows;
  };
  const stmtTable = (a: StatusAccount, heading?: string): ReportTable => ({
    heading, sheetName: name(a), columns: stmtColumns, rows: stmtRows(a),
    footer: [[data?.to || applied.to, isAr ? 'رصيد آخر الفترة' : 'Balance at end', a.entered, a.paid, a.closingBalance]],
  });
  const printList = () => printReport(metaFor(listTitle), [listTable()]);
  const excelList = () => {
    // sheet 1: the list; sheet 2: every shown account's statement one after the other (account name on each line)
    const all: (string | number | null)[][] = [];
    sortedShown.forEach(a => stmtRows(a).concat([[data?.to || applied.to, isAr ? 'رصيد آخر الفترة' : 'Balance at end', a.entered, a.paid, a.closingBalance]]).forEach(r => all.push([name(a), ...r])));
    const moves: ReportTable = { sheetName: isAr ? 'الحركات' : 'Movements', columns: [{ label: isAr ? 'الحساب' : 'Account' }, ...stmtColumns], rows: all };
    exportReportExcel(`account-status_${fileStamp(rangeText)}.xlsx`, metaFor(listTitle), [listTable(), moves]);
  };
  const printAccount = (a: StatusAccount) => printReport(metaFor(stmtTitle, name(a)), [stmtTable(a)]);
  const excelAccount = (a: StatusAccount) => exportReportExcel(`account-statement_${fileStamp(name(a))}_${fileStamp(rangeText)}.xlsx`, metaFor(stmtTitle, name(a)), [stmtTable(a)]);
  const actBtn = 'px-4 py-2 min-h-[40px] rounded-xl text-[10px] font-black uppercase tracking-widest inline-flex items-center justify-center gap-2 transition-all';
  const StatementActions: React.FC<{ a: StatusAccount }> = ({ a }) => (
    <div className="flex flex-wrap items-center gap-2 mb-2" data-testid={`as-stmt-actions-${a.key}`}>
      <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest" data-testid={`as-stmt-open-${a.key}`}>{isAr ? 'رصيد أول الفترة' : 'Opening balance'}: {money(a.openingBalance, 'text-slate-700')}</span>
      <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest" data-testid={`as-stmt-close-${a.key}`}>{isAr ? 'رصيد آخر الفترة' : 'Balance at end'}: {money(a.closingBalance, 'text-slate-700')}</span>
      <span className="flex-1"></span>
      <button onClick={(e) => { e.stopPropagation(); printAccount(a); }} data-testid={`as-print-account-${a.key}`} className={`${actBtn} bg-slate-900 text-white hover:bg-black`}>
        <i className="fa-solid fa-print"></i> {isAr ? 'طباعة كشف الحساب' : 'Print this account'}
      </button>
      <button onClick={(e) => { e.stopPropagation(); excelAccount(a); }} data-testid={`as-excel-account-${a.key}`} className={`${actBtn} bg-emerald-600 text-white hover:bg-emerald-700`}>
        <i className="fa-solid fa-file-excel"></i> Excel
      </button>
    </div>
  );
  // R35 round 2 (validator 1 G4): a PO wallet also shows the customer's own PO reference (searchable as well)
  const refLine = (a: StatusAccount, tid: string) => a.customerReference ? <div className="text-[10px] font-bold text-slate-500 break-words mt-0.5" data-testid={tid}>{isAr ? 'أمر شراء العميل' : 'Customer PO'}: {a.customerReference}</div> : null;
  // R35 round 2 (validator 1 G6): on phones / tablets (cards) each movement is stacked: date and amount on one line, the description
  // below, so Entered / Paid are readable without a sideways swipe inside the card.
  const MovesStacked: React.FC<{ a: StatusAccount }> = ({ a }) => (<><StatementActions a={a} />{
    a.movements.length === 0 ? (
      <div className="text-[10px] font-bold text-slate-300 italic uppercase" data-testid={`as-moves-empty-${a.key}`}>{isAr ? 'لا توجد حركات في هذه الفترة' : 'No movements in this range'}</div>
    ) : (
      <ul className="rounded-2xl border border-slate-100 divide-y divide-slate-50 min-w-0" data-testid={`as-cmoves-${a.key}`} dir={isAr ? 'rtl' : 'ltr'}>
        {a.movements.map((m, i) => (
          <li key={i} className="px-3 py-2 space-y-1 min-w-0" data-testid={`as-cmove-${a.key}-${i}`}>
            <div className="flex justify-between items-baseline gap-2">
              <span className="text-[11px] font-bold text-slate-500 whitespace-nowrap">{m.day}</span>
              {m.entered
                ? <span className="text-xs font-black text-emerald-600 whitespace-nowrap">{isAr ? 'وارد' : 'Entered'} {fmt(m.entered)}</span>
                : <span className="text-xs font-black text-rose-600 whitespace-nowrap">{isAr ? 'منصرف' : 'Paid'} {fmt(m.paid)}</span>}
            </div>
            <div className="text-[11px] font-bold text-slate-700 break-words">{moveDesc(m)}</div>
            {m.needsReview && <div className="text-[10px] font-black text-rose-600 break-words" data-testid={`as-cmove-review-${a.key}-${i}`}>{reviewText(m.needsReview)}</div>}
            {m.balance !== undefined && <div className="text-[10px] font-bold text-slate-500 whitespace-nowrap" data-testid={`as-cmove-bal-${a.key}-${i}`}>{isAr ? 'الرصيد' : 'Balance'} {money(m.balance, 'text-slate-600')}</div>}
          </li>
        ))}
      </ul>
    )
  }</>);

  const Moves: React.FC<{ a: StatusAccount }> = ({ a }) => (<><StatementActions a={a} />{
    a.movements.length === 0 ? (
      <div className="text-[10px] font-bold text-slate-300 italic uppercase" data-testid={`as-moves-empty-${a.key}`}>{isAr ? 'لا توجد حركات في هذه الفترة' : 'No movements in this range'}</div>
    ) : (
      <div className="overflow-x-auto rounded-2xl border border-slate-100" data-testid={`as-moves-${a.key}`}>
        <table className="w-full text-start min-w-[560px]" dir={isAr ? 'rtl' : 'ltr'}>
          <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest">
            <tr>
              <SortTh sorter={asSort} table={`asMoves-${a.key}`} col="date" className="px-4 py-3">{isAr ? 'التاريخ' : 'Date'}</SortTh>
              <SortTh sorter={asSort} table={`asMoves-${a.key}`} col="description" className="px-4 py-3">{isAr ? 'البيان' : 'Description'}</SortTh>
              <SortTh sorter={asSort} table={`asMoves-${a.key}`} col="entered" className="px-4 py-3 text-end">{isAr ? 'وارد' : 'Entered'}</SortTh>
              <SortTh sorter={asSort} table={`asMoves-${a.key}`} col="paid" className="px-4 py-3 text-end">{isAr ? 'منصرف' : 'Paid'}</SortTh>
              <th className="px-4 py-3 text-end" title={isAr ? 'الرصيد بعد الحركة (بترتيب التاريخ)' : 'Balance after the movement (in date order)'}>{isAr ? 'الرصيد' : 'Balance'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {asSort.sort(`asMoves-${a.key}`, a.movements, {
              date: (m: any) => asDate(m.day), description: (m: any) => m.description, entered: (m: any) => m.entered || null, paid: (m: any) => m.paid || null,
            }).map((m, i) => (
              <tr key={i}>
                <td className="px-4 py-3 text-xs font-bold text-slate-500 whitespace-nowrap">{m.day}</td>
                <td className="px-4 py-3 text-xs font-bold text-slate-700 break-words">{moveDesc(m)}{m.needsReview && <div className="text-[10px] font-black text-rose-600 mt-0.5" data-testid={`as-move-review-${a.key}-${i}`}>{reviewText(m.needsReview)}</div>}</td>
                <td className="px-4 py-3 text-end text-xs font-black text-emerald-600 whitespace-nowrap">{m.entered ? fmt(m.entered) : '-'}</td>
                <td className="px-4 py-3 text-end text-xs font-black text-rose-600 whitespace-nowrap">{m.paid ? fmt(m.paid) : '-'}</td>
                <td className="px-4 py-3 text-end text-xs font-black whitespace-nowrap" data-testid={`as-move-bal-${a.key}`}>{m.balance !== undefined ? money(m.balance) : '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }</>);

  const dateInput = (value: string, onChange: (v: string) => void, label: string, testid: string) => (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">{label}</span>
      <input type="date" value={value} onChange={e => onChange(e.target.value)} data-testid={testid}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyRange(); } }}
        className="w-full sm:w-44 px-4 py-3 min-h-[44px] bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold transition-all shadow-sm text-sm" />
    </label>
  );

  return (
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="account-status-view">
      <div className="bg-white p-6 md:p-8 rounded-[2.5rem] border border-slate-200 shadow-sm space-y-6">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center text-xl shrink-0">
            <i className="fa-solid fa-money-bill-transfer"></i>
          </div>
          <div className="min-w-0">
            <h3 className="text-lg font-black text-slate-800 uppercase tracking-tight">{isAr ? 'حالة الحسابات' : 'Account Status'}</h3>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">
              {isAr ? 'الوارد والمنصرف ورصيد كل حساب مالي خلال الفترة المختارة' : 'Money entered, money paid and the balance of every money account in the chosen date range'}
            </p>
          </div>
        </div>
        <div className="flex flex-col md:flex-row md:items-end gap-3 md:gap-4 flex-wrap">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            {dateInput(from, setFrom, isAr ? 'من' : 'From', 'as-from')}
            {dateInput(to, setTo, isAr ? 'إلى' : 'To', 'as-to')}
          </div>
          <button onClick={applyRange} disabled={!!rangeError} aria-disabled={!!rangeError} data-testid="as-apply"
            title={isAr ? 'تطبيق الفترة المختارة على القائمة' : 'Apply the chosen date range to the list'}
            className={`px-6 py-3 min-h-[44px] rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all inline-flex items-center justify-center gap-2 shrink-0 ${rangeError ? 'bg-slate-100 text-slate-300 cursor-not-allowed' : pending ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-lg ring-4 ring-blue-100' : 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm'}`}>
            <i className={`fa-solid ${loading ? 'fa-spinner fa-spin' : 'fa-check'}`}></i> {isAr ? 'تطبيق' : 'Apply'}
          </button>
          <button onClick={() => { setFrom(month.from); setTo(month.to); setApplied({ from: month.from, to: month.to }); }} data-testid="as-month"
            className="px-5 py-3 min-h-[44px] bg-slate-100 text-slate-600 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-200 transition-all inline-flex items-center justify-center gap-2 shrink-0">
            <i className="fa-solid fa-calendar-day"></i> {isAr ? 'الشهر الحالي' : 'This month'}
          </button>
          <button onClick={printList} disabled={!data} data-testid="as-print-list" title={isAr ? 'طباعة الحسابات المعروضة للفترة المطبقة' : 'Print the accounts shown for the applied range'}
            className="px-5 py-3 min-h-[44px] bg-slate-900 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-black transition-all inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-40">
            <i className="fa-solid fa-print"></i> {isAr ? 'طباعة' : 'Print'}
          </button>
          <button onClick={excelList} disabled={!data} data-testid="as-excel-list" title={isAr ? 'تصدير الحسابات المعروضة وحركاتها إلى Excel' : 'Export the accounts shown and their movements to Excel'}
            className="px-5 py-3 min-h-[44px] bg-emerald-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-700 transition-all inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-40">
            <i className="fa-solid fa-file-excel"></i> Excel
          </button>
          <div className="md:ml-auto w-full md:w-80 min-w-0" data-testid="as-search-wrap">
            <div className="relative w-full">
              <input type="text" data-testid="as-search" value={search} onChange={e => setSearch(e.target.value)}
                placeholder={isAr ? 'ابحث بأي جزء من اسم الحساب...' : 'Search any part of the account name...'}
                className="w-full px-5 py-3 pl-12 bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold transition-all shadow-sm" />
              <i className="fa-solid fa-magnifying-glass absolute left-5 top-1/2 -translate-y-1/2 text-slate-300"></i>
            </div>
          </div>
        </div>
        {(rangeError || error) && (
          <div className="p-4 bg-rose-50 text-rose-600 rounded-2xl text-xs font-bold border border-rose-100 flex items-center gap-3" data-testid="as-error">
            <i className="fa-solid fa-circle-exclamation"></i>{rangeError || error}
          </div>
        )}
        <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3 min-w-0">
          <div className="px-4 py-2 bg-emerald-50 text-emerald-700 rounded-2xl text-xs font-black border border-emerald-100 inline-flex items-center gap-2 break-words min-w-0" data-testid="as-applied-range">
            <i className="fa-solid fa-filter"></i>
            {isAr ? 'الفترة المطبقة:' : 'Applied range:'} <span dir="ltr">{data ? `${data.from} → ${data.to}` : `${applied.from} → ${applied.to}`}</span>
          </div>
          {pending && (
            <div className="px-4 py-2 bg-amber-50 text-amber-700 rounded-2xl text-xs font-bold border border-amber-100 inline-flex items-center gap-2 break-words min-w-0" data-testid="as-pending">
              <i className="fa-solid fa-triangle-exclamation"></i>
              {rangeError
                ? (isAr ? 'الفترة المختارة غير صالحة ولم تطبق؛ القائمة ما زالت للفترة المطبقة' : 'The chosen dates are not valid and were not applied; the list still shows the applied range')
                : (isAr ? `الفترة المختارة ${from} → ${to} لم تطبق بعد. اضغط تطبيق` : `The chosen dates ${from} → ${to} are not applied yet. Press Apply`)}
            </div>
          )}
        </div>
        <p className="text-[10px] font-bold text-slate-400 break-words" data-testid="as-note">
          {isAr
            ? 'الوارد = ما يزيد رصيد الحساب، المنصرف = ما ينقصه. في حسابات الدفتر الأخرى (مثل النقل أو حساب مستخدم): الوارد = ما استلمته الشركة من الحساب، المنصرف = ما دفعته الشركة إليه. الذمم المدينة والدائنة وضريبة القيمة المضافة التزامات تحسب من قيم الأوامر وتظهر في "الأرصدة وقيمة المخزون".'
            : 'Entered = money that raised the balance, Paid = money that lowered it. For other ledger accounts (e.g. Transportation or a user\'s account): Entered = money the company received from the account, Paid = money the company paid to it. Receivables, payables and VAT are commitments computed from order values; they are in "Balances & Stock Value".'}
        </p>
      </div>

      <GroupPills value={group} onChange={setGroup} counts={counts} />

      {loading && !data ? (
        <div className="py-20 text-center text-slate-300"><i className="fa-solid fa-spinner fa-spin text-2xl"></i></div>
      ) : shown.length === 0 ? (
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm px-8 py-20 text-center text-slate-300 italic font-black uppercase tracking-widest text-xs" data-testid="as-empty">
          {isAr ? 'لا توجد حسابات مطابقة' : 'No matching accounts'}
        </div>
      ) : (
        <>
          <div className="hidden lg:block bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-start" dir={isAr ? 'rtl' : 'ltr'} data-testid="as-table">
                <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest border-b border-slate-100">
                  <tr>
                    <SortTh sorter={asSort} table="asAccounts" col="account" className="px-6 py-5">{isAr ? 'الحساب' : 'Account'}</SortTh>
                    <SortTh sorter={asSort} table="asAccounts" col="group" className="px-6 py-5">{isAr ? 'المجموعة' : 'Group'}</SortTh>
                    <SortTh sorter={asSort} table="asAccounts" col="opening" className="px-6 py-5 text-end">{isAr ? 'رصيد أول الفترة' : 'Opening balance'}</SortTh>
                    <SortTh sorter={asSort} table="asAccounts" col="entered" className="px-6 py-5 text-end">{isAr ? 'وارد' : 'Entered (in)'}</SortTh>
                    <SortTh sorter={asSort} table="asAccounts" col="paid" className="px-6 py-5 text-end">{isAr ? 'منصرف' : 'Paid (out)'}</SortTh>
                    <SortTh sorter={asSort} table="asAccounts" col="closing" className="px-6 py-5 text-end">{isAr ? 'رصيد آخر الفترة' : 'Balance at end'}</SortTh>
                    <th className="px-4 py-5"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {sortedShown.map(a => (
                    <React.Fragment key={a.key}>
                      <tr data-testid={`as-row-${a.key}`} onClick={() => setOpen(open === a.key ? null : a.key)} className="hover:bg-slate-50/50 transition-colors cursor-pointer">
                        <td className="px-6 py-5"><div className="font-black text-slate-800 text-sm break-words">{name(a)}</div>
                          {refLine(a, `as-ref-${a.key}`)}
                          {a.group === 'customer' && a.customerName && <div className="mt-2"><PaymentScheduleButton customer={a.customerName} name={a.customerName} testid={`as-schedule-${a.key}`} /></div>}
                          {a.group === 'supplier' && supplierIdOf(a) && <div className="mt-2"><SupplierScheduleButton supplierId={supplierIdOf(a)} name={a.supplierName || name(a)} testid={`as-schedule-${a.key}`} /></div>}
                          <div className="text-[9px] font-bold text-slate-400 uppercase mt-0.5">{a.movementCount} {movesWord(a.movementCount)}</div>
                          {Math.abs(a.undated) > 0.004 && <div className="text-[9px] font-bold text-amber-600 mt-0.5" data-testid={`as-undated-${a.key}`}>{undatedNote(a.undated)}</div>}
                          {a.needsReview && a.needsReview.length > 0 && <div className="text-[9px] font-black text-rose-600 mt-0.5 break-words" data-testid={`as-review-${a.key}`}>{reviewNote(a)}</div>}</td>
                        <td className="px-6 py-5">{groupBadge(a as any, language)}</td>
                        <td className="px-6 py-5 text-end text-xs font-bold whitespace-nowrap" data-testid={`as-open-${a.key}`}>{money(a.openingBalance, 'text-slate-500')}</td>
                        <td className="px-6 py-5 text-end text-sm font-black text-emerald-600 whitespace-nowrap" data-testid={`as-entered-${a.key}`}>{fmt(a.entered)} {cur}</td>
                        <td className="px-6 py-5 text-end text-sm font-black text-rose-600 whitespace-nowrap" data-testid={`as-paid-${a.key}`}>{fmt(a.paid)} {cur}</td>
                        <td className="px-6 py-5 text-end text-sm font-black whitespace-nowrap" data-testid={`as-close-${a.key}`}>{money(a.closingBalance)}</td>
                        <td className="px-4 py-5 text-end"><i className={`fa-solid fa-chevron-${open === a.key ? 'up' : 'down'} text-slate-300 text-xs`}></i></td>
                      </tr>
                      {open === a.key && (
                        <tr><td colSpan={7} className="px-6 pb-5"><Moves a={a} /></td></tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <div className="lg:hidden grid grid-cols-1 sm:grid-cols-2 gap-3">
            {sortedShown.map(a => (
              <div key={a.key} data-testid={`as-card-${a.key}`} className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3 min-w-0">
                <div className="flex justify-between items-start gap-3">
                  <div className="min-w-0"><div className="font-black text-slate-800 text-sm break-words">{name(a)}</div>{refLine(a, `as-cref-${a.key}`)}</div>
                  <div className="shrink-0">{groupBadge(a as any, language)}</div>
                </div>
                {Math.abs(a.undated) > 0.004 && <div className="text-[10px] font-bold text-amber-600 break-words" data-testid={`as-card-undated-${a.key}`}>{undatedNote(a.undated)}</div>}
                {a.needsReview && a.needsReview.length > 0 && <div className="text-[10px] font-black text-rose-600 break-words" data-testid={`as-card-review-${a.key}`}>{reviewNote(a)}</div>}
                {([
                  [isAr ? 'رصيد أول الفترة' : 'Opening balance', money(a.openingBalance, 'text-slate-500')],
                  [isAr ? 'وارد' : 'Entered (in)', <span className="text-emerald-600">{fmt(a.entered)} {cur}</span>],
                  [isAr ? 'منصرف' : 'Paid (out)', <span className="text-rose-600">{fmt(a.paid)} {cur}</span>],
                  [isAr ? 'رصيد آخر الفترة' : 'Balance at end', money(a.closingBalance)],
                ] as [string, React.ReactNode][]).map(([k, v], i) => (
                  <div key={i} className="flex justify-between items-baseline gap-3">
                    <span className="text-[10px] font-black text-slate-400 uppercase">{k}</span>
                    <span className="text-sm font-black text-end">{v}</span>
                  </div>
                ))}
                {a.group === 'customer' && a.customerName && <PaymentScheduleButton customer={a.customerName} name={a.customerName} testid={`as-card-schedule-${a.key}`} />}
                {a.group === 'supplier' && supplierIdOf(a) && <SupplierScheduleButton supplierId={supplierIdOf(a)} name={a.supplierName || name(a)} testid={`as-card-schedule-${a.key}`} />}
                <button onClick={() => setOpen(open === a.key ? null : a.key)} data-testid={`as-card-toggle-${a.key}`}
                  className="w-full py-3 min-h-[44px] bg-slate-100 text-slate-600 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-200 transition-all flex items-center justify-center gap-2">
                  <i className={`fa-solid fa-chevron-${open === a.key ? 'up' : 'down'}`}></i> {a.movementCount} {movesWord(a.movementCount)}
                </button>
                {open === a.key && <MovesStacked a={a} />}
              </div>
            ))}
          </div>
        </>
      )}
      {data && <div className="text-[10px] font-bold text-slate-400 uppercase tracking-widest" data-testid="as-range">{isAr ? 'الفترة' : 'Range'} {data.from} - {data.to}</div>}
    </div>
  );
};

// --- Dashboard: account balances summary + stock value per category ---
export const DashboardFinanceCards: React.FC<{ refreshKey?: number }> = ({ refreshKey }) => {
  // The Dashboard has no language provider and all its cards are English with L.E.: these two cards follow it.
  const isAr = false;
  const cur = 'L.E.';
  const { pos, error } = usePosition(refreshKey);
  const [hidden, setHidden] = useState<Record<string, boolean>>({});
  if (error || !pos) return null; // roles without access to finance figures see no card
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" data-testid="dashboard-finance">
      {!hidden.balances && (
        <DashboardCard id="balances" title={isAr ? 'أرصدة الحسابات' : 'Account Balances'} icon="fa-scale-balanced" onClose={() => setHidden(h => ({ ...h, balances: true }))}>
          <div className="p-4 space-y-2" data-testid="dash-balances">
            <div>
              <div className="text-2xl font-black text-emerald-600">{fmt(pos.summary.cashBank)} {cur}</div>
              <div className="text-[10px] text-slate-400 font-bold uppercase mt-1">{isAr ? 'النقدية / البنك' : 'Cash / Bank'}</div>
            </div>
            {SUMMARY_TILES.filter(t => t.key !== 'cashBank').map(tile => (
              <div key={tile.key} className="flex justify-between items-baseline gap-3 pt-2 border-t border-slate-100" data-testid={`dash-bal-${tile.key}`}>
                <span className="text-[10px] font-black text-slate-400 uppercase">{isAr ? tile.ar : tile.en}</span>
                <span className="text-sm font-black text-slate-700 text-end">{fmt(pos.summary[tile.key] as number)} {cur}</span>
              </div>
            ))}
          </div>
        </DashboardCard>
      )}
      {!hidden.stock && (
        <DashboardCard id="stock" title={isAr ? 'قيمة المخزون' : 'Stock Value'} icon="fa-boxes-stacked" onClose={() => setHidden(h => ({ ...h, stock: true }))}>
          <div className="p-4 space-y-2" data-testid="dash-stock">
            <div>
              <div className="text-2xl font-black text-slate-800" data-testid="dash-stock-total">{fmt(pos.stock.totalOnHand)} {cur}</div>
              <div className="text-[10px] text-slate-400 font-bold uppercase mt-1">{isAr ? 'إجمالي المخزون الفعلي' : 'Total on hand'}</div>
            </div>
            {pos.stock.categories.map(c => (
              <div key={c.key} className="flex justify-between items-baseline gap-3 pt-2 border-t border-slate-100" data-testid={`dash-stock-${c.key}`}>
                <span className="text-[10px] font-black text-slate-400 uppercase min-w-0">{isAr ? c.labelAr : c.label}</span>
                <span className="text-sm font-black text-slate-700 text-end shrink-0">{fmt(c.value)} {cur}</span>
              </div>
            ))}
          </div>
        </DashboardCard>
      )}
    </div>
  );
};
