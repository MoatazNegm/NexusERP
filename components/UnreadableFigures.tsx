import React from 'react';
import { plainText } from '../utils';
import { useLanguage } from '../contexts/LanguageContext';

// ERP-UNREADABLE-MARK: a stored figure that is there but cannot be read as a number (text such as "1,000", an object) counts
// as 0 in the sums (numOf / figAP). This file only says so on screen; no figure is changed. A missing, null or empty figure
// is not flagged.
export const isUnreadableFigure = (v: unknown): boolean =>
  v !== undefined && v !== null && v !== '' && Number.isNaN(Number(v));

type Field = 'qty' | 'price' | 'tax' | 'unitCost' | 'received' | 'allocated' | 'amount';
export interface UnreadableEntry { where: string; whereAr: string; field: Field; value: unknown }

const FIELD: Record<Field, [string, string]> = {
  qty: ['quantity', 'الكمية'],
  price: ['price', 'السعر'],
  tax: ['tax percent', 'نسبة الضريبة'],
  unitCost: ['unit cost', 'تكلفة الوحدة'],
  received: ['received quantity', 'الكمية المستلمة'],
  allocated: ['allocated quantity', 'الكمية المخصصة'],
  amount: ['payment amount', 'مبلغ الدفعة'],
};

const list = (x: unknown): any[] => Array.isArray(x) ? x.filter(e => e !== null && typeof e === 'object') : [];
const shown = (v: unknown): string => typeof v === 'object' ? '{…}' : `"${String(v).slice(0, 20)}"`;

export const unreadableFigures = (orders: unknown, opts: { payments?: boolean; supplierPayments?: unknown } = {}): UnreadableEntry[] => {
  const out: UnreadableEntry[] = [];
  const check = (value: unknown, field: Field, where: string, whereAr: string) => {
    if (isUnreadableFigure(value)) out.push({ where, whereAr, field, value });
  };
  list(orders).forEach(o => {
    const ref = String(plainText(o.internalOrderNumber) || plainText(o.customerReferenceNumber) || plainText(o.id));
    list(o.items).forEach((it, i) => {
      const at = `${ref}, line ${i + 1}`;
      const atAr = `${ref}، البند ${i + 1}`;
      const qty = it.alteredQty !== undefined && it.alteredQty !== null ? it.alteredQty : it.quantity;
      if (typeof qty !== 'object') check(qty, 'qty', at, atAr); // an object line quantity counts as 1 (getItemEffectiveQty), not 0
      check(it.pricePerUnit, 'price', at, atAr);
      check(it.taxPercent, 'tax', at, atAr);
      list(it.components).forEach(c => {
        const name = String(plainText(c.componentNumber) || plainText(c.description) || '').slice(0, 30);
        const p = `${at}, part ${name}`;
        const pAr = `${atAr}، المكون ${name}`;
        check(c.quantity, 'qty', p, pAr);
        check(c.unitCost, 'unitCost', p, pAr);
        check(c.taxPercent, 'tax', p, pAr);
        check(c.receivedQty, 'received', p, pAr);
        check(c.allocatedQty, 'allocated', p, pAr);
      });
    });
    if (opts.payments) list(o.payments).forEach(pay => check(pay.amount, 'amount', `${ref}, customer payment`, `${ref}، دفعة العميل`));
  });
  list(opts.supplierPayments).forEach(pay => {
    const who = `${String(plainText(pay.supplierName) || plainText(pay.supplierId))} ${String(plainText(pay.date) || '').slice(0, 10)}`;
    check(pay.amount, 'amount', `supplier payment to ${who}`, `دفعة للمورد ${who}`);
  });
  return out;
};

const MAX_SHOWN = 8;

export const UnreadableNotice: React.FC<{ entries: UnreadableEntry[]; ar?: boolean }> = ({ entries, ar: arIn }) => {
  // v1.0001347 (ERP-N1-NOTES): with no ar given (the dashboard) the notice follows the screen language; before it was always English
  const { language } = useLanguage();
  const ar = arIn === undefined ? language === 'ar' : arIn;
  if (entries.length === 0) return null;
  const more = entries.length - MAX_SHOWN;
  return (
    <div role="alert" data-testid="unreadable-notice" dir={ar ? 'rtl' : 'ltr'} className="w-full bg-amber-50 border border-amber-300 text-amber-800 rounded-2xl px-4 py-3 text-xs font-bold break-words">
      <div>⚠ {ar
        ? 'بعض الأرقام المخزنة لا يمكن قراءتها. تُحتسب صفرًا في أي إجمالي يستخدمها، لذا قد تكون الإجماليات غير صحيحة.'
        : 'Some stored figures cannot be read. A total that uses one counts it as 0, so totals may be wrong.'}</div>
      <ul className="mt-1 space-y-0.5 font-medium">
        {entries.slice(0, MAX_SHOWN).map((e, i) => (
          <li key={i}><bdi>{ar ? e.whereAr : e.where}</bdi>: {FIELD[e.field][ar ? 1 : 0]} <bdi>{shown(e.value)}</bdi></li>
        ))}
        {more > 0 && <li>{ar ? `و ${more} أخرى` : `and ${more} more`}</li>}
      </ul>
    </div>
  );
};

export const UnreadableMark: React.FC<{ value: unknown; ar?: boolean }> = ({ value, ar }) => {
  if (!isUnreadableFigure(value)) return null;
  const title = ar ? `القيمة المخزنة ${shown(value)} لا يمكن قراءتها وتُحتسب صفرًا` : `Stored value ${shown(value)} cannot be read; counted as 0`;
  return <span role="img" aria-label={title} title={title} data-testid="unreadable-mark" className="ms-1 text-amber-600">⚠</span>;
};
