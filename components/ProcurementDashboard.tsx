import React, { useMemo } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  ProcLine, ProcFilter, SlaState, TrackSummary, ActionRow,
  summarizeTrack, topSuppliersByOpenValue, buildActionQueue, formatHours, procFilterIsEmpty,
  slaLimitHrs, CONTRACT_EXPIRY_DAYS, SLA_RISK_FRACTION
} from '../shared/procurementDashboard';

export type ProcTrack = 'purchases' | 'outsourcing';
export type ProcNavigate = (tab: ProcTrack | 'history', filter?: ProcFilter | null, search?: string) => void;

// SLA colours: green = within SLA, amber = at risk, red = overdue, grey = this status has no SLA. Each is always paired with a text label.
export const SLA_COLOR: Record<SlaState, string> = { ok: '#059669', risk: '#d97706', overdue: '#dc2626', none: '#64748b' };
const SLA_ORDER: SlaState[] = ['ok', 'risk', 'overdue', 'none'];

interface Props {
  purchaseLines: ProcLine[];
  outsourcingLines: ProcLine[];
  settings: any;
  nowMs: number;
  onNavigate: ProcNavigate;
}

const fmtNum = (n: number) => (Number.isFinite(n) ? n.toLocaleString(undefined, { maximumFractionDigits: 0 }) : '0');

// Human text for a filter (used by the chip bar on the filtered tabs).
export const describeProcFilter = (f: ProcFilter | null | undefined, t: (k: string, p?: Record<string, string>) => string): string[] => {
  const parts: string[] = [];
  if (!f || procFilterIsEmpty(f)) return parts;
  if (f.statuses && f.statuses.length) {
    const s0 = f.statuses[0];
    const key = s0 === 'RUNNING_OUTSOURCING_CONTRACT' ? 'RUNNING_CONTRACT' : (['RECEIVED', 'STOCKED', 'RESERVED'].includes(s0) ? 'RECEIVED' : s0);
    parts.push(t(`procurement.dashboard.stage.${key}`) || s0);
  }
  if (f.sla) parts.push(t(`procurement.dashboard.sla.${f.sla}`));
  if (f.supplier) parts.push(`${t('procurement.dashboard.supplier')}: ${f.supplier}`);
  if (f.expiring) parts.push(t('procurement.dashboard.kpi.expiring'));
  return parts;
};

