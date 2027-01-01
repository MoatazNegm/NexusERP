import React, { useEffect, useRef, useState } from 'react';
import { dataService, FinanceDashboardSlice } from '../services/dataService';
import { useLanguage, LanguageProvider } from '../contexts/LanguageContext';
import { LanguageToggle } from './LanguageToggle';

// Finance Dashboard: two pies by payment state, customer orders and supplier POs. The server sorts them and adds them up
// (shared/financeDashboard.js); a click on a slice opens Finance Operations with only the orders or POs in it.
export type FinanceSliceKey = 'fully_paid' | 'overdue' | 'partially_paid' | 'not_due';
export type SupplierSliceKey = 'paid' | 'overdue' | 'not_due';
export interface FinanceDashboardFilter { slice: string; orderIds: string[]; poKeys?: string[] }

const SLICES: { key: FinanceSliceKey; color: string; hint: 'hintValue' | 'hintOwed' }[] = [
  { key: 'fully_paid', color: '#16a34a', hint: 'hintValue' },
  { key: 'overdue', color: '#dc2626', hint: 'hintOwed' },
  { key: 'partially_paid', color: '#d97706', hint: 'hintOwed' },
  { key: 'not_due', color: '#2563eb', hint: 'hintOwed' },
];
const SUPPLIER_SLICES: { key: SupplierSliceKey; color: string; hint: 'hintPoValue' | 'hintOwed' }[] = [
  { key: 'paid', color: '#16a34a', hint: 'hintPoValue' },
  { key: 'overdue', color: '#dc2626', hint: 'hintOwed' },
  { key: 'not_due', color: '#2563eb', hint: 'hintOwed' },
];

const arcPath = (cx: number, cy: number, r: number, start: number, end: number) => {
  const p = (a: number) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const [x1, y1] = p(start); const [x2, y2] = p(end);
  return `M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${end - start > Math.PI ? 1 : 0} 1 ${x2} ${y2} Z`;
};

interface PieSlice { key: string; color: string; label: string; hint: string; count: number; amount: number }
interface PieCardProps {
  slices: PieSlice[]; chartLabel: string; currency: string; isAr: boolean;
  countText: (n: number) => string; onOpen: (key: string) => void;
  sliceTestId: (k: string) => string; legendTestId: (k: string) => string;
}

