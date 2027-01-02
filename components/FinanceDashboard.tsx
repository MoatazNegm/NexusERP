import React, { useEffect, useRef, useState } from 'react';
import { dataService, FinanceDashboardSlice, FinanceOpening } from '../services/dataService';
import { useLanguage, LanguageProvider } from '../contexts/LanguageContext';
import { LanguageToggle } from './LanguageToggle';
import { PaymentPlan, PlanView, openPlan } from './PaymentPlan';

// Finance Dashboard: two pies by payment state, customer orders and supplier POs. The server sorts them and adds them up
// (shared/financeDashboard.js); a click on a slice opens Finance Operations with only the orders or POs in it.
// `credit` (t271) holds the opening balances with the opposite sign; it is below zero, so it stands in the list and not in the pie, and only when there is one.
export type FinanceSliceKey = 'fully_paid' | 'overdue' | 'partially_paid' | 'not_due' | 'credit';
export type SupplierSliceKey = 'paid' | 'overdue' | 'not_due' | 'credit';
// `line` (t279, t280) names the line of a time plan that was clicked: the filter then holds its one order or PO
export interface FinanceDashboardFilter { slice: string; line?: string; orderIds: string[]; poKeys?: string[]; openings?: FinanceOpening[] }

const SLICES: { key: FinanceSliceKey; color: string; hint: 'hintValue' | 'hintOwed' | 'hintCredit' }[] = [
  { key: 'fully_paid', color: '#16a34a', hint: 'hintValue' },
  { key: 'overdue', color: '#dc2626', hint: 'hintOwed' },
  { key: 'partially_paid', color: '#d97706', hint: 'hintOwed' },
  { key: 'not_due', color: '#2563eb', hint: 'hintOwed' },
  { key: 'credit', color: '#7c3aed', hint: 'hintCredit' },
];
const SUPPLIER_SLICES: { key: SupplierSliceKey; color: string; hint: 'hintPoValue' | 'hintOwed' | 'hintSupplierCredit' }[] = [
  { key: 'paid', color: '#16a34a', hint: 'hintPoValue' },
  { key: 'overdue', color: '#dc2626', hint: 'hintOwed' },
  { key: 'not_due', color: '#2563eb', hint: 'hintOwed' },
  { key: 'credit', color: '#7c3aed', hint: 'hintSupplierCredit' },
];

