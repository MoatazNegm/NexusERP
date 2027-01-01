import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { dataService } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import { InvoicePanel, PanelInfo, Quote } from './InvoicePanel';
import { quote } from '../shared/invoiceParts';
import { PaymentScheduleDialog } from './PaymentScheduleDialog';
import { PaymentInvoices, Chosen, OpenInvoice, OpenPurchase, readChosen } from './PaymentInvoices';

// t260: the supplier's side of OrderInvoices.tsx: the same windows with the server of the supplier invoices behind them.
const BUTTON = 'px-3 min-h-[44px] rounded-xl border text-[10px] font-black inline-flex items-center gap-2';
const useLang = () => (useLanguage().language === 'ar' ? 'ar' as const : 'en' as const);

// the payment schedule of one PO, or of all POs of a supplier when no PO is named
export const SupplierScheduleButton: React.FC<{ supplierId: string; poNumber?: string; name: string; testid: string }> = ({ supplierId, poNumber, name, testid }) => {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  return (
    <span onClick={e => e.stopPropagation()}>
      <button type="button" data-testid={testid} onClick={() => setOpen(true)} className={`${BUTTON} bg-indigo-50 text-indigo-700 border-indigo-200 hover:bg-indigo-100`}>
        <i className="fa-solid fa-calendar-check" aria-hidden="true"></i>{lang === 'ar' ? 'جدول السداد' : 'Payment schedule'}
      </button>
      {open && createPortal(<PaymentScheduleDialog mode={poNumber ? 'purchase' : 'supplier'} name={name} lang={lang} onClose={() => setOpen(false)}
        load={() => dataService.getSupplierPaymentSchedule(supplierId, poNumber)} />, document.body)}
    </span>
  );
};

interface Info extends PanelInfo { today: string; termDays: number; canRecord: boolean; canCancel: boolean; basis: any }
const WORTHLESS = { ok: false as const, error: 'These parts are worth 0.', errorAr: 'قيمة هذه الأصناف 0.' };
const NOT_POSSIBLE = { ok: false as const, error: 'These quantities cannot be invoiced.', errorAr: 'لا يمكن فوترة هذه الكميات.' };

