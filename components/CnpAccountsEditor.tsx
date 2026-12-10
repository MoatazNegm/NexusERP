// R47 WP4 (design erp-cnp-design.md 3.4): Settings > CnP accounts. The CUSTOM CnP (Cost & Profit) accounts: add, edit, disable /
// enable, search, Active / Disabled filter. Order, project and party CnP accounts are derived by the server from the orders,
// projects, customers and suppliers and are not listed or edited here. Uses only the cnp-accounts API (never the settings save,
// so the R36 B3d settings guards are untouched). No delete: an account is disabled (it stays on old entries and in analytics).
import React, { useEffect, useMemo, useState } from 'react';
import { dataService } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import { canonName } from '../shared/accountMoves';
import type { CnpAccount } from '../types';

export type CnpFilter = 'all' | 'active' | 'disabled';
export interface CnpText { en: string; ar: string }

export const CNP_EDIT_ROLES = ['admin', 'finance', 'management'];
export const cnpCanEdit = (roles: string[] | null | undefined) => (roles || []).some(r => CNP_EDIT_ROLES.includes(r));
// the server's refusal in the screen language (refusals carry errorAr)
export const cnpErrorText = (e: any, isAr: boolean) => (isAr && e && e.errorAr) ? e.errorAr : ((e && e.message) || (isAr ? 'تعذر الحفظ' : 'Failed'));

const RESERVED = ['unallocated', canonName('غير مخصص')];

// Client check of a name pair before it is sent (same rules as the server, design 1.3; the server checks again and decides).
// list = the CUSTOM accounts; selfId = the account being edited (its own names do not count as duplicates).
export const cnpNameRefusal = (name: string, nameAr: string | undefined, list: CnpAccount[], selfId?: string): CnpText | null => {
  const n = String(name ?? '').replace(/\s+/g, ' ').trim();
  const a = String(nameAr ?? '').replace(/\s+/g, ' ').trim();
  if (n.length < 2 || n.length > 80) return { en: 'Refused: the name must have 2 to 80 characters. Nothing was recorded.', ar: 'مرفوض: يجب أن يكون الاسم من 2 إلى 80 حرفاً. لم يتم تسجيل شيء.' };
  if (a && (a.length < 2 || a.length > 80)) return { en: 'Refused: the Arabic name must have 2 to 80 characters. Nothing was recorded.', ar: 'مرفوض: يجب أن يكون الاسم العربي من 2 إلى 80 حرفاً. لم يتم تسجيل شيء.' };
  for (const x of [n, a].filter(Boolean)) {
    const c = canonName(x);
    if (c.startsWith('po ')) return { en: `Refused: "${x}" starts with "PO " and would read as an order account. Nothing was recorded.`, ar: `مرفوض: "${x}" يبدأ بـ "PO " وسيُقرأ كحساب أمر شراء. لم يتم تسجيل شيء.` };
    if (RESERVED.includes(c)) return { en: `Refused: "${x}" is the name of the unallocated remainder. Nothing was recorded.`, ar: `مرفوض: "${x}" هو اسم المبلغ غير المخصص. لم يتم تسجيل شيء.` };
  }
  // the same text in both fields of one account is allowed; only OTHER custom accounts count as duplicates
  const taken = new Map<string, CnpAccount>();
  (list || []).filter(x => x && x.kind === 'CUSTOM' && x.id !== selfId).forEach(x => {
    [x.name, x.nameAr].forEach(v => { const c = canonName(v); if (c) taken.set(c, x); });
  });
  for (const x of [n, a].filter(Boolean)) {
    const hit = taken.get(canonName(x));
    if (hit) return { en: `Refused: a CnP account named "${x}" already exists (${hit.name}). Nothing was recorded.`, ar: `مرفوض: يوجد حساب تكلفة وربح باسم "${x}" بالفعل (${hit.nameAr || hit.name}). لم يتم تسجيل شيء.` };
  }
  return null;
};

// search by any part of the English name, the Arabic name or the note; filter Active / Disabled / All
export const filterCnpAccounts = (list: CnpAccount[], search: string, filter: CnpFilter): CnpAccount[] => {
  const q = canonName(search);
  return (list || []).filter(a => a && a.kind === 'CUSTOM')
    .filter(a => filter === 'all' || (filter === 'active' ? a.active !== false : a.active === false))
    .filter(a => !q || [a.name, a.nameAr, a.note].some(v => canonName(v).includes(q)));
};

