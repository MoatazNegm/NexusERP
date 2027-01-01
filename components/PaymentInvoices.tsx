import React, { useId } from 'react';

// Which recorded supplier invoices a payment covers. See DEVELOPMENT.md, task t260. Nothing is kept here.
export type Lang = 'en' | 'ar';
export interface OpenInvoice { id: string; number: string; poNumber: string; dueDate: string; outstanding: number; state: 'due' | 'overdue'; days: number }
export interface OpenPurchase { poNumber: string; notInvoiced: number }
export type Chosen = Record<string, string>; // invoice id -> the amount as typed
export interface PaymentInvoicesProps {
  lang: Lang; invoices: OpenInvoice[]; purchases: OpenPurchase[]; amount: number; value: Chosen; disabled?: boolean;
  onChange: (value: Chosen) => void; onAdd: (poNumber: string) => void;
}

const WORDS = {
  en: {
    title: 'Invoices this payment covers', none: 'This supplier has no open invoice.',
    hint: 'You can also pay without choosing: the money then covers the earliest due date first.',
    po: 'PO', due: 'Due', open: 'Open', overdue: 'Overdue', bad: 'Enter an amount above 0, with at most two decimals.', most: 'At most',
    covered: 'Covered by invoices', rest: 'With no invoice yet (advance)', above: 'The chosen invoices come to more than the payment.',
    add: 'Add an invoice', currency: 'L.E.',
  },
  ar: {
    title: 'الفواتير التي تغطيها هذه الدفعة', none: 'لا توجد فواتير مفتوحة لهذا المورد.',
    hint: 'يمكنك الدفع أيضاً دون اختيار: حينها يغطي المبلغ أقرب تاريخ استحقاق أولاً.',
    po: 'أمر الشراء', due: 'الاستحقاق', open: 'المتبقي', overdue: 'متأخرة', bad: 'أدخل مبلغاً أكبر من 0، بمنزلتين عشريتين على الأكثر.', most: 'بحد أقصى',
    covered: 'مغطى بفواتير', rest: 'بدون فاتورة بعد (دفعة مقدمة)', above: 'الفواتير المختارة تتجاوز قيمة الدفعة.',
    add: 'إضافة فاتورة', currency: 'ج.م',
  },
};

const cents = (n: number): number => (Number.isFinite(n) ? Math.round(n * 100) : 0);
const chosen = (value: Chosen, id: string): boolean => Object.prototype.hasOwnProperty.call(value, id);

// The typed text in cents; null when it is not a number above 0 with at most two decimals.
const typedCents = (typed: string): number | null => {
  const text = typed.trim();
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null;
  const n = Math.round(Number(text) * 100);
  return n > 0 && Number.isFinite(n) ? n : null;
};

export const readChosen = (invoices: OpenInvoice[], amount: number, value: Chosen): { errors: Record<string, 'bad' | 'most'>; covered: number; rest: number; above: boolean; lines: { id: string; amount: number }[] | null } => {
  const errors: Record<string, 'bad' | 'most'> = {};
  const lines: { id: string; amount: number }[] = [];
  let covered = 0;
  let wrong = false;
  for (const invoice of invoices) {
    if (!chosen(value, invoice.id)) continue;
    const n = typedCents(value[invoice.id]);
    if (n === null) { errors[invoice.id] = 'bad'; wrong = true; continue; }
    if (n > cents(invoice.outstanding)) { errors[invoice.id] = 'most'; wrong = true; }
    covered += n;
    lines.push({ id: invoice.id, amount: n / 100 });
  }
  const paid = Math.max(0, cents(amount));
  const above = covered > paid;
  return { errors, covered: covered / 100, rest: Math.max(0, paid - covered) / 100, above, lines: wrong || above ? null : lines };
};

const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ltr = (value: React.ReactNode) => <bdi dir="ltr">{value}</bdi>;
// Amounts and dates stay whole and move to the next line; they break only where the whole line is too narrow for them (360 px), not out of the frame.
const figure = (value: string) => <bdi dir="ltr" className="inline-block max-w-full [overflow-wrap:anywhere]">{value}</bdi>;