// the invoices of one PO: record, cancel, open the document
export const SupplierInvoices: React.FC<{ supplierId: string; poNumber: string; name: string; onChanged: () => void; onClose: () => void }> = ({ supplierId, poNumber, name, onChanged, onClose }) => {
  const lang = useLang();
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  const call = useRef(0);
  const read = useCallback(() => {
    const mine = ++call.current;
    dataService.getSupplierInvoices(supplierId, poNumber).then(d => { if (mine === call.current) { setInfo(d); setError(null); } },
      e => { if (mine === call.current) setError((lang === 'ar' && e?.errorAr) || e?.message || 'Error'); });
  }, [supplierId, poNumber, lang]);
  useEffect(() => { read(); return () => { call.current++; }; }, [read]);
  const figures = (lines: { lineId: string; qty: number }[]): Quote => {
    const q = quote(info!.basis, info!.invoices, lines);
    if (q.ok === false) return q.code === 'nothing' ? WORTHLESS : NOT_POSSIBLE;
    return { ok: true, net: q.net, vat: q.vat, wht: 0, amount: q.amount, toPay: q.amount };
  };
  return createPortal(!info ? (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[110] flex items-center justify-center p-4" data-testid="ip-wait">
      <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="bg-white rounded-[2rem] p-6 space-y-3 text-sm font-bold text-slate-600">
        <p role={error ? 'alert' : 'status'}>{error || (lang === 'ar' ? 'جارٍ التحميل...' : 'Loading...')}</p>
        <button type="button" onClick={onClose} className="px-4 min-h-[44px] rounded-xl bg-slate-100 text-xs font-black">{lang === 'ar' ? 'إغلاق' : 'Close'}</button>
      </div>
    </div>
  ) : (
    <InvoicePanel name={name} lang={lang} info={info} today={info.today} single={false} canIssue={info.canRecord} canVoid={info.canCancel} canCorrect={false} quote={figures}
      newId={() => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`}
      supplier={{ termDays: info.termDays, upload: async file => { const r = await dataService.uploadSupplierReceipt(file); if (!r?.filePath) throw new Error(r?.error || 'Upload failed'); return r.filePath; } }}
      onIssue={ask => dataService.recordSupplierInvoice(supplierId, poNumber, ask)} onVoid={(id, reason) => dataService.cancelSupplierInvoice(id, reason)} onCorrect={async () => ({ number: '' })}
      onPrint={id => { const f = info.invoices.find(i => i.id === id)?.file; if (f) window.open(`${import.meta.env.VITE_BACKEND_URL || ''}/${f.replace(/^\//, '')}`, '_blank', 'noopener'); }}
      onReload={() => { read(); onChanged(); }} onClose={onClose} />
  ), document.body);
};

export const SupplierInvoicesButton: React.FC<{ supplierId: string; poNumber: string; name: string; testid: string; onChanged?: () => void }> = ({ supplierId, poNumber, name, testid, onChanged }) => {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  return (
    <span onClick={e => e.stopPropagation()}>
      <button type="button" data-testid={testid} onClick={() => setOpen(true)} className={`${BUTTON} bg-white text-slate-700 border-slate-300 hover:bg-slate-50`}>
        <i className="fa-solid fa-file-invoice" aria-hidden="true"></i>{lang === 'ar' ? 'فواتير المورد' : 'Supplier invoices'}
      </button>
      {open && <SupplierInvoices supplierId={supplierId} poNumber={poNumber} name={name} onChanged={onChanged || (() => {})} onClose={() => setOpen(false)} />}
    </span>
  );
};

// What the payment forms send with a payment: undefined = nothing chosen, null = something typed is wrong.
export type PaymentLines = { id: string; amount: number }[] | null | undefined;
export const SupplierPaymentInvoices: React.FC<{ supplierId: string; poNumber?: string; amount: number; disabled?: boolean; onLines: (lines: PaymentLines) => void }> = ({ supplierId, poNumber, amount, disabled, onLines }) => {
  const lang = useLang();
  const [data, setData] = useState<{ invoices: OpenInvoice[]; purchases: OpenPurchase[] }>({ invoices: [], purchases: [] });
  const [value, setValue] = useState<Chosen>({});
  const [adding, setAdding] = useState<string | null>(null);
  const call = useRef(0);
  const tell = useRef(onLines);
  tell.current = onLines;
  const read = useCallback(() => {
    const mine = ++call.current;
    dataService.getOpenSupplierInvoices(supplierId, poNumber).then(d => { if (mine === call.current) setData(d); }, () => {});
  }, [supplierId, poNumber]);
  useEffect(() => { setData({ invoices: [], purchases: [] }); setValue({}); read(); return () => { call.current++; }; }, [read]);
  useEffect(() => { tell.current(Object.keys(value).length ? readChosen(data.invoices, amount, value).lines : undefined); }, [value, data, amount]);
  return (
    <>
      <PaymentInvoices lang={lang} invoices={data.invoices} purchases={data.purchases} amount={amount} value={value} disabled={disabled} onChange={setValue} onAdd={setAdding} />
      {adding !== null && <SupplierInvoices supplierId={supplierId} poNumber={adding} name={adding} onChanged={read} onClose={() => setAdding(null)} />}
    </>
  );
};

// The refusal of a payment beside the button that was pressed, and scrolled into view: the list of invoices makes these forms longer than the screen.
export const PaymentRefusal: React.FC<{ text: string | null }> = ({ text }) => {
  const box = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (text) box.current?.scrollIntoView?.({ block: 'center' }); }, [text]);
  return text ? <p ref={box} dir="auto" role="alert" data-testid="sp-refusal" className="w-full rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-bold text-rose-700 [overflow-wrap:anywhere]">{text}</p> : null;
};

// A payment from before its invoice: say which invoices it covers.
export const SupplierPaymentCover: React.FC<{ payment: { id: string; supplierId: string; unallocatedAdvance?: number }; onDone: () => void }> = ({ payment, onDone }) => {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<PaymentLines>(undefined);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const ar = lang === 'ar';
  const go = async () => {
    if (!lines?.length || busy) return;
    setBusy(true); setError('');
    try { await dataService.coverSupplierInvoices(payment.id, lines); setOpen(false); onDone(); } catch (e: any) { setError((ar && e?.errorAr) || e?.message || 'Error'); } finally { setBusy(false); }
  };
  return (
    <>
      <button type="button" data-testid={`sp-cover-${payment.id}`} onClick={() => setOpen(true)} className={`${BUTTON} bg-white text-slate-700 border-slate-300`}>{ar ? 'تحديد الفواتير' : 'Choose invoices'}</button>
      {open && createPortal(
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-2">
          <div role="dialog" aria-modal="true" dir={ar ? 'rtl' : 'ltr'} className="max-h-full w-full max-w-xl space-y-3 overflow-y-auto rounded-xl bg-white p-3">
            <SupplierPaymentInvoices supplierId={payment.supplierId} amount={Number(payment.unallocatedAdvance) || 0} disabled={busy} onLines={setLines} />
            {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
            <div className="flex flex-wrap gap-2">
              <button type="button" data-testid="sp-cover-go" disabled={busy || !lines?.length} onClick={go} className="min-h-11 rounded-lg bg-blue-700 px-4 font-semibold text-white disabled:opacity-50">{ar ? 'حفظ' : 'Save'}</button>
              <button type="button" disabled={busy} onClick={() => setOpen(false)} className="min-h-11 rounded-lg border border-slate-300 px-4">{ar ? 'رجوع' : 'Back'}</button>
            </div>
          </div>
        </div>, document.body)}
    </>
  );
};
