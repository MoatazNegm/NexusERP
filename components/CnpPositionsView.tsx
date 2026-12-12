// R47 WP4 (design erp-cnp-design.md 3.5): Finance > CnP positions. Income, Expense and Net of every CnP (Cost & Profit) account in
// a date range, plus the Unallocated remainder and the Total, with a drill-down of each account's entries, print and Excel.
// Read only: the figures are the server's (GET /api/v1/finance/cnp/positions and /entries); this screen only shows, filters and
// prints them. Mounted by the Finance module (WP3) as tab 'cnp'; visible to finance, management and admin (the server checks).
// R48 WP-C (design erp-cnp-r48-design.md 3.5): "Analyse by" one of 10 kinds (CnP accounts = the R47 list above, unchanged, the
// default; customers, suppliers, orders, projects, wallets, cash boxes and banks, ledger accounts, tax, users), a slice (only entries
// tagged with a value of another kind), "show values with no movement" (paged by 200, searched by the server), the reconcile line
// against the operations log, and a drill-down with the cash box / bank, the counter account, order, project and all tags.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { dataService } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import { canonName } from '../shared/accountMoves';
import { printReport, exportReportExcel, ReportMeta, ReportTable, fileStamp } from '../utils/reportExport';
import type { CnpPositions, CnpPositionRow, CnpEntryRow, CnpDimensionPositions, CnpDimensionEntry, CnpDimensionValue, CnpAccount, CnpTag } from '../types';
import { CnpEntryEditModal } from './CnpEntryEditModal';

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

// R48: the kinds of the "Analyse by" list, in this order; CUSTOM is the default and shows the R47 list (R48-D8)
export const CNP_DIM_KINDS = ['CUSTOM', 'CUSTOMER', 'SUPPLIER', 'ORDER', 'PROJECT', 'WALLET', 'MONEY', 'LEDGER', 'TAX', 'USER'] as const;
// UI CnP all accounts: the extra analysis choice 'All accounts' (the default): the screen asks the server once per kind above and merges the rows
export const CNP_ALL_KIND = 'ALL';
export const cnpDimKindOf = (id: string): string => {
  const s = String(id || '');
  if (s.startsWith('PARTY:')) return 'WALLET';
  const p = s.split(':')[0];
  return (CNP_DIM_KINDS as readonly string[]).includes(p) && p !== 'CUSTOM' ? p : 'CUSTOM';
};
// R48: the tag chips text (screen, print and Excel): name, amount, and where it comes from
export const cnpTagText = (tg: { name: string; nameAr?: string; amount: number; source: string }, isAr: boolean, src: Record<string, string>) =>
  `${isAr ? (tg.nameAr || tg.name) : tg.name} ${fmt(tg.amount)} (${src[tg.source] || tg.source})`;