export const PaymentInvoices: React.FC<PaymentInvoicesProps> = ({ lang, invoices, purchases, amount, value, disabled, onChange, onAdd }) => {
  const w = WORDS[lang];
  const base = useId();
  const read = readChosen(invoices, amount, value);
  const amountWithCurrency = (n: number) => <>{figure(money(n))} {w.currency}</>;

  const toggle = (invoice: OpenInvoice, on: boolean) => {
    const next = { ...value };
    if (on) {
      const open = cents(invoice.outstanding);
      const left = cents(amount) - cents(read.covered);
      next[invoice.id] = String((left > 0 && left < open ? left : open) / 100);
    } else delete next[invoice.id];
    onChange(next);
  };

  const missing = purchases.filter(p => p.notInvoiced > 0);

  return (
    <section data-testid="pi-box" dir={lang === 'ar' ? 'rtl' : 'ltr'} lang={lang} aria-labelledby={`${base}-title`} className="min-w-0 space-y-2 [overflow-wrap:anywhere]">
      <h3 id={`${base}-title`} className="font-bold">{w.title}</h3>
      {invoices.length === 0 ? <p data-testid="pi-none">{w.none}</p> : (
        <>
          <p className="text-sm text-gray-600">{w.hint}</p>
          <ul className="space-y-2">
            {invoices.map((invoice, i) => {
              const on = chosen(value, invoice.id);
              const error = on ? read.errors[invoice.id] : undefined;
              const field = `${base}-${i}`;
              return (
                <li key={invoice.id} data-testid={`pi-invoice-${invoice.id}`} className="@container rounded border border-slate-200 p-2">
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 @max-[12rem]:block @max-[12rem]:text-[13px]">
                    <input type="checkbox" data-testid={`pi-check-${invoice.id}`} className="size-5 shrink-0" checked={on} disabled={disabled} onChange={e => toggle(invoice, e.target.checked)} />
                    <span className="flex min-w-0 flex-wrap gap-x-3 gap-y-1">
                      <span className="min-w-0 font-semibold">{ltr(invoice.number)}</span>{' '}
                      <span className="min-w-0">{w.po} {ltr(invoice.poNumber)}</span>{' '}
                      <span className="min-w-0">{w.due} {figure(invoice.dueDate)}</span>{' '}
                      <span className="min-w-0">{w.open} {amountWithCurrency(invoice.outstanding)}</span>{' '}
                      {invoice.state === 'overdue' ? <span data-testid={`pi-late-${invoice.id}`} className="rounded bg-red-100 px-1 text-red-800">{w.overdue}</span> : null}
                    </span>
                  </label>
                  {on ? (
                    <div className="mt-1 space-y-1">
                      <label htmlFor={field} className="block text-sm text-gray-600">{ltr(invoice.number)}</label>
                      <input
                        id={field} type="text" inputMode="decimal" dir="ltr" data-testid={`pi-amount-${invoice.id}`} value={value[invoice.id]} disabled={disabled}
                        aria-invalid={error ? true : undefined} aria-describedby={error ? `${field}-error` : undefined}
                        onChange={e => onChange({ ...value, [invoice.id]: e.target.value })}
                        className="min-h-11 w-full max-w-48 rounded border border-slate-300 px-2"
                      />
                      {error ? (
                        <p id={`${field}-error`} data-testid={`pi-amount-${invoice.id}-error`} className="text-sm text-red-700">
                          {error === 'bad' ? w.bad : <>{w.most} {amountWithCurrency(invoice.outstanding)}</>}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
      <dl className="space-y-1">
        <div className="flex flex-wrap justify-between gap-x-3">
          <dt className="text-gray-600">{w.covered}</dt>{' '}
          <dd data-testid="pi-covered" className="font-semibold">{amountWithCurrency(read.covered)}</dd>{' '}
        </div>
        <div className="flex flex-wrap justify-between gap-x-3">
          <dt className="text-gray-600">{w.rest}</dt>{' '}
          <dd data-testid="pi-rest" className="font-semibold">{amountWithCurrency(read.rest)}</dd>
        </div>
      </dl>
      {read.above ? <p data-testid="pi-above" role="alert" className="text-red-700">{w.above}</p> : null}
      {missing.length > 0 ? (
        <div className="flex flex-wrap gap-2">
          {missing.map((p, i) => (
            <button key={`${p.poNumber}-${i}`} type="button" data-testid={`pi-add-${p.poNumber}`} disabled={disabled} onClick={() => onAdd(p.poNumber)} className="min-h-11 max-w-full rounded border border-slate-300 px-3">
              {w.add}: {ltr(p.poNumber)}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
};
