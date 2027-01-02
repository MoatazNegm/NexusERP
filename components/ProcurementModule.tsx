
import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { partsToSettle } from '../shared/partsToSettle';
import { dataService } from '../services/dataService';
import { CustomerOrder, CustomerOrderItem, ManufacturingComponent, Supplier, OrderStatus, AppConfig, CompStatus, User, getItemEffectiveStatus, CostSheetRecord } from '../types';
import * as XLSX from 'xlsx';
import { SupplierScheduleButton } from './SupplierInvoices'; // t260
import { PartHistory } from './PartHistory';
import { useLanguage, LanguageProvider } from '../contexts/LanguageContext';
import { focusNext } from '../utils/focusNext';
import { LanguageToggle } from './LanguageToggle';
import { getItemEffectiveQty, getOrderPoType, getPoTypeConfig, safeHtml2Canvas, plainText, lowerText, numOf, asList, objList } from '../utils';
import { getDynamicOrderStatusStyle } from '../constants';
import { canRollbackToLogged, ROLLBACK_TO_LOGGED_DENIED, rollbackToLoggedStateRefusal } from '../shared/orderPermissions';
import { poDocTotals, taxPctOrDefault } from '../shared/arap';
import { canOfferStock, resolutionStatusKey } from '../shared/stockChoice';
import { poDocumentOf } from '../shared/poDocument';
import { marginBlanket, reopenIsBlanket } from '../shared/contractLink'; // t193
import { createNoRfpToggles } from '../utils/noRfpToggles';

// Converts SVG data URL to PNG data URL for html2canvas compatibility
const rasterizeLogo = (logoDataUrl: string): Promise<string> => {
  return new Promise((resolve) => {
    if (!logoDataUrl || !logoDataUrl.startsWith('data:image/svg')) {
      resolve(logoDataUrl); // Already raster or empty
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      // Set high resolution (2000px width) while maintaining aspect ratio
      const targetWidth = 1000;
      const ratio = (img.naturalHeight / img.naturalWidth) || 0.5;
      canvas.width = targetWidth;
      canvas.height = targetWidth * ratio;

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff'; // Ensure white background for transparency conversion
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      } else {
        resolve(logoDataUrl);
      }
    };
    img.onerror = () => resolve(logoDataUrl);
    img.src = logoDataUrl;
  });
};

const sanitizeFileName = (value: string) => {
  return value
    .replace(/[\/\?%\*:|"<>]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 120)
    .replace(/^-+|-+$/g, '');
};

interface CostSheetCell {
  address: string;
  value: string | number;
  formula?: string;
  isEditable: boolean;
  /** Background fill color extracted from Excel, as a #rrggbb hex string or undefined */
  bgColor?: string;
  /** Foreground (font) color extracted from Excel, as a #rrggbb hex string or undefined */
  fontColor?: string;
  /** Font bold flag from Excel */
  fontBold?: boolean;
}

const columnIndexFromName = (name: string): number => {
  let index = 0;
  for (let i = 0; i < name.length; i += 1) {
    index = index * 26 + (name.charCodeAt(i) - 65 + 1);
  }
  return index - 1;
};

const isGreenFill = (style: any): boolean => {
  if (!style) return false;
  const fill = style.fill || style;
  const color = fill.fgColor || fill.bgColor || fill.fg || fill.color || fill;
  const rgb = String(color?.rgb || color?.theme || color?.indexed || '').toLowerCase();
  const pattern = String(fill.patternType || fill.pattern || '').toLowerCase();
  return (
    rgb.includes('00ff00') ||
    rgb.includes('c6efce') ||
    rgb.includes('92d050') ||
    rgb.includes('a9d08e') ||
    rgb.includes('e2efda') ||
    pattern.includes('solid')
  );
};

const THEME_PALETTE: Record<number, string> = {
  0: '#FFFFFF',
  1: '#000000',
  2: '#E7E6E6',
  3: '#44546A',
  4: '#5B9BD5',
  5: '#ED7D31',
  6: '#A5A5A5',
  7: '#FFC000',
  8: '#4472C4',
  9: '#70AD47'
};

const INDEXED_COLORS: Record<number, string> = {
  8: '#000000', 9: '#FFFFFF', 10: '#FF0000', 11: '#00FF00', 12: '#0000FF', 13: '#FFFF00', 14: '#FF00FF', 15: '#00FFFF',
  16: '#800000', 17: '#008000', 18: '#000080', 19: '#808000', 20: '#800080', 21: '#008080', 22: '#C0C0C0', 23: '#808080',
  24: '#9999FF', 25: '#993366', 26: '#FFFFCC', 27: '#CCFFFF', 28: '#660066', 29: '#FF8080', 30: '#0066CC', 31: '#CCCCFF',
  40: '#00CCFF', 41: '#CCFFFF', 42: '#CCFFCC', 43: '#FFFF99', 44: '#99CCFF', 45: '#FF9980', 46: '#CC99FF', 47: '#FFCC99',
  48: '#3366FF', 49: '#33CCCC', 50: '#99CC00', 51: '#FFCC00', 52: '#FF9900', 53: '#FF6600', 54: '#666699', 55: '#969696'
};

const applyTint = (hex: string, tint?: number): string => {
  if (!tint || tint === 0) return hex;
  let r = parseInt(hex.slice(1, 3), 16);
  let g = parseInt(hex.slice(3, 5), 16);
  let b = parseInt(hex.slice(5, 7), 16);
  if (tint > 0) {
    r = Math.round(r + (255 - r) * tint);
    g = Math.round(g + (255 - g) * tint);
    b = Math.round(b + (255 - b) * tint);
  } else {
    r = Math.round(r * (1 + tint));
    g = Math.round(g * (1 + tint));
    b = Math.round(b * (1 + tint));
  }
  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0').toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
};

/**
 * Extract a #rrggbb hex color string from an xlsx cell style color object.
 * Supports direct ARGB/RGB strings, Excel Theme palette + Tints, and Indexed colors.
 */
const extractHexColor = (colorObj: any): string | undefined => {
  if (!colorObj) return undefined;
  const raw = String(colorObj.rgb || colorObj.RGB || '').toUpperCase();
  if (raw.length === 8) {
    if (raw.slice(0, 2) === '00') return undefined;
    return '#' + raw.slice(2);
  }
  if (raw.length === 6) return '#' + raw;
  if (colorObj.theme !== undefined && THEME_PALETTE[colorObj.theme]) {
    return applyTint(THEME_PALETTE[colorObj.theme], colorObj.tint);
  }
  if (colorObj.indexed !== undefined && INDEXED_COLORS[colorObj.indexed]) {
    return INDEXED_COLORS[colorObj.indexed];
  }
  return undefined;
};

/**
 * Extract the background fill color from an xlsx cell style object.
 */
const getCellBgColor = (style: any): string | undefined => {
  if (!style) return undefined;
  const fill = (style.fill != null) ? style.fill : style;
  const patternType = String(fill?.patternType || '').toLowerCase();
  if (patternType === 'none') return undefined;
  if (!fill?.fgColor && !fill?.bgColor) return undefined;
  const fromFg = extractHexColor(fill?.fgColor);
  if (fromFg) return fromFg;
  return extractHexColor(fill?.bgColor);
};

/**
 * Extract the font color from an xlsx cell style object.
 */
const getCellFontColor = (style: any): string | undefined => {
  if (!style?.font?.color) return undefined;
  return extractHexColor(style.font.color);
};

const getCostSheetCellNumericValue = (cell: CostSheetCell | undefined): number => {
  if (!cell) return 0;
  if (typeof cell.value === 'number') return cell.value;
  const parsed = parseFloat(cell.value as string);
  return isNaN(parsed) ? 0 : parsed;
};

const evaluateCostSheetFormula = (formula: string, cells: CostSheetCell[][], rowOffset = 0, colOffset = 0): string | number => {
  if (!formula) return '';
  let expression = formula.startsWith('=') ? formula.slice(1) : formula;

  const rangeSum = expression.replace(/SUM\(\s*([A-Z]+)(\d+):([A-Z]+)(\d+)\s*\)/gi, (_match, col1, row1, col2, row2) => {
    const startRow = parseInt(row1, 10) - 1 - rowOffset;
    const endRow = parseInt(row2, 10) - 1 - rowOffset;
    const startCol = columnIndexFromName(col1) - colOffset;
    const endCol = columnIndexFromName(col2) - colOffset;
    let sum = 0;
    for (let r = Math.min(startRow, endRow); r <= Math.max(startRow, endRow); r += 1) {
      for (let c = Math.min(startCol, endCol); c <= Math.max(startCol, endCol); c += 1) {
        sum += getCostSheetCellNumericValue(cells[r]?.[c]);
      }
    }
    return String(sum);
  });

  expression = rangeSum.replace(/\b([A-Z]+)(\d+)\b/g, (_match, col, row) => {
    const r = parseInt(row, 10) - 1 - rowOffset;
    const c = columnIndexFromName(col) - colOffset;
    return String(getCostSheetCellNumericValue(cells[r]?.[c]));
  });

  const safe = expression.replace(/[^0-9+\-*/()., ]/g, '');
  try {
    const result = Function(`"use strict"; return (${safe})`)();
    if (typeof result === 'number' && !isNaN(result)) {
      // Round to 2 decimal places to preserve cost-sheet precision
      return Math.round(result * 100) / 100;
    }
    return String(result);
  } catch {
    return expression;
  }
};

/**
 * Resolve every formula cell in the grid against the current editable values,
 * cascading through formulas that reference other formulas (fixed-point, capped
 * at a few passes). Returns a value grid aligned to `cells` indices — used both
 * to render calculated cells live while editing and to bake fresh cached values
 * into the workbook on save so downstream parsers see the edited totals.
 */
const computeResolvedCostSheetValues = (
  cells: CostSheetCell[][],
  rowOffset = 0,
  colOffset = 0,
): (string | number)[][] => {
  const resolved: (string | number)[][] = cells.map(row => row.map(c => (c ? c.value : '')));
  // A working copy whose `.value` tracks the latest resolved result, so the
  // reference lookups inside evaluateCostSheetFormula pick up cascading changes.
  const view: CostSheetCell[][] = cells.map((row, r) =>
    row.map((c, cc) => ({ ...(c || { address: '', value: '' as string | number, isEditable: false }), value: resolved[r][cc] })),
  );
  const MAX_PASSES = 6;
  for (let pass = 0; pass < MAX_PASSES; pass += 1) {
    let changed = false;
    for (let r = 0; r < cells.length; r += 1) {
      const row = cells[r] || [];
      for (let cc = 0; cc < row.length; cc += 1) {
        const cell = row[cc];
        if (!cell || !cell.formula) continue;
        const out = evaluateCostSheetFormula(cell.formula, view, rowOffset, colOffset);
        if (out !== resolved[r][cc]) {
          resolved[r][cc] = out;
          view[r][cc].value = out;
          changed = true;
        }
      }
    }
    if (!changed) break;
  }
  return resolved;
};

const parseCostSheetDataUrl = (dataUrl: string, persistedEditableCells?: string[], persistedCellColors?: Record<string, string>) => {
  const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
  const workbook = XLSX.read(base64, { type: 'base64', cellStyles: true, cellNF: true });
  const sheetName = workbook.SheetNames[0] || '';
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
  const cells: CostSheetCell[][] = [];
  let rowOffset = 0;
  let colOffset = 0;

  // Normalize persisted editable cell addresses (e.g. "B2", "C5") to a Set for fast lookup
  const editableSet = new Set((persistedEditableCells || []).map(addr => String(addr).toUpperCase()));

  if (sheet && sheet['!ref']) {
    const range = XLSX.utils.decode_range(sheet['!ref']);
    rowOffset = range.s.r;
    colOffset = range.s.c;
    for (let row = range.s.r; row <= range.e.r; row += 1) {
      const rowCells: CostSheetCell[] = [];
      for (let col = range.s.c; col <= range.e.c; col += 1) {
        const address = XLSX.utils.encode_cell({ r: row, c: col });
        const cell = sheet[address];
        const value = cell?.v != null ? cell.v : '';
        const formula = cell?.f;
        const styleSource = cell?.s || cell?.style || cell;
        // Prefer persisted editable-cell metadata (survives xlsx style-lossy writes),
        // fall back to green-fill detection for the original upload.
        const isEditable = editableSet.size > 0
          ? editableSet.has(address.toUpperCase())
          : isGreenFill(styleSource);
        const extractedBg = getCellBgColor(styleSource);
        const bgColor = extractedBg || (persistedCellColors ? persistedCellColors[address.toUpperCase()] : undefined);
        const fontColor = getCellFontColor(styleSource);
        const fontBold = styleSource?.font?.bold === true;
        rowCells.push({ address, value, formula, isEditable, bgColor, fontColor, fontBold });
      }
      cells.push(rowCells);
    }
  }

  return { workbook, sheetName, cells, rowOffset, colOffset };
};

const getCurrentCostSheetItem = (order: CustomerOrder | null, selectedItemId: string | null) => {
  if (!order || !selectedItemId) return null;
  return order.items.find(item => item.id === selectedItemId) || null;
};

export const extractCostSheetMetrics = (base64Data: string): { resourceCount: number; realCost: number; invoiceTotal: number } => {
  if (!base64Data) return { resourceCount: 0, realCost: 0, invoiceTotal: 0 };
  if (!base64Data.startsWith('data:') && !base64Data.startsWith('UEsDB') && base64Data.length < 500) {
    return { resourceCount: 0, realCost: 0, invoiceTotal: 0 };
  }
  try {
    const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const wb = XLSX.read(cleanBase64, { type: 'base64' });
    const sheetName = wb.SheetNames[0];
    if (!sheetName) return { resourceCount: 0, realCost: 0, invoiceTotal: 0 };
    const sheet = wb.Sheets[sheetName];
    const data: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

    let salaryTotalCol = -1;
    let invoiceTotalCol = -1;
    let nameCol = 0;

    // Scan top 10 rows for column headers
    for (let r = 0; r < Math.min(10, data.length); r++) {
      const row = data[r] || [];
      for (let c = 0; c < row.length; c++) {
        const rawVal = String(row[c] || '').trim();
        const val = rawVal.toLowerCase();
        if ((val.includes('المرتب') || val.includes('مرتب') || val.includes('salary') || val.includes('cost')) && (val.includes('اجمال') || val.includes('إجمال') || val.includes('صافي') || val.includes('قيمه') || val.includes('قيمة') || val.includes('total'))) {
          if (salaryTotalCol === -1 || val.includes('اجمال') || val.includes('إجمال') || val.includes('total')) {
            salaryTotalCol = c;
          }
        }
        if (val.includes('الفاتور') || val.includes('فاتور') || val.includes('invoice')) {
          if (invoiceTotalCol === -1 || val.includes('اجمال') || val.includes('إجمال') || val.includes('total') || val.includes('قيمه') || val.includes('قيمة')) {
            invoiceTotalCol = c;
          }
        }
        if (val === 'الاسم' || val === 'اسم' || val === 'name') {
          nameCol = c;
        }
      }
    }

    let resourceCount = 0;
    let realCost = 0;
    let invoiceTotal = 0;

    for (let r = 0; r < data.length; r++) {
      const row = data[r] || [];
      const cell0 = String(row[nameCol] || '').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').trim();
      if (!cell0) continue;

      const isSummaryOrHeader = 
        cell0.includes('اجمال') || cell0.includes('إجمال') ||
        cell0.includes('مجموع') || cell0.includes('المجموع') ||
        cell0.includes('صافي') || cell0.includes('الصافي') ||
        /^(الاسم|اسم|name|كشف|بيان|تقرير|report|sheet)/i.test(cell0) ||
        cell0.toLowerCase().includes('total') ||
        cell0.toLowerCase().includes('subtotal') ||
        cell0.toLowerCase().includes('summary');

      if (isSummaryOrHeader) {
        if (cell0.includes('اجمال') || cell0.includes('إجمال') || cell0.toLowerCase().includes('total')) {
          const numSalary = typeof row[salaryTotalCol] === 'number' ? row[salaryTotalCol] : parseFloat(String(row[salaryTotalCol] || '').replace(/,/g, ''));
          if (!isNaN(numSalary) && numSalary > realCost) {
            realCost = numSalary;
          }
          const numInv = typeof row[invoiceTotalCol] === 'number' ? row[invoiceTotalCol] : parseFloat(String(row[invoiceTotalCol] || '').replace(/,/g, ''));
          if (!isNaN(numInv) && numInv > invoiceTotal) {
            invoiceTotal = numInv;
          }
        }
      } else if (/\p{L}/u.test(cell0)) {
        // Only rows whose first column holds an actual name (contains a letter)
        // count as working resources — never blank / spacer rows.
        resourceCount++;
      }
    }

    return {
      resourceCount,
      realCost: Math.round(realCost * 100) / 100,
      invoiceTotal: Math.round(invoiceTotal * 100) / 100
    };
  } catch (e) {
    console.error('[CostSheet] Extraction error:', e);
    return { resourceCount: 0, realCost: 0, invoiceTotal: 0 };
  }
};

/** True when a first-column label carries the Arabic word "اجمالى" (total) in any spelling. */
const costSheetLabelIsTotal = (raw: string): boolean =>
  /(?:ا|إ)جمال/.test(String(raw || ''));

/** Remove the "اجمالى/اجمالي/الإجمالي/..." token from a total-row label, leaving the project name. */
const stripTotalWord = (raw: string): string =>
  String(raw || '')
    .replace(/[ً-ْ]/g, '')
    .replace(/ال(?:ا|إ)جمالي?ى?/g, ' ')
    .replace(/(?:ا|إ)جمالي?ى?/g, ' ')
    .replace(/[:\-–—_/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Normalise a project name for tolerant matching (case, diacritics, punctuation, Arabic alef/ya forms). */
const normalizeProjectName = (raw: string): string =>
  stripTotalWord(raw)
    .toLowerCase()
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

type CostSheetProjectBlock = { name: string; resourceCount: number; realCost: number; invoiceTotal: number };

const _costSheetBlocksCache = new Map<string, CostSheetProjectBlock[]>();

/**
 * Parse an uploaded outsourcing cost sheet into its per-project blocks.
 *
 * Sheet shape (per the outsourcing template): the first column lists the working
 * persons of a project, one per row; immediately after a project's people comes a
 * row whose first-column label contains the word "اجمالى" followed by (or preceded
 * by, for Latin names) the project name. That row closes the project block.
 *
 * Each returned block carries:
 *   - name:          the project name (the اجمالى label with the total word removed)
 *   - resourceCount: number of person rows in the block — rows whose first column
 *                    holds a real name (non-empty, contains a letter). Blank spacer
 *                    rows between the last person and the اجمالى row are NOT counted.
 *   - realCost:      sum of those person rows in the sheet's cost column (or right-most
 *                    numeric column)
 *   - invoiceTotal:  sum of those person rows in the sheet's invoice total column
 *                    (اجمالي الفاتورة / Invoice Total) or total row summary value
 */
const parseCostSheetProjectBlocks = (base64Data: string): CostSheetProjectBlock[] => {
  if (!base64Data) return [];
  if (!base64Data.startsWith('data:') && !base64Data.startsWith('UEsDB') && base64Data.length < 500) {
    return [];
  }
  const cacheKey = `${base64Data.length}::${base64Data.slice(-128)}`;
  if (_costSheetBlocksCache.has(cacheKey)) return _costSheetBlocksCache.get(cacheKey)!;

  let blocks: CostSheetProjectBlock[] = [];
  try {
    const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
    const wb = XLSX.read(cleanBase64, { type: 'base64' });
    const sheetName = wb.SheetNames[0];
    const sheet = sheetName ? wb.Sheets[sheetName] : undefined;
    const data: any[][] = sheet ? XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) : [];
    if (data.length) {

    // Strip zero-width / BOM characters so a "blank" spacer cell reads as empty.
    const cellText = (v: any): string => String(v == null ? '' : v).replace(/[\u200B-\u200D\u2060\uFEFF]/g, '').trim();
    const toNumber = (v: any): number => {
      if (typeof v === 'number') return isFinite(v) ? v : 0;
      const parsed = parseFloat(cellText(v).replace(/[,\s]/g, ''));
      return isNaN(parsed) ? 0 : parsed;
    };

    // Name column: the first column by spec, unless it is entirely blank.
    let nameCol = 0;
    if (!data.some(r => cellText((r || [])[0]) !== '') && data.some(r => cellText((r || [])[1]) !== '')) {
      nameCol = 1;
    }

    let invoiceTotalCol = -1;
    let salaryTotalCol = -1;
    for (let r = 0; r < Math.min(10, data.length); r++) {
      const row = data[r] || [];
      for (let c = 0; c < row.length; c++) {
        const rawVal = cellText(row[c]);
        const val = rawVal.toLowerCase();
        if (!val) continue;
        if ((val.includes('المرتب') || val.includes('مرتب') || val.includes('salary') || val.includes('cost')) && (val.includes('اجمال') || val.includes('إجمال') || val.includes('صافي') || val.includes('قيمه') || val.includes('قيمة') || val.includes('total'))) {
          if (salaryTotalCol === -1 || val.includes('اجمال') || val.includes('إجمال') || val.includes('total')) {
            salaryTotalCol = c;
          }
        }
        if (val.includes('الفاتور') || val.includes('فاتور') || val.includes('invoice')) {
          if (invoiceTotalCol === -1 || val.includes('اجمال') || val.includes('إجمال') || val.includes('total') || val.includes('قيمه') || val.includes('قيمة')) {
            invoiceTotalCol = c;
          }
        }
      }
    }

    const isSubHeader = (label: string): boolean => {
      const v = label.toLowerCase();
      return v === '' || [
        'الاسم', 'اسم', 'م', 'name', 'كشف', 'تقرير', 'report', 'sheet',
        'رقم', 'الرقم', 'مسلسل', 'no', 'no.', 'sr', 's/n', '#',
      ].includes(v);
    };
    const rowHasNumber = (row: any[]): boolean => {
      for (let c = nameCol + 1; c < row.length; c += 1) {
        const txt = cellText(row[c]);
        if (txt !== '' && !isNaN(parseFloat(txt.replace(/[,\s]/g, '')))) return true;
      }
      return false;
    };
    // A person row is one whose first column holds a real name: non-empty and
    // containing at least one letter. Blank / punctuation-only spacer rows and
    // the اجمالى total row are excluded.
    const isPersonRow = (label: string): boolean =>
      label !== '' && /\p{L}/u.test(label) && !costSheetLabelIsTotal(label) && !isSubHeader(label);

    // Right-most non-empty column across the person rows that carry a number.
    let lastCol = nameCol;
    for (const r of data) {
      const row = r || [];
      if (!isPersonRow(cellText(row[nameCol])) || !rowHasNumber(row)) continue;
      for (let c = row.length - 1; c > nameCol; c -= 1) {
        if (cellText(row[c]) !== '') { if (c > lastCol) lastCol = c; break; }
      }
    }

      const costCol = salaryTotalCol !== -1 ? salaryTotalCol : lastCol;
      let curCount = 0;
      let curSum = 0;
      let curInvoiceSum = 0;
      for (const r of data) {
        const row = r || [];
        const label = cellText(row[nameCol]);
        if (label === '') continue;
        if (costSheetLabelIsTotal(label)) {
          const summaryCost = costCol > nameCol ? toNumber(row[costCol]) : 0;
          const finalCost = curSum > 0 ? curSum : summaryCost;

          const summaryInv = invoiceTotalCol !== -1 ? toNumber(row[invoiceTotalCol]) : 0;
          const finalInv = curInvoiceSum > 0 ? curInvoiceSum : summaryInv;

          blocks.push({
            name: stripTotalWord(label),
            resourceCount: curCount,
            realCost: finalCost,
            invoiceTotal: finalInv
          });
          curCount = 0;
          curSum = 0;
          curInvoiceSum = 0;
          continue;
        }
        if (!isPersonRow(label)) continue;
        curCount += 1;
        curSum += costCol > nameCol ? toNumber(row[costCol]) : 0;
        if (invoiceTotalCol !== -1 && invoiceTotalCol !== costCol) {
          curInvoiceSum += toNumber(row[invoiceTotalCol]);
        }
      }
      if (curCount > 0) {
        blocks.push({
          name: '',
          resourceCount: curCount,
          realCost: curSum,
          invoiceTotal: curInvoiceSum
        });
      }
    }
  } catch (e) {
    console.error('[CostSheet] Block parse error:', e);
    blocks = [];
  }

  _costSheetBlocksCache.set(cacheKey, blocks);
  return blocks;
};

const findCostSheetProjectBlock = (blocks: CostSheetProjectBlock[], projectName: string): CostSheetProjectBlock | null => {
  const target = normalizeProjectName(projectName);
  if (!target || !blocks.length) return null;
  let match = blocks.find(b => normalizeProjectName(b.name) === target);
  if (!match) {
    match = blocks.find(b => {
      const n = normalizeProjectName(b.name);
      return n !== '' && (n.includes(target) || target.includes(n));
    });
  }
  return match || null;
};

/**
 * Per-project figures for the outsourcing card. Returns null when `projectName`
 * has no matching "اجمالى <project>" block in the sheet.
 */
export const extractCostSheetProjectMetrics = (
  base64Data: string,
  projectName: string,
): { resourceCount: number; realCost: number; invoiceTotal: number; projectName: string } | null => {
  if (!base64Data || !projectName || !projectName.trim()) return null;
  const match = findCostSheetProjectBlock(parseCostSheetProjectBlocks(base64Data), projectName);
  if (!match) return null;
  return {
    resourceCount: match.resourceCount,
    realCost: Math.round(match.realCost * 100) / 100,
    invoiceTotal: Math.round((match.invoiceTotal || 0) * 100) / 100,
    projectName: match.name.trim(),
  };
};

/**
 * Check whether an uploaded cost sheet contains a block for `projectName`.
 * `available` lists the named project blocks found in the sheet (for messaging).
 * `hasBlocks` is false for a sheet with no "اجمالى ..." rows at all (not a
 * recognisable per-project cost sheet).
 */
export const costSheetContainsProject = (
  base64Data: string,
  projectName: string,
): { matched: boolean; hasBlocks: boolean; available: string[] } => {
  const blocks = parseCostSheetProjectBlocks(base64Data);
  const named = blocks.filter(b => b.name.trim() !== '');
  return {
    matched: Boolean(findCostSheetProjectBlock(blocks, projectName)),
    hasBlocks: named.length > 0,
    available: named.map(b => b.name.trim()),
  };
};

/**
 * Binary PO-readiness gate (the "0/1" approach).
 * Returns true (1) if a component has reached or passed the Issue PO stage.
 * Returns false (0) for the only two "pre-PO" statuses.
 * This eliminates the need for ever-growing status whitelists — any new
 * status added to the lifecycle is automatically treated as "past PO".
 */
const hasReachedPoReadiness = (status: string | undefined): boolean => {
  if (!status) return false;
  // These statuses mean the component hasn't reached PO yet
  return !['PENDING_OFFER', 'RFP_SENT', 'RUNNING_OUTSOURCING_CONTRACT'].includes(status);
};

/**
 * Calculate contract end date based on start date and duration
 * Duration format: "12 Months" or "1 Years"
 */
const calculateContractEndDate = (startDate: string, duration: string): Date | null => {
  if (!startDate || !duration) return null;

  try {
    const start = new Date(startDate);
    if (isNaN(start.getTime())) return null;

    // Parse duration string (e.g., "12 Months" or "1 Years")
    const durationMatch = duration.match(/(\d+)\s*(Month|Year)s?/i);
    if (!durationMatch) return null;

    const amount = parseInt(durationMatch[1], 10);
    const unit = durationMatch[2].toLowerCase();

    const end = new Date(start);
    if (unit === 'month') {
      end.setMonth(end.getMonth() + amount);
    } else if (unit === 'year') {
      end.setFullYear(end.getFullYear() + amount);
    }

    return end;
  } catch {
    return null;
  }
};

const parseDurationMonths = (duration: string): number => {
  if (!duration) return 0;
  // search gap fix: a stored number is read as its text; this runs while the replacement dialog renders
  const normalized = plainText(duration).trim();
  const monthsMatch = normalized.match(/(\d+)\s*months?/i);
  if (monthsMatch) return parseInt(monthsMatch[1], 10);
  const yearsMatch = normalized.match(/(\d+)\s*years?/i);
  if (yearsMatch) return parseInt(yearsMatch[1], 10) * 12;
  const numeric = parseInt(normalized, 10);
  return isNaN(numeric) ? 0 : numeric;
};

const getCompTotalCost = (comp: ManufacturingComponent): number => {
  return (comp.quantity || 0) * (comp.unitCost || 0);
};

const getRemainingDaysInMonth = (dateString: string): number => {
  const date = dateString ? new Date(dateString) : new Date();
  if (isNaN(date.getTime())) return 1;
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  return Math.max(1, lastDay.getDate() - date.getDate() + 1);
};

type ReplacementRequestMode = 'REPLACE' | 'ADD_RESOURCE' | 'POSTPONE';

// The Procurement tabs, opened from the side bar (Procurement dropdown) since the top tab bar was removed.
export type ProcurementTab = 'purchases' | 'outsourcing' | 'history';
export const PROCUREMENT_TABS: ProcurementTab[] = ['purchases', 'outsourcing', 'history'];
// Translation key of each tab's label (the Trade/Manufacture tab is 'purchases' in code).
export const PROCUREMENT_TAB_LABEL_KEYS: Record<ProcurementTab, string> = { purchases: 'sourcing', outsourcing: 'outsourcing', history: 'history' };

interface ProcurementModuleProps {
  config: AppConfig;
  refreshKey?: number;
  currentUser: User;
  contracts?: any[] | null; // null = not loaded
  requestedTab?: { tab: ProcurementTab; n: number };
  onTabChange?: (tab: ProcurementTab) => void;
}

const getCompLimit = (status: CompStatus, settings: any) => {
  switch (status) {
    case 'PENDING_OFFER': return settings.pendingOfferLimitHrs;
    case 'RFP_SENT': return settings.rfpSentLimitHrs;
    case 'AWARDED': return settings.issuePoLimitHrs;
    case 'ORDERED': return settings.orderedLimitHrs;
    case 'WAITING_CONTRACT_START': return settings.orderedLimitHrs;
    case 'RUNNING_CONTRACT': return settings.orderedLimitHrs;
    default: return 0;
  }
};

const CompThreshold: React.FC<{ component: ManufacturingComponent, config: AppConfig }> = ({ component, config }) => {
  const [remaining, setRemaining] = useState<number>(0);

  useEffect(() => {
    const calc = () => {
      const limitHrs = getCompLimit(component.status, config.settings);
      if (limitHrs === 0) return;
      const startTime = new Date(component.statusUpdatedAt || component.procurementStartedAt || new Date().toISOString()).getTime();
      const elapsedMs = Date.now() - startTime;
      setRemaining((limitHrs * 3600000) - elapsedMs);
    };
    calc();
    const timer = setInterval(calc, 60000);
    return () => clearInterval(timer);
  }, [component.status, component.statusUpdatedAt, config.settings]);

  const limitHrs = getCompLimit(component.status, config.settings);
  if (limitHrs === 0) return null;

  const isOver = remaining < 0;
  const absRemaining = Math.abs(remaining);
  const hrs = Math.floor(absRemaining / 3600000);
  const mins = Math.floor((absRemaining % 3600000) / 60000);
  const timeStr = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;

  return (
    <div className={`text-[11px] font-semibold flex items-center gap-1.5 mt-2 ${isOver ? 'text-rose-500 animate-pulse' : 'text-slate-400'}`}>
      <i className={`fa-solid ${isOver ? 'fa-triangle-exclamation' : 'fa-clock'}`}></i>
      {isOver ? `Over Sourcing SLA by ${timeStr}` : `SLA: ${timeStr} left`}
    </div>
  );
};

export const formatSupplierName = (s?: Supplier): string => {
  if (!s) return '';
  const name = (s.name || '').trim();
  const contact = (s.contactName || '').trim();
  const phone = (s.contactPhone || s.phone || '').trim();

  let res = name;
  if (contact && contact.toLowerCase() !== name.toLowerCase()) {
    res = `${name} — ${contact}`;
  }
  if (phone) {
    res += ` (${phone})`;
  }
  return res || 'Unknown Supplier';
};

const ProcurementModuleInner: React.FC<ProcurementModuleProps> = ({ config, refreshKey, currentUser, contracts, requestedTab, onTabChange }) => {
  const { t, language } = useLanguage();
  const isAr = language === 'ar';
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [activeTab, setActiveTab] = useState<ProcurementTab>(requestedTab?.tab || 'purchases');
  useEffect(() => { if (requestedTab) setActiveTab(requestedTab.tab); }, [requestedTab?.tab, requestedTab?.n]);
  useEffect(() => { onTabChange?.(activeTab); }, [activeTab]);
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedOrderIds, setExpandedOrderIds] = useState<Set<string>>(new Set());
  // Trade/Manufacture and Outsourcing view switch: 1 compact row per order (the default, t272) -> 2 the full order card -> 3 the card with its components.
  // rowsLevelByTab applies to every order of that tab, also ones that load later; fullRowIds holds per-order exceptions keyed `${tab}:${group id}`
  // (true = full card opened from its compact row, false = folded back to the compact row).
  const [rowsLevelByTab, setRowsLevelByTab] = useState<Record<'purchases' | 'outsourcing', 1 | 2 | 3>>({ purchases: 1, outsourcing: 1 });
  const [fullRowIds, setFullRowIds] = useState<Record<string, boolean>>({});

  const toggleOrderExpand = (orderId: string) => {
    setExpandedOrderIds(prev => {
      const next = new Set(prev);
      if (next.has(orderId)) {
        next.delete(orderId);
      } else {
        next.add(orderId);
      }
      return next;
    });
  };
  const [isActionLoading, setIsActionLoading] = useState<string | null>(null);
  const poTemplateRef = useRef<HTMLDivElement>(null);
  const [poPrintData, setPoPrintData] = useState<{ order: CustomerOrder, items: { item: CustomerOrderItem, comp: ManufacturingComponent }[], supplier: Supplier, fileNameSuffix?: string } | null>(null);
  const [poPrintQueue, setPoPrintQueue] = useState<Array<{ order: CustomerOrder, items: { item: CustomerOrderItem, comp: ManufacturingComponent }[], supplier: Supplier, fileNameSuffix?: string }>>([]);
  const [poDownloadModal, setPoDownloadModal] = useState<{
    order: CustomerOrder;
    clickedComp?: ManufacturingComponent;
    entries: Array<{ item: CustomerOrderItem; comp: ManufacturingComponent; supplier: Supplier }>;
  } | null>(null);
  const [poDownloadMode, setPoDownloadMode] = useState<'SUPPLIER_GROUP' | 'PER_ITEM'>('SUPPLIER_GROUP');
  const [poDownloadSelectedIds, setPoDownloadSelectedIds] = useState<string[]>([]);
  const [isPoPdfGenerating, setIsPoPdfGenerating] = useState<boolean>(false);
  const [rasterizedLogo, setRasterizedLogo] = useState<string>('');

  // Pre-rasterize SVG logo to PNG for html2canvas compatibility
  useEffect(() => {
    if (config.settings.companyLogo) {
      rasterizeLogo(config.settings.companyLogo).then(setRasterizedLogo);
    }
  }, [config.settings.companyLogo]);

  // Modal States
  const [activeAction, setActiveAction] = useState<{
    type: 'RFP' | 'AWARD' | 'PO' | 'RESET' | 'ORDER_ROLLBACK' | 'CANCEL_PO_BATCH' | 'REVIVE_CONTRACT' | 'REVERT_PO' | 'REVERT_TO_PENDING';
    order: CustomerOrder;
    item?: CustomerOrderItem;
    comp?: ManufacturingComponent;
  } | null>(null);

  const [rfpSelection, setRfpSelection] = useState<string[]>([]);
  const [rfpCompSelection, setRfpCompSelection] = useState<string[]>([]); // For multi-component RFP PDF
  const [rfpSupplierSearch, setRfpSupplierSearch] = useState<string>('');
  const [awardSupplierSearch, setAwardSupplierSearch] = useState<string>('');
  const [rfpTemplateRef, rfpPrintData, setRfpPrintData] = [useRef<HTMLDivElement>(null), ...useState<{ order: CustomerOrder, comps: ManufacturingComponent[] } | null>(null)];
  const [isDownloadingRfp, setIsDownloadingRfp] = useState(false);
  const [costSheetModalOrder, setCostSheetModalOrder] = useState<CustomerOrder | null>(null);
  const [costSheetModalEntries, setCostSheetModalEntries] = useState<Array<{ itemId: string; orderNumber: string; description: string; costSheetText: string; costSheetFileName?: string }>>([]);
  const [costSheetModalSelectedItemId, setCostSheetModalSelectedItemId] = useState<string | null>(null);
  const [costSheetWorkbook, setCostSheetWorkbook] = useState<XLSX.WorkBook | null>(null);
  const [costSheetSheetName, setCostSheetSheetName] = useState<string>('');
  const [costSheetCells, setCostSheetCells] = useState<CostSheetCell[][]>([]);
  const [costSheetRowOffset, setCostSheetRowOffset] = useState<number>(0);
  const [costSheetColOffset, setCostSheetColOffset] = useState<number>(0);
  // Calculated cells re-evaluated live against the current editable values
  // (cascading through formula-of-formula), aligned to costSheetCells indices.
  const resolvedCostSheetValues = useMemo(
    () => computeResolvedCostSheetValues(costSheetCells, costSheetRowOffset, costSheetColOffset),
    [costSheetCells, costSheetRowOffset, costSheetColOffset],
  );
  const [costSheetFileChanged, setCostSheetFileChanged] = useState(false);
  const [costSheetParseError, setCostSheetParseError] = useState<string | null>(null);
  const [isCostSheetSaving, setIsCostSheetSaving] = useState(false);
  const [isCostSheetUploading, setIsCostSheetUploading] = useState(false);
  const costSheetFileInputRef = useRef<HTMLInputElement>(null);
  const [uploadTargetOrder, setUploadTargetOrder] = useState<{ order: CustomerOrder; itemId: string } | null>(null);
  const headerCostSheetInputRef = useRef<HTMLInputElement>(null);
  const [costSheetFullscreen, setCostSheetFullscreen] = useState<boolean>(false);
  // Frozen header measurement for the cost-sheet grid (rows 2-4 + column A stay fixed).
  const costSheetTheadRef = useRef<HTMLTableSectionElement>(null);
  const costSheetStubRef = useRef<HTMLTableCellElement>(null);
  const [costSheetFrozenTop, setCostSheetFrozenTop] = useState(0);
  const [costSheetFrozenLeft, setCostSheetFrozenLeft] = useState(0);
  // Frozen rows/cells are collapsed to a compact height so they only show their text.
  // Value is the full rendered row box (input + 2px top/bottom cell borders) so the
  // stacked sticky offsets for frozen rows 2-4 line up exactly.
  const COST_SHEET_FROZEN_ROW_HEIGHT = 34;
  const COST_SHEET_FROZEN_INPUT_HEIGHT = COST_SHEET_FROZEN_ROW_HEIGHT - 4;
  const [noRfpOverrides, setNoRfpOverrides] = useState<Record<string, boolean>>({});
  const [eraseWrongDataByOrder, setEraseWrongDataByOrder] = useState<Record<string, boolean>>({});
  const [expandedProjectHistoryIds, setExpandedProjectHistoryIds] = useState<Set<string>>(new Set());

  const toggleProjectHistory = (groupId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setExpandedProjectHistoryIds(prev => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  const hasCostSheetUploaded = (o: CustomerOrder, item?: CustomerOrderItem) => {
    if (item) return Boolean(item.costSheetFile || item.costSheetText);
    return (o.items || []).some(i => Boolean(i.costSheetFile || i.costSheetText));
  };

  const isOrderNoRfp = (o: CustomerOrder) => {
    if (noRfpOverrides[o.id] !== undefined) return noRfpOverrides[o.id];
    // If all procurement components have explicit noRfpNeeded === false, order is not No RFP
    const allProcComps = (o.items || []).flatMap(it => it.components || []).filter(c => c.source === 'PROCUREMENT');
    if (allProcComps.length > 0 && allProcComps.every(c => c.noRfpNeeded === false)) return false;
    // No RFP Needed is checked by default for outsourcing orders
    const isOutsourcing = activeTab === 'outsourcing' || (o.items || []).some(i => i.productionType === 'OUTSOURCING');
    if (isOutsourcing) return true;
    return hasCostSheetUploaded(o);
  };

  // The tick of the whole-order box. With no entry for the order, a procurement part stored as needing an RFP
  // unticks it. The header layout still follows isOrderNoRfp.
  const isOrderNoRfpBoxTicked = (o: CustomerOrder) => {
    // own keys only: an id such as 'toString' is not an entry
    const hasEntry = Object.prototype.hasOwnProperty.call(noRfpOverrides, o.id) && noRfpOverrides[o.id] !== undefined;
    const needsRfp = () => (o.items || []).some(it =>
      (it.components || []).some(c => c.source === 'PROCUREMENT' && c.noRfpNeeded === false));
    return !hasEntry && needsRfp() ? false : isOrderNoRfp(o);
  };

  const isCompNoRfp = (o: CustomerOrder, item: CustomerOrderItem, comp: ManufacturingComponent) => {
    const compKey = `${o.id}_${item.id}_${comp.id}`;
    if (noRfpOverrides[compKey] !== undefined) return noRfpOverrides[compKey];
    if (noRfpOverrides[o.id] !== undefined) return noRfpOverrides[o.id];
    if (comp.noRfpNeeded !== undefined) return comp.noRfpNeeded;
    if (item.noRfpNeeded !== undefined) return item.noRfpNeeded;
    // No RFP Needed is checked by default for outsourcing components
    if (activeTab === 'outsourcing' || item.productionType === 'OUTSOURCING' || comp.contractNumber) return true;
    return hasCostSheetUploaded(o, item);
  };

  // A refused save puts the box back and says why (utils/noRfpToggles.js).
  const { toggleRecord: handleToggleOrderNoRfp, toggleSingle: handleToggleCompNoRfp } = createNoRfpToggles({
    listParts: (orderId: string) => {
      const targetOrder = (orders || []).find(ord => ord.id === orderId);
      if (!targetOrder) return null;
      return (targetOrder.items || []).flatMap(it => (it.components || [])
        .filter(cp => cp.source === 'PROCUREMENT')
        .map(cp => ({ lineId: it.id, partId: cp.id! })));
    },
    savePart: async (orderId: string, itemId: string, compId: string, val: boolean) => {
      const targetOrder = (orders || []).find(ord => ord.id === orderId);
      const targetItem = targetOrder?.items.find(it => it.id === itemId);
      const targetComp = targetItem?.components?.find(cp => cp.id === compId);
      const newStatus = val 
        ? (['PENDING_OFFER', 'NEW', undefined].includes(targetComp?.status) ? 'RUNNING_OUTSOURCING_CONTRACT' : targetComp?.status)
        : (targetComp?.status === 'RUNNING_OUTSOURCING_CONTRACT' ? 'PENDING_OFFER' : targetComp?.status);
      await dataService.updateComponent(orderId, itemId, compId, {
        noRfpNeeded: val,
        status: newStatus
      });
    },
    setFlags: setNoRfpOverrides,
    refresh: () => fetchData(),
    showError: (err: any) => alert((language === 'ar' && err?.errorAr) || err?.message
      || (language === 'ar' ? 'تعذر حفظ اختيار "لا يلزم طلب عرض سعر"' : 'Failed to save the "No RFP Needed" choice'))
  });

  useEffect(() => {
    if (!costSheetWorkbook) return;
    requestAnimationFrame(() => {
      if (costSheetTheadRef.current) setCostSheetFrozenTop(costSheetTheadRef.current.offsetHeight);
      if (costSheetStubRef.current) setCostSheetFrozenLeft(costSheetStubRef.current.offsetWidth);
    });
  }, [costSheetWorkbook, costSheetSheetName]);

  const openCostSheetModal = async (order: CustomerOrder) => {
    let freshOrder = order;
    try {
      freshOrder = await dataService.getOrderById(order.id);
    } catch (err) {
      console.warn('Cost sheet modal: failed to refresh order data', err);
    }

    const candidateItems = (freshOrder.items || []).filter(item => item.costSheetFile || item.costSheetText || item.productionType === 'OUTSOURCING');
    const targetItems = candidateItems.length > 0 ? candidateItems : (freshOrder.items || []);
    const entries = targetItems.map(item => ({
      itemId: item.id,
      orderNumber: item.orderNumber,
      description: item.description,
      costSheetText: item.costSheetText || '',
      costSheetFileName: item.costSheetFileName
    }));

    setCostSheetModalOrder(freshOrder);
    setCostSheetModalEntries(entries);

    const firstItemWithFile = targetItems.find(item => item.costSheetFile);
    const defaultItem = firstItemWithFile || targetItems[0] || null;
    setCostSheetModalSelectedItemId(defaultItem?.id || null);

    if (defaultItem) {
      loadCostSheetItem(defaultItem);
    } else {
      setCostSheetWorkbook(null);
      setCostSheetSheetName('');
      setCostSheetCells([]);
      setCostSheetParseError(null);
      setCostSheetFileChanged(false);
    }
  };

  const loadCostSheetItem = async (item: CustomerOrderItem) => {
    setCostSheetModalSelectedItemId(item.id);
    if (!item.costSheetFile) {
      setCostSheetWorkbook(null);
      setCostSheetSheetName('');
      setCostSheetCells([]);
      setCostSheetRowOffset(0);
      setCostSheetColOffset(0);
      setCostSheetParseError(null);
      setCostSheetFileChanged(false);
      return;
    }

    try {
      let dataToParse = item.costSheetFile;
      if (dataToParse.startsWith('uploads/')) {
        const resp = await fetch(`/${dataToParse}`);
        if (!resp.ok) throw new Error("Could not load cost sheet file from server.");
        const blob = await resp.blob();
        const reader = new FileReader();
        dataToParse = await new Promise((res, rej) => {
          reader.onload = () => res(reader.result as string);
          reader.onerror = rej;
          reader.readAsDataURL(blob);
        });
      }
      const { workbook, sheetName, cells, rowOffset, colOffset } = parseCostSheetDataUrl(dataToParse, item.costSheetEditableCells, item.costSheetCellColors);
      setCostSheetWorkbook(workbook);
      setCostSheetSheetName(sheetName);
      setCostSheetCells(cells);
      setCostSheetRowOffset(rowOffset);
      setCostSheetColOffset(colOffset);
      setCostSheetParseError(null);
      setCostSheetFileChanged(false);
    } catch (err: any) {
      setCostSheetWorkbook(null);
      setCostSheetSheetName('');
      setCostSheetCells([]);
      setCostSheetParseError(err?.message || 'Unable to parse the attached Excel cost sheet.');
      setCostSheetFileChanged(false);
    }
  };

  const updateCostSheetCell = (rowIndex: number, colIndex: number, value: string) => {
    setCostSheetCells(prev => {
      const next = prev.map(r => r.map(c => ({ ...c })));
      if (next[rowIndex] && next[rowIndex][colIndex] && next[rowIndex][colIndex].isEditable && !next[rowIndex][colIndex].formula) {
        next[rowIndex][colIndex].value = value;
      }
      return next;
    });
    setCostSheetFileChanged(true);
  };

  const commitEditedCostSheet = async () => {
    if (!costSheetModalOrder || !costSheetModalSelectedItemId || !costSheetWorkbook || !costSheetSheetName) return;
    const item = costSheetModalOrder.items.find(i => i.id === costSheetModalSelectedItemId);
    if (!item) return;

    const updatedWorkbook = JSON.parse(JSON.stringify(costSheetWorkbook)) as XLSX.WorkBook;
    const worksheet = updatedWorkbook.Sheets[costSheetSheetName] as XLSX.WorkSheet;
    if (!worksheet) return;

    costSheetCells.forEach((row, rowIndex) => {
      row.forEach((cell, colIndex) => {
        if (!cell.isEditable || cell.formula) return;
        const address = XLSX.utils.encode_cell({ r: rowIndex + costSheetRowOffset, c: colIndex + costSheetColOffset });
        const worksheetCell = worksheet[address] || { t: 's', v: '' };
        worksheetCell.v = cell.value;
        worksheetCell.t = typeof cell.value === 'number' ? 'n' : 's';
        worksheet[address] = worksheetCell;
      });
    });

    // Bake the re-evaluated result of every calculated cell into its cached value
    // (keeping the formula, so Excel still recalculates on open). Downstream
    // readers use sheet_to_json, which returns the cached value — this is what
    // makes the edit flow through to the card's Working Resources / Real Cost.
    const resolved = computeResolvedCostSheetValues(costSheetCells, costSheetRowOffset, costSheetColOffset);
    costSheetCells.forEach((row, rowIndex) => {
      row.forEach((cell, colIndex) => {
        if (!cell.formula) return;
        const address = XLSX.utils.encode_cell({ r: rowIndex + costSheetRowOffset, c: colIndex + costSheetColOffset });
        const worksheetCell = worksheet[address];
        if (!worksheetCell) return;
        const val = resolved[rowIndex]?.[colIndex];
        if (typeof val === 'number' && !isNaN(val)) {
          worksheetCell.v = val;
          worksheetCell.t = 'n';
        } else if (val !== undefined && val !== '') {
          worksheetCell.v = val;
          worksheetCell.t = 's';
        }
        worksheet[address] = worksheetCell;
      });
    });

    // Collect the addresses of all editable cells so they can be persisted
    // separately. The xlsx community edition (0.18.5) cannot write cell styles,
    // so the green fill is lost on save — this metadata survives the round-trip.
    const editableCellAddresses: string[] = [];
    const cellColorsMap: Record<string, string> = {};
    costSheetCells.forEach((row, rowIndex) => {
      row.forEach((cell, colIndex) => {
        const address = XLSX.utils.encode_cell({ r: rowIndex + costSheetRowOffset, c: colIndex + costSheetColOffset });
        if (cell.isEditable && !cell.formula) {
          editableCellAddresses.push(address);
        }
        if (cell.bgColor) {
          cellColorsMap[address.toUpperCase()] = cell.bgColor;
        }
      });
    });

    const arrayBuffer = XLSX.write(updatedWorkbook, { bookType: 'xlsx', type: 'array', cellStyles: true });
    const blob = new Blob([arrayBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const file = new File([blob], item.costSheetFileName || 'cost-sheet.xlsx', { type: blob.type });
    await dataService.uploadCostSheet(costSheetModalOrder.id, item.id, file, file.name, editableCellAddresses, cellColorsMap);
    setCostSheetFileChanged(false);
  };

  // After a cost sheet is uploaded for an order that has a project name, warn if
  // that project has no matching "اجمالى <project>" block in the uploaded sheet.
  const warnIfProjectMissingFromCostSheet = (order: CustomerOrder | null | undefined, dataUrl: string) => {
    if (!order || !dataUrl) return;
    const projName = getOrderProjName(order);
    if (!projName) return;
    const res = costSheetContainsProject(dataUrl, projName);
    if (res.matched) return;
    const detail = res.available.length
      ? t('procurement.costSheet.projectsFoundList', { list: res.available.join('، ') })
      : t('procurement.costSheet.noProjectBlocks');
    alert([
      t('procurement.costSheet.projectNotFoundTitle', { project: projName }),
      detail,
      t('procurement.costSheet.pleaseUploadMatching'),
    ].join('\n\n'));
  };

  // The server refuses uploads on these records, and only after the file has been stored.
  const isUploadClosed = (record?: { status?: string } | null) =>
    record?.status === 'IN_HOLD' || record?.status === 'REJECTED';

  const handleCostSheetFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !costSheetModalOrder || !costSheetModalSelectedItemId) return;
    try {
      if (isUploadClosed(costSheetModalOrder)) return;
      setIsCostSheetUploading(true);
      const updated = await dataService.uploadCostSheet(costSheetModalOrder.id, costSheetModalSelectedItemId, file, file.name);
      setCostSheetModalOrder(updated);
      const updatedItem = updated.items.find(i => i.id === costSheetModalSelectedItemId);
      if (updatedItem) await loadCostSheetItem(updatedItem);
      await fetchData();
    } catch (err: any) {
      alert((isAr && err.errorAr) || err.message || 'Failed to upload cost sheet');
    } finally {
      setIsCostSheetUploading(false);
      if (costSheetFileInputRef.current) costSheetFileInputRef.current.value = '';
    }
  };

  const triggerHeaderCostSheetUpload = (order: CustomerOrder, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isUploadClosed(order)) return;
    const targetItem = order.items.find(i => i.costSheetFile) || order.items.find(i => i.productionType === 'OUTSOURCING') || order.items[0];
    if (!targetItem) {
      alert("No valid line item found to attach cost sheet.");
      return;
    }
    setUploadTargetOrder({ order, itemId: targetItem.id });
    if (headerCostSheetInputRef.current) {
      headerCostSheetInputRef.current.value = '';
      headerCostSheetInputRef.current.click();
    }
  };

  const handleHeaderCostSheetFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !uploadTargetOrder) return;
    const { order, itemId } = uploadTargetOrder;
    const replaceWrongData = Boolean(eraseWrongDataByOrder[order.id]);
    try {
      if (isUploadClosed(order)) return;
      await dataService.uploadCostSheet(order.id, itemId, file, file.name, undefined, undefined, replaceWrongData);
      await fetchData();
      alert(`Cost sheet '${file.name}' successfully uploaded for order ${order.internalOrderNumber || order.customerReferenceNumber}.`);
    } catch (err: any) {
      alert((isAr && err.errorAr) || err.message || 'Failed to upload cost sheet.');
    } finally {
      setUploadTargetOrder(null);
      if (headerCostSheetInputRef.current) headerCostSheetInputRef.current.value = '';
    }
  };

  const toggleCostSheetFullscreen = async () => {
    if (!document.fullscreenElement) {
      const modal = document.getElementById('cost-sheet-fullscreen-modal');
      if (modal) {
        try {
          await modal.requestFullscreen();
          setCostSheetFullscreen(true);
        } catch (err) {
          console.warn('Cost sheet fullscreen request failed', err);
          setCostSheetFullscreen(false);
        }
      }
    } else {
      try {
        await document.exitFullscreen();
      } catch (err) {
        console.warn('Exit fullscreen failed', err);
      }
      setCostSheetFullscreen(false);
    }
  };

  const companyName = config.settings.companyName || 'Nexus ERP';
  const companyNameHasArabic = /[\u0600-\u06FF]/.test(companyName);
  const [awardSupplierId, setAwardSupplierId] = useState<string>('');
  const [awardCosts, setAwardCosts] = useState<Record<string, string>>({});
  const [awardTaxPercent, setAwardTaxPercent] = useState<string>('14');
  const [poNumberInput, setPoNumberInput] = useState<string>('');
  const [contractNumber, setContractNumber] = useState<string>('');
  const [contractStartDate, setContractStartDate] = useState<string>('');
  const [allowPastContractStart, setAllowPastContractStart] = useState<boolean>(false);
  const [resetReason, setResetReason] = useState<string>('');

  // Replacement Request Modal States
  const [replacementModalInfo, setReplacementModalInfo] = useState<{ order: CustomerOrder, item: CustomerOrderItem, comp: ManufacturingComponent } | null>(null);
  const [replacementRequestMode, setReplacementRequestMode] = useState<ReplacementRequestMode>('REPLACE');
  const [replacementReason, setReplacementReason] = useState<string>('');
  const [replacementStartDate, setReplacementStartDate] = useState<string>('');
  const [replacementCommittedPayment, setReplacementCommittedPayment] = useState<string>('');
  const [replacementNewMonthlyRate, setReplacementNewMonthlyRate] = useState<string>('');
  const [replacementAddedResourceQty, setReplacementAddedResourceQty] = useState<string>('1');
  const [replacementAddResourcePayment, setReplacementAddResourcePayment] = useState<string>('');
  const [replacementPostponePayment, setReplacementPostponePayment] = useState<string>('');
  const [updateAllContractDates, setUpdateAllContractDates] = useState<boolean>(false);
  const [replacementDateError, setReplacementDateError] = useState<string>('');
  const [replacementOptionError, setReplacementOptionError] = useState<string>('');
  const replacementTemplateRef = useRef<HTMLDivElement>(null);
  const [isReplacementPdfGenerating, setIsReplacementPdfGenerating] = useState<boolean>(false);

  const replacementModalToday = new Date().toISOString().split('T')[0];
  const replacementStartDateValue = replacementStartDate || replacementModalToday;
  const replacementDurationMonths = replacementModalInfo ? parseDurationMonths(replacementModalInfo.comp.contractDuration || '') : 0;
  const replacementTotalCost = replacementModalInfo ? getCompTotalCost(replacementModalInfo.comp) : 0;
  const replacementDefaultMonthlyPayment = replacementDurationMonths > 0 ? replacementTotalCost / replacementDurationMonths : 0;
  const replacementRemainingDaysInMonth = getRemainingDaysInMonth(replacementStartDateValue);
  const replacementDefaultAddResourcePayment = replacementDurationMonths > 0
    ? ((parseInt(replacementAddedResourceQty || '0', 10) || 0) * (replacementModalInfo?.comp.unitCost || 0)) / (replacementDurationMonths * replacementRemainingDaysInMonth)
    : 0;

  // Revive Contract States
  const [reviveReason, setReviveReason] = useState<string>('');
  const [reviveDuration, setReviveDuration] = useState<string>('');
  const [reviveMode, setReviveMode] = useState<'EXTENSION' | 'END_DATE'>('EXTENSION');
  const [reviveEndDate, setReviveEndDate] = useState<string>('');

  const deriveOutsourcingContractInfo = (components: { item: CustomerOrderItem; comp: ManufacturingComponent }[]) => {
    const outsourcingComp = components.find(({ item, comp }) => item.productionType === 'OUTSOURCING' && (comp.contractNumber || comp.componentNumber || comp.contractStartDate));
    return {
      // search gap fix: a stored number or object is never put into the form state, whose text methods run while the dialog renders
      contractNumber: plainText(outsourcingComp?.comp.contractNumber) || plainText(outsourcingComp?.comp.componentNumber) || '',
      contractStartDate: plainText(outsourcingComp?.comp.contractStartDate)
    };
  };
  const [compHistory, setCompHistory] = useState<any[] | null>(null);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [selectedCompIds, setSelectedCompIds] = useState<string[]>([]);
  const [multiComps, setMultiComps] = useState<{ item: CustomerOrderItem, comp: ManufacturingComponent }[]>([]);

  // Computed values for contract date validation
  const today = new Date().toISOString().split('T')[0];
  const selectedOutsourced = multiComps.some(({ item: mi, comp: mc }) => selectedCompIds.includes(mc.id!) && mi.productionType === 'OUTSOURCING');
  const isContractStartDateInvalid = selectedOutsourced && contractStartDate.trim() && contractStartDate < today && !allowPastContractStart;
  const isCommitProcurementDisabled = isActionLoading != null || ((activeAction?.type === 'RESET' || activeAction?.type === 'ORDER_ROLLBACK' || activeAction?.type === 'CANCEL_PO_BATCH' || activeAction?.type === 'REVERT_PO') && !resetReason.trim()) || (activeAction?.type === 'REVIVE_CONTRACT' && (!reviveReason.trim() || (reviveMode === 'EXTENSION' ? !reviveDuration.trim() : !reviveEndDate.trim()))) || (activeAction?.type === 'PO' && (!poNumberInput.trim() || selectedCompIds.length === 0 || (selectedOutsourced && !contractStartDate.trim()) || isContractStartDateInvalid));

  // Procurement resolution state (for in-transit components during rollback)
  type CompResolution = 'CANCEL_PO' | 'RECEIVE_TO_STOCK';
  interface InTransitCompRecord {
    itemId: string;
    itemDesc: string;
    compId: string;
    compDesc: string;
    componentNumber?: string;
    supplierName?: string;
    quantity: number;
    status: string;
    poNumber?: string;
    canStock: boolean;
  }
  const [pendingResolutions, setPendingResolutions] = useState<InTransitCompRecord[] | null>(null);
  const [resolutionChoices, setResolutionChoices] = useState<Record<string, CompResolution>>({});
  const [pendingRollbackOrder, setPendingRollbackOrder] = useState<CustomerOrder | null>(null);
  const [rollbackIsBlanket, setRollbackIsBlanket] = useState<boolean>(false);
  const [allOrders, setAllOrders] = useState<CustomerOrder[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<any[]>([]);
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' }>({ key: 'orderDate', direction: 'asc' });

  const isOrderBlanketType = (order: CustomerOrder): boolean => {
    return Boolean(
      order.blanketOrder ||
      order.contractId ||
      order.blanketContractId ||
      (order.items && order.items.some(i => i.productionType === 'OUTSOURCING'))
    );
  };

  // t193: a margin block stops the purchase unless the order is a blanket or names a stored contract (or has an Outsourcing line, as before)
  const poBlockedByMargin = (order: CustomerOrder): boolean => order.status === OrderStatus.NEGATIVE_MARGIN
    && !(marginBlanket(order, { contracts, orders: allOrders }) || (order.items && order.items.some(i => i.productionType === 'OUTSOURCING')));

  // v1.0001229: the 'Rollback Order' dialog starts on the order's real classification, the rule the server applies when the request names none
  // (rollback-to-logged, v1.0001228): the blanket flag the order carries; without a flag only a blanket contract link (contractId). A call-off
  // (blanketContractId, no flag) stays a call-off; an Outsourcing line or the Outsourcing tab never pre-selects 'Blanket Order'. The user's
  // explicit choice in the dialog is still sent as isBlanket and stays authoritative.
  const rollbackDefaultIsBlanket = (order: CustomerOrder): boolean => {
    if (order.blanketOrder !== undefined && order.blanketOrder !== null) return Boolean(order.blanketOrder);
    return reopenIsBlanket(order, { contracts, orders: allOrders });
  };


  useEffect(() => { fetchData(); }, [refreshKey]);

  const fetchData = async () => {
    const [o, s, p] = await Promise.all([
      dataService.getOrders(),
      dataService.getSuppliers(),
      dataService.getSupplierPayments()
    ]);
    setAllOrders(o);
    setSupplierPayments(p || []);
    const eligibleOrders = o.filter(order =>
      order.status !== OrderStatus.REJECTED &&
      order.status !== OrderStatus.FULFILLED &&
      order.status !== OrderStatus.LOGGED &&
      order.status !== OrderStatus.TECHNICAL_REVIEW
    );
    setOrders(eligibleOrders);
    setSuppliers(s.filter(supp => !supp.isDeletedSupplier && supp.name.trim().toLowerCase() !== 'deleted suppliers' && supp.name.trim().toLowerCase() !== 'deleted suppleirs'));
  };

  const poExtensionData = useMemo(() => {
    if (activeAction?.type !== 'CANCEL_PO_BATCH') return null;
    const compsList = multiComps && multiComps.length > 0 ? multiComps : (activeAction.comp ? [{ item: activeAction.item, comp: activeAction.comp, order: activeAction.order }] : []);
    if (compsList.length === 0) return null;

    let totalOrderedQty = 0;
    let totalReceivedQty = 0;
    let totalPaid = 0;
    let totalGrossValue = 0;
    let totalReceivedGross = 0;

    const compIds = new Set(compsList.map(m => m.comp.id));
    const compPaidMap: Record<string, number> = {};

    (supplierPayments || []).forEach((sp: any) => {
      (sp.allocations || []).forEach((alloc: any) => {
        if (compIds.has(alloc.componentId)) {
          totalPaid += (alloc.amount || 0);
          compPaidMap[alloc.componentId] = (compPaidMap[alloc.componentId] || 0) + (alloc.amount || 0);
        }
      });
      if ((!sp.allocations || sp.allocations.length === 0) && activeAction.order?.id && sp.orderId === activeAction.order.id && activeAction.comp?.poNumber && sp.poNumber === activeAction.comp.poNumber) {
        totalPaid += (sp.amount || 0);
      }
    });

    const itemsBreakdown = compsList.map(({ item, comp }) => {
      const ordQty = comp.quantity || 0;
      const recQty = comp.receivedQty || 0;
      const taxRate = comp.taxPercent !== undefined ? comp.taxPercent : 14;
      const unitCost = comp.unitCost || 0;
      const grossUnit = unitCost * (1 + (taxRate / 100));
      const compPaid = compPaidMap[comp.id!] || 0;
      const paidUnits = grossUnit > 0 ? (compPaid / grossUnit) : 0;

      // Rule: newPoQty = Math.max(recQty, paidUnits)
      const calculatedNewPoQty = Math.max(recQty, Math.round(paidUnits * 1000) / 1000);
      const newPoQty = Math.min(ordQty, calculatedNewPoQty);
      const leftoverQty = Math.max(0, ordQty - newPoQty);
      const awaitingReceipt = Math.max(0, newPoQty - recQty);

      totalOrderedQty += ordQty;
      totalReceivedQty += recQty;
      totalGrossValue += ordQty * grossUnit;
      totalReceivedGross += recQty * grossUnit;

      return {
        comp,
        item,
        ordQty,
        recQty,
        unitCost,
        grossUnit,
        compPaid,
        paidUnits: Math.round(paidUnits * 1000) / 1000,
        newPoQty,
        leftoverQty,
        awaitingReceipt
      };
    });

    const hasReceivedOrPaid = totalReceivedQty > 0 || totalPaid > 0.01;
    const totalNewPoQty = itemsBreakdown.reduce((s, x) => s + x.newPoQty, 0);
    const totalLeftoverQty = itemsBreakdown.reduce((s, x) => s + x.leftoverQty, 0);
    const totalAwaitingReceipt = itemsBreakdown.reduce((s, x) => s + x.awaitingReceipt, 0);

    let subcase: 'CASE_1' | 'SUBCASE_2_1' | 'SUBCASE_2_2' | 'SUBCASE_UNDERPAID' = 'CASE_1';
    if (hasReceivedOrPaid) {
      if (Math.abs(totalPaid - totalReceivedGross) < 1 || Math.abs(totalNewPoQty - totalReceivedQty) < 0.001) {
        subcase = 'SUBCASE_2_1';
      } else if (totalPaid > totalReceivedGross + 1) {
        subcase = 'SUBCASE_2_2';
      } else {
        subcase = 'SUBCASE_UNDERPAID';
      }
    }

    return {
      hasReceivedOrPaid,
      subcase,
      totalOrderedQty,
      totalReceivedQty,
      totalPaid,
      totalGrossValue,
      totalReceivedGross,
      totalNewPoQty,
      totalLeftoverQty,
      totalAwaitingReceipt,
      itemsBreakdown
    };
  }, [activeAction, multiComps, supplierPayments]);

  const getOrderProjName = useCallback((ord: CustomerOrder): string => {
    if (ord.projectName && ord.projectName.trim() !== '') return ord.projectName.trim();
    if (ord.blanketContractId) {
      const parent = allOrders.find(p => (p.id === ord.blanketContractId || p.internalOrderNumber === ord.blanketContractId || p.customerReferenceNumber === ord.blanketContractId) && p.status !== OrderStatus.REJECTED);
      if (parent && parent.projectName && parent.projectName.trim() !== '') return parent.projectName.trim();
    }
    const legacy = (ord as any).project || (ord as any).project_name || (ord as any).projectName || '';
    return typeof legacy === 'string' ? legacy.trim() : '';
  }, [allOrders]);

  type ProcurementOrderGroup = {
    id: string;
    order: CustomerOrder;
    latestOrder: CustomerOrder;
    orders: CustomerOrder[];
    isProjectConsolidated?: boolean;
    projectName?: string;
    comps: { item: CustomerOrderItem; comp: ManufacturingComponent; order: CustomerOrder }[];
  };

  // Group procurement components by order, split by productionType
  const purchaseGroups: ProcurementOrderGroup[] = useMemo(() => {
    const map = new Map<string, ProcurementOrderGroup>();
    orders.forEach(o => {
      if (o.status === OrderStatus.LOGGED || o.status === OrderStatus.TECHNICAL_REVIEW || o.status === OrderStatus.REJECTED || (o.status as string) === 'REJECTED') return;
      o.items.forEach((i, idx) => {
        if (i.productionType === 'OUTSOURCING') return; // Skip in this tab
        const itemComps = (i.components && i.components.length > 0)
          ? i.components
          : [{
              id: `c_${o.id}_${i.id}`,
              description: i.description,
              quantity: getItemEffectiveQty(i),
              unit: i.unit || 'pcs',
              unitCost: 0,
              taxPercent: taxPctOrDefault(i.taxPercent), // ERP-PODOC-VAT0: a stored 0 stays 0
              source: 'PROCUREMENT',
              status: 'PENDING_OFFER',
              componentNumber: i.supplierPartNumber || `CMP-${o.internalOrderNumber || 'ORD'}-${idx + 1}-1`
            } as ManufacturingComponent];

        itemComps.forEach(c => {
          if (c.source === 'PROCUREMENT' && ['PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'ORDERED', 'RECEIVED', 'STOCKED', 'RESERVED'].includes(c.status || '')) {
            if (!map.has(o.id)) {
              map.set(o.id, {
                id: o.id,
                order: o,
                latestOrder: o,
                orders: [o],
                comps: []
              });
            }
            map.get(o.id)!.comps.push({ item: i, comp: c, order: o });
          }
        });
      });
    });

    return Array.from(map.values()).sort((a, b) => {
      let aVal: any = '';
      let bVal: any = '';
      switch (sortConfig.key) {
        case 'internalOrderNumber': aVal = a.order.internalOrderNumber || ''; bVal = b.order.internalOrderNumber || ''; break;
        case 'orderDate': aVal = a.order.orderDate || a.order.dataEntryTimestamp || ''; bVal = b.order.orderDate || b.order.dataEntryTimestamp || ''; break;
        case 'customer': aVal = a.order.customerName || ''; bVal = b.order.customerName || ''; break;
        case 'customerReferenceNumber': aVal = a.order.customerReferenceNumber || ''; bVal = b.order.customerReferenceNumber || ''; break;
        default: aVal = a.order.orderDate || a.order.dataEntryTimestamp || ''; bVal = b.order.orderDate || b.order.dataEntryTimestamp || '';
      }
      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  }, [orders, sortConfig]);

  const outsourcingGroups: ProcurementOrderGroup[] = useMemo(() => {
    const map = new Map<string, ProcurementOrderGroup>();
    orders.forEach(o => {
      if (o.status === OrderStatus.LOGGED || o.status === OrderStatus.TECHNICAL_REVIEW || o.status === OrderStatus.REJECTED || (o.status as string) === 'REJECTED') return;
      const isBlanket = isOrderBlanketType(o);
      const projName = getOrderProjName(o);
      const isConsolidated = isBlanket && Boolean(projName);
      const groupKey = isConsolidated ? `proj_blanket_${projName.toLowerCase().replace(/\s+/g, '_')}` : o.id;

      o.items.forEach((i, idx) => {
        if (i.productionType !== 'OUTSOURCING') return; // Skip in this tab
        const itemComps = (i.components && i.components.length > 0)
          ? i.components
          : [{
              id: `c_${o.id}_${i.id}`,
              description: i.description,
              quantity: getItemEffectiveQty(i),
              unit: i.unit || 'pcs',
              unitCost: 0,
              taxPercent: taxPctOrDefault(i.taxPercent), // ERP-PODOC-VAT0: a stored 0 stays 0
              source: 'PROCUREMENT',
              status: 'PENDING_OFFER',
              componentNumber: i.supplierPartNumber || `CMP-${o.internalOrderNumber || 'ORD'}-${idx + 1}-1`,
              contractNumber: o.contractId || (o.blanketContractId ? `CON-${o.blanketContractId}` : undefined),
              contractStartDate: o.orderDate || undefined
            } as ManufacturingComponent];

        itemComps.forEach(c => {
          if (c.source === 'PROCUREMENT' && ['PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'ORDERED', 'WAITING_CONTRACT_START', 'RUNNING_CONTRACT', 'RECEIVED', 'RESERVED', 'IN_MANUFACTURING', 'MANUFACTURED', 'RUNNING_OUTSOURCING_CONTRACT'].includes(c.status || '')) {
            // Auto-cleanup: If contract end date passed more than 1 month ago, treat as finished and remove from active list
            if (c.contractStartDate && c.contractDuration) {
              const endDate = calculateContractEndDate(c.contractStartDate, c.contractDuration);
              if (endDate) {
                const oneMonthLater = new Date(endDate);
                oneMonthLater.setMonth(oneMonthLater.getMonth() + 1);
                if (new Date() > oneMonthLater) return; // Skip old items
              }
            }
            if (!map.has(groupKey)) {
              map.set(groupKey, {
                id: groupKey,
                order: o,
                latestOrder: o,
                orders: [o],
                isProjectConsolidated: isConsolidated,
                projectName: projName || '',
                comps: []
              });
            } else {
              const existing = map.get(groupKey)!;
              if (!existing.orders.some(ord => ord.id === o.id)) {
                existing.orders.push(o);
                existing.orders.sort((a, b) => {
                  const tA = new Date(a.orderDate || a.dataEntryTimestamp || 0).getTime();
                  const tB = new Date(b.orderDate || b.dataEntryTimestamp || 0).getTime();
                  return tB - tA;
                });
                existing.latestOrder = existing.orders[0];
                existing.order = existing.orders[0];
              }
            }
            map.get(groupKey)!.comps.push({ item: i, comp: c, order: o });
          }
        });
      });
    });

    return Array.from(map.values()).sort((a, b) => {
      let aVal: any = '';
      let bVal: any = '';
      switch (sortConfig.key) {
        case 'internalOrderNumber': aVal = a.order.internalOrderNumber || ''; bVal = b.order.internalOrderNumber || ''; break;
        case 'orderDate': aVal = a.order.orderDate || a.order.dataEntryTimestamp || ''; bVal = b.order.orderDate || b.order.dataEntryTimestamp || ''; break;
        case 'customer': aVal = a.order.customerName || ''; bVal = b.order.customerName || ''; break;
        case 'customerReferenceNumber': aVal = a.order.customerReferenceNumber || ''; bVal = b.order.customerReferenceNumber || ''; break;
        default: aVal = a.order.orderDate || a.order.dataEntryTimestamp || ''; bVal = b.order.orderDate || b.order.dataEntryTimestamp || '';
      }
      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  }, [orders, sortConfig, allOrders]);

  const matchesSearch = (group: ProcurementOrderGroup, term: string): boolean => {
    if (!term) return true;
    const q = term.trim().toLowerCase();
    if (!q) return true;
    // second gap fix (sweep): stored fields are searched through lowerText (text as before; a number, object or list no longer throws
    // "toLowerCase is not a function" while typing; q is never empty here, so a missing field still never matches)

    const ordersToCheck = group.orders && group.orders.length > 0 ? group.orders : [group.order];
    for (const o of ordersToCheck) {
      if (lowerText(o.internalOrderNumber).includes(q)) return true;
      if (lowerText(o.customerReferenceNumber).includes(q)) return true;
      if (lowerText(o.customerName).includes(q)) return true;

      const proj = getOrderProjName(o).toLowerCase();
      const hasProject = Boolean(proj);
      if (hasProject) {
        if (proj.includes(q)) return true;
        if (`project: ${proj}`.includes(q)) return true;
        if (`project ${proj}`.includes(q)) return true;
        if (q === 'project' || q === 'projects' || (q.length >= 3 && 'project'.includes(q))) return true;
        const tokens = q.split(/\s+/).filter(Boolean);
        if (tokens.length > 1 && tokens.every(tok => proj.includes(tok))) return true;
      } else {
        if ('non-project non project nonproject non_project'.includes(q) || q === 'non' || q === 'non-project' || q === 'non project') return true;
      }

      if (lowerText(o.orderDate).includes(q)) return true;
      if (lowerText(o.dataEntryTimestamp).includes(q)) return true;
      if (lowerText(o.contractId).includes(q)) return true;
      if (lowerText(o.blanketContractId).includes(q)) return true;

      // Order type / PO classification search keywords
      const oPoType = isOrderBlanketType(o) ? 'Blanket' : getOrderPoType(o);
      const oPoCfg = getPoTypeConfig(oPoType);
      if (`${oPoCfg.searchKeywords} normal standard non-blanket non blanket`.includes(q)) {
        return true;
      }

      // Line Item level fields
      for (const it of o.items || []) {
        if (lowerText(it.description).includes(q)) return true;
        if (lowerText(it.orderNumber).includes(q)) return true;
        if (lowerText(it.supplierPartNumber).includes(q)) return true;
        if (lowerText(it.unit).includes(q)) return true;
        if (String(it.quantity).includes(q)) return true;
        if (String(it.pricePerUnit).includes(q)) return true;
      }
    }

    // Component level fields
    for (const { item: it, comp: c } of group.comps) {
      if (lowerText(c.partNumber).includes(q)) return true;
      if (lowerText(c.description).includes(q)) return true;
      if (lowerText(c.supplierName).includes(q)) return true;
      if (lowerText(c.supplierPartNumber).includes(q)) return true;
      if (lowerText(c.poNumber).includes(q)) return true;
      if (lowerText(c.rfpId).includes(q)) return true;
      if (lowerText(c.status).includes(q)) return true;
      if (lowerText(c.source).includes(q)) return true;
      if (lowerText(c.rawMaterialName).includes(q)) return true;
      if (lowerText(c.manufacturingStep).includes(q)) return true;
    }

    return false;
  };

  const filteredPurchaseGroups = useMemo(() => {
    return purchaseGroups.filter(g => matchesSearch(g, searchTerm));
  }, [purchaseGroups, searchTerm]);

  const filteredOutsourcingGroups = useMemo(() => {
    return outsourcingGroups.filter(g => matchesSearch(g, searchTerm));
  }, [outsourcingGroups, searchTerm]);

  const requestSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const SortIcon = ({ column }: { column: string }) => {
    if (sortConfig.key !== column) return <i className="fa-solid fa-sort ml-2 opacity-20"></i>;
    return <i className={`fa-solid fa-sort-${sortConfig.direction === 'asc' ? 'up' : 'down'} ml-2 text-blue-600`}></i>;
  };


  const totalComponents = purchaseGroups.reduce((sum, g) => sum + g.comps.length, 0) + outsourcingGroups.reduce((sum, g) => sum + g.comps.length, 0);

  const isFilteredByRfp = useMemo(() => {
    if (activeAction?.type === 'AWARD') {
      const rfpIds = new Set<string>();
      asList<string>(activeAction.comp?.rfpSupplierIds).forEach(id => rfpIds.add(id));
      if (multiComps?.length) {
        multiComps.forEach(m => {
          asList<string>(m.comp?.rfpSupplierIds).forEach(id => rfpIds.add(id));
        });
      }
      return rfpIds.size > 0 && suppliers.some(s => s.id && rfpIds.has(s.id));
    }
    return false;
  }, [activeAction, multiComps, suppliers]);

  const awardSuppliersList = useMemo(() => {
    if (activeAction?.type === 'AWARD') {
      const rfpIds = new Set<string>();
      asList<string>(activeAction.comp?.rfpSupplierIds).forEach(id => rfpIds.add(id));
      if (multiComps?.length) {
        multiComps.forEach(m => {
          asList<string>(m.comp?.rfpSupplierIds).forEach(id => rfpIds.add(id));
        });
      }
      if (rfpIds.size > 0) {
        const matched = suppliers.filter(s => s.id && rfpIds.has(s.id));
        if (matched.length > 0) return matched;
      }
    }
    return suppliers;
  }, [activeAction, suppliers, multiComps]);

  const handleDownloadPO = async (order: CustomerOrder, comp: ManufacturingComponent) => {
    if (isPoPdfGenerating) return;

    try {
      // Fetch fresh data to ensure contractStartDate and other fields are up-to-date
      const freshOrders = await dataService.getOrders();
      const freshOrder = freshOrders.find(o => o.id === order.id);

      if (!freshOrder) {
        alert("Order not found. Please refresh and try again.");
        return;
      }

      // t157: an issued outsourcing contract has no supplier; whom it was issued to stands in fields of its own
      const doc = poDocumentOf(freshOrder, comp, suppliers);
      if (doc.refusal || !doc.entries) {
        alert(doc.refusal === 'NO_SUPPLIER' ? "Supplier data missing. Cannot generate PO." : "No components found for this PO number.");
        return;
      }

      setPoDownloadModal({
        order: freshOrder,
        clickedComp: comp,
        entries: doc.entries.map(({ line, part, supplier }) => ({ item: line as CustomerOrderItem, comp: part as ManufacturingComponent, supplier: supplier as Supplier }))
      });
      setPoDownloadSelectedIds(doc.ids || []);
      setPoDownloadMode('SUPPLIER_GROUP');
    } catch (e: any) {
      alert("Failed to fetch order data: " + (e.message || "Unknown error"));
    }
  };

  useEffect(() => {
    if (!poPrintData) return;

    let cancelled = false;

    const generatePdf = async () => {
      setIsPoPdfGenerating(true);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      await new Promise(resolve => setTimeout(resolve, 600));
      await (document.fonts?.ready || Promise.resolve());

      if (cancelled || !poTemplateRef.current) {
        if (!cancelled) alert("Failed to render PO preview. Please try again.");
        setPoPrintData(null);
        setIsPoPdfGenerating(false);
        return;
      }

      try {
        const printTarget = poTemplateRef.current;
        if (!printTarget) {
          throw new Error('PO template element not found');
        }

        // Clone and convert all styles to inline to avoid stylesheet parsing (oklch issue)
        const clonedElement = printTarget.cloneNode(true) as HTMLElement;
        clonedElement.style.position = 'fixed';
        clonedElement.style.left = '-10000px';
        clonedElement.style.top = '-10000px';
        clonedElement.style.width = '800px';
        document.body.appendChild(clonedElement);

        // Recursively convert all computed styles to inline styles and remove classes
        const convertToInlineStyles = (element: HTMLElement) => {
          if (element.nodeType !== 1) return; // Skip non-element nodes

          const computedStyles = window.getComputedStyle(element);

          // List of CSS properties to copy (camelCase for bracket-notation access)
          const stylesToCopy = [
            'display', 'position', 'width', 'height', 'minWidth', 'minHeight',
            'maxWidth', 'maxHeight', 'margin', 'padding',
            'backgroundColor', 'color', 'fontSize', 'fontWeight', 'fontFamily',
            'fontStyle', 'textAlign', 'textTransform', 'textDecoration',
            'lineHeight', 'letterSpacing', 'wordSpacing',
            'border', 'borderTop', 'borderBottom', 'borderLeft', 'borderRight',
            'borderColor', 'borderWidth', 'borderStyle', 'borderRadius',
            'gridTemplateColumns', 'gridColumn', 'gridRow', 'gap',
            'flexDirection', 'justifyContent', 'alignItems', 'flex', 'flexWrap',
            'cursor', 'opacity', 'zIndex', 'boxSizing', 'verticalAlign',
            'whiteSpace', 'wordWrap', 'overflow', 'overflowWrap',
            'direction', 'unicodeBidi', 'objectFit'
          ];

          for (const prop of stylesToCopy) {
            try {
              // Use bracket notation — works with camelCase property names
              let value = (computedStyles as any)[prop];
              if (value && typeof value === 'string' && value.trim()) {
                // Replace oklch colors with safe fallbacks
                if (value.includes('oklch')) {
                  if (prop.includes('background') || prop === 'backgroundColor') {
                    value = '#ffffff';
                  } else if (prop.includes('border') || prop.includes('Color')) {
                    value = '#e2e8f0';
                  } else if (prop === 'color') {
                    value = '#0f172a';
                  }
                }
                (element.style as any)[prop] = value;
              }
            } catch (e) {
              // Silently skip invalid assignments
            }
          }

          // Remove classes to prevent stylesheet lookups
          element.removeAttribute('class');

          // Process children
          for (let i = 0; i < element.children.length; i++) {
            convertToInlineStyles(element.children[i] as HTMLElement);
          }
        };

        convertToInlineStyles(clonedElement);

        // Explicitly set background for the document
        clonedElement.style.backgroundColor = '#ffffff';
        clonedElement.style.color = '#0f172a';

        const canvas = await safeHtml2Canvas(clonedElement, {
          scale: 2,
          useCORS: true,
          logging: false,
          backgroundColor: '#ffffff'
        });

        document.body.removeChild(clonedElement);

        const imgData = canvas.toDataURL('image/png');
        const { jsPDF } = await import('jspdf');
        const pdf = new jsPDF('p', 'mm', 'a4');
        const pageWidth = pdf.internal.pageSize.getWidth();
        const imgWidth = pageWidth;
        const imgHeight = (canvas.height * imgWidth) / canvas.width;

        pdf.addImage(imgData, 'PNG', 0, 0, imgWidth, imgHeight);
        const poNumber = plainText(poPrintData.items[0]?.comp.poNumber) || 'UNKNOWN';
        const safeOrderNumber = sanitizeFileName(poPrintData.order.internalOrderNumber || 'ORDER');
        const suffix = poPrintData.fileNameSuffix ? `-${sanitizeFileName(poPrintData.fileNameSuffix)}` : '';
        pdf.save(`PO-${sanitizeFileName(poNumber)}-${safeOrderNumber}${suffix}.pdf`);
      } catch (err: any) {
        console.error("PDF generation failed:", err, err?.stack, {
          poPrintDataExists: !!poPrintData,
          templatePresent: !!poTemplateRef.current,
          itemsLength: poPrintData?.items.length,
          poNumber: poPrintData?.items[0]?.comp.poNumber,
          internalOrderNumber: poPrintData?.order.internalOrderNumber
        });
        alert("Failed to generate PDF. Check console for details.");
      } finally {
        if (!cancelled) {
          setPoPrintData(null);
          setIsPoPdfGenerating(false);
          setPoPrintQueue(prev => {
            if (prev.length > 0) {
              const [nextJob, ...rest] = prev;
              setTimeout(() => setPoPrintData(nextJob), 250);
              return rest;
            }
            return prev;
          });
        }
      }
    };

    generatePdf();

    return () => {
      cancelled = true;
    };
  }, [poPrintData]);

  const handleDownloadRfp = async () => {
    // This handles download from the Send RFP wizard
    if (!activeAction?.order || rfpCompSelection.length === 0 || !rfpTemplateRef.current) return;
    setIsDownloadingRfp(true);
    try {
      const canvas = await safeHtml2Canvas(rfpTemplateRef.current, { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false });
      const imgData = canvas.toDataURL('image/png');
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF('p', 'mm', 'a4');

      const imgProps = pdf.getImageProperties(imgData);
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;

      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(`RFP-${activeAction.order.internalOrderNumber}-${new Date().toISOString().split('T')[0]}.pdf`);
    } catch (e) {
      console.error("RFP PDF Generation Failed", e);
      alert("Failed to generate RFP Request Document.");
    } finally {
      setIsDownloadingRfp(false);
    }
  };

  const handleDownloadExistingRfp = async (order: CustomerOrder, comp: ManufacturingComponent, compsInOrder: { item: CustomerOrderItem, comp: ManufacturingComponent }[]) => {
    // find all components in this order sharing the same rfpId
    const sameRfpGroup = compsInOrder.filter(x => x.comp.rfpId && x.comp.rfpId === comp.rfpId).map(x => x.comp);
    if (sameRfpGroup.length === 0) {
      // Fallback to just this component if no rfpId (though unlikely for RFP_SENT)
      sameRfpGroup.push(comp);
    }

    setRfpPrintData({ order, comps: sameRfpGroup });

    setTimeout(async () => {
      if (!rfpTemplateRef.current) return;
      setIsDownloadingRfp(true);
      try {
        const canvas = await safeHtml2Canvas(rfpTemplateRef.current, { scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false });
        const imgData = canvas.toDataURL('image/png');
        const { jsPDF } = await import('jspdf');
        const pdf = new jsPDF('p', 'mm', 'a4');

        const imgProps = pdf.getImageProperties(imgData);
        const pdfWidth = pdf.internal.pageSize.getWidth();
        const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;

        pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
        pdf.save(`RFP-${order.internalOrderNumber}-${new Date().toISOString().split('T')[0]}.pdf`);
      } catch (e) {
        console.error("RFP PDF Generation Failed", e);
        alert("Failed to generate RFP Request Document.");
      } finally {
        setIsDownloadingRfp(false);
        setRfpPrintData(null);
      }
    }, 500);
  };

  const handleExecuteAction = async () => {
    if (!activeAction) return;
    const { order, item, comp, type } = activeAction;

    if (type === 'ORDER_ROLLBACK') {
      setIsActionLoading(order.id);
      try {
        if (!resetReason.trim()) throw new Error("Rollback reason is mandatory");

        // Apply any pending resolutions before rolling back
        if (pendingRollbackOrder && pendingResolutions && pendingResolutions.length > 0) {
          const toStock = (rec: InTransitCompRecord) => resolutionChoices[rec.compId] === 'RECEIVE_TO_STOCK';
          // Stock requests can be refused, so they all go before any cancellation.
          for (const rec of [...pendingResolutions.filter(toStock), ...pendingResolutions.filter(r => !toStock(r))]) {
            if (toStock(rec)) {
              await dataService.dispatchAction(order.id, 'convert-to-stock-order', { itemId: rec.itemId, compId: rec.compId });
            } else {
              await dataService.cancelComponentPo(order.id, rec.itemId, rec.compId);
            }
          }
          setPendingResolutions(null);
          setResolutionChoices({});
          setPendingRollbackOrder(null);
        }

        await dataService.rollbackOrderToLogged(order.id, resetReason, rollbackIsBlanket);
        setNoRfpOverrides(prev => {
          const next = { ...prev };
          delete next[order.id];
          Object.keys(next).forEach(k => {
            if (k.startsWith(`${order.id}_`)) delete next[k];
          });
          return next;
        });
        await fetchData();
        closeModal();
      } catch (e: any) { alert(e.message); }
      finally { setIsActionLoading(null); }
      return;
    }

    if (!comp || !item) return;
    setIsActionLoading(comp.id);

    try {
      if (type === 'PO') {
        if (!poNumberInput.trim()) throw new Error("PO Number is required");
        if (selectedCompIds.length === 0) throw new Error("At least one component must be selected");

        // Check if any selected components are from outsourced items
        const anyOutsourced = multiComps.some(({ item: mi, comp: mc }) =>
          selectedCompIds.includes(mc.id!) && mi.productionType === 'OUTSOURCING'
        );

        if (anyOutsourced && !contractStartDate.trim()) {
          throw new Error("Contract Start Date is required for outsourcing items");
        }

        if (anyOutsourced && contractStartDate.trim() && !allowPastContractStart) {
          const today = new Date().toISOString().split('T')[0];
          if (contractStartDate < today) {
            throw new Error("Contract Start Date cannot be in the past unless explicitly allowed.");
          }
        }

        setIsActionLoading('bulk-po');
        const componentsToDispatch = selectedCompIds;

        const payload: any = {
          components: componentsToDispatch,
          poNumber: poNumberInput
        };

        if (contractStartDate && contractStartDate.trim()) {
          payload.contractStartDate = contractStartDate.trim();
        }

        if (contractNumber && contractNumber.trim()) {
          payload.contractNumber = contractNumber.trim();
        }

        await dataService.dispatchAction(order.id, 'issue-po-batch', payload);
      } else if (type === 'CANCEL_PO_BATCH') {
        if (!resetReason.trim()) throw new Error(t('procurement.cancelPO.reasonForCancellation') || "Cancellation reason is required");

        setIsActionLoading('bulk-cancel');
        const isExt = Boolean(poExtensionData?.hasReceivedOrPaid);
        if (isExt) {
          await dataService.amendPoExtension(order.id, {
            sendPoId: comp?.sendPoId,
            selectedCompIds: selectedCompIds.length > 0 ? selectedCompIds : undefined,
            itemId: item?.id,
            compId: comp?.id,
            reason: resetReason.trim()
          });
        } else if (comp?.sendPoId) {
          await dataService.dispatchAction(order.id, 'cancel-po-batch', {
            sendPoId: comp.sendPoId,
            reason: resetReason.trim(),
            isExtension: false
          });
        } else {
          // Fallback if sendPoId is absent: cancel components via cancel-component-po
          const targets = multiComps && multiComps.length > 0 ? multiComps : [{ item, comp }];
          for (const m of targets) {
            await dataService.cancelComponentPo(order.id, m.item.id, m.comp.id!, resetReason.trim(), false);
          }
        }
      } else if (type === 'REVERT_PO') {
        if (!resetReason.trim()) throw new Error("Revert reason is required");

        setIsActionLoading('revert-po');
        await dataService.dispatchAction(order.id, 'revert-po', {
          itemId: item.id,
          componentId: comp.id,
          poNumber: comp.poNumber ?? '', // t210 g1: two parts of one line can carry the same id
          reason: resetReason.trim()
        });
      } else if (type === 'REVERT_TO_PENDING') {
        setIsActionLoading('revert-to-pending');
        // Reset component back to PENDING_OFFER
        const updates: Partial<ManufacturingComponent> = {
          status: 'PENDING_OFFER',
          supplierId: undefined,
          supplierName: undefined,
          awardId: undefined,
          unitCost: 0,
          statusUpdatedAt: new Date().toISOString()
        };
        await dataService.updateComponent(order.id, item.id, comp.id!, updates);
      } else if (type === 'REVIVE_CONTRACT') {
        if (!reviveReason.trim()) throw new Error("Reason is mandatory");

        let finalDuration = '';
        const originalDurationNum = parseInt(comp.contractDuration || '0') || 0;

        if (reviveMode === 'EXTENSION') {
          const extensionNum = parseInt(reviveDuration) || 0;
          if (extensionNum <= 0) throw new Error("Extension months must be greater than zero");
          finalDuration = (originalDurationNum + extensionNum) + " Months";
        } else {
          if (!reviveEndDate) throw new Error("Please select a new end date");
          const start = new Date(comp.contractStartDate || '');
          const end = new Date(reviveEndDate);
          if (end <= start) throw new Error("New end date must be after original start date");

          const diffMonths = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
          if (diffMonths <= originalDurationNum) throw new Error("New end date must result in a longer duration than the original");
          finalDuration = diffMonths + " Months";
        }

        setIsActionLoading('revive-contract');
        await dataService.reviveContract(order.id, item.id, comp.id!, finalDuration, reviveReason.trim());
      } else {
        let updates: Partial<ManufacturingComponent> = { statusUpdatedAt: new Date().toISOString() };

        if (type === 'RFP') {
          setIsActionLoading('bulk-rfp');
          const compsToProcess = rfpCompSelection.length > 0 ? rfpCompSelection : [comp.id!];
          const componentsToDispatch = compsToProcess.map(compId => compId);

          await dataService.dispatchAction(order.id, 'send-rfp-batch', {
            components: componentsToDispatch,
            rfpSupplierIds: rfpSelection,
          });
        } else if (type === 'AWARD') {
          if (!awardSupplierId) throw new Error("Select vendor");

          setIsActionLoading('bulk-award');
          const targetIds = selectedCompIds.length > 0 ? selectedCompIds : [comp.id!];
          const componentsToDispatch = targetIds.map(compId => {
            const unitCost = parseFloat(awardCosts[compId] || '0') || 0;
            return {
              id: compId,
              unitCost
            };
          });

          const supplier = suppliers.find(s => s.id === awardSupplierId);
          if (!supplier) throw new Error("Selected supplier not found.");

          await dataService.dispatchAction(order.id, 'award-tender-batch', {
            components: componentsToDispatch,
            supplierId: awardSupplierId,
            supplierName: supplier.name,
            taxPercent: parseFloat(awardTaxPercent) || 0,
          });
        } else if (type === 'RESET') {
          updates.status = 'PENDING_OFFER';
          updates.supplierId = undefined;
          updates.rfpSupplierIds = [];
          await dataService.updateComponent(order.id, item.id, comp.id!, updates);
        }
      }

      await fetchData();
      closeModal();
    } catch (e: any) {
      alert(e.message || "Operation failed.");
    } finally {
      setIsActionLoading(null);
    }
  };

  const closeModal = () => {
    setActiveAction(null);
    setRfpSelection([]);
    setAwardSupplierId('');
    setAwardCosts({});
    setAwardTaxPercent('14');
    setPoNumberInput('');
    setContractNumber('');
    setContractStartDate('');
    setAllowPastContractStart(false);
    setResetReason('');
    setPendingResolutions(null);
    setResolutionChoices({});
    setPendingRollbackOrder(null);
    setReplacementModalInfo(null);
    setReplacementReason('');
    setReplacementStartDate('');
    setReviveReason('');
    setReviveDuration('');
    setReviveEndDate('');
    setReviveMode('EXTENSION');
    setRollbackIsBlanket(false);
    setRfpSupplierSearch('');
    setAwardSupplierSearch('');
  };

  const handleReplacementSubmit = async () => {
    if (!replacementModalInfo) return;
    if (!replacementReason.trim()) {
      setReplacementOptionError('Please provide a detailed reason for this request.');
      return;
    }
    if (!replacementStartDate.trim()) {
      setReplacementOptionError('Please select a valid date for this request.');
      return;
    }
    if (replacementRequestMode === 'ADD_RESOURCE' && (parseInt(replacementAddedResourceQty || '0', 10) <= 0)) {
      setReplacementOptionError('Please enter a quantity of added resources greater than zero.');
      return;
    }

    const currentContractStart = new Date(replacementModalInfo.comp.contractStartDate || new Date());
    const newResourceStart = new Date(replacementStartDate);
    const now = new Date();

    // Check if current contract start date is in the past
    if (currentContractStart < now && newResourceStart < currentContractStart) {
      setReplacementDateError('Resource start date cannot be earlier than the contract start date that already began.');
      return;
    }

    const durationMonths = parseDurationMonths(replacementModalInfo.comp.contractDuration || '');
    const committedPaymentValue = replacementRequestMode === 'REPLACE'
      ? parseFloat(replacementCommittedPayment || replacementDefaultMonthlyPayment.toFixed(2))
      : undefined;
    const newMonthlyRateValue = replacementRequestMode === 'REPLACE'
      ? parseFloat(replacementNewMonthlyRate || replacementDefaultMonthlyPayment.toFixed(2))
      : undefined;
    const addedResourceQtyValue = replacementRequestMode === 'ADD_RESOURCE'
      ? parseInt(replacementAddedResourceQty || '0', 10)
      : undefined;
    const addResourcePaymentValue = replacementRequestMode === 'ADD_RESOURCE'
      ? parseFloat(replacementAddResourcePayment || replacementDefaultAddResourcePayment.toFixed(2))
      : undefined;
    const postponePaymentValue = replacementRequestMode === 'POSTPONE'
      ? parseFloat(replacementPostponePayment || replacementDefaultMonthlyPayment.toFixed(2))
      : undefined;

    if (replacementRequestMode === 'REPLACE' && (isNaN(committedPaymentValue!) || isNaN(newMonthlyRateValue!))) {
      setReplacementOptionError('Please enter valid numeric values for committed payment and monthly rate.');
      return;
    }
    if (replacementRequestMode === 'ADD_RESOURCE' && (isNaN(addResourcePaymentValue!) || addedResourceQtyValue! <= 0)) {
      setReplacementOptionError('Please enter a valid quantity and payment amount for the added resource.');
      return;
    }
    if (replacementRequestMode === 'POSTPONE' && isNaN(postponePaymentValue!)) {
      setReplacementOptionError('Please enter a valid payment amount for the postpone request.');
      return;
    }

    setReplacementOptionError('');
    setIsReplacementPdfGenerating(true);
    try {
      const { order, item, comp } = replacementModalInfo;

      // Step 1: Generate PDF snapshot using the safe clone & scrub technique
      console.log('Step 1: Generating PDF...');
      const h2c = (await import('html2canvas')).default;
      if (!replacementTemplateRef.current) throw new Error("Template not ready");

      const printTarget = replacementTemplateRef.current;
      const clonedElement = printTarget.cloneNode(true) as HTMLElement;
      clonedElement.style.position = 'fixed';
      clonedElement.style.left = '-10000px';
      clonedElement.style.top = '-10000px';
      clonedElement.style.display = 'block';
      document.body.appendChild(clonedElement);

      // Recursively convert all computed styles to inline styles and remove classes
      const convertToInlineStyles = (element: HTMLElement, originalElement: HTMLElement) => {
        if (element.nodeType !== 1 || originalElement.nodeType !== 1) return;

        const computedStyles = window.getComputedStyle(originalElement);
        const stylesToCopy = [
          'display', 'position', 'width', 'height', 'minWidth', 'minHeight',
          'maxWidth', 'maxHeight', 'margin', 'padding',
          'backgroundColor', 'color', 'fontSize', 'fontWeight', 'fontFamily',
          'fontStyle', 'textAlign', 'textTransform', 'textDecoration',
          'lineHeight', 'letterSpacing', 'wordSpacing',
          'border', 'borderTop', 'borderBottom', 'borderLeft', 'borderRight',
          'borderColor', 'borderWidth', 'borderStyle', 'borderRadius',
          'gridTemplateColumns', 'gridColumn', 'gridRow', 'gap',
          'flexDirection', 'justifyContent', 'alignItems', 'flex', 'flexWrap',
          'cursor', 'opacity', 'zIndex', 'boxSizing', 'verticalAlign',
          'whiteSpace', 'wordWrap', 'overflow', 'overflowWrap',
          'direction', 'unicodeBidi', 'objectFit'
        ];

        for (const prop of stylesToCopy) {
          try {
            let value = (computedStyles as any)[prop];
            if (value && typeof value === 'string' && value.trim()) {
              if (value.includes('oklch')) {
                if (prop.includes('background') || prop === 'backgroundColor') value = '#ffffff';
                else if (prop.includes('border') || prop.includes('Color')) value = '#e2e8f0';
                else if (prop === 'color') value = '#0f172a';
              }
              (element.style as any)[prop] = value;
            }
          } catch (e) { /* skip */ }
        }
        element.removeAttribute('class');

        for (let i = 0; i < element.children.length; i++) {
          if (originalElement.children[i]) {
            convertToInlineStyles(element.children[i] as HTMLElement, originalElement.children[i] as HTMLElement);
          }
        }
      };

      // We read styles from the original hidden element but apply to the clone
      convertToInlineStyles(clonedElement, printTarget);
      clonedElement.style.backgroundColor = '#ffffff';
      clonedElement.style.color = '#0f172a';

      const canvas = await h2c(clonedElement, {
        scale: 2,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff',
        allowTaint: true
      });

      document.body.removeChild(clonedElement);

      const imgData = canvas.toDataURL('image/png');
      const { jsPDF } = await import('jspdf');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const imgProps = pdf.getImageProperties(imgData);
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (imgProps.height * pdfWidth) / imgProps.width;
      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(`ReplacementRequest-${comp.contractNumber || comp.componentNumber}-${new Date().toISOString().split('T')[0]}.pdf`);
      console.log('PDF generated successfully');

      // Step 2: Prepare replacement history
      console.log('Step 2: Preparing replacement history...');
      const d1 = new Date(comp.contractStartDate || comp.originalStartDate || new Date());
      const d2 = new Date(replacementStartDate);
      let diffMonths = (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth());
      let durationStr = comp.contractDuration || "0";
      let parsedDur = parseFloat(durationStr);
      let remainingDurationStr = durationStr;
      if (!isNaN(parsedDur)) {
        remainingDurationStr = `${Math.max(0, parsedDur - diffMonths)} months remaining`;
      } else {
        remainingDurationStr = `Elapsed approx ${Math.max(0, diffMonths)} months`;
      }

      const newHistory = [...(comp.replacementHistory || [])];
      newHistory.push({
        id: Math.random().toString(36).substring(2, 9),
        requestDate: new Date().toISOString(),
        requestType: replacementRequestMode,
        reason: replacementReason,
        originalStartDate: comp.originalStartDate || comp.contractStartDate || '',
        newStartDate: replacementStartDate,
        remainingDuration: remainingDurationStr,
        committedPayment: replacementRequestMode === 'REPLACE' ? committedPaymentValue : undefined,
        newMonthlyRate: replacementRequestMode === 'REPLACE' ? newMonthlyRateValue : undefined,
        addedResources: replacementRequestMode === 'ADD_RESOURCE' ? addedResourceQtyValue : undefined,
        paymentAmount: replacementRequestMode === 'ADD_RESOURCE'
          ? addResourcePaymentValue
          : replacementRequestMode === 'POSTPONE'
            ? postponePaymentValue
            : undefined
      });

      // Update contract start dates if user chose to move all dates
      let updatedItems = [...order.items];
      if (updateAllContractDates && currentContractStart > now) {
        // Update all components' contract start dates in this order
        updatedItems = updatedItems.map(itm => ({
          ...itm,
          components: (itm.components || []).map(c => ({
            ...c,
            contractStartDate: replacementStartDate
          }))
        }));
      }

      // Step 3: Update component with replacement history
      console.log('Step 3: Updating component with order:', order.id, 'item:', item.id, 'comp:', comp.id);

      let finalContractStartDate = comp.contractStartDate || '';
      if (updateAllContractDates && currentContractStart > now) {
        finalContractStartDate = replacementStartDate;
      }

      console.log('Update payload:', { originalStartDate: comp.originalStartDate || comp.contractStartDate || '', contractStartDate: finalContractStartDate, replacementHistory: newHistory });

      await dataService.updateComponent(order.id, item.id, comp.id!, {
        originalStartDate: comp.originalStartDate || comp.contractStartDate || '',
        contractStartDate: finalContractStartDate,
        replacementHistory: newHistory
      });
      console.log('Component updated successfully');

      // If we need to update other components' contract start dates
      if (updateAllContractDates && currentContractStart > now) {
        console.log('Step 4: Updating all other components contract dates...');
        for (const itm of updatedItems) {
          if (itm.id !== item.id) {
            for (const c of (itm.components || [])) {
              if (c.id && c.contractStartDate !== replacementStartDate) {
                await dataService.updateComponent(order.id, itm.id, c.id, {
                  contractStartDate: replacementStartDate
                }).catch(() => { });
              }
            }
          }
        }
      }

      setReplacementModalInfo(null);
      setReplacementReason('');
      setReplacementStartDate('');
      setReplacementCommittedPayment('');
      setReplacementNewMonthlyRate('');
      setReplacementAddedResourceQty('1');
      setReplacementAddResourcePayment('');
      setReplacementPostponePayment('');
      setUpdateAllContractDates(false);
      setReplacementDateError('');
      setReplacementOptionError('');
      console.log('Step 5: Fetching updated data...');
      await fetchData();
      console.log('Resource replacement request submitted successfully!');
    } catch (e) {
      console.error('Resource replacement error:', e);
      const errorMsg = (e as any)?.response?.data?.message || (e as any)?.message || 'Unknown error occurred';
      alert(`Failed to submit resource replacement request: ${errorMsg}`);
    } finally {
      setIsReplacementPdfGenerating(false);
    }
  };

  const getContractStartStatus = () => {
    if (!replacementModalInfo) return { isInPast: false, daysUntilStart: 0 };
    const contractStart = new Date(replacementModalInfo.comp.contractStartDate || new Date());
    const now = new Date();
    const isInPast = contractStart < now;
    const daysUntilStart = Math.ceil((contractStart.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
    return { isInPast, daysUntilStart };
  };

  // Check for in-transit components before initiating a rollback
  const handleInitiateRollback = (order: CustomerOrder) => {
    // v1.0001227: only the roles that may cancel the order may roll it back to Logged (the server refuses the others too).
    if (!canRollbackToLogged(currentUser?.roles)) { alert('Refused: ' + ROLLBACK_TO_LOGGED_DENIED + '.'); return; }
    // v1.0001233: state guard (already LOGGED, FULFILLED, closed blanket contract or its call-off): the server refuses the same way.
    { const stRef = rollbackToLoggedStateRefusal(order, allOrders); if (stRef) { alert(stRef); return; } }
    const IN_TRANSIT_STATUSES = ['ORDERED', 'AWARDED', 'RECEIVED', 'STOCKED', 'RESERVED'];
    const found: InTransitCompRecord[] = [];
    partsToSettle(order, allOrders, IN_TRANSIT_STATUSES).forEach(({ item, part: comp }) => {
      const supplier = suppliers.find(s => s.id === comp.supplierId);
      found.push({
        itemId: item.id,
        itemDesc: item.description,
        compId: comp.id!,
        compDesc: comp.description,
        componentNumber: comp.componentNumber,
        supplierName: supplier?.name || t('procurement.component.unknown'),
        quantity: comp.quantity,
        status: comp.status || '',
        poNumber: comp.poNumber,
        canStock: canOfferStock(comp, order, allOrders)
      });
    });

    if (found.length > 0) {
      // Show resolution dialog first
      const defaults: Record<string, CompResolution> = {};
      found.forEach(c => { defaults[c.compId] = 'CANCEL_PO'; });
      setPendingResolutions(found);
      setResolutionChoices(defaults);
      setPendingRollbackOrder(order);
    } else {
      // No in-transit components, go straight to rollback reason
      setRollbackIsBlanket(rollbackDefaultIsBlanket(order));
      setActiveAction({ type: 'ORDER_ROLLBACK', order });
    }
  };

  // After user confirms resolutions
  const handleConfirmResolutions = () => {
    if (!pendingRollbackOrder) return;
    // Move to the rollback reason dialog with order context
    setRollbackIsBlanket(rollbackDefaultIsBlanket(pendingRollbackOrder));
    setActiveAction({ type: 'ORDER_ROLLBACK', order: pendingRollbackOrder });
  };

  const openHistory = async (comp: ManufacturingComponent) => {
    setIsHistoryLoading(true);
    try {
      const history = await dataService.getComponentHistory(comp.description, comp.componentNumber);
      setCompHistory(history);
    } catch (e) {
      alert("Failed to load history.");
    } finally {
      setIsHistoryLoading(false);
    }
  };

  const awardCalculations = useMemo(() => {
    let totalExclTax = 0;

    // Sum the individual costs (Quantity * UnitCost) for all selected components
    const selectedComps = multiComps.filter(m => selectedCompIds.includes(m.comp.id!));
    if (selectedComps.length > 0) {
      selectedComps.forEach(m => {
        const qty = m.comp.quantity || 0;
        const unitCost = parseFloat(awardCosts[m.comp.id!] || '0');
        totalExclTax += (qty * unitCost);
      });
    } else if (activeAction?.comp) {
      const qty = activeAction.comp.quantity || 0;
      const unitCost = parseFloat(awardCosts[activeAction.comp.id!] || '0');
      totalExclTax += (qty * unitCost);
    }

    const taxRate = parseFloat(awardTaxPercent) || 0;
    const taxAmount = totalExclTax * (taxRate / 100);
    return {
      totalExclTax,
      taxAmount,
      totalInclTax: totalExclTax + taxAmount
    };
  }, [multiComps, selectedCompIds, activeAction, awardCosts, awardTaxPercent]);



  return (
    // ERP-T70-S10: the screen reads right-to-left in Arabic (as Inventory & Hub does); English stays left-to-right
    <div className="space-y-6" dir={isAr ? 'rtl' : 'ltr'}>
      {/* Language switch. The Trade/Manufacture / Outsourcing / History tabs now open from the side bar (Procurement dropdown). */}
      <div className="flex items-center gap-3">
        <LanguageToggle />
      </div>

      {activeTab === 'history' ? (
        <PartHistory orders={allOrders.filter(o => o.status !== OrderStatus.REJECTED)} suppliers={suppliers} />
      ) : (
        <>
          {/* Hidden PDF Templates */}
          <div style={{ position: 'absolute', top: '-9999px', left: '-9999px' }}>
            {/* RFP PDF Template */}
            {(rfpPrintData || (activeAction?.type === 'RFP' && activeAction.order && rfpCompSelection.length > 0)) && (
              <div ref={rfpTemplateRef} className="p-12" style={{ width: '800px', minHeight: '1100px', fontVariantLigatures: 'normal', direction: 'ltr', backgroundColor: '#ffffff', color: '#0f172a', fontFamily: '"Noto Sans Arabic", "Noto Naskh Arabic", Inter, "Segoe UI", Tahoma, Arial, sans-serif' }}>
                {/* Determine if this is an outsourcing RFP */}
                {(() => {
                  const compsToRender = rfpPrintData ? rfpPrintData.comps : activeAction!.order.items.flatMap(ci => (ci.components || [])).filter(comp => rfpCompSelection.includes(comp.id || ''));
                  const relatedItems = rfpPrintData
                    ? rfpPrintData.comps.map(c => activeAction?.order.items.find(i => i.components?.some(comp => comp.id === c.id)) || null).filter(Boolean) as CustomerOrderItem[]
                    : activeAction!.order.items.filter(i => i.components?.some(c => rfpCompSelection.includes(c.id || '')));
                  const isOutsourcing = relatedItems.some(item => item?.productionType === 'OUTSOURCING');

                  return (
                    <>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '48px' }}>
                        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                          {rasterizedLogo && (
                            <div style={{ height: '70px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <img src={rasterizedLogo} alt="Company Logo" style={{ maxHeight: '100%', maxWidth: '220px', objectFit: 'contain' }} />
                            </div>
                          )}
                          <div lang="ar" style={{ direction: 'rtl', textAlign: 'center', unicodeBidi: 'isolate', fontFamily: '"Noto Sans Arabic", "Noto Naskh Arabic", "Segoe UI", Tahoma, Arial, sans-serif' }}>
                            <div style={{ fontSize: '18px', fontWeight: 900, color: '#1e3a8a', fontFamily: '"Noto Sans Arabic", "Noto Naskh Arabic", "Segoe UI", Tahoma, Arial, sans-serif', textTransform: /[\u0600-\u06FF]/.test(config.settings.companyName || '') ? 'none' : 'uppercase' }}>{config.settings.companyName || 'Nexus ERP'}</div>
                            <div style={{ fontSize: '12px', fontWeight: 700, color: '#64748b', whiteSpace: 'pre-line', lineHeight: '1.6', fontFamily: '"Noto Sans Arabic", "Noto Naskh Arabic", "Segoe UI", Tahoma, Arial, sans-serif' }}>
                              {config.settings.companyAddress || 'Headquarters'}
                            </div>
                          </div>
                        </div>
                        <div className="text-right flex flex-col items-end gap-1">
                          <div className="text-4xl font-black uppercase tracking-tighter mb-2" style={{ color: '#0f172a' }}>Request For {isOutsourcing ? 'Services' : 'Proposal'}</div>
                          <div className="flex items-center gap-3">
                            <div className="text-[10px] font-black uppercase tracking-widest" style={{ color: '#94a3b8' }}>Date</div>
                            <div className="font-mono text-sm font-black">{new Date().toLocaleDateString()}</div>
                          </div>
                          <div className="flex items-center gap-3">
                            <div className="text-[10px] font-black uppercase tracking-widest" style={{ color: '#94a3b8' }}>{t("common.search") || "Ref"}</div>
                            <div className="font-mono text-sm font-black" style={{ color: '#1d4ed8' }}>RFQ-{rfpPrintData ? rfpPrintData.order.internalOrderNumber : activeAction!.order.internalOrderNumber}</div>
                          </div>
                        </div>
                      </div>

                      <div className="p-6 rounded-2xl border-2 mb-10 text-sm font-bold leading-relaxed" style={{ backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#334155' }}>
                        {isOutsourcing
                          ? <p>{t("procurement.rfp.pleaseProvideServiceOffer") || "Please provide your best commercial offer and estimated timeline for the services listed below."} Ensure your quotation clearly states service rates, duration, and total amounts, excluding taxes. If applicable, please attach service scope documentation or qualifications.</p>
                          : <p>{t("procurement.rfp.pleaseProvideOffer") || "Please provide your best commercial offer and lead time for the components listed below."} Ensure your quotation clearly states unit prices and total amounts, excluding taxes. If applicable, please attach technical data sheets or compliance certificates.</p>
                        }
                      </div>

                      {/* OUTSOURCING TEMPLATE */}
                      {isOutsourcing && (
                        <div className="border-2 mb-8 flex flex-col" style={{ borderColor: '#0f172a' }}>
                          <div className="grid gap-0 border-b-2 text-[11px] font-black uppercase text-center" style={{ borderColor: '#0f172a', backgroundColor: '#f8fafc', display: 'grid', gridTemplateColumns: '0.8fr 3.5fr 1.2fr 1.2fr 1.2fr' }}>
                            <div style={{ padding: '12px 8px', borderRight: '2px solid #0f172a' }}>#</div>
                            <div style={{ padding: '12px 8px', borderRight: '2px solid #0f172a', textAlign: 'left' }}>Service / Description</div>
                            <div style={{ padding: '12px 8px', borderRight: '2px solid #0f172a' }}>{t("procurement.rfp.contractId") || "Contract ID"}</div>
                            <div style={{ padding: '12px 8px', borderRight: '2px solid #0f172a' }}>{t("procurement.rfp.duration") || "Duration"}</div>
                            <div style={{ padding: '12px 8px' }}>Qty</div>
                          </div>

                          {rfpPrintData ? (
                            rfpPrintData.comps.map((comp, idx) => (
                              <div key={comp.id} style={{ display: 'grid', gridTemplateColumns: '0.8fr 3.5fr 1.2fr 1.2fr 1.2fr', gap: 0, borderBottom: '#e2e8f0 1px solid', textAlign: 'center', fontSize: '13px' }}>
                                <div style={{ padding: '12px 8px', borderRight: '1px solid #0f172a', fontFamily: 'monospace', fontWeight: 600, color: '#94a3b8' }}>{idx + 1}</div>
                                <div style={{ padding: '12px 8px', borderRight: '1px solid #0f172a', textAlign: 'left' }}>
                                  <div style={{ fontWeight: 900, fontSize: '12px', marginBottom: '4px' }}>{plainText(comp.description)}</div>
                                  <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>{plainText(comp.scopeOfWork)}</div>
                                </div>
                                <div style={{ padding: '12px 8px', borderRight: '1px solid #0f172a', fontFamily: 'monospace', fontWeight: 900, color: '#1e40af', fontSize: '12px' }}>{plainText(comp.contractNumber) || 'TBD'}</div>
                                <div style={{ padding: '12px 8px', borderRight: '1px solid #0f172a', fontWeight: 700, color: '#7c3aed' }}>{plainText(comp.contractDuration) || '-'}</div>
                                <div style={{ padding: '12px 8px', fontWeight: 900 }}>{plainText(comp.quantity)} {plainText(comp.unit)}</div>
                              </div>
                            ))
                          ) : (
                            activeAction!.order.items.flatMap(ci => (ci.components || []))
                              .filter(comp => rfpCompSelection.includes(comp.id || ''))
                              .map((comp, idx) => (
                                <div key={comp.id} style={{ display: 'grid', gridTemplateColumns: '0.8fr 3.5fr 1.2fr 1.2fr 1.2fr', gap: 0, borderBottom: '#e2e8f0 1px solid', textAlign: 'center', fontSize: '13px' }}>
                                  <div style={{ padding: '12px 8px', borderRight: '1px solid #0f172a', fontFamily: 'monospace', fontWeight: 600, color: '#94a3b8' }}>{idx + 1}</div>
                                  <div style={{ padding: '12px 8px', borderRight: '1px solid #0f172a', textAlign: 'left' }}>
                                    <div style={{ fontWeight: 900, fontSize: '12px', marginBottom: '4px' }}>{plainText(comp.description)}</div>
                                    <div style={{ fontSize: '11px', fontWeight: 600, color: '#64748b' }}>{plainText(comp.scopeOfWork)}</div>
                                  </div>
                                  <div style={{ padding: '12px 8px', borderRight: '1px solid #0f172a', fontFamily: 'monospace', fontWeight: 900, color: '#1e40af', fontSize: '12px' }}>{plainText(comp.contractNumber) || 'TBD'}</div>
                                  <div style={{ padding: '12px 8px', borderRight: '1px solid #0f172a', fontWeight: 700, color: '#7c3aed' }}>{plainText(comp.contractDuration) || '-'}</div>
                                  <div style={{ padding: '12px 8px', fontWeight: 900 }}>{plainText(comp.quantity)} {plainText(comp.unit)}</div>
                                </div>
                              ))
                          )}
                        </div>
                      )}

                      {/* TRADING & MANUFACTURING TEMPLATE */}
                      {!isOutsourcing && (
                        <div className="border-2 mb-8 flex flex-col" style={{ borderColor: '#0f172a' }}>
                          <div className="grid grid-cols-12 border-b-2 text-[11px] font-black uppercase text-center" style={{ borderColor: '#0f172a', backgroundColor: '#f8fafc' }}>
                            <div className="col-span-1 p-3 border-r-2" style={{ borderColor: '#0f172a' }}>#</div>
                            <div className="col-span-6 p-3 border-r-2 text-left" style={{ borderColor: '#0f172a' }}>Component / Description</div>
                            <div className="col-span-3 p-3 border-r-2" style={{ borderColor: '#0f172a' }}>{t("procurement.rfp.supplierMfrPart") || "Supplier/Mfr Part #"}</div>
                            <div className="col-span-2 p-3">{t("common.quantity") || "Quantity"}</div>
                          </div>

                          {rfpPrintData ? (
                            rfpPrintData.comps.map((comp, idx) => {
                              // For trading/manufacturing components, always use componentNumber as the manufacturer part number
                              // componentNumber is auto-generated in technical review and stored in database
                              const manufacturerPartNum = plainText(comp.componentNumber) || plainText(comp.supplierPartNumber) || 'TBD'; // blank page fix: stored text only
                              return (
                                <div key={comp.id} className="grid grid-cols-12 border-b text-center text-sm last:border-b-0" style={{ borderColor: '#e2e8f0' }}>
                                  <div className="col-span-1 p-4 border-r-2 font-mono font-bold" style={{ borderColor: '#0f172a', color: '#94a3b8' }}>{idx + 1}</div>
                                  <div className="col-span-6 p-4 border-r-2 text-left" style={{ borderColor: '#0f172a' }}>
                                    <div className="font-black text-xs leading-relaxed"><span className="font-bold">Component:</span> {plainText(comp.description)}</div>
                                    <div className="font-black text-xs leading-relaxed mt-2"><span className="font-bold">Description:</span> {plainText(comp.scopeOfWork) || plainText(comp.description)}</div>
                                    {comp.componentNumber && !comp.contractNumber && (
                                      <div className="text-[9px] font-bold mt-2 uppercase tracking-widest" style={{ color: '#64748b' }}>(Internal P#: {plainText(comp.componentNumber)})</div>
                                    )}
                                  </div>
                                  <div className="col-span-3 p-4 border-r-2 font-mono font-bold text-xs" style={{ borderColor: '#0f172a', color: '#1e40af' }}>
                                    {plainText(comp.contractNumber) || manufacturerPartNum}
                                  </div>
                                  <div className="col-span-2 p-4 font-black">
                                    {plainText(comp.quantity)} <span className="text-[9px] font-bold uppercase tracking-widest ml-1" style={{ color: '#94a3b8' }}>{plainText(comp.unit)}</span>
                                  </div>
                                </div>
                              );
                            })
                          ) : (
                            activeAction!.order.items.flatMap(ci => (ci.components || []))
                              .filter(comp => rfpCompSelection.includes(comp.id || ''))
                              .map((comp, idx) => {
                                // For trading/manufacturing components, always use componentNumber as the manufacturer part number
                                // componentNumber is auto-generated in technical review and stored in database
                                const manufacturerPartNum = plainText(comp.componentNumber) || plainText(comp.supplierPartNumber) || 'TBD'; // blank page fix: stored text only
                                return (
                                  <div key={comp.id} className="grid grid-cols-12 border-b text-center text-sm last:border-b-0" style={{ borderColor: '#e2e8f0' }}>
                                    <div className="col-span-1 p-4 border-r-2 font-mono font-bold" style={{ borderColor: '#0f172a', color: '#94a3b8' }}>{idx + 1}</div>
                                    <div className="col-span-6 p-4 border-r-2 text-left" style={{ borderColor: '#0f172a' }}>
                                      <div className="font-black text-xs leading-relaxed"><span className="font-bold">Component:</span> {plainText(comp.description)}</div>
                                      <div className="font-black text-xs leading-relaxed mt-2"><span className="font-bold">Description:</span> {plainText(comp.scopeOfWork) || plainText(comp.description)}</div>
                                      {comp.componentNumber && !comp.contractNumber && (
                                        <div className="text-[9px] font-bold mt-2 uppercase tracking-widest" style={{ color: '#64748b' }}>(Internal P#: {plainText(comp.componentNumber)})</div>
                                      )}
                                    </div>
                                    <div className="col-span-3 p-4 border-r-2 font-mono font-bold text-xs" style={{ borderColor: '#0f172a', color: '#1e40af' }}>
                                      {plainText(comp.contractNumber) || manufacturerPartNum}
                                    </div>
                                    <div className="col-span-2 p-4 font-black">
                                      {plainText(comp.quantity)} <span className="text-[9px] font-bold uppercase tracking-widest ml-1" style={{ color: '#94a3b8' }}>{plainText(comp.unit)}</span>
                                    </div>
                                  </div>
                                );
                              })
                          )}
                        </div>
                      )}

                      <div style={{ fontSize: '9px', fontWeight: 900, textAlign: 'center', marginTop: '80px', paddingTop: '32px', borderTop: '2px solid #0f172a', color: '#94a3b8', fontFamily: '"Noto Sans Arabic", "Noto Naskh Arabic", Inter, "Segoe UI", Tahoma, Arial, sans-serif' }}>
                        <span style={{ textTransform: 'uppercase', letterSpacing: 'normal' }}>{t("procurement.po.generatedBy") || "Generated by"}</span>
                        {' '}
                        <span dir={companyNameHasArabic ? 'rtl' : 'ltr'} lang={companyNameHasArabic ? 'ar' : 'en'} style={{ unicodeBidi: 'isolate', display: 'inline-block', letterSpacing: 'normal', textTransform: companyNameHasArabic ? 'none' : 'none', fontFamily: '"Noto Sans Arabic", "Noto Naskh Arabic", "Segoe UI", Tahoma, Arial, sans-serif' }}>{companyName}</span>
                        {' '}
                        <span style={{ textTransform: 'uppercase', letterSpacing: 'normal' }}>{t("procurement.po.procurementOps") || "Procurement Operations"}</span>
                      </div>
                    </>
                  );
                })()}
              </div>
            )}

            {/* PO PDF Template */}
            {poPrintData && (
              <div ref={poTemplateRef} className="po-print-template p-10" style={{ width: '800px', minHeight: '1100px', fontVariantLigatures: 'normal', direction: 'ltr', backgroundColor: '#ffffff', color: '#0f172a' }}>

                {/* Header */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '30px', paddingBottom: '20px', borderBottom: '3px solid #0f172a' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', flex: 1 }}>
                    {rasterizedLogo && (
                      <div style={{ height: '70px', display: 'flex', alignItems: 'flex-start' }}>
                        <img src={rasterizedLogo} alt="Company Logo" style={{ maxHeight: '100%', maxWidth: '220px', objectFit: 'contain' }} />
                      </div>
                    )}
                    <div style={{ fontSize: '18px', fontWeight: 900, color: '#0f172a' }}>{config.settings.companyName}</div>
                    <div style={{ fontSize: '10px', fontWeight: 600, color: '#64748b', lineHeight: '1.5' }}>{config.settings.companyAddress}</div>
                  </div>
                  <div style={{ textAlign: 'right', paddingLeft: '20px' }}>
                    <div style={{ fontSize: '14px', fontWeight: 900, color: '#0f172a', marginBottom: '15px' }}>{t("procurement.po.title") || "PURCHASE ORDER"}</div>
                    <div style={{ borderTop: '2px solid #0f172a', paddingTop: '8px', marginBottom: '8px' }}>
                      <div style={{ fontSize: '10px', fontWeight: 600, color: '#64748b', marginBottom: '4px' }}>{t("procurement.po.poNumber") || "PO NUMBER"}</div>
                      <div style={{ fontSize: '16px', fontWeight: 900, color: '#2563eb' }}>{Array.from(new Set(poPrintData.items.map(x => plainText(x.comp.poNumber)).filter(Boolean))).join(' / ') || plainText(poPrintData.items[0]?.comp.poNumber)}</div>
                    </div>
                    <div style={{ borderTop: '2px solid #0f172a', paddingTop: '8px' }}>
                      <div style={{ fontSize: '10px', fontWeight: 600, color: '#64748b', marginBottom: '4px' }}>{t("procurement.po.poDate") || "PO DATE"}</div>
                      <div style={{ fontSize: '12px', fontWeight: 700, color: '#0f172a' }}>{new Date(poPrintData.items[0]?.comp.statusUpdatedAt).toLocaleDateString()}</div>
                    </div>
                  </div>
                </div>

                {/* Supplier & Order Details */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px', marginBottom: '30px' }}>
                  {/* LEFT: Supplier Details (RTL) */}
                  <div style={{ border: '2px solid #0f172a', padding: '15px', backgroundColor: '#f8fafc' }}>
                    <div style={{ textAlign: 'right', direction: 'rtl', marginBottom: '12px' }}>
                      <div style={{ fontSize: '10px', fontWeight: 900, color: '#64748b', textTransform: 'uppercase', marginBottom: '6px' }}>المطلوب من (Supplier)</div>
                      <div style={{ fontSize: '13px', fontWeight: 900, color: '#0f172a' }}>{poPrintData.supplier.name}</div>
                    </div>
                    <div style={{ textAlign: 'right', direction: 'rtl', marginBottom: '12px' }}>
                      <div style={{ fontSize: '10px', fontWeight: 900, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>العنوان (Address)</div>
                      <div style={{ fontSize: '10px', fontWeight: 600, color: '#0f172a', lineHeight: '1.5' }}>{poPrintData.supplier.address || 'N/A'}</div>
                    </div>
                    {poPrintData.supplier.phone && (
                      <div style={{ textAlign: 'right', direction: 'rtl' }}>
                        <div style={{ fontSize: '10px', fontWeight: 900, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>الهاتف (Phone)</div>
                        <div style={{ fontSize: '10px', fontWeight: 600, color: '#0f172a' }}>{poPrintData.supplier.phone}</div>
                      </div>
                    )}
                  </div>

                  {/* RIGHT: Order Details */}
                  <div style={{ border: '2px solid #0f172a', padding: '15px', backgroundColor: '#f8fafc' }}>
                    <div style={{ marginBottom: '12px' }}>
                      <div style={{ fontSize: '10px', fontWeight: 900, color: '#64748b', textTransform: 'uppercase', marginBottom: '6px' }}>BUYER ORDER NUMBER</div>
                      <div style={{ fontSize: '13px', fontWeight: 900, color: '#2563eb' }}>{poPrintData.order.internalOrderNumber}</div>
                    </div>
                    {poPrintData.order.customerName && (
                      <div style={{ marginBottom: '12px' }}>
                        <div style={{ fontSize: '10px', fontWeight: 900, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>CUSTOMER</div>
                        <div style={{ fontSize: '10px', fontWeight: 600, color: '#0f172a' }}>{poPrintData.order.customerName}</div>
                      </div>
                    )}
                    {poPrintData.items.some(({ item, comp }) => (item.productionType === 'OUTSOURCING' || (comp as any).contractStartDate) && comp.contractStartDate) && (
                      <div style={{ marginBottom: '12px' }}>
                        <div style={{ fontSize: '10px', fontWeight: 900, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>{t('procurement.replacement.contractStartDate')}</div>
                        <div style={{ fontSize: '10px', fontWeight: 600, color: '#0f172a' }}>
                          {(() => {
                            const dateComp = poPrintData.items.find(({ item, comp }) =>
                              (item.productionType === 'OUTSOURCING' || (comp as any).contractStartDate) && comp.contractStartDate
                            );
                            return dateComp ? new Date(dateComp.comp.contractStartDate!).toLocaleDateString('en-US') : 'N/A';
                          })()}
                        </div>
                      </div>
                    )}
                    <div>
                      <div style={{ fontSize: '10px', fontWeight: 900, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>Payment Terms</div>
                      <div style={{ fontSize: '10px', fontWeight: 600, color: '#0f172a' }}>{t("procurement.po.asPerAgreement") || "As per agreement"}</div>
                    </div>
                  </div>
                </div>

                {/* Items Table — conditionally render outsourcing vs trading/manufacturing layout */}
                {(() => {
                  const isOutsourcingPO = poPrintData.items.some(({ item: oi }) => oi?.productionType === 'OUTSOURCING');

                  if (isOutsourcingPO) {
                    // ── OUTSOURCING PO TABLE: No. | Description | Contract ID | Duration | Qty | Start Date | Amount ──
                    const osCols = '0.6fr 2.8fr 1.2fr 0.8fr 0.6fr 1fr 1fr';
                    return (
                      <div style={{ border: '2px solid #0f172a', marginBottom: '25px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: osCols, gap: 0, backgroundColor: '#0f172a', color: '#ffffff' }}>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'center', borderRight: '1px solid #ffffff' }}>No.</div>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'left', borderRight: '1px solid #ffffff' }}>Description (الوصف)</div>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'center', borderRight: '1px solid #ffffff' }}>{t("procurement.rfp.contractId") || "Contract ID"}</div>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'center', borderRight: '1px solid #ffffff' }}>{t("procurement.rfp.duration") || "Duration"}</div>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'center', borderRight: '1px solid #ffffff' }}>Qty</div>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'center', borderRight: '1px solid #ffffff' }}>Start Date</div>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'center' }}>Amount</div>
                        </div>

                        {poPrintData.items.map(({ item: orderItem, comp }, idx) => (
                          <div key={idx} style={{ display: 'grid', gridTemplateColumns: osCols, gap: 0, borderBottom: idx < poPrintData.items.length - 1 ? '1px solid #0f172a' : 'none' }}>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 700, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>{idx + 1}</div>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 600, textAlign: 'left', borderRight: '1px solid #e2e8f0' }}>
                              <div style={{ fontWeight: 900, marginBottom: '3px' }}>{plainText(comp.scopeOfWork) || plainText(comp.description)}</div>
                              {comp.detailedDescription && (
                                <div style={{ fontSize: '8px', color: '#64748b', marginTop: '2px' }}>{plainText(comp.detailedDescription)}</div>
                              )}
                            </div>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 700, textAlign: 'center', borderRight: '1px solid #e2e8f0', color: '#2563eb' }}>
                              {plainText(comp.contractNumber) || 'N/A'}
                            </div>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 700, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>
                              {plainText(comp.contractDuration) || '-'}
                            </div>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 700, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>
                              {plainText(comp.quantity)}
                            </div>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 700, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>
                              {comp.contractStartDate ? new Date(comp.contractStartDate).toLocaleDateString('en-US') : 'TBD'}
                            </div>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'right' }}>
                              {((comp.quantity || 0) * (comp.unitCost || 0)).toLocaleString('en-US')} LE
                            </div>
                          </div>
                        ))}

                        {Array.from({ length: Math.max(0, 5 - poPrintData.items.length) }).map((_, idx) => (
                          <div key={`empty-${idx}`} style={{ display: 'grid', gridTemplateColumns: osCols, gap: 0, borderBottom: '1px solid #e2e8f0', height: '45px' }}>
                            <div style={{ borderRight: '1px solid #e2e8f0' }}></div>
                            <div style={{ borderRight: '1px solid #e2e8f0' }}></div>
                            <div style={{ borderRight: '1px solid #e2e8f0' }}></div>
                            <div style={{ borderRight: '1px solid #e2e8f0' }}></div>
                            <div style={{ borderRight: '1px solid #e2e8f0' }}></div>
                            <div style={{ borderRight: '1px solid #e2e8f0' }}></div>
                            <div></div>
                          </div>
                        ))}
                      </div>
                    );
                  } else {
                    // ── TRADING / MANUFACTURING PO TABLE: No. | Description | Mfr Part # | Qty | UOM | Unit Price | Amount ──
                    const tmCols = '0.6fr 3fr 1.2fr 0.6fr 0.6fr 1fr 1fr';
                    return (
                      <div style={{ border: '2px solid #0f172a', marginBottom: '25px' }}>
                        <div style={{ display: 'grid', gridTemplateColumns: tmCols, gap: 0, backgroundColor: '#0f172a', color: '#ffffff' }}>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'center', borderRight: '1px solid #ffffff' }}>No.</div>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'left', borderRight: '1px solid #ffffff' }}>Description (الوصف)</div>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'center', borderRight: '1px solid #ffffff' }}>Mfr Part #</div>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'center', borderRight: '1px solid #ffffff' }}>Qty</div>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'center', borderRight: '1px solid #ffffff' }}>{t("procurement.po.unit") || "Unit"}</div>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'center', borderRight: '1px solid #ffffff' }}>Unit Price</div>
                          <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'center' }}>Amount</div>
                        </div>

                        {poPrintData.items.map(({ item: orderItem, comp }, idx) => (
                          <div key={idx} style={{ display: 'grid', gridTemplateColumns: tmCols, gap: 0, borderBottom: idx < poPrintData.items.length - 1 ? '1px solid #0f172a' : 'none' }}>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 700, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>{idx + 1}</div>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 600, textAlign: 'left', borderRight: '1px solid #e2e8f0' }}>
                              <div style={{ fontWeight: 900, marginBottom: '3px' }}>{plainText(comp.description)}</div>
                              {comp.scopeOfWork && comp.scopeOfWork !== comp.description && (
                                <div style={{ fontSize: '8px', color: '#64748b', marginTop: '2px' }}>{plainText(comp.scopeOfWork)}</div>
                              )}
                            </div>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 700, textAlign: 'center', borderRight: '1px solid #e2e8f0', color: '#2563eb' }}>
                              {plainText(comp.supplierPartNumber) || plainText(comp.componentNumber) || 'N/A'}
                            </div>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 700, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>
                              {plainText(comp.quantity)}
                            </div>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 700, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>
                              {comp.unit === 'pcs' ? 'قطعة' : (plainText(comp.unit) || 'pcs')}
                            </div>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 700, textAlign: 'center', borderRight: '1px solid #e2e8f0' }}>
                              {(comp.unitCost || 0).toLocaleString('en-US')} LE
                            </div>
                            <div style={{ padding: '10px 8px', fontSize: '9px', fontWeight: 900, textAlign: 'right' }}>
                              {((comp.quantity || 0) * (comp.unitCost || 0)).toLocaleString('en-US')} LE
                            </div>
                          </div>
                        ))}

                        {Array.from({ length: Math.max(0, 5 - poPrintData.items.length) }).map((_, idx) => (
                          <div key={`empty-${idx}`} style={{ display: 'grid', gridTemplateColumns: tmCols, gap: 0, borderBottom: '1px solid #e2e8f0', height: '45px' }}>
                            <div style={{ borderRight: '1px solid #e2e8f0' }}></div>
                            <div style={{ borderRight: '1px solid #e2e8f0' }}></div>
                            <div style={{ borderRight: '1px solid #e2e8f0' }}></div>
                            <div style={{ borderRight: '1px solid #e2e8f0' }}></div>
                            <div style={{ borderRight: '1px solid #e2e8f0' }}></div>
                            <div style={{ borderRight: '1px solid #e2e8f0' }}></div>
                            <div></div>
                          </div>
                        ))}
                      </div>
                    );
                  }
                })()}

                {/* Totals Section (ERP-PODOC-VAT0, v1.0001330: shared/arap.js poDocTotals, each part at its stored percent; label = those percents) */}
                <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '30px' }}>
                  <div style={{ width: '280px', border: '2px solid #0f172a' }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: '1px solid #0f172a' }}>
                      <div style={{ padding: '10px 8px', fontSize: '10px', fontWeight: 900, backgroundColor: '#f8fafc', borderRight: '1px solid #0f172a' }}>SUBTOTAL</div>
                      <div style={{ padding: '10px 8px', fontSize: '10px', fontWeight: 700, textAlign: 'right' }}>
                        {poDocTotals(poPrintData.items.map(x => x.comp)).subtotal.toLocaleString('en-US')} LE
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', borderBottom: '1px solid #0f172a' }}>
                      <div style={{ padding: '10px 8px', fontSize: '10px', fontWeight: 900, backgroundColor: '#f8fafc', borderRight: '1px solid #0f172a' }}>TAX ({poDocTotals(poPrintData.items.map(x => x.comp)).label})</div>
                      <div style={{ padding: '10px 8px', fontSize: '10px', fontWeight: 700, textAlign: 'right' }}>
                        {poDocTotals(poPrintData.items.map(x => x.comp)).tax.toLocaleString('en-US')} LE
                      </div>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', backgroundColor: '#0f172a', color: '#ffffff' }}>
                      <div style={{ padding: '12px 8px', fontSize: '11px', fontWeight: 900, borderRight: '1px solid #ffffff' }}>TOTAL</div>
                      <div style={{ padding: '12px 8px', fontSize: '14px', fontWeight: 900, textAlign: 'right' }}>
                        {poDocTotals(poPrintData.items.map(x => x.comp)).total.toLocaleString('en-US')} LE
                      </div>
                    </div>
                  </div>
                </div>

                {/* Notes & Signature */}
                <div style={{ marginTop: '40px', paddingTop: '20px', borderTop: '2px solid #0f172a' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '20px', marginBottom: '30px' }}>
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ height: '50px', borderBottom: '1px solid #0f172a', marginBottom: '5px' }}></div>
                      <div style={{ fontSize: '9px', fontWeight: 700 }}>{t("procurement.po.authorized") || "AUTHORIZED"}</div>
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ height: '50px', borderBottom: '1px solid #0f172a', marginBottom: '5px' }}></div>
                      <div style={{ fontSize: '9px', fontWeight: 700 }}>{t("procurement.po.approved") || "APPROVED"}</div>
                    </div>
                    <div style={{ textAlign: 'center' }}>
                      <div style={{ height: '50px', borderBottom: '1px solid #0f172a', marginBottom: '5px' }}></div>
                      <div style={{ fontSize: '9px', fontWeight: 700 }}>{t("procurement.po.received") || "RECEIVED"}</div>
                    </div>
                  </div>
                  <div style={{ fontSize: '8px', fontWeight: 600, color: '#94a3b8', textAlign: 'center', marginTop: '20px' }}>
                    This is an electronically generated document - Digital Signature on file · تم إنشاء هذا المستند إلكترونياً
                  </div>
                </div>
              </div>
            )}

          </div>

          <div className="bg-white p-4 sm:p-8 rounded-[2.5rem] border border-slate-200 shadow-sm">
            {/* Hidden Cost Sheet Upload Input for Order Headers */}
            <input
              type="file"
              ref={headerCostSheetInputRef}
              onChange={handleHeaderCostSheetFileChange}
              accept=".xlsx,.xls,.csv"
              className="hidden"
            />
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6 mb-10">
              <div>
                <h2 className="text-3xl font-black text-slate-800 tracking-tight flex items-center gap-4">
                  {activeTab === 'outsourcing' ? t('procurement.outsourcingTitle') : t('procurement.title')}
                </h2>
                <p className="text-[13px] font-semibold text-slate-500 mt-1">
                  {activeTab === 'outsourcing'
                    ? `${t('procurement.subtitle.operationalServices')} • ${filteredOutsourcingGroups.length}${searchTerm ? ` of ${outsourcingGroups.length}` : ''} ${t('procurement.subtitle.ordersPending')}`
                    : `${t('procurement.subtitle.supplyChain')} • ${filteredPurchaseGroups.length}${searchTerm ? ` of ${purchaseGroups.length}` : ''} ${t('procurement.subtitle.ordersPending')}`}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 w-full lg:w-auto">
                {/* Search Box */}
                <div className="relative w-full sm:w-auto sm:min-w-[320px]">
                  <i className="fa-solid fa-magnifying-glass absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-xs pointer-events-none"></i>
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search PO #, Int ID, project, non-project, parts..."
                    className="w-full pl-10 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-2xl text-xs font-bold text-slate-800 placeholder-slate-400 outline-none focus:bg-white focus:border-blue-500 focus:ring-2 focus:ring-blue-100 transition-all shadow-inner"
                  />
                  {searchTerm && (
                    <button
                      onClick={() => setSearchTerm('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs p-1"
                      title="Clear search"
                    >
                      <i className="fa-solid fa-circle-xmark"></i>
                    </button>
                  )}
                </div>

                {/* Sorting & Expand All Bar */}
                <div className="flex items-center gap-2 bg-slate-50 p-1.5 rounded-2xl border border-slate-100 self-stretch sm:self-auto flex-wrap">
                  {(() => {
                    const currentGroups = activeTab === 'outsourcing' ? filteredOutsourcingGroups : filteredPurchaseGroups;
                    const isGroupExpanded = (g: { id: string; order: { id: string } }) => expandedOrderIds.has(g.id) || expandedOrderIds.has(g.order.id);
                    const allCurrentExpanded = currentGroups.length > 0 && currentGroups.every(isGroupExpanded);

                    // Trade/Manufacture and Outsourcing: the Compact / Full rows / Expand All switch (as on Finance > Orders), one level per tab.
                    const tabKey: 'purchases' | 'outsourcing' = activeTab === 'outsourcing' ? 'outsourcing' : 'purchases';
                    const rowsLevel = rowsLevelByTab[tabKey];
                    const setLevel = (lv: 1 | 2 | 3) => {
                      setRowsLevelByTab(prev => ({ ...prev, [tabKey]: lv }));
                      setFullRowIds(prev => Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith(`${tabKey}:`))));
                      setExpandedOrderIds(lv === 3 ? new Set(currentGroups.map(g => g.id)) : new Set());
                    };
                    const hasRowExceptions = Object.keys(fullRowIds).some(k => k.startsWith(`${tabKey}:`));
                    const shownLevel = hasRowExceptions ? 0 : (rowsLevel === 3 ? (allCurrentExpanded ? 3 : 0) : (currentGroups.some(isGroupExpanded) ? 0 : rowsLevel));
                    const options: { lv: 1 | 2 | 3; icon: string; label: string; title: string }[] = [
                      { lv: 1, icon: 'fa-bars', label: isAr ? 'مختصر' : 'Compact', title: isAr ? 'عرض كل الطلبات كسطور مختصرة' : 'Show every order as a compact row' },
                      { lv: 2, icon: 'fa-list', label: isAr ? 'السطور كاملة' : 'Full rows', title: isAr ? 'عرض الكارت الكامل لكل طلب بدون المكونات' : 'Show every order as its full card, without the components' },
                      { lv: 3, icon: 'fa-expand', label: isAr ? 'توسيع الكل' : 'Expand All', title: isAr ? 'فتح كل الطلبات بمكوناتها' : 'Open every order with its components' },
                    ];
                    return (
                      <div className="inline-flex max-w-full p-1 bg-white border border-slate-200 rounded-xl shadow-sm mr-1 flex-wrap" role="group" data-testid="proc-rows-level">
                        {options.map(op => (
                          <button
                            key={op.lv}
                            type="button"
                            data-testid={`proc-rows-level-${op.lv}`}
                            onClick={() => setLevel(op.lv)}
                            title={op.title}
                            className={`px-3 py-1.5 rounded-lg text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all ${shownLevel === op.lv ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:text-blue-600'}`}
                          >
                            <i className={`fa-solid ${op.icon} text-[11px]`}></i>
                            <span>{op.label}</span>
                          </button>
                        ))}
                      </div>
                    );
                  })()}
                  <span className="text-[11px] font-bold text-slate-400 px-3 whitespace-nowrap">{t('procurement.sort.prioritySort')}:</span>
                  <div className="flex gap-1 flex-wrap">
                    {[
                      { key: 'orderDate', label: t('procurement.sort.poReceived') },
                      { key: 'customer', label: t('procurement.sort.entity') },
                      { key: 'customerReferenceNumber', label: t('procurement.sort.poHash') },
                      { key: 'internalOrderNumber', label: t('procurement.sort.intId') }
                    ].map(btn => (
                      <button
                        key={btn.key}
                        onClick={() => requestSort(btn.key)}
                        className={`px-4 py-2 rounded-xl text-[11px] font-bold transition-all flex items-center gap-1 ${sortConfig.key === btn.key ? 'bg-white text-blue-600 shadow-md ring-1 ring-blue-50' : 'text-slate-400 hover:text-slate-600'}`}
                      >
                        {btn.label}
                        <SortIcon column={btn.key} />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="space-y-8">
              {(activeTab === 'outsourcing' ? filteredOutsourcingGroups : filteredPurchaseGroups).map(group => {
                const o = group.order;
                const comps = group.comps;
                const isExpanded = expandedOrderIds.has(group.id) || expandedOrderIds.has(o.id);
                const isProjectConsolidated = Boolean(group.isProjectConsolidated);
                const groupOrders = (group.orders && group.orders.length > 0 ? group.orders : [o])
                  .filter(ord => ord.status !== OrderStatus.REJECTED && (ord.status as string) !== 'REJECTED');
                if (groupOrders.length === 0) return null;
                const latestOrder = groupOrders[0] || o;
                const isHistoryExpanded = expandedProjectHistoryIds.has(group.id);

                // Binary 0/1 PO-readiness gate:
                // Each component is 1 if it has reached AWARDED or beyond, 0 if still pre-PO.
                // "readyForPo" = at least one comp is AWARDED (needs PO) AND all others are 1 (won't block it).
                const allPoReady = comps.every(({ comp: cc }) => hasReachedPoReadiness(cc.status));  // AND gate
                const anyReadyToOrder = comps.some(({ comp: cc }) => cc.status === 'AWARDED');
                const anyOrdered = comps.some(({ comp: cc }) => hasReachedPoReadiness(cc.status) && cc.status !== 'AWARDED');
                const allOrderedOrHigher = comps.every(({ comp: cc }) => hasReachedPoReadiness(cc.status) && cc.status !== 'AWARDED');
                const readyForPo = anyReadyToOrder && allPoReady;

                const orderProcurementComponents = groupOrders.flatMap(ord => ord.items.flatMap(item => item.components || [])).filter(comp => comp.source === 'PROCUREMENT');
                const allOrderProcurementAwarded = orderProcurementComponents.length > 0 && orderProcurementComponents.every(comp => hasReachedPoReadiness(comp.status || ''));
                const anyOrderProcurementNotReady = orderProcurementComponents.some(comp => !hasReachedPoReadiness(comp.status || ''));

                const itemsInFactoryCount = groupOrders.flatMap(ord => ord.items).filter(i => {
                  const eff = getItemEffectiveStatus(i);
                  return ['WAITING_FACTORY', 'MANUFACTURING', 'MANUFACTURED'].includes(eff);
                }).length;
                const totalItems = groupOrders.reduce((sum, ord) => sum + ord.items.length, 0);

                // For project-consolidated groups, search across all orders in group for the active cost sheet item
                const targetItem = (() => {
                  for (const ord of groupOrders) {
                    const foundWithFile = ord.items.find(item => item.costSheetFile);
                    if (foundWithFile) return foundWithFile;
                  }
                  for (const ord of groupOrders) {
                    const foundOutsourcing = ord.items.find(item => item.productionType === 'OUTSOURCING');
                    if (foundOutsourcing) return foundOutsourcing;
                  }
                  return latestOrder.items[0] || o.items[0];
                })();

                const outsourcingMetrics = (() => {
                  if (!targetItem) return { resourceCount: 0, realCost: 0, invoiceTotal: 0, sheetProjectName: '', projectMissing: false };
                  let count = targetItem.workingResourceCount || 0;
                  let cost = targetItem.realCost || 0;
                  let inv = targetItem.invoiceTotal || 0;
                  let sheetProjectName = '';
                  let matchedProjectBlock = false;
                  let projectMissing = false;

                  // Per-project figures from the uploaded cost sheet take precedence:
                  // match this order's project name to its "اجمالى <project>" block in the
                  // sheet, then show that block's person count + sum of the right-most column.
                  const projName = group.projectName || getOrderProjName(o);
                  // a stored sheet that is not text must not blank the card
                  const sheetData = plainText(asList<any>(targetItem.costSheets)[asList<any>(targetItem.costSheets).length - 1]?.fileData) || plainText(targetItem.costSheetFile);
                  const isBase64Sheet = Boolean(sheetData && (sheetData.startsWith('data:') || sheetData.startsWith('UEsDB') || sheetData.length > 500));
                  if (projName && sheetData && isBase64Sheet) {
                    const projMetrics = extractCostSheetProjectMetrics(sheetData, projName);
                    if (projMetrics) {
                      count = projMetrics.resourceCount;
                      cost = projMetrics.realCost;
                      inv = projMetrics.invoiceTotal;
                      sheetProjectName = projMetrics.projectName;
                      matchedProjectBlock = true;
                    } else {
                      // The order names a project but the uploaded sheet has no block for it
                      count = 0;
                      cost = 0;
                      inv = 0;
                      projectMissing = true;
                    }
                  }

                  if (!matchedProjectBlock && !projectMissing && (!count || !cost || !inv) && sheetData && isBase64Sheet) {
                    const extracted = extractCostSheetMetrics(sheetData);
                    if (!count) count = extracted.resourceCount;
                    if (!cost) cost = extracted.realCost;
                    if (!inv) inv = extracted.invoiceTotal;
                  }
                  return { resourceCount: count, realCost: cost, invoiceTotal: inv, sheetProjectName, projectMissing };
                })();

                // Trade/Manufacture and Outsourcing levels: 1 the compact row (the default) -> click -> 2 the full card -> click its header -> 3 its components.
                const rowsTabKey: 'purchases' | 'outsourcing' = activeTab === 'outsourcing' ? 'outsourcing' : 'purchases';
                const fullRowKey = `${rowsTabKey}:${group.id}`;
                const showFullCard = isExpanded || (fullRowIds[fullRowKey] ?? rowsLevelByTab[rowsTabKey] >= 2);
                const canShowRollback = canRollbackToLogged(currentUser?.roles) && !rollbackToLoggedStateRefusal(o, allOrders);
                const onRollbackClick = (e: React.MouseEvent) => {
                  e.stopPropagation();
                  if (anyOrdered) {
                    alert('Cannot rollback: There are active Purchase Orders on this order. Cancel all POs first using the Cancel PO button on each component.');
                    return;
                  }
                  handleInitiateRollback(o);
                };
                // What keeps the supplier PO of a standard order waiting: on the short row and on the full card alike, never behind Details (t272)
                const poWaitMark = isOrderNoRfp(o) ? null : anyOrderProcurementNotReady ? (
                  <div data-testid={`proc-po-wait-${group.id}`} className="flex items-center gap-1.5 text-[11px] font-bold text-rose-600 bg-rose-50 px-3 py-1.5 rounded-lg">
                    <i className="fa-solid fa-circle-exclamation"></i>
                    {t('procurement.actions.notAllReady')}
                  </div>
                ) : (!readyForPo && !allOrderedOrHigher) ? (
                  <div data-testid={`proc-po-wait-${group.id}`} className="flex items-center gap-1.5 text-[11px] font-bold text-amber-600 bg-amber-50 px-3 py-1.5 rounded-lg">
                    <i className="fa-solid fa-hourglass-half"></i>
                    {t('procurement.actions.allMustBeAwarded')}
                  </div>
                ) : null;
                if (!showFullCard) {
                  const statusStyle = getDynamicOrderStatusStyle(o, config);
                  return (
                    <div
                      key={group.id}
                      data-testid={`proc-compact-row-${group.id}`}
                      onClick={() => setFullRowIds(prev => ({ ...prev, [fullRowKey]: true }))}
                      className="px-5 py-3 bg-white rounded-2xl border border-slate-200 shadow-sm flex flex-wrap items-center gap-x-5 gap-y-1.5 cursor-pointer select-none hover:bg-blue-50/60 hover:border-blue-200 transition-all"
                      title={isAr ? 'انقر لعرض الكارت الكامل' : 'Click to show the full card'}
                    >
                      <span className="font-mono text-[12px] font-bold text-blue-600 whitespace-nowrap">
                        {isProjectConsolidated ? `${isAr ? 'مشروع' : 'Project'}: ${group.projectName}` : o.internalOrderNumber}
                      </span>
                      {!isProjectConsolidated && o.customerReferenceNumber && (
                        <span className="text-[12px] font-semibold text-slate-500 whitespace-nowrap">PO: <span className="text-slate-800">{o.customerReferenceNumber}</span></span>
                      )}
                      {isProjectConsolidated && (
                        <>
                          <span className="text-[12px] font-semibold text-slate-500 whitespace-nowrap">
                            {isAr ? 'آخر أمر شراء' : 'Latest PO'}: <span className="text-slate-800">{latestOrder.customerReferenceNumber || 'N/A'}</span>
                          </span>
                          <span className="text-[12px] font-semibold text-slate-500 whitespace-nowrap">
                            {groupOrders.length} {isAr ? 'طلبات' : (groupOrders.length === 1 ? 'order' : 'orders')}
                          </span>
                        </>
                      )}
                      <span className="text-[13px] font-semibold text-slate-800 min-w-0 truncate max-w-full sm:max-w-[22rem]">{o.customerName}</span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap bg-${statusStyle.color}-50 text-${statusStyle.color}-600 border-${statusStyle.color}-200`}>
                        <i className={`fa-solid ${statusStyle.icon} text-[9px] me-1`}></i>{statusStyle.label}
                      </span>
                      <span className="text-[12px] font-semibold text-slate-500 whitespace-nowrap">{comps.length} {t('procurement.component.components')}</span>
                      {poWaitMark}
                      {outsourcingMetrics.projectMissing && (
                        <span data-testid={`proc-compact-noproject-${group.id}`} className="flex items-center gap-1.5 text-[11px] font-bold text-amber-700 bg-amber-50 px-2 py-1 rounded-lg" title={`Project "${getOrderProjName(o)}" is not in the uploaded cost sheet — upload a sheet that contains it.`}>
                          <i className="fa-solid fa-triangle-exclamation"></i>
                          {isAr ? 'المشروع غير موجود في شيت التكلفة' : 'Not in cost sheet'}
                        </span>
                      )}
                      <span className="ms-auto flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
                        {canShowRollback && (
                          <button
                            data-testid="proc-rollback-btn"
                            onClick={onRollbackClick}
                            className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs transition-all ${anyOrdered ? 'bg-slate-100 text-slate-400 cursor-not-allowed' : 'bg-white border border-orange-200 text-orange-500 hover:bg-orange-50'}`}
                            title={anyOrdered ? t('procurement.actions.rollbackLocked') : t('procurement.actions.rollbackOrder')}
                            aria-label={anyOrdered ? t('procurement.actions.rollbackLocked') : t('procurement.actions.rollbackOrder')}
                          >
                            <i className={anyOrdered ? 'fa-solid fa-lock' : 'fa-solid fa-file-export fa-flip-horizontal'}></i>
                          </button>
                        )}
                        <button
                          type="button"
                          data-testid={`proc-compact-open-${group.id}`}
                          className="text-[12px] font-semibold text-blue-600 whitespace-nowrap cursor-pointer hover:underline"
                          onClick={(e) => { focusNext(e, `proc-compact-back-${group.id}`); setFullRowIds(prev => ({ ...prev, [fullRowKey]: true })); }}
                        >
                          {isAr ? 'التفاصيل' : 'Details'} <i className="fa-solid fa-chevron-down text-[9px]"></i>
                        </button>
                      </span>
                    </div>
                  );
                }

                return (
                  <div key={group.id} className="bg-gradient-to-b from-slate-50 to-white rounded-[2rem] border border-slate-200 overflow-hidden transition-all shadow-sm">
                    {/* Order Header */}
                    <div 
                      onClick={() => toggleOrderExpand(group.id)}
                      className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 p-6 bg-slate-100/80 border-b border-slate-200 cursor-pointer hover:bg-slate-200/60 transition-all select-none group"
                    >
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-4 min-w-0">
                        <button
                          type="button"
                          data-testid={`proc-compact-back-${group.id}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            focusNext(e, `proc-compact-open-${group.id}`);
                            setFullRowIds(prev => ({ ...prev, [fullRowKey]: false }));
                            setExpandedOrderIds(prev => { const next = new Set(prev); next.delete(group.id); next.delete(o.id); return next; });
                          }}
                          className="w-8 h-8 rounded-xl bg-white hover:bg-slate-200 text-slate-500 flex items-center justify-center text-xs shrink-0 transition-all border border-slate-200"
                          title={isAr ? 'عرض مختصر' : 'Show less'}
                        >
                          <i className="fa-solid fa-chevron-up"></i>
                        </button>
                        <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-lg transition-all shadow-sm ${
                          isExpanded ? 'bg-blue-600 text-white shadow-blue-200' : 'bg-white text-blue-600 group-hover:bg-blue-50'
                        }`}>
                          <i className={`fa-solid ${isExpanded ? 'fa-folder-open' : 'fa-folder'} text-base`}></i>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-bold text-blue-600 flex items-center flex-wrap gap-2">
                            {isProjectConsolidated ? (
                              <>
                                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-100 text-violet-800 border border-violet-300 font-sans text-xs font-black shadow-xs whitespace-nowrap shrink-0">
                                  <i className="fa-solid fa-diagram-project text-violet-600"></i>
                                  Project: <strong>{group.projectName}</strong>
                                </span>
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 text-teal-700 border border-teal-200 text-[11px] font-bold shadow-xs whitespace-nowrap shrink-0" title="Consolidated Blanket Project Orders">
                                  <i className="fa-solid fa-layer-group text-[8px]"></i> Blanket Project ({groupOrders.length} {groupOrders.length === 1 ? 'Order' : 'Orders'})
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="font-mono whitespace-nowrap shrink-0">{o.internalOrderNumber}</span>
                                {o.customerReferenceNumber && (
                                  <span className="text-[10px] font-bold text-slate-600 bg-slate-200/80 px-2 py-0.5 rounded-lg border border-slate-300 font-mono tracking-normal whitespace-nowrap shrink-0" title="Customer PO Reference">
                                    PO: <span className="text-slate-900 font-black">{o.customerReferenceNumber}</span>
                                  </span>
                                )}
                                {(() => {
                                  const supplierPos = Array.from(new Set(comps.map(x => plainText(x.comp.poNumber)).filter((p): p is string => Boolean(p)))); // second gap fix: stored text only
                                  const statusStyle = getDynamicOrderStatusStyle(o, config);
                                  return (
                                    <>
                                      {supplierPos.map(po => (
                                        <span key={po} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-mono text-[11px] font-bold shadow-xs whitespace-nowrap shrink-0" title="Issued Supplier PO Number">
                                          <i className="fa-solid fa-file-invoice text-[8px]"></i> {po}
                                        </span>
                                      ))}
                                      <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-${statusStyle.color}-50 text-${statusStyle.color}-600 border border-${statusStyle.color}-200 text-[11px] font-bold shadow-xs whitespace-nowrap shrink-0`} title={`Order Workflow Status: ${statusStyle.label}`}>
                                        <i className={`fa-solid ${statusStyle.icon} text-[8px]`}></i> {statusStyle.label}
                                      </span>
                                    </>
                                  );
                                })()}
                                {(() => {
                                  const poType = isOrderBlanketType(o) ? 'Blanket' : getOrderPoType(o);
                                  const cfg = getPoTypeConfig(poType);
                                  return (
                                    <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md ${cfg.badgeClass} border text-[11px] font-bold shadow-xs whitespace-nowrap shrink-0`} title={cfg.label}>
                                      <i className={`fa-solid ${cfg.icon} text-[8px]`}></i> {cfg.shortLabel}
                                    </span>
                                  );
                                })()}
                                {(() => {
                                  const pName = getOrderProjName(o);
                                  return pName ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200 text-[11px] font-bold shadow-xs whitespace-nowrap shrink-0" title={`Project Name: ${pName}`}>
                                      <i className="fa-solid fa-diagram-project text-violet-500"></i> Project: <strong className="text-violet-700">{pName}</strong>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 border border-slate-200 text-[11px] font-bold whitespace-nowrap shrink-0" title="Non-Project Order">
                                      <i className="fa-solid fa-folder-minus text-slate-400"></i> Non-Project
                                    </span>
                                  );
                                })()}
                              </>
                            )}
                            {itemsInFactoryCount > 0 && (
                              <span className="px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 font-sans text-[11px] border border-orange-200 whitespace-nowrap shrink-0" title={`${itemsInFactoryCount} of ${totalItems} line items are already in or ready for the factory.`}>
                                <i className="fa-solid fa-bolt mr-1"></i>
                                {itemsInFactoryCount}/{totalItems} {t('procurement.component.factoryReady')}
                              </span>
                            )}
                          </div>
                          <div className="font-black text-slate-800 text-sm mt-1 flex items-center gap-2 flex-wrap">
                            <span>{o.customerName}</span>
                            <span className="text-[11px] text-slate-500 font-bold inline-flex flex-wrap items-center gap-1.5 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200">
                              <span className="whitespace-nowrap">{comps.length} {t('procurement.component.components')}</span>
                              <span className="text-slate-300">•</span>
                              <button type="button" className="text-blue-600 font-bold flex items-center gap-1 hover:text-blue-700">
                                {isExpanded ? 'Click to collapse' : 'Expand to show components'}
                                <i className={`fa-solid ${isExpanded ? 'fa-chevron-up' : 'fa-chevron-down'} text-[8px]`}></i>
                              </button>
                            </span>
                          </div>

                          {/* Quick info of latest order & dropdown link to show project orders history subcard */}
                          {isProjectConsolidated && (
                            <div className="mt-2.5 flex items-center gap-2.5 flex-wrap" onClick={(e) => e.stopPropagation()}>
                              <div className="inline-flex flex-wrap items-center gap-2 bg-white/90 border border-slate-200 px-3 py-1 rounded-xl text-[10px] shadow-2xs font-mono">
                                <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded font-sans">
                                  ★ Latest PO
                                </span>
                                <span className="font-black text-slate-900" title="Customer PO Number">
                                  {latestOrder.customerReferenceNumber || 'N/A'}
                                </span>
                                <span className="text-slate-300 font-sans">•</span>
                                <span className="text-slate-600" title="Internal Order Number">
                                  Int: <strong className="text-slate-800">{latestOrder.internalOrderNumber}</strong>
                                </span>
                                <span className="text-slate-300 font-sans">•</span>
                                <span className="text-slate-600" title="PO Received Date">
                                  Recv: <strong className="text-slate-800">
                                    {latestOrder.orderDate ? new Date(latestOrder.orderDate).toLocaleDateString() : (latestOrder.dataEntryTimestamp ? new Date(latestOrder.dataEntryTimestamp).toLocaleDateString() : 'N/A')}
                                  </strong>
                                </span>
                              </div>

                              <button
                                type="button"
                                onClick={(e) => toggleProjectHistory(group.id, e)}
                                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[12px] font-bold transition-all cursor-pointer shadow-xs ${
                                  isHistoryExpanded
                                    ? 'bg-blue-600 text-white ring-2 ring-blue-200'
                                    : 'bg-white border border-blue-200 text-blue-700 hover:bg-blue-50'
                                }`}
                                title="Click to open/close project orders history subcard"
                              >
                                <i className="fa-solid fa-clock-rotate-left text-[9px]"></i>
                                <span>Project Orders History ({groupOrders.length})</span>
                                <i className={`fa-solid ${isHistoryExpanded ? 'fa-chevron-up' : 'fa-chevron-down'} text-[8px] ml-0.5`}></i>
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3 flex-wrap" onClick={(e) => e.stopPropagation()}>
                        {/* Rollback button - blocked if any component has PO; v1.0001227: shown only to the roles that may cancel the order; v1.0001233: hidden where the state guard refuses (call-off / contract closed) */}
                        {canShowRollback && (
                        <button
                          data-testid="proc-rollback-btn"
                          onClick={onRollbackClick}
                          className={`px-4 py-2 rounded-xl text-[11px] font-bold flex items-center gap-2 transition-all ${anyOrdered ? 'bg-slate-200 text-slate-400 cursor-not-allowed' : 'bg-white border border-orange-200 text-orange-500 hover:bg-orange-50'
                            }`}
                          title={anyOrdered ? t('procurement.actions.rollbackLocked') : t('procurement.actions.rollbackOrder')}
                        >
                          <i className="fa-solid fa-file-export fa-flip-horizontal"></i>
                          {anyOrdered ? t('procurement.actions.rollbackLocked') : t('procurement.actions.rollbackOrder')}
                        </button>
                        )}

                        {/* Outsourcing Contract Bar vs Standard Purchasing Flow */}
                        {isOrderNoRfp(o) ? (
                          <div className="flex items-center gap-3 flex-wrap">
                            {/* PO Issue Date */}
                            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-slate-700">
                              <i className="fa-solid fa-calendar-day text-purple-600 text-xs"></i>
                              <div className="flex flex-col">
                                <span className="text-[11px] font-bold text-slate-400 leading-none">
                                  {t('procurement.outsourcingCard.poIssueDate') || 'PO Date'}
                                </span>
                                <span className="text-[11px] font-black mt-0.5">
                                  {o.orderDate ? new Date(o.orderDate).toLocaleDateString() : (o.dataEntryTimestamp ? new Date(o.dataEntryTimestamp).toLocaleDateString() : 'N/A')}
                                </span>
                              </div>
                            </div>

                            {/* Working Number of Resources */}
                            <div
                              className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl text-emerald-900 shadow-xs"
                              title={
                                outsourcingMetrics.projectMissing
                                  ? `Project "${getOrderProjName(o)}" is not in the uploaded cost sheet — upload a sheet that contains it.`
                                  : outsourcingMetrics.sheetProjectName
                                    ? `From cost sheet project "${outsourcingMetrics.sheetProjectName}" (اجمالى block)`
                                    : undefined
                              }
                            >
                              <i className="fa-solid fa-users text-emerald-600 text-xs"></i>
                              <div className="flex flex-col">
                                <span className="text-[11px] font-bold text-emerald-700 leading-none">
                                  {t('procurement.outsourcingCard.workingResources') || 'Working Resources'}
                                </span>
                                <span className="text-[11px] font-black mt-0.5">
                                  {outsourcingMetrics.resourceCount > 0 ? `${outsourcingMetrics.resourceCount} Persons` : '—'}
                                </span>
                              </div>
                            </div>

                            {/* Total Real Cost to Company */}
                            <div
                              className="flex items-center gap-2 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-xl text-blue-900 shadow-xs"
                              title={
                                outsourcingMetrics.projectMissing
                                  ? `Project "${getOrderProjName(o)}" is not in the uploaded cost sheet — upload a sheet that contains it.`
                                  : outsourcingMetrics.sheetProjectName
                                    ? `Sum of project "${outsourcingMetrics.sheetProjectName}" person rows (right-most column) from the uploaded cost sheet`
                                    : undefined
                              }
                            >
                              <i className="fa-solid fa-coins text-blue-600 text-xs"></i>
                              <div className="flex flex-col">
                                <span className="text-[11px] font-bold text-blue-700 leading-none">
                                  {t('procurement.outsourcingCard.realCostToCompany') || 'Real Cost'}
                                </span>
                                <span className="text-[11px] font-black mt-0.5">
                                  {outsourcingMetrics.realCost > 0 ? `${outsourcingMetrics.realCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L.E.` : '—'}
                                </span>
                              </div>
                            </div>

                            {/* Upload Updated Sheet + Erase Wrong Data Checkbox */}
                            <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 p-1 rounded-xl shadow-xs">
                              <button
                                disabled={isUploadClosed(o)}
                                onClick={(e) => triggerHeaderCostSheetUpload(o, e)}
                                className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg text-[12px] font-bold flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:bg-slate-300 disabled:text-slate-500 disabled:shadow-none disabled:cursor-not-allowed"
                                title="Upload updated Excel cost sheet"
                              >
                                <i className="fa-solid fa-cloud-arrow-up"></i>
                                <span>{t('procurement.outsourcingCard.uploadUpdatedSheet') || 'Upload Updated Sheet'}</span>
                              </button>

                              <label
                                onClick={(e) => e.stopPropagation()}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[9px] font-bold cursor-pointer select-none transition-all ${
                                  Boolean(eraseWrongDataByOrder[o.id])
                                    ? 'bg-rose-50 text-rose-700 border border-rose-200 font-black'
                                    : 'text-slate-500 hover:text-slate-700'
                                }`}
                                title={t('procurement.outsourcingCard.eraseWrongDataHelp') || 'Check this only if the previously uploaded sheet had errors and needs to be replaced. Leave unchecked to keep history and add an extra monthly sheet.'}
                              >
                                <input
                                  type="checkbox"
                                  checked={Boolean(eraseWrongDataByOrder[o.id])}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setEraseWrongDataByOrder(prev => ({ ...prev, [o.id]: checked }));
                                  }}
                                  className="rounded border-slate-300 text-rose-600 focus:ring-rose-500 h-3.5 w-3.5 cursor-pointer"
                                />
                                <span>{t('procurement.outsourcingCard.eraseWrongData') || 'Erase the current wrong uploaded data'}</span>
                              </label>
                            </div>

                            {/* View & Download Sheet */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              {targetItem?.costSheetFile && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    const link = document.createElement('a');
                                    link.href = targetItem.costSheetFile!;
                                    link.download = targetItem.costSheetFileName || `CostSheet-${o.internalOrderNumber || o.customerReferenceNumber}.xlsx`;
                                    document.body.appendChild(link);
                                    link.click();
                                    document.body.removeChild(link);
                                  }}
                                  className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  title="Download current Excel cost sheet"
                                >
                                  <i className="fa-solid fa-file-excel text-emerald-600"></i>
                                  <span>{t('procurement.outsourcingCard.downloadSheet') || 'Download'}</span>
                                </button>
                              )}

                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openCostSheetModal(o);
                                }}
                                className="px-3 py-1.5 rounded-lg text-[11px] font-bold bg-violet-50 border border-violet-200 text-violet-700 hover:bg-violet-100 transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                title="Open interactive spreadsheet viewer"
                              >
                                <i className="fa-solid fa-table-cells text-violet-600"></i>
                                <span>{t('procurement.outsourcingCard.viewSheet') || 'View Sheet'}</span>
                              </button>
                            </div>

                            {/* No RFP Needed Checkbox */}
                            <label
                              onClick={(e) => e.stopPropagation()}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold cursor-pointer select-none transition-all bg-amber-50 border-amber-300 text-amber-900 shadow-xs"
                              title="No RFP needed for outsourcing contract"
                            >
                              <input
                                type="checkbox"
                                checked={isOrderNoRfpBoxTicked(o)}
                                onChange={(e) => handleToggleOrderNoRfp(o.id, e.target.checked)}
                                className="rounded border-slate-300 text-amber-600 focus:ring-amber-500 h-3.5 w-3.5 cursor-pointer"
                              />
                              <span className="flex items-center gap-1 whitespace-nowrap">
                                <i className="fa-solid fa-bolt text-amber-500 text-[9px]"></i>
                                No RFP Needed
                              </span>
                            </label>


                            {/* Sheet History Chips (Current Month Only) */}
                            {objList<any>(targetItem?.costSheets).length >= 1 && (() => {
                              const allSheets = objList<any>(targetItem!.costSheets);
                              const now = new Date();
                              const curMonth = now.getMonth();
                              const curYear = now.getFullYear();

                              // Filter to show ONLY history of cost sheets uploaded/modified in the current calendar month
                              const currentMonthSheets = allSheets.filter(rec => {
                                if (!rec.uploadedAt) return false;
                                const d = new Date(rec.uploadedAt);
                                return !isNaN(d.getTime()) && d.getMonth() === curMonth && d.getFullYear() === curYear;
                              });

                              const curMonthLabel = now.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
                              const latestCurrentMonthIdx = currentMonthSheets.length - 1;
                              const isOnlyOverallSheet = allSheets.length === 1;

                              return (
                                <div className="flex flex-col gap-1.5 bg-slate-50 px-2.5 py-2 rounded-xl border border-slate-200">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-bold text-[11px] text-slate-500 flex items-center gap-1.5">
                                      <i className="fa-solid fa-clock-rotate-left text-slate-400"></i>
                                      {t('procurement.outsourcingCard.sheetHistory') || 'Cost Sheet History'} ({curMonthLabel})
                                    </span>
                                    <span className="text-[10px] font-bold text-slate-400">
                                      Current Month Only
                                    </span>
                                  </div>
                                  {currentMonthSheets.length > 0 ? (
                                    <div className="flex items-start gap-1.5 flex-wrap">
                                      {currentMonthSheets.map((rec, rIdx) => {
                                        const isLatestInMonth = rIdx === latestCurrentMonthIdx;
                                        return (
                                          <div key={rec.id || rIdx} className="flex flex-col items-center gap-0.5">
                                            {isLatestInMonth && (
                                              <span className="text-[10px] font-bold text-emerald-600 leading-none px-1">
                                                ★ Latest
                                              </span>
                                            )}
                                            <button
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                if (rec.fileData) {
                                                  const link = document.createElement('a');
                                                  link.href = rec.fileData;
                                                  link.download = rec.fileName;
                                                  document.body.appendChild(link);
                                                  link.click();
                                                  document.body.removeChild(link);
                                                }
                                              }}
                                              className={`px-2 py-1 rounded-lg font-mono text-[8px] transition-colors flex items-center gap-1 ${
                                                isLatestInMonth
                                                  ? 'bg-emerald-50 border-2 border-emerald-400 text-emerald-800 ring-2 ring-emerald-200 shadow-sm hover:bg-emerald-100'
                                                  : 'bg-white border border-slate-200 hover:border-purple-300 text-purple-700 hover:bg-purple-50'
                                              }`}
                                              title={`Uploaded: ${new Date(rec.uploadedAt).toLocaleDateString()} | ${rec.workingResourceCount || 0} resources, ${rec.realCost || 0} LE. Click to download.`}
                                            >
                                              {isLatestInMonth && <i className="fa-solid fa-file-excel text-emerald-600 text-[8px]"></i>}
                                              {plainText(rec.fileName)} ({new Date(rec.uploadedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})
                                            </button>
                                            {isLatestInMonth && (
                                              <button
                                                disabled={isOnlyOverallSheet}
                                                onClick={async (e) => {
                                                  e.stopPropagation();
                                                  if (isOnlyOverallSheet) return;
                                                  if (!confirm(`Delete this cost sheet record?\n"${rec.fileName}" (${new Date(rec.uploadedAt).toLocaleDateString()})\n\nThe previous sheet's costs will be restored.`)) return;
                                                  try {
                                                    await dataService.deleteCostSheetRecord(o.id, targetItem.id, rec.id);
                                                    await fetchData();
                                                  } catch (err: any) {
                                                    alert((isAr && err.errorAr) || err.message || 'Failed to delete cost sheet record');
                                                  }
                                                }}
                                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold transition-all flex items-center gap-0.5 ${
                                                  isOnlyOverallSheet
                                                    ? 'bg-slate-100 text-slate-300 border border-slate-200 cursor-not-allowed'
                                                    : 'bg-rose-50 border border-rose-300 text-rose-600 hover:bg-rose-100 hover:text-rose-700 cursor-pointer'
                                                }`}
                                                title={isOnlyOverallSheet ? 'Cannot delete the only cost sheet — at least one must remain.' : 'Delete this cost sheet record and restore the previous one'}
                                              >
                                                <i className="fa-solid fa-trash-can text-[7px]"></i>
                                                Delete
                                              </button>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <div className="text-[8px] text-slate-400 italic py-0.5">
                                      No cost sheets uploaded/modified this month ({curMonthLabel})
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        ) : (
                          <>
                            {comps.some(x => Boolean(x.comp.poNumber)) && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const firstPoComp = comps.find(x => Boolean(x.comp.poNumber))?.comp;
                                  if (firstPoComp) handleDownloadPO(o, firstPoComp);
                                }}
                                className="px-4 py-2 rounded-xl text-[11px] font-bold bg-white border border-blue-600 text-blue-600 hover:bg-blue-50 shadow-xs flex items-center gap-2 transition-all"
                                title="Download Supplier Purchase Order (Grouped by Supplier or Per Item)"
                              >
                                <i className="fa-solid fa-file-pdf"></i> {t('procurement.po.downloadPO') || 'Download PO'}
                              </button>
                            )}
                            {readyForPo && allOrderProcurementAwarded && (
                              <button
                                disabled={poBlockedByMargin(o) || !allOrderProcurementAwarded}
                                onClick={async (e) => {
                                  e.stopPropagation();
                                  const po = await dataService.getUniquePoNumber();
                                  setPoNumberInput(po);
                                  const awarded = comps.filter(({ comp: cc }) => cc.status === 'AWARDED');
                                  if (awarded.length > 0) {
                                    const sId = awarded[0].comp.supplierId;
                                    const sameSupplier = awarded.filter(a => a.comp.supplierId === sId);
                                    setMultiComps(sameSupplier);
                                    setSelectedCompIds(sameSupplier.map(m => m.comp.id!));
                                    const contractInfo = deriveOutsourcingContractInfo(sameSupplier);
                                    setContractNumber(contractInfo.contractNumber);
                                    setContractStartDate(contractInfo.contractStartDate);
                                    setActiveAction({ type: 'PO', order: o, item: sameSupplier[0].item, comp: sameSupplier[0].comp });
                                  }
                                }}
                                className={`px-5 py-2.5 rounded-xl text-[12px] font-bold shadow-lg flex items-center gap-2 transition-all ${poBlockedByMargin(o) || !allOrderProcurementAwarded ? 'bg-slate-200 text-slate-400 cursor-not-allowed' : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-100'
                                  }`}
                              >
                                <i className="fa-solid fa-file-invoice"></i> {t('procurement.po.issuePOAll')}
                              </button>
                            )}

                            {/* Cost Sheet / Download / Upload Buttons for standard orders */}
                            {(o.blanketOrder || o.items.some(item => item.costSheetFile || item.costSheetText || item.productionType === 'OUTSOURCING')) && (
                              <div className="flex items-center gap-2 flex-wrap">
                                {o.items.some(item => item.costSheetFile) && (
                                  <button
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const itemWithFile = o.items.find(item => item.costSheetFile);
                                      if (itemWithFile && itemWithFile.costSheetFile) {
                                        const link = document.createElement('a');
                                        link.href = itemWithFile.costSheetFile;
                                        link.download = itemWithFile.costSheetFileName || `CostSheet-${o.internalOrderNumber || o.customerReferenceNumber}.xlsx`;
                                        document.body.appendChild(link);
                                        link.click();
                                        document.body.removeChild(link);
                                      } else {
                                        openCostSheetModal(o);
                                      }
                                    }}
                                    className="px-4 py-2.5 rounded-xl text-[12px] font-bold bg-emerald-600 text-white hover:bg-emerald-700 shadow-md shadow-emerald-100 transition-all flex items-center gap-2 whitespace-nowrap"
                                    title="Download attached Excel cost sheet"
                                  >
                                    <i className="fa-solid fa-file-excel"></i> Download Cost Sheet
                                  </button>
                                )}

                                <button
                                  disabled={isUploadClosed(o)}
                                  onClick={(e) => triggerHeaderCostSheetUpload(o, e)}
                                  className="px-4 py-2.5 rounded-xl text-[12px] font-bold bg-blue-600 text-white hover:bg-blue-700 shadow-md shadow-blue-100 transition-all flex items-center gap-2 whitespace-nowrap disabled:bg-slate-300 disabled:text-slate-500 disabled:shadow-none disabled:cursor-not-allowed"
                                  title="Upload cost sheet"
                                >
                                  <i className="fa-solid fa-file-arrow-up"></i> Upload
                                </button>

                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openCostSheetModal(o);
                                  }}
                                  className="px-5 py-2.5 rounded-xl text-[12px] font-bold bg-violet-600 text-white hover:bg-violet-700 shadow-md shadow-violet-100 transition-all flex items-center gap-2 whitespace-nowrap"
                                  title="Open interactive cost sheet viewer/editor"
                                >
                                  <i className="fa-solid fa-file-lines"></i> Cost Sheet
                                </button>

                                <label
                                  onClick={(e) => e.stopPropagation()}
                                  className={`inline-flex items-center gap-2 px-3 py-2 rounded-xl border text-[11px] font-bold cursor-pointer select-none transition-all ${
                                    isOrderNoRfpBoxTicked(o)
                                      ? 'bg-amber-50 border-amber-300 text-amber-900 shadow-sm'
                                      : 'bg-slate-50 border-slate-200 text-slate-500 hover:border-slate-300'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    checked={isOrderNoRfpBoxTicked(o)}
                                    onChange={(e) => handleToggleOrderNoRfp(o.id, e.target.checked)}
                                    className="rounded border-slate-300 text-amber-600 focus:ring-amber-500 h-3.5 w-3.5 cursor-pointer"
                                  />
                                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                                    <i className={`fa-solid ${isOrderNoRfpBoxTicked(o) ? 'fa-bolt text-amber-500' : 'fa-paper-plane text-slate-400'} text-[9px]`}></i>
                                    No RFP Needed
                                  </span>
                                </label>
                              </div>
                            )}

                            {poWaitMark}
                          </>
                        )}
                      </div>
                    </div>

                    {/* ── PROJECT ORDERS HISTORY DROPDOWN SUBCARD ── */}
                    {isProjectConsolidated && isHistoryExpanded && (() => {
                      // Collect all cost sheets across all orders in this project
                      const allProjectSheetsMap = new Map<string, CostSheetRecord>();
                      groupOrders.forEach(ord => {
                        (ord.items || []).forEach(it => {
                          objList<CostSheetRecord>(it.costSheets).forEach(cs => {
                            const key = cs.id || `${cs.fileName}_${cs.uploadedAt}`;
                            if (!allProjectSheetsMap.has(key)) allProjectSheetsMap.set(key, cs);
                          });
                          if (it.costSheetFile && (!it.costSheets || it.costSheets.length === 0)) {
                            const key = `${it.costSheetFileName || 'sheet'}_${ord.dataEntryTimestamp || ''}`;
                            if (!allProjectSheetsMap.has(key)) {
                              allProjectSheetsMap.set(key, {
                                id: key,
                                fileName: it.costSheetFileName || 'CostSheet.xlsx',
                                uploadedAt: ord.dataEntryTimestamp || ord.orderDate || new Date().toISOString(),
                                fileData: it.costSheetFile,
                                workingResourceCount: it.workingResourceCount,
                                realCost: it.realCost
                              });
                            }
                          }
                        });
                      });
                      const allProjectSheets = Array.from(allProjectSheetsMap.values());

                      return (
                        <div className="p-5 bg-slate-50/95 border-b border-slate-200 animate-in fade-in slide-in-from-top-2 duration-200">
                          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
                            <div className="flex items-center gap-2">
                              <i className="fa-solid fa-layer-group text-blue-600 text-xs"></i>
                              <span className="text-[11px] font-bold text-slate-800">
                                Project Orders History — {group.projectName} ({groupOrders.length} {groupOrders.length === 1 ? 'Order' : 'Orders'})
                              </span>
                            </div>
                            <span className="text-[9px] text-slate-500 font-bold">
                              Showing all orders in this project & cost sheets uploaded during each order's PO month
                            </span>
                          </div>

                          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
                            <div className="grid grid-cols-12 gap-3 px-4 py-2.5 bg-slate-100/80 border-b border-slate-200 text-[11px] font-bold text-slate-600">
                              <div className="col-span-3">Customer PO Number</div>
                              <div className="col-span-2">Internal Order #</div>
                              <div className="col-span-2">Received Date</div>
                              <div className="col-span-5">Cost Sheets Uploaded in PO Month</div>
                            </div>

                            <div className="divide-y divide-slate-100">
                              {groupOrders.map(ord => {
                                const isOrdLatest = ord.id === latestOrder.id;
                                const poDateRaw = ord.orderDate || ord.dataEntryTimestamp;
                                const poDate = poDateRaw ? new Date(poDateRaw) : null;
                                const poValid = Boolean(poDate && !isNaN(poDate.getTime()));
                                const poMonth = poValid && poDate ? poDate.getMonth() : -1;
                                const poYear = poValid && poDate ? poDate.getFullYear() : -1;

                                // Find cost sheets uploaded during the calendar month of this PO
                                const monthSheets = poValid
                                  ? allProjectSheets.filter(cs => {
                                      if (!cs.uploadedAt) return false;
                                      const d = new Date(cs.uploadedAt);
                                      return !isNaN(d.getTime()) && d.getMonth() === poMonth && d.getFullYear() === poYear;
                                    })
                                  : [];

                                return (
                                  <div key={ord.id} className={`grid grid-cols-12 gap-3 px-4 py-3 items-center text-xs transition-all ${isOrdLatest ? 'bg-blue-50/40' : 'hover:bg-slate-50'}`}>
                                    {/* PO Number */}
                                    <div className="col-span-3 flex items-center gap-2 flex-wrap">
                                      <span className="font-mono font-black text-slate-900 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 text-[11px]">
                                        {ord.customerReferenceNumber || '—'}
                                      </span>
                                      {isOrdLatest && (
                                        <span className="text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 px-1.5 py-0.5 rounded leading-none">
                                          ★ Latest
                                        </span>
                                      )}
                                    </div>

                                    {/* Internal Order # */}
                                    <div className="col-span-2 font-mono font-bold text-blue-700 text-[11px]">
                                      {ord.internalOrderNumber || '—'}
                                    </div>

                                    {/* Received Date */}
                                    <div className="col-span-2 text-[11px] font-medium text-slate-700">
                                      {poValid && poDate ? poDate.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
                                    </div>

                                    {/* Cost Sheets Uploaded in PO Month */}
                                    <div className="col-span-5 flex items-center gap-2 flex-wrap">
                                      {monthSheets.length > 0 ? (
                                        monthSheets.map((cs, csIdx) => (
                                          <button
                                            key={cs.id || csIdx}
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              if (cs.fileData) {
                                                const link = document.createElement('a');
                                                link.href = cs.fileData;
                                                link.download = cs.fileName || `CostSheet-${ord.internalOrderNumber || ord.customerReferenceNumber}.xlsx`;
                                                document.body.appendChild(link);
                                                link.click();
                                                document.body.removeChild(link);
                                              }
                                            }}
                                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-black hover:bg-emerald-100 transition-all cursor-pointer shadow-2xs group/btn"
                                            title={`Uploaded: ${new Date(cs.uploadedAt).toLocaleDateString()} | ${cs.workingResourceCount || 0} resources, ${cs.realCost || 0} LE. Click to download.`}
                                          >
                                            <i className="fa-solid fa-file-excel text-emerald-600 group-hover/btn:scale-110 transition-transform"></i>
                                            <span className="truncate max-w-[140px]">{plainText(cs.fileName)}</span>
                                            <span className="text-[8px] text-emerald-700 opacity-80 font-mono">
                                              ({new Date(cs.uploadedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})
                                            </span>
                                            <i className="fa-solid fa-download text-[8px] text-emerald-600 ml-0.5"></i>
                                          </button>
                                        ))
                                      ) : (
                                        <span className="text-[10px] text-slate-400 italic">
                                          No cost sheets uploaded in PO month {poValid && poDate ? `(${poDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' })})` : ''}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Components List */}
                    {isExpanded && (
                    <div className="divide-y divide-slate-100 animate-in fade-in duration-200">
                      {comps.map(({ item: i, comp: c, order: compOrder }) => {
                        const effectiveOrder = compOrder || o;
                        const isContractExpired = (() => {
                          if (activeTab !== 'outsourcing') return false;
                          if (!c.contractStartDate || !c.contractDuration) return false;
                          const endDate = calculateContractEndDate(c.contractStartDate, c.contractDuration);
                          if (!endDate) return false;
                          return endDate.getTime() < new Date().setHours(0, 0, 0, 0);
                        })();

                        const dynamicStatus = (() => {
                          if (isCompNoRfp(effectiveOrder, i, c)) {
                            return 'RUNNING_OUTSOURCING_CONTRACT';
                          }
                          if (c.status === 'RUNNING_OUTSOURCING_CONTRACT' && !isCompNoRfp(effectiveOrder, i, c)) {
                            return 'PENDING_OFFER';
                          }
                          if (activeTab !== 'outsourcing' || !c.contractStartDate || !c.contractDuration) return c.status || '';
                          const today = new Date();
                          today.setHours(0, 0, 0, 0);
                          const start = new Date(c.contractStartDate);
                          start.setHours(0, 0, 0, 0);
                          const end = calculateContractEndDate(c.contractStartDate, c.contractDuration);
                          if (!end) return c.status || '';
                          end.setHours(0, 0, 0, 0);

                          if (today < start) return 'WAITING_CONTRACT_START';
                          if (today >= start && today <= end) return 'RUNNING_CONTRACT';
                          return 'GRACE_PERIOD';
                        })();

                        return (
                          <div key={c.id} className="flex flex-col justify-between p-5 hover:bg-blue-50/30 transition-all group gap-3">
                            <div className="flex gap-4 items-center w-full">
                              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-lg shadow-inner ${
                                dynamicStatus === 'RUNNING_OUTSOURCING_CONTRACT' ? 'bg-purple-50 text-purple-600 border border-purple-200' :
                                dynamicStatus === 'ORDERED' || dynamicStatus === 'RUNNING_CONTRACT' ? 'bg-emerald-50 text-emerald-600' :
                                dynamicStatus === 'WAITING_CONTRACT_START' ? 'bg-purple-50 text-purple-600' :
                                dynamicStatus === 'AWARDED' ? 'bg-amber-50 text-amber-600' :
                                dynamicStatus === 'GRACE_PERIOD' ? 'bg-rose-50 text-rose-600' : 'bg-white text-blue-500 shadow-sm'
                                }`}>
                                <i className={`fa-solid ${
                                  dynamicStatus === 'RUNNING_OUTSOURCING_CONTRACT' ? 'fa-handshake-angle' :
                                  dynamicStatus === 'ORDERED' || dynamicStatus === 'RUNNING_CONTRACT' ? 'fa-truck-fast' :
                                  dynamicStatus === 'WAITING_CONTRACT_START' ? 'fa-calendar-check' :
                                  dynamicStatus === 'AWARDED' ? 'fa-file-signature' :
                                  dynamicStatus === 'GRACE_PERIOD' ? 'fa-hourglass-end' : 'fa-diagram-project'
                                }`}></i>
                              </div>
                              <div className="min-w-0 break-words">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="text-[12px] font-bold text-blue-600 font-mono">{plainText(c.componentNumber)}</span>
                                  {isProjectConsolidated && groupOrders.length > 1 && (
                                    <span className="text-[9px] font-black text-slate-700 bg-slate-200/80 px-2 py-0.5 rounded border border-slate-300 font-mono" title="Customer PO Reference">
                                      PO: {effectiveOrder.customerReferenceNumber || effectiveOrder.internalOrderNumber}
                                    </span>
                                  )}
                                  {c.supplierPartNumber && <span className="text-[12px] font-bold text-amber-600 font-mono border border-amber-200 bg-amber-50 px-1 rounded">MFR P/N: {plainText(c.supplierPartNumber)}</span>}
                                  {dynamicStatus !== 'RUNNING_OUTSOURCING_CONTRACT' && (
                                    <span className={`px-2 py-0.5 text-[11px] font-bold rounded ${
                                      dynamicStatus === 'ORDERED' || dynamicStatus === 'RUNNING_CONTRACT' ? 'bg-emerald-600 text-white' :
                                      dynamicStatus === 'WAITING_CONTRACT_START' ? 'bg-purple-600 text-white' :
                                      dynamicStatus === 'AWARDED' ? 'bg-amber-600 text-white' :
                                      dynamicStatus === 'GRACE_PERIOD' ? 'bg-rose-600 text-white' : 'bg-slate-900 text-white'
                                    }`}>{(() => { const w = dynamicStatus.replace(/_/g, ' ').toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1); })()}</span>
                                  )}
                                  {plainText(c.poNumber) && (
                                    <span className="text-[11px] font-bold text-blue-700 border border-blue-200 bg-blue-50 px-2 py-0.5 rounded font-mono ml-1" title="Issued Supplier PO Number">
                                      <i className="fa-solid fa-file-invoice mr-1"></i>{plainText(c.poNumber)}
                                    </span>
                                  )}
                                  {plainText(c.poNumber) && c.supplierId && !['NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'CANCELLED'].includes(c.status || '') && ( // t260
                                    <SupplierScheduleButton supplierId={c.supplierId} poNumber={plainText(c.poNumber)} name={`${plainText(c.poNumber)} - ${plainText(c.supplierName)}`} testid={`proc-schedule-${c.id}`} />
                                  )}
                                  {plainText(c.rfpId) && ['RFP_SENT', 'AWARDED'].includes(c.status || '') && (
                                    <span className="text-[11px] font-bold text-blue-600 border border-blue-200 bg-blue-50 px-2 rounded ml-1" title="RFP Batch Group">
                                      BATCH: {plainText(c.rfpId).substring(0, 6)}
                                    </span>
                                  )}
                                  {c.cancellationReason && c.status === 'PENDING_OFFER' && (
                                    <span className="text-[11px] font-bold text-rose-700 border border-rose-200 bg-rose-50 px-2 py-0.5 rounded ml-1" title={`PO Cancelled: ${c.cancellationReason}`}>
                                      <i className="fa-solid fa-ban mr-1"></i>
                                      PO CANCELLED {c.cancelledPoNumber ? `(${c.cancelledPoNumber})` : ''}
                                    </span>
                                  )}
                                  {c.isExtension && (
                                    <span className="text-[11px] font-bold text-purple-700 border border-purple-200 bg-purple-50 px-2 py-0.5 rounded ml-1" title={`Order Extension (Original PO Qty: ${c.originalPoQuantity || 'N/A'}). ${c.extensionReason || ''}`}>
                                      <i className="fa-solid fa-code-branch mr-1"></i>
                                      PO EXTENDED {c.originalPoQuantity ? `(ORIG: ${c.originalPoQuantity})` : ''}
                                    </span>
                                  )}
                                  {c.splitFromExtensionPo && (
                                    <span className="text-[11px] font-bold text-indigo-700 border border-indigo-200 bg-indigo-50 px-2 py-0.5 rounded ml-1" title={`Split from extended PO ${plainText(c.splitFromExtensionPo)} remainder to reprocure. ${c.splitReason || ''}`}>
                                      <i className="fa-solid fa-arrows-split-up-and-left mr-1"></i>
                                      REMAINDER FROM {plainText(c.splitFromExtensionPo)}
                                    </span>
                                  )}
                                  {c.revertReason && c.status === 'AWARDED' && (
                                    <span className="text-[11px] font-bold text-amber-700 border border-amber-200 bg-amber-50 px-2 py-0.5 rounded ml-1" title={`Reverted from PO: ${c.revertReason}`}>
                                      <i className="fa-solid fa-rotate-left mr-1"></i>
                                      REVERTED FROM PO {c.revertedPoNumber ? `(${c.revertedPoNumber})` : ''}
                                    </span>
                                  )}
                                  {activeTab === 'outsourcing' && (c.status === 'PENDING_OFFER' || c.status === 'RUNNING_OUTSOURCING_CONTRACT' || isCompNoRfp(effectiveOrder, i, c)) && (
                                    <label
                                      onClick={(e) => e.stopPropagation()}
                                      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[11px] font-bold cursor-pointer transition-all ${
                                        isCompNoRfp(effectiveOrder, i, c)
                                          ? 'bg-amber-50 border-amber-200 text-amber-800'
                                          : 'bg-slate-50 border-slate-200 text-slate-400 hover:border-slate-300'
                                      }`}
                                      title="No RFP needed for outsourcing contract"
                                    >
                                      <input
                                        type="checkbox"
                                        checked={isCompNoRfp(effectiveOrder, i, c)}
                                        onChange={(e) => handleToggleCompNoRfp(effectiveOrder.id, i.id, c.id || '', e.target.checked)}
                                        className="rounded border-slate-300 text-amber-600 focus:ring-amber-500 h-3 w-3 cursor-pointer"
                                      />
                                      <span>No RFP Needed</span>
                                    </label>
                                  )}
                                </div>
                                <div className="font-black text-slate-800 text-base tracking-tight break-words">
                                  {plainText(c.description)}
                                  {c.contractStartDate && (
                                    <span className="ml-3 text-[11px] font-bold text-purple-600">
                                      <i className="fa-solid fa-calendar-check mr-1"></i>{t('procurement.component.start')}: {new Date(c.contractStartDate).toLocaleDateString()}
                                      {c.contractStartDate && c.contractDuration && (() => {
                                        const endDate = calculateContractEndDate(c.contractStartDate, c.contractDuration);
                                        return endDate ? (
                                          <span className="text-emerald-600 ml-2">
                                            • {t('procurement.component.end')}: {endDate.toLocaleDateString()} ✓
                                          </span>
                                        ) : null;
                                      })()}
                                      {c.contractDuration && (
                                        <span className="text-blue-600 ml-2">
                                          • {t('procurement.rfp.duration')}: {plainText(c.contractDuration)}
                                        </span>
                                      )}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 font-bold mt-1 flex flex-wrap gap-x-2 gap-y-1">
                                  <span>{t('procurement.component.item')}: {plainText(i.orderNumber)}</span>
                                  <span>•</span>
                                  <span>{t('procurement.component.orderedQty')}: {plainText(c.quantity)} {plainText(c.unit)}</span>
                                  {(c.workingResourceCount || i.workingResourceCount) ? (
                                    <>
                                      <span>•</span>
                                      <span className="text-emerald-700 font-black">
                                        <i className="fa-solid fa-users mr-1"></i>
                                        {plainText(c.workingResourceCount || i.workingResourceCount)} Resources
                                      </span>
                                    </>
                                  ) : null}
                                  {(c.realCost || i.realCost) ? (
                                    <>
                                      <span>•</span>
                                      <span className="text-blue-700 font-black">
                                        <i className="fa-solid fa-coins mr-1"></i>
                                        {(c.realCost || i.realCost || 0).toLocaleString()} L.E. Real Cost
                                      </span>
                                    </>
                                  ) : (
                                    c.unitCost ? (
                                      <>
                                        <span>•</span>
                                        <span>{t('procurement.component.cost')}: {(c.unitCost || 0).toLocaleString()} L.E.</span>
                                      </>
                                    ) : null
                                  )}
                                  {c.receivedQty !== undefined && c.receivedQty > 0 && (
                                    <>
                                      <span className="text-emerald-600 font-black">• {t('procurement.component.received')}: {plainText(c.receivedQty)}</span>
                                      <span className="text-amber-600 font-black">• {t('procurement.component.left')}: {Math.max(0, (c.quantity || 0) - c.receivedQty)}</span>
                                    </>
                                  )}
                                  {c.supplierId && (
                                    <span className="text-blue-600">
                                      • {t('procurement.component.supplier')}: {formatSupplierName(suppliers.find(s => s.id === c.supplierId)) || plainText(c.supplierName) || t('procurement.component.unknown')}
                                    </span>
                                  )}
                                </div>
                                <CompThreshold component={c} config={config} />
                              </div>
                            </div>
                            {isContractExpired ? (
                              <div className="flex flex-col items-end gap-2 mt-4 pt-4 border-t border-slate-100 w-full">
                                <div className="text-[12px] font-bold text-rose-600 bg-rose-50 px-3 py-1.5 rounded-lg border border-rose-200">
                                  <i className="fa-solid fa-triangle-exclamation mr-1.5"></i>{t('procurement.component.contractExpired')}
                                </div>
                                <button
                                  onClick={() => setActiveAction({ type: 'REVIVE_CONTRACT', order: o, item: i, comp: c })}
                                  className="px-5 py-2.5 bg-emerald-600 text-white rounded-lg text-[12px] font-bold shadow-lg hover:bg-emerald-700 transition-all flex items-center gap-2 mt-2"
                                >
                                  <i className="fa-solid fa-heart-pulse"></i> {t('procurement.actions.reviveContract')}
                                </button>
                              </div>
                            ) : (
                              <>
                                <div className="flex items-center gap-2 flex-wrap">
                                  <div className="flex items-center">
                                    {c.status === 'RFP_SENT' && (
                                      <button
                                        onClick={() => setActiveAction({ type: 'RESET', order: o, item: i, comp: c })}
                                        className="p-3 text-slate-300 hover:text-rose-500 transition-colors opacity-0 group-hover:opacity-100"
                                        title="Resend RFP / Reset Component Sourcing"
                                      >
                                        <i className="fa-solid fa-rotate-left"></i>
                                      </button>
                                    )}

                                    <button
                                      onClick={() => openHistory(c)}
                                      className="p-3 text-slate-300 hover:text-blue-500 transition-colors opacity-0 group-hover:opacity-100"
                                      title="View Price History"
                                    >
                                      <i className="fa-solid fa-clock-rotate-left"></i>
                                    </button>
                                    <button
                                      onClick={() => {
                                        const entries = o.items
                                          .filter(item => item.productionType === 'OUTSOURCING')
                                          .map(item => ({
                                            itemId: item.id,
                                            orderNumber: item.orderNumber,
                                            description: item.description,
                                            costSheetText: item.costSheetText || '',
                                            costSheetFileName: item.costSheetFileName
                                          }));
                                        openCostSheetModal(o);
                                      }}
                                      className="p-3 text-slate-300 hover:text-violet-600 transition-colors opacity-0 group-hover:opacity-100"
                                      title="Open editable cost sheet for this order"
                                    >
                                      <i className="fa-solid fa-file-lines"></i>
                                    </button>
                                  </div>

                                   {/* When isCompNoRfp is true, Send RFP and Award Tender are completely bypassed */}
                                   {(c.status === 'PENDING_OFFER' || c.status === 'RUNNING_OUTSOURCING_CONTRACT') && !isCompNoRfp(o, i, c) && (
                                     <div className="flex items-center gap-2 flex-wrap">
                                       <button onClick={() => {
                                         setActiveAction({ type: 'RFP', order: o, item: i, comp: c });
                                         setRfpSelection(asList<string>(c.rfpSupplierIds));
                                         // Auto-select other components with the same rfpId if it exists
                                         const sameRfpIds = c.rfpId ? comps.filter(x => x.comp.rfpId === c.rfpId).map(x => x.comp.id!) : [c.id!];
                                         setRfpCompSelection(sameRfpIds);
                                       }}
                                         className="px-4 py-2 rounded-lg text-[11px] font-bold shadow-sm transition-all bg-slate-900 text-white hover:bg-black"
                                       >{t('procurement.rfp.sendRfp')}</button>
                                     </div>
                                   )}

                                   {/* If outsourcing with No RFP Needed */}
                                   {isCompNoRfp(o, i, c) && (
                                    <div className="flex items-center gap-2 flex-wrap">
                                      {(c.costSheetFile || i.costSheetFile) && (
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            const file = c.costSheetFile || i.costSheetFile;
                                            const fileName = c.costSheetFileName || i.costSheetFileName || 'CostSheet.xlsx';
                                            const link = document.createElement('a');
                                            link.href = file!;
                                            link.download = fileName;
                                            document.body.appendChild(link);
                                            link.click();
                                            document.body.removeChild(link);
                                          }}
                                          className="px-3 py-1.5 bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 rounded-lg text-[11px] font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                                          title="Download attached Excel cost sheet"
                                        >
                                          <i className="fa-solid fa-file-excel text-emerald-600"></i>
                                          <span>{t('procurement.outsourcingCard.downloadSheet') || 'Download'}</span>
                                        </button>
                                      )}
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          openCostSheetModal(o);
                                        }}
                                        className="px-3 py-1.5 bg-violet-50 border border-violet-200 text-violet-700 hover:bg-violet-100 rounded-lg text-[11px] font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
                                        title="Open spreadsheet viewer"
                                      >
                                        <i className="fa-solid fa-table-cells text-violet-600"></i>
                                        <span>{t('procurement.outsourcingCard.viewSheet') || 'View Sheet'}</span>
                                      </button>
                                    </div>
                                  )}
                                  {c.status === 'RFP_SENT' && (
                                    <div className="flex items-center gap-3">
                                      <button
                                        onClick={() => handleDownloadExistingRfp(o, c, comps)}
                                        className="px-3 py-1.5 bg-white border border-slate-900 text-slate-900 rounded-lg text-[11px] font-bold shadow-sm hover:bg-slate-50 transition-all flex items-center gap-1.5"
                                      >
                                        <i className="fa-solid fa-file-pdf"></i> {t('procurement.rfp.downloadRfp')}
                                      </button>
                                      <button onClick={() => {
                                        const sameRfp = comps.filter(x => x.comp.status === 'RFP_SENT' && c.rfpId && x.comp.rfpId === c.rfpId);
                                        const displayComps = sameRfp.length > 0 ? sameRfp : [comps.find(x => x.comp.id === c.id)!];
                                        setMultiComps(displayComps);
                                        setSelectedCompIds(displayComps.map(x => x.comp.id!));
                                        setActiveAction({ type: 'AWARD', order: o, item: i, comp: c });
                                        const initialRfpSuppliers = asList<string>(c.rfpSupplierIds || (sameRfp.length > 0 ? sameRfp.find(x => x.comp.rfpSupplierIds?.length)?.comp.rfpSupplierIds : []));
                                        setAwardSupplierId(c.supplierId || (initialRfpSuppliers?.length === 1 ? initialRfpSuppliers[0] : ''));
                                        setAwardCosts(Object.fromEntries(displayComps.map(x => [x.comp.id!, (x.comp.unitCost || 0).toString()])));
                                        setAwardTaxPercent(String(taxPctOrDefault(c.taxPercent))); // ERP-PODOC-VAT0: a part stored at 0 percent is offered 0
                                      }}
                                        className="px-4 py-2 bg-amber-600 text-white rounded-lg text-[11px] font-bold shadow-sm hover:bg-amber-700 transition-all"
                                      >{t('procurement.rfp.awardTender')}</button>
                                    </div>
                                  )}
                                  {c.status === 'AWARDED' && !isCompNoRfp(o, i, c) && (
                                    <div className="flex flex-col items-end gap-1.5">
                                      <div className="flex items-center gap-2">
                                        {!allOrderProcurementAwarded && (
                                          <span className="text-[11px] font-bold text-slate-400 mr-2">{t('procurement.actions.allMustBeAwarded')}</span>
                                        )}

                                        {allOrderProcurementAwarded && (
                                          <button
                                            disabled={poBlockedByMargin(o) || !allOrderProcurementAwarded}
                                            onClick={async () => {
                                              const po = await dataService.getUniquePoNumber();
                                              setPoNumberInput(po);
                                              const sameAwardGroup = comps.filter(x =>
                                                x.comp.status === 'AWARDED' &&
                                                x.comp.supplierId === c.supplierId &&
                                                (c.awardId ? x.comp.awardId === c.awardId : true)
                                              );
                                              setMultiComps(sameAwardGroup);
                                              const existingAwardPo = comps.find(x => x.comp.supplierId === c.supplierId && c.awardId && x.comp.awardId === c.awardId && x.comp.poNumber && ['ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(x.comp.status))?.comp.poNumber;
                                              if (plainText(existingAwardPo)) setPoNumberInput(plainText(existingAwardPo));
                                              setSelectedCompIds(sameAwardGroup.length > 0 ? sameAwardGroup.map(x => x.comp.id!) : [c.id!]);
                                              const contractInfo = deriveOutsourcingContractInfo(sameAwardGroup);
                                              setContractNumber(contractInfo.contractNumber);
                                              setContractStartDate(contractInfo.contractStartDate);
                                              setActiveAction({ type: 'PO', order: o, item: i, comp: c });
                                            }}
                                            className={`px-4 py-2 rounded-lg text-[11px] font-bold shadow-sm transition-all ${poBlockedByMargin(o) || !allOrderProcurementAwarded ? 'bg-slate-200 text-slate-400 cursor-not-allowed grayscale' : 'bg-blue-600 text-white hover:bg-blue-700'}`}
                                          >
                                            Issue PO
                                          </button>
                                        )}

                                        <button
                                          onClick={() => {
                                            setActiveAction({ type: 'REVERT_TO_PENDING', order: o, item: i, comp: c });
                                          }}
                                          disabled={isActionLoading != null}
                                          className="px-3 py-2 rounded-lg text-[11px] font-bold shadow-sm transition-all bg-orange-500 text-white hover:bg-orange-600 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed"
                                          title="Reset this award and return to PENDING_OFFER status"
                                        >
                                          Reset Award
                                        </button>
                                      </div>
                                      {poBlockedByMargin(o) && (
                                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-500 animate-pulse">
                                          <i className="fa-solid fa-triangle-exclamation"></i>
                                          {t('procurement.actions.financialBreach')}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                  {['ORDERED', 'RECEIVED', 'STOCKED', 'RESERVED'].includes(c.status || '') && (
                                    <div className="flex flex-wrap items-center gap-2">
                                      {c.poNumber && (
                                        <button
                                          onClick={() => handleDownloadPO(o, c)}
                                          className="px-3 py-1.5 bg-white border border-blue-600 text-blue-600 rounded-lg text-[11px] font-bold shadow-sm hover:bg-blue-50 transition-all flex items-center gap-1.5"
                                        >
                                          <i className="fa-solid fa-file-pdf"></i> {t('procurement.po.downloadPO')}
                                        </button>
                                      )}
                                      <button
                                        onClick={() => {
                                          // Find all components sharing this PO number and sendPoId
                                          const samePoBatch = comps.filter(x =>
                                            x.comp.poNumber === c.poNumber &&
                                            ['ORDERED', 'RECEIVED', 'STOCKED', 'RESERVED'].includes(x.comp.status || '') &&
                                            (c.sendPoId ? x.comp.sendPoId === c.sendPoId : true)
                                          );
                                          setMultiComps(samePoBatch.length > 0 ? samePoBatch : [{ item: i, comp: c, order: o }]);
                                          setSelectedCompIds(samePoBatch.length > 0 ? samePoBatch.map(m => m.comp.id!) : [c.id!]);
                                          setResetReason('');
                                          setActiveAction({ type: 'CANCEL_PO_BATCH', order: o, item: i, comp: c });
                                        }}
                                        disabled={isActionLoading != null}
                                        className="px-3 py-1.5 bg-rose-600 text-white rounded-lg text-[11px] font-bold shadow-sm hover:bg-rose-700 transition-all flex items-center gap-1.5"
                                      >
                                        <i className="fa-solid fa-ban"></i> {t('procurement.actions.cancelOrder')}
                                      </button>
                                      <button
                                        onClick={() => {
                                          setResetReason('');
                                          setActiveAction({ type: 'REVERT_PO', order: o, item: i, comp: c });
                                        }}
                                        disabled={isActionLoading != null}
                                        className="px-3 py-1.5 bg-amber-500 text-white rounded-lg text-[11px] font-bold shadow-sm hover:bg-amber-600 transition-all flex items-center gap-1.5"
                                        title="Revert this PO back to AWARDED status"
                                      >
                                        <i className="fa-solid fa-rotate-left"></i> {t('procurement.actions.revertToAward')}
                                      </button>
                                      {c.status === 'ORDERED' && (
                                        <span className="text-[12px] font-bold text-emerald-600 tracking-[0.15em] px-2 animate-pulse">
                                          <i className="fa-solid fa-truck-fast mr-1"></i>{t('procurement.component.inTransit')}
                                        </span>
                                      )}
                                      {['RECEIVED', 'STOCKED'].includes(c.status) && (
                                        <span className="text-[12px] font-bold text-emerald-700 tracking-[0.15em] px-2.5 py-1 bg-emerald-50 border border-emerald-200 rounded-lg">
                                          <i className="fa-solid fa-check-double mr-1"></i>{t('procurement.component.received', 'Received')}
                                        </span>
                                      )}
                                      {c.status === 'RESERVED' && (
                                        <span className="text-[12px] font-bold text-purple-700 tracking-[0.15em] px-2.5 py-1 bg-purple-50 border border-purple-200 rounded-lg">
                                          <i className="fa-solid fa-boxes-stacked mr-1"></i>{t('procurement.component.reserved', 'Reserved')}
                                        </span>
                                      )}
                                    </div>
                                  )}
                                  {c.status === 'WAITING_CONTRACT_START' && (
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        onClick={() => handleDownloadPO(o, c)}
                                        className="px-3 py-1.5 bg-white border border-purple-600 text-purple-600 rounded-lg text-[11px] font-bold shadow-sm hover:bg-purple-50 transition-all flex items-center gap-1.5"
                                      >
                                        <i className="fa-solid fa-file-pdf"></i> Download PO
                                      </button>
                                      <button
                                        onClick={() => {
                                          const samePoBatch = comps.filter(x =>
                                            x.comp.poNumber === c.poNumber &&
                                            x.comp.status === 'WAITING_CONTRACT_START' &&
                                            (c.sendPoId ? x.comp.sendPoId === c.sendPoId : true)
                                          );
                                          setMultiComps(samePoBatch);
                                          setSelectedCompIds(samePoBatch.map(m => m.comp.id!));
                                          setResetReason('');
                                          setActiveAction({ type: 'CANCEL_PO_BATCH', order: o, item: i, comp: c });
                                        }}
                                        disabled={isActionLoading != null}
                                        className="px-3 py-1.5 bg-rose-600 text-white rounded-lg text-[11px] font-bold shadow-sm hover:bg-rose-700 transition-all flex items-center gap-1.5"
                                      >
                                        <i className="fa-solid fa-ban"></i> Cancel Order
                                      </button>
                                      <button
                                        onClick={() => {
                                          setResetReason('');
                                          setActiveAction({ type: 'REVERT_PO', order: o, item: i, comp: c });
                                        }}
                                        disabled={isActionLoading != null}
                                        className="px-3 py-1.5 bg-amber-500 text-white rounded-lg text-[11px] font-bold shadow-sm hover:bg-amber-600 transition-all flex items-center gap-1.5"
                                        title="Revert this PO back to AWARDED status"
                                      >
                                        <i className="fa-solid fa-rotate-left"></i> Revert to Award
                                      </button>
                                    </div>
                                  )}
                                  {['WAITING_CONTRACT_START', 'RUNNING_CONTRACT', 'RECEIVED', 'RESERVED', 'IN_MANUFACTURING', 'MANUFACTURED'].includes(c.status || '') && activeTab === 'outsourcing' && (
                                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100 w-full justify-end">
                                      <button
                                        onClick={() => {
                                          setReplacementModalInfo({ order: o, item: i, comp: c });
                                          setReplacementRequestMode('REPLACE');
                                          setReplacementStartDate(new Date().toISOString().split('T')[0]);
                                          setReplacementReason('');
                                          setReplacementCommittedPayment('');
                                          setReplacementNewMonthlyRate('');
                                          setReplacementAddedResourceQty('1');
                                          setReplacementAddResourcePayment('');
                                          setReplacementPostponePayment('');
                                          setReplacementDateError('');
                                          setReplacementOptionError('');
                                        }}
                                        className="px-3 py-1.5 bg-violet-100 border border-violet-100 text-violet-700 rounded-lg text-[11px] font-bold shadow-sm hover:bg-violet-200 hover:border-violet-200 transition-all flex items-center gap-1.5"
                                        title="Request Resource Replacement"
                                      >
                                        <i className="fa-solid fa-users-arrows"></i> {t('procurement.actions.resourceReplacement')}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    )}
                  </div>
                );
              })}
              {((activeTab === 'outsourcing' ? filteredOutsourcingGroups : filteredPurchaseGroups).length === 0) && (
                <div className="p-24 text-center text-slate-300 italic text-xs font-bold flex flex-col items-center gap-4">
                  <i className={`fa-solid ${searchTerm ? 'fa-magnifying-glass' : (activeTab === 'outsourcing' ? 'fa-handshake-angle' : 'fa-clipboard-check')} text-5xl opacity-10`}></i>
                  {searchTerm ? (
                    <>
                      <span className="text-slate-400 not-italic font-bold">No orders found matching "{searchTerm}"</span>
                      <button
                        onClick={() => setSearchTerm('')}
                        className="mt-2 px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl text-[10px] font-black not-italic normal-case transition-colors flex items-center gap-1.5"
                      >
                        <i className="fa-solid fa-xmark"></i> Clear Search Filter
                      </button>
                    </>
                  ) : (
                    activeTab === 'outsourcing' ? t('procurement.actions.noActive') : t('procurement.actions.pipelineEmpty')
                  )}
                </div>
              )}
            </div>
          </div>

          {
            activeAction && (
              <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-md z-[200] flex items-center justify-center p-3 sm:p-6 overflow-hidden">
                <div className="bg-white rounded-3xl shadow-2xl w-full max-w-xl max-h-[88vh] flex flex-col border border-slate-100 animate-in zoom-in-95 duration-300 overflow-hidden">
                  <div className="flex-shrink-0 flex items-center justify-between p-6 pb-4 border-b border-slate-100">
                    <div className="flex items-center gap-4">
                      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shadow-inner ${activeAction.type === 'RFP' ? 'bg-blue-50 text-blue-600' :
                        activeAction.type === 'AWARD' ? 'bg-amber-50 text-amber-600' :
                          activeAction.type === 'RESET' || activeAction.type === 'ORDER_ROLLBACK' ? 'bg-rose-50 text-rose-600' :
                            activeAction.type === 'REVIVE_CONTRACT' ? 'bg-emerald-50 text-emerald-600' : 'bg-emerald-50 text-emerald-600'
                        }`}>
                        <i className={`fa-solid ${activeAction.type === 'RFP' ? 'fa-paper-plane' :
                          activeAction.type === 'AWARD' ? 'fa-award' :
                            activeAction.type === 'RESET' ? 'fa-rotate-left' :
                              activeAction.type === 'ORDER_ROLLBACK' ? 'fa-file-export fa-flip-horizontal' :
                                activeAction.type === 'REVIVE_CONTRACT' ? 'fa-heart-pulse' : 'fa-file-invoice'
                          }`}></i>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-slate-800">
                          {activeAction.type === 'RFP' ? 'Issue Request for Proposals' :
                            activeAction.type === 'AWARD' ? 'Commercial Award Selection' :
                              activeAction.type === 'RESET' ? 'Reset Sourcing Cycle' :
                                activeAction.type === 'ORDER_ROLLBACK' ? 'Order Workflow Rollback' :
                                  activeAction.type === 'REVIVE_CONTRACT' ? 'Revive Expired Contract' : 'Confirm Purchase Order'}
                        </h3>
                        <p className="text-[12px] font-bold text-slate-400">
                          {activeAction.type === 'ORDER_ROLLBACK' ? `${t('procurement.rollback.revertingToLogged')}: ${activeAction.order.internalOrderNumber}` : `${t('procurement.rfp.component')}: ${plainText(activeAction.comp?.description)}`}
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={closeModal}
                      className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors shrink-0"
                      title={t('common.close') || 'Close'}
                    >
                      <i className="fa-solid fa-xmark text-sm"></i>
                    </button>
                  </div>

                  <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-6 space-y-6">
                    {activeAction.type === 'RFP' && (
                      <>
                        <div className="space-y-3">
                          <div className="flex justify-between items-end mb-2">
                            <div>
                              <label className="text-[12px] font-bold text-slate-500 ml-1">{t('procurement.rfp.componentsInRfp')}</label>
                              <p className="text-[11px] text-slate-400 font-bold ml-1 -mt-1">{t('procurement.rfp.componentsInRfpHint')}</p>
                            </div>
                          </div>
                          <div className="border border-slate-100 rounded-2xl p-2 max-h-48 overflow-y-auto custom-scrollbar space-y-1">
                            {activeAction.order.items
                              .filter(ci => {
                                // Filter items by current tab's productionType
                                if (activeTab === 'outsourcing') return ci.productionType === 'OUTSOURCING';
                                if (activeTab === 'purchases') return ci.productionType !== 'OUTSOURCING';
                                return true; // 'history' tab
                              })
                              .flatMap(ci => (ci.components || []).filter(cc =>
                                cc.source === 'PROCUREMENT' &&
                                (['PENDING_OFFER', 'RFP_SENT', 'RUNNING_OUTSOURCING_CONTRACT'].includes(cc.status || ''))
                              )).map(comp => (
                                <label key={comp.id} className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${rfpCompSelection.includes(comp.id || '') ? 'bg-blue-600 text-white border-blue-700 shadow-md' : 'bg-slate-50 border-slate-100 hover:border-slate-300'}`}>
                                  <input
                                    type="checkbox"
                                    className="hidden"
                                    checked={rfpCompSelection.includes(comp.id || '')}
                                    onChange={(e) => {
                                      if (e.target.checked) setRfpCompSelection(prev => [...prev, comp.id || '']);
                                      else setRfpCompSelection(prev => prev.filter(id => id !== comp.id));
                                    }}
                                  />
                                  <div className={`w-5 h-5 rounded-full border-2 flex items-center justify-center transition-all ${rfpCompSelection.includes(comp.id || '') ? 'bg-white border-white text-blue-600' : 'bg-white border-slate-200'}`}>
                                    {rfpCompSelection.includes(comp.id || '') && <i className="fa-solid fa-check text-[10px]"></i>}
                                  </div>
                                  <div className="flex-1">
                                    <div className={`text-xs font-black ${rfpCompSelection.includes(comp.id || '') ? 'text-white' : 'text-slate-800'}`}>{plainText(comp.description)}</div>
                                    <div className={`text-[11px] font-bold ${rfpCompSelection.includes(comp.id || '') ? 'text-blue-100' : 'text-slate-400'}`}>
                                      Qty: {plainText(comp.quantity)} {plainText(comp.unit)} | {(() => { const w = plainText(comp.status).replace(/_/g, ' ').toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1); })()}
                                    </div>
                                  </div>
                                </label>
                              ))}
                          </div>
                        </div>

                        <div className="pt-2">
                          <button
                            onClick={handleDownloadRfp}
                            disabled={isDownloadingRfp || rfpCompSelection.length === 0}
                            className="w-full py-3 bg-blue-50 text-blue-700 border border-blue-200 rounded-2xl font-bold text-[12px] shadow-sm hover:bg-blue-600 hover:text-white hover:border-blue-600 transition-all flex items-center justify-center gap-2 group"
                          >
                            {isDownloadingRfp ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-file-pdf text-rose-500 group-hover:text-white"></i>}
                            {isDownloadingRfp ? t('procurement.rfp.generatingRfpDoc') : t('procurement.rfp.downloadVendorRfp')}
                          </button>
                          {rfpCompSelection.length === 0 && <p className="text-center text-[11px] text-rose-500 font-bold mt-1">{t('procurement.rfp.selectAtLeastOne')}</p>}
                        </div>

                        <div className="space-y-2 pt-3 border-t border-slate-100">
                          <div className="flex items-center justify-between">
                            <div>
                              <label className="text-[12px] font-bold text-slate-500 ml-1">{t('procurement.rfp.selectTargetSuppliers')}</label>
                              <span className="text-[10px] font-bold text-blue-600 ml-2">({rfpSelection.length} {isAr ? 'محدد' : 'selected'})</span>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setRfpSelection(suppliers.map(s => s.id!).filter(Boolean))}
                                className="text-[11px] font-bold text-blue-600 hover:text-blue-800"
                              >
                                {isAr ? 'تحديد الكل' : 'Select All'}
                              </button>
                              <span className="text-slate-300 text-xs">|</span>
                              <button
                                type="button"
                                onClick={() => setRfpSelection([])}
                                className="text-[11px] font-bold text-slate-400 hover:text-slate-600"
                              >
                                {isAr ? 'إلغاء التحديد' : 'Clear'}
                              </button>
                            </div>
                          </div>

                          {suppliers.length > 5 && (
                            <div className="relative">
                              <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                              <input
                                type="text"
                                placeholder={isAr ? 'بحث باسم المورد...' : 'Search supplier name...'}
                                value={rfpSupplierSearch}
                                onChange={e => setRfpSupplierSearch(e.target.value)}
                                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:border-blue-500 outline-none transition-all"
                              />
                            </div>
                          )}

                          <div className="border border-slate-200 rounded-xl max-h-48 overflow-y-auto divide-y divide-slate-100 bg-white custom-scrollbar shadow-inner">
                            {suppliers
                              .filter(s => !rfpSupplierSearch.trim() || (s.name || '').toLowerCase().includes(rfpSupplierSearch.trim().toLowerCase()))
                              .map(s => {
                                const isSelected = rfpSelection.includes(s.id!);
                                return (
                                  <label
                                    key={s.id}
                                    className={`flex items-center gap-2.5 px-3.5 py-2 cursor-pointer transition-colors select-none ${
                                      isSelected ? 'bg-blue-50/80 text-blue-900 font-bold' : 'hover:bg-slate-50 text-slate-700 font-medium'
                                    }`}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={isSelected}
                                      onChange={() => {
                                        setRfpSelection(prev =>
                                          prev.includes(s.id!) ? prev.filter(x => x !== s.id) : [...prev, s.id!]
                                        );
                                      }}
                                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                    />
                                    <span className="text-xs truncate flex-1">{formatSupplierName(s)}</span>
                                  </label>
                                );
                              })}
                            {suppliers.filter(s => !rfpSupplierSearch.trim() || (s.name || '').toLowerCase().includes(rfpSupplierSearch.trim().toLowerCase())).length === 0 && (
                              <div className="p-4 text-center text-xs text-slate-400 font-medium">
                                {t('procurement.award.noVendorsFound')}
                              </div>
                            )}
                          </div>
                        </div>
                      </>
                    )}

                    {activeAction.type === 'AWARD' && activeAction.comp && (
                      <>
                        <div className="p-5 bg-slate-50 rounded-2xl border border-slate-100 flex justify-between items-center mb-4">
                          <div>
                            <div className="text-[12px] font-bold text-slate-400">{t('procurement.award.totalQuantity')}</div>
                            <div className="text-xl font-black text-slate-800">
                              {selectedCompIds.length > 0 ? multiComps.filter(m => selectedCompIds.includes(m.comp.id!)).reduce((sum, m) => sum + numOf(m.comp.quantity), 0) : plainText(activeAction.comp.quantity)}
                              <span className="text-xs font-bold text-slate-400 ml-1">{plainText(activeAction.comp.unit)}</span>
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[12px] font-bold text-slate-400">{t('procurement.award.sourcingCode')}</div>
                            <div className="font-mono text-xs font-bold text-blue-600">{plainText(activeAction.comp.componentNumber)}</div>
                          </div>
                        </div>

                        {multiComps.length > 0 && (
                          <div className="space-y-3 mb-4">
                            <label className="text-[12px] font-bold text-slate-500 ml-1">{t('procurement.award.matchingComponents')}</label>
                            <div className="grid grid-cols-1 gap-2 max-h-60 overflow-y-auto p-1 custom-scrollbar">
                              {multiComps.map(({ comp: mc, item: mi }) => {
                                const isSelected = selectedCompIds.includes(mc.id!);
                                return (
                                  <div
                                    key={mc.id}
                                    className={`p-3 rounded-2xl border transition-all ${isSelected ? 'bg-amber-50 border-amber-200 shadow-sm' : 'bg-white border-slate-100'}`}
                                  >
                                    <div className="flex items-center justify-between mb-2">
                                      <div className="flex flex-col cursor-pointer flex-1" onClick={() => setSelectedCompIds(prev => prev.includes(mc.id!) ? prev.filter(x => x !== mc.id) : [...prev, mc.id!])}>
                                        <span className="text-[12px] font-bold text-slate-700">{plainText(mc.description)}</span>
                                        <span className="text-[9px] font-bold text-slate-400">Qty: {plainText(mc.quantity)} • Item: {plainText(mi.orderNumber)}</span>
                                      </div>
                                      <button onClick={() => setSelectedCompIds(prev => prev.includes(mc.id!) ? prev.filter(x => x !== mc.id) : [...prev, mc.id!])} className="p-2">
                                        {isSelected ? <i className="fa-solid fa-circle-check text-amber-500 text-lg"></i> : <i className="fa-regular fa-circle text-slate-300 text-lg"></i>}
                                      </button>
                                    </div>
                                    {isSelected && (
                                      <div className="mt-2 pt-2 border-t border-amber-200/50 flex items-center justify-between animate-in slide-in-from-top-2">
                                        <span className="text-[12px] font-bold text-amber-700">{t('procurement.award.pricePerUnit')} {plainText(mc.unit) || t('procurement.component.item')}</span>
                                        <div className="flex items-center gap-2">
                                          <input
                                            type="number" step="any" min="0" placeholder="0.00"
                                            className="w-24 px-3 py-1.5 bg-white border border-amber-200 rounded-xl font-black text-amber-900 text-right text-sm outline-none focus:border-amber-400 transition-all"
                                            value={awardCosts[mc.id!] || ''}
                                            onChange={e => setAwardCosts(prev => ({ ...prev, [mc.id!]: e.target.value }))}
                                          />
                                          <span className="text-[9px] font-black text-amber-600">L.E.</span>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="space-y-4">
                          <div className="space-y-2">
                            <div className="flex items-center justify-between">
                              <label className="text-[12px] font-bold text-slate-500 ml-1">
                                {t('procurement.award.awardVendor')}
                              </label>
                              <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                                isFilteredByRfp
                                  ? 'bg-blue-50 text-blue-700 border border-blue-200'
                                  : 'bg-slate-100 text-slate-600 border border-slate-200'
                              }`}>
                                <i className={`fa-solid ${isFilteredByRfp ? 'fa-filter' : 'fa-list'} mr-1 text-[8px]`}></i>
                                {isFilteredByRfp ? t('procurement.award.rfpVendorsOnly') : t('procurement.award.allVendorsFallback')}
                              </span>
                            </div>

                            {/* Vendor selection compact listbox */}
                            {awardSuppliersList.length > 5 && (
                              <div className="relative">
                                <i className="fa-solid fa-magnifying-glass absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                                <input
                                  type="text"
                                  placeholder={isAr ? 'بحث باسم المورد...' : 'Search vendor name...'}
                                  value={awardSupplierSearch}
                                  onChange={e => setAwardSupplierSearch(e.target.value)}
                                  className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:bg-white focus:border-blue-500 outline-none transition-all"
                                />
                              </div>
                            )}

                            {awardSuppliersList.length > 0 ? (
                              <div className="border border-slate-200 rounded-xl max-h-40 overflow-y-auto divide-y divide-slate-100 bg-white custom-scrollbar shadow-inner">
                                {awardSuppliersList
                                  .filter(s => !awardSupplierSearch.trim() || (s.name || '').toLowerCase().includes(awardSupplierSearch.trim().toLowerCase()))
                                  .map(s => {
                                    const isSelected = awardSupplierId === s.id;
                                    return (
                                      <label
                                        key={s.id}
                                        onClick={() => setAwardSupplierId(s.id || '')}
                                        className={`flex items-center justify-between px-3.5 py-2 cursor-pointer transition-colors select-none ${
                                          isSelected
                                            ? 'bg-emerald-50 text-emerald-950 font-bold'
                                            : 'hover:bg-slate-50 text-slate-700 font-medium'
                                        }`}
                                      >
                                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                          <input
                                            type="radio"
                                            name="award_vendor_selection"
                                            checked={isSelected}
                                            onChange={() => setAwardSupplierId(s.id || '')}
                                            className="w-4 h-4 text-emerald-600 border-slate-300 focus:ring-emerald-500 cursor-pointer"
                                          />
                                          <span className="text-xs truncate">{formatSupplierName(s)}</span>
                                        </div>
                                        {isSelected && (
                                          <i className="fa-solid fa-circle-check text-emerald-600 text-sm ml-2 shrink-0"></i>
                                        )}
                                      </label>
                                    );
                                  })}
                                {awardSuppliersList.filter(s => !awardSupplierSearch.trim() || (s.name || '').toLowerCase().includes(awardSupplierSearch.trim().toLowerCase())).length === 0 && (
                                  <div className="p-3 text-center text-xs text-slate-400 font-medium">
                                    {t('procurement.award.noVendorsFound')}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-bold text-center">
                                {t('procurement.award.noVendorsFound')}
                              </div>
                            )}

                            {/* Dropdown for quick access / fallback */}
                            <div className="pt-1">
                              <select
                                className="w-full p-2.5 bg-white border border-slate-200 rounded-xl font-bold text-xs text-slate-700 outline-none focus:border-blue-500 transition-all"
                                value={awardSupplierId}
                                onChange={e => setAwardSupplierId(e.target.value)}
                              >
                                <option value="">{t('procurement.award.selectVendor')}</option>
                                {awardSuppliersList.map(s => (
                                  <option key={s.id} value={s.id}>
                                    {formatSupplierName(s)}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-4">
                            <div className="space-y-1.5">
                              <label className="text-[12px] font-bold text-slate-500 ml-1">{t('procurement.award.globalTaxPercent')}</label>
                              <input
                                type="number" step="any"
                                className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl font-black text-xl outline-none focus:bg-white focus:border-blue-500 transition-all"
                                value={awardTaxPercent} onChange={e => setAwardTaxPercent(e.target.value)}
                              />
                            </div>
                          </div>

                          <div className="p-6 bg-slate-900 rounded-[2rem] text-white space-y-4 mt-6">
                            <div className="flex justify-between items-center opacity-60">
                              <span className="text-[12px] font-bold">{t('procurement.award.totalExclTax')}</span>
                              <span className="font-bold">{awardCalculations.totalExclTax.toLocaleString()} L.E.</span>
                            </div>
                            <div className="flex justify-between items-center text-amber-400">
                              <span className="text-[12px] font-bold">{t('procurement.award.taxAmount')} ({awardTaxPercent}%)</span>
                              <span className="font-bold">{awardCalculations.taxAmount.toLocaleString()} L.E.</span>
                            </div>
                            <div className="h-px bg-white/10 my-2"></div>
                            <div className="flex justify-between items-center">
                              <span className="text-xs font-bold text-blue-400">{t('procurement.award.totalInclTax')}</span>
                              <span className="text-2xl font-black">{awardCalculations.totalInclTax.toLocaleString()} <span className="text-xs opacity-40">L.E.</span></span>
                            </div>
                          </div>
                        </div>
                      </>
                    )}

                    {activeAction.type === 'PO' && (
                      <div className="space-y-6">
                        <div className="p-5 bg-blue-50 rounded-2xl border border-blue-100 flex justify-between items-center">
                          <div>
                            <div className="text-[12px] font-bold text-blue-400">{t('procurement.po.targetSupplier')}</div>
                            <div className="text-lg font-bold text-blue-900">
                              {formatSupplierName(suppliers.find(s => s.id === (multiComps[0]?.comp.supplierId || activeAction.comp?.supplierId))) || 'Unknown Supplier'}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[12px] font-bold text-blue-400">{t('procurement.po.orderRef')}</div>
                            <div className="font-mono text-xs font-bold text-blue-600">{activeAction.order.internalOrderNumber}</div>
                          </div>
                        </div>

                        <div className="space-y-3">
                          <label className="text-[12px] font-bold text-slate-500 ml-1">{t('procurement.po.includeInPO')}</label>
                          <div className="grid grid-cols-1 gap-2 max-h-60 overflow-y-auto p-1 custom-scrollbar">
                            {multiComps.map(({ item: mi, comp: mc }) => (
                              <button
                                key={mc.id}
                                onClick={() => setSelectedCompIds(prev => prev.includes(mc.id!) ? prev.filter(x => x !== mc.id) : [...prev, mc.id!])}
                                className={`p-4 rounded-2xl border text-left transition-all flex items-center justify-between ${selectedCompIds.includes(mc.id!) ? 'bg-blue-600 text-white border-blue-700 shadow-lg' : 'bg-slate-50 text-slate-700 border-slate-100 hover:border-blue-200'}`}
                              >
                                <div className="flex flex-col">
                                  <span className="text-[12px] font-bold opacity-70">{plainText(mc.componentNumber)}</span>
                                  <span className="text-xs font-bold">{plainText(mc.description)}</span>
                                  <span className="text-[9px] font-bold opacity-60">Qty: {plainText(mc.quantity)} • Item: {plainText(mi.orderNumber)}</span>
                                </div>
                                {selectedCompIds.includes(mc.id!) && <i className="fa-solid fa-circle-check"></i>}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-2">
                          <label className="text-[12px] font-bold text-slate-500 ml-1">{t('procurement.po.systemPOId')}</label>
                          <input
                            className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl font-bold text-2xl text-blue-600 outline-none focus:bg-white focus:border-blue-500 transition-all"
                            value={poNumberInput} onChange={e => setPoNumberInput(e.target.value)}
                          />
                        </div>

                        {multiComps.some(({ item: mi, comp: mc }) => selectedCompIds.includes(mc.id!) && mi.productionType === 'OUTSOURCING') && (
                          <div className="space-y-3 p-4 bg-purple-50 rounded-2xl border border-purple-100">
                            <label className="text-[12px] font-bold text-purple-600 ml-1">{t('procurement.po.contractServiceNumber')}</label>
                            <input
                              className="w-full p-4 bg-slate-100 border-2 border-purple-200 rounded-2xl font-bold text-purple-600 outline-none cursor-not-allowed transition-all"
                              placeholder={t('procurement.po.contractNumberReadOnly')}
                              value={contractNumber}
                              readOnly
                            />
                            <div className="text-[11px] text-purple-500 mt-1">{t('procurement.po.contractNumberHint')}</div>
                            <label className="text-[12px] font-bold text-purple-600 ml-1 mt-4">{t('procurement.po.contractStartDate')}</label>
                            <input
                              type="date"
                              min={!allowPastContractStart ? today : undefined}
                              className={`w-full p-4 bg-white border-2 rounded-2xl font-black text-purple-600 outline-none transition-all ${isContractStartDateInvalid ? 'border-red-500 bg-red-50' : 'border-purple-200 focus:border-purple-500'}`}
                              value={contractStartDate}
                              onChange={e => setContractStartDate(e.target.value)}
                            />
                            {isContractStartDateInvalid && (
                              <div className="text-[12px] text-red-600 font-bold mt-2">
                                {t('procurement.po.pastDatesProhibited')}
                              </div>
                            )}
                            <label className="flex items-center gap-2 text-[12px] font-bold text-purple-600">
                              <input
                                type="checkbox"
                                checked={allowPastContractStart}
                                onChange={e => setAllowPastContractStart(e.target.checked)}
                                className="w-4 h-4 rounded border-purple-300 text-purple-600 focus:ring-purple-500"
                              />
                              {t('procurement.po.allowPastStart')}
                            </label>
                          </div>
                        )}
                      </div>
                    )}

                    {activeAction.type === 'CANCEL_PO_BATCH' && (
                      <div className="space-y-6">
                        {poExtensionData?.hasReceivedOrPaid ? (
                          /* CASE 2: Order Amendment / Extension Required */
                          <div className="space-y-6">
                            <div className="p-6 bg-purple-50 rounded-3xl border border-purple-200 flex justify-between items-center shadow-xs">
                              <div>
                                <div className="text-[12px] font-bold text-purple-600 flex items-center gap-1.5">
                                  <i className="fa-solid fa-code-branch text-purple-600"></i>
                                  {t('procurement.cancelPO.extensionTitle')}
                                </div>
                                <div className="text-xl font-bold text-purple-950 mt-0.5">
                                  {plainText(activeAction.comp?.poNumber) || 'N/A'}
                                </div>
                                <div className="text-[11px] font-bold text-purple-700 mt-1 max-w-md">
                                  {t('procurement.cancelPO.extensionSubtitle')}
                                </div>
                              </div>
                              <div className="text-right flex flex-col items-end gap-1.5">
                                <span className={`px-2.5 py-1 text-[11px] font-bold rounded-lg ${
                                  poExtensionData.subcase === 'SUBCASE_2_1'
                                    ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                                    : poExtensionData.subcase === 'SUBCASE_2_2'
                                    ? 'bg-indigo-100 text-indigo-800 border border-indigo-300'
                                    : 'bg-amber-100 text-amber-800 border border-amber-300'
                                }`}>
                                  {poExtensionData.subcase === 'SUBCASE_2_1'
                                    ? t('procurement.cancelPO.subcase21Badge')
                                    : poExtensionData.subcase === 'SUBCASE_2_2'
                                    ? t('procurement.cancelPO.subcase22Badge')
                                    : t('procurement.cancelPO.subcaseUnderpaidBadge')}
                                </span>
                                <span className="text-[10px] font-black text-purple-600">
                                  {selectedCompIds.length} {t('procurement.cancelPO.affectedComponents')}
                                </span>
                              </div>
                            </div>

                            {/* Subcase diagnostic callout */}
                            <div className={`p-4 rounded-2xl border flex items-start gap-3 ${
                              poExtensionData.subcase === 'SUBCASE_2_1'
                                ? 'bg-emerald-50/80 border-emerald-200 text-emerald-950'
                                : poExtensionData.subcase === 'SUBCASE_2_2'
                                ? 'bg-indigo-50/80 border-indigo-200 text-indigo-950'
                                : 'bg-amber-50/80 border-amber-200 text-amber-950'
                            }`}>
                              <div className={`w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 text-sm ${
                                poExtensionData.subcase === 'SUBCASE_2_1'
                                  ? 'bg-emerald-100 text-emerald-700'
                                  : poExtensionData.subcase === 'SUBCASE_2_2'
                                  ? 'bg-indigo-100 text-indigo-700'
                                  : 'bg-amber-100 text-amber-700'
                              }`}>
                                <i className={`fa-solid ${
                                  poExtensionData.subcase === 'SUBCASE_2_1'
                                    ? 'fa-circle-check'
                                    : poExtensionData.subcase === 'SUBCASE_2_2'
                                    ? 'fa-hand-holding-dollar'
                                    : 'fa-triangle-exclamation'
                                }`}></i>
                              </div>
                              <div className="flex-1">
                                <div className="text-[12px] font-bold mb-0.5">
                                  {poExtensionData.subcase === 'SUBCASE_2_1'
                                    ? t('procurement.cancelPO.subcase21Badge')
                                    : poExtensionData.subcase === 'SUBCASE_2_2'
                                    ? t('procurement.cancelPO.subcase22Badge')
                                    : t('procurement.cancelPO.subcaseUnderpaidBadge')}
                                </div>
                                <p className="text-[11px] font-bold leading-relaxed">
                                  {poExtensionData.subcase === 'SUBCASE_2_1'
                                    ? t('procurement.cancelPO.subcase21Desc')
                                    : poExtensionData.subcase === 'SUBCASE_2_2'
                                    ? t('procurement.cancelPO.subcase22Desc')
                                    : t('procurement.cancelPO.subcaseUnderpaidDesc')}
                                </p>
                              </div>
                            </div>

                            {/* KPI Metrics Summary */}
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                              <div className="p-3 bg-slate-50 border border-slate-200 rounded-2xl">
                                <div className="text-[11px] font-bold text-slate-400">{t('procurement.cancelPO.orderedQty')}</div>
                                <div className="text-base font-black text-slate-800 mt-0.5">{poExtensionData.totalOrderedQty}</div>
                              </div>
                              <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-2xl">
                                <div className="text-[11px] font-bold text-emerald-600">{t('procurement.cancelPO.receivedQty')}</div>
                                <div className="text-base font-black text-emerald-800 mt-0.5">{poExtensionData.totalReceivedQty}</div>
                              </div>
                              <div className="p-3 bg-purple-50 border border-purple-200 rounded-2xl">
                                <div className="text-[11px] font-bold text-purple-600">{t('procurement.cancelPO.newPoQty')}</div>
                                <div className="text-base font-black text-purple-900 mt-0.5">{poExtensionData.totalNewPoQty}</div>
                              </div>
                              <div className="p-3 bg-blue-50 border border-blue-200 rounded-2xl">
                                <div className="text-[11px] font-bold text-blue-600">{t('procurement.cancelPO.reprocureQty')}</div>
                                <div className="text-base font-black text-blue-900 mt-0.5">{poExtensionData.totalLeftoverQty}</div>
                              </div>
                            </div>

                            {/* Awaiting receipt banner if applicable */}
                            {poExtensionData.totalAwaitingReceipt > 0 && (
                              <div className="p-3.5 bg-indigo-50 border border-indigo-200 rounded-2xl flex items-center justify-between text-indigo-900">
                                <div className="flex items-center gap-2">
                                  <i className="fa-solid fa-boxes-packing text-indigo-600"></i>
                                  <span className="text-[11px] font-bold">
                                    {t('procurement.cancelPO.awaitingReceiptQty')}: {poExtensionData.totalAwaitingReceipt} units already paid for
                                  </span>
                                </div>
                                <span className="text-[10px] font-bold text-indigo-600 bg-white/80 px-2 py-0.5 rounded-md border border-indigo-200">
                                  Tracked in Stock Reception & Finance
                                </span>
                              </div>
                            )}

                            {/* Detailed Items Breakdown Table */}
                            <div className="space-y-2">
                              <label className="text-[12px] font-bold text-slate-500 ml-1">{t('procurement.cancelPO.affectedComponents')}</label>
                              <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-2xs max-h-48 custom-scrollbar">
                                <table className="w-full text-left border-collapse">
                                  <thead>
                                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-500">
                                      <th className="p-2.5">Component</th>
                                      <th className="p-2.5 text-center">{t('procurement.cancelPO.orderedQty')}</th>
                                      <th className="p-2.5 text-center">{t('procurement.cancelPO.receivedQty')}</th>
                                      <th className="p-2.5 text-center">{t('procurement.cancelPO.paidUnits')}</th>
                                      <th className="p-2.5 text-center text-purple-700 bg-purple-50/50">{t('procurement.cancelPO.newPoQty')}</th>
                                      <th className="p-2.5 text-center text-blue-700">{t('procurement.cancelPO.reprocureQty')}</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100 text-[11px] font-bold text-slate-700">
                                    {poExtensionData.itemsBreakdown.map(item => (
                                      <tr key={item.comp.id} className="hover:bg-slate-50/50">
                                        <td className="p-2.5">
                                          <div className="font-bold text-slate-900 text-[12px]">{plainText(item.comp.componentNumber)}</div>
                                          <div className="text-slate-500 text-[10px] truncate max-w-[200px]">{plainText(item.comp.description)}</div>
                                        </td>
                                        <td className="p-2.5 text-center font-mono">{item.ordQty} {plainText(item.comp.unit)}</td>
                                        <td className="p-2.5 text-center font-mono text-emerald-600">{item.recQty}</td>
                                        <td className="p-2.5 text-center font-mono text-indigo-600">{item.paidUnits}</td>
                                        <td className="p-2.5 text-center font-mono font-black text-purple-700 bg-purple-50/30">
                                          {item.newPoQty} {plainText(item.comp.unit)}
                                          {item.awaitingReceipt > 0 && (
                                            <div className="text-[9px] text-indigo-600 font-bold">({item.awaitingReceipt} in transit)</div>
                                          )}
                                        </td>
                                        <td className="p-2.5 text-center font-mono font-black text-blue-600">
                                          {item.leftoverQty > 0 ? `${item.leftoverQty} ${plainText(item.comp.unit)}` : '—'}
                                        </td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            </div>

                            {/* Mandatory Reason for Order Extension */}
                            <div className="p-6 bg-purple-50 rounded-3xl border border-purple-100 space-y-3">
                              <div className="space-y-1.5">
                                <label className="text-[11px] font-bold text-purple-700">
                                  {t('procurement.cancelPO.reasonForExtension', 'Reason for Order Extension / Amendment')}
                                </label>
                                <textarea
                                  className="w-full p-4 bg-white border border-purple-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-purple-100 placeholder:text-slate-300"
                                  placeholder="e.g. Supplier delivered partial goods, adjusting PO to settled/paid amount..."
                                  rows={3}
                                  value={resetReason}
                                  onChange={e => setResetReason(e.target.value)}
                                />
                              </div>
                            </div>
                          </div>
                        ) : (
                          /* CASE 1: Direct Cancellation */
                          <div className="space-y-6">
                            <div className="p-6 bg-rose-50 rounded-3xl border border-rose-100 flex justify-between items-center">
                              <div>
                                <div className="text-[12px] font-bold text-rose-400">{t('procurement.cancelPO.title')}</div>
                                <div className="text-xl font-bold text-rose-900">
                                  {plainText(activeAction.comp?.poNumber) || 'N/A'}
                                </div>
                              </div>
                              <div className="text-right">
                                <div className="text-[12px] font-bold text-rose-400">{t('procurement.cancelPO.affectedComponents')}</div>
                                <div className="text-lg font-black text-rose-600">{selectedCompIds.length}</div>
                              </div>
                            </div>

                            <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start gap-3">
                              <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0 text-sm">
                                <i className="fa-solid fa-check"></i>
                              </div>
                              <div>
                                <div className="text-[12px] font-bold text-emerald-800 mb-1">
                                  Direct Cancellation Permitted
                                </div>
                                <p className="text-[11px] font-bold text-emerald-900 leading-relaxed">
                                  {t('procurement.cancelPO.case1Notice')}
                                </p>
                              </div>
                            </div>

                            <div className="space-y-3">
                              <label className="text-[12px] font-bold text-slate-500 ml-1">{t('procurement.cancelPO.affectedComponents')}</label>
                              <div className="grid grid-cols-1 gap-2 max-h-40 overflow-y-auto p-1 custom-scrollbar">
                                {(multiComps.length > 0 ? multiComps : (activeAction.comp ? [{ comp: activeAction.comp }] : [])).map(({ comp: mc }) => (
                                  <div key={mc.id} className="p-3 bg-white border border-rose-100 rounded-xl flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-lg bg-rose-50 text-rose-600 flex items-center justify-center text-xs">
                                      <i className="fa-solid fa-ban"></i>
                                    </div>
                                    <div className="flex flex-col">
                                      <span className="text-[12px] font-bold text-slate-400">{plainText(mc.componentNumber)}</span>
                                      <span className="text-[11px] font-bold text-slate-700">{plainText(mc.description)}</span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>

                            <div className="p-6 bg-rose-50 rounded-3xl border border-rose-100 space-y-4">
                              <p className="text-[11px] text-rose-800 font-bold leading-relaxed">
                                {t('procurement.cancelPO.strategicRollback')}
                              </p>
                              <div className="space-y-1.5">
                                <label className="text-[11px] font-bold text-rose-400">{t('procurement.cancelPO.reasonForCancellation')}</label>
                                <textarea
                                  className="w-full p-4 bg-white border border-rose-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-rose-100 placeholder:text-slate-300"
                                  placeholder="e.g. Supplier stock issue, project change, incorrect price..."
                                  rows={3}
                                  value={resetReason}
                                  onChange={e => setResetReason(e.target.value)}
                                />
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {activeAction.type === 'REVERT_PO' && (
                      <div className="space-y-6">
                        <div className="p-6 bg-amber-50 rounded-3xl border border-amber-100 flex justify-between items-center">
                          <div>
                            <div className="text-[12px] font-bold text-amber-400">{t('procurement.revertPO.title')}</div>
                            <div className="text-xl font-bold text-amber-900">
                              {plainText(activeAction.comp?.description)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[12px] font-bold text-amber-400">{t('procurement.revertPO.poNumber')}</div>
                            <div className="text-lg font-black text-amber-600">{plainText(activeAction.comp?.poNumber) || 'N/A'}</div>
                          </div>
                        </div>

                        {/* If component has received items, show stock release advisory */}
                        {((activeAction.comp?.receivedQty || 0) > 0 || ['RECEIVED', 'STOCKED', 'RESERVED'].includes(activeAction.comp?.status || '')) && (
                          <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl flex items-start gap-3">
                            <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center flex-shrink-0 text-sm">
                              <i className="fa-solid fa-warehouse"></i>
                            </div>
                            <div>
                              <div className="text-[12px] font-bold text-emerald-800 mb-1">
                                {t('procurement.component.received', 'Received')} Stock Transfer
                              </div>
                              <p className="text-[11px] font-bold text-emerald-900 leading-relaxed">
                                {t('procurement.revertPO.stockReleaseNotice', 'Notice: Any items already received into inventory will lose customer reservation and be transferred to general component stock.')}
                              </p>
                            </div>
                          </div>
                        )}

                        <div className="p-6 bg-amber-50 rounded-3xl border border-amber-100 space-y-4">
                          <p className="text-[11px] text-amber-800 font-bold leading-relaxed">
                            {t('procurement.revertPO.warningRevert')}
                          </p>
                          <p className="text-[10px] text-amber-700 font-bold leading-relaxed">
                            <i className="fa-solid fa-triangle-exclamation mr-2"></i>
                            {t('procurement.revertPO.noteRevert')}
                          </p>
                          <div className="space-y-1.5 pt-2">
                            <label className="text-[11px] font-bold text-amber-700 flex items-center justify-between">
                              <span>{t('procurement.revertPO.reasonForRevert')}</span>
                              <span className="text-[8px] text-amber-500 font-normal">{t('procurement.revertPO.mandatoryReason')}</span>
                            </label>
                            <textarea
                              className="w-full p-4 bg-white border border-amber-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-amber-100 placeholder:text-slate-300"
                              placeholder={t('procurement.revertPO.reasonPlaceholder')}
                              rows={3}
                              value={resetReason}
                              onChange={e => setResetReason(e.target.value)}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {activeAction.type === 'REVERT_TO_PENDING' && (
                      <div className="space-y-6">
                        <div className="p-6 bg-orange-50 rounded-3xl border border-orange-100 flex justify-between items-center">
                          <div>
                            <div className="text-[12px] font-bold text-orange-400">{t('procurement.revertToPending.title')}</div>
                            <div className="text-xl font-bold text-orange-900">
                              {plainText(activeAction.comp?.description)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[12px] font-bold text-orange-400">{t('procurement.revertToPending.componentId')}</div>
                            <div className="font-mono text-sm font-black text-orange-600">{activeAction.comp?.id}</div>
                          </div>
                        </div>

                        <div className="p-6 bg-orange-50 rounded-3xl border border-orange-100 space-y-4">
                          <p className="text-[11px] text-orange-800 font-bold leading-relaxed">
                            {t('procurement.revertToPending.warningPending')}
                          </p>
                          <p className="text-[10px] text-orange-700 font-bold leading-relaxed bg-white border border-orange-200 rounded-2xl p-3">
                            <i className="fa-solid fa-lock mr-2 text-red-600"></i>
                            <strong>Important:</strong> {t('procurement.revertToPending.importantNote')}
                          </p>
                        </div>
                      </div>
                    )}

                    {activeAction.type === 'REVIVE_CONTRACT' && (
                      <div className="space-y-6">
                        <div className="p-6 bg-emerald-50 rounded-3xl border border-emerald-100 flex justify-between items-center">
                          <div>
                            <div className="text-[12px] font-bold text-emerald-500">{t('procurement.revive.title')}</div>
                            <div className="text-xl font-bold text-emerald-900">
                              {plainText(activeAction.comp?.contractNumber) || plainText(activeAction.comp?.componentNumber)}
                            </div>
                          </div>
                          <div className="text-right">
                            <div className="text-[12px] font-bold text-emerald-500">{t('procurement.revive.oldEndDate')}</div>
                            <div className="text-lg font-black text-emerald-600">
                              {activeAction.comp?.contractStartDate && activeAction.comp?.contractDuration
                                ? calculateContractEndDate(activeAction.comp.contractStartDate, activeAction.comp.contractDuration)?.toLocaleDateString()
                                : 'Unknown'}
                            </div>
                          </div>
                        </div>

                        <div className="p-6 bg-amber-50 border border-amber-200 rounded-3xl space-y-2">
                          <p className="text-[12px] text-amber-700 font-bold">
                            <i className="fa-solid fa-circle-info mr-1.5 text-amber-500"></i>
                            {t('procurement.revive.extensionHint')}
                          </p>
                          <p className="text-[10px] text-amber-800 font-medium">
                            {t('procurement.revive.extensionPaymentHint')}
                          </p>
                        </div>

                        <div className="space-y-4 pt-2">
                          <div className="space-y-1.5">
                            <label className="text-[12px] font-bold text-slate-500 ml-1">{t('procurement.revive.reasonForReviving')}</label>
                            <textarea
                              className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl text-sm font-bold outline-none focus:bg-white focus:border-emerald-500 transition-all placeholder:text-slate-300"
                              placeholder="Why is this contract being extended for free?"
                              rows={2}
                              value={reviveReason} onChange={e => setReviveReason(e.target.value)}
                            />
                          </div>

                          <div className="space-y-4 pt-4 border-t border-slate-100">
                            <div className="flex bg-slate-100 p-1 rounded-2xl mb-4">
                              <button
                                onClick={() => setReviveMode('EXTENSION')}
                                className={`flex-1 py-3 rounded-xl text-[12px] font-bold transition-all flex items-center justify-center gap-2 ${reviveMode === 'EXTENSION' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                              >
                                <i className="fa-solid fa-plus-circle"></i> {t('procurement.revive.addExtension')}
                              </button>
                              <button
                                onClick={() => setReviveMode('END_DATE')}
                                className={`flex-1 py-3 rounded-xl text-[12px] font-bold transition-all flex items-center justify-center gap-2 ${reviveMode === 'END_DATE' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                              >
                                <i className="fa-solid fa-calendar-day"></i> {t('procurement.revive.pickEndDate')}
                              </button>
                            </div>

                            {reviveMode === 'EXTENSION' ? (
                              <div className="space-y-1.5 flex flex-col">
                                <label className="text-[12px] font-bold text-slate-500 ml-1">{t('procurement.revive.extensionDuration')}</label>
                                <input
                                  type="number"
                                  className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl text-lg font-black text-emerald-600 outline-none focus:bg-white focus:border-emerald-500 transition-all"
                                  placeholder="e.g. 1"
                                  value={reviveDuration}
                                  onChange={e => setReviveDuration(e.target.value)}
                                />
                                <p className="text-[9px] text-slate-400 font-bold mt-1 ml-1 leading-relaxed">
                                  Original: {plainText(activeAction.comp?.contractDuration)}. <span className="text-emerald-500">New Total: {parseInt(activeAction.comp?.contractDuration || '0') + (parseInt(reviveDuration) || 0)} Months.</span>
                                </p>
                              </div>
                            ) : (
                              <div className="space-y-1.5 flex flex-col">
                                <label className="text-[12px] font-bold text-slate-500 ml-1">{t('procurement.revive.newContractEndDate')}</label>
                                <input
                                  type="date"
                                  className="w-full p-4 bg-slate-50 border-2 border-slate-100 rounded-2xl text-lg font-black text-emerald-600 outline-none focus:bg-white focus:border-emerald-500 transition-all font-mono"
                                  value={reviveEndDate}
                                  onChange={e => setReviveEndDate(e.target.value)}
                                  min={calculateContractEndDate(activeAction.comp?.contractStartDate || '', activeAction.comp?.contractDuration || '')?.toISOString().split('T')[0]}
                                />
                                <p className="text-[11px] text-slate-400 font-bold mt-1 ml-1 leading-relaxed">
                                  Select a date further than {calculateContractEndDate(activeAction.comp?.contractStartDate || '', activeAction.comp?.contractDuration || '')?.toLocaleDateString()}. Duration will be auto-calculated.
                                </p>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {activeAction.type === 'RESET' && (
                      <div className="p-6 bg-rose-50 rounded-3xl border border-rose-100 space-y-4">
                        <p className="text-sm text-rose-800 font-bold leading-relaxed">
                          {t('procurement.reset.warningReset')}
                        </p>
                        <div className="space-y-1.5">
                          <label className="text-[11px] font-bold text-rose-400">{t('procurement.reset.mandatoryReason')}</label>
                          <textarea
                            className="w-full p-4 bg-white border border-rose-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-rose-100"
                            placeholder="e.g. Supplier failed to deliver, pricing expired, correction required..."
                            value={resetReason} onChange={e => setResetReason(e.target.value)}
                          />
                        </div>
                      </div>
                    )}

                    {activeAction.type === 'ORDER_ROLLBACK' && (
                      <div className="space-y-4">
                        <div className="p-5 bg-slate-50 rounded-3xl border border-slate-200 space-y-3">
                          <div className="flex items-center justify-between">
                            <label className="text-[12px] font-bold text-slate-500">
                              {t('procurement.rollback.targetClassification') || 'Target Order Classification in Logged Registry'}
                            </label>
                            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${rollbackIsBlanket ? 'bg-teal-50 text-teal-700 border-teal-200' : 'bg-blue-50 text-blue-700 border-blue-200'}`}>
                              {rollbackIsBlanket ? t('procurement.rollback.blanketOrder') : t('procurement.rollback.standardOrder')}
                            </span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <button
                              type="button"
                              onClick={() => setRollbackIsBlanket(false)}
                              className={`p-3.5 rounded-2xl border-2 text-left transition-all flex flex-col gap-1 cursor-pointer ${
                                !rollbackIsBlanket
                                  ? 'bg-blue-50/80 border-blue-500 text-blue-900 shadow-sm ring-2 ring-blue-500/20'
                                  : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold flex items-center gap-1.5">
                                  <i className="fa-solid fa-box text-blue-600"></i> {t('procurement.rollback.standardOrder')}
                                </span>
                                {!rollbackIsBlanket && <i className="fa-solid fa-circle-check text-blue-600 text-xs"></i>}
                              </div>
                              <span className="text-[9px] font-medium text-slate-500">
                                {t('procurement.rollback.standardOrderDesc')}
                              </span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setRollbackIsBlanket(true)}
                              className={`p-3.5 rounded-2xl border-2 text-left transition-all flex flex-col gap-1 cursor-pointer ${
                                rollbackIsBlanket
                                  ? 'bg-teal-50/80 border-teal-500 text-teal-900 shadow-sm ring-2 ring-teal-500/20'
                                  : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold flex items-center gap-1.5">
                                  <i className="fa-solid fa-layer-group text-teal-600"></i> {t('procurement.rollback.blanketOrder')}
                                </span>
                                {rollbackIsBlanket && <i className="fa-solid fa-circle-check text-teal-600 text-xs"></i>}
                              </div>
                              <span className="text-[9px] font-medium text-slate-500">
                                {t('procurement.rollback.blanketOrderDesc')}
                              </span>
                            </button>
                          </div>
                        </div>

                        <div className="p-6 bg-rose-50 rounded-3xl border border-rose-100 space-y-4">
                          <p className="text-xs text-rose-800 font-bold leading-relaxed">
                            {t('procurement.rollback.warningRollback')}
                          </p>
                          <div className="space-y-1.5">
                            <label className="text-[11px] font-bold text-rose-400">{t('procurement.reset.mandatoryReason')}</label>
                            <textarea
                              className="w-full p-4 bg-white border border-rose-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-rose-100"
                              placeholder="e.g. Order specifications changed, pricing expired, correction required..."
                              value={resetReason} onChange={e => setResetReason(e.target.value)}
                            />
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Pinned Footer */}
                  <div className="flex-shrink-0 p-5 pt-3 border-t border-slate-100 bg-slate-50/70 flex gap-3">
                    <button onClick={closeModal} className="flex-1 py-3.5 bg-white border border-slate-200 text-slate-600 font-bold rounded-xl text-[12px] hover:bg-slate-100 transition-all shadow-xs">{t('procurement.abort')}</button>
                    <button
                      disabled={isCommitProcurementDisabled}
                      onClick={handleExecuteAction}
                      className={`flex-[2] py-3.5 rounded-xl font-bold text-[12px] shadow-md transition-all flex items-center justify-center gap-2 ${
                        isCommitProcurementDisabled
                          ? 'bg-slate-300 text-slate-500 cursor-not-allowed shadow-none'
                          : activeAction?.type === 'CANCEL_PO_BATCH' && poExtensionData?.hasReceivedOrPaid
                          ? 'bg-purple-600 hover:bg-purple-700 text-white shadow-purple-100'
                          : activeAction?.type === 'RESET' || activeAction?.type === 'ORDER_ROLLBACK' || activeAction?.type === 'CANCEL_PO_BATCH'
                          ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-100'
                          : activeAction?.type === 'REVERT_PO' || activeAction?.type === 'REVERT_TO_PENDING'
                          ? 'bg-orange-600 hover:bg-orange-700 text-white shadow-orange-100'
                          : activeAction?.type === 'REVIVE_CONTRACT'
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-emerald-100'
                          : 'bg-blue-600 hover:bg-blue-700 text-white shadow-blue-100'
                      }`}
                    >
                      {isActionLoading ? <i className="fa-solid fa-spinner fa-spin"></i> : activeAction.type === 'CANCEL_PO_BATCH' && poExtensionData?.hasReceivedOrPaid ? <i className="fa-solid fa-code-branch"></i> : <i className="fa-solid fa-check-double"></i>}
                      {activeAction.type === 'RFP' ? t('procurement.rfp.broadcastRfp') :
                       activeAction.type === 'AWARD' ? t('procurement.award.confirmAward') :
                       activeAction.type === 'RESET' ? t('procurement.reset.confirmReset') :
                       activeAction.type === 'ORDER_ROLLBACK' ? t('procurement.rollback.executeRollback') :
                       activeAction.type === 'CANCEL_PO_BATCH' ? (poExtensionData?.hasReceivedOrPaid ? (t('procurement.cancelPO.approveExtension') || 'Approve Order Extension') : (t('procurement.cancelPO.confirmCancellation') || 'Confirm Cancellation')) :
                       activeAction.type === 'REVERT_PO' ? t('procurement.revertPO.confirmRevert') :
                       activeAction.type === 'REVERT_TO_PENDING' ? t('procurement.revertToPending.confirmRevertPending') :
                       activeAction.type === 'REVIVE_CONTRACT' ? t('procurement.revive.reviveContract') :
                       t('procurement.commitProcurement')}
                    </button>
                  </div>
                </div>
              </div>
            )
          }

          {costSheetModalOrder && (
            <div id="cost-sheet-fullscreen-modal" className="fixed inset-0 bg-slate-900/90 backdrop-blur-md z-[200] flex flex-col overflow-hidden">
              <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-700 bg-slate-950 text-white">
                <div>
                  <div className="text-xs text-slate-400">Cost Sheet</div>
                  <div className="text-xl font-black">Order {costSheetModalOrder.internalOrderNumber}</div>
                </div>
                <div className="flex items-center gap-3 flex-wrap">
                  {costSheetWorkbook && (
                    <div className="text-[11px] text-slate-300">Sheet: {costSheetSheetName || 'Sheet1'}</div>
                  )}
                  <button
                    onClick={toggleCostSheetFullscreen}
                    className="px-4 py-2 rounded-2xl border border-slate-700 bg-slate-800 text-sm text-slate-200 hover:bg-slate-700 transition-all"
                  >
                    {costSheetFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                  </button>
                  <button
                    onClick={() => setCostSheetModalOrder(null)}
                    className="px-4 py-2 rounded-2xl border border-slate-700 bg-slate-800 text-sm text-slate-200 hover:bg-slate-700 transition-all"
                  >
                    Close
                  </button>
                </div>
              </div>

              <div className="flex h-full flex-col overflow-hidden">
                <div className="flex-1 overflow-hidden p-6 bg-slate-900">
                  <div className="flex flex-col gap-4 h-full overflow-hidden rounded-3xl bg-white shadow-xl">
                    <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
                      <div>
                        <div className="text-[12px] font-bold text-slate-500">Selected Outsourcing Item</div>
                        <div className="text-sm font-black text-slate-800 mt-1">
                          {plainText(getCurrentCostSheetItem(costSheetModalOrder, costSheetModalSelectedItemId)?.description) || 'No item selected'}
                        </div>
                      </div>
                      {costSheetParseError && (
                        <div className="rounded-3xl bg-rose-50 border border-rose-100 p-3 text-rose-700 text-sm font-bold">
                          {costSheetParseError}
                        </div>
                      )}
                    </div>

                    <div className="flex-1 overflow-auto">
                      {costSheetWorkbook ? (
                        <div className="min-w-full p-5 bg-white">
                          <table className="min-w-full border-separate border-spacing-0">
                            <thead ref={costSheetTheadRef}>
                              <tr className="bg-slate-100">
                                <th ref={costSheetStubRef} className="sticky top-0 left-0 z-50 bg-slate-100 border-r-2 border-black px-3 py-2 text-right text-[11px] font-black text-slate-500">#</th>
                                {Array.from({ length: Math.max(...costSheetCells.map(row => row.length), 0) }, (_, colIndex) => {
                                  const columnNumber = colIndex + costSheetColOffset;
                                  const name = columnNumber < 26
                                    ? String.fromCharCode(65 + columnNumber)
                                    : String.fromCharCode(65 + Math.floor(columnNumber / 26) - 1) + String.fromCharCode(65 + (columnNumber % 26));
                                  return (
                                    <th
                                      key={colIndex}
                                      className="sticky top-0 z-40 border-b-2 border-black bg-slate-100 px-3 py-2 text-left text-[11px] font-black text-slate-500"
                                      style={colIndex + costSheetColOffset === 0
                                        ? { position: 'sticky', left: costSheetFrozenLeft, zIndex: 50 }
                                        : undefined}
                                    >
                                      {name}
                                    </th>
                                  );
                                })}
                              </tr>
                            </thead>
                            <tbody>
                              {costSheetCells.map((row, rowIndex) => {
                                const frozenRowNumber = rowIndex + 1 + costSheetRowOffset;
                                const isFrozenRow = [2, 3, 4].includes(frozenRowNumber);
                                const frozenStickyTop = isFrozenRow ? costSheetFrozenTop + (frozenRowNumber - 2) * COST_SHEET_FROZEN_ROW_HEIGHT : 0;
                                return (
                                <tr key={rowIndex}>
                                  <td
                                    className={`sticky left-0 z-10 bg-slate-100 border-r-2 border-black text-right px-3 text-[11px] font-black text-slate-500 ${isFrozenRow ? 'py-0' : 'py-2'}`}
                                    style={isFrozenRow
                                      ? { position: 'sticky', top: frozenStickyTop, zIndex: 30, height: COST_SHEET_FROZEN_ROW_HEIGHT, lineHeight: `${COST_SHEET_FROZEN_INPUT_HEIGHT}px`, verticalAlign: 'middle' }
                                      : undefined}
                                  >
                                    {rowIndex + 1 + costSheetRowOffset}
                                  </td>
                                  {Array.from({ length: Math.max(...costSheetCells.map(r => r.length), 0) }, (_, colIndex) => {
                                    const cell = row[colIndex] || { address: '', value: '', formula: undefined, isEditable: false };
                                    const displayValue = cell.formula
                                      ? (resolvedCostSheetValues[rowIndex]?.[colIndex]
                                          ?? evaluateCostSheetFormula(cell.formula, costSheetCells, costSheetRowOffset, costSheetColOffset))
                                      : cell.value;
                                    const cellBg = cell.bgColor
                                      ? cell.bgColor
                                      : cell.isEditable
                                        ? '#d1fae5' /* emerald-100 – editable default */
                                        : undefined;
                                    // Calculated cells (driven by a formula) are never editable,
                                    // regardless of their fill color.
                                    const isEditableEffective = cell.isEditable && !cell.formula;
                                    // Freeze header rows 2-4 (top) and column A (left) like identifiers.
                                    const frozenCol = colIndex + costSheetColOffset === 0;
                                    const cellStickyStyle: React.CSSProperties = {};
                                    if (isFrozenRow || frozenCol) {
                                      cellStickyStyle.position = 'sticky';
                                      cellStickyStyle.backgroundColor = cellBg || '#ffffff';
                                      cellStickyStyle.zIndex = isFrozenRow && frozenCol ? 30 : 20;
                                      if (isFrozenRow) cellStickyStyle.top = costSheetFrozenTop + (frozenRowNumber - 2) * COST_SHEET_FROZEN_ROW_HEIGHT;
                                      if (frozenCol) cellStickyStyle.left = costSheetFrozenLeft;
                                    }
                                    if (isFrozenRow) {
                                      cellStickyStyle.height = COST_SHEET_FROZEN_ROW_HEIGHT;
                                      cellStickyStyle.verticalAlign = 'middle';
                                    }
                                    return (
                                      <td
                                        key={colIndex}
                                        className="border-2 border-black p-0"
                                        style={{ backgroundColor: cellBg || 'transparent', ...cellStickyStyle }}
                                      >
                                        <input
                                          readOnly={!isEditableEffective}
                                          value={displayValue === undefined || displayValue === null ? '' : String(displayValue)}
                                          onChange={e => { if (isEditableEffective) updateCostSheetCell(rowIndex, colIndex, e.target.value); }}
                                          className={`w-full min-w-[120px] ${isFrozenRow ? '' : 'h-12'} px-3 text-sm outline-none focus:ring-2 focus:border-sky-500 border-none ${isEditableEffective ? '' : 'cursor-not-allowed'}`}
                                          style={{
                                            backgroundColor: cellBg || 'transparent',
                                            color: cell.fontColor || '#1e293b',
                                            fontWeight: cell.fontBold ? 700 : undefined,
                                            ...(isFrozenRow ? {
                                              display: 'block',
                                              height: COST_SHEET_FROZEN_INPUT_HEIGHT,
                                              minHeight: COST_SHEET_FROZEN_INPUT_HEIGHT,
                                              lineHeight: `${COST_SHEET_FROZEN_INPUT_HEIGHT}px`,
                                              paddingTop: 0,
                                              paddingBottom: 0,
                                              boxSizing: 'border-box',
                                            } : {}),
                                          }}
                                        />
                                      </td>
                                    );
                                  })}
                                </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        <div className="h-full flex items-center justify-center rounded-3xl bg-slate-50 p-10 text-center text-slate-500">
                          <div>
                            <p className="font-black mb-2">No Excel cost sheet attached for this item.</p>
                            <p className="text-sm">Click "Upload Cost Sheet" below to attach one, or upload it in Technical Review.</p>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-col md:flex-row items-center justify-between gap-4 border-t border-slate-200 px-5 py-4 bg-slate-50">
                      <button
                        onClick={() => setCostSheetModalOrder(null)}
                        className="w-full md:w-auto px-6 py-4 text-[12px] font-bold rounded-3xl border border-slate-300 text-slate-700 hover:bg-slate-100 transition-all"
                      >
                        Cancel
                      </button>
                      <div className="flex flex-col md:flex-row items-center gap-3 w-full md:w-auto">
                        {costSheetModalSelectedItemId && (
                          <>
                            <label
                              className={`w-full md:w-auto px-6 py-4 text-[12px] font-bold rounded-3xl transition-all shadow-lg flex items-center justify-center gap-2 ${isCostSheetUploading || isUploadClosed(costSheetModalOrder) ? 'bg-slate-300 text-slate-500 cursor-not-allowed' : 'bg-sky-600 text-white cursor-pointer hover:bg-sky-700 shadow-sky-100'}`}
                              title={getCurrentCostSheetItem(costSheetModalOrder, costSheetModalSelectedItemId)?.costSheetFile ? 'Replace the attached cost sheet with the selected file' : 'Upload a new cost sheet for this item'}
                            >
                              <i className={`fa-solid ${isCostSheetUploading ? 'fa-spinner fa-spin' : 'fa-cloud-arrow-up'}`}></i>
                              {getCurrentCostSheetItem(costSheetModalOrder, costSheetModalSelectedItemId)?.costSheetFile ? 'Replace Cost Sheet' : 'Upload Cost Sheet'}
                              <input
                                ref={costSheetFileInputRef}
                                type="file"
                                accept=".xlsx,.xls,.csv,.pdf,.doc,.docx"
                                className="hidden"
                                disabled={isCostSheetUploading || isUploadClosed(costSheetModalOrder)}
                                onChange={handleCostSheetFileUpload}
                              />
                            </label>
                          </>
                        )}
                        <button
                          disabled={!costSheetWorkbook || !costSheetFileChanged || isCostSheetSaving || isUploadClosed(costSheetModalOrder)}
                          onClick={async () => {
                          if (!costSheetModalOrder || !costSheetModalSelectedItemId || !costSheetWorkbook || !costSheetSheetName) return;
                          setIsCostSheetSaving(true);
                          try {
                            await commitEditedCostSheet();
                            // Refresh the order data so the persisted editable-cell metadata is available
                            const freshOrder = await dataService.getOrderById(costSheetModalOrder.id);
                            setCostSheetModalOrder(freshOrder);
                            // Reload the current item so editable cells are correctly applied
                            const currentItem = freshOrder.items.find(i => i.id === costSheetModalSelectedItemId);
                            if (currentItem) {
                              loadCostSheetItem(currentItem);
                            }
                            await fetchData();
                          } catch (error: any) {
                            alert((isAr && error.errorAr) || error.message || 'Failed to save edited cost sheet');
                          } finally {
                            setIsCostSheetSaving(false);
                          }
                        }}
                        className="w-full md:w-auto px-6 py-4 text-[12px] font-bold rounded-3xl bg-violet-600 text-white hover:bg-violet-700 transition-all shadow-lg disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed"
                      >
                        {isCostSheetSaving ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : <i className="fa-solid fa-save mr-2"></i>}Save Sheet
                      </button>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* --- Resource Replacement Modal --- */}
          {replacementModalInfo && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-[200] flex items-center justify-center p-4">
              <div className="bg-white rounded-[3rem] shadow-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-10 animate-in zoom-in-95 duration-200 border border-slate-100">
                <div className="flex items-center gap-6 mb-8">
                  <div className="w-16 h-16 rounded-3xl bg-violet-50 text-violet-600 flex items-center justify-center text-3xl shadow-inner">
                    <i className="fa-solid fa-users-arrows"></i>
                  </div>
                  <div>
                    <h3 className="text-xl font-bold text-slate-800">{t('procurement.replacement.title')}</h3>
                    <p className="text-[12px] font-bold text-slate-400 mt-1">
                      {plainText(replacementModalInfo.comp.description)}
                    </p>
                  </div>
                </div>

                {/* Contract Information Section */}
                <div className="bg-slate-50 rounded-2xl p-6 mb-6 border border-slate-100">
                  <h4 className="text-[11px] font-bold text-slate-600 mb-4">{t('procurement.replacement.contractInfo')}</h4>
                  <div className="grid grid-cols-2 gap-4 mb-4">
                    <div>
                      <label className="text-[11px] font-bold text-slate-400">{t("procurement.rfp.contractId") || "Contract ID"}</label>
                      <p className="text-sm font-black text-blue-600 mt-1">
                        {plainText(replacementModalInfo.comp.contractNumber) || plainText(replacementModalInfo.comp.componentNumber) || 'N/A'}
                      </p>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-400">{t("procurement.rfp.duration") || "Duration"}</label>
                      <p className="text-sm font-black text-slate-800 mt-1">
                        {plainText(replacementModalInfo.comp.contractDuration) || t('procurement.replacement.notSet')}
                      </p>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[11px] font-bold text-slate-400">Contract Start Date</label>
                      <p className="text-sm font-black text-slate-800 mt-1">
                        {replacementModalInfo.comp.contractStartDate
                          ? new Date(replacementModalInfo.comp.contractStartDate).toLocaleDateString('en-US')
                          : 'Not Set'}
                      </p>
                      <p className={`text-[10px] font-bold mt-1 ${getContractStartStatus().isInPast ? 'text-rose-600' : 'text-emerald-600'}`}>
                        {getContractStartStatus().isInPast
                          ? '✓ ' + t('procurement.replacement.contractAlreadyStarted')
                          : `Starts in ${getContractStartStatus().daysUntilStart} days`}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="space-y-6">
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { value: 'REPLACE', label: 'Replace Resource' },
                      { value: 'ADD_RESOURCE', label: 'Add Resource' },
                      { value: 'POSTPONE', label: 'Postpone Contract' }
                    ].map(tab => (
                      <button
                        key={tab.value}
                        type="button"
                        onClick={() => {
                          setReplacementRequestMode(tab.value as ReplacementRequestMode);
                          setReplacementOptionError('');
                        }}
                        className={`px-4 py-3 rounded-3xl text-[12px] font-bold transition-all ${replacementRequestMode === tab.value ? 'bg-violet-600 text-white shadow-lg' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {replacementOptionError && (
                    <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-rose-700 text-sm font-bold">
                      {replacementOptionError}
                    </div>
                  )}

                  <div>
                    <label className="block text-[12px] font-bold text-slate-400 mb-2">
                      {replacementRequestMode === 'ADD_RESOURCE'
                        ? 'New Resource Start Date'
                        : replacementRequestMode === 'POSTPONE'
                          ? 'Requested Postpone Date'
                          : t('procurement.replacement.newResourceStartDate')}
                    </label>
                    <input
                      type="date"
                      min={replacementModalToday}
                      value={replacementStartDateValue}
                      onChange={e => {
                        const newDate = e.target.value;
                        setReplacementStartDate(newDate);

                        if (newDate) {
                          const contractStart = new Date(replacementModalInfo?.comp.contractStartDate || new Date());
                          const newResourceStart = new Date(newDate);
                          const now = new Date();

                          if (newResourceStart < new Date(replacementModalToday)) {
                            setReplacementDateError('Please choose a date starting from today.');
                          } else if (contractStart < now && newResourceStart < contractStart) {
                            setReplacementDateError('Resource start date cannot be earlier than the contract start date that already began.');
                          } else {
                            setReplacementDateError('');
                          }
                        } else {
                          setReplacementDateError('');
                        }
                      }}
                      className={`w-full border-2 rounded-2xl p-4 text-sm font-bold text-slate-700 outline-none transition-all ${replacementDateError ? 'bg-rose-50 border-rose-300 focus:border-rose-500' : 'bg-slate-50 border-slate-100 focus:border-violet-500 focus:bg-violet-50/30'}`}
                    />
                    {replacementDateError && (
                      <p className="text-rose-600 text-[10px] font-bold mt-2 flex items-center gap-1">
                        <i className="fa-solid fa-exclamation-circle"></i> {replacementDateError}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block text-[12px] font-bold text-slate-400 mb-2">
                      {replacementRequestMode === 'ADD_RESOURCE'
                        ? 'Detailed Reason for Resources Addition'
                        : replacementRequestMode === 'POSTPONE'
                          ? 'Detailed Reason for Postpone'
                          : t('procurement.replacement.reasonForReplacement')}
                    </label>
                    <textarea
                      value={replacementReason}
                      onChange={e => setReplacementReason(e.target.value)}
                      className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl p-4 text-sm font-medium text-slate-700 outline-none focus:border-violet-500 focus:bg-violet-50/30 transition-all custom-scrollbar h-32"
                      placeholder={t('procurement.replacement.reasonPlaceholder')}
                    ></textarea>
                  </div>

                  {replacementRequestMode === 'REPLACE' && (
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-[12px] font-bold text-slate-400 mb-2">Monthly Committed Payment</label>
                        <input
                          type="number"
                          step="0.01"
                          value={replacementCommittedPayment || replacementDefaultMonthlyPayment.toFixed(2)}
                          onChange={e => setReplacementCommittedPayment(e.target.value)}
                          className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl p-4 text-sm font-black text-slate-700 outline-none focus:border-violet-500 focus:bg-violet-50/30 transition-all"
                        />
                        <p className="text-[9px] text-slate-500 mt-2">Auto calculated as total contract cost ÷ contract duration.</p>
                      </div>
                      <div>
                        <label className="block text-[12px] font-bold text-slate-400 mb-2">New Monthly Rate</label>
                        <input
                          type="number"
                          step="0.01"
                          value={replacementNewMonthlyRate || replacementDefaultMonthlyPayment.toFixed(2)}
                          onChange={e => setReplacementNewMonthlyRate(e.target.value)}
                          className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl p-4 text-sm font-black text-slate-700 outline-none focus:border-violet-500 focus:bg-violet-50/30 transition-all"
                        />
                        <p className="text-[9px] text-slate-500 mt-2">Editable monthly rate based on the existing contract cost.</p>
                      </div>
                    </div>
                  )}

                  {replacementRequestMode === 'ADD_RESOURCE' && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="block text-[12px] font-bold text-slate-400 mb-2">Quantity to Add</label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={replacementAddedResourceQty}
                            onChange={e => setReplacementAddedResourceQty(e.target.value)}
                            className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl p-4 text-sm font-black text-slate-700 outline-none focus:border-violet-500 focus:bg-violet-50/30 transition-all"
                          />
                        </div>
                        <div>
                          <label className="block text-[12px] font-bold text-slate-400 mb-2">Payment</label>
                          <input
                            type="number"
                            step="0.01"
                            value={replacementAddResourcePayment || replacementDefaultAddResourcePayment.toFixed(2)}
                            onChange={e => setReplacementAddResourcePayment(e.target.value)}
                            className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl p-4 text-sm font-black text-slate-700 outline-none focus:border-violet-500 focus:bg-violet-50/30 transition-all"
                          />
                        </div>
                      </div>
                      <p className="text-[9px] text-slate-500 mt-1">Payment is auto calculated as ((added resources × unit cost) ÷ (contract duration × remaining days in month)).</p>
                    </div>
                  )}

                  {replacementRequestMode === 'POSTPONE' && (
                    <div>
                      <label className="block text-[12px] font-bold text-slate-400 mb-2">Payment</label>
                      <input
                        type="number"
                        step="0.01"
                        value={replacementPostponePayment || replacementDefaultMonthlyPayment.toFixed(2)}
                        onChange={e => setReplacementPostponePayment(e.target.value)}
                        className="w-full bg-slate-50 border-2 border-slate-100 rounded-2xl p-4 text-sm font-black text-slate-700 outline-none focus:border-violet-500 focus:bg-violet-50/30 transition-all"
                      />
                      <p className="text-[9px] text-slate-500 mt-2">Auto calculated as total contract cost ÷ contract duration.</p>
                    </div>
                  )}

                  {/* Option to update all contract dates if future contract */}
                  {replacementStartDate && !getContractStartStatus().isInPast && (
                    <div className="bg-blue-50 border-2 border-blue-200 rounded-2xl p-4">
                      <label className="flex items-center gap-3 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={updateAllContractDates}
                          onChange={e => setUpdateAllContractDates(e.target.checked)}
                          className="w-5 h-5 accent-blue-600"
                        />
                        <span className="text-[11px] font-bold text-blue-900">
                          Move all contract start dates in this order to {new Date(replacementStartDateValue).toLocaleDateString('en-US')}
                        </span>
                      </label>
                      <p className="text-[9px] text-blue-700 mt-2 ml-8">
                        This will update the contract start date for all related components in this order.
                      </p>
                    </div>
                  )}
                </div>

                <div className="flex gap-3 justify-end mt-10">
                  <button
                    onClick={() => { setReplacementModalInfo(null); setReplacementReason(''); setReplacementStartDate(''); setUpdateAllContractDates(false); setReplacementDateError(''); }}
                    className="px-6 py-3.5 bg-slate-100 text-slate-500 rounded-2xl text-[11px] font-bold hover:bg-slate-200 transition-colors"
                    disabled={isReplacementPdfGenerating}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleReplacementSubmit}
                    disabled={!replacementReason.trim() || !replacementStartDate.trim() || isReplacementPdfGenerating || !!replacementDateError}
                    className="px-8 py-3.5 bg-violet-600 text-white rounded-2xl text-[11px] font-bold hover:bg-violet-700 hover:shadow-lg hover:shadow-violet-600/30 transition-all active:scale-95 disabled:opacity-50 disabled:active:scale-100 flex items-center justify-center min-w-[200px]"
                  >
                    {isReplacementPdfGenerating ? <i className="fa-solid fa-spinner fa-spin"></i> : <><i className="fa-solid fa-file-pdf mr-2"></i> Submit & Extract PDF</>}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* --- Procurement Resolution Modal (in-transit components before rollback) --- */}
          {
            pendingResolutions && !activeAction && (
              <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-[200] flex items-center justify-center p-3 sm:p-6 overflow-hidden">
                <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[88vh] flex flex-col border border-slate-100 animate-in zoom-in-95 duration-200 overflow-hidden">
                  <div className="flex-shrink-0 flex items-center justify-between p-6 pb-4 border-b border-slate-100">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center text-2xl shadow-inner">
                        <i className="fa-solid fa-triangle-exclamation"></i>
                      </div>
                      <div>
                        <h3 className="text-lg font-bold text-slate-800">{t('procurement.resolution.title')}</h3>
                        <p className="text-[12px] font-bold text-slate-400 mt-0.5">
                          {pendingResolutions.length} Component{pendingResolutions.length > 1 ? 's' : ''} in transit — Resolve before rollback
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={closeModal}
                      className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors shrink-0"
                      title={t('common.close') || 'Close'}
                    >
                      <i className="fa-solid fa-xmark text-sm"></i>
                    </button>
                  </div>

                  <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-6 space-y-4">
                    <p className="text-sm text-slate-500 font-medium leading-relaxed">
                      {t('procurement.resolution.resolveMsg')}
                    </p>

                    <div className="space-y-3 pr-1">
                    {pendingResolutions.map(rec => (
                      <div key={rec.compId} className="bg-slate-50 border border-slate-100 rounded-2xl p-5">
                        <div className="flex justify-between items-start mb-3">
                          <div>
                            <div className="font-black text-slate-800 text-sm">{plainText(rec.compDesc)}</div>
                            <div className="text-[12px] font-bold text-slate-400 mt-0.5 flex gap-3">
                              <span>Ref: {plainText(rec.componentNumber) || 'N/A'}</span>
                              <span>Supplier: {plainText(rec.supplierName)}</span>
                              <span>Qty: {plainText(rec.quantity)}</span>
                            </div>
                            <div className={`text-[11px] font-bold px-2 py-0.5 rounded mt-1.5 w-fit border ${rec.status === 'ORDERED' ? 'text-emerald-600 bg-emerald-50 border-emerald-100' : rec.status === 'WAITING_CONTRACT_START' ? 'text-purple-600 bg-purple-50 border-purple-100' : 'text-amber-600 bg-amber-50 border-amber-100'
                              }`}>
                              {t(resolutionStatusKey(rec.status))}
                            </div>
                          </div>
                        </div>
                        <div className={rec.canStock ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-1 gap-2'}>
                          <button
                            onClick={() => setResolutionChoices(prev => ({ ...prev, [rec.compId]: 'CANCEL_PO' }))}
                            className={`px-4 py-3 rounded-xl font-bold text-[12px] border-2 transition-all flex items-center justify-center gap-2 ${resolutionChoices[rec.compId] === 'CANCEL_PO'
                              ? 'bg-rose-600 text-white border-rose-600 shadow-lg'
                              : 'bg-white text-rose-600 border-rose-200 hover:border-rose-400'
                              }`}
                          >
                            <i className="fa-solid fa-ban"></i> {t('procurement.resolution.cancelSupplierPO')}
                          </button>
                          {rec.canStock && (
                            <button
                              onClick={() => setResolutionChoices(prev => ({ ...prev, [rec.compId]: 'RECEIVE_TO_STOCK' }))}
                              className={`px-4 py-3 rounded-xl font-bold text-[12px] border-2 transition-all flex items-center justify-center gap-2 ${resolutionChoices[rec.compId] === 'RECEIVE_TO_STOCK'
                                ? 'bg-emerald-600 text-white border-emerald-600 shadow-lg'
                                : 'bg-white text-emerald-600 border-emerald-200 hover:border-emerald-400'
                                }`}
                            >
                              <i className="fa-solid fa-boxes-stacked"></i> {t('procurement.resolution.receiveToStock')}
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  </div>

                  <div className="flex-shrink-0 p-5 pt-3 border-t border-slate-100 bg-slate-50/70 flex gap-3">
                    <button
                      onClick={closeModal}
                      className="flex-1 py-3.5 bg-white border border-slate-200 text-slate-600 font-bold rounded-xl text-[12px] hover:bg-slate-100 transition-all shadow-xs"
                    >
                      {t('procurement.abort')}
                    </button>
                    <button
                      onClick={handleConfirmResolutions}
                      className="flex-[2] py-3.5 bg-amber-500 text-white font-bold rounded-xl text-[12px] shadow-md hover:bg-amber-600 transition-all flex items-center justify-center gap-2"
                    >
                      <i className="fa-solid fa-arrow-right"></i>
                      Confirm Resolutions & Continue
                    </button>
                  </div>
                </div>
              </div>
            )
          }

          {/* PO Download Mode Selection Modal (Grouped by Supplier vs Per Item) */}
          {poDownloadModal && (() => {
            const modalOrder = poDownloadModal.order;
            const entries = poDownloadModal.entries;
            const clickedId = poDownloadModal.clickedComp?.id;
            const supplierGroups = Array.from(
              entries.reduce((map, entry) => {
                const key = entry.supplier.id || entry.comp.supplierId || 'unknown';
                if (!map.has(key)) {
                  map.set(key, { supplier: entry.supplier, items: [] as typeof entries });
                }
                map.get(key)!.items.push(entry);
                return map;
              }, new Map<string, { supplier: Supplier; items: typeof entries }>()).values()
            );

            const triggerPrintJobs = (jobs: Array<{ order: CustomerOrder; items: { item: CustomerOrderItem; comp: ManufacturingComponent }[]; supplier: Supplier; fileNameSuffix?: string }>) => {
              if (jobs.length === 0) return;
              setPoDownloadModal(null);
              setPoPrintData(jobs[0]);
              setPoPrintQueue(jobs.slice(1));
            };

            return (
              <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[70] flex items-center justify-center p-4" onClick={() => setPoDownloadModal(null)}>
                <div
                  className="bg-white rounded-3xl max-w-2xl w-full max-h-[88vh] shadow-2xl overflow-hidden border border-slate-100 flex flex-col animate-in zoom-in-95 duration-200"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Header */}
                  <div className="p-6 pb-4 border-b border-slate-100 flex items-start justify-between gap-4 bg-gradient-to-r from-blue-50/70 via-white to-indigo-50/50">
                    <div className="flex items-center gap-3.5">
                      <div className="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center text-lg shadow-md shadow-blue-200 shrink-0">
                        <i className="fa-solid fa-file-pdf"></i>
                      </div>
                      <div>
                        <h3 className="text-lg font-black text-slate-900 tracking-tight">
                          {isAr ? 'تحميل أمر الشراء للمورد (PO PDF)' : 'Download Purchase Order (PO)'}
                        </h3>
                        <div className="flex items-center gap-2 flex-wrap mt-1">
                          <span className="font-mono text-xs font-black text-blue-600">{modalOrder.internalOrderNumber}</span>
                          {modalOrder.customerReferenceNumber && (
                            <span className="text-[10px] font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 font-mono">
                              Ref: {modalOrder.customerReferenceNumber}
                            </span>
                          )}
                          <span className="text-[10px] font-bold text-slate-500">
                            • {entries.length} {entries.length === 1 ? 'Item' : 'Items'} ({supplierGroups.length} {supplierGroups.length === 1 ? 'Supplier' : 'Suppliers'})
                          </span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPoDownloadModal(null)}
                      className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 hover:text-slate-800 flex items-center justify-center transition-colors shrink-0"
                    >
                      <i className="fa-solid fa-xmark text-sm"></i>
                    </button>
                  </div>

                  {/* Mode Selector Tabs */}
                  <div className="px-6 pt-4 pb-2 bg-slate-50/60 border-b border-slate-100">
                    <div className="text-[12px] font-bold text-slate-400 mb-2">
                      {isAr ? 'اختر طريقة تحميل أمر الشراء:' : 'Choose how you want to download the Purchase Order:'}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setPoDownloadMode('SUPPLIER_GROUP');
                          setPoDownloadSelectedIds(entries.map(e => e.comp.id!).filter(Boolean));
                        }}
                        className={`p-3.5 rounded-2xl border-2 text-left transition-all flex items-start gap-3 cursor-pointer ${
                          poDownloadMode === 'SUPPLIER_GROUP'
                            ? 'bg-blue-50/90 border-blue-600 shadow-sm ring-2 ring-blue-100'
                            : 'bg-white border-slate-200 hover:border-blue-300'
                        }`}
                      >
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm shrink-0 ${
                          poDownloadMode === 'SUPPLIER_GROUP' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'
                        }`}>
                          <i className="fa-solid fa-layer-group"></i>
                        </div>
                        <div>
                          <div className="text-xs font-black text-slate-900 flex items-center gap-1.5">
                            <span>{isAr ? 'مجمع لكل مورد (أمر شراء موحد)' : 'Grouped by Supplier'}</span>
                            <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">
                              {isAr ? 'موصى به' : 'Recommended'}
                            </span>
                          </div>
                          <div className="text-[10px] font-medium text-slate-500 mt-0.5 leading-snug">
                            {isAr
                              ? 'دمج جميع الأصناف الخاصة بنفس المورد في ملف PDF واحد'
                              : 'Combine all items for the same supplier into one unified PO PDF'}
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setPoDownloadMode('PER_ITEM');
                          if (clickedId) {
                            setPoDownloadSelectedIds([clickedId]);
                          } else {
                            setPoDownloadSelectedIds(entries.map(e => e.comp.id!).filter(Boolean));
                          }
                        }}
                        className={`p-3.5 rounded-2xl border-2 text-left transition-all flex items-start gap-3 cursor-pointer ${
                          poDownloadMode === 'PER_ITEM'
                            ? 'bg-indigo-50/90 border-indigo-600 shadow-sm ring-2 ring-indigo-100'
                            : 'bg-white border-slate-200 hover:border-indigo-300'
                        }`}
                      >
                        <div className={`w-9 h-9 rounded-xl flex items-center justify-center text-sm shrink-0 ${
                          poDownloadMode === 'PER_ITEM' ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500'
                        }`}>
                          <i className="fa-solid fa-file-lines"></i>
                        </div>
                        <div>
                          <div className="text-xs font-black text-slate-900">
                            {isAr ? 'منفصل لكل صنف على حدة' : 'Per Individual Item'}
                          </div>
                          <div className="text-[10px] font-medium text-slate-500 mt-0.5 leading-snug">
                            {isAr
                              ? 'تحميل ملف PDF مستقل لكل صنف بمفرده'
                              : 'Download a separate PO PDF for a single item or each item individually'}
                          </div>
                        </div>
                      </button>
                    </div>
                  </div>

                  {/* Body */}
                  <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-4">
                    {poDownloadMode === 'SUPPLIER_GROUP' ? (
                      <div className="space-y-4">
                        {supplierGroups.map((grp, gIdx) => {
                          const groupIds = grp.items.map(x => x.comp.id!).filter(Boolean);
                          const selectedInGroup = grp.items.filter(x => poDownloadSelectedIds.includes(x.comp.id!));
                          const posInGroup = Array.from(new Set(grp.items.map(x => plainText(x.comp.poNumber)).filter(Boolean))); // second gap fix: stored text only
                          const groupSubtotal = (selectedInGroup.length > 0 ? selectedInGroup : grp.items).reduce(
                            (sum, { comp }) => sum + ((comp.originalQuantity ?? comp.quantity ?? 0) * (comp.unitCost || 0)),
                            0
                          );
                          return (
                            <div key={grp.supplier.id || gIdx} className="rounded-2xl border border-slate-200 bg-slate-50/60 overflow-hidden shadow-2xs">
                              <div className="p-4 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                                <div>
                                  <div className="flex items-center gap-2 flex-wrap">
                                    <span className="text-sm font-black text-slate-900">
                                      <i className="fa-solid fa-building-user text-blue-600 mr-1.5"></i>
                                      {grp.supplier.name}
                                    </span>
                                    {posInGroup.map(po => (
                                      <span key={po} className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 font-mono text-[10px] font-black">
                                        {po}
                                      </span>
                                    ))}
                                    <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 text-[10px] font-black">
                                      {grp.items.length} {grp.items.length === 1 ? 'Item' : 'Items'}
                                    </span>
                                  </div>
                                  <div className="text-[11px] font-bold text-slate-500 mt-1">
                                    Subtotal (Excl. Tax): <span className="text-slate-800 font-black">{groupSubtotal.toLocaleString('en-US')} LE</span>
                                  </div>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => {
                                    const targetItems = selectedInGroup.length > 0 ? selectedInGroup : grp.items;
                                    triggerPrintJobs([{
                                      order: modalOrder,
                                      items: targetItems.map(({ item, comp }) => ({ item, comp })),
                                      supplier: grp.supplier
                                    }]);
                                  }}
                                  className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[12px] font-bold shadow-md shadow-blue-100 flex items-center gap-2 transition-all cursor-pointer"
                                >
                                  <i className="fa-solid fa-file-arrow-down"></i>
                                  <span>
                                    {isAr
                                      ? `تحميل أمر الشراء المجمع (${selectedInGroup.length || grp.items.length} أصناف في ملف واحد)`
                                      : `Download Combined PO (${selectedInGroup.length || grp.items.length} ${(selectedInGroup.length || grp.items.length) === 1 ? 'Item' : 'Items'} in 1 PDF)`}
                                  </span>
                                </button>
                              </div>

                              <div className="divide-y divide-slate-200/70">
                                {grp.items.map(({ item: ordItem, comp }, idx) => {
                                  const isChecked = poDownloadSelectedIds.includes(comp.id!);
                                  const qty = comp.originalQuantity ?? comp.quantity ?? 0;
                                  const lineTotal = qty * (comp.unitCost || 0);
                                  return (
                                    <label
                                      key={comp.id || idx}
                                      className="p-3.5 px-4 flex items-center justify-between gap-3 hover:bg-white/80 transition-colors cursor-pointer select-none"
                                    >
                                      <div className="flex items-center gap-3 min-w-0">
                                        <input
                                          type="checkbox"
                                          checked={isChecked}
                                          onChange={(e) => {
                                            const checked = e.target.checked;
                                            setPoDownloadSelectedIds(prev =>
                                              checked ? Array.from(new Set([...prev, comp.id!])) : prev.filter(id => id !== comp.id!)
                                            );
                                          }}
                                          className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer"
                                        />
                                        <div className="min-w-0">
                                          <div className="text-xs font-black text-slate-800 truncate flex items-center gap-2">
                                            <span>{idx + 1}. {plainText(comp.description)}</span>
                                            {comp.id === clickedId && (
                                              <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[11px] font-bold shrink-0">
                                                Clicked
                                              </span>
                                            )}
                                          </div>
                                          <div className="text-[10px] font-bold text-slate-400 flex items-center gap-3 mt-0.5">
                                            <span className="font-mono text-blue-600">{plainText(comp.componentNumber) || plainText(comp.supplierPartNumber) || 'N/A'}</span>
                                            {plainText(comp.poNumber) && <span className="font-mono">PO: {plainText(comp.poNumber)}</span>}
                                          </div>
                                        </div>
                                      </div>
                                      <div className="text-right shrink-0">
                                        <div className="text-xs font-black text-slate-900">{qty.toLocaleString('en-US')} {plainText(comp.unit) || 'pcs'}</div>
                                        <div className="text-[10px] font-bold text-slate-500">
                                          @ {(comp.unitCost || 0).toLocaleString('en-US')} LE = <span className="text-slate-800 font-black">{lineTotal.toLocaleString('en-US')} LE</span>
                                        </div>
                                      </div>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="flex items-center justify-between px-1">
                          <span className="text-[12px] font-bold text-slate-400">
                            {isAr ? 'اختر صنفاً لتحميله منفرداً أو حدد عدة أصناف لتحميل كل منها في ملف مستقل:' : 'Download any single item directly or select multiple items to download separate PDFs:'}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPoDownloadSelectedIds(entries.map(e => e.comp.id!).filter(Boolean))}
                              className="text-[10px] font-black text-indigo-600 hover:underline"
                            >
                              Select All ({entries.length})
                            </button>
                            {clickedId && (
                              <>
                                <span className="text-slate-300">•</span>
                                <button
                                  type="button"
                                  onClick={() => setPoDownloadSelectedIds([clickedId])}
                                  className="text-[10px] font-black text-slate-600 hover:underline"
                                >
                                  Only Clicked Item
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {entries.map((entry, idx) => {
                          const { item: ordItem, comp, supplier: sup } = entry;
                          const isChecked = poDownloadSelectedIds.includes(comp.id!);
                          const qty = comp.originalQuantity ?? comp.quantity ?? 0;
                          const lineTotal = qty * (comp.unitCost || 0);
                          return (
                            <div
                              key={comp.id || idx}
                              className={`p-4 rounded-2xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                                isChecked ? 'bg-indigo-50/40 border-indigo-300' : 'bg-white border-slate-200'
                              }`}
                            >
                              <label className="flex items-start gap-3 cursor-pointer select-none min-w-0 flex-1">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setPoDownloadSelectedIds(prev =>
                                      checked ? Array.from(new Set([...prev, comp.id!])) : prev.filter(id => id !== comp.id!)
                                    );
                                  }}
                                  className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-black text-slate-900 flex items-center gap-2 flex-wrap">
                                    <span>#{idx + 1} — {plainText(comp.description)}</span>
                                    {comp.id === clickedId && (
                                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                                        Clicked Item
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] font-bold text-slate-500 flex items-center gap-3 flex-wrap mt-1">
                                    <span className="text-slate-700"><i className="fa-solid fa-building-user text-slate-400 mr-1"></i>{sup.name}</span>
                                    <span className="font-mono text-blue-600">{plainText(comp.poNumber)}</span>
                                    <span className="font-mono text-slate-400">{plainText(comp.componentNumber) || plainText(comp.supplierPartNumber)}</span>
                                    <span>Qty: <strong className="text-slate-800">{qty.toLocaleString('en-US')} {plainText(comp.unit) || 'pcs'}</strong></span>
                                    <span>Total: <strong className="text-slate-800">{lineTotal.toLocaleString('en-US')} LE</strong></span>
                                  </div>
                                </div>
                              </label>

                              <button
                                type="button"
                                onClick={() => {
                                  triggerPrintJobs([{
                                    order: modalOrder,
                                    items: [{ item: ordItem, comp }],
                                    supplier: sup,
                                    fileNameSuffix: `Item-${idx + 1}`
                                  }]);
                                }}
                                className="px-3.5 py-2 rounded-xl bg-white border border-indigo-600 text-indigo-600 hover:bg-indigo-600 hover:text-white text-[12px] font-bold transition-all flex items-center gap-1.5 shrink-0 cursor-pointer self-end sm:self-center"
                              >
                                <i className="fa-solid fa-file-pdf"></i>
                                <span>{isAr ? 'تحميل هذا الصنف فقط' : 'Download This Item PDF'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Footer */}
                  <div className="p-5 border-t border-slate-100 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setPoDownloadModal(null)}
                      className="px-5 py-2.5 rounded-xl bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 text-[12px] font-bold transition-all cursor-pointer"
                    >
                      {t('common.cancel') || 'Cancel'}
                    </button>

                    {poDownloadMode === 'SUPPLIER_GROUP' ? (
                      <button
                        type="button"
                        onClick={() => {
                          const jobs = supplierGroups
                            .map(grp => {
                              const selectedInGroup = grp.items.filter(x => poDownloadSelectedIds.includes(x.comp.id!));
                              const targetItems = selectedInGroup.length > 0 ? selectedInGroup : grp.items;
                              return {
                                order: modalOrder,
                                items: targetItems.map(({ item, comp }) => ({ item, comp })),
                                supplier: grp.supplier
                              };
                            })
                            .filter(j => j.items.length > 0);
                          triggerPrintJobs(jobs);
                        }}
                        className="px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-[12px] font-bold shadow-lg shadow-blue-100 flex items-center gap-2 transition-all cursor-pointer"
                      >
                        <i className="fa-solid fa-layer-group"></i>
                        <span>
                          {supplierGroups.length > 1
                            ? (isAr ? `تحميل أوامر الشراء المجمعة (${supplierGroups.length} موردين)` : `Download All Grouped Supplier POs (${supplierGroups.length} PDFs)`)
                            : (isAr ? `تحميل أمر الشراء المجمع للمورد (${poDownloadSelectedIds.length || entries.length} أصناف في ملف واحد)` : `Download Combined Supplier PO (${poDownloadSelectedIds.length || entries.length} Items in 1 PDF)`)}
                        </span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={poDownloadSelectedIds.length === 0}
                        onClick={() => {
                          const targetEntries = entries.filter(e => poDownloadSelectedIds.includes(e.comp.id!));
                          const jobs = targetEntries.map((entry, idx) => ({
                            order: modalOrder,
                            items: [{ item: entry.item, comp: entry.comp }],
                            supplier: entry.supplier,
                            fileNameSuffix: `Item-${entries.indexOf(entry) + 1}`
                          }));
                          triggerPrintJobs(jobs);
                        }}
                        className={`px-6 py-3 rounded-xl text-[12px] font-bold flex items-center gap-2 transition-all ${
                          poDownloadSelectedIds.length === 0
                            ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                            : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-lg shadow-indigo-100 cursor-pointer'
                        }`}
                      >
                        <i className="fa-solid fa-file-export"></i>
                        <span>
                          {isAr
                            ? `تحميل الأصناف المحددة منفردة (${poDownloadSelectedIds.length} ملف PDF)`
                            : `Download Selected Items Separately (${poDownloadSelectedIds.length} ${poDownloadSelectedIds.length === 1 ? 'PDF' : 'Separate PDFs'})`}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Hidden Template for Replacement PDF Extraction */}
          <div style={{ position: 'absolute', left: '-9999px', top: '-9999px' }}>
            <div id="replacement-pdf-template" ref={replacementTemplateRef} style={{ width: '210mm', minHeight: '297mm', padding: '20mm', boxSizing: 'border-box', fontFamily: 'Inter, sans-serif', backgroundColor: '#ffffff' }}>
              {replacementModalInfo && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #334155', paddingBottom: '20px', marginBottom: '30px' }}>
                    <div style={{ textAlign: 'center' }}>
                      {rasterizedLogo ? (
                        <img src={rasterizedLogo} alt="Company Logo" style={{ height: '70px', maxWidth: '220px', objectFit: 'contain', margin: '0 auto', display: 'block' }} />
                      ) : (
                        <h1 style={{ fontSize: '24px', fontWeight: 900, color: '#1e293b', margin: 0, textTransform: 'uppercase' }}>
                          {config.settings.companyName || 'Nexus ERP'}
                        </h1>
                      )}

                      <div style={{ marginTop: '10px', fontSize: '10px', color: '#64748b' }}>
                        {rasterizedLogo && (
                          <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#1e293b', marginBottom: '4px' }}>
                            {config.settings.companyName || 'Nexus ERP'}
                          </div>
                        )}
                        <div>{config.settings.companyAddress}</div>
                        <div>{config.settings.companyPhone} | {config.settings.companyEmail}</div>
                      </div>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <h2 style={{ fontSize: '28px', fontWeight: 900, color: '#000', margin: 0, letterSpacing: '-0.5px' }}>RESOURCE REPLACEMENT</h2>
                      <div style={{ marginTop: '8px', fontSize: '12px', fontWeight: 'bold' }}>
                        <span style={{ color: '#475569' }}>Date:</span>{' '}
                        <span style={{ color: '#000' }}>{new Date().toLocaleDateString('en-GB')}</span>
                      </div>
                      <div style={{ marginTop: '4px', fontSize: '12px', fontWeight: 'bold' }}>
                        <span style={{ color: '#475569' }}>Contract Number:</span>{' '}
                        <span style={{ color: '#000' }}>{plainText(replacementModalInfo.comp.contractNumber) || plainText(replacementModalInfo.comp.componentNumber) || '-'}</span>
                      </div>
                    </div>
                  </div>

                  <div style={{ marginBottom: '30px' }}>
                    <h3 style={{ fontSize: '14px', fontWeight: 900, color: '#334155', marginBottom: '10px', textTransform: 'uppercase' }}>Replacement Details</h3>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '12px' }}>
                      <tbody>
                        <tr>
                          <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', width: '30%', backgroundColor: '#f8fafc' }}>{t("procurement.rfp.contractId") || "Contract ID"}</td>
                          <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', color: '#2563eb' }}>{plainText(replacementModalInfo.comp.contractNumber) || plainText(replacementModalInfo.comp.componentNumber) || '-'}</td>
                        </tr>
                        <tr>
                          <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Description</td>
                          <td style={{ padding: '8px', border: '1px solid #cbd5e1' }}>{plainText(replacementModalInfo.comp.description)}</td>
                        </tr>
                        <tr>
                          <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Contract Duration</td>
                          <td style={{ padding: '8px', border: '1px solid #cbd5e1' }}>{plainText(replacementModalInfo.comp.contractDuration) || 'N/A'}</td>
                        </tr>
                        <tr>
                          <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Contract Start Date</td>
                          <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', color: replacementModalInfo.comp.originalStartDate || replacementModalInfo.comp.contractStartDate && new Date(replacementModalInfo.comp.originalStartDate || replacementModalInfo.comp.contractStartDate!) < new Date() ? '#dc2626' : '#059669' }}>{replacementModalInfo.comp.originalStartDate || replacementModalInfo.comp.contractStartDate ? new Date(replacementModalInfo.comp.originalStartDate || replacementModalInfo.comp.contractStartDate!).toLocaleDateString('en-GB') : 'N/A'}</td>
                        </tr>

                        <tr>
                          <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Request Type</td>
                          <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', color: '#0ea5e9' }}>{replacementRequestMode === 'REPLACE' ? 'Replace Resource' : replacementRequestMode === 'ADD_RESOURCE' ? 'Add Resource' : 'Postpone Contract'}</td>
                        </tr>
                        <tr>
                          <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Requested Effective Date</td>
                          <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', color: '#0ea5e9' }}>{replacementStartDate ? new Date(replacementStartDate).toLocaleDateString('en-GB') : '-'}</td>
                        </tr>
                        {replacementRequestMode === 'REPLACE' && (
                          <tr>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Committed Payment</td>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>{replacementCommittedPayment || replacementDefaultMonthlyPayment.toFixed(2)} LE</td>
                          </tr>
                        )}
                        {replacementRequestMode === 'REPLACE' && (
                          <tr>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>New Monthly Rate</td>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>{replacementNewMonthlyRate || replacementDefaultMonthlyPayment.toFixed(2)} LE</td>
                          </tr>
                        )}
                        {replacementRequestMode === 'ADD_RESOURCE' && (
                          <tr>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Added Quantity</td>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>{replacementAddedResourceQty || '0'}</td>
                          </tr>
                        )}
                        {replacementRequestMode === 'ADD_RESOURCE' && (
                          <tr>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Calculated Payment</td>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>{replacementAddResourcePayment || replacementDefaultAddResourcePayment.toFixed(2)} LE</td>
                          </tr>
                        )}
                        {replacementRequestMode === 'POSTPONE' && (
                          <tr>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Payment</td>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold' }}>{replacementPostponePayment || replacementDefaultMonthlyPayment.toFixed(2)} LE</td>
                          </tr>
                        )}
                        {updateAllContractDates && (
                          <tr>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', fontWeight: 'bold', backgroundColor: '#dbeafe', color: '#0c4a6e' }}>All Contracts Updated</td>
                            <td style={{ padding: '8px', border: '1px solid #cbd5e1', backgroundColor: '#dbeafe', color: '#0c4a6e', fontWeight: 'bold' }}>Yes - All contract dates moved to {replacementStartDate ? new Date(replacementStartDate).toLocaleDateString('en-GB') : '-'}</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  <div style={{ marginBottom: '30px' }}>
                    <h3 style={{ fontSize: '14px', fontWeight: 900, color: '#334155', marginBottom: '10px', textTransform: 'uppercase' }}>Reasoning</h3>
                    <div style={{ border: '1px solid #cbd5e1', padding: '15px', backgroundColor: '#f8fafc', whiteSpace: 'pre-wrap', fontSize: '12px', minHeight: '80px' }}>
                      {replacementReason || 'No reason provided.'}
                    </div>
                  </div>

                  <div style={{ marginTop: '50px', display: 'flex', justifyContent: 'space-between', fontSize: '11px', fontWeight: 'bold' }}>
                    <div style={{ width: '200px', borderTop: '1px solid #94a3b8', paddingTop: '10px', textAlign: 'center' }}>
                      Authorized By
                    </div>
                    <div style={{ width: '200px', borderTop: '1px solid #94a3b8', paddingTop: '10px', textAlign: 'center' }}>
                      Supplier Acknowledgement
                    </div>
                  </div>

                </>
              )}
            </div>
          </div>
        </>
      )}
    </div >
  );
};

export const ProcurementModule: React.FC<ProcurementModuleProps> = (props) => (
  <LanguageProvider pageId="procurement">
    <ProcurementModuleInner {...props} />
  </LanguageProvider>
);
