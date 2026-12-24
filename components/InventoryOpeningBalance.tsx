import React, { useEffect, useState } from 'react';
import { dataService } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import { NO_SUPPLIER, lotKey, matchesSearch, openingLineFor, isolate, qtyForms, matchesShown, round3 } from '../utils/lotView';
import { supplierChoices, shownStock, openingTotals, onHandAfter } from '../utils/openingFigures';

// R50 (user request 2026-12-17): Inventory > Opening Balance. The inventory keeper enters the parts he already holds before starting
// with the app, part by part (part number, description, cost, price, quantity), with a review step before saving, like Finance >
// Initial Balances. The server decides who may write (inventory roles, management, admin), refuses when the admin closed or hid the
// opening balance (Settings), and locks a line once its stock is used. Nothing here moves money.

interface OpeningLine {
  id: string; partNumber: string; description: string; cost: number; price: number; quantity: number; unit: string;
  user: string; date: string; editedBy?: string; editedAt?: string; createdPart?: boolean;
  inventoryItemId: string; onHand: number | null; reserved: number | null; locked: boolean; lockReason?: string;
  supplierId?: string; supplierName?: string;
}
interface OpeningState { lines: OpeningLine[]; visible: boolean; closed: boolean; canEdit: boolean; isAdmin: boolean; totals: { lines: number; quantity: number; cost: number } }