const Panel: React.FC<{ title: string; subtitle?: string; right?: React.ReactNode; children: React.ReactNode; testId?: string }> = ({ title, subtitle, right, children, testId }) => (
  <section className="bg-white rounded-[2rem] border border-slate-200 shadow-sm p-6" data-testid={testId}>
    <div className="flex items-start justify-between gap-3 mb-5">
      <div>
        <h3 className="text-sm font-black uppercase tracking-widest text-slate-800">{title}</h3>
        {subtitle && <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mt-1">{subtitle}</p>}
      </div>
      {right}
    </div>
    {children}
  </section>
);

// Stacked column chart: one column per pipeline stage, split by SLA state. Every segment and every total is a link into the filtered tab.
const StageBars: React.FC<{ summary: TrackSummary; onNavigate: ProcNavigate }> = ({ summary, onNavigate }) => {
  const { t } = useLanguage();
  const track = summary.track;
  const max = Math.max(1, ...summary.stages.map(s => s.total));
  const H = 150;
  return (
    <div className="flex items-end gap-2 overflow-x-auto pb-1" role="group" aria-label={t('procurement.dashboard.chart.stages')}>
      {summary.stages.map(stage => {
        const label = t(`procurement.dashboard.stage.${stage.key}`);
        return (
          <div key={stage.key} className="flex flex-col items-center min-w-[52px] flex-1" data-testid={`pd-stage-${track}-${stage.key}`}>
            <button
              type="button"
              disabled={stage.total === 0}
              onClick={() => onNavigate(track, { statuses: stage.statuses })}
              className="text-lg font-black text-slate-800 hover:text-blue-600 disabled:text-slate-300 disabled:cursor-default mb-1"
              aria-label={`${label}: ${stage.total}`}
              data-testid={`pd-stage-total-${track}-${stage.key}`}
            >{stage.total}</button>
            <div className="flex flex-col-reverse w-10 rounded-xl overflow-hidden bg-slate-100" style={{ height: H }}>
              {SLA_ORDER.map(state => {
                const n = (stage as any)[state] as number;
                if (!n) return null;
                const h = Math.max(18, Math.round((n / max) * H));
                return (
                  <button
                    key={state}
                    type="button"
                    onClick={() => onNavigate(track, { statuses: stage.statuses, sla: state === 'none' ? undefined : state })}
                    className="w-full text-[11px] font-black text-white hover:brightness-110 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    style={{ height: h, backgroundColor: SLA_COLOR[state] }}
                    title={`${label} · ${t(`procurement.dashboard.sla.${state}`)}: ${n}`}
                    aria-label={`${label} · ${t(`procurement.dashboard.sla.${state}`)}: ${n}`}
                    data-testid={`pd-seg-${track}-${stage.key}-${state}`}
                  >{n}</button>
                );
              })}
            </div>
            <span className="mt-2 text-[9px] font-black uppercase tracking-normal text-slate-500 text-center leading-tight break-words max-w-[64px]">{label}</span>
          </div>
        );
      })}
    </div>
  );
};

// SLA health donut for one track. Slices are links; the legend repeats the same links with their counts and names.
const SlaDonut: React.FC<{ summary: TrackSummary; onNavigate: ProcNavigate }> = ({ summary, onNavigate }) => {
  const { t } = useLanguage();
  const track = summary.track;
  const total = summary.sla.ok + summary.sla.risk + summary.sla.overdue;
  const slices: Array<'overdue' | 'risk' | 'ok'> = ['overdue', 'risk', 'ok'];
  let offset = 25; // start at 12 o'clock
  return (
    <div className="flex flex-col items-center gap-3" data-testid={`pd-donut-${track}`}>
      <svg viewBox="0 0 42 42" width="150" height="150" role="img" aria-label={t('procurement.dashboard.chart.sla')}>
        <circle cx="21" cy="21" r="15.915" fill="none" stroke="#e2e8f0" strokeWidth="6" />
        {total > 0 && slices.map(state => {
          const n = summary.sla[state];
          if (!n) return null;
          const pct = (n / total) * 100;
          const el = (
            <circle
              key={state}
              cx="21" cy="21" r="15.915" fill="none"
              stroke={SLA_COLOR[state]} strokeWidth="6"
              strokeDasharray={`${pct} ${100 - pct}`} strokeDashoffset={offset}
              style={{ cursor: 'pointer', pointerEvents: 'stroke' }}
              onClick={() => onNavigate(track, { sla: state })}
              data-testid={`pd-slice-${track}-${state}`}
              role="button" tabIndex={0}
              aria-label={`${t(`procurement.dashboard.sla.${state}`)}: ${n}`}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onNavigate(track, { sla: state }); }}
            ><title>{`${t(`procurement.dashboard.sla.${state}`)}: ${n}`}</title></circle>
          );
          offset -= pct;
          return el;
        })}
        <text x="21" y="22.5" textAnchor="middle" fontSize="7" fontWeight="900" fill="#0f172a">{total}</text>
      </svg>
      <div className="flex flex-col gap-1 w-full">
        {slices.map(state => (
          <button
            key={state}
            type="button"
            disabled={!summary.sla[state]}
            onClick={() => onNavigate(track, { sla: state })}
            className="flex items-center justify-between gap-3 text-[10px] font-black uppercase tracking-wider text-slate-600 hover:text-blue-600 disabled:text-slate-300 disabled:cursor-default"
            data-testid={`pd-legend-${track}-${state}`}
          >
            <span className="flex items-center gap-2"><span className="inline-block w-3 h-3 rounded-full" style={{ backgroundColor: SLA_COLOR[state] }}></span>{t(`procurement.dashboard.sla.${state}`)}</span>
            <span>{summary.sla[state]}</span>
          </button>
        ))}
      </div>
    </div>
  );
};

