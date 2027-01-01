import React, { useEffect, useId, useRef, useState } from 'react';

// The invoices of one order in a window. See TASK.md; CONTRACT.md has the data and the test ids.
export type Lang = 'en' | 'ar';
export interface PanelPart { lineId: string; name: string; unit: string; qty: number; net: number; vat: number }
export interface PanelInvoice { id: string; number: string; file?: string; amount: number; net: number; vat: number; wht: number; issueDate: string; dueDate: string; netDays: number; parts: PanelPart[] }
export interface PanelLine { lineId: string; name: string; unit: string; ordered: number; invoiced: number; open: number }
export interface PanelInfo { currency: string; value: number; invoiced: number; open: number; withholding: boolean; seen: string; lines: PanelLine[]; invoices: PanelInvoice[] }
export interface Chosen { lineId: string; qty: number }
export type Quote = { ok: true; net: number; vat: number; wht: number; amount: number; toPay: number } | { ok: false; error: string; errorAr: string };
export interface IssueAsk { lines: Chosen[]; amount: number; netDays: number; dueDate: string; seen: string; requestId: string; number?: string; issueDate?: string; file?: string }
export interface CorrectAsk { reason: string; lines?: Chosen[]; amount?: number; netDays: number; dueDate: string }
export interface InvoicePanelProps {
  name: string; lang: Lang; info: PanelInfo; today: string;
  single: boolean; canIssue: boolean; canVoid: boolean; canCorrect: boolean;
  quote: (lines: Chosen[], replacedId?: string) => Quote;
  newId: () => string;
  onIssue: (ask: IssueAsk) => Promise<{ number: string }>;
  onVoid: (id: string, reason: string) => Promise<unknown>;
  onCorrect: (id: string, ask: CorrectAsk) => Promise<{ number: string }>;
  onPrint: (id: string) => void;
  onReload: () => void;
  onClose: () => void;
  supplier?: { termDays: number; upload: (file: File) => Promise<string> };
}

const EN = {
  title: 'Invoices', close: 'Close', value: 'PO value', invoiced: 'Invoiced', notInvoiced: 'Not invoiced yet', newInvoice: 'New invoice',
  issued: 'Issued invoices', qty: 'Quantity to invoice', ordered: 'Ordered', open: 'Open', all: 'Everything open', clear: 'Clear',
  net: 'Net', vat: 'VAT', amount: 'Invoice amount', wht: 'Withholding 1%', pay: 'To be received', days: 'Payment terms: net days',
  issueDate: 'Issue date', dueDate: 'Due date', issue: 'Issue invoice', download: 'Download', void: 'Void', correct: 'Correct',
  reason: 'Reason (required)', cancel: 'Cancel', voidGo: 'Void the invoice', correctGo: 'Issue the corrected invoice',
  none: 'No invoice was issued yet.', stays: 'The invoice stays on record.', single: 'This order gets one invoice for its full value.',
  full: 'The PO is invoiced in full.', adjust: 'All quantities are invoiced, but the PO is worth more than its invoices. Correct the invoices.',
  whole: 'Enter a whole number.', atLeastOne: 'Enter a quantity for at least one part.', badDays: 'Enter whole days from 0 to 3650.',
  pastDate: 'The due date may not be before today.',
  atMost: (n: React.ReactNode) => <>At most {n} can be invoiced.</>,
  wasIssued: (n: React.ReactNode) => <>Invoice {n} issued.</>,
  wasVoided: (n: React.ReactNode) => <>Invoice {n} voided.</>,
};

