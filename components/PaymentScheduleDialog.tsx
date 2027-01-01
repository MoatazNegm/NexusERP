import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';

// Payment schedule in a window. All figures come ready from load(); nothing is computed or re-sorted here.
export interface ScheduleRow {
  orderId: string; orderNumber: string; reference?: string; id: string; number: string; amount: number; issueDate: string; dueDate: string;
  received: number; outstanding: number; state: 'paid' | 'due' | 'overdue'; partly: boolean; days: number;
}
export interface NotInvoicedRow { orderId: string; orderNumber: string; reference?: string; amount: number; received: number; outstanding: number }
export interface Schedule {
  rows: ScheduleRow[]; notInvoiced: NotInvoicedRow[]; overpaid: number;
  totals: { invoiced: number; received: number; overdue: number; notYetDue: number; notInvoiced: number; outstanding: number };
}
export type Lang = 'en' | 'ar';
export interface PaymentScheduleDialogProps { mode: 'order' | 'customer' | 'purchase' | 'supplier'; name: string; lang: Lang; load: () => Promise<Schedule>; onClose: () => void }

const WORDS = {
  en: {
    title: 'Payment schedule', close: 'Close', loading: 'Loading...', retry: 'Try again', failed: 'The schedule could not be loaded.',
    overdue: 'Overdue', notYetDue: 'Not yet due', notInvoiced: 'Not invoiced (no due date)', totalOutstanding: 'Total outstanding', received: 'Received',
    order: 'Order', invoice: 'Invoice', issueDate: 'Issue date', dueDate: 'Due date', amount: 'Amount', outstanding: 'Outstanding', status: 'Status',
    noDueDate: 'No due date', notYetInvoiced: 'Not invoiced yet', paid: 'Paid', partly: 'Partly paid', dueToday: 'Due today',
    dueIn: 'Due in', late: 'Overdue', noInvoice: 'No invoice was issued yet.', allPaid: 'All issued invoices are paid.',
    empty: 'No invoices and nothing left to invoice.', showPaid: 'Show paid invoices', overpaid: 'Received above the order value', currency: 'L.E.',
  },
  ar: {
    title: 'جدول التحصيل', close: 'إغلاق', loading: 'جارٍ التحميل...', retry: 'إعادة المحاولة', failed: 'تعذر تحميل الجدول.',
    overdue: 'متأخر السداد', notYetDue: 'لم يحن موعده', notInvoiced: 'غير مفوتر (بدون تاريخ استحقاق)', totalOutstanding: 'إجمالي المستحق', received: 'المحصّل',
    order: 'الأمر', invoice: 'الفاتورة', issueDate: 'تاريخ الإصدار', dueDate: 'تاريخ الاستحقاق', amount: 'القيمة', outstanding: 'المتبقي', status: 'الحالة',
    noDueDate: 'بدون تاريخ استحقاق', notYetInvoiced: 'لم يُفوتر بعد', paid: 'مدفوعة', partly: 'مدفوعة جزئياً', dueToday: 'تستحق اليوم',
    dueIn: 'تستحق خلال', late: 'متأخرة', noInvoice: 'لم تصدر أي فاتورة بعد.', allPaid: 'كل الفواتير الصادرة مدفوعة.',
    empty: 'لا توجد فواتير ولا يتبقى ما يُفوتر.', showPaid: 'إظهار الفواتير المدفوعة', overpaid: 'محصّل فوق قيمة الأمر', currency: 'ج.م',
  },
};

// The words that differ for what we pay to suppliers ('purchase' is one PO, 'supplier' all POs of a supplier).
const PO_WORDS = {
  en: { received: 'Paid', order: 'PO', noInvoice: 'No supplier invoice was recorded yet.', allPaid: 'All recorded invoices are paid.' },
  ar: { title: 'جدول السداد', received: 'المسدد', order: 'أمر الشراء', noInvoice: 'لم تُسجل أي فاتورة من المورد بعد.', allPaid: 'كل الفواتير المسجلة مدفوعة.' },
};
const PO_OVERPAID = {
  purchase: { en: 'Paid above the PO value', ar: 'مسدد فوق قيمة أمر الشراء' },
  supplier: { en: 'Paid in advance, not on a PO yet', ar: 'مدفوع مقدماً ولم يُخصص لأمر شراء' },
};

const dayCount =(n: number, lang: Lang): string => {
  if (lang === 'en') return n === 1 ? '1 day' : `${n} days`;
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومين';
  return n % 100 >= 3 && n % 100 <= 10 ? `${n} أيام` : `${n} يوماً`;
};

export const stateText = (r: Pick<ScheduleRow, 'state' | 'days'>, lang: Lang): string => {
  const w = WORDS[lang];
  if (r.state === 'paid') return w.paid;
  if (r.state === 'due' && r.days === 0) return w.dueToday;
  return `${r.state === 'due' ? w.dueIn : w.late} ${dayCount(r.days, lang)}`;
};