const SupplierBars: React.FC<{ rows: Array<{ supplier: string; value: number; lines: number }>; track: ProcTrack; onNavigate: ProcNavigate; heading?: string }> = ({ rows, track, onNavigate, heading }) => {
  const max = Math.max(1, ...rows.map(r => r.value));
  if (rows.length === 0) return null;
  return (
    <div className="space-y-2">
      {heading && <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">{heading}</p>}
      {rows.map((r, i) => (
        <button
          key={r.supplier}
          type="button"
          onClick={() => onNavigate(track, { supplier: r.supplier })}
          className="w-full text-left group"
          data-testid={`pd-supplier-${track}-${i}`}
          aria-label={`${r.supplier}: ${fmtNum(r.value)}`}
        >
          <div className="flex justify-between text-[11px] font-black text-slate-700 group-hover:text-blue-600">
            <span className="truncate pr-3">{r.supplier}</span>
            <span>{fmtNum(r.value)}</span>
          </div>
          <div className="h-3 rounded-full bg-slate-100 overflow-hidden mt-1">
            <div className="h-full rounded-full bg-blue-600 group-hover:bg-blue-500" style={{ width: `${Math.max(4, (r.value / max) * 100)}%` }}></div>
          </div>
        </button>
      ))}
    </div>
  );
};

interface TileProps {
  testId: string;
  label: string;
  hint?: string;
  color: string;
  stateText?: string;
  purchases?: number;
  outsourcing?: number;
  onPurchases?: () => void;
  onOutsourcing?: () => void;
}
const KpiTile: React.FC<TileProps> = ({ testId, label, hint, color, stateText, purchases = 0, outsourcing = 0, onPurchases, onOutsourcing }) => {
  const { t } = useLanguage();
  const total = purchases + outsourcing;
  const main = onPurchases && onOutsourcing ? (outsourcing > purchases ? onOutsourcing : onPurchases) : (onOutsourcing || onPurchases);
  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden flex flex-col" data-testid={testId}>
      <div className="h-1.5" style={{ backgroundColor: color }}></div>
      <button type="button" onClick={main} className="text-left p-5 pb-3 hover:bg-slate-50 transition-colors flex-1" data-testid={`${testId}-main`} aria-label={`${label}: ${total}`}>
        <p className="text-[10px] font-black uppercase tracking-widest text-slate-500">{label}</p>
        <p className="text-4xl font-black mt-2" style={{ color }}>{total}</p>
        {stateText && <p className="text-[10px] font-black uppercase tracking-wider mt-1" style={{ color }}>{stateText}</p>}
        {hint && <p className="text-[10px] font-bold text-slate-400 mt-1 leading-snug">{hint}</p>}
      </button>
      <div className="flex border-t border-slate-100 text-[9px] font-black uppercase tracking-wider">
        {onPurchases && (
          <button type="button" onClick={onPurchases} disabled={!purchases} className="flex-1 py-2 hover:bg-blue-50 hover:text-blue-600 text-slate-600 disabled:text-slate-300 disabled:hover:bg-transparent disabled:cursor-default" data-testid={`${testId}-purchases`}>
            {t('procurement.dashboard.trackShort.purchases')} {purchases}
          </button>
        )}
        {onOutsourcing && (
          <button type="button" onClick={onOutsourcing} disabled={!outsourcing} className="flex-1 py-2 border-l border-slate-100 hover:bg-blue-50 hover:text-blue-600 text-slate-600 disabled:text-slate-300 disabled:hover:bg-transparent disabled:cursor-default" data-testid={`${testId}-outsourcing`}>
            {t('procurement.dashboard.trackShort.outsourcing')} {outsourcing}
          </button>
        )}
      </div>
    </div>
  );
};