const dateText = (s?: string) => s ? String(s).replace('T', ' ').slice(0, 16) : '';

export const CnpAccountsEditor: React.FC<{ roles?: string[] }> = ({ roles }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const canEdit = cnpCanEdit(roles);
  const [list, setList] = useState<CnpAccount[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CnpFilter>('active');
  const [draft, setDraft] = useState({ name: '', nameAr: '', note: '' });
  const [edit, setEdit] = useState<{ id: string; name: string; nameAr: string; note: string } | null>(null);
  const [history, setHistory] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    dataService.getCnpAccounts(true)
      .then(r => { if (alive) { setList((r.accounts || []).filter(a => a && a.kind === 'CUSTOM')); setLoadError(null); } })
      .catch(e => { if (alive) { setList([]); setLoadError(cnpErrorText(e, isAr)); } });
    return () => { alive = false; };
  }, [reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = list || [];
  const shown = useMemo(() => filterCnpAccounts(all, search, filter)
    .slice().sort((x, y) => String(x.name).localeCompare(String(y.name))), [all, search, filter]);
  const counts = useMemo(() => ({
    all: all.length, active: all.filter(a => a.active !== false).length, disabled: all.filter(a => a.active === false).length
  }), [all]);
  const t = (x: CnpText) => isAr ? x.ar : x.en;

  const run = async (fn: () => Promise<any>, okText: CnpText, after?: () => void) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, text: t(okText) }); after && after(); setReload(k => k + 1); }
    catch (e: any) { setMsg({ ok: false, text: cnpErrorText(e, isAr) }); }
    finally { setBusy(false); }
  };
  const add = () => {
    const refusal = cnpNameRefusal(draft.name, draft.nameAr, all);
    if (refusal) { setMsg({ ok: false, text: t(refusal) }); return; }
    const body: { name: string; nameAr?: string; note?: string } = { name: draft.name.trim() };
    if (draft.nameAr.trim()) body.nameAr = draft.nameAr.trim();
    if (draft.note.trim()) body.note = draft.note.trim();
    run(() => dataService.createCnpAccount(body), { en: `CnP account "${body.name}" added`, ar: `تمت إضافة حساب التكلفة والربح "${body.nameAr || body.name}"` },
      () => setDraft({ name: '', nameAr: '', note: '' }));
  };
  const saveEdit = () => {
    if (!edit) return;
    const before = all.find(a => a.id === edit.id);
    const refusal = cnpNameRefusal(edit.name, edit.nameAr, all, edit.id);
    if (refusal) { setMsg({ ok: false, text: t(refusal) }); return; }
    const body: { name?: string; nameAr?: string; note?: string } = {};
    if (!before || edit.name.trim() !== before.name) body.name = edit.name.trim();
    if (!before || edit.nameAr.trim() !== (before.nameAr || '')) body.nameAr = edit.nameAr.trim();
    if (!before || edit.note.trim() !== (before.note || '')) body.note = edit.note.trim();
    if (!Object.keys(body).length) { setEdit(null); setMsg({ ok: true, text: t({ en: 'Nothing changed', ar: 'لم يتغير شيء' }) }); return; }
    run(() => dataService.updateCnpAccount(edit.id, body), { en: 'CnP account saved', ar: 'تم حفظ حساب التكلفة والربح' }, () => setEdit(null));
  };
  const toggle = (a: CnpAccount) => {
    const on = a.active === false;
    run(() => dataService.updateCnpAccount(a.id, { active: on }),
      on ? { en: `"${a.name}" enabled`, ar: `تم تفعيل "${a.nameAr || a.name}"` } : { en: `"${a.name}" disabled: hidden from new entries, kept on old entries and in analytics`, ar: `تم إيقاف "${a.nameAr || a.name}": لا يظهر في القيود الجديدة ويبقى في القيود القديمة والتحليلات` });
  };

  const inp = 'w-full p-2 border rounded-xl bg-white text-sm font-bold outline-none focus:border-blue-500';
  const btn = 'px-4 py-2 rounded-xl text-xs font-black disabled:opacity-50';
  const filterBtn = (f: CnpFilter, label: string) => (
    <button key={f} onClick={() => setFilter(f)} data-testid={`cnp-filter-${f}`}
      className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest ${filter === f ? 'bg-violet-600 text-white' : 'bg-white border text-slate-500'}`}>
      {label} ({counts[f]})
    </button>
  );

  return (
    <div className="p-8 bg-gradient-to-r from-violet-50 to-fuchsia-50 rounded-[2.5rem] border border-violet-100 space-y-4" data-testid="cnp-accounts-editor" dir={isAr ? 'rtl' : 'ltr'}>
      <div>
        <h4 className="text-xl font-black text-slate-700 uppercase tracking-tight">{isAr ? 'حسابات التكلفة والربح' : 'CnP accounts (Cost & Profit)'}</h4>
        <p className="text-xs text-slate-500 font-bold">{isAr
          ? 'حسابات للتحليل فقط: تُضاف إلى القيد لتوزيع مبلغه، ولا تنقل أموالاً ولا تدفع أمر شراء. حسابات أوامر الشراء والمشاريع والعملاء والموردين تأتي تلقائياً ولا تظهر هنا. لا يُحذف حساب، بل يوقف.'
          : 'For analysis only: added to a ledger entry to split its amount; they never move money or pay a PO. Order, project, customer and supplier CnP accounts come automatically and are not listed here. An account is never deleted, only disabled.'}</p>
      </div>

      {canEdit && (
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2 items-end" data-testid="cnp-add-form">
          <input className={inp} value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} placeholder={isAr ? 'الاسم (إنجليزي) *' : 'Name *'} data-testid="cnp-add-name" maxLength={120} />
          <input className={inp} dir="rtl" value={draft.nameAr} onChange={e => setDraft(d => ({ ...d, nameAr: e.target.value }))} placeholder={isAr ? 'الاسم (عربي)' : 'Arabic name'} data-testid="cnp-add-namear" maxLength={120} />
          <input className={inp} value={draft.note} onChange={e => setDraft(d => ({ ...d, note: e.target.value }))} placeholder={isAr ? 'ملاحظة' : 'Note'} data-testid="cnp-add-note" />
          <button onClick={add} disabled={busy || !draft.name.trim()} data-testid="cnp-add-save" className={`${btn} bg-violet-600 text-white py-2.5`}>
            <i className="fa-solid fa-plus"></i> {isAr ? 'إضافة حساب' : 'Add CnP account'}
          </button>
        </div>
      )}

      <div className="flex flex-col md:flex-row md:items-center gap-2">
        <div className="flex gap-2 flex-wrap">
          {filterBtn('active', isAr ? 'نشط' : 'Active')}
          {filterBtn('disabled', isAr ? 'موقوف' : 'Disabled')}
          {filterBtn('all', isAr ? 'الكل' : 'All')}
        </div>
        <input className={`${inp} md:ms-auto md:w-80`} value={search} onChange={e => setSearch(e.target.value)} data-testid="cnp-search"
          placeholder={isAr ? 'ابحث بأي جزء من الاسم أو الملاحظة...' : 'Search any part of the name or note...'} />
      </div>

      {msg && <div data-testid="cnp-message" className={`text-xs font-bold ${msg.ok ? 'text-emerald-700' : 'text-rose-600'}`}>{msg.text}</div>}
      {loadError && <div data-testid="cnp-load-error" className="text-xs font-bold text-rose-600">{loadError}</div>}

      {list === null ? (
        <div className="text-xs font-bold text-slate-400" data-testid="cnp-loading"><i className="fa-solid fa-spinner fa-spin"></i> {isAr ? 'جار التحميل...' : 'Loading...'}</div>
      ) : shown.length === 0 ? (
        <div className="text-xs font-bold text-slate-400 italic" data-testid="cnp-empty">{all.length === 0
          ? (isAr ? 'لا توجد حسابات تكلفة وربح بعد' : 'No CnP accounts yet')
          : (isAr ? 'لا توجد حسابات مطابقة' : 'No matching CnP accounts')}</div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-violet-100 bg-white">
          <table className="w-full text-sm min-w-[720px]">
            <thead><tr className="text-[10px] uppercase text-slate-500 bg-slate-50">
              <th className="text-start p-2">{isAr ? 'الاسم (إنجليزي)' : 'Name'}</th>
              <th className="text-start p-2">{isAr ? 'الاسم (عربي)' : 'Arabic name'}</th>
              <th className="text-start p-2">{isAr ? 'ملاحظة' : 'Note'}</th>
              <th className="text-start p-2">{isAr ? 'نشط' : 'Active'}</th>
              <th className="text-start p-2">{isAr ? 'أنشئ بواسطة / في' : 'Created by / at'}</th>
              <th className="p-2"></th>
            </tr></thead>
            <tbody>
              {shown.map(a => {
                const editing = edit && edit.id === a.id;
                return (
                  <React.Fragment key={a.id}>
                    <tr className={`border-t ${a.active === false ? 'text-slate-400' : ''}`} data-testid={`cnp-row-${a.id}`}>
                      <td className="p-2 font-bold">{editing ? <input className={inp} value={edit!.name} onChange={e => setEdit(x => x && ({ ...x, name: e.target.value }))} data-testid="cnp-edit-name" maxLength={120} /> : a.name}</td>
                      <td className="p-2" dir="rtl">{editing ? <input className={inp} dir="rtl" value={edit!.nameAr} onChange={e => setEdit(x => x && ({ ...x, nameAr: e.target.value }))} data-testid="cnp-edit-namear" maxLength={120} /> : (a.nameAr || '')}</td>
                      <td className="p-2 text-xs">{editing ? <input className={inp} value={edit!.note} onChange={e => setEdit(x => x && ({ ...x, note: e.target.value }))} data-testid="cnp-edit-note" /> : (a.note || '')}</td>
                      <td className="p-2">{canEdit
                        ? <input type="checkbox" checked={a.active !== false} disabled={busy || !!editing} onChange={() => toggle(a)} data-testid={`cnp-active-${a.id}`} title={isAr ? 'تفعيل / إيقاف' : 'Enable / disable'} />
                        : <span data-testid={`cnp-active-${a.id}`}>{a.active !== false ? (isAr ? 'نعم' : 'yes') : (isAr ? 'موقوف' : 'disabled')}</span>}</td>
                      <td className="p-2 text-[11px] text-slate-500">{a.createdBy || ''}{a.createdAt ? ` · ${dateText(a.createdAt)}` : ''}</td>
                      <td className="p-2 whitespace-nowrap text-end">
                        {editing ? (<>
                          <button onClick={saveEdit} disabled={busy} data-testid="cnp-edit-save" className={`${btn} bg-emerald-600 text-white me-1`}>{isAr ? 'حفظ' : 'Save'}</button>
                          <button onClick={() => setEdit(null)} disabled={busy} data-testid="cnp-edit-cancel" className={`${btn} bg-slate-100 text-slate-600`}>{isAr ? 'إلغاء' : 'Cancel'}</button>
                        </>) : (<>
                          {canEdit && <button onClick={() => { setMsg(null); setEdit({ id: a.id, name: a.name, nameAr: a.nameAr || '', note: a.note || '' }); }} disabled={busy} data-testid={`cnp-edit-${a.id}`} className={`${btn} bg-white border text-slate-600 me-1`}><i className="fa-solid fa-pen"></i> {isAr ? 'تعديل' : 'Edit'}</button>}
                          {(a.logs || []).length > 0 && <button onClick={() => setHistory(h => h === a.id ? null : a.id)} data-testid={`cnp-history-${a.id}`} className={`${btn} bg-white border text-slate-500`}><i className="fa-solid fa-clock-rotate-left"></i> {(a.logs || []).length}</button>}
                        </>)}
                      </td>
                    </tr>
                    {history === a.id && (
                      <tr data-testid={`cnp-history-rows-${a.id}`}><td colSpan={6} className="p-2 bg-slate-50">
                        <ul className="text-[11px] text-slate-600 space-y-0.5">
                          {(a.logs || []).map((l, i) => <li key={i}>{dateText(l.date)} · {l.user} · {l.action}</li>)}
                        </ul>
                      </td></tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {!canEdit && <div className="text-[11px] font-bold text-slate-400" data-testid="cnp-readonly">{isAr ? 'للقراءة فقط: الإضافة والتعديل للمالية والإدارة والمسؤول' : 'Read only: finance, management and admin add and edit CnP accounts'}</div>}
    </div>
  );
};

export default CnpAccountsEditor;
