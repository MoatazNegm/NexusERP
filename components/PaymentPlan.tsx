import React, { useEffect, useMemo, useRef, useState } from 'react';
import { dataService, PaymentPlanData, PlanLine, PlanPart, PlanSide } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import { LanguageToggle } from './LanguageToggle';
import type { FinanceDashboardFilter } from './FinanceDashboard';

// t279, t280: the time plan behind a tile of the Finance Dashboard: the sum of every period, then the lines. All figures come from the server
// (shared/paymentPlan.js); here they are only searched, sorted and put on pages. A line opens its order or supplier PO in Finance Operations.
type SortKey = 'name' | 'number' | 'invoice' | 'dueDate' | 'amount' | 'days';
export interface PlanView { side: PlanSide; part: PlanPart | ''; query: string; sort: SortKey | ''; down: boolean; page: number }
export const openPlan = (side: PlanSide): PlanView => ({ side, part: '', query: '', sort: '', down: false, page: 1 });

const PARTS: PlanPart[] = ['overdue', 'week', 'month', 'next', 'later', 'undated', 'openings', 'credit', 'rounding'];
const ALWAYS: PlanPart[] = PARTS.slice(0, 6); // the others only when there is something in them
const ROWS = 50, FRESH_MS = 30000;
const compare = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }).compare;

interface Props { view: PlanView; onView: (v: PlanView | null) => void; refreshKey?: number; onOpen: (f: FinanceDashboardFilter) => void }

