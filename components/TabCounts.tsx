import React from 'react';

// How many entries wait in each tab of a screen, on the page itself: the tabs are in the side menu, which is folded most of the time.
export interface TabCount { tab: string; label: string; count: number; alert?: boolean }

export const TabCounts: React.FC<{ counts: TabCount[]; testid: string; rtl?: boolean }> = ({ counts, testid, rtl }) =>
  counts.length === 0 ? null : (
    <div data-testid={testid} dir={rtl ? 'rtl' : undefined} className="flex flex-wrap items-center gap-2">
      {counts.map(c => (
        <span key={c.tab} data-testid={`${testid}-${c.tab}`} className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[12px] font-semibold ${c.alert ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-white border-slate-200 text-slate-600'}`}>
          {c.alert && <i className="fa-solid fa-triangle-exclamation"></i>}
          {c.label} <span className={`px-1.5 rounded-full text-white text-[11px] font-bold ${c.alert ? 'bg-rose-600' : 'bg-blue-600'}`}>{c.count}</span>
        </span>
      ))}
    </div>
  );
