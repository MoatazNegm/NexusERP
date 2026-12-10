// R47 WP3 (design erp-cnp-design.md 3.2 / 3.3): Ledger > row action "Edit CnP". Changes ONLY the entry's Expense / Income
// nature and its CnP lines (PUT /api/v1/finance/cnp/entries/:ledgerId, reason required, the server logs old -> new). CnP is for
// analysis only: saving here never moves money, never pays a PO and never changes a wallet (design D3). The server checks
// everything again (rule 1.6) and refuses OPENING, wallet, void, direct-payment and display-only rows.
import React, { useEffect, useMemo, useState } from 'react';
import { dataService } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import type { CnpAccount, CnpLine, CnpLineInput, CnpNature } from '../types';

const CNP_MAX_LINES_UI = 20; // same limit as shared/cnp.js CNP_MAX_LINES (rule 1.6)
const r2 = (x: number) => Math.round((Number(x) || 0) * 100) / 100;
const fmt = (x: number) => r2(x).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export interface CnpEntryEditModalProps {
  ledgerId: string;
  amount: number;
  description?: string;
  nature: CnpNature | null;   // the entry's nature now (stored, or derived for an older row)
  lines: CnpLine[];           // the entry's lines now (stored, or derived for an older row)
  derived: boolean;           // true: the lines above were derived when read (older row), nothing stored yet
  accounts: CnpAccount[];     // every CnP account, disabled ones too (names of old lines)
  onClose: () => void;
  onDone: () => void;
}

type Row = { key: string; cnpId: string; mode: 'pct' | 'amount'; value: string };

export const cnpAccountName = (a: CnpAccount | undefined, isAr: boolean, fallback = ''): string =>
  a ? ((isAr && a.nameAr) ? a.nameAr : a.name) : fallback;

const kindLabel = (k: string, isAr: boolean) => isAr
  ? ({ CUSTOM: 'حساب', ORDER: 'أمر شراء', PROJECT: 'مشروع', PARTY: 'طرف' } as any)[k] || k
  : ({ CUSTOM: 'Custom', ORDER: 'Order', PROJECT: 'Project', PARTY: 'Party' } as any)[k] || k;

let rowSeq = 0;
const newKey = () => `r${Date.now()}_${rowSeq++}`;