const AR: typeof EN = {
  title: 'الفواتير', close: 'إغلاق', value: 'قيمة أمر الشراء', invoiced: 'المفوتر', notInvoiced: 'لم يُفوتر بعد', newInvoice: 'فاتورة جديدة',
  issued: 'الفواتير الصادرة', qty: 'الكمية في الفاتورة', ordered: 'المطلوب', open: 'المتبقي', all: 'كل المتبقي', clear: 'مسح',
  net: 'الصافي', vat: 'ضريبة القيمة المضافة', amount: 'قيمة الفاتورة', wht: 'خصم من المنبع 1%', pay: 'المطلوب تحصيله', days: 'شروط السداد: عدد الأيام',
  issueDate: 'تاريخ الإصدار', dueDate: 'تاريخ الاستحقاق', issue: 'إصدار الفاتورة', download: 'تنزيل', void: 'إلغاء الفاتورة', correct: 'تصحيح',
  reason: 'السبب (إلزامي)', cancel: 'رجوع', voidGo: 'تأكيد إلغاء الفاتورة', correctGo: 'إصدار الفاتورة المصححة',
  none: 'لم تصدر أي فاتورة بعد.', stays: 'تبقى الفاتورة محفوظة في السجل.', single: 'هذا الأمر له فاتورة واحدة بقيمته الكاملة.',
  full: 'تمت فوترة أمر الشراء بالكامل.', adjust: 'تمت فوترة كل الكميات، لكن قيمة أمر الشراء أكبر من فواتيره. صحح الفواتير.',
  whole: 'أدخل عددًا صحيحًا.', atLeastOne: 'أدخل كمية لصنف واحد على الأقل.', badDays: 'أدخل عدد أيام صحيحًا من 0 إلى 3650.',
  pastDate: 'لا يمكن أن يكون تاريخ الاستحقاق قبل اليوم.',
  atMost: n => <>لا يمكن فوترة أكثر من {n}.</>,
  wasIssued: n => <>صدرت الفاتورة {n}.</>,
  wasVoided: n => <>أُلغيت الفاتورة {n}.</>,
};

// The second side: what a supplier sent us for one of our POs. Only the words that differ, and the new ones.
const SUPPLIER_EN = {
  title: 'Supplier invoices', newInvoice: 'Record an invoice', issued: 'Recorded invoices', issue: 'Record invoice', download: 'Open the document',
  void: 'Cancel', voidGo: 'Cancel the invoice', cancel: 'Back', none: 'No supplier invoice was recorded yet.',
  adjust: 'All quantities are invoiced, but the PO is worth more than its invoices. Cancel the invoices and record them again.',
  pastDate: 'The due date may not be before the issue date.',
  wasIssued: (n: React.ReactNode) => <>Invoice {n} recorded.</>,
  wasVoided: (n: React.ReactNode) => <>Invoice {n} cancelled. Payments on it stay on the PO.</>,
  supplierNumber: "Supplier's invoice number", document: 'Document (optional)',
  needNumber: "Enter the supplier's invoice number.", needIssueDate: 'Enter a date up to today.',
};

const SUPPLIER_AR: typeof SUPPLIER_EN = {
  title: 'فواتير المورد', newInvoice: 'تسجيل فاتورة', issued: 'الفواتير المسجلة', issue: 'تسجيل الفاتورة', download: 'فتح المستند',
  void: 'إلغاء الفاتورة', voidGo: 'تأكيد إلغاء الفاتورة', cancel: 'رجوع', none: 'لم تُسجل أي فاتورة من المورد بعد.',
  adjust: 'تمت فوترة كل الكميات، لكن قيمة أمر الشراء أكبر من فواتيره. ألغِ الفواتير وسجلها من جديد.',
  pastDate: 'لا يمكن أن يكون تاريخ الاستحقاق قبل تاريخ الإصدار.',
  wasIssued: n => <>سُجلت الفاتورة {n}.</>,
  wasVoided: n => <>أُلغيت الفاتورة {n}. تبقى المدفوعات على أمر الشراء.</>,
  supplierNumber: 'رقم فاتورة المورد', document: 'المستند (اختياري)',
  needNumber: 'أدخل رقم فاتورة المورد.', needIssueDate: 'أدخل تاريخًا حتى اليوم.',
};

type Typed = Record<string, string> | null;
type Terms = { days: string } | { date: string };
interface Row { line: PanelLine; max: number; value: string }
interface Task { kind: 'void' | 'correct'; id: string; reason: string; typed: Typed; terms: Terms | null }
type Note = { kind: 'issued' | 'voided'; number: string };
type Failure = { en: string; ar: string };
const failed = (e: any): Failure => { const en = String(e?.message ?? e); return { en, ar: e?.errorAr || en }; };

