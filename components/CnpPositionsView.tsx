// R47 WP4 (design erp-cnp-design.md 3.5): Finance > CnP positions. Income, Expense and Net of every CnP (Cost & Profit) account in
// a date range, plus the Unallocated remainder and the Total, with a drill-down of each account's entries, print and Excel.
// Read only: the figures are the server's (GET /api/v1/finance/cnp/positions and /entries); this screen only shows, filters and
// prints them. Mounted by the Finance module (WP3) as tab 'cnp'; visible to finance, management and admin (the server checks).
import React, { useEffect, useMemo, useState } from 'react';
import { dataService } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import { canonName } from '../shared/accountMoves';
import { printReport, exportReportExcel, ReportMeta, ReportTable, fileStamp } from '../utils/reportExport';
import type { CnpPositions, CnpPositionRow, CnpEntryRow } from '../types';

export const CNP_UNALLOCATED_ID = 'UNALLOCATED';
const fmt = (n: number) => (Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rr2 = (x: number) => Math.round((Number(x) + Number.EPSILON) * 100) / 100;
const localToday = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
export const cnpMonthRange = (today: string = localToday()) => {
  const [y, m] = today.split('-').map(Number);
  return { from: `${today.slice(0, 7)}-01`, to: `${today.slice(0, 7)}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}` };
};
// kind as plain text (string, so later kinds such as PARTY of amendment A2 show too)
export const cnpKindText = (k: string, isAr: boolean) => {
  const m: Record<string, [string, string]> = { CUSTOM: ['Custom', 'مخصص'], ORDER: ['Order', 'أمر شراء'], PROJECT: ['Project', 'مشروع'], PARTY: ['Customer / supplier', 'عميل / مورد'] };
  const v = m[String(k || '').toUpperCase()];
  return v ? (isAr ? v[1] : v[0]) : String(k || '');
};
export const cnpRowName = (r: { name: string; nameAr?: string }, isAr: boolean) => isAr ? (r.nameAr || r.name) : r.name;
// search by any part of the English or Arabic name or the kind
export const filterCnpRows = (rows: CnpPositionRow[], search: string): CnpPositionRow[] => {
  const q = canonName(search);
  if (!q) return rows || [];
  return (rows || []).filter(r => [r.name, r.nameAr, cnpKindText(r.kind, false), cnpKindText(r.kind, true)].some(v => canonName(v).includes(q)));
};
// the plain sum of the rows shown (used only when a search hides some rows; the Total line is always the server's)
export const sumCnpRows = (rows: { income: number; expense: number; net: number; count: number }[]) => ({
  income: rr2(rows.reduce((s, r) => s + (Number(r.income) || 0), 0)),
  expense: rr2(rows.reduce((s, r) => s + (Number(r.expense) || 0), 0)),
  net: rr2(rows.reduce((s, r) => s + (Number(r.net) || 0), 0)),
  count: rows.reduce((s, r) => s + (Number(r.count) || 0), 0),
});
// R47 fix1: the drill-down total of one CnP account, the same way the server builds its positions row (shared/cnp.js
// computeCnpPositions): income = counted amounts of the INCOME entries, expense = counted amounts of the EXPENSE entries,
// net = income - expense. Adding every counted amount together mixed the two natures (Income 400 + Expense 300 showed 700).
export const sumCnpEntries = (list: { nature: string; signed: number }[]) => {
  const income = rr2((list || []).filter(e => e.nature === 'INCOME').reduce((s, e) => s + (Number(e.signed) || 0), 0));
  const expense = rr2((list || []).filter(e => e.nature !== 'INCOME').reduce((s, e) => s + (Number(e.signed) || 0), 0));
  return { income, expense, net: rr2(income - expense), count: (list || []).length };
};
const natureText = (n: string, isAr: boolean) => n === 'INCOME' ? (isAr ? 'إيراد' : 'Income') : n === 'EXPENSE' ? (isAr ? 'مصروف' : 'Expense') : String(n || '');
const errText = (e: any, isAr: boolean) => (isAr && e && e.errorAr) ? e.errorAr : ((e && e.message) || (isAr ? 'تعذر التحميل' : 'Failed to load'));

export const CnpPositionsView: React.FC<{ refreshKey?: number; companyName?: string; printedBy?: string }> = ({ refreshKey, companyName, printedBy }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const cur = isAr ? 'ج.م' : 'L.E.';
  const month = useMemo(() => cnpMonthRange(), []);
  const [from, setFrom] = useState(month.from);
  const [to, setTo] = useState(month.to);
  const [applied, setApplied] = useState<{ from: string; to: string }>({ from: month.from, to: month.to });
  const [includeInactive, setIncludeInactive] = useState(false);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<CnpPositions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [entries, setEntries] = useState<{ cnpId: string; rows: CnpEntryRow[] } | null>(null);
  const [entriesError, setEntriesError] = useState<string | null>(null);
  const [entriesLoading, setEntriesLoading] = useState(false);

  const rangeError = !from || !to
    ? (isAr ? 'اختر تاريخ البداية وتاريخ النهاية' : 'Choose a start and an end date')
    : from > to ? (isAr ? `تاريخ البداية ${from} بعد تاريخ النهاية ${to}` : `The start date ${from} is after the end date ${to}`) : null;
  const pending = from !== applied.from || to !== applied.to;
  const applyRange = () => { if (!rangeError) setApplied({ from, to }); };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    dataService.getCnpPositions(applied.from, applied.to, includeInactive)
      .then(r => { if (alive) { setData(r); setError(null); } })
      .catch(e => { if (alive) { setData(null); setError(errText(e, isAr)); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [applied, includeInactive, refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // the open drill-down follows the applied range; it is closed when the range or the include-disabled choice changes.
  // R47 integration: not on refreshKey - the Finance tab passes the app's 5-second poll key, which closed the drill-down every 5 s.
  useEffect(() => { setOpen(null); setEntries(null); setEntriesError(null); }, [applied, includeInactive]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setEntriesLoading(true); setEntriesError(null);
    dataService.getCnpEntries(applied.from, applied.to, open)
      .then(r => { if (alive) setEntries({ cnpId: open, rows: r.rows || [] }); })
      .catch(e => { if (alive) { setEntries(null); setEntriesError(errText(e, isAr)); } })
      .finally(() => { if (alive) setEntriesLoading(false); });
    return () => { alive = false; };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = data?.rows || [];
  const shown = useMemo(() => filterCnpRows(rows, search), [rows, search]);
  const hidden = rows.length - shown.length;
  const shownSum = useMemo(() => sumCnpRows(shown), [shown]);
  const un = data?.unallocated || { income: 0, expense: 0, net: 0, count: 0 };
  const tot = data?.totals || { income: 0, expense: 0, net: 0 };
  // R47 integration: the server Total also counts disabled accounts the list hides (include disabled unticked), so the empty text
  // shows only when the Total is zero too; otherwise the table keeps the Total line with the server figure.
  const isEmpty = !!data && rows.length === 0 && !(Number(un.count) || 0)
    && !(Math.abs(Number(tot.income) || 0) > 0.004 || Math.abs(Number(tot.expense) || 0) > 0.004);
  const unLabel = isAr ? 'غير مخصص' : 'Unallocated';
  const totalLabel = isAr ? 'الإجمالي' : 'Total';
  const shownLabel = isAr ? `مجموع الحسابات المعروضة (${shown.length})` : `Sum of the accounts shown (${shown.length})`;
  const nameOf = (id: string) => id === CNP_UNALLOCATED_ID ? unLabel : (() => { const r = rows.find(x => x.cnpId === id); return r ? cnpRowName(r, isAr) : id; })();

  // print and Excel: the screen figures, same header style as Account Status
  const rangeText = data ? `${data.from} → ${data.to}` : `${applied.from} → ${applied.to}`;
  const listTitle = isAr ? 'مراكز التكلفة والربح' : 'CnP positions';
  const entriesTitle = isAr ? 'قيود حساب التكلفة والربح' : 'CnP account entries';
  const metaFor = (title: string, account?: string): ReportMeta => ({ company: companyName || 'Nexus ERP', title, account, range: rangeText, printedBy: printedBy || '', isAr });
  const listTable = (): ReportTable => {
    const footer: (string | number | null)[][] = [];
    if (hidden > 0) footer.push([shownLabel, '', shownSum.income, shownSum.expense, shownSum.net, shownSum.count]);
    footer.push([unLabel, '', un.income, un.expense, un.net, un.count]);
    footer.push([totalLabel, '', tot.income, tot.expense, tot.net, null]);
    return {
      sheetName: isAr ? 'المراكز' : 'Positions',
      columns: [{ label: isAr ? 'حساب التكلفة والربح' : 'CnP account' }, { label: isAr ? 'النوع' : 'Kind' }, { label: isAr ? 'إيراد' : 'Income', align: 'end' },
        { label: isAr ? 'مصروف' : 'Expense', align: 'end' }, { label: isAr ? 'الصافي' : 'Net', align: 'end' }, { label: isAr ? 'عدد القيود' : 'Entries', align: 'end', money: false }],
      rows: shown.map(r => [cnpRowName(r, isAr) + (r.active === false ? (isAr ? ' (موقوف)' : ' (disabled)') : ''), cnpKindText(r.kind, isAr), r.income, r.expense, r.net, r.count]),
      footer,
      emptyText: isAr ? 'لا توجد حسابات مطابقة' : 'No matching CnP accounts',
    };
  };
  const entryColumns = [{ label: isAr ? 'التاريخ' : 'Date' }, { label: isAr ? 'البيان' : 'Description' }, { label: isAr ? 'الدافع' : 'Payer' }, { label: isAr ? 'المستلم' : 'Receiver' },
    { label: isAr ? 'الطبيعة' : 'Nature' }, { label: isAr ? 'مبلغ القيد' : 'Entry amount', align: 'end' as const }, { label: isAr ? 'المبلغ المحسوب' : 'Counted', align: 'end' as const },
    { label: isAr ? 'المصدر' : 'Source', money: false }];
  const entryCells = (e: CnpEntryRow) => [String(e.date || '').slice(0, 10), e.description, e.payerLabel, e.receiverLabel, natureText(e.nature, isAr), e.amount, e.signed, e.derived ? (isAr ? 'مشتق (من الأمر)' : 'derived (from order)') : (isAr ? 'صريح' : 'explicit')];
  // drill-down footer (screen, print and Excel): income total, expense total and the net, which equals the positions row's Net
  const entryTotals = (list: CnpEntryRow[]) => {
    const t = sumCnpEntries(list);
    return [
      { key: 'income', label: isAr ? 'إجمالي الإيراد' : 'Income total', value: t.income },
      { key: 'expense', label: isAr ? 'إجمالي المصروف' : 'Expense total', value: t.expense },
      { key: 'net', label: isAr ? `الصافي (${t.count} قيد)` : `Net (${t.count} entries)`, value: t.net },
    ];
  };
  const entriesTable = (id: string, list: CnpEntryRow[]): ReportTable => ({
    sheetName: nameOf(id), columns: entryColumns, rows: list.map(entryCells),
    footer: list.length ? entryTotals(list).map(t => [t.label, '', '', '', '', null, t.value, '']) : [],
    emptyText: isAr ? 'لا توجد قيود في هذه الفترة' : 'No entries in this range',
  });
  const printList = () => printReport({ ...metaFor(listTitle), landscape: false }, [listTable()]);
  const excelList = () => {
    const tables = [listTable()];
    if (entries && open && entries.cnpId === open) tables.push(entriesTable(open, entries.rows));
    exportReportExcel(`cnp-positions_${fileStamp(rangeText)}.xlsx`, metaFor(listTitle), tables);
  };
  const printEntries = () => { if (entries && open) printReport({ ...metaFor(entriesTitle, nameOf(open)), landscape: true }, [entriesTable(open, entries.rows)]); };
  const excelEntries = () => { if (entries && open) exportReportExcel(`cnp-entries_${fileStamp(nameOf(open))}_${fileStamp(rangeText)}.xlsx`, metaFor(entriesTitle, nameOf(open)), [entriesTable(open, entries.rows)]); };

  const money = (n: number, cls = 'text-slate-800') => <span className={Number(n) < 0 ? 'text-rose-600' : cls}>{fmt(n)} {cur}</span>;
  const toggleOpen = (id: string) => setOpen(o => o === id ? null : id);
  const actBtn = 'px-5 py-3 min-h-[44px] rounded-2xl text-[10px] font-black uppercase tracking-widest transition-all inline-flex items-center justify-center gap-2 shrink-0 disabled:opacity-40';
  const dateInput = (value: string, onChange: (v: string) => void, label: string, testid: string) => (
    <label className="flex flex-col gap-1 min-w-0">
      <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest ms-1">{label}</span>
      <input type="date" value={value} onChange={e => onChange(e.target.value)} data-testid={testid}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); applyRange(); } }}
        className="w-full sm:w-44 px-4 py-3 min-h-[44px] bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold transition-all shadow-sm text-sm" />
    </label>
  );

  const Drill: React.FC<{ id: string }> = ({ id }) => (
    <tr data-testid={`cnp-pos-drill-${id}`}><td colSpan={6} className="px-4 py-4 bg-slate-50/60">
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{entriesTitle}: {nameOf(id)}</span>
        <span className="flex-1"></span>
        <button onClick={printEntries} disabled={!entries || entriesLoading} data-testid="cnp-pos-print-entries" className={`${actBtn} !px-4 !py-2 !min-h-[36px] bg-slate-900 text-white`}><i className="fa-solid fa-print"></i> {isAr ? 'طباعة القيود' : 'Print entries'}</button>
        <button onClick={excelEntries} disabled={!entries || entriesLoading} data-testid="cnp-pos-excel-entries" className={`${actBtn} !px-4 !py-2 !min-h-[36px] bg-emerald-600 text-white`}><i className="fa-solid fa-file-excel"></i> Excel</button>
      </div>
      {entriesLoading ? <div className="text-xs font-bold text-slate-400"><i className="fa-solid fa-spinner fa-spin"></i></div>
        : entriesError ? <div className="text-xs font-bold text-rose-600" data-testid="cnp-pos-entries-error">{entriesError}</div>
        : !entries || entries.rows.length === 0 ? <div className="text-[10px] font-bold text-slate-400 italic uppercase" data-testid="cnp-pos-entries-empty">{isAr ? 'لا توجد قيود في هذه الفترة' : 'No entries in this range'}</div>
        : (
          <div className="overflow-x-auto rounded-2xl border border-slate-100 bg-white">
            <table className="w-full text-start min-w-[820px] text-xs" dir={isAr ? 'rtl' : 'ltr'} data-testid="cnp-pos-entries">
              <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest"><tr>
                {entryColumns.map((c, i) => <th key={i} className={`px-3 py-2 ${c.align === 'end' ? 'text-end' : 'text-start'}`}>{c.label}</th>)}
              </tr></thead>
              <tbody>
                {entries.rows.map((e, i) => (
                  <tr key={`${e.eventId}-${i}`} className="border-t" data-testid={`cnp-pos-entry-${i}`}>
                    <td className="px-3 py-2 whitespace-nowrap">{String(e.date || '').slice(0, 10)}</td>
                    <td className="px-3 py-2 break-words">{e.description}</td>
                    <td className="px-3 py-2">{e.payerLabel}</td>
                    <td className="px-3 py-2">{e.receiverLabel}</td>
                    <td className="px-3 py-2"><span className={`px-2 py-0.5 rounded-lg font-black ${e.nature === 'INCOME' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>{natureText(e.nature, isAr)}</span></td>
                    <td className="px-3 py-2 text-end whitespace-nowrap">{fmt(e.amount)}</td>
                    <td className="px-3 py-2 text-end whitespace-nowrap font-black">{money(e.signed)}</td>
                    <td className={`px-3 py-2 ${e.derived ? 'italic text-slate-400' : ''}`}>{e.derived ? (isAr ? 'مشتق (من الأمر)' : 'derived (from order)') : (isAr ? 'صريح' : 'explicit')}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t-2 border-slate-200" data-testid="cnp-pos-entries-total">
                {entryTotals(entries.rows).map(t => (
                  <tr key={t.key} className={t.key === 'net' ? 'bg-slate-50' : ''} data-testid={`cnp-pos-entries-total-${t.key}`}>
                    <td colSpan={6} className="px-3 py-2 text-[10px] font-black uppercase tracking-widest text-slate-500">{t.label}</td>
                    <td className="px-3 py-2 text-end whitespace-nowrap font-black">{money(t.value)}</td>
                    <td></td>
                  </tr>
                ))}
              </tfoot>
            </table>
          </div>
        )}
    </td></tr>
  );

  const numCells = (r: { income: number; expense: number; net: number }, bold = false) => (<>
    <td className={`px-4 py-3 text-end whitespace-nowrap ${bold ? 'font-black' : 'font-bold'}`}>{money(r.income, 'text-emerald-700')}</td>
    <td className={`px-4 py-3 text-end whitespace-nowrap ${bold ? 'font-black' : 'font-bold'}`}>{money(r.expense, 'text-slate-700')}</td>
    <td className={`px-4 py-3 text-end whitespace-nowrap ${bold ? 'font-black' : 'font-bold'}`}>{money(r.net)}</td>
  </>);

  return (
    <div className="space-y-8 animate-in fade-in duration-500" data-testid="cnp-positions-view" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="bg-white p-6 md:p-8 rounded-[2.5rem] border border-slate-200 shadow-sm space-y-6">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-violet-50 text-violet-600 flex items-center justify-center text-xl shrink-0"><i className="fa-solid fa-chart-pie"></i></div>
          <div className="min-w-0">
            <h3 className="text-lg font-black text-slate-800 uppercase tracking-tight">{listTitle}</h3>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">{isAr
              ? 'الإيراد والمصروف والصافي لكل حساب تكلفة وربح في الفترة المختارة (للتحليل فقط، لا يغير أي رصيد)'
              : 'Income, expense and net of every CnP account in the chosen date range (analysis only; it changes no balance)'}</p>
          </div>
        </div>
        <div className="flex flex-col md:flex-row md:items-end gap-3 md:gap-4 flex-wrap">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
            {dateInput(from, setFrom, isAr ? 'من' : 'From', 'cnp-pos-from')}
            {dateInput(to, setTo, isAr ? 'إلى' : 'To', 'cnp-pos-to')}
          </div>
          <button onClick={applyRange} disabled={!!rangeError} aria-disabled={!!rangeError} data-testid="cnp-pos-apply"
            className={`${actBtn} ${rangeError ? 'bg-slate-100 text-slate-300 cursor-not-allowed' : pending ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-lg ring-4 ring-blue-100' : 'bg-blue-600 text-white hover:bg-blue-700 shadow-sm'}`}>
            <i className={`fa-solid ${loading ? 'fa-spinner fa-spin' : 'fa-check'}`}></i> {isAr ? 'تطبيق' : 'Apply'}
          </button>
          <button onClick={() => { setFrom(month.from); setTo(month.to); setApplied({ from: month.from, to: month.to }); }} data-testid="cnp-pos-month" className={`${actBtn} bg-slate-100 text-slate-600 hover:bg-slate-200`}>
            <i className="fa-solid fa-calendar-day"></i> {isAr ? 'الشهر الحالي' : 'This month'}
          </button>
          <button onClick={printList} disabled={!data} data-testid="cnp-pos-print" className={`${actBtn} bg-slate-900 text-white hover:bg-black`}><i className="fa-solid fa-print"></i> {isAr ? 'طباعة' : 'Print'}</button>
          <button onClick={excelList} disabled={!data} data-testid="cnp-pos-excel" className={`${actBtn} bg-emerald-600 text-white hover:bg-emerald-700`}><i className="fa-solid fa-file-excel"></i> Excel</button>
          <label className="inline-flex items-center gap-2 text-[11px] font-black text-slate-500 shrink-0 min-h-[44px]">
            <input type="checkbox" checked={includeInactive} onChange={e => setIncludeInactive(e.target.checked)} data-testid="cnp-pos-include-disabled" />
            {isAr ? 'إظهار الحسابات الموقوفة' : 'Include disabled accounts'}
          </label>
          <div className="md:ms-auto w-full md:w-80">
            <input type="text" data-testid="cnp-pos-search" value={search} onChange={e => setSearch(e.target.value)}
              placeholder={isAr ? 'ابحث بأي جزء من اسم الحساب...' : 'Search any part of the account name...'}
              className="w-full px-5 py-3 bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold transition-all shadow-sm" />
          </div>
        </div>
        {rangeError && <div className="text-xs font-bold text-rose-600" data-testid="cnp-pos-range-error">{rangeError}</div>}
        {pending && !rangeError && <div className="text-[11px] font-bold text-blue-600" data-testid="cnp-pos-pending">{isAr ? `القائمة معروضة للفترة ${applied.from} → ${applied.to}؛ اضغط تطبيق` : `The list shows ${applied.from} → ${applied.to}; press Apply`}</div>}
        {error && <div className="text-xs font-bold text-rose-600" data-testid="cnp-pos-error">{error}</div>}
      </div>

      {data && (
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
          {isEmpty ? (
            <div className="p-10 text-center text-xs font-black text-slate-400 uppercase tracking-widest" data-testid="cnp-pos-empty">{isAr ? 'لا توجد قيود تكلفة وربح في هذه الفترة' : 'No CnP movements in this range'}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start min-w-[720px] text-sm" data-testid="cnp-pos-table">
                <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest"><tr>
                  <th className="px-4 py-3 text-start">{isAr ? 'حساب التكلفة والربح' : 'CnP account'}</th>
                  <th className="px-4 py-3 text-start">{isAr ? 'النوع' : 'Kind'}</th>
                  <th className="px-4 py-3 text-end">{isAr ? 'إيراد' : 'Income'}</th>
                  <th className="px-4 py-3 text-end">{isAr ? 'مصروف' : 'Expense'}</th>
                  <th className="px-4 py-3 text-end">{isAr ? 'الصافي (إيراد - مصروف)' : 'Net (income - expense)'}</th>
                  <th className="px-4 py-3 text-end">{isAr ? 'القيود' : 'Entries'}</th>
                </tr></thead>
                <tbody>
                  {shown.length === 0 && <tr><td colSpan={6} className="px-4 py-4 text-xs font-bold text-slate-400 italic" data-testid="cnp-pos-nomatch">{isAr ? 'لا توجد حسابات مطابقة' : 'No matching CnP accounts'}</td></tr>}
                  {shown.map(r => (
                    <React.Fragment key={r.cnpId}>
                      <tr className={`border-t cursor-pointer hover:bg-slate-50 ${open === r.cnpId ? 'bg-violet-50/50' : ''}`} onClick={() => toggleOpen(r.cnpId)} data-testid={`cnp-pos-row-${r.cnpId}`}>
                        <td className="px-4 py-3 font-black text-slate-700">
                          <i className={`fa-solid ${open === r.cnpId ? 'fa-chevron-down' : (isAr ? 'fa-chevron-left' : 'fa-chevron-right')} text-[10px] text-slate-400 me-2`}></i>
                          {cnpRowName(r, isAr)}{r.active === false && <span className="ms-2 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-500 text-[10px]" data-testid={`cnp-pos-disabled-${r.cnpId}`}>{isAr ? 'موقوف' : 'disabled'}</span>}
                        </td>
                        <td className="px-4 py-3 text-xs font-bold text-slate-500">{cnpKindText(r.kind, isAr)}</td>
                        {numCells(r)}
                        <td className="px-4 py-3 text-end font-bold text-slate-500">{r.count}</td>
                      </tr>
                      {open === r.cnpId && <Drill id={r.cnpId} />}
                    </React.Fragment>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-slate-200">
                  {hidden > 0 && (
                    <tr className="bg-slate-50/50" data-testid="cnp-pos-shown-sum">
                      <td className="px-4 py-3 text-xs font-black text-slate-500" colSpan={2}>{shownLabel}</td>
                      {numCells(shownSum)}
                      <td className="px-4 py-3 text-end font-bold text-slate-500">{shownSum.count}</td>
                    </tr>
                  )}
                  <tr className={`cursor-pointer hover:bg-slate-50 ${open === CNP_UNALLOCATED_ID ? 'bg-violet-50/50' : ''}`} onClick={() => toggleOpen(CNP_UNALLOCATED_ID)} data-testid="cnp-pos-row-UNALLOCATED">
                    <td className="px-4 py-3 font-black text-slate-500 italic" colSpan={2}>
                      <i className={`fa-solid ${open === CNP_UNALLOCATED_ID ? 'fa-chevron-down' : (isAr ? 'fa-chevron-left' : 'fa-chevron-right')} text-[10px] text-slate-400 me-2`}></i>{unLabel}
                    </td>
                    {numCells(un)}
                    <td className="px-4 py-3 text-end font-bold text-slate-500">{un.count}</td>
                  </tr>
                  {open === CNP_UNALLOCATED_ID && <Drill id={CNP_UNALLOCATED_ID} />}
                  <tr className="bg-slate-900 text-white" data-testid="cnp-pos-total">
                    <td className="px-4 py-3 font-black uppercase tracking-widest" colSpan={2}>{totalLabel}{hidden > 0 && <span className="ms-2 text-[10px] font-bold normal-case text-slate-300">{isAr ? '(كل الحسابات، بما فيها المخفية بالبحث)' : '(all accounts, including those the search hides)'}</span>}</td>
                    <td className="px-4 py-3 text-end font-black whitespace-nowrap">{fmt(tot.income)} {cur}</td>
                    <td className="px-4 py-3 text-end font-black whitespace-nowrap">{fmt(tot.expense)} {cur}</td>
                    <td className={`px-4 py-3 text-end font-black whitespace-nowrap ${Number(tot.net) < 0 ? 'text-rose-300' : ''}`}>{fmt(tot.net)} {cur}</td>
                    <td className="px-4 py-3"></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default CnpPositionsView;