const PieCard: React.FC<PieCardProps> = ({ slices, chartLabel, currency, isAr, countText, onOpen, sliceTestId, legendTestId }) => {
  const [hover, setHover] = useState<string | null>(null);
  const fmt = (n: number) => n.toLocaleString(isAr ? 'ar-EG' : undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pct = (n: number) => n.toLocaleString(isAr ? 'ar-EG' : undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '%';
  const total = slices.reduce((s, x) => s + x.amount, 0);
  let angle = 0;
  const arcs = slices.filter(x => x.amount > 0).map(x => {
    const share = x.amount / total;
    const start = angle; angle += share * 2 * Math.PI;
    return { ...x, start, end: angle, share };
  });
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-3 md:p-6 flex flex-col md:flex-row items-center gap-10">
      <svg viewBox="0 0 220 220" className="w-72 max-w-full md:shrink-0" role="img" aria-label={chartLabel}>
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
      <div className="flex-1 w-full space-y-2">
        {slices.map(x => (
          <button key={x.key} type="button" onClick={() => onOpen(x.key)} disabled={x.count === 0}
            onMouseEnter={() => setHover(x.key)} onMouseLeave={() => setHover(null)}
            className={`w-full flex flex-wrap items-center gap-3 p-3 rounded-xl border text-start transition-colors ${hover === x.key ? 'border-slate-400 bg-slate-50' : 'border-slate-100'} disabled:opacity-50 disabled:cursor-default`}
            data-testid={legendTestId(x.key)}>
            <span className="w-4 h-4 rounded shrink-0" style={{ background: x.color }} />
            <span className="flex-1 min-w-[5rem]">
              <span className="block text-sm font-black text-slate-800">{x.label}</span>
              <span className="block text-[11px] text-slate-500">{countText(x.count)} · {x.hint}</span>
            </span>
            <span className="text-end ms-auto whitespace-nowrap">
              <span className="block text-sm font-black text-slate-800" dir="ltr">{fmt(x.amount)} {currency}</span>
              <span className="block text-[11px] text-slate-500">{pct(total > 0 ? (x.amount / total) * 100 : 0)}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};

interface Props { refreshKey?: number; onSliceClick: (f: FinanceDashboardFilter) => void }

const FinanceDashboardInner: React.FC<Props> = ({ refreshKey, onSliceClick }) => {
  const { t, language } = useLanguage();
  const isAr = language === 'ar';
  const [data, setData] = useState<Awaited<ReturnType<typeof dataService.getFinanceDashboard>> | null>(null);
  const [error, setError] = useState<{ en: string; ar?: string } | null>(null);

  // The app asks for a refresh every few seconds. While an answer is on its way no second one is asked for, so a slow answer is still shown.
  const asking = useRef(false);
  useEffect(() => {
    if (asking.current) return;
    asking.current = true;
    dataService.getFinanceDashboard().then(d => { setData(d); setError(null); }).catch((e: any) => setError({ en: e.message || String(e), ar: e.errorAr })).finally(() => { asking.current = false; });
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
  const sectionTitle = (text: string) => <h2 className="text-sm font-black text-slate-700 uppercase tracking-wide mt-8 mb-1">{text}</h2>;

  let ordersSection: React.ReactNode;
  if (error) ordersSection = <div className="mt-6 text-rose-600 font-bold" data-testid="finance-dashboard-error">{isAr && error.ar ? error.ar : error.en}</div>;
  else if (!data) ordersSection = <div className="mt-6 text-slate-400">{t('financeDashboard.loading')}</div>;
  else ordersSection = (
    <>
      <p className="text-xs text-slate-500 mb-6">{t('financeDashboard.intro', { currency })}</p>
      <PieCard
        slices={SLICES.map(x => ({ key: x.key, color: x.color, label: label(x.key), hint: x.hint === 'hintOwed' ? owedHint(data.slices[x.key]) : t(`financeDashboard.${x.hint}`), count: data.slices[x.key].count, amount: data.slices[x.key].amount }))}
        chartLabel={t('financeDashboard.chartLabel')} currency={currency} isAr={isAr}
        countText={n => t(n === 1 ? 'financeDashboard.orderOne' : 'financeDashboard.orderMany', { count: num(n) })}
        onOpen={k => onSliceClick({ slice: k, orderIds: data.slices[k as FinanceSliceKey].orderIds || [] })}
        sliceTestId={k => `finance-slice-${k}`} legendTestId={k => `finance-legend-${k}`} />
    </>
  );

  const suppliersSection = data && !error && (
    <>
      <p className="text-xs text-slate-500 mb-6">{t('financeDashboard.supplierIntro')}</p>
      <PieCard
        slices={SUPPLIER_SLICES.map(x => ({ key: x.key, color: x.color, label: supplierLabel(x.key), hint: x.hint === 'hintOwed' ? owedHint(data.supplierSlices[x.key]) : t(`financeDashboard.${x.hint}`), count: data.supplierSlices[x.key].count, amount: data.supplierSlices[x.key].amount }))}
        chartLabel={t('financeDashboard.supplierChartLabel')} currency={currency} isAr={isAr}
        countText={n => t(n === 1 ? 'financeDashboard.poOne' : 'financeDashboard.poMany', { count: num(n) })}
        onOpen={k => onSliceClick({ slice: k, orderIds: [], poKeys: data.supplierSlices[k as SupplierSliceKey].poKeys || [] })}
        sliceTestId={k => `finance-supplier-slice-${k}`} legendTestId={k => `finance-supplier-legend-${k}`} />
    </>
  );

  return (
    <div className="md:p-8 max-w-[1200px] mx-auto" data-testid="finance-dashboard" dir={isAr ? 'rtl' : 'ltr'}>
      {header}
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
    <FinanceDashboardInner {...props} />
  </LanguageProvider>
);

export default FinanceDashboard;
