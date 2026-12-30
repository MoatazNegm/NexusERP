
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { isInternalStockOrder } from '../shared/orderMoney';
import { marginBlanket } from '../shared/contractLink'; // t193
import { statusForChecks, orderHoldNote } from '../shared/orderHoldRules';
import { orderCustomerKey, orderRefKey, duplicateOrderOf, CUSTOMER_REQUIRED, orderCustomerMissing } from '../shared/orderInput';
import { dataService } from '../services/dataService';
import { CustomerOrderItem, OrderStatus, Customer, AppConfig, CustomerOrder, User, Currency, DEFAULT_CURRENCY, SUPPORTED_CURRENCIES } from '../types';
import { GoogleGenAI } from "@google/genai";
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { STATUS_CONFIG } from '../constants';
import { AddCustomerModal } from './AddCustomerModal';
import { SortableTable, ColumnDef } from './SortableTable';
import { getOrderPoType, getPoTypeConfig, getOrderHoldInfo, objList, plainText, lowerText } from '../utils';

GlobalWorkerOptions.workerSrc = pdfWorkerSrc;

const renderPdfPageToJpegBase64 = async (pdf: any, pageNumber: number): Promise<string> => {
  const clampedPage = Math.max(1, Math.min(pageNumber, pdf.numPages || 1));
  const page = await pdf.getPage(clampedPage);
  const viewport = page.getViewport({ scale: 2 });

  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  const context = canvas.getContext('2d');

  if (!context) {
    throw new Error('Failed to initialize PDF conversion canvas.');
  }

  await page.render({ canvas, canvasContext: context, viewport }).promise;
  const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.9);
  const base64 = jpegDataUrl.split(',')[1];
  if (!base64) {
    throw new Error('Failed to convert PDF to JPEG data.');
  }

  return base64;
};

const scorePdfPageText = (text: string): number => {
  const normalized = text.toLowerCase();
  const has = (re: RegExp) => re.test(normalized);
  let score = 0;

  if (has(/purchase\s*order|\bpo\b|po\s*(number|no|ref|reference)/)) score += 6;
  if (has(/\bitem\b|description|part\s*number|service/)) score += 3;
  if (has(/\bqty\b|quantity|unit\s*price|price\s*per\s*unit|amount|subtotal|grand\s*total|total/)) score += 4;
  if (has(/vat|tax|\btax\s*rate\b|\b14\s*%/)) score += 2;
  if (has(/delivery\s*date|expected\s*delivery|ship\s*by/)) score += 2;
  if (has(/net\s*\d+|payment\s*terms|due\s*within\s*\d+\s*days|after\s*delivery/)) score += 2;
  if (has(/terms\s*(and|&)\s*conditions/)) score -= 2;

  return score;
};

const pickPdfCandidatePages = async (pdf: any, maxPages = 2): Promise<number[]> => {
  const pageCount = Math.min(Math.max(1, pdf.numPages || 1), maxPages);
  const scoredPages: Array<{ page: number; score: number }> = [];

  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber++) {
    const page = await pdf.getPage(pageNumber);
    const textContent = await page.getTextContent();
    const text = (textContent.items || [])
      .map((item: any) => item?.str || '')
      .join(' ');
    scoredPages.push({ page: pageNumber, score: scorePdfPageText(text) });
  }

  return scoredPages.sort((a, b) => b.score - a.score).map(entry => entry.page);
};

const hasStrongExtraction = (extracted: any): boolean => {
  if (!extracted || typeof extracted !== 'object') return false;

  const hasCustomerName = !!String(extracted.customer?.name || '').trim();
  const hasPoRef = !!String(extracted.poRef || '').trim();
  const itemCount = Array.isArray(extracted.items) ? extracted.items.length : 0;
  const hasUsefulItems = itemCount > 0 && extracted.items.some((item: any) => {
    const hasDesc = !!String(item?.description || '').trim();
    const hasPrice = Number.isFinite(Number(item?.price)) || Number.isFinite(Number(item?.pricePerUnit));
    const hasQty = Number.isFinite(Number(item?.quantity));
    return hasDesc || hasPrice || hasQty;
  });

  const hasDateSignal = !!String(extracted.date || extracted.deliveryDate || '').trim();

  return hasPoRef && hasUsefulItems && (hasCustomerName || hasDateSignal);
};

// R36 round 3e (validation 6, OB5): the shared order reading (shared/orderMoney.js isInternalStockOrder, also drops rej_<date>_), the same test as the server
const isStockOrder = (order?: Partial<CustomerOrder> | null) => isInternalStockOrder(order as any);

const generateStockPoReference = (internalOrderNumber?: string): string => {
  if (internalOrderNumber) {
    const match = internalOrderNumber.match(/INT-(\d{4})-(\d+)/i);
    if (match) {
      return `STOCK-${match[1]}-${match[2]}`;
    }
    const numPart = internalOrderNumber.replace(/\D/g, '').slice(-4);
    if (numPart) {
      return `STOCK-${new Date().getFullYear()}-${numPart}`;
    }
  }
  return `STOCK-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`;
};

const mergeExtractionResults = (primary: any, fallback: any): any => {
  const merged = { ...(primary || {}) };
  const fallbackObj = fallback || {};

  merged.customer = {
    ...(primary?.customer || {}),
    ...(fallbackObj.customer || {}),
    name: primary?.customer?.name || fallbackObj.customer?.name || '',
    email: primary?.customer?.email || fallbackObj.customer?.email || '',
    phone: primary?.customer?.phone || fallbackObj.customer?.phone || '',
    address: primary?.customer?.address || fallbackObj.customer?.address || '',
    contactName: primary?.customer?.contactName || fallbackObj.customer?.contactName || ''
  };

  const scalarKeys = [
    'poRef',
    'paymentSlaDays',
    'paymentFromDelivery',
    'date',
    'deliveryDate',
    'deliveryTerms',
    'incoterms',
    'currency',
    'partialShipment'
  ];

  scalarKeys.forEach((key) => {
    const primaryValue = merged[key];
    const fallbackValue = fallbackObj[key];
    const isEmptyPrimary = primaryValue === null || primaryValue === undefined || primaryValue === '';
    if (isEmptyPrimary && fallbackValue !== undefined) {
      merged[key] = fallbackValue;
    }
  });

  const primaryItems = Array.isArray(primary?.items) ? primary.items : [];
  const fallbackItems = Array.isArray(fallbackObj?.items) ? fallbackObj.items : [];
  if (primaryItems.length === 0 && fallbackItems.length > 0) {
    merged.items = fallbackItems;
  } else {
    merged.items = primaryItems;
  }

  return merged;
};

interface OrderManagementProps {
  onGoToCRM?: () => void;
  onNavigateToReview?: (orderId: string, itemId: string) => void;
  config: AppConfig;
  refreshKey?: number;
  currentUser: User;
}

interface ItemWithTaxStatus extends Partial<CustomerOrderItem> {
  taxDetected?: boolean;
}

type ManagementTab = 'new' | 'logged' | 'blanket' | 'stock';
const DEFAULT_TAX_PERCENT = 14;

