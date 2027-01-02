import React from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import type { FinanceDashboardFilter } from './FinanceDashboard';

// t271: the opening balances in a clicked slice of the Finance Dashboard. They belong to no order and no PO, so they are listed above the orders or POs of the slice.
type T = (key: string, params?: Record<string, string>) => string;

// what Finance Operations says above the list: the orders or POs of the slice, or that it holds opening balances only
export const sliceBanner = (t: T, f: FinanceDashboardFilter) => {
  if (f.line) return t('financeDashboard.plan.banner', { what: f.line });
  const ids = f.poKeys || f.orderIds, openings = f.openings || [], slice = t(`financeDashboard.${f.poKeys ? 'supplierSlices' : 'slices'}.${f.slice}`);
  if (!ids.length && openings.length) return t('financeDashboard.openingsBanner', { count: String(openings.length), slice });
  return t(f.poKeys ? 'financeDashboard.supplierFilterBanner' : 'financeDashboard.filterBanner', { count: String(ids.length), slice });
};

export const OpeningRows: React.FC<{ filter: FinanceDashboardFilter }> = ({ filter }) => {
  const { t, language } = useLanguage();
  const openings = filter.openings || [], isAr = language === 'ar';
  if (!openings.length) return null;
  const fmt = (n: number) => n.toLocaleString(isAr ? 'ar-EG' : undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <div className="px-4 py-2 rounded-xl bg-white border border-blue-200" data-testid="finance-dashboard-openings">
      <div className="text-xs font-bold text-blue-800">{t('financeDashboard.openingsTitle')}</div>
      <ul className="max-h-60 overflow-y-auto divide-y divide-slate-100">
        {openings.map((o, i) => (
          <li key={`${o.id}-${i}`} className="flex flex-wrap items-center justify-between gap-x-4 py-1.5 text-xs text-slate-700">
            <span className="font-bold" dir="auto">{o.name}</span>
            <span><span dir="ltr">{fmt(o.amount)}</span> {isAr ? 'ج.م' : 'L.E.'}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};
