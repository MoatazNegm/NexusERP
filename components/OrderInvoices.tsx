import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { dataService } from '../services/dataService';
import { useLanguage } from '../contexts/LanguageContext';
import { InvoicePanel, PanelInfo, Chosen, Quote } from './InvoicePanel';
import { quote } from '../shared/invoiceParts';
import { withOldLineTax } from '../shared/oldLineTax';
import { PaymentScheduleDialog } from './PaymentScheduleDialog';

// t224: opens the payment schedule of one order or of all orders of a customer.
export const PaymentScheduleButton: React.FC<{ orderId?: string; customer?: string; name: string; className?: string; testid: string }> = ({ orderId, customer, name, className, testid }) => {
  const { language } = useLanguage();
  const lang = language === 'ar' ? 'ar' : 'en';
  const [open, setOpen] = useState(false);
  return (
    <span onClick={e => e.stopPropagation()}>
      <button type="button" data-testid={testid} onClick={() => setOpen(true)} className={className || 'px-3 min-h-[44px] rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-200 text-[10px] font-black inline-flex items-center gap-2 hover:bg-indigo-100'}>
        <i className="fa-solid fa-calendar-check" aria-hidden="true"></i>{lang === 'ar' ? 'جدول التحصيل' : 'Payment schedule'}
      </button>
      {open && createPortal(<PaymentScheduleDialog mode={customer ? 'customer' : 'order'} name={name} lang={lang} onClose={() => setOpen(false)}
        load={() => customer ? dataService.getCustomerPaymentSchedule(customer) : dataService.getOrderPaymentSchedule(orderId || '')} />, document.body)}
    </span>
  );
};

interface OrderInvoicesInfo extends PanelInfo { today: string; single: boolean; canIssue: boolean; canVoid: boolean; canCorrect: boolean; basis: any }
const WORTHLESS = { ok: false as const, error: 'These parts are worth 0.', errorAr: 'قيمة هذه الأصناف 0.' };
const NOT_POSSIBLE = { ok: false as const, error: 'These quantities cannot be invoiced.', errorAr: 'لا يمكن فوترة هذه الكميات.' };
// the figures of an invoice while the user types: the same rule as the server (shared/invoiceParts.js)
const figuresOf = (info: OrderInvoicesInfo) => (lines: Chosen[], replacedId?: string): Quote => {
  const others = info.invoices.filter(i => i.id !== replacedId), q = quote(withOldLineTax(info.basis, others), others, lines);
  if (q.ok === false) return q.code === 'nothing' ? WORTHLESS : NOT_POSSIBLE;
  const wht = info.withholding ? q.wht : 0;
  return { ok: true, net: q.net, vat: q.vat, wht, amount: q.amount, toPay: Math.round((q.amount - wht) * 100) / 100 };
};
const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

// t224: the invoices window of one order with the server behind it.
export const OrderInvoices: React.FC<{ orderId: string; name: string; onPrint: (invoice: any) => void; onChanged: () => void; onClose: () => void }> = ({ orderId, name, onPrint, onChanged, onClose }) => {
  const { language } = useLanguage();
  const lang = language === 'ar' ? 'ar' : 'en';
  const [info, setInfo] = useState<OrderInvoicesInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const call = useRef(0);
  const read = useCallback(() => {
    const mine = ++call.current;
    dataService.getOrderInvoices(orderId).then(d => { if (mine === call.current) { setInfo(d); setError(null); } },
      e => { if (mine === call.current) setError((lang === 'ar' && e?.errorAr) || e?.message || 'Error'); });
  }, [orderId, lang]);
  useEffect(() => { read(); return () => { call.current++; }; }, [read]);
  const made = (before: PanelInfo, order: any) => {
    const old = new Set(before.invoices.map(i => i.id));
    return { number: (order?.invoices || []).find((i: any) => i && !old.has(i.id))?.number || '' };
  };
  if (!info) return createPortal(
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[110] flex items-center justify-center p-4" data-testid="ip-wait">
      <div dir={lang === 'ar' ? 'rtl' : 'ltr'} className="bg-white rounded-[2rem] p-6 space-y-3 text-sm font-bold text-slate-600">
        <p role={error ? 'alert' : 'status'}>{error || (lang === 'ar' ? 'جارٍ التحميل...' : 'Loading...')}</p>
        <button type="button" onClick={onClose} className="px-4 min-h-[44px] rounded-xl bg-slate-100 text-xs font-black">{lang === 'ar' ? 'إغلاق' : 'Close'}</button>
      </div>
    </div>, document.body);
  return createPortal(<InvoicePanel name={name} lang={lang} info={info} today={info.today} single={info.single} canIssue={info.canIssue} canVoid={info.canVoid} canCorrect={info.canCorrect} quote={figuresOf(info)} newId={newId}
    onIssue={async ask => made(info, await dataService.issueInvoice(orderId, ask))}
    onVoid={(id, reason) => dataService.cancelInvoice(orderId, reason, id)}
    onCorrect={async (id, ask) => made(info, await dataService.correctInvoice(orderId, ask.reason, { ...ask, invoiceId: id }))}
    onPrint={id => { const i = info.invoices.find(x => x.id === id); if (i) onPrint(i); }}
    onReload={() => { read(); onChanged(); }} onClose={onClose} />, document.body);
};
