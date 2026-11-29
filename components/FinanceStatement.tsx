import React, { useEffect, useMemo, useState } from 'react';
import { dataService } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import { printReport, exportReportExcel, ReportMeta, ReportTable, fileStamp, fmtMoney } from '../utils/reportExport';

// R36 item C (finance user request 2026-11-28): dated statement of a customer receivable or a supplier payable (GROSS), with a
// running balance, print and Excel. Figures come from GET /api/v1/finance/statement (server.js computeStatement): the closing balance of
// a range that ends today equals the AR / AP figure of that customer / supplier in Balances & Stock Value. Read only.
interface StmtRow { date: string; day: string; description: string; debit: number; credit: number; balance: number; ref: string; kind?: string }
interface InfoRow { date: string; day: string | null; amount: number; description: string; ref: string }
interface Stmt { kind: string; id: string; name: string; from: string; to: string; currentBalance: number; openingBalance: number; debit: number; credit: number; closingBalance: number; undated: number; rows: StmtRow[]; infoRows: InfoRow[]; today: string; needsReview?: ReviewMark[] }
// R36 round 3k (LIMITS-coder-16 6c): the customer-level needs-review mark (shared/reviewMark.js), shown on screen, in print and in Excel
interface ReviewMark { en: string; ar: string; order?: string; receipt?: string }

const pad2 = (n: number) => String(n).padStart(2, '0');
const monthOf = (d = new Date()) => ({ from: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`, to: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())}` });