const arcPath = (cx: number, cy: number, r: number, start: number, end: number) => {
  const p = (a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const [x1, y1] = p(start); const [x2, y2] = p(end);
  return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${end - start > Math.PI ? 1 : 0} 1 ${x2} ${y2} Z`;
};

interface PieSlice { key: string; color: string; label: string; hint: string; count: number; openings: number; amount: number }
interface PieCardProps {
  slices: PieSlice[]; chartLabel: string; currency: string; isAr: boolean;
  countText: (n: number, openings: number) => string; onOpen: (key: string) => void;
  sliceTestId: (k: string) => string; legendTestId: (k: string) => string;
}

const PieCard: React.FC<PieCardProps> = ({ slices, chartLabel, currency, isAr, countText, onOpen, sliceTestId, legendTestId }) => {
  const [hover, setHover] = useState<string | null>(null);
  const fmt = (n: number) => n.toLocaleString(isAr ? 'ar-EG' : undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (n: number) => n.toLocaleString(isAr ? 'ar-EG' : undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
  const total = slices.reduce((s, x) => s + Math.max(0, x.amount), 0);
  let angle = 0;
  const arcs = slices.filter(x => x.amount > 0).map(x => {
    const share = x.amount / total;
    const start = angle; angle += share * 2 * Math.PI;
    return { ...x, start, end: angle, share };
  });
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-3 flex flex-col md:flex-row items-center gap-3 md:gap-6">
      <svg viewBox="0 0 220 220" className="w-36 max-w-[50%] md:shrink-0" role="img" aria-label={chartLabel}>
        {total <= 0 && <circle cx="110" cy="110" r="100" fill="#e2e8f0" />}
        {arcs.length === 1 && <circle cx="110" cy="110" r={hover === arcs[0].key ? 106 : 100} fill={arcs[0].color} className="cursor-pointer" onMouseEnter={() => setHover(arcs[0].key)} onMouseLeave={() => setHover(null)} onClick={() => onOpen(arcs[0].key)} data-testid={sliceTestId(arcs[0].key)}><title>{`${arcs[0].label}: ${pct(100)}`}</title></circle>}
        {arcs.length > 1 && arcs.map(a => (
          <path key={a.key} d={arcPath(110, 110, hover === a.key ? 106 : 100, a.start, a.end)} fill={a.color} stroke="#fff" strokeWidth="2"
            className="cursor-pointer transition-all" onMouseEnter={() => setHover(a.key)} onMouseLeave={() => setHover(null)} onClick={() => onOpen(a.key)}
            data-testid={sliceTestId(a.key)}>
            <title>{`${a.label}: ${pct(a.share * 100)}`}</title>
          </path>
        ))}
      </svg>
      <div className="flex-1 w-full grid lg:grid-cols-2 gap-2">
        {slices.filter(x => x.key !== 'credit' || x.count > 0).map(x => (
          <button key={x.key} type="button" onClick={() => onOpen(x.key)} disabled={x.count === 0}
            onMouseEnter={() => setHover(x.key)} onMouseLeave={() => setHover(null)}
            className={`w-full flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 rounded-xl border text-start transition-colors ${hover === x.key ? 'border-slate-400 bg-slate-50' : 'border-slate-100'} disabled:opacity-50 disabled:cursor-default`}
            data-testid={legendTestId(x.key)}>
            <span className="w-4 h-4 rounded shrink-0" style={{ background: x.color }} />
            <span className="flex-1 min-w-[5rem]">
              <span className="block text-sm font-black text-slate-800">{x.label}</span>
              <span className="block text-[11px] text-slate-500">{countText(x.count - x.openings, x.openings)} · {x.hint}</span>
            </span>
            <span className="text-end ms-auto whitespace-nowrap">
              <span className="block text-sm font-black text-slate-800" dir="ltr">{fmt(x.amount)} {currency}</span>
              {x.key !== 'credit' && <span className="block text-[11px] text-slate-500">{pct(total > 0 ? (x.amount / total) * 100 : 0)}</span>}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};

// an answer without the figures is an error to show, not a page to draw (t271)
const NO_FIGURES = { message: 'The answer holds no figures. They are asked for again with the next refresh.', errorAr: 'الرد لا يحتوي على الأرقام. سيُعاد طلبها مع التحديث التالي.' };
const hasFigures = (d: any) => [[d?.slices, SLICES], [d?.supplierSlices, SUPPLIER_SLICES]].every(([s, keys]) => keys.every(({ key }: { key: string }) => key === 'credit' || Number.isFinite(s?.[key]?.amount))) && [d.accounts?.receivable, d.accounts?.payable].every(Number.isFinite);

interface Props { refreshKey?: number; onSliceClick: (f: FinanceDashboardFilter) => void; plan: PlanView | null; onPlan: (v: PlanView | null) => void }

const FinanceDashboardInner: React.FC<Props> = ({ refreshKey, onSliceClick, onPlan }) => {
  const { t, language } = useLanguage();
  const isAr = language === 'ar';
  const [data, setData] = useState<Awaited<ReturnType<typeof dataService.getFinanceDashboard>> | null>(null);
  const [error, setError] = useState<{ en: string; ar?: string } | null>(null);

  // The app asks for a refresh every few seconds. While an answer is on its way no second one is asked for, so a slow answer is still shown.
  const asking = useRef(false);
  useEffect(() => {
    if (asking.current) return;
    asking.current = true;
    dataService.getFinanceDashboard().then(d => { if (!hasFigures(d)) throw NO_FIGURES; setData(d); setError(null); }).catch((e: any) => setError({ en: e.message || String(e), ar: e.errorAr })).finally(() => { asking.current = false; });
  }, [refreshKey]);

  const label = (k: FinanceSliceKey) => t(`financeDashboard.slices.${k}`);
  const supplierLabel = (k: SupplierSliceKey) => t(`financeDashboard.supplierSlices.${k}`);
  const currency = data ? (isAr && data.currency === 'L.E.' ? 'ج.م' : data.currency) : (isAr ? 'ج.م' : 'L.E.');
  const num = (n: number) => n.toLocaleString(isAr ? 'ar-EG' : undefined);

  const header = (
    <div className="flex items-center gap-4 mb-1">
      <LanguageToggle />
      <h1 className="text-2xl font-black text-slate-800 uppercase tracking-tight">{t('financeDashboard.title')}</h1>
    </div>
  );
  // an order or PO with several invoices may owe more than what is past due: say how much of the slice is
  const owedHint = (x: FinanceDashboardSlice) => t('financeDashboard.hintOwed') + (x.late > 0 && x.late < x.amount ? `${isAr ? '،' : ','} ${t('financeDashboard.hintLate', { amount: x.late.toLocaleString(isAr ? 'ar-EG' : undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })}` : '');
  const countOf = (one: string, many: string) => (n: number, openings: number) => [n > 0 || !openings ? t(`financeDashboard.${n === 1 ? one : many}`, { count: num(n) }) : '', openings ? t(openings === 1 ? 'financeDashboard.openingOne' : 'financeDashboard.openingMany', { count: num(openings) }) : ''].filter(Boolean).join(isAr ? '، ' : ', ');
  const pieSlice = (x: { key: string; color: string; hint: string }, s: FinanceDashboardSlice | undefined, name: string): PieSlice => ({ key: x.key, color: x.color, label: name, hint: x.hint === 'hintOwed' && s ? owedHint(s) : t(`financeDashboard.${x.hint}`), count: s?.count || 0, openings: s?.openings?.length || 0, amount: s?.amount || 0 });
  const sectionTitle = (text: string) => <h2 className="text-sm font-black text-slate-700 uppercase tracking-wide mt-5 mb-1">{text}</h2>;

  // t279, t280: what customers still owe and what suppliers are still owed, the totals of Accounts receivable and Accounts payable; a click opens the time plan
  const tiles = data && !error && (
    <div className="mt-4 grid sm:grid-cols-2 gap-3">
      {(['customers', 'suppliers'] as const).map(side => (
        <button key={side} type="button" onClick={() => onPlan(openPlan(side))} data-testid={`finance-tile-${side}`} className="min-w-0 text-start bg-white rounded-2xl border border-slate-200 hover:border-blue-400 p-4 transition-colors">
          <span className="block text-sm font-black text-slate-700">{t(`financeDashboard.tiles.${side}`)}</span>
          <span className="block text-2xl font-black text-slate-800"><bdi dir="ltr">{(side === 'customers' ? data.accounts.receivable : data.accounts.payable).toLocaleString(isAr ? 'ar-EG' : undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</bdi> <span className="text-sm">{currency}</span></span>
          <span className="flex flex-wrap justify-between gap-x-3 text-[11px] text-slate-500">{t(`financeDashboard.tiles.${side}Hint`)}<span className="font-bold text-blue-700">{t('financeDashboard.tiles.open')}</span></span>
        </button>
      ))}
    </div>
  );

  let ordersSection: React.ReactNode;
  if (error) ordersSection = <div className="mt-6 text-rose-600 font-bold" data-testid="finance-dashboard-error">{isAr && error.ar ? error.ar : error.en}</div>;
  else if (!data) ordersSection = <div className="mt-6 text-slate-400">{t('financeDashboard.loading')}</div>;
  else ordersSection = (
    <>
      <p className="text-xs text-slate-500 mb-3">{t('financeDashboard.intro', { currency })}</p>
      <PieCard
        slices={SLICES.map(x => pieSlice(x, data.slices[x.key], label(x.key)))}
        chartLabel={t('financeDashboard.chartLabel')} currency={currency} isAr={isAr}
        countText={countOf('orderOne', 'orderMany')}
        onOpen={k => onSliceClick({ slice: k, orderIds: data.slices[k as FinanceSliceKey].orderIds || [], openings: data.slices[k as FinanceSliceKey].openings })}
        sliceTestId={k => `finance-slice-${k}`} legendTestId={k => `finance-legend-${k}`} />
    </>
  );

  const suppliersSection = data && !error && (
    <>
      <p className="text-xs text-slate-500 mb-3">{t('financeDashboard.supplierIntro')}</p>
      <PieCard
        slices={SUPPLIER_SLICES.map(x => pieSlice(x, data.supplierSlices[x.key], supplierLabel(x.key)))}
        chartLabel={t('financeDashboard.supplierChartLabel')} currency={currency} isAr={isAr}
        countText={countOf('poOne', 'poMany')}
        onOpen={k => onSliceClick({ slice: k, orderIds: [], poKeys: data.supplierSlices[k as SupplierSliceKey].poKeys || [], openings: data.supplierSlices[k as SupplierSliceKey].openings })}
        sliceTestId={k => `finance-supplier-slice-${k}`} legendTestId={k => `finance-supplier-legend-${k}`} />
    </>
  );

  return (
    <div className="md:p-8 max-w-[1200px] mx-auto" data-testid="finance-dashboard" dir={isAr ? 'rtl' : 'ltr'}>
      {header}
      {tiles}
      {sectionTitle(t('financeDashboard.ordersTitle'))}
      {ordersSection}
      {suppliersSection && (
        <div data-testid="finance-dashboard-suppliers">
          {sectionTitle(t('financeDashboard.suppliersTitle'))}
          {suppliersSection}
        </div>
      )}
    </div>
  );
};

const FinanceDashboard: React.FC<Props> = (props) => (
  <LanguageProvider pageId="financeDashboard">
    {props.plan ? <PaymentPlan key={props.plan.side} view={props.plan} onView={props.onPlan} refreshKey={props.refreshKey} onOpen={props.onSliceClick} /> : <FinanceDashboardInner {...props} />}
  </LanguageProvider>
);

export default FinanceDashboard;
