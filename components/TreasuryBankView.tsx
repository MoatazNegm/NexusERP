// R36 B3 (finance user request 2026-11-28 point 3; GAP D1 / D2): money accounts (cash boxes and banks), the Treasury & Bank report with
// print and Excel, transfers between money accounts, and the money-account choice used by every money form.
// The money accounts only split Cash / Bank (its formula is unchanged): the report shows their sum next to Cash / Bank for the same range.
import React, { useEffect, useMemo, useState } from 'react';
import { dataService } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import { printReport, exportReportExcel, ReportMeta, ReportTable, fileStamp } from '../utils/reportExport';

export interface MoneyAccount { id: string; kind: 'cash' | 'bank' | string; name: string; nameAr?: string; aliases?: string[]; active?: boolean }

const fmt = (n: number) => (Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const localToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const currentMonthRange = () => { const t = localToday(); const [y, m] = t.split('-').map(Number); return { from: `${t.slice(0, 7)}-01`, to: `${t.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` }; };
const kindText = (k: string, isAr: boolean) => k === 'cash' ? (isAr ? 'خزينة' : 'Cash box') : k === 'bank' ? (isAr ? 'بنك' : 'Bank') : (isAr ? 'غير محدد' : 'Unassigned');
export const moneyAccountName = (a: { name: string; nameAr?: string } | undefined, isAr: boolean) => a ? (isAr ? (a.nameAr || a.name) : a.name) : '';
// REL-OBS item 1: Settings > Ledger accounts on an English screen shows a ledger account name that is the Arabic name (or an
// earlier Arabic name) of a money account as that money account's English name (the built-in default list holds two such names).
// Display only: the stored ledger name, saves, groups and deletes keep the stored text; on an Arabic screen, for any other name,
// or while the money-account list is missing, the stored text shows as before.
const hasArabic = (s: string) => /[؀-ۿ]/.test(s);
export const ledgerAccountLabel = (account: string, list: MoneyAccount[] | null | undefined, isAr: boolean): string => {
  if (isAr || typeof account !== 'string' || !Array.isArray(list)) return account;
  const key = account.trim().toLowerCase();
  if (!key || !hasArabic(key)) return account;
  const same = (v: unknown) => typeof v === 'string' && v.trim().toLowerCase() === key;
  const hit = list.find(a => a && typeof a === 'object' && typeof a.name === 'string' && a.name.trim()
    && (same(a.nameAr) || (Array.isArray(a.aliases) && a.aliases.some(same))));
  return hit ? hit.name : account;
};
// the message of a refused money request in the screen language (the server sends errorAr with its refusals)
export const moneyErrorText = (e: any, isAr: boolean) => (isAr && e && e.errorAr) ? e.errorAr : ((e && e.message) || (isAr ? 'تعذر الحفظ' : 'Failed'));
export const moneyAccountMissingText = (isAr: boolean) => isAr ? 'مرفوض: اختر الخزينة أو البنك الذي استلمت فيه الأموال أو دفعت منه' : 'Refused: choose the cash box or bank the money was received into or paid from';

export const useMoneyAccounts = (reloadKey?: number) => {
  const [list, setList] = useState<MoneyAccount[] | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  useEffect(() => {
    let alive = true;
    dataService.getMoneyAccounts().then(r => { if (alive) { setList(r.accounts || []); setCanEdit(Boolean(r.canEdit)); } }).catch(() => { if (alive) setList([]); });
    return () => { alive = false; };
  }, [reloadKey]);
  return { list, canEdit };
};

// The "received into / paid from" choice of a money form. Required by every form that uses it (the form refuses an empty choice).
export const MoneyAccountSelect: React.FC<{ value: string; onChange: (v: string) => void; testId?: string; allowUnassigned?: boolean; direction?: 'in' | 'out'; className?: string }> = ({ value, onChange, testId, allowUnassigned, direction, className }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const { list } = useMoneyAccounts();
  const label = direction === 'out' ? (isAr ? 'مدفوع من (خزينة / بنك)' : 'Paid from (cash box / bank)') : direction === 'in' ? (isAr ? 'مستلم في (خزينة / بنك)' : 'Received into (cash box / bank)') : (isAr ? 'حساب النقدية' : 'Money account');
  return (
    <div className="space-y-1.5">
      <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">{label} *</label>
      <select data-testid={testId || 'money-account-select'} value={value} onChange={e => onChange(e.target.value)}
        className={className || 'w-full p-3 border rounded-2xl bg-slate-50 text-sm font-bold outline-none focus:ring-4 focus:ring-blue-50 focus:bg-white'}>
        <option value="">{isAr ? '— اختر الخزينة أو البنك —' : '— choose cash box or bank —'}</option>
        {(list || []).filter(a => a.active !== false).map(a => <option key={a.id} value={a.id}>{moneyAccountName(a, isAr)} ({kindText(a.kind, isAr)})</option>)}
        {allowUnassigned && <option value="UNASSIGNED">{isAr ? 'غير محدد' : 'Unassigned'}</option>}
      </select>
    </div>
  );
};

// Settings: the money-account list. Admin edits; other roles see it read only. An account with movements is closed, never removed.
export const MoneyAccountsEditor: React.FC = () => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const [key, setKey] = useState(0);
  const { list, canEdit } = useMoneyAccounts(key);
  const [rows, setRows] = useState<MoneyAccount[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (list) setRows(list.map(a => ({ ...a }))); }, [list]);
  const set = (i: number, patch: Partial<MoneyAccount>) => setRows(rs => rs.map((r, j) => j === i ? { ...r, ...patch } : r));
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await dataService.saveMoneyAccounts(rows.map(r => ({ id: r.id || undefined, kind: r.kind, name: r.name, nameAr: r.nameAr, active: r.active !== false })));
      setMsg({ ok: true, text: isAr ? 'تم حفظ حسابات النقدية' : 'Money accounts saved' });
      setKey(k => k + 1);
    } catch (e: any) { setMsg({ ok: false, text: moneyErrorText(e, isAr) }); }
    finally { setBusy(false); }
  };
  const inp = 'w-full p-2 border rounded-xl bg-white text-sm font-bold';
  return (
    <div className="p-8 bg-gradient-to-r from-emerald-50 to-teal-50 rounded-[2.5rem] border border-emerald-100" data-testid="money-accounts-editor">
      <h4 className="text-xl font-black text-slate-700 uppercase tracking-tight">{isAr ? 'حسابات النقدية (الخزائن والبنوك)' : 'Money accounts (cash boxes and banks)'}</h4>
      <p className="text-xs text-slate-500 font-bold mb-4">{isAr ? 'كل عملية مالية تختار الخزينة أو البنك. مجموع حسابات النقدية يساوي النقدية / البنك دائماً. الحساب الذي عليه حركات يغلق ولا يحذف.' : 'Every money action names its cash box or bank. The money accounts always add up to Cash / Bank. An account with movements is closed, never removed.'}</p>
      <table className="w-full text-sm">
        <thead><tr className="text-[10px] uppercase text-slate-500">
          <th className="text-start p-1">{isAr ? 'الاسم (إنجليزي)' : 'Name'}</th><th className="text-start p-1">{isAr ? 'الاسم (عربي)' : 'Arabic name'}</th>
          <th className="text-start p-1">{isAr ? 'النوع' : 'Type'}</th><th className="text-start p-1">{isAr ? 'نشط' : 'Active'}</th></tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id || `new${i}`} data-testid={`money-account-row-${r.id || 'new' + i}`}>
              <td className="p-1">{canEdit ? <input className={inp} value={r.name} onChange={e => set(i, { name: e.target.value })} data-testid={`ma-name-${i}`} /> : r.name}</td>
              <td className="p-1" dir="rtl">{canEdit ? <input className={inp} value={r.nameAr || ''} onChange={e => set(i, { nameAr: e.target.value })} data-testid={`ma-namear-${i}`} /> : (r.nameAr || r.name)}</td>
              <td className="p-1">{canEdit ? (
                <select className={inp} value={r.kind} onChange={e => set(i, { kind: e.target.value })} data-testid={`ma-kind-${i}`}>
                  <option value="cash">{kindText('cash', isAr)}</option><option value="bank">{kindText('bank', isAr)}</option>
                </select>) : kindText(r.kind, isAr)}</td>
              <td className="p-1">{canEdit ? <input type="checkbox" checked={r.active !== false} onChange={e => set(i, { active: e.target.checked })} data-testid={`ma-active-${i}`} /> : (r.active !== false ? (isAr ? 'نعم' : 'yes') : (isAr ? 'مغلق' : 'closed'))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {canEdit && (
        <div className="flex gap-2 mt-4">
          <button data-testid="ma-add" onClick={() => setRows(rs => [...rs, { id: '', kind: 'bank', name: '', nameAr: '', active: true }])} className="px-4 py-2 rounded-xl bg-white border text-xs font-black">{isAr ? 'إضافة حساب نقدية' : 'Add money account'}</button>
          <button data-testid="ma-save" disabled={busy} onClick={save} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-black disabled:opacity-50">{isAr ? 'حفظ' : 'Save'}</button>
        </div>
      )}
      {msg && <div data-testid="ma-message" className={`mt-3 text-xs font-bold ${msg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{msg.text}</div>}
    </div>
  );
};

interface TrMove { date: string; day: string; amount: number; entered: number; paid: number; balance: number; source: string; description: string; ref: string; counterpart?: string }
interface TrAccount { id: string; kind: string; name: string; nameAr: string; active: boolean; currentBalance: number; openingBalance: number; entered: number; paid: number; closingBalance: number; movementCount: number; movements: TrMove[] }
interface TrReport { from: string; to: string; accounts: TrAccount[]; totals: { openingBalance: number; entered: number; paid: number; closingBalance: number }; cashBank: { openingBalance: number; entered: number; paid: number; closingBalance: number; currentBalance: number } }

const SOURCE_TEXT: Record<string, [string, string]> = {
  ORDER_PAYMENT: ['Customer payment', 'دفعة عميل'], PAYMENT_VOID: ['Payment voided', 'إلغاء دفعة'], CUSTOMER_ADVANCE: ['Customer advance', 'دفعة مقدمة من عميل'],
  CUSTOMER_REFUND: ['Customer refund', 'رد مبلغ لعميل'], LEDGER_ADDITION: ['Ledger entry (in)', 'قيد (وارد)'], LEDGER_COST: ['Ledger entry (out)', 'قيد (منصرف)'],
  SUPPLIER_PAYMENT: ['Supplier payment', 'دفعة مورد'], SUPPLIER_REFUND: ['Supplier refund', 'رد من مورد'], OPENING: ['Opening balance', 'رصيد افتتاحي'], MONEY_TRANSFER: ['Transfer', 'تحويل']
};

export const TreasuryBankView: React.FC<{ refreshKey?: number; companyName?: string; printedBy?: string; roles?: string[]; onOtherMove?: () => void }> = ({ onOtherMove, refreshKey, companyName, printedBy, roles }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const cur = isAr ? 'ج.م' : 'L.E.';
  const month = useMemo(() => currentMonthRange(), []);
  const [from, setFrom] = useState(month.from);
  const [to, setTo] = useState(month.to);
  const [applied, setApplied] = useState({ from: month.from, to: month.to });
  const [data, setData] = useState<TrReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [transfers, setTransfers] = useState<any[]>([]);
  const { list } = useMoneyAccounts(reload);
  const canTransfer = (roles || []).some(r => ['finance', 'admin'].includes(r));
  const [tf, setTf] = useState({ fromAccount: '', toAccount: '', amount: '', date: localToday(), reason: '' });
  const [tfMsg, setTfMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const rangeError = !from || !to ? (isAr ? 'اختر تاريخ البداية وتاريخ النهاية' : 'Choose a start and an end date')
    : from > to ? (isAr ? `تاريخ البداية ${from} بعد تاريخ النهاية ${to}` : `The start date ${from} is after the end date ${to}`) : null;
  const pending = from !== applied.from || to !== applied.to;
  const apply = () => { if (!rangeError) setApplied({ from, to }); };

  useEffect(() => {
    let alive = true;
    dataService.getTreasuryReport(applied.from, applied.to).then(r => { if (alive) { setData(r); setError(null); } }).catch(e => { if (alive) setError(moneyErrorText(e, isAr)); });
    dataService.getMoneyTransfers().then(r => { if (alive) setTransfers(Array.isArray(r) ? r : []); }).catch(() => { if (alive) setTransfers([]); });
    return () => { alive = false; };
  }, [applied, refreshKey, reload]);

  const nameOf = (id: string) => id === 'UNASSIGNED' ? (isAr ? 'غير محدد' : 'Unassigned') : moneyAccountName((list || []).find(a => a.id === id) || (data?.accounts || []).find(a => a.id === id), isAr) || id;
  const accName = (a: TrAccount) => isAr ? (a.nameAr || a.name) : a.name;
  const srcText = (s: string) => { const t = SOURCE_TEXT[s]; return t ? (isAr ? t[1] : t[0]) : s; };
  const moveText = (m: TrMove) => m.source === 'MONEY_TRANSFER' ? `${srcText(m.source)}: ${m.amount < 0 ? (isAr ? 'إلى ' : 'to ') : (isAr ? 'من ' : 'from ')}${nameOf(m.counterpart || '')} - ${m.description}` : `${srcText(m.source)} - ${m.description}`;
  const rangeText = data ? `${data.from} → ${data.to}` : `${applied.from} → ${applied.to}`;
  const title = isAr ? 'الخزينة والبنوك' : 'Treasury & Bank';
  const meta = (account?: string): ReportMeta => ({ company: companyName || 'Nexus ERP', title, account, range: rangeText, printedBy: printedBy || '', isAr });
  const listTable = (): ReportTable => ({
    sheetName: isAr ? 'حسابات النقدية' : 'Money accounts',
    columns: [{ label: isAr ? 'حساب النقدية' : 'Money account' }, { label: isAr ? 'النوع' : 'Type' }, { label: isAr ? 'رصيد أول الفترة' : 'Opening balance', align: 'end' },
      { label: isAr ? 'وارد' : 'In', align: 'end' }, { label: isAr ? 'منصرف' : 'Out', align: 'end' }, { label: isAr ? 'رصيد آخر الفترة' : 'Closing balance', align: 'end' }, { label: isAr ? 'عدد الحركات' : 'Movements', align: 'end', money: false }],
    rows: (data?.accounts || []).map(a => [accName(a) + (a.active ? '' : (isAr ? ' (مغلق)' : ' (closed)')), kindText(a.kind, isAr), a.openingBalance, a.entered, a.paid, a.closingBalance, a.movementCount]),
    footer: data ? [[isAr ? 'مجموع حسابات النقدية' : 'Total of money accounts', '', data.totals.openingBalance, data.totals.entered, data.totals.paid, data.totals.closingBalance, ''],
      [isAr ? 'النقدية / البنك (حالة الحسابات)' : 'Cash / Bank (Account Status)', '', data.cashBank.openingBalance, data.cashBank.entered, data.cashBank.paid, data.cashBank.closingBalance, '']] : undefined,
    emptyText: isAr ? 'لا توجد حسابات نقدية' : 'No money accounts'
  });
  // ERP-TREASURY-OPENROW-DATE: the opening balance row carries the range start day (not the first movement day)
  const accTable = (a: TrAccount): ReportTable => ({
    sheetName: (isAr ? 'كشف ' : 'Statement ') + accName(a).slice(0, 20),
    columns: [{ label: isAr ? 'التاريخ' : 'Date' }, { label: isAr ? 'البيان' : 'Description' }, { label: isAr ? 'وارد' : 'In', align: 'end' }, { label: isAr ? 'منصرف' : 'Out', align: 'end' }, { label: isAr ? 'الرصيد' : 'Balance', align: 'end' }],
    rows: [[(data?.from || applied.from || (a.movements.length ? a.movements[0].day : '')), isAr ? 'رصيد أول الفترة' : 'Opening balance', '', '', a.openingBalance], ...a.movements.map(m => [m.day, moveText(m), m.entered || '', m.paid || '', m.balance])],
    footer: [[isAr ? 'الإجمالي' : 'Total', '', a.entered, a.paid, a.closingBalance]],
    emptyText: isAr ? 'لا توجد حركات' : 'No movements'
  });
  const printList = () => printReport(meta(), [listTable()]);
  const excelList = () => exportReportExcel(`treasury_bank_${fileStamp(rangeText)}.xlsx`, meta(), [listTable(), ...(data?.accounts || []).filter(a => a.movementCount).map(accTable)]);
  const printAccount = (a: TrAccount) => printReport(meta(accName(a)), [accTable(a)]);
  // r52-xls: the per-account Excel next to the per-account Print: the same statement table, the same range
  const excelAccount = (a: TrAccount) => exportReportExcel(`treasury_account_${fileStamp(accName(a))}_${fileStamp(rangeText)}.xlsx`, meta(accName(a)), [accTable(a)]);

  const submitTransfer = async () => {
    setTfMsg(null);
    const n = Number(tf.amount);
    if (!tf.fromAccount || !tf.toAccount) { setTfMsg({ ok: false, text: isAr ? 'مرفوض: اختر حساب النقدية المحول منه والحساب المحول إليه' : 'Refused: choose the money account the money leaves and the one it goes to' }); return; }
    if (!tf.amount.trim() || !Number.isFinite(n) || n <= 0) { setTfMsg({ ok: false, text: isAr ? 'مرفوض: أدخل مبلغاً موجباً' : 'Refused: enter a positive amount' }); return; }
    setBusy(true);
    try {
      await dataService.createMoneyTransfer({ fromAccount: tf.fromAccount, toAccount: tf.toAccount, amount: n, date: tf.date, reason: tf.reason });
      setTfMsg({ ok: true, text: isAr ? `تم التحويل: ${fmt(n)} ${cur} من ${nameOf(tf.fromAccount)} إلى ${nameOf(tf.toAccount)}` : `Transferred ${fmt(n)} ${cur} from ${nameOf(tf.fromAccount)} to ${nameOf(tf.toAccount)}` });
      setTf({ fromAccount: '', toAccount: '', amount: '', date: localToday(), reason: '' });
      setReload(k => k + 1);
    } catch (e: any) { setTfMsg({ ok: false, text: moneyErrorText(e, isAr) }); }
    finally { setBusy(false); }
  };

  const money = (n: number) => <span className={n < 0 ? 'text-rose-600' : 'text-slate-800'}>{fmt(n)} {cur}</span>;
  const btn = 'px-4 py-2 rounded-xl text-xs font-black';
  const inp = 'w-full p-3 border rounded-2xl bg-slate-50 text-sm font-bold';
  return (
    <div className="space-y-6" data-testid="treasury-bank-view" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-end gap-3">
        <div><label className="block text-[10px] font-black text-slate-500 uppercase">{isAr ? 'من' : 'From'}</label>
          <input type="date" data-testid="tb-from" value={from} onChange={e => setFrom(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') apply(); }} className="p-2 border rounded-xl text-sm font-bold" /></div>
        <div><label className="block text-[10px] font-black text-slate-500 uppercase">{isAr ? 'إلى' : 'To'}</label>
          <input type="date" data-testid="tb-to" value={to} onChange={e => setTo(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') apply(); }} className="p-2 border rounded-xl text-sm font-bold" /></div>
        <button data-testid="tb-apply" disabled={Boolean(rangeError) || !pending} onClick={apply} className={`${btn} bg-blue-600 text-white disabled:opacity-40`}>{isAr ? 'تطبيق' : 'Apply'}</button>
        <button data-testid="tb-this-month" onClick={() => { setFrom(month.from); setTo(month.to); setApplied({ from: month.from, to: month.to }); }} className={`${btn} bg-white border`}>{isAr ? 'هذا الشهر' : 'This month'}</button>
        <button data-testid="tb-print" disabled={!data} onClick={printList} className={`${btn} bg-slate-900 text-white disabled:opacity-40`}><i className="fa-solid fa-print"></i> {isAr ? 'طباعة' : 'Print'}</button>
        <button data-testid="tb-excel" disabled={!data} onClick={excelList} className={`${btn} bg-emerald-600 text-white disabled:opacity-40`}><i className="fa-solid fa-file-excel"></i> Excel</button>
        {rangeError && <span className="text-xs font-bold text-rose-600" data-testid="tb-range-error">{rangeError}</span>}
      </div>
      {error && <div className="text-sm font-bold text-rose-600" data-testid="tb-error">{error}</div>}
      <div className="overflow-x-auto bg-white rounded-3xl border">
        <table className="w-full text-sm" data-testid="tb-table">
          <thead><tr className="text-[10px] uppercase text-slate-500 border-b">
            <th className="p-3 text-start">{isAr ? 'حساب النقدية' : 'Money account'}</th><th className="p-3 text-start">{isAr ? 'النوع' : 'Type'}</th>
            <th className="p-3 text-end">{isAr ? 'رصيد أول الفترة' : 'Opening balance'}</th><th className="p-3 text-end">{isAr ? 'وارد' : 'In'}</th>
            <th className="p-3 text-end">{isAr ? 'منصرف' : 'Out'}</th><th className="p-3 text-end">{isAr ? 'رصيد آخر الفترة' : 'Closing balance'}</th><th className="p-3 text-end">{isAr ? 'الحركات' : 'Movements'}</th><th></th></tr></thead>
          <tbody>
            {(data?.accounts || []).map(a => (
              <React.Fragment key={a.id}>
                <tr className="border-b hover:bg-slate-50 cursor-pointer" data-testid={`tb-row-${a.id}`} onClick={() => setOpen(open === a.id ? null : a.id)}>
                  <td className="p-3 font-bold">{accName(a)}{a.active ? '' : (isAr ? ' (مغلق)' : ' (closed)')}</td><td className="p-3">{kindText(a.kind, isAr)}</td>
                  <td className="p-3 text-end" data-testid={`tb-open-${a.id}`}>{money(a.openingBalance)}</td><td className="p-3 text-end" data-testid={`tb-in-${a.id}`}>{money(a.entered)}</td>
                  <td className="p-3 text-end" data-testid={`tb-out-${a.id}`}>{money(a.paid)}</td><td className="p-3 text-end font-black" data-testid={`tb-close-${a.id}`}>{money(a.closingBalance)}</td>
                  <td className="p-3 text-end">{a.movementCount}</td>
                  <td className="p-3 whitespace-nowrap"><button data-testid={`tb-print-${a.id}`} onClick={e => { e.stopPropagation(); printAccount(a); }} className={`${btn} bg-slate-900 text-white`}><i className="fa-solid fa-print"></i></button> <button data-testid={`tb-excel-${a.id}`} title="Excel" aria-label={isAr ? 'تصدير كشف الحساب إلى Excel' : 'Export this account to Excel'} onClick={e => { e.stopPropagation(); excelAccount(a); }} className={`${btn} bg-emerald-600 text-white`}><i className="fa-solid fa-file-excel"></i></button></td>
                </tr>
                {open === a.id && (
                  <tr><td colSpan={8} className="p-3 bg-slate-50">
                    <table className="w-full text-xs" data-testid={`tb-moves-${a.id}`}>
                      <thead><tr className="text-slate-500"><th className="p-1 text-start">{isAr ? 'التاريخ' : 'Date'}</th><th className="p-1 text-start">{isAr ? 'البيان' : 'Description'}</th><th className="p-1 text-end">{isAr ? 'وارد' : 'In'}</th><th className="p-1 text-end">{isAr ? 'منصرف' : 'Out'}</th><th className="p-1 text-end">{isAr ? 'الرصيد' : 'Balance'}</th></tr></thead>
                      <tbody>
                        {a.movements.length === 0 && <tr><td colSpan={5} className="p-1 text-slate-400">{isAr ? 'لا توجد حركات في الفترة' : 'No movements in the range'}</td></tr>}
                        {a.movements.map((m, i) => <tr key={i}><td className="p-1">{m.day}</td><td className="p-1">{moveText(m)}</td><td className="p-1 text-end">{m.entered ? fmt(m.entered) : ''}</td><td className="p-1 text-end">{m.paid ? fmt(m.paid) : ''}</td><td className="p-1 text-end">{fmt(m.balance)}</td></tr>)}
                      </tbody>
                    </table>
                  </td></tr>
                )}
              </React.Fragment>
            ))}
          </tbody>
          {data && (
            <tfoot>
              <tr className="border-t font-black" data-testid="tb-total"><td className="p-3" colSpan={2}>{isAr ? 'مجموع حسابات النقدية' : 'Total of money accounts'}</td>
                <td className="p-3 text-end">{money(data.totals.openingBalance)}</td><td className="p-3 text-end">{money(data.totals.entered)}</td><td className="p-3 text-end">{money(data.totals.paid)}</td><td className="p-3 text-end">{money(data.totals.closingBalance)}</td><td colSpan={2}></td></tr>
              <tr className="text-slate-500 font-bold" data-testid="tb-cashbank"><td className="p-3" colSpan={2}>{isAr ? 'النقدية / البنك (حالة الحسابات، بدون التحويلات الداخلية)' : 'Cash / Bank (Account Status, without internal transfers)'}</td>
                <td className="p-3 text-end">{money(data.cashBank.openingBalance)}</td><td className="p-3 text-end">{money(data.cashBank.entered)}</td><td className="p-3 text-end">{money(data.cashBank.paid)}</td><td className="p-3 text-end">{money(data.cashBank.closingBalance)}</td><td colSpan={2}></td></tr>
            </tfoot>
          )}
        </table>
      </div>
      {canTransfer && (
        <div className="p-6 bg-white rounded-3xl border space-y-3" data-testid="tb-transfer-form">
          <h4 className="font-black text-slate-700">{isAr ? 'تحويل بين حسابات النقدية' : 'Transfer between money accounts'}</h4>
          <p className="text-xs text-slate-500">{isAr ? 'مثال: إيداع نقدية الخزينة في البنك. لا يغير رصيد النقدية / البنك ولا أي محفظة.' : 'E.g. cash from the treasury deposited in the bank. Cash / Bank and every wallet stay unchanged.'}</p>
          <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
            <div><label className="text-[10px] font-black text-slate-500 uppercase">{isAr ? 'من' : 'From'} *</label>
              <select data-testid="tb-tf-from" value={tf.fromAccount} onChange={e => setTf({ ...tf, fromAccount: e.target.value })} className={inp}>
                <option value="">{isAr ? '— اختر —' : '— choose —'}</option>
                {(list || []).map(a => <option key={a.id} value={a.id}>{moneyAccountName(a, isAr)}{a.active === false ? (isAr ? ' (مغلق)' : ' (closed)') : ''}</option>)}
                <option value="UNASSIGNED">{isAr ? 'غير محدد' : 'Unassigned'}</option>
              </select></div>
            <div><label className="text-[10px] font-black text-slate-500 uppercase">{isAr ? 'إلى' : 'To'} *</label>
              <select data-testid="tb-tf-to" value={tf.toAccount} onChange={e => setTf({ ...tf, toAccount: e.target.value })} className={inp}>
                <option value="">{isAr ? '— اختر —' : '— choose —'}</option>
                {(list || []).filter(a => a.active !== false).map(a => <option key={a.id} value={a.id}>{moneyAccountName(a, isAr)}</option>)}
              </select></div>
            <div><label className="text-[10px] font-black text-slate-500 uppercase">{isAr ? 'المبلغ' : 'Amount'} *</label>
              <input data-testid="tb-tf-amount" value={tf.amount} onChange={e => setTf({ ...tf, amount: e.target.value })} className={inp} inputMode="numeric" /></div>
            <div><label className="text-[10px] font-black text-slate-500 uppercase">{isAr ? 'التاريخ' : 'Date'} *</label>
              <input type="date" data-testid="tb-tf-date" value={tf.date} max={localToday()} onChange={e => setTf({ ...tf, date: e.target.value })} className={inp} /></div>
            <div><label className="text-[10px] font-black text-slate-500 uppercase">{isAr ? 'السبب' : 'Reason'} *</label>
              <input data-testid="tb-tf-reason" value={tf.reason} onChange={e => setTf({ ...tf, reason: e.target.value })} className={inp} /></div>
          </div>
          <button data-testid="tb-tf-submit" disabled={busy} onClick={submitTransfer} className={`${btn} bg-blue-600 text-white disabled:opacity-40`}>{isAr ? 'تحويل' : 'Transfer'}</button>
          {tfMsg && <div data-testid="tb-tf-message" className={`text-xs font-bold ${tfMsg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{tfMsg.text}</div>}
          {onOtherMove && (
            <div className="pt-2 border-t flex flex-wrap items-center gap-3">
              <span className="text-xs text-slate-500">{isAr ? 'من أو إلى أي حساب آخر: عميل (المحفظة العامة، مشروع، أمر شراء)، مورد، أو حساب أستاذ:' : 'From or to any other account: a customer (general wallet, project, PO), a supplier or a ledger account:'}</span>
              <button data-testid="tb-other-move" onClick={onOtherMove} className={`${btn} bg-slate-900 text-white`}>{isAr ? 'حركة أموال - كل الحسابات' : 'Money movement - all accounts'}</button>
            </div>
          )}
        </div>
      )}
      <div className="p-6 bg-white rounded-3xl border">
        <h4 className="font-black text-slate-700 mb-2">{isAr ? 'التحويلات بين حسابات النقدية' : 'Transfers between money accounts'}</h4>
        <table className="w-full text-xs" data-testid="tb-transfers">
          <thead><tr className="text-slate-500"><th className="p-1 text-start">{isAr ? 'التاريخ' : 'Date'}</th><th className="p-1 text-start">{isAr ? 'من' : 'From'}</th><th className="p-1 text-start">{isAr ? 'إلى' : 'To'}</th><th className="p-1 text-end">{isAr ? 'المبلغ' : 'Amount'}</th><th className="p-1 text-start">{isAr ? 'السبب' : 'Reason'}</th><th className="p-1 text-start">{isAr ? 'المستخدم' : 'User'}</th></tr></thead>
          <tbody>
            {transfers.length === 0 && <tr><td colSpan={6} className="p-1 text-slate-400">{isAr ? 'لا توجد تحويلات' : 'No transfers'}</td></tr>}
            {transfers.map(t => <tr key={t.id}><td className="p-1">{String(t.date || '').slice(0, 10)}</td><td className="p-1">{nameOf(t.fromAccount)}</td><td className="p-1">{nameOf(t.toAccount)}</td><td className="p-1 text-end">{fmt(t.amount)}</td><td className="p-1">{t.reason}</td><td className="p-1">{t.user}</td></tr>)}
          </tbody>
        </table>
      </div>
    </div>
  );
};