export const StatementModal: React.FC<{ kind: 'customer' | 'supplier'; id: string; name: string; onClose: () => void; companyName?: string; printedBy?: string }> = ({ kind, id, name, onClose, companyName, printedBy }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const cur = isAr ? 'ج.م' : 'L.E.';
  const month = useMemo(() => monthOf(), []);
  const [from, setFrom] = useState(month.from);
  const [to, setTo] = useState(month.to);
  const [applied, setApplied] = useState(month);
  const [data, setData] = useState<Stmt | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const rangeError = !from || !to ? (isAr ? 'اختر تاريخ البداية وتاريخ النهاية' : 'Choose a start and an end date')
    : from > to ? (isAr ? `تاريخ البداية ${from} بعد تاريخ النهاية ${to}` : `The start date ${from} is after the end date ${to}`) : null;
  useEffect(() => {
    let alive = true; setLoading(true);
    dataService.getStatement(kind, id, applied.from, applied.to)
      .then(r => { if (alive) { setData(r); setError(null); } })
      .catch(e => { if (alive) setError(e.message || 'Failed to load'); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [kind, id, applied]);
  const isCust = kind === 'customer';
  const title = isCust ? (isAr ? 'كشف حساب عميل (الذمم المدينة)' : 'Customer statement (receivable)') : (isAr ? 'كشف حساب مورد (الذمم الدائنة، إجمالي شامل الضريبة)' : 'Supplier statement (payable, gross)');
  const debitL = isCust ? (isAr ? 'مدين (مستحق على العميل)' : 'Debit (owed by the customer)') : (isAr ? 'دائن (مستحق للمورد)' : 'Owed to the supplier');
  const creditL = isCust ? (isAr ? 'دائن (مدفوع)' : 'Credit (paid)') : (isAr ? 'مدفوع للمورد' : 'Paid to the supplier');
  const figureL = isCust ? (isAr ? 'الذمم المدينة في "الأرصدة وقيمة المخزون"' : 'Receivable in Balances & Stock Value') : (isAr ? 'الذمم الدائنة في "الأرصدة وقيمة المخزون"' : 'Payable in Balances & Stock Value');
  const m = (n: number) => `${fmtMoney(n)} ${cur}`;
  const reviewLines = (data && Array.isArray(data.needsReview) ? data.needsReview : []).map(r => (isAr ? r.ar : r.en) || r.en || '');
  const table = (): ReportTable[] => {
    if (!data) return [];
    const rows: (string | number | null)[][] = [[data.from, isAr ? 'رصيد أول الفترة' : 'Opening balance', null, null, data.openingBalance]];
    if (!data.rows.length) rows.push(['', isAr ? 'لا توجد حركات في هذه الفترة' : 'No movements in this range', null, null, null]);
    data.rows.forEach(r => rows.push([r.day, r.description, r.debit || null, r.credit || null, r.balance]));
    const main: ReportTable = {
      sheetName: isAr ? 'كشف الحساب' : 'Statement',
      columns: [{ label: isAr ? 'التاريخ' : 'Date' }, { label: isAr ? 'البيان' : 'Description' }, { label: debitL, align: 'end' }, { label: creditL, align: 'end' }, { label: isAr ? 'الرصيد' : 'Balance', align: 'end' }],
      rows, footer: [[data.to, isAr ? 'رصيد آخر الفترة' : 'Balance at end', data.debit, data.credit, data.closingBalance]],
    };
    const out = [main];
    if (data.infoRows.length) out.push({
      heading: isAr ? 'للعلم: مبالغ في المحفظة العامة (لا تغير الرصيد)' : 'For information: money in the general wallet (no effect on the balance)',
      sheetName: isAr ? 'للعلم' : 'Information',
      columns: [{ label: isAr ? 'التاريخ' : 'Date' }, { label: isAr ? 'البيان' : 'Description' }, { label: isAr ? 'المبلغ' : 'Amount', align: 'end' }],
      rows: data.infoRows.map(x => [x.day || '', x.description, x.amount]),
    });
    return out;
  };
  const meta = (): ReportMeta => ({ company: companyName || 'Nexus ERP', title, account: name, range: data ? `${data.from} → ${data.to}` : '', printedBy: printedBy || '', isAr,
    lines: data ? reviewLines.concat([`${figureL}: ${m(data.currentBalance)}`]).concat(Math.abs(data.undated) > 0.004 ? [isAr ? `منه ${m(data.undated)} بدون حركة مؤرخة (ضمن رصيد أول الفترة)` : `Includes ${m(data.undated)} with no dated movement (in the opening balance)`] : []) : [] });
  const btn = 'px-4 py-2 min-h-[40px] rounded-xl text-[10px] font-black uppercase tracking-widest inline-flex items-center justify-center gap-2 transition-all';
  const inp = 'px-3 py-2 min-h-[40px] bg-white border-2 border-slate-100 rounded-xl outline-none focus:border-blue-500 font-bold text-sm';
  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[130] flex items-center justify-center p-2 sm:p-4" data-testid="stmt-modal">
      <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-5xl p-4 sm:p-8 border border-slate-100 flex flex-col max-h-[92vh]" dir={isAr ? 'rtl' : 'ltr'}>
        <div className="flex justify-between items-start gap-4 mb-4">
          <div className="min-w-0">
            <h3 className="text-lg font-black text-slate-800 uppercase tracking-tight" data-testid="stmt-title">{title}</h3>
            <p className="text-sm font-black text-blue-700 break-words" data-testid="stmt-name">{name}</p>
          </div>
          <button onClick={onClose} data-testid="stmt-close" className="w-10 h-10 shrink-0 rounded-full bg-slate-100 text-slate-400 hover:bg-rose-50 hover:text-rose-600 flex items-center justify-center"><i className="fa-solid fa-xmark"></i></button>
        </div>
        <div className="flex flex-wrap items-end gap-2 mb-3">
          <label className="flex flex-col gap-1"><span className="text-[10px] font-black text-slate-500 uppercase">{isAr ? 'من' : 'From'}</span><input type="date" data-testid="stmt-from" value={from} onChange={e => setFrom(e.target.value)} className={inp} /></label>
          <label className="flex flex-col gap-1"><span className="text-[10px] font-black text-slate-500 uppercase">{isAr ? 'إلى' : 'To'}</span><input type="date" data-testid="stmt-to" value={to} onChange={e => setTo(e.target.value)} className={inp} /></label>
          <button data-testid="stmt-apply" disabled={!!rangeError} onClick={() => { if (!rangeError) setApplied({ from, to }); }} className={`${btn} ${rangeError ? 'bg-slate-100 text-slate-300' : 'bg-blue-600 text-white hover:bg-blue-700'}`}><i className={`fa-solid ${loading ? 'fa-spinner fa-spin' : 'fa-check'}`}></i> {isAr ? 'تطبيق' : 'Apply'}</button>
          <button data-testid="stmt-month" onClick={() => { setFrom(month.from); setTo(month.to); setApplied(month); }} className={`${btn} bg-slate-100 text-slate-600 hover:bg-slate-200`}>{isAr ? 'الشهر الحالي' : 'This month'}</button>
          <span className="flex-1"></span>
          <button data-testid="stmt-print" disabled={!data} onClick={() => printReport(meta(), table())} className={`${btn} bg-slate-900 text-white hover:bg-black disabled:opacity-40`}><i className="fa-solid fa-print"></i> {isAr ? 'طباعة' : 'Print'}</button>
          <button data-testid="stmt-excel" disabled={!data} onClick={() => exportReportExcel(`${kind}-statement_${fileStamp(name)}_${fileStamp(data ? data.from + '_' + data.to : '')}.xlsx`, meta(), table())} className={`${btn} bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40`}><i className="fa-solid fa-file-excel"></i> Excel</button>
        </div>
        {(rangeError || error) && <div className="mb-3 p-3 bg-rose-50 text-rose-600 rounded-xl text-xs font-bold border border-rose-100" data-testid="stmt-error">{rangeError || error}</div>}
        {data && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-3 text-[11px] font-black" data-testid="stmt-summary">
            <div className="p-3 rounded-xl bg-slate-50"><div className="text-slate-400 uppercase text-[9px]">{isAr ? 'رصيد أول الفترة' : 'Opening balance'}</div><div data-testid="stmt-opening">{m(data.openingBalance)}</div></div>
            <div className="p-3 rounded-xl bg-slate-50"><div className="text-slate-400 uppercase text-[9px]">{debitL}</div><div data-testid="stmt-debit">{m(data.debit)}</div></div>
            <div className="p-3 rounded-xl bg-slate-50"><div className="text-slate-400 uppercase text-[9px]">{creditL}</div><div data-testid="stmt-credit">{m(data.credit)}</div></div>
            <div className="p-3 rounded-xl bg-slate-50"><div className="text-slate-400 uppercase text-[9px]">{isAr ? 'رصيد آخر الفترة' : 'Balance at end'}</div><div data-testid="stmt-closing">{m(data.closingBalance)}</div></div>
            <div className="p-3 rounded-xl bg-blue-50 col-span-2 md:col-span-1"><div className="text-blue-500 uppercase text-[9px]">{figureL}</div><div data-testid="stmt-current">{m(data.currentBalance)}</div></div>
          </div>
        )}
        {reviewLines.length > 0 && <div className="mb-2 p-2 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-black text-amber-700" data-testid="stmt-review">{reviewLines.map((t, i) => <div key={i} data-testid="stmt-review-line"><i className="fa-solid fa-triangle-exclamation"></i> {t}</div>)}</div>}
        {data && Math.abs(data.undated) > 0.004 && <div className="mb-2 text-[10px] font-bold text-amber-600" data-testid="stmt-undated">{isAr ? `يشمل ${m(data.undated)} بدون حركة مؤرخة (ضمن رصيد أول الفترة)` : `Includes ${m(data.undated)} with no dated movement (in the opening balance)`}</div>}
        <div className="flex-1 overflow-auto rounded-2xl border border-slate-100">
          {data && (
            <table className="w-full text-start min-w-[640px]" data-testid="stmt-table">
              <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest sticky top-0">
                <tr><th className="px-3 py-3 text-start">{isAr ? 'التاريخ' : 'Date'}</th><th className="px-3 py-3 text-start">{isAr ? 'البيان' : 'Description'}</th><th className="px-3 py-3 text-end">{debitL}</th><th className="px-3 py-3 text-end">{creditL}</th><th className="px-3 py-3 text-end">{isAr ? 'الرصيد' : 'Balance'}</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-50 text-xs font-bold">
                <tr className="bg-slate-50/60" data-testid="stmt-open-row"><td className="px-3 py-2">{data.from}</td><td className="px-3 py-2">{isAr ? 'رصيد أول الفترة' : 'Opening balance'}</td><td></td><td></td><td className="px-3 py-2 text-end whitespace-nowrap">{m(data.openingBalance)}</td></tr>
                {data.rows.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-slate-300 italic" data-testid="stmt-empty">{isAr ? 'لا توجد حركات في هذه الفترة' : 'No movements in this range'}</td></tr>}
                {data.rows.map((r, i) => (
                  <tr key={i} data-testid="stmt-row"><td className="px-3 py-2 whitespace-nowrap">{r.day}</td><td className="px-3 py-2 break-words">{r.description}</td>
                    <td className="px-3 py-2 text-end text-rose-600 whitespace-nowrap">{r.debit ? fmtMoney(r.debit) : '-'}</td><td className="px-3 py-2 text-end text-emerald-600 whitespace-nowrap">{r.credit ? fmtMoney(r.credit) : '-'}</td>
                    <td className="px-3 py-2 text-end whitespace-nowrap" data-testid="stmt-row-balance">{m(r.balance)}</td></tr>
                ))}
                <tr className="bg-slate-50 font-black" data-testid="stmt-close-row"><td className="px-3 py-2">{data.to}</td><td className="px-3 py-2">{isAr ? 'رصيد آخر الفترة' : 'Balance at end'}</td><td className="px-3 py-2 text-end">{fmtMoney(data.debit)}</td><td className="px-3 py-2 text-end">{fmtMoney(data.credit)}</td><td className="px-3 py-2 text-end">{m(data.closingBalance)}</td></tr>
              </tbody>
            </table>
          )}
          {data && data.infoRows.length > 0 && (
            <div className="p-3 border-t border-slate-100" data-testid="stmt-info">
              <div className="text-[10px] font-black text-slate-500 uppercase mb-1">{isAr ? 'للعلم: مبالغ في المحفظة العامة (لا تغير الرصيد)' : 'For information: money in the general wallet (no effect on the balance)'}</div>
              {data.infoRows.map((x, i) => <div key={i} className="text-[11px] font-bold text-slate-600 flex justify-between gap-3" data-testid="stmt-info-row"><span>{x.day} · {x.description}</span><span className="whitespace-nowrap">{m(x.amount)}</span></div>)}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