export const PaymentPlan: React.FC<Props> = ({ view, onView, refreshKey, onOpen }) => {
  const { t, language } = useLanguage();
  const isAr = language === 'ar', { side } = view, customers = side === 'customers';
  const p = (key: string, params?: Record<string, string>) => t(`financeDashboard.plan.${key}`, params);
  const [data, setData] = useState<PaymentPlanData | null>(null);
  const [error, setError] = useState<{ en: string; ar?: string } | null>(null);

  // Asked for when it opens and at most every 30 seconds after that: with thousands of lines it is no answer for every refresh of the app.
  const asked = useRef({ busy: false, at: 0 });
  const load = () => {
    if (asked.current.busy) return;
    asked.current.busy = true;
    dataService.getPaymentPlan(side).then(d => { if (!Array.isArray(d?.lines)) throw new Error('The answer holds no figures.'); setData(d); setError(null); asked.current.at = Date.now(); })
      .catch((e: any) => setError({ en: e.message || String(e), ar: e.errorAr })).finally(() => { asked.current.busy = false; });
  };
  useEffect(() => { if (Date.now() - asked.current.at > FRESH_MS) load(); }, [refreshKey]); // the page is made anew for the other side (key)

  const locale = isAr ? 'ar-EG' : 'en-US', currency = isAr ? 'ج.م' : data?.currency || 'L.E.';
  const num = (n: number) => n.toLocaleString(locale), money = (n: number) => n.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const day = (iso: string) => (isAr ? iso.replace(/\d/g, d => '٠١٢٣٤٥٦٧٨٩'[Number(d)]) : iso);
  const sum = (n: number) => <span className="whitespace-nowrap"><bdi dir="ltr">{money(n)}</bdi> {currency}</span>;
  const numberOf = (l: PlanLine) => l.number || (l.poKeys ? p('noPoNumber') : '');
  const noteOf = (l: PlanLine) => l.part === 'openings' ? p('parts.openings') : l.part === 'rounding' ? p('parts.rounding') : l.why === 'overpaid' ? p('overpaid') : l.why === 'opening' ? p(customers ? 'openingCredit' : 'supplierCredit') : l.late ? p('late') : '';

  const lines = data?.lines || [];
  const found = useMemo(() => {
    const words = view.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const list = lines.filter(l => (!view.part || l.part === view.part) && words.every(w => `${l.name} ${l.number || ''} ${l.reference || ''} ${l.invoice || ''} ${l.dueDate || ''}`.toLowerCase().includes(w)));
    if (!view.sort) return list; // as the server gives them: earliest due date first
    const key = view.sort, sign = view.down ? -1 : 1, empty = (l: PlanLine) => l[key] === undefined || l[key] === '';
    return [...list].sort((a, b) => Number(empty(a)) - Number(empty(b)) || sign * (key === 'amount' || key === 'days' ? (a[key] || 0) - (b[key] || 0) : compare(String(a[key] || ''), String(b[key] || ''))));
  }, [lines, view.part, view.query, view.sort, view.down]);
  const pages = Math.max(1, Math.ceil(found.length / ROWS)), page = Math.min(view.page, pages), shown = found.slice((page - 1) * ROWS, page * ROWS);
  const lateSum = lines.reduce((s, l) => s + (l.late ? Math.round(l.amount * 100) : 0), 0) / 100;

  const open = (l: PlanLine) => onOpen({ slice: 'line', line: numberOf(l) || l.name, orderIds: l.orderIds || [], ...(l.poKeys ? { poKeys: l.poKeys } : {}) });
  const canOpen = (l: PlanLine) => Boolean(l.poKeys?.length || l.orderIds?.length);
  const opener = (l: PlanLine, children: React.ReactNode) => canOpen(l)
    ? <button type="button" onClick={e => { e.stopPropagation(); open(l); }} title={p(customers ? 'openOrder' : 'openPo')} data-testid="plan-open" className="text-start font-bold text-blue-700 hover:underline"><bdi dir="auto" className="[overflow-wrap:anywhere]">{children}</bdi></button>
    : <bdi dir="auto" className="[overflow-wrap:anywhere]">{children}</bdi>;

  const columns: { key: SortKey; label: string; cls?: string }[] = [
    { key: 'dueDate', label: p('due') }, { key: 'name', label: p(customers ? 'customer' : 'supplier') }, { key: 'number', label: p(customers ? 'order' : 'po') },
    { key: 'invoice', label: p('invoice') }, { key: 'amount', label: `${p('amount')} (${currency})`, cls: 'text-end' }, { key: 'days', label: p('days'), cls: 'text-end' },
  ];
  const sortBy = (key: SortKey) => onView({ ...view, page: 1, ...(view.sort !== key ? { sort: key, down: key === 'amount' || key === 'days' } : { down: !view.down }) });
  const due = (l: PlanLine) => l.dueDate ? <bdi dir="ltr" className="whitespace-nowrap">{day(l.dueDate)}</bdi> : <span className={l.late ? 'font-bold text-rose-600' : 'text-slate-500'}>{noteOf(l) || p('noDate')}</span>;
  const number = (l: PlanLine) => <>{numberOf(l) && opener(l, numberOf(l))}{!numberOf(l) && canOpen(l) && opener(l, p(customers ? 'openOrder' : 'openPo'))}{l.reference && <span className="block text-[11px] text-slate-500 [overflow-wrap:anywhere]"><bdi>{l.reference}</bdi></span>}</>;
  const amountCls = (l: PlanLine) => l.part === 'overdue' || l.late ? 'text-rose-600' : l.amount < 0 ? 'text-violet-700' : 'text-slate-800';

  return (
    <div className="md:p-8 max-w-[1200px] mx-auto" data-testid="payment-plan" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <LanguageToggle />
        <button type="button" onClick={() => onView(null)} data-testid="plan-back" className="text-xs font-bold text-blue-700 hover:underline"><i className={`fa-solid ${isAr ? 'fa-arrow-right' : 'fa-arrow-left'} me-1`}></i>{p('back')}</button>
        <h1 className="text-xl font-black text-slate-800">{p(side)}</h1>
        {data && <span className="text-xl font-black text-slate-800 ms-auto" data-testid="plan-total">{sum(data.total)}</span>}
      </div>
      {error && <div className="mt-4 text-rose-600 font-bold" data-testid="plan-error">{isAr && error.ar ? error.ar : error.en} <button type="button" onClick={load} className="underline">{p('retry')}</button></div>}
      {!data && !error && <div className="mt-4 text-slate-400">{t('financeDashboard.loading')}</div>}
      {data && <>
        <div className="mt-4 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-2">
          {PARTS.filter(k => ALWAYS.includes(k) || data.parts[k].count > 0).map(k => {
            const s = data.parts[k], on = view.part === k, until = k === 'week' ? data.ends.week : k === 'month' ? data.ends.month : k === 'next' ? data.ends.next : '';
            return (
              <button key={k} type="button" disabled={!s.count} aria-pressed={on} onClick={() => onView({ ...view, part: on ? '' : k, page: 1 })} data-testid={`plan-part-${k}`}
                className={`min-w-0 text-start rounded-xl border bg-white p-3 transition-colors disabled:cursor-default ${on ? 'border-blue-500 ring-1 ring-blue-500' : 'border-slate-200 enabled:hover:border-slate-400'}`}>
                <span className={`block text-xs font-bold ${k === 'overdue' && s.count ? 'text-rose-600' : 'text-slate-700'}`}>{p(`parts.${k}`)}</span>
                <span className={`block text-sm font-black ${k === 'overdue' && s.count ? 'text-rose-600' : s.amount < 0 ? 'text-violet-700' : 'text-slate-800'}`}><bdi dir="ltr">{money(s.amount)}</bdi></span>
                <span className="block text-[11px] text-slate-500">{p(s.count === 1 ? 'one' : 'many', { count: num(s.count) })}{until && <> · {p('until', { date: day(until) })}</>}</span>
                {k === 'undated' && lateSum > 0 && <span className="block text-[11px] font-bold text-rose-600" data-testid="plan-late-sum">{p('lateSum', { amount: money(lateSum) })}</span>}
              </button>
            );
          })}
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input type="search" value={view.query} onChange={e => onView({ ...view, query: e.target.value, page: 1 })} placeholder={p('search')} aria-label={p('search')} data-testid="plan-search" className="w-full sm:w-72 px-3 py-2 rounded-xl border border-slate-200 bg-white text-sm" />
          <span className="text-xs text-slate-600" data-testid="plan-found">{p('found', { count: num(found.length), amount: `${money(found.reduce((s, l) => s + Math.round(l.amount * 100), 0) / 100)} ${currency}` })}</span>
          {(view.part || view.query) && <button type="button" onClick={() => onView({ ...view, part: '', query: '', page: 1 })} data-testid="plan-show-all" className="text-xs font-bold text-blue-700 hover:underline">{p('showAll')}</button>}
        </div>
        {!shown.length ? <p className="mt-4 text-sm text-slate-500">{p('none')}</p> : <>
          <div className="mt-3 hidden md:block bg-white rounded-xl border border-slate-200 overflow-x-auto" data-testid="plan-table">
            <table className="w-full text-[13px]">
              <thead className="bg-slate-50 text-slate-500 text-xs">
                <tr>{columns.map(c => (
                  <th key={c.key} scope="col" aria-sort={view.sort === c.key ? (view.down ? 'descending' : 'ascending') : 'none'} className={`px-3 py-2 ${c.cls || 'text-start'}`}>
                    <button type="button" onClick={() => sortBy(c.key)} title={p('sort', { column: c.label })} data-testid={`plan-sort-${c.key}`} className="font-bold hover:text-slate-800">{c.label} <i className={`fa-solid text-[9px] ${view.sort !== c.key ? 'fa-sort opacity-40' : view.down ? 'fa-sort-down' : 'fa-sort-up'}`}></i></button>
                  </th>))}</tr>
              </thead>
              <tbody>{shown.map((l, i) => (
                <tr key={`${page}-${i}`} data-testid="plan-line" data-part={l.part} onClick={() => canOpen(l) && open(l)} className={`border-t border-slate-100 align-top ${canOpen(l) ? 'cursor-pointer hover:bg-blue-50/60' : ''}`}>
                  <td className="px-3 py-2">{due(l)}</td>
                  <td className="px-3 py-2 [overflow-wrap:anywhere]"><bdi dir="auto">{l.name}</bdi></td>
                  <td className="px-3 py-2">{number(l)}</td>
                  <td className="px-3 py-2 [overflow-wrap:anywhere]"><bdi dir="auto">{l.invoice}</bdi></td>
                  <td className={`px-3 py-2 text-end font-bold whitespace-nowrap ${amountCls(l)}`}><bdi dir="ltr">{money(l.amount)}</bdi></td>
                  <td className="px-3 py-2 text-end font-bold text-rose-600">{l.days ? num(l.days) : ''}</td>
                </tr>))}</tbody>
            </table>
          </div>
          <ul className="mt-3 md:hidden space-y-2" data-testid="plan-cards">{shown.map((l, i) => (
            <li key={`${page}-${i}`} data-testid="plan-card" onClick={() => canOpen(l) && open(l)} className="bg-white rounded-xl border border-slate-200 p-3 text-[13px]">
              <div className="flex flex-wrap justify-between gap-x-3"><bdi dir="auto" className="font-bold min-w-0 [overflow-wrap:anywhere]">{l.name}</bdi><span className={`font-black ${amountCls(l)}`}>{sum(l.amount)}</span></div>
              <div>{number(l)}{l.invoice && <span className="block [overflow-wrap:anywhere]">{p('invoice')}: <bdi dir="auto">{l.invoice}</bdi></span>}</div>
              <div>{due(l)}{l.days ? <span className="ms-2 font-bold text-rose-600">{p('days')}: {num(l.days)}</span> : null}</div>
            </li>))}</ul>
        </>}
        {pages > 1 && (
          <div className="mt-3 flex flex-wrap items-center gap-3" data-testid="plan-paging">
            <button type="button" onClick={() => onView({ ...view, page: page - 1 })} disabled={page <= 1} data-testid="plan-prev" className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold disabled:opacity-40">{p('prev')}</button>
            <span className="text-xs font-bold text-slate-600" data-testid="plan-page">{p('page', { page: num(page), pages: num(pages) })}</span>
            <button type="button" onClick={() => onView({ ...view, page: page + 1 })} disabled={page >= pages} data-testid="plan-next" className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs font-bold disabled:opacity-40">{p('next')}</button>
          </div>
        )}
      </>}
    </div>
  );
};
