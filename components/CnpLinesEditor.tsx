// R47 WP2 (design erp-cnp-design.md 3.1, amendments A1 / A2): the CnP (Cost & Profit) lines editor of the Ledger "Add entry"
// popup. Exported for WP3 (CnpEntryEditModal reuses CnpLinesEditor + CnpNatureSelector). The lines inherit Expense / Income from
// the selector of the entry. Rules of a line (design 1.6, the server checks the same): 0..20 lines, an active CnP account at most
// once per entry, a percent (0 < pct <= 100) or an amount (> 0), two decimals, lines add up to at most the entry amount.
// A1 / A2 ("party entry" = a customer or supplier against a cash box / bank): CUSTOM lines keep a percent or amount (carved first,
// they stay in the party's general wallet); ORDER, PROJECT and PARTY (general wallet) lines are PICKS (mode "auto", no value): the
// server fills the picked orders oldest first, the rest goes to the picked project wallet, else the party's general wallet.
// Outside a party entry PARTY accounts are not offered and every line needs a percent or an amount (analytics only).
import React, { useMemo, useRef, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { normalizeAccountText } from '../shared/accountSearch';
import type { CnpAccount, CnpLine, CnpLineInput, CnpNature, CnpTag } from '../types';
import { DIMENSION_LABELS } from '../shared/cnp';
// R48 release 2 (WP-D, design erp-cnp-r48-design.md 3.2 / 3.4): every analysis kind may be picked (CnP accounts, customers, suppliers,
// orders, projects, wallets, cash boxes and banks, ledger accounts, tax, system users); each kind may carry up to the entry amount on
// its own (R48-D1) and has its own Unallocated rest; the kinds the entry's document fixes are shown as locked chips and are not
// offered (R48-D2). Analysis only: nothing here pays a PO, moves a wallet or changes a balance (D3).

export type CnpLineMode = 'pct' | 'amount' | 'auto';
export interface CnpDraftLine { key: string; cnpId: string; mode: CnpLineMode; value: string; }
export interface CnpRefusal { en: string; ar: string; }

export const CNP_LINES_MAX = 20;
export const round2 = (x: number) => Math.round(((Number(x) || 0) + Number.EPSILON) * 100) / 100;
export const fmtLE = (x: number) => round2(x).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const twoDecimals = (v: number) => Math.abs(Math.round(v * 100) - v * 100) < 1e-6;
let seq = 0;
export const newCnpDraftLine = (mode: CnpLineMode = 'pct'): CnpDraftLine => ({ key: `l${Date.now()}_${++seq}`, cnpId: '', mode, value: '' });

// Stored lines (CnpLine: amount + pct) -> editable lines (by amount, so an unchanged edit keeps the stored amounts exactly).
export const cnpLinesToDraft = (lines: CnpLine[] | null | undefined): CnpDraftLine[] =>
  (lines || []).map(l => ({ key: `l${Date.now()}_${++seq}`, cnpId: l.cnpId, mode: 'amount' as CnpLineMode, value: String(round2(l.amount)) }));

// Editable lines -> the request body lines (exactly one of pct / amount; a pick line names only its account, A1 / A2).
export const cnpDraftToInput = (lines: CnpDraftLine[]): CnpLineInput[] => lines.map(l => {
  if (l.mode === 'auto') return { cnpId: l.cnpId };
  const v = round2(Number(l.value));
  return l.mode === 'pct' ? { cnpId: l.cnpId, pct: v } : { cnpId: l.cnpId, amount: v };
});

export const cnpAccountLabel = (a: CnpAccount | null | undefined, isAr: boolean): string => {
  if (!a) return '';
  const base = (isAr && a.nameAr) ? a.nameAr : a.name;
  if (a.kind === 'ORDER') return `${base}${a.customerName ? ' - ' + a.customerName : ''}`;
  return base;   // PROJECT / PARTY names already say whose project / wallet it is (server-derived)
};
// the analysis kind of a pickable account (R47 PARTY = the Wallets kind)
export const dimKindOf = (a: { kind?: string } | null | undefined): string => (!a || !a.kind ? 'CUSTOM' : a.kind === 'PARTY' ? 'WALLET' : a.kind);
const R48_LABEL = (k: string, isAr: boolean): string => { const l = (DIMENSION_LABELS as any) && (DIMENSION_LABELS as any)[k]; return l ? (isAr ? l.ar : l.en) : k; };
export const dimKindLabel = (k: string, isAr: boolean) => R48_LABEL(k, isAr);
export const cnpKindLabel = (k: CnpAccount['kind'], isAr: boolean) => ['CUSTOMER', 'SUPPLIER', 'MONEY', 'LEDGER', 'TAX', 'USER'].includes(String(k)) ? R48_LABEL(String(k), isAr) : k === 'ORDER' ? (isAr ? 'أمر شراء' : 'Order') : k === 'PROJECT' ? (isAr ? 'محفظة مشروع' : 'Project wallet') : k === 'PARTY' ? (isAr ? 'المحفظة العامة' : 'General wallet') : (isAr ? 'حساب تكلفة وربح' : 'CnP account');
const kindLabel = cnpKindLabel;
// A1 / A2: in a party entry every account that is not CUSTOM is a pick (its amount is decided by the server)
export const isPickKind = (k: CnpAccount['kind'] | undefined) => k === 'ORDER' || k === 'PROJECT' || k === 'PARTY';
const pickText = (k: CnpAccount['kind'] | undefined, isAr: boolean) => k === 'ORDER' ? (isAr ? 'الأقدم أولاً' : 'oldest first') : (isAr ? 'الباقي' : 'the rest');

export interface CnpDraftRow { key: string; amount: number | null; pct: number | null; auto: boolean; }
export interface CnpDraftSummary { rows: CnpDraftRow[]; explicit: number; rest: number; hasAuto: boolean; }
// Live figures (same arithmetic as design 1.6): pct line amount = round2(amount * pct / 100); amount line pct = round2(line / amount * 100);
// when every line is a percent and the percents add up to exactly 100, the last line takes the rounding remainder.
export const summarizeCnpDraft = (lines: CnpDraftLine[], amount: number): CnpDraftSummary => {
  const amt = Number(amount) > 0 ? round2(Number(amount)) : 0;
  const rows: CnpDraftRow[] = lines.map(l => {
    const v = Number(l.value);
    if (l.mode === 'auto') return { key: l.key, amount: null, pct: null, auto: true };
    if (l.value === '' || !Number.isFinite(v) || v <= 0) return { key: l.key, amount: null, pct: null, auto: false };
    if (l.mode === 'pct') return { key: l.key, amount: round2(amt * v / 100), pct: round2(v), auto: false };
    return { key: l.key, amount: round2(v), pct: amt > 0 ? round2(v / amt * 100) : null, auto: false };
  });
  const allPct = lines.length > 0 && lines.every(l => l.mode === 'pct') && rows.every(r => r.pct !== null);
  if (allPct && Math.abs(round2(rows.reduce((s, r) => s + (r.pct || 0), 0)) - 100) < 1e-9) {
    const others = round2(rows.slice(0, -1).reduce((s, r) => s + (r.amount || 0), 0));
    rows[rows.length - 1] = { ...rows[rows.length - 1], amount: round2(amt - others) };
  }
  const explicit = round2(rows.reduce((s, r) => s + (r.amount || 0), 0));
  return { rows, explicit, rest: round2(amt - explicit), hasAuto: rows.some(r => r.auto) };
};

// R48-D1: the figures of each kind on its own (pct line amount as above; all-percent lines of one kind adding up to 100 give the
// rounding rest to the last line of that kind). kindOf names the kind of a line ('' = no account yet).
export interface CnpKindSummary { kind: string; allocated: number; unallocated: number; over: boolean; lines: number; }
export const summarizeCnpByKind = (lines: CnpDraftLine[], amount: number, kindOf: (l: CnpDraftLine) => string): CnpKindSummary[] => {
  const amt = Number(amount) > 0 ? round2(Number(amount)) : 0;
  const kinds: string[] = [];
  lines.forEach(l => { const k = kindOf(l); if (k && l.mode !== 'auto' && !kinds.includes(k)) kinds.push(k); });
  return kinds.map(k => {
    const s = summarizeCnpDraft(lines.filter(l => kindOf(l) === k && l.mode !== 'auto'), amt);
    return { kind: k, allocated: s.explicit, unallocated: round2(amt - s.explicit), over: s.explicit > amt + 0.004, lines: s.rows.length };
  });
};

const NR = { en: ' Nothing was recorded.', ar: ' لم يُسجَّل شيء.' };
// Client check before saving (the server checks the same and refuses with the same kind of text). party = A1 / A2 party entry.
export const checkCnpDraft = (lines: CnpDraftLine[], amount: number, accounts: CnpAccount[], party = false, locked: string[] = []): CnpRefusal | null => {
  if (lines.length > CNP_LINES_MAX) return { en: `Refused: an entry has at most ${CNP_LINES_MAX} CnP lines.${NR.en}`, ar: `مرفوض: القيد له ${CNP_LINES_MAX} سطراً على الأكثر من حسابات التكلفة والربح.${NR.ar}` };
  const seen = new Set<string>();
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]; const n = i + 1;
    if (!l.cnpId) return { en: `Refused: CnP line ${n} has no CnP account.${NR.en}`, ar: `مرفوض: السطر ${n} بدون حساب تكلفة وربح.${NR.ar}` };
    const a = accounts.find(x => x.id === l.cnpId);
    if (!a || a.active === false) return { en: `Refused: CnP line ${n} names a CnP account that is disabled or unknown.${NR.en}`, ar: `مرفوض: السطر ${n} يذكر حساب تكلفة وربح موقوفاً أو غير معروف.${NR.ar}` };
    if (seen.has(l.cnpId)) return { en: `Refused: the CnP account "${a.name}" is on the entry twice.${NR.en}`, ar: `مرفوض: حساب التكلفة والربح "${a.nameAr || a.name}" مكرر في القيد.${NR.ar}` };
    seen.add(l.cnpId);
    if (a.kind === 'PARTY' && !party) return { en: `Refused: ${a.name} is a customer or supplier wallet; it is picked only on an entry with that customer or supplier against a cash box or bank.${NR.en}`, ar: `مرفوض: ${a.nameAr || a.name} محفظة عميل أو مورد؛ تُختار فقط في قيد بين ذلك العميل أو المورد وخزينة أو بنك.${NR.ar}` };
    if (party && isPickKind(a.kind)) continue;   // a pick: the server decides its amount (A1 / A2)
    if (locked.includes(dimKindOf(a))) return { en: `Refused: CnP line ${n}: the ${R48_LABEL(dimKindOf(a), false)} of this entry comes from its payer / receiver and is filled automatically (100 %). Remove that line or pick a value of another kind.${NR.en}`, ar: `مرفوض: السطر ${n}: ${R48_LABEL(dimKindOf(a), true)} في هذا القيد يأتي من الدافع / المستلم ويُملأ تلقائياً (100 %). احذف هذا السطر أو اختر قيمة من نوع آخر.${NR.ar}` };
    if (l.mode === 'auto') return { en: `Refused: CnP line ${n} needs a percent or an amount.${NR.en}`, ar: `مرفوض: السطر ${n} يحتاج نسبة أو مبلغاً.${NR.ar}` };
    const v = Number(l.value);
    if (l.mode === 'pct' && (l.value === '' || !Number.isFinite(v) || v <= 0 || v > 100 || !twoDecimals(v))) return { en: `Refused: CnP line ${n}: the percent must be more than 0 and at most 100, with at most two decimals.${NR.en}`, ar: `مرفوض: السطر ${n}: النسبة يجب أن تكون أكبر من صفر وحتى 100 بحد أقصى منزلتين عشريتين.${NR.ar}` };
    if (l.mode === 'amount' && (l.value === '' || !Number.isFinite(v) || v <= 0 || !twoDecimals(v))) return { en: `Refused: CnP line ${n}: the amount must be more than 0 L.E. with at most two decimals.${NR.en}`, ar: `مرفوض: السطر ${n}: المبلغ يجب أن يكون أكبر من صفر بحد أقصى منزلتين عشريتين.${NR.ar}` };
  }
  if (party) {
    const kinds = lines.map(l => (accounts.find(x => x.id === l.cnpId) || ({} as CnpAccount)).kind);
    if (kinds.filter(k => k === 'PROJECT').length > 1) return { en: `Refused: pick at most one project wallet on an entry.${NR.en}`, ar: `مرفوض: اختر محفظة مشروع واحدة على الأكثر في القيد.${NR.ar}` };
    if (kinds.includes('PROJECT') && kinds.includes('PARTY')) return { en: `Refused: pick either the project wallet or the general wallet, not both.${NR.en}`, ar: `مرفوض: اختر محفظة المشروع أو المحفظة العامة، وليس كليهما.${NR.ar}` };
  }
  // R48-D1: each kind may carry up to the entry amount on its own (one kind alone: the R47 text, unchanged)
  const kindOfLine = (l: CnpDraftLine) => dimKindOf(accounts.find(x => x.id === l.cnpId));
  const byKind = summarizeCnpByKind(lines.filter(l => !(party && isPickKind((accounts.find(x => x.id === l.cnpId) || ({} as CnpAccount)).kind))), amount, kindOfLine);
  const bad = byKind.find(k => k.over);
  if (bad && byKind.length === 1 && ['CUSTOM', 'ORDER', 'PROJECT', 'WALLET'].includes(bad.kind)) return { en: `Refused: the CnP lines add up to ${fmtLE(bad.allocated)} L.E., more than the entry amount ${fmtLE(Number(amount) || 0)} L.E.${NR.en}`, ar: `مرفوض: مجموع سطور حسابات التكلفة والربح ${fmtLE(bad.allocated)} ج.م أكبر من مبلغ القيد ${fmtLE(Number(amount) || 0)} ج.م.${NR.ar}` };
  if (bad) return { en: `Refused: the CnP lines of the kind "${R48_LABEL(bad.kind, false)}" add up to ${fmtLE(bad.allocated)} L.E., more than the entry amount ${fmtLE(Number(amount) || 0)} L.E. Each kind may carry at most the entry amount (100 %); lower a line or move it to another kind.${NR.en}`,
    ar: `مرفوض: مجموع سطور النوع "${R48_LABEL(bad.kind, true)}" ${fmtLE(bad.allocated)} ج.م أكبر من مبلغ القيد ${fmtLE(Number(amount) || 0)} ج.م. كل نوع يحمل مبلغ القيد على الأكثر (100 %)؛ اخفض سطراً أو انقله إلى نوع آخر.${NR.ar}` };
  return null;
};