const money = (n: number) => (Math.abs(n) < 0.005 ? 0 : n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ltr = (value: React.ReactNode) => <bdi dir="ltr">{value}</bdi>;
// Amounts and dates never break.
const figure = (value: string) => <bdi dir="ltr" className="whitespace-nowrap">{value}</bdi>;
// Keeps every number inside a sentence left to right.
const isolate = (sentence: string) => sentence.split(/(\d+)/).map((part, i) => (i % 2 ? <React.Fragment key={i}>{ltr(part)}</React.Fragment> : part));

type Load = { phase: 'loading' } | { phase: 'failed'; error: unknown } | { phase: 'done'; data: Schedule };

const errorText = (error: unknown, lang: Lang): string => {
  const e = error as { message?: unknown; errorAr?: unknown } | null | undefined;
  return String((lang === 'ar' ? e?.errorAr : undefined) ?? e?.message ?? error ?? '');
};

// One invoice or "not invoiced" line, shared by the table and the cards so both show the same figures.
interface Entry {
  key: string; rowId: string; cardId: string; order: React.ReactNode;
  invoice: React.ReactNode; issued: React.ReactNode; due: React.ReactNode;
  amount: number; received: number; outstanding: number; status: React.ReactNode;
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';

export const PaymentScheduleDialog: React.FC<PaymentScheduleDialogProps> = ({ mode, name, lang, load, onClose }) => {
  const toSupplier = mode === 'purchase' || mode === 'supplier';
  const w = toSupplier ? { ...WORDS[lang], ...PO_WORDS[lang], overpaid: PO_OVERPAID[mode][lang] } : WORDS[lang];
  const titleId = useId();
  const [state, setState] = useState<Load>({ phase: 'loading' });
  const [showPaid, setShowPaid] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const latest = useRef({ load, onClose });
  latest.current = { load, onClose };
  const calls = useRef(0);
  const open = useRef(false);

  const run = () => {
    const call = ++calls.current;
    const current = () => open.current && call === calls.current;
    setState({ phase: 'loading' });
    let answer: Promise<Schedule>;
    try { answer = Promise.resolve(latest.current.load()); } catch (error) { answer = Promise.reject(error); }
    answer.then(
      data => { if (current()) setState({ phase: 'done', data }); },
      (error: unknown) => { if (current()) setState({ phase: 'failed', error }); },
    );
  };

  useEffect(() => {
    open.current = true;
    if (calls.current === 0) run();
    return () => { open.current = false; };
  }, []);

  useLayoutEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeButton.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        latest.current.onClose();
        return;
      }
      if (event.key !== 'Tab' || !box.current) return;
      const items = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE));
      const first = items[0], last = items[items.length - 1], active = document.activeElement;
      const outside = !box.current.contains(active) || active === box.current;
      if (outside || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      if (before?.isConnected) before.focus();
    };
  }, []);

  // The focused element (the retry button) can disappear; keep the focus in the window.
  useLayoutEffect(() => {
    if (!box.current?.contains(document.activeElement)) closeButton.current?.focus();
  }, [state]);

  const amountWithCurrency = (n: number) => <>{figure(money(n))} {w.currency}</>;

  const content = () => {
    if (state.phase === 'loading') return <p data-testid="ps-loading" role="status">{w.loading}</p>;
    if (state.phase === 'failed') {
      return (
        <div data-testid="ps-error" role="alert" className="space-y-2 rounded border border-red-300 bg-red-50 p-3">
          <p>{w.failed}</p>{' '}
          <p><bdi>{errorText(state.error, lang)}</bdi></p>{' '}
          <button type="button" data-testid="ps-retry" onClick={run} className="min-h-11 rounded border border-red-300 px-4">{w.retry}</button>
        </div>
      );
    }

    const { rows, notInvoiced, totals, overpaid } = state.data;
    const over = overpaid > 0 ? <p data-testid="ps-overpaid">{w.overpaid}: {amountWithCurrency(overpaid)}</p> : null;
    if (rows.length === 0 && notInvoiced.length === 0) return <><p data-testid="ps-empty">{w.empty}</p>{toSupplier ? over : null}</>;

    const customer = mode === 'customer' || mode === 'supplier';
    const paidCount = customer ? rows.filter(r => r.state === 'paid').length : 0;
    const shown = customer && !showPaid ? rows.filter(r => r.state !== 'paid') : rows;
    const order = (r: ScheduleRow | NotInvoicedRow) => (
      <>
        {ltr(r.orderNumber)}
        {r.reference ? <>{' '}<span className="block min-w-36 text-sm md:text-xs text-gray-600"><bdi dir="ltr" className="whitespace-normal! [overflow-wrap:anywhere]">{r.reference}</bdi></span></> : null}
      </>
    );
    const entries: Entry[] = [
      ...shown.map(r => ({
        key: JSON.stringify(['invoice', r.orderId, r.id]), rowId: `ps-row-${r.id}`, cardId: `ps-card-${r.id}`, order: order(r),
        invoice: ltr(r.number), issued: figure(r.issueDate), due: figure(r.dueDate),
        amount: r.amount, received: r.received, outstanding: r.outstanding,
        status: (
          <>
            <span>{isolate(stateText(r, lang))}</span>
            {r.partly ? <>{' '}<span className="ms-1 inline-block rounded bg-amber-100 px-1">{w.partly}</span></> : null}
          </>
        ),
      })),
      ...notInvoiced.map((r, i) => ({
        key: JSON.stringify(['open', r.orderId, i]), rowId: `ps-open-${r.orderId}`, cardId: `ps-open-card-${r.orderId}`, order: order(r),
        invoice: w.notYetInvoiced, issued: '—', due: w.noDueDate,
        amount: r.amount, received: r.received, outstanding: r.outstanding, status: '—',
      })),
    ];
    const columns: { label: string; value: (e: Entry, currency: boolean) => React.ReactNode }[] = [
      ...(customer ? [{ label: w.order, value: (e: Entry) => e.order }] : []),
      { label: w.invoice, value: e => e.invoice },
      { label: w.issueDate, value: e => e.issued },
      { label: w.dueDate, value: e => e.due },
      { label: w.amount, value: (e, currency) => (currency ? amountWithCurrency(e.amount) : figure(money(e.amount))) },
      { label: w.received, value: (e, currency) => (currency ? amountWithCurrency(e.received) : figure(money(e.received))) },
      { label: w.outstanding, value: (e, currency) => (currency ? amountWithCurrency(e.outstanding) : figure(money(e.outstanding))) },
      { label: w.status, value: e => e.status },
    ];
    const tiles: [string, string, number][] = [
      ['overdue', w.overdue, totals.overdue], ['notYetDue', w.notYetDue, totals.notYetDue], ['notInvoiced', w.notInvoiced, totals.notInvoiced],
      ['outstanding', w.totalOutstanding, totals.outstanding], ['received', w.received, totals.received],
    ];

    return (
      <div className="space-y-3" data-testid="ps-view" dir={lang === 'ar' ? 'rtl' : 'ltr'}>
        <div className="grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-5">
          {tiles.map(([key, label, value]) => (
            <div key={key} data-testid={`ps-total-${key}`} className="min-w-0 rounded border border-slate-200 p-2">
              <div className="text-sm text-gray-600">{label}</div>{' '}
              <div className="font-semibold">{amountWithCurrency(value)}</div>
            </div>
          ))}
        </div>
        {over}
        {paidCount > 0 ? (
          <label className="flex min-h-11 cursor-pointer items-center gap-2">
            <input type="checkbox" data-testid="ps-show-paid" className="size-5 shrink-0" checked={showPaid} onChange={e => setShowPaid(e.target.checked)} />
            <span>{w.showPaid} ({ltr(paidCount)})</span>
          </label>
        ) : null}
        {shown.length === 0 ? <p data-testid="ps-no-rows">{rows.length === 0 ? w.noInvoice : w.allPaid}</p> : null}
        <div data-testid="ps-table" className="hidden md:block overflow-x-auto">
          <table className="w-full text-start text-xs lg:text-sm [overflow-wrap:normal] [&_bdi]:whitespace-nowrap">
            <thead>
              <tr>{columns.map(c => <th key={c.label} scope="col" className="border-b border-slate-200 px-1 py-2 text-start">{c.label}</th>)}</tr>
            </thead>
            <tbody>
              {entries.map(e => (
                <tr key={e.key} data-testid={e.rowId} className="border-b border-slate-200">
                  {columns.map(c => <td key={c.label} className="px-1 py-2 align-top">{c.value(e, false)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div data-testid="ps-cards" className="md:hidden">
          <ul className="space-y-2">
            {entries.map(e => (
              <li key={e.key} data-testid={e.cardId} className="rounded border border-slate-200 p-2">
                <dl className="space-y-1">
                  {columns.map(c => (
                    <div key={c.label} className="flex flex-wrap justify-between gap-x-3">
                      <dt className="text-gray-600">{c.label}</dt>{' '}
                      <dd className="min-w-0 text-end">{c.value(e, true)}</dd>{' '}
                    </div>
                  ))}
                </dl>
              </li>
            ))}
          </ul>
        </div>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/50 p-2"
      onMouseDown={e => { if (e.target === e.currentTarget) e.preventDefault(); }}
    >
      <div
        ref={box} data-testid="ps-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang}
        className="max-h-full w-full max-w-5xl overflow-y-auto overflow-x-hidden rounded-lg bg-white p-3 text-gray-900 [overflow-wrap:anywhere]"
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold">{w.title}</h2>
            <p data-testid="ps-name"><bdi>{name}</bdi></p>
          </div>
          <button ref={closeButton} type="button" data-testid="ps-close" aria-label={w.close} onClick={onClose} className="min-h-11 min-w-11 shrink-0 rounded border border-slate-200">
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </div>
        {content()}
      </div>
    </div>
  );
};