export const CnpPositionsView: React.FC<{ refreshKey?: number; companyName?: string; printedBy?: string; onOpenLedger?: (ledgerId: string) => void; lastMoveById?: Record<string, string> }> = ({ refreshKey, companyName, printedBy, onOpenLedger, lastMoveById }) => {
  const { language, t } = useLanguage();
  const isAr = language === 'ar';
  const cur = isAr ? 'ج.م' : 'L.E.';
  const month = useMemo(() => cnpMonthRange(), []);
  const [from, setFrom] = useState(month.from);
  const [to, setTo] = useState(month.to);
  const [applied, setApplied] = useState<{ from: string; to: string }>({ from: month.from, to: month.to });
  const [includeInactive, setIncludeInactive] = useState(false);
  const [search, setSearch] = useState('');
  const [data, setData] = useState<(CnpPositions & Partial<CnpDimensionPositions>) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [entries, setEntries] = useState<{ cnpId: string; rows: CnpEntryRow[] } | null>(null);
  const [entriesError, setEntriesError] = useState<string | null>(null);
  const [entriesLoading, setEntriesLoading] = useState(false);
  // R48 state
  const [kind, setKind] = useState<string>(CNP_ALL_KIND);   // UI CnP all accounts: 'All accounts' is the default
  const isAll = kind === CNP_ALL_KIND;
  const [allParts, setAllParts] = useState<{ kind: string; part: CnpDimensionPositions }[]>([]);
  const [slice, setSlice] = useState('');
  const [sliceFind, setSliceFind] = useState('');
  // UI slice typeahead: matches of the already loaded values update while typing (debounce 120 ms), up to 12, Up/Down/Enter/Escape, click applies the slice
  const [sliceQ, setSliceQ] = useState('');
  const [sliceOpen, setSliceOpen] = useState(false);
  const [sliceHi, setSliceHi] = useState(0);
  useEffect(() => { const h = setTimeout(() => setSliceQ(sliceFind), 120); return () => clearTimeout(h); }, [sliceFind]);
  const [includeZeroPick, setIncludeZero] = useState(true);   // UI 1331ui: every account is listed, also one with no movement yet (untick to list only accounts with movements)
  // UI slice fix: with a slice chosen only values that have entries tagged with it are listed; 'Show values with no movement' is for the unsliced view
  const includeZero = includeZeroPick && !slice;
  const [page, setPage] = useState(1);
  const [qApplied, setQApplied] = useState('');
  const [values, setValues] = useState<{ accounts: CnpAccount[]; values: CnpDimensionValue[] } | null>(null);
  const [dimEntries, setDimEntries] = useState<{ cnpId: string; rows: CnpDimensionEntry[] } | null>(null);
  const [edit, setEdit] = useState<CnpDimensionEntry | null>(null);
  const [reload, setReload] = useState(0);
  // the R47 list (no kind sent) unless another kind, a slice or "show values with no movement" is chosen
  const legacy = kind === 'CUSTOM' && !slice && !includeZero;
  // the poll key of the app changes every 5 s; the merged view asks the server ten times, so it follows that key at most every 30 s
  const slowKey = useMemo(() => Math.floor(Date.now() / 30000), [refreshKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // the visible width of the positions table area (the drill-down row is kept to it)
  const tableWrap = useRef<HTMLDivElement | null>(null);
  const [tableW, setTableW] = useState(0);
  const kindLabel = (k: string) => t(`cnpDims.kinds.${k}`);
  const srcText: Record<string, string> = { auto: t('cnpDims.auto'), manual: t('cnpDims.manual'), derived: t('cnpDims.derived') };
  const loadValues = () => { if (!values) dataService.getCnpDimensionValues(true).then(r => setValues({ accounts: r.accounts || [], values: r.values || [] })).catch(() => setValues({ accounts: [], values: [] })); };
  const sliceMatches = useMemo(() => {
    const q = canonName(sliceQ);
    if (!q) return [] as CnpDimensionValue[];
    const grpKind = isAll ? '' : kind;
    return (values?.values || []).filter(v => v.kind !== grpKind && [v.name, v.nameAr, v.id, kindLabel(v.kind)].some(x => canonName(x).includes(q))).slice(0, 12);
  }, [sliceQ, values, kind, isAll, language]); // eslint-disable-line react-hooks/exhaustive-deps
  const pickSlice = (id: string) => { setSlice(id); setSliceFind(''); setSliceQ(''); setSliceOpen(false); setSliceHi(0); };
  const onSliceKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSliceOpen(true); setSliceHi(h => Math.min(sliceMatches.length - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSliceHi(h => Math.max(0, h - 1)); }
    else if (e.key === 'Enter') { if (sliceOpen && sliceMatches[sliceHi]) { e.preventDefault(); pickSlice(sliceMatches[sliceHi].id); } }
    else if (e.key === 'Escape') { setSliceOpen(false); }
  };
  // the server searches only while every value is listed (paged by 200); otherwise the search filters the rows shown, as before
  useEffect(() => {
    if (!includeZero || legacy || isAll) { setQApplied(''); return; }
    const h = setTimeout(() => { setQApplied(search.trim()); setPage(1); }, 150);
    return () => clearTimeout(h);
  }, [search, includeZero, legacy, isAll]);
  useEffect(() => { setPage(1); }, [kind, slice, includeZero, applied]);
  useEffect(() => { if (isAll) setPage(1); }, [search]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!legacy) loadValues(); }, [legacy]); // eslint-disable-line react-hooks/exhaustive-deps

  const rangeError = !from || !to
    ? (isAr ? 'اختر تاريخ البداية وتاريخ النهاية' : 'Choose a start and an end date')
    : from > to ? (isAr ? `تاريخ البداية ${from} بعد تاريخ النهاية ${to}` : `The start date ${from} is after the end date ${to}`) : null;
  const pending = from !== applied.from || to !== applied.to;
  const applyRange = () => { if (!rangeError) setApplied({ from, to }); };

  useEffect(() => {
    if (isAll) return;
    let alive = true;
    setLoading(true);
    (legacy ? dataService.getCnpPositions(applied.from, applied.to, includeInactive)
      : dataService.getCnpDimension(applied.from, applied.to, { kind, slice, includeZero, q: qApplied, page, includeInactive, lang: isAr ? 'ar' : 'en' }) as Promise<any>)
      .then(r => { if (alive) { setData(r); setError(null); } })
      .catch(e => { if (alive) { setData(null); setError(errText(e, isAr)); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [applied, includeInactive, refreshKey, legacy, kind, slice, includeZero, qApplied, page, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // UI CnP all accounts: 'All accounts' = the existing read function asked once per kind (CnP accounts, customers, suppliers, orders, projects,
  // wallets, cash boxes and banks, ledger accounts, tax, users) and the rows merged on this screen. No new API: the figures are the server's.
  useEffect(() => {
    if (!isAll) return;
    let alive = true;
    setLoading(true);
    const skipKind = slice ? cnpDimKindOf(slice) : '';   // the server refuses a slice of the kind it groups by
    const one = async (k: string) => {
      const o = { kind: k, slice, includeZero, includeInactive, lang: isAr ? 'ar' : 'en' };
      const first = await dataService.getCnpDimension(applied.from, applied.to, o);
      const rowsAll = (first.rows || []).slice();
      for (let p = 2; p <= Math.min(first.pages || 1, 25); p++) { const nx = await dataService.getCnpDimension(applied.from, applied.to, { ...o, page: p }); rowsAll.push(...(nx.rows || [])); }
      return { kind: k, part: { ...first, rows: rowsAll } as CnpDimensionPositions };
    };
    Promise.all((CNP_DIM_KINDS as readonly string[]).filter(k => k !== skipKind).map(one))
      .then(parts => {
        if (!alive) return;
        const f = parts[0].part;
        setAllParts(parts);
        setData({ from: f.from, to: f.to, kind: 'ALL' as any, rows: parts.flatMap(x => x.part.rows), unallocated: f.unallocated, totals: f.totals, reconcile: f.reconcile, page: 1, pages: 1, totalRows: parts.reduce((n, x) => n + x.part.rows.length, 0) } as any);
        setError(null);
      })
      .catch(e => { if (alive) { setData(null); setAllParts([]); setError(errText(e, isAr)); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [applied, includeInactive, slowKey, isAll, slice, includeZero, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // the open drill-down follows the applied range; it is closed when the range or the include-disabled choice changes.
  // R47 integration: not on refreshKey - the Finance tab passes the app's 5-second poll key, which closed the drill-down every 5 s.
  useEffect(() => { setOpen(null); setEntries(null); setDimEntries(null); setEntriesError(null); }, [applied, includeInactive, kind, slice, includeZero, page]);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setEntriesLoading(true); setEntriesError(null);
    if (legacy) {
      dataService.getCnpEntries(applied.from, applied.to, open)
        .then(r => { if (alive) setEntries({ cnpId: open, rows: r.rows || [] }); })
        .catch(e => { if (alive) { setEntries(null); setEntriesError(errText(e, isAr)); } })
        .finally(() => { if (alive) setEntriesLoading(false); });
    } else {
      dataService.getCnpDimensionEntries(applied.from, applied.to, isAll ? ((data?.rows || []).find((x: any) => x.cnpId === open) as any)?.kind || kind : kind, open, slice)
        .then(r => { if (alive) setDimEntries({ cnpId: open, rows: r.rows || [] }); })
        .catch(e => { if (alive) { setDimEntries(null); setEntriesError(errText(e, isAr)); } })
        .finally(() => { if (alive) setEntriesLoading(false); });
    }
    return () => { alive = false; };
  }, [open, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = ((data?.rows || []) as CnpPositionRow[]).filter(r => !slice || (Number(r.count) || 0) > 0 || Math.abs(Number(r.income) || 0) + Math.abs(Number(r.expense) || 0) > 0.004);
  // 'All accounts': the search also matches the kind name (Customers, Suppliers...)
  const shown = useMemo(() => {
    if (!isAll) return filterCnpRows(rows, search);
    const q = canonName(search);
    if (!q) return rows;
    return rows.filter(r => [r.name, r.nameAr, t(`cnpDims.kinds.${r.kind}`)].some(v => canonName(v).includes(q)));
  }, [rows, search, isAll, language]); // eslint-disable-line react-hooks/exhaustive-deps
  // UI 1331ui: sortable headers; default = Last movement, newest first. The sort only orders the rows the screen already has.
  type SortKey = 'name' | 'kind' | 'income' | 'expense' | 'net' | 'count' | 'last';
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'last', dir: 'desc' });
  const lastOf = (id: string): string => String((lastMoveById && lastMoveById[id]) || '');
  const lastMs = (id: string): number => { const v = lastOf(id); if (!v) return NaN; const t0 = Date.parse(v); return Number.isFinite(t0) ? t0 : NaN; };
  const lastText = (id: string): string => {
    const v = lastOf(id); const t0 = lastMs(id);
    if (!v || !Number.isFinite(t0)) return '-';
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
    const d = new Date(t0); const p2 = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
  };
  const clickSort = (key: SortKey) => setSort(o => o.key === key ? { key, dir: o.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: (key === 'name' || key === 'kind') ? 'asc' : 'desc' });
  const sorted = useMemo(() => {
    const k = sort.key, m = sort.dir === 'asc' ? 1 : -1;
    const arr2 = shown.slice();
    arr2.sort((a, b) => {
      if (k === 'last') {
        const x = lastMs(a.cnpId), y = lastMs(b.cnpId);
        const nx = !Number.isFinite(x), ny = !Number.isFinite(y);
        if (nx || ny) return nx && ny ? 0 : nx ? 1 : -1;   // accounts with no movement stay at the bottom either way
        return (x - y) * m;
      }
      if (k === 'name') return m * cnpRowName(a, isAr).localeCompare(cnpRowName(b, isAr));
      if (k === 'kind') return m * (isAll ? kindLabel(String(a.kind)).localeCompare(kindLabel(String(b.kind))) : String(a.kind).localeCompare(String(b.kind)));
      return m * ((Number((a as any)[k]) || 0) - (Number((b as any)[k]) || 0));
    });
    return arr2;
  }, [shown, sort, lastMoveById, isAr, isAll]); // eslint-disable-line react-hooks/exhaustive-deps
  // 'All accounts': every value is on the screen already, so the 200-per-page paging is done here (print and Excel carry all rows)
  const ALL_PAGE = 200;
  const allPages = Math.max(1, Math.ceil(sorted.length / ALL_PAGE));
  const allPage = Math.min(Math.max(1, page), allPages);
  const pageRows = isAll ? sorted.slice((allPage - 1) * ALL_PAGE, allPage * ALL_PAGE) : sorted;
  const pgNow = isAll ? allPage : (data?.page || 1), pgMax = isAll ? allPages : (data?.pages || 1), pgRows = isAll ? sorted.length : (data?.totalRows || 0);
  const sortArrow = (key: SortKey) => sort.key === key ? <i className={`fa-solid ${sort.dir === 'asc' ? 'fa-arrow-up' : 'fa-arrow-down'} text-[9px] ms-1`} data-testid={`cnp-pos-sort-ind-${key}`} data-dir={sort.dir}></i> : null;
  const sortTh = (key: SortKey, label: React.ReactNode, end: boolean) => (
    <th className={`px-4 py-3 ${end ? 'text-end' : 'text-start'} cursor-pointer select-none hover:text-slate-600`} onClick={() => clickSort(key)} data-testid={`cnp-pos-sort-${key}`}
      aria-sort={sort.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>{label}{sortArrow(key)}</th>
  );
  const hidden = rows.length - shown.length;
  const shownSum = useMemo(() => sumCnpRows(shown), [shown]);
  const un = data?.unallocated || { income: 0, expense: 0, net: 0, count: 0 };
  const tot = data?.totals || { income: 0, expense: 0, net: 0 };
  // R47 integration: the server Total also counts disabled accounts the list hides (include disabled unticked), so the empty text
  // shows only when the Total is zero too; otherwise the table keeps the Total line with the server figure.
  const isEmpty = !!data && rows.length === 0 && (isAll || !(Number(un.count) || 0))
    && !(Math.abs(Number(tot.income) || 0) > 0.004 || Math.abs(Number(tot.expense) || 0) > 0.004);
  useEffect(() => {
    const el = tableWrap.current;
    if (!el) return;
    const measure = () => setTableW(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure); }
    const ro = new ResizeObserver(measure); ro.observe(el);
    return () => ro.disconnect();
  }, [data, isEmpty]);
  const unLabel = t('cnpDims.unallocatedKind');   // UI CnP all accounts: the same clear label in the R47 list and in every kind
  const kindCell = (k: string) => legacy ? cnpKindText(k, isAr) : kindLabel(k);
  const rec = data?.reconcile;
  const allRangeText = rec ? t('cnpDims.allRange', { in: `${fmt(rec.totalIn)} ${cur}`, out: `${fmt(rec.totalOut)} ${cur}`, net: `${fmt(rec.net)} ${cur}` }) : '';
  const recText = rec ? `${t('cnpDims.reconcile', { in: `${fmt(rec.totalIn)} ${cur}`, out: `${fmt(rec.totalOut)} ${cur}` })}: ${rec.equal ? t('cnpDims.yes') : t('cnpDims.no')}` : '';
  const sliceName = (id: string) => { const v = (values?.values || []).find(x => x.id === id); return v ? `${kindLabel(v.kind)}: ${isAr ? (v.nameAr || v.name) : v.name}` : id; };
  // the header lines of print and Excel in the R48 views (kind, slice, reconcile); the R47 list prints exactly as before
  const dimLines = (): string[] => legacy ? [] : [t('cnpDims.kindLine', { kind: kindLabel(kind) }), ...(isAll ? [t('cnpDims.allNote')] : []), ...(slice ? [t('cnpDims.sliceLine', { slice: sliceName(slice) })] : []), ...(recText ? [recText] : [])];
  const totalLabel = isAr ? 'الإجمالي' : 'Total';
  const shownLabel = isAr ? `مجموع الحسابات المعروضة (${shown.length})` : `Sum of the accounts shown (${shown.length})`;
  const nameOf = (id: string) => id === CNP_UNALLOCATED_ID ? unLabel : (() => { const r = rows.find(x => x.cnpId === id); return r ? cnpRowName(r, isAr) : id; })();
  const valueHead = legacy ? (isAr ? 'حساب التكلفة والربح' : 'CnP account') : isAll ? t('cnpDims.accountCol') : t('cnpDims.value');
  // UI CnP all accounts: a clear sentence instead of 'No matching CnP accounts' (a search with no hit is told apart from nothing defined / no movement)
  const noMatchText = (rows.length > 0 || search.trim()) ? t('cnpDims.noMatchSearch')
    : (legacy || kind === 'CUSTOM') ? t('cnpDims.noCnp') : t('cnpDims.noKind', { kind: kindLabel(kind) });

  // print and Excel: the screen figures, same header style as Account Status
  const rangeText = data ? `${data.from} → ${data.to}` : `${applied.from} → ${applied.to}`;
  const listTitle = isAr ? 'مراكز التكلفة والربح' : 'CnP positions';
  const entriesTitle = isAr ? 'قيود حساب التكلفة والربح' : 'CnP account entries';
  const metaFor = (title: string, account?: string): ReportMeta => ({ company: companyName || 'Nexus ERP', title, account, range: rangeText, printedBy: printedBy || '', isAr, ...(legacy ? {} : { lines: dimLines() }) });
  const listTable = (): ReportTable => {
    const footer: (string | number | null)[][] = [];
    if (isAll) {
      // 'All accounts': one entry sits under several kinds, so no Total of the rows; the money in / out of the range comes from the operations log
      if (rec) footer.push([allRangeText, '', null, null, null, null, '']);
    } else {
    if (hidden > 0) footer.push([shownLabel, '', shownSum.income, shownSum.expense, shownSum.net, shownSum.count, '']);
    footer.push([unLabel, '', un.income, un.expense, un.net, un.count, '']);
    footer.push([totalLabel, '', tot.income, tot.expense, tot.net, null, '']);
    }
    return {
      sheetName: isAr ? 'المراكز' : 'Positions',
      columns: [{ label: valueHead }, { label: isAr ? 'النوع' : 'Kind' }, { label: isAr ? 'إيراد' : 'Income', align: 'end' },
        { label: isAr ? 'مصروف' : 'Expense', align: 'end' }, { label: isAr ? 'الصافي' : 'Net', align: 'end' }, { label: isAr ? 'عدد القيود' : 'Entries', align: 'end', money: false },
        { label: isAr ? 'آخر حركة' : 'Last movement', money: false }],
      rows: sorted.map(r => [cnpRowName(r, isAr) + (r.active === false ? (isAr ? ' (موقوف)' : ' (disabled)') : ''), kindCell(r.kind), r.income, r.expense, r.net, r.count, lastText(r.cnpId)]),
      footer,
      emptyText: noMatchText,
    };
  };
  // 'All accounts': the per-kind subtotals (also printed and exported under the list)
  const kindSummary = allParts.map(({ kind: k, part }) => {
    const s0 = sumCnpRows(part.rows);
    return { kind: k, values: part.rows.length, income: s0.income, expense: s0.expense, net: s0.net, un: part.unallocated };
  });
  const kindSummaryTable = (): ReportTable => ({
    sheetName: isAr ? 'المجاميع حسب النوع' : 'Subtotals by kind',
    columns: [{ label: t('cnpDims.kind') }, { label: t('cnpDims.valuesCol'), align: 'end', money: false }, { label: isAr ? 'إيراد' : 'Income', align: 'end' }, { label: isAr ? 'مصروف' : 'Expense', align: 'end' },
      { label: isAr ? 'الصافي' : 'Net', align: 'end' }, { label: t('cnpDims.unallocatedKind'), align: 'end' }],
    rows: kindSummary.map(x => [kindLabel(x.kind), x.values, x.income, x.expense, x.net, x.un.net]),
    footer: [], emptyText: '',
  });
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
  // R48 drill-down columns (screen, print and Excel are the same): the cash box / bank and the counter account of every entry
  const dimColumns = [{ label: isAr ? 'التاريخ' : 'Date' }, { label: isAr ? 'البيان' : 'Description' }, { label: t('cnpDims.moneyAccount') }, { label: t('cnpDims.counterAccount') },
    { label: t('cnpDims.order') }, { label: t('cnpDims.project') }, { label: isAr ? 'الطبيعة' : 'Nature' }, { label: isAr ? 'مبلغ القيد' : 'Entry amount', align: 'end' as const },
    { label: isAr ? 'المبلغ المحسوب' : 'Counted', align: 'end' as const }, { label: t('cnpDims.tags'), money: false }];
  const nm = (x: { name: string; nameAr?: string } | null | undefined) => x ? (isAr ? (x.nameAr || x.name) : x.name) : '';
  const dimCells = (e: CnpDimensionEntry) => [String(e.date || '').slice(0, 10), e.description, nm(e.moneyAccount), nm(e.counterAccount), nm(e.order), nm(e.project), natureText(e.nature, isAr), e.amount, e.signed,
    (e.tags || []).map(tg => cnpTagText(tg, isAr, srcText)).join('; ')];
  const dimTable = (id: string, list: CnpDimensionEntry[]): ReportTable => ({
    sheetName: nameOf(id), columns: dimColumns, rows: list.map(dimCells),
    footer: list.length ? entryTotals(list as any).map(tt => [tt.label, '', '', '', '', '', '', null, tt.value, '']) : [],
    emptyText: isAr ? 'لا توجد قيود في هذه الفترة' : 'No entries in this range',
  });
  const drillTable = (): ReportTable | null => legacy ? (entries && open && entries.cnpId === open ? entriesTable(open, entries.rows) : null)
    : (dimEntries && open && dimEntries.cnpId === open ? dimTable(open, dimEntries.rows) : null);
  // UI 1331ui: Print / Excel of ONE account's row: its position line and its movements of the applied range, as the drill-down shows them
  const [rowBusy, setRowBusy] = useState<string | null>(null);
  const rowPosTable = (r: CnpPositionRow): ReportTable => ({
    sheetName: isAr ? 'المركز' : 'Position',
    columns: [{ label: valueHead }, { label: isAr ? 'النوع' : 'Kind' }, { label: isAr ? 'إيراد' : 'Income', align: 'end' }, { label: isAr ? 'مصروف' : 'Expense', align: 'end' },
      { label: isAr ? 'الصافي' : 'Net', align: 'end' }, { label: isAr ? 'عدد القيود' : 'Entries', align: 'end', money: false }, { label: isAr ? 'آخر حركة' : 'Last movement', money: false }],
    rows: [[cnpRowName(r, isAr) + (r.active === false ? (isAr ? ' (موقوف)' : ' (disabled)') : ''), kindCell(r.kind), r.income, r.expense, r.net, r.count, lastText(r.cnpId)]],
    footer: [], emptyText: '',
  });
  const rowReport = async (r: CnpPositionRow, mode: 'print' | 'excel') => {
    setRowBusy(`${mode}:${r.cnpId}`);
    try {
      let et: ReportTable;
      if (legacy) { const x = await dataService.getCnpEntries(applied.from, applied.to, r.cnpId); et = entriesTable(r.cnpId, x.rows || []); }
      else { const x = await dataService.getCnpDimensionEntries(applied.from, applied.to, isAll ? String(r.kind) : kind, r.cnpId, slice); et = dimTable(r.cnpId, x.rows || []); }
      const nm0 = cnpRowName(r, isAr);
      if (mode === 'print') printReport({ ...metaFor(entriesTitle, nm0), landscape: true }, [rowPosTable(r), et]);
      else exportReportExcel(`cnp-account_${fileStamp(nm0)}_${fileStamp(rangeText)}.xlsx`, metaFor(entriesTitle, nm0), [rowPosTable(r), et]);
    } catch (e: any) { setError(errText(e, isAr)); }
    finally { setRowBusy(null); }
  };
  const printList = () => printReport({ ...metaFor(listTitle), landscape: false }, isAll ? [listTable(), kindSummaryTable()] : [listTable()]);
  const excelList = () => {
    const tables = [listTable()]; if (isAll) tables.push(kindSummaryTable());
    const dt = drillTable(); if (dt) tables.push(dt);
    exportReportExcel(legacy ? `cnp-positions_${fileStamp(rangeText)}.xlsx` : `cnp-${fileStamp(kindLabel(kind))}_${fileStamp(rangeText)}.xlsx`, metaFor(listTitle), tables);
  };
  const printEntries = () => { const dt = drillTable(); if (dt && open) printReport({ ...metaFor(entriesTitle, nameOf(open)), landscape: true }, [dt]); };
  const excelEntries = () => { const dt = drillTable(); if (dt && open) exportReportExcel(`cnp-entries_${fileStamp(nameOf(open))}_${fileStamp(rangeText)}.xlsx`, metaFor(entriesTitle, nameOf(open)), [dt]); };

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

  const chipCls: Record<string, string> = { auto: 'bg-violet-50 text-violet-700 border-violet-200', manual: 'bg-amber-50 text-amber-700 border-amber-200', derived: 'bg-slate-50 text-slate-500 border-slate-200 italic' };
  const editLines = (e: CnpDimensionEntry) => (e.tags || []).filter((tg: CnpTag) => tg.source === 'manual')
    .map(tg => ({ cnpId: tg.id, amount: tg.amount, pct: e.amount ? rr2(tg.amount / e.amount * 100) : 0 }));
  // R48 drill-down body: one row per entry with its cash box / bank, counter account, order, project, all tags and the links
  const dimBody = () => !dimEntries || dimEntries.rows.length === 0
    ? <div className="text-[10px] font-bold text-slate-400 italic uppercase" data-testid="cnp-pos-entries-empty">{isAr ? 'لا توجد قيود في هذه الفترة' : 'No entries in this range'}</div>
    : (
      <div className="overflow-x-auto rounded-2xl border border-slate-100 bg-white">
        <table className="w-full text-start min-w-[1100px] text-xs" dir={isAr ? 'rtl' : 'ltr'} data-testid="cnp-dim-entries">
          <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest"><tr>
            {dimColumns.map((c, i) => <th key={i} className={`px-3 py-2 ${c.align === 'end' ? 'text-end' : 'text-start'}`}>{c.label}</th>)}
            <th className="px-3 py-2"></th>
          </tr></thead>
          <tbody>
            {dimEntries.rows.map((e, i) => (
              <tr key={`${e.eventId}-${i}`} className="border-t align-top" data-testid={`cnp-dim-entry-${i}`}>
                <td className="px-3 py-2 whitespace-nowrap">{String(e.date || '').slice(0, 10)}</td>
                <td className="px-3 py-2 break-words">{e.description}</td>
                <td className="px-3 py-2 font-bold" data-testid={`cnp-dim-money-${i}`}>{nm(e.moneyAccount)}</td>
                <td className="px-3 py-2" data-testid={`cnp-dim-counter-${i}`}>{nm(e.counterAccount)}</td>
                <td className="px-3 py-2" data-testid={`cnp-dim-order-${i}`}>{nm(e.order)}</td>
                <td className="px-3 py-2" data-testid={`cnp-dim-project-${i}`}>{nm(e.project)}</td>
                <td className="px-3 py-2"><span className={`px-2 py-0.5 rounded-lg font-black ${e.nature === 'INCOME' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>{natureText(e.nature, isAr)}</span></td>
                <td className="px-3 py-2 text-end whitespace-nowrap">{fmt(e.amount)}</td>
                <td className="px-3 py-2 text-end whitespace-nowrap font-black">{money(e.signed)}</td>
                <td className="px-3 py-2" data-testid={`cnp-dim-tags-${i}`}>
                  <div className="flex flex-wrap gap-1">{(e.tags || []).map((tg, k) => (
                    <span key={k} title={tg.source === 'manual' ? '' : t('cnpDims.locked')} data-testid={`cnp-dim-tag-${i}-${tg.id}`} data-source={tg.source}
                      className={`px-2 py-0.5 rounded-lg border text-[10px] font-bold whitespace-nowrap ${chipCls[tg.source] || chipCls.derived}`}>
                      {tg.source !== 'manual' && <i className="fa-solid fa-lock text-[8px] me-1"></i>}{kindLabel(tg.kind)}: {cnpTagText(tg, isAr, srcText)}
                    </span>))}</div>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {e.ledgerId && onOpenLedger && <button onClick={() => onOpenLedger(String(e.ledgerId))} data-testid={`cnp-dim-open-ledger-${i}`} className="px-2 py-1 rounded-lg text-[9px] font-black uppercase border bg-white text-blue-700 border-blue-200 hover:bg-blue-50 me-1"><i className="fa-solid fa-book me-1"></i>{t('cnpDims.openLedger')}</button>}
                  {e.ledgerId && <button onClick={() => { loadValues(); setEdit(e); }} data-testid={`cnp-dim-edit-${i}`} className="px-2 py-1 rounded-lg text-[9px] font-black uppercase border bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100">{t('cnpDims.editCnp')}</button>}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t-2 border-slate-200" data-testid="cnp-pos-entries-total">
            {entryTotals(dimEntries.rows as any).map(tt => (
              <tr key={tt.key} className={tt.key === 'net' ? 'bg-slate-50' : ''} data-testid={`cnp-pos-entries-total-${tt.key}`}>
                <td colSpan={8} className="px-3 py-2 text-[10px] font-black uppercase tracking-widest text-slate-500">{tt.label}</td>
                <td className="px-3 py-2 text-end whitespace-nowrap font-black">{money(tt.value)}</td>
                <td colSpan={2}></td>
              </tr>
            ))}
          </tfoot>
        </table>
      </div>
    );

  // UI scroll fix: a plain function (not a component defined inside the render): as a component it was a new type on every refresh of the app
  // (every 5 s), so React remounted the drill-down and its table jumped back to the left
  const drillRow = (id: string) => (
    <tr data-testid={`cnp-pos-drill-${id}`}><td colSpan={8} className="px-4 py-4 bg-slate-50/60">
      {/* R48 round 2: the drill-down is as wide as the visible table area and scrolls inside itself (a phone never gets a wider page) */}
      <div className="sticky start-0 min-w-0" style={tableW > 0 ? { maxWidth: Math.max(240, tableW - 32) } : undefined} data-testid={`cnp-pos-drill-box-${id}`}>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{entriesTitle}: {nameOf(id)}</span>
        <span className="flex-1"></span>
        <button onClick={printEntries} disabled={!(legacy ? entries : dimEntries) || entriesLoading} data-testid="cnp-pos-print-entries" className={`${actBtn} !px-4 !py-2 !min-h-[36px] bg-slate-900 text-white`}><i className="fa-solid fa-print"></i> {isAr ? 'طباعة القيود' : 'Print entries'}</button>
        <button onClick={excelEntries} disabled={!(legacy ? entries : dimEntries) || entriesLoading} data-testid="cnp-pos-excel-entries" className={`${actBtn} !px-4 !py-2 !min-h-[36px] bg-emerald-600 text-white`}><i className="fa-solid fa-file-excel"></i> Excel</button>
      </div>
      {entriesLoading ? <div className="text-xs font-bold text-slate-400"><i className="fa-solid fa-spinner fa-spin"></i></div>
        : entriesError ? <div className="text-xs font-bold text-rose-600" data-testid="cnp-pos-entries-error">{entriesError}</div>
        : !legacy ? dimBody()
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
      </div>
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
        </div>
        <div className="flex flex-col md:flex-row md:items-end gap-3 md:gap-4 flex-wrap" data-testid="cnp-dim-controls">
          <label className="flex flex-col gap-1 min-w-0">
            <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest ms-1">{t('cnpDims.kind')}</span>
            <select value={kind} onChange={e => { setKind(e.target.value); if (slice && cnpDimKindOf(slice) === e.target.value) setSlice(''); }} data-testid="cnp-dim-kind"
              className="w-full sm:w-56 px-4 py-3 min-h-[44px] bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold shadow-sm text-sm">
              {[CNP_ALL_KIND, ...CNP_DIM_KINDS].map(k => <option key={k} value={k}>{kindLabel(k)}</option>)}
            </select>
          </label>
          <label className="inline-flex items-center gap-2 text-[11px] font-black text-slate-500 shrink-0 min-h-[44px]">
            <input type="checkbox" checked={includeZeroPick} disabled={!!slice} title={slice ? t('cnpDims.zeroSliceNote') : undefined} onChange={e => setIncludeZero(e.target.checked)} data-testid="cnp-dim-zero" />
            {t('cnpDims.showZero')}
          </label>
          <div className="flex flex-col gap-1 min-w-0 w-full md:w-auto">
            <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest ms-1">{t('cnpDims.slice')}</span>
            <div className="flex flex-col sm:flex-row gap-2 min-w-0">
              <div className="relative w-full sm:w-48" data-testid="cnp-dim-slice-box">
                <input type="text" value={sliceFind} onFocus={() => { loadValues(); setSliceOpen(true); }} onChange={e => { setSliceFind(e.target.value); setSliceOpen(true); setSliceHi(0); }} placeholder={t('cnpDims.sliceSearch')} data-testid="cnp-dim-slice-search"
                  role="combobox" aria-expanded={sliceOpen && sliceMatches.length > 0} aria-autocomplete="list" autoComplete="off"
                  onBlur={() => setTimeout(() => setSliceOpen(false), 150)} onKeyDown={onSliceKey}
                  className="w-full px-4 py-3 min-h-[44px] bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold shadow-sm text-sm" />
                {sliceOpen && sliceQ.trim() && (
                  <ul role="listbox" className="absolute z-30 start-0 mt-1 w-72 max-h-72 overflow-y-auto bg-white border border-slate-200 rounded-2xl shadow-xl py-1" data-testid="cnp-dim-slice-suggest">
                    {sliceMatches.length === 0 && <li className="px-4 py-2 text-xs font-bold text-slate-400 italic" data-testid="cnp-dim-slice-nomatch">{t('cnpDims.sliceNone')}</li>}
                    {sliceMatches.map((v, i) => (
                      <li key={v.id} role="option" aria-selected={i === sliceHi} data-testid="cnp-dim-slice-opt" data-id={v.id}
                        onMouseDown={e => { e.preventDefault(); pickSlice(v.id); }} onMouseEnter={() => setSliceHi(i)}
                        className={`px-4 py-2 text-xs font-bold cursor-pointer flex items-center gap-2 ${i === sliceHi ? 'bg-blue-50 text-blue-700' : 'text-slate-700'}`}>
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-500 text-[10px] shrink-0">{kindLabel(v.kind)}</span>
                        <span className="break-words min-w-0">{isAr ? (v.nameAr || v.name) : v.name}{v.active === false ? ` (${isAr ? 'موقوف' : 'disabled'})` : ''}</span>
                      </li>))}
                  </ul>
                )}
              </div>
              <select value={slice} onFocus={loadValues} onMouseDown={loadValues} onChange={e => setSlice(e.target.value)} data-testid="cnp-dim-slice"
                className="w-full sm:w-72 px-4 py-3 min-h-[44px] bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold shadow-sm text-sm">
                <option value="">{t('cnpDims.noSlice')}</option>
                {slice && !(values?.values || []).some(v => v.id === slice) && <option value={slice}>{sliceName(slice)}</option>}
                {CNP_DIM_KINDS.filter(k => k !== kind).map(k => {
                  const q = canonName(sliceFind);
                  const vs = (values?.values || []).filter(v => v.kind === k && (!q || canonName(v.name).includes(q) || canonName(v.nameAr).includes(q))).slice(0, 300);
                  return vs.length ? <optgroup key={k} label={kindLabel(k)}>{vs.map(v => <option key={v.id} value={v.id}>{isAr ? (v.nameAr || v.name) : v.name}{v.active === false ? ` (${isAr ? 'موقوف' : 'disabled'})` : ''}</option>)}</optgroup> : null;
                })}
              </select>
            </div>
          </div>
          <div className="md:ms-auto w-full md:w-80">
            <input type="text" data-testid="cnp-pos-search" value={search} onChange={e => setSearch(e.target.value)}
              placeholder={isAr ? 'ابحث بأي جزء من اسم الحساب...' : 'Search any part of the account name...'}
              className="w-full px-5 py-3 bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold transition-all shadow-sm" />
          </div>
        </div>
        {isAll && <div className="text-[11px] font-bold text-slate-500 break-words" data-testid="cnp-dim-all-help"><i className="fa-solid fa-circle-info me-1"></i>{t('cnpDims.allNote')}</div>}
        {kind === 'WALLET' && <div className="text-[11px] font-bold text-slate-500 break-words" data-testid="cnp-dim-wallet-help"><i className="fa-solid fa-circle-info me-1"></i>{t('cnpDims.walletHelp')}</div>}
        {kind === 'MONEY' && <div className="text-[11px] font-bold text-slate-500 break-words" data-testid="cnp-dim-money-help"><i className="fa-solid fa-circle-info me-1"></i>{t('cnpDims.moneyHelp')}</div>}
        {rangeError && <div className="text-xs font-bold text-rose-600" data-testid="cnp-pos-range-error">{rangeError}</div>}
        {pending && !rangeError && <div className="text-[11px] font-bold text-blue-600" data-testid="cnp-pos-pending">{isAr ? `القائمة معروضة للفترة ${applied.from} → ${applied.to}؛ اضغط تطبيق` : `The list shows ${applied.from} → ${applied.to}; press Apply`}</div>}
        {error && <div className="text-xs font-bold text-rose-600" data-testid="cnp-pos-error">{error}</div>}
      </div>

      {data && (
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
          {isEmpty ? (
            <div className="p-10 text-center text-xs font-black text-slate-400 uppercase tracking-widest" data-testid="cnp-pos-empty">{legacy ? (isAr ? 'لا توجد قيود تكلفة وربح في هذه الفترة' : 'No CnP movements in this range') : t('cnpDims.noValues')}</div>
          ) : (
            <div className="overflow-x-auto" ref={tableWrap} data-testid="cnp-pos-table-wrap">
              <table className="w-full text-start min-w-[960px] text-sm" data-testid="cnp-pos-table">
                <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest"><tr>
                  {sortTh('name', valueHead, false)}
                  {sortTh('kind', isAr ? 'النوع' : 'Kind', false)}
                  {sortTh('income', isAr ? 'إيراد' : 'Income', true)}
                  {sortTh('expense', isAr ? 'مصروف' : 'Expense', true)}
                  {sortTh('net', isAr ? 'الصافي (إيراد - مصروف)' : 'Net (income - expense)', true)}
                  {sortTh('count', isAr ? 'القيود' : 'Entries', true)}
                  {sortTh('last', isAr ? 'آخر حركة' : 'Last movement', false)}
                  <th className="px-4 py-3 text-end">{isAr ? 'طباعة / تصدير' : 'Print / Excel'}</th>
                </tr></thead>
                <tbody>
                  {shown.length === 0 && <tr><td colSpan={8} className="px-4 py-4 text-xs font-bold text-slate-400 italic break-words whitespace-normal" data-testid="cnp-pos-nomatch">{noMatchText}</td></tr>}
                  {pageRows.map(r => (
                    <React.Fragment key={`${r.kind}|${r.cnpId}`}>
                      <tr className={`border-t cursor-pointer hover:bg-slate-50 ${open === r.cnpId ? 'bg-violet-50/50' : ''}`} onClick={() => toggleOpen(r.cnpId)} data-testid={`cnp-pos-row-${r.cnpId}`}>
                        <td className="px-4 py-3 font-black text-slate-700">
                          <i className={`fa-solid ${open === r.cnpId ? 'fa-chevron-down' : (isAr ? 'fa-chevron-left' : 'fa-chevron-right')} text-[10px] text-slate-400 me-2`}></i>
                          {cnpRowName(r, isAr)}{r.active === false && <span className="ms-2 px-2 py-0.5 rounded-lg bg-slate-100 text-slate-500 text-[10px]" data-testid={`cnp-pos-disabled-${r.cnpId}`}>{isAr ? 'موقوف' : 'disabled'}</span>}
                        </td>
                        <td className="px-4 py-3 text-xs font-bold text-slate-500">{kindCell(r.kind)}</td>
                        {numCells(r)}
                        <td className="px-4 py-3 text-end font-bold text-slate-500">{r.count}</td>
                        <td className="px-4 py-3 text-xs font-bold text-slate-500 whitespace-nowrap" data-testid={`cnp-pos-last-${r.cnpId}`}>{lastText(r.cnpId)}</td>
                        <td className="px-4 py-3 text-end whitespace-nowrap" onClick={e => e.stopPropagation()}>
                          <button onClick={() => rowReport(r, 'print')} disabled={!!rowBusy} data-testid={`cnp-pos-row-print-${r.cnpId}`} title={isAr ? 'طباعة هذا الحساب' : 'Print this account'}
                            className="px-3 py-2 min-h-[36px] rounded-xl text-[10px] font-black uppercase bg-slate-900 text-white hover:bg-black disabled:opacity-40 me-1"><i className="fa-solid fa-print"></i></button>
                          <button onClick={() => rowReport(r, 'excel')} disabled={!!rowBusy} data-testid={`cnp-pos-row-excel-${r.cnpId}`} title={isAr ? 'تصدير هذا الحساب إلى Excel' : 'Export this account to Excel'}
                            className="px-3 py-2 min-h-[36px] rounded-xl text-[10px] font-black uppercase bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-40"><i className="fa-solid fa-file-excel"></i></button>
                        </td>
                      </tr>
                      {open === r.cnpId && drillRow(r.cnpId)}
                    </React.Fragment>
                  ))}
                </tbody>
                {isAll ? (
                  <tfoot className="border-t-2 border-slate-200">
                    {rec && (
                      <tr className="bg-slate-900 text-white" data-testid="cnp-all-range-money">
                        <td className="px-4 py-3 font-black break-words whitespace-normal" colSpan={8}>{allRangeText}</td>
                      </tr>
                    )}
                  </tfoot>
                ) : (
                  <tfoot className="border-t-2 border-slate-200">
                    {hidden > 0 && (
                      <tr className="bg-slate-50/50" data-testid="cnp-pos-shown-sum">
                        <td className="px-4 py-3 text-xs font-black text-slate-500" colSpan={2}>{shownLabel}</td>
                        {numCells(shownSum)}
                        <td className="px-4 py-3 text-end font-bold text-slate-500">{shownSum.count}</td>
                        <td colSpan={2}></td>
                      </tr>
                    )}
                    <tr className={`cursor-pointer hover:bg-slate-50 ${open === CNP_UNALLOCATED_ID ? 'bg-violet-50/50' : ''}`} onClick={() => toggleOpen(CNP_UNALLOCATED_ID)} data-testid="cnp-pos-row-UNALLOCATED">
                      <td className="px-4 py-3 font-black text-slate-500 italic" colSpan={2} title={t('cnpDims.unallocHelp')}>
                        <i className={`fa-solid ${open === CNP_UNALLOCATED_ID ? 'fa-chevron-down' : (isAr ? 'fa-chevron-left' : 'fa-chevron-right')} text-[10px] text-slate-400 me-2`}></i>{unLabel}
                      </td>
                      {numCells(un)}
                      <td className="px-4 py-3 text-end font-bold text-slate-500">{un.count}</td>
                      <td colSpan={2}></td>
                    </tr>
                    {open === CNP_UNALLOCATED_ID && drillRow(CNP_UNALLOCATED_ID)}
                    <tr className="bg-slate-900 text-white" data-testid="cnp-pos-total">
                      <td className="px-4 py-3 font-black uppercase tracking-widest" colSpan={2}>{totalLabel}{hidden > 0 && <span className="ms-2 text-[10px] font-bold normal-case text-slate-300">{isAr ? '(كل الحسابات، بما فيها المخفية بالبحث)' : '(all accounts, including those the search hides)'}</span>}</td>
                      <td className="px-4 py-3 text-end font-black whitespace-nowrap">{fmt(tot.income)} {cur}</td>
                      <td className="px-4 py-3 text-end font-black whitespace-nowrap">{fmt(tot.expense)} {cur}</td>
                      <td className={`px-4 py-3 text-end font-black whitespace-nowrap ${Number(tot.net) < 0 ? 'text-rose-300' : ''}`}>{fmt(tot.net)} {cur}</td>
                      <td className="px-4 py-3" colSpan={3}></td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
          {!legacy && pgMax > 1 && (
            <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-t" data-testid="cnp-dim-paging">
              <button onClick={() => setPage(p => Math.max(1, Math.min(p, pgMax) - 1))} disabled={pgNow <= 1} data-testid="cnp-dim-prev" className={`${actBtn} !py-2 !min-h-[36px] bg-slate-100 text-slate-600`}>{t('cnpDims.prev')}</button>
              <span className="text-xs font-bold text-slate-500" data-testid="cnp-dim-page">{t('cnpDims.page', { page: String(pgNow), pages: String(pgMax), rows: String(pgRows) })}</span>
              <button onClick={() => setPage(p => Math.min(pgMax, Math.min(p, pgMax) + 1))} disabled={pgNow >= pgMax} data-testid="cnp-dim-next" className={`${actBtn} !py-2 !min-h-[36px] bg-slate-100 text-slate-600`}>{t('cnpDims.next')}</button>
            </div>
          )}
          {!isAll && !isEmpty && <div className="px-4 py-3 border-t text-[11px] font-bold text-slate-500 break-words" data-testid="cnp-dim-unalloc-help"><i className="fa-solid fa-circle-info me-1"></i>{t('cnpDims.unallocHelp')}</div>}
          {isAll && !isEmpty && kindSummary.length > 0 && (
            <details className="px-4 py-3 border-t" data-testid="cnp-all-subtotals">
              <summary className="cursor-pointer text-[11px] font-black uppercase tracking-widest text-slate-500">{t('cnpDims.subtotals')}</summary>
              <div className="overflow-x-auto mt-2">
                <table className="w-full text-start text-xs min-w-[640px]" dir={isAr ? 'rtl' : 'ltr'}>
                  <thead className="text-[10px] font-black uppercase text-slate-400 tracking-widest"><tr>
                    <th className="px-3 py-2 text-start">{t('cnpDims.kind')}</th><th className="px-3 py-2 text-end">{t('cnpDims.valuesCol')}</th>
                    <th className="px-3 py-2 text-end">{isAr ? 'إيراد' : 'Income'}</th><th className="px-3 py-2 text-end">{isAr ? 'مصروف' : 'Expense'}</th>
                    <th className="px-3 py-2 text-end">{isAr ? 'الصافي' : 'Net'}</th><th className="px-3 py-2 text-end">{t('cnpDims.unallocatedKind')}</th>
                  </tr></thead>
                  <tbody>{kindSummary.map(x => (
                    <tr key={x.kind} className="border-t" data-testid={`cnp-all-sub-${x.kind}`}>
                      <td className="px-3 py-2 font-black">{kindLabel(x.kind)}</td><td className="px-3 py-2 text-end">{x.values}</td>
                      <td className="px-3 py-2 text-end whitespace-nowrap">{money(x.income, 'text-emerald-700')}</td><td className="px-3 py-2 text-end whitespace-nowrap">{money(x.expense, 'text-slate-700')}</td>
                      <td className="px-3 py-2 text-end whitespace-nowrap font-black">{money(x.net)}</td><td className="px-3 py-2 text-end whitespace-nowrap">{money(x.un.net)} ({x.un.count})</td>
                    </tr>))}</tbody>
                </table>
              </div>
            </details>
          )}
          {rec && <div className={`px-4 py-3 border-t text-[11px] font-bold ${rec.equal ? 'text-emerald-700' : 'text-rose-600'}`} data-testid="cnp-pos-reconcile" data-equal={rec.equal ? 'yes' : 'no'}>{recText}</div>}
        </div>
      )}
      {edit && edit.ledgerId && (
        <CnpEntryEditModal ledgerId={String(edit.ledgerId)} amount={edit.amount} description={edit.description} nature={edit.nature} lines={editLines(edit)} derived={edit.derived}
          accounts={values?.accounts || []} onClose={() => setEdit(null)} onDone={() => { setEdit(null); setReload(x => x + 1); }} />
      )}
    </div>
  );
};

export default CnpPositionsView;