export const CnpEntryEditModal: React.FC<CnpEntryEditModalProps> = ({ ledgerId, amount, description, nature, lines, derived, accounts, onClose, onDone }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const total = r2(Math.abs(Number(amount) || 0));
  const [nat, setNat] = useState<CnpNature>(nature === 'INCOME' ? 'INCOME' : 'EXPENSE');
  const [rows, setRows] = useState<Row[]>(() => (lines || []).map(l => ({ key: newKey(), cnpId: l.cnpId, mode: 'amount' as const, value: String(r2(l.amount)) })));
  const [search, setSearch] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  const byId = useMemo(() => { const m = new Map<string, CnpAccount>(); (accounts || []).forEach(a => { if (a && a.id) m.set(a.id, a); }); return m; }, [accounts]);
  const q = search.trim().toLowerCase();
  // Offered: active accounts, filtered by the search (name, Arabic name, PO, customer); a row keeps its own account even when disabled
  const offered = useMemo(() => (accounts || []).filter(a => a && a.active !== false)
    .filter(a => !q || [a.name, a.nameAr, a.poNumber, a.customerName, a.projectName].some(v => String(v || '').toLowerCase().includes(q)))
    .sort((a, b) => String(a.name).localeCompare(String(b.name))), [accounts, q]);

  const computed = rows.map(r => {
    const v = parseFloat(r.value);
    if (!Number.isFinite(v)) return { amount: 0, pct: 0 };
    return r.mode === 'pct' ? { amount: r2(total * v / 100), pct: r2(v) } : { amount: r2(v), pct: total > 0 ? r2(v / total * 100) : 0 };
  });
  const allocated = r2(computed.reduce((s, c) => s + c.amount, 0));
  const unallocated = r2(total - allocated);

  const refusal = (en: string, ar: string) => isAr ? `مرفوض: ${ar} لم يتم تسجيل أي شيء.` : `Refused: ${en} Nothing was recorded.`;
  const check = (): string | null => {
    if (rows.length > CNP_MAX_LINES_UI) return refusal(`at most ${CNP_MAX_LINES_UI} CnP lines per entry.`, `الحد الأقصى ${CNP_MAX_LINES_UI} سطرًا لكل قيد.`);
    const seen = new Set<string>();
    for (const r of rows) {
      if (!r.cnpId) return refusal('choose a CnP account on every line.', 'اختر حساب تكلفة وربح في كل سطر.');
      const a = byId.get(r.cnpId);
      if (!a || a.active === false) return refusal(`the CnP account "${cnpAccountName(a, false, r.cnpId)}" is disabled or unknown; remove that line.`, `حساب التكلفة والربح "${cnpAccountName(a, true, r.cnpId)}" معطل أو غير معروف؛ احذف هذا السطر.`);
      if (seen.has(r.cnpId)) return refusal(`the CnP account "${cnpAccountName(a, false)}" is used twice.`, `حساب التكلفة والربح "${cnpAccountName(a, true)}" مستخدم مرتين.`);
      seen.add(r.cnpId);
      const v = parseFloat(r.value);
      if (!Number.isFinite(v) || v <= 0) return refusal('every line needs a value above zero.', 'كل سطر يحتاج قيمة أكبر من صفر.');
      if (r.mode === 'pct' && v > 100) return refusal('a percentage cannot be above 100.', 'النسبة لا يمكن أن تزيد عن 100.');
    }
    if (allocated > total + 0.004) return refusal(`the CnP lines (${fmt(allocated)} L.E.) are more than the entry amount (${fmt(total)} L.E.).`, `أسطر التكلفة والربح (${fmt(allocated)} ج.م) أكبر من مبلغ القيد (${fmt(total)} ج.م).`);
    if (!reason.trim()) return isAr ? 'السبب إلزامي.' : 'A reason is required.';
    return null;
  };

  const save = async () => {
    const msg = check();
    if (msg) { setError(msg); return; }
    setBusy(true); setError(null);
    try {
      const cnp: CnpLineInput[] = rows.map(r => r.mode === 'pct' ? { cnpId: r.cnpId, pct: r2(parseFloat(r.value)) } : { cnpId: r.cnpId, amount: r2(parseFloat(r.value)) });
      await dataService.updateEntryCnp(ledgerId, { nature: nat, cnp, reason: reason.trim() });
      onDone();
      onClose();
    } catch (e: any) {
      setError((isAr && e && e.errorAr) ? e.errorAr : (e && e.message) || (isAr ? 'تعذر الحفظ' : 'Could not save'));
    } finally {
      setBusy(false);
    }
  };

  const setRow = (key: string, patch: Partial<Row>) => setRows(rs => rs.map(r => r.key === key ? { ...r, ...patch } : r));
  const pill = (v: CnpNature) => `px-4 py-2 min-h-[40px] rounded-xl text-[10px] font-black uppercase border ${nat === v ? (v === 'EXPENSE' ? 'bg-rose-600 text-white border-rose-600' : 'bg-emerald-600 text-white border-emerald-600') : 'bg-white text-slate-500 border-slate-200'}`;

  return (
    <div data-testid="cnp-edit-modal" role="dialog" aria-modal="true" className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[220] flex items-center justify-center p-4" dir={isAr ? 'rtl' : 'ltr'}>
      <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-2xl p-6 md:p-8 border border-slate-100 max-h-[90vh] overflow-y-auto">
        <h3 className="text-lg font-black text-slate-800 mb-1">{isAr ? 'تعديل حسابات التكلفة والربح' : 'Edit CnP'}</h3>
        <div className="text-xs font-bold text-slate-500 mb-3" data-testid="cnp-edit-entry">{description || '-'} · {fmt(total)} {isAr ? 'ج.م' : 'L.E.'}</div>
        <div className="p-3 rounded-xl text-[11px] font-bold border bg-blue-50 text-blue-800 border-blue-100 mb-3" data-testid="cnp-edit-note">
          {isAr ? 'حسابات التكلفة والربح للتحليل فقط: لا تدفع أمر شراء ولا تحرك محفظة ولا تغير أي رصيد.' : 'CnP is for analysis only; it does not pay a PO or move a wallet, and no balance changes.'}
        </div>
        {derived && (
          <div className="p-3 rounded-xl text-[11px] font-bold border bg-amber-50 text-amber-800 border-amber-100 mb-3" data-testid="cnp-edit-derived">
            {isAr ? 'هذا قيد قديم: الأسطر المعروضة مستنتجة من رقم الأمر. الحفظ يخزنها كأسطر صريحة.' : 'Older entry: the lines shown were derived from its order. Saving stores them as explicit lines.'}
          </div>
        )}
        {error && <div data-testid="cnp-edit-error" className="mb-3 p-3 bg-rose-50 text-rose-600 rounded-xl text-xs font-bold border border-rose-100">{error}</div>}

        <div className="flex gap-2 mb-4" role="group">
          <button type="button" data-testid="cnp-edit-nature-expense" aria-pressed={nat === 'EXPENSE'} onClick={() => setNat('EXPENSE')} className={pill('EXPENSE')}>{isAr ? 'مصروف' : 'Expense'}</button>
          <button type="button" data-testid="cnp-edit-nature-income" aria-pressed={nat === 'INCOME'} onClick={() => setNat('INCOME')} className={pill('INCOME')}>{isAr ? 'دخل' : 'Income'}</button>
        </div>

        <div className="space-y-2 mb-3" data-testid="cnp-edit-lines">
          <input data-testid="cnp-edit-search" value={search} onChange={e => setSearch(e.target.value)} placeholder={isAr ? 'بحث في الحسابات (الاسم، أمر الشراء، العميل)' : 'Search accounts (name, PO, customer)'}
            className="w-full p-2 border rounded-xl text-xs font-bold" />
          {rows.map((r, i) => {
            const own = byId.get(r.cnpId);
            const opts = own && !offered.some(a => a.id === own.id) ? [own, ...offered] : offered;
            const c = computed[i];
            return (
              <div key={r.key} data-testid="cnp-edit-line" className="flex flex-wrap items-center gap-2 p-2 rounded-xl border border-slate-100 bg-slate-50">
                <select data-testid="cnp-edit-line-account" value={r.cnpId} onChange={e => setRow(r.key, { cnpId: e.target.value })} className="flex-1 min-w-[12rem] p-2 border rounded-lg text-xs font-bold bg-white">
                  <option value="">{isAr ? 'اختر حسابًا...' : 'Choose an account...'}</option>
                  {!own && r.cnpId && <option value={r.cnpId}>{r.cnpId}</option>}
                  {opts.map(a => <option key={a.id} value={a.id}>{cnpAccountName(a, isAr)} ({kindLabel(a.kind, isAr)}{a.active === false ? (isAr ? '، معطل' : ', disabled') : ''})</option>)}
                </select>
                <select data-testid="cnp-edit-line-mode" value={r.mode} onChange={e => setRow(r.key, { mode: e.target.value === 'pct' ? 'pct' : 'amount' })} className="p-2 border rounded-lg text-xs font-bold bg-white">
                  <option value="amount">{isAr ? 'ج.م' : 'L.E.'}</option>
                  <option value="pct">%</option>
                </select>
                <input data-testid="cnp-edit-line-value" type="number" min="0" step="0.01" value={r.value} onChange={e => setRow(r.key, { value: e.target.value })} className="w-28 p-2 border rounded-lg text-xs font-bold" />
                <span data-testid="cnp-edit-line-other" className="text-[10px] font-bold text-slate-500 w-24">{r.mode === 'pct' ? `${fmt(c.amount)} ${isAr ? 'ج.م' : 'L.E.'}` : `${fmt(c.pct)} %`}</span>
                <button type="button" data-testid="cnp-edit-line-remove" onClick={() => setRows(rs => rs.filter(x => x.key !== r.key))} className="px-2 py-1 rounded-lg text-[9px] font-black uppercase border bg-white text-rose-600 border-rose-200" aria-label={isAr ? 'حذف السطر' : 'Remove line'}>×</button>
              </div>
            );
          })}
          <button type="button" data-testid="cnp-edit-add-line" disabled={rows.length >= CNP_MAX_LINES_UI} onClick={() => setRows(rs => [...rs, { key: newKey(), cnpId: '', mode: 'amount', value: '' }])}
            className="px-3 py-2 rounded-xl text-[10px] font-black uppercase border bg-white text-blue-600 border-blue-200 disabled:opacity-40">+ {isAr ? 'إضافة حساب تكلفة وربح' : 'Add CnP account'}</button>
        </div>
        <div className="text-[11px] font-bold text-slate-600 mb-4 flex flex-wrap gap-4">
          <span data-testid="cnp-edit-inherits">{isAr ? 'يرث:' : 'Inherits:'} {nat === 'EXPENSE' ? (isAr ? 'مصروف' : 'Expense') : (isAr ? 'دخل' : 'Income')}</span>
          <span data-testid="cnp-edit-allocated">{isAr ? 'المخصص:' : 'Allocated:'} {fmt(allocated)}</span>
          <span data-testid="cnp-edit-unallocated" className={unallocated < -0.004 ? 'text-rose-600' : ''}>{isAr ? 'غير مخصص:' : 'Unallocated:'} {fmt(unallocated)}</span>
        </div>

        <label className="text-[10px] font-black text-slate-500 uppercase">{isAr ? 'السبب (إلزامي)' : 'Reason (required)'}</label>
        <textarea data-testid="cnp-edit-reason" value={reason} onChange={e => setReason(e.target.value)} className="w-full p-3 border rounded-xl text-sm font-bold h-20 mb-4" />
        <div className="flex gap-3">
          <button type="button" data-testid="cnp-edit-cancel" onClick={onClose} disabled={busy} className="flex-1 py-3 rounded-xl text-[10px] font-black uppercase border bg-white text-slate-500">{isAr ? 'إلغاء' : 'Cancel'}</button>
          <button type="button" data-testid="cnp-edit-save" onClick={save} disabled={busy} className="flex-[2] py-3 rounded-xl text-[10px] font-black uppercase bg-indigo-600 text-white disabled:opacity-50">{isAr ? 'حفظ' : 'Save'}</button>
        </div>
      </div>
    </div>
  );
};

export default CnpEntryEditModal;