const DAY = 86400000;
// setUTCFullYear, not Date.UTC: a year below 100 (a date still being typed) is not one of the 1900s.
const time = (d: string) => { const [y, m, day] = d.split('-').map(Number); return new Date(0).setUTCFullYear(y, m - 1, day); };
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const addDays = (d: string, n: number) => new Date(time(d) + n * DAY).toISOString().slice(0, 10);
const round = (n: number) => Math.round(n * 1e6) / 1e6;
const count = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 6 });
const Ltr = ({ children }: { children: React.ReactNode }) => <bdi dir="ltr">{children}</bdi>;

// Days and due date, counted from `from`: the one that was typed last decides the other.
// `from` is today, or a supplier's issue date, which is '' while none is entered.
function readTerms(terms: Terms, from: string) {
  let days: string, date: string;
  if ('days' in terms) {
    days = terms.days;
    const ok = /^\d+$/.test(days.trim()) && Number(days) <= 3650;
    date = ok && from ? addDays(from, Number(days)) : '';
  } else {
    date = terms.date;
    days = from && isDate(date) && date >= from ? String((time(date) - time(from)) / DAY) : '';
  }
  const past = date !== '' && date < from;
  const waiting = !from && 'date' in terms;
  const badDays = !past && !waiting && !(/^\d+$/.test(days.trim()) && Number(days) <= 3650);
  return { days, date, past, badDays, ok: !past && !badDays && date !== '' };
}

// The quantities to store as typed. A line with nothing open is left out, so that it follows `info`.
const store = (rows: Row[], value: (row: Row) => string) => Object.fromEntries(rows.filter(r => r.max > 0).map(r => [r.line.lineId, value(r)]));

