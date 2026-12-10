// Finance reports: print and Excel export (finance user request R36, 2026-11-28, items A, B, C and F).
// ONE helper for every finance report, so the printed page and the Excel file always carry the same rows and totals:
//  - buildReportHtml(): a stand-alone A4 page (header with company, report name, account, range, printed by and at; right-to-left
//    with Arabic labels when the page is in Arabic; the table header row and the report header repeat on every printed page because
//    both sit in the table's <thead>). Only the report is printed: no sidebar, tabs or filters.
//  - printReport(): writes that page into a hidden iframe and opens the browser's print dialog (Save as PDF works the same way).
//  - exportReportExcel(): the same tables as an .xlsx file (xlsx package, already used by Finance Operations); numbers stay numbers.
// No figure is computed here: callers pass the rows they show on the screen.
import * as XLSX from 'xlsx';

export type Cell = string | number | null | undefined;
export interface ReportColumn { label: string; align?: 'start' | 'end'; money?: boolean }
export interface ReportTable {
  heading?: string;
  columns: ReportColumn[];
  rows: Cell[][];
  footer?: Cell[][];
  emptyText?: string;
  sheetName?: string;
}
export interface ReportMeta {
  company: string;
  title: string;
  account?: string;
  range?: string;
  printedBy: string;
  printedAt?: Date;
  isAr: boolean;
  lines?: string[];
  // R36 round 2 (validation 1, W2): the label of the 'account' header line when the report filters by something else (e.g. Type)
  accountLabel?: string;
  // R36 round 2 (W1): wide reports (many columns) print on an A4 landscape page so the columns are wide enough for whole words
  landscape?: boolean;
}

export const fmtMoney = (n: number) => (Number(n) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const cellText = (v: Cell, col?: ReportColumn) => (typeof v === 'number' && (!col || col.money !== false)) ? fmtMoney(v) : (v === null || v === undefined ? '' : String(v));

const L = (isAr: boolean) => isAr
  ? { account: 'الحساب', range: 'الفترة', printedBy: 'طبع بواسطة', printedAt: 'وقت الطباعة', none: 'لا توجد حركات في هذه الفترة' }
  : { account: 'Account', range: 'Range', printedBy: 'Printed by', printedAt: 'Printed at', none: 'No movements in this range' };

export const stampOf = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

export const buildReportHtml = (meta: ReportMeta, tables: ReportTable[]): string => {
  const t = L(meta.isAr);
  const at = stampOf(meta.printedAt || new Date());
  const head = (cols: number) => `<tr class="rh"><th colspan="${cols}">
      <div class="co">${esc(meta.company)}</div>
      <div class="ti">${esc(meta.title)}</div>
      ${meta.account ? `<div class="me">${esc(meta.accountLabel || t.account)}: <b>${esc(meta.account)}</b></div>` : ''}
      ${meta.range ? `<div class="me">${t.range}: <b dir="ltr">${esc(meta.range)}</b></div>` : ''}
      ${(meta.lines || []).map(l => `<div class="me">${esc(l)}</div>`).join('')}
      <div class="me">${t.printedBy}: <b>${esc(meta.printedBy)}</b> &nbsp; ${t.printedAt}: <b dir="ltr">${esc(at)}</b></div>
    </th></tr>`;
  const body = tables.map((tb, ti) => {
    const n = Math.max(1, tb.columns.length);
    const cls = (c?: ReportColumn) => (c && c.align === 'end') ? ' class="n"' : '';
    const rows = tb.rows.length
      ? tb.rows.map(r => `<tr>${tb.columns.map((c, i) => `<td${cls(c)}>${esc(cellText(r[i], c))}</td>`).join('')}</tr>`).join('')
      : `<tr><td colspan="${n}" class="em">${esc(tb.emptyText || t.none)}</td></tr>`;
    const foot = (tb.footer || []).map(r => `<tr class="ft">${tb.columns.map((c, i) => `<td${cls(c)}>${esc(cellText(r[i], c))}</td>`).join('')}</tr>`).join('');
    return `<table class="rt${ti > 0 ? ' nx' : ''}" data-report-table="${ti}">
      <thead>${head(n)}${tb.heading ? `<tr class="hd"><th colspan="${n}">${esc(tb.heading)}</th></tr>` : ''}
      <tr class="ch">${tb.columns.map(c => `<th${cls(c)}>${esc(c.label)}</th>`).join('')}</tr></thead>
      <tbody>${rows}${foot}</tbody></table>`;
  }).join('');
  return `<!doctype html><html lang="${meta.isAr ? 'ar' : 'en'}" dir="${meta.isAr ? 'rtl' : 'ltr'}"><head><meta charset="utf-8">
<title>${esc(meta.title)}</title>
<style>
@page { size: A4${meta.landscape ? ' landscape' : ''}; margin: 12mm 10mm; }
* { box-sizing: border-box; }
body { margin: 0; font-family: Tahoma, 'Segoe UI', 'Noto Sans Arabic', 'DejaVu Sans', Arial, sans-serif; font-size: 10.5px; color: #0f172a; }
table.rt { width: 100%; border-collapse: collapse; page-break-inside: auto; }
table.nx { page-break-before: always; }
thead { display: table-header-group; }
tfoot { display: table-footer-group; }
tr { page-break-inside: avoid; break-inside: avoid; }
tr.rh th { text-align: start; font-weight: normal; padding: 0 0 8px 0; border-bottom: 2px solid #0f172a; }
.co { font-size: 15px; font-weight: 900; }
.ti { font-size: 13px; font-weight: 800; margin: 2px 0 4px; }
.me { font-size: 10px; color: #334155; }
tr.hd th { text-align: start; font-size: 11.5px; font-weight: 800; padding: 8px 4px 4px; }
tr.ch th { text-align: start; background: #f1f5f9; border: 1px solid #cbd5e1; padding: 5px 4px; font-size: 10px; }
td { border: 1px solid #e2e8f0; padding: 4px; vertical-align: top; word-break: normal; overflow-wrap: break-word; hyphens: none; }
.n { text-align: end; white-space: nowrap; }
tr.ft td { font-weight: 800; background: #f8fafc; border-top: 2px solid #94a3b8; }
td.em { text-align: center; font-style: italic; color: #64748b; padding: 10px; }
</style></head><body>${body}</body></html>`;
};

// The last printed page (kept for the automated print checks; contains no secret, only what the user printed).
export const printReport = (meta: ReportMeta, tables: ReportTable[]): string => {
  const html = buildReportHtml(meta, tables);
  try { (window as any).__nexusLastPrint = { html, title: meta.title, at: Date.now() }; } catch { /* ignore */ }
  const old = document.getElementById('nexus-print-frame');
  if (old) old.remove();
  const frame = document.createElement('iframe');
  frame.id = 'nexus-print-frame';
  frame.setAttribute('aria-hidden', 'true');
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0', visibility: 'hidden' });
  document.body.appendChild(frame);
  const w = frame.contentWindow;
  if (!w) return html;
  w.document.open();
  w.document.write(html);
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch { /* print dialog not available */ } }, 300);
  return html;
};