const EMPTY = { partNumber: '', description: '', cost: '', price: '', quantity: '', unit: 'pcs', supplierId: '' };
const money = (n: number) => (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const InventoryOpeningBalance: React.FC<{ refreshKey?: number; onChanged?: () => void }> = ({ refreshKey, onChanged }) => {
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const L = (en: string, ar: string) => (isAr ? ar : en);
  const [data, setData] = useState<OpeningState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState({ ...EMPTY });
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState<{ id: string; description: string; cost: string; price: string; quantity: string; supplierId: string } | null>(null);
  const [removing, setRemoving] = useState<OpeningLine | null>(null);
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);
  const [stock, setStock] = useState<any[]>([]);
  const [stockError, setStockError] = useState('');
  const [search, setSearch] = useState('');
  const [supplierFilter, setSupplierFilter] = useState('');

  const errText = (e: any) => (isAr && e && e.errorAr) ? e.errorAr : ((e && e.message) || String(e));
  const load = async () => {
    try { setData(await dataService.getInventoryOpening()); setLoadError(''); } catch (e: any) { setData(null); setLoadError(errText(e)); }
  };
  // supplier list and stock lots: the lines still show when either cannot be read
  const loadSupplierData = async () => {
    try { const list = await dataService.getSuppliers(); setSuppliers(supplierChoices(list)); } catch (e: any) { setError(errText(e)); }
    try { const inv = await dataService.getInventory(); setStock(Array.isArray(inv) ? inv : []); setStockError(''); } catch (e: any) { setStock([]); setStockError(errText(e)); }
  };
  useEffect(() => { load(); loadSupplierData(); }, [refreshKey]);

  const noSupplier = L('No supplier recorded', 'لا يوجد مورد مسجل');
  const supplierName = (id?: string, stored?: string): string => {
    const found = suppliers.find(x => x.id === id);
    return String((found && found.name) || stored || id || noSupplier);
  };

  const formError = (): string => {
    if (!form.partNumber.trim()) return L('Enter the part number.', 'أدخل رقم الصنف.');
    if (!form.description.trim()) return L('Enter the part description.', 'أدخل وصف الصنف.');
    if (!form.supplierId) return L('Choose the supplier.', 'اختر المورد.');
    const num = (v: string) => /^\s*\d+(\.\d{1,2})?\s*$/.test(v);
    if (!num(form.cost)) return L('Cost must be a number of zero or more (up to 2 decimals).', 'التكلفة رقم صفر أو أكثر (حتى منزلتين عشريتين).');
    if (!num(form.price)) return L('Price must be a number of zero or more (up to 2 decimals).', 'السعر رقم صفر أو أكثر (حتى منزلتين عشريتين).');
    if (!/^\s*\d+\s*$/.test(form.quantity) || Number(form.quantity) <= 0) return L('Quantity must be a whole number above zero.', 'الكمية رقم صحيح أكبر من صفر.');
    return '';
  };
  // ERP-R50-NOTES N5: the review shows the stock row the server will add the quantity to (same part number match as the server: trimmed,
  // case ignored), with its current on hand and reserved units, so stock that is already counted is not entered twice
  const [stockRow, setStockRow] = useState<{ sku: string; onHand: number; reserved: number; unit: string } | null>(null);
  const startReview = async (e: React.FormEvent) => {
    e.preventDefault(); setNotice(''); const fe = formError(); setError(fe); if (fe) return;
    setStockRow(null);
    try {
      const key = form.partNumber.trim().toLowerCase();
      const inv: any[] = await dataService.getInventory();
      const row = (Array.isArray(inv) ? inv : []).find(i => i && String(i.sku ?? '').trim().toLowerCase() === key);
      if (row) setStockRow({ sku: String(row.sku), onHand: round3(row.quantityInStock ?? row.quantity), reserved: round3(row.quantityReserved), unit: String(row.unit || 'pcs') });
    } catch { /* the review still opens; the server decides */ }
    setReview(true);
  };
  // only a line of the same part and the same supplier is refused by the server; another supplier gets its own line
  const existing = data && openingLineFor(data.lines, form.partNumber, form.supplierId);

  const save = async () => {
    setBusy(true); setError('');
    try {
      const r = await dataService.addInventoryOpening({ partNumber: form.partNumber.trim(), description: form.description.trim(), cost: form.cost.trim(), price: form.price.trim(), quantity: form.quantity.trim(), unit: form.unit.trim() || 'pcs', supplierId: form.supplierId });
      setNotice(`${L('Saved', 'تم الحفظ')}: ${r.line.partNumber} +${r.line.quantity}${r.notes && r.notes.length ? ' (' + r.notes.join('; ') + ')' : ''}`);
      setForm({ ...EMPTY }); setReview(false);
      await load(); await loadSupplierData(); onChanged && onChanged();
    } catch (e: any) { setError(errText(e)); setReview(false); }
    setBusy(false);
  };
  const saveEdit = async () => {
    if (!editing) return;
    setBusy(true); setError('');
    try {
      await dataService.updateInventoryOpening(editing.id, { description: editing.description, cost: editing.cost, price: editing.price, quantity: editing.quantity, ...(editing.supplierId ? { supplierId: editing.supplierId } : {}) });
      setEditing(null); setNotice(L('Opening line changed.', 'تم تعديل سطر الرصيد الافتتاحي.'));
      await load(); await loadSupplierData(); onChanged && onChanged();
    } catch (e: any) { setError(errText(e)); }
    setBusy(false);
  };
  const doRemove = async () => {
    if (!removing) return;
    setBusy(true); setError('');
    try {
      await dataService.removeInventoryOpening(removing.id);
      setRemoving(null); setNotice(L('Opening line removed.', 'تم حذف سطر الرصيد الافتتاحي.'));
      await load(); await loadSupplierData(); onChanged && onChanged();
    } catch (e: any) { setError(errText(e)); setRemoving(null); }
    setBusy(false);
  };

  const input = 'w-full px-3 py-2 rounded-xl border border-slate-200 text-sm focus:outline-none focus:ring-2 focus:ring-blue-200';
  const label = 'block text-[10px] font-black uppercase text-slate-500 mb-1';

  if (loadError) return <div data-testid="r50-load-error" className="p-6 bg-rose-50 text-rose-700 rounded-2xl text-sm">{loadError}</div>;
  if (!data) return <div className="p-6 text-slate-400 text-sm">{L('Loading...', 'جار التحميل...')}</div>;

  // shown lines: the supplier filter and the search. Under a supplier filter on hand and reserved are that supplier's stock,
  // and unknown (null) when the stock record cannot be read: the whole part's figures are never shown as one supplier's.
  const query = search.trim().toLowerCase();
  const rows = data.lines
    .filter(l => !supplierFilter || lotKey(l) === supplierFilter)
    .map((l): OpeningLine => ({ ...l, ...shownStock(l, stock, supplierFilter) }))
    .filter(l => {
      const name = supplierName(l.supplierId, l.supplierName);
      const used = [`Used: ${l.lockReason ?? ''}`, `مستخدم: ${l.lockReason ?? ''}`];
      return matchesSearch({ sku: l.partNumber, description: l.description, unit: l.unit, supplierName: name }, query)
        || matchesShown(query, [l.supplierName, l.supplierId ? [] : ['No supplier recorded', 'لا يوجد مورد مسجل'],
          qtyForms(l.quantity, l.unit), l.cost, money(l.cost), l.price, money(l.price), l.cost * l.quantity, money(l.cost * l.quantity), l.onHand ?? '—',
          l.reserved ? [l.reserved, `(${l.reserved} reserved)`, `(${l.reserved} محجوز)`, `${l.onHand} (${l.reserved} ${L('reserved', 'محجوز')})`] : [],
          `${l.user}, ${new Date(l.date).toLocaleDateString()}`, l.editedBy ? [`edited by ${l.editedBy}`, `عدّله ${l.editedBy}`] : [],
          l.locked ? used : ['Opening, unused', 'افتتاحي، غير مستخدم']]);
    });
  const totals = !supplierFilter && !query ? { ...data.totals, quantity: round3(data.totals.quantity) } : openingTotals(rows);
  // the supplier list, plus suppliers named on lines that are no longer in it
  const filterOptions = new Map<string, string>(suppliers.map(x => [x.id, String(x.name)]));
  data.lines.forEach(l => { if (l.supplierId && !filterOptions.has(l.supplierId)) filterOptions.set(l.supplierId, supplierName(l.supplierId, l.supplierName)); });

  return (
    <div data-testid="r50-opening" className="space-y-6">
      <div className="p-6 bg-white rounded-3xl border border-slate-100 shadow-sm space-y-2">
        <h3 className="text-sm font-black text-slate-800 uppercase">{L('Inventory Opening Balance', 'الرصيد الافتتاحي للمخزون')}</h3>
        <p className="text-xs text-slate-500">{L('Enter the parts you already hold before starting with the system, part by part. Each part becomes free stock (not reserved for any order) at the cost you enter; no money account moves. A line can be changed or removed until its stock is used.', 'أدخل الأصناف الموجودة لديك قبل بدء العمل على النظام، صنفًا صنفًا. يصبح كل صنف مخزونًا حرًا (غير محجوز لأي أمر) بالتكلفة المدخلة؛ لا يتحرك أي حساب مالي. يمكن تعديل السطر أو حذفه حتى يُستخدم مخزونه.')}</p>
        {data.closed && <div data-testid="r50-closed" className="p-3 bg-amber-50 text-amber-800 rounded-xl text-xs font-bold">{L('The opening balance is closed by the administrator (Settings). Lines are shown read-only.', 'الرصيد الافتتاحي مغلق من المسؤول (الإعدادات). تُعرض السطور للقراءة فقط.')}</div>}
        {!data.closed && !data.canEdit && <div data-testid="r50-readonly" className="p-3 bg-slate-50 text-slate-600 rounded-xl text-xs font-bold">{L('You can view the opening balance; entering it is for the inventory roles, management and admins.', 'يمكنك عرض الرصيد الافتتاحي؛ الإدخال لأدوار المخزون والإدارة والمسؤول.')}</div>}
        {data.isAdmin && <div className="text-[10px] text-slate-400">{L('Admin: close / reopen this opening balance or hide this tab in Settings.', 'المسؤول: أغلق / أعد فتح هذا الرصيد الافتتاحي أو أخفِ هذا التبويب من الإعدادات.')}</div>}
      </div>

      {error && <div data-testid="r50-error" className="p-3 bg-rose-50 text-rose-700 rounded-xl text-sm">{error}</div>}
      {notice && <div data-testid="r50-notice" className="p-3 bg-emerald-50 text-emerald-700 rounded-xl text-sm">{notice}</div>}
      {stockError && <div data-testid="r50-stock-error" className="p-3 bg-amber-50 text-amber-800 rounded-xl text-sm">{L('Stock could not be read, so on hand and reserved per supplier are not shown.', 'تعذرت قراءة المخزون، لذلك لا تظهر الكميات المتاحة والمحجوزة لكل مورد.')} <bdi>{stockError}</bdi></div>}

      {data.canEdit && (
        <form data-testid="r50-form" onSubmit={startReview} className="p-6 bg-white rounded-3xl border border-slate-100 shadow-sm grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
          <div className="md:col-span-1"><label className={label}>{L('Part number', 'رقم الصنف')}</label><input data-testid="r50-pn" className={input} value={form.partNumber} disabled={review} onChange={e => setForm({ ...form, partNumber: e.target.value })} /></div>
          <div className="md:col-span-2"><label className={label}>{L('Part description', 'وصف الصنف')}</label><input data-testid="r50-desc" className={input} value={form.description} disabled={review} onChange={e => setForm({ ...form, description: e.target.value })} /></div>
          <div><label className={label}>{L('Cost (per unit)', 'التكلفة (للوحدة)')}</label><input data-testid="r50-cost" inputMode="decimal" className={input} value={form.cost} disabled={review} onChange={e => setForm({ ...form, cost: e.target.value })} /></div>
          <div><label className={label}>{L('Price (per unit)', 'السعر (للوحدة)')}</label><input data-testid="r50-price" inputMode="decimal" className={input} value={form.price} disabled={review} onChange={e => setForm({ ...form, price: e.target.value })} /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className={label}>{L('Quantity', 'الكمية')}</label><input data-testid="r50-qty" inputMode="numeric" className={input} value={form.quantity} disabled={review} onChange={e => setForm({ ...form, quantity: e.target.value })} /></div>
            <div><label className={label}>{L('Unit', 'الوحدة')}</label><input data-testid="r50-unit" className={input} value={form.unit} disabled={review} onChange={e => setForm({ ...form, unit: e.target.value })} /></div>
          </div>
          <div className="md:col-span-2"><label className={label}>{L('Supplier', 'المورد')} *</label>
            <select data-testid="r50-supplier" required className={input} value={form.supplierId} disabled={review} onChange={e => setForm({ ...form, supplierId: e.target.value })}>
              <option value="">{L('Choose a supplier', 'اختر المورد')}</option>
              {suppliers.map(x => <option key={x.id} value={x.id}>{isolate(x.name)}</option>)}
            </select>
          </div>
          {!review ? (
            <div className="md:col-span-6"><button data-testid="r50-review" type="submit" className="px-6 py-3 bg-blue-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest">{L('Review (step 1 of 2)', 'مراجعة (الخطوة 1 من 2)')}</button></div>
          ) : (
            <div data-testid="r50-review-box" className="md:col-span-6 p-4 bg-blue-50 rounded-2xl text-sm space-y-2">
              <div>{L('Add to stock', 'إضافة للمخزون')}: <b>{form.quantity.trim()} {form.unit.trim() || 'pcs'}</b> {L('of', 'من')} <b>{form.partNumber.trim()}</b> ({form.description.trim()}) {L('at cost', 'بتكلفة')} <b>{money(Number(form.cost))}</b>, {L('price', 'سعر')} <b>{money(Number(form.price))}</b> = {L('stock value', 'قيمة المخزون')} <b>{money(Number(form.cost) * Number(form.quantity))}</b></div>
              <div data-testid="r50-review-supplier">{L('Supplier', 'المورد')}: <b><bdi>{supplierName(form.supplierId)}</bdi></b></div>
              {stockRow && <div data-testid="r50-review-onhand" className="text-amber-700 text-xs font-bold">{L(`This part is already in stock: ${stockRow.onHand} ${stockRow.unit} on hand (${stockRow.reserved} reserved). The quantity is ADDED to it: ${onHandAfter(stockRow.onHand, form.quantity)} on hand after saving. Do not enter units already counted.`, `هذا الصنف موجود بالمخزون بالفعل: ${stockRow.onHand} ${stockRow.unit} متاح بالمخزن (${stockRow.reserved} محجوز). تُضاف الكمية إليه: ${onHandAfter(stockRow.onHand, form.quantity)} بعد الحفظ. لا تُدخل وحدات محسوبة بالفعل.`)}</div>}
              {existing && <div className="text-amber-700 text-xs">{L('This part already has an opening line; edit that line instead.', 'لهذا الصنف سطر رصيد افتتاحي بالفعل؛ عدّل ذلك السطر.')}</div>}
              <div className="flex gap-2">
                <button data-testid="r50-confirm" type="button" disabled={busy} onClick={save} className="px-6 py-3 bg-emerald-600 text-white rounded-xl text-[10px] font-black uppercase tracking-widest disabled:opacity-50">{L('Confirm and save (step 2 of 2)', 'تأكيد وحفظ (الخطوة 2 من 2)')}</button>
                <button data-testid="r50-back" type="button" disabled={busy} onClick={() => setReview(false)} className="px-6 py-3 bg-slate-200 text-slate-700 rounded-xl text-[10px] font-black uppercase tracking-widest">{L('Back', 'رجوع')}</button>
              </div>
            </div>
          )}
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <input data-testid="r50-search" className={`${input} md:col-span-2`} value={search} onChange={e => setSearch(e.target.value)} placeholder={L('Search part number, description, supplier or any shown value', 'ابحث برقم الصنف أو الوصف أو المورد أو أي قيمة معروضة')} />
        <select data-testid="r50-supplier-filter" aria-label={L('Filter by supplier', 'تصفية حسب المورد')} className={input} value={supplierFilter} onChange={e => setSupplierFilter(e.target.value)}>
          <option value="">{L('All suppliers', 'كل الموردين')}</option>
          {Array.from(filterOptions, ([id, name]) => <option key={id} value={id}>{isolate(name)}</option>)}
          <option value={NO_SUPPLIER}>{noSupplier}</option>
        </select>
      </div>

      <div className="bg-white rounded-3xl border border-slate-100 shadow-sm overflow-x-auto">
        <table data-testid="r50-table" className="w-full text-sm">
          <thead className="bg-slate-50 text-[10px] uppercase text-slate-500">
            <tr>
              <th className="p-3 text-start">{L('Part number', 'رقم الصنف')}</th><th className="p-3 text-start">{L('Description', 'الوصف')}</th>
              <th className="p-3 text-start">{L('Supplier', 'المورد')}</th>
              <th className="p-3 text-end">{L('Quantity', 'الكمية')}</th><th className="p-3 text-end">{L('Cost', 'التكلفة')}</th><th className="p-3 text-end">{L('Price', 'السعر')}</th>
              <th className="p-3 text-end">{L('Value at cost', 'القيمة بالتكلفة')}</th><th className="p-3 text-end">{L('On hand now', 'المتاح حاليًا')}</th>
              <th className="p-3 text-start">{L('Entered', 'أُدخل')}</th><th className="p-3 text-start">{L('State', 'الحالة')}</th><th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {data.lines.length === 0 && <tr><td colSpan={11} className="p-6 text-center text-slate-400">{L('No opening lines yet.', 'لا توجد سطور رصيد افتتاحي بعد.')}</td></tr>}
            {data.lines.length > 0 && rows.length === 0 && <tr><td colSpan={11} className="p-6 text-center text-slate-400">{L('No lines match the search or supplier filter.', 'لا توجد سطور تطابق البحث أو تصفية المورد.')}</td></tr>}
            {rows.map(l => (
              <tr key={l.id} data-testid={`r50-row-${l.partNumber}`} className="border-t border-slate-100">
                {editing && editing.id === l.id ? (
                  <>
                    <td className="p-3 font-mono">{l.partNumber}</td>
                    <td className="p-2"><input data-testid="r50-edit-desc" className={input} value={editing.description} onChange={e => setEditing({ ...editing, description: e.target.value })} /></td>
                    <td className="p-2"><select data-testid="r50-edit-supplier" className={input} value={editing.supplierId} onChange={e => setEditing({ ...editing, supplierId: e.target.value })}>
                      {!l.supplierId && <option value="">{noSupplier}</option>}
                      {l.supplierId && !suppliers.some(x => x.id === l.supplierId) && <option value={l.supplierId}>{isolate(supplierName(l.supplierId, l.supplierName))}</option>}
                      {suppliers.map(x => <option key={x.id} value={x.id}>{isolate(x.name)}</option>)}
                    </select></td>
                    <td className="p-2"><input data-testid="r50-edit-qty" className={input} value={editing.quantity} onChange={e => setEditing({ ...editing, quantity: e.target.value })} /></td>
                    <td className="p-2"><input data-testid="r50-edit-cost" className={input} value={editing.cost} onChange={e => setEditing({ ...editing, cost: e.target.value })} /></td>
                    <td className="p-2"><input data-testid="r50-edit-price" className={input} value={editing.price} onChange={e => setEditing({ ...editing, price: e.target.value })} /></td>
                    <td colSpan={4}></td>
                    <td className="p-2 whitespace-nowrap">
                      <button data-testid="r50-edit-save" disabled={busy} onClick={saveEdit} className="px-3 py-2 bg-emerald-600 text-white rounded-lg text-[10px] font-black uppercase">{L('Save', 'حفظ')}</button>
                      <button onClick={() => setEditing(null)} className="ms-2 px-3 py-2 bg-slate-200 rounded-lg text-[10px] font-black uppercase">{L('Cancel', 'إلغاء')}</button>
                    </td>
                  </>
                ) : (
                  <>
                    <td className="p-3 font-mono">{l.partNumber}</td>
                    <td className="p-3">{l.description}</td>
                    <td className="p-3" data-testid="r50-line-supplier"><bdi>{supplierName(l.supplierId, l.supplierName)}</bdi></td>
                    <td className="p-3 text-end">{l.quantity} {l.unit}</td>
                    <td className="p-3 text-end">{money(l.cost)}</td>
                    <td className="p-3 text-end">{money(l.price)}</td>
                    <td className="p-3 text-end">{money(l.cost * l.quantity)}</td>
                    <td className="p-3 text-end">{l.onHand ?? '—'}{l.reserved ? ` (${l.reserved} ${L('reserved', 'محجوز')})` : ''}</td>
                    <td className="p-3 text-xs text-slate-500">{l.user}, {new Date(l.date).toLocaleDateString()}{l.editedBy ? ` / ${L('edited by', 'عدّله')} ${l.editedBy}` : ''}</td>
                    <td className="p-3 text-xs">{l.locked ? <span data-testid="r50-locked" className="text-amber-700" title={l.lockReason}>{L('Used: ', 'مستخدم: ')}{l.lockReason}</span> : <span className="text-emerald-700">{L('Opening, unused', 'افتتاحي، غير مستخدم')}</span>}</td>
                    <td className="p-3 whitespace-nowrap">
                      {data.canEdit && !l.locked && (
                        <>
                          <button data-testid={`r50-edit-${l.partNumber}`} onClick={() => { setError(''); setNotice(''); setEditing({ id: l.id, description: l.description, cost: String(l.cost), price: String(l.price), quantity: String(l.quantity), supplierId: l.supplierId || '' }); }} className="px-3 py-2 bg-blue-50 text-blue-700 rounded-lg text-[10px] font-black uppercase">{L('Edit', 'تعديل')}</button>
                          <button data-testid={`r50-remove-${l.partNumber}`} onClick={() => { setError(''); setNotice(''); setRemoving(l); }} className="ms-2 px-3 py-2 bg-rose-50 text-rose-700 rounded-lg text-[10px] font-black uppercase">{L('Remove', 'حذف')}</button>
                        </>
                      )}
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
          {data.lines.length > 0 && (
            <tfoot className="bg-slate-50 font-bold">
              <tr data-testid="r50-totals"><td className="p-3" colSpan={3}>{L('Total', 'الإجمالي')}: {totals.lines} {L('lines', 'سطور')}</td><td className="p-3 text-end">{totals.quantity}</td><td colSpan={2}></td><td className="p-3 text-end">{money(totals.cost)}</td><td colSpan={4}></td></tr>
            </tfoot>
          )}
        </table>
      </div>

      {removing && (
        <div data-testid="r50-remove-box" className="p-4 bg-rose-50 rounded-2xl text-sm space-y-2">
          <div>{L('Remove the opening line of', 'حذف سطر الرصيد الافتتاحي للصنف')} <b>{removing.partNumber}</b>? {L('Its stock goes down by', 'ينقص مخزونه بمقدار')} {removing.quantity} {removing.unit}.</div>
          <button data-testid="r50-remove-confirm" disabled={busy} onClick={doRemove} className="px-4 py-2 bg-rose-600 text-white rounded-lg text-[10px] font-black uppercase">{L('Remove', 'حذف')}</button>
          <button onClick={() => setRemoving(null)} className="ms-2 px-4 py-2 bg-slate-200 rounded-lg text-[10px] font-black uppercase">{L('Cancel', 'إلغاء')}</button>
        </div>
      )}
    </div>
  );
};

export default InventoryOpeningBalance;