function readRows(rows: Row[]) {
  const errors: Record<string, 'whole' | 'most'> = {};
  const lines: Chosen[] = [];
  for (const { line, max, value } of rows) {
    if (max <= 0) continue;
    const s = value.trim();
    const n = s === '' ? 0 : /^(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
    if (Number.isNaN(n)) errors[line.lineId] = 'whole';
    else if (n > max) errors[line.lineId] = 'most';
    else if (!Number.isInteger(n) && n !== max) errors[line.lineId] = 'whole';
    else if (n > 0) lines.push({ lineId: line.lineId, qty: n });
  }
  return { errors, lines, valid: Object.keys(errors).length === 0 };
}

const BUTTON = 'min-h-11 min-w-11 rounded-lg border border-slate-300 bg-white px-4 py-2 font-medium text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
const PRIMARY = 'min-h-11 min-w-11 rounded-lg bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50';
const BOX = 'block min-h-11 w-full min-w-0 rounded-lg border border-slate-300 bg-white px-3 py-2 text-start text-slate-900 aria-invalid:border-red-600 disabled:bg-slate-100';
// A file field counts as read-only in CSS, so it takes the box without that shade.
const FIELD = `${BOX} read-only:bg-slate-100`;
const ERROR = 'mt-1 text-sm text-red-700';
const WRAP = 'min-w-0 [overflow-wrap:anywhere]';

export const InvoicePanel: React.FC<InvoicePanelProps> = (p) => {
  const { info, today } = p;
  const ar = p.lang === 'ar';
  const s = ar ? SUPPLIER_AR : SUPPLIER_EN;
  const t: typeof EN = p.supplier ? { ...(ar ? AR : EN), ...s } : ar ? AR : EN;
  const uid = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const sending = useRef(false);
  const requestIds = useRef(new Map<string, string>());
  const latest = useRef(p);
  latest.current = p;

  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [typed, setTyped] = useState<Typed>(null);
  const [terms, setTerms] = useState<Terms | null>(null);
  const [task, setTask] = useState<Task | null>(null);
  // Only with `supplier`: its number, its issue date (null: today) and its uploaded document.
  const [number, setNumber] = useState('');
  const [numberLeft, setNumberLeft] = useState(false);
  const [issued, setIssued] = useState<string | null>(null);
  const [doc, setDoc] = useState<{ name: string; path: string } | null>(null);
  const fileField = useRef<HTMLInputElement>(null);

  const found = task ? info.invoices.find(i => i.id === task.id) : undefined;
  const active = task && found && (task.kind === 'void' ? p.canVoid : p.canCorrect) ? task : null;
  const activeKey = active ? `${active.kind} ${active.id}` : '';

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (!sending.current) latest.current.onClose();
      } else if (e.key === 'Tab' && dialog.current) {
        const all = Array.from(dialog.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled)'));
        const at = all.indexOf(document.activeElement as HTMLElement);
        const next = e.shiftKey ? (at <= 0 ? all[all.length - 1] : null) : (at < 0 || at === all.length - 1 ? all[0] : null);
        if (next || !all.length) { e.preventDefault(); (next || dialog.current).focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, []);

  // A field or button that had the focus may be gone or switched off: keep the focus in the window.
  useEffect(() => {
    const at = document.activeElement;
    if (!at || at === document.body) dialog.current?.focus();
  }, [busy, activeKey]);

  const money = (n: number) => {
    const currency = ar && info.currency === 'L.E.' ? 'ج.م' : info.currency;
    return <><Ltr>{n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</Ltr> {currency}</>;
  };

  const send = async (call: () => Promise<unknown>, done: (answer: any) => void) => {
    if (sending.current) return;
    sending.current = true;
    setBusy(true); setNote(null); setFailure(null);
    try {
      done(await call());
    } catch (e) {
      setFailure(failed(e));
    } finally {
      sending.current = false;
      setBusy(false);
      latest.current.onReload();
    }
  };

  // A chosen document is sent at once; meanwhile everything is off, as while sending.
  const upload = async (field: HTMLInputElement) => {
    if (sending.current || !p.supplier) return;
    const file = field.files?.[0];
    setDoc(null);
    if (!file) return;
    sending.current = true;
    setBusy(true); setNote(null); setFailure(null);
    try {
      const path = await p.supplier.upload(file);
      setDoc({ name: file.name, path });
    } catch (e) {
      field.value = '';
      setFailure(failed(e));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  const figure = (testid: string, label: string, amount: number, strong = false) => (
    <div className={`flex flex-wrap items-baseline justify-between gap-x-3 ${strong ? 'font-semibold' : ''}`}>
      <dt className="text-slate-600">{label}</dt>
      <dd data-testid={testid} className={WRAP}>{money(amount)}</dd>
    </div>
  );

  // Quantities, figures, days and due date: of the new invoice ('ip-') and of a correction ('ip-task-').
  const editor = (o: {
    prefix: string; rows: Row[] | null; readOnly: boolean; replacedId?: string; terms: Terms;
    setValue: (lineId: string, value: string) => void; fill: (() => void) | null; clear: () => void; setTerms: (t: Terms) => void;
    from?: string; extra?: React.ReactNode;
  }) => {
    const from = o.from ?? today;
    const read = o.rows ? readRows(o.rows) : null;
    const term = readTerms(o.terms, from);
    const some = !read || read.lines.length > 0;
    const ready = !!read && read.valid && some && term.ok;
    const quote = ready ? p.quote(read!.lines, o.replacedId) : null;
    const refused = quote && quote.ok === false ? (ar ? quote.errorAr : quote.error) : null;
    const partsError = read && read.valid && !some ? t.atLeastOne : refused;
    const id = (name: string) => `${uid}${o.prefix}${name}`;
    const node = <>
      {o.rows && read && <>
        {o.fill && <div className="flex flex-wrap gap-2">
          <button type="button" data-testid={`${o.prefix}all`} className={BUTTON} disabled={busy} onClick={o.fill}>{t.all}</button>
          <button type="button" data-testid={`${o.prefix}clear`} className={BUTTON} disabled={busy} onClick={o.clear}>{t.clear}</button>
        </div>}
        <ul className="space-y-2">
          {o.rows.map(({ line, max, value }, n) => {
            const bad = read.errors[line.lineId];
            const field = id(`q${n}`);
            return (
              <li key={line.lineId} data-testid={`${o.prefix}line-${line.lineId}`} className="rounded-lg border border-slate-200 p-3">
                <p className={`${WRAP} font-medium`}><bdi>{line.name}</bdi></p>
                <dl className="my-2 grid grid-cols-3 gap-2 text-sm">
                  <div className={WRAP}><dt className="text-slate-600">{t.ordered}</dt><dd><Ltr>{count(line.ordered)}</Ltr> <bdi>{line.unit}</bdi></dd></div>
                  <div className={WRAP}><dt className="text-slate-600">{t.invoiced}</dt><dd><Ltr>{count(line.invoiced)}</Ltr></dd></div>
                  <div className={WRAP}><dt className="text-slate-600">{t.open}</dt><dd><Ltr>{count(line.open)}</Ltr></dd></div>
                </dl>
                <label htmlFor={field} className={`${WRAP} block text-sm text-slate-600`}>{t.qty}<span className="sr-only">: <bdi>{line.name}</bdi></span></label>
                <input id={field} data-testid={`${o.prefix}qty-${line.lineId}`} type="text" inputMode="numeric" dir="ltr" className={FIELD}
                  value={value} readOnly={o.readOnly} disabled={busy || max <= 0} aria-invalid={bad ? true : undefined}
                  aria-describedby={bad ? `${field}-error` : undefined} onChange={e => o.setValue(line.lineId, e.target.value)} />
                {bad && <p id={`${field}-error`} data-testid={`${o.prefix}qty-${line.lineId}-error`} className={ERROR}>{bad === 'most' ? t.atMost(<Ltr>{count(max)}</Ltr>) : t.whole}</p>}
              </li>
            );
          })}
        </ul>
        {partsError && <p data-testid={`${o.prefix}parts-error`} role="alert" className={`${WRAP} ${ERROR}`}>{partsError}</p>}
        {quote && quote.ok === true && <dl className="space-y-1 rounded-lg bg-slate-50 p-3">
          {figure(`${o.prefix}net`, t.net, quote.net)}
          {figure(`${o.prefix}vat`, t.vat, quote.vat)}
          {figure(`${o.prefix}amount`, t.amount, quote.amount, true)}
          {info.withholding && figure(`${o.prefix}wht`, t.wht, quote.wht)}
          {info.withholding && figure(`${o.prefix}pay`, t.pay, quote.toPay, true)}
        </dl>}
      </>}
      {o.extra}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="min-w-0">
          <label htmlFor={id('days')} className="block text-sm text-slate-600">{t.days}</label>
          <input id={id('days')} data-testid={`${o.prefix}days`} type="text" inputMode="numeric" dir="ltr" className={FIELD} value={term.days} disabled={busy}
            aria-invalid={term.badDays ? true : undefined} aria-describedby={term.badDays ? id('days-error') : undefined}
            onChange={e => o.setTerms({ days: e.target.value })} />
          {term.badDays && <p id={id('days-error')} data-testid={`${o.prefix}days-error`} className={ERROR}>{t.badDays}</p>}
        </div>
        <div className="min-w-0">
          <label htmlFor={id('date')} className="block text-sm text-slate-600">{t.dueDate}</label>
          <input id={id('date')} data-testid={`${o.prefix}date`} type="date" dir="ltr" min={from || undefined} className={FIELD} value={term.date} disabled={busy}
            aria-invalid={term.past ? true : undefined} aria-describedby={term.past ? id('date-error') : undefined}
            onChange={e => o.setTerms({ date: e.target.value })} />
          {term.past && <p id={id('date-error')} data-testid={`${o.prefix}date-error`} className={ERROR}>{t.pastDate}</p>}
        </div>
      </div>
    </>;
    const ok = term.ok && (!o.rows || (!!quote && quote.ok === true));
    return { node, ok, lines: read ? read.lines : [], amount: quote && quote.ok === true ? quote.amount : 0, netDays: Number(term.days), dueDate: term.date };
  };

  const newForm = () => {
    const rows: Row[] = info.lines.map(line => {
      const max = Math.max(0, line.open);
      const kept = p.single ? undefined : typed?.[line.lineId];
      return { line, max, value: max <= 0 ? '0' : kept ?? String(max) };
    });
    const all = () => store(rows, r => r.value);
    const supplier = p.supplier;
    const issueDate = issued ?? today;
    const badIssueDate = !isDate(issueDate) || issueDate > today;
    const supplierNumber = number.trim();
    const noNumber = numberLeft && !supplierNumber;
    const numberId = `${uid}number`, issueId = `${uid}issue-date`, fileId = `${uid}file`;
    const extra = supplier && <>
      <div className="min-w-0">
        <label htmlFor={numberId} className="block text-sm text-slate-600">{s.supplierNumber}</label>
        <input id={numberId} data-testid="ip-number" type="text" dir="ltr" maxLength={60} className={FIELD} value={number} disabled={busy}
          aria-invalid={noNumber ? true : undefined} aria-describedby={noNumber ? `${numberId}-error` : undefined}
          onChange={e => setNumber(e.target.value.slice(0, 60))} onBlur={e => { if (!e.target.value.trim()) setNumberLeft(true); }} />
        {/* its room is always there: the message comes when the field is left, and the fields below must not move under the click */}
        <div className="flow-root min-h-6">{noNumber && <p id={`${numberId}-error`} data-testid="ip-number-error" className={ERROR}>{s.needNumber}</p>}</div>
      </div>
      <div className="min-w-0">
        <label htmlFor={issueId} className="block text-sm text-slate-600">{t.issueDate}</label>
        <input id={issueId} data-testid="ip-issue-date" type="date" dir="ltr" max={today} className={FIELD} value={issueDate} disabled={busy}
          aria-invalid={badIssueDate ? true : undefined} aria-describedby={badIssueDate ? `${issueId}-error` : undefined}
          onChange={e => setIssued(e.target.value)} />
        {badIssueDate && <p id={`${issueId}-error`} data-testid="ip-issue-date-error" className={ERROR}>{s.needIssueDate}</p>}
      </div>
      <div className="min-w-0">
        <label htmlFor={fileId} className="block text-sm text-slate-600">{s.document}</label>
        <input id={fileId} ref={fileField} data-testid="ip-file" type="file" className={BOX} disabled={busy} onChange={e => upload(e.target)} />
        {doc && <p data-testid="ip-file-name" className={`${WRAP} mt-1 text-sm text-slate-700`}><bdi>{doc.name}</bdi></p>}
      </div>
    </>;
    const form = editor({
      prefix: 'ip-', rows, readOnly: p.single, terms: terms ?? { days: String(supplier ? supplier.termDays : 30) }, setTerms,
      from: supplier ? (isDate(issueDate) ? issueDate : '') : today, extra,
      setValue: (lineId, value) => setTyped({ ...all(), [lineId]: value }),
      fill: p.single ? null : () => setTyped(null),
      clear: () => setTyped(store(rows, () => '')),
    });
    const ok = form.ok && (!supplier || (!!supplierNumber && !badIssueDate));
    const issue = (e: React.FormEvent) => {
      e.preventDefault();
      if (!ok || sending.current) return;
      const more = supplier ? { number: supplierNumber, issueDate, ...(doc ? { file: doc.path } : {}) } : null;
      const key = JSON.stringify(more ? [form.lines, form.dueDate, more] : [form.lines, form.dueDate]);
      let requestId = requestIds.current.get(key);
      if (requestId === undefined) requestIds.current.set(key, requestId = p.newId());
      const ask: IssueAsk = { lines: form.lines, amount: form.amount, netDays: form.netDays, dueDate: form.dueDate, seen: info.seen, requestId, ...more };
      send(() => p.onIssue(ask), answer => {
        requestIds.current.clear();
        setTyped(null); setTerms(null);
        setNumber(''); setNumberLeft(false); setIssued(null); setDoc(null);
        if (fileField.current) fileField.current.value = '';
        setNote({ kind: 'issued', number: answer.number });
      });
    };
    return (
      <form data-testid="ip-new" noValidate hidden={!!active} onSubmit={issue} className="space-y-3">
        <h3 className="text-lg font-semibold">{t.newInvoice}</h3>
        {p.single && <p data-testid="ip-single" className="text-slate-700">{t.single}</p>}
        {form.node}
        <button type="submit" data-testid="ip-issue" className={`${PRIMARY} w-full`} disabled={busy || !ok}>{t.issue}</button>
      </form>
    );
  };

  const taskForm = (invoice: PanelInvoice, open: Task) => {
    const correct = open.kind === 'correct';
    const change = (more: Partial<Task>) => setTask({ ...open, ...more });
    let rows: Row[] | null = null;
    if (correct && !p.single) {
      rows = info.lines.map(line => {
        const own = invoice.parts.filter(x => x.lineId === line.lineId).reduce((sum, x) => sum + x.qty, 0);
        const max = Math.max(0, round(line.open + own));
        return { line, max, value: max <= 0 ? '0' : open.typed?.[line.lineId] ?? String(round(own)) };
      });
    }
    const all = () => store(rows || [], r => r.value);
    const form = correct ? editor({
      prefix: 'ip-task-', rows, readOnly: false, replacedId: invoice.id,
      terms: open.terms ?? (invoice.dueDate >= today ? { date: invoice.dueDate } : { days: '30' }),
      setTerms: next => change({ terms: next }),
      setValue: (lineId, value) => change({ typed: { ...all(), [lineId]: value } }),
      fill: () => change({ typed: store(rows || [], r => String(r.max)) }),
      clear: () => change({ typed: store(rows || [], () => '') }),
    }) : null;
    const reason = open.reason.trim();
    const off = busy || !reason || (!!form && !form.ok);
    const go = (e: React.FormEvent) => {
      e.preventDefault();
      if (off || sending.current) return;
      if (!form) {
        send(() => p.onVoid(invoice.id, reason), () => { setTask(null); setNote({ kind: 'voided', number: invoice.number }); });
        return;
      }
      const ask: CorrectAsk = { reason, ...(rows ? { lines: form.lines, amount: form.amount } : {}), netDays: form.netDays, dueDate: form.dueDate };
      send(() => p.onCorrect(invoice.id, ask), answer => { setTask(null); setNote({ kind: 'issued', number: answer.number }); });
    };
    const field = `${uid}reason`;
    return (
      <form data-testid="ip-task" noValidate onSubmit={go} className="mt-3 space-y-3 border-t border-slate-200 pt-3">
        {!correct && <p className="text-slate-700">{t.stays}</p>}
        <div>
          <label htmlFor={field} className="block text-sm text-slate-600">{t.reason}</label>
          <textarea id={field} data-testid="ip-reason" autoFocus required maxLength={500} rows={3} dir="auto" className={FIELD} value={open.reason}
            disabled={busy} onChange={e => change({ reason: e.target.value.slice(0, 500) })} />
        </div>
        {form?.node}
        <div className="flex flex-wrap gap-2">
          <button type="button" data-testid="ip-task-cancel" className={BUTTON} disabled={busy} onClick={() => { setTask(null); opener.current?.focus(); }}>{t.cancel}</button>
          <button type="submit" data-testid="ip-task-go" className={PRIMARY} disabled={off}>{correct ? t.correctGo : t.voidGo}</button>
        </div>
      </form>
    );
  };

  const openTask = (kind: Task['kind'], id: string, from: HTMLElement) => {
    if (active && active.kind === kind && active.id === id) return;
    opener.current = from;
    setNote(null); setFailure(null);
    setTask({ kind, id, reason: '', typed: null, terms: null });
  };

  const openQty = info.lines.some(l => l.open > 0);
  const adjust = !openQty && info.open > 0;
  const full = !adjust && (!openQty || (info.invoices.length > 0 && info.open <= 0));
  // With `supplier` the form stays, hidden, behind a small form: a file field that was taken away comes back empty.
  const showNew = p.canIssue && openQty && info.open > 0 && !(p.single && info.invoices.length > 0) && (!active || !!p.supplier);

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/50 p-2 sm:p-4">
      <div ref={dialog} data-testid="ip-dialog" role="dialog" aria-modal="true" aria-labelledby={`${uid}title`} tabIndex={-1}
        dir={ar ? 'rtl' : 'ltr'} lang={p.lang} className="flex max-h-full w-full max-w-2xl min-w-0 flex-col rounded-xl bg-white text-start text-slate-900 shadow-xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-3">
          <div className={WRAP}>
            <h2 id={`${uid}title`} className="text-xl font-bold">{t.title}</h2>
            <p className="text-slate-600"><bdi>{p.name}</bdi></p>
          </div>
          <button type="button" data-testid="ip-close" aria-label={t.close} className={BUTTON} disabled={busy} onClick={() => { if (!sending.current) p.onClose(); }}>
            <i className="fa-solid fa-xmark" aria-hidden="true" />
          </button>
        </header>
        {failure && <p data-testid="ip-error" role="alert" className={`${WRAP} mx-3 mt-3 rounded-lg bg-red-50 p-3 text-red-800`}>{ar ? failure.ar : failure.en}</p>}
        {note && <p data-testid="ip-note" role="status" className={`${WRAP} mx-3 mt-3 rounded-lg bg-green-50 p-3 text-green-800`}>{(note.kind === 'issued' ? t.wasIssued : t.wasVoided)(<Ltr>{note.number}</Ltr>)}</p>}
        <div className="min-h-0 space-y-4 overflow-x-hidden overflow-y-auto p-3">
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {([['ip-value', t.value, info.value], ['ip-invoiced', t.invoiced, info.invoiced], ['ip-open', t.notInvoiced, info.open]] as const).map(([testid, label, amount]) => (
              <div key={testid} data-testid={testid} className="min-w-0 rounded-lg bg-slate-50 p-3">
                <dt className="text-sm text-slate-600">{label}</dt>
                <dd className={`${WRAP} text-lg font-semibold`}>{money(amount)}</dd>
              </div>
            ))}
          </dl>

          {full && <p data-testid="ip-full" className="rounded-lg bg-slate-50 p-3">{t.full}</p>}
          {adjust && <p data-testid="ip-adjust" className="rounded-lg bg-amber-50 p-3 text-amber-900">{t.adjust}</p>}
          {showNew && newForm()}

          <section className="space-y-2">
            <h3 className="text-lg font-semibold">{t.issued}</h3>
            {info.invoices.length === 0 ? <p data-testid="ip-none" className="text-slate-600">{t.none}</p> : (
              <ul data-testid="ip-list" className="space-y-2">
                {info.invoices.map(i => (
                  <li key={i.id} data-testid={`ip-invoice-${i.id}`} className="min-w-0 rounded-lg border border-slate-200 p-3">
                    <div className="flex flex-wrap justify-between gap-x-3 font-semibold">
                      <span className={WRAP}><Ltr>{i.number}</Ltr></span>
                      <span className={WRAP}>{money(i.amount)}</span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 text-sm text-slate-600">
                      <span>{t.issueDate}: <Ltr>{i.issueDate}</Ltr></span>
                      <span>{t.dueDate}: <Ltr>{i.dueDate}</Ltr></span>
                    </div>
                    <ul data-testid={`ip-parts-${i.id}`} className="my-2 text-sm">
                      {i.parts.map((part, n) => (
                        <li key={n} className="flex flex-wrap justify-between gap-x-3">
                          <span className={WRAP}><bdi>{part.name}</bdi> · <Ltr>{count(part.qty)}</Ltr> <bdi>{part.unit}</bdi></span>
                          <span className={WRAP}>{money(part.net)}</span>
                        </li>
                      ))}
                    </ul>
                    <dl className="space-y-1 text-sm">
                      {figure(`ip-of-${i.id}-net`, t.net, i.net)}
                      {figure(`ip-of-${i.id}-vat`, t.vat, i.vat)}
                      {figure(`ip-of-${i.id}-amount`, t.amount, i.amount, true)}
                      {info.withholding && figure(`ip-of-${i.id}-wht`, t.wht, i.wht)}
                      {info.withholding && figure(`ip-of-${i.id}-pay`, t.pay, i.amount - i.wht, true)}
                    </dl>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {(!p.supplier || i.file) && <button type="button" data-testid={`ip-print-${i.id}`} className={BUTTON} disabled={busy} onClick={() => p.onPrint(i.id)}>{t.download}</button>}
                      {p.canVoid && <button type="button" data-testid={`ip-void-${i.id}`} className={BUTTON} disabled={busy} onClick={e => openTask('void', i.id, e.currentTarget)}>{t.void}</button>}
                      {p.canCorrect && <button type="button" data-testid={`ip-correct-${i.id}`} className={BUTTON} disabled={busy} onClick={e => openTask('correct', i.id, e.currentTarget)}>{t.correct}</button>}
                    </div>
                    {active && active.id === i.id && <React.Fragment key={active.kind}>{taskForm(i, active)}</React.Fragment>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