// ---------- a searchable, keyboard-friendly picker (groups and sub-headings), same look as AccountMovePicker ----------
export interface PickOption { key: string; label: string; sub?: string; search: string; }
export interface PickGroup { key: string; label: string; options?: PickOption[]; subgroups?: { key: string; label: string; options: PickOption[] }[]; note?: string; }   // note: shown under a group that offers nothing here (R48: locked kind)
export const SearchPicker: React.FC<{ testId: string; label?: string; valueLabel: string | null; valueSub?: string; placeholder: string; searchPlaceholder: string; groups: PickGroup[]; onPick: (key: string) => void; disabled?: boolean; compact?: boolean }> = ({ testId, label, valueLabel, valueSub, placeholder, searchPlaceholder, groups, onPick, disabled, compact }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const btn = useRef<HTMLButtonElement>(null);
  const nq = normalizeAccountText(q);
  const shown = useMemo(() => groups.map(g => {
    const f = (o: PickOption) => !nq || normalizeAccountText(o.search).includes(nq);
    return { ...g, options: (g.options || []).filter(f), subgroups: (g.subgroups || []).map(s => ({ ...s, options: s.options.filter(f) })).filter(s => s.options.length) };
  }).filter(g => g.options.length || g.subgroups.length || (g.note && !nq)), [groups, nq]);
  const flat = useMemo(() => shown.flatMap(g => [...g.options, ...g.subgroups.flatMap(s => s.options)]), [shown]);
  const pick = (k: string) => { onPick(k); setOpen(false); setQ(''); setActive(0); setTimeout(() => btn.current && btn.current.focus(), 0); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => Math.min(flat.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => Math.max(0, i - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (flat[active]) pick(flat[active].key); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); setQ(''); btn.current && btn.current.focus(); }
  };
  const opt = (o: PickOption) => {
    const idx = flat.indexOf(o);
    return (
      <div key={o.key} role="option" aria-selected={idx === active} data-testid={`${testId}-opt`} data-key={o.key} onMouseDown={e => e.preventDefault()} onClick={() => pick(o.key)}
        className={`p-2 rounded-xl text-xs font-bold cursor-pointer ${idx === active ? 'bg-blue-600 text-white' : 'hover:bg-slate-100 text-slate-700'}`}>
        {o.label}{o.sub ? <span className="text-[9px] opacity-70"> - {o.sub}</span> : null}
      </div>
    );
  };
  return (
    <div className={`space-y-1.5 relative ${compact ? 'min-w-0' : ''}`} data-testid={testId}>
      {label && <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ms-1">{label}</label>}
      <button ref={btn} type="button" disabled={disabled} data-testid={`${testId}-open`} aria-expanded={open} onClick={() => { setOpen(!open); setQ(''); setActive(0); }}
        className={`w-full ${compact ? 'p-2 min-h-[40px] rounded-xl' : 'p-3 min-h-[52px] rounded-2xl'} border-2 text-start text-xs font-black disabled:opacity-50 ${valueLabel ? 'bg-blue-50/40 border-blue-400 text-slate-800' : 'bg-slate-50 border-slate-200 text-slate-400'}`}>
        {valueLabel || placeholder}
        {valueLabel && valueSub && <span className="block text-[9px] font-bold text-slate-400 uppercase">{valueSub}</span>}
      </button>
      {open && (
        <div className="mt-1 bg-white rounded-2xl shadow-xl border border-slate-200 p-3 space-y-2 z-30 absolute inset-x-0 top-full">
          <input autoFocus data-testid={`${testId}-search`} value={q} onKeyDown={onKey} onChange={e => { setQ(e.target.value); setActive(0); }} placeholder={searchPlaceholder} className="w-full p-2 border rounded-xl text-xs font-bold" />
          <div role="listbox" className="max-h-64 overflow-y-auto space-y-2">
            {shown.map(g => (
              <div key={g.key} data-testid={`${testId}-group-${g.key}`}>
                <div className="text-[9px] font-black uppercase tracking-widest text-slate-400 px-1">{g.label} ({g.options.length + g.subgroups.reduce((s, x) => s + x.options.length, 0)})</div>
                {g.note && !g.options.length && !g.subgroups.length && <div data-testid={`${testId}-group-note`} className="text-[10px] font-bold text-slate-400 px-2 py-1 italic">{g.note}</div>}
                {g.options.map(opt)}
                {g.subgroups.map(s => (
                  <div key={s.key} data-testid={`${testId}-sub-${s.key}`} className="ps-2">
                    <div className="text-[9px] font-black text-slate-400 px-1">{s.label}</div>
                    {s.options.map(opt)}
                  </div>
                ))}
              </div>
            ))}
            {!flat.length && <div data-testid={`${testId}-empty`} className="text-xs text-slate-400 p-2">{isAr ? 'لا توجد حسابات مطابقة' : 'No matching account'}</div>}
          </div>
        </div>
      )}
    </div>
  );
};

// ---------- Expense | Income selector ----------
export const CnpNatureSelector: React.FC<{ value: CnpNature | null; onChange: (n: CnpNature) => void; disabled?: boolean }> = ({ value, onChange, disabled }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const pill = (n: CnpNature, en: string, ar: string, tid: string, on: string) => (
    <button type="button" data-testid={tid} aria-pressed={value === n} disabled={disabled} onClick={() => onChange(n)}
      className={`flex-1 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-widest border-2 disabled:opacity-50 ${value === n ? on : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'}`}>{isAr ? ar : en}</button>
  );
  return (
    <div className="flex gap-2" role="group" data-testid="cnp-nature">
      {pill('EXPENSE', 'Expense', 'مصروف', 'cnp-nature-expense', 'bg-rose-600 border-rose-600 text-white')}
      {pill('INCOME', 'Income', 'إيراد', 'cnp-nature-income', 'bg-emerald-600 border-emerald-600 text-white')}
    </div>
  );
};

// ---------- the lines editor ----------
export interface CnpLinesEditorProps {
  lines: CnpDraftLine[];
  onChange: (lines: CnpDraftLine[]) => void;
  accounts: CnpAccount[];            // the accounts that may be picked (active ones, already narrowed to the entry's party)
  allAccounts?: CnpAccount[];        // for the names of lines whose account is no longer pickable (e.g. disabled, WP3 edit)
  amount: number;                    // entry amount in L.E. (0 when not entered yet)
  nature: CnpNature | null;          // inherited by every line
  partyEntry?: boolean;              // A1 / A2: a customer or supplier against a cash box / bank (ORDER / PROJECT / PARTY lines are picks)
  autoSummary?: { toPicks: number; unallocated: number } | null;    // from the server preview, when there are pick lines
  disabled?: boolean;
  note?: React.ReactNode;            // the one-line note under the lines (analytics only / where the money goes)
  locked?: string[];                 // R48-D2: the analysis kinds the entry's document fixes (not offered; shown as locked chips)
  autoTags?: { kind: string; id: string; name: string }[];   // R48: the automatic tags of the entry (from its payer / receiver)
}

// R48 release 2: one chip per analysis tag (from the document = locked, manual, derived for an older row); shared by the popup, the
// Edit CnP window and the Ledger list
export const CnpTagChips: React.FC<{ tags: { kind: string; id: string; name: string; amount?: number; source?: string }[]; testId?: string; showAmounts?: boolean }> = ({ tags, testId = 'cnp-tag-chip', showAmounts = true }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const src = (x: string | undefined) => x === 'auto' ? (isAr ? 'من المستند' : 'from the document') : x === 'derived' ? (isAr ? 'مستنتج' : 'derived') : (isAr ? 'يدوي' : 'manual');
  return (
    <span className="inline-flex flex-wrap gap-1">
      {tags.map(t => (
        <span key={t.id} data-testid={testId} data-kind={t.kind} data-id={t.id} data-source={t.source || 'manual'} data-locked={t.source && t.source !== 'manual' ? 'true' : 'false'}
          title={`${dimKindLabel(t.kind, isAr)} - ${src(t.source)}`}
          className={`relative inline-block whitespace-nowrap px-2 py-0.5 rounded text-[9px] font-bold border ${t.source === 'auto' ? 'bg-slate-100 text-slate-700 border-slate-300' : t.source === 'derived' ? 'bg-white text-slate-500 border-dashed border-slate-300 italic' : 'bg-indigo-50 text-indigo-700 border-indigo-100'}`}>
          {t.source && t.source !== 'manual' ? <i className="fa-solid fa-lock text-[8px] me-1" aria-hidden="true" /> : null}
          <span className="opacity-70">{dimKindLabel(t.kind, isAr)}:</span> {t.name}{showAmounts && t.amount !== undefined ? ` ${fmtLE(t.amount)}` : ''}
          {/* round 2: 'relative' on the chip keeps this screen-reader text (absolute, 1 px) inside the chip, so it never widens a
              scrolling table (at 390 px the Ledger page scrolled sideways) */}
          <span className="sr-only"> ({src(t.source)})</span>
        </span>
      ))}
    </span>
  );
};

export const CnpLinesEditor: React.FC<CnpLinesEditorProps> = ({ lines, onChange, accounts, allAccounts, amount, nature, partyEntry, autoSummary, disabled, note, locked = [], autoTags = [] }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const known = allAccounts && allAccounts.length ? allAccounts : accounts;
  const byId = useMemo(() => { const m = new Map<string, CnpAccount>(); [...known, ...accounts].forEach(a => m.set(a.id, a)); return m; }, [known, accounts]);
  // R48-D1: the rounding rest of all-percent lines adding up to 100 goes to the last line OF THAT KIND (as the server stores it);
  // lines of one kind only = the R47 figures, unchanged
  const sum = useMemo(() => {
    const all = summarizeCnpDraft(lines, amount);
    const kindOf = (l: CnpDraftLine) => (l.cnpId ? dimKindOf(byId.get(l.cnpId)) : '');
    const ks = Array.from(new Set(lines.map(kindOf).filter(Boolean)));
    if (ks.length < 2) return all;
    const byKey = new Map<string, CnpDraftRow>();
    ks.forEach(k => { const g = lines.filter(l => kindOf(l) === k); summarizeCnpDraft(g, amount).rows.forEach(r => byKey.set(r.key, r)); });
    const rows = all.rows.map(r => byKey.get(r.key) || r);
    const explicit = round2(rows.reduce((t, r) => t + (r.amount || 0), 0));
    return { rows, explicit, rest: round2(round2(Number(amount) || 0) - explicit), hasAuto: all.hasAuto };
  }, [lines, amount, byId]);
  const set = (key: string, patch: Partial<CnpDraftLine>) => onChange(lines.map(l => l.key === key ? { ...l, ...patch } : l));
  const groupsFor = (own: string): PickGroup[] => {
    const used = new Set(lines.filter(l => l.key !== own).map(l => l.cnpId));
    const mk = (a: CnpAccount): PickOption => ({ key: a.id, label: cnpAccountLabel(a, isAr), sub: kindLabel(a.kind, isAr), search: [a.name, a.nameAr, a.poNumber, a.customerName, a.projectName].filter(Boolean).join(' ') });
    const free = accounts.filter(a => a.active !== false && !used.has(a.id) && (partyEntry || a.kind !== 'PARTY'));
    // R48: the other kinds as groups; a kind the document fixes offers nothing and says why (R48-D2); wallets only on a customer /
    // supplier entry (A2)
    const lockedNote = isAr ? 'من المستند (مقفل): يُملأ تلقائياً من الدافع / المستلم' : 'from the document (locked): filled automatically from the payer / receiver';
    const r48 = (k: string): PickGroup => locked.includes(k) && !(partyEntry && ['ORDER', 'PROJECT', 'WALLET'].includes(k))
      ? { key: k.toLowerCase(), label: R48_LABEL(k, isAr), options: [], note: lockedNote }
      : { key: k.toLowerCase(), label: R48_LABEL(k, isAr), options: free.filter(a => a.kind === k).map(mk) };
    return [
      ...(partyEntry ? [{ key: 'party', label: isAr ? 'المحفظة العامة (بدون أمر ولا مشروع)' : 'General wallet (no order, no project)', options: free.filter(a => a.kind === 'PARTY').map(mk) }] : []),
      { key: 'custom', label: isAr ? 'حسابات التكلفة والربح' : 'CnP accounts', options: free.filter(a => a.kind === 'CUSTOM').map(mk) },
      { key: 'project', label: isAr ? 'المشروعات' : 'Projects', options: free.filter(a => a.kind === 'PROJECT').map(mk) },
      { key: 'order', label: isAr ? 'أوامر الشراء' : 'Orders (PO)', options: free.filter(a => a.kind === 'ORDER').map(mk) },
      ...['CUSTOMER', 'SUPPLIER', 'MONEY', 'LEDGER', 'TAX', 'USER'].map(r48),
      ...(!partyEntry ? [{ key: 'wallet', label: R48_LABEL('WALLET', isAr), options: [], note: isAr ? 'المحفظة تُختار فقط في قيد بين ذلك العميل أو المورد وخزينة أو بنك' : 'a wallet is picked only on an entry with that customer or supplier against a cash box or bank' }] : []),
    ];
  };
  const kindOfLine = (l: CnpDraftLine) => (l.cnpId ? dimKindOf(byId.get(l.cnpId)) : '');
  const perKind = useMemo(() => summarizeCnpByKind(lines.filter(l => !(partyEntry && isPickKind((byId.get(l.cnpId) || ({} as CnpAccount)).kind))), amount, kindOfLine), [lines, amount, byId, partyEntry]);
  const multiKind = perKind.length > 1;
  const natureText = nature === 'INCOME' ? (isAr ? 'إيراد' : 'Income') : nature === 'EXPENSE' ? (isAr ? 'مصروف' : 'Expense') : '-';
  const unallocated = sum.hasAuto ? (autoSummary ? autoSummary.unallocated : null) : sum.rest;
  const over = multiKind ? perKind.some(k => k.over) : sum.explicit > round2(amount) + 0.004;
  return (
    <div data-testid="cnp-lines" className="mt-4 p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{isAr ? 'حسابات التكلفة والربح (CnP)' : 'CnP accounts'}</div>
        <button type="button" data-testid="cnp-line-add" disabled={disabled || lines.length >= CNP_LINES_MAX}
          onClick={() => onChange([...lines, newCnpDraftLine('pct')])}
          className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-[10px] font-black uppercase disabled:opacity-40">{isAr ? '+ إضافة حساب تكلفة وربح' : '+ Add CnP account'}</button>
      </div>
      {autoTags.length > 0 && (
        <div data-testid="cnp-auto-tags" className="flex flex-wrap items-center gap-1 text-[10px] font-bold text-slate-500">
          <span>{isAr ? 'من المستند (مقفل، 100 %):' : 'From the document (locked, 100 %):'}</span>
          <CnpTagChips tags={autoTags.map(t => ({ ...t, source: 'auto' }))} testId="cnp-auto-chip" showAmounts={false} />
        </div>
      )}
      {lines.map((l, i) => {
        const a = byId.get(l.cnpId);
        const r = sum.rows[i];
        const pick = !!partyEntry && !!a && isPickKind(a.kind);
        const other = l.mode === 'auto' ? pickText(a ? a.kind : undefined, isAr) : l.mode === 'pct' ? (r && r.amount !== null ? `${fmtLE(r.amount)} ${isAr ? 'ج.م' : 'L.E.'}` : '-') : (r && r.pct !== null ? `${fmtLE(r.pct)} %` : '-');
        return (
          <div key={l.key} data-testid="cnp-line" data-index={i} data-cnp-id={l.cnpId || undefined} className="grid grid-cols-12 gap-2 items-end">
            <div className="col-span-12 sm:col-span-5">
              <SearchPicker compact testId="cnp-line-account" valueLabel={a ? cnpAccountLabel(a, isAr) : null} valueSub={a ? kindLabel(a.kind, isAr) + (a.active === false ? (isAr ? ' - موقوف' : ' - disabled') : '') : undefined}
                placeholder={isAr ? 'اختر حساب التكلفة والربح...' : 'Choose a CnP account...'} searchPlaceholder={isAr ? 'بحث بالاسم أو رقم أمر الشراء أو العميل...' : 'Search name, PO # or customer...'}
                groups={groupsFor(l.key)} disabled={disabled}
                onPick={k => { const na = byId.get(k); const np = !!partyEntry && !!na && isPickKind(na.kind); set(l.key, { cnpId: k, ...(np ? { mode: 'auto' as CnpLineMode, value: '' } : l.mode === 'auto' ? { mode: 'pct' as CnpLineMode } : {}) }); }} />
            </div>
            <select data-testid="cnp-line-mode" aria-label={isAr ? 'طريقة التوزيع' : 'Split by'} disabled={disabled || pick} value={l.mode}
              onChange={e => set(l.key, { mode: e.target.value as CnpLineMode, value: e.target.value === 'auto' ? '' : l.value })}
              className="col-span-3 sm:col-span-2 p-2 border rounded-xl text-xs font-black bg-white min-h-[40px]">
              {!pick && <option value="pct">%</option>}
              {!pick && <option value="amount">{isAr ? 'ج.م' : 'L.E.'}</option>}
              {(pick || l.mode === 'auto') && <option value="auto">{isAr ? 'تلقائي' : 'Auto'}</option>}
            </select>
            <input data-testid="cnp-line-value" type="number" step="0.01" min="0" inputMode="decimal" disabled={disabled || l.mode === 'auto'} value={l.value}
              aria-label={l.mode === 'pct' ? (isAr ? 'النسبة' : 'Percent') : (isAr ? 'المبلغ' : 'Amount')}
              placeholder={l.mode === 'auto' ? (isAr ? 'تلقائي' : 'auto') : l.mode === 'pct' ? '%' : '0.00'} onChange={e => set(l.key, { value: e.target.value })}
              className="col-span-4 sm:col-span-2 p-2 border rounded-xl text-xs font-black min-h-[40px] disabled:bg-slate-100" />
            <div data-testid="cnp-line-other" className="col-span-3 sm:col-span-2 text-[11px] font-bold text-slate-600 pb-2.5">{other}</div>
            <button type="button" data-testid="cnp-line-remove" disabled={disabled} aria-label={isAr ? 'حذف السطر' : 'Remove line'} onClick={() => onChange(lines.filter(x => x.key !== l.key))}
              className="col-span-2 sm:col-span-1 py-2 rounded-xl bg-rose-50 text-rose-600 text-xs font-black border border-rose-100 min-h-[40px]">×</button>
          </div>
        );
      })}
      {!lines.length && <div data-testid="cnp-lines-empty" className="text-[11px] font-bold text-slate-400">{isAr ? 'لا توجد سطور: المبلغ كله غير مخصص.' : 'No lines: the whole amount is Unallocated.'}</div>}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] font-bold">
        <div data-testid="cnp-inherits" className="text-slate-600">{isAr ? 'يرث: ' : 'Inherits: '}<span className="font-black">{natureText}</span></div>
        <div data-testid="cnp-allocated" className={over ? 'text-rose-600' : 'text-slate-600'}>{isAr ? 'المخصص: ' : 'Allocated: '}<span className="font-black">{multiKind ? (isAr ? 'لكل نوع أدناه' : 'per kind below') : fmtLE(sum.explicit)}</span>{sum.hasAuto && autoSummary ? <span data-testid="cnp-allocated-auto"> + {fmtLE(autoSummary.toPicks)} {isAr ? 'تلقائي' : 'auto'}</span> : null}</div>
        <div data-testid="cnp-unallocated" className={over ? 'text-rose-600' : 'text-slate-600'}>{isAr ? 'غير مخصص: ' : 'Unallocated: '}<span className="font-black">{unallocated === null ? (isAr ? 'انظر أين تذهب الأموال' : 'see where the money goes') : multiKind ? (isAr ? 'لكل نوع أدناه' : 'per kind below') : fmtLE(unallocated)}</span></div>
      </div>
      {multiKind && (
        <div data-testid="cnp-kind-summary" className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-[11px] font-bold">
          {perKind.map(k => (
            <div key={k.kind} data-testid="cnp-kind-row" data-kind={k.kind} data-over={k.over ? 'true' : 'false'} className={k.over ? 'text-rose-600' : 'text-slate-600'}>
              {R48_LABEL(k.kind, isAr)}: {isAr ? 'المخصص' : 'Allocated'} <span className="font-black">{fmtLE(k.allocated)}</span> · {isAr ? 'غير مخصص' : 'Unallocated'} <span className="font-black">{fmtLE(k.unallocated)}</span>
            </div>
          ))}
        </div>
      )}
      {note && <div data-testid="cnp-note" className="text-[10px] font-bold text-slate-500">{note}</div>}
    </div>
  );
};

export default CnpLinesEditor;