export const OrderManagement: React.FC<OrderManagementProps> = ({ config, refreshKey, currentUser }) => {
  // The user's own calendar day ('en-CA' writes it as YYYY-MM-DD).
  const today = new Date().toLocaleDateString('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' });
  // A day is kept as YYYY-MM-DD text and counted in UTC, where every day has 24 hours; only the clock is read in local time.
  function utcDay(d: Date) { return isNaN(d.getTime()) ? '' : d.toISOString().split('T')[0]; }
  function localDay(d: Date) {
    const day = new Date(0);
    day.setUTCFullYear(d.getFullYear(), d.getMonth(), d.getDate());
    return utcDay(day);
  }
  // The day n days after a YYYY-MM-DD day, or '' when there is none.
  const addDays = (day: string, n: number) => {
    const d = new Date(day);
    d.setUTCDate(d.getUTCDate() + Number(n));
    return utcDay(d);
  };
  // The calendar day a stored value starts with (no time-zone conversion), or '' when it has none.
  const getStoredDay = (value: unknown) => {
    const match = typeof value === 'string' ? /^\d{4}-\d{2}-\d{2}/.exec(value) : null;
    if (!match) return '';
    const d = new Date(match[0]);
    return !isNaN(d.getTime()) && d.toISOString().startsWith(match[0]) ? match[0] : '';
  };
  const isLaterThanToday = (value: unknown) => getStoredDay(value) > today;
  // The day written in a text that Date can read, whatever time or zone stands beside it; '' for any other text.
  const getWrittenDay = (text: string) => {
    const d = new Date(text);
    if (isNaN(d.getTime())) return '';
    if (/^(\d{4}|[+-]\d{6})(-\d{2}){0,2}$/.test(text)) return utcDay(d); // Date reads these as UTC
    const start = /^\d{4}-\d{2}(-\d{2}|(?=T))/i.exec(text);
    if (start) return utcDay(new Date(start[0]));
    // Read as UTC (the last zone in a text counts), the clock shows what is written. Midnight as 24:00 belongs to the day before it.
    const written = new Date(`${text.replace(/\([^)]*\)?/g, ' ').replace(/\b24:00(:00)?\b/, '00:00')} UTC`);
    return utcDay(written) || localDay(d);
  };
  // The day to count from: the written day of a stored or typed text, or '' when it cannot be read.
  const getDay = (value: any) => {
    if (!value) return '';
    return typeof value === 'string' ? getStoredDay(value) || getWrittenDay(value.trim()) : localDay(new Date(value));
  };
  const getDatePlusDays = (dateStr: string, days: number) => {
    const day = getDay(dateStr);
    return (day && addDays(day, days)) || String(dateStr || '-');
  };

  const [activeTab, setActiveTab] = useState<ManagementTab>('new');
  const [contracts, setContracts] = useState<any[]>([]);
  const [contractsLoaded, setContractsLoaded] = useState(false); // t193
  const [contractId, setContractId] = useState('');
  const [blanketSubTab, setBlanketSubTab] = useState<'new_blanket' | 'new_contract' | 'logged_contracts' | 'logged_blanket'>('new_blanket');
  const [contractFormId, setContractFormId] = useState('');
  const [contractFormCustomerName, setContractFormCustomerName] = useState('');
  const [contractFormDescription, setContractFormDescription] = useState('');
  const [contractFormTargetItems, setContractFormTargetItems] = useState('');
  const [contractFormReceivedDate, setContractFormReceivedDate] = useState(today);
  const [contractSearch, setContractSearch] = useState('');
  const [blanketOrdersSearch, setBlanketOrdersSearch] = useState('');
  const [loggedOrdersSearch, setLoggedOrdersSearch] = useState('');
  const [loggedFilterType, setLoggedFilterType] = useState<'all' | 'trade' | 'manufacturing' | 'blanket' | 'stock' | 'standard'>('all');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [existingOrders, setExistingOrders] = useState<CustomerOrder[]>([]);
  const [rejectTarget, setRejectTarget] = useState<CustomerOrder | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerReferenceNumber, setCustomerReferenceNumber] = useState('');
  const [orderDate, setOrderDate] = useState(today);
  const [paymentSlaDays, setPaymentSlaDays] = useState(config.settings.defaultPaymentSlaDays);
  const [appliesWithholdingTax, setAppliesWithholdingTax] = useState(false);
  const [blanketOrder, setBlanketOrder] = useState(false);
  const [projectName, setProjectName] = useState('');
  const [blanketContractId, setBlanketContractId] = useState('');
  const [deliveryInputMode, setDeliveryInputMode] = useState<'days' | 'date'>('days');
  const [targetDeliveryDays, setTargetDeliveryDays] = useState<number | ''>(30);
  const [targetDeliveryDate, setTargetDeliveryDate] = useState(getDatePlusDays(today, 30));
  const [orderTaxPercent, setOrderTaxPercent] = useState(DEFAULT_TAX_PERCENT);
  const [currency, setCurrency] = useState<Currency>(DEFAULT_CURRENCY);
  const [conversionRate, setConversionRate] = useState<number>(1);
  const [items, setItems] = useState<ItemWithTaxStatus[]>([
    { id: 'temp_1', description: '', quantity: 1, unit: 'pcs', pricePerUnit: 0, taxPercent: DEFAULT_TAX_PERCENT, isAccepted: false, taxDetected: true }
  ]);
  const [message, setMessage] = useState<{ type: 'success' | 'error' | 'info' | 'warning', text: string, textAr?: string } | null>(null);
  // Banner text: a message with an Arabic text shows it in its own right-to-left block under the English.
  const bannerText = (m: { text: string, textAr?: string }) => m.textAr ? (
    <div>
      {m.text && <span className="text-xs font-bold uppercase">{m.text}</span>}
      <p dir="rtl" className="text-xs font-bold">{m.textAr}</p>
    </div>
  ) : <span className="text-xs font-bold uppercase">{m.text}</span>;
  // R38 B10 fix (G1): result of a Delete on the Logged Contracts list, shown on that list (the form message boxes are not on it).
  const [contractListMessage, setContractListMessage] = useState<{ type: 'success' | 'error', text: string } | null>(null);
  // Order fixes v1.0001296 (B10 fix gap G4): the list message belongs to the visit of the Logged Contracts list on which
  // Delete was clicked. It is cleared as soon as the list is no longer shown (another main tab or another Blanket
  // Orders sub-tab), so the list never reopens with an old result, whichever way it is reached again.
  useEffect(() => {
    if (activeTab !== 'blanket' || blanketSubTab !== 'logged_contracts') setContractListMessage(null);
  }, [activeTab, blanketSubTab]);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  // Revision of the order as loaded into the edit form; a later reload of the list does not change it.
  const [loadedRecordRev, setLoadedRecordRev] = useState<string | undefined>(undefined);
  const [isScanning, setIsScanning] = useState(false);
  const [isNewCustomerCreated, setIsNewCustomerCreated] = useState(false);
  const [externalSubmissionFile, setExternalSubmissionFile] = useState<File | null>(null);
  const [externalSubmissionSnapshot, setExternalSubmissionSnapshot] = useState<{ name: string; type: string; base64: string } | null>(null);
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' }>({ key: 'orderDate', direction: 'asc' });

  const fileInputRef = useRef<HTMLInputElement>(null);

  const isOrderBlanket = (order: CustomerOrder): boolean => {
    return !!(order.blanketOrder || order.contractId || order.blanketContractId);
  };

  // t193: the form's blanket box (saved back with the order) is ticked only for a blanket order or a reference that names a stored contract.
  // The lists and filters keep isOrderBlanket.
  const loadsAsBlanket = (order: CustomerOrder): boolean => marginBlanket(order, { contracts: contractsLoaded ? contracts : null, orders: existingOrders });

  const getLastEditedInfo = (order: CustomerOrder) => {
    const realUserLogs = objList<any>(order.logs) // gap fix G3: logs not a list / null entry read safely
      .filter(log =>
        !!plainText(log.timestamp) && // second gap fix (sweep): a time or user that is not text (object, number) is no edit by a user
        !!plainText(log.user) &&
        lowerText(log.user).trim() !== 'system'
      )
      .sort((a, b) => plainText(a.timestamp).localeCompare(plainText(b.timestamp)));

    const latestLog = realUserLogs.pop();

    return {
      timestamp: latestLog?.timestamp || order.dataEntryTimestamp, // (only entries whose time is text or a number get here)
      user: plainText(latestLog?.user) || 'System' // second gap fix: a number user is read as its text (callers lower-case it)
    };
  };

  // Delivery Note PDF & POD State moved to ShipmentModule

  useEffect(() => { fetchData(); }, [refreshKey]);

  const fetchData = async () => {
    const [c, o, ct] = await Promise.all([
      dataService.getCustomers(), 
      dataService.getOrders(),
      dataService.getContracts().catch(() => null)
    ]);
    setCustomers(c);
    setExistingOrders(o);
    setContracts(ct || []);
    setContractsLoaded(ct !== null);
  };

  const loggedOrders = useMemo(() => {
    // R38 B11 (row 42): an order put on strategic hold while it was LOGGED (or NEGATIVE_MARGIN) stays in the Logged Orders list, with its
    // hold badge (it vanished from every Order Management list while IN_HOLD). A hold taken in a later stage is not a logged order.
    const heldFromLogged = (o: CustomerOrder) => o.status === OrderStatus.IN_HOLD && (!(o as any).statusBeforeHold || (o as any).statusBeforeHold === OrderStatus.LOGGED || (o as any).statusBeforeHold === OrderStatus.NEGATIVE_MARGIN);
    const filtered = existingOrders.filter(o => o.status === OrderStatus.LOGGED || o.status === OrderStatus.NEGATIVE_MARGIN || heldFromLogged(o));

    return filtered.sort((a, b) => {
      let aVal: any = '';
      let bVal: any = '';

      switch (sortConfig.key) {
        case 'id':
          aVal = a.internalOrderNumber || '';
          bVal = b.internalOrderNumber || '';
          break;
        case 'orderDate':
          aVal = a.orderDate || a.dataEntryTimestamp || '';
          bVal = b.orderDate || b.dataEntryTimestamp || '';
          break;
        case 'dataEntryTimestamp':
          aVal = a.dataEntryTimestamp || '';
          bVal = b.dataEntryTimestamp || '';
          break;
        case 'lastEdited':
          aVal = getLastEditedInfo(a).timestamp || '';
          bVal = getLastEditedInfo(b).timestamp || '';
          break;
        case 'customer':
          aVal = a.customerName || '';
          bVal = b.customerName || '';
          break;
        case 'lineCount':
          aVal = a.items.length;
          bVal = b.items.length;
          break;
        default:
          aVal = a.orderDate || a.dataEntryTimestamp || '';
          bVal = b.orderDate || b.dataEntryTimestamp || '';
      }

      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  }, [existingOrders, sortConfig]);

  const formatOrderTimestamp = (timestamp?: string) => {
    if (!timestamp) return 'N/A';
    const parsed = new Date(timestamp);
    if (Number.isNaN(parsed.getTime())) return 'N/A';
    return `${parsed.toLocaleDateString()} ${parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  };

  const getSubmittedBy = (order: CustomerOrder) => {
    const submitLog = objList<any>(order.logs) // gap fix G3: logs not a list / null entry read safely
      .filter(log => log.message === 'Order acquisition recorded')
      .sort((a, b) => plainText(a.timestamp).localeCompare(plainText(b.timestamp)))[0]; // second gap fix: missing / odd time sorts as ''

    return plainText(submitLog?.user) || 'System';
  };

  const loggedStats = useMemo(() => {
    const total = loggedOrders.length;
    const blanket = loggedOrders.filter(o => isOrderBlanket(o)).length;
    const stock = loggedOrders.filter(o => isStockOrder(o)).length;
    const trade = loggedOrders.filter(o => !isOrderBlanket(o) && !isStockOrder(o) && getOrderPoType(o) === 'Trade').length;
    const manufacturing = loggedOrders.filter(o => !isOrderBlanket(o) && !isStockOrder(o) && getOrderPoType(o) === 'Manufacturing').length;
    return { total, blanket, stock, trade, manufacturing };
  }, [loggedOrders]);

  const loggedBlanketOrders = useMemo(() => {
    return loggedOrders.filter(o => isOrderBlanket(o));
  }, [loggedOrders]);

  const filteredLoggedBlanketOrders = useMemo(() => {
    if (!blanketOrdersSearch.trim()) return loggedBlanketOrders;
    const q = blanketOrdersSearch.toLowerCase().trim();
    return loggedBlanketOrders.filter(order => {
      const internalRef = (order.internalOrderNumber || '').toLowerCase();
      const poRef = (order.customerReferenceNumber || '').toLowerCase();
      const customer = (order.customerName || '').toLowerCase();
      const contract = (order.contractId || order.blanketContractId || '').toLowerCase();
      const project = (order.projectName || '').toLowerCase();
      if (internalRef.includes(q) || poRef.includes(q) || customer.includes(q) || contract.includes(q) || project.includes(q)) return true;
      for (const item of objList<any>(order.items)) {
        if (lowerText(item.description).includes(q)) return true;
      }
      return false;
    });
  }, [loggedBlanketOrders, blanketOrdersSearch]);

  const filteredLoggedOrders = useMemo(() => {
    let base = loggedOrders;
    if (loggedFilterType === 'trade') {
      base = base.filter(o => !isOrderBlanket(o) && !isStockOrder(o) && getOrderPoType(o) === 'Trade');
    } else if (loggedFilterType === 'manufacturing') {
      base = base.filter(o => !isOrderBlanket(o) && !isStockOrder(o) && getOrderPoType(o) === 'Manufacturing');
    } else if (loggedFilterType === 'blanket') {
      base = base.filter(o => isOrderBlanket(o));
    } else if (loggedFilterType === 'stock') {
      base = base.filter(o => isStockOrder(o));
    } else if (loggedFilterType === 'standard') {
      base = base.filter(o => !isOrderBlanket(o) && !isStockOrder(o));
    }

    if (!loggedOrdersSearch.trim()) return base;
    const q = loggedOrdersSearch.toLowerCase().trim();

    return base.filter(order => {
      // 1. Internal reference & PO reference
      const internalRef = (order.internalOrderNumber || '').toLowerCase();
      const poRef = (order.customerReferenceNumber || '').toLowerCase();
      if (internalRef.includes(q) || poRef.includes(q)) return true;

      // 2. Customer name
      const customer = (order.customerName || '').toLowerCase();
      if (customer.includes(q)) return true;

      // 3. Order Date (raw and formatted)
      const orderDateRaw = (order.orderDate || '').toLowerCase();
      const orderDateFormatted = order.orderDate ? new Date(order.orderDate).toLocaleDateString().toLowerCase() : '';
      if (orderDateRaw.includes(q) || orderDateFormatted.includes(q)) return true;

      // 4. Data Entry Timestamp & Submitted By
      const dataEntryRaw = (order.dataEntryTimestamp || '').toLowerCase();
      const dataEntryFormatted = formatOrderTimestamp(order.dataEntryTimestamp).toLowerCase();
      const submittedBy = getSubmittedBy(order).toLowerCase();
      if (dataEntryRaw.includes(q) || dataEntryFormatted.includes(q) || submittedBy.includes(q)) return true;

      // 5. Last Edited Info (Timestamp & User)
      const lastEdited = getLastEditedInfo(order);
      const lastEditedUser = (lastEdited.user || '').toLowerCase();
      const lastEditedTimestamp = formatOrderTimestamp(lastEdited.timestamp).toLowerCase();
      if (lastEditedUser.includes(q) || lastEditedTimestamp.includes(q)) return true;

      // 6. Blanket vs Non-Blanket & PO Classification keywords, contractId, blanketContractId, projectName
      const poType = getOrderPoType(order);
      const poCfg = getPoTypeConfig(poType);
      const isBlanketKeywords = `${poCfg.searchKeywords} normal standard non-blanket non blanket`;
      if (isBlanketKeywords.includes(q)) return true;
      if ((order.contractId || '').toLowerCase().includes(q)) return true;
      if ((order.blanketContractId || '').toLowerCase().includes(q)) return true;
      if (order.projectName && (order.projectName.toLowerCase().includes(q) || `project: ${order.projectName}`.toLowerCase().includes(q) || `project ${order.projectName}`.toLowerCase().includes(q))) return true;
      if (!order.projectName && ('non-project non project nonproject non_project'.includes(q) || q === 'non' || q === 'non-project' || q === 'non project')) return true;

      // 7. Status & Compliance tags
      const status = (order.status || '').toLowerCase();
      if (status.includes(q)) return true;
      if (order.loggingComplianceViolation && 'logging delay delay violation'.includes(q)) return true;
      if (order.status === OrderStatus.NEGATIVE_MARGIN && 'negative margin margin breach'.includes(q)) return true;

      // 8. Line items & components
      const lineCountStr = `${order.items?.length || 0} pos`;
      if (lineCountStr.includes(q) || String(order.items?.length || 0) === q) return true;

      for (const item of objList<any>(order.items)) {
        if (lowerText(item.description).includes(q)) return true;
        if (lowerText(item.unit).includes(q)) return true; // search gap fix: a stored non-text value never stops the search
        if (String(item.quantity).includes(q)) return true;
        if (String(item.pricePerUnit).includes(q)) return true;
        for (const comp of objList<any>(item.components)) {
          if (lowerText(comp.description).includes(q)) return true;
          if (lowerText(comp.componentNumber).includes(q)) return true;
          if (lowerText(comp.source).includes(q)) return true;
        }
      }

      return false;
    });
  }, [loggedOrders, loggedOrdersSearch, loggedFilterType]);

  const requestSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const SortIcon = ({ column }: { column: string }) => {
    if (sortConfig.key !== column) return <i className="fa-solid fa-sort ml-2 opacity-20 group-hover:opacity-100 transition-opacity"></i>;
    return <i className={`fa-solid fa-sort-${sortConfig.direction === 'asc' ? 'up' : 'down'} ml-2 text-blue-600`}></i>;
  };


  // Auto-retrieval of existing POs
  const lastAutoLoadedRef = useRef<string | null>(null);

  // Clear tracking ref when starting a fresh acquisition
  useEffect(() => {
    if (!editingOrderId) lastAutoLoadedRef.current = null;
  }, [editingOrderId]);

  const getOrderContractId = (order: CustomerOrder): string => {
    if (order.contractId) return order.contractId;
    if (order.blanketContractId) return order.blanketContractId;
    return '';
  };

  // R38 B8: one rule for "this PO reference identifies that order", used by the auto-retrieval below and by Save.
  const refIdentifiesOrder = (o: CustomerOrder, ref: string, cust: string): boolean => {
    const normalizedRef = ref.trim().toLowerCase();
    if (!normalizedRef) return false;
    const normalizedCustomerName = orderCustomerKey(cust);
    const oCustRef = o.customerReferenceNumber?.trim().toLowerCase();
    const oIntNum = o.internalOrderNumber?.trim().toLowerCase();
    if (oIntNum && oIntNum === normalizedRef) return true;
    if (oCustRef && oCustRef === normalizedRef) {
      if (!normalizedCustomerName) return true;
      const oCust = orderCustomerKey(o.customerName);
      return (
        oCust === normalizedCustomerName ||
        oCust.includes(normalizedCustomerName) ||
        normalizedCustomerName.includes(oCust)
      );
    }
    return false;
  };

  // R38 B8 fix (v1.0001294): the server's duplicate PO reference rule, and only it, blocks Save: another order that is
  // not REJECTED, of the same customer (exact after trim and lower case), whose customer PO reference equals the
  // reference (exact after trim and lower case). An empty customer is never a duplicate (the server skips it). An empty
  // or blank reference is NOT skipped: the server treats it as the value "(empty)", so a customer can have only one
  // not-rejected order without a PO reference (order fixes v1.0001296, measured by requests on a private server:
  // POST and PUT answer 400 'Duplicate PO reference "(empty)" ...').
  // Looser matches of refIdentifiesOrder (internal numbers, customer names containing each other, empty customer,
  // rejected orders) only warn.
  // R38 B9 (v1.0001305): the customer names are compared as the server compares them (shared/orderInput.js: trimmed, white space
  // runs read as one space, lower case), so "Alpha  Trading" meets the order of "Alpha Trading".
  const serverDuplicateOf = (ref: string, cust: string, ownId: string | null): CustomerOrder | undefined =>
    duplicateOrderOf(existingOrders, ref, cust, ownId);
  // The customer that Save sends (a stock order is saved as "Internal Stock").
  const customerForSave = (): string =>
    (activeTab === 'stock' || isStockOrder({ customerName, customerReferenceNumber })) ? 'Internal Stock' : customerName;
  // R38 B8 fix G2: the reference/customer pair a Save was refused for; the refusal is cleared once either changes.
  const refusedSaveKeyRef = useRef<string | null>(null);
  const saveKey = (ref: string, cust: string) => `${orderRefKey(ref)}\u0000${orderCustomerKey(cust)}`;
  // R38 B8 fix G3: true while the PO reference is being typed key by key (one character added or removed per change)
  // in the focused field. A fresh form then waits until the field is left before it looks the reference up, so a
  // shorter reference passed on the way (PO-B1 on the way to PO-B12) never opens another order.
  const [poRefTyping, setPoRefTyping] = useState(false);
  // Order fixes v1.0001296 (gap a): true while the customer field is being changed in the focused field (keys, paste,
  // a picked suggestion, select-all and delete). A fresh form looks the PO reference up again only once the customer
  // field is left, so a customer passed on the way ("" or "B" on the way to "Beta") never opens another order.
  const [customerTyping, setCustomerTyping] = useState(false);
  // v1.0001299 (G1 of the order form check): the flag is cleared when the form is reset, when the tab or blanket
  // sub-tab changes, and when the customer field leaves the screen. A field removed while it has focus (typing
  // "Internal Stock" switches to the Stock form) gets no blur, so the flag stayed on and a later fresh form did not
  // look its PO reference up until the customer field was focused and left again.
  const customerFieldRef = useCallback((el: HTMLInputElement | null) => { if (!el) setCustomerTyping(false); }, []);
  useEffect(() => { setCustomerTyping(false); }, [activeTab, blanketSubTab]);
  // Gap a: the customer a fresh-form look-up compares with (a stock form compares as "Internal Stock").
  const lookupCustomerOf = (o: CustomerOrder): string =>
    orderCustomerKey(isStockOrder(o) ? 'Internal Stock' : (o.customerName || ''));
  const isOneCharEdit = (prev: string, next: string): boolean => {
    if (Math.abs(prev.length - next.length) !== 1) return false;
    const [shorter, longer] = prev.length < next.length ? [prev, next] : [next, prev];
    let i = 0;
    while (i < shorter.length && shorter[i] === longer[i]) i++;
    return shorter.slice(i) === longer.slice(i + 1);
  };

  // When customerReferenceNumber matches an existing order, auto-populate the form
  useEffect(() => {
    // R38 B8: a warning about another order's reference goes away once the reference no longer identifies another order
    setMessage(m => (m && m.type === 'warning' && (m.text.includes('This form still edits order') || m.text.includes('This form stays a new order'))) ? null : m);
    // R38 B8 fix G2: a refused Save's message goes away once the reference or the customer is changed
    if (refusedSaveKeyRef.current !== null && refusedSaveKeyRef.current !== saveKey(customerReferenceNumber, customerForSave())) {
      refusedSaveKeyRef.current = null;
      setMessage(m => (m && m.type === 'error' && m.text.startsWith('Not saved: PO reference')) ? null : m);
    }
    if (!customerReferenceNumber.trim() || isScanning) return;

    // R38 B8: the order open for editing wins when the reference identifies it (two stored orders may share one reference)
    const editingOrder = editingOrderId ? existingOrders.find(o => o.id === editingOrderId) : undefined;
    const match = (editingOrder && refIdentifiesOrder(editingOrder, customerReferenceNumber, customerName))
      ? editingOrder
      : existingOrders.find(o => refIdentifiesOrder(o, customerReferenceNumber, customerName));
    // R38 B8 fix G1: the other order that makes Save refused (server rule), if any
    const duplicate = editingOrderId ? serverDuplicateOf(customerReferenceNumber, customerForSave(), editingOrderId) : undefined;

    if (match) {
      const isBlanket = loadsAsBlanket(match);
      const isStock = isStockOrder(match);
      if (match.id === editingOrderId) {
        // Ensure the active tab aligns with whether it is a stock, blanket, or normal order
        if (isStock && activeTab !== 'stock') {
          setActiveTab('stock');
          setBlanketOrder(false);
        } else if (isBlanket && (activeTab !== 'blanket' || blanketSubTab !== 'new_blanket')) {
          setActiveTab('blanket');
          setBlanketSubTab('new_blanket');
          setBlanketOrder(true);
        } else if (!isBlanket && !isStock && activeTab !== 'new') {
          setActiveTab('new');
          setBlanketOrder(false);
        }
        return;
      }

      // R38 B8 (ERP-IT18-WRONGORDER): while an existing order is open for editing, a PO reference that identifies
      // ANOTHER order never switches the form to it (the switch dropped the unsaved edits and Save then overwrote the
      // other order). The form keeps editing its own order; a warning names the other order.
      if (editingOrderId) {
        const other = duplicate || match;
        const current = existingOrders.find(o => o.id === editingOrderId);
        const otherName = other.internalOrderNumber || other.customerReferenceNumber || other.id;
        const ownName = current?.internalOrderNumber || current?.customerReferenceNumber || editingOrderId;
        // R38 B8 fix G1: only a server duplicate blocks Save; a looser match says that Save is allowed
        const saveNote = duplicate ? '' : ' Save is allowed: only another order of the same customer (not rejected) with this PO reference blocks Save.';
        // ERP-FB970-S1-WARNING: the 5-second refresh re-runs this look-up; a red 'Not saved: PO reference ...' of a refused Save for
        // this same reference and customer stays on screen (it is cleared when the reference or the customer changes, above).
        const keepRefusedE = refusedSaveKeyRef.current !== null && refusedSaveKeyRef.current === saveKey(customerReferenceNumber, customerForSave());
        setMessage(m => (keepRefusedE && m && m.type === 'error' && m.text.startsWith('Not saved: PO reference')) ? m : {
          type: 'warning',
          text: `PO reference "${customerReferenceNumber.trim()}" already identifies order ${otherName} (${other.customerName || '-'}). This form still edits order ${ownName}: it was not switched and nothing was loaded. Change the PO reference, or close this record and open order ${otherName}.${saveNote}`
        });
        return;
      }

      // R38 B8 fix G3: on a fresh form, no look-up while the reference is still being typed key by key
      // Order fixes v1.0001296 (gap a): nor while the customer field is being changed (looked up once it is left)
      if (poRefTyping || customerTyping) return;

      // Gap a: with a customer on the form, a fresh form opens only an order of that same customer (exact after trim and
      // lower case, the server's duplicate rule). A looser match (customer names containing each other, another
      // customer's internal number) opens nothing: a warning names that order and the form stays a new order.
      // With no customer on the form, the reference alone opens its order, as before.
      const formCust = orderCustomerKey(customerForSave());
      const target = formCust
        ? (lookupCustomerOf(match) === formCust ? match : existingOrders.find(o => lookupCustomerOf(o) === formCust && refIdentifiesOrder(o, customerReferenceNumber, customerName)))
        : match;
      if (!target) {
        const otherName = match.internalOrderNumber || match.customerReferenceNumber || match.id;
        // ERP-FB970-S1-WARNING: as above, a refused Save's red message for this same reference and customer is kept
        const keepRefusedN = refusedSaveKeyRef.current !== null && refusedSaveKeyRef.current === saveKey(customerReferenceNumber, customerForSave());
        setMessage(m => (keepRefusedN && m && m.type === 'error' && m.text.startsWith('Not saved: PO reference')) ? m : {
          type: 'warning',
          text: `PO reference "${customerReferenceNumber.trim()}" already identifies order ${otherName} of customer ${match.customerName || '-'}, not ${customerForSave().trim()}. Nothing was loaded: This form stays a new order for ${customerForSave().trim()}. To edit order ${otherName}, open it from its list or enter its own customer.`
        });
        return;
      }
      const tIsBlanket = loadsAsBlanket(target);
      const tIsStock = isStockOrder(target);

      console.debug(`[OrderManagement] Auto-detected existing PO: ${customerReferenceNumber} (isStock: ${tIsStock}, isBlanket: ${tIsBlanket})`);
      loadOrder(target);
      lastAutoLoadedRef.current = target.id;
      setMessage({
        type: 'info',
        text: `Existing ${tIsStock ? 'Stock Order' : tIsBlanket ? 'Blanket Order' : getOrderPoType(target) === 'Trade' ? 'Trade Order' : 'Manufacturing Order'} identified (${target.internalOrderNumber || target.customerReferenceNumber}). Switched to ${tIsStock ? 'Stock Orders' : tIsBlanket ? 'Blanket Orders' : 'New Orders'} tab.`
      });
    }
  }, [customerReferenceNumber, existingOrders, editingOrderId, isScanning, activeTab, blanketSubTab, customerName, poRefTyping, customerTyping]);

  const hasLoggingViolations = useMemo(() => {
    return loggedOrders.some(o => o.loggingComplianceViolation && !isStockOrder(o));
  }, [loggedOrders]);



  const editStatus = useMemo(() => {
    if (!editingOrderId) return { type: 'new', label: '', isFrozen: false };
    const order = existingOrders.find(o => o.id === editingOrderId);
    if (!order) return { type: 'new', label: '', isFrozen: false };

    const isManager = currentUser.roles?.includes('management') || false;
    if (isManager) {
      return { type: 'warning', label: 'MANAGER OVERRIDE: Edit time limit bypassed.', isFrozen: false };
    }

    const EDITABLE_STATUSES: string[] = [OrderStatus.LOGGED, OrderStatus.NEGATIVE_MARGIN, OrderStatus.IN_HOLD, OrderStatus.REJECTED];
    if (!EDITABLE_STATUSES.includes(String(statusForChecks(order)))) {
      return { type: 'frozen', label: 'This order is locked: it has passed Technical Review and can no longer be edited.' + orderHoldNote(order), isFrozen: true };
    }

    const entrySource = order.dataEntryTimestamp ?? order.orderDate ?? new Date().toISOString();
    const entryTime = new Date(String(entrySource)).getTime();
    const now = new Date().getTime();
    const ageHrs = (now - entryTime) / 3600000;
    const limit = config.settings.orderEditTimeLimitHrs;

    if (ageHrs > limit) {
      return { type: 'frozen', label: `LOCKED: This PO exceeded the ${limit}h edit threshold.`, isFrozen: true };
    }
    return { type: 'warning', label: `EDITABLE: Lifecycle window expires in ${Math.max(0, (limit - ageHrs) * 60).toFixed(0)} mins.`, isFrozen: false };
  }, [editingOrderId, existingOrders, config.settings.orderEditTimeLimitHrs, currentUser]);

  // R38 B9 (v1.0001305): number fields keep what the user typed; nothing is silently replaced by 1. A quantity that is not a
  // number counts 0 in the sums; Save refuses it (the screen's checks, then the server's).
  const qtyForSum = (qty: any): number => {
    const num = Number(qty);
    return Number.isFinite(num) ? num : 0;
  };
  // A stored quantity is shown as stored (0 stays 0); a missing one shows an empty field.
  const storedQty = (qty: any): any => (qty === undefined || qty === null) ? '' : qty;

  const loadOrder = (match: CustomerOrder) => {
    const isBlanket = loadsAsBlanket(match);
    const isStock = isStockOrder(match);
    const resolvedContractId = getOrderContractId(match);

    setCustomerName(isStock ? 'Internal Stock' : (match.customerName || ''));

    let poRef = String(match.customerReferenceNumber || '').trim();
    if (isStock && (!poRef || !poRef.toUpperCase().startsWith('STOCK-'))) {
      poRef = generateStockPoReference(match.internalOrderNumber);
    }
    setCustomerReferenceNumber(poRef || String(match.internalOrderNumber || ''));

    setOrderDate(match.orderDate || today);
    setPaymentSlaDays(isStock ? 0 : (match.paymentSlaDays || config.settings.defaultPaymentSlaDays));
    setAppliesWithholdingTax(isStock ? false : (match.appliesWithholdingTax || false));
    setBlanketOrder(isStock ? false : isBlanket);
    setProjectName(isStock ? '' : (match.projectName || ''));
    setBlanketContractId(isStock ? '' : (match.blanketContractId || resolvedContractId));
    setContractId(isStock ? '' : resolvedContractId);
    const loadedDeliveryDays = isStock ? 0 : (match.targetDeliveryDays || 30);
    setTargetDeliveryDays(loadedDeliveryDays);
    setTargetDeliveryDate(isStock ? '' : (match.targetDeliveryDate || getDatePlusDays(match.orderDate || today, loadedDeliveryDays)));
    // Multi-currency amendment: hydrate currency + conversionRate from the
    // existing record so editing a USD order does not silently reset it to L.E.
    setCurrency(isStock ? 'L.E.' : (match.currency || DEFAULT_CURRENCY));
    setConversionRate(isStock ? 1 : (match.conversionRate || 1));

    setItems((match.items || []).map(it => {
      const rawPrice = it.pricePerUnit ?? (it as any).unitPrice ?? (it as any).price;
      const parsedPrice = Number(rawPrice);
      return {
        ...it,
        taxDetected: true,
        pricePerUnit: Number.isFinite(parsedPrice) ? parsedPrice : 0,
        quantity: storedQty(it.quantity)
      };
    }));

    setEditingOrderId(match.id);
    setLoadedRecordRev((match as any).recordRev);
    if (isStock) {
      setActiveTab('stock');
      setBlanketOrder(false);
    } else if (isBlanket) {
      setActiveTab('blanket');
      setBlanketSubTab('new_blanket');
    } else {
      setActiveTab('new');
    }
    setIsNewCustomerCreated(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const totals = useMemo(() => {
    let subtotal = 0;
    let taxTotal = 0;
    items.forEach(item => {

      const base = qtyForSum(item.quantity) * (Number(item.pricePerUnit) || 0);
      const tax = base * ((Number(item.taxPercent) || 0) / 100);

      subtotal += base;
      taxTotal += tax;
    });
    return { subtotal, taxTotal, total: subtotal + taxTotal };
  }, [items, orderTaxPercent]);

  interface ModelBenchmarkEntry {
    model: string;
    status: 'healthy' | 'error';
    lastResponseTimeMs: number;
    avgResponseTimeMs: number;
    successCount: number;
    errorCount: number;
    lastSuccessTimestamp?: number;
    lastErrorTimestamp?: number;
    lastErrorMessage?: string;
  }

  const BENCHMARK_STORAGE_KEY = 'nexus_ocr_model_benchmarks_v2';

  const getModelBenchmarks = (): Record<string, ModelBenchmarkEntry> => {
    if (typeof window === 'undefined') return {};
    try {
      const raw = localStorage.getItem(BENCHMARK_STORAGE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch (e) {
      return {};
    }
  };

  const saveModelBenchmarks = (table: Record<string, ModelBenchmarkEntry>) => {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(BENCHMARK_STORAGE_KEY, JSON.stringify(table));
    } catch (_) {}
  };

  const recordModelSuccess = (model: string, durationMs: number) => {
    const table = getModelBenchmarks();
    const existing = table[model];
    const newSuccessCount = (existing?.successCount || 0) + 1;
    const newAvg = existing?.avgResponseTimeMs && existing.avgResponseTimeMs < 90000
      ? Math.round((existing.avgResponseTimeMs * 0.4) + (durationMs * 0.6))
      : durationMs;

    table[model] = {
      model,
      status: 'healthy',
      lastResponseTimeMs: durationMs,
      avgResponseTimeMs: newAvg,
      successCount: newSuccessCount,
      errorCount: 0,
      lastSuccessTimestamp: Date.now(),
      lastErrorMessage: undefined
    };
    saveModelBenchmarks(table);
    try {
      localStorage.setItem('nexus_last_working_ai_model', model);
    } catch (_) {}
  };

  const recordModelError = (model: string, errorMsg: string, durationMs: number = 0) => {
    const table = getModelBenchmarks();
    const existing = table[model];
    table[model] = {
      model,
      status: 'error',
      lastResponseTimeMs: durationMs || existing?.lastResponseTimeMs || 999999,
      avgResponseTimeMs: existing?.avgResponseTimeMs || 999999,
      successCount: existing?.successCount || 0,
      errorCount: (existing?.errorCount || 0) + 1,
      lastErrorTimestamp: Date.now(),
      lastErrorMessage: errorMsg
    };
    saveModelBenchmarks(table);
  };

  const cleanAndParseJson = (rawText: string): any => {
    if (!rawText || typeof rawText !== 'string') return {};
    let cleaned = rawText.trim();
    // Remove reasoning thought blocks like <thought>...</thought>
    cleaned = cleaned.replace(/<thought>[\s\S]*?<\/thought>/gi, '').trim();
    // Remove markdown code fences
    cleaned = cleaned.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
    // Extract outermost JSON object { ... }
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace !== -1 && lastBrace >= firstBrace) {
      cleaned = cleaned.substring(firstBrace, lastBrace + 1);
    }
    try {
      return JSON.parse(cleaned);
    } catch (e) {
      console.error('[AI Scan] Failed to parse JSON:', cleaned, e);
      return {};
    }
  };

  const startsWithTime = (text: string) => [
    /^(T|[\s,]+(at\s+)?)(([01]?\d|2[0-3]):[0-5]\d(:([0-5]\d|60))?|24:00(:00)?)(?![\d:])/i,
    /^T([01]\d|2[0-3])([0-5]\d){0,2}(?![\d:])/,
    /^[\s,]+(at\s+)?(0?\d|1[0-2])\s*[ap]\.?m\b/i,
  ].some(time => time.test(text));
  const isZone = (text: string) => {
    if (/^(Z|[+-]\d{2}:?\d{2}|\+\d{2}|(UTC|GMT)(\s*[+-]\d{1,2}(:?\d{2})?)?|(E|C|M|P|AK|A|AE|AC|AW|NZ|CE|EE|WE)[SD]?T|BST|IST|MSK|JST|KST|HKT|SGT|PKT|GST)$/.test(text)) return true;
    try {
      return /^[A-Z][a-z]+\/[A-Z]/.test(text) && Boolean(new Intl.DateTimeFormat('en', { timeZone: text })); // throws on an unknown name
    } catch {
      return false;
    }
  };
  const normalizeDate = (val: any): string => {
    if (!val || typeof val !== 'string') return '';
    const trimmed = val.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    // A time or a zone after a real day keeps the day, also where Date cannot read the two together.
    const rest = trimmed.slice(10);
    if (getStoredDay(trimmed) && (startsWithTime(rest) || isZone(rest.trim()))) return trimmed.slice(0, 10);
    return getWrittenDay(trimmed) || trimmed;
  };

  const normalizeCurrency = (rawCurr: any): Currency => {
    if (!rawCurr || typeof rawCurr !== 'string') return DEFAULT_CURRENCY;
    const upper = rawCurr.trim().toUpperCase();
    if (['EGP', 'LE', 'L.E.', 'E.G.P.', 'POUND', 'EGYPTIAN POUND'].includes(upper)) {
      return 'L.E.';
    }
    if (SUPPORTED_CURRENCIES.includes(upper as Currency)) {
      return upper as Currency;
    }
    return DEFAULT_CURRENCY;
  };

  const handleAIScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || isScanning) return;
    setExternalSubmissionFile(file);
    setIsScanning(true);
    setIsNewCustomerCreated(false);
    setMessage({ type: 'info', text: 'Vision intelligence mapping PO entities...' });

    const perf: Record<string, number> = {};
    const t0 = performance.now();

    try {
      const originalFileBase64 = await new Promise<string>((resolve, reject) => {
        const originalReader = new FileReader();
        originalReader.onload = () => {
          const result = originalReader.result as string;
          const base64 = result?.split(',')[1] || '';
          if (!base64) {
            reject(new Error('Failed to snapshot external submission file.'));
            return;
          }
          resolve(base64);
        };
        originalReader.onerror = () => reject(new Error('Failed to read external submission file.'));
        originalReader.readAsDataURL(file);
      });

      setExternalSubmissionSnapshot({
        name: file.name,
        type: file.type || 'application/octet-stream',
        base64: originalFileBase64
      });

      const isPdfUpload = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      let inputMimeType = file.type || 'application/octet-stream';
      let base64Data = '';
      let parsedPdf: any = null;
      let rankedPages: number[] = [1];
      let primaryPage = 1;
      let extractedPdfText = '';

      const t_read_start = performance.now();
      if (isPdfUpload) {
        setMessage({ type: 'info', text: 'PDF detected. Extracting high-accuracy text and document pages...' });
        const pdfData = new Uint8Array(await file.arrayBuffer());
        parsedPdf = await getDocument({ data: pdfData }).promise;
        
        // Extract digital text from all pages (up to 3 pages)
        const maxTextPages = Math.min(parsedPdf.numPages || 1, 3);
        const textParts: string[] = [];
        for (let p = 1; p <= maxTextPages; p++) {
          try {
            const pageObj = await parsedPdf.getPage(p);
            const tc = await pageObj.getTextContent();
            const pageStr = (tc.items || []).map((it: any) => it?.str || '').join(' ');
            if (pageStr.trim()) {
              textParts.push(`--- Page ${p} ---\n${pageStr}`);
            }
          } catch (err) {
            console.warn(`[AI Scan] Failed to extract text from page ${p}:`, err);
          }
        }
        extractedPdfText = textParts.join('\n\n');

        const t_score_start = performance.now();
        rankedPages = await pickPdfCandidatePages(parsedPdf, 2);
        perf['1_pdf_page_scoring_ms'] = performance.now() - t_score_start;

        primaryPage = rankedPages[0] || 1;
        setMessage({ type: 'info', text: `Scanning page ${primaryPage} with multi-modal AI intelligence...` });
        base64Data = await renderPdfPageToJpegBase64(parsedPdf, primaryPage);
        inputMimeType = 'image/jpeg';
      } else {
        const reader = new FileReader();
        base64Data = await new Promise<string>((res) => {
          reader.onload = () => res((reader.result as string).split(',')[1]);
          reader.readAsDataURL(file);
        });
      }
      perf['1_file_read_ms'] = performance.now() - t_read_start;

      const existingCustomerNames = customers.map(c => c.name).slice(0, 50).join(', ');
      const prompt = `
        Context: The following customers already exist in our database: [${existingCustomerNames}].
        If the customer name on the PO matches an existing customer (e.g. "Unilever Mashreq" vs "Unilever"), you MUST use the exact name from the database.

        CRITICAL BUSINESS CONTEXT:
        - The document is a Purchase Order issued TO us (our company is PACKAGING SERVICES PARTNERS PSP or similar).
        - The "customer" is the BUYING client/organization issuing the PO (e.g. Unilever Mashreq For Manufacturing and Trading (S A E) / Unilever). Look under "Invoice To:", "Send To:", "Delivery Address:", "Requester:", and header logos.
        - NEVER extract our own company/supplier name as the customer.
        - Default items taxPercent to 14 if tax is detected (e.g., Tax Code 64, Input rate - 14% is standard 14% VAT).
        - Convert all dates to YYYY-MM-DD format.

        ${extractedPdfText ? `DOCUMENT EXTRACTED TEXT:\n${extractedPdfText}\n\n` : ''}

        Extract all details from this Purchase Order.
        Structure the response as valid JSON with these keys:
        - customer: { name, email, phone, address, contactName }
        - poRef: (The customer's PO number string, e.g. "PO17431341")
        - paymentSlaDays: (Payment terms in DAYS ONLY as an integer, e.g. 30. Look for Net 30, within 30 days, etc.)
        - paymentFromDelivery: (boolean, true if payment is from delivery date, false if from invoice date)
        - date: (The PO issue date in YYYY-MM-DD format)
        - deliveryDate: (Expected delivery date in YYYY-MM-DD format if found)
        - deliveryTerms: (Free text describing delivery terms or expectations)
        - incoterms: (Incoterms code if found: FOB, CIF, CFR, DDP, DAP, EXW, FCA, CPT, CIP)
        - currency: (Currency code: EGP, USD, EUR, SAR, AED, GBP)
        - partialShipment: (boolean)
        - items: [ { description, quantity, unit, price, taxPercent, deliveryDate?, deliveryTerms? } ]

        Return ONLY the JSON object.
      `;

      const runVisionInference = async (scanBase64Data: string, scanMimeType: string): Promise<string> => {
        if (config.settings.aiProvider === 'claude') {
          // v1.0001235: Claude reads the scan (PDF or image) through the server, which holds the key.
          console.log('[AI Scan] Using Claude model:', config.settings.claudeConfig?.modelName || 'claude-sonnet-5-5');
          const r = await dataService.claudeChat({ prompt: `${prompt}\n\nReturn ONLY the JSON object, no markdown fences.`, attachment: { mimeType: scanMimeType, data: scanBase64Data } });
          const t = (r.text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
          if (!t) throw new Error("Claude returned an empty response.");
          return t;
        }
        if (config.settings.aiProvider === 'gemini') {
          const apiKey = config.settings.geminiConfig?.apiKey;
          const modelName = config.settings.geminiConfig?.modelName || 'gemini-1.5-flash';

          if (!apiKey) {
            throw new Error("Gemini API Key is not configured. Please check Settings > AI Configuration.");
          }

          console.log('[AI Scan] Using Gemini model:', modelName);
          const ai = new GoogleGenAI({ apiKey });
          const response = await ai.models.generateContent({
            model: modelName,
            contents: [
              {
                role: 'user',
                parts: [
                  { inlineData: { mimeType: scanMimeType, data: scanBase64Data } },
                  { text: prompt }
                ]
              }
            ],
            config: { responseMimeType: "application/json" }
          });
          if (!response.text || !response.text.trim()) {
            throw new Error("Gemini returned an empty response.");
          }
          return response.text;
        }

        // v1.0001240 (F6): the server uses the saved key and base URL. v1.0001242: the browser holds only the masked view
        // (hasKey), never the key.
        if (!config.settings.openaiConfig?.hasKey) {
          throw new Error("AI API Key is not configured. Please add your API key in Settings > AI Configuration.");
        }

        // v1.0001241 (AI integration model list): the candidates are the admin's saved model list (DB, read from the
        // server now); the first model that answers wins. No model list lives in the code. v1.0001242: tried in the order of
        // the speed history below (healthy fastest first, untested next, errored last; saved order as tie-break).
        const orderedCandidates = await dataService.getAiModels(config.settings.openaiConfig?.models);
        if (orderedCandidates.length === 0) {
          throw new Error("No AI model is configured. Please add at least one model in Settings > AI Configuration.");
        }
        const benchmarkTable = getModelBenchmarks();

        console.log('[AI Scan] Model order (saved list by health):', orderedCandidates);
        console.table(
          orderedCandidates.map(m => ({
            model: m,
            status: benchmarkTable[m]?.status || 'untested',
            avgMs: benchmarkTable[m]?.avgResponseTimeMs ?? 'N/A',
            errors: benchmarkTable[m]?.errorCount ?? 0
          }))
        );

        const executionLog: Array<{ model: string; status: 'ok' | 'error'; durationMs: number; errorMsg?: string }> = [];

        for (const currentModel of orderedCandidates) {
          const modelStart = performance.now();
          try {
            console.log(`[AI Scan] Requesting model: ${currentModel}...`);
            const shortName = currentModel.split('/')[1]?.split(':')[0] || currentModel;
            setMessage({ type: 'info', text: `Analyzing PO with ${shortName}...` });

            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 22000); // 22s per-model timeout

            const response = await dataService.aiChat({
                  model: currentModel,
                  max_tokens: 2048,
                  messages: [
                    {
                      role: "user",
                      content: [
                        { type: "text", text: prompt },
                        {
                          type: "image_url",
                          image_url: {
                            url: `data:${scanMimeType};base64,${scanBase64Data}`
                          }
                        }
                      ]
                    }
                  ]
            }, controller.signal);

            clearTimeout(timeoutId);
            const duration = Math.round(performance.now() - modelStart);

            const data = await response.json();
            if (!response.ok || data.error) {
              const errMsg = data.error?.message || (typeof data.error === 'string' ? data.error : `HTTP ${response.status}`);
              console.warn(`[AI Scan] Model ${currentModel} failed after ${duration}ms:`, errMsg);
              recordModelError(currentModel, errMsg, duration);
              executionLog.push({ model: currentModel, status: 'error', durationMs: duration, errorMsg: errMsg });
              continue;
            }

            const content = data.choices?.[0]?.message?.content;
            if (content && content.trim()) {
              console.log(`[AI Scan] SUCCESS with model: ${currentModel} in ${duration}ms! (Updated benchmark table)`);
              recordModelSuccess(currentModel, duration);
              executionLog.push({ model: currentModel, status: 'ok', durationMs: duration });

              console.group(`%c[NexusERP] AI OCR Benchmark Table (Updated)`, 'color: #10b981; font-weight: bold;');
              console.table(Object.values(getModelBenchmarks()));
              console.groupEnd();

              return content;
            } else {
              const errMsg = "Model returned empty content payload";
              recordModelError(currentModel, errMsg, duration);
              executionLog.push({ model: currentModel, status: 'error', durationMs: duration, errorMsg: errMsg });
            }
          } catch (err: any) {
            const duration = Math.round(performance.now() - modelStart);
            const errMsg = err.name === 'AbortError' ? 'Request timed out (22s limit)' : (err.message || 'Network error');
            console.warn(`[AI Scan] Error contacting ${currentModel} after ${duration}ms:`, errMsg);
            recordModelError(currentModel, errMsg, duration);
            executionLog.push({ model: currentModel, status: 'error', durationMs: duration, errorMsg: errMsg });
          }
        }

        // Exhaustive failure: all candidate models failed
        const diagnosticList = executionLog
          .map((log, idx) => `• ${log.model} (${(log.durationMs / 1000).toFixed(1)}s): ${log.errorMsg || 'Failed'}`)
          .join('\n');

        console.group('%c[NexusERP] All AI OCR Models Failed', 'color: #ef4444; font-weight: bold;');
        console.table(executionLog);
        console.groupEnd();

        throw new Error(
          `All ${executionLog.length} AI models failed to process this document:\n${diagnosticList}\n\nPlease check your AI settings or network connectivity.`
        );
      };

      const t_ai_primary_start = performance.now();
      let textOutput = await runVisionInference(base64Data, inputMimeType);
      perf['2_ai_primary_inference_ms'] = performance.now() - t_ai_primary_start;
      console.log('[AI Scan] Primary text output:', textOutput);

      const t_parse_start = performance.now();
      let extracted = cleanAndParseJson(textOutput);
      perf['3_json_parse_ms'] = performance.now() - t_parse_start;
      console.log('[AI Scan] Parsed extracted:', extracted);

      const fallbackPage = rankedPages.find(p => p !== primaryPage);
      if (isPdfUpload && parsedPdf && fallbackPage && !hasStrongExtraction(extracted)) {
        console.log('[AI Scan] Primary extraction incomplete. Running fallback scan on page:', fallbackPage);
        setMessage({ type: 'info', text: `Primary page extraction incomplete. Scanning page ${fallbackPage} for missing order details...` });
        const t_fallback_render_start = performance.now();
        const fallbackBase64 = await renderPdfPageToJpegBase64(parsedPdf, fallbackPage);
        perf['3b_pdf_fallback_render_ms'] = performance.now() - t_fallback_render_start;

        const t_ai_fallback_start = performance.now();
        const fallbackTextOutput = await runVisionInference(fallbackBase64, 'image/jpeg');
        perf['3c_ai_fallback_inference_ms'] = performance.now() - t_ai_fallback_start;
        console.log('[AI Scan] Fallback text output:', fallbackTextOutput);

        const t_fallback_parse_start = performance.now();
        const fallbackExtracted = cleanAndParseJson(fallbackTextOutput);
        perf['3d_json_fallback_parse_ms'] = performance.now() - t_fallback_parse_start;

        extracted = mergeExtractionResults(extracted, fallbackExtracted);
        console.log('[AI Scan] Merged extraction result:', extracted);
      }

      const isStockScan = activeTab === 'stock' || customerName === 'Internal Stock';

      if (!isStockScan && !hasStrongExtraction(extracted) && !extracted.customer?.name && !extracted.poRef && (!extracted.items || extracted.items.length === 0)) {
        throw new Error("AI did not detect any valid PO fields from this document. Please check AI settings or enter details manually.");
      }

      if (isStockScan) {
        setCustomerName('Internal Stock');
      } else if (extracted.customer?.name) {
        console.log('[AI Scan] Found customer:', extracted.customer.name);
        const t_crm_start = performance.now();
        // NC3 (ERP-B5-OBS-REDO): white space and case ignored when looking for the customer; the order takes the STORED name
        const wsKey = (x: unknown) => String(x ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
        // ERP-SCAN-NAME-EXACT-FIRST: the exact stored spelling first (older case twins exist), then the trimmed exact one, then case / spaces ignored
        const existingCust = customers.find(c => String(c.name ?? '') === String(extracted.customer.name ?? ''))
          || customers.find(c => String(c.name ?? '').trim() === String(extracted.customer.name ?? '').trim())
          || customers.find(c => wsKey(c.name) === wsKey(extracted.customer.name));
        let storedCustName = existingCust ? String(existingCust.name ?? '') : String(extracted.customer.name ?? '');
        if (!existingCust) {
          console.log('[AI Scan] Creating new customer...');
          const newCust = await dataService.addCustomer({
            name: extracted.customer.name,
            email: extracted.customer.email || '',
            phone: extracted.customer.phone || '',
            address: extracted.customer.address || '',
            paymentTermDays: extracted.paymentSlaDays || config.settings.defaultPaymentSlaDays,
            contactName: extracted.customer.contactName || '',
            contactPhone: extracted.customer.phone || '',
            contactEmail: extracted.customer.email || '',
            contactAddress: extracted.customer.address || ''
          });
          console.log('[AI Scan] New customer created:', newCust);
          if (newCust && typeof newCust.name === 'string' && newCust.name) storedCustName = newCust.name; // the name the server stored
          setCustomers(prev => [...prev, newCust]);
          setIsNewCustomerCreated(true);
        } else {
          console.log('[AI Scan] Existing customer found:', existingCust.name);
        }
        setCustomerName(storedCustName); // R38 B9: never a non-text customer name; NC3: the stored spelling
        if (existingCust) {
          setAppliesWithholdingTax(existingCust.appliesWithholdingTax || false);
        }
        perf['4_crm_lookup_or_create_ms'] = performance.now() - t_crm_start;
      } else {
        console.log('[AI Scan] No customer name found in extraction');
      }

      if (isStockScan) {
        // Ensure auto-generated stock PO reference is never missed or blanked out
        if (extracted.poRef && String(extracted.poRef).trim()) {
          setCustomerReferenceNumber(String(extracted.poRef).trim());
        } else if (!customerReferenceNumber || !customerReferenceNumber.trim()) {
          setCustomerReferenceNumber(`STOCK-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`);
        }
      } else if (extracted.poRef) {
        setCustomerReferenceNumber(String(extracted.poRef).trim());
      }
      if (extracted.date) {
        const normDate = normalizeDate(extracted.date);
        if (normDate) setOrderDate(normDate);
      }

      if (extracted.deliveryDate) {
        const normDeliveryDate = normalizeDate(extracted.deliveryDate);
        if (normDeliveryDate) {
          console.log('[AI Scan] Found delivery date:', normDeliveryDate);
          setTargetDeliveryDate(normDeliveryDate);
          const start = new Date(normalizeDate(extracted.date) || orderDate);
          const end = new Date(normDeliveryDate);
          const diff = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
          if (diff > 0) setTargetDeliveryDays(diff);
        }
      }
      if (extracted.deliveryTerms) {
        console.log('[AI Scan] Found delivery terms:', extracted.deliveryTerms);
      }

      // Extract Incoterms if found
      if (extracted.incoterms) {
        console.log('[AI Scan] Found incoterms:', extracted.incoterms);
      }

      // Extract and normalize currency
      if (extracted.currency) {
        const normCurr = normalizeCurrency(extracted.currency);
        console.log('[AI Scan] Found currency:', extracted.currency, 'normalized:', normCurr);
        setCurrency(normCurr);
      }

      // Extract partial shipment flag
      if (extracted.partialShipment === true) {
        console.log('[AI Scan] Partial shipments allowed');
      }

      // Smart payment SLA parsing - handles string values like "30 days"
      const smartParseDays = (value: any): number | null => {
        if (value === null || value === undefined) return null;
        if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
        if (typeof value === 'string') {
          const match = value.match(/(\d+)/);
          if (match) {
            const num = parseInt(match[1], 10);
            return num > 0 ? num : null;
          }
        }
        return null;
      };

      const parsedPaymentDays = smartParseDays(extracted.paymentSlaDays);
      if (parsedPaymentDays !== null) {
        setPaymentSlaDays(parsedPaymentDays);
        console.log('[AI Scan] Parsed payment SLA:', parsedPaymentDays, 'days',
          extracted.paymentFromDelivery ? '(from delivery date)' : '(from PO/invoice date)');
      }

      if (extracted.items && Array.isArray(extracted.items) && extracted.items.length > 0) {
        console.log('[AI Scan] Found items:', extracted.items.length);
        const t_items_start = performance.now();
        const firstDetectedTax = extracted.items.find((i: any) => i?.taxPercent !== null && i?.taxPercent !== undefined)?.taxPercent;
        const rawTaxNum = typeof firstDetectedTax === 'string' ? parseFloat(firstDetectedTax.replace(/[^\d.]/g, '')) : Number(firstDetectedTax);
        const normalizedOrderTax = Number.isFinite(rawTaxNum) ? rawTaxNum : DEFAULT_TAX_PERCENT;
        setOrderTaxPercent(normalizedOrderTax);
        setItems(extracted.items.map((i: any, idx: number) => {
          const itemQty = Number(i.quantity) || 1;
          const itemPrice = Number(i.price ?? i.unitPrice ?? i.pricePerUnit ?? i.amount ?? i.lineAmount) || 0;
          const itemTaxRaw = typeof i.taxPercent === 'string' ? parseFloat(i.taxPercent.replace(/[^\d.]/g, '')) : Number(i.taxPercent);
          const itemTax = Number.isFinite(itemTaxRaw) ? itemTaxRaw : normalizedOrderTax;

          return {
            id: `temp_${Date.now()}_${idx}`,
            description: i.description || `Item ${idx + 1}`,
            quantity: itemQty,
            unit: i.unit || 'pcs',
            pricePerUnit: itemPrice,
            taxPercent: itemTax,
            taxDetected: true,
            logs: []
          };
        }));
        perf['5_items_mapping_ms'] = performance.now() - t_items_start;
      } else {
        console.log('[AI Scan] No items found in extraction');
      }

      perf['total_ms'] = performance.now() - t0;
      const provider = config.settings.aiProvider === 'gemini'
        ? `Gemini (${config.settings.geminiConfig?.modelName || 'gemini-1.5-flash'})`
        : config.settings.aiProvider === 'claude'
          ? `Claude (${config.settings.claudeConfig?.modelName || 'claude-sonnet-5-5'})`
          : `OpenAI (${config.settings.openaiConfig?.modelName})`;
      console.group(`%c[NexusERP] OCR Profiling — ${provider}`, 'color: #6366f1; font-weight: bold;');
      console.table(
        Object.entries(perf).map(([step, ms]) => ({ step, 'time (ms)': ms.toFixed(2) }))
      );
      console.groupEnd();

      const extractedItemsCount = extracted.items?.length || 0;
      const extractedPo = extracted.poRef ? `PO #${extracted.poRef}` : 'Purchase Order';
      const extractedCust = extracted.customer?.name ? ` for ${extracted.customer.name}` : '';
      setMessage({
        type: 'success',
        text: `Successfully extracted ${extractedPo}${extractedCust} (${extractedItemsCount} line item${extractedItemsCount === 1 ? '' : 's'}).`
      });

    } catch (err: any) {
      perf['total_ms'] = performance.now() - t0;
      console.group('%c[NexusERP] OCR Profiling — FAILED', 'color: #ef4444; font-weight: bold;');
      console.table(
        Object.entries(perf).map(([step, ms]) => ({ step, 'time (ms)': ms.toFixed(2) }))
      );
      console.groupEnd();
      console.error("[AI Scan] Caught error:", err);
      console.error("[AI Scan] Error message:", err.message);
      console.error("[AI Scan] Error stack:", err.stack);
      setMessage({ type: 'error', text: `Extraction failed: ${err.message}` });
    }
    setIsScanning(false);
  };

  const resetForm = (clearMessage = true) => {
    setCustomerName(''); setCustomerReferenceNumber(''); setOrderDate(today);
    setPaymentSlaDays(config.settings.defaultPaymentSlaDays);
    setAppliesWithholdingTax(false);
    setBlanketOrder(activeTab === 'blanket');
    setProjectName('');
    setBlanketContractId('');
    setContractId('');
    setTargetDeliveryDays(30);
    setTargetDeliveryDate(getDatePlusDays(today, 30));
    setOrderTaxPercent(DEFAULT_TAX_PERCENT);
    setCurrency(DEFAULT_CURRENCY);
    setConversionRate(1);
    setItems([{ id: 'temp_1', description: '', quantity: 1, unit: 'pcs', pricePerUnit: 0, taxPercent: DEFAULT_TAX_PERCENT, taxDetected: true, logs: [] }]);
    setEditingOrderId(null);
    setLoadedRecordRev(undefined);
    setCustomerTyping(false); // v1.0001299 (G1): a fresh form never starts with a stale customer-field flag
    if (clearMessage) setMessage(null);
    setIsNewCustomerCreated(false);
    setExternalSubmissionFile(null);
    setExternalSubmissionSnapshot(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  // Close a stored order before a list or the contract screen is shown, or the look-up effect above brings its form tab back
  // (t98). Unsaved edits of that order are dropped, as with Create New. A new form that was never saved is kept.
  const closeOpen = () => { if (editingOrderId) resetForm(); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editStatus.isFrozen) return;

    // Validate: every line item must have positive quantity, price and unit; components are also checked for new orders
    const validationErrors: string[] = [];
    const isInternalStock = isStockOrder({ customerName, customerReferenceNumber });
    // R38 B9 (decision 2): an order names its customer; the same rule and text as the server (shared/orderInput.js).
    // An edit of an older order that never had a customer is left as the server leaves it (only taking a customer off is refused).
    const storedForCustomerRule = editingOrderId ? existingOrders.find(o => o.id === editingOrderId) : undefined;
    if (orderCustomerMissing({ customerName: customerForSave(), customerReferenceNumber }) &&
        !(storedForCustomerRule && orderCustomerMissing(storedForCustomerRule))) validationErrors.push(CUSTOMER_REQUIRED);
    items.forEach((item, idx) => {
      const qty = Number(item.quantity);
      if (!Number.isFinite(qty) || qty <= 0) validationErrors.push(`Item ${idx + 1}: quantity must be greater than 0.`);
      const rawPrice = item.pricePerUnit ?? (item as any).unitPrice ?? (item as any).price;
      const price = Number(rawPrice);
      if (!Number.isFinite(price) || (isInternalStock ? price < 0 : price <= 0)) {
        validationErrors.push(`Item ${idx + 1}: unit price ${isInternalStock ? 'cannot be negative' : 'must be greater than 0'}.`);
      }
      if (!item.unit || String(item.unit).trim() === '') validationErrors.push(`Item ${idx + 1}: unit is required.`);
      if (!editingOrderId) {
        (item.components || []).forEach((comp, cidx) => {
          const cQty = Number(comp.quantity);
          if (!Number.isFinite(cQty) || cQty <= 0) validationErrors.push(`Item ${idx + 1} component ${cidx + 1}: quantity must be greater than 0.`);
          const cost = Number(comp.unitCost);
          if (!Number.isFinite(cost) || cost <= 0) validationErrors.push(`Item ${idx + 1} component ${cidx + 1}: unit cost must be greater than 0.`);
          if (!comp.unit || String(comp.unit).trim() === '') validationErrors.push(`Item ${idx + 1} component ${cidx + 1}: unit is required.`);
        });
      }
    });
    if (validationErrors.length > 0) {
      setMessage({ type: 'error', text: validationErrors.join(' ') });
      return;
    }

    // Normalize quantities and prices before sending
    const normalizedItems = items.map(item => {
      const rawPrice = item.pricePerUnit ?? (item as any).unitPrice ?? (item as any).price;
      const parsedPrice = Number(rawPrice);
      return {
        ...item,
        quantity: Number(item.quantity), // R38 B9: the checked number as typed (a fraction goes to the server, which refuses it with its text)
        pricePerUnit: Number.isFinite(parsedPrice) ? parsedPrice : 0
      };
    });

    try {
      const googleAutoUploadEnabled = !!config.settings.googleDriveConfig?.enabled && !!config.settings.googleDriveConfig?.autoUploadExternalSubmissions;
      const localAutoUploadEnabled = !!config.settings.localStorageConfig?.enabled && !!config.settings.localStorageConfig?.autoUploadExternalSubmissions;
      const dropboxAutoUploadEnabled = !!config.settings.dropboxConfig?.enabled && !!config.settings.dropboxConfig?.autoUploadExternalSubmissions;
      const hasAnyAutoUploadTarget = googleAutoUploadEnabled || localAutoUploadEnabled || dropboxAutoUploadEnabled;
      const submissionFile = externalSubmissionFile || fileInputRef.current?.files?.[0] || null;
      const snapshotToFile = () => {
        if (!externalSubmissionSnapshot) return null;
        const binaryString = atob(externalSubmissionSnapshot.base64);
        const bytes = new Uint8Array(binaryString.length);
        for (let i = 0; i < binaryString.length; i++) {
          bytes[i] = binaryString.charCodeAt(i);
        }
        return new File([bytes], externalSubmissionSnapshot.name || 'external-submission.bin', {
          type: externalSubmissionSnapshot.type || 'application/octet-stream'
        });
      };
      const fallbackOrderFile = (orderLike: { internalOrderNumber?: string; customerReferenceNumber?: string; customerName?: string }) => {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const summary = {
          generatedAt: new Date().toISOString(),
          source: 'OrderManagementSubmitFallback',
          orderId: editingOrderId || null,
          internalOrderNumber: orderLike.internalOrderNumber || null,
          customerReferenceNumber: orderLike.customerReferenceNumber || customerReferenceNumber,
          customerName: orderLike.customerName || customerName,
          orderDate,
          paymentSlaDays,
          appliesWithholdingTax,
          blanketOrder,
          currency,
          conversionRate,
          targetDeliveryDays,
          targetDeliveryDate,
          items: normalizedItems
        };
        const fileName = `${orderLike.internalOrderNumber || 'order'}_${stamp}.json`;
        return new File([JSON.stringify(summary, null, 2)], fileName, { type: 'application/json' });
      };

      const summarizeUploadTargets = (targets: string[]) => {
        if (targets.length === 0) return 'no storage backends';
        return targets.map(target => {
          if (target === 'localStorage') return 'Local Storage';
          if (target === 'dropbox') return 'Dropbox';
          return 'Google Drive';
        }).join(' and ');
      };

      // v1.0001243: only a CONFIGURED target that failed is an upload issue. A target that is switched on but not connected
      // (server: `skipped`, notConfigured: true) is not shown while another target stored the file; the file goes to ONE
      // store and that is enough. Older servers sent the not-configured targets in `errors`: they are filtered here too.
      const NOT_CONFIGURED_TEXT = /is not connected yet|settings are incomplete|are not fully configured/i;
      const realUploadErrors = (errors: Array<{ target: string; message: string; notConfigured?: boolean }>) =>
        (errors || []).filter(entry => !entry.notConfigured && !NOT_CONFIGURED_TEXT.test(String(entry.message || '')));
      const uploadIssuesText = (errors: Array<{ target: string; message: string; notConfigured?: boolean }>) => {
        const real = realUploadErrors(errors);
        return real.length > 0 ? ` Upload issues: ${real.map(entry => `${entry.target}: ${entry.message}`).join(' | ')}` : '';
      };
      const notArchivedText = (err: any) => {
        const detail = String(err?.message || '').replace(/^No storage target stored the file\.\s*/i, '').trim();
        return ` Warning: the source file was NOT archived, no storage target stored it.${detail ? ` ${detail}` : ''}`;
      };

      const tryStorageUpload = async (orderLike: { id?: string; internalOrderNumber?: string; customerReferenceNumber?: string; customerName?: string }) => {
        if (!hasAnyAutoUploadTarget) {
          return { attempted: false, uploadedTargets: [] as string[], errors: [] as Array<{ target: string; message: string }>, googleDrive: null as any, localStorage: null as any, dropbox: null as any };
        }
        const effectiveUploadFile = submissionFile || snapshotToFile() || fallbackOrderFile(orderLike);
        const uploaded = await dataService.uploadExternalSubmission(effectiveUploadFile, {
          orderId: orderLike.id,
          internalOrderNumber: orderLike.internalOrderNumber,
          customerReferenceNumber: orderLike.customerReferenceNumber,
          customerName: orderLike.customerName
        });
        return {
          attempted: true,
          uploadedTargets: uploaded.uploadedTargets || [],
          errors: uploaded.errors || [],
          googleDrive: uploaded.uploads?.googleDrive || null,
          localStorage: uploaded.uploads?.localStorage || null,
          dropbox: uploaded.uploads?.dropbox || null
        };
      };

      const isStock = activeTab === 'stock' || isInternalStock;
      const finalCustomerName = isStock ? 'Internal Stock' : customerName;
      const finalOrderDate = isStock ? (orderDate || today) : orderDate;
      const finalPaymentSlaDays = isStock ? 0 : paymentSlaDays;
      const finalAppliesWithholdingTax = isStock ? false : appliesWithholdingTax;
      const finalTargetDeliveryDays = isStock ? 0 : (Number(targetDeliveryDays) || 0);
      const finalTargetDeliveryDate = isStock ? '' : targetDeliveryDate;
      const finalCurrency = isStock ? 'L.E.' : currency;
      const finalConversionRate = isStock ? 1 : conversionRate;
      const finalBlanketOrder = isStock ? false : blanketOrder;
      const finalProjectName = isStock ? '' : projectName;
      const finalBlanketContractId = isStock ? '' : blanketContractId;
      const finalContractId = isStock ? '' : contractId;

      if (editingOrderId) {
        // R38 B8 fix G1 (v1.0001294): Save is refused on the screen only where the server refuses it (same customer,
        // customer PO reference equal after trim and lower case, other order not rejected); looser matches only warn.
        // When the edited order itself already carries this reference for this customer (two stored orders sharing one
        // reference), the screen leaves the decision to the server, as in v1.0001291.
        const stored = existingOrders.find(o => o.id === editingOrderId);
        // R38 B9: compared as the server compares them (shared/orderInput.js), so a change in white space alone is no change.
        const carriesOwnRef = !!stored &&
          orderRefKey(stored.customerReferenceNumber) === orderRefKey(customerReferenceNumber) &&
          orderCustomerKey(stored.customerName) === orderCustomerKey(finalCustomerName);
        const otherOrder = carriesOwnRef ? undefined : serverDuplicateOf(customerReferenceNumber, finalCustomerName, editingOrderId);
        if (otherOrder) {
          refusedSaveKeyRef.current = saveKey(customerReferenceNumber, finalCustomerName);
          setMessage({ type: 'error', text: customerReferenceNumber.trim()
            ? `Not saved: PO reference ${customerReferenceNumber.trim()} already identifies order ${otherOrder.internalOrderNumber || otherOrder.id} (${otherOrder.customerName || '-'}). No order was changed; change the PO reference first.`
            : `Not saved: PO reference (empty): order ${otherOrder.internalOrderNumber || otherOrder.id} (${otherOrder.customerName || '-'}) already has no PO reference, and a customer can have only one order without one. No order was changed; enter a PO reference first.` });
          return;
        }
        const updatedOrder = await dataService.updateOrder(editingOrderId, {
          customerName: finalCustomerName,
          customerReferenceNumber,
          orderDate: finalOrderDate,
          paymentSlaDays: finalPaymentSlaDays,
          appliesWithholdingTax: finalAppliesWithholdingTax,
          blanketOrder: finalBlanketOrder,
          projectName: finalProjectName,
          blanketContractId: finalBlanketContractId,
          contractId: finalContractId,
          currency: finalCurrency,
          conversionRate: finalConversionRate,
          targetDeliveryDays: finalTargetDeliveryDays,
          targetDeliveryDate: finalTargetDeliveryDate,
          items: normalizedItems as any,
          ...({ recordRev: loadedRecordRev } as any)
        });
        try {
          const uploadResult = await tryStorageUpload(updatedOrder as any);
          if (uploadResult.googleDrive?.webViewLink) {
              await dataService.updateOrder(updatedOrder.id, {
                googleDriveLink: uploadResult.googleDrive.webViewLink,
                googleDriveFileId: uploadResult.googleDrive.id,
                googleDriveFileName: uploadResult.googleDrive.name
              } as any);
          }

          if (uploadResult.uploadedTargets.length > 0) {
            const successText = submissionFile || externalSubmissionSnapshot
              ? `Record updated. Source file archived to ${summarizeUploadTargets(uploadResult.uploadedTargets)}.`
              : `Record updated. Order snapshot archived to ${summarizeUploadTargets(uploadResult.uploadedTargets)}.`;
            const errorText = uploadIssuesText(uploadResult.errors);
            setMessage({ type: errorText ? 'warning' : 'success', text: `${successText}${errorText}` });
          } else if (uploadResult.attempted) {
            setMessage({ type: 'warning', text: `Record updated.${notArchivedText(null)}` });
          } else {
            setMessage({ type: 'success', text: 'Record updated.' });
          }
        } catch (driveError: any) {
          setMessage({ type: 'warning', text: `Record updated successfully.${notArchivedText(driveError)}` });
          resetForm(false); // order fixes v1.0001296: reset BEFORE the reload, so the reloaded list never meets the saved reference on a fresh form (it opened the order just saved and replaced the result message)
          await fetchData();
          return;
        }
      } else {
        // Prevent duplicate PO reference for the same customer on the frontend side.
        // Order fixes v1.0001296 (gap b): the same rule as the server and as Save Modification (serverDuplicateOf): an empty
        // or blank reference counts as "(empty)", a missing stored reference too, and an empty customer is never refused.
        const duplicateOrder = serverDuplicateOf(customerReferenceNumber, finalCustomerName, null);
        if (duplicateOrder) {
          setMessage({ type: 'error', text: customerReferenceNumber.trim()
            ? `Duplicate PO reference ${customerReferenceNumber} already exists for customer ${finalCustomerName}.`
            : `Duplicate PO reference (empty): order ${duplicateOrder.internalOrderNumber || duplicateOrder.id} of customer ${finalCustomerName.trim()} already has no PO reference, and a customer can have only one order without one. Enter a PO reference.` });
          return;
        }

        const newOrder = await dataService.addOrder({
          customerName: finalCustomerName,
          customerReferenceNumber,
          orderDate: finalOrderDate,
          paymentSlaDays: finalPaymentSlaDays,
          appliesWithholdingTax: finalAppliesWithholdingTax,
          blanketOrder: finalBlanketOrder,
          projectName: finalProjectName,
          blanketContractId: finalBlanketContractId,
          contractId: finalContractId,
          currency: finalCurrency,
          conversionRate: finalConversionRate,
          targetDeliveryDays: finalTargetDeliveryDays,
          targetDeliveryDate: finalTargetDeliveryDate,
          items: normalizedItems as any
        });

        if (hasAnyAutoUploadTarget) {
          try {
            const uploadResult = await tryStorageUpload(newOrder as any);
            if (uploadResult.googleDrive?.webViewLink) {
              await dataService.updateOrder(newOrder.id, {
                googleDriveLink: uploadResult.googleDrive.webViewLink,
                googleDriveFileId: uploadResult.googleDrive.id,
                googleDriveFileName: uploadResult.googleDrive.name
              } as any);
            }

            const successText = uploadResult.uploadedTargets.length > 0
              ? `Acquisition committed: PO #${newOrder.customerReferenceNumber} logged as Internal ID: ${newOrder.internalOrderNumber}. Source file archived to ${summarizeUploadTargets(uploadResult.uploadedTargets)}.`
              : `Acquisition committed: PO #${newOrder.customerReferenceNumber} logged as Internal ID: ${newOrder.internalOrderNumber}.`;
            const errorText = uploadResult.uploadedTargets.length > 0 ? uploadIssuesText(uploadResult.errors) : notArchivedText(null);
            setMessage({
              type: errorText ? 'warning' : 'success',
              text: `${successText}${errorText}`
            });
          } catch (driveError: any) {
            setMessage({ type: 'warning', text: `Acquisition committed: PO #${newOrder.customerReferenceNumber} logged as Internal ID: ${newOrder.internalOrderNumber}.${notArchivedText(driveError)}` });
            resetForm(false); // order fixes v1.0001296: reset BEFORE the reload, so the reloaded list never meets the saved reference on a fresh form (it opened the order just saved and replaced the result message)
            await fetchData();
            return;
          }
        } else {
          setMessage({ 
            type: 'success', 
            text: `Acquisition committed: PO #${newOrder.customerReferenceNumber} logged as Internal ID: ${newOrder.internalOrderNumber}` 
          });
        }
      }
      resetForm(false); // order fixes v1.0001296: reset BEFORE the reload, so the reloaded list never meets the saved reference on a fresh form (it opened the order just saved and replaced the result message)
      await fetchData();
    } catch (err: any) {
      // Saved from an old copy: the form stays as typed; only the list is reloaded, so opening the order again gives the current copy.
      if (err && err.code === 'STALE_COPY') {
        setMessage({ type: 'error', text: err.message || '', textAr: err.errorAr });
        await fetchData();
        return;
      }
      // R36 round 3e (validation 6, OB2): show the server's reason (e.g. the refusal of an edit that would make a paid order an internal
      // stock order); dataService passes the server's error text in err.message.
      // R38 B9: the server's text is shown as it is (no "Transaction failed:" in front); the bare words only when it sent none.
      const reason = err && err.message ? String(err.message) : '';
      setMessage({ type: 'error', text: reason || 'Transaction failed.' });
    }
  };



  const handleCustomerBlur = () => {
    if (customerName && !customers.some(c => orderCustomerKey(c.name) === orderCustomerKey(customerName))) {
      setShowAddCustomerModal(true);
    }
  };

  const handleSaveNewCustomer = async (data: any) => {
    try {
      const newCust = await dataService.addCustomer(data);
      setCustomers(prev => [...prev, newCust]);
      setCustomerName(String(newCust?.name ?? data?.name ?? '')); // Ensure exact casing match (R38 B9: never a non-text name)
      setIsNewCustomerCreated(true);
      setShowAddCustomerModal(false);
      setMessage({ type: 'success', text: 'New Customer Entity Registered.' });
    } catch (e: any) {
      // ERP-CUST-CREATE-NOGATE (v1.0001330): the server's reason is shown (e.g. a role that may not create customers, a duplicate name)
      setMessage({ type: 'error', text: (e && e.message) ? `Failed to register customer: ${String(e.message)}` : 'Failed to register customer.' });
    }
  };

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const finalId = contractFormId.trim() || `CON-${Math.floor(100000 + Math.random() * 900000)}`;
      // B10 fix (G3): an ID of only "." or ".." could never be deleted (or edited) from the screen: refuse it here.
      if (finalId === '.' || finalId === '..') {
        setMessage({ type: 'error', text: `Contract ID "${finalId}" is not allowed: a web browser cannot send the ID "." or ".." to the server, so it could not be deleted from the screen. Choose another ID.` });
        return;
      }
      await dataService.addContract({
        id: finalId,
        customerName: contractFormCustomerName.trim(),
        description: contractFormDescription.trim(),
        targetLineItems: contractFormTargetItems.trim(),
        receivedDate: contractFormReceivedDate,
        createdAt: new Date().toISOString()
      });
      setMessage({ type: 'success', text: `Contract "${finalId}" registered successfully.` });
      setContractFormId('');
      setContractFormCustomerName('');
      setContractFormDescription('');
      setContractFormTargetItems('');
      setContractFormReceivedDate(today);
      await fetchData();
      setBlanketSubTab('new_blanket');
    } catch (err: any) {
      setMessage({ type: 'error', text: err.message || 'Failed to create contract.' });
    }
  };

  const startStockOrder = () => {
    resetForm();
    setActiveTab('stock');
    setCustomerName('Internal Stock');
    setCustomerReferenceNumber(generateStockPoReference());
    setOrderDate(today);
    setPaymentSlaDays(0);
    setAppliesWithholdingTax(false);
    setBlanketOrder(false);
    setTargetDeliveryDays(0);
    setTargetDeliveryDate('');
    setOrderTaxPercent(0);
    setCurrency('L.E.');
    setConversionRate(1);
    setItems([{ id: 'temp_1', description: 'Stock Replenishment', quantity: 1, unit: 'pcs', pricePerUnit: 0, taxPercent: 0, taxDetected: true, logs: [] }]);
    setMessage({ type: 'info', text: 'Internal Stock Order initialized. PO Reference auto-generated.' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleDeleteContract = async (id: string) => {
    // R38 B10: same rule as the server (DELETE /api/v1/contracts/:id): any order naming the contract, whatever its status, links it.
    // R38 B10 fix: every result goes to contractListMessage, shown on the Logged Contracts list where Delete is clicked (G1).
    setContractListMessage(null);
    const linked = existingOrders.filter(o => o.contractId === id);
    if (linked.length > 0) {
      setContractListMessage({ type: 'error', text: `Cannot delete contract "${id}" because it has ${linked.length} linked order${linked.length > 1 ? 's' : ''}.` });
      return;
    }
    // G3: a browser drops a path step of only "." or ".." (also when written %2E), so such an ID cannot reach the server from here.
    if (id === '.' || id === '..') {
      setContractListMessage({ type: 'error', text: `Contract "${id}" cannot be deleted from this screen: a web browser cannot send the ID "." or ".." to the server. An administrator can delete it with a direct API request.` });
      return;
    }

    if (!window.confirm(`Are you sure you want to delete contract template "${id}"?`)) return;
    try {
      await dataService.deleteContract(id);
      setContractListMessage({ type: 'success', text: `Contract template "${id}" deleted successfully.` });
      await fetchData();
    } catch (err: any) {
      // A refusal names the linking orders; rejected order numbers (rej_...) are counted, not shown (rejected orders stay out of the Contracts view).
      const nums: string[] = Array.isArray(err?.linkedOrders) ? err.linkedOrders.map((n: any) => String(n)) : [];
      const rej = nums.filter(n => n.startsWith('rej_')).length;
      const parts = [nums.filter(n => !n.startsWith('rej_')).join(', '), rej ? `${rej} rejected order${rej > 1 ? 's' : ''}` : ''].filter(Boolean);
      setContractListMessage({ type: 'error', text: nums.length > 0
        ? `Cannot delete contract "${id}" because it has ${nums.length} linked order${nums.length > 1 ? 's' : ''} (${parts.join(' and ')}).`
        : (err?.message || 'Failed to delete contract template.') });
      await fetchData().catch(() => undefined);
    }
  };

  const startContractOrder = (c: any) => {
    resetForm();
    setCustomerName(String(c.customerName ?? '')); // R38 B9: a contract without a customer name no longer breaks the form
    setContractId(c.id);
    setBlanketOrder(true);
    setBlanketSubTab('new_blanket');
    setMessage({ type: 'info', text: `Contract template "${c.id}" pre-selected. Ready to log blanket order.` });
  };

  const contractColumns: ColumnDef<any>[] = [
    {
      key: 'id',
      label: 'Contract ID',
      sortable: true,
      sortValue: (c) => c.id,
      render: (c) => (
        <div>
          <span className="font-mono text-xs font-black text-teal-600 uppercase">{c.id}</span>
          <div className="text-[9px] text-slate-400 font-bold uppercase mt-0.5">{plainText(c.description)}</div>
        </div>
      )
    },
    {
      key: 'customerName',
      label: 'Customer Name',
      sortable: true,
      sortValue: (c) => c.customerName,
      render: (c) => <span className="font-bold text-slate-800 text-sm">{c.customerName}</span>
    },
    {
      key: 'settlingOrders',
      label: 'Settling Orders',
      sortable: true,
      sortValue: (c) => {
        const linked = existingOrders.filter(o => o.blanketOrder && o.contractId === c.id && o.status !== OrderStatus.REJECTED && (o.status as string) !== 'REJECTED');
        return linked.length;
      },
      render: (c) => {
        const linked = existingOrders.filter(o => o.blanketOrder && o.contractId === c.id && o.status !== OrderStatus.REJECTED && (o.status as string) !== 'REJECTED');
        return (
          <div className="space-y-1">
            {linked.length > 0 ? (
              <span className="px-2 py-0.5 bg-indigo-50 text-indigo-600 border border-indigo-100 rounded text-[9px] font-black uppercase inline-flex items-center gap-1">
                <i className="fa-solid fa-link"></i> {linked.length} Blanket Order{linked.length > 1 ? 's' : ''}
              </span>
            ) : (
              <span className="text-[10px] text-slate-400 italic">No linked blanket orders</span>
            )}
            {linked.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1">
                {linked.map(bo => (
                  <span key={bo.id} className="text-[9px] font-mono font-bold bg-slate-100 px-1.5 py-0.5 rounded text-slate-600">
                    {bo.internalOrderNumber}
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      }
    },
    {
      key: 'receivedDate',
      label: 'Contract Date',
      sortable: true,
      sortValue: (c) => c.receivedDate || c.createdAt || '',
      render: (c) => (
        <span className="text-xs font-bold text-slate-600">
          {new Date(c.receivedDate || c.createdAt || new Date()).toLocaleDateString()}
        </span>
      )
    },
    {
      key: 'actions',
      label: 'Action',
      sortable: false,
      render: (c) => {
        // R38 B10: Delete is offered only for an unlinked contract (no order of any status names it), as the server decides.
        const linkedAll = existingOrders.filter(o => o.contractId === c.id);
        const deleteDisabled = linkedAll.length > 0;
        // B10 fix (G2): the hint names the real link kinds; rejected orders are counted, not named (they stay out of this view).
        const isRej = (o: any) => o.status === OrderStatus.REJECTED || (o.status as string) === 'REJECTED';
        const nRej = linkedAll.filter(isRej).length;
        const nBlk = linkedAll.filter(o => !isRej(o) && o.blanketOrder).length;
        const nOther = linkedAll.length - nRej - nBlk;
        const plural = (n: number, w: string) => `${n} ${w}${n > 1 ? 's' : ''}`;
        const otherLinks = [nRej ? plural(nRej, 'rejected order') : '', nOther ? plural(nOther, 'non-blanket order') : ''].filter(Boolean).join(' and ');
        const deleteHint = [nBlk ? 'linked blanket orders' : '', otherLinks ? `${otherLinks} naming it` : ''].filter(Boolean).join(', plus ');
        return (
          <div className="flex gap-2">
            <button
              onClick={() => startContractOrder(c)}
              className="px-3 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-[9px] font-black uppercase flex items-center gap-1 transition-all"
              title="Create a Blanket Order referencing this contract"
            >
              <i className="fa-solid fa-plus"></i> Log Blanket
            </button>
            <button
              onClick={() => handleDeleteContract(c.id)}
              disabled={deleteDisabled}
              className={`px-3 py-1.5 rounded-lg text-[9px] font-black uppercase flex items-center gap-1 transition-all ${deleteDisabled ? 'bg-slate-100 text-slate-400 border border-slate-200 cursor-not-allowed' : 'bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-100'}`}
              title={deleteDisabled ? `Cannot delete: this contract has ${deleteHint}` : 'Delete this contract template'}
            >
              <i className="fa-solid fa-trash-can"></i> Delete
            </button>
          </div>
        );
      }
    }
  ];

  const sortedAndFilteredContracts = useMemo(() => {
    let result = [...contracts].sort((a, b) => {
      const da = new Date(a.receivedDate || a.createdAt || 0).getTime();
      const db = new Date(b.receivedDate || b.createdAt || 0).getTime();
      return da - db;
    });

    if (contractSearch.trim()) {
      const q = contractSearch.toLowerCase().trim();
      result = result.filter(c => {
        const linked = existingOrders.filter(o => o.blanketOrder && o.contractId === c.id);
        const linkedMatch = linked.some(bo => bo.internalOrderNumber?.toLowerCase().includes(q));
        const dateStr = new Date(c.receivedDate || c.createdAt || '').toLocaleDateString();
        return (
          String(c.id ?? '').toLowerCase().includes(q) ||
          String(c.customerName ?? '').toLowerCase().includes(q) ||
          (c.description || '').toLowerCase().includes(q) ||
          (c.targetLineItems || '').toLowerCase().includes(q) ||
          dateStr.includes(q) ||
          linkedMatch
        );
      });
    }

    return result;
  }, [contracts, contractSearch, existingOrders]);

  return (
    <div className="max-w-[1200px] mx-auto pb-12 space-y-6">
      <div className="flex gap-1 p-1 bg-slate-200 rounded-xl w-fit shadow-inner overflow-x-auto">
        <button
          onClick={() => { setActiveTab('new'); resetForm(); setBlanketOrder(false); }}
          className={`px-8 py-2.5 rounded-lg text-xs font-black uppercase tracking-widest transition-all flex items-center gap-2 whitespace-nowrap ${activeTab === 'new' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
        >
          <i className="fa-solid fa-plus"></i> New Orders
        </button>
        <button
          onClick={() => { setActiveTab('blanket'); resetForm(); setBlanketOrder(true); setContractListMessage(null); }}
          className={`px-8 py-2.5 rounded-lg text-xs font-black uppercase tracking-widest transition-all flex items-center gap-2 whitespace-nowrap ${activeTab === 'blanket' ? 'bg-white text-teal-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
        >
          <i className="fa-solid fa-file-contract"></i> Blanket Orders
        </button>
        <button
          onClick={() => {
            if (editingOrderId) {
              const matchedOrder = existingOrders.find(o => o.id === editingOrderId);
              setActiveTab('stock');
              setCustomerName('Internal Stock');
              if (!customerReferenceNumber || !customerReferenceNumber.trim().toUpperCase().startsWith('STOCK-')) {
                setCustomerReferenceNumber(generateStockPoReference(matchedOrder?.internalOrderNumber));
              }
              setBlanketOrder(false);
              setMessage({ type: 'info', text: 'Switched order to Internal Stock mode. Customer set to "Internal Stock".' });
            } else if (activeTab !== 'stock') {
              startStockOrder();
            }
          }}
          className={`px-8 py-2.5 rounded-lg text-xs font-black uppercase tracking-widest transition-all flex items-center gap-2 whitespace-nowrap ${activeTab === 'stock' ? 'bg-white text-emerald-600 shadow-sm' : 'text-slate-500 hover:text-emerald-600 hover:bg-emerald-50'}`}
        >
          <i className="fa-solid fa-boxes-stacked"></i> Stock Orders
        </button>
        <button
          onClick={() => { closeOpen(); setActiveTab('logged'); }}
          className={`px-8 py-2.5 rounded-lg text-xs font-black uppercase tracking-widest transition-all relative flex items-center gap-2 whitespace-nowrap ${activeTab === 'logged'
            ? (hasLoggingViolations ? 'bg-rose-50 text-rose-600 shadow-sm border border-rose-100' : 'bg-white text-blue-600 shadow-sm')
            : (hasLoggingViolations ? 'text-rose-500 hover:text-rose-700 hover:bg-rose-50' : 'text-slate-500 hover:text-slate-800')
            }`}
        >
          <i className={`fa-solid ${hasLoggingViolations ? 'fa-triangle-exclamation animate-pulse' : 'fa-folder-open'}`}></i> Logged Orders
          {loggedOrders.length > 0 && (
            <span className={`w-5 h-5 text-[10px] flex items-center justify-center rounded-full border-2 border-white font-black ${hasLoggingViolations ? 'bg-rose-600 text-white animate-pulse' : 'bg-blue-600 text-white'
              }`}>{loggedOrders.length}</span>
          )}
        </button>

      </div>

      {activeTab === 'blanket' && (
        <div className="flex gap-2 p-1 bg-slate-100 rounded-xl w-fit shadow-inner">
          <button
            onClick={() => { setBlanketSubTab('new_blanket'); resetForm(); setBlanketOrder(true); }}
            className={`px-6 py-2 rounded-lg text-xs font-black uppercase tracking-widest transition-all ${blanketSubTab === 'new_blanket' ? 'bg-white text-teal-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
          >
            New Blanket Order
          </button>
          <button
            onClick={() => { closeOpen(); setBlanketSubTab('new_contract'); }}
            className={`px-6 py-2 rounded-lg text-xs font-black uppercase tracking-widest transition-all ${blanketSubTab === 'new_contract' ? 'bg-white text-teal-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
          >
            New Contract
          </button>
          <button
            onClick={() => { closeOpen(); setBlanketSubTab('logged_contracts'); setContractListMessage(null); }}
            className={`px-6 py-2 rounded-lg text-xs font-black uppercase tracking-widest transition-all ${blanketSubTab === 'logged_contracts' ? 'bg-white text-teal-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
          >
            Logged Contracts
          </button>
          <button
            onClick={() => { closeOpen(); setBlanketSubTab('logged_blanket'); }}
            className={`px-6 py-2 rounded-lg text-xs font-black uppercase tracking-widest transition-all flex items-center gap-1.5 ${blanketSubTab === 'logged_blanket' ? 'bg-white text-teal-600 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
          >
            <i className="fa-solid fa-layer-group text-[10px]"></i> Logged Blanket Orders ({loggedStats.blanket})
          </button>
        </div>
      )}

      {activeTab === 'new' || activeTab === 'stock' || (activeTab === 'blanket' && blanketSubTab === 'new_blanket') ? (
        <div className="animate-in fade-in duration-500">
          {editStatus.type !== 'new' && (
            <div className={`mb-6 p-4 rounded-2xl border-l-[8px] flex items-center justify-between shadow-lg ${editStatus.type === 'frozen' ? 'bg-rose-50 border-rose-600 text-rose-800' : 'bg-amber-50 border-amber-400 text-amber-800'
              }`}>
              <div className="flex items-center gap-4">
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-white ${editStatus.type === 'frozen' ? 'bg-rose-600' : 'bg-amber-500'}`}>
                  <i className={`fa-solid ${editStatus.type === 'frozen' ? 'fa-lock' : 'fa-hourglass-half'}`}></i>
                </div>
                <div>
                  <p className="text-xs font-black uppercase tracking-tight">{editStatus.label}</p>
                  <p className="text-[10px] font-bold opacity-70">
                    {editStatus.isFrozen ? 'Manual edits disabled.' : 'Initial lifecycle window active.'}
                  </p>
                </div>
              </div>
              {editStatus.isFrozen && <button onClick={() => resetForm()} className="px-4 py-2 bg-rose-600 text-white rounded-lg text-[10px] font-black uppercase">Start Fresh</button>}
            </div>
          )}

          {message && (
            <div className={`mb-6 p-4 rounded-2xl border flex items-center gap-3 animate-in slide-in-from-top-4 ${message.type === 'success' ? 'bg-emerald-50 border-emerald-100 text-emerald-700' :
              message.type === 'info' ? 'bg-blue-50 border-blue-100 text-blue-700' :
              message.type === 'warning' ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-rose-50 border-rose-100 text-rose-700'
              }`} data-message-type={message.type}>
              <i className={`fa-solid ${message.type === 'success' ? 'fa-circle-check' : (message.type === 'error' || message.type === 'warning') ? 'fa-triangle-exclamation' : 'fa-circle-info'}`}></i>
              {bannerText(message)}
            </div>
          )}

          <div className={`bg-white rounded-3xl shadow-sm border border-slate-200 overflow-hidden ${editStatus.isFrozen ? 'opacity-80' : ''}`}>
            <div className="p-6 bg-slate-50 border-b flex justify-between items-center">
              <div className="flex items-center gap-4">
                <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-white shadow-lg transition-colors ${editingOrderId ? (editStatus.isFrozen ? 'bg-rose-600' : 'bg-amber-500') : (activeTab === 'stock' ? 'bg-emerald-600' : 'bg-blue-600')}`}>
                  <i className={`fa-solid ${editingOrderId ? 'fa-pen-to-square' : (activeTab === 'stock' ? 'fa-boxes-stacked' : 'fa-clipboard-list')} text-xl`}></i>
                </div>
                <div>
                  <h2 className="text-xl font-black text-slate-800 uppercase tracking-tight">
                    {activeTab === 'stock' ? 'Stock Order Terminal' : 'Order Management Terminal'}
                  </h2>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">
                    {editingOrderId ? `Modifying Internal ID: ${customerReferenceNumber}` : (activeTab === 'stock' ? 'Initialize Internal Stock Replenishment' : 'Initialize New Transaction Entry')}
                  </p>
                </div>
              </div>
              {editingOrderId && !editStatus.isFrozen && (
                <button onClick={() => resetForm()} className="px-4 py-2 bg-white border border-slate-200 text-slate-600 rounded-xl text-[10px] font-black uppercase hover:bg-slate-50">Create New</button>
              )}
            </div>

            <div className="p-8 space-y-10">
              {!editingOrderId && (
                <div onClick={() => !isScanning && fileInputRef.current?.click()} className="border-2 border-dashed rounded-[2rem] p-10 bg-slate-50 flex flex-col items-center cursor-pointer hover:bg-blue-50 transition-all border-slate-200 hover:border-blue-400 group">
                  <input type="file" ref={fileInputRef} className="hidden" onChange={handleAIScan} />
                  <div className="w-16 h-16 rounded-3xl bg-white shadow-xl flex items-center justify-center mb-4 group-hover:scale-110 transition-transform">
                    <i className={`fa-solid ${isScanning ? 'fa-spinner fa-spin text-blue-600' : 'fa-brain-circuit text-slate-300 group-hover:text-blue-500'} text-3xl transition-colors`}></i>
                  </div>
                  <span className="text-[10px] font-black uppercase text-slate-400 tracking-widest">{isScanning ? 'Syncing Intelligence...' : 'Automated Vision Scan (OCR)'}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-10">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                  <div className="space-y-2 relative">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 flex justify-between items-center">
                      <span>PO Reference Number</span>
                      {activeTab === 'stock' && (
                        <span className="text-[8px] font-bold text-emerald-600 uppercase bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">Auto-Generated</span>
                      )}
                    </label>
                    <input
                      disabled={editStatus.isFrozen}
                      className="w-full p-4 border-2 border-slate-100 rounded-2xl bg-slate-50 outline-none focus:bg-white focus:border-blue-500 font-bold transition-all shadow-inner"
                      placeholder="e.g. PO-1029"
                      value={customerReferenceNumber}
                      onChange={e => { setPoRefTyping(isOneCharEdit(customerReferenceNumber, e.target.value)); setCustomerReferenceNumber(e.target.value); }}
                      onBlur={() => setPoRefTyping(false)}
                    />
                  </div>
                  {activeTab === 'stock' && (
                    <div className="md:col-span-2 p-4 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center text-lg shrink-0">
                        <i className="fa-solid fa-boxes-stacked"></i>
                      </div>
                      <div>
                        <div className="text-xs font-black text-emerald-900 uppercase tracking-tight">Internal Stock Replenishment Order</div>
                        <div className="text-[11px] text-emerald-700 font-medium mt-0.5">
                          Standard commercial customer fields (Entity Name, Payment SLA, Target Delivery, Currency L.E., 1% Tax) are omitted and pre-configured with internal stock defaults.
                        </div>
                      </div>
                    </div>
                  )}

                  {activeTab !== 'stock' && (
                    <>
                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 flex justify-between items-center">
                          <span>Customer Entity Name</span>
                          {customerName === 'Internal Stock' ? (
                            <span className="text-[8px] font-black text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full border border-emerald-200">
                              Special: Internal Stock
                            </span>
                          ) : customerName && (
                            <span className={`text-[8px] px-2 py-0.5 rounded-full border transition-all ${isNewCustomerCreated
                              ? 'bg-emerald-100 text-emerald-700 border-emerald-200 animate-pulse'
                              : (customers.some(c => orderCustomerKey(c.name) === orderCustomerKey(customerName))
                                ? 'bg-blue-100 text-blue-700 border-blue-200'
                                : 'bg-slate-100 text-slate-400 border-slate-200')
                              }`}>
                              {isNewCustomerCreated
                                ? 'New Auto-Registered Entity'
                                : (customers.some(c => orderCustomerKey(c.name) === orderCustomerKey(customerName))
                                  ? 'Matched with CRM Profile'
                                  : 'Manual/Unmapped Entity')}
                            </span>
                          )}
                        </label>
                        <input
                          disabled={editStatus.isFrozen}
                          className="w-full p-4 border-2 border-slate-100 rounded-2xl outline-none font-bold transition-all shadow-inner bg-slate-50 focus:bg-white focus:border-blue-500"
                          placeholder="Enter Legal Entity Name..."
                          ref={customerFieldRef}
                          value={customerName}
                          list="crm-customer-suggestions"
                          onChange={e => {
                            const newName = e.target.value;
                            setCustomerTyping(true); // order fixes gap a: look up only once the field is left
                            setCustomerName(newName);
                            setIsNewCustomerCreated(false);
                            if (newName.trim().toLowerCase() === 'internal stock') {
                              setActiveTab('stock');
                              if (!customerReferenceNumber || !customerReferenceNumber.trim().toUpperCase().startsWith('STOCK-')) {
                                const matchedOrder = editingOrderId ? existingOrders.find(o => o.id === editingOrderId) : undefined;
                                setCustomerReferenceNumber(generateStockPoReference(matchedOrder?.internalOrderNumber));
                              }
                              setBlanketOrder(false);
                            } else {
                              const matchCust = customers.find(c => String(c.name ?? '').toLowerCase() === newName.toLowerCase());
                              if (matchCust && matchCust.appliesWithholdingTax !== undefined) {
                                setAppliesWithholdingTax(matchCust.appliesWithholdingTax);
                              }
                            }
                          }}
                          onBlur={() => { setCustomerTyping(false); handleCustomerBlur(); }}
                          required
                        />
                        <datalist id="crm-customer-suggestions">
                          {customers.map(c => (
                            <option key={c.id} value={c.name} />
                          ))}
                        </datalist>
                      </div>

                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">PO Received Date</label>
                        <input
                          disabled={editStatus.isFrozen}
                          type="date"
                          max={localDay(new Date())} // HTML5 constraint
                          className={`w-full p-4 border-2 rounded-2xl outline-none font-bold transition-all shadow-inner ${isLaterThanToday(orderDate)
                            ? 'bg-rose-50 border-rose-200 text-rose-600 focus:border-rose-400'
                            : 'bg-slate-50 border-slate-100 focus:bg-white focus:border-blue-500'
                            }`}
                          value={getStoredDay(orderDate)}
                          onChange={e => {
                            const newPoDate = e.target.value;
                            setOrderDate(newPoDate);
                            // R38 B9: a cleared or invalid date no longer throws "Invalid time value"; the delivery figures wait for a valid date.
                            if (deliveryInputMode === 'days') {
                              const day = getDay(newPoDate);
                              const deliveryDay = day && addDays(day, Number(targetDeliveryDays) || 0);
                              if (deliveryDay) setTargetDeliveryDate(deliveryDay);
                            } else {
                              const start = new Date(newPoDate);
                              const end = new Date(targetDeliveryDate);
                              const diff = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
                              if (Number.isFinite(diff)) setTargetDeliveryDays(diff);
                            }
                          }}
                          required
                        />
                        {isLaterThanToday(orderDate) && (
                          <div className="text-[9px] font-black text-rose-500 uppercase tracking-widest ml-1 flex items-center gap-1 animate-pulse">
                            <i className="fa-solid fa-circle-exclamation"></i> Future dates are not allowed
                          </div>
                        )}
                      </div>

                      <div className="space-y-2 col-span-1 md:col-span-1">
                        <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1 flex justify-between">
                          <span>Target Delivery</span>
                          <div className="flex bg-slate-200 rounded-lg p-0.5 gap-1">
                            <button type="button" onClick={() => setDeliveryInputMode('days')} className={`px-2 py-0.5 rounded-md text-[8px] transition-all ${deliveryInputMode === 'days' ? 'bg-white shadow-sm text-blue-600' : 'text-slate-500'}`}>DAYS</button>
                            <button type="button" onClick={() => setDeliveryInputMode('date')} className={`px-2 py-0.5 rounded-md text-[8px] transition-all ${deliveryInputMode === 'date' ? 'bg-white shadow-sm text-blue-600' : 'text-slate-500'}`}>DATE</button>
                          </div>
                        </label>

                        {deliveryInputMode === 'days' ? (
                          <div className="relative">
                            <input
                              disabled={editStatus.isFrozen}
                              type="number"
                              className="w-full p-4 border-2 border-slate-100 rounded-2xl bg-slate-50 outline-none focus:bg-white focus:border-blue-500 font-bold transition-all shadow-inner pr-16"
                              value={targetDeliveryDays}
                              onChange={e => {
                                const val = e.target.value === '' ? '' : parseInt(e.target.value);
                                setTargetDeliveryDays(val);
                                if (val !== '' && orderDate) {
                                  const day = getDay(orderDate);
                                  const deliveryDay = day && addDays(day, Number(val));
                                  if (deliveryDay) setTargetDeliveryDate(deliveryDay); // R38 B9: invalid order date guarded
                                }
                              }}
                            />
                            <div className="absolute right-4 top-1/2 -translate-y-1/2 text-[10px] font-black text-slate-300 uppercase">Days</div>
                          </div>
                        ) : (
                          <input
                            disabled={editStatus.isFrozen}
                            type="date"
                            className="w-full p-4 border-2 border-slate-100 rounded-2xl bg-slate-50 outline-none focus:bg-white focus:border-blue-500 font-bold transition-all shadow-inner"
                            value={targetDeliveryDate}
                            onChange={e => {
                              const val = e.target.value;
                              setTargetDeliveryDate(val);
                              if (val && orderDate) {
                                const start = new Date(orderDate);
                                const end = new Date(val);
                                const diff = Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
                                if (Number.isFinite(diff)) setTargetDeliveryDays(diff); // R38 B9: invalid order date guarded
                              }
                            }}
                          />
                        )}

                        <div className="px-2 pt-1 flex justify-between items-center opacity-60">
                          <span className="text-[9px] font-bold text-slate-400 uppercase">
                            {deliveryInputMode === 'days' ? `Scheduled: ${targetDeliveryDate}` : `Calculated: ${targetDeliveryDays} Days`}
                          </span>
                        </div>
                      </div>

                      {/* Compact fields row: Payment SLA, Tax %, Currency (unchanged sizes/positions) */}
                      <div className="flex flex-row gap-4 items-start">
                        <div className="flex-2 space-y-1.5">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Payment SLA (Days)</label>
                          <input
                            disabled={editStatus.isFrozen}
                            type="number"
                            className="w-full p-2.5 border-2 border-slate-100 rounded-xl bg-slate-50 outline-none focus:bg-white focus:border-blue-500 font-bold transition-all shadow-inner"
                            placeholder="e.g. 30"
                            value={paymentSlaDays}
                            onChange={e => setPaymentSlaDays(parseInt(e.target.value) || 0)}
                            required
                          />
                        </div>
                        <div className="flex-1 space-y-1.5">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Tax %</label>
                          <input
                            disabled={editStatus.isFrozen}
                            type="number"
                            step="any"
                            className="w-full p-2.5 border-2 border-slate-100 rounded-xl bg-slate-50 outline-none focus:bg-white focus:border-blue-500 font-bold transition-all shadow-inner text-center"
                            value={orderTaxPercent}
                            onChange={e => setOrderTaxPercent(parseFloat(e.target.value) || 0)}
                          />
                        </div>
                        <div className="flex-1 space-y-1.5">
                          <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Currency</label>
                          <select
                            disabled={editStatus.isFrozen}
                            className="w-full p-2.5 border-2 border-slate-100 rounded-xl bg-slate-50 outline-none focus:bg-white focus:border-blue-500 font-bold transition-all shadow-inner"
                            value={currency}
                            onChange={e => setCurrency(e.target.value as Currency)}
                            title="Order currency. Prices on this order are denominated in this currency. Defaults to L.E."
                          >
                            {SUPPORTED_CURRENCIES.map(c => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Blanket Contract ID select (rendered only inside blanket orders tab) */}
                      {activeTab === 'blanket' && (
                        <div className="flex flex-row gap-4 items-start">
                          <div className="flex-2 space-y-1.5">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Project Name</label>
                            <input
                              disabled={editStatus.isFrozen}
                              className="w-full p-2.5 border-2 border-slate-100 rounded-xl bg-slate-50 outline-none focus:bg-white focus:border-indigo-500 font-bold transition-all shadow-inner"
                              placeholder="e.g. Project Alpha"
                              value={projectName}
                              onChange={e => setProjectName(e.target.value)}
                            />
                          </div>
                          <div className="flex-2 space-y-1.5">
                            <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Linked Contract Reference</label>
                            <select
                              disabled={editStatus.isFrozen}
                              className="w-full p-2.5 border-2 border-slate-100 rounded-xl bg-slate-50 outline-none focus:bg-white focus:border-indigo-500 font-bold transition-all shadow-inner"
                              value={contractId}
                              onChange={e => setContractId(e.target.value)}
                            >
                              <option value="">— None (No Contract Linked) —</option>
                              {contracts
                                .filter(c => orderCustomerKey(c.customerName) === orderCustomerKey(customerName))
                                .map(c => (
                                  <option key={c.id} value={c.id}>{c.id} — {c.customerName}</option>
                                ))}
                            </select>
                            {customerName.trim() === '' ? (
                              <div className="text-[9px] font-black text-amber-600 uppercase tracking-widest ml-1 flex items-center gap-1 mt-1">
                                <i className="fa-solid fa-triangle-exclamation"></i> Please enter/select a customer name to filter available contracts.
                              </div>
                            ) : contracts.filter(c => orderCustomerKey(c.customerName) === orderCustomerKey(customerName)).length === 0 ? (
                              <div className="text-[9px] font-black text-rose-500 uppercase tracking-widest ml-1 flex items-center gap-1 mt-1">
                                <i className="fa-solid fa-circle-xmark"></i> No logged contracts found for customer "{customerName}".
                              </div>
                            ) : null}
                            {contractId && (
                              <div className="text-[9px] font-black text-teal-600 uppercase tracking-widest ml-1 flex items-center gap-1 animate-pulse mt-1">
                                <i className="fa-solid fa-link"></i> Linked to contract reference {contractId}.
                              </div>
                            )}
                          </div>
                          <div className="flex-1"></div>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {activeTab !== 'stock' && (
                  <div className="p-4 bg-indigo-50 border border-indigo-100 rounded-2xl flex items-start gap-4">
                    <div className="flex-1">
                      <label className="flex items-center gap-3 cursor-pointer">
                        <input
                          disabled={editStatus.isFrozen}
                          type="checkbox"
                          className="w-5 h-5 rounded text-indigo-600 focus:ring-indigo-500"
                          checked={appliesWithholdingTax}
                          onChange={e => setAppliesWithholdingTax(e.target.checked)}
                        />
                        <span className="text-sm font-bold text-slate-800">Apply 1% Withholding Tax Deduction for this Order</span>
                      </label>
                      <p className="text-xs text-slate-500 mt-1 pl-8 font-medium">If enabled, the customer is expected to pay exactly 99% of the PO value, plus provide a WHT certificate in the Finance module.</p>
                    </div>
                    <div className="w-10 h-10 bg-indigo-100 rounded-lg flex items-center justify-center text-indigo-500 shrink-0">
                      <i className="fa-solid fa-file-invoice-dollar"></i>
                    </div>
                  </div>
                )}

                <div className="space-y-6">
                  <div className="flex justify-between items-center border-b border-slate-100 pb-2">
                    <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Transaction Line Items</h4>
                  </div>
                  {items.map((item, idx) => {
                    const lineTotal = qtyForSum(item.quantity) * (Number(item.pricePerUnit) || 0);
                    return (
                      <div key={item.id} className="p-6 bg-slate-50/50 rounded-3xl border border-slate-100 group hover:border-blue-200 transition-all">
                        <div className="flex flex-col lg:flex-row gap-4">
                          <div className="flex-[3] space-y-1.5">
                            <label className="text-9px font-black text-slate-400 uppercase">Part/Service Description</label>
                            <input disabled={editStatus.isFrozen} className="w-full p-3 border-2 border-white rounded-xl bg-white font-bold outline-none focus:border-blue-500 transition-all shadow-sm" value={item.description} onChange={e => { const n = [...items]; n[idx].description = e.target.value; setItems(n); }} required />
                          </div>
                          <div className="flex-1 space-y-1.5">
                            <label className="text-9px font-black text-slate-400 uppercase">Quantity</label>
                            <input disabled={editStatus.isFrozen} type="number" step="any" className="w-full p-3 border-2 border-white rounded-xl bg-white font-bold text-center shadow-sm" value={item.quantity as any} onChange={e => { const n = [...items]; n[idx] = { ...n[idx], quantity: e.target.value as any }; setItems(n); }} />
                          </div>
                          <div className="flex-1 space-y-1.5">
                            <label className="text-9px font-black text-slate-400 uppercase">Unit price ({currency})</label>
                            <input disabled={editStatus.isFrozen} type="number" step="any" className="w-full p-3 border-2 border-white rounded-xl bg-white font-black text-emerald-600 shadow-sm" value={item.pricePerUnit as any} onChange={e => { const n = [...items]; n[idx] = { ...n[idx], pricePerUnit: e.target.value as any }; setItems(n); }} />
                          </div>
                          <div className="flex-1 space-y-1.5">
                            <label className="text-9px font-black text-slate-400 uppercase">Line Net</label>
                            <div className="w-full p-3 bg-slate-50 border-2 border-slate-100 rounded-xl text-slate-500 font-black text-right text-xs">
                              {lineTotal.toLocaleString()}
                            </div>
                          </div>
                          {!editStatus.isFrozen && (
                            <button type="button" onClick={() => setItems(items.filter((_, i) => i !== idx))} className="p-3 text-slate-300 hover:text-rose-500 transition-colors"><i className="fa-solid fa-trash-can"></i></button>
                          )}
                        </div>
                      </div>
                    );
                  })}
{!editStatus.isFrozen && (
                     <div className="space-y-4">
                       <button type="button" onClick={() => setItems([...items, { id: `temp_${Date.now()}`, description: '', quantity: 1, unit: 'pcs', pricePerUnit: 0, taxPercent: orderTaxPercent, taxDetected: true, logs: [] }])} className="px-6 py-3 bg-white border border-blue-100 text-blue-600 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-blue-50 transition-all flex items-center gap-2">
                         <i className="fa-solid fa-plus"></i> Append Line Item
                       </button>
                     </div>
                   )}
                 </div>

                <div className="bg-slate-900 p-10 rounded-[3rem] text-white flex flex-col lg:flex-row justify-between items-center gap-10 shadow-2xl relative overflow-hidden">
                  <div className="absolute top-0 right-0 p-8 opacity-5"><i className="fa-solid fa-coins text-9xl"></i></div>
                  <div className="flex flex-col md:flex-row gap-12 relative z-10">
                    <div><div className="text-[10px] opacity-40 uppercase font-black tracking-widest">Subtotal Value</div><div className="text-3xl font-black">{totals.subtotal.toLocaleString()} <span className="text-sm opacity-30">{currency}</span></div></div>
                    <div><div className="text-[10px] opacity-40 uppercase font-black tracking-widest text-rose-400">Total Tax</div><div className="text-3xl font-black text-rose-400">{totals.taxTotal.toLocaleString()}</div></div>
                    <div><div className="text-[10px] opacity-40 uppercase font-black tracking-widest text-emerald-400">Grand Transaction Total</div><div className="text-4xl font-black text-emerald-400">{totals.total.toLocaleString()}</div></div>
                  </div>
                  <button
                    disabled={editStatus.isFrozen || isLaterThanToday(orderDate)}
                    type="submit"
                    className={`px-16 py-5 rounded-3xl font-black uppercase text-sm tracking-[0.2em] transition-all active:scale-95 shadow-xl relative z-10 ${editStatus.isFrozen || isLaterThanToday(orderDate)
                      ? 'bg-slate-700 text-slate-500 cursor-not-allowed opacity-50'
                      : (editingOrderId ? 'bg-amber-600 hover:bg-amber-700' : activeTab === 'stock' ? 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-900/30' : 'bg-blue-600 hover:bg-blue-700')
                      }`}
                  >
                    {editStatus.isFrozen ? 'LOCKED' : (editingOrderId ? 'Save Modification' : activeTab === 'stock' ? 'Commit Stock Order' : 'Commit Acquisition')}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      ) : (activeTab === 'blanket' && blanketSubTab === 'new_contract') ? (
        <div className="animate-in fade-in duration-500">
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden">
            <div className="p-6 bg-slate-50 border-b flex justify-between items-center">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-teal-600 flex items-center justify-center text-white shadow-lg">
                  <i className="fa-solid fa-file-contract text-xl"></i>
                </div>
                <div>
                  <h2 className="text-xl font-black text-slate-800 uppercase tracking-tight">Contract Registry Terminal</h2>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Define new framework contract agreements</p>
                </div>
              </div>
            </div>

            <div className="p-8">
              {message && (
                <div className={`mb-6 p-4 rounded-2xl border flex items-center gap-3 animate-in slide-in-from-top-4 ${message.type === 'success' ? 'bg-emerald-50 border-emerald-100 text-emerald-700' : 'bg-rose-50 border-rose-100 text-rose-700'}`}>
                  <i className={`fa-solid ${message.type === 'success' ? 'fa-circle-check' : 'fa-triangle-exclamation'}`}></i>
                  {bannerText(message)}
                </div>
              )}

              <form onSubmit={handleCreateContract} className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Contract ID (Optional)</label>
                    <div className="text-[9px] text-slate-400 font-bold ml-1 uppercase">Leave blank to auto-generate a unique ID (e.g. CON-123456)</div>
                    <input
                      type="text"
                      className="w-full p-4 border-2 border-slate-100 rounded-2xl bg-slate-50 outline-none focus:bg-white focus:border-teal-500 font-bold transition-all shadow-inner"
                      placeholder="e.g. CON-2026-08"
                      value={contractFormId}
                      onChange={e => setContractFormId(e.target.value)}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Customer Name</label>
                    <div className="text-[9px] text-slate-400 font-bold ml-1 uppercase">Select target client from CRM</div>
                    <select
                      required
                      className="w-full p-4 border-2 border-slate-100 rounded-2xl bg-slate-50 outline-none focus:bg-white focus:border-teal-500 font-bold transition-all shadow-inner"
                      value={contractFormCustomerName}
                      onChange={e => setContractFormCustomerName(e.target.value)}
                    >
                      <option value="">— Select Customer —</option>
                      {customers.map(c => (
                        <option key={c.id} value={c.name}>{c.name}</option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Received Date</label>
                    <div className="text-[9px] text-slate-400 font-bold ml-1 uppercase">Date the contract was received</div>
                    <input
                      type="date"
                      required
                      className="w-full p-4 border-2 border-slate-100 rounded-2xl bg-slate-50 outline-none focus:bg-white focus:border-teal-500 font-bold transition-all shadow-inner"
                      value={contractFormReceivedDate}
                      onChange={e => setContractFormReceivedDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Contract Description</label>
                  <textarea
                    required
                    rows={4}
                    className="w-full p-4 border-2 border-slate-100 rounded-2xl bg-slate-50 outline-none focus:bg-white focus:border-teal-500 font-bold transition-all shadow-inner"
                    placeholder="Enter detailed scope, terms, and agreements..."
                    value={contractFormDescription}
                    onChange={e => setContractFormDescription(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Contract Target Line Items</label>
                  <textarea
                    required
                    rows={3}
                    className="w-full p-4 border-2 border-slate-100 rounded-2xl bg-slate-50 outline-none focus:bg-white focus:border-teal-500 font-bold transition-all shadow-inner"
                    placeholder="Describe target items, volumes, and quantities..."
                    value={contractFormTargetItems}
                    onChange={e => setContractFormTargetItems(e.target.value)}
                  />
                </div>

                <div className="pt-4">
                  <button
                    type="submit"
                    className="px-12 py-4 bg-teal-600 hover:bg-teal-700 text-white rounded-3xl font-black uppercase text-xs tracking-wider transition-all active:scale-95 shadow-xl shadow-teal-100"
                  >
                    Register Contract Template
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      ) : (activeTab === 'blanket' && blanketSubTab === 'logged_contracts') ? (
        <div className="animate-in fade-in duration-500">
          <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden min-h-[50vh]">
            <div className="p-6 bg-slate-50 border-b flex justify-between items-center flex-wrap gap-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-teal-600 flex items-center justify-center text-white shadow-lg">
                  <i className="fa-solid fa-file-contract text-xl"></i>
                </div>
                <div>
                  <h2 className="text-xl font-black text-slate-800 uppercase tracking-tight">Logged Contracts</h2>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">View framework contracts and linked blanket order references</p>
                </div>
              </div>
              {/* Search Box */}
              <div className="relative w-full md:w-80">
                <input
                  type="text"
                  className="w-full pl-10 pr-4 py-2 border-2 border-slate-100 rounded-xl bg-slate-50 text-xs font-bold outline-none focus:bg-white focus:border-teal-500 transition-all shadow-inner"
                  placeholder="Search contract ID, customer, etc..."
                  value={contractSearch}
                  onChange={e => setContractSearch(e.target.value)}
                />
                <i className="fa-solid fa-magnifying-glass absolute left-3.5 top-3 text-slate-400 text-xs"></i>
              </div>
            </div>

            {contractListMessage && (
              <div role={contractListMessage.type === 'error' ? 'alert' : 'status'} data-testid="contract-list-message" data-message-type={contractListMessage.type}
                className={`mx-6 mt-4 p-4 rounded-2xl border flex items-center gap-3 ${contractListMessage.type === 'success' ? 'bg-emerald-50 border-emerald-100 text-emerald-700' : 'bg-rose-50 border-rose-100 text-rose-700'}`}>
                <i className={`fa-solid ${contractListMessage.type === 'success' ? 'fa-circle-check' : 'fa-triangle-exclamation'}`}></i>
                <span className="text-xs font-bold">{contractListMessage.text}</span>
                <button type="button" onClick={() => setContractListMessage(null)} className="ml-auto text-[10px] font-black uppercase opacity-60 hover:opacity-100" title="Close message">
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>
            )}

            <div className="overflow-x-auto">
              <SortableTable
                columns={contractColumns}
                data={sortedAndFilteredContracts}
                rowKey={(c) => c.id}
                emptyMessage="No logged contracts found"
                storageKey="order-logged-contracts-table"
              />
            </div>
          </div>
        </div>
      ) : (activeTab === 'blanket' && blanketSubTab === 'logged_blanket') ? (
        <div className="animate-in fade-in duration-500">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden min-h-[50vh]">
            <div className="p-6 bg-slate-50 border-b flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-teal-600 flex items-center justify-center text-white shadow-lg">
                  <i className="fa-solid fa-layer-group text-xl"></i>
                </div>
                <div>
                  <h2 className="text-xl font-black text-slate-800 uppercase tracking-tight">Logged Blanket Orders</h2>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Manage and resume uncommitted blanket orders and contracts</p>
                </div>
              </div>
              {/* Search Box */}
              <div className="relative w-full md:w-80">
                <input
                  type="text"
                  className="w-full pl-10 pr-8 py-2 border-2 border-slate-100 rounded-xl bg-slate-50 text-xs font-bold outline-none focus:bg-white focus:border-teal-500 transition-all shadow-inner"
                  placeholder="Search PO, customer, contract, items..."
                  value={blanketOrdersSearch}
                  onChange={e => setBlanketOrdersSearch(e.target.value)}
                />
                <i className="fa-solid fa-magnifying-glass absolute left-3.5 top-3 text-slate-400 text-xs"></i>
                {blanketOrdersSearch && (
                  <button
                    onClick={() => setBlanketOrdersSearch('')}
                    className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 text-xs transition-colors"
                    title="Clear search"
                  >
                    <i className="fa-solid fa-xmark"></i>
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50/50 border-b border-slate-100 text-[10px] font-black uppercase text-slate-400 tracking-widest">
                  <tr>
                    <th className="px-8 py-5">Internal Ref / PO Ref</th>
                    <th className="px-8 py-5">Contract ID</th>
                    <th className="px-8 py-5">PO Received</th>
                    <th className="px-8 py-5">Submitted Into System</th>
                    <th className="px-8 py-5">Customer Entity</th>
                    <th className="px-8 py-5">Lines</th>
                    <th className="px-8 py-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {filteredLoggedBlanketOrders.map(draft => (
                    <tr key={draft.id} className="hover:bg-teal-50/40 transition-all group">
                      <td className="px-8 py-6">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-black text-teal-700 uppercase">{draft.internalOrderNumber}</span>
                          <span className="text-[9px] font-black text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded border border-teal-200 uppercase tracking-wider">
                            <i className="fa-solid fa-layer-group text-[8px] mr-1"></i>Blanket
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase mt-1">PO: {draft.customerReferenceNumber || 'N/A'}</div>
                        {draft.projectName && (
                          <div className="text-[9px] text-slate-400 font-medium mt-0.5">Project: {draft.projectName}</div>
                        )}
                        {draft.rolledBackToLogged && <div className="mt-1"><span className="text-[9px] font-black text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300 uppercase tracking-wider flex items-center gap-1 w-fit"><i className="fa-solid fa-rotate-left text-[8px]"></i>Rolled Back — Update Required</span></div>}
                        {draft.loggingComplianceViolation && <div className="mt-1"><span className="text-[9px] font-black text-rose-600 bg-rose-100 px-1.5 py-0.5 rounded border border-rose-200 uppercase tracking-wider">Logging Delay</span></div>}
                        {draft.status === OrderStatus.NEGATIVE_MARGIN && <div className="mt-1"><span className="text-[9px] font-black text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded border border-rose-300 uppercase tracking-wider">Negative Margin</span></div>}
                      </td>
                      <td className="px-8 py-6">
                        {draft.contractId || draft.blanketContractId ? (
                          <span className="font-mono text-xs font-black text-teal-600 bg-teal-50 px-2 py-1 rounded-lg border border-teal-200">
                            {draft.contractId || draft.blanketContractId}
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400 italic">No Contract ID</span>
                        )}
                      </td>
                      <td className="px-8 py-6 text-xs text-slate-700 font-black">
                        {draft.orderDate ? new Date(draft.orderDate).toLocaleDateString() : 'N/A'}
                      </td>
                      <td className="px-8 py-6 text-[10px] text-slate-500 font-bold uppercase">
                        {formatOrderTimestamp(draft.dataEntryTimestamp)}
                        <div className="text-[8px] opacity-60 normal-case">by {getSubmittedBy(draft)}</div>
                      </td>
                      <td className="px-8 py-6 font-black text-slate-800">{draft.customerName}</td>
                      <td className="px-8 py-6">
                        <span className="px-2.5 py-1 bg-slate-100 rounded-lg text-[10px] font-black text-slate-600 border border-slate-200">
                          {draft.items.length} POS
                        </span>
                      </td>
                      <td className="px-8 py-6 text-right">
                        <button
                          onClick={() => loadOrder(draft)}
                          className="px-5 py-2.5 bg-teal-600 text-white font-black text-[10px] uppercase rounded-xl hover:bg-teal-700 transition-all shadow-lg shadow-teal-100 flex items-center gap-2 ml-auto cursor-pointer"
                        >
                          <i className="fa-solid fa-rotate-right"></i> Resume Record
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredLoggedBlanketOrders.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-8 py-20 text-center">
                        <div className="flex flex-col items-center gap-3 text-slate-300">
                          <i className="fa-solid fa-layer-group text-5xl opacity-10"></i>
                          <p className="font-black text-xs uppercase tracking-[0.2em]">
                            {blanketOrdersSearch ? `No matching logged blanket orders found for "${blanketOrdersSearch}"` : 'No Active Logged Blanket Orders Found'}
                          </p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : activeTab === 'logged' ? (
        <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-6 bg-slate-50 border-b flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 rounded-2xl bg-slate-900 flex items-center justify-center text-white shadow-lg">
                  <i className="fa-solid fa-inbox text-xl"></i>
                </div>
                <div>
                  <h2 className="text-xl font-black text-slate-800 uppercase tracking-tight">Logged Order Registry</h2>
                  <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Manage and resume uncommitted operational records</p>
                </div>
              </div>
              <div className="flex items-center gap-3 flex-wrap">
                {/* Filter Pills */}
                <div className="flex items-center gap-1 bg-slate-200/80 p-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setLoggedFilterType('all')}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer ${
                      loggedFilterType === 'all'
                        ? 'bg-white text-slate-800 shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    All ({loggedStats.total})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoggedFilterType('trade')}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${
                      loggedFilterType === 'trade'
                        ? 'bg-cyan-600 text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <i className="fa-solid fa-cart-shopping text-[9px]"></i>
                    Trade ({loggedStats.trade})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoggedFilterType('manufacturing')}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${
                      loggedFilterType === 'manufacturing'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <i className="fa-solid fa-industry text-[9px]"></i>
                    Manufacturing ({loggedStats.manufacturing})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoggedFilterType('blanket')}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${
                      loggedFilterType === 'blanket'
                        ? 'bg-teal-600 text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <i className="fa-solid fa-layer-group text-[9px]"></i>
                    Blanket ({loggedStats.blanket})
                  </button>
                  <button
                    type="button"
                    onClick={() => setLoggedFilterType('stock')}
                    className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-1.5 cursor-pointer ${
                      loggedFilterType === 'stock'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    <i className="fa-solid fa-boxes-stacked text-[9px]"></i>
                    Stock ({loggedStats.stock})
                  </button>
                </div>

                {/* Search Box */}
                <div className="relative w-full md:w-80">
                  <input
                    type="text"
                    className="w-full pl-10 pr-8 py-2 border-2 border-slate-200 rounded-xl bg-white text-xs font-bold outline-none focus:border-blue-500 transition-all shadow-inner"
                    placeholder="Search PO, internal ref, customer, dates, user..."
                    value={loggedOrdersSearch}
                    onChange={e => setLoggedOrdersSearch(e.target.value)}
                  />
                  <i className="fa-solid fa-magnifying-glass absolute left-3.5 top-3 text-slate-400 text-xs"></i>
                  {loggedOrdersSearch && (
                    <button
                      onClick={() => setLoggedOrdersSearch('')}
                      className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 text-xs transition-colors"
                      title="Clear search"
                    >
                      <i className="fa-solid fa-xmark"></i>
                    </button>
                  )}
                </div>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-slate-50/50 border-b border-slate-100 text-[10px] font-black uppercase text-slate-400 tracking-widest">
                  <tr>
                    <th className="px-8 py-5 cursor-pointer group hover:text-blue-600 transition-colors" onClick={() => requestSort('id')}>
                      Internal Ref / PO Ref <SortIcon column="id" />
                    </th>
                    <th className="px-8 py-5 cursor-pointer group hover:text-blue-600 transition-colors" onClick={() => requestSort('orderDate')}>
                      PO Received <SortIcon column="orderDate" />
                    </th>
                    <th className="px-8 py-5 cursor-pointer group hover:text-blue-600 transition-colors" onClick={() => requestSort('dataEntryTimestamp')}>
                      Submitted Into The System <SortIcon column="dataEntryTimestamp" />
                    </th>
                    <th className="px-8 py-5 cursor-pointer group hover:text-blue-600 transition-colors" onClick={() => requestSort('lastEdited')}>
                      Last Edited <SortIcon column="lastEdited" />
                    </th>
                    <th className="px-8 py-5 cursor-pointer group hover:text-blue-600 transition-colors" onClick={() => requestSort('customer')}>
                      Customer Entity <SortIcon column="customer" />
                    </th>
                    <th className="px-8 py-5 cursor-pointer group hover:text-blue-600 transition-colors" onClick={() => requestSort('lineCount')}>
                      Lines <SortIcon column="lineCount" />
                    </th>
                    <th className="px-8 py-5 text-right">Action</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-50">
                  {filteredLoggedOrders.map(draft => (

                    <tr key={draft.id} className={`hover:bg-slate-50/80 transition-all group ${draft.loggingComplianceViolation && !isStockOrder(draft) ? 'bg-rose-50 hover:!bg-rose-100 border-l-4 border-rose-500' : ''} ${draft.status === OrderStatus.NEGATIVE_MARGIN && !isStockOrder(draft) ? 'bg-rose-50/30 hover:!bg-rose-50 border-l-4 border-rose-400' : ''}`}>

                      <td className="px-8 py-6">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-black text-blue-600 uppercase">{draft.internalOrderNumber}</span>
                          {(() => {
                            const poType = getOrderPoType(draft);
                            const cfg = getPoTypeConfig(poType);
                            return (
                              <span className={`text-[9px] font-black ${cfg.badgeClass} px-1.5 py-0.5 rounded border uppercase tracking-wider`}>
                                <i className={`fa-solid ${cfg.icon} text-[8px] mr-1`}></i>{cfg.shortLabel}
                              </span>
                            );
                          })()}
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase mt-1">PO: {draft.customerReferenceNumber || (isStockOrder(draft) ? generateStockPoReference(draft.internalOrderNumber) : 'N/A')}</div>
                        {draft.contractId && (
                          <div className="text-[9px] text-teal-600 font-bold uppercase mt-0.5">Contract: {draft.contractId}</div>
                        )}
                        {draft.projectName && (
                          <div className="text-[9px] text-slate-400 font-medium mt-0.5">Project: {draft.projectName}</div>
                        )}
                        {draft.rolledBackToLogged && <div className="mt-1"><span className="text-[9px] font-black text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300 uppercase tracking-wider flex items-center gap-1 w-fit"><i className="fa-solid fa-rotate-left text-[8px]"></i>Rolled Back — Update Required</span></div>}
                        {draft.loggingComplianceViolation && !isStockOrder(draft) && <div className="mt-1"><span className="text-[9px] font-black text-rose-600 bg-rose-100 px-1.5 py-0.5 rounded border border-rose-200 uppercase tracking-wider">Logging Delay</span></div>}
                        {draft.status === OrderStatus.NEGATIVE_MARGIN && !isStockOrder(draft) && <div className="mt-1"><span className="text-[9px] font-black text-rose-700 bg-rose-100 px-1.5 py-0.5 rounded border border-rose-300 uppercase tracking-wider">Negative Margin</span></div>}
                        {(() => {
                          // R38 B11 (rows 40, 42): a held order shows that it is on hold and why (strategic hold or API hold)
                          const hi = getOrderHoldInfo(draft);
                          if (!hi.onHold) return null;
                          return <div className="mt-1" data-testid="logged-hold-badge"><span className="text-[9px] font-black text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded border border-amber-300 uppercase tracking-wider">{hi.kind === 'strategic' ? 'On Hold (Finance) / موقوف' : 'On Hold (API) / معلّق'}: {hi.reason || 'No reason provided / لم يُذكر سبب'}</span></div>;
                        })()}
                      </td>
                      <td className="px-8 py-6 text-xs text-slate-700 font-black">
                        {draft.orderDate ? new Date(draft.orderDate).toLocaleDateString() : 'N/A'}
                      </td>
                      <td className="px-8 py-6 text-[10px] text-slate-500 font-bold uppercase">
                        {formatOrderTimestamp(draft.dataEntryTimestamp)}
                        <div className="text-[8px] opacity-60 normal-case">by {getSubmittedBy(draft)}</div>
                      </td>
                      <td className="px-8 py-6 text-[10px] text-slate-500 font-bold uppercase">
                        {(() => {
                          const lastEdited = getLastEditedInfo(draft);
                          return (
                            <>
                              {formatOrderTimestamp(lastEdited.timestamp)}
                              <div className="text-[8px] opacity-60 normal-case">by {lastEdited.user}</div>
                            </>
                          );
                        })()}
                      </td>
                      <td className="px-8 py-6 font-black text-slate-800">{draft.customerName}</td>

                      <td className="px-8 py-6"><span className="px-2.5 py-1 bg-slate-100 rounded-lg text-[10px] font-black text-slate-600 border border-slate-200">{draft.items.length} POS</span></td>
                      <td className="px-8 py-6 text-right">
                        <button
                          onClick={() => loadOrder(draft)}
                          className="px-5 py-2.5 bg-blue-600 text-white font-black text-[10px] uppercase rounded-xl hover:bg-blue-700 transition-all shadow-lg shadow-blue-100 flex items-center gap-2 ml-auto"
                        >
                          <i className="fa-solid fa-rotate-right"></i> Resume Record
                        </button>
                        <button
                          onClick={() => { setRejectTarget(draft); setRejectReason(''); }}
                          className="mt-2 px-5 py-2.5 bg-rose-600 text-white font-black text-[10px] uppercase rounded-xl hover:bg-rose-700 transition-all flex items-center gap-2 ml-auto"
                        >
                          <i className="fa-solid fa-ban"></i> Reject
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filteredLoggedOrders.length === 0 && (
                    <tr>
                      <td colSpan={7} className="px-8 py-20 text-center">

                        <div className="flex flex-col items-center gap-3 text-slate-300">
                          <i className="fa-solid fa-folder-open text-5xl opacity-10"></i>
                          <p className="font-black text-xs uppercase tracking-[0.2em]">
                            {loggedOrdersSearch ? `No matching logged orders found for "${loggedOrdersSearch}"` : 'No Active Logged Orders Found'}
                          </p>
                        </div>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}

      {rejectTarget && (
        <div className="fixed inset-0 z-[300] flex items-center justify-center bg-slate-900/60">
          <div className="bg-white rounded-2xl p-8 w-[28rem] space-y-4">
            <h3 className="font-black text-sm uppercase">Reject order {rejectTarget.internalOrderNumber}</h3>
            <textarea value={rejectReason} onChange={e => setRejectReason(e.target.value)} placeholder="Reason for rejection" className="w-full border rounded-xl p-3 text-sm" rows={3} />
            <div className="flex justify-end gap-3">
              <button onClick={() => setRejectTarget(null)} className="px-4 py-2 text-xs font-black uppercase">Cancel</button>
              <button
                disabled={!rejectReason.trim()}
                onClick={async () => {
                  const t = rejectTarget;
                  try {
                    await dataService.rejectOrder(t.id, rejectReason.trim());
                    setMessage({ type: 'success', text: `Order ${t.internalOrderNumber} rejected: ${rejectReason.trim()}` });
                  } catch (e: any) {
                    setMessage({ type: 'error', text: e?.message || 'Reject failed' });
                  }
                  setRejectTarget(null);
                  fetchData();
                }}
                className="px-4 py-2 bg-rose-600 text-white text-xs font-black uppercase rounded-xl disabled:opacity-40"
              >Confirm Reject</button>
            </div>
          </div>
        </div>
      )}

      {/* Add Customer Modal */}
      {showAddCustomerModal && (
        <AddCustomerModal
          initialName={customerName}
          config={config}
          onSave={handleSaveNewCustomer}
          onClose={() => {
            setShowAddCustomerModal(false);
          }}
        />
      )}


    </div>
  );
};