const safeSheet = (s: string, used: Set<string>) => {
  let base = (s || 'Sheet').replace(/[\\/?*\[\]:]/g, ' ').slice(0, 28).trim() || 'Sheet';
  let n = base, i = 2;
  while (used.has(n)) n = `${base.slice(0, 25)} ${i++}`;
  used.add(n);
  return n;
};

export const reportAoa = (meta: ReportMeta, tb: ReportTable): Cell[][] => {
  const t = L(meta.isAr);
  const aoa: Cell[][] = [[meta.company], [meta.title]];
  if (meta.account) aoa.push([meta.accountLabel || t.account, meta.account]);
  if (meta.range) aoa.push([t.range, meta.range]);
  (meta.lines || []).forEach(l => aoa.push([l]));
  aoa.push([t.printedBy, meta.printedBy, t.printedAt, stampOf(meta.printedAt || new Date())]);
  aoa.push([]);
  if (tb.heading) aoa.push([tb.heading]);
  aoa.push(tb.columns.map(c => c.label));
  // Money cells stay numeric cells but are rounded to 2 decimals, like the screen and the printed page (fmtMoney); money: false columns keep the raw number.
  const cellOf = (r: Cell[], i: number): Cell => { const v = r[i] ?? ''; return (typeof v === 'number' && tb.columns[i].money !== false && Number.isFinite(v)) ? Math.round((v + Number.EPSILON) * 100) / 100 : v; };
  if (tb.rows.length) tb.rows.forEach(r => aoa.push(tb.columns.map((_, i) => cellOf(r, i))));
  else aoa.push([tb.emptyText || t.none]);
  (tb.footer || []).forEach(r => aoa.push(tb.columns.map((_, i) => cellOf(r, i))));
  return aoa;
};

export const exportReportExcel = (fileName: string, meta: ReportMeta, tables: ReportTable[]) => {
  const wb = XLSX.utils.book_new();
  const used = new Set<string>();
  const sheets: { name: string; aoa: Cell[][] }[] = [];
  tables.forEach((tb, i) => {
    const aoa = reportAoa(meta, tb);
    const ws = XLSX.utils.aoa_to_sheet(aoa as any[][]);
    ws['!cols'] = tb.columns.map((c, ci) => ({ wch: ci === 0 ? 14 : c.align === 'end' ? 16 : 30 }));
    const name = safeSheet(tb.sheetName || tb.heading || `${meta.title} ${i + 1}`, used);
    XLSX.utils.book_append_sheet(wb, ws, name);
    sheets.push({ name, aoa });
  });
  if (meta.isAr) (wb as any).Workbook = { Views: [{ RTL: true }] };
  try { (window as any).__nexusLastExcel = { fileName, sheets, at: Date.now() }; } catch { /* ignore */ }
  XLSX.writeFile(wb, fileName);
};

export const fileStamp = (s: string) => String(s || '').replace(/[^\w؀-ۿ-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 60) || 'report';