export const ProcurementDashboard: React.FC<Props> = ({ purchaseLines, outsourcingLines, settings, nowMs, onNavigate }) => {
  const { t } = useLanguage();

  const pSum = useMemo(() => summarizeTrack(purchaseLines, 'purchases', settings, nowMs), [purchaseLines, settings, nowMs]);
  const oSum = useMemo(() => summarizeTrack(outsourcingLines, 'outsourcing', settings, nowMs), [outsourcingLines, settings, nowMs]);
  const pSuppliers = useMemo(() => topSuppliersByOpenValue(purchaseLines, 5), [purchaseLines]);
  const oSuppliers = useMemo(() => topSuppliersByOpenValue(outsourcingLines, 5), [outsourcingLines]);
  const queueAll = useMemo(() => {
    const all: ActionRow[] = [
      ...buildActionQueue(purchaseLines, 'purchases', settings, nowMs, 1000),
      ...buildActionQueue(outsourcingLines, 'outsourcing', settings, nowMs, 1000),
    ];
    all.sort((a, b) => a.rank - b.rank || (a.rank === 2 ? ((a.daysLeft ?? 0) - (b.daysLeft ?? 0)) : (a.remainingHrs - b.remainingHrs)));
    return all;
  }, [purchaseLines, outsourcingLines, settings, nowMs]);
  const queue = queueAll.slice(0, 8);

  const overdueTotal = pSum.sla.overdue + oSum.sla.overdue;
  const riskTotal = pSum.sla.risk + oSum.sla.risk;
  const stageOf = (sum: TrackSummary, key: string) => sum.stages.find(s => s.key === key);
  const stageTile = (key: string, statuses: string[]) => {
    const p = stageOf(pSum, key); const o = stageOf(oSum, key);
    const od = (p?.overdue || 0) + (o?.overdue || 0); const rk = (p?.risk || 0) + (o?.risk || 0);
    const total = (p?.total || 0) + (o?.total || 0);
    const color = od > 0 ? SLA_COLOR.overdue : rk > 0 ? SLA_COLOR.risk : total > 0 ? SLA_COLOR.ok : SLA_COLOR.none;
    const stateText = od > 0 ? `${od} ${t('procurement.dashboard.sla.overdue')}` : rk > 0 ? `${rk} ${t('procurement.dashboard.sla.risk')}` : total > 0 ? t('procurement.dashboard.sla.ok') : undefined;
    return {
      color, stateText, purchases: p?.total || 0, outsourcing: o?.total || 0,
      onPurchases: () => onNavigate('purchases', { statuses }),
      onOutsourcing: () => onNavigate('outsourcing', { statuses }),
    };
  };

  const rowText = (r: ActionRow): { text: string; color: string } => {
    if (r.state === 'overdue') return { text: `${t('procurement.dashboard.sla.overdue')} ${formatHours(r.remainingHrs)}`, color: SLA_COLOR.overdue };
    if (r.state === 'risk') return { text: `${formatHours(r.remainingHrs)} ${t('procurement.dashboard.left')}`, color: SLA_COLOR.risk };
    const d = r.daysLeft ?? 0;
    return { text: d >= 0 ? `${t('procurement.dashboard.endsIn')} ${Math.ceil(d)}d` : `${t('procurement.dashboard.endedAgo')} ${Math.floor(-d)}d`, color: SLA_COLOR.risk };
  };

  const totalLines = purchaseLines.length + outsourcingLines.length;
  const limits = [
    ['PENDING_OFFER', slaLimitHrs('PENDING_OFFER', settings)],
    ['RFP_SENT', slaLimitHrs('RFP_SENT', settings)],
    ['AWARDED', slaLimitHrs('AWARDED', settings)],
    ['ORDERED', slaLimitHrs('ORDERED', settings)],
  ] as Array<[string, number]>;

  return (
    <div className="space-y-6" data-testid="procurement-dashboard">
      {/* Header + SLA legend */}
      <div className="bg-white rounded-[2rem] border border-slate-200 shadow-sm p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tight flex items-center gap-3">
            <i className="fa-solid fa-gauge-high text-blue-600"></i> {t('procurement.dashboard.title')}
          </h2>
          <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">
            {t('procurement.dashboard.subtitle', { count: String(totalLines) })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] font-black uppercase tracking-wider text-slate-600" data-testid="pd-legend">
          {(['ok', 'risk', 'overdue', 'none'] as SlaState[]).map(s => (
            <span key={s} className="flex items-center gap-2"><span className="inline-block w-3 h-3 rounded-full" style={{ backgroundColor: SLA_COLOR[s] }}></span>{t(`procurement.dashboard.sla.${s}`)}</span>
          ))}
        </div>
      </div>

      {/* Alert banner: what needs doing now */}
      {overdueTotal > 0 ? (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3" role="alert" data-testid="pd-banner-overdue">
          <p className="text-sm font-black text-rose-700 flex items-center gap-3">
            <i className="fa-solid fa-triangle-exclamation"></i>
            {t('procurement.dashboard.banner.overdue', { count: String(overdueTotal) })}
          </p>
          <button type="button" onClick={() => onNavigate(pSum.sla.overdue >= oSum.sla.overdue ? 'purchases' : 'outsourcing', { sla: 'overdue' })}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-black uppercase tracking-widest" data-testid="pd-banner-review">
            {t('procurement.dashboard.banner.review')}
          </button>
        </div>
      ) : riskTotal > 0 ? (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3" role="status" data-testid="pd-banner-risk">
          <p className="text-sm font-black text-amber-800 flex items-center gap-3"><i className="fa-solid fa-clock"></i>{t('procurement.dashboard.banner.risk', { count: String(riskTotal) })}</p>
          <button type="button" onClick={() => onNavigate(pSum.sla.risk >= oSum.sla.risk ? 'purchases' : 'outsourcing', { sla: 'risk' })}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-black uppercase tracking-widest" data-testid="pd-banner-review">
            {t('procurement.dashboard.banner.review')}
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4" role="status" data-testid="pd-banner-ok">
          <p className="text-sm font-black text-emerald-800 flex items-center gap-3"><i className="fa-solid fa-circle-check"></i>{t('procurement.dashboard.banner.ok')}</p>
        </div>
      )}

      {/* KPI tiles */}
      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <KpiTile testId="pd-kpi-overdue" label={t('procurement.dashboard.kpi.overdue')} hint={t('procurement.dashboard.kpi.overdueHint')} color={SLA_COLOR.overdue}
          purchases={pSum.sla.overdue} outsourcing={oSum.sla.overdue}
          onPurchases={() => onNavigate('purchases', { sla: 'overdue' })} onOutsourcing={() => onNavigate('outsourcing', { sla: 'overdue' })} />
        <KpiTile testId="pd-kpi-risk" label={t('procurement.dashboard.kpi.risk')} hint={t('procurement.dashboard.kpi.riskHint', { pct: String(Math.round(SLA_RISK_FRACTION * 100)) })} color={SLA_COLOR.risk}
          purchases={pSum.sla.risk} outsourcing={oSum.sla.risk}
          onPurchases={() => onNavigate('purchases', { sla: 'risk' })} onOutsourcing={() => onNavigate('outsourcing', { sla: 'risk' })} />
        <KpiTile testId="pd-kpi-pending" label={t('procurement.dashboard.kpi.pending')} hint={t('procurement.dashboard.kpi.pendingHint')} {...stageTile('PENDING_OFFER', ['PENDING_OFFER'])} />
        <KpiTile testId="pd-kpi-awarded" label={t('procurement.dashboard.kpi.awarded')} hint={t('procurement.dashboard.kpi.awardedHint')} {...stageTile('AWARDED', ['AWARDED'])} />
        <KpiTile testId="pd-kpi-ordered" label={t('procurement.dashboard.kpi.ordered')} hint={t('procurement.dashboard.kpi.orderedHint')} {...stageTile('ORDERED', ['ORDERED'])} />
        <KpiTile testId="pd-kpi-expiring" label={t('procurement.dashboard.kpi.expiring')} hint={t('procurement.dashboard.kpi.expiringHint', { days: String(CONTRACT_EXPIRY_DAYS) })}
          color={oSum.expiring > 0 ? SLA_COLOR.risk : SLA_COLOR.none} outsourcing={oSum.expiring}
          onOutsourcing={() => onNavigate('outsourcing', { expiring: true })} />
      </div>

      {/* Pipelines per tab */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {([['purchases', pSum, 'fa-truck-field'], ['outsourcing', oSum, 'fa-handshake-angle']] as Array<[ProcTrack, TrackSummary, string]>).map(([track, sum, icon]) => (
          <Panel
            key={track}
            testId={`pd-panel-${track}`}
            title={t(`procurement.dashboard.track.${track}`)}
            subtitle={t('procurement.dashboard.openLines', { count: String(sum.total) })}
            right={
              <button type="button" onClick={() => onNavigate(track)} className="px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-700 text-white text-[9px] font-black uppercase tracking-widest flex items-center gap-2 whitespace-nowrap" data-testid={`pd-open-${track}`}>
                <i className={`fa-solid ${icon}`}></i> {t('procurement.dashboard.openTab')}
              </button>
            }
          >
            {sum.total === 0 ? (
              <p className="text-xs font-bold text-slate-400 py-10 text-center">{t('procurement.dashboard.empty')}</p>
            ) : (
              <div className="flex flex-col md:flex-row gap-6 items-start">
                <div className="flex-1 min-w-0 w-full"><StageBars summary={sum} onNavigate={onNavigate} /></div>
                <div className="w-full md:w-44 shrink-0"><SlaDonut summary={sum} onNavigate={onNavigate} /></div>
              </div>
            )}
          </Panel>
        ))}
      </div>

      {/* Suppliers + action queue */}
      <div className="grid grid-cols-1 xl:grid-cols-5 gap-6">
        <div className="xl:col-span-2">
          <Panel title={t('procurement.dashboard.suppliers.title')} subtitle={t('procurement.dashboard.suppliers.subtitle')} testId="pd-panel-suppliers">
            {pSuppliers.length === 0 && oSuppliers.length === 0 ? (
              <p className="text-xs font-bold text-slate-400 py-6 text-center">{t('procurement.dashboard.suppliers.empty')}</p>
            ) : (
              <div className="space-y-5">
                <SupplierBars rows={pSuppliers} track="purchases" onNavigate={onNavigate} heading={oSuppliers.length ? t('procurement.dashboard.track.purchases') : undefined} />
                <SupplierBars rows={oSuppliers} track="outsourcing" onNavigate={onNavigate} heading={pSuppliers.length ? t('procurement.dashboard.track.outsourcing') : undefined} />
              </div>
            )}
          </Panel>
        </div>
        <div className="xl:col-span-3">
          <Panel
            title={t('procurement.dashboard.queue.title')}
            subtitle={t('procurement.dashboard.queue.subtitle', { shown: String(queue.length), total: String(queueAll.length) })}
            testId="pd-panel-queue"
          >
            {queue.length === 0 ? (
              <p className="text-xs font-bold text-slate-400 py-6 text-center" data-testid="pd-queue-empty">{t('procurement.dashboard.queue.empty')}</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {queue.map((r, i) => {
                  const rt = rowText(r);
                  return (
                    <li key={`${r.orderId}-${r.status}-${i}`}>
                      <button
                        type="button"
                        onClick={() => onNavigate(r.track, r.state === 'expiring' ? { expiring: true } : { statuses: [r.status] }, r.orderNumber)}
                        className="w-full flex items-center gap-4 py-3 text-left hover:bg-slate-50 rounded-xl px-2"
                        data-testid={`pd-queue-row-${i}`}
                      >
                        <span className="w-1.5 self-stretch rounded-full" style={{ backgroundColor: r.state === 'overdue' ? SLA_COLOR.overdue : SLA_COLOR.risk }}></span>
                        <span className="flex-1 min-w-0">
                          <span className="block text-xs font-black text-slate-800 truncate">{r.orderNumber}{r.customerRef ? ` · ${r.customerRef}` : ''}</span>
                          <span className="block text-[10px] font-bold text-slate-500 truncate">{r.description}{r.customer ? ` · ${r.customer}` : ''}</span>
                        </span>
                        <span className="hidden sm:block text-[9px] font-black uppercase tracking-wider text-slate-500 whitespace-nowrap">
                          {r.action ? t(`procurement.dashboard.action.${r.action}`) : t(`procurement.dashboard.stage.${r.status}`)}
                        </span>
                        <span className="text-[10px] font-black uppercase tracking-wider whitespace-nowrap" style={{ color: rt.color }}>{rt.text}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>
        </div>
      </div>

      {/* SLA limits + history link */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white rounded-[2rem] border border-slate-200 shadow-sm p-6" data-testid="pd-limits">
          <h3 className="text-sm font-black uppercase tracking-widest text-slate-800 mb-3">{t('procurement.dashboard.limits.title')}</h3>
          <div className="flex flex-wrap gap-x-6 gap-y-2 text-[11px] font-black uppercase tracking-wider text-slate-600">
            {limits.map(([k, h]) => (<span key={k}>{t(`procurement.dashboard.stage.${k}`)}: <span className="text-slate-900">{h}h</span></span>))}
          </div>
          <p className="text-[10px] font-bold text-slate-400 mt-3">{t('procurement.dashboard.limits.note', { pct: String(Math.round(SLA_RISK_FRACTION * 100)) })}</p>
        </div>
        <button type="button" onClick={() => onNavigate('history')} className="bg-slate-900 hover:bg-slate-800 text-white rounded-[2rem] shadow-sm p-6 text-left flex items-center gap-4" data-testid="pd-open-history">
          <i className="fa-solid fa-clock-rotate-left text-2xl text-blue-400"></i>
          <span>
            <span className="block text-sm font-black uppercase tracking-widest">{t('procurement.dashboard.history.title')}</span>
            <span className="block text-[10px] font-bold text-slate-400 mt-1">{t('procurement.dashboard.history.subtitle')}</span>
          </span>
        </button>
      </div>
    </div>
  );
};
