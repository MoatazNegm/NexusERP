import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import * as XLSX from 'xlsx';
import { dataService } from '../services/dataService';
import { CustomerOrder, Customer, Supplier, OrderStatus, AppConfig, User, getItemEffectiveStatus, CustomerOrderItem, ManufacturingComponent, CostSheetRecord } from '../types';
import { getItemEffectiveQty, getOrderConversionRate, getOrderCurrency, getStatusLimitHours, getTechReviewStartTime, getOrderPoType, getPoTypeConfig, safeHtml2Canvas, getOrderHoldInfo, einvoiceHref, plainText, objList, orderView, lowerText, asList, isObj, numOf } from '../utils';
import { isMarginBreach } from '../shared/margin';
import { marginBlanket } from '../shared/contractLink'; // t193
import { isTakenFromStockEntry, ownRowAllocIndex, heldAwayQty, poReleasedQty, partStatusAP } from '../shared/allocHeld'; // ERP-ALLOC-DUPBLOCK; poReleasedQty: v1.0001334 round 2 (M1)
// v1.0001334 round 2 (ERP-MFG-RELEASE-PO-AP-DROP, M1, money): the units of a part that the order's cost and supplier AP count. A part bought
// on a supplier PO whose unused units production released to free stock keeps the whole PO (quantity + poReleasedQty), the same
// quantity as /api/v1/ap, the supplier ledger and statement (shared/arap.js) and the report cost (costBasisQty, ruling R31); every other
// part (own stock, entries taken from stock, parts never released) reads quantity exactly as before.
const costQtyOf = (c: any, orders: any[], own: any) => numOf(c && c.quantity) + poReleasedQty(c, orders, own);
import { computeCashBank, directPaymentIds, isDirectRecord } from '../shared/cashBank';
import { computeReceivables, computePayables, orderPaidInAP, orderPaidInLE, orderWhtAmountAP, orderFxAP, keptDeliveredPoCostByOrder, compTaxPctAP, taxPctLabel, supplierAllocViewAP, viewAllocationsOfAP, isOwnSupplierPoRowAP } from '../shared/arap';
import { countsAsReportCost } from '../shared/reportCost'; // ERP-FIN-AWARD-AP (v1.0001330): ruling 6, a part not bought is no cost
import { printPages } from '../shared/printPages';
import { paymentLE, orderPaymentsLE, soldOf, soldInBooks, orderVatOwedLE, ownLinesAreSales, isInternalStockOrder, isRenamedStockOrder } from '../shared/orderMoney';
import { STATUS_CONFIG, getDynamicOrderStatusStyle } from '../constants';
import { useLanguage, LanguageProvider } from '../contexts/LanguageContext';
import { focusNext } from '../utils/focusNext';
import { LanguageToggle } from './LanguageToggle';
import { CardDetail, cardOnDemand } from './CardDetail';
import { SortableTable, ColumnDef } from './SortableTable';
import { useTableSort, SortTh, SortDiv, sortRows, asDate } from './useTableSort';
import { extractCostSheetMetrics, extractCostSheetProjectMetrics } from './ProcurementModule';
import { TaxClearancesView } from './TaxClearancesView';
import { InitialBalancesView, FinancialPositionView, AccountStatusView } from './FinanceBalances';
import { TreasuryBankView, MoneyAccountSelect, moneyAccountMissingText, useMoneyAccounts } from './TreasuryBankView'; // R36 B3, R39
import { paymentLinks, ledgerRowMoneyAccount, shownCashSides, moneyAccountLabel, findMoneyAccount, UNASSIGNED_MONEY_ACCOUNT } from '../shared/moneyAccounts'; // R39
import { OrderInvoices, PaymentScheduleButton } from './OrderInvoices'; // t224
import { SupplierInvoicesButton, SupplierScheduleButton, SupplierPaymentInvoices, SupplierPaymentCover, PaymentRefusal, PaymentLines } from './SupplierInvoices'; // t260
import { inputVatOf } from '../shared/inputVat'; // t260
import { StatementModal } from './FinanceStatement';
import { AccountMoveModal, AccountMovePicker } from './AccountMoveForm'; // R46
import { cnpOfEntry, partyLabel, CNP_UNALLOCATED, dimContext, tagsOfEvent, cnpRowOfEvent } from '../shared/cnp'; // R47 WP3: CnP columns, filter and Edit CnP on the Ledger
import type { CnpAccount, CnpLine, CnpNature, CnpLedgerTags } from '../types'; // R47 WP3; R48 release 2: CnpLedgerTags
import { CnpTagChips, dimKindLabel } from './CnpLinesEditor'; // R48 release 2 (WP-D): Ledger list chips of every analysis kind
import { kindOfValueId } from '../shared/cnp';
import { CnpEntryEditModal, cnpAccountName } from './CnpEntryEditModal'; // R47 WP3
import type { FinanceDashboardFilter } from './FinanceDashboard';
import { poKeyOfRow } from '../shared/supplierPos'; // t271
import { OpeningRows, sliceBanner } from './OpeningRows'; // t271
import { LedgerEntryModal } from './LedgerEntryModal'; // R47 WP2: the new Ledger > Add entry popup (payer, receiver, CnP lines)
import { CnpPositionsView } from './CnpPositionsView'; // R47 WP4: Finance > CnP positions
import { CnpAccountsEditor, cnpCanEdit } from './CnpAccountsEditor';
// ERP-CNP-SETTINGS-REACH: finance and management reach the CnP accounts editor from Finance > CnP positions (before only in Settings,
// an admin-only menu). The editor and the server gates are the same as in Settings; only the place it is offered from is new.
const CnpEditorReachNC: React.FC<{ roles: string[]; isAr: boolean }> = ({ roles, isAr }) => {
  const [open, setOpen] = useState(false);
  if (!cnpCanEdit(roles)) return null;
  return (
    <div className="mt-6 space-y-4" data-testid="fin-cnp-editor-reach">
      <button type="button" data-testid="fin-cnp-editor-toggle" onClick={() => setOpen(o => !o)}
        className="px-4 py-2 rounded-xl text-xs font-bold border border-slate-300 bg-white text-slate-700 hover:bg-slate-50">
        {open ? (isAr ? 'إخفاء تعديل حسابات التحليل' : 'Hide CnP accounts editor') : (isAr ? 'تعديل حسابات التحليل (CnP)' : 'Edit CnP accounts')}
      </button>
      {open && <CnpAccountsEditor roles={roles} />}
    </div>
  );
};
import { buildMoveAccounts, planMove, MoveAccount } from '../shared/accountMoves'; // R46
import { printReport, exportReportExcel, ReportMeta, ReportTable, fileStamp, stampOf } from '../utils/reportExport';
import { computeOperationsLog, filterOperations, opsDay, OPS_TYPES, OPS_TYPE_LABELS, OPS_DIRECTION_LABELS } from '../shared/operationsLog';
import { voidRefusalText } from '../shared/refusalAr';
import { unreadableFigures, UnreadableNotice, UnreadableMark } from './UnreadableFigures';
import { ledgerRowSource, ledgerReverseRefusal, correctionText } from '../shared/ledgerCorrection'; // R36 batch B2
import { isWalletAccountLabel, isWalletLedgerEntry, paymentIsWalletOnly, walletCreditElsewhere, customerCreditTotal, walletAccountsIndex, walletDataFingerprint, spendableWalletCredit, customerProjectWallet, customerMoneyReceivedLE, walletCreditInOrderCurrency, walletPayBooking, walletRateKey, isBlanketLinkedOrder, isRealProjectName, projectKey, sameProject, GENERAL_WALLET_KEY, WalletAccountsIndex } from '../shared/walletView'; // R38 B7

// Statuses of a supplier part that is not on an issued supplier PO, or whose PO was cancelled: the same list as the server AP
// (shared/arap.js computePayables) and the Supplier PO Orders list.
const NOT_ISSUED_PO_STATUSES = ['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'];
// v1.0001219 (validator pass 4, item 3): a supplier PO that an order cancel kept because the supplier delivered on it: on a cancelled order
// its kept components are still on the lines (keptOnOrderCancel), on a reopened order they sit in order.keptSupplierPos. Same test as the
// server / shared/arap.js (kept = amended to the delivered quantity, so it is all received).
// v1.0001340 (ERP-1340-F1): also the delivered part of a PO that revert-po kept (keptOnPoRevert, in order.keptSupplierPos).
const isKeptPo = (c: any) => Boolean(c && (c.poNumber || c.keptNoPo === true) && (c.keptOnOrderCancel || c.keptOnPoRevert || c.lastAction === 'KEPT_ON_ORDER_CANCEL') && !NOT_ISSUED_PO_STATUSES.includes(String(c.status || '').toUpperCase()));

// v1.0001245: status columns sort by the rank of the shown label (workflow order), not by the raw code text.
// Unknown codes go after the known ones; an empty status stays last (sortRows keeps empty values last).
const rankBy = (order: string[]) => {
  const m: Record<string, number> = {};
  order.forEach((k, i) => { m[k] = i; });
  return (code: any): number | '' => (code === undefined || code === null || code === '') ? '' : (m[String(code)] ?? order.length);
};
// Order workflow; outsourcing runs right after Technical Review (ERP ruling 2026-10-21).
const orderStatusRank = rankBy([
  OrderStatus.LOGGED, OrderStatus.TECHNICAL_REVIEW, OrderStatus.RUNNING_OUTSOURCING_CONTRACT, OrderStatus.IN_HOLD, OrderStatus.NEGATIVE_MARGIN,
  OrderStatus.WAITING_SUPPLIERS, OrderStatus.WAITING_FACTORY, OrderStatus.DELIVERY, OrderStatus.MANUFACTURING, OrderStatus.MANUFACTURING_COMPLETED,
  OrderStatus.UNDER_TEST, OrderStatus.TRANSITION_TO_STOCK, OrderStatus.IN_PRODUCT_HUB, OrderStatus.ISSUE_INVOICE, OrderStatus.INVOICED,
  OrderStatus.HUB_RELEASED, OrderStatus.DELIVERED, OrderStatus.WAITING_GOVE, OrderStatus.FULFILLED, OrderStatus.REJECTED,
]);
// Component life cycle (CompStatus in types.ts), cancelled last.
const compStatusRank = rankBy([
  'AVAILABLE', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'ORDERED', 'ORDERED_FOR_STOCK', 'WAITING_CONTRACT_START', 'RUNNING_CONTRACT',
  'RUNNING_OUTSOURCING_CONTRACT', 'IN_MANUFACTURING', 'MANUFACTURED', 'RECEIVED', 'RESERVED', 'STOCKED', 'CANCELLED',
]);
// Customer account badge: AR Due, Credit Available, Settled, No Orders (as shown, most urgent first when ascending).
const customerAccountStatusRank = rankBy(['ar_due', 'credit_balance', 'settled', 'no_orders']);
// Supplier AP badge: Payment Due, In Production (committed), Overpaid, Settled, No Orders.
const supplierApStatusRank = rankBy(['payment_due', 'committed', 'overpaid', 'settled', 'no_orders']);

// odd-tax fix (point b): the percent named in a "Tax (14%)" / "Input VAT (14%)" label is the percent the figures under it really use.
// rates = the percents applied to the rows counted there. No rows, or every row at 14: "14%" (the label reads exactly as before); one
// other percent: that percent ("5%"); several: the distinct percents, lowest first ("0% / 14%"), at most three, else "mixed" in words.
// v1.0001330: the same rule now lives in shared/arap.js taxPctLabel (also used by the Procurement PO document).
const pctLabel = (rates: Iterable<number>, ar: boolean): string => taxPctLabel(rates, ar);

// Converts SVG data URL to PNG data URL for html2canvas compatibility
const rasterizeLogo = (logoDataUrl: string): Promise<string> => {
  return new Promise((resolve) => {
    if (!logoDataUrl || !logoDataUrl.startsWith('data:image/svg')) {
      resolve(logoDataUrl);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous'; 
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const targetWidth = 1000;
      const ratio = (img.naturalHeight / img.naturalWidth) || 0.5;
      canvas.width = targetWidth;
      canvas.height = targetWidth * ratio;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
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

interface FinanceModuleProps {
  config: AppConfig;
  refreshKey?: number;
  currentUser: User;
  // a Finance Dashboard slice: Orders shows only its orders (Active / Fulfilled does not count), or Supplier Reporting > Supplier PO Orders only its POs (poKeys)
  dashboardFilter?: FinanceDashboardFilter | null;
  onClearDashboardFilter?: () => void;
  onBackToPlan?: () => void; // the order or PO was opened from a line of a time plan (t279, t280)
  // Side bar dropdown (App.tsx): open this tab; n changes on every click, so the same tab can be picked again.
  requestedTab?: { tab: FinanceTab; n: number };
  // Tells App.tsx which tab is open, so the side bar dropdown can highlight it.
  onTabChange?: (tab: FinanceTab) => void;
}

export type FinanceTab = 'orders' | 'stock_orders' | 'history' | 'blacklist_hold' | 'tax_clearances' | 'supplier_reporting' | 'ledger' | 'contracts' | 'customer_wallets' | 'project_wallets' | 'blanket_history' | 'initial_balances' | 'financial_position' | 'account_status' | 'treasury_bank' | 'cnp'; // R47 WP3: cnp = CnP positions (finance / management / admin)

const getStatusLimit = (order: CustomerOrder, settings: any) => {
  if (order.status === OrderStatus.DELIVERED) {
    return (order.paymentSlaDays || settings.defaultPaymentSlaDays) * 24;
  }
  return getStatusLimitHours(order.status, settings);
};

const ThresholdSentinel: React.FC<{ order: CustomerOrder, config: AppConfig }> = ({ order, config }) => {
  const [remaining, setRemaining] = useState<number>(0);

  useEffect(() => {
    const calc = () => {
      const limitHrs = getStatusLimit(order, config.settings);
      if (limitHrs === 0) return;
      const lastLog = [...objList<any>(order.logs)].reverse().find(l => l.status === order.status); // line-description fix: odd stored logs read safely
      const startTime = order.status === OrderStatus.TECHNICAL_REVIEW
        ? getTechReviewStartTime(order)
        : (lastLog ? new Date(lastLog.timestamp).getTime() : new Date(order.dataEntryTimestamp).getTime());
      const elapsedMs = Date.now() - startTime;
      setRemaining((limitHrs * 3600000) - elapsedMs);
    };
    calc();
    const timer = setInterval(calc, 60000);
    return () => clearInterval(timer);
  }, [order.status, config.settings, order.paymentSlaDays]);

  const limitHrs = getStatusLimit(order, config.settings);
  if (limitHrs === 0) return null;

  const isOver = remaining < 0;
  const absRemaining = Math.abs(remaining);
  const hrs = Math.floor(absRemaining / 3600000);
  const mins = Math.floor((absRemaining % 3600000) / 60000);

  let timeStr = "";
  if (hrs > 24) {
    const days = Math.floor(hrs / 24);
    const remHrs = hrs % 24;
    timeStr = `${days}d ${remHrs}h`;
  } else {
    timeStr = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;
  }

  return (
    <div className={`text-[9px] font-black uppercase mt-1 flex items-center gap-1.5 ${isOver ? 'text-rose-500 animate-pulse' : 'text-emerald-500'}`}>
      <i className={`fa-solid ${isOver ? 'fa-triangle-exclamation' : 'fa-clock'}`}></i>
      {isOver ? `Term Breached by ${timeStr}` : `${timeStr} left`}
    </div>
  );
};

interface OrdersKPICardProps {
  title: string;
  balloonTitle: string;
  icon: string;
  iconColor: string;
  bgBorderColor?: string;
  activeBorderColor?: string;
  activeRingColor?: string;
  textColor: string;
  value: string;
  subtext: string;
  badge?: string;
  badgeClass?: string;
  badgeAlert?: boolean;
  description: string;
  formula?: string;
  alignBalloon?: 'left' | 'right' | 'center';
  isSelected?: boolean;
  onClick?: () => void;
}

const OrdersKPICard: React.FC<OrdersKPICardProps> = ({
  title,
  balloonTitle,
  icon,
  iconColor,
  bgBorderColor = "bg-white border-slate-200",
  activeBorderColor = "border-blue-600",
  activeRingColor = "ring-blue-500/25",
  textColor,
  value,
  subtext,
  badge,
  badgeClass = "bg-slate-100 text-slate-600",
  badgeAlert = false,
  description,
  formula,
  alignBalloon = 'center',
  isSelected = false,
  onClick
}) => {
  const getBalloonAlignment = () => {
    if (alignBalloon === 'left') {
      return {
        pos: 'left-0 sm:-left-2',
        arrow: 'left-4'
      };
    }
    if (alignBalloon === 'right') {
      return {
        pos: 'right-0 sm:-right-2',
        arrow: 'right-4'
      };
    }
    return {
      pos: 'left-1/2 -translate-x-1/2',
      arrow: 'left-1/2 -translate-x-1/2'
    };
  };

  const { pos: balloonPos, arrow: arrowPos } = getBalloonAlignment();

  return (
    <div
      {...cardOnDemand(onClick)}
      // Simpler cards: plain white; the selected card (the active filter) keeps its colour border. The small line and tag
      // under the number (subtext / badge) show on demand; a tag that is a warning (badgeAlert) always shows.
      className={`group/card p-3 sm:p-3.5 rounded-2xl transition-all relative overflow-visible select-none bg-white ${
        onClick ? 'cursor-pointer' : ''
      } ${
        isSelected
          ? `border-2 ${activeBorderColor} shadow-sm ring-2 ${activeRingColor} z-20`
          : `border border-slate-200 hover:border-slate-300 hover:shadow-sm z-10`
      }`}
    >
      <div className="flex items-start justify-between gap-1.5 mb-1.5 min-h-[28px]">
        <div className="flex items-start gap-1.5 min-w-0 flex-1">
          <i className={`${icon} ${iconColor} text-[10px] mt-0.5 shrink-0`}></i>
          <span 
            className="text-[11px] font-semibold text-slate-600 leading-tight break-words line-clamp-2"
            title={title}
          >
            {title}
          </span>
        </div>
        {/* Help Balloon Tooltip & Active indicator */}
        <div className="flex items-center gap-1 shrink-0 mt-0.5">
          {isSelected && (
            <span className="w-1.5 h-1.5 rounded-full bg-blue-600 animate-pulse shrink-0" title="Active Filter"></span>
          )}
          <div className="relative group/help inline-flex shrink-0" onClick={(e) => e.stopPropagation()}>
            <span
              className="text-slate-400 hover:text-blue-600 transition-colors p-0.5 focus:outline-none cursor-help"
              title={description}
            >
              <i className="fa-solid fa-circle-question text-[10px]"></i>
            </span>
            <div className={`absolute bottom-full ${balloonPos} mb-2.5 hidden group-hover/help:block w-72 p-3 bg-slate-900/95 backdrop-blur-md text-white text-[11px] font-medium leading-relaxed rounded-2xl shadow-2xl z-[100] pointer-events-none border border-slate-700/80 normal-case text-start`}>
              <div className="font-bold text-white text-[10px] uppercase tracking-wider mb-1 flex items-center gap-1.5">
                <i className="fa-solid fa-circle-info text-blue-400"></i>
                <span>{balloonTitle}</span>
              </div>
              {(subtext || badge) && (
                <div className="text-white text-[11px] font-semibold mb-1.5">
                  {[subtext, badge].filter(Boolean).join(' · ')}
                </div>
              )}
              <div className="text-slate-200 text-[10.5px] leading-snug">
                {description}
              </div>
              {formula && (
                <div className="text-[9px] font-mono text-blue-300 mt-2 pt-2 border-t border-slate-800">
                  {formula}
                </div>
              )}
              <div className={`absolute top-full ${arrowPos} border-4 border-transparent border-t-slate-900/95`}></div>
            </div>
          </div>
        </div>
      </div>

      <div className={`text-base sm:text-lg font-black font-mono tracking-tight ${textColor} truncate`} title={value}>
        {value}
      </div>
      {badge && badgeAlert && (
        <div className="mt-1"><span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-bold ${badgeClass}`}><i className="fa-solid fa-triangle-exclamation"></i>{badge}</span></div>
      )}
      {(subtext || badge) && (
        <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1 flex flex-wrap items-center justify-between gap-1">
          <span className="min-w-0 break-words">{subtext}</span>
          {badge && !badgeAlert && <span className={`px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 ${badgeClass}`}>{badge}</span>}
        </CardDetail>
      )}
    </div>
  );
};

type LedgerAccountSelection = {
  orderId: string | null;
  poNumber: string | null;
  customerId: string | null;
  customerName: string | null;
};

type LedgerAccountCustomer = { id: string; name: string; orders: CustomerOrder[] };

const EMPTY_ACCOUNT_SELECTION: LedgerAccountSelection = {
  orderId: null,
  poNumber: null,
  customerId: null,
  customerName: null,
};

interface LedgerAccountPickerProps {
  label: string;
  value: string;
  onChange: (value: string, selection: LedgerAccountSelection) => void;
  ledgerAccounts: string[];
  ledgerAccountGroups?: Record<string, string[]>;
  customersWithOrders: LedgerAccountCustomer[];
  language: string;
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
}

/**
 * Shared account picker used by BOTH the "From Account" and the "To Account" fields
 * of the General Ledger add-entry form. Because both sides render this exact
 * component, the trigger button, the search box, the filter pills and the
 * available choices (built-in ledger accounts, customer accounts and customer
 * POs / projects) are identical on both sides.
 */
const LedgerAccountPicker: React.FC<LedgerAccountPickerProps> = ({
  label, value, onChange, ledgerAccounts, ledgerAccountGroups, customersWithOrders, language, isOpen, onOpen, onClose,
}) => {
  const [search, setSearch] = useState('');
  const [filterTab, setFilterTab] = useState<'ALL' | 'ACCOUNTS' | 'CUSTOMERS'>('ALL');
  const [expandedCustomerKey, setExpandedCustomerKey] = useState<string | null>(null);
  const [selection, setSelection] = useState<LedgerAccountSelection>({ ...EMPTY_ACCOUNT_SELECTION });

  const accountGroupsOf = (account: string): string[] => {
    const groups: string[] = [];
    for (const [gName, accounts] of Object.entries(ledgerAccountGroups || {})) {
      if (accounts.includes(account)) groups.push(gName);
    }
    return groups.length > 0 ? groups : [language === 'ar' ? 'غير مصنف' : 'Ungrouped'];
  };

  // Filter standard accounts and customer POs based on the search input
  const filteredStandardAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return ledgerAccounts;
    return ledgerAccounts.filter(acc => acc.toLowerCase().includes(q));
  }, [ledgerAccounts, search]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customersWithOrders;
    return customersWithOrders
      .map(c => {
        const custMatch = c.name.toLowerCase().includes(q);
        const matchingOrders = c.orders.filter(o => {
          const poRef = String(o.customerReferenceNumber || '').toLowerCase();
          const intRef = String(o.internalOrderNumber || '').toLowerCase();
          const proj = String(o.projectName || '').toLowerCase();
          return poRef.includes(q) || intRef.includes(q) || proj.includes(q);
        });
        if (custMatch) return c;
        if (matchingOrders.length > 0) return { ...c, orders: matchingOrders };
        return null;
      })
      .filter(Boolean) as LedgerAccountCustomer[];
  }, [customersWithOrders, search]);

  const pick = (nextValue: string, nextSelection: LedgerAccountSelection) => {
    setSelection(nextSelection);
    onChange(nextValue, nextSelection);
    setSearch('');
    setExpandedCustomerKey(null);
    onClose();
  };

  const clearSelection = (e: React.MouseEvent) => {
    e.stopPropagation();
    setSelection({ ...EMPTY_ACCOUNT_SELECTION });
    onChange('', { ...EMPTY_ACCOUNT_SELECTION });
    setSearch('');
  };

  const isPoLinked = Boolean(selection.poNumber);
  const isCustomerLinked = Boolean(selection.customerName);

  return (
    <div className="space-y-1.5 relative">
      <div className="flex items-center justify-between">
        <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">{label}</label>
        {isPoLinked && (
          <span className="text-[9px] font-mono font-black text-amber-600 bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
            PO Linked
          </span>
        )}
      </div>

      {/* Trigger Button */}
      <div
        onClick={() => (isOpen ? onClose() : onOpen())}
        className={`w-full p-3.5 border-2 rounded-2xl cursor-pointer transition-all flex items-center justify-between gap-2 min-h-[58px] ${
          value
            ? 'bg-blue-50/40 border-blue-400 text-slate-800'
            : 'bg-slate-50 border-slate-200 text-slate-400 hover:border-slate-300'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs shrink-0 ${
            isPoLinked
              ? 'bg-amber-500 text-white shadow-sm'
              : isCustomerLinked
              ? 'bg-emerald-500 text-white shadow-sm'
              : value
              ? 'bg-blue-600 text-white shadow-sm'
              : 'bg-slate-200 text-slate-400'
          }`}>
            <i className={`fa-solid ${
              isPoLinked
                ? 'fa-file-invoice'
                : isCustomerLinked
                ? 'fa-user-tie'
                : 'fa-building-columns'
            }`}></i>
          </div>
          <div className="min-w-0 flex-1 text-left" dir="ltr">
            {value ? (
              <div>
                <div className="text-xs font-black truncate text-slate-800" title={value}>
                  {value}
                </div>
                <div className="text-[9px] font-bold text-slate-400 uppercase tracking-wider">
                  {isPoLinked ? (language === 'ar' ? 'حساب أمر شراء عميل (PO)' : 'Customer PO Account') :
                   isCustomerLinked ? (language === 'ar' ? 'حساب عام للعميل' : 'Customer Account') :
                   (language === 'ar' ? 'حساب دفتر أستاذ قياسي' : 'Standard Ledger Account')}
                </div>
              </div>
            ) : (
              <span className="text-xs font-bold text-slate-400">
                {language === 'ar' ? 'اختر الحساب، العميل، أو أمر الشراء...' : 'Select account, customer, or PO...'}
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {value && (
            <button
              type="button"
              onClick={clearSelection}
              className="w-6 h-6 rounded-lg bg-slate-200 hover:bg-rose-100 hover:text-rose-600 flex items-center justify-center text-[10px] text-slate-500 transition-colors"
              title={language === 'ar' ? 'إلغاء التحديد' : 'Clear selection'}
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
          )}
          <i className={`fa-solid fa-chevron-down text-xs text-slate-400 transition-transform ${isOpen ? 'rotate-180 text-blue-600' : ''}`}></i>
        </div>
      </div>

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="mt-2 bg-white rounded-3xl shadow-xl border border-slate-200 p-4 space-y-3 z-30">
          {/* Search Input */}
          <div className="relative">
            <i className="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
            <input
              type="text"
              autoFocus
              className="w-full pl-9 pr-8 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-blue-500 focus:bg-white transition-all placeholder:text-slate-400"
              placeholder={language === 'ar' ? 'بحث بالحساب، العميل، أو رقم PO...' : 'Search account, customer, or PO #...'}
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
              >
                <i className="fa-solid fa-circle-xmark"></i>
              </button>
            )}
          </div>

          {/* Filter Pills */}
          <div className="flex gap-1 text-[9px] font-black uppercase tracking-wider">
            <button
              type="button"
              onClick={() => setFilterTab('ALL')}
              className={`px-2.5 py-1 rounded-lg transition-colors ${filterTab === 'ALL' ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
            >
              {language === 'ar' ? 'الكل' : 'All'}
            </button>
            <button
              type="button"
              onClick={() => setFilterTab('CUSTOMERS')}
              className={`px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1 ${filterTab === 'CUSTOMERS' ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
            >
              <i className="fa-solid fa-users text-[8px]"></i>
              {language === 'ar' ? 'العملاء و POs' : 'Customers & POs'}
            </button>
            <button
              type="button"
              onClick={() => setFilterTab('ACCOUNTS')}
              className={`px-2.5 py-1 rounded-lg transition-colors flex items-center gap-1 ${filterTab === 'ACCOUNTS' ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
            >
              <i className="fa-solid fa-building-columns text-[8px]"></i>
              {language === 'ar' ? 'الحسابات' : 'Accounts'}
            </button>
          </div>

          {/* Scrollable Items */}
          <div className="overflow-y-auto space-y-2.5 max-h-60 custom-scrollbar pr-1">
            {/* Standard Accounts */}
            {filterTab !== 'CUSTOMERS' && filteredStandardAccounts.length > 0 && (
              <div className="space-y-1">
                <div className="text-[9px] font-black uppercase tracking-widest text-slate-400 px-1 flex items-center gap-1.5">
                  <i className="fa-solid fa-building-columns text-blue-500"></i>
                  {language === 'ar' ? 'حسابات دفتر الأستاذ' : 'Standard Accounts'}
                </div>
                <div className="space-y-1">
                  {filteredStandardAccounts.map(account => {
                    const accountGroups = accountGroupsOf(account);
                    const isSelected = value === account && !isPoLinked && !isCustomerLinked;
                    return (
                      <div
                        key={account}
                        onClick={() => pick(account, { ...EMPTY_ACCOUNT_SELECTION })}
                        className={`p-2 rounded-xl cursor-pointer transition-all flex items-center justify-between text-left ${
                          isSelected
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'hover:bg-slate-100 text-slate-700'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-black truncate">{account}</div>
                          <div className={`text-[8px] font-bold ${isSelected ? 'text-blue-100' : 'text-slate-400'}`}>
                            {accountGroups.slice(0, 2).join(', ')}
                          </div>
                        </div>
                        {isSelected && <i className="fa-solid fa-check text-xs ml-2"></i>}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Customers and POs */}
            {filterTab !== 'ACCOUNTS' && filteredCustomers.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[9px] font-black uppercase tracking-widest text-slate-400 px-1 flex items-center gap-1.5">
                  <i className="fa-solid fa-users text-emerald-500"></i>
                  {language === 'ar' ? 'العملاء وأوامر الشراء' : 'Customers & Orders'}
                </div>
                <div className="space-y-1.5">
                  {filteredCustomers.map(c => {
                    const isCustSelected = selection.customerName === c.name && !isPoLinked;
                    const isExpanded = expandedCustomerKey === c.id || (search.trim().length > 0 && c.orders.length > 0);
                    return (
                      <div key={c.id} className="border border-slate-200 rounded-2xl p-2 bg-slate-50/50 space-y-1.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <div className="w-6 h-6 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center text-[10px] shrink-0 font-bold">
                              <i className="fa-solid fa-user-tie"></i>
                            </div>
                            <span className="text-xs font-black text-slate-800 truncate" title={c.name}>
                              {c.name}
                            </span>
                            <span className="px-1.5 py-0.5 rounded text-[8px] font-black bg-slate-200 text-slate-600">
                              {c.orders.length}
                            </span>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => pick(`Customer: ${c.name}`, { ...EMPTY_ACCOUNT_SELECTION, customerId: c.id, customerName: c.name })}
                              className={`px-2 py-0.5 rounded-lg text-[8px] font-black transition-colors ${
                                isCustSelected
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700'
                              }`}
                              title={language === 'ar' ? 'تحديد حساب العميل العام' : 'Select Customer Account'}
                            >
                              {language === 'ar' ? 'حساب العميل' : 'Select'}
                            </button>

                            {c.orders.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExpandedCustomerKey(prev => prev === c.id ? null : c.id)}
                                className="w-6 h-6 rounded-lg bg-white border border-slate-200 text-slate-500 hover:bg-slate-100 flex items-center justify-center text-[10px]"
                                title={isExpanded ? 'Collapse POs' : 'Expand POs'}
                              >
                                <i className={`fa-solid fa-chevron-${isExpanded ? 'up' : 'down'}`}></i>
                              </button>
                            )}
                          </div>
                        </div>

                        {/* POs list sorted from newest to oldest */}
                        {isExpanded && c.orders.length > 0 && (
                          <div className="pl-3 border-l-2 border-emerald-300 space-y-1 pt-1">
                            <div className="text-[7.5px] font-black uppercase tracking-wider text-slate-400">
                              {language === 'ar' ? 'أوامر الشراء (من الأحدث إلى الأقدم):' : 'POs (Newest to Oldest):'}
                            </div>
                            {c.orders.map(order => {
                              const poRef = order.customerReferenceNumber || order.internalOrderNumber;
                              const isOrderSelected = selection.orderId === order.id;
                              const orderDateStr = order.orderDate ? new Date(order.orderDate).toLocaleDateString() : '-';
                              return (
                                <div
                                  key={order.id}
                                  onClick={() => pick(`PO: ${poRef} - ${c.name}`, { orderId: order.id, poNumber: poRef, customerId: c.id, customerName: c.name })}
                                  className={`p-2 rounded-xl cursor-pointer transition-all flex items-center justify-between text-left ${
                                    isOrderSelected
                                      ? 'bg-amber-500 text-white shadow-sm'
                                      : 'bg-white hover:bg-amber-50 border border-slate-100 text-slate-700'
                                  }`}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-mono text-[10.5px] font-black">{poRef}</span>
                                      {order.internalOrderNumber && order.internalOrderNumber !== poRef && (
                                        <span className={`text-[8.5px] font-bold ${isOrderSelected ? 'text-amber-100' : 'text-slate-400'}`}>
                                          ({order.internalOrderNumber})
                                        </span>
                                      )}
                                      {order.projectName && (
                                        <span className={`px-1 py-0.2 rounded text-[7.5px] font-bold ${isOrderSelected ? 'bg-amber-600 text-white' : 'bg-slate-100 text-slate-600'}`}>
                                          {order.projectName}
                                        </span>
                                      )}
                                    </div>
                                    <div className={`text-[8px] font-bold mt-0.5 flex items-center gap-2 ${isOrderSelected ? 'text-amber-100' : 'text-slate-400'}`}>
                                      <span><i className="fa-regular fa-calendar mr-1"></i>{orderDateStr}</span>
                                      <span>•</span>
                                      <span>{order.status}</span>
                                    </div>
                                  </div>
                                  {isOrderSelected && <i className="fa-solid fa-check text-xs ml-1.5"></i>}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {filteredStandardAccounts.length === 0 && filteredCustomers.length === 0 && (
              <div className="p-6 text-center text-slate-400 text-xs italic">
                {language === 'ar' ? 'لا توجد نتائج مطابقة للبحث' : 'No matching accounts or POs found'}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

interface GeneralLedgerViewProps {
  entries: any[];
  orders: CustomerOrder[];
  customers?: Customer[];
  suppliers?: Supplier[];
  supplierPayments: any[];
  onRefresh: () => void;
  currentUser: User;
  searchQuery: string;
  ledgerAccounts?: string[];
  config: AppConfig;
}

const GeneralLedgerView: React.FC<GeneralLedgerViewProps> = ({ entries, orders, customers = [], suppliers = [], supplierPayments, onRefresh, currentUser, searchQuery, ledgerAccounts = [], config }) => {
  const { t, language } = useLanguage();
  const glSort = useTableSort();
  // The company balance sheet box is open at first (nothing hidden); "Hide balance sheet" folds it to one line with the balance check.
  const [showBalanceSheet, setShowBalanceSheet] = useState(false); // starts folded to one line (t272)
  const [showAddModal, setShowAddModal] = useState(false);
  const [loading, setLoading] = useState(false);
  const [type, setType] = useState<'COST' | 'ADDITION'>('COST');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [fromAccount, setFromAccount] = useState('');
  const [toAccount, setToAccount] = useState('');
  const [entryMoneyAccount, setEntryMoneyAccount] = useState(''); // R36 B3: the cash box / bank of a manual addition or cost
  const { list: maListR39 } = useMoneyAccounts(); // R39: names of the cash boxes / banks for the rows' cash side
  const [fromSelection, setFromSelection] = useState<LedgerAccountSelection>({ ...EMPTY_ACCOUNT_SELECTION });
  const [toSelection, setToSelection] = useState<LedgerAccountSelection>({ ...EMPTY_ACCOUNT_SELECTION });
  // Only one of the two account pickers can be open at a time.
  const [openPicker, setOpenPicker] = useState<'from' | 'to' | null>(null);
  const [error, setError] = useState<string | null>(null);
  // R36 batch B2 (GAP E1): Reverse / Correct a manual ledger entry (server: POST /api/v1/ledger/:id/reverse | /correct, reason required)
  const canFixLedger = (((currentUser as any)?.roles || []) as string[]).some(r => ['finance', 'management', 'admin'].includes(r));
  const [fixRow, setFixRow] = useState<any | null>(null);
  const [fixMode, setFixMode] = useState<'reverse' | 'correct'>('reverse');
  const [fixReason, setFixReason] = useState('');
  const [fixType, setFixType] = useState<'COST' | 'ADDITION'>('COST');
  const [fixAmount, setFixAmount] = useState('');
  const [fixDesc, setFixDesc] = useState('');
  const [fixFrom, setFixFrom] = useState('');
  const [fixTo, setFixTo] = useState('');
  const [fixError, setFixError] = useState<string | null>(null);
  const [fixBusy, setFixBusy] = useState(false);
  const openFix = (row: any, mode: 'reverse' | 'correct') => {
    setFixRow(row); setFixMode(mode); setFixReason(''); setFixError(null);
    setFixType(String(row.type).toUpperCase() === 'ADDITION' ? 'ADDITION' : 'COST');
    // R39: the form edits the STORED texts (rawFromAccount / rawToAccount), not the money-account names the list shows
    setFixAmount(String(row.amount ?? '')); setFixDesc(row.description || ''); setFixFrom(row.rawFromAccount ?? row.fromAccount ?? ''); setFixTo(row.rawToAccount ?? row.toAccount ?? '');
    setFixMoneyAccount(row.moneyAccountR39 && row.moneyAccountR39 !== UNASSIGNED_MONEY_ACCOUNT ? row.moneyAccountR39 : '');
    // R46: start from the original's accounts where they are in the list (its cash box / bank on the cash side)
    const maKeyR46 = row.moneyAccountR39 && row.moneyAccountR39 !== UNASSIGNED_MONEY_ACCOUNT ? 'MA:' + row.moneyAccountR39 : '';
    const byLabelR46 = (t: any) => fixAccounts.find(a => a.kind === 'ledger' && a.label.toLowerCase() === String(t || '').trim().toLowerCase()) || null;
    const maAccR46 = fixAccounts.find(a => a.key === maKeyR46) || null;
    const isAdd = String(row.type).toUpperCase() === 'ADDITION';
    setFixFromAcc(isAdd ? byLabelR46(row.rawFromAccount ?? row.fromAccount) : (maAccR46 || null));
    setFixToAcc(isAdd ? (maAccR46 || null) : byLabelR46(row.rawToAccount ?? row.toAccount));
  };
  const [fixMoneyAccount, setFixMoneyAccount] = useState(''); // R39: the cash box / bank of the corrected entry (default: the original's)
  // R46: the Correct form offers ALL accounts (same list as Add entry). A correction writes a new manual cost or addition, so the
  // corrected pair must be a cash box / bank and another ledger account (ledgerCost / ledgerAddition); for a customer, supplier or
  // bank-to-bank movement the form says to reverse the entry and record that movement with Add entry.
  const fixAccounts = useMemo(() => buildMoveAccounts({ moneyAccounts: maListR39 || [], customers, orders, suppliers, ledgerAccounts }), [maListR39, customers, orders, suppliers, ledgerAccounts]);
  const [fixFromAcc, setFixFromAcc] = useState<MoveAccount | null>(null);
  const [fixToAcc, setFixToAcc] = useState<MoveAccount | null>(null);
  const fixPlan = useMemo(() => planMove(fixFromAcc, fixToAcc), [fixFromAcc, fixToAcc]);
  const submitFix = async () => {
    if (!fixRow) return;
    if (!fixReason.trim()) { setFixError(language === 'ar' ? 'سبب العكس أو التصحيح إلزامي' : 'A reason is required'); return; }
    setFixBusy(true); setFixError(null);
    try {
      if (fixMode === 'reverse') await dataService.reverseLedgerEntry(fixRow.id, fixReason.trim());
      else {
        const isAr = language === 'ar';
        if (!fixPlan.ok) { setFixError(isAr ? fixPlan.refusal!.ar : fixPlan.refusal!.en); setFixBusy(false); return; }
        if (fixPlan.action !== 'ledgerCost' && fixPlan.action !== 'ledgerAddition') {
          setFixError(isAr ? 'التصحيح يكتب قيد تكلفة أو إضافة بين خزينة / بنك وحساب أستاذ آخر. لحركة عميل أو مورد أو تحويل بين خزينتين: اعكس هذا القيد ثم سجل الحركة من "إضافة قيد".'
            : 'A correction writes a cost or addition between a cash box / bank and another ledger account. For a customer, supplier or bank-to-bank movement: reverse this entry, then record the movement with Add entry.');
          setFixBusy(false); return;
        }
        const costR46 = fixPlan.action === 'ledgerCost';
        await dataService.correctLedgerEntry(fixRow.id, { reason: fixReason.trim(), type: costR46 ? 'COST' : 'ADDITION', amount: parseFloat(fixAmount), description: fixDesc, fromAccount: fixFromAcc!.label, toAccount: fixToAcc!.label, moneyAccount: costR46 ? fixFromAcc!.moneyAccountId : fixToAcc!.moneyAccountId });
      }
      setFixRow(null);
      onRefresh();
    } catch (e: any) {
      setFixError((language === 'ar' && e && e.errorAr) ? e.errorAr : correctionText(e.message || 'Failed', language)); // R39: Arabic money-account refusal
    } finally {
      setFixBusy(false);
    }
  };

  // Group and sort customer POs (newest to oldest) for To Account selection
  const customersWithOrders = useMemo(() => {
    const map = new Map<string, { id: string; name: string; orders: CustomerOrder[] }>();

    (customers || []).forEach(c => {
      const name = String(c.name || '').trim();
      if (!name || name.toLowerCase() === 'internal stock') return;
      const key = name.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { id: c.id, name, orders: [] });
      }
    });

    (orders || []).forEach(o => {
      const name = String(o.customerName || '').trim();
      if (!name || name.toLowerCase() === 'internal stock') return;
      const key = name.toLowerCase();
      if (!map.has(key)) {
        map.set(key, { id: o.customerId || key, name, orders: [] });
      }
      if (o.status !== OrderStatus.REJECTED) {
        map.get(key)!.orders.push(o);
      }
    });

    map.forEach(c => {
      c.orders.sort((a, b) => {
        const dateA = new Date(a.orderDate || (a as any).dataEntryTimestamp || 0).getTime();
        const dateB = new Date(b.orderDate || (b as any).dataEntryTimestamp || 0).getTime();
        if (dateB !== dateA) return dateB - dateA;
        return String(b.internalOrderNumber || '').localeCompare(String(a.internalOrderNumber || ''));
      });
    });

    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [customers, orders]);

  // Compute Company Enterprise Balance Sheet & Double-Entry Financial Position
  // R34 round 3: one balance-sheet line of the Ledger tab (shown only when not zero), same look as the existing lines
  const ledgerLine = (testId: string, value: number, icon: string, iconCls: string, valueCls: string, title: string, sub: string) => (Math.abs(value) < 0.005 ? null : (
    <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 p-3 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors" data-testid={testId}>
      <div className="flex items-center gap-3 min-w-0">
        <div className={`w-8 h-8 rounded-xl ${iconCls} flex items-center justify-center text-xs`}>
          <i className={`fa-solid ${icon}`}></i>
        </div>
        <div className="min-w-0">
          <div className="text-xs font-bold text-white">{title}</div>
          <div className="text-[9px] text-slate-400">{sub}</div>
        </div>
      </div>
      <div className={`self-end sm:self-auto sm:shrink-0 max-w-full text-end font-mono font-black text-sm break-all sm:break-normal sm:whitespace-nowrap ${valueCls}`}>
        {value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
      </div>
    </div>
  ));

  // Blank page gap fix G5: the balance figures read the orders through orderView (shared/arap.js, shared/cashBank.js, shared/orderMoney.js
  // read every payment as an object). orderView gives the order itself for every order the app writes, so the figures on such data
  // are the same; an older order with payments that are not a list or hold a null / non-object entry is read without those entries.
  const moneyOrders = useMemo(() => orders.map(o => orderView(o)), [orders]);
  const companyFinancials = useMemo(() => {
    const orders = moneyOrders; // gap fix G5 (display-only view, never saved)
    // R34 round 3 (validator 2, items 5 and 6): the balance sheet uses the SAME figures as the server (Finance > Initial Balances,
    // /api/v1/ar, /api/v1/ap): Cash / Bank (shared/cashBank.js), AR on every open order and AP on issued supplier POs
    // (shared/arap.js), supplier general wallets = the unallocated supplier advances. Each money flow appears once:
    //   Assets      = Cash / Bank + AR + supplier general wallets + WIP (cost of uninvoiced orders) + withholding kept by customers
    //                 (invoiced orders) + stock bought on stock POs
    //   Liabilities = AP + customer wallets outside POs (stored general / project buckets + PO wallet openings) + open orders
    //                 (received + still due on uninvoiced orders) + net VAT + withholding opening + realized profit + other ledger
    //                 entries (net) + costs without a supplier payable (components not on an issued PO, or taken from stock)
    //                 + opening balance equity.
    // A customer payment on a PO is no wallet liability on top of the receivable (it lowers the receivable or sits in the open-order
    // line), so an advance, a transfer to a PO and a refund leave no variance.
    let customerCashIn = 0;
    let totalWIP = 0;
    let totalRealizedProfit = 0;
    let totalProjectedProfit = 0;
    let totalOutputTax = 0;
    let totalInputTax = 0;
    let withholdingKept = 0;
    let openOrders = 0;
    let costsWithoutPayable = 0;
    let stockPoPurchases = 0;

    // R36 round 3e (validation 6, OB5): the shared order reading (shared/orderMoney.js isInternalStockOrder, also drops rej_<date>_), the same test as the server
    // CALC6-G1: the customer money a cancelled STOCK- order still holds (isRenamedStockOrder) is in the customer general wallet, as in the
    // financial position (Initial Balances), so it is added to the customer wallets line below instead of the open-order line.
    const isInternal = (o: any) => isInternalStockOrder(o);
    let renamedStockMoney = 0;
    const arAll = computeReceivables(orders as any[], entries, customers as any[]);
    const apAll = computePayables({ orders: orders as any[], supplierPayments: (supplierPayments || []) as any[], suppliers: suppliers as any[], ledger: entries });
    const arByOrder = new Map<string, number>();
    arAll.byOrder.forEach((r: any) => arByOrder.set(r.orderId, Number(r.receivable) || 0));
    // R34 round 6 (validator 5, O5): AR is netted per customer (shared/arap.js): money paid on one PO of a customer (a blanket
    // contract) covers what is due on another (its call-offs). The open-order line adds the per-PO amounts, so the netted part is
    // taken off once, and money left on a REALIZED order above its value (a closed blanket keeps what was called off) is added.
    const overpaidByOrder = new Map<string, number>();
    arAll.byOrder.forEach((r: any) => overpaidByOrder.set(r.orderId, Number(r.overpaid) || 0));
    const netByCust = new Map<string, number>();
    arAll.byOrder.forEach((r: any) => netByCust.set(r.customerName, (netByCust.get(r.customerName) || 0) + (Number(r.committed) || 0) - (Number(r.paid) || 0)));
    const arNettingGap = arAll.byOrder.reduce((s: number, r: any) => s + (Number(r.receivable) || 0), 0) - Array.from(netByCust.values()).reduce((s, v) => s + Math.max(0, Math.round(v * 100) / 100), 0);
    let overpaidRealized = 0;
    const apByOrder = new Map<string, number>();
    apAll.byOrderSupplier.forEach((r: any) => apByOrder.set(r.orderId, (apByOrder.get(r.orderId) || 0) + (Number(r.committed) || 0)));
    // v1.0001219 (validator pass 4, gap 2): a supplier PO that an order cancel kept because the supplier delivered on it stays in AP
    // (cancelled order) or in the reopened order's AP rows (keptSupplierPos), but it is no cost of any open order: its gross value
    // (net + input VAT) is a company cost of the cancel, shown on its own line ('Kept delivered POs of cancelled or reopened orders')
    // and taken off Equity & Profit, so the check balances whether the kept PO is unpaid (AP) or paid (cash out).
    const keptPoByOrder = keptDeliveredPoCostByOrder(orders as any[]);
    const keptPoCost = Array.from(keptPoByOrder.values()).reduce((s, v) => s + v, 0);
    const apOwnByOrder = (id: string) => (apByOrder.get(id) || 0) - (keptPoByOrder.get(id) || 0);

    orders.forEach(o => {
      if (o.status === OrderStatus.REJECTED) return;
      const rate = orderFxAP(o); // same rule as the server (shared/arap.js): a rate applies only to a non-L.E. order
      if (isInternal(o)) {
        // stock orders: no sale; what the company bought for stock is an asset (it is in AP until paid); money received on them sits
        // with the order like an open order
        stockPoPurchases += apOwnByOrder(o.id);
        if (isRenamedStockOrder(o)) { renamedStockMoney += orderPaidInLE(o); return; }
        openOrders += orderPaidInLE(o) + (arByOrder.get(o.id) || 0); // round 5 item 4: L.E. received (exact amountLE)
        return;
      }

      let netRevenue = 0;
      let orderOutputTax = 0;
      let netCost = 0;
      let orderInputTax = 0;
      // R34 round 6 (validator 5, O5): a closed blanket contract's own lines are no sale (its closed value is what was called off,
      // carried by the call-offs); the call-offs of a closed contract are realized (shared/orderMoney.js, same rule as the server VAT)
      const salesLines = ownLinesAreSales(o);
      const lineCosts: number[] = []; // t224: cost per line, for a PO invoiced in part

      (o.items || []).forEach((it, itAt) => {
        const costBefore = netCost;
        // odd-tax fix (Ledger tab): figures through numOf and the component percent through compTaxPctAP, the same readings as the
        // server VAT (finance position) and the AP figures, so one odd figure no longer turns the balance sheet into NaN
        const lineNet = salesLines ? numOf(getItemEffectiveQty(it)) * numOf(it.pricePerUnit) : 0;
        netRevenue += lineNet;
        const itTax = it.taxPercent !== undefined ? numOf(it.taxPercent) : 14;
        orderOutputTax += lineNet * (itTax / 100);

        // R34 round 7 (validator 6, defect 6): the BoM of a closed blanket contract's own lines is no realized cost (its call-offs carry
        // the real components), the same rule as the server VAT: no cost, no input VAT from it.
        if (salesLines) (it.components || []).forEach(c => {
          // ERP-LEDGER-VAT-UNBOUGHT (v1.0001332, user ruling 6): a part not bought (no issued supplier PO yet) or CANCELLED is no cost and
          // gives no input VAT, the same test as the server Net VAT (finVatBase), the order cards and Profitability (shared/reportCost.js).
          // Round 2 (M2): the test now comes BEFORE the net cost is added, so WIP, Company Realized Profit, Pipeline Projected and 'Costs
          // without a supplier payable' no longer count such a part either (round 1 only left out its input VAT). STOCK and bought parts
          // count as before; the equation stays balanced (WIP, or Realized Profit on an invoiced order, moves by the same amount as that
          // cost line).
          if (!countsAsReportCost(c)) return;
          // v1.0001334 round 2 (M1): + units of the PO released to free stock after production (costQtyOf), the quantity the AP counts,
          // so 'Costs without a supplier payable' no longer goes negative by the released units (was 342 -> -456 after two releases)
          const cNet = costQtyOf(c, orders, o) * numOf(c.unitCost);
          netCost += cNet;
          const cTax = compTaxPctAP(c, 0);
          orderInputTax += inputVatOf(cNet, cTax);
        });
        lineCosts[itAt] = netCost - costBefore;
      });

      // R34 round 4 (validator 3, D3): prices are in the order currency, so revenue and output VAT are converted at the order rate;
      // procurement costs and input VAT are already in L.E. (ruling R22 C23) and are not converted. Every figure here is L.E.
      const revenueLE = netRevenue * rate;
      const costLE = netCost;
      const sold = soldOf(o, orders as any[]); // t224: all of it, the invoiced parts or nothing (shared/orderMoney.js)
      const isInvoiced = sold.state === 'all';
      if (isInvoiced) overpaidRealized += overpaidByOrder.get(o.id) || 0;

      const projProfit = revenueLE - costLE;
      totalProjectedProfit += projProfit;
      totalInputTax += orderInputTax;
      // cost counted here (net + input VAT) that has no supplier payable: components not on an issued PO yet, or taken from stock
      costsWithoutPayable += (netCost + orderInputTax) - apOwnByOrder(o.id);

      if (isInvoiced) {
        totalRealizedProfit += projProfit;
        totalOutputTax += orderVatOwedLE(o, sold, orderOutputTax * rate); // t224: what its invoices say
        // the 1% withholding the customer keeps is not in the receivable (ruling 2026-10-21 22:08); it is held as a tax certificate
        if (o.appliesWithholdingTax && !o.blanketOrder) withholdingKept += orderWhtAmountAP(o) * rate;
      } else if (sold.state === 'part') {
        const b = soldInBooks(o, sold, lineCosts, orderPaidInLE(o), arByOrder.get(o.id) || 0);
        totalRealizedProfit += b.profit;
        totalOutputTax += b.outputVat;
        withholdingKept += b.withheld;
        totalWIP += b.inProgress;
        openOrders += b.openOrder;
      } else {
        totalWIP += costLE;
        openOrders += orderPaidInLE(o) + (arByOrder.get(o.id) || 0); // round 5 item 4: L.E. received (exact amountLE)
      }
    });

    // R34 round 2 (D1): Cash/Bank uses the shared formula of the server (shared/cashBank.js): customer cash on POs + customer
    // advances - customer refunds + manual additions - supplier payments - manual costs; the same figure as Finance > Initial Balances.
    const cashBank = computeCashBank(orders, entries, supplierPayments || []);
    customerCashIn = cashBank.customerCashIn;
    const supplierCashOut = cashBank.supplierCashOut;
    const manualAdditions = cashBank.manualAdditions;
    const manualCosts = cashBank.manualCosts;

    // R34: opening balances booked in Finance > Initial Balances. M1: every opening kind is part of the totals; the counterpart is the
    // opening balance equity. Customer general / project wallet openings already sit in the stored wallet buckets.
    const openingOf = (pred: (k: string) => boolean) => entries.filter(e => e.type === 'OPENING' && pred(String(e.accountKey || ''))).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const openingBank = openingOf(k => k === 'BANK');
    const openingCustomerWallets = openingOf(k => k.startsWith('CUST_SELF:') || k.startsWith('CUST_PROJECT:') || k.startsWith('PO:'));
    const openingPoWallets = openingOf(k => k.startsWith('PO:'));
    const openingAR = openingOf(k => k.startsWith('AR:'));
    const openingAP = openingOf(k => k.startsWith('AP:'));
    const openingVAT = openingOf(k => k === 'TAX_VAT');
    const openingWHT = openingOf(k => k === 'TAX_WHT');
    const openingSupplierWallets = openingOf(k => k.startsWith('SUP_GEN:'));
    // R34 round 4: openings on other ledger accounts are part of 'Other ledger entries' (= Initial Balances), credit side
    const openingLedger = openingOf(k => k.startsWith('LEDGER:'));
    const openingEquity = openingBank + openingAR + openingSupplierWallets - openingCustomerWallets - openingAP - openingVAT - openingWHT - openingLedger;
    const netCashInBank = cashBank.balance + openingBank;

    // AR = Initial Balances receivables (every customer except the company's own 'Internal Stock'), = /api/v1/ar total
    const totalAR = arAll.byCustomer.filter((r: any) => String(r.customerName || '').trim().toLowerCase() !== 'internal stock').reduce((s: number, r: any) => s + (Number(r.receivable) || 0), 0);
    // AP = /api/v1/ap total (issued POs, gross, minus allocated supplier payments, plus AP openings)
    const totalSupplierAP = apAll.total;
    // supplier general wallets = unallocated supplier advances (payments naming no PO, excess, opening advances; refunds lower them)
    const legacySupplierOpenings = entries.filter(e => e.type === 'OPENING' && String(e.accountKey || '').startsWith('SUP_GEN:') && !e.supplierPaymentId).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    // v1.0001341 round 2 (ERP-1341-F1): + supplier money beyond what its PO owes (shared/arap.js supplierAllocViewAP), as Account Status shows it
    const supplierWallets = (supplierPayments || []).reduce((s: number, p: any) => s + (Number(p.unallocatedAdvance) || 0), 0) + legacySupplierOpenings + (Number((apAll as any).stockPoExcess?.total) || 0);

    // Total Supplier Committed Gross Cost across all orders (display only)
    let totalSupplierCommitted = 0;
    orders.forEach(o => {
      if (o.status === OrderStatus.REJECTED) return;
      // R34 round 5 (validator 4, item 5, ruling C23): procurement costs are already in L.E.; no rate multiplication
      (o.items || []).forEach(it => {
        (it.components || []).forEach(c => {
          const cNet = costQtyOf(c, orders, o) * numOf(c.unitCost); // odd-tax fix: unreadable figure or percent = 0, missing percent = 14; v1.0001334 round 2 (M1): + released PO units
          const cTax = compTaxPctAP(c, 0);
          totalSupplierCommitted += (cNet + (cNet * (cTax / 100)));
        });
      });
    });

    // Customer wallets outside POs: the stored general / project advance buckets (advances, refunds, transfers, pay-from-wallet,
    // cancelled-PO money, overpayments, general / project openings) plus the PO wallet openings. Money paid on a PO is in the
    // receivable / open-order line, never counted again here.
    // R34 round 4 (validator 3, D5): the general wallet follows rule G1 (company costs linked to no PO are deducted from it,
    // unlinkedCostsDeducted from the server), so this line is the same figure as Initial Balances (general + project wallets).
    // The G1 costs keep the equation balanced on their own line; the PO wallet openings have their own line too.
    let totalCustomerWallets = 0;
    let g1CostsInWallets = 0;
    (customers || []).forEach(c => {
      if (String(c.name || '').trim().toLowerCase() === 'internal stock') return;
      const stored = (c as any).storedWalletBalance;
      const g1 = Number((c as any).unlinkedCostsDeducted) || 0;
      totalCustomerWallets += (Number(stored !== undefined ? stored : (c.walletBalance || 0)) || 0) - g1;
      g1CostsInWallets += g1;
    });
    totalCustomerWallets += renamedStockMoney; // CALC6-G1

    const isTaxCost = (e: any) => e.type === 'COST' && (
        e.category === 'Tax Settlement' ||
        e.category === 'Tax Payment' ||
        e.toAccount?.toLowerCase().includes('tax') ||
        e.toAccount?.includes('ضرائب'));
    const govTaxPaid = entries.filter(isTaxCost).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    // other ledger entries: manual additions (income) minus manual costs that are not tax payments (expenses)
    const manualTaxCosts = entries.filter(e => isTaxCost(e) && !String(e.id || '').startsWith('sp_ledg_') && e.category !== 'Supplier Payment').reduce((s, e) => s + (Number(e.amount) || 0), 0);
    // R34 round 4: same sign as Finance > Initial Balances 'Other ledger accounts' (money taken from the account into the company
    // minus money paid to it), openings on those accounts included
    const otherEntriesNet = manualAdditions - (manualCosts - manualTaxCosts) + openingLedger;

    const netTaxLiability = (totalOutputTax - totalInputTax) - govTaxPaid + openingVAT;

    const totalAssets = netCashInBank + totalAR + totalWIP + supplierWallets + withholdingKept + stockPoPurchases;
    const blanketNetting = overpaidRealized - arNettingGap;
    const totalLiabilitiesAndProfit = totalSupplierAP + totalCustomerWallets + openingPoWallets + g1CostsInWallets + openOrders + blanketNetting + netTaxLiability + openingWHT + totalRealizedProfit + otherEntriesNet + costsWithoutPayable - keptPoCost + openingEquity;
    const variance = Math.abs(totalAssets - totalLiabilitiesAndProfit);
    const isBalanced = variance < 5.0;

    return {
      customerCashIn,
      supplierCashOut,
      manualAdditions,
      manualCosts,
      netCashInBank,
      totalAR,
      totalWIP,
      totalAssets,
      totalSupplierCommitted,
      totalSupplierAP,
      totalCustomerWallets,
      openingPoWallets,
      g1CostsInWallets,
      totalOutputTax,
      totalInputTax,
      netTaxLiability,
      totalRealizedProfit,
      totalProjectedProfit,
      totalLiabilitiesAndProfit,
      openingBank,
      openingEquity,
      openingAR,
      openingAP,
      openingVAT,
      openingWHT,
      supplierWallets,
      withholdingKept,
      openOrders,
      blanketNetting,
      costsWithoutPayable,
      keptPoCost,
      stockPoPurchases,
      otherEntriesNet,
      advancesIn: cashBank.advancesIn,
      refundsOut: cashBank.refundsOut,
      variance,
      isBalanced
    };
  }, [orders, moneyOrders, supplierPayments, entries, customers, suppliers]);

  const unifiedEntries = useMemo(() => {
    const all: any[] = [];

    // Helper function to get account groups (returns all groups for an account)
    const getAccountGroup = (accountName: string, config: any) => {
      const groups = config.settings?.ledgerAccountGroups || {};
      const accountGroups = [];
      for (const [groupName, accounts] of Object.entries(groups)) {
        if (accounts.includes(accountName)) {
          accountGroups.push(groupName);
        }
      }
      return accountGroups.length > 0 ? accountGroups : null;
    };

    // R39 (user request 2026-12-03): the cash side of a row shows its cash box / bank by name (shared/moneyAccounts.js), not the
    // stored generic "Bank Account" / "Cash/Bank"; rows from before money accounts show "<text> (Unassigned)". The stored texts stay
    // in rawFromAccount / rawToAccount (the Correct form edits those).
    const maList = maListR39 || [];
    const isArR39 = language === 'ar';
    const linksR39 = paymentLinks(orders);
    // R46 fix round (G5-G7): a customer's direct payment to a supplier moved no company money. It is ONE row "Paid directly (no
    // company account)" (type PAID_DIRECTLY, counted in no total), from its customer side (the wallet ledger row, or the PO payment)
    // to the supplier; its supplier record is not listed again. Reverse on the original row undoes both sides once.
    const dpReversed = new Set<string>();
    // R46 round 3 (N2): only a real direct payment (its supplier side exists) is shown this way; a flag naming none is an ordinary row
    const dpIdsR3 = directPaymentIds(asList<any>(supplierPayments));
    entries.forEach((e: any) => { if (e && e.directPayment && e.reversalOf) dpReversed.add(String(e.directPayment)); });
    orders.forEach(o => asList<any>(o.payments).forEach((p: any) => { if (isObj(p) && p.directPayment && p.reversalOf) dpReversed.add(String(p.directPayment)); }));
    // 1. Manual entries
    entries.forEach(e => {
      if (isDirectRecord(e, dpIdsR3)) {
        const d: any = e;
        all.push({ ...d, type: 'PAID_DIRECTLY', source: 'Customer', isLedgerEntry: false, rawFromAccount: d.fromAccount, rawToAccount: d.toAccount,
          fromAccount: d.reversalOf ? d.toAccount : d.account, toAccount: d.reversalOf ? d.fromAccount : d.toAccount,
          directPaymentId: String(d.directPayment), directReverseId: (!d.reversalOf && !dpReversed.has(String(d.directPayment))) ? d.id : null,
          ...(d.reversalOf ? { reversalOf: d.reversalOf } : (dpReversed.has(String(d.directPayment)) ? { reversedBy: 'direct' } : {})), fromGroup: null, toGroup: null });
        return;
      }
      if (e.id?.startsWith('sp_ledg_') || e.category === 'Supplier Payment') return;
      // Wallet use (user order 2026-12-05): a move only between wallet accounts (no cash box or bank) is not a ledger row; gap fix
      // G1: nor is the opening of a wallet account (Initial Balances, accountKey CUST_SELF / CUST_PROJECT / PO / SUP_GEN)
      if (isWalletLedgerEntry(e)) return;
      const fromGroup = getAccountGroup(e.fromAccount || e.category, config);
      const toGroup = getAccountGroup(e.toAccount, config);
      const maId = ledgerRowMoneyAccount(maList, e, linksR39);
      all.push({
        ...e,
        ...shownCashSides(maList, e, maId, isArR39),
        rawFromAccount: e.fromAccount, rawToAccount: e.toAccount, moneyAccountR39: maId,
        // R36 batch B2 (screen check): the Source comes from the row's shape (shared/ledgerCorrection.js), not 'Manual' for every
        // ledger row: automatic customer payment rows and the advance deposit are 'Customer', supplier refunds 'Supplier', tax rows 'Tax'.
        source: ledgerRowSource(e),
        // v1.0001292 (release-2 blocker, sheet FB823 step 5): only rows that ARE server ledger entries may offer Reverse / Correct.
        // The customer payment rows (cust_...) and supplier payment rows (supp_...) below are built here from orders and supplier
        // payments; they are no ledger entries, so the server answers 404 for them.
        isLedgerEntry: true,
        fromGroup,
        toGroup
      });
    });

    // 2. Customer payments (these don't have from/to accounts, so they stay as-is)
    // R34 round 4 (validator 3, D7): a payment that already has a ledger entry with the same receipt number (record-payment writes
    // the cash part as an ADDITION and the wallet part as a TRANSFER) is shown once, by that ledger entry. A pay-from-wallet or an
    // account transfer is no new money: it is listed as a TRANSFER (in L.E.), never as an ADDITION.
    // R34 round 5 (validator 4, item 2): an account transfer writes its ledger TRANSFER with the receipt number of the order
    // payment(s), so it is ONE row; transfers booked before round 5 (no receipt on the ledger entry) are matched by their note.
    const ledgerReceipts = new Set(entries.filter(e => e.receiptNumber).map(e => String(e.receiptNumber)));
    const ledgerTransferNotes = new Set(entries.filter(e => e.type === 'TRANSFER' && e.description).map(e => String(e.description)));
    orders.forEach(o => {
      const rateP = orderFxAP(o);
      asList<any>(o.payments).forEach((p, idx) => { // gap fix G4: payments not a list -> none; a null / non-object entry is skipped
        if (!isObj(p)) return;
        if (isDirectRecord(p, dpIdsR3)) { // R46 fix round: a direct payment on a PO (or its reversal), ONE row, no company account
          const d: any = p; const po = o.internalOrderNumber || o.id;
          all.push({ id: d.reversalOf ? `dpr_${o.id}_${idx}` : String(d.directPayment), date: d.date, type: 'PAID_DIRECTLY', amount: Math.abs(paymentLE(d, rateP)),
            description: d.memo || `Direct payment: ${o.customerName}`, category: po, user: plainText(d.user) || 'System', source: 'Customer', isLedgerEntry: false,
            fromAccount: d.reversalOf ? `Supplier ${d.supplierName || ''} / Advance` : `Customer ${o.customerName} / PO ${po}`, toAccount: d.reversalOf ? `Customer ${o.customerName} / PO ${po}` : `Supplier ${d.supplierName || ''} / Advance`,
            directPaymentId: String(d.directPayment), directReverseId: (!d.reversalOf && !dpReversed.has(String(d.directPayment))) ? String(d.directPayment) : null,
            ...(d.reversalOf ? { reversalOf: d.reversalOf } : (dpReversed.has(String(d.directPayment)) ? { reversedBy: 'direct' } : {})), fromGroup: null, toGroup: null });
          return;
        }
        if ((p as any).ledgerEntryId) return;
        if (p.receiptNumber && ledgerReceipts.has(String(p.receiptNumber))) return;
        if ((p as any).transfer && (p as any).memo && ledgerTransferNotes.has(String((p as any).memo))) return;
        const isTransferP = Boolean((p as any).transfer) || Boolean((p as any).fromWallet);
        // Wallet use (user order 2026-12-05): a pay-from-wallet or an account transfer moved money only between wallets (it was
        // listed as a TRANSFER, never counted); the cash it came from is on its own row, so it is no ledger row. Gap fix O1: only a
        // PURELY wallet one leaves (shared/walletView.js paymentIsWalletOnly); an older part-wallet payment with a cash or bank part
        // (or with no recorded wallet part) stays listed exactly as before.
        if (isTransferP && paymentIsWalletOnly(p, paymentLE(p, rateP), rateP)) return;
        all.push({
          id: `cust_${o.id}_${idx}`,
          date: p.date,
          type: isTransferP ? 'TRANSFER' : 'ADDITION',
          amount: paymentLE(p, rateP), // L.E. (exact amountLE of a payment entered in L.E., round 5 item 4)
          description: `Payment: ${o.customerName}`,
          category: o.internalOrderNumber,
          user: plainText(p.user) || 'System',
          source: 'Customer',
          cnpOrderIdR47: o.id, // R47 WP3: an older payment's CnP is derived from its order (design section 2, M0)
          // R39: a cash payment shows the cash box / bank it came into (a wallet transfer moves no cash)
          ...(isTransferP ? {} : { toAccount: shownCashSides(maList, { toAccount: 'Cash / Bank' }, ledgerRowMoneyAccount(maList, p, null), isArR39).toAccount, moneyAccountR39: ledgerRowMoneyAccount(maList, p, null) }),
          fromGroup: null,
          toGroup: null
        });
      });
    });

    // 3. Supplier payments (these don't have from/to accounts, so they stay as-is)
    supplierPayments.forEach(sp => {
      if ((sp as any).directPayment) return; // R46 fix round: listed once, from its customer side (PAID_DIRECTLY row)
      if (sp.isOpening) return; // R34 D4: an opening supplier advance is shown by its OPENING ledger entry, it is not a payment
      if (sp.isRefund) return; // R34 round 3 (item 5): a supplier refund is shown once, by its ledger ADDITION 'Supplier Refund' entry
      all.push({
        id: `supp_${sp.id}`,
        date: sp.date,
        type: 'COST',
        amount: sp.amount,
        description: `Paid: ${sp.supplierName}`,
        category: sp.memo || 'Supplier Payment',
        user: sp.user || 'System',
        source: 'Supplier',
        cnpOrderIdR47: (sp as any).orderId || undefined, cnpLedgerIdR47: `sp_ledg_${sp.id}`, // R47 WP3: its CnP lives on its ledger row
        // R39: the cash box / bank it was paid from, and the supplier it went to
        fromAccount: shownCashSides(maList, { fromAccount: 'Cash / Bank' }, ledgerRowMoneyAccount(maList, sp, null), isArR39).fromAccount,
        toAccount: `Supplier ${sp.supplierName || ''}`.trim(),
        moneyAccountR39: ledgerRowMoneyAccount(maList, sp, null),
        fromGroup: null,
        toGroup: null
      });
    });

    return all;
  }, [entries, orders, supplierPayments, config, maListR39, language]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return unifiedEntries;
    return unifiedEntries.filter(e => {
      // Create a comprehensive searchable string with all displayed data
      const searchableText = [
        e.description || '',
        e.category || '',
        e.fromAccount || '',
        e.toAccount || '',
        e.fromGroup || '',
        e.toGroup || '',
        e.amount?.toString() || '',
        e.type || '',
        e.user || '',
        e.source || '',
        new Date(e.date).toLocaleDateString(),
        e.receiptNumber || '',
        String((e as any).id || '') // R48: Finance > CnP "Open in Ledger" finds the row by its id
      ].join(' ').toLowerCase();

      return searchableText.includes(q);
    });
  }, [unifiedEntries, searchQuery]);

  // R47 WP3 (design erp-cnp-design.md 3.2): Payer / Receiver / Nature / CnP of every row. CnP is analytics only (D3): nothing here
  // changes a total, a balance or a booking. Rows written before R47 get their CnP when read (section 2, M0): the order number
  // when the row has one, else empty; nothing is written. Only company money events (operations log direction in / out) carry CnP.
  const [cnpAccountsR47, setCnpAccountsR47] = useState<CnpAccount[]>([]);
  const [cnpReloadR47, setCnpReloadR47] = useState(0);
  useEffect(() => {
    let alive = true;
    dataService.getCnpAccounts(true).then(r => { if (alive) setCnpAccountsR47(Array.isArray(r && r.accounts) ? r.accounts : []); }).catch(() => { if (alive) setCnpAccountsR47([]); });
    return () => { alive = false; };
  }, [cnpReloadR47, entries]);
  // R48 release 2 (WP-D): the tags of every row (from the document = locked, manual, derived) and the values of every kind (names of
  // lines of the R48 kinds, the Edit CnP picker). Analysis only: nothing here changes a figure. Without them (older server, a role
  // without CnP) the R47 chips stay as they were.
  const [cnpTagsR48, setCnpTagsR48] = useState<Record<string, CnpLedgerTags> | null>(null);
  const [cnpValuesR48, setCnpValuesR48] = useState<CnpAccount[]>([]);
  useEffect(() => {
    let alive = true;
    dataService.getCnpDimensionValues(true).then(r => { if (alive) setCnpValuesR48(((r && r.values) || []).filter(v => v && ['CUSTOMER', 'SUPPLIER', 'MONEY', 'LEDGER', 'TAX', 'USER'].includes(v.kind) && v.id !== 'MONEY:UNASSIGNED').map(v => ({ id: v.id, kind: v.kind as any, name: v.name, nameAr: v.nameAr, active: v.active !== false }))); }).catch(() => { if (alive) setCnpValuesR48([]); });
    return () => { alive = false; };
  }, [cnpReloadR47, entries, language]);
  const cnpAccById = useMemo(() => { const m = new Map<string, CnpAccount>(); [...cnpAccountsR47, ...cnpValuesR48].forEach(a => { if (a && a.id) m.set(String(a.id), a); }); return m; }, [cnpAccountsR47, cnpValuesR48]);
  // the tags shown next to the R47 chips: every tag that is not one of the row's own lines (no chip twice)
  const docTagsR48 = (id: string, lines: CnpLine[]) => { const tg = cnpTagsR48 && cnpTagsR48[id]; if (!tg) return []; const own = new Set(lines.map(l => String(l.cnpId))); return tg.tags.filter(x => !own.has(String(x.id))); };
  // R48: a line of a locked kind (the order / project / wallet pick of a customer / supplier entry part: where the money went) shows a lock
  const pickLockedR48 = (id: string, l: CnpLine) => { const tg = cnpTagsR48 && cnpTagsR48[id]; return !!tg && tg.locked.includes(kindOfValueId(String(l.cnpId)) as any) && !tg.lines.some(x => String(x.cnpId) === String(l.cnpId)); };
  // Unallocated of the row: the R47 kinds (CnP accounts, orders, projects, wallets) keep ONE remainder, the same as the "(Unallocated)"
  // row of the default CnP accounts view; each R48 kind (customers, suppliers, users, tax, ...) has its own (R48-D1)
  const R47K = ['CUSTOM', 'ORDER', 'PROJECT', 'WALLET'];
  const hasR48LinesR48 = (lines: CnpLine[]) => lines.some(l => !R47K.includes(kindOfValueId(String(l.cnpId))));
  const unallocByKindR48 = (amount: number, lines: CnpLine[]) => {
    const by = new Map<string, number>();
    lines.forEach(l => { const k0 = kindOfValueId(String(l.cnpId)); const k = R47K.includes(k0) ? '' : k0; by.set(k, (by.get(k) || 0) + (Number(l && l.amount) || 0)); });
    return Array.from(by.entries()).map(([kind, sum]) => ({ kind, amount: Math.round((amount - sum) * 100) / 100 })).filter(x => x.amount > 0.004);
  };
  const unallocLabelR48 = (kind: string) => kind ? `${dimKindLabel(kind, language === 'ar')}: ${t('finance.ledger.cnpUnallocated')}` : t('finance.ledger.cnpUnallocated');
  const ordersByIdR47 = useMemo(() => { const m = new Map<string, any>(); (orders || []).forEach((o: any) => { if (o && o.id) m.set(String(o.id), o); }); return m; }, [orders]);
  const entriesByIdR47 = useMemo(() => { const m = new Map<string, any>(); (entries || []).forEach((e: any) => { if (e && e.id) m.set(String(e.id), e); }); return m; }, [entries]);
  // operations-log direction of each db.ledger row (ops row id led_<ledger id>); move / opening / none carry no CnP
  const opsOfLedgerR47 = useMemo(() => {
    const m = new Map<string, { direction: string; type: string }>();
    try {
      computeOperationsLog({ orders, ledger: entries, supplierPayments, ...(maListR39 ? { moneyAccounts: maListR39 } : {}) } as any, {})
        .forEach((r: any) => { const id = String((r && r.id) || ''); if (id.startsWith('led_')) m.set(id.slice(4), { direction: String(r.direction || ''), type: String(r.type || '') }); });
      // R48 release 2 (WP-D): an order payment with its own ledger row (Receive Payment, the PO part of a customer entry) is the
      // event pay_<order>_<i>; its ledger row now shows its CnP and Edit CnP too (the server counts it the same way)
      computeOperationsLog({ orders, ledger: entries, supplierPayments, ...(maListR39 ? { moneyAccounts: maListR39 } : {}) } as any, {})
        .forEach((r: any) => { const id = String((r && r.id) || ''); const lid = String((r && r.ledgerId) || ''); if (id.startsWith('pay_') && lid && !m.has(lid) && String(r.type || '').toUpperCase() !== 'PAYMENT_VOID') m.set(lid, { direction: String(r.direction || ''), type: String(r.type || '') }); });
    } catch { /* the Ledger still shows; rows without a known direction show no CnP */ }
    return m;
  }, [orders, entries, supplierPayments, maListR39]);
  const cnpLineName = (l: CnpLine): string => {
    const a = cnpAccById.get(String(l.cnpId));
    if (a) return cnpAccountName(a, language === 'ar');
    const id = String(l.cnpId || '');
    if (id.startsWith('ORDER:')) { const o: any = ordersByIdR47.get(id.slice(6)); return `PO ${o ? (o.internalOrderNumber || o.customerReferenceNumber || o.id) : id.slice(6)}`; }
    if (id.startsWith('PROJECT:')) { const parts = id.split(':'); try { return decodeURIComponent(parts.slice(2).join(':')); } catch { return parts.slice(2).join(':'); } }
    for (const v of Object.values(cnpTagsR48 || {})) { const x = v.tags.find(t => t.id === id); if (x) return x.name; }   // R48: a removed value keeps its stored name
    return id;
  };
  const cnpOfRowR47 = useMemo(() => {
    const out = new Map<string, { counted: boolean; nature: CnpNature | null; lines: CnpLine[]; derived: boolean; unallocated: number; editId: string | null; amount: number; payer: string; receiver: string }>();
    const safeCnp = (row: any) => {
      try { const r: any = cnpOfEntry(row, ordersByIdR47); if (r && Array.isArray(r.lines)) return r; } catch { /* WP1 rule unavailable: show the row without CnP */ }
      return { nature: null, lines: [], derived: true };
    };
    const isAr = language === 'ar';
    const label = (p: any, fallback: string) => { if (!p || typeof p !== 'object') return fallback; try { return partyLabel(p, isAr) || p.name || fallback; } catch { return p.name || fallback; } };
    unifiedEntries.forEach((e: any) => {
      const id = String(e.id || '');
      let raw: any = null, counted = false, editId: string | null = null, tgOnly = false;
      const tgR = cnpTagsR48 ? cnpTagsR48[id] : undefined;
      if (e.type === 'PAID_DIRECTLY') { /* D7: a direct payment moved no company money, no CnP */ }
      else if (e.isLedgerEntry === true) {
        raw = entriesByIdR47.get(id) || e;
        const ops = opsOfLedgerR47.get(id);
        counted = !!ops && (ops.direction === 'in' || ops.direction === 'out') && !e.accountStatusOnly;
        // R48 release 2 round 2: a row the server's tags name is a counted money event too (a supplier refund booked by Add entry:
        // event sp_ with this ledger row; a voided Receive Payment and its void row: they mirror the payment); its nature is theirs
        tgOnly = !counted && !!tgR && !e.accountStatusOnly;
        if (tgOnly) counted = true;
        // Edit CnP (R47 fallback, used only when the server's ledger-tags are not available): a company money event that is not a
        // void, a display-only row or part of a party entry; with the tags (R48 release 2) the server's editId decides and entry
        // parts are editable too (their order / wallet lines stay fixed); the server checks again (3.3)
        if (counted && ops && !tgOnly && ops.type !== 'PAYMENT_VOID' && !raw.cnpEntryId && String(raw.type || '').toUpperCase() !== 'OPENING') editId = id;
      } else if (id.startsWith('cust_')) {
        const o: any = ordersByIdR47.get(String(e.cnpOrderIdR47 || ''));
        counted = e.type === 'ADDITION' && !(o && isInternalStockOrder(o));
        raw = { id, type: 'ADDITION', amount: e.amount, orderId: e.cnpOrderIdR47 };
      } else if (id.startsWith('supp_')) {
        const led = entriesByIdR47.get(String(e.cnpLedgerIdR47 || ''));
        counted = true;
        raw = led || { id, type: 'COST', amount: e.amount, orderId: e.cnpOrderIdR47 };
        if (led && !led.cnpEntryId) editId = String(led.id);
      }
      const amount = Math.abs(numOf(e.amount));
      const c = counted && raw ? safeCnp(raw) : { nature: null, lines: [], derived: true };
      const lines: CnpLine[] = Array.isArray(c.lines) ? c.lines : [];
      const sum = lines.reduce((s, l) => s + (Number(l && l.amount) || 0), 0);
      out.set(id, {
        counted, nature: counted ? ((tgOnly && tgR ? tgR.nature : c.nature) || null) : null, lines, derived: tgOnly && tgR ? !!tgR.derived : !!c.derived,
        unallocated: counted ? Math.round((amount - sum) * 100) / 100 : 0, editId, amount,
        payer: label(raw && raw.payer, e.fromAccount || e.category || '-'), receiver: label(raw && raw.receiver, e.toAccount || '-'),
      });
    });
    return out;
  }, [unifiedEntries, entriesByIdR47, ordersByIdR47, opsOfLedgerR47, language, cnpTagsR48]);
  const cnpFilterOptionsR47 = useMemo(() => {
    const ids = new Set<string>();
    cnpOfRowR47.forEach(v => v.lines.forEach(l => { if (l && l.cnpId) ids.add(String(l.cnpId)); }));
    Object.values(cnpTagsR48 || {}).forEach(v => v.tags.forEach(x => ids.add(String(x.id))));   // R48: every tag, named with its kind
    const r48 = (id: string) => ['CUSTOMER', 'SUPPLIER', 'MONEY', 'LEDGER', 'TAX', 'USER', 'WALLET'].includes(kindOfValueId(id)) ? `${dimKindLabel(kindOfValueId(id), language === 'ar')}: ` : '';
    return Array.from(ids).map(id => ({ id, name: r48(id) + cnpLineName({ cnpId: id, amount: 0, pct: 0 }) })).sort((a, b) => a.name.localeCompare(b.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cnpOfRowR47, cnpAccById, ordersByIdR47, language, cnpTagsR48]);
  const [cnpEditR47, setCnpEditR47] = useState<{ ledgerId: string; amount: number; description: string; nature: CnpNature | null; lines: CnpLine[]; derived: boolean; tags?: any[]; locked?: string[] } | null>(null);
  const natureLabelR47 = (n: CnpNature | null) => n === 'EXPENSE' ? (language === 'ar' ? 'مصروف' : 'Expense') : n === 'INCOME' ? (language === 'ar' ? 'دخل' : 'Income') : '-';
  const cnpTextR47 = (id: string): string => {
    const c = cnpOfRowR47.get(id);
    if (!c || !c.counted) return '-';
    const parts = c.lines.map(l => `${cnpLineName(l)}: ${numOf(l.amount).toLocaleString()}${c.derived ? (language === 'ar' ? ' (من الأمر)' : ' (from order)') : ''}`);
    const uk = unallocByKindR48(c.amount, c.lines);
    if (hasR48LinesR48(c.lines)) uk.forEach(u => parts.push(u.kind ? `${dimKindLabel(u.kind, language === 'ar')}: ${language === 'ar' ? 'غير مخصص' : 'Unallocated'} ${u.amount.toLocaleString()}` : `${language === 'ar' ? 'غير مخصص' : 'Unallocated'}: ${u.amount.toLocaleString()}`));
    else if (c.unallocated > 0.004) parts.push(`${language === 'ar' ? 'غير مخصص' : 'Unallocated'}: ${c.unallocated.toLocaleString()}`);
    return parts.join('; ') || '-';
  };
  // R48 release 2: the row's other tags (from the document / derived; Print and Excel column "Analysis tags")
  const cnpDocTextR48 = (id: string): string => {
    const c = cnpOfRowR47.get(id);
    if (!c || !c.counted) return '-';
    const isAr = language === 'ar';
    const ts = docTagsR48(id, c.lines);
    return ts.map(x => `${dimKindLabel(x.kind, isAr)}: ${x.name} ${(Number(x.amount) || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${x.source === 'auto' ? (isAr ? 'من المستند' : 'from the document') : x.source === 'derived' ? (isAr ? 'مستنتج' : 'derived') : (isAr ? 'يدوي' : 'manual')})`).join('; ') || '-';
  };

  // R36 item B (finance user request 2026-11-28): date range and account filter on top of the search. A row is in the range when
  // its local day (a plain YYYY-MM-DD date stays as it is, the same rule as Account Status) is between From and To, both days
  // included; the account filter keeps the rows that name the account as From (or the shown From: category) or To. The totals
  // follow the filtered rows (same rule as before: ADDITION adds, COST / REFUND cost, OPENING and TRANSFER are not counted).
  const [glFrom, setGlFrom] = useState('');
  const [glTo, setGlTo] = useState('');
  const [glAccount, setGlAccount] = useState('');
  const [glCnp, setGlCnp] = useState(''); // R47 WP3: '' all, an account id, or CNP_UNALLOCATED
  const glDay = (d: any): string => {
    const s0 = String(d || '').trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s0)) return s0;
    const t0 = new Date(s0);
    if (!s0 || isNaN(t0.getTime())) return '';
    return `${t0.getFullYear()}-${String(t0.getMonth() + 1).padStart(2, '0')}-${String(t0.getDate()).padStart(2, '0')}`;
  };
  const glRangeError = glFrom && glTo && glFrom > glTo ? (language === 'ar' ? `تاريخ البداية ${glFrom} بعد تاريخ النهاية ${glTo}` : `The start date ${glFrom} is after the end date ${glTo}`) : null;
  // R48 release 2 round 2: the tags of the Ledger list rows, only for the screen's date range (one day more on each side, so a row
  // and its event never fall on different sides of a day line); no range (or a wrong one) = every row, as before
  useEffect(() => {
    let alive = true;
    const shift = (d: string, n: number) => { const t0 = new Date(`${d}T12:00:00`); t0.setDate(t0.getDate() + n); return `${t0.getFullYear()}-${String(t0.getMonth() + 1).padStart(2, '0')}-${String(t0.getDate()).padStart(2, '0')}`; };
    const okDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
    const range = !glRangeError && ((glFrom && okDay(glFrom)) || (glTo && okDay(glTo))) ? { ...(glFrom && okDay(glFrom) ? { from: shift(glFrom, -1) } : {}), ...(glTo && okDay(glTo) ? { to: shift(glTo, 1) } : {}) } : undefined;
    dataService.getCnpLedgerTags(language === 'ar' ? 'ar' : 'en', range).then(r => { if (alive) setCnpTagsR48(r && r.rows ? r.rows : null); }).catch(() => { if (alive) setCnpTagsR48(null); });
    return () => { alive = false; };
  }, [cnpReloadR47, entries, language, glFrom, glTo, glRangeError]);
  const glAccountOptions = useMemo(() => {
    const set = new Set<string>();
    (ledgerAccounts || []).forEach(a => { const v = String(a || '').trim(); if (v) set.add(v); });
    // Wallet use (user order 2026-12-05): wallet accounts (Customer X / Self, / PO n, / Project p; Supplier X / Advance, / PO n)
    // are not real accounts, so they are not offered in the account filter
    // Gap fix: a cash box or bank whose own name looks like a wallet label (e.g. "Customer X / Self") is a real account and stays
    unifiedEntries.forEach(e => { [e.fromAccount || e.category, e.toAccount].forEach((v: any) => { const x = String(v || '').trim(); if (x && (!isWalletAccountLabel(x) || findMoneyAccount(maListR39 || [], x))) set.add(x); }); });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [unifiedEntries, ledgerAccounts, maListR39]);
  const glFiltered = useMemo(() => filteredEntries.filter(e => {
    if (!glRangeError && (glFrom || glTo)) {
      const d = glDay(e.date);
      if (!d) return false;
      if (glFrom && d < glFrom) return false;
      if (glTo && d > glTo) return false;
    }
    if (glAccount) {
      const shownFrom = String(e.fromAccount || e.category || '').trim(), to = String(e.toAccount || '').trim();
      if (shownFrom !== glAccount && to !== glAccount) return false;
    }
    if (glCnp) { // R47 WP3: rows with a line of that CnP account, or (Unallocated) money events with an untagged remainder
      const c = cnpOfRowR47.get(String(e.id || ''));
      if (!c || !c.counted) return false;
      if (glCnp === CNP_UNALLOCATED) { if (!(c.unallocated > 0.004)) return false; }
      else if (!c.lines.some(l => String(l.cnpId) === glCnp) && !docTagsR48(String(e.id || ''), c.lines).some(x => x.id === glCnp)) return false;   // R48: any tag of the row
    }
    return true;
  }), [filteredEntries, glFrom, glTo, glAccount, glRangeError, glCnp, cnpOfRowR47, cnpTagsR48]);

  const totals = useMemo(() => {
    return glFiltered.reduce((acc, curr) => {
      // odd-tax fix: a stored amount is added through numOf (a text amount such as a supplier payment "12" was joined as text: "30012")
      if (curr.type === 'ADDITION') acc.additions += numOf(curr.amount);
      // R34: opening balances are not cash movements; round 4 (D7): a TRANSFER moves money between accounts, it is no cost
      else if (curr.type === 'COST' || curr.type === 'REFUND') acc.costs += numOf(curr.amount);
      return acc;
    }, { additions: 0, costs: 0 });
  }, [glFiltered]);

  const glSorted = glSort.sort('gl', glFiltered, {
    date: (e: any) => asDate(e.date), description: (e: any) => e.description,
    from: (e: any) => cnpOfRowR47.get(String(e.id || ''))?.payer ?? (e.fromAccount || e.category), to: (e: any) => cnpOfRowR47.get(String(e.id || ''))?.receiver ?? e.toAccount,
    nature: (e: any) => natureLabelR47(cnpOfRowR47.get(String(e.id || ''))?.nature ?? null), cnp: (e: any) => {   // ERP-FB248-CNP-SORT: sort on the text the cell shows (line chips + the row's document / derived tags)
      const id = String(e.id || ''); const c = cnpOfRowR47.get(id);
      const lineText = c && c.counted && c.lines.length ? cnpTextR47(id) : '';
      const docText = c && c.counted ? cnpDocTextR48(id) : '';
      return [lineText, docText === '-' ? '' : docText].filter(Boolean).join('; ') || '-';
    },
    source: (e: any) => e.source, type: (e: any) => e.type, amount: (e: any) => Number(e.amount), user: (e: any) => e.user,
  });
  // R36 item B: the printed / exported rows are the rows on the screen (filters, search and sort applied) and the totals cards.
  const glTypeLabel = (ty: string) => language === 'ar'
    ? ({ ADDITION: 'إضافة', OPENING: 'رصيد افتتاحي', TRANSFER: 'تحويل', REFUND: 'استرداد', COST: 'تكلفة', PAID_DIRECTLY: 'مدفوع مباشرة (دون حساب للشركة)' } as any)[ty] || ty
    : (ty === 'PAID_DIRECTLY' ? 'PAID DIRECTLY (no company account)' : ty);
  const glSourceLabel = (so: string) => language === 'ar' ? (({ Manual: 'يدوي', Customer: 'عميل', Supplier: 'مورد', Tax: 'ضرائب', System: 'النظام' } as any)[so] || so) : so;
  const glReport = (): { meta: ReportMeta; table: ReportTable } => {
    const isAr = language === 'ar';
    const lines: string[] = [];
    if (searchQuery.trim()) lines.push(`${isAr ? 'البحث' : 'Search'}: ${searchQuery.trim()}`);
    const meta: ReportMeta = {
      company: config.settings.companyName || 'Nexus ERP', title: isAr ? 'دفتر الأستاذ' : 'General Ledger',
      account: (glAccount || (isAr ? 'كل الحسابات' : 'All accounts')) + (glCnp ? ` · CnP: ${glCnp === CNP_UNALLOCATED ? (isAr ? 'غير مخصص' : 'Unallocated') : cnpLineName({ cnpId: glCnp, amount: 0, pct: 0 })}` : ''),
      range: (glFrom || glTo) && !glRangeError ? `${glFrom || '…'} → ${glTo || '…'}` : (isAr ? 'كل التواريخ' : 'All dates'),
      printedBy: currentUser?.username || '', isAr, lines,
    };
    const blank = (label: string, v: number) => ['', label, '', '', '', '', '', '', v, '', '']; // R47 WP3: + Nature and CnP columns; R48: + Analysis tags
    const table: ReportTable = {
      sheetName: isAr ? 'دفتر الأستاذ' : 'Ledger',
      columns: [{ label: isAr ? 'التاريخ' : 'Date' }, { label: isAr ? 'البيان' : 'Description' }, { label: isAr ? 'الدافع' : 'Payer' }, { label: isAr ? 'المستلم' : 'Receiver' },
        { label: isAr ? 'المصدر' : 'Source' }, { label: isAr ? 'النوع' : 'Type' }, { label: isAr ? 'الطبيعة' : 'Nature' }, { label: isAr ? 'حسابات التكلفة والربح' : 'CnP' },
        { label: isAr ? 'المبلغ' : 'Amount', align: 'end' }, { label: isAr ? 'المستخدم' : 'User' }, { label: isAr ? 'وسوم التحليل (من المستند / مستنتج)' : 'Analysis tags (from the document / derived)' }],
      rows: glSorted.map((e: any) => { const c = cnpOfRowR47.get(String(e.id || '')); return [glDay(e.date) || String(e.date || ''), e.description || '', c ? c.payer : (e.fromAccount || e.category || '-'), c ? c.receiver : (e.toAccount || '-'), glSourceLabel(e.source), glTypeLabel(e.type) + (e.accountStatusOnly ? (isAr ? ' (عرض فقط)' : ' (display only)') : ''), c && c.counted ? natureLabelR47(c.nature) + (c.derived && c.nature ? (isAr ? ' (مستنتج)' : ' (derived)') : '') : '-', cnpTextR47(String(e.id || '')), Number(e.amount) || 0, e.user || '', cnpDocTextR48(String(e.id || ''))]; }),
      footer: [blank(isAr ? 'إجمالي الإضافات' : 'Total additions', totals.additions), blank(isAr ? 'إجمالي التكاليف' : 'Total costs', totals.costs), blank(isAr ? 'الصافي' : 'Net balance', totals.additions - totals.costs)],
      emptyText: isAr ? 'لا توجد قيود' : 'No records',
    };
    return { meta, table };
  };
  const glPrint = () => { const { meta, table } = glReport(); printReport(meta, [table]); };
  const glExcel = () => { const { meta, table } = glReport(); exportReportExcel(`ledger_${fileStamp(meta.account || '')}_${fileStamp(meta.range || '')}.xlsx`, meta, [table]); };

  const handleAddEntry = async () => {
    if (!amount || !description || !fromAccount || !toAccount) { 
      setError(language === 'ar' ? 'المبلغ، الوصف، من حساب، وإلى حساب إلزامية' : 'Amount, description, from account, and to account are mandatory'); 
      return; 
    }
    const amt = parseFloat(amount);
    if (isNaN(amt) || amt <= 0) { 
      setError(language === 'ar' ? 'أدخل مبلغاً صحيحاً موجباً' : 'Enter a valid positive amount'); 
      return; 
    }
    // R36 B3: a manual addition or cost moves Cash / Bank, so it names the cash box / bank
    if (!entryMoneyAccount) { setError(moneyAccountMissingText(language === 'ar')); return; }

    setLoading(true);
    setError(null);
    try {
      await dataService.addLedgerEntry({
        moneyAccount: entryMoneyAccount,
        date: new Date().toISOString(),
        type,
        amount: amt,
        description,
        fromAccount,
        toAccount,
        orderId: toSelection.orderId || fromSelection.orderId || undefined,
        poNumber: toSelection.poNumber || fromSelection.poNumber || undefined,
        user: currentUser.username
      } as any);
      setShowAddModal(false);
      setAmount('');
      setDescription('');
      setFromAccount('');
      setToAccount('');
      setEntryMoneyAccount('');
      setFromSelection({ ...EMPTY_ACCOUNT_SELECTION });
      setToSelection({ ...EMPTY_ACCOUNT_SELECTION });
      setOpenPicker(null);
      onRefresh();
    } catch (e: any) {
      setError(e.message || 'Failed to add entry');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500">
      {/* Enterprise Financial Position & Double-Entry Accounting Verification: the user can fold it to one line */}
      {!showBalanceSheet ? (
        <div data-testid="ledger-balance-folded" className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-white border border-slate-200 rounded-2xl shadow-sm">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0">
              <i className="fa-solid fa-scale-balanced"></i>
            </span>
            <span className="text-[14px] font-semibold text-slate-800">{language === 'ar' ? 'الميزانية العمومية للشركة' : 'Company balance sheet'}</span>
            {companyFinancials.isBalanced ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-[12px] font-semibold">
                <i className="fa-solid fa-check"></i>
                {language === 'ar'
                  ? `المعادلة متوازنة (${companyFinancials.totalAssets.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م)`
                  : `Equation Balanced (${companyFinancials.totalAssets.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L.E.)`}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 text-[12px] font-semibold">
                <i className="fa-solid fa-triangle-exclamation"></i>
                {language === 'ar'
                  ? `فارق: ${companyFinancials.variance.toFixed(2)} ج.م`
                  : `Variance: ${companyFinancials.variance.toFixed(2)} L.E.`}
              </span>
            )}
          </div>
          <button
            type="button"
            data-testid="ledger-balance-toggle"
            onClick={e => { focusNext(e, 'ledger-balance-toggle'); setShowBalanceSheet(true); }}
            className="px-3 py-2 rounded-xl text-[12px] font-semibold text-blue-600 hover:bg-blue-50 inline-flex items-center gap-1.5 transition-colors"
          >
            {language === 'ar' ? 'عرض الميزانية' : 'Show balance sheet'} <i className="fa-solid fa-chevron-down text-[10px]"></i>
          </button>
        </div>
      ) : (
      <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 text-white rounded-[2rem] sm:rounded-[2.5rem] p-3 sm:p-8 border border-slate-800 shadow-2xl space-y-6 min-w-0">
        {/* Verification Banner */}
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 border-b border-white/10 pb-6">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-blue-500/20 text-blue-400 border border-blue-500/30 flex items-center justify-center text-xl shrink-0">
              <i className="fa-solid fa-scale-balanced"></i>
            </div>
            <div>
              <div className="text-xs font-black uppercase tracking-widest text-blue-400">
                {language === 'ar' ? 'الميزانية العمومية للشركة وموقف القيد المزدوج' : 'Company Balance Sheet & Double-Entry Position'}
              </div>
              <div className="text-sm font-bold text-slate-300">
                {language === 'ar' ? (
                  <>معادلة المحاسبة الأساسية: <span className="font-mono text-white">الأصول = الخصوم + حقوق الملكية والأرباح</span></>
                ) : (
                  <>Fundamental Accounting Equation: <span className="font-mono text-white">Assets = Liabilities + Equity & Profit</span></>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {companyFinancials.isBalanced ? (
              <div className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-black uppercase tracking-wider shadow-lg shadow-emerald-950/40">
                <i className="fa-solid fa-shield-check text-base"></i>
                <span>
                  {language === 'ar'
                    ? `المعادلة متوازنة (${companyFinancials.totalAssets.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ج.م)`
                    : `Equation Balanced (${companyFinancials.totalAssets.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} L.E.)`}
                </span>
              </div>
            ) : (
              <div className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-black uppercase tracking-wider">
                <i className="fa-solid fa-triangle-exclamation text-base"></i>
                <span>
                  {language === 'ar'
                    ? `فارق: ${companyFinancials.variance.toFixed(2)} ج.م`
                    : `Variance: ${companyFinancials.variance.toFixed(2)} L.E.`}
                </span>
              </div>
            )}
            <button
              type="button"
              data-testid="ledger-balance-toggle"
              onClick={e => { focusNext(e, 'ledger-balance-toggle'); setShowBalanceSheet(false); }}
              className="px-3 py-2 rounded-xl text-[12px] font-semibold text-slate-300 hover:text-white hover:bg-white/10 inline-flex items-center gap-1.5 transition-colors"
            >
              {language === 'ar' ? 'إخفاء الميزانية' : 'Hide balance sheet'} <i className="fa-solid fa-chevron-up text-[10px]"></i>
            </button>
          </div>
        </div>

        {/* Dual Balanced Columns: Assets vs Liabilities & Profit */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* ASSETS (DEBITS) */}
          <div className="bg-white/5 border border-white/10 rounded-3xl p-2 sm:p-6 space-y-4 min-w-0">
            <div className="flex flex-wrap justify-between items-center gap-2 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5 text-xs font-black uppercase tracking-wider text-emerald-400">
                <i className="fa-solid fa-vault"></i>
                <span>{language === 'ar' ? 'أصول الشركة (مدين)' : 'Company Assets (Debit)'}</span>
              </div>
              <div className="text-lg sm:text-xl font-black text-emerald-300 font-mono ms-auto text-end break-all sm:break-normal">
                {companyFinancials.totalAssets.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs">{language === 'ar' ? 'ج.م' : 'L.E.'}</span>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 p-3 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-building-columns"></i>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      {language === 'ar' ? 'النقد في البنك / أموال سائلة' : 'Cash in Bank / Liquid Funds'}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      {language === 'ar'
                        ? `مقبوضات العملاء (${companyFinancials.customerCashIn.toLocaleString()}) + دفعات مقدمة (${companyFinancials.advancesIn.toLocaleString()}) - مردودات (${companyFinancials.refundsOut.toLocaleString()}) - مدفوعات الموردين (${companyFinancials.supplierCashOut.toLocaleString()}) + صافي التسويات اليدوية (${(companyFinancials.manualAdditions - companyFinancials.manualCosts).toLocaleString()})${companyFinancials.openingBank ? ` + أرصدة افتتاحية (${companyFinancials.openingBank.toLocaleString()})` : ''}`
                        : `Customer In (${companyFinancials.customerCashIn.toLocaleString()}) + Advances (${companyFinancials.advancesIn.toLocaleString()}) - Refunds (${companyFinancials.refundsOut.toLocaleString()}) - Supplier Out (${companyFinancials.supplierCashOut.toLocaleString()}) + Net Manual (${(companyFinancials.manualAdditions - companyFinancials.manualCosts).toLocaleString()})${companyFinancials.openingBank ? ` + Opening (${companyFinancials.openingBank.toLocaleString()})` : ''}`}
                    </div>
                  </div>
                </div>
                <div className="self-end sm:self-auto sm:shrink-0 max-w-full text-end font-mono font-black text-sm break-all sm:break-normal sm:whitespace-nowrap text-emerald-300">
                  {companyFinancials.netCashInBank.toLocaleString(undefined, { minimumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 p-3 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-file-invoice"></i>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      {language === 'ar' ? 'حسابات العملاء المدينة (AR)' : 'Customer Accounts Receivable (AR)'}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      {language === 'ar'
                        ? 'ما زال العملاء مدينين به على كل الطلبات المفتوحة + الأرصدة الافتتاحية (= الأرصدة الافتتاحية و /api/v1/ar)'
                        : 'Still owed by customers on every open order + opening receivables (= Initial Balances and /api/v1/ar)'}
                    </div>
                  </div>
                </div>
                <div className="self-end sm:self-auto sm:shrink-0 max-w-full text-end font-mono font-black text-sm break-all sm:break-normal sm:whitespace-nowrap text-sky-300" data-testid="ledger-ar">
                  {companyFinancials.totalAR.toLocaleString(undefined, { minimumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 p-3 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-dolly"></i>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      {language === 'ar' ? 'مخزون قيد التشغيل (WIP)' : 'Work In Progress (WIP Inventory)'}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      {language === 'ar'
                        ? 'تكاليف التوريد المتكبدة للطلبات قيد التنفيذ قبل إصدار الفاتورة'
                        : 'Sourced costs incurred for orders currently in progress before invoicing'}
                    </div>
                  </div>
                </div>
                <div className="self-end sm:self-auto sm:shrink-0 max-w-full text-end font-mono font-black text-sm break-all sm:break-normal sm:whitespace-nowrap text-amber-300">
                  {companyFinancials.totalWIP.toLocaleString(undefined, { minimumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                </div>
              </div>

              {companyFinancials.supplierWallets !== 0 && (
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 p-3 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors" data-testid="ledger-supplier-wallet-opening">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-truck-fast"></i>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      {language === 'ar' ? 'محافظ الموردين العامة (دفعات مقدمة غير مخصصة)' : 'Supplier General Wallets (unallocated advances)'}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      {language === 'ar' ? 'دفعات للموردين (ومنها الأرصدة الافتتاحية) لم تخصص بعد لأمر شراء، بعد خصم المردودات' : 'Supplier advances (opening advances included) not yet allocated to a PO, after refunds'}
                    </div>
                  </div>
                </div>
                <div className="self-end sm:self-auto sm:shrink-0 max-w-full text-end font-mono font-black text-sm break-all sm:break-normal sm:whitespace-nowrap text-rose-300">
                  {companyFinancials.supplierWallets.toLocaleString(undefined, { minimumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                </div>
              </div>
              )}
              {ledgerLine('ledger-withholding-kept', companyFinancials.withholdingKept, 'fa-percent', 'bg-indigo-500/20 text-indigo-400', 'text-indigo-300',
                language === 'ar' ? 'الخصم من المنبع لدى العملاء' : 'Withholding kept by customers',
                language === 'ar' ? 'خصم 1% على الطلبات المفوترة (شهادة الخصم)، ليس ضمن الذمم المدينة' : '1% withheld on invoiced orders (tax certificate); not part of the receivable')}
              {ledgerLine('ledger-stock-po', companyFinancials.stockPoPurchases, 'fa-boxes-stacked', 'bg-amber-500/20 text-amber-400', 'text-amber-300',
                language === 'ar' ? 'مشتريات أوامر المخزون' : 'Stock bought on stock POs',
                language === 'ar' ? 'أوامر شراء صادرة للمخزون (إجمالي شامل الضريبة)' : 'Issued supplier POs of stock orders (gross)')}
            </div>
          </div>

          {/* LIABILITIES + PROFIT (CREDITS) */}
          <div className="bg-white/5 border border-white/10 rounded-3xl p-2 sm:p-6 space-y-4 min-w-0">
            <div className="flex flex-wrap justify-between items-center gap-2 border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5 text-xs font-black uppercase tracking-wider text-rose-400">
                <i className="fa-solid fa-hand-holding-dollar"></i>
                <span>{language === 'ar' ? 'الخصوم وحقوق الملكية / الأرباح (دائن)' : 'Liabilities & Equity / Profit (Credit)'}</span>
              </div>
              <div className="text-lg sm:text-xl font-black text-rose-300 font-mono ms-auto text-end break-all sm:break-normal">
                {companyFinancials.totalLiabilitiesAndProfit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} <span className="text-xs">{language === 'ar' ? 'ج.م' : 'L.E.'}</span>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 p-3 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-truck-ramp-box"></i>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      {language === 'ar' ? 'حسابات الموردين الدائنة (AP)' : 'Supplier Accounts Payable (AP)'}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      {language === 'ar'
                        ? 'المستحق للموردين عن أوامر الشراء الصادرة (إجمالي) ناقص المدفوع المخصص + الأرصدة الافتتاحية (= /api/v1/ap)؛ التشغيل الخارجي بدون مورد وليس ضمنه'
                        : 'Owed to suppliers on issued POs (gross) minus allocated payments + opening payables (= Initial Balances and /api/v1/ap); outsourcing has no supplier and is not in it'}
                    </div>
                  </div>
                </div>
                <div className="self-end sm:self-auto sm:shrink-0 max-w-full text-end font-mono font-black text-sm break-all sm:break-normal sm:whitespace-nowrap text-rose-300" data-testid="ledger-ap">
                  {companyFinancials.totalSupplierAP.toLocaleString(undefined, { minimumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 p-3 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-teal-500/20 text-teal-400 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-wallet"></i>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      {language === 'ar' ? 'محافظ ودفعات العملاء المقدمة' : 'Customer Wallets & Advances'}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      {language === 'ar'
                        ? 'المحافظ العامة ومحافظ المشروعات خارج أوامر الشراء، بعد قاعدة G1 (= الأرصدة الافتتاحية)'
                        : 'General and project wallets held outside any PO, after rule G1 (= Initial Balances)'}
                    </div>
                  </div>
                </div>
                <div className="self-end sm:self-auto sm:shrink-0 max-w-full text-end font-mono font-black text-sm break-all sm:break-normal sm:whitespace-nowrap text-teal-300" data-testid="ledger-customer-wallets">
                  {companyFinancials.totalCustomerWallets.toLocaleString(undefined, { minimumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                </div>
              </div>
              {ledgerLine('ledger-po-wallet-openings', companyFinancials.openingPoWallets, 'fa-wallet', 'bg-teal-500/20 text-teal-400', 'text-teal-300',
                language === 'ar' ? 'أرصدة افتتاحية لمحافظ أوامر الشراء' : 'PO wallet openings',
                language === 'ar' ? 'أرصدة افتتاحية مسجلة على محافظ أوامر الشراء' : 'Opening balances booked on PO wallets in Initial Balances')}
              {ledgerLine('ledger-g1-costs', companyFinancials.g1CostsInWallets, 'fa-scale-balanced', 'bg-teal-500/20 text-teal-400', 'text-teal-300',
                language === 'ar' ? 'تكاليف الشركة غير المرتبطة بأمر (قاعدة G1)' : 'Company costs linked to no PO (rule G1)',
                language === 'ar' ? 'مخصومة من المحفظة العامة للعميل؛ ما زالت دفعة مقدمة للمورد أو ضريبة مسددة' : 'Deducted from the customer general wallet; still a supplier advance or a tax payment')}
              {ledgerLine('ledger-open-orders', companyFinancials.openOrders, 'fa-file-signature', 'bg-teal-500/20 text-teal-400', 'text-teal-300',
                language === 'ar' ? 'الطلبات المفتوحة غير المفوترة' : 'Open orders not invoiced yet',
                language === 'ar' ? 'المحصل + المتبقي على الطلبات قبل الفوترة (قيمة الطلب)' : 'Received + still due on orders before invoicing (order value)')}
              {ledgerLine('ledger-blanket-netting', companyFinancials.blanketNetting, 'fa-arrows-left-right', 'bg-teal-500/20 text-teal-400', 'text-teal-300',
                language === 'ar' ? 'مدفوعات على أمر آخر لنفس العميل (عقود إطارية)' : 'Paid on another PO of the customer (blanket contracts)',
                language === 'ar' ? 'المحصل على العقد الإطاري يغطي المستحق على السحوبات؛ ما بقي على عقد مغلق' : 'Money on a blanket contract covers what its call-offs owe; what stays on a closed contract')}

              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 p-3 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-landmark"></i>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      {language === 'ar' ? 'صافي التزام ضريبة القيمة المضافة (14%)' : 'Net Tax Liability (VAT 14%)'}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      {language === 'ar'
                        ? `ضريبة المخرجات على فواتير العملاء (${companyFinancials.totalOutputTax.toLocaleString()}) - ضريبة المدخلات المخصومة (${companyFinancials.totalInputTax.toLocaleString()})`
                        : `Output VAT billed to customers (${companyFinancials.totalOutputTax.toLocaleString()}) - Deductible Input VAT (${companyFinancials.totalInputTax.toLocaleString()})`}
                    </div>
                  </div>
                </div>
                <div className="self-end sm:self-auto sm:shrink-0 max-w-full text-end font-mono font-black text-sm break-all sm:break-normal sm:whitespace-nowrap text-indigo-300">
                  {companyFinancials.netTaxLiability.toLocaleString(undefined, { minimumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                </div>
              </div>

              {companyFinancials.openingWHT !== 0 && (
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 p-3 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors" data-testid="ledger-wht-opening">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-indigo-500/20 text-indigo-400 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-percent"></i>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      {language === 'ar' ? 'مصلحة الضرائب / الخصم من المنبع (رصيد افتتاحي)' : 'Tax Authority / Withholding (opening)'}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      {language === 'ar' ? 'رصيد الخصم من المنبع الافتتاحي' : 'Opening withholding balance booked in Initial Balances'}
                    </div>
                  </div>
                </div>
                <div className="self-end sm:self-auto sm:shrink-0 max-w-full text-end font-mono font-black text-sm break-all sm:break-normal sm:whitespace-nowrap text-indigo-300">
                  {companyFinancials.openingWHT.toLocaleString(undefined, { minimumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                </div>
              </div>
              )}

              {companyFinancials.openingEquity !== 0 && (
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 p-3 rounded-2xl bg-white/5 border border-white/5 hover:bg-white/10 transition-colors" data-testid="ledger-opening-equity">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-blue-500/20 text-blue-400 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-scale-unbalanced-flip"></i>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      {language === 'ar' ? 'حقوق ملكية الأرصدة الافتتاحية' : 'Opening Balance Equity'}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      {language === 'ar' ? 'الأرصدة الافتتاحية للأصول (البنك، الذمم المدينة، محافظ الموردين) ناقص أرصدة الخصوم الافتتاحية (محافظ العملاء، الذمم الدائنة، الضرائب)' : 'Opening asset balances (bank, receivables, supplier wallets) minus opening liability balances (customer wallets, payables, taxes)'}
                    </div>
                  </div>
                </div>
                <div className="self-end sm:self-auto sm:shrink-0 max-w-full text-end font-mono font-black text-sm break-all sm:break-normal sm:whitespace-nowrap text-blue-300">
                  {companyFinancials.openingEquity.toLocaleString(undefined, { minimumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                </div>
              </div>
              )}

              {ledgerLine('ledger-other-entries', companyFinancials.otherEntriesNet, 'fa-receipt', 'bg-slate-500/20 text-slate-300', 'text-slate-200',
                language === 'ar' ? 'قيود دفتر أخرى (صافي)' : 'Other ledger entries (net)',
                language === 'ar' ? 'إضافات يدوية ناقص تكاليف يدوية (بدون الضرائب) + أرصدتها الافتتاحية (= الأرصدة الافتتاحية)' : 'Manual additions minus manual costs (tax payments excluded) + their openings (= Initial Balances)')}
              {ledgerLine('ledger-costs-no-payable', companyFinancials.costsWithoutPayable, 'fa-scale-balanced', 'bg-slate-500/20 text-slate-300', 'text-slate-200',
                language === 'ar' ? 'تكاليف بدون مستحق لمورد' : 'Costs without a supplier payable',
                language === 'ar' ? 'تكلفة مكونات ليست على أمر شراء صادر بعد أو مأخوذة من المخزون، وتكلفة التشغيل الخارجي (تُدفع حسب كشف التكلفة، بدون مورد)' : 'Component cost not on an issued supplier PO yet, or taken from stock, and outsourcing cost (paid against its cost sheet, no supplier)')}
              {ledgerLine('ledger-kept-po-cost', -companyFinancials.keptPoCost, 'fa-file-circle-xmark', 'bg-orange-500/20 text-orange-400', 'text-orange-300',
                language === 'ar' ? 'أوامر شراء مُسلَّمة محتفظ بها لطلبات ملغاة أو أعيد فتحها أو لأوامر شراء مُرجَعة (تكلفة)' : 'Kept delivered POs of cancelled or reopened orders or reverted POs (cost)',
                language === 'ar' ? 'ما سلّمه المورد على طلب ملغى (صافي + ضريبة المدخلات): تكلفة على الشركة، في الذمم الدائنة حتى يُدفع' : 'What a supplier delivered on a cancelled order (net + input VAT): a company cost, in payables until paid')}
              <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-2 p-3 rounded-2xl bg-violet-500/10 border border-violet-500/20 hover:bg-violet-500/20 transition-colors">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-violet-500/20 text-violet-400 flex items-center justify-center text-xs">
                    <i className="fa-solid fa-chart-line"></i>
                  </div>
                  <div>
                    <div className="text-xs font-bold text-white">
                      {language === 'ar' ? 'أرباح الشركة المحققة' : 'Company Realized Profit'}
                    </div>
                    <div className="text-[9px] text-slate-400">
                      {language === 'ar'
                        ? `صافي الأرباح المعترف بها على الطلبات المفوترة (المتوقع في المسار: ${companyFinancials.totalProjectedProfit.toLocaleString()} ج.م)`
                        : `Net profit recognized on all invoiced orders (Pipeline Projected: ${companyFinancials.totalProjectedProfit.toLocaleString()} L.E.)`}
                    </div>
                  </div>
                </div>
                <div className="self-end sm:self-auto sm:shrink-0 max-w-full text-end font-mono font-black text-sm break-all sm:break-normal sm:whitespace-nowrap text-violet-300" data-testid="ledger-realized-profit">
                  +{companyFinancials.totalRealizedProfit.toLocaleString(undefined, { minimumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
      )}

      {/* Summary Cards: white, as on Finance > Orders */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm">
          <div className="text-[12px] font-semibold text-slate-600 mb-2 flex items-center gap-2">
            <i className="fa-solid fa-plus-circle text-emerald-600"></i> {t('finance.ledger.totalAdditions')}
          </div>
          <div className="text-3xl font-black text-emerald-800 tracking-tight">
            {/* REL-OBS item 3: every Ledger card shows the unit of the screen language, like the Net balance card */}
            {totals.additions.toLocaleString()} <span className="text-sm">{language === 'ar' ? 'ج.م' : 'L.E.'}</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm">
          <div className="text-[12px] font-semibold text-slate-600 mb-2 flex items-center gap-2">
            <i className="fa-solid fa-minus-circle text-rose-600"></i> {t('finance.ledger.totalCosts')}
          </div>
          <div className="text-3xl font-black text-rose-800 tracking-tight">
            {totals.costs.toLocaleString()} <span className="text-sm">{language === 'ar' ? 'ج.م' : 'L.E.'}</span>
          </div>
        </div>
        <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm">
          <div className="text-[12px] font-semibold text-slate-600 mb-2 flex items-center gap-2">
            <i className="fa-solid fa-scale-balanced text-blue-600"></i> {t('finance.ledger.netBalance')}
          </div>
          <div className="text-3xl font-black text-blue-800 tracking-tight">
            {(totals.additions - totals.costs).toLocaleString()} <span className="text-sm">{language === 'ar' ? 'ج.م' : 'L.E.'}</span>
          </div>
        </div>
      </div>

      <div className="flex justify-between items-center">
        <h3 className="text-sm font-black text-slate-800 uppercase tracking-tight flex items-center gap-2">
          <i className="fa-solid fa-book text-slate-400"></i> {t("finance.ledger.title")}
        </h3>
        <button 
          onClick={() => setShowAddModal(true)}
          className="px-6 py-3 bg-slate-900 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-black transition-all shadow-lg flex items-center gap-2"
        >
          <i className="fa-solid fa-plus"></i> {t("finance.ledger.addEntry")}
        </button>
      </div>

      {/* R36 item B: date range, account filter, print and Excel (the totals cards above follow the same filter) */}
      <div className="bg-white p-4 md:p-6 rounded-[2rem] border border-slate-200 shadow-sm space-y-3" data-testid="gl-filters" dir={language === 'ar' ? 'rtl' : 'ltr'}>
        <div className="flex flex-col lg:flex-row lg:items-end gap-3">
          <label className="flex flex-col gap-1 min-w-0"><span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{language === 'ar' ? 'من' : 'From'}</span>
            <input type="date" data-testid="gl-from" value={glFrom} onChange={e => setGlFrom(e.target.value)} className="px-4 py-3 min-h-[44px] bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold text-sm" /></label>
          <label className="flex flex-col gap-1 min-w-0"><span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{language === 'ar' ? 'إلى' : 'To'}</span>
            <input type="date" data-testid="gl-to" value={glTo} onChange={e => setGlTo(e.target.value)} className="px-4 py-3 min-h-[44px] bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold text-sm" /></label>
          <label className="flex flex-col gap-1 min-w-0 lg:w-80"><span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{language === 'ar' ? 'الحساب' : 'Account'}</span>
            <select data-testid="gl-account" value={glAccount} onChange={e => setGlAccount(e.target.value)} className="px-4 py-3 min-h-[44px] bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold text-sm">
              <option value="">{language === 'ar' ? 'كل الحسابات' : 'All accounts'}</option>
              {glAccountOptions.map(a => <option key={a} value={a}>{a}</option>)}
            </select></label>
          <label className="flex flex-col gap-1 min-w-0 lg:w-64"><span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{t('finance.ledger.cnpFilter')}</span>
            <select data-testid="gl-cnp" value={glCnp} onChange={e => setGlCnp(e.target.value)} className="px-4 py-3 min-h-[44px] bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold text-sm">
              <option value="">{t('finance.ledger.cnpAll')}</option>
              <option value={CNP_UNALLOCATED}>{t('finance.ledger.cnpUnallocated')}</option>
              {cnpFilterOptionsR47.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select></label>
          <button data-testid="gl-clear" onClick={() => { setGlFrom(''); setGlTo(''); setGlAccount(''); setGlCnp(''); }} className="px-5 py-3 min-h-[44px] bg-slate-100 text-slate-600 rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-200 inline-flex items-center justify-center gap-2">
            <i className="fa-solid fa-eraser"></i> {language === 'ar' ? 'مسح الفلتر' : 'Clear'}</button>
          <span className="flex-1"></span>
          <button data-testid="gl-print" onClick={glPrint} className="px-5 py-3 min-h-[44px] bg-slate-900 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-black inline-flex items-center justify-center gap-2">
            <i className="fa-solid fa-print"></i> {language === 'ar' ? 'طباعة' : 'Print'}</button>
          <button data-testid="gl-excel" onClick={glExcel} className="px-5 py-3 min-h-[44px] bg-emerald-600 text-white rounded-2xl text-[10px] font-black uppercase tracking-widest hover:bg-emerald-700 inline-flex items-center justify-center gap-2">
            <i className="fa-solid fa-file-excel"></i> Excel</button>
        </div>
        {glRangeError && <div className="p-3 bg-rose-50 text-rose-600 rounded-2xl text-xs font-bold border border-rose-100" data-testid="gl-range-error">{glRangeError}</div>}
        <div className="text-[10px] font-bold text-slate-400" data-testid="gl-filter-summary">
          {language === 'ar' ? `القيود المعروضة: ${glFiltered.length} من ${unifiedEntries.length}` : `Rows shown: ${glFiltered.length} of ${unifiedEntries.length}`}
        </div>
      </div>

      <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden"><div data-testid="ledger-gl-scroll" className="overflow-x-auto">
        <table data-testid="ledger-gl-table" className="w-full min-w-[900px] text-start" dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <thead className="bg-slate-50 text-[12px] font-semibold text-slate-500 border-b border-slate-100">
            <tr>
              <SortTh sorter={glSort} table="gl" col="date" className="px-8 py-5">{t('finance.ledger.date')}</SortTh>
              <SortTh sorter={glSort} table="gl" col="description" className="px-8 py-5">{t('finance.ledger.description')}</SortTh>
              <SortTh sorter={glSort} table="gl" col="from" className="px-8 py-5">{t('finance.ledger.payer')}</SortTh>
              <SortTh sorter={glSort} table="gl" col="to" className="px-8 py-5">{t('finance.ledger.receiver')}</SortTh>
              <SortTh sorter={glSort} table="gl" col="source" className="px-8 py-5">{t('finance.ledger.source')}</SortTh>
              <SortTh sorter={glSort} table="gl" col="type" className="px-8 py-5">{t('finance.ledger.type')}</SortTh>
              <SortTh sorter={glSort} table="gl" col="nature" className="px-6 py-5">{t('finance.ledger.nature')}</SortTh>
              <SortTh sorter={glSort} table="gl" col="cnp" className="px-6 py-5">{t('finance.ledger.cnp')}</SortTh>
              <SortTh sorter={glSort} table="gl" col="amount" className="px-8 py-5 text-end">{t('finance.ledger.amount')}</SortTh>
              <SortTh sorter={glSort} table="gl" col="user" className="px-8 py-5">{t('finance.ledger.user')}</SortTh>
              <th className="px-4 py-5">{language === 'ar' ? 'إجراءات' : 'Actions'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {glSorted.map(entry => (
              // R35 round 3 (validator 2 N3): a display-only row (accountStatusOnly: a dated wallet move written for Finance > Account Status,
              // no balance changes) is shown muted with a 'display only' badge
              <tr key={entry.id} data-testid={entry.accountStatusOnly ? 'ledger-row-display-only' : undefined} data-display-only={entry.accountStatusOnly ? 'true' : undefined}
                className={entry.accountStatusOnly ? 'bg-slate-50/70 opacity-60 italic hover:opacity-80 transition-opacity' : 'hover:bg-slate-50/50 transition-colors'}>
                <td className="px-8 py-5 text-xs font-bold text-slate-500">
                  {/* R38 B11 (row 79): no "Invalid Date" for an older API entry without a date */}
                  {(() => { const dt = entry.date ? new Date(entry.date) : null; return dt && !Number.isNaN(dt.getTime()) ? dt.toLocaleDateString() : '-'; })()}
                </td>
                <td className="px-8 py-5">
                  <div className="font-black text-slate-800 text-sm">{plainText(entry.description)}</div>
                </td>
                <td className="px-8 py-5">
                  <div className="text-xs font-bold text-blue-600 uppercase" data-testid="ledger-payer">
                    {cnpOfRowR47.get(String(entry.id || ''))?.payer ?? (entry.fromAccount || entry.category || '-')}
                    {entry.fromGroup && Array.isArray(entry.fromGroup) && (
                      <div className="text-[9px] text-blue-500 font-medium mt-0.5">
                        {entry.fromGroup.slice(0, 2).join(', ')}
                        {entry.fromGroup.length > 2 && '...'}
                      </div>
                    )}
                  </div>
                </td>
                <td className="px-8 py-5">
                  <div className="text-xs font-bold text-emerald-600 uppercase" data-testid="ledger-receiver">
                    {cnpOfRowR47.get(String(entry.id || ''))?.receiver ?? (entry.toAccount || '-')}
                    {entry.toGroup && Array.isArray(entry.toGroup) && (
                      <div className="text-[9px] text-emerald-500 font-medium mt-0.5">
                        {entry.toGroup.slice(0, 2).join(', ')}
                        {entry.toGroup.length > 2 && '...'}
                      </div>
                    )}
                  </div>
                </td>
                <td className="px-8 py-5">
                  <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase border ${
                    entry.source === 'Manual' ? 'bg-blue-50 text-blue-600 border-blue-100' :
                    entry.source === 'Customer' ? 'bg-emerald-50 text-emerald-600 border-emerald-100' :
                    'bg-rose-50 text-rose-600 border-rose-100'
                  }`}>
                    <span data-testid="ledger-source-label">{glSourceLabel(entry.source)}</span>
                  </span>
                  {entry.reversedBy && <span data-testid="ledger-reversed-badge" className="ms-1 inline-block px-2 py-0.5 rounded text-[8px] font-black uppercase border bg-slate-100 text-slate-500 border-slate-300">{language === 'ar' ? 'معكوس' : 'Reversed'}</span>}
                  {entry.reversalOf && <span data-testid="ledger-reversal-badge" className="ms-1 inline-block px-2 py-0.5 rounded text-[8px] font-black uppercase border bg-amber-50 text-amber-700 border-amber-200">{language === 'ar' ? 'قيد عكسي' : 'Reversal'}</span>}
                  {entry.correctionOf && <span data-testid="ledger-correction-badge" className="ms-1 inline-block px-2 py-0.5 rounded text-[8px] font-black uppercase border bg-indigo-50 text-indigo-700 border-indigo-200">{language === 'ar' ? 'تصحيح' : 'Correction'}</span>}
                </td>
                <td className="px-8 py-5">
                  {/* R34 round 5 (validator 4, item 2): a TRANSFER (money moved between accounts, no cost) and a REFUND have their own badge */}
                  <span data-testid="ledger-type-badge" className={`px-2 py-0.5 rounded text-[8px] font-black uppercase border ${
                    entry.type === 'ADDITION' ? 'bg-emerald-50 text-emerald-600 border-emerald-100' :
                    entry.type === 'OPENING' ? 'bg-blue-50 text-blue-600 border-blue-100' :
                    entry.type === 'TRANSFER' ? 'bg-slate-100 text-slate-600 border-slate-200' :
                    entry.type === 'REFUND' ? 'bg-amber-50 text-amber-700 border-amber-100' :
                    entry.type === 'PAID_DIRECTLY' ? 'bg-violet-50 text-violet-700 border-violet-200' :
                    'bg-rose-50 text-rose-600 border-rose-100'
                  }`}>
                    {entry.type === 'PAID_DIRECTLY' ? (language === 'ar' ? 'مدفوع مباشرة - دون حساب للشركة' : 'PAID DIRECTLY - no company account') : entry.type === 'ADDITION' ? (language === 'ar' ? 'إضافة' : 'ADDITION') : entry.type === 'OPENING' ? (language === 'ar' ? 'رصيد افتتاحي' : 'OPENING') : entry.type === 'TRANSFER' ? (language === 'ar' ? 'تحويل' : 'TRANSFER') : entry.type === 'REFUND' ? (language === 'ar' ? 'استرداد' : 'REFUND') : (language === 'ar' ? 'تكلفة' : 'COST')}
                  </span>
                  {entry.accountStatusOnly && (
                    <span data-testid="ledger-display-only-badge" title={t('finance.ledger.displayOnlyHint')}
                      className="ms-1 inline-block whitespace-nowrap px-2 py-0.5 rounded text-[8px] font-black uppercase border border-dashed bg-white text-slate-400 border-slate-300 not-italic">
                      {t('finance.ledger.displayOnly')}
                    </span>
                  )}
                </td>
                {/* R47 WP3: Nature (Expense / Income; derived for older rows = muted) and CnP chips (derived ORDER chip in italics) */}
                {(() => { const c = cnpOfRowR47.get(String(entry.id || '')); return (<>
                <td className="px-6 py-5">
                  {c && c.counted && c.nature ? (
                    <span data-testid="ledger-nature-badge" data-nature={c.nature} data-derived={c.derived ? 'true' : 'false'} title={c.derived ? t('finance.ledger.natureDerived') : undefined}
                      className={`px-2 py-0.5 rounded text-[8px] font-black uppercase border ${c.nature === 'EXPENSE' ? 'bg-rose-50 text-rose-600 border-rose-100' : 'bg-emerald-50 text-emerald-600 border-emerald-100'} ${c.derived ? 'opacity-60 border-dashed' : ''}`}>
                      {natureLabelR47(c.nature)}
                    </span>
                  ) : <span className="text-xs text-slate-300">-</span>}
                </td>
                <td className="px-6 py-5" data-testid="ledger-cnp-cell">
                  {c && c.counted && (c.lines.length > 0 || c.unallocated > 0.004) ? (
                    <div className="flex flex-wrap gap-1 max-w-[16rem]">
                      {c.lines.map(l => (
                        <span key={String(l.cnpId)} data-testid="ledger-cnp-chip" data-cnp-id={String(l.cnpId)} data-derived={c.derived ? 'true' : 'false'}
                          data-locked={pickLockedR48(String(entry.id || ''), l) ? 'true' : 'false'}
                          className={`inline-block whitespace-nowrap px-2 py-0.5 rounded text-[9px] font-bold border bg-indigo-50 text-indigo-700 border-indigo-100 ${c.derived ? 'italic opacity-70' : ''}`}>
                          {pickLockedR48(String(entry.id || ''), l) ? <i className="fa-solid fa-lock text-[8px] me-1" aria-label={language === 'ar' ? 'مقفل: أين ذهبت الأموال' : 'locked: where the money went'} /> : null}
                          {cnpLineName(l)} {numOf(l.amount).toLocaleString()}{c.derived ? ` ${t('finance.ledger.cnpFromOrder')}` : ''}
                        </span>
                      ))}
                      {(() => {
                        // R48-D1: one Unallocated per kind when the lines use several kinds; one kind only = the R47 chip
                        const uk = unallocByKindR48(c.amount, c.lines);
                        if (hasR48LinesR48(c.lines)) return uk.map(u => (
                          <span key={u.kind || 'R47'} data-testid="ledger-cnp-unallocated" data-kind={u.kind || 'R47'} className="inline-block whitespace-nowrap px-2 py-0.5 rounded text-[9px] font-bold border border-dashed bg-white text-slate-400 border-slate-300">
                            {unallocLabelR48(u.kind)} {u.amount.toLocaleString()}
                          </span>));
                        return c.unallocated > 0.004 && c.lines.length > 0 ? (
                          <span data-testid="ledger-cnp-unallocated" className="inline-block whitespace-nowrap px-2 py-0.5 rounded text-[9px] font-bold border border-dashed bg-white text-slate-400 border-slate-300">
                            {t('finance.ledger.cnpUnallocated')} {c.unallocated.toLocaleString()}
                          </span>) : null;
                      })()}
                      {c.lines.length === 0 && docTagsR48(String(entry.id || ''), c.lines).length === 0 && <span data-testid="ledger-cnp-empty" className="text-xs text-slate-300">-</span>}
                      {/* R48 release 2: the row's other tags (from the document = locked, derived for an older row) */}
                      <CnpTagChips tags={docTagsR48(String(entry.id || ''), c.lines)} testId="ledger-cnp-tag" />
                    </div>
                  ) : c && c.counted && docTagsR48(String(entry.id || ''), c.lines).length ? (
                    <div className="flex flex-wrap gap-1 max-w-[16rem]"><CnpTagChips tags={docTagsR48(String(entry.id || ''), c.lines)} testId="ledger-cnp-tag" /></div>
                  ) : <span data-testid="ledger-cnp-empty" className="text-xs text-slate-300">-</span>}
                </td>
                </>); })()}
                <td className="px-8 py-5 text-end font-black text-slate-800 text-sm">
                  {numOf(entry.amount).toLocaleString()} {language === 'ar' ? 'ج.م' : 'L.E.'}{/* odd-tax fix: an object amount printed "[object Object]" */}
                </td>
                <td className="px-8 py-5 text-xs font-bold text-slate-500">
                  {entry.user}
                </td>
                <td className="px-4 py-5 whitespace-nowrap">
                  {/* R36 batch B2 (GAP E1): Reverse / Correct only on a manual entry (shape rule, shared/ledgerCorrection.js) for finance / management / admin.
                      v1.0001292 (FB823 step 5): and only on a server ledger entry; a row this screen builds itself (cust_ / supp_) never gets them. */}
                  {canFixLedger && entry.directReverseId && (
                    <div className="flex gap-1">
                      <button data-testid={`ledger-reverse-${entry.id}`} onClick={() => openFix({ ...entry, id: entry.directReverseId }, 'reverse')} className="px-2 py-1 rounded-lg text-[9px] font-black uppercase border bg-rose-50 text-rose-600 border-rose-200 hover:bg-rose-100">{language === 'ar' ? 'عكس القيد' : 'Reverse'}</button>
                    </div>
                  )}
                  {canFixLedger && entry.isLedgerEntry === true && !ledgerReverseRefusal(entry) && (
                    <div className="flex gap-1">
                      <button data-testid={`ledger-reverse-${entry.id}`} onClick={() => openFix(entry, 'reverse')} className="px-2 py-1 rounded-lg text-[9px] font-black uppercase border bg-rose-50 text-rose-600 border-rose-200 hover:bg-rose-100">{language === 'ar' ? 'عكس القيد' : 'Reverse'}</button>
                      <button data-testid={`ledger-correct-${entry.id}`} onClick={() => openFix(entry, 'correct')} className="px-2 py-1 rounded-lg text-[9px] font-black uppercase border bg-indigo-50 text-indigo-600 border-indigo-200 hover:bg-indigo-100">{language === 'ar' ? 'تصحيح' : 'Correct'}</button>
                    </div>
                  )}
                  {/* R47 WP3 (3.2 / 3.3): Edit CnP on a company money event's ledger row, finance / management / admin */}
                  {canFixLedger && (() => {
                    // R48 release 2: Edit CnP on every row that carries CnP and has its own ledger row (the server's tags say which;
                    // customer / supplier entry rows included); without the tags, the R47 rule
                    const c = cnpOfRowR47.get(String(entry.id || ''));
                    const tg = cnpTagsR48 ? cnpTagsR48[String(entry.id || '')] : undefined;
                    const editId = cnpTagsR48 ? (c && c.counted && tg ? tg.editId : null) : (c ? c.editId : null);
                    // round 2: a voided payment row and its void row show their tags but are not edited here (the server refuses): the
                    // Edit button stays, disabled, with the reason
                    if (c && c.counted && !editId && tg && /^(vpay|void|voidg)_/.test(String(tg.eventId || ''))) {
                      const why = language === 'ar' ? 'دفعة ملغاة: الدفعة الملغاة وإلغاؤها يحتفظان بتحليل الدفعة ولا يُعدَّلان هنا. سجّل الدفعة من جديد لتعطيها بنوداً جديدة.' : 'Voided payment: a voided payment and its void keep the analysis of the payment and are not edited here. Record the payment again to give it new lines.';
                      return (
                        <div className="flex flex-col gap-0.5 mt-1 max-w-[9rem]">
                          <button type="button" disabled aria-disabled="true" data-testid="ledger-cnp-edit-off" title={why} aria-label={`${t('finance.ledger.editCnp')}: ${why}`}
                            className="px-2 py-1 rounded-lg text-[9px] font-black uppercase border bg-slate-50 text-slate-400 border-slate-200 cursor-not-allowed">{t('finance.ledger.editCnp')}</button>
                          <span data-testid="ledger-cnp-edit-off-reason" className="text-[8px] leading-tight text-slate-400 whitespace-normal">{language === 'ar' ? 'دفعة ملغاة: البنود ثابتة' : 'Voided payment: CnP is fixed'}</span>
                        </div>);
                    }
                    return c && editId ? (
                    <div className="flex gap-1 mt-1">
                      <button data-testid="ledger-cnp-edit" data-ledger-id={editId} onClick={() => setCnpEditR47({ ledgerId: editId, amount: c.amount, description: plainText(entry.description) || '', nature: c.nature, lines: tg ? tg.lines : c.lines, derived: c.derived, tags: tg ? tg.tags : [], locked: tg ? tg.locked : [] })}
                        className="px-2 py-1 rounded-lg text-[9px] font-black uppercase border bg-violet-50 text-violet-700 border-violet-200 hover:bg-violet-100">{t('finance.ledger.editCnp')}</button>
                    </div>
                  ) : null; })()}
                </td>
              </tr>
            ))}
            {glFiltered.length === 0 && (
              <tr>
                <td colSpan={11} data-testid="gl-no-records" className="px-8 py-20 text-center text-slate-300 italic font-black uppercase tracking-widest text-xs">
                  {t("finance.ledger.noRecords")}
                </td>
              </tr>
            )}
          </tbody>
        </table></div>
      </div>

      {/* R36 batch B2 (GAP E1): Reverse / Correct dialog. Reverse writes the opposite entry (type flipped, From and To swapped); Correct also
          writes the new entry typed below. Both are dated today and linked to the original; a reason is required. */}
      {fixRow && (
        <div data-testid="ledger-fix-modal" className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[210] flex items-center justify-center p-4" dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-xl p-8 border border-slate-100 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-black text-slate-800 mb-1">{fixMode === 'reverse' ? (language === 'ar' ? 'عكس القيد' : 'Reverse entry') : (language === 'ar' ? 'تصحيح القيد' : 'Correct entry')}</h3>
            <p className="text-[11px] font-bold text-slate-500 mb-4">
              {language === 'ar'
                ? `القيد الأصلي: ${fixRow.description || fixRow.id} - ${Number(fixRow.amount).toLocaleString()} ج.م (${fixRow.fromAccount || '-'} ← ${fixRow.toAccount || '-'}). يبقى القيد الأصلي ويُكتب قيد عكسي بتاريخ اليوم${fixMode === 'correct' ? ' ثم القيد الصحيح' : ''}.`
                : `Original: ${fixRow.description || fixRow.id} - ${Number(fixRow.amount).toLocaleString()} L.E. (${fixRow.fromAccount || '-'} -> ${fixRow.toAccount || '-'}). The original stays; an opposite entry dated today is written${fixMode === 'correct' ? ', then the corrected entry' : ''}.`}
            </p>
            {fixError && <div data-testid="ledger-fix-error" className="mb-4 p-3 bg-rose-50 text-rose-600 rounded-xl text-xs font-bold border border-rose-100">{fixError}</div>}
            {fixMode === 'correct' && (
              <div className="space-y-3 mb-4">
                <input data-testid="ledger-fix-amount" type="number" value={fixAmount} onChange={e => setFixAmount(e.target.value)} placeholder={language === 'ar' ? 'المبلغ' : 'Amount'} className="w-full p-3 border rounded-xl text-sm font-bold" />
                <input data-testid="ledger-fix-description" value={fixDesc} onChange={e => setFixDesc(e.target.value)} placeholder={language === 'ar' ? 'البيان' : 'Description'} className="w-full p-3 border rounded-xl text-sm font-bold" />
                <AccountMovePicker label={language === 'ar' ? 'من حساب' : 'From account'} value={fixFromAcc} onChange={setFixFromAcc} accounts={fixAccounts} testId="ledger-fix-from" />
                <AccountMovePicker label={language === 'ar' ? 'إلى حساب' : 'To account'} value={fixToAcc} onChange={setFixToAcc} accounts={fixAccounts} testId="ledger-fix-to" />
                {fixFromAcc && fixToAcc && (
                  <div data-testid="ledger-fix-effect" className={`p-3 rounded-xl text-[11px] font-bold border ${fixPlan.ok ? 'bg-blue-50 text-blue-800 border-blue-100' : 'bg-rose-50 text-rose-700 border-rose-100'}`}>
                    {fixPlan.ok ? (language === 'ar' ? fixPlan.effect!.ar : fixPlan.effect!.en) : (language === 'ar' ? fixPlan.refusal!.ar : fixPlan.refusal!.en)}
                  </div>
                )}
              </div>
            )}
            <label className="text-[10px] font-black text-slate-500 uppercase">{language === 'ar' ? 'السبب (إلزامي)' : 'Reason (required)'}</label>
            <textarea data-testid="ledger-fix-reason" value={fixReason} onChange={e => setFixReason(e.target.value)} className="w-full p-3 border rounded-xl text-sm font-bold h-20 mb-4" />
            <div className="flex gap-3">
              <button data-testid="ledger-fix-cancel" onClick={() => setFixRow(null)} className="flex-1 py-3 rounded-xl text-[10px] font-black uppercase border bg-white text-slate-500">{language === 'ar' ? 'إلغاء' : 'Cancel'}</button>
              <button data-testid="ledger-fix-confirm" disabled={fixBusy} onClick={submitFix} className="flex-[2] py-3 rounded-xl text-[10px] font-black uppercase bg-rose-600 text-white disabled:opacity-50">{fixMode === 'reverse' ? (language === 'ar' ? 'تأكيد العكس' : 'Confirm reverse') : (language === 'ar' ? 'تأكيد التصحيح' : 'Confirm correction')}</button>
            </div>
          </div>
        </div>
      )}
      {/* R46 (user order 2026-12-05): Add entry lists ALL accounts (cash boxes and banks, customers with their general wallet,
          project wallets and POs, suppliers, other ledger accounts) and books each pair through its own action (shared/accountMoves.js). */}
      {/* R47 (design 3.2, D4): Add entry opens the new popup (payer, receiver, Expense / Income, CnP lines); AccountMoveModal keeps
          its transfer and wallet modes elsewhere */}
      {showAddModal && (
        <LedgerEntryModal customers={customers || []} orders={orders || []} suppliers={suppliers || []} ledgerAccounts={ledgerAccounts || []}
          onClose={() => setShowAddModal(false)} onDone={() => { setCnpReloadR47(x => x + 1); onRefresh(); }} />
      )}
      {cnpEditR47 && (
        <CnpEntryEditModal ledgerId={cnpEditR47.ledgerId} amount={cnpEditR47.amount} description={cnpEditR47.description} nature={cnpEditR47.nature}
          lines={cnpEditR47.lines} derived={cnpEditR47.derived} accounts={[...cnpAccountsR47, ...cnpValuesR48]} tags={cnpEditR47.tags || []} locked={cnpEditR47.locked || []}
          onClose={() => setCnpEditR47(null)} onDone={() => onRefresh()} />
      )}
    </div>
  );
};

// The Finance tabs, in display order, listed in the side bar dropdown under Finance Operations (App.tsx).
export const FINANCE_TABS = ['orders', 'stock_orders', 'history', 'blacklist_hold', 'tax_clearances', 'supplier_reporting', 'ledger', 'contracts', 'blanket_history', 'customer_wallets', 'project_wallets', 'initial_balances', 'financial_position', 'account_status', 'treasury_bank', 'cnp'] as const;
// The tabs this user sees: CnP for finance / management / admin only (R47 WP3); Initial Balances unless the admin hid it (R50).
export const visibleFinanceTabs = (roles: string[], settings: any): FinanceTab[] =>
  FINANCE_TABS.filter(tab => tab !== 'cnp' || (roles || []).some(r => ['finance', 'management', 'admin'].includes(r)))
    .filter(tab => tab !== 'initial_balances' || settings?.showFinanceOpeningTab !== false);

const FinanceModuleInner: React.FC<FinanceModuleProps> = ({ config, refreshKey, currentUser, dashboardFilter, onClearDashboardFilter, onBackToPlan, requestedTab, onTabChange }) => {
  const { list: maListInnerR39 } = useMoneyAccounts(); // R39: names of the cash boxes / banks (operations log, payment history, receipt)
  const { t, language } = useLanguage();
  const [activeTab, setActiveTab] = useState<FinanceTab>(requestedTab?.tab || 'orders');
  useEffect(() => { if (requestedTab) setActiveTab(requestedTab.tab); }, [requestedTab?.tab, requestedTab?.n]);
  useEffect(() => { onTabChange?.(activeTab); }, [activeTab]);
  // R50: the admin may hide Initial Balances (Settings showFinanceOpeningTab); an open tab then goes back to Orders
  useEffect(() => { if (activeTab === 'initial_balances' && (config.settings as any)?.showFinanceOpeningTab === false) setActiveTab('orders'); }, [activeTab, (config.settings as any)?.showFinanceOpeningTab]);
  // R47 WP3 (design 3.5): the CnP positions tab is for finance / management / admin only
  const canSeeCnpR47 = (((currentUser as any)?.roles || []) as string[]).some(r => ['finance', 'management', 'admin'].includes(r));
  const fs = useTableSort();
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<any[]>([]);
  const [supplierPayments, setSupplierPayments] = useState<any[]>([]);
  const [contracts, setContracts] = useState<any[]>([]);
  // UI 1331ui: the latest date-time of every CnP value (account, customer, supplier, order, cash box...) found in the rows this screen
  // has already loaded (orders, ledger, supplier payments), tagged with the same shared rule the server uses; shown as "Last movement" on
  // Finance > CnP positions. Display only: nothing is written and no figure changes.
  const cnpLastMoveUi1331 = useMemo(() => {
    const best = new Map<string, { ms: number; raw: string }>();
    try {
      const db: any = { orders, customers, suppliers, ledger: ledgerEntries, supplierPayments, ...(maListInnerR39 ? { moneyAccounts: maListInnerR39 } : {}) };
      const ctx = dimContext(db);
      computeOperationsLog(db, {}).forEach((ev: any) => {
        if (!ev || (ev.direction !== 'in' && ev.direction !== 'out')) return;
        const raw = String(ev.date || ''); const ms = Date.parse(raw);
        if (!raw || !Number.isFinite(ms)) return;
        let tags: any[] = [];
        try { tags = tagsOfEvent(ev, cnpRowOfEvent(ev, ctx), ctx).tags || []; } catch { /* an event the rule cannot tag is skipped */ }
        tags.forEach((x: any) => { if (!x || !x.id) return; const o = best.get(String(x.id)); if (!o || ms > o.ms) best.set(String(x.id), { ms, raw }); });
      });
    } catch { /* no last movement shown */ }
    const out: Record<string, string> = {};
    best.forEach((v, k) => { out[k] = v.raw; });
    return out;
  }, [orders, customers, suppliers, ledgerEntries, supplierPayments, maListInnerR39]);
  const [contractSearch, setContractSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [blacklistSearch, setBlacklistSearch] = useState('');
  const [historySearch, setHistorySearch] = useState('');
  // R36 item F: type filter and date range of the financial operations log
  const [historyType, setHistoryType] = useState('');
  // R36 item C: dated customer / supplier statement window
  const [stmtTarget, setStmtTarget] = useState<{ kind: 'customer' | 'supplier'; id: string; name: string } | null>(null);
  const [historyFrom, setHistoryFrom] = useState('');
  const [historyTo, setHistoryTo] = useState('');
  const [blanketHistorySearch, setBlanketHistorySearch] = useState('');
  const [projectWalletSearch, setProjectWalletSearch] = useState('');
  // Finance > Project Wallets: true = the project is opened to its full card (every project starts as its short line, t272)
  const [pwOpenProjects, setPwOpenProjects] = useState<Record<string, boolean>>({});
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' }>({ key: 'orderDate', direction: 'desc' });
  // v1.0001247: the History tab's 'Sort by' selection has its own state (it shared sortConfig with the Orders tab headers)
  const [historySort, setHistorySort] = useState<{ key: string, direction: 'asc' | 'desc' }>({ key: 'timestamp', direction: 'desc' });
  // Finance > Transaction History: every entry starts as one short line (t272); the switch or a click opens its full card. historyView is what the
  // view switch set (Compact / Expand All); historyOpenIds holds the entries opened or closed one by one since then.
  const [historyView, setHistoryView] = useState<'compact' | 'expanded'>('compact');
  const [historyOpenIds, setHistoryOpenIds] = useState<Record<string, boolean>>({});
  const setHistoryEntryOpen = (id: string, open: boolean) => setHistoryOpenIds(prev => {
    const next = { ...prev };
    if (open === (historyView === 'expanded')) delete next[id]; else next[id] = open;
    return next;
  });
  const setHistoryRowsLevel = (level: 1 | 2 | 3) => { setHistoryView(level === 1 ? 'compact' : 'expanded'); setHistoryOpenIds({}); };
  const historyRowsLevel = (): 0 | 1 | 2 | 3 => Object.keys(historyOpenIds).length > 0 ? 0 : historyView === 'compact' ? 1 : 3;
  const [columnOrder, setColumnOrder] = useState<string[]>(['context', 'date', 'currency', 'revenue', 'markup', 'status', 'actions']);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const [rasterizedLogo, setRasterizedLogo] = useState<string>('');

  // Pre-rasterize SVG logo to PNG for html2canvas compatibility
  useEffect(() => {
    if (config.settings.companyLogo) {
      rasterizeLogo(config.settings.companyLogo).then(setRasterizedLogo);
    }
  }, [config.settings.companyLogo]);

  const handleSort = (key: string) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'desc' ? 'asc' : 'desc'
    }));
  };

  const handleDragStart = (e: React.DragEvent, col: string) => {
    e.dataTransfer.setData('col', col);
  };

  const handleDragOver = (e: React.DragEvent, col: string) => {
    e.preventDefault();
    setDragOverCol(col);
  };

  const handleDrop = (e: React.DragEvent, targetCol: string) => {
    e.preventDefault();
    const sourceCol = e.dataTransfer.getData('col');
    if (sourceCol === targetCol) return;
    setColumnOrder(prev => {
      const newOrder = [...prev];
      const srcIdx = newOrder.indexOf(sourceCol);
      const tgtIdx = newOrder.indexOf(targetCol);
      newOrder.splice(srcIdx, 1);
      newOrder.splice(tgtIdx, 0, sourceCol);
      return newOrder;
    });
    setDragOverCol(null);
  };

  // R46: Move wallet money (customer wallet -> its PO or project) and the all-accounts money movement of Treasury & Bank
  const [moveModal, setMoveModal] = useState<null | { mode: 'transfer' | 'wallet'; customerId?: string; orderId?: string }>(null);
  const [decisionModal, setDecisionModal] = useState<{
    type: 'orderHold' | 'orderReject' | 'customerHold' | 'supplierBlacklist' | 'marginRelease' | 'billing' | 'payment' | 'cancelInvoice' | 'correctInvoice' | 'cancelPayment' | 'revertToSourcing';
    entityId: string;
    entityName: string;
    currentValue?: boolean;
    extraData?: any;
  } | null>(null);
  // v1.0001347 (ERP-USDWALLET-OBS O3 / closed window): one number per opening of the decision window (a new order, another window type,
  // or closing it gives a new number). A save that waited for its fresh reads goes on only while the same window is still open: before,
  // a late refusal for order A cleared the tick and amount of order B's window and showed A's reason there, and a payment clicked
  // before the window was closed was still sent after the read answered.
  const payWinSeq = React.useRef(0);
  useEffect(() => { payWinSeq.current += 1; }, [decisionModal ? decisionModal.type : null, decisionModal ? decisionModal.entityId : null]);

  const [comment, setComment] = useState('');
  // R36 item E2: the payment roles (server gate of cancel-payment: finance; admin and management are always allowed)
  const canVoidPayments = ((currentUser?.roles || []) as string[]).some(r => ['finance', 'admin', 'management'].includes(r));
  // R36 batch B2 (GAP E3): supplier payment correction dialog
  // R39: the correction (a refund from the supplier) names the cash box / bank the money came back into; default: the account the
  // corrected payment was paid from (moneyAccount), required like every money form.
  const [supCorr, setSupCorr] = useState<{ pay: any; amount: string; reason: string; error: string | null; busy: boolean; moneyAccount?: string } | null>(null);
  const submitSupCorr = async () => {
    if (!supCorr) return;
    if (!supCorr.reason.trim()) { setSupCorr({ ...supCorr, error: language === 'ar' ? 'سبب تصحيح دفعة المورد إلزامي' : 'A reason is required' }); return; }
    const maSC = supCorr.moneyAccount !== undefined ? supCorr.moneyAccount : (supCorr.pay && supCorr.pay.moneyAccount) || '';
    if (!maSC) { setSupCorr({ ...supCorr, error: moneyAccountMissingText(language === 'ar') }); return; }
    setSupCorr({ ...supCorr, busy: true, error: null });
    try {
      await dataService.correctSupplierPayment(supCorr.pay.supplierId, supCorr.pay.id, parseFloat(supCorr.amount), supCorr.reason.trim(), maSC);
      setSupCorr(null);
      await loadSupplierLedger(selectedSupplierIds);
      await fetchData();
    } catch (e: any) {
      setSupCorr(prev => prev ? { ...prev, busy: false, error: (language === 'ar' && e && e.errorAr) ? e.errorAr : correctionText(e.message || 'Failed', language) } : prev);
    }
  };
  const [paymentAmount, setPaymentAmount] = useState<string>('');
  const [dispatchReceiptInputs, setDispatchReceiptInputs] = useState<Record<string, string>>({});
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<string, boolean>>({});
  const [expandedProjectHistoryIds, setExpandedProjectHistoryIds] = useState<Set<string>>(new Set());
  const [costSheetModalData, setCostSheetModalData] = useState<{ fileName: string; fileData: string; orderTitle: string } | null>(null);
  const [costSheetActiveSheetIndex, setCostSheetActiveSheetIndex] = useState<number>(0);

  // Orders Tab KPI Card Filter State - default is leftmost card (Committed Gross PO)
  type OrderMetricFilter = 'gross_revenue' | 'paid' | 'customer_ar' | 'wip' | 'supplier_ap' | 'customer_advances' | 'net_vat' | 'variance';
  const [orderMetricFilter, setOrderMetricFilter] = useState<OrderMetricFilter>('gross_revenue');
  const [orderListScope, setOrderListScope] = useState<'active' | 'fulfilled'>('active'); // R38 B11 (row 43)
  useEffect(() => { if (dashboardFilter?.poKeys) setSupplierPoViewMode('orders'); }, [dashboardFilter]); // the tab itself is asked for by App.tsx, as a pick in the side menu
  const dashboardIds = useMemo(() => dashboardFilter && !dashboardFilter.poKeys ? new Set(dashboardFilter.orderIds) : null, [dashboardFilter]);
  const dashboardPoKeys = useMemo(() => dashboardFilter && dashboardFilter.poKeys ? new Set(dashboardFilter.poKeys) : null, [dashboardFilter]);

  const toggleOrderExpand = (orderId: string) => {
    setExpandedOrderIds(prev => ({
      ...prev,
      [orderId]: !prev[orderId]
    }));
  };
  // Finance > Orders levels: 1 compact row (the default, t272) -> click -> 2 the full row -> click -> 3 the
  // opened order panel. fullRows is what the view switch set for the list; detailOrderIds holds the rows opened or folded one by one
  // since then. An order whose panel is open (expandedOrderIds) always shows the full row.
  const [fullRows, setFullRows] = useState<{ orders: boolean; stock: boolean }>({ orders: false, stock: false });
  const [detailOrderIds, setDetailOrderIds] = useState<Record<string, boolean>>({});
  const isFullRow = (id: string) => detailOrderIds[id] ?? fullRows.orders;
  const isFullStockRow = (id: string) => detailOrderIds[id] ?? fullRows.stock;
  const showOrderDetail = (orderId: string) => setDetailOrderIds(prev => ({ ...prev, [orderId]: true }));
  const backToCompactRow = (orderId: string) => {
    setDetailOrderIds(prev => ({ ...prev, [orderId]: false }));
    setExpandedOrderIds(prev => ({ ...prev, [orderId]: false }));
  };
  // The "⋯" menu of a row: the less used actions of an order (Use wallet, Gov, Hold, Reject), a blanket card (Use wallet per order) and a
  // customer (Move wallet money, Statement). Placed with position: fixed next to
  // its button so the table's scroll box does not clip it; it closes on a click outside it, on Escape, when its button is scrolled away from it, on resize and
  // when the keyboard leaves it.
  const [actionsMenu, setActionsMenu] = useState<{ id: string; style: React.CSSProperties; button: HTMLElement; at: string } | null>(null);
  const placeOf = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return `${Math.round(r.left)},${Math.round(r.top)}`; };
  const toggleActionsMenu = (menuId: string, button: HTMLElement) => {
    if (actionsMenu?.id === menuId) { setActionsMenu(null); return; }
    const r = button.getBoundingClientRect();
    const width = 224;
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, r.right - width));
    const style: React.CSSProperties = r.bottom + 220 > window.innerHeight
      ? { position: 'fixed', left, bottom: window.innerHeight - r.top + 4, width, maxHeight: Math.max(120, r.top - 12), overflowY: 'auto' }
      : { position: 'fixed', left, top: r.bottom + 4, width, maxHeight: window.innerHeight - r.bottom - 12, overflowY: 'auto' };
    setActionsMenu({ id: menuId, style, button, at: placeOf(button) });
  };
  useEffect(() => {
    if (!actionsMenu) return;
    const onDown = (e: MouseEvent) => { if (!(e.target as HTMLElement)?.closest?.('[data-actions-menu]')) setActionsMenu(null); };
    const close = () => setActionsMenu(null);
    const onScroll = () => { if (placeOf(actionsMenu.button) !== actionsMenu.at) setActionsMenu(null); };
    const onFocus = (e: FocusEvent) => { if (!(e.target as HTMLElement)?.closest?.('[data-actions-menu]')) setActionsMenu(null); };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const button = document.activeElement?.closest('[data-actions-menu]')?.querySelector('button');
      setActionsMenu(null);
      button?.focus();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('focusin', onFocus);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [actionsMenu]);
  const actionsMenuItem = 'w-full flex items-center gap-2.5 px-3 py-2 text-[12px] font-semibold text-start transition-colors';
  const renderActionsMenu = (menuId: string, testid: string, items: React.ReactNode) => {
    const isAr = language === 'ar';
    const isMenuOpen = actionsMenu?.id === menuId;
    return (
      <div className="shrink-0" data-actions-menu onClick={e => e.stopPropagation()}>
        <button
          type="button"
          data-testid={testid}
          onClick={(e) => toggleActionsMenu(menuId, e.currentTarget)}
          className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${isMenuOpen ? 'bg-slate-800 text-white border-slate-800' : 'bg-white text-slate-500 border-slate-200 hover:bg-slate-100'}`}
          title={isAr ? 'إجراءات أخرى' : 'More actions'}
          aria-label={isAr ? 'إجراءات أخرى' : 'More actions'}
          aria-expanded={isMenuOpen}
        >
          <i className="fa-solid fa-ellipsis text-xs"></i>
        </button>
        {isMenuOpen && (
          <div style={actionsMenu!.style} className="z-[55] bg-white border border-slate-200 rounded-xl shadow-xl py-1 normal-case tracking-normal" dir={isAr ? 'rtl' : 'ltr'} data-testid={testid.replace('more-actions', 'more-actions-menu')}>
            {items}
          </div>
        )}
      </div>
    );
  };

  const toggleProjectHistory = (groupId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setExpandedProjectHistoryIds(prev => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  };

  // Finance > Orders view switch: set every row (and blanket card) to one level at once.
  // 1 = compact rows, 2 = full rows without the opened panel, 3 = Expand All (full rows + opened panels, as the old button did).
  const setOrderRowsLevel = (level: 1 | 2 | 3) => {
    setDetailOrderIds({});
    setFullRows(prev => ({ ...prev, orders: level >= 2 }));
    if (level < 3) setExpandedOrderIds({});
    if (level === 1) setExpandedProjectHistoryIds(new Set());
    if (level < 3) return;
    const ordersInView = activeTab === 'orders' ? metricFilteredOrders : filteredOrders;
    const keys: Record<string, boolean> = {};
    ordersInView.forEach(o => { keys[o.id] = true; });
    groupedFinanceOrderItems.forEach(item => {
      if (item.type === 'blanket_project_group') keys[item.groupId] = true;
    });
    setExpandedOrderIds(keys);
  };
  // The level every row is at now (highlighted in the switch); 0 when the rows are at different levels.
  const orderRowsLevel = (): 0 | 1 | 2 | 3 => {
    const keys = groupedFinanceOrderItems.map(item => item.type === 'blanket_project_group' ? item.groupId : item.order.id);
    if (keys.length === 0) return 0;
    if (keys.every(k => expandedOrderIds[k])) return 3;
    if (keys.every(k => expandedOrderIds[k] || isFullRow(k))) return 2;
    if (keys.every(k => !expandedOrderIds[k] && !isFullRow(k) && !expandedProjectHistoryIds.has(k))) return 1;
    return 0;
  };

  // Finance > Stock Orders: the same three levels and view switch as Orders. 1 compact row (default) -> 2 the full row ->
  // 3 the opened line items. Uses detailOrderIds / expandedOrderIds keyed by the stock order id; only the listed stock orders change.
  const setStockRowsLevel = (level: 1 | 2 | 3) => {
    const ids = filteredStockOrders.map(o => o.id);
    const setAll = (value: boolean) => (prev: Record<string, boolean>) => {
      const next = { ...prev };
      ids.forEach(id => { next[id] = value; });
      return next;
    };
    setExpandedOrderIds(setAll(level === 3));
    setDetailOrderIds(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(id))));
    setFullRows(prev => ({ ...prev, stock: level >= 2 }));
  };
  const stockRowsLevel = (): 0 | 1 | 2 | 3 => {
    const ids = filteredStockOrders.map(o => o.id);
    if (ids.length === 0) return 0;
    if (ids.every(id => expandedOrderIds[id])) return 3;
    if (ids.every(id => expandedOrderIds[id] || isFullStockRow(id))) return 2;
    if (ids.every(id => !expandedOrderIds[id] && !isFullStockRow(id))) return 1;
    return 0;
  };

  // The view switch next to the search box: Compact · Full rows · Expand All on Orders and Stock Orders (it replaced the
  // Expand All / Collapse All button), Compact · Expand All on Transaction History (an entry has two levels).
  // "Expand All" keeps its name: scripts/fb3610/ui.py and scripts/fb4100/check.py click a button with that text.
  const renderRowsLevelSwitch = () => {
    const isAr = language === 'ar';
    let level: 0 | 1 | 2 | 3;
    let setLevel: (lv: 1 | 2 | 3) => void;
    let shown: (1 | 2 | 3)[] = [1, 2, 3];
    if (activeTab === 'orders' && metricFilteredOrders.length > 0) { level = orderRowsLevel(); setLevel = setOrderRowsLevel; }
    else if (activeTab === 'stock_orders' && filteredStockOrders.length > 0) { level = stockRowsLevel(); setLevel = setStockRowsLevel; }
    else if (activeTab === 'history') { level = historyRowsLevel(); setLevel = setHistoryRowsLevel; shown = [1, 3]; }
    else return null;
    const isHistory = activeTab === 'history';
    const options: { lv: 1 | 2 | 3; icon: string; label: string; title: string }[] = ([
      { lv: 1, icon: 'fa-bars', label: isAr ? 'مختصر' : 'Compact', title: isHistory ? (isAr ? 'عرض كل العمليات كسطور مختصرة' : 'Show every entry as a short line') : (isAr ? 'عرض كل الطلبات كسطور مختصرة' : 'Show every order as a compact row') },
      { lv: 2, icon: 'fa-list', label: isAr ? 'السطور كاملة' : 'Full rows', title: isAr ? 'عرض السطر الكامل لكل الطلبات بدون التفاصيل المفتوحة' : 'Show every order as its full row, without the opened details' },
      { lv: 3, icon: 'fa-expand', label: isAr ? 'توسيع الكل' : 'Expand All', title: isHistory ? (isAr ? 'فتح كل العمليات بكل التفاصيل' : 'Open every entry with all its details') : (isAr ? 'فتح كل الطلبات بكل التفاصيل' : 'Open every order with all its details') },
    ] as { lv: 1 | 2 | 3; icon: string; label: string; title: string }[]).filter(op => shown.includes(op.lv));
    return (
      <div className="inline-flex flex-wrap max-w-full p-1 bg-white border-2 border-slate-100 rounded-2xl shadow-sm sm:shrink-0" role="group" data-testid="finance-rows-level">
        {options.map(op => (
          <button
            key={op.lv}
            type="button"
            data-testid={`finance-rows-level-${op.lv}`}
            onClick={() => setLevel(op.lv)}
            title={op.title}
            aria-pressed={level === op.lv}
            className={`px-3 py-2 rounded-xl text-[12px] font-semibold flex items-center gap-1.5 whitespace-nowrap transition-all ${level === op.lv ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-500 hover:text-blue-600'}`}
          >
            <i className={`fa-solid ${op.icon} text-[11px]`}></i>
            <span>{op.label}</span>
          </button>
        ))}
      </div>
    );
  };

  // Finance > Customer Accounts & Wallets: one search box, shown in both views (All Customer Accounts, Blanket Settlements)
  const renderCustomerSearch = () => (
    <div className="relative w-full md:w-96">
      <input
        type="text"
        data-testid="customer-accounts-search"
        placeholder={language === 'ar' ? 'ابحث باسم العميل، البريد، المشروع...' : "Search customer name, email, project..."}
        className="w-full px-5 py-3 pl-12 bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold transition-all shadow-sm text-xs"
        value={customerAccountSearch}
        onChange={e => setCustomerAccountSearch(e.target.value)}
      />
      <i className="fa-solid fa-magnifying-glass absolute left-4 top-1/2 -translate-y-1/2 text-slate-300"></i>
    </div>
  );

  // Supplier Payments state
  const [selectedSupplierIds, setSelectedSupplierIds] = useState<string[]>(['all']);
  const [showSupplierDropdown, setShowSupplierDropdown] = useState(false);
  const [supplierLedger, setSupplierLedger] = useState<any>(null);
  const [spAmount, setSpAmount] = useState('');
  const [spMemo, setSpMemo] = useState('');
  const [spInvoices, setSpInvoices] = useState<PaymentLines>(undefined); // t260: the supplier invoices the payment covers (undefined: none chosen, null: not right yet)
  const [spPoInvoices, setSpPoInvoices] = useState<PaymentLines>(undefined);
  const [spDate, setSpDate] = useState(new Date().toISOString().split('T')[0]);
  const [spMoneyAccount, setSpMoneyAccount] = useState(''); // R36 B3: paid from this cash box / bank (quick supplier payment)
  const [spPoMoneyAccount, setSpPoMoneyAccount] = useState(''); // R36 B3: the same for the supplier PO payment window
  const [spLoading, setSpLoading] = useState(false);
  const [spError, setSpError] = useState<string | null>(null);
  const [expandedPaymentId, setExpandedPaymentId] = useState<string | null>(null);

  const generatePaymentRef = () => {
    const now = new Date();
    const dateStr = now.toISOString().split('T')[0].replace(/-/g, '');
    const rand = Math.random().toString(36).substring(2, 6).toUpperCase();
    return `PAY-${dateStr}-${rand}`;
  };

  // Customer Accounts & Advance Prepayment State
  const [useCustomerWallet, setUseCustomerWallet] = useState(false);
  const [payMoneyAccount, setPayMoneyAccount] = useState(''); // R36 B3: the cash box / bank the order payment came into
  // usdwfix: what a tick of Apply from Wallet was given under (order, currency, rate, customer, project) and the amount it filled;
  // a note when the screen switched a stale tick off.
  const [walletTickSnap, setWalletTickSnap] = useState<{ key: string; foreign: boolean; filled: string; credit: number; full: boolean } | null>(null); // usdwfix2: credit = order-currency credit the tick was given on; full = given on Account Status figures (not the B7 stand-in)
  const [walletTickNote, setWalletTickNote] = useState<string | null>(null);
  const [customerViewMode, setCustomerViewMode] = useState<'all_accounts' | 'blanket_settlements'>('all_accounts');
  const [customerAccountSearch, setCustomerAccountSearch] = useState('');
  const [advanceModalCustomer, setAdvanceModalCustomer] = useState<{ id: string; name: string; walletBalance?: number; walletBalances?: Record<string, number> } | null>(null);
  const [advanceAmount, setAdvanceAmount] = useState('');
  const [advanceMemo, setAdvanceMemo] = useState('');
  const [advanceDate, setAdvanceDate] = useState(new Date().toISOString().split('T')[0]);
  const [advanceMoneyAccount, setAdvanceMoneyAccount] = useState(''); // R36 B3: received into this cash box / bank
  const [advanceProject, setAdvanceProject] = useState('');
  const [advanceLoading, setAdvanceLoading] = useState(false);
  const [expandedCustomerIds, setExpandedCustomerIds] = useState<Record<string, boolean>>({});
  const [supplierSearchQuery, setSupplierSearchQuery] = useState('');

  // Supplier PO Orders Master View & Payment Modal State
  const [supplierPoViewMode, setSupplierPoViewMode] = useState<'orders' | 'statements'>('orders');
  const [expandedSupplierPoIds, setExpandedSupplierPoIds] = useState<Record<string, boolean>>({});
  const [supplierPoSearchQuery, setSupplierPoSearchQuery] = useState('');
  const [supplierPoStatusFilter, setSupplierPoStatusFilter] = useState<'all' | 'ALL_RECEIVED' | 'PARTIALLY_RECEIVED' | 'PENDING_DELIVERY'>('all');
  const [supplierPoPaymentFilter, setSupplierPoPaymentFilter] = useState<'all' | 'due' | 'settled' | 'overpaid'>('all');
  // Suppliers AP Tab KPI Card Filter State - default is leftmost card (Committed POs Gross)
  type SupplierMetricFilter = 'gross' | 'vat' | 'delivered' | 'paid' | 'due' | 'fulfillment';
  const [supplierMetricFilter, setSupplierMetricFilter] = useState<SupplierMetricFilter>('gross');
  const [supplierPoPaymentModal, setSupplierPoPaymentModal] = useState<{
    po: any;
    amount: string;
    date: string;
    memo: string;
    receiptFile: string | null;
    receiptFileName: string | null;
    doubleConfirmed: boolean;
    error: string | null;
    loading: boolean;
  } | null>(null);

  // Payment Invoice PDF state
  const [isDownloadingReceipt, setIsDownloadingReceipt] = useState(false);

  // Function to generate receipt PDF for a specific payment from history or on demand
  const generateReceiptPDF = async (order: CustomerOrder, paymentEntry: any) => {
    try {
      // Find the payment in the order's payments array, or fallback to paymentEntry directly
      const payment = (order.payments && Array.isArray(order.payments))
        ? (order.payments.find(p => isObj(p) && paymentEntry.receiptNumber && p.receiptNumber === paymentEntry.receiptNumber) ||
           order.payments.find(p => isObj(p) && p.amount === paymentEntry.amount && p.date === paymentEntry.date) ||
           paymentEntry)
        : paymentEntry;

      if (!payment || typeof payment.amount !== 'number') {
        alert("Payment data not found or invalid");
        return;
      }

      // Find previous payments (all payments before this one)
      const paymentIndex = (order.payments && Array.isArray(order.payments))
        ? order.payments.findIndex(p => isObj(p) && ((payment.receiptNumber && p.receiptNumber === payment.receiptNumber) || (p.amount === payment.amount && p.date === payment.date)))
        : -1;
      const safeIndex = paymentIndex >= 0 ? paymentIndex : (order.payments?.length || 0);
      const previousPayments: any[] = asList<any>(order.payments).slice(0, safeIndex).filter((x: any) => isObj(x));

      // Calculate if this is the final payment
      let grossRev = 0;
      (order.items || []).forEach(it => grossRev += (getItemEffectiveQty(it) * it.pricePerUnit * (1 + (it.taxPercent / 100))));
      const totalPaidIncludingThis = previousPayments.reduce((s, p) => s + numOf(p.amount), 0) + numOf(payment.amount); // second gap fix H1
      const isFinal = totalPaidIncludingThis >= grossRev;

      const orderShortId = (order.internalOrderNumber || 'ORDER').replace(/[^\w]/g, '').slice(-6);
      const safeReceiptNum = plainText(payment.receiptNumber) || `RCV-${orderShortId}-${String(safeIndex + 1).padStart(2, '0')}-${Date.now().toString().slice(-4)}`;

      // Set up the PDF data
      const pdfData = {
        order: order,
        paymentAmount: numOf(payment.amount), // second gap fix H1: the receipt template calls number methods on it
        receiptNumber: safeReceiptNum,
        isFinal: isFinal,
        previousPayments: previousPayments
      };

      // Trigger PDF generation
      setIsDownloadingReceipt(true);
      setPaymentInvoiceData(pdfData);
    } catch (e) {
      console.error('Failed to generate receipt PDF:', e);
      setIsDownloadingReceipt(false);
      alert("Failed to generate receipt PDF. Please try again.");
    }
  };

  const [paymentInvoiceData, setPaymentInvoiceData] = useState<{
    order: CustomerOrder;
    paymentAmount: number;
    receiptNumber: string;
    isFinal: boolean;
    previousPayments: { amount: number; date: string; receiptNumber?: string }[];
  } | null>(null);
  const paymentInvoiceRef = React.useRef<HTMLDivElement>(null);
  const [viewPaymentsOrder, setViewPaymentsOrder] = useState<CustomerOrder | null>(null);

  useEffect(() => {
    fetchData();
  }, [refreshKey]);

  // Load supplier ledger once on mount (not on every refreshKey poll)
  useEffect(() => {
    loadSupplierLedger(['all']);
  }, []);

  const fetchData = async () => {
    try {
      const [o, c, s, l, sp, con] = await Promise.all([
        dataService.getOrders(),
        dataService.getCustomers(),
        dataService.getSuppliers(),
        dataService.getLedgerEntries(),
        dataService.getSupplierPayments(),
        dataService.getContracts()
      ]);
      setOrders(o);
      setCustomers(c);
      setSuppliers(s);
      setLedgerEntries(l);
      setSupplierPayments(sp);
      setContracts(con);
    } catch (e) {
      console.error("Finance sync error:", e);
    } finally {
      setLoading(false);
    }
  };

  const loadSupplierLedger = async (ids: string[]) => {
    if (ids.length === 0) { setSupplierLedger(null); return; }
    setSpLoading(true);
    setSpError(null);
    try {
      const param = ids.includes('all') ? 'all' : ids.join(',');
      const raw = await dataService.getSupplierLedger(param);
      // Flatten the response so UI can read summary fields directly
      setSupplierLedger({
        ...raw.summary,
        pendingObligations: raw.summary?.totalPending || 0,
        components: raw.components || [],
        payments: raw.payments || [],
        supplier: raw.supplier,
      });
    } catch (e: any) {
      setSpError(e.message || 'Failed to load supplier ledger');
    } finally {
      setSpLoading(false);
    }
  };

  const chosenInvoicesWrong = language === 'ar' ? 'راجع المبالغ المحددة للفواتير.' : 'Check the amounts of the chosen invoices.';
  const handleRecordPayment = async () => {
    const singleId = selectedSupplierIds.length === 1 ? selectedSupplierIds[0] : null;
    if (!singleId || singleId === 'all' || !spAmount) return;
    const amount = parseFloat(spAmount);
    if (isNaN(amount) || amount <= 0) { setSpError('Enter a valid amount'); return; }
    if (spInvoices === null) { setSpError(chosenInvoicesWrong); return; }
    if (!spMoneyAccount) { setSpError(moneyAccountMissingText(language === 'ar')); return; }
    setSpLoading(true);
    setSpError(null);
    try {
      await dataService.recordSupplierPayment(singleId, amount, spMemo, spDate, undefined, undefined, undefined, spMoneyAccount, spInvoices || undefined);
      setSpAmount('');
      setSpMoneyAccount('');
      setSpMemo(generatePaymentRef());
      await loadSupplierLedger(selectedSupplierIds);
      await fetchData();
    } catch (e: any) {
      setSpError((language === 'ar' && e?.errorAr) || e.message || 'Failed to record payment');
    } finally {
      setSpLoading(false);
    }
  };

  const toggleSupplierPoExpand = (poId: string) => {
    setExpandedSupplierPoIds(prev => ({
      ...prev,
      [poId]: !prev[poId]
    }));
  };

  const handleToggleExpandAllSupplierPos = () => {
    const allExpanded = filteredSupplierPOs.length > 0 && filteredSupplierPOs.every(po => expandedSupplierPoIds[po.id]);
    if (allExpanded) {
      setExpandedSupplierPoIds({});
    } else {
      const next: Record<string, boolean> = {};
      filteredSupplierPOs.forEach(po => { next[po.id] = true; });
      setExpandedSupplierPoIds(next);
    }
  };

  const openSupplierPoPaymentModal = (po: any) => {
    setSpPoInvoices(undefined);
    const defaultAmount = po.balanceDue > 0 ? po.balanceDue.toString() : '';
    setSupplierPoPaymentModal({
      po,
      amount: defaultAmount,
      date: new Date().toISOString().split('T')[0],
      memo: `SP-${po.poNumber !== 'N/A' ? po.poNumber : po.orderNumber}`,
      receiptFile: null,
      receiptFileName: null,
      doubleConfirmed: false,
      error: null,
      loading: false
    });
  };

  const handleSupplierPoReceiptUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert("File size exceeds 10MB limit.");
      return;
    }
    setSupplierPoPaymentModal(prev => prev ? { ...prev, loading: true, error: null } : null);
    try {
      const res = await dataService.uploadSupplierReceipt(file);
      if (res && res.success && res.filePath) {
        setSupplierPoPaymentModal(prev => prev ? {
          ...prev,
          receiptFile: res.filePath,
          receiptFileName: file.name,
          loading: false
        } : null);
      } else {
        throw new Error(res?.error || 'Upload failed');
      }
    } catch (err: any) {
      setSupplierPoPaymentModal(prev => prev ? {
        ...prev,
        loading: false,
        error: err.message || 'Failed to upload receipt file'
      } : null);
    }
  };

  const handleSupplierPoPaymentSubmit = async () => {
    if (!supplierPoPaymentModal) return;
    const { po, amount, date, memo, receiptFile, doubleConfirmed } = supplierPoPaymentModal;
    const numAmt = parseFloat(amount);
    if (isNaN(numAmt) || numAmt <= 0) {
      setSupplierPoPaymentModal(prev => prev ? { ...prev, error: 'Please enter a valid positive payment amount.' } : null);
      return;
    }

    const isOverpaying = po.balanceDue > 0 && numAmt > po.balanceDue + 0.01;
    if (isOverpaying && !doubleConfirmed) {
      setSupplierPoPaymentModal(prev => prev ? { ...prev, error: 'Please check the box to confirm you want to make an overpayment.' } : null);
      return;
    }

    if (spPoInvoices === null) { setSupplierPoPaymentModal(prev => prev ? { ...prev, error: chosenInvoicesWrong } : null); return; }
    if (!spPoMoneyAccount) { setSupplierPoPaymentModal(prev => prev ? { ...prev, error: moneyAccountMissingText(language === 'ar') } : null); return; }
    setSupplierPoPaymentModal(prev => prev ? { ...prev, loading: true, error: null } : null);
    try {
      await dataService.recordSupplierPayment(
        po.supplierId,
        numAmt,
        memo || `Payment for PO ${po.poNumber}`,
        date,
        receiptFile || undefined,
        po.orderId,
        po.poNumber !== 'N/A' ? po.poNumber : undefined,
        spPoMoneyAccount,
        spPoInvoices || undefined
      );
      setSpPoMoneyAccount('');

      await fetchData();
      if (selectedSupplierIds.length > 0) {
        await loadSupplierLedger(selectedSupplierIds);
      }
      setSupplierPoPaymentModal(null);
    } catch (err: any) {
      setSupplierPoPaymentModal(prev => prev ? { ...prev, loading: false, error: (language === 'ar' && err?.errorAr) || err.message || 'Payment recording failed.' } : null);
    }
  };

  const downloadOrViewSupplierReceipt = (receiptData: string, filename?: string) => {
    const link = document.createElement('a');
    if (receiptData.startsWith('data:')) {
      link.href = receiptData;
    } else {
      const backendUrl = import.meta.env.VITE_BACKEND_URL || '';
      link.href = receiptData.startsWith('/') ? `${backendUrl}${receiptData}` : `${backendUrl}/${receiptData}`;
    }
    link.download = filename || 'supplier-receipt';
    link.target = '_blank';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const getPL = useCallback((order: CustomerOrder) => {
    let revenue = 0;
    let grossRevenue = 0;
    let cost = 0;
    let outputTax = 0;
    let inputTax = 0;
    let grossSourcedCost = 0; // ERP-CARD-SUPPAP-OUTSRC: gross (net + input VAT) of the parts owed to a supplier only
    // ERP-CARD-SUPPAP-OUTSRC (money display, user ruling 2026-12-14 'outsourcing parts have no supplier'): gross of the outsourcing parts
    // with no supplier and, since ERP-CARD-SUPPAP-OWNSTOCK, of every other part /api/v1/ap does not count as this order's own supplier PO
    // row (own-stock parts: source STOCK, no supplier, no PO). A cost, never a supplier payable.
    let noSupplierGrossCost = 0;
    let plannedCost = 0; // ERP-FIN-AWARD-AP: every part's cost, bought or not (the minimum-margin alert keeps the planned cost, as Profitability)
    const lineCosts: number[] = []; // t224

    order.items.forEach((it, itAt) => {
      const costBefore = cost;
      // odd-tax fix (Finance Operations order cards and summary): stored figures read through numOf and the component percent through
      // shared/arap.js compTaxPctAP (missing = 14, the percent the server applies when it records supplier money; null = 0 as before;
      // unreadable = 0), so one odd figure no longer prints NaN or drops the order from "Committed Supplier AP". Numbers read as before.
      const lineNet = numOf(getItemEffectiveQty(it)) * numOf(it.pricePerUnit);
      revenue += lineNet;
      const taxRate = it.taxPercent !== undefined ? numOf(it.taxPercent) : 14;
      const lineTax = lineNet * (taxRate / 100);
      outputTax += lineTax;
      grossRevenue += lineNet + lineTax;

      (it.components || []).forEach(c => {
        const cNet = numOf(c.quantity) * numOf(c.unitCost);
        plannedCost += cNet;
        // ERP-FIN-AWARD-AP (v1.0001330, user ruling 6): a part that is not bought (NEW / PENDING_OFFER / RFP_SENT / AWARDED supplier
        // part, no issued supplier PO) or CANCELLED is no cost, no input VAT and no supplier AP on the order card and in the summary
        // (WIP, COGS, Supp. AP, Committed Supplier AP), the same test as Profitability (shared/reportCost.js) and the Suppliers AP tab
        // (shared/arap.js). Up to v1.0001329 every part was added, so an order with parts only AWARDED showed WIP and Supplier AP while
        // the AP tab, the supplier ledger and Dashboard AP said 0.
        if (!countsAsReportCost(c)) return;
        // v1.0001334 round 2 (M1): the order cost, input VAT and Supp. AP count a released PO lot whole (costQtyOf: quantity + units
        // released to free stock), the same quantity as the order's /api/v1/ap row and the report cost (costBasisQty); before, ORD-B1
        // showed Supp. AP 570 against an AP row of 1,140 and, once the PO was paid, a per-order variance of 570. plannedCost (minimum
        // margin alert) keeps quantity, as Profitability.
        const cCostNet = costQtyOf(c, orders, order) * numOf(c.unitCost);
        cost += cCostNet;
        const cTaxRate = compTaxPctAP(c, 0);
        const cTax = inputVatOf(cCostNet, cTaxRate);
        inputTax += cTax;
        // ERP-CARD-SUPPAP-OUTSRC: cost, input VAT, WIP / COGS and profit keep the part as before; only the payable side moves. Up to
        // v1.0001347 every part's gross went into grossSourcedCost, so an outsourcing part with no supplier showed on the order card as
        // 'Supp. AP' (ORD-X1 11,400 with no /api/v1/ap row) and in the orders summary 'Committed Supplier AP' and its filter.
        // ERP-CARD-SUPPAP-OWNSTOCK: a part is a supplier payable only when /api/v1/ap counts it as this order's own supplier PO row
        // (shared/arap.js isOwnSupplierPoRowAP, the test computePayables uses: bought on a supplier PO, not taken from received stock,
        // not an outsourcing part with no supplier). Up to cb71e8e an own-stock part (source STOCK, RESERVED, no supplier, no PO) still
        // went into Supp. AP (ORD-A1 342 against an AP row of 228; ORD-A9, B4, H1-H3, J2, J4, M1, M2, R2, T1, T2, U2 with no AP row),
        // while the Ledger already counts it in 'Costs without a supplier payable'.
        if (isOwnSupplierPoRowAP(c, orders, order)) grossSourcedCost += (cCostNet + cTax);
        else noSupplierGrossCost += (cCostNet + cTax);
      });
      lineCosts[itAt] = cost - costBefore;
    });

    // R34 round 5 (validator 4, item 5, ruling R22 C23): procurement costs (and input VAT) are ALREADY in L.E.; prices and customer
    // payments are in the order currency. Every money figure of this P/L is in L.E. (the same basis as Finance > Ledger, Initial
    // Balances and the Profitability report): revenue, output VAT and payments x the order rate (a rate applies to a non-L.E.
    // order only, shared/arap.js), costs as they are. The order-currency figures are kept apart (*OrderCurrency) for display and
    // for the payment dialog (payments are typed in the order currency).
    const rate = orderFxAP(order);
    const revenueOrderCurrency = revenue;
    const grossRevenueOrderCurrency = grossRevenue;
    // R38 B7 (row 26, test 121 step 15): the money on the order is the payments minus what was moved off it to the customer
    // wallet (surplus above the gross, cancelled-PO money), the same reading as Accounts Receivable (shared/arap.js). Before, the
    // surplus counted here and again in the wallet (Paid 42,089.10 for a 37,808.10 order, collections 111.3%).
    const paidOrderCurrency = orderPaidInAP(orderView(order) as any); // line-description fix: the order itself for every order the app writes
    const targetRevOrderCurrency = order.appliesWithholdingTax ? grossRevenue * 0.99 : grossRevenue;
    revenue = revenue * rate;
    grossRevenue = grossRevenue * rate;
    outputTax = outputTax * rate;
    const costInOrderCurrency = cost; // kept name for callers: now the L.E. cost (no rate multiplication)
    const grossCostInOrderCurrency = grossSourcedCost;
    const paid = orderPaidInLE(orderView(order) as any); // gap fix: the order itself for every order the app writes
    const marginPct = revenue > 0 ? ((revenue - costInOrderCurrency) / revenue) * 100 : 0;
    const markupPct = costInOrderCurrency > 0 ? ((revenue - costInOrderCurrency) / costInOrderCurrency) * 100 : (revenue > 0 ? 100 : 0);
    const targetRev = targetRevOrderCurrency * rate;

    // t224: a PO invoiced in part is recognized for the invoiced parts (shared/orderMoney.js); a call-off of a closed contract keeps its own card reading
    const sold = soldOf(order);
    const isInvoiced = sold.state === 'all';
    const part = sold.state === 'part' ? soldInBooks(order, sold, lineCosts) : null;
    const partTarget = part ? part.revenue + part.outputVat - part.withheld : 0;

    // Output Tax recognized upon invoicing (0 if pre-invoiced)
    const recognizedOutputTax = isInvoiced ? orderVatOwedLE(order, sold, outputTax) : part ? part.outputVat : 0;
    // Net Tax Owed for this order = Output Tax (liability) - Input Tax (credit)
    const netTaxOwed = recognizedOutputTax - inputTax;

    // Customer AR (Unpaid debt on issued invoice) & Advance Prepayment (Pre-invoice cash or overpayment)
    const customerAR = isInvoiced ? Math.max(0, targetRev - paid) : Math.max(0, partTarget - paid);
    const customerAdvance = isInvoiced ? Math.max(0, paid - targetRev) : Math.max(0, paid - partTarget);

    // Supplier payments disbursed to this order via allocation
    const supplierPaidForOrder = (supplierPayments || []).reduce((s, sp) => {
      const allocs = (sp.allocations || []).filter((a: any) => a.orderId === order.id || (a.orderNumber && a.orderNumber === order.internalOrderNumber));
      return s + allocs.reduce((sum: number, a: any) => sum + numOf(a.amount), 0); // odd-tax fix: added as a number, never joined as text
    }, 0);

    // Supplier AP (Unpaid supplier obligation for this order): the parts owed to a supplier only (ERP-CARD-SUPPAP-OUTSRC), so the card
    // reads the order's /api/v1/ap row (ORD-X1 0, ORD-X4 228).
    const supplierAP = Math.max(0, grossCostInOrderCurrency - supplierPaidForOrder);
    // ERP-CARD-SUPPAP-OUTSRC: the cost without a supplier payable (the per-order mirror of the Ledger 'Costs without a supplier payable').
    // Supplier money on the order beyond its supplier parts (older data only) is set against it, so supplierAP + costWithoutPayable is
    // exactly the old payable figure (max(0, all parts gross - supplier payments)) and every order's equation, Balanced mark and the
    // summary Variance read as before.
    const costWithoutPayable = Math.max(0, noSupplierGrossCost - Math.max(0, supplierPaidForOrder - grossCostInOrderCurrency));

    // Work In Progress (WIP) asset vs Cost of Goods Sold (COGS)
    const wip = isInvoiced ? 0 : part ? part.inProgress : costInOrderCurrency;
    const cogs = isInvoiced ? costInOrderCurrency : part ? part.cost : 0;

    // Projected Profit (pipeline estimate) vs Realized Profit (officially recognized on invoice)
    const projectedProfit = revenue - costInOrderCurrency;
    const realizedProfit = isInvoiced ? projectedProfit : part ? part.profit : 0;

    // Double-Entry Balance Equation Check:
    // Assets (Debit): Cash Collected - Paid to suppliers + Customer AR + WIP
    // Liabilities & Profit (Credit): Supplier AP + Customer Advance + Net Tax Owed + Realized Profit
    // R34 round 6 (validator 5, O2): the money paid to the suppliers of this PO left the company cash, so it is taken off the
    // assets (it already lowered the supplier AP); before, a fully paid order showed a variance equal to its supplier payments.
    const netCashOnPo = paid - supplierPaidForOrder;
    const poAssets = netCashOnPo + customerAR + wip;
    const poLiabilitiesAndProfit = supplierAP + costWithoutPayable + customerAdvance + netTaxOwed + realizedProfit;
    const poVariance = Math.abs(poAssets - poLiabilitiesAndProfit);
    const isPoBalanced = poVariance < 0.05;

    return {
      revenue,
      grossRevenue,
      targetRev,
      cost,
      plannedCost,
      costInOrderCurrency,
      costLE: cost,
      conversionRate: Number(order.conversionRate) > 0 ? Number(order.conversionRate) : 1,
      // money figures are L.E. (round 5 item 5); the order currency is shown with the rate
      currency: 'L.E.',
      orderCurrency: getOrderCurrency(order),
      revenueOrderCurrency,
      grossRevenueOrderCurrency,
      paidOrderCurrency,
      outstandingOrderCurrency: Math.max(0, targetRevOrderCurrency - paidOrderCurrency),
      paid,
      outstanding: Math.max(0, targetRev - paid),
      marginPct,
      markupPct,
      // Enterprise Financials:
      isInvoiced,
      partInvoiced: part,
      outputTax,
      inputTax,
      recognizedOutputTax,
      netTaxOwed,
      grossSourcedCost,
      grossCostInOrderCurrency,
      noSupplierGrossCost,
      costWithoutPayable,
      customerAR,
      customerAdvance,
      supplierPaidForOrder,
      netCashOnPo,
      supplierAP,
      wip,
      cogs,
      projectedProfit,
      realizedProfit,
      poAssets,
      poLiabilitiesAndProfit,
      poVariance,
      isPoBalanced
    };
  }, [supplierPayments, orders]);

  const getOrderProjectName = useCallback((order: CustomerOrder): string => {
    if (plainText(order.projectName).trim() !== '') {
      return plainText(order.projectName).trim();
    }
    if (order.blanketContractId) {
      const parent = orders.find(p => (p.id === order.blanketContractId || p.internalOrderNumber === order.blanketContractId || p.customerReferenceNumber === order.blanketContractId) && p.status !== OrderStatus.REJECTED);
      if (plainText(parent?.projectName).trim() !== '') {
        return plainText(parent?.projectName).trim();
      }
    }
    const legacy = (order as any).project || (order as any).project_name || (order as any).projectName || '';
    return typeof legacy === 'string' ? legacy.trim() : '';
  }, [orders]);

  const customerAnalytics = useMemo(() => {
    return (customers || [])
      .filter(c => c && c.name && c.name.trim().toLowerCase() !== 'internal stock')
      .map(c => {
        const cOrders = orders.filter(o => 
          o.customerName === c.name && 
          o.status !== OrderStatus.REJECTED && 
          (o.status as string) !== 'REJECTED'
        );
        let totalQuotedGross = 0;
        let totalInvoicedGross = 0;
        let totalInvoicedNet = 0;
        let totalPaid = 0;
        let totalAR = 0;
        let totalAdvances = 0;
        let totalRealizedProfit = 0;
        let totalProjectedProfit = 0;
        let totalWip = 0;
        let totalOutputTax = 0;

        cOrders.forEach(o => {
          const pl = getPL(o);
          totalQuotedGross += pl.grossRevenue;
          totalPaid += pl.paid;
          totalProjectedProfit += pl.projectedProfit;
          if (pl.isInvoiced) {
            totalInvoicedGross += pl.grossRevenue;
            totalInvoicedNet += pl.revenue;
            totalAR += pl.customerAR;
            totalRealizedProfit += pl.realizedProfit;
            totalOutputTax += pl.outputTax;
          } else {
            if (pl.partInvoiced) {
              totalInvoicedGross += pl.partInvoiced.revenue + pl.partInvoiced.outputVat;
              totalInvoicedNet += pl.partInvoiced.revenue;
              totalAR += pl.customerAR;
              totalRealizedProfit += pl.realizedProfit;
              totalOutputTax += pl.partInvoiced.outputVat;
            }
            totalAdvances += pl.customerAdvance;
            totalWip += pl.wip;
          }
        });

        // R38 B7 (row 25, test 121 step 33): Paid to Date is the money received from the customer: what is on its orders (moved
        // surplus / cancelled money off) plus the wallet money not yet used. Before, it summed the order payments only, with each
        // surplus counted although it sits in the wallet (52,195.20 against 55,476.20 received).
        totalPaid = customerMoneyReceivedLE(c, orders);
        const generalWallet = Number(c.walletBalance || 0);
        const projectWalletsTotal = Object.values(c.walletBalances || {}).reduce((s, v) => s + (Number(v) || 0), 0);
        // walletBalance already holds the total of all wallet buckets (general + project), so adding them again double counts
        const combinedWalletBalance = Math.max(generalWallet, projectWalletsTotal);

        let status: 'ar_due' | 'credit_balance' | 'settled' | 'no_orders' = 'no_orders';
        if (cOrders.length > 0) {
          if (totalAR > 0.01) status = 'ar_due';
          else if (combinedWalletBalance > 0.01 || totalAdvances > 0.01) status = 'credit_balance';
          else status = 'settled';
        } else if (combinedWalletBalance > 0.01) {
          status = 'credit_balance';
        }

        return {
          customer: c,
          orders: cOrders,
          orderCount: cOrders.length,
          totalQuotedGross,
          totalInvoicedGross,
          totalInvoicedNet,
          totalPaid,
          totalAR,
          totalAdvances,
          generalWallet,
          projectWalletsTotal,
          combinedWalletBalance,
          totalRealizedProfit,
          totalProjectedProfit,
          totalWip,
          totalOutputTax,
          status
        };
      });
  }, [customers, orders, getPL]);

  const supplierAnalytics = useMemo(() => {
    const compBySupplier: Record<string, { totalCommitted: number; totalDelivered: number; inputTax: number; compCount: number; rates?: number[] }> = {};
    const allocOwnRows = ownRowAllocIndex(orders || []); // ERP-ALLOC-DUPBLOCK
    (orders || []).forEach(o => {
      // ERP-FIN-AP-MASTER (v1.0001332 round 2, M1, user ruling 6 'a part not bought is no cost'): only parts on an issued supplier PO are owed,
      // the same filter as the Supplier PO Orders list below and the server AP (/api/v1/ap): a part not bought yet (NEW, PENDING_OFFER,
      // RFP_SENT, AWARDED) or CANCELLED is skipped, and a cancelled (REJECTED) order counts only the POs its cancel kept (plus the kept POs
      // of a reopened order). Up to round 1 every part of every order counted here (Committed, Total Open AP, Input VAT, Components, status).
      const rejected = o.status === OrderStatus.REJECTED;
      const parts: any[] = [];
      (o.items || []).forEach(it => (it.components || []).forEach((c: any) => { if (!rejected || isKeptPo(c)) parts.push(c); }));
      ((o as any).keptSupplierPos || []).forEach((c: any) => { if (isKeptPo(c)) parts.push(c); });
      parts.forEach(c => {
        if (!c.supplierId && !c.supplierName) return;
        if (NOT_ISSUED_PO_STATUSES.includes(partStatusAP(allocOwnRows, o, c, orders))) return; // v1.0001341 round 3 (ERP-1341-R3): an older used-up stock part reads DEPLETED
        if (isTakenFromStockEntry(c, orders, o)) return; // ERP-ALLOC-DUPBLOCK: counted on its stock part (heldAwayQty), as in the PO view
        const sKey = lowerText(c.supplierId) || lowerText(c.supplierName) || 'unknown';
        if (!compBySupplier[sKey]) {
          compBySupplier[sKey] = { totalCommitted: 0, totalDelivered: 0, inputTax: 0, compCount: 0 };
        }
        const net = (numOf(c.quantity) + heldAwayQty(allocOwnRows, o, c, orders)) * numOf(c.unitCost); // NaN leftovers: an unreadable figure counts as 0; ERP-ALLOC-DUPBLOCK: + units allocated away
        const taxRate = compTaxPctAP(c, 0); // odd-tax fix: a missing percent = 14 (was 0 here, 14 in the PO table and the server AP); null 0 as before
        const tax = inputVatOf(net, taxRate);
        const gross = net + tax;
        const recQty = numOf(c.receivedQty);
        const delNet = recQty * numOf(c.unitCost);
        const delGross = delNet * (1 + (taxRate / 100));

        compBySupplier[sKey].totalCommitted += gross;
        compBySupplier[sKey].totalDelivered += delGross;
        compBySupplier[sKey].inputTax += tax;
        compBySupplier[sKey].compCount += 1;
        (compBySupplier[sKey].rates = compBySupplier[sKey].rates || []).push(taxRate); // odd-tax fix (point b): for the Input VAT header
      });
    });

    const payBySupplier: Record<string, number> = {};
    (supplierPayments || []).forEach(sp => {
      const sKey = (sp.supplierId || 'unknown').toLowerCase();
      payBySupplier[sKey] = (payBySupplier[sKey] || 0) + numOf(sp.amount); // NaN leftovers: a text amount is added as a number, not joined as text
    });

    return (suppliers || []).map(s => {
      const sIdKey = (s.id || '').toLowerCase();
      const sNameKey = (s.name || '').toLowerCase();
      const cData = compBySupplier[sIdKey] || compBySupplier[sNameKey] || { totalCommitted: 0, totalDelivered: 0, inputTax: 0, compCount: 0 };
      const paid = payBySupplier[sIdKey] || 0;
      const committed = cData.totalCommitted;
      const delivered = cData.totalDelivered;
      const fulfilledAP = Math.max(0, delivered - paid);
      const totalAP = Math.max(0, committed - paid);
      const overpaid = Math.max(0, paid - committed);

      let status: 'overpaid' | 'settled' | 'payment_due' | 'committed' | 'no_orders' = 'no_orders';
      if (committed > 0) {
        if (paid > committed + 0.01) status = 'overpaid';
        else if (totalAP <= 0.01) status = 'settled';
        else if (paid < delivered - 0.01) status = 'payment_due';
        else status = 'committed';
      }

      return {
        supplier: s,
        committed,
        delivered,
        paid,
        fulfilledAP,
        totalAP,
        overpaid,
        inputTax: cData.inputTax,
        compCount: cData.compCount,
        rates: cData.rates || [],
        status
      };
    });
  }, [suppliers, orders, supplierPayments]);

  // Master aggregation of Supplier Purchase Orders across all active customer orders
  const supplierPOsList = useMemo(() => {
    const allocView = supplierAllocViewAP((orders || []) as any[], (supplierPayments || []) as any[]); // v1.0001341 round 2 (ERP-1341-F1)
    const posMap = new Map<string, {
      id: string;
      orderId: string;
      orderNumber: string;
      customerReferenceNumber: string;
      customerName: string;
      supplierId: string;
      supplierName: string;
      poNumber: string;
      components: any[];
      netValue: number;
      taxAmount: number;
      grossTotal: number;
      totalOrderedQty: number;
      totalReceivedQty: number;
      receivedComponentsCount: number;
      totalComponentsCount: number;
      receiptStatus: 'ALL_RECEIVED' | 'PARTIALLY_RECEIVED' | 'PENDING_DELIVERY';
      paidAmount: number;
      balanceDue: number;
      isOverpaid: boolean;
      isSettled: boolean;
      payments: any[];
      isExtension?: boolean;
      paidUnreceivedQty?: number;
      paidUnreceivedValue?: number;
      isKept?: boolean;
      isKeptRevert?: boolean;
    }>();

    // v1.0001219 (validator pass 4, item 3): a supplier PO that an order cancel kept because the supplier delivered on it is listed too
    // (read-only), isKeptPo (module level, shared with the AP master table since v1.0001332 round 2)
    const allocOwnRows = ownRowAllocIndex(orders || []); // ERP-ALLOC-DUPBLOCK
    (orders || []).forEach(o => {
      const rejected = o.status === OrderStatus.REJECTED;
      const lineGroups: { it: any; comps: any[] }[] = (o.items || []).map(it => ({ it, comps: (it.components || []).filter((c: any) => !rejected || isKeptPo(c)) }));
      const keptOff = ((o as any).keptSupplierPos || []).filter((c: any) => isKeptPo(c));
      if (keptOff.length) lineGroups.push({ it: { description: keptOff[0].keptFromItemDescription || '' }, comps: keptOff });
      lineGroups.forEach(({ it, comps }) => {
        comps.forEach((c: any) => {
          if (!c.supplierId && !c.supplierName) return;
          const rowStatus = partStatusAP(allocOwnRows, o, c, orders); // v1.0001341 round 3 (ERP-1341-R3): an older used-up stock part reads DEPLETED (filter and row)
          if (['CANCELLED', 'NEW', 'PENDING_OFFER', 'RFP_SENT', 'AWARDED'].includes(rowStatus)) return;
          // ERP-ALLOC-DUPBLOCK: goods allocated out of RECEIVED stock are no purchase of this order (the server AP, supplier ledger and
          // supplier payments never count them); the PO stays with the stock part, which counts them through heldAwayQty below
          if (isTakenFromStockEntry(c, orders, o)) return;
          const kept = isKeptPo(c);

          // second gap fix (sweep): a stored supplier name or PO number that is not text (object, number) is read through plainText
          // (an object blanked Finance at sign-in, a number threw on .trim); stored text reads exactly as before
          const cSupName = plainText(c.supplierName);
          const sId = c.supplierId || (suppliers || []).find(s => cSupName !== '' && s.name?.trim().toLowerCase() === cSupName.trim().toLowerCase())?.id || 'unknown';
          const sName = cSupName || (suppliers || []).find(s => s.id === c.supplierId)?.name || 'Unknown Supplier';
          const poNum = plainText(c.poNumber).trim() || 'NO_PO';
          // v1.0001340 (ERP-1340-F1): the delivered part a PO revert kept is its own read-only row (the live parts of that PO keep their actions)
          const groupKey = `${o.id}__${sId}__${poNum}${c.keptOnPoRevert ? '__kept_rv' : ''}`;

          // ERP-ALLOC-DUPBLOCK: a stock part's PO also holds the units allocated away from it as received stock (0 for a part never allocated)
          const heldAway = heldAwayQty(allocOwnRows, o, c, orders);
          const poQty = numOf(c.quantity) + heldAway;
          const net = poQty * numOf(c.unitCost); // second gap fix (sweep): text figures read as numbers or 0, never added as text
          const taxRate = compTaxPctAP(c, 0); // same reading as before (missing 14, null 0, unreadable 0), now from one shared place
          const tax = net * (taxRate / 100);
          const gross = net + tax;
          const recQty = kept ? numOf(c.quantity) : numOf(c.receivedQty);
          const isRec = kept || c.status === 'RECEIVED' || c.status === 'STOCKED' || (recQty >= poQty && poQty > 0);
          const itemDesc = plainText((c as any).keptFromItemDescription) || plainText(it.description); // gap fix: stored text only

          if (!posMap.has(groupKey)) {
            posMap.set(groupKey, {
              id: groupKey,
              orderId: o.id,
              orderNumber: o.internalOrderNumber,
              customerReferenceNumber: o.customerReferenceNumber || o.internalOrderNumber,
              customerName: o.customerName,
              supplierId: sId,
              supplierName: sName,
              poNumber: poNum === 'NO_PO' ? 'N/A' : poNum,
              components: [],
              netValue: 0,
              taxAmount: 0,
              grossTotal: 0,
              totalOrderedQty: 0,
              totalReceivedQty: 0,
              receivedComponentsCount: 0,
              totalComponentsCount: 0,
              receiptStatus: 'PENDING_DELIVERY',
              paidAmount: 0,
              balanceDue: 0,
              isOverpaid: false,
              isSettled: false,
              payments: [],
              isExtension: false,
              paidUnreceivedQty: 0,
              paidUnreceivedValue: 0,
              isKept: false
            });
          }

          const po = posMap.get(groupKey)!;
          if (kept) po.isKept = true;
          if (kept && c.keptOnPoRevert) po.isKeptRevert = true;
          po.components.push({
            ...c,
            ...(rowStatus !== c.status ? { status: rowStatus } : {}),
            paidByPayment: allocView.paidByPaymentOf(c), // t178: null unless another part carries the same id
            parentItemDesc: itemDesc,
            netCost: net,
            taxRate,
            taxAmount: tax,
            grossCost: gross,
            receivedQty: recQty,
            isReceived: isRec,
            ...(heldAway > 0 ? { allocPoQty: poQty, heldAwayQty: heldAway } : {}) // ERP-ALLOC-DUPBLOCK: the row shows the PO quantity
          });
          po.netValue += net;
          po.taxAmount += tax;
          po.grossTotal += gross;
          po.totalOrderedQty += poQty;
          po.totalReceivedQty += recQty;
          po.totalComponentsCount += 1;
          if (isRec) po.receivedComponentsCount += 1;
        });
      });
    });

    // Compute fulfillment status and allocate payments per PO
    return Array.from(posMap.values()).map(po => {
      // 1. Receipt status
      if (po.totalComponentsCount > 0 && po.receivedComponentsCount === po.totalComponentsCount) {
        po.receiptStatus = 'ALL_RECEIVED';
      } else if (po.totalReceivedQty >= po.totalOrderedQty && po.totalOrderedQty > 0) {
        po.receiptStatus = 'ALL_RECEIVED';
      } else if (po.totalReceivedQty > 0 || po.receivedComponentsCount > 0) {
        po.receiptStatus = 'PARTIALLY_RECEIVED';
      } else {
        po.receiptStatus = 'PENDING_DELIVERY';
      }

      // 2. Payments & Allocations
      // v1.0001341 round 2 (ERP-1341-F1): the payments' allocations as they count (shared/arap.js supplierAllocViewAP, as the AP and the
      // supplier ledger read them: money on an entry taken from stock counts on its stock part, a paid stock PO covers its in-transit entries)
      // t178: a part whose id another part carries too reads its own share of the money (paidByPayment), so it is counted once
      const compIds = new Set(po.components.filter(c => !c.paidByPayment).map(c => String(c.id)));
      const sharedIdParts = po.components.filter(c => c.paidByPayment);
      let paid = 0;
      const matchedPayments: any[] = [];

      (supplierPayments || []).forEach(sp => {
        const matchesSupplier = sp.supplierId === po.supplierId || sp.supplierName?.toLowerCase() === po.supplierName.toLowerCase();
        if (!matchesSupplier) return;

        let allocSum = 0;
        const spAllocs = viewAllocationsOfAP(allocView, sp);
        spAllocs.forEach((a: any) => {
          if (compIds.has(String(a.componentId))) {
            allocSum += numOf(a.amount); // odd-tax fix: added as a number, never joined as text
          }
        });
        sharedIdParts.forEach(c => { allocSum += c.paidByPayment.get(sp.id) || 0; });

        if (allocSum > 0) {
          paid += allocSum;
          matchedPayments.push({
            ...sp,
            allocatedToThisPo: allocSum,
            viewAllocations: spAllocs
          });
        } else if ((!sp.allocations || sp.allocations.length === 0) && sp.orderId === po.orderId && (sp.poNumber === po.poNumber || po.poNumber === 'N/A')) {
          paid += numOf(sp.amount); // odd-tax fix
          matchedPayments.push({
            ...sp,
            allocatedToThisPo: sp.amount
          });
        }
      });

      po.paidAmount = Math.round(paid * 100) / 100;
      po.balanceDue = Math.max(0, Math.round((po.grossTotal - po.paidAmount) * 100) / 100);
      po.isSettled = po.grossTotal > 0 && po.paidAmount >= po.grossTotal - 0.05;
      po.isOverpaid = po.paidAmount > po.grossTotal + 0.05;
      po.payments = matchedPayments;

      // 3. PO Extension & Paid-Unreceived Qty tracking
      po.isExtension = po.components.some((c: any) => c.isExtension);

      // Compute allocated paid amount and paid-unreceived qty for each component
      po.components.forEach((c: any) => {
        let compPaid = 0;
        (matchedPayments || []).forEach(sp => {
          if (c.paidByPayment) { compPaid += c.paidByPayment.get(sp.id) || 0; return; } // t178
          (sp.viewAllocations || sp.allocations || []).forEach((a: any) => { // v1.0001341 round 2: as they count
            if (String(a.componentId) === String(c.id)) compPaid += numOf(a.amount); // odd-tax fix
          });
        });
        if (compPaid === 0 && po.components.length === 1) {
          compPaid = po.paidAmount;
        }
        c.allocatedPaidAmount = Math.round(compPaid * 100) / 100;
        const grossUnitCost = numOf(c.unitCost) * (1 + ((c.taxRate !== undefined ? c.taxRate : 14) / 100)); // odd-tax fix: object cost = 0
        const paidUnits = grossUnitCost > 0 ? (compPaid / grossUnitCost) : 0;
        c.paidUnits = Math.round(paidUnits * 1000) / 1000;
        const recQty = c.receivedQty || 0;
        const compPaidUnrecQty = Math.max(0, Math.round((c.paidUnits - recQty) * 1000) / 1000);
        c.paidUnreceivedQty = compPaidUnrecQty;
        c.paidUnreceivedValue = Math.round(compPaidUnrecQty * grossUnitCost * 100) / 100;
      });

      po.paidUnreceivedQty = Math.round(po.components.reduce((sum: number, c: any) => sum + (c.paidUnreceivedQty || 0), 0) * 1000) / 1000;
      po.paidUnreceivedValue = Math.round(po.components.reduce((sum: number, c: any) => sum + (c.paidUnreceivedValue || 0), 0) * 100) / 100;

      return po;
    }).sort((a, b) => b.orderNumber.localeCompare(a.orderNumber));
  }, [orders, suppliers, supplierPayments]);

  const filteredSupplierPOs = useMemo(() => {
    return supplierPOsList.filter(po => {
      if (dashboardPoKeys && !dashboardPoKeys.has(poKeyOfRow(po))) return false;
      // Metric filter from summary cards
      if (supplierMetricFilter === 'vat' && !(po.taxAmount > 0.001)) return false;
      if (supplierMetricFilter === 'delivered' && !(po.totalReceivedQty > 0 || po.receivedComponentsCount > 0 || po.receiptStatus === 'ALL_RECEIVED' || po.receiptStatus === 'PARTIALLY_RECEIVED')) return false;
      if (supplierMetricFilter === 'paid' && !(po.paidAmount > 0.001)) return false;
      if (supplierMetricFilter === 'due' && !(po.balanceDue > 0.001)) return false;
      if (supplierMetricFilter === 'fulfillment' && po.receiptStatus !== 'ALL_RECEIVED') return false;

      // Search filter
      if (supplierPoSearchQuery.trim()) {
        const q = supplierPoSearchQuery.toLowerCase().trim();
        const matches =
          po.customerReferenceNumber.toLowerCase().includes(q) ||
          po.orderNumber.toLowerCase().includes(q) ||
          po.customerName.toLowerCase().includes(q) ||
          po.poNumber.toLowerCase().includes(q) ||
          po.supplierName.toLowerCase().includes(q) ||
          po.components.some(c => lowerText(c.description).includes(q));
        if (!matches) return false;
      }

      // Status filter
      if (supplierPoStatusFilter !== 'all') {
        if (po.receiptStatus !== supplierPoStatusFilter) return false;
      }

      // Payment filter
      if (supplierPoPaymentFilter !== 'all') {
        if (supplierPoPaymentFilter === 'due' && po.isSettled) return false;
        if (supplierPoPaymentFilter === 'settled' && !po.isSettled) return false;
        if (supplierPoPaymentFilter === 'overpaid' && !po.isOverpaid) return false;
      }

      return true;
    });
  }, [supplierPOsList, supplierMetricFilter, supplierPoSearchQuery, supplierPoStatusFilter, supplierPoPaymentFilter, dashboardPoKeys]);

  // R36 batch B2: supplier money paid but not yet allocated to a PO (unallocated advances; refunds and corrections already lowered them)
  const supplierUnallocatedTotal = useMemo(() => Math.round((supplierPayments || []).reduce((t: number, p: any) => t + ((p && !p.isRefund && !p.isOpening) ? Math.max(0, Number(p.unallocatedAdvance) || 0) : 0), 0) * 100) / 100, [supplierPayments]);
  // odd-tax fix (point b): the percents the supplier PO figures use (Input VAT tile: every PO; PO table header: the rows shown)
  const supplierPoRates = useMemo(() => supplierPOsList.flatMap(po => po.components.map((c: any) => numOf(c.taxRate))), [supplierPOsList]);
  const shownSupplierPoRates = useMemo(() => filteredSupplierPOs.flatMap(po => po.components.map((c: any) => numOf(c.taxRate))), [filteredSupplierPOs]);
  const supplierPoSummaryMetrics = useMemo(() => {
    return supplierPOsList.reduce((acc, po) => {
      acc.totalCount += 1;
      acc.totalNetValue += po.netValue;
      acc.totalTax += po.taxAmount;
      acc.totalGross += po.grossTotal;
      acc.totalPaid += po.paidAmount;
      acc.totalBalanceDue += po.balanceDue;
      if (po.receiptStatus === 'ALL_RECEIVED') acc.allReceivedCount += 1;
      if (po.receiptStatus === 'PARTIALLY_RECEIVED') acc.partialReceivedCount += 1;
      if (po.receiptStatus === 'PENDING_DELIVERY') acc.pendingDeliveryCount += 1;
      return acc;
    }, {
      totalCount: 0,
      totalNetValue: 0,
      totalTax: 0,
      totalGross: 0,
      totalPaid: 0,
      totalBalanceDue: 0,
      allReceivedCount: 0,
      partialReceivedCount: 0,
      pendingDeliveryCount: 0
    });
  }, [supplierPOsList]);

  const handleRecordCustomerAdvance = async () => {
    if (!advanceModalCustomer) return;
    const amt = parseFloat(advanceAmount);
    if (!amt || amt <= 0) {
      alert("Please enter a valid prepayment amount.");
      return;
    }
    if (!advanceMoneyAccount) { alert(moneyAccountMissingText(language === 'ar')); return; }
    setAdvanceLoading(true);
    try {
      await dataService.recordCustomerAdvancePayment(
        advanceModalCustomer.id,
        amt,
        advanceMemo.trim() || 'Customer advance deposit (prepayment)',
        advanceDate,
        advanceProject.trim() || undefined,
        advanceMoneyAccount
      );
      setAdvanceMoneyAccount('');
      setAdvanceModalCustomer(null);
      setAdvanceAmount('');
      setAdvanceMemo('');
      setAdvanceProject('');
      await fetchData();
    } catch (err: any) {
      alert(err.message || "Failed to record customer advance prepayment");
    } finally {
      setAdvanceLoading(false);
    }
  };

  const isOrderBlanket = useCallback((order: CustomerOrder): boolean =>
    !!(order.blanketOrder || order.contractId || order.blanketContractId), []);

  // Mirrors ProcurementModule's "No RFP Needed" determination (minus its
  // session-local checkbox-override cache, which isn't visible outside that
  // module) so the Orders tab can tell whether procurement still needs to run
  // an RFP for this order before treating it as Blanket in the badge below.
  const isOrderNoRfpNeeded = useCallback((order: CustomerOrder): boolean => {
    const procComponents = (order.items || []).flatMap(it => it.components || []).filter(c => c.source === 'PROCUREMENT');
    if (procComponents.length > 0 && procComponents.every(c => c.noRfpNeeded === false)) return false;
    const isOutsourcing = (order.items || []).some(i => i.productionType === 'OUTSOURCING');
    if (isOutsourcing) return true;
    return (order.items || []).some(i => Boolean(i.costSheetFile || i.costSheetText));
  }, []);

  // The order's most recently uploaded outsourcing cost sheet ("last month's" sheet):
  // the latest entry in an item's costSheets history, falling back to the item's
  // current attached file when no history array has been recorded yet.
  const getBlanketOrderLatestCostSheet = useCallback((order: CustomerOrder): { fileName: string; fileData: string; uploadedAt?: string } | null => {
    const items = order.items || [];
    const targetItem =
      items.find(i => objList(i.costSheets).length > 0) ||
      items.find(i => i.costSheetFile) ||
      items.find(i => i.productionType === 'OUTSOURCING') ||
      null;
    if (!targetItem) return null;
    const history = objList<CostSheetRecord>(targetItem.costSheets); // a stored sheet history that is not a list of records must not blank the table
    if (history.length > 0) {
      const latest = history[history.length - 1];
      const latestData = plainText(latest.fileData);
      if (latestData) {
        return { fileName: plainText(latest.fileName) || 'cost-sheet.xlsx', fileData: latestData, uploadedAt: latest.uploadedAt };
      }
    }
    const attached = plainText(targetItem.costSheetFile);
    if (attached) {
      return { fileName: plainText(targetItem.costSheetFileName) || 'cost-sheet.xlsx', fileData: attached };
    }
    return null;
  }, []);

  // (R39 gap fix: getCustomerWalletBalance moved below paymentWalletView, which it now reads)


  // R30: commitments live in Accounts Receivable / Payable, not in the wallets
  const [arData, setArData] = useState<any>(null);
  const [apData, setApData] = useState<any>(null);
  const [whtMissing, setWhtMissing] = useState<any>(null);
  useEffect(() => {
    if (activeTab !== 'project_wallets' && activeTab !== 'customer_wallets') return;
    dataService.getAR().then(setArData).catch(() => setArData(null));
    dataService.getMissingWht().then(setWhtMissing).catch(() => setWhtMissing(null));
    dataService.getAP().then(setApData).catch(() => setApData(null));
  }, [activeTab, orders, customers]);
  // R38 B7: the server's own per-account wallet figures (Account Status rows: general wallet, project general wallet, PO wallet)
  // for the Project Wallets / Customer Wallets tabs and the Receive Payment window. currentBalance does not depend on the range.
  // R38 B7 gap G1 (v1.0001307): the reading is kept together with the data it was fetched for and is used only while that
  // data is on screen. After a reload whose content changed (a payment, an advance, a void, another user's change ...) the
  // screens fall back to the figure from the reloaded data until the new reading is in, so neither the Orders-tab project
  // badge nor the Receive Payment credit can show the reading from before the change. The Orders tab (its blanket project
  // cards carry the Project Wallet badge) fetches it as well.
  // R38 B7 gap G2: the app reloads Finance every 5 seconds (App.tsx refreshKey) and every reload makes new arrays, so the
  // reading is tied to a content fingerprint (shared/walletView.js walletDataFingerprint of orders, customers, supplier
  // payments, ledger and contracts), not to the array objects: a reload with the same content keeps the reading (no flicker of
  // the Receive Payment credit or of the badge), a reload with changed content drops it. Requests (unchanged from G1): on the
  // Orders, Project Wallets and Customer Wallets tabs and while the payment window is open, one per reload, per content change
  // and per tab change or window open/close. They are not skipped for a reload with the same content: Account Status figures
  // the five lists do not carry (e.g. a PO opening entered by another user) would then stay old on the Orders tab.
  // An answer is used only if the content is still the one it was asked for and no answer to a later request is in already
  // (late or out-of-order answers are dropped; a request is not cancelled by the next reload, so a round trip longer than
  // 5 seconds still lands); a refused or failed request keeps a reading of the same content, else none.
  const walletDataKey = useMemo(() => walletDataFingerprint([orders, customers, supplierPayments, ledgerEntries, contracts]),
    [orders, customers, supplierPayments, ledgerEntries, contracts]);
  const [walletIdx, setWalletIdx] = useState<{ idx: WalletAccountsIndex; key: string; seq: number } | null>(null);
  const liveWalletIdx: WalletAccountsIndex | null = walletIdx && walletIdx.key === walletDataKey ? walletIdx.idx : null;
  const walletKeyRef = React.useRef(walletDataKey);
  const walletReqSeq = React.useRef(0);
  const paymentDialogOpen = decisionModal?.type === 'payment';
  // R39 gap fix: Tax Clearances shows the same wallet credit badge as the order cards, so it reads the rows too
  const walletIdxTab = activeTab === 'project_wallets' || activeTab === 'customer_wallets' || activeTab === 'orders' || activeTab === 'tax_clearances';
  const walletPoll = (walletIdxTab || paymentDialogOpen) ? (refreshKey || 0) : -1;
  useEffect(() => {
    walletKeyRef.current = walletDataKey;
    if (!walletIdxTab && !paymentDialogOpen) return;
    const forKey = walletDataKey;
    const seq = ++walletReqSeq.current;
    const today = new Date().toISOString().slice(0, 10);
    dataService.getAccountStatus(today, today)
      .then((r: any) => {
        if (walletKeyRef.current !== forKey) return;
        const idx = walletAccountsIndex(r && r.accounts);
        setWalletIdx(prev => (prev && prev.seq > seq ? prev : { idx, key: forKey, seq }));
      })
      .catch(() => {
        if (walletKeyRef.current !== forKey) return;
        setWalletIdx(prev => (prev && (prev.seq > seq || prev.key === forKey) ? prev : null));
      });
  }, [activeTab, walletIdxTab, paymentDialogOpen, walletDataKey, walletPoll]);
  // R36 round 3l (LIMITS-coder-17 6A): the held display rows Account Status leaves out (server decision, computeAccountMovements);
  // the operations log below passes them to shared/operationsLog.js, so the screen lists the same rows as the API
  const [opsLeftOut, setOpsLeftOut] = useState<string[]>([]);
  useEffect(() => {
    if (activeTab !== 'history') return;
    dataService.getOperationsLogLeftOut().then(setOpsLeftOut).catch(() => setOpsLeftOut([]));
  }, [activeTab, orders, ledgerEntries]);

  // R38 B7: one customer's project wallet of the model; until the Account Status rows are in (or if they fail) the server's grouped
  // figure minus the money on that customer's normal orders of the project (supplier payments and PO openings not counted there).
  const projectWalletOf = useCallback((c: Customer, pName: string, presented: number): number => {
    if (!isRealProjectName(pName)) return presented;
    const model = customerProjectWallet(liveWalletIdx, c.name, pName, orders);
    if (model !== null) return model;
    // a PO wallet = money received on the PO - supplier payments allocated to it (+ its opening, not known here)
    const supplierOnOrder = (o: CustomerOrder) => (supplierPayments || []).reduce((s: number, sp: any) => s + (sp.allocations || [])
      .filter((a: any) => a.orderId === o.id || (a.orderNumber && a.orderNumber === o.internalOrderNumber))
      .reduce((t: number, a: any) => t + (Number(a.amount) || 0), 0), 0);
    const onNormalOrders = orders
      .filter(o => o.status !== OrderStatus.REJECTED && !isBlanketLinkedOrder(o) && o.customerName === c.name && getOrderProjectName(o) === pName)
      .reduce((s, o) => s + orderPaidInLE(o as any) - supplierOnOrder(o), 0);
    return Math.round((presented - onNormalOrders) * 100) / 100;
  }, [liveWalletIdx, orders, getOrderProjectName, supplierPayments]);

  // R39 (user request 2026-12-03): money paid on an order counts only as paid on that order. Customer Wallets > All customer
  // accounts showed as "Wallet / Advances" (and in the "Advances / Wallets" card and the credit status) the server's company wallet
  // total of the customer, which holds the money paid on its normal orders: a customer who paid 1,140 on a 1,140 order showed a
  // 1,140 credit. The column, card and status now use the customer's credit of the model (general + project general wallets +
  // blanket PO wallets, shared/walletView.js customerCreditTotal); every other figure of the view is unchanged.
  const customerAccountsView = useMemo(() => customerAnalytics.map(ca => {
    const credit = customerCreditTotal(liveWalletIdx, ca.customer, orders, supplierPayments);
    let status = ca.status;
    // R39 gap fix (G2): money paid on an order that is not invoiced yet (totalAdvances) is paid on that order, not credit, so it
    // no longer makes the status "Credit Available"; real credit (advances to the general or a project wallet, blanket PO
    // wallets, surplus moved to the wallet) is in `credit` and still does.
    if (ca.orderCount > 0) status = ca.totalAR > 0.01 ? 'ar_due' : credit > 0.01 ? 'credit_balance' : 'settled';
    else status = credit > 0.01 ? 'credit_balance' : 'no_orders';
    return { ...ca, combinedWalletBalance: credit, status };
  }), [customerAnalytics, liveWalletIdx, orders, supplierPayments]);

  // usdwfix: the wallet credit of the Receive Payment window for one order (L.E. figures of R38 B7, converted by the dollar
  // wallet fix). The window draws it and the two save buttons check a tick against it, so both read the same figures.
  // usdwfix2: `idx` / `custList` let the save buttons work the view out from figures read fresh from the server (default: the
  // screen's). idx null with a fresh custList = the B7 stand-in (general wallet only) used when Account Status is refused.
  const paymentWalletView = useCallback((order: any, idx?: WalletAccountsIndex | null, custList?: Customer[]) => {
    if (!order) return null;
    // An order without a readable customer name is not linked to an unnamed customer or to a nameless wallet: nothing is offered.
    const named = String(order.customerName ?? '').trim() !== '';
    const customerObj = named ? (custList || customers).find(c => c.name === order.customerName) : undefined;
    const projName = getOrderProjectName(order);
    const credit = spendableWalletCredit(idx === undefined ? liveWalletIdx : idx, order.customerName, projName);
    const generalOnly = Number(customerObj?.walletBalances?.[GENERAL_WALLET_KEY] || 0);
    const generalWallet = !named ? 0 : credit ? credit.general : Math.max(0, generalOnly);
    const projectWallet = !named || !credit ? 0 : credit.project;
    const totalCustomerWallet = Math.round((generalWallet + projectWallet) * 100) / 100;
    const oc = walletCreditInOrderCurrency(totalCustomerWallet, order);
    // wallet-use gap fix G2: the customer's wallet money this order cannot use (other projects, blanket contracts), for the grey text
    const elsewhere = walletCreditElsewhere(idx === undefined ? liveWalletIdx : idx, order.customerName, projName, orders, order.id);
    return { projName, generalWallet, projectWallet, totalCustomerWallet, oc, key: walletRateKey(order, projName), loaded: Boolean(credit), elsewhere };
  }, [customers, liveWalletIdx, getOrderProjectName, orders]);

  // R39 gap fix (G1, 2026-12-03): the "Customer Wallet" badge of an order card, of a blanket card and of a Tax Clearances row
  // showed the server's company wallet total of the customer (GET /customers walletBalance), which holds the money paid on the
  // customer's normal orders: after 500 paid on one order every card of that customer read "Customer Wallet: +500.00". The badge
  // now shows exactly the credit that order's Receive Payment window offers (paymentWalletView: general wallet + the wallet of
  // the order's own project; in the order currency on a foreign order, with its L.E. figure) and nothing when that is zero.
  // Without an order (no caller today) it is the customer's credit of the model (customerCreditTotal). No stored or served figure
  // changes; the company wallet total stays on Project Wallets / Dashboard under a "money held" label.
  const getCustomerWalletBalance = useCallback((customerName?: string, order?: any): number => {
    if (!customerName) return 0;
    if (order) {
      const v = paymentWalletView(order);
      return v ? v.totalCustomerWallet : 0;
    }
    const target = customerName.trim().toLowerCase();
    const cust = customers.find(c => c.name.trim().toLowerCase() === target);
    return cust ? customerCreditTotal(liveWalletIdx, cust, orders, supplierPayments) : 0;
  }, [customers, paymentWalletView, liveWalletIdx, orders, supplierPayments]);
  // the badge text: the same figure as the window's line "... available on account" (null = no badge)
  const walletCreditBadgeText = useCallback((order: any): string | null => {
    const v = order ? paymentWalletView(order) : null;
    if (!v || v.totalCustomerWallet <= 0.005) return null;
    const f2 = (x: number) => x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const le = language === 'ar' ? 'ج.م' : 'L.E.';
    if (v.oc.foreign && v.oc.usable) return `+${f2(v.oc.creditOC)} ${v.oc.currency} (= ${f2(v.oc.creditLE)} ${le})`;
    return `+${f2(v.totalCustomerWallet)} ${le}`;
  }, [paymentWalletView, language]);

  // R39 (user request 2026-12-03, choose the company account): the part of a payment that is new cash (order currency). Without
  // Apply from Wallet it is the whole amount; with it, the amount above the wallet credit the window shows (a part-wallet payment).
  // Before R39 a ticked payment never asked for the cash box / bank, so the cash part of a part-wallet payment was booked to
  // Unassigned. A payment taken fully from the wallet moves no cash and needs no account.
  const paymentCashPart = useCallback((order: any, amt: number, ticked: boolean): number => {
    const a = Number(amt) || 0;
    if (!ticked) return a;
    const v = paymentWalletView(order);
    if (!v) return a;
    const credit = v.oc.foreign ? (v.oc.usable ? v.oc.creditOC : 0) : v.totalCustomerWallet;
    return Math.max(0, Math.round((a - Math.max(0, credit)) * 100) / 100);
  }, [paymentWalletView]);

  // usdwfix: a tick of Apply from Wallet is stale when the window can no longer apply the wallet (no usable rate, rate 1 on a
  // foreign order counted as none, credit under 0.01) or when the order's currency, rate, customer or project changed after the
  // tick. usdwfix2 (G1): the key test now covers a tick given on an L.E. order too (an L.E. order switched to USD a moment before
  // Save took the L.E. wallet one for one). usdwfix2 (G2): also stale when the wallet credit, once read, is less than the wallet
  // part about to be sent (the typed amount, at most the credit the tick was given on). An L.E. order whose order, customer,
  // project and wallet did not change keeps the old behaviour (null). `fresh`: figures read fresh by the save buttons (the wallet
  // test then runs on them even when they are the B7 stand-in of a refused Account Status, e.g. a sales user).
  const staleWalletTick = useCallback((order: any, typedAmt?: number, fresh?: { idx: WalletAccountsIndex | null; custList?: Customer[] }): string | null => {
    const v = fresh ? paymentWalletView(order, fresh.idx, fresh.custList) : paymentWalletView(order);
    if (!v) return null;
    if (!v.oc.foreign && !walletTickSnap) return null;
    if (v.oc.foreign && !v.oc.usable) return language === 'ar'
      ? `لا يمكن استخدام المحفظة: لا يوجد سعر صرف صالح لهذا الأمر بعملة ${v.oc.currency}. أدخل سعر التحويل للأمر أولاً.`
      : `The wallet cannot be applied: this ${v.oc.currency} order has no usable exchange rate. Enter the order's conversion rate first.`;
    if (v.oc.foreign && v.oc.creditOC <= 0 && v.loaded) return language === 'ar'
      ? 'لا يمكن استخدام المحفظة: رصيدها أقل من 0.01 بعملة الأمر.'
      : 'The wallet cannot be applied: it holds less than 0.01 in the order currency.';
    if (walletTickSnap && walletTickSnap.key !== v.key) return language === 'ar'
      ? 'تغيّر سعر الأمر أو عملته أو عميله أو مشروعه بعد اختيار "استخدام من المحفظة"، فتم إلغاء الاختيار. راجع المبلغ واختر الاستخدام من المحفظة مرة أخرى.'
      : 'The order rate, currency, customer or project changed after Apply from Wallet was ticked, so the tick was cleared. Check the amount and tick Apply from Wallet again.';
    if (walletTickSnap && (v.loaded || fresh)) {
      const typed = typedAmt === undefined ? (parseFloat(paymentAmount) || 0) : typedAmt;
      const part = Math.min(Math.max(0, typed), walletTickSnap.credit);
      const now = v.oc.foreign ? v.oc.creditOC : v.totalCustomerWallet;
      if (Math.round(now * 100) < Math.round(part * 100)) {
        const cur = v.oc.foreign ? v.oc.currency : (language === 'ar' ? 'ج.م' : 'L.E.');
        const f2 = (x: number) => x.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return language === 'ar'
          ? `تغيّر رصيد المحفظة بعد اختيار "استخدام من المحفظة": المتاح الآن ${f2(now)} ${cur}، وهو أقل من ${f2(part)} ${cur} المطلوب أخذه من المحفظة. لم يُحفظ شيء وتم إلغاء الاختيار. راجع المبلغ واختر الاستخدام من المحفظة مرة أخرى.`
          : `The wallet credit changed after Apply from Wallet was ticked: it now holds ${f2(now)} ${cur}, less than the ${f2(part)} ${cur} to be taken from it. Nothing was saved and the tick was cleared. Check the amount and tick Apply from Wallet again.`;
      }
    }
    return null;
  }, [paymentWalletView, walletTickSnap, language, paymentAmount]);

  // usdwfix: just before a pay-from-wallet is sent, read the order again from the server: a rate cleared or changed by another
  // user since the last 5-second reload is caught here (the server would read a cleared rate as 1). Nothing is sent when the
  // stored order no longer matches the tick; the reload then shows the new figures.
  // usdwfix2: for EVERY pay-from-wallet, whatever currency the tick was given on (G1), and the wallet credit is read fresh too
  // (Account Status of today, the figures the window shows) and checked against the wallet part about to be sent (G2). A read
  // that fails or answers without accounts refuses. What stays open: the milliseconds between this read and the server's save,
  // and requests sent to the server directly (server money code not changed).
  // Returns null (send) or the refusal; `keepTick` only for a failed order read (the usdwfix behaviour: the tick stays, try again).
  const freshStaleWalletTick = async (orderId: string, typedAmt: number): Promise<{ why: string; keepTick?: boolean } | null> => {
    const r = await freshWalletCheck(orderId, typedAmt);
    return r === null ? null : (typeof r === 'string' ? { why: r } : r);
  };
  const freshWalletCheck = async (orderId: string, typedAmt: number): Promise<string | { why: string; keepTick: boolean } | null> => {
    if (!useCustomerWallet) return null;
    if (!walletTickSnap) return language === 'ar'
      ? 'تعذّر التحقق من اختيار "استخدام من المحفظة"؛ لم يُحفظ شيء. اختر الاستخدام من المحفظة مرة أخرى.'
      : 'The Apply from Wallet tick could not be checked; nothing was saved. Tick Apply from Wallet again.';
    const today = new Date().toISOString().slice(0, 10);
    const [ordersR, statusR] = await Promise.allSettled([dataService.getOrders(), dataService.getAccountStatus(today, today)]);
    const fresh: any = ordersR.status === 'fulfilled' ? ((ordersR.value || []) as any[]).find((o: any) => o && o.id === orderId) || null : null;
    if (!fresh) return { keepTick: true, why: language === 'ar' ? 'تعذّر التحقق من سعر الأمر الحالي؛ لم يُحفظ شيء. حاول مرة أخرى.' : 'The current order rate could not be checked; nothing was saved. Try again.' };
    const accts = statusR.status === 'fulfilled' && statusR.value ? (statusR.value as any).accounts : undefined;
    if (Array.isArray(accts)) return staleWalletTick(fresh, typedAmt, { idx: walletAccountsIndex(accts) });
    // Account Status refused or failed: a tick given on the B7 stand-in (general wallet only; e.g. a sales user, who may not read
    // Account Status) is checked against the general wallet read fresh from the customer list; a tick given on the full
    // Account Status figures is not (the stand-in leaves project money out), so it refuses.
    let custFresh: Customer[] | null = null;
    if (!walletTickSnap.full) { try { custFresh = (await dataService.getCustomers()) || null; } catch (e) { custFresh = null; } }
    if (Array.isArray(custFresh) && custFresh.some(c => c && c.name === fresh.customerName)) return staleWalletTick(fresh, typedAmt, { idx: null, custList: custFresh });
    return language === 'ar'
      ? 'تعذّر التحقق من رصيد المحفظة الحالي؛ لم يُحفظ شيء وتم إلغاء الاختيار. حاول مرة أخرى.'
      : 'The current wallet credit could not be checked; nothing was saved and the tick was cleared. Try again.';
  };

  // usdwfix2: a refused pay-from-wallet clears the tick at once (and the amount it filled unless the user typed another one).
  const dropWalletTick = (why: string) => {
    setUseCustomerWallet(false);
    if (walletTickSnap && paymentAmount === walletTickSnap.filled) setPaymentAmount('');
    setWalletTickSnap(null);
    setWalletTickNote(why);
  };

  // usdwfix: switch a stale tick off as soon as the window sees it (the Finance data reloads every 5 seconds); the amount it
  // filled is cleared too unless the user typed another one. The save buttons check again (below), so nothing is taken from the
  // wallet by a stale tick even if a save comes before this runs.
  useEffect(() => {
    if (!decisionModal || decisionModal.type !== 'payment' || !useCustomerWallet) return;
    const why = staleWalletTick(orders.find(o => o.id === decisionModal.entityId));
    if (!why) return;
    setUseCustomerWallet(false);
    if (walletTickSnap && paymentAmount === walletTickSnap.filled) setPaymentAmount('');
    setWalletTickSnap(null);
    setWalletTickNote(why);
  }, [decisionModal, useCustomerWallet, orders, staleWalletTick, walletTickSnap, paymentAmount]);

  // Project wallet badge of a project (that customer's, else all customers'); R38 B7: the model figure via projectWalletOf.
  // Wallet use fix 2 (V2-G1): the project is matched with the shared comparison (shared/walletView.js projectKey: spaces before
  // and after do not count, letter case does), the same one the server spends by; "PR-Q" and "pr-q" are two project wallets.
  const getProjectWalletBalance = useCallback((projectName: string, customerName?: string): number => {
    if (!projectName) return 0;
    const targetProj = projectKey(projectName);

    // With a customer name: only that customer's own wallet of this exact project spelling (fix 3, validation V3-G1). When the
    // customer holds none, the model figure of that customer and spelling (its blanket PO wallets of the project), else 0; never
    // other customers' money (the blanket card badge showed another customer's "PR-Y" money on a card of a customer who held 0).
    if (customerName) {
      const cust = customers.find(c => c.name.trim().toLowerCase() === customerName.trim().toLowerCase());
      if (!cust) return 0;
      for (const [pName, bal] of Object.entries(cust.walletBalances || {})) {
        if (projectKey(pName) === targetProj) {
          return projectWalletOf(cust, pName, Number(bal) || 0);
        }
      }
      const model = isRealProjectName(projectName) ? customerProjectWallet(liveWalletIdx, cust.name, projectName, orders) : null;
      return model !== null ? model : 0;
    }

    // No customer name given: aggregate across all customers for this project name (unchanged)
    let totalProjBal = 0;
    let matched = false;
    for (const c of customers) {
      if (c.walletBalances) {
        for (const [pName, bal] of Object.entries(c.walletBalances)) {
          if (projectKey(pName) === targetProj) {
            totalProjBal += projectWalletOf(c, pName, Number(bal) || 0);
            matched = true;
          }
        }
      }
    }
    if (matched) return Math.round(totalProjBal * 100) / 100;
    return 0;
  }, [customers, projectWalletOf, liveWalletIdx, orders]);

  const projectWallets = useMemo(() => {
    const q = projectWalletSearch.trim().toLowerCase();
    const map = new Map<string, {
      projectName: string;
      totalBalance: number;
      allocations: { customer: Customer; balance: number }[];
      orders: CustomerOrder[];
    }>();

    customers.forEach(c => {
      const projMap = c.walletBalances || {};
      Object.entries(projMap).forEach(([proj, bal]) => {
        const pName = proj.trim();
        if (!pName) return;
        // R38 B7 (row 25, test 121 steps 5 and 13): the server groups the PO wallets of a customer's orders under each order's
        // project. The project wallet of the model is the project general wallet + the blanket orders' PO wallets only, so a normal
        // order that names the project adds nothing here; '(No Project)' (PO wallets of orders without a project) is no project.
        if (!isRealProjectName(pName) && pName !== GENERAL_WALLET_KEY) return;
        const b = isRealProjectName(pName) ? projectWalletOf(c, pName, Number(bal) || 0) : (Number(bal) || 0);
        if (!map.has(pName)) {
          const projOrders = orders.filter(o => o.status !== OrderStatus.REJECTED && getOrderProjectName(o) === pName && isBlanketLinkedOrder(o));
          map.set(pName, {
            projectName: pName,
            totalBalance: 0,
            allocations: [],
            orders: projOrders
          });
        }
        const entry = map.get(pName)!;
        entry.totalBalance = Math.round((entry.totalBalance + b) * 100) / 100;
        entry.allocations.push({ customer: c, balance: b });
      });
    });

    // Also include any blanket project that has active non-rejected orders even if balance is currently 0
    orders.forEach(o => {
      if (o.status !== OrderStatus.REJECTED && isOrderBlanket(o)) {
        const pName = getOrderProjectName(o);
        if (pName && !map.has(pName)) {
          const projOrders = orders.filter(ord => ord.status !== OrderStatus.REJECTED && getOrderProjectName(ord) === pName && isOrderBlanket(ord));
          if (projOrders.length > 0) {
            map.set(pName, {
              projectName: pName,
              totalBalance: 0,
              allocations: [],
              orders: projOrders
            });
          }
        }
      }
    });

    return Array.from(map.values())
      // R38 B7: every real project in the server's grouped answer stays listed, at 0.00 when it holds no project money (also a
      // project that only a normal order names, which then shows 0.00 with "0 Blanket Orders")
      .filter(item => item.orders.length > 0 || item.totalBalance !== 0 || (isRealProjectName(item.projectName) && item.allocations.length > 0))
      .filter(item => {
        if (!q) return true;
        return (
          item.projectName.toLowerCase().includes(q) ||
          item.allocations.some(a => a.customer.name.toLowerCase().includes(q)) ||
          item.orders.some(o =>
            (o.customerReferenceNumber || '').toLowerCase().includes(q) ||
            (o.internalOrderNumber || '').toLowerCase().includes(q) ||
            (o.customerName || '').toLowerCase().includes(q)
          )
        );
      })
      .sort((a, b) => a.projectName.localeCompare(b.projectName));
  }, [customers, orders, projectWalletSearch, getOrderProjectName, isOrderBlanket, projectWalletOf]);

  const blanketOrdersByMonth = useMemo(() => {
    const q = blanketHistorySearch.trim().toLowerCase();
    const filtered = orders.filter(o => isOrderBlanket(o) && o.status !== OrderStatus.REJECTED).filter(o => {
      if (!q) return true;
      const proj = getOrderProjectName(o).toLowerCase();
      const contract = (o.contractId || o.blanketContractId || '').toLowerCase();
      return (
        (o.internalOrderNumber || '').toLowerCase().includes(q) ||
        (o.customerReferenceNumber || '').toLowerCase().includes(q) ||
        (o.customerName || '').toLowerCase().includes(q) ||
        contract.includes(q) ||
        proj.includes(q)
      );
    });

    const groups = new Map<string, { label: string; orders: CustomerOrder[] }>();
    for (const o of filtered) {
      const dateStr = o.orderDate || o.dataEntryTimestamp;
      const d = dateStr ? new Date(dateStr) : null;
      const valid = d && !isNaN(d.getTime());
      const key = valid ? `${d!.getFullYear()}-${String(d!.getMonth() + 1).padStart(2, '0')}` : 'undated';
      const label = valid ? d!.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : (t('finance.blanketHistory.undatedMonth') || 'Undated');
      if (!groups.has(key)) groups.set(key, { label, orders: [] });
      groups.get(key)!.orders.push(o);
    }

    return Array.from(groups.entries())
      .sort(([keyA], [keyB]) => {
        if (keyA === 'undated') return 1;
        if (keyB === 'undated') return -1;
        return keyB.localeCompare(keyA); // most recent month first
      })
      .map(([key, val]) => ({
        key,
        label: val.label,
        orders: [...val.orders].sort((a, b) =>
          new Date(b.orderDate || b.dataEntryTimestamp || 0).getTime() - new Date(a.orderDate || a.dataEntryTimestamp || 0).getTime()
        ),
      }));
  }, [orders, blanketHistorySearch, isOrderBlanket, getOrderProjectName, t]);

  const downloadCostSheetFile = (fileData: string, fileName: string) => {
    const link = document.createElement('a');
    link.href = fileData.startsWith('uploads/') ? `/${fileData}` : fileData;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const openCostSheetModal = async (order: CustomerOrder, targetItem?: CustomerOrderItem | null) => {
    const item = targetItem || (order.items || []).find(i => i.costSheetFile) || (order.items || [])[0];
    if (!item?.costSheetFile || typeof item.costSheetFile !== 'string') return;
    let fileData = item.costSheetFile;
    if (fileData.startsWith('uploads/')) {
      try {
        const resp = await fetch(`/${fileData}`);
        if (resp.ok) {
          const blob = await resp.blob();
          const reader = new FileReader();
          fileData = await new Promise((res) => {
            reader.onload = () => res(reader.result as string);
            reader.readAsDataURL(blob);
          });
        }
      } catch (e) {
        console.warn('Failed to fetch cost sheet file for preview:', e);
      }
    }
    setCostSheetModalData({
      fileName: plainText(item.costSheetFileName) || `CostSheet-${order.internalOrderNumber || order.customerReferenceNumber}.xlsx`,
      fileData: fileData,
      orderTitle: `${order.internalOrderNumber || ''} ${order.customerReferenceNumber ? `(PO: ${order.customerReferenceNumber})` : ''}`
    });
  };

  const stockOrders = useMemo(() => {
    return orders.filter(o =>
      o.status !== OrderStatus.REJECTED &&
      isInternalStockOrder(o as any) // R36 round 3e (validation 6, OB5): the shared order reading (shared/orderMoney.js isInternalStockOrder, also drops rej_<date>_), the same test as the server
    );
  }, [orders]);

  const filteredStockOrders = useMemo(() => {
    const q = search.toLowerCase().trim();
    return stockOrders.filter(o => {
      if (!q) return true;
      if ((o.internalOrderNumber || '').toLowerCase().includes(q)) return true;
      if ((o.customerReferenceNumber || '').toLowerCase().includes(q)) return true;
      if ((o.status || '').toLowerCase().includes(q)) return true;
      for (const item of (o.items || [])) {
        if (lowerText(item.description).includes(q)) return true;
        for (const comp of (item.components || [])) {
          if (lowerText(comp.description).includes(q)) return true;
          // search gap fix: a stored non-text value in a line field never stops the search
          if (lowerText(comp.componentNumber).includes(q)) return true;
          if (lowerText(comp.poNumber).includes(q)) return true;
          if (lowerText(comp.supplierPartNumber).includes(q)) return true;
          if (lowerText(comp.supplierName).includes(q)) return true;
          if (lowerText(comp.partNumber).includes(q)) return true;
          if (lowerText(comp.rfpId).includes(q)) return true;
          if (lowerText(comp.awardId).includes(q)) return true;
        }
      }
      return false;
    });
  }, [stockOrders, search]);

  // Map total allocated quantities from stock orders across all active non-rejected orders
  const stockAllocationMap = useMemo(() => {
    const map = new Map<string, number>();
    orders.forEach(order => {
      if (order.status === OrderStatus.REJECTED || (order.status as string) === 'REJECTED') return;
      (order.items || []).forEach(item => {
        (item.components || []).forEach(comp => {
          if (comp.allocatedFromStockOrderId) {
            const qty = Number(comp.quantity) || 0;
            const sCompId = comp.allocatedFromStockCompId;
            const descKey = `${comp.allocatedFromStockOrderId}:::${String(comp.description || '').trim().toLowerCase()}`;
            if (sCompId) map.set(sCompId, (map.get(sCompId) || 0) + qty);
            map.set(descKey, (map.get(descKey) || 0) + qty);
          }
        });
      });
    });
    return map;
  }, [orders]);

  const getStockCompRemainingQty = useCallback((orderId: string, item: any, comp: any): number => {
    const descKey = `${orderId}:::${String(comp.description || '').trim().toLowerCase()}`;
    const allocatedTotal = (comp.id && stockAllocationMap.get(comp.id)) || stockAllocationMap.get(descKey) || (comp.allocatedQty || 0);
    if (allocatedTotal > 0) {
      const baseQty = comp.originalQuantity !== undefined
        ? comp.originalQuantity
        : (item.originalQuantity !== undefined
          ? item.originalQuantity
          : (((comp.allocatedQty || 0) > 0)
            ? ((Number(comp.quantity) || 0) + comp.allocatedQty)
            : (Number(comp.quantity) || 0)));
      return Math.max(0, Number((baseQty - allocatedTotal).toFixed(3)));
    }
    return Number(comp.quantity) || 0;
  }, [stockAllocationMap]);

  const getStockCompAllocatedQty = useCallback((orderId: string, item: any, comp: any): number => {
    const descKey = `${orderId}:::${String(comp.description || '').trim().toLowerCase()}`;
    return (comp.id && stockAllocationMap.get(comp.id)) || stockAllocationMap.get(descKey) || (comp.allocatedQty || 0);
  }, [stockAllocationMap]);

  const getStockCompCategory = useCallback((comp: any, remainingQty: number): 'inside_stock' | 'in_transition' | 'not_ordered' => {
    const isReceived = comp.status === 'RECEIVED' || comp.status === 'IN_STOCK' || (comp.receivedQty !== undefined && comp.receivedQty >= remainingQty && remainingQty > 0);
    if (isReceived) return 'inside_stock';
    const isOrdered = comp.status === 'ORDERED' || Boolean(comp.poNumber) || Boolean(comp.sendPoId);
    if (isOrdered) return 'in_transition';
    return 'not_ordered';
  }, []);

  const getStockCompReceivedQty = useCallback((orderId: string, item: any, comp: any): number => {
    const remainingQty = getStockCompRemainingQty(orderId, item, comp);
    if (remainingQty <= 0) return 0;
    const statusUpper = String(comp.status || '').toUpperCase();
    if (statusUpper === 'RECEIVED' || statusUpper === 'IN_STOCK') {
      const rec = comp.receivedQty !== undefined ? Number(comp.receivedQty) : remainingQty;
      return Math.max(0, Math.min(remainingQty, rec));
    }
    if (comp.receivedQty !== undefined && Number(comp.receivedQty) > 0) {
      return Math.max(0, Math.min(remainingQty, Number(comp.receivedQty)));
    }
    return 0;
  }, [getStockCompRemainingQty]);

  const stockStats = useMemo(() => {
    let grandTotalInventoryValue = 0; // Physically received in inventory only!
    let totalCommittedPipeline = 0;   // In inventory + in transit + pending
    let insideStockValue = 0;
    let inTransitionValue = 0;
    let notOrderedValue = 0;

    let insideStockCount = 0;
    let inTransitionCount = 0;
    let notOrderedCount = 0;
    let totalComponentsCount = 0;
    let fulfilledOrdersCount = 0;
    let activeOrdersCount = 0;

    stockOrders.forEach(o => {
      if (o.status === OrderStatus.REJECTED) return; // already filtered, extra guard
      if (o.status === OrderStatus.FULFILLED) fulfilledOrdersCount++;
      else activeOrdersCount++;

      (o.items || []).forEach(it => {
        (it.components || []).forEach(c => {
          if (c.status === 'CANCELLED') return;
          const remainingQty = getStockCompRemainingQty(o.id, it, c);
          const unitCost = Number(c.unitCost) || 0;
          const receivedQty = getStockCompReceivedQty(o.id, it, c);
          const receivedVal = receivedQty * unitCost;
          const unreceivedQty = Math.max(0, remainingQty - receivedQty);
          const unreceivedVal = unreceivedQty * unitCost;

          totalComponentsCount++;

          // DYNAMIC RULE: ONLY ADD TO GRAND TOTAL OF INVENTORY IF RECEIVED IN INVENTORY!
          if (receivedQty > 0) {
            grandTotalInventoryValue += receivedVal;
            insideStockValue += receivedVal;
            insideStockCount++;
          }

          const cat = getStockCompCategory(c, remainingQty);
          if (cat === 'inside_stock') {
            if (receivedQty === 0 && unreceivedQty > 0) {
              grandTotalInventoryValue += unreceivedVal;
              insideStockValue += unreceivedVal;
              insideStockCount++;
            }
          } else if (cat === 'in_transition') {
            inTransitionValue += unreceivedVal;
            inTransitionCount++;
          } else {
            notOrderedValue += unreceivedVal;
            notOrderedCount++;
          }

          totalCommittedPipeline += (remainingQty * unitCost);
        });
      });
    });

    return {
      totalOrders: stockOrders.length,
      activeOrdersCount,
      fulfilledOrdersCount,
      totalStockValue: grandTotalInventoryValue, // Strictly received inventory!
      grandTotalInventoryValue,
      totalCommittedPipeline,
      totalComponentsCount,
      insideStockValue,
      insideStockCount,
      inTransitionValue,
      inTransitionCount,
      notOrderedValue,
      notOrderedCount
    };
  }, [stockOrders, getStockCompRemainingQty, getStockCompReceivedQty, getStockCompCategory]);

  const ordersWithPL = useMemo(() => orders.map(o => ({ ...o, pl: getPL(o) })), [orders, getPL]);

  const filteredOrders = useMemo(() => {
    const q = search.toLowerCase().trim();
    const filtered = ordersWithPL.filter(o => {
      if (isInternalStockOrder(o as any)) return false; // R36 round 3e (validation 6, OB5): the shared order reading (shared/orderMoney.js isInternalStockOrder, also drops rej_<date>_), the same test as the server
      if (o.status === OrderStatus.REJECTED) return false;
      // R38 B11 (row 43): the Active scope (default) is the list as before (no FULFILLED); the Fulfilled scope lists only FULFILLED orders.
      if (dashboardIds) { if (!dashboardIds.has(o.id)) return false; }
      else if (orderListScope === 'fulfilled' ? o.status !== OrderStatus.FULFILLED : o.status === OrderStatus.FULFILLED) return false;
      if (!q) return true;

      // 1. Internal order number & Customer PO reference
      if ((o.internalOrderNumber || '').toLowerCase().includes(q)) return true;
      if ((o.customerReferenceNumber || '').toLowerCase().includes(q)) return true;

      // 2. Customer name
      if ((o.customerName || '').toLowerCase().includes(q)) return true;

      // 3. Invoice number
      if ((o.invoiceNumber || '').toLowerCase().includes(q)) return true;
      if ((o.invoices || []).some(i => i && String(i.number || '').toLowerCase().includes(q))) return true;

      // 4. Contract & Project Name search (supports matching any part of project name, 'project', or 'non-project')
      if ((o.contractId || '').toLowerCase().includes(q)) return true;
      if ((o.blanketContractId || '').toLowerCase().includes(q)) return true;

      const proj = getOrderProjectName(o).toLowerCase();
      const hasProj = Boolean(proj);

      if (hasProj) {
        if (proj.includes(q)) return true;
        if (`project: ${proj}`.includes(q)) return true;
        if (`project ${proj}`.includes(q)) return true;
        if (q === 'project' || q === 'projects' || (q.length >= 3 && 'project'.includes(q))) return true;
        const tokens = q.split(/\s+/).filter(Boolean);
        if (tokens.length > 1 && tokens.every(tok => proj.includes(tok))) return true;
      } else {
        if ('non-project non project nonproject non_project'.includes(q) || q === 'non' || q === 'non-project' || q === 'non project') return true;
      }

      // 5. Dates
      const orderDateRaw = (o.orderDate || '').toLowerCase();
      const orderDateFormatted = o.orderDate ? new Date(o.orderDate).toLocaleDateString().toLowerCase() : '';
      if (orderDateRaw.includes(q) || orderDateFormatted.includes(q)) return true;

      // 6. Status & Currency
      if ((o.status || '').toLowerCase().includes(q)) return true;
      if (getOrderCurrency(o).toLowerCase().includes(q)) return true;

      // 7. Line Items & components
      for (const item of (o.items || [])) {
        if (lowerText(item.description).includes(q)) return true;
        for (const comp of (item.components || [])) {
          if (lowerText(comp.description).includes(q)) return true;
          // search gap fix, as in the first order search above
          if (lowerText(comp.componentNumber).includes(q)) return true;
          if (lowerText(comp.poNumber).includes(q)) return true;
          if (lowerText(comp.supplierPartNumber).includes(q)) return true;
          if (lowerText(comp.supplierName).includes(q)) return true;
          if (lowerText(comp.partNumber).includes(q)) return true;
        }
      }

      return false;
    });

    // v1.0001247 (user report 2026-11-25): the plain '<' / '>' compare broke on an order with an invalid date (shown first as
    // 'Invalid Date'), sorted the status by its code text (alphabet) instead of the workflow rank the other Finance tables use,
    // and compared order numbers as text ('PO-10' before 'PO-9'). The shared sortRows rule is used now (numbers, dates,
    // natural text, status rank, empty last, stable ties). History no longer shares this state (historySort, v1.0001247).
    const key = sortConfig.key;
    const value = (o: any): unknown => {
      if (key === 'markupPct' || key === 'grossRevenue' || key === 'paid' || key === 'outstanding') return o.pl ? o.pl[key] : null;
      // v1.0001244: the Currency header sorted on a field the order does not carry (no effect); sort on the order's currency
      if (key === 'currency') return getOrderCurrency(o) || '';
      if (key === 'status') return orderStatusRank(o.status);
      if (key === 'orderDate') return asDate(o.orderDate);
      return o[key];
    };
    const sorted = sortRows(filtered, value, sortConfig.direction);

    return sorted;
  }, [ordersWithPL, search, sortConfig, getOrderProjectName, orderListScope, dashboardIds]);

  const ordersSummaryMetrics = useMemo(() => {
    let totalGrossRevenue = 0;
    let totalNetRevenue = 0;
    let totalPaid = 0;
    let totalCustomerAR = 0;
    let totalWIP = 0;
    let totalSupplierAP = 0;
    let totalCostWithoutPayable = 0; // ERP-CARD-SUPPAP-OUTSRC / -OWNSTOCK: own-stock parts and outsourcing parts with no supplier (a cost, not 'Committed Supplier AP')
    let totalCustomerAdvances = 0;
    let totalRecognizedOutputTax = 0;
    let totalInputTax = 0;
    let totalNetTaxOwed = 0;
    let totalRealizedProfit = 0;
    let totalProjectedProfit = 0;
    let totalAssets = 0;
    let totalLiabilitiesAndProfit = 0;
    let balancedOrdersCount = 0;
    const totalOrdersCount = filteredOrders.length;

    filteredOrders.forEach(o => {
      const pl = (o as any).pl || getPL(o);
      totalGrossRevenue += (pl.grossRevenue || 0);
      totalNetRevenue += (pl.revenue || 0);
      totalPaid += (pl.paid || 0);
      totalCustomerAR += (pl.customerAR || 0);
      totalWIP += (pl.wip || 0);
      totalSupplierAP += (pl.supplierAP || 0);
      totalCostWithoutPayable += (pl.costWithoutPayable || 0); // already inside pl.poLiabilitiesAndProfit, so the Variance holds
      totalCustomerAdvances += (pl.customerAdvance || 0);
      totalRecognizedOutputTax += (pl.recognizedOutputTax || 0);
      totalInputTax += (pl.inputTax || 0);
      totalNetTaxOwed += (pl.netTaxOwed || 0);
      totalRealizedProfit += (pl.realizedProfit || 0);
      totalProjectedProfit += (pl.projectedProfit || 0);
      totalAssets += (pl.poAssets || 0);
      totalLiabilitiesAndProfit += (pl.poLiabilitiesAndProfit || 0);
      if (pl.isPoBalanced) {
        balancedOrdersCount++;
      }
    });

    const totalVariance = Math.abs(totalAssets - totalLiabilitiesAndProfit);
    const isOverallBalanced = totalVariance < 1.0;

    return {
      totalGrossRevenue,
      totalNetRevenue,
      totalPaid,
      totalCustomerAR,
      totalWIP,
      totalSupplierAP,
      totalCostWithoutPayable,
      totalCustomerAdvances,
      totalRecognizedOutputTax,
      totalInputTax,
      totalNetTaxOwed,
      totalRealizedProfit,
      totalProjectedProfit,
      totalAssets,
      totalLiabilitiesAndProfit,
      totalVariance,
      isOverallBalanced,
      balancedOrdersCount,
      totalOrdersCount
    };
  }, [filteredOrders, getPL]);

  const isOrderMatchingMetricFilter = useCallback((o: CustomerOrder, filter: OrderMetricFilter): boolean => {
    if (filter === 'gross_revenue') return true;
    const pl = (o as any).pl || getPL(o);
    switch (filter) {
      case 'paid':
        return (pl.paid || 0) > 0.001;
      case 'customer_ar':
        return (pl.customerAR || 0) > 0.001;
      case 'wip':
        return (pl.wip || 0) > 0.001;
      case 'supplier_ap':
        return (pl.supplierAP || 0) > 0.001;
      case 'customer_advances':
        return (pl.customerAdvance || 0) > 0.001;
      case 'net_vat':
        return (pl.recognizedOutputTax || 0) > 0.001 || (pl.inputTax || 0) > 0.001 || Math.abs(pl.netTaxOwed || 0) > 0.001;
      case 'variance':
        return !ordersSummaryMetrics.isOverallBalanced
          ? (!pl.isPoBalanced || (pl.poVariance || 0) >= 0.05)
          : (pl.isPoBalanced === true);
      default:
        return true;
    }
  }, [getPL, ordersSummaryMetrics.isOverallBalanced]);

  const metricFilteredOrders = useMemo(() => {
    if (orderMetricFilter === 'gross_revenue') {
      return filteredOrders;
    }
    return filteredOrders.filter(o => isOrderMatchingMetricFilter(o, orderMetricFilter));
  }, [filteredOrders, orderMetricFilter, isOrderMatchingMetricFilter]);

  type FinanceOrderDisplayItem =
    | {
        type: 'standard';
        order: CustomerOrder;
        orderIdx: number;
      }
    | {
        type: 'blanket_project_group';
        groupId: string;
        projectName: string;
        latestOrder: CustomerOrder;
        orders: CustomerOrder[];
        firstOrderIndex: number;
      }
    | {
        type: 'blanket_single';
        order: CustomerOrder;
        orderIdx: number;
      };

  const groupedFinanceOrderItems = useMemo<FinanceOrderDisplayItem[]>(() => {
    const items: FinanceOrderDisplayItem[] = [];
    const processedProjects = new Set<string>();

    metricFilteredOrders.forEach((o, idx) => {
      const isBlanket = isOrderBlanket(o);
      const projName = getOrderProjectName(o);

      if (isBlanket && projName) {
        // wallet use fix 2 (V2-G1): one card per project as the server keeps it (shared projectKey), so the card's PROJECT WALLET
        // badge is the wallet of the orders it lists ("PR-Q" and "pr-q" are two projects with two wallets)
        const normProj = projectKey(projName);
        if (processedProjects.has(normProj)) {
          // Already grouped with the first sorted order of this project!
          return;
        }
        processedProjects.add(normProj);

        // Find all blanket orders matching this project name from metricFilteredOrders
        const matchingOrders = metricFilteredOrders.filter(
          other => isOrderBlanket(other) && projectKey(getOrderProjectName(other)) === normProj
        );

        // Sort matching orders by date descending so the latest order is at index 0
        const sortedByDate = [...matchingOrders].sort((a, b) => {
          const tA = new Date(a.orderDate || a.dataEntryTimestamp || 0).getTime();
          const tB = new Date(b.orderDate || b.dataEntryTimestamp || 0).getTime();
          return tB - tA;
        });

        const latestOrder = sortedByDate[0] || o;

        items.push({
          type: 'blanket_project_group',
          groupId: `proj_blanket_${normProj.replace(/\s+/g, '_')}`,
          projectName: projName,
          latestOrder,
          orders: sortedByDate,
          firstOrderIndex: idx,
        });
      } else if (isBlanket && !projName) {
        items.push({
          type: 'blanket_single',
          order: o,
          orderIdx: idx,
        });
      } else {
        items.push({
          type: 'standard',
          order: o,
          orderIdx: idx,
        });
      }
    });

    return items;
  }, [metricFilteredOrders, isOrderBlanket, getOrderProjectName]);
  // A line of a time plan opens its one order: the order is shown with all its details, once (t279).
  const openedLine = useRef<FinanceDashboardFilter | null>(null);
  useEffect(() => {
    if (!dashboardFilter?.line || dashboardFilter.poKeys || dashboardFilter.orderIds.length !== 1 || openedLine.current === dashboardFilter || !groupedFinanceOrderItems.length) return;
    openedLine.current = dashboardFilter;
    setExpandedOrderIds(Object.fromEntries(groupedFinanceOrderItems.flatMap(item => item.type === 'blanket_project_group' ? [[item.groupId, true], ...item.orders.map(o => [o.id, true])] : [[item.order.id, true]])));
  }, [dashboardFilter, groupedFinanceOrderItems]);


  const handleRecordAndGenerateReceipt = async () => {
    if (!decisionModal || decisionModal.type !== 'payment') return;
    const amt = parseFloat(paymentAmount) || 0;
    if (amt <= 0) {
      setErrorMsg("Amount must be greater than zero");
      return;
    }
    // R36 B3: a cash payment names the cash box / bank it came into (a payment taken fully from the wallet moves no cash)
    // R39: also a part-wallet payment names the account of its cash part; a payment taken fully from the wallet needs none
    const cashPartR = paymentCashPart(orders.find(o => o.id === decisionModal.entityId), amt, useCustomerWallet);
    if (cashPartR > 0.004 && !payMoneyAccount) { setErrorMsg(moneyAccountMissingText(language === 'ar')); return; }
    const sendAccountR = cashPartR > 0.004 ? (payMoneyAccount || undefined) : undefined;
    // usdwfix: a stale Apply from Wallet tick on an order in another currency saves nothing
    const staleTick = useCustomerWallet ? staleWalletTick(orders.find(o => o.id === decisionModal.entityId), amt) : null;
    if (staleTick) { setErrorMsg(staleTick); dropWalletTick(staleTick); return; } // usdwfix2: tick cleared at once

    setIsProcessing(true);
    try {
      const seqR = payWinSeq.current; // v1.0001347 (ERP-USDWALLET-OBS)
      const freshStale = await freshStaleWalletTick(decisionModal.entityId, amt); // usdwfix, usdwfix2: every pay-from-wallet, order + wallet
      if (seqR !== payWinSeq.current) return; // window closed or another window opened meanwhile: nothing is sent and the other window is left as it is
      if (freshStale) { setErrorMsg(freshStale.why); if (!freshStale.keepTick) dropWalletTick(freshStale.why); await fetchData(); return; }
      const updatedOrder = await dataService.recordPayment(decisionModal.entityId, amt, comment.trim() || 'Payment received', useCustomerWallet, sendAccountR);
      setPayMoneyAccount('');
      let grossRev = 0;
      (updatedOrder.items || []).forEach((it: any) => grossRev += (getItemEffectiveQty(it) * it.pricePerUnit * (1 + (it.taxPercent / 100))));
      const totalPaidNow = asList<any>(updatedOrder.payments).reduce((s: number, p: any) => s + (isObj(p) ? numOf(p.amount) : 0), 0); // second gap fix (sweep)
      const lastPayment: any = asList<any>(updatedOrder.payments).filter((x: any) => isObj(x)).slice(-1)[0];
      const previousPayments: any[] = asList<any>(updatedOrder.payments).filter((x: any) => isObj(x)).slice(0, -1);

      setIsDownloadingReceipt(true);
      setPaymentInvoiceData({
        order: updatedOrder,
        paymentAmount: amt,
        receiptNumber: plainText(lastPayment?.receiptNumber) || `RCV-${(updatedOrder.internalOrderNumber || '').replace(/[^\w]/g, '').slice(-6)}-${String(updatedOrder.payments?.length || 1).padStart(2, '0')}-${Date.now().toString().slice(-4)}`,
        isFinal: totalPaidNow >= grossRev,
        previousPayments
      });

      await fetchData();
      closeModals();
    } catch (e: any) {
      setErrorMsg((language === 'ar' && e && e.errorAr) ? e.errorAr : (e.message || "Action failed")); // R36 B3b (G1): Arabic refusal on an Arabic screen
    } finally {
      setIsProcessing(false);
    }
  };

  const handleExecuteDecision = async () => {
    if (!decisionModal) return;
    if (!['billing', 'payment'].includes(decisionModal.type) && !comment.trim()) { setErrorMsg(decisionModal.type === 'cancelPayment' ? (language === 'ar' ? 'اكتب سبب إلغاء الدفعة' : 'A reason is required to void a payment') : "Audit memo is mandatory"); return; }

    setIsProcessing(true);
    try {
      switch (decisionModal.type) {
        case 'orderHold': await dataService.setOrderHold(decisionModal.entityId, !decisionModal.currentValue, comment); break;
        case 'orderReject': await dataService.rejectOrder(decisionModal.entityId, comment); break;
        case 'customerHold': await dataService.setCustomerHold(decisionModal.entityId, !decisionModal.currentValue, comment); break;
        case 'supplierBlacklist':
          if (decisionModal.currentValue) await dataService.removeSupplierBlacklist(decisionModal.entityId, comment);
          else await dataService.blacklistSupplier(decisionModal.entityId, comment);
          break;
        case 'marginRelease': await dataService.releaseMarginBlock(decisionModal.entityId, comment); break;
        case 'billing': await dataService.issueInvoice(decisionModal.entityId); break;
        case 'payment': {
          const amt = parseFloat(paymentAmount) || 0;
          if (amt <= 0) throw new Error("Amount must be greater than zero");
          const cashPartE = paymentCashPart(orders.find(o => o.id === decisionModal.entityId), amt, useCustomerWallet); // R39
          if (cashPartE > 0.004 && !payMoneyAccount) throw new Error(moneyAccountMissingText(language === 'ar'));
          const staleTick = useCustomerWallet ? staleWalletTick(orders.find(o => o.id === decisionModal.entityId), amt) : null; // usdwfix
          if (staleTick) { dropWalletTick(staleTick); throw new Error(staleTick); } // usdwfix2: tick cleared at once
          const seqE = payWinSeq.current; // v1.0001347 (ERP-USDWALLET-OBS)
          const freshStale = await freshStaleWalletTick(decisionModal.entityId, amt); // usdwfix2: every pay-from-wallet, order + wallet
          if (seqE !== payWinSeq.current) return; // window closed or another window opened meanwhile: nothing is sent
          if (freshStale) { if (!freshStale.keepTick) dropWalletTick(freshStale.why); await fetchData(); throw new Error(freshStale.why); }
          await dataService.recordPayment(decisionModal.entityId, amt, comment.trim() || 'Payment received', useCustomerWallet, cashPartE > 0.004 ? (payMoneyAccount || undefined) : undefined);
          setPayMoneyAccount('');
          break;
        }
        case 'cancelInvoice': await dataService.cancelInvoice(decisionModal.entityId, comment); break;
        case 'correctInvoice': await dataService.correctInvoice(decisionModal.entityId, comment); break; // ERP-LATE-INVOICE-CORRECTION
        case 'cancelPayment': await dataService.cancelPayment(decisionModal.entityId, decisionModal.extraData.index, comment, decisionModal.extraData.receiptNumber ?? '', Number(decisionModal.extraData.amount)); break; // R36 round 2 (G5)
        case 'revertToSourcing': await dataService.revertInvoicedOrderToSourcing(decisionModal.entityId, comment); break;
      }
      await fetchData();
      closeModals();
    } catch (e: any) {
      setErrorMsg((language === 'ar' && e && e.errorAr) ? e.errorAr : correctionText(voidRefusalText(e.message || "Action failed", language), language)); // R36 round 3n: Arabic void refusal text on an Arabic screen; B2: negative payment / invoice void refusals; R36 B3b (G1): server errorAr first
    } finally {
      setIsProcessing(false);
    }
  };

  const closeModals = () => { setDecisionModal(null); setComment(''); setPaymentAmount(''); setDispatchReceiptInputs({}); setErrorMsg(null); setUseCustomerWallet(false); setWalletTickSnap(null); setWalletTickNote(null); };

  // --- Blanket Contracts (Finance Operations) state & handlers ---
  const [settleModal, setSettleModal] = useState<{ contract: CustomerOrder } | null>(null);
  const [settleOrderId, setSettleOrderId] = useState('');
  const [finReqModal, setFinReqModal] = useState<{ contract: CustomerOrder } | null>(null);
  const [finReqMemo, setFinReqMemo] = useState('');
  const [finReqAmount, setFinReqAmount] = useState('');
  const [finReqTarget, setFinReqTarget] = useState('');
  const [contractMsg, setContractMsg] = useState<string | null>(null);

  const blanketSettlingOrders = useMemo(() => {
    const map: Record<string, CustomerOrder[]> = {};
    orders.forEach(o => {
      if (o.isSettlingOrder && o.blanketContractId) {
        const key = o.blanketContractId;
        if (!map[key]) map[key] = [];
        map[key].push(o);
      }
    });
    return map;
  }, [orders]);

  const handleSettleBlanket = async () => {
    if (!settleModal || !settleOrderId.trim()) { setContractMsg('Enter the settling order ID'); return; }
    setContractMsg(null);
    try {
      const target = settleOrderId.trim();
      // Accept either the internal order number or the raw record ID
      const linked = orders.find(o => o.id === target || o.internalOrderNumber === target);
      if (!linked) { setContractMsg('Settling order not found'); return; }
      const closed: any = await dataService.settleBlanketOrder(settleModal.contract.id, linked.id);
      setSettleModal(null);
      setSettleOrderId('');
      await fetchData();
      // R38 B11 (row 44): say what the close did (whole contract closed; over-payment to the general wallet, under-payment stays in AR)
      if (closed && closed.contractClosed) {
        const num = closed.internalOrderNumber || settleModal.contract.internalOrderNumber;
        const moved = Number(closed.surplusMovedToWallet) || 0;
        // R38 B11 fix (validation G2): the close sums the called-off quantities (ordered or altered) of the call-offs, not what was
        // delivered; the texts say "called-off gross" (the server field keeps its old name closedDeliveredGross, the close log is unchanged).
        const gross = Number(closed.closedDeliveredGross) || 0;
        alert(language === 'ar'
          ? `تم إغلاق العقد الإطاري ${num} كاملًا وتسوية كل طلبات السحب التابعة له (يحتفظ كل طلب سحب بحالته). القيمة الإجمالية لكميات طلبات السحب ${gross.toLocaleString()}. ${moved > 0 ? `أضيف ${moved.toLocaleString()} إلى المحفظة العامة للعميل.` : 'لم تتحرك أي أموال إلى المحفظة؛ أي مبلغ غير مدفوع يبقى في حسابات العملاء المدينة.'}`
          : `Blanket contract ${num} is closed and all its call-offs are settled (each call-off keeps its own status). Called-off gross ${gross.toLocaleString()}. ${moved > 0 ? `${moved.toLocaleString()} moved to the customer general wallet.` : 'No money moved to the wallet; any unpaid amount stays in Accounts Receivable.'}`);
      }
    } catch (e: any) {
      setContractMsg(e.message || 'Settlement failed');
    }
  };

  const handleFinancialRequest = async () => {
    if (!finReqModal) return;
    setContractMsg(null);
    try {
      const amount = finReqAmount ? parseFloat(finReqAmount) : undefined;
      const targetId = finReqTarget
        ? (orders.find(o => o.id === finReqTarget || o.internalOrderNumber === finReqTarget)?.id || finReqTarget)
        : undefined;
      await dataService.financialRequest(finReqModal.contract.id, finReqMemo, amount, targetId);
      setFinReqModal(null);
      setFinReqMemo('');
      setFinReqAmount('');
      setFinReqTarget('');
      await fetchData();
      alert('Financial Request logged successfully. It is now visible in Finance Operations.');
    } catch (e: any) {
      setContractMsg(e.message || 'Failed to log financial request');
    }
  };

  const handleInlineDispatchAuth = async (orderId: string, itemId: string) => {
    const qtyStr = dispatchReceiptInputs[itemId];
    const qty = parseFloat(qtyStr);
    if (isNaN(qty) || qty <= 0) {
      alert("Please enter a valid authorization quantity greater than 0.");
      return;
    }
    setIsProcessing(true);
    try {
      await dataService.approveDispatchReceipt(orderId, [{ itemId, qty }], "Inline item-level authorization receipt.");
      setDispatchReceiptInputs(prev => ({ ...prev, [itemId]: '' }));
      await fetchData();
    } catch (e: any) {
      alert(e.message || "Failed to authorize dispatch.");
    } finally {
      setIsProcessing(false);
    }
  };

  // t224: an invoice is printed with its own parts, quantities and taxes
  type PrintInvoice = { id: string; number: string; amount: number; net: number; vat: number; wht: number; issueDate: string; dueDate: string; parts: { lineId: string; description: string; unit: string; qty: number; pricePerUnit: number; taxPercent: number; net: number; vat: number }[] };
  type PrintOrder = CustomerOrder & { printInvoice?: PrintInvoice };
  const [invoicesOf, setInvoicesOf] = useState<CustomerOrder | null>(null);
  const [printOrder, setPrintOrder] = useState<PrintOrder | null>(null);
  const printOrderRef = React.useRef<HTMLDivElement>(null);
  const [isDownloading, setIsDownloading] = useState(false);

  const printInvoice = (order: CustomerOrder, invoice: any) => {
    const items = objList<any>(invoice.parts).map(p => ({ id: p.lineId, description: p.description || p.lineId, unit: p.unit, quantity: p.qty, pricePerUnit: p.pricePerUnit, taxPercent: p.taxPercent, lineTotal: numOf(p.net) + numOf(p.vat) }));
    handleDownloadInvoice({ ...order, invoiceNumber: invoice.number, printInvoice: invoice, items: items as any });
  };
  const handleDownloadInvoice = async (order: PrintOrder) => {
    setPrintOrder(order);
    setTimeout(async () => {
      if (!printOrderRef.current) return;
      setIsDownloading(true);
      try {
        const sheet = printOrderRef.current, box = sheet.getBoundingClientRect();
        const mm = (y: number) => (y - box.top) * 210 / box.width;
        const marks = (name: string) => Array.from(sheet.querySelectorAll(`[${name}]`)).map(x => x.getBoundingClientRect());
        const headBox = marks('data-print-head')[0], rows = marks('data-print-row').map(b => mm(b.bottom)), end = Math.max(0, ...marks('data-print-end').map(b => mm(b.bottom)));
        // the last row takes the lower edge of the table with it
        const table = marks('data-print-table')[0]; if (table && rows.length) rows[rows.length - 1] = mm(table.bottom) + 0.3;
        const canvas = await safeHtml2Canvas(sheet, {
          scale: 2, useCORS: true, backgroundColor: '#ffffff', logging: false,
        });
        const { jsPDF } = await import('jspdf');
        const pdf = new jsPDF('p', 'mm', 'a4');
        const imgWidth = pdf.internal.pageSize.getWidth();
        // an invoice with many parts goes on over the next pages, each with a margin and the column headings; a page ends below a whole row (shared/printPages.js, mm)
        const pageHeight = pdf.internal.pageSize.getHeight();
        const px = canvas.width / imgWidth;
        printPages({ rows, end, head: headBox ? { from: mm(table ? table.top : headBox.top), to: mm(headBox.bottom) } : null, page: pageHeight, top: 12, bottom: 8 }).forEach((pieces, n) => {
          if (n) pdf.addPage();
          pieces.forEach(p => {
            const y0 = Math.round(p.from * px), h = Math.min(canvas.height, Math.round(p.to * px)) - y0;
            if (h <= 0) return;
            const cut = document.createElement('canvas'); cut.width = canvas.width; cut.height = h;
            cut.getContext('2d')!.drawImage(canvas, 0, y0, canvas.width, h, 0, 0, canvas.width, h);
            pdf.addImage(cut.toDataURL('image/png'), 'PNG', 0, p.at, imgWidth, h / px);
          });
        });
        pdf.save(`Invoice-${order.invoiceNumber || order.internalOrderNumber}.pdf`);
      } catch (e) {
        console.error("PDF Fail", e);
        alert("Failed to generate PDF. Check console for details.");
      } finally {
        setIsDownloading(false);
        setPrintOrder(null);
      }
    }, 600);
  };

  // columns of the printed invoice: a price with 3 decimals or an amount of millions stays inside its column
  const PRINT_COLS: React.CSSProperties = { gridTemplateColumns: 'minmax(0, 4fr) minmax(0, 2.2fr) minmax(0, 1.2fr) minmax(0, 1.1fr) minmax(0, 2.5fr)' };
  const printMoney = (n: unknown) => numOf(n).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const getPrintTotal = () => {
    if (!printOrder) return 0;
    if (printOrder.printInvoice) return printOrder.printInvoice.amount;
    return objList<any>(printOrder.items).reduce((sum, item) => sum + (getItemEffectiveQty(item) * item.pricePerUnit), 0);
  };


  // Auto-trigger payment invoice PDF download when paymentInvoiceData is set
  React.useEffect(() => {
    if (!paymentInvoiceData) return;
    setIsDownloadingReceipt(true);
    const timer = setTimeout(async () => {
      const el = paymentInvoiceRef.current;
      if (!el) {
        console.warn('Payment invoice ref not found in DOM');
        setIsDownloadingReceipt(false);
        setPaymentInvoiceData(null);
        return;
      }
      try {
        const canvas = await safeHtml2Canvas(el, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
        });
        const imgData = canvas.toDataURL('image/png');
        const { jsPDF } = await import('jspdf');
        const pdf = new jsPDF('p', 'mm', 'a4');
        const imgWidth = pdf.internal.pageSize.getWidth();
        const imgHeight = (canvas.height * imgWidth) / canvas.width;
        // Handle multi-page if content is tall
        if (imgHeight > pdf.internal.pageSize.getHeight()) {
          let y = 0;
          const pageHeight = pdf.internal.pageSize.getHeight();
          while (y < imgHeight) {
            if (y > 0) pdf.addPage();
            pdf.addImage(imgData, 'PNG', 0, -y, imgWidth, imgHeight);
            y += pageHeight;
          }
        } else {
          pdf.addImage(imgData, 'PNG', 0, 0, imgWidth, imgHeight);
        }
        const safeOrderNum = (paymentInvoiceData.order?.internalOrderNumber || 'Order').replace(/[^\w-]/g, '_');
        const safeReceiptNum = (plainText(paymentInvoiceData.receiptNumber) || 'Receipt').replace(/[^\w-]/g, '_');
        pdf.save(`Receipt-${safeOrderNum}-${safeReceiptNum}.pdf`);
      } catch (e) {
        console.error('Payment Invoice PDF failed:', e);
        alert("Failed to generate Receipt PDF. Check console for details.");
      } finally {
        setIsDownloadingReceipt(false);
        setPaymentInvoiceData(null);
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [paymentInvoiceData]);

  const contractColumns: ColumnDef<any>[] = [
    {
      key: 'id',
      label: language === 'ar' ? 'رقم العقد' : 'Contract ID',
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
      label: language === 'ar' ? 'اسم العميل' : 'Customer Name',
      sortable: true,
      sortValue: (c) => c.customerName,
      render: (c) => <span className="font-bold text-slate-800 text-sm">{c.customerName}</span>
    },
    {
      key: 'settlingOrders',
      label: language === 'ar' ? 'طلبات التسوية' : 'Settling Orders',
      sortable: true,
      sortValue: (c) => {
        const linked = orders.filter(o => o.blanketOrder && o.contractId === c.id && o.status !== OrderStatus.REJECTED);
        return linked.length;
      },
      render: (c) => {
        const linked = orders.filter(o => o.blanketOrder && o.contractId === c.id && o.status !== OrderStatus.REJECTED);
        return (
          <div className="space-y-1">
            {linked.length > 0 ? (
              <span className="px-2 py-0.5 bg-indigo-50 text-indigo-600 border border-indigo-100 rounded text-[9px] font-black uppercase inline-flex items-center gap-1">
                <i className="fa-solid fa-link"></i> {linked.length} {language === 'ar' ? (linked.length === 1 ? 'طلب إطاري' : 'طلبات إطارية') : `Blanket Order${linked.length > 1 ? 's' : ''}`}
              </span>
            ) : (
              <span className="text-[10px] text-slate-400 italic">
                {language === 'ar' ? 'لا توجد طلبات إطارية مرتبطة' : 'No linked blanket orders'}
              </span>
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
      label: language === 'ar' ? 'تاريخ العقد' : 'Contract Date',
      sortable: true,
      // v1.0001248 (validator 5, G3): the date is read with asDate like every other date column; a contract without a readable
      // date shows '-' (it showed today's date) and sorts last in both directions (raw 'not a date' text sorted first descending).
      sortValue: (c) => asDate(c.receivedDate || c.createdAt),
      render: (c) => {
        const t = asDate(c.receivedDate || c.createdAt);
        return (
          <span className="text-xs font-bold text-slate-600">
            {t === null ? '-' : new Date(t).toLocaleDateString()}
          </span>
        );
      }
    },
    {
      key: 'actions',
      label: language === 'ar' ? 'الإجراء' : 'Action',
      sortable: false,
      render: (c) => {
        const linked = orders.filter(o => o.blanketOrder && o.contractId === c.id && ![OrderStatus.FULFILLED, OrderStatus.REJECTED].includes(o.status as OrderStatus));
        if (linked.length === 0) {
          return (
            <span className="text-[10px] text-slate-400 italic">
              {language === 'ar' ? 'لا توجد طلبات إطارية نشطة للتسوية' : 'No active blanket orders to settle'}
            </span>
          );
        }
        return (
          <div className="space-y-2">
            {linked.map(bo => (
              <div key={bo.id} className="flex items-center justify-between gap-3 bg-slate-50 p-2 rounded-xl border border-slate-100">
                <span className="font-mono text-[9px] font-black text-slate-600">{bo.internalOrderNumber}</span>
                <div className="flex gap-1.5">
                  <button
                    onClick={() => { setFinReqModal({ contract: bo }); setContractMsg(null); }}
                    className="px-2.5 py-1.5 bg-slate-900 hover:bg-black text-white rounded-lg text-[9px] font-black uppercase flex items-center gap-1 transition-all"
                    title={language === 'ar' ? 'تسجيل طلب مالي لهذا العقد الإطاري' : 'Log a Financial Request for this blanket contract'}
                  >
                    <i className="fa-solid fa-file-invoice-dollar"></i> {language === 'ar' ? 'طلب مالي' : 'Request'}
                  </button>
                  <button
                    onClick={() => { setSettleModal({ contract: bo }); setContractMsg(null); setSettleOrderId(''); }}
                    className="px-2.5 py-1.5 bg-teal-600 hover:bg-teal-700 text-white rounded-lg text-[9px] font-black uppercase flex items-center gap-1 transition-all"
                    title={language === 'ar' ? 'تسوية = إغلاق العقد الإطاري كاملًا وتسوية كل طلبات السحب (قرار مالي)' : 'Settle = close the whole blanket contract and settle all its call-offs (finance decision)'}
                  >
                    <i className="fa-solid fa-scale-balanced"></i> {language === 'ar' ? 'تسوية' : 'Settle'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        );
      }
    }
  ];

  const sortedAndFilteredContracts = useMemo(() => {
    // default order (no header clicked): oldest contract first, a contract without a readable date last (v1.0001248)
    let result = sortRows([...contracts], (c: any) => asDate(c.receivedDate || c.createdAt), 'asc');

    if (contractSearch.trim()) {
      const q = contractSearch.toLowerCase().trim();
      result = result.filter(c => {
        const linked = orders.filter(o => o.blanketOrder && o.contractId === c.id && o.status !== OrderStatus.REJECTED);
        const linkedMatch = linked.some(bo => 
          bo.internalOrderNumber?.toLowerCase().includes(q) ||
          bo.customerReferenceNumber?.toLowerCase().includes(q)
        );
        const ct = asDate(c.receivedDate || c.createdAt);
        const dateStr = ct === null ? '' : new Date(ct).toLocaleDateString();
        return (
          String(c.id || '').toLowerCase().includes(q) ||
          String(c.customerName || '').toLowerCase().includes(q) ||
          (c.description || '').toLowerCase().includes(q) ||
          (c.targetLineItems || '').toLowerCase().includes(q) ||
          dateStr.includes(q) ||
          linkedMatch
        );
      });
    }

    return result;
  }, [contracts, contractSearch, orders]);

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
        {/* Hidden Full Invoice Template */}
        <div className="fixed -left-[3000px] top-0 overflow-visible">
          {printOrder && (
            <div ref={printOrderRef} className="p-12" style={{ width: '800px', minHeight: '1100px', fontVariantLigatures: 'normal', direction: 'ltr', backgroundColor: '#ffffff', color: '#0f172a' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '40px' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                  {rasterizedLogo && (
                    <div style={{ height: '64px', display: 'flex', alignItems: 'flex-start' }}>
                      <img src={rasterizedLogo} alt="Company Logo" style={{ maxHeight: '100%', maxWidth: '200px', objectFit: 'contain' }} />
                    </div>
                  )}
                  <div style={{ direction: 'rtl', textAlign: 'right', alignSelf: 'flex-start' }}>
                    <div style={{ fontSize: '20px', fontWeight: 900, color: '#0f172a' }}>{config.settings.companyName || 'Nexus ERP'}</div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', whiteSpace: 'pre-line', lineHeight: '1.6' }}>{config.settings.companyAddress || 'Cairo, Egypt'}</div>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                </div>
              </div>
              <div className="border-t-2 border-b-2 py-3 mb-8 flex justify-center items-center" style={{ borderColor: '#e2e8f0' }}>
                <h2 className="text-xl font-black uppercase flex items-center gap-6" style={{ color: '#0f172a' }}><span>TAX INVOICE / فاتورة ضريبية</span></h2>
              </div>
              <div className="grid grid-cols-2 gap-8 mb-10">
                <div className="border-2 divide-y-2" style={{ borderColor: '#0f172a' }}>
                  <div className="grid grid-cols-3">
                    <div className="col-span-1 p-3 border-r-2 font-bold text-xs text-end" style={{ backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#0f172a' }}>Customer:</div>
                    <div className="col-span-2 p-3 font-black text-sm uppercase" style={{ color: '#0f172a' }}>{printOrder.customerName}</div>
                  </div>
                  <div className="grid grid-cols-3">
                    <div className="col-span-1 p-3 border-r-2 font-bold text-xs text-end" style={{ backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#0f172a' }}>Invoice No:</div>
                    <div className="col-span-2 p-3 font-mono font-black text-xs" style={{ color: '#2563eb' }}>{printOrder.invoiceNumber || 'DRAFT'}</div>
                  </div>
                </div>
                <div className="border-2 divide-y-2" style={{ borderColor: '#0f172a' }}>
                  <div className="grid grid-cols-3">
                    <div className="col-span-2 p-3 font-black text-sm text-center tracking-widest" style={{ color: '#0f172a' }}>{printOrder.printInvoice?.issueDate || new Date().toLocaleDateString()}</div>
                    <div className="col-span-1 p-3 border-l-2 font-bold text-xs" style={{ backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#0f172a' }}>Date:</div>
                  </div>
                  {printOrder.printInvoice && (
                    <div className="grid grid-cols-3">
                      <div className="col-span-2 p-3 font-black text-sm text-center tracking-widest" style={{ color: '#0f172a' }}>{printOrder.printInvoice.dueDate}</div>
                      <div className="col-span-1 p-3 border-l-2 font-bold text-xs" style={{ backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#0f172a' }}>Due date:</div>
                    </div>
                  )}
                  <div className="p-3 text-center font-bold text-[10px]" style={{ backgroundColor: '#f8fafc', color: '#0f172a' }}>Tax Authority - Cairo</div>
                  <div className="grid grid-cols-3">
                    <div className="col-span-2 p-3 font-mono font-black text-xs text-center tracking-widest" style={{ color: '#0f172a' }}>522 803 435</div>
                    <div className="col-span-1 p-3 border-l-2 font-bold text-[9px]" style={{ backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#0f172a' }}>Tax ID:</div>
                  </div>
                </div>
              </div>
              <div data-print-table className="border-2 mb-10 min-h-[400px] flex flex-col" style={{ borderColor: '#0f172a' }}>
                <div data-print-head className="grid border-b-2 text-[11px] font-bold text-center" style={{ ...PRINT_COLS, backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#0f172a' }}>
                  <div className="p-3 border-r-2" style={{ borderColor: '#0f172a' }}>{t("finance.billing.description") || "Description"}</div>
                  <div className="px-2 py-3 border-r-2" style={{ borderColor: '#0f172a' }}>{t("common.price") || "Price"}</div>
                  <div className="px-2 py-3 border-r-2" style={{ borderColor: '#0f172a' }}>{t("finance.billing.qty") || "Qty"}</div>
                  <div className="px-2 py-3 border-r-2" style={{ borderColor: '#0f172a' }}>{t("finance.billing.taxPercent") || "Tax %"}</div>
                  <div className="px-2 py-3">Total</div>
                </div>
                {objList<any>(printOrder.items).map(item => (
                  <div key={item.id} data-print-row className="grid border-b-2 text-center font-black text-sm" style={{ ...PRINT_COLS, borderColor: '#0f172a', color: '#0f172a' }}>
                    <div className="p-4 border-r-2 text-start" style={{ borderColor: '#0f172a', overflowWrap: 'anywhere' }}>{plainText(item.description)}</div>
                    <div className="px-2 py-4 border-r-2" style={{ borderColor: '#0f172a' }}>{numOf(item.pricePerUnit).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 6 })}</div>
                    <div className="px-2 py-4 border-r-2" style={{ borderColor: '#0f172a' }}>{getItemEffectiveQty(item)}</div>
                    <div className="px-2 py-4 border-r-2" style={{ borderColor: '#0f172a' }}>{plainText(item.taxPercent)}%</div>
                    <div className="px-2 py-4">{printMoney(printOrder.printInvoice ? item.lineTotal : (getItemEffectiveQty(item) * item.pricePerUnit) * (1 + item.taxPercent / 100))}</div>
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <div data-print-end className="border-2 divide-y-2 font-black" style={{ width: '340px', borderColor: '#0f172a' }}>
                  {printOrder.printInvoice && ([['Net', printOrder.printInvoice.net], ['VAT', printOrder.printInvoice.vat]] as [string, number][]).map(([k, n]) => (
                    <div key={k} className="grid" style={{ gridTemplateColumns: '115px minmax(0, 1fr)' }}>
                      <div className="p-3 border-r-2 text-xs" style={{ borderColor: '#0f172a', color: '#0f172a' }}>{k}</div>
                      <div className="p-3 text-end text-sm" style={{ color: '#0f172a' }}>{printMoney(n)}</div>
                    </div>
                  ))}
                  <div className="grid" style={{ gridTemplateColumns: '115px minmax(0, 1fr)', backgroundColor: '#f1f5f9' }}>
                    <div className="p-3 border-r-2 text-sm uppercase" style={{ borderColor: '#0f172a', color: '#0f172a' }}>GRAND TOTAL</div>
                    <div className="p-3 text-end text-xl" style={{ color: '#0f172a' }}>{printMoney(getPrintTotal())} {getOrderCurrency(printOrder)}</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

      {invoicesOf && <OrderInvoices orderId={invoicesOf.id} name={`${invoicesOf.internalOrderNumber || invoicesOf.id} - ${invoicesOf.customerName}`} onClose={() => setInvoicesOf(null)}
        onPrint={i => printInvoice(invoicesOf, i)} onChanged={() => { fetchData(); }} />}
      {/* Hidden Payment Receipt/Invoice Template */}
      <div className="fixed -left-[3000px] top-0 overflow-visible">
        {paymentInvoiceData && (() => {
          const { order: pOrder, paymentAmount: pAmt, receiptNumber: pReceipt, isFinal, previousPayments: prevPay } = paymentInvoiceData;
          // Calculate gross total
          let grossTotal = 0;
          pOrder.items.forEach((it: any) => grossTotal += (getItemEffectiveQty(it) * it.pricePerUnit * (1 + (it.taxPercent / 100))));
          const totalPaidBefore = prevPay.reduce((s: number, p: any) => s + numOf(p.amount), 0); // second gap fix H1
          const totalPaidOverall = totalPaidBefore + pAmt;
          const remainingBalance = Math.max(0, grossTotal - totalPaidOverall);
          const pCurrency = getOrderCurrency(pOrder);
          const isCustomerArabic = /[\u0600-\u06FF]/.test(pOrder.customerName || '');

          return (
            <div ref={paymentInvoiceRef} className="p-10" style={{ width: '800px', minHeight: '750px', fontVariantLigatures: 'normal', direction: 'ltr', backgroundColor: '#ffffff', color: '#0f172a', fontFamily: "'Segoe UI', Tahoma, Arial, sans-serif" }}>
              {/* Header: Left = Logo & Company Info, Right = Receipt Title Badge */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '24px' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '16px' }}>
                  {rasterizedLogo && (
                    <div style={{ height: '64px', display: 'flex', alignItems: 'flex-start' }}>
                      <img src={rasterizedLogo} alt="Company Logo" style={{ maxHeight: '100%', maxWidth: '200px', objectFit: 'contain' }} />
                    </div>
                  )}
                  <div style={{ direction: 'ltr', textAlign: 'left', alignSelf: 'flex-start' }}>
                    <div style={{ fontSize: '20px', fontWeight: 900, color: '#0f172a', letterSpacing: 0 }}>{config.settings.companyName || 'Nexus ERP'}</div>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', whiteSpace: 'pre-line', lineHeight: '1.6', letterSpacing: 0 }}>{config.settings.companyAddress || 'Cairo, Egypt'}</div>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="border-2 px-4 py-2.5 rounded-xl flex items-center justify-center" style={{ borderColor: isFinal ? '#34d399' : '#60a5fa', backgroundColor: isFinal ? '#ecfdf5' : '#eff6ff' }}>
                    <h2 className="text-sm font-black flex items-center gap-2" style={{ color: isFinal ? '#065f46' : '#1e40af' }}>
                      <span style={{ letterSpacing: '0.5px' }}>{isFinal ? 'FINAL PAYMENT RECEIPT' : 'PARTIAL PAYMENT RECEIPT'}</span>
                      <span style={{ color: isFinal ? '#6ee7b7' : '#93c5fd', margin: '0 4px' }}>/</span>
                      <span style={{ letterSpacing: 0 }}>{isFinal ? 'إيصال سداد نهائي' : 'إيصال سداد جزئي'}</span>
                    </h2>
                  </div>
                </div>
              </div>

              {/* Info Grid */}
              <div className="grid grid-cols-2 gap-8 mb-6">
                <div className="border-2 divide-y-2" style={{ borderColor: '#0f172a' }}>
                  <div className="grid grid-cols-3">
                    <div className="col-span-1 p-2.5 border-r-2 font-bold text-xs text-end" style={{ backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#0f172a', letterSpacing: 0 }}>Customer:</div>
                    <div className="col-span-2 p-2.5 font-black text-sm uppercase" style={{ color: '#0f172a' }}>
                      {pOrder.customerName}
                    </div>
                  </div>
                  <div className="grid grid-cols-3">
                    <div className="col-span-1 p-2.5 border-r-2 font-bold text-xs text-end" style={{ backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#0f172a', letterSpacing: 0 }}>Invoice No:</div>
                    <div className="col-span-2 p-2.5 font-mono font-black text-xs" style={{ color: '#2563eb' }}>{pOrder.invoiceNumber || 'N/A'}</div>
                  </div>
                  <div className="grid grid-cols-3">
                    <div className="col-span-1 p-2.5 border-r-2 font-bold text-xs text-end" style={{ backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#0f172a', letterSpacing: 0 }}>Receipt No:</div>
                    <div className="col-span-2 p-2.5 font-mono font-black text-xs" style={{ color: '#059669' }}>{pReceipt}</div>
                  </div>
                </div>
                <div className="border-2 divide-y-2" style={{ borderColor: '#0f172a' }}>
                  <div className="grid grid-cols-3">
                    <div className="col-span-2 p-2.5 font-black text-sm text-center" style={{ color: '#0f172a', letterSpacing: 0 }}>{new Date().toLocaleDateString()}</div>
                    <div className="col-span-1 p-2.5 border-l-2 font-bold text-xs" style={{ backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#0f172a', letterSpacing: 0 }}>Date:</div>
                  </div>
                  <div className="grid grid-cols-3">
                    <div className="col-span-2 p-2.5 font-mono font-black text-xs text-center" style={{ color: '#0f172a' }}>{pOrder.internalOrderNumber}</div>
                    <div className="col-span-1 p-2.5 border-l-2 font-bold text-[9px]" style={{ backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#0f172a', letterSpacing: 0 }}>Order Ref:</div>
                  </div>
                  <div className="grid grid-cols-3">
                    <div className="col-span-2 p-2.5 font-mono font-black text-xs text-center" style={{ color: '#0f172a', letterSpacing: '0.5px' }}>522 803 435</div>
                    <div className="col-span-1 p-2.5 border-l-2 font-bold text-[9px]" style={{ backgroundColor: '#f8fafc', borderColor: '#0f172a', color: '#0f172a', letterSpacing: 0 }}>Tax ID:</div>
                  </div>
                </div>
              </div>

              {/* Payment Announcement Statement: Side-by-Side English & Arabic */}
              <div className="p-5 rounded-2xl mb-6 border-2" style={{ backgroundColor: isFinal ? '#f0fdf4' : '#f0f9ff', borderColor: isFinal ? '#86efac' : '#bae6fd' }}>
                <div className="grid grid-cols-2 gap-6 divide-x" style={{ borderColor: isFinal ? '#bbf7d0' : '#bae6fd' }}>
                  {/* English Column (Left) */}
                  <div style={{ direction: 'ltr', textAlign: 'left' }} className="pr-3">
                    <div className="flex items-center gap-2 mb-2">
                      <div className="w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px]" style={{ backgroundColor: isFinal ? '#16a34a' : '#0284c7', color: '#ffffff' }}>✓</div>
                      <span className="text-xs font-black uppercase" style={{ color: isFinal ? '#14532d' : '#0c4a6e' }}>Official Payment Statement</span>
                    </div>
                    <div className="text-xs font-bold text-slate-800 leading-relaxed">
                      Received with thanks from <span className="font-black text-slate-900 underline" style={{ textDecorationColor: isFinal ? '#86efac' : '#7dd3fc', direction: isCustomerArabic ? 'rtl' : 'ltr', display: 'inline-block' }}>{pOrder.customerName}</span> the amount of <span className="font-black" style={{ color: isFinal ? '#15803d' : '#0369a1' }}>{pAmt.toLocaleString(undefined, { minimumFractionDigits: 2 })} {pCurrency}</span> as payment for Order Ref: <span className="font-mono font-black text-slate-900">{pOrder.internalOrderNumber}</span>.
                    </div>
                  </div>
                  {/* Arabic Column (Right) */}
                  <div dir="rtl" style={{ textAlign: 'right', letterSpacing: 0 }} className="pl-5">
                    <div className="flex items-center gap-2 mb-2 justify-start">
                      <div className="w-5 h-5 rounded-full flex items-center justify-center font-bold text-[10px]" style={{ backgroundColor: isFinal ? '#16a34a' : '#0284c7', color: '#ffffff' }}>✓</div>
                      <span className="text-xs font-black" style={{ color: isFinal ? '#14532d' : '#0c4a6e', letterSpacing: 0 }}>إشعار استلام سداد معتمد</span>
                    </div>
                    <div className="text-xs font-bold text-slate-800 leading-relaxed space-y-1" style={{ letterSpacing: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'flex-start', gap: '8px' }}>
                        <span style={{ color: isFinal ? '#15803d' : '#0369a1', whiteSpace: 'nowrap', letterSpacing: 0 }}>وصلنا من السادة:</span>
                        <span
                          dir={isCustomerArabic ? 'rtl' : 'ltr'}
                          className="font-black text-slate-900"
                          style={{ display: 'inline-block', direction: isCustomerArabic ? 'rtl' : 'ltr' }}
                        >
                          {pOrder.customerName}
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-start', gap: '8px' }}>
                        <span style={{ color: isFinal ? '#15803d' : '#0369a1', whiteSpace: 'nowrap', letterSpacing: 0 }}>سداداً لأمر البيع:</span>
                        <span className="font-mono font-black text-slate-900" style={{ direction: 'ltr' }}>{pOrder.internalOrderNumber}</span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'flex-start', gap: '8px' }}>
                        <span style={{ color: isFinal ? '#15803d' : '#0369a1', whiteSpace: 'nowrap', letterSpacing: 0 }}>مبلغ وقدره:</span>
                        <span className="font-black" style={{ color: isFinal ? '#15803d' : '#0369a1', direction: 'ltr' }}>{pAmt.toLocaleString(undefined, { minimumFractionDigits: 2 })} {pCurrency}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Financial Status Summary: Order Value, Total Paid, Remaining Left */}
              <div className="border-2 rounded-2xl overflow-hidden mb-6" style={{ borderColor: '#0f172a' }}>
                <div className="grid grid-cols-3 divide-x-2 text-center" style={{ borderColor: '#0f172a' }}>
                  {/* Order Value */}
                  <div className="p-4" style={{ backgroundColor: '#f8fafc' }}>
                    <div className="text-[10px] font-black uppercase text-slate-500 mb-1" style={{ letterSpacing: '0.5px' }}>
                      ORDER VALUE (INCL. TAXES)
                    </div>
                    <div className="text-[11px] font-bold text-slate-500 mb-1.5" style={{ letterSpacing: 0 }}>إجمالي قيمة الطلب شامل الضريبة</div>
                    <div className="text-xl font-black" style={{ color: '#0f172a' }}>
                      {grossTotal.toLocaleString(undefined, { minimumFractionDigits: 2 })} <span className="text-xs font-bold text-slate-500">{pCurrency}</span>
                    </div>
                  </div>

                  {/* Total Paid Overall */}
                  <div className="p-4" style={{ backgroundColor: '#f8fafc' }}>
                    <div className="text-[10px] font-black uppercase text-slate-500 mb-1" style={{ letterSpacing: '0.5px' }}>
                      TOTAL PAID TO DATE
                    </div>
                    <div className="text-[11px] font-bold text-slate-500 mb-1.5" style={{ letterSpacing: 0 }}>إجمالي المسدد حتى تاريخه</div>
                    <div className="text-xl font-black text-emerald-700">
                      {totalPaidOverall.toLocaleString(undefined, { minimumFractionDigits: 2 })} <span className="text-xs font-bold text-slate-500">{pCurrency}</span>
                    </div>
                    {totalPaidBefore > 0 && (
                      <div className="text-[9px] font-bold text-slate-500 mt-0.5">
                        (Previous: {totalPaidBefore.toLocaleString()} + Current: {pAmt.toLocaleString()})
                      </div>
                    )}
                  </div>

                  {/* Left / Remaining */}
                  <div className="p-4" style={{ backgroundColor: isFinal || remainingBalance <= 0 ? '#ecfdf5' : '#fff7ed' }}>
                    <div className="text-[10px] font-black uppercase mb-1" style={{ color: isFinal || remainingBalance <= 0 ? '#065f46' : '#9a3412', letterSpacing: '0.5px' }}>
                      REMAINING BALANCE (LEFT)
                    </div>
                    <div className="text-[11px] font-bold mb-1.5" style={{ color: isFinal || remainingBalance <= 0 ? '#059669' : '#c2410c', letterSpacing: 0 }}>
                      المبلغ المتبقي
                    </div>
                    <div className="text-xl font-black" style={{ color: isFinal || remainingBalance <= 0 ? '#059669' : '#ea580c' }}>
                      {isFinal || remainingBalance <= 0 ? '0.00' : remainingBalance.toLocaleString(undefined, { minimumFractionDigits: 2 })} <span className="text-xs font-bold text-slate-500">{pCurrency}</span>
                    </div>
                    {isFinal || remainingBalance <= 0 ? (
                      <div className="text-[9px] font-black uppercase text-emerald-700 mt-0.5" style={{ letterSpacing: 0 }}>✓ FULLY SETTLED / مسدد بالكامل</div>
                    ) : (
                      <div className="text-[9px] font-bold text-amber-700 mt-0.5">Pending Balance</div>
                    )}
                  </div>
                </div>

                {/* Highlighted Current Payment Bar */}
                <div className="flex justify-between items-center px-6 py-3.5 border-t-2" style={{ borderColor: '#0f172a', backgroundColor: isFinal ? '#dcfce7' : '#e0f2fe' }}>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-black uppercase" style={{ color: isFinal ? '#166534' : '#075985' }}>
                      <span style={{ letterSpacing: '0.5px' }}>THIS RECEIPT AMOUNT</span>
                      <span style={{ color: isFinal ? '#86efac' : '#93c5fd', margin: '0 4px' }}>/</span>
                      <span style={{ letterSpacing: 0 }}>قيمة هذا الإيصال</span>
                    </span>
                    <span className="font-mono text-xs font-bold text-slate-600">({pReceipt})</span>
                    {(() => {
                      // R39: the cash box / bank this payment came into, both languages as the rest of the receipt (none for a payment
                      // taken fully from the wallet: no cash came in)
                      const pr: any = asList(pOrder?.payments).find((x: any) => isObj(x) && x.receiptNumber === pReceipt);
                      if (!pr) return null;
                      if (pr.fromWallet) return <span data-testid="receipt-money-account" className="text-[10px] font-bold text-slate-600">From the customer wallet / من محفظة العميل</span>;
                      const L = maListInnerR39 || [];
                      return <span data-testid="receipt-money-account" className="text-[10px] font-bold text-slate-600">Received into: {moneyAccountLabel(L, pr.moneyAccount, false)} / مستلم في: {moneyAccountLabel(L, pr.moneyAccount, true)}</span>;
                    })()}
                  </div>
                  <div className="text-2xl font-black" style={{ color: isFinal ? '#15803d' : '#0369a1' }}>
                    {pAmt.toLocaleString(undefined, { minimumFractionDigits: 2 })} {pCurrency}
                  </div>
                </div>
              </div>

              {/* Payment History (if any) */}
              {prevPay.length > 0 && (
                <div className="border-t-2 pt-4 mb-4" style={{ borderColor: '#e2e8f0' }}>
                  <div className="text-xs font-black uppercase mb-2" style={{ color: '#94a3b8', letterSpacing: '0.5px' }}>Previous Payments on this Order</div>
                  <div className="border rounded-xl overflow-hidden" style={{ borderColor: '#e2e8f0' }}>
                    {prevPay.map((p: any, idx: number) => (
                      <div key={idx} className="flex justify-between px-4 py-2 text-xs font-bold border-b last:border-0" style={{ borderColor: '#f1f5f9' }}>
                        <span style={{ color: '#64748b' }}>{plainText(p.receiptNumber) || `#${idx + 1}`} — {new Date(p.date).toLocaleDateString()}</span>
                        <span style={{ color: '#1e293b' }}>{numOf(p.amount).toLocaleString()} {pCurrency}</span>
                      </div>
                    ))}
                    <div className="flex justify-between px-4 py-2 text-xs font-black border-t" style={{ backgroundColor: '#f8fafc', borderColor: '#e2e8f0', color: '#0f172a' }}>
                      <span>{t("finance.orders.totalPreviouslyPaid") || "Total Previously Paid"}</span>
                      <span>{totalPaidBefore.toLocaleString()} {pCurrency}</span>
                    </div>
                  </div>
                </div>
              )}

              {/* Signatures & Stamp */}
              <div className="grid grid-cols-2 gap-12 mt-10 pt-6 border-t-2" style={{ borderColor: '#e2e8f0' }}>
                <div className="text-center space-y-10">
                  <div className="text-xs font-black uppercase" style={{ color: '#64748b' }}>
                    <span style={{ letterSpacing: '0.5px' }}>Accountant</span>
                    <span style={{ margin: '0 4px', color: '#94a3b8' }}>/</span>
                    <span style={{ letterSpacing: 0 }}>المحاسب المسؤول</span>
                  </div>
                  <div className="border-b-2 w-48 mx-auto" style={{ borderColor: '#94a3b8' }}></div>
                </div>
                <div className="text-center space-y-10">
                  <div className="text-xs font-black uppercase" style={{ color: '#64748b' }}>
                    <span style={{ letterSpacing: '0.5px' }}>Authorized Signature & Stamp</span>
                    <span style={{ margin: '0 4px', color: '#94a3b8' }}>/</span>
                    <span style={{ letterSpacing: 0 }}>الاعتماد والختم</span>
                  </div>
                  <div className="border-b-2 w-48 mx-auto" style={{ borderColor: '#94a3b8' }}></div>
                </div>
              </div>
            </div>
          );
        })()}
      </div>

      <UnreadableNotice entries={unreadableFigures(orders, { payments: true, supplierPayments })} ar={language === 'ar'} />

      <div className="flex flex-col xl:flex-row justify-between items-start xl:items-center gap-6 w-full">
        <div className="flex flex-col md:flex-row items-start md:items-center gap-4 w-full xl:w-auto overflow-hidden">
          <LanguageToggle />
          {/* The Finance tabs are picked from the side bar (Finance Operations dropdown in App.tsx); the tab bar was removed here. */}
        </div>
        {activeTab === 'supplier_reporting' || activeTab === 'contracts' || activeTab === 'customer_wallets' || activeTab === 'tax_clearances' || activeTab === 'initial_balances' || activeTab === 'financial_position' || activeTab === 'account_status' || activeTab === 'treasury_bank' || activeTab === 'cnp' ? null : activeTab === 'history' ? (
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 w-full xl:w-auto">
            {renderRowsLevelSwitch()}
            <div className="relative w-full xl:w-96">
              <input
                type="text" data-testid="history-search" placeholder={t("finance.history.searchHistory") || (language === 'ar' ? 'بحث في سجل المعاملات...' : "Search transaction history...")}
                className="peer w-full px-5 py-3 pl-12 bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold transition-all shadow-sm"
                value={historySearch} onChange={e => setHistorySearch(e.target.value)}
              />
              <i className="fa-solid fa-magnifying-glass absolute left-5 top-1/2 -translate-y-1/2 text-slate-300"></i>
              {/* What the box searches, under it while typing (as on Finance > Orders) */}
              <div data-testid="history-search-hint" className="hidden peer-focus:block absolute start-0 top-full mt-1.5 z-30 w-full px-3 py-2 bg-white border border-slate-200 rounded-xl shadow-sm text-[11px] font-medium text-slate-500 leading-snug" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                {language === 'ar'
                  ? 'يبحث في رقم الطلب، أمر شراء العميل، العميل، المورد، حالة الطلب، النوع، البيان، السبب، الحسابات، الخزينة / البنك، المبلغ، المرجع، المستخدم والتاريخ.'
                  : 'Searches the order number, customer PO, customer, supplier, order status, type, description, reason, accounts, cash box / bank, amount, reference, user and date.'}
              </div>
            </div>
          </div>
        ) : activeTab === 'ledger' ? (
          <div className="w-full xl:w-96">
            <div className="relative">
              <input
                type="text" data-testid="ledger-search" placeholder={t("finance.history.searchHistory") || (language === 'ar' ? 'بحث في دفتر الأستاذ...' : "Search ledger...")}
                className="peer w-full px-5 py-3 pl-12 bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold transition-all shadow-sm"
                value={search} onChange={e => setSearch(e.target.value)}
              />
              <i className="fa-solid fa-magnifying-glass absolute left-5 top-1/2 -translate-y-1/2 text-slate-300"></i>
            </div>
            <div data-testid="ledger-search-hint" className="text-xs text-slate-500 mt-1 px-1">
              {language === 'ar' ? 'ابحث في الأوصاف، أسماء الحسابات، المجموعات، المبالغ، التواريخ، وتفاصيل المعاملات' : 'Search through descriptions, account names, groups, amounts, dates, and transaction details'}
            </div>
          </div>
        ) : activeTab === 'blanket_history' ? (
          <div className="relative w-full xl:w-96">
            <input
              type="text" placeholder={language === 'ar' ? 'ابحث في الطلبات الإطارية، العقود، المشاريع...' : "Search blanket orders, contracts, projects..."}
              className="w-full px-5 py-3 pl-12 bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold transition-all shadow-sm"
              value={blanketHistorySearch} onChange={e => setBlanketHistorySearch(e.target.value)}
            />
            <i className="fa-solid fa-magnifying-glass absolute left-5 top-1/2 -translate-y-1/2 text-slate-300"></i>
          </div>
        ) : activeTab === 'project_wallets' ? (
          <div className="relative w-full xl:w-96">
            <input
              type="text" placeholder={language === 'ar' ? 'ابحث باسم المشروع، العميل، رقم الطلب...' : "Search project name, customer, order #..."}
              className="w-full px-5 py-3 pl-12 bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold transition-all shadow-sm"
              value={projectWalletSearch} onChange={e => setProjectWalletSearch(e.target.value)}
            />
            <i className="fa-solid fa-magnifying-glass absolute left-5 top-1/2 -translate-y-1/2 text-slate-300"></i>
          </div>
        ) : (
          <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 w-full xl:w-auto">
            {renderRowsLevelSwitch()}
            <div className="relative w-full xl:w-96">
              <input
                type="text" data-testid="finance-search" placeholder={activeTab === 'stock_orders' ? (language === 'ar' ? 'ابحث بأمر المخزون، كود المكون، الوصف...' : "Search stock PO, component SKU, description...") : activeTab === 'blacklist_hold' ? (language === 'ar' ? 'ابحث باسم العميل أو المورد...' : 'Search customer or vendor...') : (language === 'ar' ? 'ابحث بالرقم، أمر الشراء، العميل، المشروع...' : (t("finance.orders.searchOrders") || "Search ID, PO, customer, project (or 'non-project')..."))}
                className="peer w-full px-5 py-3 pl-12 bg-white border-2 border-slate-100 rounded-2xl outline-none focus:border-blue-500 font-bold transition-all shadow-sm"
                value={activeTab === 'blacklist_hold' ? blacklistSearch : search} onChange={e => (activeTab === 'blacklist_hold' ? setBlacklistSearch : setSearch)(e.target.value)}
              />
              <i className="fa-solid fa-magnifying-glass absolute left-5 top-1/2 -translate-y-1/2 text-slate-300"></i>
              {/* The shorter placeholder fits the box; the rest of the old hint shows under the box while typing in it */}
              {activeTab === 'orders' && (
                <div data-testid="finance-search-hint" className="hidden peer-focus:block absolute start-0 top-full mt-1.5 z-30 w-full px-3 py-2 bg-white border border-slate-200 rounded-xl shadow-sm text-[11px] font-medium text-slate-500 leading-snug" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                  {language === 'ar'
                    ? 'يبحث في رقم الطلب، أمر شراء العميل، العميل والمشروع. اكتب "project" أو "non-project" لعرض طلبات المشاريع فقط أو الطلبات بدون مشروع فقط.'
                    : 'Searches the order number, customer PO, customer and project. Type "project" or "non-project" to show only project orders or only non-project orders.'}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {activeTab === 'ledger' && (
        <GeneralLedgerView
          entries={ledgerEntries}
          orders={orders}
          customers={customers}
          suppliers={suppliers}
          supplierPayments={supplierPayments}
          onRefresh={fetchData}
          currentUser={currentUser}
          searchQuery={search}
          ledgerAccounts={config.settings.ledgerAccounts || []}
          config={config}
        />
      )}

      {/* Blanket Contracts Tab — SAP/Oracle-style framework agreements */}
      {activeTab === 'contracts' && (
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-x-auto min-h-[60vh]">
          <div className="px-8 pt-8 pb-4 flex items-center justify-between flex-wrap gap-4 border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-teal-100 text-teal-700 flex items-center justify-center">
                <i className="fa-solid fa-file-contract text-xl"></i>
              </div>
              <div>
                <div className="font-bold text-slate-800 text-lg">
                  {language === 'ar' ? 'العقود الإطارية' : 'Blanket Contracts'}
                </div>
                <div className="text-[12px] text-slate-500 font-medium mt-1">
                  {language === 'ar' ? 'اتفاقيات إطارية — ترتبط طلبات التسوية برقم العقد' : 'Framework agreements — settling orders link to the contract ID'}
                </div>
              </div>
            </div>
            {/* Search Input Box */}
            <div className="relative w-full md:w-80">
              <input
                type="text"
                className="w-full pl-10 pr-4 py-2 border-2 border-slate-100 rounded-xl bg-slate-50 text-xs font-bold outline-none focus:bg-white focus:border-teal-500 transition-all shadow-inner"
                placeholder={language === 'ar' ? 'ابحث برقم العقد، العميل، إلخ...' : "Search contract ID, customer, etc..."}
                value={contractSearch}
                onChange={e => setContractSearch(e.target.value)}
              />
              <i className="fa-solid fa-magnifying-glass absolute left-3.5 top-3 text-slate-400 text-xs"></i>
            </div>
          </div>
          {contractMsg && (
            <div className="mx-8 mt-4 p-4 bg-rose-50 text-rose-600 rounded-2xl text-xs font-bold border border-rose-100 flex items-center gap-3">
              <i className="fa-solid fa-circle-exclamation"></i>{contractMsg}
            </div>
          )}
          <div className="overflow-x-auto">
            <SortableTable
              columns={contractColumns}
              data={sortedAndFilteredContracts}
              rowKey={(c) => c.id}
              emptyMessage={language === 'ar' ? 'لم يتم العثور على عقود إطارية نشطة' : "No active blanket contracts found"}
              storageKey="finance-contracts-table"
              theadClassName="bg-slate-50 text-[12px] font-semibold text-slate-500 border-b"
              firstSortDir="desc"
              sharedSort
            />
          </div>
        </div>
      )}

      {/* Blanket History Tab — blanket orders grouped by month, with each order's latest cost sheet */}
      {activeTab === 'blanket_history' && (
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-x-auto min-h-[60vh]">
          <div className="px-8 pt-8 pb-4 flex items-center gap-3 border-b border-slate-100">
            <div className="w-12 h-12 rounded-2xl bg-indigo-100 text-indigo-700 flex items-center justify-center">
              <i className="fa-solid fa-calendar-days text-xl"></i>
            </div>
            <div>
              <div className="font-black text-slate-800 uppercase tracking-widest text-lg">{t('finance.blanketHistory.title') || 'Blanket Orders History'}</div>
              <div className="text-[10px] text-slate-500 font-bold uppercase mt-1">{t('finance.blanketHistory.subtitle') || "Blanket orders grouped by month, with each order's latest cost sheet"}</div>
            </div>
          </div>

          <div className="p-8 space-y-8">
            {blanketOrdersByMonth.length === 0 && (
              <div className="text-center py-16">
                <i className="fa-solid fa-calendar-xmark text-4xl block mb-3 text-slate-200"></i>
                <div className="text-slate-400 font-bold text-sm uppercase tracking-widest">{t('finance.blanketHistory.noOrders') || 'No blanket orders found'}</div>
              </div>
            )}
            {blanketOrdersByMonth.map(group => (
              <div key={group.key} className="space-y-3">
                <div className="flex items-center gap-3">
                  <div className="text-sm font-black text-slate-800 uppercase tracking-widest">{group.label}</div>
                  <div className="h-px flex-1 bg-slate-100"></div>
                  <span className="text-[9px] font-black uppercase text-slate-400 bg-slate-50 px-2 py-1 rounded-lg border border-slate-200 whitespace-nowrap">
                    {group.orders.length === 1
                      ? (t('finance.blanketHistory.orderCountSingular') || '1 order')
                      : (t('finance.blanketHistory.ordersCount', { count: String(group.orders.length) }) || `${group.orders.length} orders`)}
                  </span>
                </div>
                <div className="overflow-x-auto rounded-2xl border border-slate-200">
                  <table className="w-full text-start" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                    <thead className="bg-slate-50 text-[9px] font-black uppercase text-slate-400 tracking-widest">
                      <tr>
                        <SortTh sorter={fs} table="blanketHistory" col="order" className="px-5 py-3">{t('finance.blanketHistory.order') || 'Order'}</SortTh>
                        <SortTh sorter={fs} table="blanketHistory" col="customer" className="px-5 py-3">{t('finance.blanketHistory.customer') || 'Customer'}</SortTh>
                        <SortTh sorter={fs} table="blanketHistory" col="contract" className="px-5 py-3">{t('finance.blanketHistory.contract') || 'Contract'}</SortTh>
                        <SortTh sorter={fs} table="blanketHistory" col="status" className="px-5 py-3">{t('finance.blanketHistory.status') || 'Status'}</SortTh>
                        <SortTh sorter={fs} table="blanketHistory" col="costSheet" className="px-5 py-3 text-end">{t('finance.blanketHistory.costSheet') || 'Cost Sheet'}</SortTh>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {fs.sort('blanketHistory', group.orders, {
                        order: (o: any) => o.internalOrderNumber, customer: (o: any) => o.customerName,
                        contract: (o: any) => o.contractId || o.blanketContractId, status: (o: any) => orderStatusRank(o.status),
                        costSheet: (o: any) => { const sh = getBlanketOrderLatestCostSheet(o); return sh ? (sh.uploadedAt || sh.fileName || 1) : null; },
                      }).map(o => {
                        const sheet = getBlanketOrderLatestCostSheet(o);
                        const proj = getOrderProjectName(o);
                        const contractRef = o.contractId || o.blanketContractId;
                        return (
                          <tr key={o.id} className="hover:bg-slate-50/70 transition-colors">
                            <td className="px-5 py-3">
                              <div className="font-mono text-xs font-black text-blue-600">{o.internalOrderNumber}</div>
                              {o.customerReferenceNumber && (
                                <div className="text-[9px] text-slate-400 font-bold mt-0.5">PO: {o.customerReferenceNumber}</div>
                              )}
                              {proj && (
                                <div className="text-[9px] text-violet-600 font-bold mt-0.5 inline-flex items-center gap-1">
                                  <i className="fa-solid fa-diagram-project"></i>{proj}
                                </div>
                              )}
                            </td>
                            <td className="px-5 py-3"><span className="font-bold text-slate-700 text-sm">{o.customerName}</span></td>
                            <td className="px-5 py-3">
                              {contractRef ? (
                                <span className="font-mono text-[10px] font-black text-teal-600 uppercase">{contractRef}</span>
                              ) : (
                                <span className="text-[10px] text-slate-300 italic">—</span>
                              )}
                            </td>
                            <td className="px-5 py-3">
                              <span className="px-2 py-1 rounded-lg text-[9px] font-black uppercase bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                                {o.status}
                              </span>
                            </td>
                            <td className="px-5 py-3 text-end">
                              {sheet ? (
                                <button
                                  onClick={() => downloadCostSheetFile(sheet.fileData, sheet.fileName)}
                                  className="px-3 py-1.5 rounded-lg text-[9px] font-black uppercase bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 transition-all inline-flex items-center gap-1.5 whitespace-nowrap"
                                  title={sheet.uploadedAt ? `Uploaded ${new Date(sheet.uploadedAt).toLocaleDateString()}` : 'Download the latest cost sheet on file'}
                                >
                                  <i className="fa-solid fa-file-excel"></i>
                                  {t('finance.blanketHistory.downloadCostSheet') || 'Download Cost Sheet'}
                                </button>
                              ) : (
                                <span className="text-[10px] text-slate-300 italic">{t('finance.blanketHistory.noCostSheet') || 'No cost sheet'}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Customer Wallets Tab — wallet balances moved from CRM to Finance Operations */}
      {activeTab === 'customer_wallets' && (
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-x-auto min-h-[60vh] space-y-6">
          <div className="px-8 pt-8 pb-4 flex items-center justify-between gap-4 flex-wrap border-b border-slate-100">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-700 flex items-center justify-center text-xl shadow-inner">
                <i className="fa-solid fa-wallet"></i>
              </div>
              <div>
                <div className="font-black text-slate-800 uppercase tracking-widest text-lg">
                  {language === 'ar' ? 'حسابات ومحافظ العملاء' : 'Customer Accounts & Wallets'}
                </div>
                <div className="text-[10px] text-slate-500 font-bold uppercase mt-1">
                  {language === 'ar' ? 'مستحقات العملاء، الدفعات المقدمة، الربحية وتسويات العقود الإطارية' : 'Enterprise Customer AR, Advances, Profitability & Blanket Settlements'}
                </div>
              </div>
            </div>

            {/* Sub-view toggles */}
            <div className="flex flex-wrap items-center gap-2 bg-slate-100 p-1.5 rounded-2xl border border-slate-200">
              <button
                type="button"
                onClick={() => setCustomerViewMode('all_accounts')}
                className={`px-4 py-2 rounded-xl text-xs font-black uppercase transition-all flex items-center gap-1.5 cursor-pointer ${
                  customerViewMode === 'all_accounts' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <i className="fa-solid fa-building-columns text-xs"></i>
                <span>{language === 'ar' ? 'جميع حسابات العملاء' : 'All Customer Accounts'}</span>
              </button>
              <button
                type="button"
                onClick={() => setCustomerViewMode('blanket_settlements')}
                className={`px-4 py-2 rounded-xl text-xs font-black uppercase transition-all flex items-center gap-1.5 cursor-pointer ${
                  customerViewMode === 'blanket_settlements' ? 'bg-white text-emerald-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <i className="fa-solid fa-handshake text-xs"></i>
                <span>{language === 'ar' ? 'تسويات العقود الإطارية' : 'Blanket Settlements'}</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('project_wallets')}
                className="px-4 py-2 rounded-xl text-xs font-black uppercase transition-all text-slate-500 hover:text-slate-800 flex items-center gap-1.5 cursor-pointer"
              >
                <i className="fa-solid fa-diagram-project text-xs"></i>
                <span>{language === 'ar' ? 'حسب المشروع' : 'By Project'}</span>
              </button>
            </div>
          </div>

          {/* ALL CUSTOMER ACCOUNTS VIEW */}
          {customerViewMode === 'all_accounts' && (
            <div className="px-8 pb-8 space-y-6">
              {/* 6 Summary Cards: white, as on Finance > Orders; the small line under the number shows on demand (CardDetail) */}
              <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
                <div {...cardOnDemand()} className="group/card p-4 rounded-2xl bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm transition-all">
                  <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1.5">
                    <i className="fa-solid fa-users text-slate-500"></i> {language === 'ar' ? 'العملاء النشطون' : 'Active Customers'}
                  </div>
                  <div className="text-xl font-black text-slate-800 font-mono">
                    {customerAccountsView.length}
                  </div>
                  <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1">
                    {language === 'ar' ? 'باستثناء المخزون الداخلي' : 'Excl. Internal Stock'}
                  </CardDetail>
                </div>

                <div {...cardOnDemand()} className="group/card p-4 rounded-2xl bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm transition-all">
                  <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1.5">
                    <i className="fa-solid fa-file-invoice text-blue-600"></i> {language === 'ar' ? 'المبيعات المفوترة' : 'Invoiced Sales'}
                  </div>
                  <div className="text-xl font-black text-blue-900 font-mono">
                    {customerAccountsView.reduce((s, c) => s + c.totalInvoicedGross, 0).toLocaleString()}
                  </div>
                  <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1">
                    {language === 'ar' ? `صافي: ${customerAccountsView.reduce((s, c) => s + c.totalInvoicedNet, 0).toLocaleString()} ج.م` : `Net: ${customerAccountsView.reduce((s, c) => s + c.totalInvoicedNet, 0).toLocaleString()} L.E.`}
                  </CardDetail>
                </div>

                <div {...cardOnDemand()} className="group/card p-4 rounded-2xl bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm transition-all">
                  <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1.5">
                    <i className="fa-solid fa-money-bill-wave text-emerald-600"></i> {language === 'ar' ? 'التحصيلات النقدية' : 'Cash Collections'}
                  </div>
                  <div className="text-xl font-black text-emerald-900 font-mono">
                    {customerAccountsView.reduce((s, c) => s + c.totalPaid, 0).toLocaleString()}
                  </div>
                  <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1">
                    {language === 'ar' ? 'المحصل حتى تاريخه (ج.م)' : 'Paid to Date (L.E.)'}
                  </CardDetail>
                </div>

                <div {...cardOnDemand()} className="group/card p-4 rounded-2xl bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm transition-all">
                  <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1.5">
                    <i className="fa-solid fa-circle-exclamation text-rose-600"></i> {language === 'ar' ? 'مستحقات العملاء (AR)' : 'Customer AR (Due)'}
                  </div>
                  <div className="text-xl font-black text-rose-900 font-mono">
                    {customerAccountsView.reduce((s, c) => s + c.totalAR, 0).toLocaleString()}
                  </div>
                  <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1">
                    {language === 'ar' ? 'فواتير قيد السداد' : 'Outstanding Invoices'}
                  </CardDetail>
                </div>

                <div {...cardOnDemand()} className="group/card p-4 rounded-2xl bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm transition-all">
                  <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1.5">
                    <i className="fa-solid fa-wallet text-teal-600"></i> {language === 'ar' ? 'الدفعات المقدمة والمحافظ' : 'Advances / Wallets'}
                  </div>
                  <div className="text-xl font-black text-teal-900 font-mono">
                    {customerAccountsView.reduce((s, c) => s + c.combinedWalletBalance, 0).toLocaleString()}
                  </div>
                  <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1">
                    {language === 'ar' ? 'دفعات مقدمة محتجزة' : 'Prepayments Held'}
                  </CardDetail>
                </div>

                <div {...cardOnDemand()} className="group/card p-4 rounded-2xl bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm transition-all">
                  <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center gap-1.5">
                    <i className="fa-solid fa-chart-line text-indigo-600"></i> {language === 'ar' ? 'الأرباح المحققة' : 'Realized Profit'}
                  </div>
                  <div className="text-xl font-black text-indigo-900 font-mono">
                    {customerAccountsView.reduce((s, c) => s + c.totalRealizedProfit, 0).toLocaleString()}
                  </div>
                  <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1">
                    {language === 'ar' ? `تقديري: ${customerAccountsView.reduce((s, c) => s + c.totalProjectedProfit, 0).toLocaleString()} ج.م` : `Est: ${customerAccountsView.reduce((s, c) => s + c.totalProjectedProfit, 0).toLocaleString()} L.E.`}
                  </CardDetail>
                </div>
              </div>

              {/* Search bar (the same box and text in both views) */}
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                {renderCustomerSearch()}
              </div>

              {/* Customer Accounts Master Table */}
              <div className="overflow-x-auto rounded-3xl border border-slate-200 shadow-xs">
                <table className="w-full text-start text-xs" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                  <thead className="bg-slate-100 text-[12px] font-semibold text-slate-500">
                    <tr>
                      <SortTh sorter={fs} table="custAccounts" col="customer" className="px-6 py-4">{language === 'ar' ? 'كيان العميل' : 'Customer Entity'}</SortTh>
                      <SortTh sorter={fs} table="custAccounts" col="orders" className="px-4 py-4 text-center">{language === 'ar' ? 'الطلبات' : 'Orders'}</SortTh>
                      <SortTh sorter={fs} table="custAccounts" col="invoiced" className="px-5 py-4 text-end">{language === 'ar' ? 'المبيعات المفوترة' : 'Invoiced Sales'}</SortTh>
                      <SortTh sorter={fs} table="custAccounts" col="paid" className="px-5 py-4 text-end">{language === 'ar' ? 'المحصل حتى تاريخه' : 'Paid to Date'}</SortTh>
                      <SortTh sorter={fs} table="custAccounts" col="ar" className="px-5 py-4 text-end">{language === 'ar' ? 'مستحقات العملاء (AR)' : 'Customer AR (Due)'}</SortTh>
                      <SortTh sorter={fs} table="custAccounts" col="wallet" className="px-5 py-4 text-end">{language === 'ar' ? 'المحفظة / الدفعات' : 'Wallet / Advances'}</SortTh>
                      <SortTh sorter={fs} table="custAccounts" col="profit" className="px-5 py-4 text-end">{language === 'ar' ? 'الأرباح المحققة' : 'Realized Profit'}</SortTh>
                      <SortTh sorter={fs} table="custAccounts" col="status" className="px-4 py-4 text-center">{language === 'ar' ? 'الحالة' : 'Status'}</SortTh>
                      <th className="px-6 py-4 text-end">{language === 'ar' ? 'الإجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {fs.sort('custAccounts', customerAccountsView
                      .filter(ca => {
                        if (!customerAccountSearch) return true;
                        const q = customerAccountSearch.toLowerCase().trim();
                        return (
                          ca.customer.name.toLowerCase().includes(q) ||
                          (ca.customer.email || '').toLowerCase().includes(q) ||
                          ca.orders.some(o => (o.projectName || '').toLowerCase().includes(q) || (o.internalOrderNumber || '').toLowerCase().includes(q))
                        );
                      })
                      , {
                        customer: (ca: any) => ca.customer.name, orders: (ca: any) => ca.orderCount, invoiced: (ca: any) => ca.totalInvoicedGross,
                        paid: (ca: any) => ca.totalPaid, ar: (ca: any) => ca.totalAR, wallet: (ca: any) => ca.combinedWalletBalance,
                        profit: (ca: any) => ca.totalRealizedProfit, status: (ca: any) => customerAccountStatusRank(ca.status),
                      }).map(ca => {
                        const isExpanded = Boolean(expandedCustomerIds[ca.customer.id]);
                        return (
                          <React.Fragment key={ca.customer.id}>
                            <tr className="hover:bg-slate-50/80 transition-colors">
                              <td className="px-6 py-4">
                                <div className="flex items-center gap-3">
                                  <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center shrink-0 font-black">
                                    <i className="fa-solid fa-building"></i>
                                  </div>
                                  <div>
                                    <div className="font-black text-slate-800 text-sm">{ca.customer.name}</div>
                                    <div className="text-[10px] text-slate-400 font-bold">{ca.customer.email || ca.customer.phone || 'N/A'}</div>
                                  </div>
                                </div>
                              </td>
                              <td className="px-4 py-4 text-center">
                                <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-mono font-bold text-xs">
                                  {ca.orderCount}
                                </span>
                              </td>
                              <td className="px-5 py-4 text-end font-mono">
                                <div className="font-black text-slate-800">{ca.totalInvoicedGross.toLocaleString()} {language === 'ar' ? 'ج.م' : 'L.E.'}</div>
                                <div className="text-[9px] text-slate-400 font-bold">{language === 'ar' ? 'صافي:' : 'Net:'} {ca.totalInvoicedNet.toLocaleString()}</div>
                              </td>
                              <td className="px-5 py-4 text-end font-mono font-bold text-emerald-700">
                                {ca.totalPaid.toLocaleString()} {language === 'ar' ? 'ج.م' : 'L.E.'}
                              </td>
                              <td className="px-5 py-4 text-end font-mono">
                                {ca.totalAR > 0 ? (
                                  <span className="px-2.5 py-1 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 font-black inline-flex items-center gap-1">
                                    {ca.totalAR.toLocaleString()} {language === 'ar' ? 'ج.م' : 'L.E.'}
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 font-bold">0.00 {language === 'ar' ? 'ج.م' : 'L.E.'}</span>
                                )}
                              </td>
                              <td className="px-5 py-4 text-end font-mono">
                                {ca.combinedWalletBalance > 0 ? (
                                  <span className="px-2.5 py-1 rounded-xl bg-teal-50 text-teal-700 border border-teal-200 font-black inline-flex items-center gap-1">
                                    <i className="fa-solid fa-wallet text-[9px]"></i>
                                    {ca.combinedWalletBalance.toLocaleString()} {language === 'ar' ? 'ج.م' : 'L.E.'}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">0.00 {language === 'ar' ? 'ج.م' : 'L.E.'}</span>
                                )}
                              </td>
                              <td className="px-5 py-4 text-end font-mono">
                                <div className="font-black text-emerald-800">{ca.totalRealizedProfit.toLocaleString()} {language === 'ar' ? 'ج.م' : 'L.E.'}</div>
                                <div className="text-[9px] text-slate-400 font-bold">{language === 'ar' ? 'تقديري:' : 'Est:'} {ca.totalProjectedProfit.toLocaleString()}</div>
                              </td>
                              <td className="px-4 py-4 text-center">
                                <span className={`px-2.5 py-1 rounded-full text-[9px] font-black uppercase border ${
                                  ca.status === 'ar_due' ? 'bg-rose-50 text-rose-700 border-rose-200' :
                                  ca.status === 'credit_balance' ? 'bg-teal-50 text-teal-700 border-teal-200' :
                                  ca.status === 'settled' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                                  'bg-slate-50 text-slate-500 border-slate-200'
                                }`}>
                                  {ca.status === 'ar_due' ? (language === 'ar' ? 'مستحق سداد' : 'AR Due') :
                                   ca.status === 'credit_balance' ? (language === 'ar' ? 'رصيد دائن متاح' : 'Credit Available') :
                                   ca.status === 'settled' ? (language === 'ar' ? 'تمت التسوية ✓' : 'Settled ✓') : (language === 'ar' ? 'لا توجد طلبات' : 'No Orders')}
                                </span>
                              </td>
                              <td className="px-6 py-4 text-end">
                                <div className="flex justify-end items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setAdvanceModalCustomer(ca.customer)}
                                    className="px-3 py-1.5 rounded-xl text-[9px] font-black uppercase bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 transition-all inline-flex items-center gap-1 cursor-pointer"
                                    title={language === 'ar' ? 'إيداع دفعة مقدمة في محفظة العميل' : "Deposit advance prepayment to customer wallet"}
                                  >
                                    <i className="fa-solid fa-plus text-[8px]"></i>
                                    <span>{language === 'ar' ? 'إيداع دفعة' : 'Deposit Adv'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setExpandedCustomerIds(prev => ({ ...prev, [ca.customer.id]: !prev[ca.customer.id] }))}
                                    className="px-3 py-1.5 rounded-xl text-[9px] font-black uppercase bg-slate-100 border border-slate-200 text-slate-600 hover:bg-slate-200 transition-all inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <span>{language === 'ar' ? `الطلبات (${ca.orderCount})` : `Orders (${ca.orderCount})`}</span>
                                    <i className={`fa-solid fa-chevron-${isExpanded ? 'up' : 'down'} text-[8px]`}></i>
                                  </button>
                                  {/* Less used: R46 move money already in this customer's wallet (general or a project wallet) to one of its POs or projects; the dated statement */}
                                  {renderActionsMenu(`cust-${ca.customer.id}`, `cust-more-actions-${ca.customer.id}`, (
                                    <>
                                      <button
                                        type="button"
                                        data-testid={`wallet-move-${ca.customer.id}`}
                                        onClick={() => { setActionsMenu(null); setMoveModal({ mode: 'wallet', customerId: ca.customer.id }); }}
                                        className={`${actionsMenuItem} text-slate-700 hover:bg-blue-50`}
                                        title={language === 'ar' ? 'نقل أموال من محفظة العميل إلى أمر شراء أو مشروع' : 'Move money from the customer wallet to a PO or a project'}
                                      >
                                        <i className="fa-solid fa-right-left w-4 text-blue-600"></i>
                                        <span>{language === 'ar' ? 'نقل أموال المحفظة' : 'Move wallet money'}</span>
                                      </button>
                                      <button
                                        type="button" data-testid={`cust-statement-${ca.customer.id}`}
                                        onClick={() => { setActionsMenu(null); setStmtTarget({ kind: 'customer', id: ca.customer.id, name: ca.customer.name }); }}
                                        className={`${actionsMenuItem} text-slate-700 hover:bg-indigo-50`}
                                        title={language === 'ar' ? 'كشف حساب العميل بالتاريخ مع الطباعة' : 'Dated customer statement with print'}
                                      >
                                        <i className="fa-solid fa-file-lines w-4 text-indigo-600"></i>
                                        <span>{language === 'ar' ? 'كشف حساب' : 'Statement'}</span>
                                      </button>
                                    </>
                                  ))}
                                </div>
                              </td>
                            </tr>

                            {/* Expanded Customer Order Breakdown */}
                            {isExpanded && (
                              <tr className="bg-slate-50/70 border-b border-slate-100">
                                <td colSpan={9} className="px-8 py-5">
                                  <div className="bg-white rounded-2xl border border-slate-200 shadow-inner overflow-hidden">
                                    <div className="px-5 py-3 bg-slate-100 border-b border-slate-200 flex items-center justify-between">
                                      <span className="text-[10px] font-black uppercase text-slate-600 tracking-wider">
                                        {language === 'ar' ? `سجل الطلبات والتفصيل المالي: ${ca.customer.name}` : `Order History & Financial Breakdown: ${ca.customer.name}`}
                                      </span>
                                      <span className="text-[9px] font-bold text-slate-400">
                                        {language === 'ar' ? `إجمالي الطلبات: ${ca.orders.length}` : `Total Orders: ${ca.orders.length}`}
                                      </span>
                                    </div>
                                    {ca.orders.length === 0 ? (
                                      <div className="py-6 text-center text-slate-400 font-bold text-xs uppercase tracking-widest">
                                        {language === 'ar' ? 'لا توجد طلبات نشطة لهذا العميل' : 'No active orders found for this customer'}
                                      </div>
                                    ) : (
                                      <div className="overflow-x-auto">
                                        <table className="w-full text-start text-xs" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                                          <thead className="bg-slate-50 text-[11px] font-semibold text-slate-500">
                                            <tr>
                                              <SortTh sorter={fs} table={`custOrders-${ca.customer.id}`} col="order" className="px-4 py-2.5">{language === 'ar' ? 'الطلب / المرجع' : 'Order / Ref'}</SortTh>
                                              <SortTh sorter={fs} table={`custOrders-${ca.customer.id}`} col="project" className="px-4 py-2.5">{language === 'ar' ? 'المشروع' : 'Project'}</SortTh>
                                              <SortTh sorter={fs} table={`custOrders-${ca.customer.id}`} col="status" className="px-4 py-2.5">{language === 'ar' ? 'الحالة' : 'Status'}</SortTh>
                                              <SortTh sorter={fs} table={`custOrders-${ca.customer.id}`} col="quotedNet" className="px-4 py-2.5 text-end">{language === 'ar' ? 'صافي العرض' : 'Quoted Net'}</SortTh>
                                              <SortTh sorter={fs} table={`custOrders-${ca.customer.id}`} col="gross" className="px-4 py-2.5 text-end">{language === 'ar' ? 'الإجمالي الشامل' : 'Total Gross'}</SortTh>
                                              <SortTh sorter={fs} table={`custOrders-${ca.customer.id}`} col="paid" className="px-4 py-2.5 text-end">{language === 'ar' ? 'المدفوع' : 'Paid'}</SortTh>
                                              <SortTh sorter={fs} table={`custOrders-${ca.customer.id}`} col="ar" className="px-4 py-2.5 text-end">{language === 'ar' ? 'مستحقات العميل' : 'Customer AR'}</SortTh>
                                              <SortTh sorter={fs} table={`custOrders-${ca.customer.id}`} col="wip" className="px-4 py-2.5 text-end">{language === 'ar' ? 'أصل WIP' : 'WIP Asset'}</SortTh>
                                              <SortTh sorter={fs} table={`custOrders-${ca.customer.id}`} col="profit" className="px-4 py-2.5 text-end">{language === 'ar' ? 'الربح المحقق' : 'Realized Profit'}</SortTh>
                                              <SortTh sorter={fs} table={`custOrders-${ca.customer.id}`} col="vat" className="px-4 py-2.5 text-end">{language === 'ar' ? 'الضريبة (14%)' : 'VAT (14%)'}</SortTh>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                                            {fs.sort(`custOrders-${ca.customer.id}`, ca.orders, {
                                              order: (o: any) => o.internalOrderNumber, project: (o: any) => getOrderProjectName(o), status: (o: any) => orderStatusRank(o.status),
                                              quotedNet: (o: any) => getPL(o).revenue, gross: (o: any) => getPL(o).grossRevenue, paid: (o: any) => getPL(o).paid,
                                              ar: (o: any) => getPL(o).customerAR, wip: (o: any) => getPL(o).wip, profit: (o: any) => getPL(o).realizedProfit,
                                              vat: (o: any) => getPL(o).outputTax,
                                            }).map(o => {
                                              const pl = getPL(o);
                                              return (
                                                <tr key={o.id} className="hover:bg-slate-50/70 transition-colors">
                                                  <td className="px-4 py-2.5">
                                                    <div className="font-mono font-black text-blue-600">{o.internalOrderNumber}</div>
                                                    {o.customerReferenceNumber && (
                                                      <div className="text-[8px] text-slate-400">PO: {o.customerReferenceNumber}</div>
                                                    )}
                                                  </td>
                                                  <td className="px-4 py-2.5 text-slate-500">
                                                    {getOrderProjectName(o) || '—'}
                                                  </td>
                                                  <td className="px-4 py-2.5">
                                                    <span className="px-2 py-0.5 rounded text-[8px] font-black uppercase bg-slate-100 text-slate-600 border border-slate-200">
                                                      {o.status}
                                                    </span>
                                                  </td>
                                                  <td className="px-4 py-2.5 text-end font-mono">
                                                    {pl.revenue.toLocaleString()} {pl.currency}
                                                  </td>
                                                  <td className="px-4 py-2.5 text-end font-mono font-black text-slate-800">
                                                    {pl.grossRevenue.toLocaleString()} {pl.currency}
                                                  </td>
                                                  <td className="px-4 py-2.5 text-end font-mono text-emerald-700">
                                                    {pl.paid.toLocaleString()} {pl.currency}
                                                  </td>
                                                  <td className="px-4 py-2.5 text-end font-mono">
                                                    {pl.customerAR > 0 ? (
                                                      <span className="text-rose-600 font-black">{pl.customerAR.toLocaleString()} {pl.currency}</span>
                                                    ) : (
                                                      <span className="text-emerald-700">0.00</span>
                                                    )}
                                                  </td>
                                                  <td className="px-4 py-2.5 text-end font-mono text-amber-700">
                                                    {pl.wip > 0 ? pl.wip.toLocaleString() : '0.00'}
                                                  </td>
                                                  <td className="px-4 py-2.5 text-end font-mono text-emerald-800 font-black">
                                                    {pl.realizedProfit.toLocaleString()} {pl.currency}
                                                  </td>
                                                  <td className="px-4 py-2.5 text-end font-mono text-purple-700">
                                                    {pl.outputTax.toFixed(2)}
                                                  </td>
                                                </tr>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* BLANKET SETTLEMENTS VIEW */}
          {customerViewMode === 'blanket_settlements' && (
            <div className="px-8 pb-8 space-y-4">
            {/* Search bar (the same box and text in both views; it was the box at the top of Finance) */}
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
              {renderCustomerSearch()}
            </div>
            {customers
              .filter(c => {
                if (c.name.trim().toLowerCase() === 'internal stock') return false;
                if (!customerAccountSearch) return true;
                const q = customerAccountSearch.toLowerCase().trim();
                return (
                  c.name.toLowerCase().includes(q) ||
                  (c.email || '').toLowerCase().includes(q) ||
                  Object.keys(c.walletBalances || {}).some(p => p.toLowerCase().includes(q))
                );
              })
              .map(c => {
                const projectMap = c.walletBalances || {};
                let projects = Object.entries(projectMap)
                  .filter(([project, bal]) => {
                    const balance = Number(bal) || 0;
                    if (balance === 0) return false;
                    // wallet use fix 2 (V2-G1): a project row belongs here only when a blanket order names that same project
                    // (shared comparison projectKey); a blanket of "pr-q" no longer pulls in the separate "PR-Q" wallet
                    return orders.some(o =>
                      o.status !== OrderStatus.REJECTED &&
                      isOrderBlanket(o) &&
                      sameProject(getOrderProjectName(o), project)
                    );
                  })
                  // R38 B7: the project wallet of the model (project general wallet + blanket PO wallets), not the server's grouping
                  // that also holds the money paid on normal orders naming the project
                  .map(([project, bal]) => ({ project, balance: projectWalletOf(c, project, Number(bal) || 0) }));
                // R39 (2026-12-03): the "Allocated (Legacy)" row showed the server's company wallet total (walletBalance), which
                // holds the money paid on the customer's normal orders, as credit. A customer with no blanket project balance now
                // shows its GENERAL wallet only (Account Status row, until it is in the stored general bucket), under that name.
                const generalCredit = liveWalletIdx ? (Number(liveWalletIdx.self.get(c.name.trim().toLowerCase())) || 0)
                  : (Number((c.walletBalances || {})[GENERAL_WALLET_KEY]) || 0);
                const legacy = Math.round(generalCredit * 100) / 100;
                if (projects.length === 0 && legacy !== 0) {
                  projects = [{ project: language === 'ar' ? 'المحفظة العامة (غير مرتبطة بمشروع)' : 'General wallet (no project)', balance: legacy }];
                }
                const customerTotal = projects.reduce((s, p) => s + p.balance, 0);
                const hasBalance = customerTotal !== 0 || legacy !== 0;
                return { customer: c, projects, customerTotal, hasBalance };
              })
              .filter(x => x.hasBalance)
              .map(({ customer, projects, customerTotal }) => (
                <div key={customer.id} className={`border rounded-3xl overflow-hidden ${customerTotal < 0 ? 'border-rose-200' : 'border-slate-200'}`}>
                  {/* Customer header */}
                  <div className={`flex flex-wrap items-center justify-between gap-4 px-6 py-4 ${customerTotal < 0 ? 'bg-rose-900' : 'bg-slate-900'}`}>
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${customerTotal < 0 ? 'bg-rose-500/20 text-rose-300' : 'bg-emerald-500/20 text-emerald-300'}`}>
                        <i className="fa-solid fa-building"></i>
                      </div>
                      <div className="min-w-0">
                        <div className="font-black text-white text-sm truncate">{customer.name}</div>
                        <div className="text-[10px] text-slate-400 font-bold truncate">{customer.email || 'N/A'}</div>
                      </div>
                    </div>
                    <div className="text-end shrink-0">
                      <div className="text-[9px] font-black uppercase text-slate-400 tracking-widest">
                        {customerTotal < 0 ? (language === 'ar' ? 'إجمالي الدين' : 'Total Debt') : (language === 'ar' ? 'إجمالي المحفظة' : 'Total Wallet')}
                      </div>
                      <div className={`text-lg font-black ${customerTotal < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {customerTotal.toLocaleString()} {language === 'ar' ? 'ج.م' : 'L.E.'}
                        {customerTotal < 0 && <span className="text-[9px] font-black ml-1.5 opacity-70 uppercase tracking-wider">{language === 'ar' ? '(دين)' : '(Debt)'}</span>}
                      </div>
                    </div>
                  </div>
                  {/* Nested project rows */}
                  {projects.length === 0 ? (
                    <div className="px-6 py-4 text-[11px] font-bold text-slate-400 uppercase tracking-widest">
                      {language === 'ar' ? 'لا توجد تخصيصات لمحافظ المشاريع' : 'No project wallet allocations'}
                    </div>
                  ) : (
                    <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-start" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                      <thead className="bg-slate-100 text-[12px] font-semibold text-slate-500">
                        <tr>
                          <SortTh sorter={fs} table={`blanketSettle-${customer.id}`} col="project" className="px-6 py-3">{language === 'ar' ? 'المشروع' : 'Project'}</SortTh>
                          <SortTh sorter={fs} table={`blanketSettle-${customer.id}`} col="balance" className="px-6 py-3 text-end">{language === 'ar' ? 'رصيد المحفظة' : 'Wallet Balance'}</SortTh>
                          <SortTh sorter={fs} table={`blanketSettle-${customer.id}`} col="status" className="px-6 py-3">{language === 'ar' ? 'الحالة' : 'Status'}</SortTh>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-50">
                        {fs.sort(`blanketSettle-${customer.id}`, projects, {
                          project: (p: any) => p.project, balance: (p: any) => p.balance, status: (p: any) => Math.sign(p.balance),
                        }).map(({ project, balance }) => (
                          <tr key={project} className={`transition-colors ${balance < 0 ? 'hover:bg-rose-50/60 bg-rose-50/30' : 'hover:bg-slate-50/80'}`}>
                            <td className="px-6 py-4">
                              <div className="flex items-center gap-2.5">
                                <i className={`fa-solid fa-diagram-project ${balance < 0 ? 'text-rose-300' : 'text-slate-300'}`}></i>
                                <span className="font-bold text-slate-700 text-sm">{project}</span>
                              </div>
                            </td>
                            <td className="px-6 py-4 text-end">
                              <span className={`inline-flex items-center gap-2 text-sm font-black px-4 py-2 rounded-xl border ${
                                balance > 0
                                  ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                  : balance < 0
                                  ? 'text-rose-700 bg-rose-50 border-rose-200'
                                  : 'text-slate-500 bg-slate-50 border-slate-200'
                              }`}>
                                <i className={`fa-solid fa-wallet ${balance > 0 ? 'text-emerald-500' : balance < 0 ? 'text-rose-500' : 'text-slate-400'}`}></i>
                                {balance.toLocaleString()} {language === 'ar' ? 'ج.م' : 'L.E.'}
                              </span>
                            </td>
                            <td className="px-6 py-4">
                              <span className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase border ${
                                balance > 0
                                  ? 'bg-emerald-50 text-emerald-600 border-emerald-100'
                                  : balance < 0
                                  ? 'bg-rose-50 text-rose-600 border-rose-200'
                                  : 'bg-slate-100 text-slate-500 border-slate-200'
                              }`}>
                                {balance > 0 ? (language === 'ar' ? 'رصيد دائن متاح' : 'Credit Available') : balance < 0 ? (language === 'ar' ? 'دين / غير مفوتر' : 'Debt / Uninvoiced') : (language === 'ar' ? 'رصيد صفري' : 'Zero Balance')}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table></div>
                  )}
                </div>
              ))}
            {customers.filter(c => {
              const projectNonZero = (c.walletBalances && Object.values(c.walletBalances).some(v => (Number(v) || 0) !== 0)) || false;
              return projectNonZero || (c.walletBalance && c.walletBalance !== 0);
            }).length === 0 && (
              <div className="text-center py-16">
                <i className="fa-solid fa-wallet text-4xl block mb-3 text-slate-200"></i>
                <div className="text-slate-400 font-bold text-sm uppercase tracking-widest">{language === 'ar' ? 'لم يتم العثور على أرصدة لمحافظ العملاء' : 'No customer wallet balances found'}</div>
              </div>
            )}
          </div>
        )}
      </div>
    )}

      {/* Project Wallets Tab — wallet balances grouped by project */}
      {activeTab === 'project_wallets' && (
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-x-auto min-h-[60vh]">
          <div className="px-8 pt-8 pb-4 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-violet-100 text-violet-700 flex items-center justify-center">
                <i className="fa-solid fa-diagram-project text-xl"></i>
              </div>
              <div>
                <div className="font-bold text-slate-800 text-lg">
                  {language === 'ar' ? 'محافظ المشاريع' : 'Project Wallets'}
                </div>
                <div className="text-[12px] text-slate-500 font-medium mt-1">
                  {language === 'ar' ? 'أرصدة الدائن والمدين للمحافظ مجمعة حسب المشروع من تسويات العقود الإطارية' : 'Wallet credit and debt balances aggregated by project from blanket contract settlements'}
                </div>
              </div>
            </div>

            {/* Quick Toggle between Customer Wallets and Project Wallets */}
            <div className="flex flex-wrap items-center gap-2 bg-slate-100 p-1.5 rounded-2xl border border-slate-200">
              <button
                onClick={() => setActiveTab('customer_wallets')}
                className="px-4 py-2 rounded-xl text-xs font-black uppercase transition-all text-slate-500 hover:text-slate-800 flex items-center gap-1.5"
              >
                <i className="fa-solid fa-building text-xs"></i>
                <span>{language === 'ar' ? 'حسب العميل' : 'By Customer'}</span>
              </button>
              <button
                onClick={() => setActiveTab('project_wallets')}
                className="px-4 py-2 rounded-xl text-xs font-black uppercase transition-all bg-white text-violet-700 shadow-xs flex items-center gap-1.5"
              >
                <i className="fa-solid fa-diagram-project text-xs"></i>
                <span>{language === 'ar' ? 'حسب المشروع' : 'By Project'}</span>
              </button>
            </div>
          </div>

          <div className="px-3 sm:px-8 pb-8 space-y-3">
            {projectWallets.map(item => {
              const isDebt = item.totalBalance < 0;
              // Short line (project, customers, balance): how every project starts; Details opens the full card, Show less folds it
              if (!pwOpenProjects[item.projectName]) {
                const pwCur = language === 'ar' ? 'ج.م' : 'L.E.';
                const pwCustomers = item.allocations.map(a => a.customer.name).join(', ');
                // A customer in debt is named on the short line too, also when the project as a whole is not in debt (t272)
                const pwDebts = item.allocations.filter(a => a.balance < 0 || (a.customer.walletBalance || 0) < 0)
                  .map(a => `${a.customer.name} -${Math.abs(a.balance < 0 ? a.balance : a.customer.walletBalance || 0).toLocaleString()} ${pwCur}`);
                const openPw = () => setPwOpenProjects(prev => ({ ...prev, [item.projectName]: true }));
                return (
                  <div
                    key={item.projectName}
                    data-testid="pw-compact"
                    data-focus={`pw-open-${item.projectName}`}
                    data-project={item.projectName}
                    role="button"
                    tabIndex={0}
                    onClick={openPw}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); focusNext(e, `pw-less-${item.projectName}`); openPw(); } }}
                    className={`flex items-center gap-6 flex-wrap px-4 sm:px-6 py-3 border rounded-2xl cursor-pointer select-none transition-colors ${isDebt ? 'border-rose-200 bg-rose-50/40 hover:bg-rose-50' : 'border-slate-200 bg-white hover:bg-blue-50/60'}`}
                    title={language === 'ar' ? 'انقر لعرض التفاصيل' : 'Click to show details'}
                  >
                    <div className="flex items-center gap-3 min-w-[240px] flex-1">
                      <i className="fa-solid fa-folder text-violet-500"></i>
                      <div className="min-w-0">
                        <div className="text-[13px] font-bold text-violet-700 break-words [overflow-wrap:anywhere]">
                          {item.projectName}
                          <span className="ms-2 text-[11px] font-medium text-slate-400">
                            {item.orders.length} {item.orders.length === 1 ? (language === 'ar' ? 'طلب إطاري' : 'blanket order') : (language === 'ar' ? 'طلبات إطارية' : 'blanket orders')}
                          </span>
                        </div>
                        <div className="text-[12px] font-medium text-slate-600 truncate max-w-[520px]" title={pwCustomers}>
                          {pwCustomers || (language === 'ar' ? 'لا توجد تخصيصات للعملاء' : 'No customer allocations')}
                        </div>
                        {pwDebts.length > 0 && (
                          <div data-testid="pw-compact-debt" className="text-[12px] font-bold text-rose-600 break-words">
                            <i className="fa-solid fa-triangle-exclamation text-[10px] me-1"></i>{language === 'ar' ? 'دين / غير مفوتر:' : 'Debt / Uninvoiced:'} {pwDebts.join(', ')}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col leading-tight shrink-0 text-end">
                      <span className="text-[11px] font-medium text-slate-400">
                        {isDebt ? (language === 'ar' ? 'إجمالي دين المشروع' : 'Total project debt') : (language === 'ar' ? 'إجمالي محفظة المشروع' : 'Total project wallet')}
                      </span>
                      <span className={`text-[14px] font-semibold font-mono ${isDebt ? 'text-rose-600' : item.totalBalance > 0 ? 'text-emerald-600' : 'text-slate-500'}`}>
                        {item.totalBalance > 0 ? `+${item.totalBalance.toLocaleString()} ${pwCur}` : isDebt ? `-${Math.abs(item.totalBalance).toLocaleString()} ${pwCur}` : `0.00 ${pwCur}`}
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-blue-600 whitespace-nowrap">
                      {language === 'ar' ? 'التفاصيل' : 'Details'} <i className="fa-solid fa-chevron-down text-[9px]"></i>
                    </span>
                  </div>
                );
              }
              return (
                <div key={item.projectName} className={`border rounded-3xl overflow-hidden ${isDebt ? 'border-rose-200' : 'border-slate-200'}`}>
                  {/* Project Header */}
                  <div data-testid="pw-header" className={`flex flex-wrap items-center justify-between gap-4 px-4 sm:px-6 py-4 ${isDebt ? 'bg-rose-900' : 'bg-slate-900'}`}>
                    <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1 basis-full sm:basis-auto">
                      {/* Back to the short line */}
                      <button
                        type="button"
                        data-testid="pw-show-less"
                        data-focus={`pw-less-${item.projectName}`}
                        onClick={e => { focusNext(e, `pw-open-${item.projectName}`); setPwOpenProjects(prev => ({ ...prev, [item.projectName]: false })); }}
                        className="w-6 h-6 mt-1.5 sm:mt-0 rounded-md bg-white/10 hover:bg-white/20 text-white/80 border border-white/20 flex items-center justify-center shrink-0"
                        title={language === 'ar' ? 'عرض مختصر' : 'Show less'}
                      >
                        <i className="fa-solid fa-chevron-up text-[9px]"></i>
                      </button>
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isDebt ? 'bg-rose-500/20 text-rose-300' : 'bg-violet-500/20 text-violet-300'}`}>
                        <i className="fa-solid fa-diagram-project"></i>
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-black text-white text-base flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
                          <span data-testid="pw-name" className="min-w-0 break-words [overflow-wrap:anywhere]">{item.projectName}</span>
                          <span className="shrink-0 px-2 py-0.5 rounded-md bg-white/10 text-white/80 font-sans text-[11px] font-semibold">
                            {item.orders.length} {item.orders.length === 1 ? (language === 'ar' ? 'طلب إطاري' : 'Blanket Order') : (language === 'ar' ? 'طلبات إطارية' : 'Blanket Orders')}
                          </span>
                        </div>
                        <div data-testid="pw-customers" className="text-[10px] text-slate-400 font-bold break-words [overflow-wrap:anywhere] mt-0.5">
                          {item.allocations.length > 0 ? (
                            <span>{language === 'ar' ? 'العميل (العملاء):' : 'Customer(s):'} {item.allocations.map(a => a.customer.name).join(', ')}</span>
                          ) : (
                            <span>{language === 'ar' ? 'لا توجد تخصيصات للعملاء' : 'No customer allocations'}</span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="text-end shrink-0">
                      <div className="text-[11px] font-medium text-slate-400">
                        {isDebt ? (language === 'ar' ? 'إجمالي دين المشروع' : 'Total Project Debt') : (language === 'ar' ? 'إجمالي محفظة المشروع' : 'Total Project Wallet')}
                      </div>
                      <div className={`text-lg font-black font-mono ${isDebt ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {item.totalBalance > 0 ? `+${item.totalBalance.toLocaleString()} ${language === 'ar' ? 'ج.م' : 'L.E.'}` : item.totalBalance < 0 ? `-${Math.abs(item.totalBalance).toLocaleString()} ${language === 'ar' ? 'ج.م' : 'L.E.'}` : `0.00 ${language === 'ar' ? 'ج.م' : 'L.E.'}`}
                        {isDebt && <span className="text-[11px] font-semibold ml-1.5 opacity-70 font-sans">{language === 'ar' ? '(دين)' : '(Debt)'}</span>}
                      </div>
                    </div>
                  </div>

                  {/* Customer Allocations Table */}
                  <div className="p-3 sm:p-6 bg-slate-50/50 space-y-4">
                    <div className="text-[12px] font-semibold text-slate-600">
                      {language === 'ar' ? 'تخصيصات العملاء والطلبات الإطارية للمشروع' : 'Customer Allocations & Project Blanket Orders'}
                    </div>
                    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                      <table className="w-full text-start" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                        <thead className="bg-slate-50 text-[12px] font-semibold text-slate-500 border-b border-slate-100">
                          <tr>
                            <SortTh sorter={fs} table={`pwAlloc-${item.projectName}`} col="customer" className="px-6 py-3">{language === 'ar' ? 'العميل' : 'Customer'}</SortTh>
                            <SortTh sorter={fs} table={`pwAlloc-${item.projectName}`} col="orders" className="px-6 py-3">{language === 'ar' ? 'الطلبات الإطارية المرتبطة' : 'Related Blanket Orders'}</SortTh>
                            <SortTh sorter={fs} table={`pwAlloc-${item.projectName}`} col="balance" className="px-6 py-3 text-end">{language === 'ar' ? 'رصيد محفظة المشروع' : 'Project Wallet Balance'}</SortTh>
                            <SortTh sorter={fs} table={`pwAlloc-${item.projectName}`} col="customerTotal" className="px-6 py-3 text-end">{/* R39 gap fix: the company wallet total (incl. money paid on orders), not spendable credit */}{language === 'ar' ? 'أموال العميل المحتفظ بها (تشمل المدفوع على الأوامر)' : 'Customer money held (incl. paid on orders)'}</SortTh>
                            <SortTh sorter={fs} table={`pwAlloc-${item.projectName}`} col="status" className="px-6 py-3">{language === 'ar' ? 'الحالة' : 'Status'}</SortTh>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {item.allocations.length > 0 ? (
                            fs.sort(`pwAlloc-${item.projectName}`, item.allocations, {
                              customer: (a: any) => a.customer.name,
                              orders: (a: any) => { const co = item.orders.filter((o: any) => o.customerName === a.customer.name); return co.length ? co.map((o: any) => o.internalOrderNumber).join(' ') : null; },
                              balance: (a: any) => a.balance, customerTotal: (a: any) => a.customer.walletBalance || 0, status: (a: any) => Math.sign(a.balance),
                            }).map(({ customer, balance }) => {
                              const custOrders = item.orders.filter(o => o.customerName === customer.name);
                              const custTotal = customer.walletBalance || 0;
                              return (
                                <tr key={customer.id} className={`transition-colors ${balance < 0 ? 'bg-rose-50/30 hover:bg-rose-50/60' : 'hover:bg-slate-50/80'}`}>
                                  <td className="px-6 py-4">
                                    <div className="font-bold text-slate-800 text-xs">{customer.name}</div>
                                    <div className="text-[10px] text-slate-400 font-medium">{customer.email || 'N/A'}</div>
                                  </td>
                                  <td className="px-6 py-4">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      {custOrders.length > 0 ? (
                                        custOrders.map(ord => (
                                          <span
                                            key={ord.id}
                                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[9px] font-mono font-bold text-slate-700"
                                            title={`PO: ${ord.customerReferenceNumber || 'N/A'} | Status: ${ord.status}`}
                                          >
                                            <i className="fa-solid fa-file-lines text-[8px] text-slate-400"></i>
                                            <span>{ord.internalOrderNumber}</span>
                                            {ord.customerReferenceNumber && (
                                              <span className="text-slate-400">({ord.customerReferenceNumber})</span>
                                            )}
                                          </span>
                                        ))
                                      ) : (
                                        <span className="text-[10px] text-slate-400 italic">{language === 'ar' ? 'لا توجد طلبات محددة مرتبطة' : 'No specific orders linked'}</span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-6 py-4 text-end">
                                    <span className={`inline-flex items-center gap-1.5 text-xs font-black px-3 py-1.5 rounded-xl border font-mono ${
                                      balance > 0
                                        ? 'text-emerald-700 bg-emerald-50 border-emerald-200'
                                        : balance < 0
                                        ? 'text-rose-700 bg-rose-50 border-rose-200'
                                        : 'text-slate-500 bg-slate-50 border-slate-200'
                                    }`}>
                                      <i className={`fa-solid fa-wallet text-[10px] ${balance > 0 ? 'text-emerald-500' : balance < 0 ? 'text-rose-500' : 'text-slate-400'}`}></i>
                                      {balance > 0 ? `+${balance.toLocaleString()} ${language === 'ar' ? 'ج.م' : 'L.E.'}` : balance < 0 ? `-${Math.abs(balance).toLocaleString()} ${language === 'ar' ? 'ج.م' : 'L.E.'}` : `0.00 ${language === 'ar' ? 'ج.م' : 'L.E.'}`}
                                    </span>
                                  </td>
                                  <td className="px-6 py-4 text-end">
                                    <span className={`text-xs font-bold font-mono ${custTotal < 0 ? 'text-rose-600' : 'text-slate-700'}`}>
                                      {custTotal > 0 ? `+${custTotal.toLocaleString()} ${language === 'ar' ? 'ج.م' : 'L.E.'}` : custTotal < 0 ? `-${Math.abs(custTotal).toLocaleString()} ${language === 'ar' ? 'ج.م' : 'L.E.'} ${language === 'ar' ? '(دين)' : '(Debt)'}` : `0.00 ${language === 'ar' ? 'ج.م' : 'L.E.'}`}
                                    </span>
                                  </td>
                                  <td className="px-6 py-4">
                                    <span className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase border ${
                                      balance > 0
                                        ? 'bg-emerald-50 text-emerald-600 border-emerald-100'
                                        : balance < 0
                                        ? 'bg-rose-50 text-rose-600 border-rose-200'
                                        : 'bg-slate-100 text-slate-500 border-slate-200'
                                    }`}>
                                      {balance > 0 ? (language === 'ar' ? 'رصيد دائن متاح' : 'Credit Available') : balance < 0 ? (language === 'ar' ? 'دين / غير مفوتر' : 'Debt / Uninvoiced') : (language === 'ar' ? 'رصيد صفري' : 'Zero Balance')}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })
                          ) : (
                            <tr>
                              <td colSpan={5} className="px-6 py-6 text-center text-slate-400 font-bold text-xs uppercase tracking-wider">
                                {language === 'ar' ? 'لا توجد تخصيصات للعملاء مسجلة لهذا المشروع' : 'No customer allocations recorded for this project'}
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              );
            })}

            {(arData || apData) && (
              <div data-testid="ar-ap" className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-6">
                <div className="border border-slate-200 rounded-2xl p-4">
                  <div className="text-[13px] font-semibold text-slate-700 mb-2">{language === 'ar' ? 'حسابات القبض (العملاء)' : 'Accounts Receivable (customers owe us)'}: {Number(arData?.total || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
                  <table className="w-full text-xs">
                    <thead className="text-[12px] font-semibold text-slate-500"><tr>
                      <SortTh sorter={fs} table="arByProject" col="name" className="py-1 text-start">{language === 'ar' ? 'العميل / المشروع' : 'Customer / Project'}</SortTh>
                      <SortTh sorter={fs} table="arByProject" col="amount" className="py-1 text-right">{language === 'ar' ? 'المستحق' : 'Receivable'}</SortTh>
                    </tr></thead>
                    <tbody>
                    {fs.sort('arByProject', arData?.byProject || [], { name: (r: any) => (r.customerName ? `${r.customerName} / ${r.projectName || ''}` : null) /* v1.0001247: no 'undefined / ...' key */, amount: (r: any) => Number(r.receivable) }).map((r: any) => (<tr key={r.customerName + r.projectName}><td className="py-1">{r.customerName} / {r.projectName}</td><td className="text-right">{Number(r.receivable).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td></tr>))}
                  </tbody></table>
                </div>
                <div className="border border-slate-200 rounded-2xl p-4">
                  <div className="text-[13px] font-semibold text-slate-700 mb-2">{language === 'ar' ? 'حسابات الدفع (الموردون)' : 'Accounts Payable (we owe suppliers)'}: {Number(apData?.total || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
                  <table className="w-full text-xs">
                    <thead className="text-[12px] font-semibold text-slate-500"><tr>
                      <SortTh sorter={fs} table="apBySupplier" col="name" className="py-1 text-start">{language === 'ar' ? 'المورد' : 'Supplier'}</SortTh>
                      <SortTh sorter={fs} table="apBySupplier" col="amount" className="py-1 text-right">{language === 'ar' ? 'المستحق' : 'Payable'}</SortTh>
                    </tr></thead>
                    <tbody>
                    {fs.sort('apBySupplier', apData?.bySupplier || [], { name: (r: any) => r.supplierName, amount: (r: any) => Number(r.payable) }).map((r: any) => (<tr key={r.supplierId || r.supplierName}><td className="py-1">{r.supplierName}</td><td className="text-right">{Number(r.payable).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td></tr>))}
                  </tbody></table>
                </div>
              </div>
            )}

            {whtMissing && whtMissing.items && whtMissing.items.length > 0 && (
              <div data-testid="wht-missing" className="mt-6 bg-white border border-amber-300 rounded-2xl p-4">
                <div className="text-[13px] font-semibold text-amber-700 mb-2">{language === 'ar' ? 'شهادات الخصم من المنبع المفقودة (يجب تحصيلها قبل 30 نوفمبر)' : 'Missing withholding certificates (collect by 30 November)'}: {Number(whtMissing.total || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</div>
                <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-xs"><thead><tr className="text-left text-slate-500"><SortTh sorter={fs} table="whtMissing" col="customer">Customer</SortTh><SortTh sorter={fs} table="whtMissing" col="po">PO</SortTh><SortTh sorter={fs} table="whtMissing" col="date">Date</SortTh><SortTh sorter={fs} table="whtMissing" col="deadline">Deadline</SortTh><SortTh sorter={fs} table="whtMissing" col="amount" className="text-right">Amount</SortTh></tr></thead><tbody>
                  {fs.sort('whtMissing', whtMissing.items, { customer: (r: any) => r.customerName, po: (r: any) => r.internalOrderNumber, date: (r: any) => asDate(r.date), deadline: (r: any) => asDate(r.deadline), amount: (r: any) => Number(r.amount) }).map((r: any) => (<tr key={r.orderId} className={r.overdue ? 'text-red-600 font-bold' : ''}><td className="py-1">{r.customerName}</td><td>{r.internalOrderNumber}</td><td>{r.date}</td><td>{r.deadline}{r.overdue ? ' (OVERDUE)' : ''}</td><td className="text-right">{Number(r.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })}</td></tr>))}
                </tbody></table></div>
              </div>
            )}

            {projectWallets.length === 0 && (
              <div className="text-center py-16">
                <i className="fa-solid fa-diagram-project text-4xl block mb-3 text-slate-200"></i>
                <div className="text-slate-400 font-bold text-sm uppercase tracking-widest">{language === 'ar' ? 'لم يتم العثور على تخصيصات لمحافظ المشاريع' : 'No project wallet allocations found'}</div>
              </div>
            )}
          </div>
        </div>
      )}


      {activeTab === 'supplier_reporting' ? (
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-x-auto min-h-[60vh] p-8 space-y-8">
            {dashboardFilter && dashboardFilter.poKeys && (
              <div className="flex items-center justify-between gap-3 px-4 py-2 rounded-xl bg-blue-50 border border-blue-200" data-testid="finance-dashboard-supplier-filter">
                <span className="text-xs font-bold text-blue-800"><i className="fa-solid fa-chart-pie me-2"></i>{sliceBanner(t, dashboardFilter)}</span>
                {dashboardFilter.line && onBackToPlan && <button type="button" onClick={onBackToPlan} className="ms-auto text-[12px] font-bold text-blue-700 hover:text-blue-900" data-testid="finance-back-to-plan">{t('financeDashboard.plan.backToPlan')}</button>}
                <button type="button" onClick={() => onClearDashboardFilter && onClearDashboardFilter()} className="text-[12px] font-bold text-blue-700 hover:text-blue-900" data-testid="finance-dashboard-supplier-filter-clear">{t('financeDashboard.clearFilter')}</button>
              </div>
            )}
            {dashboardFilter && dashboardFilter.poKeys && <OpeningRows filter={dashboardFilter} />}
          {/* Header & View Mode Switcher */}
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-4 border-b border-slate-100 pb-6">
            <div>
              <h1 className="text-2xl font-black uppercase tracking-tight text-slate-800 flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center text-lg shrink-0">
                  <i className="fa-solid fa-truck-ramp-box"></i>
                </div>
                <span>{language === 'ar' ? 'أوامر شراء الموردين والمدفوعات' : 'Supplier Purchase Orders & AP Master'}</span>
              </h1>
              <p className="text-xs font-bold text-slate-400 mt-1 uppercase tracking-wider">
                {language === 'ar' ? 'متابعة أوامر الشراء، استلام البنود، مدفوعات الموردين، والتسوية المالية الفورية' : 'Track Supplier POs, Inbound Receiving, Supplier Disbursements & Direct Settlement'}
              </p>
            </div>

            {/* View Mode Switcher Pills */}
            <div className="flex flex-wrap items-center gap-2 bg-slate-100 p-1.5 rounded-2xl border border-slate-200 shadow-inner">
              <button
                type="button"
                onClick={() => setSupplierPoViewMode('orders')}
                className={`px-4 py-2 rounded-xl text-xs font-black uppercase transition-all flex items-center gap-2 cursor-pointer ${
                  supplierPoViewMode === 'orders'
                    ? 'bg-white text-blue-700 shadow-sm border border-slate-200'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <i className="fa-solid fa-file-invoice-dollar text-xs"></i>
                <span>{language === 'ar' ? 'أوامر شراء الموردين' : 'Supplier PO Orders'}</span>
                <span className="px-1.5 py-0.5 rounded-md text-[9px] bg-blue-50 text-blue-700 font-mono font-bold">
                  {supplierPOsList.length}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setSupplierPoViewMode('statements')}
                className={`px-4 py-2 rounded-xl text-xs font-black uppercase transition-all flex items-center gap-2 cursor-pointer ${
                  supplierPoViewMode === 'statements'
                    ? 'bg-white text-blue-700 shadow-sm border border-slate-200'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <i className="fa-solid fa-building-columns text-xs"></i>
                <span>{language === 'ar' ? 'كشوف حسابات الموردين' : 'Supplier Accounts & Ledgers'}</span>
                <span className="px-1.5 py-0.5 rounded-md text-[9px] bg-slate-200 text-slate-700 font-mono font-bold">
                  {suppliers.length}
                </span>
              </button>
            </div>
          </div>

          {/* Supplier Financial KPI Summary Cards: white, as on Finance > Orders; the selected card (the active filter) keeps its colour
              border and a still dot; the small line under the number shows on demand (CardDetail) */}
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
            {/* 1. Committed POs (Gross) - Default */}
            <div
              {...cardOnDemand(() => {
                setSupplierPoViewMode('orders');
                setSupplierMetricFilter('gross');
              })}
              className={`group/card p-4 rounded-2xl transition-all cursor-pointer select-none ${
                supplierMetricFilter === 'gross'
                  ? 'bg-white border-2 border-blue-600 shadow-sm ring-2 ring-blue-500/25 z-20'
                  : 'bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm z-10'
              }`}
            >
              <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <i className="fa-solid fa-file-invoice text-blue-600"></i>
                  <span>{language === 'ar' ? 'إجمالي قيمة المشتريات' : 'Committed POs (Gross)'}</span>
                </div>
                {supplierMetricFilter === 'gross' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0"></span>
                )}
              </div>
              <div className="text-xl font-black text-blue-950 font-mono">
                {supplierPoSummaryMetrics.totalGross.toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </div>
              <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1">
                {language === 'ar' ? `صافي: ${supplierPoSummaryMetrics.totalNetValue.toLocaleString(undefined, { maximumFractionDigits: 0 })} ج.م` : `Net: ${supplierPoSummaryMetrics.totalNetValue.toLocaleString(undefined, { maximumFractionDigits: 0 })} L.E.`}
              </CardDetail>
            </div>

            {/* 2. Input VAT (14%) */}
            <div
              {...cardOnDemand(() => {
                setSupplierPoViewMode('orders');
                setSupplierMetricFilter(supplierMetricFilter === 'vat' ? 'gross' : 'vat');
              })}
              className={`group/card p-4 rounded-2xl transition-all cursor-pointer select-none ${
                supplierMetricFilter === 'vat'
                  ? 'bg-white border-2 border-purple-600 shadow-sm ring-2 ring-purple-500/25 z-20'
                  : 'bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm z-10'
              }`}
            >
              <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <i className="fa-solid fa-receipt text-purple-600"></i>
                  <span>{language === 'ar' ? `ضريبة المدخلات (${pctLabel(supplierPoRates, true)})` : `Input VAT (${pctLabel(supplierPoRates, false)})`}</span>
                </div>
                {supplierMetricFilter === 'vat' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-purple-600 shrink-0"></span>
                )}
              </div>
              <div className="text-xl font-black text-purple-950 font-mono">
                {supplierPoSummaryMetrics.totalTax.toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </div>
              <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1">
                {language === 'ar' ? 'ضريبة مدخلات قابلة للخصم' : 'Recoverable Tax Credit'}
              </CardDetail>
            </div>

            {/* 3. Delivered Value */}
            <div
              {...cardOnDemand(() => {
                setSupplierPoViewMode('orders');
                setSupplierMetricFilter(supplierMetricFilter === 'delivered' ? 'gross' : 'delivered');
              })}
              className={`group/card p-4 rounded-2xl transition-all cursor-pointer select-none ${
                supplierMetricFilter === 'delivered'
                  ? 'bg-white border-2 border-teal-600 shadow-sm ring-2 ring-teal-500/25 z-20'
                  : 'bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm z-10'
              }`}
            >
              <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <i className="fa-solid fa-boxes-stacked text-teal-600"></i>
                  <span>{language === 'ar' ? 'القيمة المستلمة بالمخزن' : 'Delivered Value'}</span>
                </div>
                {supplierMetricFilter === 'delivered' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-teal-600 shrink-0"></span>
                )}
              </div>
              <div className="text-xl font-black text-teal-950 font-mono">
                {supplierAnalytics.reduce((s, x) => s + x.delivered, 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </div>
              <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1">
                {language === 'ar' ? 'بضائع مستلمة فعلياً' : 'Physical Receipt at Hub'}
              </CardDetail>
            </div>

            {/* 4. Paid to Suppliers */}
            <div
              {...cardOnDemand(() => {
                setSupplierPoViewMode('orders');
                setSupplierMetricFilter(supplierMetricFilter === 'paid' ? 'gross' : 'paid');
              })}
              className={`group/card p-4 rounded-2xl transition-all cursor-pointer select-none ${
                supplierMetricFilter === 'paid'
                  ? 'bg-white border-2 border-emerald-600 shadow-sm ring-2 ring-emerald-500/25 z-20'
                  : 'bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm z-10'
              }`}
            >
              <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <i className="fa-solid fa-money-bill-transfer text-emerald-600"></i>
                  <span>{language === 'ar' ? 'المدفوع للموردين' : 'Paid to Suppliers'}</span>
                </div>
                {supplierMetricFilter === 'paid' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 shrink-0"></span>
                )}
              </div>
              <div className="text-xl font-black text-emerald-950 font-mono">
                <span data-testid="sup-paid-card-total">{(supplierPoSummaryMetrics.totalPaid + supplierUnallocatedTotal).toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
              </div>
              <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1">
                {language === 'ar' ? 'إجمالي المدفوعات المسجلة (ج.م)' : 'Recorded Disbursements (L.E.)'}
              </CardDetail>
              {/* R36 batch B2 (screen check): a payment not yet allocated to a PO is paid money too (the card showed 0 against 300 unallocated) */}
              {supplierUnallocatedTotal > 0 ? (
                <div data-testid="sup-paid-card-unallocated" className="text-[10px] font-bold text-amber-700 mt-0.5">
                {language === 'ar' ? `منها غير مخصص لأوامر شراء: ${supplierUnallocatedTotal.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : `of which not allocated to a PO: ${supplierUnallocatedTotal.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
              </div>
              ) : (
                <CardDetail data-testid="sup-paid-card-unallocated" className="text-[10px] font-semibold text-slate-500 mt-0.5">
                {language === 'ar' ? `منها غير مخصص لأوامر شراء: ${supplierUnallocatedTotal.toLocaleString(undefined, { maximumFractionDigits: 2 })}` : `of which not allocated to a PO: ${supplierUnallocatedTotal.toLocaleString(undefined, { maximumFractionDigits: 2 })}`}
              </CardDetail>
              )}
            </div>

            {/* 5. Open AP Balance (Due) */}
            <div
              {...cardOnDemand(() => {
                setSupplierPoViewMode('orders');
                setSupplierMetricFilter(supplierMetricFilter === 'due' ? 'gross' : 'due');
              })}
              className={`group/card p-4 rounded-2xl transition-all cursor-pointer select-none ${
                supplierMetricFilter === 'due'
                  ? 'bg-white border-2 border-rose-600 shadow-sm ring-2 ring-rose-500/25 z-20'
                  : 'bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm z-10'
              }`}
            >
              <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <i className="fa-solid fa-clock-rotate-left text-rose-600"></i>
                  <span>{language === 'ar' ? 'رصيد الموردين المستحق' : 'Open AP Balance (Due)'}</span>
                </div>
                {supplierMetricFilter === 'due' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-600 shrink-0"></span>
                )}
              </div>
              <div className="text-xl font-black text-rose-950 font-mono">
                {supplierPoSummaryMetrics.totalBalanceDue.toLocaleString(undefined, { maximumFractionDigits: 0 })}
              </div>
              <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1">
                {language === 'ar' ? 'ديون مستحقة السداد (ج.م)' : 'Outstanding Liabilities (L.E.)'}
              </CardDetail>
            </div>

            {/* 6. Fulfillment Status */}
            <div
              {...cardOnDemand(() => {
                setSupplierPoViewMode('orders');
                setSupplierMetricFilter(supplierMetricFilter === 'fulfillment' ? 'gross' : 'fulfillment');
              })}
              className={`group/card p-4 rounded-2xl transition-all cursor-pointer select-none ${
                supplierMetricFilter === 'fulfillment'
                  ? 'bg-white border-2 border-slate-700 shadow-sm ring-2 ring-slate-500/25 z-20'
                  : 'bg-white border border-slate-200 hover:border-slate-300 hover:shadow-sm z-10'
              }`}
            >
              <div className="text-[11px] font-semibold text-slate-600 mb-1 flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <i className="fa-solid fa-list-check text-slate-600"></i>
                  <span>{language === 'ar' ? 'حالة التوريد والاستلام' : 'Fulfillment Status'}</span>
                </div>
                {supplierMetricFilter === 'fulfillment' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-700 shrink-0"></span>
                )}
              </div>
              <div className="text-xl font-black text-slate-900 font-mono">
                {supplierPoSummaryMetrics.allReceivedCount} / {supplierPoSummaryMetrics.totalCount}
              </div>
              <CardDetail className="text-[10px] font-semibold text-slate-500 mt-1">
                {supplierPoSummaryMetrics.partialReceivedCount} {language === 'ar' ? 'جزئي' : 'Partial'} • {supplierPoSummaryMetrics.pendingDeliveryCount} {language === 'ar' ? 'قيد التوريد' : 'Pending'}
              </CardDetail>
            </div>
          </div>

          {/* VIEW MODE 1: SUPPLIER PURCHASE ORDERS MASTER TABLE */}
          {supplierPoViewMode === 'orders' && (
            <div className="space-y-4">
              {/* Controls Bar */}
              <div className="flex flex-col lg:flex-row justify-between items-stretch lg:items-center gap-4 bg-slate-50/80 p-4 rounded-2xl border border-slate-200">
                {/* Search Box */}
                <div className="relative flex-1 max-w-md">
                  <input
                    type="text"
                    placeholder={language === 'ar' ? 'ابحث برقم أمر شراء العميل، أمر المورد، اسم المورد، البند...' : 'Search Customer PO #, Supplier PO #, Supplier, Item...'}
                    className="w-full px-4 py-2.5 pl-10 bg-white border border-slate-200 rounded-xl outline-none focus:border-blue-500 font-bold transition-all text-xs shadow-xs"
                    value={supplierPoSearchQuery}
                    onChange={e => setSupplierPoSearchQuery(e.target.value)}
                  />
                  <i className="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                  {supplierPoSearchQuery && (
                    <button
                      onClick={() => setSupplierPoSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
                    >
                      <i className="fa-solid fa-xmark"></i>
                    </button>
                  )}
                </div>

                {/* Filters */}
                <div className="flex items-center gap-2 flex-wrap">
                  {/* Fulfillment Filter */}
                  <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 shadow-2xs">
                    {(['all', 'ALL_RECEIVED', 'PARTIALLY_RECEIVED', 'PENDING_DELIVERY'] as const).map(st => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setSupplierPoStatusFilter(st)}
                        className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase transition-all ${
                          supplierPoStatusFilter === st
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'text-slate-500 hover:text-slate-800'
                        }`}
                      >
                        {st === 'all' ? (language === 'ar' ? 'كل الاستلام' : 'All Receiving') :
                         st === 'ALL_RECEIVED' ? (language === 'ar' ? 'مستلم بالكامل' : 'All Received') :
                         st === 'PARTIALLY_RECEIVED' ? (language === 'ar' ? 'جزئي' : 'Partial') : (language === 'ar' ? 'قيد التوريد' : 'Pending')}
                      </button>
                    ))}
                  </div>

                  {/* Payment Filter */}
                  <select
                    value={supplierPoPaymentFilter}
                    onChange={e => setSupplierPoPaymentFilter(e.target.value as any)}
                    className="px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 outline-none focus:border-blue-500 shadow-2xs"
                  >
                    <option value="all">{language === 'ar' ? 'كل التسويات' : 'All Settlements'}</option>
                    <option value="due">{language === 'ar' ? 'مستحق سداد' : 'Payment Due'}</option>
                    <option value="settled">{language === 'ar' ? 'مسوى / مسدد' : 'Settled / Paid'}</option>
                    <option value="overpaid">{language === 'ar' ? 'مدفوع بالزيادة' : 'Overpaid'}</option>
                  </select>

                  {/* Expand / Collapse All */}
                  <button
                    type="button"
                    onClick={handleToggleExpandAllSupplierPos}
                    className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white border border-slate-200 text-slate-600 hover:bg-slate-100 transition-all inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
                  >
                    <i className={`fa-solid fa-${filteredSupplierPOs.length > 0 && filteredSupplierPOs.every(po => expandedSupplierPoIds[po.id]) ? 'chevron-up' : 'chevron-down'} text-[10px]`}></i>
                    <span>
                      {filteredSupplierPOs.length > 0 && filteredSupplierPOs.every(po => expandedSupplierPoIds[po.id])
                        ? (language === 'ar' ? 'طي الكل' : 'Collapse All')
                        : (language === 'ar' ? 'توسيع الكل' : 'Expand All')}
                    </span>
                  </button>
                </div>
              </div>

              {/* Supplier POs Table */}
              <div className="overflow-x-auto rounded-3xl border border-slate-200 shadow-xs">
                <table className="w-full text-start text-xs" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                  <thead className="bg-slate-100 text-[12px] font-semibold text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="w-8 px-3 py-3.5 text-center"></th>
                      <SortTh sorter={fs} table="supplierPOs" col="customerPo" className="px-5 py-3.5 text-start">{language === 'ar' ? 'أمر شراء العميل' : 'Customer PO #'}</SortTh>
                      <SortTh sorter={fs} table="supplierPOs" col="supplierPo" className="px-5 py-3.5 text-start">{language === 'ar' ? 'أمر شراء المورد' : 'Supplier PO #'}</SortTh>
                      <SortTh sorter={fs} table="supplierPOs" col="net" className="px-5 py-3.5 text-end">{language === 'ar' ? 'القيمة (صافي)' : 'Value (Net)'}</SortTh>
                      <SortTh sorter={fs} table="supplierPOs" col="tax" className="px-5 py-3.5 text-end">{language === 'ar' ? `الضريبة (${pctLabel(shownSupplierPoRates, true)})` : `Tax (${pctLabel(shownSupplierPoRates, false)})`}</SortTh>
                      <SortTh sorter={fs} table="supplierPOs" col="gross" className="px-5 py-3.5 text-end">{language === 'ar' ? 'الإجمالي (شامل)' : 'Total (Gross)'}</SortTh>
                      <SortTh sorter={fs} table="supplierPOs" col="receipt" className="px-5 py-3.5 text-center">{language === 'ar' ? 'حالة الاستلام' : 'Receipt Status'}</SortTh>
                      <SortTh sorter={fs} table="supplierPOs" col="paid" className="px-5 py-3.5 text-end">{language === 'ar' ? 'المدفوع / رصيد المورد' : 'Paid / AP Balance'}</SortTh>
                      <th className="px-6 py-3.5 text-end">{language === 'ar' ? 'الإجراءات' : 'Actions'}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                    {filteredSupplierPOs.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="py-16 text-center text-slate-400">
                          <i className="fa-solid fa-inbox text-4xl mb-3 text-slate-300"></i>
                          <div className="text-xs uppercase font-black tracking-widest">{language === 'ar' ? 'لم يتم العثور على أوامر شراء موردين' : 'No Supplier Purchase Orders Found'}</div>
                          <div className="text-[10px] text-slate-400 mt-1 font-medium">{language === 'ar' ? 'جرب تعديل كلمات البحث أو الفلاتر' : 'Try adjusting your search query or filters'}</div>
                        </td>
                      </tr>
                    ) : (
                      fs.sort('supplierPOs', filteredSupplierPOs, {
                        customerPo: (po: any) => po.customerReferenceNumber || po.orderNumber, supplierPo: (po: any) => po.poNumber,
                        net: (po: any) => po.netValue, tax: (po: any) => po.taxAmount, gross: (po: any) => po.grossTotal,
                        receipt: (po: any) => (po.totalOrderedQty ? (po.totalReceivedQty || 0) / po.totalOrderedQty : 0),
                        paid: (po: any) => po.paidAmount,
                      }).map((po, poIdx) => {
                        const isExpanded = Boolean(expandedSupplierPoIds[po.id]);
                        const isEven = poIdx % 2 === 1;
                        const rowBg = isExpanded ? 'bg-blue-50/40' : isEven ? 'bg-slate-50/50' : 'bg-white';

                        return (
                          <React.Fragment key={po.id}>
                            <tr
                              onClick={() => toggleSupplierPoExpand(po.id)}
                              className={`${rowBg} hover:bg-blue-50/60 transition-colors cursor-pointer select-none border-b border-slate-100`}
                            >
                              {/* Chevron */}
                              <td className="px-3 py-4 text-center">
                                <i className={`fa-solid fa-chevron-${isExpanded ? 'down' : 'right'} text-slate-400 text-xs transition-transform`}></i>
                              </td>

                              {/* Customer PO # */}
                              <td className="px-5 py-4">
                                <div className="font-mono text-xs font-black text-slate-800">
                                  {po.customerReferenceNumber}
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <span className="font-mono text-[9px] text-blue-600 font-bold bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200">
                                    {po.orderNumber}
                                  </span>
                                  <span className="text-[9px] text-slate-400 truncate max-w-[140px]" title={po.customerName}>
                                    {po.customerName}
                                  </span>
                                </div>
                              </td>

                              {/* Supplier PO # */}
                              <td className="px-5 py-4">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <div className="inline-flex items-center gap-1.5 font-mono text-xs font-black text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                                    <i className="fa-solid fa-file-contract text-[10px]"></i>
                                    <span>{po.poNumber}</span>
                                  </div>
                                  {po.isExtension && (
                                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-black uppercase bg-purple-50 text-purple-700 border border-purple-200" title={language === 'ar' ? 'تم تمديد وتعديل أمر الشراء' : 'Amended / Extended PO'}>
                                      <i className="fa-solid fa-code-branch text-[7px]"></i>
                                      <span>{language === 'ar' ? 'معدل / ملحق' : 'Amended / Ext'}</span>
                                    </span>
                                  )}
                                  {po.isKept && (
                                    <span data-testid="supplier-po-kept-badge" className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[8px] font-black uppercase bg-orange-50 text-orange-700 border border-orange-200" title={language === 'ar' ? 'أمر شراء سلّم المورد عليه وأُبقي عند إلغاء الطلب (عرض فقط)' : 'Delivered PO kept when the order was cancelled (read-only)'}>
                                      <i className="fa-solid fa-file-circle-xmark text-[7px]"></i>
                                      <span>{po.isKeptRevert ? (language === 'ar' ? 'محتفظ به بعد إرجاع أمر الشراء' : 'Kept on PO revert') : (language === 'ar' ? 'محتفظ به بعد الإلغاء' : 'Kept on order cancel')}</span>
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs font-bold text-slate-700 mt-1 flex items-center gap-1">
                                  <i className="fa-solid fa-truck text-[9px] text-slate-400"></i>
                                  <span>{po.supplierName}</span>
                                </div>
                              </td>

                              {/* Value (Net) */}
                              <td className="px-5 py-4 text-end font-mono text-xs font-bold text-slate-700">
                                {po.netValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                              </td>

                              {/* Tax (14%) */}
                              <td className="px-5 py-4 text-end font-mono text-xs font-bold text-purple-700">
                                {po.taxAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                              </td>

                              {/* Total (Gross) */}
                              <td className="px-5 py-4 text-end font-mono text-sm font-black text-slate-900">
                                {po.grossTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                              </td>

                              {/* Delivery / Receipt Status */}
                              <td className="px-5 py-4 text-center">
                                {po.receiptStatus === 'ALL_RECEIVED' ? (
                                  <div>
                                    <span className="px-2.5 py-1 rounded-full text-[9px] font-black uppercase bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1 shadow-2xs">
                                      <i className="fa-solid fa-circle-check text-emerald-600"></i>
                                      <span>{language === 'ar' ? 'مستلم بالكامل' : 'All Received'} ({po.receivedComponentsCount}/{po.totalComponentsCount})</span>
                                    </span>
                                    <div className="text-[8px] font-mono text-slate-400 mt-0.5">
                                      {po.totalReceivedQty.toLocaleString()} / {po.totalOrderedQty.toLocaleString()} {language === 'ar' ? 'وحدة' : 'units'}
                                    </div>
                                  </div>
                                ) : po.receiptStatus === 'PARTIALLY_RECEIVED' ? (
                                  <div>
                                    <span className="px-2.5 py-1 rounded-full text-[9px] font-black uppercase bg-amber-50 text-amber-700 border border-amber-200 inline-flex items-center gap-1 shadow-2xs">
                                      <i className="fa-solid fa-boxes-packing text-amber-600"></i>
                                      <span>{language === 'ar' ? 'جزئي' : 'Partial'} ({po.receivedComponentsCount}/{po.totalComponentsCount})</span>
                                    </span>
                                    <div className="text-[8px] font-mono text-amber-700 mt-0.5 font-bold">
                                      {po.totalReceivedQty.toLocaleString()} / {po.totalOrderedQty.toLocaleString()} {language === 'ar' ? 'وحدة' : 'units'}
                                    </div>
                                  </div>
                                ) : (
                                  <div>
                                    <span className="px-2.5 py-1 rounded-full text-[9px] font-black uppercase bg-slate-100 text-slate-500 border border-slate-200 inline-flex items-center gap-1 shadow-2xs">
                                      <i className="fa-solid fa-clock text-slate-400"></i>
                                      <span>{language === 'ar' ? 'قيد التوريد' : 'Pending Delivery'} ({po.receivedComponentsCount}/{po.totalComponentsCount})</span>
                                    </span>
                                    <div className="text-[8px] font-mono text-slate-400 mt-0.5">
                                      0 / {po.totalOrderedQty.toLocaleString()} {language === 'ar' ? 'وحدة' : 'units'}
                                    </div>
                                  </div>
                                )}
                                {po.paidUnreceivedQty > 0 && (
                                  <div className="mt-1">
                                    <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase bg-indigo-50 text-indigo-700 border border-indigo-200 inline-flex items-center gap-1 shadow-2xs font-mono" title={`${po.paidUnreceivedQty} units paid for but not yet received into stock`}>
                                      <i className="fa-solid fa-boxes-packing text-indigo-600"></i>
                                      <span>{po.paidUnreceivedQty.toLocaleString()} {language === 'ar' ? 'مدفوع لم يستلم' : 'Paid & Unreceived'}</span>
                                    </span>
                                  </div>
                                )}
                              </td>

                              {/* Paid / AP Balance */}
                              <td className="px-5 py-4 text-end">
                                <div className="text-xs font-mono font-bold text-emerald-700">
                                  {language === 'ar' ? 'المدفوع:' : 'Paid:'} {po.paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                                </div>
                                <div className="mt-0.5">
                                  {po.isSettled ? (
                                    <span className="px-2 py-0.5 rounded-md text-[9px] font-black uppercase bg-emerald-50 text-emerald-700 border border-emerald-200 inline-block">
                                      {language === 'ar' ? 'تمت التسوية ✓' : 'Settled ✓'}
                                    </span>
                                  ) : po.isOverpaid ? (
                                    <span className="px-2 py-0.5 rounded-md text-[9px] font-black uppercase bg-blue-50 text-blue-700 border border-blue-200 inline-block font-mono">
                                      {language === 'ar' ? 'مدفوع بالزيادة' : 'Overpaid'} +{(po.paidAmount - po.grossTotal).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                                    </span>
                                  ) : (
                                    <span className="text-xs font-mono font-black text-rose-700">
                                      {language === 'ar' ? 'مستحق:' : 'Due:'} {po.balanceDue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Actions */}
                              <td className="px-6 py-4 text-end">
                                {po.poNumber !== 'N/A' && po.supplierId !== 'unknown' && ( // t260
                                  <div className="mb-2 flex flex-wrap justify-end gap-2">
                                    <SupplierInvoicesButton supplierId={po.supplierId} poNumber={po.poNumber} name={`${po.poNumber} - ${po.supplierName}`} testid={`spo-invoices-${po.id}`} onChanged={fetchData} />
                                    <SupplierScheduleButton supplierId={po.supplierId} poNumber={po.poNumber} name={`${po.poNumber} - ${po.supplierName}`} testid={`spo-schedule-${po.id}`} />
                                  </div>
                                )}
                                {po.isKept ? (
                                  <span data-testid="supplier-po-kept-readonly" className="text-[9px] font-bold text-slate-500 inline-block max-w-[160px] text-end">
                                    {po.isKeptRevert ? (language === 'ar' ? 'عرض فقط: الجزء المستلم أُبقي بعد إرجاع أمر الشراء؛ مدفوعاته ومستحقاته في دفتر المورد' : 'Read-only: delivered part kept on PO revert; its payments and payable follow the supplier ledger') : (language === 'ar' ? 'عرض فقط: أُبقي بعد إلغاء الطلب؛ مدفوعاته ومستحقاته في دفتر المورد' : 'Read-only: kept on order cancel; its payments and payable follow the supplier ledger')}
                                  </span>
                                ) : (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openSupplierPoPaymentModal(po);
                                  }}
                                  className={`px-3.5 py-2 rounded-xl text-[10px] font-black uppercase transition-all inline-flex items-center gap-1.5 shadow-sm cursor-pointer whitespace-nowrap ${
                                    po.isSettled
                                      ? 'bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200'
                                      : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-200'
                                  }`}
                                >
                                  <i className="fa-solid fa-credit-card text-[9px]"></i>
                                  <span>{po.isSettled ? (language === 'ar' ? 'إضافة دفعة' : 'Add Payment') : (language === 'ar' ? 'سداد للمورد' : 'Pay Supplier')}</span>
                                </button>
                                )}
                              </td>
                            </tr>

                            {/* EXPANDABLE ACCORDION: COMPONENTS & PAYMENTS */}
                            {isExpanded && (
                              <tr className="bg-slate-50/70 border-b border-slate-200">
                                <td colSpan={9} className="p-6 space-y-5 animate-in fade-in duration-200">
                                  {/* Subtable Header */}
                                  <div className="flex items-center justify-between flex-wrap gap-2 pb-2 border-b border-slate-200">
                                    <div className="flex items-center gap-2">
                                      <i className="fa-solid fa-layer-group text-blue-600 text-xs"></i>
                                      <span className="text-xs font-black uppercase tracking-wider text-slate-800">
                                        {language === 'ar' ? 'تفصيل مكونات أمر شراء المورد' : 'Supplier PO Components Breakdown'} ({po.components.length} {language === 'ar' ? 'بنود' : 'Items'})
                                      </span>
                                    </div>
                                    <div className="text-[10px] font-bold text-slate-400">
                                      {language === 'ar' ? 'المورد:' : 'Supplier:'} <span className="text-slate-700 font-black">{po.supplierName}</span> • {language === 'ar' ? 'أمر الشراء:' : 'PO #:'} <span className="font-mono text-blue-700 font-bold">{po.poNumber}</span>
                                    </div>
                                  </div>

                                  {/* Components Breakdown Table */}
                                  <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
                                    <table className="w-full text-start text-xs">
                                      <thead className="bg-slate-100 text-[12px] font-semibold text-slate-500 border-b border-slate-200">
                                        <tr>
                                          <SortTh sorter={fs} table={`spoComp-${po.id}`} col="description" className="px-5 py-3 text-start">{language === 'ar' ? 'وصف المكون' : 'Component Description'}</SortTh>
                                          <SortTh sorter={fs} table={`spoComp-${po.id}`} col="parentItem" className="px-5 py-3 text-start">{language === 'ar' ? 'بند طلب العميل' : 'Parent Order Item'}</SortTh>
                                          <SortTh sorter={fs} table={`spoComp-${po.id}`} col="unitCost" className="px-5 py-3 text-end">{language === 'ar' ? 'سعر الوحدة' : 'Unit Cost'}</SortTh>
                                          <SortTh sorter={fs} table={`spoComp-${po.id}`} col="qty" className="px-5 py-3 text-center">{language === 'ar' ? 'الكمية المطلوبة' : 'Ordered Qty'}</SortTh>
                                          <SortTh sorter={fs} table={`spoComp-${po.id}`} col="net" className="px-5 py-3 text-end">{language === 'ar' ? 'القيمة الصافية' : 'Net Value'}</SortTh>
                                          <SortTh sorter={fs} table={`spoComp-${po.id}`} col="tax" className="px-5 py-3 text-end">{language === 'ar' ? `الضريبة (${pctLabel(po.components.map((c: any) => numOf(c.taxRate)), true)})` : `Tax (${pctLabel(po.components.map((c: any) => numOf(c.taxRate)), false)})`}</SortTh>
                                          <SortTh sorter={fs} table={`spoComp-${po.id}`} col="gross" className="px-5 py-3 text-end">{language === 'ar' ? 'الإجمالي الشامل' : 'Total Gross'}</SortTh>
                                          <SortTh sorter={fs} table={`spoComp-${po.id}`} col="received" className="px-5 py-3 text-center">{language === 'ar' ? 'حالة وكمية الاستلام' : 'Received Status & Qty'}</SortTh>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                                        {fs.sort(`spoComp-${po.id}`, po.components, {
                                          description: (c: any) => c.description, parentItem: (c: any) => c.parentItemDesc, unitCost: (c: any) => numOf(c.unitCost),
                                          qty: (c: any) => numOf(c.allocPoQty ?? c.quantity), net: (c: any) => c.netCost || 0, tax: (c: any) => c.taxAmount || 0, gross: (c: any) => c.grossCost || 0,
                                          received: (c: any) => (numOf(c.allocPoQty ?? c.quantity) ? numOf(c.receivedQty) / numOf(c.allocPoQty ?? c.quantity) : 0),
                                        }).map((c: any, cIdx: number) => {
                                          // unreadable-figure rule: a stored quantity that is not a number reads 0; ERP-ALLOC-DUPBLOCK: a stock part
                                          // allocated from shows its PO quantity (quantity left + units allocated away), set only on such a part
                                          const ordQty = numOf(c.allocPoQty ?? c.quantity);
                                          const origQty = numOf(c.originalPoQuantity);
                                          const recQty = numOf(c.receivedQty);
                                          const isFull = recQty >= ordQty && ordQty > 0;
                                          const isPart = recQty > 0 && !isFull;
                                          // part percent: stored quantity 0 or none divides by 1, as before the unreadable-figure rule (allocating all of a received
                                          // stock part leaves quantity 0, received 5: 500%); a stored quantity that cannot be read, or a result that is not finite, shows 0%
                                          const partPctRaw = ordQty || !c.quantity ? Math.round((recQty / (ordQty || 1)) * 100) : 0;
                                          const partPct = Number.isFinite(partPctRaw) ? partPctRaw : 0;

                                          return (
                                            <tr key={c.id || cIdx} className="hover:bg-slate-50/70 transition-colors">
                                              <td className="px-5 py-3">
                                                <div className="font-black text-slate-800 flex items-center gap-1.5 flex-wrap">
                                                  <span>{plainText(c.description)}</span>
                                                  {c.isExtension && (
                                                    <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase bg-purple-100 text-purple-800 border border-purple-200" title={`Amended / Extended PO (Original Qty: ${origQty || 'N/A'})`}>
                                                      {language === 'ar' ? 'ملحق' : 'Ext'} {origQty ? `(${origQty})` : ''}
                                                    </span>
                                                  )}
                                                  {c.paidUnreceivedQty > 0 && (
                                                    <span className="px-1.5 py-0.5 rounded text-[8px] font-black uppercase bg-indigo-100 text-indigo-800 border border-indigo-200 font-mono" title={`${c.paidUnreceivedQty} units paid but unreceived`}>
                                                      {c.paidUnreceivedQty} {language === 'ar' ? 'مدفوع غير مستلم' : 'Paid Unreceived'}
                                                    </span>
                                                  )}
                                                </div>
                                                {c.status && (
                                                  <span className="text-[8px] font-mono uppercase text-slate-400 tracking-wider">
                                                    {language === 'ar' ? 'الحالة:' : 'Status:'} {plainText(c.status)}
                                                  </span>
                                                )}
                                              </td>
                                              <td className="px-5 py-3 text-slate-500 max-w-xs truncate" title={plainText(c.parentItemDesc)}>
                                                {plainText(c.parentItemDesc) || '-'}
                                              </td>
                                              <td className="px-5 py-3 text-end font-mono text-slate-600">
                                                {numOf(c.unitCost).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                                              </td>
                                              <td className="px-5 py-3 text-center font-mono">
                                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                                                  {ordQty.toLocaleString()}
                                                </span>
                                              </td>
                                              <td className="px-5 py-3 text-end font-mono text-slate-700">
                                                {(c.netCost || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                                              </td>
                                              <td className="px-5 py-3 text-end font-mono text-purple-700">
                                                {(c.taxAmount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                                              </td>
                                              <td className="px-5 py-3 text-end font-mono font-black text-slate-900">
                                                {(c.grossCost || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                                              </td>
                                              <td className="px-5 py-3 text-center">
                                                {isFull ? (
                                                  <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1 font-mono">
                                                    <i className="fa-solid fa-check"></i>
                                                    <span>{recQty.toLocaleString()} / {ordQty.toLocaleString()} (100%)</span>
                                                  </span>
                                                ) : isPart ? (
                                                  <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase bg-amber-50 text-amber-700 border border-amber-200 inline-flex items-center gap-1 font-mono">
                                                    <i className="fa-solid fa-clock"></i>
                                                    <span>{recQty.toLocaleString()} / {ordQty.toLocaleString()} ({partPct}%)</span>
                                                  </span>
                                                ) : (
                                                  <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase bg-slate-100 text-slate-500 border border-slate-200 inline-flex items-center gap-1 font-mono">
                                                    <i className="fa-solid fa-hourglass-start"></i>
                                                    <span>0 / {ordQty.toLocaleString()} (0%)</span>
                                                  </span>
                                                )}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>

                                  {/* Payment History for this PO */}
                                  <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3 shadow-xs">
                                    <div className="flex items-center justify-between">
                                      <div className="flex items-center gap-2">
                                        <i className="fa-solid fa-clock-rotate-left text-emerald-600 text-xs"></i>
                                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-700">
                                          {language === 'ar' ? 'المدفوعات والإيصالات المرفقة' : 'Disbursements & Receipts Attached'} ({po.payments.length})
                                        </span>
                                      </div>
                                      {!po.isKept && (
                                      <button
                                        type="button"
                                        onClick={() => openSupplierPoPaymentModal(po)}
                                        className="text-[9px] font-black uppercase text-emerald-700 hover:text-emerald-800 underline inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <i className="fa-solid fa-plus text-[8px]"></i>
                                        <span>{language === 'ar' ? 'إضافة دفعة جديدة' : 'Add New Payment'}</span>
                                      </button>
                                      )}
                                    </div>

                                    {po.payments.length === 0 ? (
                                      <div className="text-center py-4 text-slate-400 text-xs italic">
                                        {language === 'ar' ? 'لا توجد مدفوعات مسجلة بعد لأمر الشراء هذا.' : 'No payments recorded yet for this Purchase Order.'}
                                      </div>
                                    ) : (
                                      <div className="divide-y divide-slate-100 text-xs">
                                        {po.payments.map((p: any, pIdx: number) => (
                                          <div key={p.id || pIdx} className="py-2.5 flex items-center justify-between flex-wrap gap-2">
                                            <div className="flex items-center gap-3">
                                              <div className="w-7 h-7 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center font-bold text-xs">
                                                <i className="fa-solid fa-receipt"></i>
                                              </div>
                                              <div>
                                                <div className="font-mono font-black text-slate-800">
                                                  {(numOf(p.allocatedToThisPo) || numOf(p.amount)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                                                </div>
                                                <div className="text-[9px] text-slate-400">
                                                  {new Date(p.date).toLocaleDateString()} • {language === 'ar' ? 'المرجع:' : 'Ref:'} {p.memo || (language === 'ar' ? 'سداد مورد' : 'Supplier Payment')} • {language === 'ar' ? 'المستخدم:' : 'User:'} {p.user || (language === 'ar' ? 'النظام' : 'System')}
                                                </div>
                                              </div>
                                            </div>

                                            {p.receiptFile && (
                                              <button
                                                type="button"
                                                onClick={() => downloadOrViewSupplierReceipt(p.receiptFile, `receipt-${po.poNumber}`)}
                                                className="px-3 py-1.5 rounded-lg text-[9px] font-black uppercase bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 transition-all inline-flex items-center gap-1.5 cursor-pointer shadow-2xs"
                                              >
                                                <i className="fa-solid fa-paperclip text-emerald-600"></i>
                                                <span>{language === 'ar' ? 'عرض الإيصال/الفاتورة المرفقة' : 'View Attached Receipt/Invoice'}</span>
                                              </button>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* VIEW MODE 2: SUPPLIER ACCOUNTS & LEDGER STATEMENTS */}
          {supplierPoViewMode === 'statements' && (
            <div className="space-y-6">
              {/* Single Selection Banner */}
              {selectedSupplierIds.length === 1 && selectedSupplierIds[0] !== 'all' && (
                <div className="flex items-center justify-between p-4 bg-blue-50 border border-blue-200 rounded-2xl flex-wrap gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold">
                      <i className="fa-solid fa-truck"></i>
                    </div>
                    <div>
                      <div className="text-sm font-black text-blue-900">
                        {language === 'ar' ? 'دفتر أستاذ المورد:' : 'Supplier AP Ledger:'} {(suppliers || []).find(s => s.id === selectedSupplierIds[0])?.name || (language === 'ar' ? 'المورد المحدد' : 'Selected Supplier')}
                      </div>
                      <div className="text-[10px] text-blue-600 font-bold uppercase tracking-wider">
                        {language === 'ar' ? 'عرض تفاصيل حساب مورد منفرد وسداد المستحقات' : 'Viewing Single Supplier Account Detail & Payment Dispatch'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSupplierIds(['all']);
                      loadSupplierLedger(['all']);
                    }}
                    className="px-4 py-2 rounded-xl text-xs font-black uppercase bg-white border border-blue-200 text-blue-700 hover:bg-blue-100 transition-all inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <i className="fa-solid fa-arrow-left"></i>
                    <span>{language === 'ar' ? 'عرض جدول حسابات الموردين' : 'View All Suppliers AP Table'}</span>
                  </button>
                </div>
              )}

              {/* All Suppliers Accounts Payable (AP) Master Table */}
              {(selectedSupplierIds.includes('all') || selectedSupplierIds.length === 0 || selectedSupplierIds.length > 1) && (
                <div className="space-y-4">
                  <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-black uppercase tracking-tight text-slate-800">
                        {language === 'ar' ? 'جدول حسابات الموردين والدائنين (AP)' : 'All Suppliers Accounts Payable (AP) Master Table'}
                      </span>
                      <span className="text-[9px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full uppercase">
                        {supplierAnalytics.length} {language === 'ar' ? 'حساب' : 'Accounts'}
                      </span>
                    </div>
                    <div className="relative w-full md:w-80">
                      <input
                        type="text"
                        placeholder={language === 'ar' ? 'ابحث باسم المورد، بيانات الاتصال...' : 'Search supplier name, contact...'}
                        className="w-full px-4 py-2.5 pl-10 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-blue-500 font-bold transition-all text-xs"
                        value={supplierSearchQuery}
                        onChange={e => setSupplierSearchQuery(e.target.value)}
                      />
                      <i className="fa-solid fa-magnifying-glass absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-3xl border border-slate-200 shadow-xs">
                    <table className="w-full text-start text-xs" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                      <thead className="bg-slate-100 text-[12px] font-semibold text-slate-500">
                        <tr>
                          <SortTh sorter={fs} table="apMaster" col="supplier" className="px-6 py-3.5">{language === 'ar' ? 'اسم المورد وبيانات الاتصال' : 'Supplier Name & Contact'}</SortTh>
                          <SortTh sorter={fs} table="apMaster" col="components" className="px-4 py-3.5 text-center">{language === 'ar' ? 'المكونات' : 'Components'}</SortTh>
                          <SortTh sorter={fs} table="apMaster" col="committed" className="px-5 py-3.5 text-end">{language === 'ar' ? 'الأوامر المعتمدة' : 'Committed POs'}</SortTh>
                          <SortTh sorter={fs} table="apMaster" col="delivered" className="px-5 py-3.5 text-end">{language === 'ar' ? 'القيمة المستلمة' : 'Delivered Value'}</SortTh>
                          <SortTh sorter={fs} table="apMaster" col="paid" className="px-5 py-3.5 text-end">{language === 'ar' ? 'المدفوع حتى تاريخه' : 'Paid to Date'}</SortTh>
                          <SortTh sorter={fs} table="apMaster" col="fulfilledAP" className="px-5 py-3.5 text-end">{language === 'ar' ? 'مستحق السداد (بضاعة مستلمة)' : 'Fulfilled AP (Due)'}</SortTh>
                          <SortTh sorter={fs} table="apMaster" col="totalAP" className="px-5 py-3.5 text-end">{language === 'ar' ? 'إجمالي رصيد الدائنين' : 'Total Open AP'}</SortTh>
                          <SortTh sorter={fs} table="apMaster" col="inputVat" className="px-5 py-3.5 text-end">{language === 'ar' ? `ضريبة المدخلات (${pctLabel(supplierAnalytics.flatMap(x => x.rates), true)})` : `Input VAT (${pctLabel(supplierAnalytics.flatMap(x => x.rates), false)})`}</SortTh>
                          <SortTh sorter={fs} table="apMaster" col="status" className="px-4 py-3.5 text-center">{language === 'ar' ? 'الحالة' : 'Status'}</SortTh>
                          <th className="px-6 py-3.5 text-end">{language === 'ar' ? 'الإجراءات' : 'Actions'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                        {fs.sort('apMaster', supplierAnalytics
                          .filter(sa => {
                            if (!supplierSearchQuery) return true;
                            const q = supplierSearchQuery.toLowerCase().trim();
                            return (
                              sa.supplier.name.toLowerCase().includes(q) ||
                              (sa.supplier.email || '').toLowerCase().includes(q) ||
                              (sa.supplier.phone || '').toLowerCase().includes(q)
                            );
                          }), {
                            supplier: (sa: any) => sa.supplier.name, components: (sa: any) => sa.compCount, committed: (sa: any) => sa.committed,
                            delivered: (sa: any) => sa.delivered, paid: (sa: any) => sa.paid, fulfilledAP: (sa: any) => sa.fulfilledAP,
                            totalAP: (sa: any) => sa.totalAP, inputVat: (sa: any) => sa.inputTax, status: (sa: any) => supplierApStatusRank(sa.status),
                          }).map(sa => (
                            <tr key={sa.supplier.id} className="hover:bg-slate-50/80 transition-colors">
                              <td className="px-6 py-3.5">
                                <div className="font-black text-slate-800 text-sm">{sa.supplier.name}</div>
                                <div className="text-[10px] text-slate-400 font-normal">{sa.supplier.email || sa.supplier.phone || 'N/A'}</div>
                              </td>
                              <td className="px-4 py-3.5 text-center font-mono">
                                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-600 text-xs">
                                  {sa.compCount}
                                </span>
                              </td>
                              <td className="px-5 py-3.5 text-end font-mono">
                                {sa.committed.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                              </td>
                              <td className="px-5 py-3.5 text-end font-mono">
                                {sa.delivered.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                              </td>
                              <td className="px-5 py-3.5 text-end font-mono text-emerald-700 font-black">
                                {sa.paid.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                              </td>
                              <td className="px-5 py-3.5 text-end font-mono">
                                {sa.fulfilledAP > 0 ? (
                                  <span className="px-2 py-0.5 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 font-black">
                                    {sa.fulfilledAP.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                                  </span>
                                ) : (
                                  <span className="text-emerald-700 font-bold">0.00</span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-end font-mono">
                                {sa.totalAP > 0 ? (
                                  <span className="text-slate-800 font-black">
                                    {sa.totalAP.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                                  </span>
                                ) : (
                                  <span className="text-emerald-700">0.00</span>
                                )}
                              </td>
                              <td className="px-5 py-3.5 text-end font-mono text-purple-700">
                                {sa.inputTax.toFixed(2)} {language === 'ar' ? 'ج.م' : 'L.E.'}
                              </td>
                              <td className="px-4 py-3.5 text-center">
                                <span className={`px-2.5 py-0.5 rounded-full text-[8px] font-black uppercase border ${
                                  sa.status === 'overpaid' ? 'bg-blue-50 text-blue-700 border-blue-200' :
                                  sa.status === 'settled' ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                                  sa.status === 'payment_due' ? 'bg-rose-50 text-rose-700 border-rose-200' :
                                  sa.status === 'committed' ? 'bg-amber-50 text-amber-700 border-amber-200' :
                                  'bg-slate-50 text-slate-400 border-slate-200'
                                }`}>
                                  {sa.status === 'overpaid' ? (language === 'ar' ? 'مدفوع بالزيادة' : 'Overpaid') :
                                   sa.status === 'settled' ? (language === 'ar' ? 'تمت التسوية ✓' : 'Settled ✓') :
                                   sa.status === 'payment_due' ? (language === 'ar' ? 'مستحق سداد' : 'Payment Due') :
                                   sa.status === 'committed' ? (language === 'ar' ? 'قيد التوريد' : 'In Production') : (language === 'ar' ? 'لا توجد أوامر' : 'No Orders')}
                                </span>
                              </td>
                              <td className="px-6 py-3.5 text-end">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedSupplierIds([sa.supplier.id]);
                                    loadSupplierLedger([sa.supplier.id]);
                                    setSpMemo(generatePaymentRef());
                                  }}
                                  className="px-3 py-1.5 rounded-xl text-[9px] font-black uppercase bg-blue-50 border border-blue-200 text-blue-700 hover:bg-blue-100 transition-all inline-flex items-center gap-1.5 cursor-pointer shadow-xs"
                                >
                                  <i className="fa-solid fa-credit-card text-[8px]"></i>
                                  <span>{language === 'ar' ? 'كشف الحساب' : 'Statement'}</span>
                                </button>
                                <button
                                  type="button" data-testid={`sup-statement-${sa.supplier.id}`}
                                  onClick={() => setStmtTarget({ kind: 'supplier', id: sa.supplier.id, name: sa.supplier.name })}
                                  className="ms-1 px-3 py-1.5 rounded-xl text-[9px] font-black uppercase bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 transition-all inline-flex items-center gap-1.5 cursor-pointer"
                                  title={language === 'ar' ? 'كشف حساب المورد بالتاريخ (إجمالي شامل الضريبة) مع الطباعة' : 'Dated supplier statement (gross) with print'}
                                >
                                  <i className="fa-solid fa-file-lines text-[8px]"></i>
                                  <span>{language === 'ar' ? 'كشف بالتاريخ' : 'Dated statement'}</span>
                                </button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Supplier Selector */}
              <div className="flex flex-col lg:flex-row gap-6 items-start">
                <div className="flex-1 w-full">
                  <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-2 block">{t('finance.supplier.selectSupplier')}</label>
                  <div className="relative w-full md:w-96">
                    <button
                      onClick={() => setShowSupplierDropdown(!showSupplierDropdown)}
                      className="w-full px-5 py-3 bg-white border-2 border-slate-200 rounded-2xl font-bold text-sm outline-none focus:border-blue-500 transition-all text-start flex justify-between items-center"
                    >
                      <span>
                        {selectedSupplierIds.includes('all')
                          ? t('finance.supplier.allSuppliers')
                          : selectedSupplierIds.length === 0
                            ? `-- ${t('finance.supplier.selectSupplier')} --`
                            : (() => {
                                if (!suppliers) return `-- ${t('finance.supplier.selectSupplier')} --`;
                                const names = (suppliers || []).filter(s => s && selectedSupplierIds.includes(s.id)).map(s => s.name);
                                if (names.length === 0) return `${selectedSupplierIds.length} ${t('finance.supplier.selectSupplier')}`;
                                if (names.length <= 2) return names.join(', ');
                                return `${names.slice(0, 2).join(', ')} + ${names.length - 2} more`;
                              })()}
                      </span>
                      <i className={`fa-solid fa-chevron-${showSupplierDropdown ? 'up' : 'down'} text-[10px] text-slate-400`}></i>
                    </button>

                    {showSupplierDropdown && (
                      <div className="absolute z-50 mt-2 w-full bg-white border border-slate-200 shadow-2xl rounded-2xl p-4 space-y-2 max-h-60 overflow-y-auto animate-in fade-in zoom-in-95 duration-200">
                        <label className="flex items-center gap-3 p-2 hover:bg-slate-50 rounded-xl cursor-pointer transition-colors group">
                          <input
                            type="checkbox"
                            className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                            checked={selectedSupplierIds.includes('all')}
                            onChange={() => {
                              const next = ['all'];
                              setSelectedSupplierIds(next);
                              loadSupplierLedger(next);
                              setShowSupplierDropdown(false);
                              setSpMemo(generatePaymentRef());
                            }}
                          />
                          <span className="text-[10px] font-black uppercase text-slate-700 group-hover:text-blue-600">{t("finance.supplier.allSuppliers") || "ALL SUPPLIERS"}</span>
                        </label>
                        <div className="h-px bg-slate-100 my-2"></div>
                        {[...suppliers].sort((a, b) => a.name.localeCompare(b.name)).map(s => (
                          <label key={s.id} className="flex items-center gap-3 p-2 hover:bg-slate-50 rounded-xl cursor-pointer transition-colors group">
                            <input
                              type="checkbox"
                              className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                              checked={selectedSupplierIds.includes(s.id)}
                              onChange={() => {
                                let next = [...selectedSupplierIds].filter(id => id !== 'all');
                                if (next.includes(s.id)) {
                                  next = next.filter(id => id !== s.id);
                                } else {
                                  next.push(s.id);
                                }
                                if (next.length === 0) next = [];
                                setSelectedSupplierIds(next);
                                loadSupplierLedger(next);
                                if (next.length === 1) setSpMemo(generatePaymentRef());
                              }}
                            />
                            <span className="text-[10px] font-black uppercase text-slate-700 group-hover:text-blue-600">{s.name}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {spError && !(selectedSupplierIds.length === 1 && selectedSupplierIds[0] !== 'all' && supplierLedger && !spLoading) && ( /* with the payment form on the screen it stands beside the form's button */
                <div className="bg-red-50 border border-red-200 text-red-700 px-6 py-3 rounded-2xl font-bold text-sm">
                  <i className="fa-solid fa-circle-exclamation mr-2"></i>{spError}
                </div>
              )}

              {spLoading && (
                <div className="py-12 text-center text-slate-400">
                  <i className="fa-solid fa-spinner fa-spin text-2xl text-blue-500 mb-2"></i>
                  <div className="text-sm font-bold">{t("finance.supplier.loadingLedger") || (language === 'ar' ? 'جاري تحميل دفتر أستاذ المورد...' : 'Loading supplier ledger...')}</div>
                </div>
              )}

              {selectedSupplierIds.length > 0 && supplierLedger && !spLoading && (
                <div className="space-y-8 animate-in fade-in duration-500">
                  {/* Record New Payment - Only for single selection */}
                  {selectedSupplierIds.length === 1 && selectedSupplierIds[0] !== 'all' && (
                    <div className="bg-slate-50 rounded-2xl border border-slate-200 p-6 space-y-4 shadow-inner">
                      <h3 className="text-sm font-black text-slate-700 uppercase tracking-tight flex items-center gap-2">
                        <i className="fa-solid fa-credit-card text-blue-500"></i> {language === 'ar' ? 'تسجيل سداد جديد' : 'Record New Payment'}
                      </h3>
                      {supplierLedger.balance <= 0 && (
                        <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-2 rounded-xl text-xs font-bold">
                          <i className="fa-solid fa-check-circle mr-1"></i> {language === 'ar' ? 'هذا المورد مسدد بالكامل أو مدفوع بالزيادة.' : 'This supplier is fully paid or overpaid.'}
                        </div>
                      )}
                      <div className="flex flex-col lg:flex-row gap-4">
                        <div className="flex-1">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 block">{t("common.date") || "Date"}</label>
                          <input
                            type="date"
                            className="w-full px-4 py-3 border-2 border-slate-200 rounded-xl font-bold text-sm outline-none focus:border-blue-500 transition-all"
                            value={spDate} onChange={e => setSpDate(e.target.value)}
                          />
                        </div>
                        <div className="flex-1">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 block">{language === 'ar' ? 'المبلغ (ج.م)' : 'Amount (L.E.)'}</label>
                          <input
                            type="number" step="0.01" placeholder="0.00"
                            className="w-full px-4 py-3 border-2 border-slate-200 rounded-xl font-bold text-sm outline-none focus:border-blue-500 transition-all"
                            value={spAmount} onChange={e => setSpAmount(e.target.value)}
                          />
                          {spAmount && parseFloat(spAmount) > supplierLedger.balance && supplierLedger.balance > 0 && (
                            <div className="text-[10px] font-bold text-amber-600 mt-1">
                              <i className="fa-solid fa-triangle-exclamation mr-1"></i> {language === 'ar' ? 'يتجاوز الرصيد المستحق بمقدار' : 'Exceeds outstanding balance by'} {(parseFloat(spAmount) - supplierLedger.balance).toFixed(2)} {language === 'ar' ? 'ج.م' : 'L.E.'}
                            </div>
                          )}
                        </div>
                        <div className="flex-2 lg:w-1/3">
                          <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 block">{language === 'ar' ? 'مرجع السداد / البيان' : 'Payment Reference / Memo'}</label>
                          <input
                            type="text" placeholder={language === 'ar' ? 'مرجع السداد أو البيان...' : 'Payment reference...'}
                            className="w-full px-4 py-3 border-2 border-slate-200 rounded-xl font-bold text-sm outline-none focus:border-blue-500 transition-all"
                            value={spMemo} onChange={e => setSpMemo(e.target.value)}
                          />
                        </div>
                        <div className="lg:w-1/4">
                          <MoneyAccountSelect value={spMoneyAccount} onChange={setSpMoneyAccount} direction="out" testId="sp-money-account" />
                        </div>
                        <div className="flex items-end">
                          <button
                            onClick={handleRecordPayment}
                            disabled={spLoading || !spAmount}
                            className={`px-8 py-4 rounded-xl font-black text-xs uppercase tracking-widest transition-all shadow-lg ${
                              spLoading || !spAmount ? 'bg-slate-200 text-slate-400 cursor-not-allowed' : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-200'
                            }`}
                          >
                             {spLoading ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : <i className="fa-solid fa-paper-plane mr-2"></i>}
                             {language === 'ar' ? 'تسجيل' : 'Record'}
                          </button>
                        </div>
                      </div>
                      <PaymentRefusal text={spError} />
                      {selectedSupplierIds.length === 1 && selectedSupplierIds[0] !== 'all' && (
                        <SupplierPaymentInvoices key={`${selectedSupplierIds[0]}-${supplierLedger.totalPaid}`} supplierId={selectedSupplierIds[0]} amount={parseFloat(spAmount) || 0} disabled={spLoading} onLines={setSpInvoices} />
                      )}
                    </div>
                  )}

                  {/* Summary Cards */}
                  <div className="grid grid-cols-6 gap-4">
                    {[
                      { label: t('finance.supplier.totalOrdered'), value: supplierLedger.totalCommitted, color: 'blue', icon: 'fa-file-contract' },
                      { label: t('finance.supplier.totalReceivedValue'), value: supplierLedger.totalDelivered, color: 'emerald', icon: 'fa-truck-ramp-box' },
                      { label: t('finance.supplier.paidToSupplier'), value: supplierLedger.totalPaid, color: 'violet', icon: 'fa-money-bill-wave' },
                      {
                        label: t('finance.supplier.receivedBalance'),
                        value: (supplierLedger.totalPaid || 0) - (supplierLedger.totalDelivered || 0),
                        color: ((supplierLedger.totalPaid || 0) - (supplierLedger.totalDelivered || 0)) < 0 ? 'red' : 'emerald',
                        icon: 'fa-scale-balanced',
                        hint: language === 'ar' ? '(القيمة السالبة تعني أنه يحتاج أموالاً لبنود مستلمة)' : '(Negative means he needs more money for received items)'
                      },
                      { label: t('finance.supplier.futureExpectedPayment'), value: supplierLedger.pendingObligations, color: 'amber', icon: 'fa-hourglass-half', hint: language === 'ar' ? '(قيمة البنود التي لم يتم تسليمها بعد)' : '(Value of items not yet delivered)' },
                      {
                        label: t('finance.supplier.overallBalance'),
                        value: (supplierLedger.totalCommitted || 0) - (supplierLedger.totalPaid || 0),
                        color: ((supplierLedger.totalCommitted || 0) - (supplierLedger.totalPaid || 0)) < 0 ? 'red' : 'slate',
                        icon: 'fa-sigma',
                        hint: language === 'ar' ? '(موجب: مستحق | سالب: مدفوع بالزيادة)' : '(Positive: Owed | Negative: Overpaid)'
                      },
                    ].map((card, i) => (
                      <div key={i} className={`rounded-2xl border p-5 bg-${card.color}-50 border-${card.color}-100 flex flex-col justify-between`}>
                        <div>
                          <div className={`text-[10px] font-black uppercase tracking-widest text-${card.color}-400 mb-2 flex items-center gap-2`}>
                            <i className={`fa-solid ${card.icon}`}></i> {card.label}
                          </div>
                          <div className={`text-xl font-black text-${card.color}-700 tracking-tight`}>
                            {(card.value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                          </div>
                        </div>
                        {card.hint && (
                          <div className={`text-[8px] font-bold text-${card.color}-400 mt-2 italic lowercase`}>
                            {card.hint}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* Payment History */}
                  {supplierLedger.payments && supplierLedger.payments.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-sm font-black text-slate-700 uppercase tracking-tight flex items-center gap-2">
                        <i className="fa-solid fa-clock-rotate-left text-violet-500"></i> {t("finance.supplier.paymentHistory")}
                      </h3>
                      <div className="border border-slate-200 rounded-2xl overflow-x-auto">
                        <table className="w-full text-start">
                          <thead className="bg-slate-50 text-[12px] font-semibold text-slate-500 border-b border-slate-100">
                            <tr>
                              <SortTh sorter={fs} table="supPayHist" col="date" className="px-6 py-4">{t("common.date") || "Date"}</SortTh>
                              <SortTh sorter={fs} table="supPayHist" col="amount" className="px-6 py-4">{t("common.amount") || "Amount"}</SortTh>
                              <SortTh sorter={fs} table="supPayHist" col="memo" className="px-6 py-4">{t("common.memo") || "Memo"}</SortTh>
                              <SortTh sorter={fs} table="supPayHist" col="user" className="px-6 py-4">{t("common.recordedBy") || "Recorded By"}</SortTh>
                              <th className="px-6 py-4 w-10"></th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 italic">
                            {fs.sort('supPayHist', supplierLedger.payments, {
                              date: (p: any) => asDate(p.date), amount: (p: any) => p.amount || 0, memo: (p: any) => p.memo, user: (p: any) => p.user,
                            }).map((p: any) => (
                              <React.Fragment key={p.id}>
                                <tr className="hover:bg-slate-50/50 transition-colors cursor-pointer" onClick={() => setExpandedPaymentId(expandedPaymentId === p.id ? null : p.id)}>
                                  <td className="px-6 py-4 text-xs font-bold text-slate-600">{new Date(p.date).toLocaleDateString()}</td>
                                  <td className="px-6 py-4 text-sm font-black text-slate-800">{numOf(p.amount).toLocaleString()} {language === 'ar' ? 'ج.م' : 'L.E.'}</td>
                                  <td className="px-6 py-4 text-xs font-medium text-slate-500 truncate max-w-xs">{p.memo || '-'}</td>
                                  <td className="px-6 py-4 text-xs font-bold text-slate-500 uppercase">{p.user || '-'}</td>
                                  <td className="px-6 py-4 text-end whitespace-nowrap">
                                    {/* R36 batch B2 (GAP E3): correct a supplier payment through a refund linked to it (reason required, at most its unallocated part) */}
                                    {canVoidPayments && !p.isRefund && !p.isOpening && Number(p.unallocatedAdvance) > 0.004 && (
                                      <button data-testid={`sup-correct-${p.id}`} onClick={(ev) => { ev.stopPropagation(); setSupCorr({ pay: p, amount: String(Math.round(Number(p.unallocatedAdvance) * 100) / 100), reason: '', error: null, busy: false }); }}
                                        className="me-2 px-2 py-1 rounded-lg text-[9px] font-black uppercase border bg-rose-50 text-rose-600 border-rose-200 hover:bg-rose-100 not-italic">{language === 'ar' ? 'تصحيح الدفعة' : 'Correct payment'}</button>
                                    )}
                                    <i className={`fa-solid fa-chevron-${expandedPaymentId === p.id ? 'up' : 'down'} text-slate-400 text-[10px]`}></i>
                                  </td>
                                </tr>
                                {expandedPaymentId === p.id && p.allocations && p.allocations.length > 0 && (
                                  <tr>
                                    <td colSpan={5} className="bg-slate-50/50 px-8 py-6">
                                      <div className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-4 flex items-center gap-2">
                                        <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                                        {t("finance.ledger.paymentAllocation")}
                                      </div>
                                      <div className="bg-white border rounded-xl overflow-x-auto shadow-sm">
                                        <table className="w-full text-start">
                                          <thead>
                                            <tr className="bg-slate-50 border-b border-slate-100 text-[9px] font-black uppercase text-slate-400 italic">
                                              <SortTh sorter={fs} table={`supPayAlloc-${p.id}`} col="po" className="px-4 py-3">{t("finance.supplier.poNumber")}</SortTh>
                                              <SortTh sorter={fs} table={`supPayAlloc-${p.id}`} col="description" className="px-4 py-3">{t("finance.billing.description") || "Description"}</SortTh>
                                              <SortTh sorter={fs} table={`supPayAlloc-${p.id}`} col="amount" className="px-4 py-3 text-end">{t("finance.supplier.allocatedAmount") || "Allocated Amt"}</SortTh>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-slate-50">
                                            {fs.sort(`supPayAlloc-${p.id}`, p.allocations, {
                                              po: (a: any) => a.orderNumber, description: (a: any) => a.description, amount: (a: any) => Number(a.amount),
                                            }).map((a: any, ai: number) => (
                                              <tr key={ai} className="hover:bg-slate-50/50 transition-colors text-xs font-bold">
                                                <td className="px-4 py-3 font-mono text-blue-600 uppercase">{a.orderNumber || '-'}</td>
                                                <td className="px-4 py-3 text-slate-600">{plainText(a.description)}</td>
                                                <td className="px-4 py-3 text-end text-slate-800">{numOf(a.amount).toLocaleString()} {language === 'ar' ? 'ج.م' : 'L.E.'}</td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {/* Ledger Components */}
                  {supplierLedger.components && supplierLedger.components.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="text-sm font-black text-slate-700 uppercase tracking-tight flex items-center gap-2">
                        <i className="fa-solid fa-list-check text-emerald-500"></i> {t("finance.ledger.financialLedger")}
                      </h3>
                      <div className="border border-slate-200 rounded-2xl overflow-x-auto bg-white shadow-sm">
                        <table className="w-full text-start text-sm whitespace-nowrap">
                          <thead className="bg-slate-50 text-[12px] font-semibold text-slate-500 border-b border-slate-100">
                            <tr>
                              <SortTh sorter={fs} table="supLedgerComp" col="po" className="px-6 py-4">{t("finance.supplier.poNumber")}</SortTh>
                              <SortTh sorter={fs} table="supLedgerComp" col="description" className="px-6 py-4">{t("finance.billing.description") || "Description"}</SortTh>
                              <SortTh sorter={fs} table="supLedgerComp" col="qty" className="px-6 py-4 text-end">{t("finance.billing.qty") || "Qty"}</SortTh>
                              <SortTh sorter={fs} table="supLedgerComp" col="unitCost" className="px-6 py-4 text-end">{t("finance.supplier.unitCostLabel")}</SortTh>
                              <SortTh sorter={fs} table="supLedgerComp" col="total" className="px-6 py-4 text-end">{t("finance.supplier.totalPO") || "Total (PO)"}</SortTh>
                              <SortTh sorter={fs} table="supLedgerComp" col="delivered" className="px-6 py-4 text-end">{t("finance.supplier.deliveryValue") || "Deliv. Val"}</SortTh>
                              <SortTh sorter={fs} table="supLedgerComp" col="allocated" className="px-6 py-4 text-end">{t("finance.supplier.allocated") || "Allocated"}</SortTh>
                              <SortTh sorter={fs} table="supLedgerComp" col="balance" className="px-6 py-4 text-end">{t("finance.supplier.balance") || "Balance"}</SortTh>
                              <SortTh sorter={fs} table="supLedgerComp" col="status" className="px-6 py-4">{t("common.status") || "Status"}</SortTh>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {fs.sort('supLedgerComp', supplierLedger.components, {
                              po: (c: any) => c.poNumber, description: (c: any) => c.description, qty: (c: any) => numOf(c.quantity),
                              unitCost: (c: any) => numOf(c.unitCost), total: (c: any) => c.totalCost || 0, delivered: (c: any) => c.deliveredValue || 0,
                              allocated: (c: any) => c.allocatedPayments || 0, balance: (c: any) => (c.totalCost || 0) - (c.allocatedPayments || 0), status: (c: any) => compStatusRank(c.status),
                            }).map((c: any, ci: number) => (
                              <tr key={ci} className="hover:bg-slate-50 transition-colors group">
                                <td className="px-6 py-4">
                                  <div className="font-mono font-black text-blue-600 text-xs uppercase">{plainText(c.poNumber) || 'N/A'}</div>
                                  <div className="text-[8px] font-bold text-slate-400 mt-0.5 uppercase tracking-tighter">{plainText(c.orderNumber)}</div>
                                </td>
                                <td className="px-6 py-4">
                                  <div className="font-bold text-slate-800 text-xs truncate max-w-[200px]" title={plainText(c.description)}>{plainText(c.description)}</div>
                                  <div className="text-[8px] font-bold text-slate-400 uppercase italic mt-0.5">{plainText(c.supplierName)}</div>
                                </td>
                                <td className="px-6 py-4 text-end font-bold text-slate-600">{c.quantity === undefined || c.quantity === null || c.quantity === '' ? '' : numOf(c.quantity)}<UnreadableMark value={c.quantity} ar={language === 'ar'} /></td>
                                <td className="px-6 py-4 text-end font-bold text-slate-500 text-xs">{numOf(c.unitCost).toLocaleString()}</td>
                                <td className="px-6 py-4 text-end font-black text-slate-800">{(c.totalCost || 0).toLocaleString()}</td>
                                <td className="px-6 py-4 text-end font-bold text-emerald-600 text-xs">{(c.deliveredValue || 0).toLocaleString()}</td>
                                <td className="px-6 py-4 text-end font-black text-violet-600 text-xs">{(c.allocatedPayments || 0).toLocaleString()}</td>
                                <td className="px-6 py-4 text-end font-black text-rose-600">{((c.totalCost || 0) - (c.allocatedPayments || 0)).toLocaleString()}</td>
                                <td className="px-6 py-4 text-xs font-black uppercase tracking-widest italic text-slate-400">{plainText(c.status)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {selectedSupplierIds.length > 0 && !supplierLedger && !spLoading && (
                <div className="py-16 text-center text-slate-400">
                  <i className="fa-solid fa-box-open text-4xl mb-4"></i>
                  <div className="font-bold text-sm uppercase tracking-widest">{t("finance.supplier.noLedgerData") || (language === 'ar' ? 'لم يتم العثور على بيانات دفتر الأستاذ' : 'No detailed ledger data found')}</div>
                </div>
              )}
            </div>
          )}

          {/* UNALLOCATED SUPPLIER PAYMENTS: finance decides the wallet (PO) of a payment that named none */}
          {(supplierPayments || []).filter(sp => !sp.isRefund && (sp.unallocatedAdvance || 0) > 0.004).length > 0 && (
            <div className="mt-6 p-4 rounded-2xl border border-amber-200 bg-amber-50">
              <div className="text-[11px] font-black uppercase tracking-widest text-amber-700 mb-2">{language === 'ar' ? 'مدفوعات موردين غير مخصصة' : 'Unallocated supplier payments'}</div>
              {(supplierPayments || []).filter(sp => !sp.isRefund && (sp.unallocatedAdvance || 0) > 0.004).map(sp => (
                <div key={sp.id} className="flex flex-wrap items-center gap-2 py-1 text-xs">
                  <span className="font-bold">{sp.supplierName}</span>
                  {sp.isOpening && <span className="px-2 py-0.5 rounded text-[8px] font-black uppercase border bg-blue-50 text-blue-600 border-blue-100">{language === 'ar' ? 'رصيد افتتاحي' : 'Opening'}</span>}
                  <span className="font-mono">{Number(sp.unallocatedAdvance).toLocaleString()}</span>
                  <input id={`alloc-po-${sp.id}`} className="border border-slate-300 rounded px-2 py-1 text-xs" placeholder={language === 'ar' ? 'رقم أمر الشراء' : 'PO number'} />
                  <button className="px-3 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-black uppercase" onClick={async () => {
                    const el = document.getElementById(`alloc-po-${sp.id}`) as HTMLInputElement | null;
                    const po = el?.value?.trim();
                    if (!po) return;
                    try { await dataService.allocateSupplierPayment(sp.id, { poNumber: po }); fetchData(); } catch (e: any) { alert(e.message); }
                  }}>{language === 'ar' ? 'تخصيص' : 'Allocate'}</button>
                  <SupplierPaymentCover payment={sp} onDone={fetchData} />
                </div>
              ))}
            </div>
          )}

          {/* PAYMENT POPUP MODAL (WITH FILE UPLOAD, OVERPAYMENT DETECTION & DOUBLE CONFIRMATION) */}
          {supplierPoPaymentModal && (
            <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
              <div className="bg-white rounded-[2rem] border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden flex flex-col max-h-[92vh]">
                {/* Modal Header */}
                <div className="px-7 py-5 bg-gradient-to-r from-slate-900 to-indigo-950 text-white flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center text-lg">
                      <i className="fa-solid fa-money-bill-transfer"></i>
                    </div>
                    <div>
                      <h3 className="text-base font-black uppercase tracking-tight">{language === 'ar' ? 'تسجيل سداد للمورد' : 'Record Supplier Payment'}</h3>
                      <p className="text-[10px] text-slate-300 font-bold uppercase tracking-wider">
                        {language === 'ar' ? 'صرف وترحيل مباشر لدفتر الأستاذ العام وتسوية حسابات الدائنين' : 'Direct General Ledger Disbursement & AP Settlement'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSupplierPoPaymentModal(null)}
                    className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center text-xs transition-colors cursor-pointer"
                  >
                    <i className="fa-solid fa-xmark"></i>
                  </button>
                </div>

                {/* Modal Body */}
                <div className="p-7 space-y-5 overflow-y-auto">
                  {/* PO Info Card */}
                  <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                    <div className="flex items-center justify-between text-xs">
                      <div>
                        <span className="text-[9px] font-black uppercase text-slate-400 block tracking-wider">{language === 'ar' ? 'المورد' : 'Supplier'}</span>
                        <span className="font-black text-slate-800 text-sm">{supplierPoPaymentModal.po.supplierName}</span>
                      </div>
                      <div className="text-end">
                        <span className="text-[9px] font-black uppercase text-slate-400 block tracking-wider">{language === 'ar' ? 'أمر شراء المورد' : 'Supplier PO #'}</span>
                        <span className="font-mono font-black text-blue-700 bg-blue-50 px-2 py-0.5 rounded border border-blue-200 inline-block text-xs">
                          {supplierPoPaymentModal.po.poNumber}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs pt-2 border-t border-slate-200/60">
                      <div>
                        <span className="text-[9px] font-black uppercase text-slate-400 block tracking-wider">{language === 'ar' ? 'أمر شراء العميل' : 'Customer PO #'}</span>
                        <span className="font-mono font-bold text-slate-700">{supplierPoPaymentModal.po.customerReferenceNumber}</span>
                      </div>
                      <div className="text-end">
                        <span className="text-[9px] font-black uppercase text-slate-400 block tracking-wider">{language === 'ar' ? 'الطلب الداخلي' : 'Internal Order'}</span>
                        <span className="font-mono font-bold text-slate-600">{supplierPoPaymentModal.po.orderNumber}</span>
                      </div>
                    </div>

                    {/* Financial Summary Badges */}
                    <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-200/60 text-center">
                      <div className="bg-white p-2 rounded-xl border border-slate-200">
                        <div className="text-[8px] font-black uppercase text-slate-400">{language === 'ar' ? 'إجمالي الأمر' : 'Total PO'}</div>
                        <div className="font-mono font-black text-slate-800 text-xs mt-0.5">
                          {supplierPoPaymentModal.po.grossTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                        </div>
                      </div>
                      <div className="bg-white p-2 rounded-xl border border-slate-200">
                        <div className="text-[8px] font-black uppercase text-emerald-600">{language === 'ar' ? 'المدفوع حتى تاريخه' : 'Paid to Date'}</div>
                        <div className="font-mono font-black text-emerald-700 text-xs mt-0.5">
                          {supplierPoPaymentModal.po.paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                        </div>
                      </div>
                      <div className="bg-white p-2 rounded-xl border border-slate-200">
                        <div className="text-[8px] font-black uppercase text-rose-600">{language === 'ar' ? 'الرصيد المتبقي' : 'Open Balance'}</div>
                        <div className="font-mono font-black text-rose-700 text-xs mt-0.5">
                          {supplierPoPaymentModal.po.balanceDue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'ج.م' : 'L.E.'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {supplierPoPaymentModal.po.isExtension && (
                    <div className="p-3 bg-purple-50 border border-purple-200 rounded-xl flex items-center gap-2 text-purple-900 text-xs">
                      <i className="fa-solid fa-code-branch text-purple-600"></i>
                      <span className="font-bold">
                        {language === 'ar' ? 'أمر الشراء هذا ملحق/معدل لتسوية الكميات المستلمة أو المسددة.' : 'This PO was amended / extended to reconcile received or paid quantities.'}
                      </span>
                    </div>
                  )}

                  {supplierPoPaymentModal.po.paidUnreceivedQty > 0 && (
                    <div className="p-3 bg-indigo-50 border border-indigo-200 rounded-xl flex items-center justify-between text-indigo-900 text-xs">
                      <div className="flex items-center gap-2">
                        <i className="fa-solid fa-boxes-packing text-indigo-600"></i>
                        <span className="font-bold">
                          {language === 'ar' ? `يوجد ${supplierPoPaymentModal.po.paidUnreceivedQty} وحدة مدفوعة في انتظار استلامها بالمخزن.` : `${supplierPoPaymentModal.po.paidUnreceivedQty} units of this PO were paid for and are awaiting receipt into stock.`}
                        </span>
                      </div>
                      <span className="font-mono font-black text-indigo-700">
                        {supplierPoPaymentModal.po.paidUnreceivedValue.toLocaleString()} {language === 'ar' ? 'ج.م' : 'L.E.'}
                      </span>
                    </div>
                  )}

                  {/* Payment Amount Input */}
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-700">
                        {language === 'ar' ? 'مبلغ السداد (ج.م)' : 'Payment Amount (L.E.)'} <span className="text-rose-500">*</span>
                      </label>
                      {supplierPoPaymentModal.po.balanceDue > 0 && (
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSupplierPoPaymentModal(prev => prev ? {
                              ...prev,
                              amount: prev.po.balanceDue.toString()
                            } : null)}
                            className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer"
                          >
                            {language === 'ar' ? 'كامل الرصيد' : 'Full Balance'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSupplierPoPaymentModal(prev => prev ? {
                              ...prev,
                              amount: (Math.round((prev.po.balanceDue / 2) * 100) / 100).toString()
                            } : null)}
                            className="px-2 py-0.5 rounded text-[9px] font-black uppercase bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
                          >
                            50%
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        step="0.01"
                        placeholder="0.00"
                        value={supplierPoPaymentModal.amount}
                        onChange={e => {
                          const val = e.target.value;
                          setSupplierPoPaymentModal(prev => prev ? {
                            ...prev,
                            amount: val,
                            error: null,
                            doubleConfirmed: false
                          } : null);
                        }}
                        className="w-full px-4 py-3 bg-slate-50 border-2 border-slate-200 rounded-xl font-mono font-black text-base text-slate-900 outline-none focus:border-blue-500 focus:bg-white transition-all shadow-inner"
                      />
                      <span className="absolute right-4 top-1/2 -translate-y-1/2 font-black text-xs text-slate-400">
                        {language === 'ar' ? 'ج.م' : 'L.E.'}
                      </span>
                    </div>
                  </div>

                  {supplierPoPaymentModal.po.poNumber !== 'N/A' && supplierPoPaymentModal.po.supplierId !== 'unknown' && (
                    <SupplierPaymentInvoices key={supplierPoPaymentModal.po.id} supplierId={supplierPoPaymentModal.po.supplierId} poNumber={supplierPoPaymentModal.po.poNumber}
                      amount={parseFloat(supplierPoPaymentModal.amount) || 0} disabled={supplierPoPaymentModal.loading} onLines={setSpPoInvoices} />
                  )}

                  {/* OVERPAYMENT WARNING & MANDATORY DOUBLE CONFIRMATION */}
                  {(() => {
                    const numAmt = parseFloat(supplierPoPaymentModal.amount);
                    const bal = supplierPoPaymentModal.po.balanceDue;
                    const isOverpaying = !isNaN(numAmt) && bal > 0 && numAmt > bal + 0.01;
                    const diff = isOverpaying ? (numAmt - bal).toFixed(2) : '0.00';

                    if (!isOverpaying) return null;

                    return (
                      <div className="p-4 bg-amber-50 border-2 border-amber-300 rounded-2xl space-y-3 animate-in fade-in duration-200 text-amber-950">
                        <div className="flex items-center gap-2">
                          <i className="fa-solid fa-triangle-exclamation text-amber-600 text-base"></i>
                          <span className="font-black text-xs uppercase tracking-tight">
                            {language === 'ar' ? 'إشعار تحذيري بزيادة السداد عن القيمة المستحقة' : 'Overpayment Warning Notice'}
                          </span>
                        </div>
                        <p className="text-xs font-bold leading-relaxed text-amber-900">
                          {language === 'ar' ? (
                            <>
                              لقد قمت بإدخال مبلغ <span className="font-mono font-black">{numAmt.toLocaleString()} ج.م</span>، وهو أعلى بمقدار <span className="font-mono font-black text-rose-700">{diff} ج.م</span> من رصيد أمر الشراء المتبقي البالغ <span className="font-mono font-black">{bal.toLocaleString()} ج.م</span>.
                              سيتم تسجيل المبلغ الزائد كدفعة مقدمة غير مخصصة في الحساب الدائن للمورد <span className="font-black">{supplierPoPaymentModal.po.supplierName}</span> بدفتر الأستاذ العام.
                            </>
                          ) : (
                            <>
                              You entered <span className="font-mono font-black">{numAmt.toLocaleString()} L.E.</span>, which is <span className="font-mono font-black text-rose-700">{diff} L.E.</span> higher than the remaining PO balance of <span className="font-mono font-black">{bal.toLocaleString()} L.E.</span>
                              The excess amount will be registered as an unallocated advance credit with <span className="font-black">{supplierPoPaymentModal.po.supplierName}</span> on their General Ledger.
                            </>
                          )}
                        </p>
                        <label className="flex items-start gap-3 p-2 bg-amber-100/60 rounded-xl cursor-pointer select-none border border-amber-200">
                          <input
                            type="checkbox"
                            checked={supplierPoPaymentModal.doubleConfirmed}
                            onChange={e => setSupplierPoPaymentModal(prev => prev ? {
                              ...prev,
                              doubleConfirmed: e.target.checked,
                              error: null
                            } : null)}
                            className="w-4 h-4 mt-0.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500 cursor-pointer"
                          />
                          <span className="text-[11px] font-black uppercase text-amber-950">
                            {language === 'ar'
                              ? `أؤكد صراحةً سداد هذه الزيادة البالغة ${diff} ج.م ليتم إيداعها كرصيد دفعات مقدمة / دائن للمورد.`
                              : `I explicitly double-confirm this overpayment of ${diff} L.E. to be held as advance balance / supplier credit.`}
                          </span>
                        </label>
                      </div>
                    );
                  })()}

                  {/* Payment Date & Memo Grid */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 block">
                        {language === 'ar' ? 'تاريخ السداد' : 'Payment Date'}
                      </label>
                      <input
                        type="date"
                        value={supplierPoPaymentModal.date}
                        onChange={e => setSupplierPoPaymentModal(prev => prev ? {
                          ...prev,
                          date: e.target.value
                        } : null)}
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-xs outline-none focus:border-blue-500"
                      />
                    </div>
                    <div>
                      <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 block">
                        {language === 'ar' ? 'مرجع السداد / البيان' : 'Payment Reference / Memo'}
                      </label>
                      <input
                        type="text"
                        value={supplierPoPaymentModal.memo}
                        onChange={e => setSupplierPoPaymentModal(prev => prev ? {
                          ...prev,
                          memo: e.target.value
                        } : null)}
                        placeholder={language === 'ar' ? 'رقم الإيصال أو الوصف...' : 'Ref # or description...'}
                        className="w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-xs outline-none focus:border-blue-500"
                      />
                    </div>
                    <MoneyAccountSelect value={spPoMoneyAccount} onChange={setSpPoMoneyAccount} direction="out" testId="sp-po-money-account" />
                  </div>

                  {/* Upload Receipt / Invoice */}
                  <div>
                    <label className="text-[10px] font-black uppercase tracking-widest text-slate-700 mb-1.5 block flex items-center justify-between">
                      <span>{language === 'ar' ? 'رفع إيصال / فاتورة المورد (اختياري)' : 'Upload Receipt / Invoice (Optional)'}</span>
                      <span className="text-slate-400 font-normal text-[9px]">PDF, PNG, JPG (Max 10MB)</span>
                    </label>

                    {supplierPoPaymentModal.receiptFile ? (
                      <div className="flex items-center justify-between p-3 bg-emerald-50 border border-emerald-200 rounded-xl">
                        <div className="flex items-center gap-2.5">
                          <i className="fa-solid fa-file-invoice text-emerald-600 text-lg"></i>
                          <div>
                            <div className="text-xs font-black text-emerald-900 truncate max-w-xs">
                              {supplierPoPaymentModal.receiptFileName || (language === 'ar' ? 'تم إرفاق ملف الإيصال' : 'Receipt File Attached')}
                            </div>
                            <div className="text-[9px] text-emerald-600 font-bold uppercase">
                              {language === 'ar' ? 'تم الإرفاق وجاهز للترحيل' : 'Attached & Ready to Post'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSupplierPoPaymentModal(prev => prev ? {
                            ...prev,
                            receiptFile: null,
                            receiptFileName: null
                          } : null)}
                          className="px-2 py-1 rounded text-[10px] font-black uppercase bg-white border border-rose-200 text-rose-600 hover:bg-rose-50 transition-colors"
                        >
                          {language === 'ar' ? 'إزالة' : 'Remove'}
                        </button>
                      </div>
                    ) : (
                      <label className="flex flex-col items-center justify-center p-4 border-2 border-dashed border-slate-200 hover:border-blue-400 bg-slate-50/60 hover:bg-blue-50/30 rounded-2xl cursor-pointer transition-all group">
                        <i className="fa-solid fa-cloud-arrow-up text-xl text-slate-400 group-hover:text-blue-500 transition-colors mb-1"></i>
                        <span className="text-xs font-black text-slate-600 group-hover:text-blue-700">
                          {language === 'ar' ? 'انقر لاختيار ملف الإيصال أو الفاتورة' : 'Click to select receipt or invoice file'}
                        </span>
                        <span className="text-[9px] text-slate-400 mt-0.5">
                          {language === 'ar' ? 'سيتم تشفير المستند وربطه بقيد دفتر الأستاذ العام' : 'Document will be encrypted & linked to general ledger entry'}
                        </span>
                        <input
                          type="file"
                          accept="image/*,application/pdf"
                          onChange={handleSupplierPoReceiptUpload}
                          className="hidden"
                        />
                      </label>
                    )}
                  </div>
                </div>

                {/* Modal Footer: a refusal stands here, above the buttons, where it is always seen (t260) */}
                {supplierPoPaymentModal.error && <div className="px-7 py-3 bg-slate-50 border-t border-slate-200 max-h-36 shrink-0 overflow-y-auto"><PaymentRefusal text={supplierPoPaymentModal.error} /></div>}
                <div className="px-7 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setSupplierPoPaymentModal(null)}
                    disabled={supplierPoPaymentModal.loading}
                    className="px-5 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-200 transition-colors cursor-pointer"
                  >
                    {language === 'ar' ? 'إلغاء' : 'Cancel'}
                  </button>

                  <button
                    type="button"
                    onClick={handleSupplierPoPaymentSubmit}
                    disabled={
                      supplierPoPaymentModal.loading ||
                      !supplierPoPaymentModal.amount ||
                      (parseFloat(supplierPoPaymentModal.amount) > supplierPoPaymentModal.po.balanceDue &&
                       supplierPoPaymentModal.po.balanceDue > 0 &&
                       !supplierPoPaymentModal.doubleConfirmed)
                    }
                    className={`px-7 py-3 rounded-xl text-xs font-black uppercase tracking-wider transition-all shadow-lg flex items-center gap-2 ${
                      supplierPoPaymentModal.loading ||
                      !supplierPoPaymentModal.amount ||
                      (parseFloat(supplierPoPaymentModal.amount) > supplierPoPaymentModal.po.balanceDue &&
                       supplierPoPaymentModal.po.balanceDue > 0 &&
                       !supplierPoPaymentModal.doubleConfirmed)
                        ? 'bg-slate-200 text-slate-400 cursor-not-allowed shadow-none'
                        : 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-emerald-200 cursor-pointer'
                    }`}
                  >
                    {supplierPoPaymentModal.loading ? (
                      <>
                        <i className="fa-solid fa-spinner fa-spin"></i>
                        <span>{language === 'ar' ? 'جاري ترحيل السداد...' : 'Posting Payment...'}</span>
                      </>
                    ) : (
                      <>
                        <i className="fa-solid fa-paper-plane"></i>
                        <span>{language === 'ar' ? 'تأكيد وترحيل لدفتر الأستاذ' : 'Confirm & Post to Ledger'}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : activeTab === 'tax_clearances' ? (
        <TaxClearancesView
          orders={orders}
          customers={customers}
          suppliers={suppliers}
          ledgerEntries={ledgerEntries}
          supplierPayments={supplierPayments}
          currentUser={currentUser}
          language={language}
          t={t}
          onRefresh={fetchData}
          getOrderProjectName={getOrderProjectName}
          getOrderCurrency={getOrderCurrency}
          getItemEffectiveQty={getItemEffectiveQty}
          getItemEffectiveStatus={getItemEffectiveStatus}
          getCustomerWalletBalance={getCustomerWalletBalance}
        />
      ) : activeTab === 'initial_balances' && (config.settings as any)?.showFinanceOpeningTab !== false ? (
        <InitialBalancesView refreshKey={refreshKey} onChanged={fetchData} />
      ) : activeTab === 'financial_position' ? (
        <FinancialPositionView refreshKey={refreshKey} />
      ) : activeTab === 'account_status' ? (
        <AccountStatusView refreshKey={refreshKey} companyName={config.settings.companyName} printedBy={currentUser?.username} />
      ) : activeTab === 'cnp' ? (
        canSeeCnpR47 ? <><CnpPositionsView lastMoveById={cnpLastMoveUi1331} refreshKey={refreshKey} companyName={config.settings.companyName} printedBy={currentUser?.username}
          onOpenLedger={(ledgerId) => { setActiveTab('ledger'); setSearch(ledgerId.startsWith('sp_ledg_') ? `supp_${ledgerId.slice(8)}` : ledgerId); }} />
          <CnpEditorReachNC roles={(((currentUser as any)?.roles || []) as string[])} isAr={language === 'ar'} /></> : null
      ) : activeTab === 'treasury_bank' ? (
        <TreasuryBankView onOtherMove={() => setMoveModal({ mode: 'transfer' })} refreshKey={refreshKey} companyName={config.settings.companyName} printedBy={currentUser?.username} roles={(currentUser?.roles || []) as string[]} />
      ) : activeTab !== 'ledger' && activeTab !== 'history' && activeTab !== 'contracts' && activeTab !== 'customer_wallets' && activeTab !== 'blanket_history' && activeTab !== 'stock_orders' ? (
      <div className="space-y-4">
        {activeTab === 'orders' && (
          <div className="space-y-3">
            {dashboardFilter && !dashboardFilter.poKeys && (
              <div className="flex items-center justify-between gap-3 px-4 py-2 rounded-xl bg-blue-50 border border-blue-200" data-testid="finance-dashboard-filter">
                <span className="text-xs font-bold text-blue-800"><i className="fa-solid fa-chart-pie me-2"></i>{sliceBanner(t, dashboardFilter)}</span>
                {dashboardFilter.line && onBackToPlan && <button type="button" onClick={onBackToPlan} className="ms-auto text-[12px] font-bold text-blue-700 hover:text-blue-900" data-testid="finance-back-to-plan">{t('financeDashboard.plan.backToPlan')}</button>}
                <button type="button" onClick={() => onClearDashboardFilter && onClearDashboardFilter()} className="text-[12px] font-bold text-blue-700 hover:text-blue-900" data-testid="finance-dashboard-filter-clear">{t('financeDashboard.clearFilter')}</button>
              </div>
            )}
            {dashboardFilter && !dashboardFilter.poKeys && <OpeningRows filter={dashboardFilter} />}
            {/* Header bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-bold text-slate-700">
                  {orderListScope === 'fulfilled'
                    ? (language === 'ar' ? 'ملخص المركز المالي للطلبات المكتملة' : 'Fulfilled Orders Financial Summary')
                    : (language === 'ar' ? 'ملخص المركز المالي للطلبات النشطة' : 'Active Orders Financial Summary')}
                </span>
                {/* R38 B11 (row 43): Active / Fulfilled filter; a FULFILLED order has a Finance card again (the list always dropped them) */}
                <div className="inline-flex bg-slate-100 rounded-full p-0.5" role="group">
                  {(['active', 'fulfilled'] as const).map(sc => (
                    <button
                      key={sc}
                      data-testid={`finance-scope-${sc}`}
                      onClick={() => setOrderListScope(sc)}
                      className={`px-3 py-0.5 rounded-full text-[11px] font-semibold transition-colors ${orderListScope === sc ? 'bg-white text-blue-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                    >
                      {sc === 'active' ? (language === 'ar' ? 'النشطة' : 'Active') : (language === 'ar' ? 'المكتملة' : 'Fulfilled')}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] font-semibold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
                  {ordersSummaryMetrics.totalOrdersCount} {ordersSummaryMetrics.totalOrdersCount === 1 ? (language === 'ar' ? 'طلب' : 'Order') : (language === 'ar' ? 'طلبات' : 'Orders')}
                </span>
                {orderMetricFilter !== 'gross_revenue' && (
                  <button
                    onClick={() => setOrderMetricFilter('gross_revenue')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-700 hover:bg-blue-200 transition-colors cursor-pointer"
                    title={language === 'ar' ? 'إعادة ضبط الفلتر لعرض جميع الطلبات' : 'Reset filter to show all orders'}
                  >
                    <span>
                      {language === 'ar' 
                        ? `مفلتر: ${metricFilteredOrders.length} طلب (إلغاء الفلتر)`
                        : `Filtered: ${metricFilteredOrders.length} POs (Reset)`}
                    </span>
                    <i className="fa-solid fa-xmark text-[8px]"></i>
                  </button>
                )}
              </div>
              <div className="text-[11px] font-medium text-slate-400 hidden sm:block">
                {language === 'ar' ? 'معادلة التوازن: الأصول = الخصوم + الأرباح المحققة' : 'Equation: Assets = Liabilities + Realized Equity'}
              </div>
            </div>

            {/* 8 KPI Summary Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-8 gap-2.5 sm:gap-3">
              {/* 1. Committed Gross Revenue */}
              <OrdersKPICard
                title={language === 'ar' ? 'قيمة الطلبات الإجمالية' : 'Committed Gross PO'}
                balloonTitle={language === 'ar' ? 'إجمالي قيمة الطلبات (شامل الضريبة)' : 'Total Committed PO Value (Gross / Inc. Tax)'}
                icon="fa-solid fa-file-invoice-dollar"
                iconColor="text-blue-600"
                bgBorderColor="bg-blue-50/70 border-blue-200"
                activeBorderColor="border-blue-600"
                activeRingColor="ring-blue-500/25"
                textColor="text-blue-950"
                value={`${ordersSummaryMetrics.totalGrossRevenue.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
                subtext={language === 'ar' ? `صافي: ${ordersSummaryMetrics.totalNetRevenue.toLocaleString(undefined, { maximumFractionDigits: 0 })} ج.م` : `Net: ${ordersSummaryMetrics.totalNetRevenue.toLocaleString(undefined, { maximumFractionDigits: 0 })} L.E.`}
                badge={language === 'ar' ? `${ordersSummaryMetrics.totalOrdersCount} أوامر شراء` : `${ordersSummaryMetrics.totalOrdersCount} POs`}
                badgeClass="bg-blue-100 text-blue-700"
                description={language === 'ar' ? 'إجمالي القيمة المالية لجميع أوامر شراء العملاء النشطة في خط الأنابيب، شاملاً ضريبة المبيعات 14% (ضريبة المخرجات).' : 'Total gross monetary value of all active customer Purchase Orders in the pipeline, inclusive of 14% sales tax (Output VAT).'}
                formula={language === 'ar' ? 'المعادلة: Σ (كمية البند × سعر الوحدة × 1.14)' : 'Formula: Σ (Item Qty × Unit Price × 1.14)'}
                alignBalloon="left"
                isSelected={orderMetricFilter === 'gross_revenue'}
                onClick={() => setOrderMetricFilter('gross_revenue')}
              />

              {/* 2. Collections (PAID) */}
              <OrdersKPICard
                title={language === 'ar' ? 'التحصيلات النقدية' : 'Collections (Paid)'}
                balloonTitle={language === 'ar' ? 'التحصيلات النقدية المستلمة' : 'Customer Collections Received (Paid)'}
                icon="fa-solid fa-money-bill-transfer"
                iconColor="text-emerald-600"
                bgBorderColor="bg-emerald-50/70 border-emerald-200"
                activeBorderColor="border-emerald-600"
                activeRingColor="ring-emerald-500/25"
                textColor="text-emerald-950"
                value={`${ordersSummaryMetrics.totalPaid.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
                subtext={language === 'ar' ? `محصل: ${((ordersSummaryMetrics.totalPaid / Math.max(1, ordersSummaryMetrics.totalGrossRevenue)) * 100).toFixed(1)}%` : `${((ordersSummaryMetrics.totalPaid / Math.max(1, ordersSummaryMetrics.totalGrossRevenue)) * 100).toFixed(1)}% Collected`}
                badge={language === 'ar' ? 'نقد وبنك' : 'Cash In'}
                badgeClass="bg-emerald-100 text-emerald-700"
                description={language === 'ar' ? 'إجمالي المدفوعات والتحصيلات النقدية والبنكية المستلمة فعلياً من العملاء مقابل هذه الأوامر النشطة حتى تاريخه.' : 'Actual cash and bank payments received from customers against these active purchase orders to date.'}
                formula={language === 'ar' ? 'المعادلة: Σ (مقبوضات العملاء المسجلة)' : 'Formula: Σ (Recorded Customer Receipts)'}
                alignBalloon="left"
                isSelected={orderMetricFilter === 'paid'}
                onClick={() => setOrderMetricFilter(orderMetricFilter === 'paid' ? 'gross_revenue' : 'paid')}
              />

              {/* 3. Customer AR Due */}
              <OrdersKPICard
                title={language === 'ar' ? 'مستحقات العملاء (AR)' : 'Customer AR Due'}
                balloonTitle={language === 'ar' ? 'الذمم المدينة المستحقة على العملاء' : 'Outstanding Customer Receivables (AR)'}
                icon="fa-solid fa-clock-rotate-left"
                iconColor="text-amber-600"
                bgBorderColor="bg-amber-50/70 border-amber-200"
                activeBorderColor="border-amber-600"
                activeRingColor="ring-amber-500/25"
                textColor="text-amber-950"
                value={`${ordersSummaryMetrics.totalCustomerAR.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
                subtext={language === 'ar' ? 'فواتير قيد السداد' : 'Due on Invoices'}
                badge={language === 'ar' ? 'مدينون' : 'Receivable'}
                badgeClass="bg-amber-100 text-amber-700"
                description={language === 'ar' ? 'الذمم المدينة المستحقة نظاماً على العملاء بموجب فواتير ضريبية صادرة قيد الانتظار للتحصيل النقدي.' : 'Legally due receivables owed by customers for officially issued tax invoices awaiting cash collection.'}
                formula={language === 'ar' ? 'المعادلة: Σ (الفواتير الصادرة - المقبوضات)' : 'Formula: Σ (Invoiced Gross - Collected Cash)'}
                alignBalloon="left"
                isSelected={orderMetricFilter === 'customer_ar'}
                onClick={() => setOrderMetricFilter(orderMetricFilter === 'customer_ar' ? 'gross_revenue' : 'customer_ar')}
              />

              {/* 4. WIP Inventory Asset */}
              <OrdersKPICard
                title={language === 'ar' ? 'مخزون قيد التشغيل (WIP)' : 'WIP Inventory Asset'}
                balloonTitle={language === 'ar' ? 'أصل المخزون قيد التشغيل (WIP)' : 'Work-In-Progress Inventory Asset'}
                icon="fa-solid fa-boxes-stacked"
                iconColor="text-sky-600"
                bgBorderColor="bg-sky-50/70 border-sky-200"
                activeBorderColor="border-sky-600"
                activeRingColor="ring-sky-500/25"
                textColor="text-sky-950"
                value={`${ordersSummaryMetrics.totalWIP.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
                subtext={language === 'ar' ? 'تكاليف ما قبل الفوترة' : 'Pre-Invoice Sourced'}
                badge={language === 'ar' ? 'أصل' : 'Asset'}
                badgeClass="bg-sky-100 text-sky-700"
                description={language === 'ar' ? 'أصل المخزون قيد التشغيل: تكاليف الشراء والتصنيع المحملة على أوامر جارية قبل إصدار الفاتورة الضريبية للعميل. تتحول إلى تكلفة بضاعة مباعة (COGS) فور الفوترة.' : 'Work-In-Progress Asset: Sourced procurement and manufacturing costs incurred for orders currently in progress before issuing customer invoices. Transforms into COGS upon invoicing.'}
                formula={language === 'ar' ? 'المعادلة: Σ (تكاليف الشراء للأوامر غير المفوترة)' : 'Formula: Σ (Sourced Costs on Uninvoiced Orders)'}
                alignBalloon="center"
                isSelected={orderMetricFilter === 'wip'}
                onClick={() => setOrderMetricFilter(orderMetricFilter === 'wip' ? 'gross_revenue' : 'wip')}
              />

              {/* 5. Committed Supplier AP (ERP-CARD-KPI-STOCKORDERS: the description says where stock-order AP is shown) */}
              <OrdersKPICard
                title={language === 'ar' ? 'مستحقات الموردين (AP)' : 'Committed Supplier AP'}
                balloonTitle={language === 'ar' ? 'حسابات الموردين الدائنة الملتزم بها' : 'Committed Supplier Accounts Payable'}
                icon="fa-solid fa-truck-ramp-box"
                iconColor="text-purple-600"
                bgBorderColor="bg-purple-50/70 border-purple-200"
                activeBorderColor="border-purple-600"
                activeRingColor="ring-purple-500/25"
                textColor="text-purple-950"
                value={`${ordersSummaryMetrics.totalSupplierAP.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
                subtext={language === 'ar' ? 'التزامات للموردين' : 'Owed for Sourced Parts'}
                badge={language === 'ar' ? 'دائنون' : 'Payable'}
                badgeClass="bg-purple-100 text-purple-700"
                description={language === 'ar' ? 'حسابات الموردين الدائنة: إجمالي الالتزامات المستحقة أو الملتزم بها للموردين عن المواد والمكونات المشتراة لهذه الأوامر. أجزاء مخزون الشركة وأجزاء التعهيد بلا مورد تكلفة وليست دائنًا للموردين. مستحقات الموردين عن أوامر المخزون الداخلية ليست في هذه البطاقة: تظهر في تبويب أوامر المخزون وفي حسابات الموردين (AP) وفي سطر الدائنين في دفتر الأستاذ.' : 'Accounts Payable: Total obligations committed or owed to suppliers for materials and components bought for active orders. Parts from own stock and outsourcing parts with no supplier are a cost, not a supplier payable. Supplier AP of internal stock orders is not in this card: it is in the Stock Orders tab, the Suppliers AP tab and the Ledger AP line.'}
                formula={language === 'ar' ? 'المعادلة: Σ (إجمالي تكلفة أجزاء الموردين - سدادات الموردين)' : 'Formula: Σ (Gross Cost of Supplier Parts - Supplier Payments)'}
                alignBalloon="center"
                isSelected={orderMetricFilter === 'supplier_ap'}
                onClick={() => setOrderMetricFilter(orderMetricFilter === 'supplier_ap' ? 'gross_revenue' : 'supplier_ap')}
              />

              {/* 6. Customer Advances (Adv) */}
              <OrdersKPICard
                title={language === 'ar' ? 'دفعات مقدمة (Adv)' : 'Customer Advances (Adv)'}
                balloonTitle={language === 'ar' ? 'الدفعات المقدمة من العملاء' : 'Customer Advance Prepayments Held'}
                icon="fa-solid fa-vault"
                iconColor="text-indigo-600"
                bgBorderColor="bg-indigo-50/70 border-indigo-200"
                activeBorderColor="border-indigo-600"
                activeRingColor="ring-indigo-500/25"
                textColor="text-indigo-950"
                value={`${ordersSummaryMetrics.totalCustomerAdvances.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
                subtext={language === 'ar' ? 'إيراد غير مكتسب' : 'Unearned Revenue Liab'}
                badge={language === 'ar' ? 'التزام' : 'Liability'}
                badgeClass="bg-indigo-100 text-indigo-700"
                description={language === 'ar' ? 'الدفعات المقدمة: مبالغ نقدية محصلة من العملاء قبل إصدار الفواتير الضريبية، وتسجل كالتزام في الميزانية لحين التسليم وإصدار الفاتورة.' : 'Customer Prepayments: Unearned cash collected from customers prior to tax invoice generation, held as a balance sheet liability until delivery and billing.'}
                formula={language === 'ar' ? 'المعادلة: Σ (مقبوضات الأوامر غير المفوترة)' : 'Formula: Σ (Pre-Invoice Cash Collections)'}
                alignBalloon="right"
                isSelected={orderMetricFilter === 'customer_advances'}
                onClick={() => setOrderMetricFilter(orderMetricFilter === 'customer_advances' ? 'gross_revenue' : 'customer_advances')}
              />

              {/* 7. Net VAT Balance */}
              <OrdersKPICard
                title={language === 'ar' ? 'رصيد القيمة المضافة' : 'Net VAT Balance (ETA)'}
                balloonTitle={language === 'ar' ? 'صافي تسوية ضريبة القيمة المضافة' : 'Net VAT Settlement Position'}
                icon="fa-solid fa-landmark"
                iconColor="text-teal-600"
                bgBorderColor="bg-teal-50/70 border-teal-200"
                activeBorderColor="border-teal-600"
                activeRingColor="ring-teal-500/25"
                textColor="text-teal-950"
                value={`${ordersSummaryMetrics.totalNetTaxOwed >= 0 ? '+' : ''}${ordersSummaryMetrics.totalNetTaxOwed.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
                subtext={language === 'ar' ? `مخرجات: ${ordersSummaryMetrics.totalRecognizedOutputTax.toLocaleString(undefined, { maximumFractionDigits: 0 })} | مدخلات: ${ordersSummaryMetrics.totalInputTax.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : `Out: ${ordersSummaryMetrics.totalRecognizedOutputTax.toLocaleString(undefined, { maximumFractionDigits: 0 })} | In: ${ordersSummaryMetrics.totalInputTax.toLocaleString(undefined, { maximumFractionDigits: 0 })}`}
                badge={ordersSummaryMetrics.totalNetTaxOwed >= 0 ? (language === 'ar' ? 'مستحق سداد' : 'Payable') : (language === 'ar' ? 'رصيد دائن' : 'Credit')}
                badgeClass={ordersSummaryMetrics.totalNetTaxOwed >= 0 ? 'bg-amber-100 text-amber-700' : 'bg-teal-100 text-teal-700'}
                description={language === 'ar' ? 'موقف ضريبة القيمة المضافة: ضريبة المخرجات المحققة من فواتير العملاء مخصوماً منها ضريبة المدخلات من فواتير الموردين. القيمة الموجبة تعني ضريبة واجبة السداد لمصلحة الضرائب، والسالبة تعني رصيد دائن مسترد.' : 'Net VAT Position: Recognized Output Tax billed to customers minus deductible Input Tax paid on supplier purchases. Positive indicates tax payable to Egyptian Tax Authority; negative indicates refundable tax credit.'}
                formula={language === 'ar' ? 'المعادلة: ضريبة المخرجات المحققة - ضريبة المدخلات المخصومة' : 'Formula: Recognized Output VAT - Deductible Input VAT'}
                alignBalloon="right"
                isSelected={orderMetricFilter === 'net_vat'}
                onClick={() => setOrderMetricFilter(orderMetricFilter === 'net_vat' ? 'gross_revenue' : 'net_vat')}
              />

              {/* 8. Double-Entry Variance */}
              <OrdersKPICard
                title={language === 'ar' ? 'مطابقة القيد المزدوج' : 'Double-Entry Variance'}
                balloonTitle={language === 'ar' ? 'توازن القيد المزدوج والأرباح المحققة' : 'Double-Entry Equilibrium & Variance'}
                icon="fa-solid fa-scale-balanced"
                iconColor={ordersSummaryMetrics.isOverallBalanced ? 'text-emerald-600' : 'text-rose-600'}
                bgBorderColor={ordersSummaryMetrics.isOverallBalanced ? 'bg-emerald-50/70 border-emerald-300' : 'bg-rose-50/70 border-rose-300'}
                activeBorderColor={ordersSummaryMetrics.isOverallBalanced ? 'border-emerald-600' : 'border-rose-600'}
                activeRingColor={ordersSummaryMetrics.isOverallBalanced ? 'ring-emerald-500/25' : 'ring-rose-500/25'}
                textColor={ordersSummaryMetrics.isOverallBalanced ? 'text-emerald-950' : 'text-rose-950'}
                value={ordersSummaryMetrics.isOverallBalanced ? (language === 'ar' ? 'فارق 0.00 ✓ متطابق' : '0.00 Variance ✓') : (language === 'ar' ? `فارق ${ordersSummaryMetrics.totalVariance.toLocaleString(undefined, { maximumFractionDigits: 0 })}` : `${ordersSummaryMetrics.totalVariance.toLocaleString(undefined, { maximumFractionDigits: 0 })} Variance`)}
                subtext={language === 'ar' ? `أرباح محققة: +${ordersSummaryMetrics.totalRealizedProfit.toLocaleString(undefined, { maximumFractionDigits: 0 })} ج.م` : `Realized Profit: +${ordersSummaryMetrics.totalRealizedProfit.toLocaleString(undefined, { maximumFractionDigits: 0 })} L.E.`}
                badge={language === 'ar' ? `${ordersSummaryMetrics.balancedOrdersCount}/${ordersSummaryMetrics.totalOrdersCount} متطابق` : `${ordersSummaryMetrics.balancedOrdersCount}/${ordersSummaryMetrics.totalOrdersCount} OK`}
                badgeClass={ordersSummaryMetrics.isOverallBalanced ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}
                badgeAlert={!ordersSummaryMetrics.isOverallBalanced}
                description={language === 'ar' ? 'مطابقة القيد المزدوج: التحقق من معادلة التوازن المحاسبي (الأصول = الخصوم + الربح المحقق). التباين 0.00 يؤكد توازن الدفاتر المحاسبية بالكامل.' : 'Double-Entry Verification: Checks that Total Assets (Cash collected - paid to suppliers + AR + WIP) exactly equal Total Liabilities + Realized Equity (AP + Advances + Net VAT + Realized Profit). A variance of 0.00 mathematically proves balanced books.'}
                formula={language === 'ar' ? 'المعادلة: الأصول (نقدية+مدينون+WIP) = الخصوم (دائنون+دفعات+ضريبة) + الربح' : 'Equation: Assets (Cash + AR + WIP) === Liab (AP + Adv + Tax) + Realized Profit'}
                alignBalloon="right"
                isSelected={orderMetricFilter === 'variance'}
                onClick={() => setOrderMetricFilter(orderMetricFilter === 'variance' ? 'gross_revenue' : 'variance')}
              />
            </div>
          </div>
        )}

        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-x-auto min-h-[60vh]">
        <table className="w-full text-start" dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <thead className="bg-slate-900 text-[12px] font-semibold text-slate-400 border-b border-white/5">
            <tr>
              {activeTab === 'blacklist_hold' ? (
                <>
                  <SortTh sorter={fs} table="blacklist" col="name" className="px-4 py-3.5 text-white">{t("finance.orders.operationalContext") || "Operational Context"}</SortTh>
                  <SortTh sorter={fs} table="blacklist" col="entityType" className="px-4 py-3.5 text-white">{t("finance.entities.entityType")}</SortTh>
                  <SortTh sorter={fs} table="blacklist" col="accountStatus" className="px-4 py-3.5 text-white">{t("finance.orders.accountStatus") || "Account Status"}</SortTh>
                  <SortTh sorter={fs} table="blacklist" col="creditAction" className="px-4 py-3.5 text-white text-end">{t("finance.orders.creditAction") || "Credit Action"}</SortTh>
                </>
              ) : (
                <>
                  {columnOrder.map(col => {
                    if (col === 'context') return (
                      <th key={col} draggable onDragStart={e => handleDragStart(e, col)} onDragOver={e => handleDragOver(e, col)} onDrop={e => handleDrop(e, col)} className={`px-4 py-3.5 text-white cursor-pointer select-none transition-all ${dragOverCol === col ? 'bg-white/10' : ''}`} onClick={() => handleSort('internalOrderNumber')}>
                        {t("finance.orders.operationalContext") || 'Operational Context'} {sortConfig.key === 'internalOrderNumber' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '⇅'}
                      </th>
                    );
                    if (col === 'date') return (
                      <th key={col} draggable onDragStart={e => handleDragStart(e, col)} onDragOver={e => handleDragOver(e, col)} onDrop={e => handleDrop(e, col)} className={`px-3 py-3.5 text-white cursor-pointer select-none transition-all ${dragOverCol === col ? 'bg-white/10' : ''}`} onClick={() => handleSort('orderDate')}>
                        {t("finance.orders.orderDate") || 'Order Date'} {sortConfig.key === 'orderDate' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '⇅'}
                      </th>
                    );
                    if (col === 'currency') return (
                      <th key={col} draggable onDragStart={e => handleDragStart(e, col)} onDragOver={e => handleDragOver(e, col)} onDrop={e => handleDrop(e, col)} className={`px-2.5 py-3.5 text-white cursor-pointer select-none transition-all ${dragOverCol === col ? 'bg-white/10' : ''}`} onClick={() => handleSort('currency')}>
                        {language === 'ar' ? 'العملة' : 'Currency'} {sortConfig.key === 'currency' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '⇅'}
                      </th>
                    );
                    if (col === 'revenue') return (
                      <th key={col} draggable onDragStart={e => handleDragStart(e, col)} onDragOver={e => handleDragOver(e, col)} onDrop={e => handleDrop(e, col)} className={`px-3.5 py-3.5 text-white cursor-pointer select-none transition-all ${dragOverCol === col ? 'bg-white/10' : ''}`} onClick={() => handleSort('grossRevenue')}>
                        {t("finance.orders.revenueMetrics") || 'Revenue Metrics'} {sortConfig.key === 'grossRevenue' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '⇅'}
                      </th>
                    );
                    if (col === 'markup') return (
                      <th key={col} draggable onDragStart={e => handleDragStart(e, col)} onDragOver={e => handleDragOver(e, col)} onDrop={e => handleDrop(e, col)} className={`px-3 py-3.5 text-white cursor-pointer select-none transition-all ${dragOverCol === col ? 'bg-white/10' : ''}`} onClick={() => handleSort('markupPct')}>
                        {t("finance.orders.markupAnalysis") || 'Markup Analysis'} {sortConfig.key === 'markupPct' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '⇅'}
                      </th>
                    );
                    if (col === 'status') return (
                      <th key={col} draggable onDragStart={e => handleDragStart(e, col)} onDragOver={e => handleDragOver(e, col)} onDrop={e => handleDrop(e, col)} className={`px-3 py-3.5 text-white cursor-pointer select-none transition-all ${dragOverCol === col ? 'bg-white/10' : ''}`} onClick={() => handleSort('status')}>
                        {t("finance.orders.slaStatus") || 'SLA / Status'} {sortConfig.key === 'status' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '⇅'}
                      </th>
                    );
                    if (col === 'actions') return (
                      <th key={col} draggable onDragStart={e => handleDragStart(e, col)} onDragOver={e => handleDragOver(e, col)} onDrop={e => handleDrop(e, col)} className={`px-4 py-3.5 text-white text-right transition-all ${dragOverCol === col ? 'bg-white/10' : ''}`}>
                        {t("finance.orders.authActions") || 'Auth Actions'}
                      </th>
                    );
                    return null;
                  })}
                </>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {activeTab === 'blacklist_hold' ? (
              <>
                {/* v1.0001244: customers and suppliers are one sortable list (any column); unsorted it keeps customers first, then suppliers.
                    The search box above searches the customer and vendor names here, with its own text: what is typed on Orders does not filter this list. */}
                {(() => {
                  const q = blacklistSearch.trim().toLowerCase();
                  const blacklistRows = [
                    ...customers.filter(c => c.name.trim().toLowerCase() !== 'internal stock').map(c => ({ kind: 'customer' as const, e: c })),
                    ...suppliers.map(sp => ({ kind: 'supplier' as const, e: sp })),
                  ].filter(r => !q || String(r.e.name || '').toLowerCase().includes(q));
                  if (blacklistRows.length === 0) return (
                    <tr>
                      <td colSpan={4} data-testid="blacklist-no-match" className="px-4 py-12 text-center text-[13px] font-semibold text-slate-400">
                        {q
                          ? (language === 'ar' ? 'لا يوجد عميل أو مورد يطابق البحث' : 'No customer or vendor matches the search')
                          : (language === 'ar' ? 'لا يوجد عملاء أو موردون بعد' : 'No customers or vendors yet')}
                      </td>
                    </tr>
                  );
                  return fs.sort('blacklist', blacklistRows, {
                  name: (r: any) => r.e.name, entityType: (r: any) => r.kind, accountStatus: (r: any) => (r.e.isHold ? 1 : 0), creditAction: (r: any) => (r.e.isHold ? 1 : 0),
                }).map(({ kind, e }: any) => kind === 'customer' ? ((c: any) => (
                  <tr key={`cust-${c.id}`} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-4">
                      <div className="font-black text-slate-800">{c.name}</div>
                      <div className="text-[11px] text-slate-400 font-medium mt-1">{t("finance.orders.customerAccount") || "Customer Account"}</div>
                    </td>
                    <td className="px-4 py-4 text-[13px] font-semibold text-slate-500">{t("finance.entities.clientRelations")}</td>
                    <td className="px-4 py-4">
                      <span className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${c.isHold ? 'bg-rose-50 text-rose-600 border-rose-100' : 'bg-emerald-50 text-emerald-600 border-emerald-100'}`}>
                        {c.isHold ? t("finance.entities.creditHold") : t("finance.entities.accountActive")}
                      </span>
                    </td>
                    <td className="px-4 py-4 text-end">
                      <button onClick={() => setDecisionModal({ type: 'customerHold', entityId: c.id, entityName: c.name, currentValue: c.isHold })} className={`px-4 py-2 rounded-lg text-[12px] font-semibold transition-all ${c.isHold ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'bg-rose-600 text-white hover:bg-rose-700'}`}>
                        {c.isHold ? t("finance.entities.releaseHold") : t("finance.entities.engageCreditHold")}
                      </button>
                    </td>
                  </tr>
                ))(e) : ((s: any) => (
                  <tr key={`sup-${s.id}`} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-4">
                      <div className="font-black text-slate-800">{s.name}</div>
                      <div className="text-[11px] text-slate-400 font-medium mt-1">{language === 'ar' ? 'حساب المورد' : 'Vendor Account'}</div>
                    </td>
                    <td className="px-4 py-4 text-[13px] font-semibold text-slate-500">{t("finance.entities.vendorRelations")}</td>
                    <td className="px-4 py-4">
                      <div className="flex flex-col gap-1 items-start">
                        <span data-testid={`sup-blacklist-badge-${s.id}`} title={s.isBlacklisted ? (s.blacklistReason || '') : ''} className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${s.isBlacklisted ? 'bg-rose-50 text-rose-600 border-rose-100' : 'bg-emerald-50 text-emerald-600 border-emerald-100'}`}>
                          {s.isBlacklisted ? t("finance.entities.blacklisted") : t("finance.entities.approvedVendor")}
                        </span>
                        {s.isHold && (
                          <span className="px-2 py-0.5 rounded text-[11px] font-semibold border bg-rose-50 text-rose-600 border-rose-100">{t("finance.entities.creditHold")}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-4 text-end">
                      <button data-testid={`sup-blacklist-btn-${s.id}`} onClick={() => setDecisionModal({ type: 'supplierBlacklist', entityId: s.id, entityName: s.name, currentValue: !!s.isBlacklisted })} className={`px-4 py-2 rounded-lg text-[12px] font-semibold transition-all ${s.isBlacklisted ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'bg-rose-600 text-white hover:bg-rose-700'}`}>
                        {s.isBlacklisted ? t("finance.entities.restoreVendor") : t("finance.entities.blacklistVendor")}
                      </button>
                    </td>
                  </tr>
                ))(e));
                })()}
              </>
            ) : (() => {
              const renderOrderRowContent = (o: CustomerOrder, orderIdx: number) => {
                const pl = (o as any).pl || getPL(o);
                const isBlanketOrder = marginBlanket(o, { contracts, orders }); // t193
                const showBlanketBadge = isBlanketOrder && isOrderNoRfpNeeded(o);
                // R34 round 8 (validator 7, observation): the customer's own minimum margin when set, else the company minimum (the server gate).
                const custMinB = customers.find(c => c.name === o.customerName)?.minimumMarginPct;
                // ERP-FIN-AWARD-AP (v1.0001330): the alert keeps the PLANNED cost of every part (a planning warning, as Profitability), while
                // the card's cost, WIP and markup are on the bought cost (ruling 6).
                const plannedMarkupB = pl.plannedCost > 0 ? ((pl.revenue - pl.plannedCost) / pl.plannedCost) * 100 : pl.markupPct;
                const isBreach = !isBlanketOrder && isMarginBreach(pl.plannedCost, plannedMarkupB, (custMinB !== undefined && custMinB !== null) ? Number(custMinB) : config.settings.minimumMarginPct);
                const showRow = activeTab === 'orders';

                if (!showRow) return null;

                let totalAuthorizedGross = 0;
                let draftSum = 0;
                o.items.forEach(it => {
                  totalAuthorizedGross += (it.approvedForDispatchQty || 0) * (it.pricePerUnit || 0) * (1 + ((it.taxPercent || 0) / 100));
                  const draftQty = parseFloat(dispatchReceiptInputs[it.id]) || 0;
                  draftSum += draftQty * (it.pricePerUnit || 0) * (1 + ((it.taxPercent || 0) / 100));
                });

                const isExpanded = Boolean(expandedOrderIds[o.id]);
                const showFullRow = isExpanded || isFullRow(o.id);
                const isEvenRow = orderIdx % 2 === 1;
                const rowBg = o.status === OrderStatus.NEGATIVE_MARGIN
                  ? 'bg-rose-50/30'
                  : isExpanded
                  ? 'bg-blue-50/30'
                  : isEvenRow
                  ? 'bg-slate-100/60'
                  : 'bg-white';

                // What both the compact and the full row show of an order.
                const forceAuth = (o.status === OrderStatus.NEGATIVE_MARGIN || (Boolean((o as any).marginHoldOpen) && !marginBlanket(o, { contracts, orders }) && !isInternalStockOrder(o as any) && o.status !== OrderStatus.IN_HOLD && o.status !== OrderStatus.REJECTED)) && (
                  <button
                    onClick={() => setDecisionModal({ type: 'marginRelease', entityId: o.id, entityName: o.internalOrderNumber })}
                    className="px-1.5 py-1 min-h-[32px] bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-[8px] font-black uppercase shadow-sm shadow-rose-200 shrink-0 flex flex-col items-center justify-center text-center leading-tight"
                    title="Force Margin Authorization"
                  >
                    <span>{language === 'ar' ? 'اعتماد' : 'Force'}</span>
                    <span>{language === 'ar' ? 'إجباري' : 'Auth'}</span>
                  </button>
                );
                // The mark that the Gov. e-invoice was asked for: in the full row and in the compact row
                const govRequested = o.einvoiceRequested && !o.einvoiceFile && (
                  <span className="w-8 h-8 bg-amber-50 text-amber-600 border border-amber-200 rounded-lg text-[11px] font-bold flex items-center justify-center shrink-0" title="Gov Invoice Requested" role="img" aria-label="Gov Invoice Requested">
                    <i className="fa-solid fa-clock"></i>
                  </span>
                );
                const moreActions = () => {
                  // R46: pay this PO with money already in the customer's wallets (general or any of its project wallets)
                  const custR46 = (customers || []).find(c => String(c.name || '').trim().toLowerCase() === String(o.customerName || '').trim().toLowerCase());
                  const isAr = language === 'ar';
                  const item = actionsMenuItem;
                  return renderActionsMenu(o.id, `finance-more-actions-${o.id}`, (
                        <>
                          {custR46 && (
                            <button
                              type="button"
                              data-testid={`po-wallet-move-${o.id}`}
                              onClick={() => { setActionsMenu(null); setMoveModal({ mode: 'wallet', customerId: custR46.id, orderId: o.id }); }}
                              className={`${item} text-slate-700 hover:bg-blue-50`}
                              title={isAr ? 'سداد أمر الشراء من أموال محفظة العميل' : 'Pay this PO from the customer wallet'}
                            >
                              <i className="fa-solid fa-wallet w-4 text-blue-600"></i>
                              {isAr ? 'السداد من المحفظة' : 'Use wallet'}
                            </button>
                          )}
                          {!o.einvoiceRequested && (
                            <button
                              type="button"
                              onClick={async () => {
                                setActionsMenu(null);
                                if (window.confirm(`Request official Gov. E-Invoice for ${o.internalOrderNumber}?`)) {
                                  await dataService.requestEInvoice(o.id);
                                  fetchData();
                                }
                              }}
                              className={`${item} text-slate-700 hover:bg-amber-50`}
                              title="Request Gov. E-Invoice"
                            >
                              <i className="fa-solid fa-landmark w-4 text-amber-600"></i>
                              {isAr ? 'طلب فاتورة إلكترونية حكومية' : 'Request Gov. e-invoice'}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => { setActionsMenu(null); setDecisionModal({ type: 'orderHold', entityId: o.id, entityName: o.internalOrderNumber, currentValue: o.status === OrderStatus.IN_HOLD }); }}
                            className={`${item} text-slate-700 hover:bg-amber-50`}
                            title="Toggle Hold"
                          >
                            <i className="fa-solid fa-hand w-4 text-amber-500"></i>
                            {o.status === OrderStatus.IN_HOLD ? (isAr ? 'إلغاء التعليق' : 'Release hold') : (isAr ? 'تعليق الطلب' : 'Put on hold')}
                          </button>
                          <div className="my-1 border-t border-slate-100"></div>
                          <button
                            type="button"
                            onClick={() => { setActionsMenu(null); setDecisionModal({ type: 'orderReject', entityId: o.id, entityName: o.internalOrderNumber }); }}
                            className={`${item} text-rose-600 hover:bg-rose-50`}
                            title="Reject Order"
                          >
                            <i className="fa-solid fa-ban w-4"></i>
                            {isAr ? 'رفض الطلب' : 'Reject order'}
                          </button>
                        </>
                  ));
                };
                const hold = getOrderHoldInfo(o);
                // Level 1, the compact row: the key facts, in the same columns; a click shows the full row.
                const statusStyle = getDynamicOrderStatusStyle(o, config);
                const compactRow = (
                  <tr
                    data-testid={`finance-compact-row-${o.id}`}
                    onClick={() => showOrderDetail(o.id)}
                    className={`${rowBg} hover:bg-blue-50/60 transition-colors cursor-pointer select-none border-b border-slate-100`}
                    title={language === 'ar' ? 'انقر لعرض التفاصيل' : 'Click to show details'}
                  >
                    {columnOrder.map(col => {
                      if (col === 'context') return (
                        <td key={col} className="px-4 py-2.5">
                          <div className="font-mono text-[11px] font-bold text-blue-600">{o.internalOrderNumber}</div>
                          <div className="font-semibold text-slate-800 text-[13px] truncate max-w-[420px]">{o.customerName}</div>
                          <div className="flex flex-wrap gap-x-3 text-[11px] font-medium text-slate-500">
                            {o.customerReferenceNumber && <span>{language === 'ar' ? 'أمر شراء:' : 'PO:'} {o.customerReferenceNumber}</span>}
                            {o.invoiceNumber && <span className="text-emerald-700">{language === 'ar' ? 'فاتورة ضريبية:' : 'Tax Invoice:'} {o.invoiceNumber}</span>}
                            {hold.onHold && <span className="text-amber-700">{hold.kind === 'strategic' ? (language === 'ar' ? 'موقوف من المالية' : 'On hold (Finance)') : (language === 'ar' ? 'معلّق عبر الواجهة البرمجية' : 'On hold (API)')}: {hold.reason || (language === 'ar' ? 'لم يُذكر سبب' : 'No reason provided')}</span>}
                          </div>
                        </td>
                      );
                      if (col === 'date') return (
                        <td key={col} className="px-3 py-2.5 text-[13px] font-semibold text-slate-700">{o.orderDate ? new Date(o.orderDate).toLocaleDateString() : 'N/A'}</td>
                      );
                      if (col === 'currency') return (
                        <td key={col} className="px-2.5 py-2.5 text-[13px] font-semibold text-slate-700">{pl.orderCurrency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.orderCurrency}</td>
                      );
                      if (col === 'revenue') return (
                        <td key={col} className="px-3.5 py-2.5 text-[13px] font-bold text-slate-800 whitespace-nowrap">
                          {pl.grossRevenue.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}
                          <div className="text-[11px] font-medium text-emerald-700">{language === 'ar' ? 'المدفوع:' : 'Paid:'} {pl.paid.toLocaleString()}</div>
                          {/* The unpaid debt on invoices, with the condition and the text of the full row: late or not, it shows at once (t272) */}
                          {(pl.isInvoiced || pl.partInvoiced) && pl.customerAR > 0 && (
                            <div data-testid={`finance-compact-ar-${o.id}`} className="text-[11px] font-bold text-rose-600" title="Accounts Receivable (Unpaid debt on invoice)">{language === 'ar' ? 'مستحق:' : 'AR:'} {pl.customerAR.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</div>
                          )}
                        </td>
                      );
                      if (col === 'markup') return (
                        <td key={col} data-testid={`finance-compact-markup-${o.id}`} data-breach={isBreach ? 'yes' : 'no'} className={`px-3 py-2.5 text-[13px] font-bold ${isBreach ? 'text-rose-600' : 'text-emerald-600'}`}>
                          {pl.markupPct.toFixed(1)}%
                        </td>
                      );
                      if (col === 'status') return (
                        <td key={col} className="px-3 py-2.5">
                          <div className={`px-2 py-0.5 rounded text-[10px] font-bold border w-fit bg-${statusStyle.color}-50 text-${statusStyle.color}-600 border-${statusStyle.color}-200`}>
                            {statusStyle.label}
                          </div>
                          {totalAuthorizedGross + draftSum > pl.paid + 0.01 && (
                            <div data-testid={`finance-compact-overdispatch-${o.id}`} className="mt-1 w-fit px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-bold flex items-center gap-1">
                              <i className="fa-solid fa-triangle-exclamation"></i>
                              {language === 'ar' ? 'التسليم يتجاوز المدفوع' : 'Dispatch Exceeds Payment'}
                            </div>
                          )}
                          <ThresholdSentinel order={o} config={config} />
                        </td>
                      );
                      if (col === 'actions') return (
                        <td key={col} className="px-4 py-2.5 text-end text-[11px] font-semibold text-blue-600 whitespace-nowrap">
                          <div className="flex justify-end items-center gap-3">
                            <span className="inline-flex items-center gap-1.5" onClick={e => e.stopPropagation()}>{forceAuth}{govRequested}{moreActions()}</span>
                            <button type="button" data-testid={`finance-compact-open-${o.id}`} onClick={e => focusNext(e, `finance-compact-back-${o.id}`)} className="hover:underline">{language === 'ar' ? 'التفاصيل' : 'Details'} <i className="fa-solid fa-chevron-down text-[9px]"></i></button>
                          </div>
                        </td>
                      );
                      return null;
                    })}
                  </tr>
                );

                return (
                  <React.Fragment key={o.id}>
                    {showFullRow ? (
                    <tr 
                      onClick={() => toggleOrderExpand(o.id)}
                      className={`${rowBg} hover:bg-blue-50/60 transition-colors cursor-pointer select-none border-b border-slate-100`}
                    >
                      {columnOrder.map(col => {
                        if (col === 'context') return (
                          <td key={col} className="px-4 py-3">
                            <div className="font-mono text-[10px] font-black text-blue-600 uppercase flex items-center gap-2 flex-nowrap whitespace-nowrap">
                              {/* Back to the compact row (level 1) */}
                              <button
                                data-testid={`finance-compact-back-${o.id}`}
                                onClick={e => { e.stopPropagation(); focusNext(e, `finance-compact-open-${o.id}`); backToCompactRow(o.id); }}
                                className="w-5 h-5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center shrink-0"
                                title={language === 'ar' ? 'عرض مختصر' : 'Show less'}
                              >
                                <i className="fa-solid fa-chevron-up text-[9px]"></i>
                              </button>
                              <span className="whitespace-nowrap shrink-0">{o.internalOrderNumber}</span>
                              {o.customerReferenceNumber && (
                                <span className="text-slate-500 font-bold normal-case text-[9px] bg-slate-100 px-1.5 py-0.5 rounded border border-slate-200 whitespace-nowrap shrink-0">
                                  {language === 'ar' ? 'أمر شراء:' : 'PO:'} {o.customerReferenceNumber}
                                </span>
                              )}
                              {(() => {
                                const proj = getOrderProjectName(o);
                                return proj ? (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200 text-[9px] font-black uppercase tracking-tight shadow-xs whitespace-nowrap shrink-0">
                                    <i className="fa-solid fa-diagram-project text-[9px] text-violet-500"></i>
                                    {language === 'ar' ? 'مشروع:' : 'Project:'} {proj}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 border border-slate-200 text-[9px] font-bold uppercase tracking-tight whitespace-nowrap shrink-0">
                                    <i className="fa-solid fa-folder-minus text-[9px] text-slate-400"></i>
                                    {language === 'ar' ? 'بدون مشروع' : 'Non-Project'}
                                  </span>
                                );
                              })()}
                              {(() => {
                                const poType = showBlanketBadge ? 'Blanket' : getOrderPoType(o);
                                const cfg = getPoTypeConfig(poType);
                                return (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md ${cfg.badgeClass} border text-[9px] font-black uppercase tracking-tight shadow-xs whitespace-nowrap shrink-0`}
                                    title={cfg.label}
                                  >
                                    <i className={`fa-solid ${cfg.icon} text-[8px]`}></i> {cfg.shortLabel}
                                  </span>
                                );
                              })()}
                            </div>
                            <div className="font-bold text-slate-800 text-sm tracking-tight mt-1 flex items-center gap-2 flex-wrap">
                              <span>{o.customerName}</span>
                              {o.items.some(i => getItemEffectiveStatus(i) !== o.status && !['MIXED', 'NO_COMPONENTS'].includes(getItemEffectiveStatus(i))) && (
                                <span className="px-1.5 py-0.5 bg-slate-200 text-slate-600 rounded text-[8px] uppercase font-bold" title="Mixed Line-Item Statuses">{language === 'ar' ? 'مختلط' : 'Mixed'}</span>
                              )}
                              <span className="text-[9px] text-slate-500 font-bold uppercase inline-flex items-center gap-1.5 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200 whitespace-nowrap shrink-0">
                                <span className="whitespace-nowrap">{o.items.length} {o.items.length === 1 ? (language === 'ar' ? 'بند' : 'item') : (language === 'ar' ? 'بنود' : 'items')}</span>
                                <span className="text-slate-300">•</span>
                                <button type="button" className="text-blue-600 font-black inline-flex items-center gap-1 hover:text-blue-700 whitespace-nowrap">
                                  {isExpanded ? (language === 'ar' ? 'انقر للطي' : 'Click to collapse') : (language === 'ar' ? 'توسيع لعرض المكونات' : 'Expand to show components')}
                                  <i className={`fa-solid ${isExpanded ? 'fa-chevron-up' : 'fa-chevron-down'} text-[8px]`}></i>
                                </button>
                              </span>
                              {!isBlanketOrder && (() => {
                                // R39 gap fix (G1): the credit this order's Receive Payment window offers; no badge when it is zero
                                const badge = walletCreditBadgeText(o);
                                if (!badge) return null;
                                return (
                                  <span
                                    data-testid="order-wallet-credit-badge"
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-tight border shadow-2xs bg-teal-50 border-teal-200 text-teal-800"
                                    title={language === 'ar'
                                      ? `رصيد محفظة ${o.customerName} المتاح لهذا الأمر (المحفظة العامة + محفظة مشروع الأمر): ${badge}. المبالغ المدفوعة على الأوامر لا تُحسب.`
                                      : `Wallet credit of ${o.customerName} usable on this order (general wallet + this order's project wallet): ${badge}. Money paid on orders is not included.`}
                                  >
                                    <i className="fa-solid fa-user-tag text-[8px] text-teal-600"></i>
                                    <span>{language === 'ar' ? 'محفظة العميل:' : 'Customer Wallet:'}</span>
                                    <span className="font-mono font-black">{badge}</span>
                                  </span>
                                );
                              })()}
                            </div>
                            {(o.isSettlingOrder || o.blanketContractId || o.invoiceNumber) && (
                              <div className="mt-1 flex items-center gap-2 flex-wrap text-[9px]">
                                {o.isSettlingOrder && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-indigo-50 text-indigo-600 border border-indigo-100 rounded text-[8px] font-black uppercase">
                                    <i className="fa-solid fa-link"></i> {language === 'ar' ? 'تسوية إطارية' : 'Blanket Settling'}
                                  </span>
                                )}
                                {o.blanketContractId && (
                                  <span className="font-mono font-black text-indigo-500 uppercase">{language === 'ar' ? 'العقد:' : 'Contract:'} {o.blanketContractId}</span>
                                )}
                                {o.invoiceNumber && (
                                  <span className="font-black text-emerald-600 uppercase">{language === 'ar' ? 'فاتورة ضريبية:' : 'Tax Invoice:'} {o.invoiceNumber}</span>
                                )}
                              </div>
                            )}
                            {(() => {
                              // R38 B11 (rows 40, 42; row 14 part): the hold and its reason, and the attached Gov. e-invoice, on the Finance card
                              const hi = getOrderHoldInfo(o);
                              if (!hi.onHold && !o.einvoiceFile) return null;
                              return (
                                <div className="mt-1 flex items-center gap-2 flex-wrap text-[9px]">
                                  {hi.onHold && (
                                    <span data-testid="finance-hold-reason" className="inline-flex items-center gap-1 px-2 py-0.5 bg-amber-50 text-amber-800 border border-amber-200 rounded font-black uppercase">
                                      <i className="fa-solid fa-hand"></i>
                                      {hi.kind === 'strategic' ? (language === 'ar' ? 'موقوف من المالية' : 'On hold (Finance)') : (language === 'ar' ? 'معلّق عبر الواجهة البرمجية' : 'On hold (API)')}: {hi.reason || (language === 'ar' ? 'لم يُذكر سبب' : 'No reason provided')}
                                    </span>
                                  )}
                                  {o.einvoiceFile && (
                                    <a data-testid="finance-einvoice-link" href={einvoiceHref(o.einvoiceFile) || undefined} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded font-black uppercase hover:bg-emerald-100">
                                      <i className="fa-solid fa-file-invoice"></i>
                                      {language === 'ar' ? 'فاتورة إلكترونية مرفقة' : 'Gov. E-Invoice attached'}: {plainText(o.einvoiceFile).split('/').pop() || '-'}
                                    </a>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                        );
                        if (col === 'date') return (
                          <td key={col} className="px-3 py-4">
                            <div className="text-[13px] font-semibold text-slate-700">
                              {o.orderDate ? new Date(o.orderDate).toLocaleDateString() : 'N/A'}
                            </div>
                            <div className="text-[11px] text-slate-400 font-medium mt-1">{t("finance.tax.acquisitionDate") || "Acquisition Date"}</div>
                          </td>
                        );
                        if (col === 'currency') return (
                          <td key={col} className="px-2.5 py-4" onClick={e => e.stopPropagation()}>
                            <div className="flex items-center gap-1">
                              <span className="text-[13px] font-semibold text-slate-700">{pl.orderCurrency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.orderCurrency}</span>
                              <div className="text-[10px] text-slate-400 font-semibold leading-tight">
                                <div>{language === 'ar' ? 'تحويل' : 'Conv.'}</div>
                                <input
                                  type="number"
                                  step="any"
                                  min="0"
                                  className="w-16 px-1 py-0.5 mt-0.5 border border-slate-200 rounded-md text-[9px] font-black text-slate-700 outline-none focus:border-blue-500"
                                  defaultValue={pl.conversionRate}
                                  title="Order currency to L.E. rate: prices and customer payments of a non-L.E. order x this rate = L.E.; procurement costs are already in L.E. (ruling C23). Default 1 = no conversion."
                                  onBlur={async (e) => {
                                    const v = parseFloat(e.target.value);
                                    const next = (!Number.isFinite(v) || v <= 0) ? 1 : v;
                                    if (next === pl.conversionRate) return;
                                    try {
                                      await dataService.updateOrder(o.id, { conversionRate: next });
                                      await fetchData();
                                    } catch (err) {
                                      // ignore
                                    }
                                  }}
                                />
                              </div>
                            </div>
                          </td>
                        );
                        if (col === 'revenue') return (
                          <td key={col} className="px-3.5 py-4">
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-black text-slate-800 text-xs" data-testid={`bill-gross-${o.id}`}>
                                  {pl.grossRevenue.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}
                                </span>
                                <span className="text-[9px] font-bold text-slate-400 bg-slate-100 px-1.5 py-0.2 rounded" title="Contract / Quoted Net Revenue excluding VAT">
                                  {language === 'ar' ? 'الصافي:' : 'Net:'} {pl.revenue.toLocaleString()}
                                </span>
                              </div>
                              {pl.orderCurrency !== pl.currency && (
                                <div className="text-[9px] font-bold text-slate-400" data-testid={`bill-oc-${o.id}`}>
                                  {pl.grossRevenueOrderCurrency.toLocaleString()} {pl.orderCurrency} @ {pl.conversionRate}
                                </div>
                              )}
                              <div className="text-[9px] font-bold flex items-center gap-1.5 flex-wrap">
                                {pl.paid > 0 ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setViewPaymentsOrder(o);
                                    }}
                                    className="text-emerald-700 hover:text-emerald-900 font-black inline-flex items-center gap-1 hover:underline cursor-pointer bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60"
                                    title="Click to view payment history & download receipts"
                                  >
                                    <span>{language === 'ar' ? 'المدفوع:' : 'Paid:'} {pl.paid.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                    <i className="fa-solid fa-receipt text-[8px]"></i>
                                  </button>
                                ) : (
                                  <span className="text-slate-400">{language === 'ar' ? 'المدفوع: 0' : 'Paid: 0'}</span>
                                )}
                                <span>•</span>
                                {pl.isInvoiced || (pl.partInvoiced && pl.customerAR > 0) ? (
                                  pl.customerAR > 0 ? (
                                    <span className="text-rose-600 font-black bg-rose-50 px-1.5 py-0.5 rounded border border-rose-200/60" title="Accounts Receivable (Unpaid debt on invoice)">
                                      {language === 'ar' ? 'مستحق:' : 'AR:'} {pl.customerAR.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}
                                    </span>
                                  ) : (
                                    <span className="text-emerald-600 font-black bg-emerald-50 px-1.5 py-0.5 rounded">
                                      {language === 'ar' ? 'مدفوع بالكامل ✓' : 'Paid in Full ✓'}
                                    </span>
                                  )
                                ) : (
                                  pl.customerAdvance > 0 ? (
                                    <span className="text-blue-600 font-black bg-blue-50 px-1.5 py-0.5 rounded border border-blue-200/60" title="Advance Prepayment received prior to issuing official invoice (Held as liability)">
                                      {language === 'ar' ? 'دفعة مقدمة:' : 'Adv:'} {pl.customerAdvance.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400 font-semibold">{pl.partInvoiced ? (language === 'ar' ? 'مفوتر جزئياً' : 'Partly invoiced') : (language === 'ar' ? 'غير مفوتر' : 'Uninvoiced')}</span>
                                  )
                                )}
                              </div>
                              <div className="text-[8px] text-slate-400 font-bold flex items-center gap-1 flex-wrap">
                                <span>{language === 'ar' ? 'الضريبة:' : 'VAT:'} {pl.outputTax.toFixed(2)}</span>
                                <span className={`px-1 py-0.2 rounded text-[7px] font-black uppercase ${pl.isInvoiced ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                                  {pl.isInvoiced ? (language === 'ar' ? 'معترف بها' : 'Recognized') : pl.partInvoiced ? (language === 'ar' ? 'معترف بجزء منها' : 'Partly recognized') : (language === 'ar' ? 'تقديرية' : 'Quoted')}
                                </span>
                              </div>
                            </div>
                          </td>
                        );
                        if (col === 'markup') return (
                          <td key={col} className="px-3 py-4">
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <div data-testid={`bill-markup-${o.id}`} data-breach={isBreach ? 'yes' : 'no'} className={`px-2 py-0.5 rounded-lg border text-[10px] font-black shadow-xs ${isBreach ? 'bg-rose-50 border-rose-200 text-rose-600' : 'bg-emerald-50 border-emerald-200 text-emerald-600'}`}>
                                  {pl.markupPct.toFixed(1)}% {language === 'ar' ? 'هامش إضافة' : 'Markup'}
                                </div>
                                <span className="text-[9px] font-bold text-slate-400">({pl.marginPct.toFixed(1)}% {language === 'ar' ? 'ربحية' : 'Mgn'})</span>
                              </div>
                              <div className="text-[9px] font-bold flex items-center gap-1 flex-wrap">
                                {(pl.isInvoiced || pl.partInvoiced) && (
                                  <span data-testid={`bill-profit-${o.id}`} className="text-emerald-700 font-black bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/60 flex items-center gap-1" title="Realized Profit recognized upon issuing invoice">
                                    <i className="fa-solid fa-circle-check text-[8px]"></i>
                                    {language === 'ar' ? 'الربح:' : 'Profit:'} {pl.realizedProfit.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}
                                  </span>
                                )}
                                {!pl.isInvoiced && (
                                  <div className="flex items-center gap-1 flex-wrap">
                                    <span className="text-amber-700 font-black bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200/60" title="Pre-invoicing costs held in Work In Progress (WIP) inventory asset">
                                      {language === 'ar' ? 'قيد التشغيل:' : 'WIP:'} {pl.wip.toLocaleString()}
                                    </span>
                                    <span data-testid={`bill-est-${o.id}`} className="text-slate-500 text-[8px]" title="Projected pipeline profit upon invoicing">
                                      {language === 'ar' ? 'متوقع:' : 'Est:'} {pl.projectedProfit.toLocaleString()}
                                    </span>
                                  </div>
                                )}
                              </div>
                              <div className="text-[8px] text-slate-400 font-bold flex items-center gap-1 flex-wrap">
                                <span data-testid={`card-supp-ap-${o.id}`}>{language === 'ar' ? 'دائنو الموردين:' : 'Supp. AP:'} {pl.supplierAP.toLocaleString()}</span>
                                {/* ERP-CARD-SUPPAP-OUTSRC / -OWNSTOCK: own-stock parts and outsourcing parts with no supplier are a cost, shown apart, never as Supp. AP */}
                                {pl.costWithoutPayable > 0.005 && (
                                  <span data-testid={`card-cost-nosupp-${o.id}`} title={language === 'ar' ? 'تكلفة أجزاء من مخزون الشركة أو أجزاء تعهيد بلا مورد: تكلفة وليست دائنًا للموردين' : 'Parts from own stock or outsourcing parts with no supplier: a cost, not a supplier payable'}>{language === 'ar' ? 'تكلفة بلا مورد:' : 'Cost w/o supplier:'} {pl.costWithoutPayable.toLocaleString()}</span>
                                )}
                                {pl.isPoBalanced && (
                                  <span className="text-emerald-600 text-[8px] ml-auto font-black" title="Double-entry balance verified: Assets = Liabilities + Profit">
                                    <i className="fa-solid fa-shield-halved"></i> {language === 'ar' ? 'متوازن' : 'Balanced'}
                                  </span>
                                )}
                              </div>
                            </div>
                          </td>
                        );
                        if (col === 'status') {
                          const isExceedingPayment = (totalAuthorizedGross + draftSum) > pl.paid + 0.01;
                          return (
                            <td key={col} className="px-3 py-4">
                              <div className="flex flex-col gap-1.5">
                                <div className={`px-2 py-0.5 rounded text-[8px] font-black uppercase border w-fit bg-${getDynamicOrderStatusStyle(o, config).color}-50 text-${getDynamicOrderStatusStyle(o, config).color}-600 border-${getDynamicOrderStatusStyle(o, config).color}-100`}>
                                  {getDynamicOrderStatusStyle(o, config).label}
                                </div>
                                {isExceedingPayment && (
                                  <div className="px-2 py-0.5 bg-rose-600 text-white text-[8px] font-black uppercase rounded animate-pulse flex items-center gap-1 shadow-sm shadow-rose-200">
                                    <i className="fa-solid fa-triangle-exclamation"></i>
                                    {language === 'ar' ? 'التسليم يتجاوز المدفوع' : 'Dispatch Exceeds Payment'}
                                  </div>
                                )}
                                <ThresholdSentinel order={o} config={config} />
                              </div>
                            </td>
                          );
                        }
                        if (col === 'actions') return (
                          <td key={col} className="px-3 py-3 text-end" onClick={e => e.stopPropagation()}>
                            <div className="flex justify-end gap-1.5 items-center flex-nowrap">
                              {forceAuth}
                              <button
                                type="button"
                                data-testid={`order-invoices-${o.id}`}
                                onClick={() => setInvoicesOf(o)}
                                className="px-2 py-1 min-h-[32px] bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-bold shadow-sm shadow-blue-200 shrink-0 flex flex-col items-center justify-center text-center leading-tight"
                                title={language === 'ar' ? 'فواتير الأمر: إصدار، إلغاء، تصحيح، تنزيل' : 'Invoices of the order: issue, void, correct, download'}
                              >
                                <i className={`fa-solid ${isDownloading && printOrder?.id === o.id ? 'fa-circle-notch fa-spin' : 'fa-file-invoice'} text-[9px]`}></i>
                                <span className="mt-0.5">{language === 'ar' ? 'الفواتير' : 'Invoices'}</span>
                              </button>
                              {!isInternalStockOrder(o as any) && <PaymentScheduleButton orderId={o.id} name={`${o.internalOrderNumber || o.id} - ${o.customerName}`} testid={`order-schedule-${o.id}`}
                                className="px-2 py-1 min-h-[32px] bg-indigo-50 text-indigo-700 border border-indigo-200 rounded-lg text-[8px] font-black shrink-0 flex flex-col items-center justify-center text-center leading-tight" />}
                              <button
                                onClick={() => {
                                  setDecisionModal({ type: 'payment', entityId: o.id, entityName: o.internalOrderNumber });
                                  setPaymentAmount(pl.outstandingOrderCurrency > 0 ? pl.outstandingOrderCurrency.toFixed(2) : ''); // payments are typed in the order currency
                                }}
                                className="px-2 py-1 min-h-[32px] bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-[8px] font-black uppercase shadow-sm shadow-emerald-200 shrink-0 flex flex-col items-center justify-center text-center leading-tight transition-all cursor-pointer"
                                title={t("finance.orders.receivePayment") || "Receive Payment"}
                              >
                                <i className="fa-solid fa-money-bill-wave text-[9px]"></i>
                                <span className="mt-0.5">{language === 'ar' ? 'استلام' : 'Receive'}</span>
                                <span>{language === 'ar' ? 'دفعة' : 'Payment'}</span>
                              </button>
                              {/* Use Wallet, Gov, Hold and Reject are in the "⋯" menu, as in the compact row (t272) */}
                              <div className="flex gap-1 items-center shrink-0">
                                {govRequested}
                                {moreActions()}
                              </div>
                            </div>
                          </td>
                        );
                        return null;
                      })}
                    </tr>
                    ) : compactRow}

                    {/* Inline Line Items for Authorization - collapsible */}
                    {isExpanded && (
                      <tr className="bg-slate-50/50 border-b-2 border-slate-100">
                        <td colSpan={columnOrder.length} className="px-8 pb-6 bg-transparent" onClick={e => e.stopPropagation()}>
                          <div className="space-y-6">
                            {(() => {
                              const orderComponents = (o.items || []).flatMap(it => 
                                (it.components || []).map(c => ({ ...c, parentItemDesc: it.description }))
                              );
                              return (
                                <>
                                  {/* Double-Entry Ledger Card */}
                                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-4">
                                    <div className="flex items-center justify-between flex-wrap gap-4 border-b border-slate-100 pb-4">
                                      <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center text-lg">
                                          <i className="fa-solid fa-scale-balanced"></i>
                                        </div>
                                        <div>
                                          <div className="text-sm font-black text-slate-800 uppercase tracking-tight">
                                            {language === 'ar' ? 'توازن القيد المزدوج ودفتر ضريبة القيمة المضافة لأمر الشراء' : 'PO Double-Entry Accounting Balance & VAT Ledger'}
                                          </div>
                                          <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest mt-0.5">
                                            {language === 'ar' ? `المعادلة: الأصول (${pl.poAssets.toFixed(2)}) = الخصوم + الأرباح (${pl.poLiabilitiesAndProfit.toFixed(2)}) • الطلب: ${o.internalOrderNumber}` : `Equation: Assets (${pl.poAssets.toFixed(2)}) = Liabilities + Profit (${pl.poLiabilitiesAndProfit.toFixed(2)}) • Order: ${o.internalOrderNumber}`}
                                          </div>
                                        </div>
                                      </div>

                                      <div className="flex items-center gap-2">
                                        {pl.isPoBalanced ? (
                                          <span data-testid={`po-de-balance-${o.id}`} className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-black inline-flex items-center gap-1.5 shadow-xs">
                                            <i className="fa-solid fa-shield-halved"></i>
                                            <span>{language === 'ar' ? `متوازن (الفارق: 0.00 ${pl.currency === 'L.E.' ? 'ج.م' : pl.currency})` : `Balanced (Variance: 0.00 ${pl.currency})`}</span>
                                          </span>
                                        ) : (
                                          <span data-testid={`po-de-balance-${o.id}`} className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 text-xs font-black inline-flex items-center gap-1.5 shadow-xs">
                                            <i className="fa-solid fa-triangle-exclamation"></i>
                                            <span>{language === 'ar' ? `فارق: ${pl.poVariance.toFixed(2)} ${pl.currency === 'L.E.' ? 'ج.م' : pl.currency}` : `Variance: ${pl.poVariance.toFixed(2)} ${pl.currency}`}</span>
                                          </span>
                                        )}
                                        <span className={`px-2.5 py-1.5 rounded-xl text-xs font-black uppercase border ${pl.isInvoiced ? 'bg-blue-50 text-blue-700 border-blue-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                                          {pl.isInvoiced ? (language === 'ar' ? 'مفوتر / محقق' : 'Invoiced / Realized') : pl.partInvoiced ? (language === 'ar' ? 'مفوتر جزئياً' : 'Partly invoiced') : (language === 'ar' ? 'مرحلة ما قبل الفاتورة / WIP' : 'Pre-Invoice / WIP Stage')}
                                        </span>
                                      </div>
                                    </div>

                                    {/* 4 Pillars Grid */}
                                    <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                                      {/* Pillar 1: Assets */}
                                      <div className="p-4 rounded-2xl bg-blue-50/50 border border-blue-100 flex flex-col justify-between">
                                        <div>
                                          <div className="text-[9px] font-black uppercase tracking-wider text-blue-700 flex items-center justify-between mb-2">
                                            <span>{language === 'ar' ? '1. أصول أمر الشراء (مدين)' : '1. PO Assets (Debit)'}</span>
                                            <i className="fa-solid fa-vault"></i>
                                          </div>
                                          <div className="space-y-1.5 text-xs">
                                            <div className="flex justify-between items-center text-slate-600">
                                              <span>{language === 'ar' ? 'المحصل نقداً:' : 'Cash Collected:'}</span>
                                              <span className="font-mono font-bold">{pl.paid.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                            </div>
                                            {(pl.supplierPaidForOrder || 0) !== 0 && (
                                              <div className="flex justify-between items-center text-slate-600" data-testid={`po-de-supplier-paid-${o.id}`}>
                                                <span>{language === 'ar' ? 'المدفوع للموردين:' : 'Paid to Suppliers:'}</span>
                                                <span className="font-mono font-bold text-rose-600">-{(pl.supplierPaidForOrder || 0).toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                              </div>
                                            )}
                                            <div className="flex justify-between items-center text-slate-600">
                                              <span>{language === 'ar' ? 'مستحقات العملاء (AR):' : 'Customer AR:'}</span>
                                              <span className="font-mono font-bold text-rose-600">{pl.customerAR.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                            </div>
                                            <div className="flex justify-between items-center text-slate-600">
                                              <span>{language === 'ar' ? 'مخزون قيد التشغيل (WIP):' : 'WIP Inventory Asset:'}</span>
                                              <span className="font-mono font-bold text-amber-600">{pl.wip.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                            </div>
                                          </div>
                                        </div>
                                        <div className="mt-3 pt-2.5 border-t border-blue-200 flex justify-between items-center">
                                          <span className="text-[10px] font-black uppercase text-blue-900">{language === 'ar' ? 'إجمالي الأصول' : 'Total Assets'}</span>
                                          <span className="font-mono font-black text-sm text-blue-950">{pl.poAssets.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                        </div>
                                      </div>

                                      {/* Pillar 2: Liabilities */}
                                      <div className="p-4 rounded-2xl bg-rose-50/50 border border-rose-100 flex flex-col justify-between">
                                        <div>
                                          <div className="text-[9px] font-black uppercase tracking-wider text-rose-700 flex items-center justify-between mb-2">
                                            <span>{language === 'ar' ? '2. خصوم أمر الشراء (دائن)' : '2. PO Liabilities (Credit)'}</span>
                                            <i className="fa-solid fa-hand-holding-dollar"></i>
                                          </div>
                                          <div className="space-y-1.5 text-xs">
                                            <div className="flex justify-between items-center text-slate-600">
                                              <span>{language === 'ar' ? 'مستحقات الموردين (غير مسددة):' : 'Supplier AP (Unpaid):'}</span>
                                              <span className="font-mono font-bold text-rose-700">{pl.supplierAP.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                            </div>
                                            {pl.costWithoutPayable > 0.005 && (
                                              <div data-testid={`eq-cost-nosupp-${o.id}`} className="flex justify-between items-center text-slate-600">
                                                <span>{language === 'ar' ? 'تكاليف بدون دائن مورد:' : 'Costs without a supplier payable:'}</span>
                                                <span className="font-mono font-bold text-slate-700">{pl.costWithoutPayable.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                              </div>
                                            )}
                                            <div className="flex justify-between items-center text-slate-600">
                                              <span>{language === 'ar' ? 'دفعات مقدمة من العميل:' : 'Customer Advance:'}</span>
                                              <span className="font-mono font-bold text-blue-700">{pl.customerAdvance.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                            </div>
                                            <div className="flex justify-between items-center text-slate-600">
                                              <span>{language === 'ar' ? 'صافي الضريبة الواجبة لمصلحة الضرائب:' : 'Net VAT Owed to Gov:'}</span>
                                              <span className="font-mono font-bold text-purple-700">{pl.netTaxOwed.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                            </div>
                                          </div>
                                        </div>
                                        <div className="mt-3 pt-2.5 border-t border-rose-200 flex justify-between items-center">
                                          <span className="text-[10px] font-black uppercase text-rose-900">{language === 'ar' ? 'إجمالي الخصوم' : 'Total Liabilities'}</span>
                                          <span className="font-mono font-black text-sm text-rose-950">{(pl.supplierAP + pl.costWithoutPayable + pl.customerAdvance + pl.netTaxOwed).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                        </div>
                                      </div>

                                      {/* Pillar 3: Profit & Equity */}
                                      <div className="p-4 rounded-2xl bg-emerald-50/50 border border-emerald-100 flex flex-col justify-between">
                                        <div>
                                          <div className="text-[9px] font-black uppercase tracking-wider text-emerald-700 flex items-center justify-between mb-2">
                                            <span>{language === 'ar' ? '3. الأرباح وحقوق الملكية' : '3. Profit & Equity'}</span>
                                            <i className="fa-solid fa-chart-line"></i>
                                          </div>
                                          <div className="space-y-1.5 text-xs">
                                            <div className="flex justify-between items-center text-slate-600">
                                              <span>{language === 'ar' ? 'الربح المحقق:' : 'Realized Profit:'}</span>
                                              <span className="font-mono font-bold text-emerald-700">{pl.realizedProfit.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                            </div>
                                            <div className="flex justify-between items-center text-slate-600">
                                              <span>{language === 'ar' ? 'الهامش المتوقع:' : 'Projected Margin:'}</span>
                                              <span className="font-mono font-bold text-slate-500">{pl.projectedProfit.toLocaleString()} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                            </div>
                                            <div className="flex justify-between items-center text-slate-600">
                                              <span>{language === 'ar' ? 'الاعتراف بالإيراد:' : 'Recognition:'}</span>
                                              <span className={`text-[9px] font-black uppercase ${pl.isInvoiced ? 'text-emerald-700' : 'text-amber-700'}`}>
                                                {pl.isInvoiced ? (language === 'ar' ? 'مفوتر في الأرباح والخسائر' : 'Invoiced to P&L') : pl.partInvoiced ? (language === 'ar' ? 'الجزء المفوتر في الأرباح والخسائر' : 'Invoiced part to P&L') : (language === 'ar' ? 'مؤجل في WIP' : 'Deferred in WIP')}
                                              </span>
                                            </div>
                                          </div>
                                        </div>
                                        <div className="mt-3 pt-2.5 border-t border-emerald-200 flex justify-between items-center">
                                          <span className="text-[10px] font-black uppercase text-emerald-900">{language === 'ar' ? 'الخصوم + الأرباح' : 'Liab + Profit'}</span>
                                          <span className="font-mono font-black text-sm text-emerald-950">{pl.poLiabilitiesAndProfit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}</span>
                                        </div>
                                      </div>

                                      {/* Pillar 4: Tax Ledger */}
                                      <div className="p-4 rounded-2xl bg-purple-50/50 border border-purple-100 flex flex-col justify-between">
                                        <div>
                                          <div className="text-[9px] font-black uppercase tracking-wider text-purple-700 flex items-center justify-between mb-2">
                                            <span>{language === 'ar' ? '4. دفتر الضرائب (القيمة المضافة 14%)' : '4. Tax Ledger (VAT 14%)'}</span>
                                            <i className="fa-solid fa-receipt"></i>
                                          </div>
                                          <div className="space-y-1.5 text-xs">
                                            <div className="flex justify-between items-center text-slate-600">
                                              <span>{language === 'ar' ? 'ضريبة المخرجات (العميل):' : 'Output Tax (Customer):'}</span>
                                              <span className="font-mono font-bold">{pl.outputTax.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                            </div>
                                            <div className="flex justify-between items-center text-slate-600">
                                              <span>{language === 'ar' ? 'ضريبة المدخلات (المورد):' : 'Input Tax (Supplier):'}</span>
                                              <span className="font-mono font-bold text-emerald-700">-{pl.inputTax.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                                            </div>
                                            <div className="flex justify-between items-center text-slate-600">
                                              <span>{language === 'ar' ? 'الموقف الضريبي:' : 'Tax Status:'}</span>
                                              <span className="text-[9px] font-black uppercase text-purple-700">
                                                {pl.isInvoiced ? (language === 'ar' ? 'معترف بها' : 'Recognized') : pl.partInvoiced ? (language === 'ar' ? 'معترف بجزء منها' : 'Partly recognized') : (language === 'ar' ? 'تقديرية / قبل الضريبة' : 'Quoted / Pre-Tax')}
                                              </span>
                                            </div>
                                          </div>
                                        </div>
                                        <div className="mt-3 pt-2.5 border-t border-purple-200 flex justify-between items-center">
                                          <span className="text-[10px] font-black uppercase text-purple-900">{language === 'ar' ? 'صافي تسوية الضريبة' : 'Net Tax Settlement'}</span>
                                          <span className={`font-mono font-black text-sm ${pl.netTaxOwed >= 0 ? 'text-purple-950' : 'text-emerald-700'}`}>
                                            {pl.netTaxOwed >= 0 ? `${pl.netTaxOwed.toFixed(2)} ${pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}` : `${language === 'ar' ? 'رصيد دائن:' : 'Credit:'} ${Math.abs(pl.netTaxOwed).toFixed(2)} ${pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}`}
                                          </span>
                                        </div>
                                      </div>
                                    </div>
                                  </div>

                                  {/* Sourced Components Breakdown & Supplier AP Table */}
                                  <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                                    <div className="px-6 py-3.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between flex-wrap gap-2">
                                      <div className="flex items-center gap-2">
                                        <i className="fa-solid fa-dolly text-slate-500 text-xs"></i>
                                        <span className="text-xs font-black uppercase tracking-wider text-slate-700">
                                          {language === 'ar' ? `المكونات الموردة ومستحقات الموردين (${orderComponents.length})` : `Sourced Components & Supplier AP (${orderComponents.length})`}
                                        </span>
                                      </div>
                                      <span className="text-[10px] font-bold text-slate-400">
                                        {language === 'ar' ? `إجمالي التكلفة الموردة: ${pl.grossCostInOrderCurrency.toLocaleString()} ${pl.currency === 'L.E.' ? 'ج.م' : pl.currency} • مستحقات الموردين: ${pl.supplierAP.toLocaleString()} ${pl.currency === 'L.E.' ? 'ج.م' : pl.currency}${pl.noSupplierGrossCost > 0.005 ? ` • تكلفة تعهيد بلا مورد: ${pl.noSupplierGrossCost.toLocaleString()} ${pl.currency === 'L.E.' ? 'ج.م' : pl.currency}` : ''}` : `Sourced Gross Cost: ${pl.grossCostInOrderCurrency.toLocaleString()} ${pl.currency} • Supplier AP: ${pl.supplierAP.toLocaleString()} ${pl.currency}${pl.noSupplierGrossCost > 0.005 ? ` • Outsourcing cost w/o supplier: ${pl.noSupplierGrossCost.toLocaleString()} ${pl.currency}` : ''}`}
                                      </span>
                                    </div>

                                    {orderComponents.length === 0 ? (
                                      <div className="px-6 py-6 text-center text-xs text-slate-400 font-bold uppercase tracking-wider">
                                        {language === 'ar' ? `لا توجد مكونات مشتراة بعد. (تكلفة الطلب التقديرية: ${pl.costInOrderCurrency.toLocaleString()} ${pl.currency === 'L.E.' ? 'ج.م' : pl.currency})` : `No procurement components sourced yet. (Estimated order cost: ${pl.costInOrderCurrency.toLocaleString()} ${pl.currency})`}
                                      </div>
                                    ) : (
                                      <div className="overflow-x-auto">
                                        <table className="w-full text-start text-xs">
                                          <thead className="bg-slate-100 text-[9px] font-black text-slate-400 uppercase tracking-widest">
                                            <tr>
                                              <SortTh sorter={fs} table={`ordComp-${o.id}`} col="description" className="px-5 py-2.5 text-start">{language === 'ar' ? 'وصف المكون' : 'Component Description'}</SortTh>
                                              <SortTh sorter={fs} table={`ordComp-${o.id}`} col="targetItem" className="px-5 py-2.5 text-start">{language === 'ar' ? 'بند طلب العميل' : 'Target PO Item'}</SortTh>
                                              <SortTh sorter={fs} table={`ordComp-${o.id}`} col="supplier" className="px-5 py-2.5 text-start">{language === 'ar' ? 'المورد' : 'Supplier'}</SortTh>
                                              <SortTh sorter={fs} table={`ordComp-${o.id}`} col="qty" className="px-5 py-2.5 text-center">{language === 'ar' ? 'الكمية' : 'Qty'}</SortTh>
                                              <SortTh sorter={fs} table={`ordComp-${o.id}`} col="unitCost" className="px-5 py-2.5 text-end">{language === 'ar' ? 'سعر الوحدة' : 'Unit Cost'}</SortTh>
                                              <SortTh sorter={fs} table={`ordComp-${o.id}`} col="net" className="px-5 py-2.5 text-end">{language === 'ar' ? 'صافي التكلفة' : 'Net Sourced'}</SortTh>
                                              <SortTh sorter={fs} table={`ordComp-${o.id}`} col="vat" className="px-5 py-2.5 text-end">{language === 'ar' ? `ضريبة المدخلات (${pctLabel(orderComponents.map((c: any) => compTaxPctAP(c, 0)), true)})` : `Input VAT (${pctLabel(orderComponents.map((c: any) => compTaxPctAP(c, 0)), false)})`}</SortTh>
                                              <SortTh sorter={fs} table={`ordComp-${o.id}`} col="gross" className="px-5 py-2.5 text-end">{language === 'ar' ? 'إجمالي التكلفة' : 'Gross Sourced'}</SortTh>
                                              <SortTh sorter={fs} table={`ordComp-${o.id}`} col="stage" className="px-5 py-2.5 text-center">{language === 'ar' ? 'المرحلة' : 'Stage'}</SortTh>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-slate-100 font-bold text-slate-700">
                                            {fs.sort(`ordComp-${o.id}`, orderComponents, {
                                              description: (c: any) => c.description, targetItem: (c: any) => c.parentItemDesc, supplier: (c: any) => c.supplierName,
                                              qty: (c: any) => c.quantity || 0, unitCost: (c: any) => numOf(c.unitCost),
                                              net: (c: any) => costQtyOf(c, orders, o) * numOf(c.unitCost),
                                              vat: (c: any) => costQtyOf(c, orders, o) * numOf(c.unitCost) * (compTaxPctAP(c, 0) / 100),
                                              gross: (c: any) => { const n = costQtyOf(c, orders, o) * numOf(c.unitCost); return n + n * (compTaxPctAP(c, 0) / 100); },
                                              stage: () => (pl.isInvoiced ? 1 : 0),
                                            }).map((c, cIdx) => {
                                              const cNet = costQtyOf(c, orders, o) * numOf(c.unitCost); // second gap fix (sweep): text figures never shown as NaN; v1.0001334 round 2 (M1): + released PO units, as the card
                                              const cTaxRate = compTaxPctAP(c, 0); // odd-tax fix: missing = 14 like the order card and the server AP; null 0, unreadable 0
                                              const cTax = cNet * (cTaxRate / 100);
                                              const cGross = cNet + cTax;
                                              return (
                                                <tr key={c.id || cIdx} className="hover:bg-slate-50/70 transition-colors">
                                                  <td className="px-5 py-3">
                                                    <div className="font-black text-slate-800">{plainText(c.description)}</div>
                                                    {plainText(c.poNumber) && <div className="text-[9px] font-mono text-slate-400">{language === 'ar' ? 'أمر شراء:' : 'PO:'} {plainText(c.poNumber)}</div>}
                                                  </td>
                                                  <td className="px-5 py-3 text-slate-500 max-w-[150px] truncate" title={plainText(c.parentItemDesc)}>
                                                    {plainText(c.parentItemDesc)}
                                                  </td>
                                                  <td className="px-5 py-3">
                                                    <span className="font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded border border-indigo-100">
                                                      {plainText(c.supplierName) || (language === 'ar' ? 'غير محدد' : 'Unknown')}
                                                    </span>
                                                  </td>
                                                  <td className="px-5 py-3 text-center font-mono">
                                                    {plainText(c.quantity)} {plainText(c.unit)}
                                                    {poReleasedQty(c, orders, o) > 0 && <div className="text-[9px] text-slate-400" data-testid="comp-po-released">{language === 'ar' ? `+${poReleasedQty(c, orders, o)} أعيدت للمخزون (ضمن أمر الشراء)` : `+${poReleasedQty(c, orders, o)} released to stock (on the PO)`}</div>}
                                                  </td>
                                                  <td className="px-5 py-3 text-end font-mono">
                                                    {numOf(c.unitCost).toLocaleString()}
                                                  </td>
                                                  <td className="px-5 py-3 text-end font-mono">
                                                    {cNet.toLocaleString()}
                                                  </td>
                                                  <td className="px-5 py-3 text-end font-mono text-emerald-700">
                                                    {cTax > 0 ? `+${cTax.toFixed(2)} (${cTaxRate}%)` : '0.00'}
                                                  </td>
                                                  <td className="px-5 py-3 text-end font-mono font-black text-slate-800">
                                                    {cGross.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                  </td>
                                                  <td className="px-5 py-3 text-center">
                                                    <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase ${pl.isInvoiced ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                                      {pl.isInvoiced ? (language === 'ar' ? 'تكلفة مبيعات (COGS)' : 'COGS Expense') : (language === 'ar' ? 'مخزون قيد التشغيل (WIP)' : 'WIP Inventory')}
                                                    </span>
                                                  </td>
                                                </tr>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </div>
                                    )}
                                  </div>
                                </>
                              );
                            })()}

                            {/* Line Items for Dispatch Authorization */}
                            <div className="bg-white rounded-2xl shadow-inner border border-slate-200 overflow-hidden divide-y divide-slate-100">
                              <div className="px-4 py-2 bg-slate-100 text-[9px] font-black text-slate-400 uppercase tracking-widest grid grid-cols-12 gap-4 items-center">
                              <SortDiv sorter={fs} table={`dispatch-${o.id}`} col="item" className="col-span-5">{t("finance.poItemDefinition") || (language === 'ar' ? 'بند أمر الشراء' : "PO Item Definition")}</SortDiv>
                              <SortDiv sorter={fs} table={`dispatch-${o.id}`} col="hub" className="col-span-1 text-center">{t("finance.orders.hubReady") || (language === 'ar' ? 'جاهز بالمركز' : "Hub Rdy")}</SortDiv>
                              <SortDiv sorter={fs} table={`dispatch-${o.id}`} col="authorized" className="col-span-2 text-center">{t("finance.orders.authorized") || (language === 'ar' ? 'معتمد' : "Authorized")}</SortDiv>
                              <SortDiv sorter={fs} table={`dispatch-${o.id}`} col="shipped" className="col-span-1 text-center">{t("finance.orders.shipped") || (language === 'ar' ? 'تم الشحن' : "Shipped")}</SortDiv>
                              <div className="col-span-3 text-end pr-2">{t("finance.orders.dispatchReceipt") || (language === 'ar' ? 'إيصال اعتماد التسليم' : "Dispatch Autho. Receipt")}</div>
                            </div>
                            {fs.sort(`dispatch-${o.id}`, o.items, {
                              item: (it: any) => it.description, hub: (it: any) => it.hubReceivedQty || 0,
                              authorized: (it: any) => it.approvedForDispatchQty || 0, shipped: (it: any) => it.dispatchedQty || 0,
                            }).map(it => {
                              const inHub = it.hubReceivedQty || 0;
                              const approved = it.approvedForDispatchQty || 0;
                              const dispatched = it.dispatchedQty || 0;
                              const maxAuth = Math.max(0, inHub - approved);

                              const itemGrossPerUnit = (it.pricePerUnit || 0) * (1 + ((it.taxPercent || 0) / 100));
                              const draftSumFromOthers = draftSum - ((parseFloat(dispatchReceiptInputs[it.id]) || 0) * itemGrossPerUnit);
                              const availableAmount = pl.paid - totalAuthorizedGross - draftSumFromOthers;
                              const maxAffordablePieces = itemGrossPerUnit > 0 ? Math.max(0, Math.floor(availableAmount / itemGrossPerUnit)) : maxAuth;
                              const finalMaxQty = Math.min(maxAffordablePieces, maxAuth);

                              return (
                                <div key={it.id} className="px-4 py-3 grid grid-cols-12 gap-4 items-center hover:bg-slate-50 transition-colors">
                                  <div className="col-span-5">
                                    <div className="font-bold text-xs text-slate-800 line-clamp-1">{plainText(it.description)}</div>
                                    <div className="text-[10px] text-slate-500 font-bold mt-0.5">
                                      {language === 'ar' ? 'المستهدف:' : 'Tgt:'} {getItemEffectiveQty(it)} {plainText(it.unit)} @ {it.pricePerUnit?.toLocaleString() || 'N/A'} {pl.currency === 'L.E.' && language === 'ar' ? 'ج.م' : pl.currency}
                                    </div>
                                  </div>
                                  <div className="col-span-1 text-center font-black text-sky-600 text-xs">{inHub}</div>
                                  <div className="col-span-2 text-center text-[10px] font-bold">
                                    {approved > 0 ? (
                                      <span className={`px-2 py-0.5 rounded-full ${approved >= inHub ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                        {approved} {language === 'ar' ? 'معتمد' : 'Auth'}
                                      </span>
                                    ) : (
                                      <span className="text-slate-400 opacity-50 block text-center">{language === 'ar' ? 'لا يوجد' : 'None'}</span>
                                    )}
                                    {/* R49 (ERP-DELIVERY-OVERRIDE): the part approved under the inventory keeper's delegation is shown as such */}
                                    {(Number(it.delegatedDispatchQty) || 0) > 0 && (
                                      <span data-testid="dispatch-delegated" className="block mt-1 text-[9px] font-bold text-violet-700">
                                        {language === 'ar' ? `منها ${Number(it.delegatedDispatchQty)} بتفويض أمين المخزن` : `${Number(it.delegatedDispatchQty)} delegated to keeper`}
                                      </span>
                                    )}
                                  </div>
                                  <div className="col-span-1 text-center font-black text-slate-400 text-xs">{dispatched}</div>
                                  <div className="col-span-3 flex justify-end gap-2 items-center">
                                    {maxAuth > 0 ? (
                                      <>
                                        <div className="flex flex-col items-end gap-1">
                                          <input
                                            type="number"
                                            min="0"
                                            max={maxAuth}
                                            placeholder={language === 'ar' ? `الحد: ${maxAuth}` : `Max: ${maxAuth}`}
                                            value={dispatchReceiptInputs[it.id] !== undefined ? dispatchReceiptInputs[it.id] : ''}
                                            onChange={(e) => {
                                              const val = parseFloat(e.target.value);
                                              if (e.target.value === '' || isNaN(val)) {
                                                setDispatchReceiptInputs(p => ({ ...p, [it.id]: e.target.value }));
                                              } else {
                                                setDispatchReceiptInputs(p => ({ ...p, [it.id]: String(Math.min(val, maxAuth)) }));
                                              }
                                            }}
                                            className={`w-20 px-2 py-1.5 text-xs text-center font-bold border-2 rounded-lg outline-none transition-all ${
                                              (parseFloat(dispatchReceiptInputs[it.id]) || 0) > maxAffordablePieces + 0.01 
                                              ? 'border-rose-500 bg-rose-50 text-rose-600 animate-shake' 
                                              : 'border-slate-200 focus:border-indigo-400'
                                            }`}
                                          />
                                          {(parseFloat(dispatchReceiptInputs[it.id]) || 0) > maxAffordablePieces + 0.01 && (
                                            <div className="text-[8px] font-black text-rose-500 uppercase tracking-tighter">
                                              {language === 'ar' ? 'الزيادة:' : 'Excess:'} {((parseFloat(dispatchReceiptInputs[it.id]) || 0) - maxAffordablePieces).toLocaleString()} {plainText(it.unit)}
                                            </div>
                                          )}
                                        </div>
                                        <button
                                          disabled={isProcessing}
                                          onClick={() => handleInlineDispatchAuth(o.id, it.id)}
                                          className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[9px] font-black uppercase shadow flex items-center gap-1 disabled:opacity-50"
                                        >
                                          <i className="fa-solid fa-file-signature"></i> {language === 'ar' ? 'اعتماد' : 'Auth'}
                                        </button>
                                        <button
                                          disabled={isProcessing || finalMaxQty <= 0}
                                          onClick={() => setDispatchReceiptInputs(p => ({ ...p, [it.id]: String(finalMaxQty) }))}
                                          className="px-3 py-1.5 bg-slate-100 hover:bg-emerald-50 text-slate-600 hover:text-emerald-700 border border-slate-200 hover:border-emerald-200 rounded-lg text-[9px] font-black uppercase shadow-sm flex items-center gap-1 disabled:opacity-50 transition-all"
                                          title={language === 'ar' ? "تعيين لأقصى كمية يمكن تغطيتها بالدفعة الجزئية الحالية" : "Set to max quantity affordable with current partial payment balance"}
                                        >
                                          {language === 'ar' ? 'الحد الأقصى المدفوع' : 'Max Paid'}
                                        </button>
                                      </>
                                    ) : inHub <= 0 && approved <= 0 ? (
                                      <div className="text-[9px] font-black text-slate-500 uppercase bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200 flex items-center gap-1">
                                        <i className="fa-solid fa-hourglass-start text-slate-400"></i> {language === 'ar' ? 'لا يوجد اعتماد بعد' : 'No clearance yet'}
                                      </div>
                                    ) : (
                                      <div className="text-[9px] font-black text-emerald-600 uppercase bg-emerald-50 px-3 py-1.5 rounded-lg border border-emerald-100 flex items-center gap-1">
                                        <i className="fa-solid fa-circle-check"></i> {language === 'ar' ? 'مكتمل التخليص' : 'Fully Cleared'}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              };

              const renderBlanketCard = (group: { groupId: string; projectName: string; latestOrder: CustomerOrder; orders: CustomerOrder[]; isProjectConsolidated: boolean }) => {
                const groupOrders = (group.orders && group.orders.length > 0 ? group.orders : [group.latestOrder])
                  .filter(o => o.status !== OrderStatus.REJECTED && (o.status as string) !== 'REJECTED');
                if (groupOrders.length === 0) return null;
                const latestOrder = groupOrders[0];
                const isExpanded = Boolean(expandedOrderIds[group.groupId]);
                const isHistoryExpanded = expandedProjectHistoryIds.has(group.groupId);
                // Same three levels as the order rows: compact line (the default) -> full card -> opened orders
                const showFullCard = isExpanded || isHistoryExpanded || isFullRow(group.groupId);
                const projName = group.projectName || getOrderProjectName(latestOrder);

                let targetItem: CustomerOrderItem | null = null;
                for (const ord of groupOrders) {
                  const f = (ord.items || []).find(it => it.costSheetFile);
                  if (f) { targetItem = f; break; }
                }
                if (!targetItem) {
                  for (const ord of groupOrders) {
                    const f = (ord.items || []).find(it => it.productionType === 'OUTSOURCING');
                    if (f) { targetItem = f; break; }
                  }
                }
                if (!targetItem) {
                  targetItem = latestOrder.items?.[0] || groupOrders[0]?.items?.[0] || null;
                }

                const outsourcingMetrics = (() => {
                  if (!targetItem) return { resourceCount: 0, realCost: 0, invoiceTotal: 0, sheetProjectName: '', projectMissing: false };
                  let count = targetItem.workingResourceCount || 0;
                  let cost = targetItem.realCost || 0;
                  let inv = targetItem.invoiceTotal || 0;
                  let sheetProjectName = '';
                  let matchedProjectBlock = false;
                  let projectMissing = false;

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

                // Level 1, the compact line: project (or order), customer, orders, people, real cost, total invoice, project wallet.
                if (!showFullCard) {
                  const money = (v: number) => `${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${language === 'ar' ? 'ج.م' : 'L.E.'}`;
                  const walletBal = projName ? getProjectWalletBalance(projName, latestOrder.customerName) : null;
                  const fig = (label: string, value: string, cls = 'text-slate-800') => (
                    <div className="flex flex-col leading-tight shrink-0">
                      <span className="text-[11px] font-medium text-slate-400">{label}</span>
                      <span className={`text-[13px] font-semibold ${cls}`}>{value}</span>
                    </div>
                  );
                  return (
                    <tr
                      key={group.groupId}
                      data-testid={`finance-compact-blanket-${group.groupId}`}
                      onClick={() => showOrderDetail(group.groupId)}
                      className="border-b border-slate-100 bg-slate-50/40 hover:bg-blue-50/60 transition-colors cursor-pointer select-none"
                      title={language === 'ar' ? 'انقر لعرض التفاصيل' : 'Click to show details'}
                    >
                      <td colSpan={columnOrder.length} className="px-4 py-2.5">
                        <div className="flex items-center gap-6 flex-wrap">
                          <div className="flex items-center gap-3 min-w-[260px] flex-1">
                            <i className="fa-solid fa-folder text-violet-500"></i>
                            <div className="min-w-0">
                              <div className="text-[12px] font-bold text-violet-700 truncate">
                                {group.isProjectConsolidated
                                  ? <>{language === 'ar' ? 'مشروع:' : 'Project:'} {projName}</>
                                  : <span className="font-mono text-blue-600">{latestOrder.internalOrderNumber}</span>}
                                <span className="ms-2 text-[11px] font-medium text-slate-400">
                                  {language === 'ar' ? 'إطاري' : 'Blanket'} · {groupOrders.length} {groupOrders.length === 1 ? (language === 'ar' ? 'طلب' : 'order') : (language === 'ar' ? 'طلبات' : 'orders')}
                                </span>
                              </div>
                              <div className="text-[13px] font-semibold text-slate-800 truncate max-w-[420px]">{latestOrder.customerName}</div>
                            </div>
                          </div>
                          {outsourcingMetrics.projectMissing && (
                            <span className="text-amber-600 text-[11px] font-semibold" title={`Project "${projName}" is not in the uploaded cost sheet.`}>
                              <i className="fa-solid fa-triangle-exclamation"></i> {language === 'ar' ? 'المشروع غير موجود في شيت التكلفة' : 'Not in cost sheet'}
                            </span>
                          )}
                          {fig(language === 'ar' ? 'الموارد العاملة' : 'People', outsourcingMetrics.resourceCount > 0 ? String(outsourcingMetrics.resourceCount) : '—')}
                          {fig(language === 'ar' ? 'التكلفة الفعلية' : 'Real cost', outsourcingMetrics.realCost > 0 ? money(outsourcingMetrics.realCost) : '—')}
                          {fig(language === 'ar' ? 'إجمالي الفاتورة' : 'Total invoice', outsourcingMetrics.invoiceTotal > 0 ? money(outsourcingMetrics.invoiceTotal) : '—')}
                          {walletBal !== null && fig(
                            language === 'ar' ? 'محفظة المشروع' : 'Project wallet',
                            walletBal < 0 ? `-${money(Math.abs(walletBal))}` : money(walletBal),
                            walletBal > 0 ? 'text-emerald-600' : walletBal < 0 ? 'text-rose-600' : 'text-slate-500'
                          )}
                          <button type="button" data-testid={`finance-compact-open-${group.groupId}`} onClick={e => focusNext(e, `finance-compact-back-${group.groupId}`)} className="ms-auto text-[11px] font-semibold text-blue-600 whitespace-nowrap hover:underline">
                            {language === 'ar' ? 'التفاصيل' : 'Details'} <i className="fa-solid fa-chevron-down text-[9px]"></i>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                }

                return (
                  <tr key={group.groupId} className="border-b border-slate-200 bg-slate-50/40">
                    <td colSpan={columnOrder.length} className="p-4" onClick={(e) => e.stopPropagation()}>
                      <div className="bg-gradient-to-b from-slate-50 to-white rounded-[2rem] border border-slate-200 overflow-hidden transition-all shadow-sm">
                        {/* Order Header */}
                        <div 
                          onClick={() => toggleOrderExpand(group.groupId)}
                          className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 p-6 bg-slate-100/80 border-b border-slate-200 cursor-pointer hover:bg-slate-200/60 transition-all select-none group"
                        >
                          <div className="flex items-center gap-4">
                            {/* Back to the compact line (level 1) */}
                            <button
                              type="button"
                              data-testid={`finance-compact-back-${group.groupId}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                focusNext(e, `finance-compact-open-${group.groupId}`);
                                backToCompactRow(group.groupId);
                                setExpandedProjectHistoryIds(prev => { const next = new Set(prev); next.delete(group.groupId); return next; });
                              }}
                              className="w-6 h-6 rounded-md bg-white hover:bg-slate-200 text-slate-500 border border-slate-200 flex items-center justify-center shrink-0"
                              title={language === 'ar' ? 'عرض مختصر' : 'Show less'}
                            >
                              <i className="fa-solid fa-chevron-up text-[9px]"></i>
                            </button>
                            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-lg transition-all shadow-sm ${
                              isExpanded ? 'bg-blue-600 text-white shadow-blue-200' : 'bg-white text-blue-600 group-hover:bg-blue-50'
                            }`}>
                              <i className={`fa-solid ${isExpanded ? 'fa-folder-open' : 'fa-folder'} text-base`}></i>
                            </div>
                            <div>
                              <div className="font-mono text-[11px] font-black text-blue-600 tracking-widest flex items-center flex-nowrap gap-2 whitespace-nowrap">
                                {group.isProjectConsolidated ? (
                                  <>
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-100 text-violet-800 border border-violet-300 font-sans text-xs font-black shadow-xs whitespace-nowrap shrink-0">
                                      <i className="fa-solid fa-diagram-project text-violet-600"></i>
                                      {language === 'ar' ? 'مشروع:' : 'Project:'} <strong>{projName}</strong>
                                    </span>
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 text-teal-700 border border-teal-200 text-[9px] font-black uppercase tracking-tight shadow-xs whitespace-nowrap shrink-0" title="Consolidated Blanket Project Orders">
                                      <i className="fa-solid fa-layer-group text-[8px]"></i> {language === 'ar' ? `مشروع إطاري (${groupOrders.length} ${groupOrders.length === 1 ? 'طلب' : 'طلبات'})` : `Blanket Project (${groupOrders.length} ${groupOrders.length === 1 ? 'Order' : 'Orders'})`}
                                    </span>
                                  </>
                                ) : (
                                  <>
                                    <span className="whitespace-nowrap shrink-0">{latestOrder.internalOrderNumber}</span>
                                    {latestOrder.customerReferenceNumber && (
                                      <span className="text-[10px] font-bold text-slate-600 bg-slate-200/80 px-2 py-0.5 rounded-lg border border-slate-300 font-mono tracking-normal whitespace-nowrap shrink-0" title="Customer PO Reference">
                                        {language === 'ar' ? 'أمر شراء:' : 'PO:'} <span className="text-slate-900 font-black">{latestOrder.customerReferenceNumber}</span>
                                      </span>
                                    )}
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-teal-50 text-teal-700 border border-teal-200 text-[9px] font-black uppercase tracking-tight shadow-xs whitespace-nowrap shrink-0" title="Blanket Contract Order">
                                      <i className="fa-solid fa-layer-group text-[8px]"></i> {language === 'ar' ? 'إطاري' : 'Blanket'}
                                    </span>
                                    {projName ? (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-violet-50 text-violet-700 border border-violet-200 text-[9px] font-black uppercase tracking-tight shadow-xs whitespace-nowrap shrink-0" title={`Project Name: ${projName}`}>
                                        <i className="fa-solid fa-diagram-project text-violet-500"></i> {language === 'ar' ? 'مشروع:' : 'Project:'} <strong className="text-violet-700">{projName}</strong>
                                      </span>
                                    ) : (
                                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 text-slate-500 border border-slate-200 text-[9px] font-bold uppercase tracking-tight whitespace-nowrap shrink-0" title="Non-Project Order">
                                        <i className="fa-solid fa-folder-minus text-slate-400"></i> {language === 'ar' ? 'بدون مشروع' : 'Non-Project'}
                                      </span>
                                    )}
                                  </>
                                )}
                              </div>
                              <div className="font-black text-slate-800 text-sm mt-1 flex items-center gap-2 flex-wrap">
                                <span>{latestOrder.customerName}</span>
                                <span className="text-[9px] text-slate-500 font-bold uppercase inline-flex items-center gap-1.5 bg-slate-50 px-2 py-0.5 rounded-md border border-slate-200 whitespace-nowrap shrink-0">
                                  <span className="whitespace-nowrap">{groupOrders.length} {groupOrders.length === 1 ? (language === 'ar' ? 'طلب' : 'Order') : (language === 'ar' ? 'طلبات' : 'Orders')}</span>
                                  <span className="text-slate-300">•</span>
                                  <button type="button" className="text-blue-600 font-black flex items-center gap-1 hover:text-blue-700 whitespace-nowrap">
                                    {isExpanded ? (language === 'ar' ? 'انقر للطي' : 'Click to collapse') : (language === 'ar' ? 'توسيع لعرض الطلبات والتفاصيل المالية' : 'Expand to show orders & financial details')}
                                    <i className={`fa-solid ${isExpanded ? 'fa-chevron-up' : 'fa-chevron-down'} text-[8px]`}></i>
                                  </button>
                                </span>
                                {/* R46: a blanket contract or call-off card has no Receive Payment button; pay each of its orders from the customer's wallets */}
                                {(() => {
                                  const items = groupOrders.map((go: any) => {
                                    const cR46 = (customers || []).find(c => String(c.name || '').trim().toLowerCase() === String(go.customerName || '').trim().toLowerCase());
                                    if (!cR46 || go.status === OrderStatus.REJECTED) return null;
                                    return (
                                      <button key={`wm-${go.id}`} type="button" data-testid={`po-wallet-move-${go.id}`}
                                        onClick={() => { setActionsMenu(null); setMoveModal({ mode: 'wallet', customerId: cR46.id, orderId: go.id }); }}
                                        className={`${actionsMenuItem} text-slate-700 hover:bg-blue-50`}
                                        title={language === 'ar' ? 'سداد هذا الأمر من أموال محفظة العميل' : 'Pay this order from the customer wallet'}>
                                        <i className="fa-solid fa-wallet w-4 text-blue-600"></i> {language === 'ar' ? `من المحفظة: ${go.internalOrderNumber || go.id}` : `Use wallet: ${go.internalOrderNumber || go.id}`}
                                      </button>
                                    );
                                  }).filter(Boolean);
                                  return items.length > 0 && renderActionsMenu(`blanket-${group.groupId}`, `finance-more-actions-${group.groupId}`, items);
                                })()}
                              </div>

                              {/* Quick info of latest order & dropdown link to show project orders history subcard */}
                              {group.isProjectConsolidated && (
                                <div className="mt-2.5 flex items-center gap-2.5 flex-wrap" onClick={(e) => e.stopPropagation()}>
                                  <div className="inline-flex items-center gap-2 bg-white/90 border border-slate-200 px-3 py-1 rounded-xl text-[10px] shadow-2xs font-mono">
                                    <span className="text-[8px] font-black uppercase text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded tracking-wider font-sans">
                                      ★ {language === 'ar' ? 'أحدث أمر شراء' : 'Latest PO'}
                                    </span>
                                    <span className="font-black text-slate-900" title="Customer PO Number">
                                      {latestOrder.customerReferenceNumber || 'N/A'}
                                    </span>
                                    <span className="text-slate-300 font-sans">•</span>
                                    <span className="text-slate-600" title="Internal Order Number">
                                      {language === 'ar' ? 'داخلي:' : 'Int:'} <strong className="text-slate-800">{latestOrder.internalOrderNumber}</strong>
                                    </span>
                                    <span className="text-slate-300 font-sans">•</span>
                                    <span className="text-slate-600" title="PO Received Date">
                                      {language === 'ar' ? 'استلام:' : 'Recv:'} <strong className="text-slate-800">
                                        {latestOrder.orderDate ? new Date(latestOrder.orderDate).toLocaleDateString() : (latestOrder.dataEntryTimestamp ? new Date(latestOrder.dataEntryTimestamp).toLocaleDateString() : 'N/A')}
                                      </strong>
                                    </span>
                                  </div>

                                  <button
                                    type="button"
                                    onClick={(e) => toggleProjectHistory(group.groupId, e)}
                                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all cursor-pointer shadow-xs ${
                                      isHistoryExpanded
                                        ? 'bg-blue-600 text-white ring-2 ring-blue-200'
                                        : 'bg-white border border-blue-200 text-blue-700 hover:bg-blue-50'
                                    }`}
                                    title="Click to open/close project orders history subcard"
                                  >
                                    <i className="fa-solid fa-clock-rotate-left text-[9px]"></i>
                                    <span>{language === 'ar' ? `سجل طلبات المشروع (${groupOrders.length})` : `Project Orders History (${groupOrders.length})`}</span>
                                    <i className={`fa-solid ${isHistoryExpanded ? 'fa-chevron-up' : 'fa-chevron-down'} text-[8px] ml-0.5`}></i>
                                  </button>
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="flex items-center gap-3 flex-wrap" onClick={(e) => e.stopPropagation()}>
                            {/* PO Acquisition Date */}
                            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-1.5 rounded-xl text-slate-700">
                              <i className="fa-solid fa-calendar-day text-purple-600 text-xs"></i>
                              <div className="flex flex-col">
                                <span className="text-[8px] font-black uppercase tracking-wider text-slate-400 leading-none">
                                  {language === 'ar' ? 'تاريخ أمر الشراء' : 'PO Date'}
                                </span>
                                <span className="text-[11px] font-black mt-0.5">
                                  {latestOrder.orderDate ? new Date(latestOrder.orderDate).toLocaleDateString() : (latestOrder.dataEntryTimestamp ? new Date(latestOrder.dataEntryTimestamp).toLocaleDateString() : 'N/A')}
                                </span>
                              </div>
                            </div>

                            {/* Working Number of Resources */}
                            <div
                              className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl text-emerald-900 shadow-xs"
                              title={
                                outsourcingMetrics.projectMissing
                                  ? `Project "${projName}" is not in the uploaded cost sheet.`
                                  : outsourcingMetrics.sheetProjectName
                                    ? `From cost sheet project "${outsourcingMetrics.sheetProjectName}" (اجمالى block)`
                                    : undefined
                              }
                            >
                              <i className="fa-solid fa-users text-emerald-600 text-xs"></i>
                              <div className="flex flex-col">
                                <span className="text-[8px] font-black uppercase tracking-wider text-emerald-700 leading-none">
                                  {language === 'ar' ? 'الموارد العاملة' : 'Working Resources'}
                                </span>
                                <span className="text-[11px] font-black mt-0.5">
                                  {outsourcingMetrics.resourceCount > 0 ? (language === 'ar' ? `${outsourcingMetrics.resourceCount} أفراد` : `${outsourcingMetrics.resourceCount} Persons`) : '—'}
                                </span>
                              </div>
                            </div>

                            {/* Total Real Cost to Company */}
                            <div
                              className="flex items-center gap-2 bg-blue-50 border border-blue-200 px-3 py-1.5 rounded-xl text-blue-900 shadow-xs"
                              title={
                                outsourcingMetrics.projectMissing
                                  ? `Project "${projName}" is not in the uploaded cost sheet.`
                                  : outsourcingMetrics.sheetProjectName
                                    ? `Sum of project "${outsourcingMetrics.sheetProjectName}" person rows (cost column)`
                                    : undefined
                              }
                            >
                              <i className="fa-solid fa-coins text-blue-600 text-xs"></i>
                              <div className="flex flex-col">
                                <span className="text-[8px] font-black uppercase tracking-wider text-blue-700 leading-none">
                                  {language === 'ar' ? 'التكلفة الفعلية' : 'Real Cost'}
                                </span>
                                <span className="text-[11px] font-black mt-0.5">
                                  {outsourcingMetrics.realCost > 0 ? `${outsourcingMetrics.realCost.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${language === 'ar' ? 'ج.م' : 'L.E.'}` : '—'}
                                </span>
                              </div>
                            </div>

                            {/* Total Invoice (اجمالي الفاتورة) - EXTRA ADDITION */}
                            <div
                              className="flex items-center gap-2 bg-violet-50 border border-violet-200 px-3 py-1.5 rounded-xl text-violet-900 shadow-xs"
                              title={
                                outsourcingMetrics.projectMissing
                                  ? `Project "${projName}" is not in the uploaded cost sheet.`
                                  : outsourcingMetrics.sheetProjectName
                                    ? `Total invoice from column "اجمالي الفاتورة" of project "${outsourcingMetrics.sheetProjectName}"`
                                    : 'Total invoice from column "اجمالي الفاتورة"'
                              }
                            >
                              <i className="fa-solid fa-file-invoice-dollar text-violet-600 text-xs"></i>
                              <div className="flex flex-col">
                                <span className="text-[8px] font-black uppercase tracking-wider text-violet-700 leading-none">
                                  {language === 'ar' ? 'إجمالي الفاتورة' : 'Total Invoice'}
                                </span>
                                <span className="text-[11px] font-black mt-0.5">
                                  {outsourcingMetrics.invoiceTotal > 0 ? `${outsourcingMetrics.invoiceTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${language === 'ar' ? 'ج.م' : 'L.E.'}` : '—'}
                                </span>
                              </div>
                            </div>

                            {/* Project Wallet */}
                            {(() => {
                              const projWalletBal = getProjectWalletBalance(projName, latestOrder.customerName);
                              return (
                                <div
                                  className={`flex items-center gap-2 border px-3 py-1.5 rounded-xl shadow-xs ${
                                    projWalletBal > 0
                                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                      : projWalletBal < 0
                                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                                      : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                  title={`Wallet balance allocated for project "${projName}": ${projWalletBal.toLocaleString()} L.E.`}
                                >
                                  <i className={`fa-solid fa-wallet text-xs ${projWalletBal > 0 ? 'text-emerald-600' : projWalletBal < 0 ? 'text-rose-600' : 'text-slate-400'}`}></i>
                                  <div className="flex flex-col">
                                    <span className={`text-[8px] font-black uppercase tracking-wider leading-none ${projWalletBal > 0 ? 'text-emerald-700' : projWalletBal < 0 ? 'text-rose-700' : 'text-slate-400'}`}>
                                      {language === 'ar' ? 'محفظة المشروع' : 'Project Wallet'}
                                    </span>
                                    <span className="text-[11px] font-black mt-0.5 font-mono">
                                      {projWalletBal > 0 ? `+${projWalletBal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${language === 'ar' ? 'ج.م' : 'L.E.'}` : projWalletBal < 0 ? `-${Math.abs(projWalletBal).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${language === 'ar' ? 'ج.م' : 'L.E.'}` : `0.00 ${language === 'ar' ? 'ج.م' : 'L.E.'}`}
                                      {projWalletBal < 0 && <span className="text-[8px] font-black ml-1 text-rose-600 uppercase font-sans">{language === 'ar' ? '(دين)' : '(Debt)'}</span>}
                                    </span>
                                  </div>
                                </div>
                              );
                            })()}

                            {/* Customer Wallet */}
                            {(() => {
                              // R39 gap fix (G1): the credit the Receive Payment window of the card's order offers (general wallet +
                              // the wallet of its project), not the company wallet total; no badge when it is zero
                              const badge = walletCreditBadgeText(latestOrder);
                              if (!badge) return null;
                              return (
                                <div
                                  data-testid="blanket-wallet-credit-badge"
                                  className="flex items-center gap-2 border px-3 py-1.5 rounded-xl shadow-xs bg-teal-50 border-teal-200 text-teal-900"
                                  title={language === 'ar'
                                    ? `رصيد محفظة "${latestOrder.customerName}" المتاح (المحفظة العامة + محفظة المشروع): ${badge}. المبالغ المدفوعة على الأوامر لا تُحسب.`
                                    : `Wallet credit of "${latestOrder.customerName}" (general wallet + project wallet): ${badge}. Money paid on orders is not included.`}
                                >
                                  <i className="fa-solid fa-user-tag text-xs text-teal-600"></i>
                                  <div className="flex flex-col">
                                    <span className="text-[8px] font-black uppercase tracking-wider leading-none text-teal-700">
                                      {language === 'ar' ? 'محفظة العميل' : 'Customer Wallet'}
                                    </span>
                                    <span className="text-[11px] font-black mt-0.5 font-mono">{badge}</span>
                                  </div>
                                </div>
                              );
                            })()}

                            {/* View & Download Sheet */}
                            <div className="flex items-center gap-1.5">
                              {targetItem?.costSheetFile && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    downloadCostSheetFile(
                                      targetItem.costSheetFile!,
                                      targetItem.costSheetFileName || `CostSheet-${latestOrder.internalOrderNumber || latestOrder.customerReferenceNumber}.xlsx`
                                    );
                                  }}
                                  className="px-3 py-1.5 rounded-lg text-[9px] font-black uppercase bg-emerald-50 border border-emerald-200 text-emerald-700 hover:bg-emerald-100 transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  title="Download current Excel cost sheet"
                                >
                                  <i className="fa-solid fa-file-excel text-emerald-600"></i>
                                  <span>{language === 'ar' ? 'تحميل' : 'Download'}</span>
                                </button>
                              )}

                              {targetItem?.costSheetFile && (
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openCostSheetModal(latestOrder, targetItem);
                                  }}
                                  className="px-3 py-1.5 rounded-lg text-[9px] font-black uppercase bg-violet-50 border border-violet-200 text-violet-700 hover:bg-violet-100 transition-all flex items-center gap-1 cursor-pointer whitespace-nowrap"
                                  title="Open interactive spreadsheet viewer"
                                >
                                  <i className="fa-solid fa-table-cells text-violet-600"></i>
                                  <span>{language === 'ar' ? 'عرض الشيت' : 'View Sheet'}</span>
                                </button>
                              )}
                            </div>

                            {/* Sheet History Chips (Current Month Only) */}
                            {objList<any>(targetItem?.costSheets).length >= 1 && (() => {
                              const allSheets = objList<CostSheetRecord>(targetItem!.costSheets);
                              const now = new Date();
                              const curMonth = now.getMonth();
                              const curYear = now.getFullYear();

                              // Filter to show ONLY history of cost sheets uploaded/modified in the current calendar month
                              const currentMonthSheets = allSheets.filter(rec => {
                                if (!rec.uploadedAt) return false;
                                const d = new Date(rec.uploadedAt);
                                return !isNaN(d.getTime()) && d.getMonth() === curMonth && d.getFullYear() === curYear;
                              });

                              const curMonthLabel = now.toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US', { month: 'short', year: 'numeric' });
                              const latestCurrentMonthIdx = currentMonthSheets.length - 1;

                              return (
                                <div className="flex flex-col gap-1.5 bg-slate-50 px-2.5 py-2 rounded-xl border border-slate-200">
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-black text-[8px] text-slate-500 flex items-center gap-1.5 uppercase tracking-wider">
                                      <i className="fa-solid fa-clock-rotate-left text-slate-400"></i>
                                      {language === 'ar' ? `سجل كشوف التكاليف (${curMonthLabel})` : `Cost Sheet History (${curMonthLabel})`}
                                    </span>
                                    <span className="text-[7px] font-bold text-slate-400 uppercase tracking-widest">
                                      {language === 'ar' ? 'الشهر الحالي فقط' : 'Current Month Only'}
                                    </span>
                                  </div>
                                  {currentMonthSheets.length > 0 ? (
                                    <div className="flex items-start gap-1.5 flex-wrap">
                                      {currentMonthSheets.map((rec, rIdx) => {
                                        const isLatestInMonth = rIdx === latestCurrentMonthIdx;
                                        return (
                                          <div key={rec.id || rIdx} className="flex flex-col items-center gap-0.5">
                                            {isLatestInMonth && (
                                              <span className="text-[7px] font-black uppercase tracking-wider text-emerald-600 leading-none px-1">
                                                ★ {language === 'ar' ? 'الأحدث' : 'Latest'}
                                              </span>
                                            )}
                                            <button
                                              onClick={(e) => {
                                                e.stopPropagation();
                                                if (rec.fileData) {
                                                  downloadCostSheetFile(rec.fileData, rec.fileName);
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
                                              {plainText(rec.fileName)} ({new Date(rec.uploadedAt).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US', { month: 'short', day: 'numeric' })})
                                            </button>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <div className="text-[8px] text-slate-400 italic py-0.5">
                                      {language === 'ar' ? `لا توجد كشوف تكاليف مرفوعة/معدلة هذا الشهر (${curMonthLabel})` : `No cost sheets uploaded/modified this month (${curMonthLabel})`}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </div>
                        </div>

                        {/* ── PROJECT ORDERS HISTORY DROPDOWN SUBCARD ── */}
                        {group.isProjectConsolidated && isHistoryExpanded && (() => {
                          const allProjectSheetsMap = new Map<string, CostSheetRecord>();
                          groupOrders.forEach(ord => {
                            (ord.items || []).forEach(it => {
                              objList<CostSheetRecord>(it.costSheets).forEach(cs => {
                                const key = cs.id || `${cs.fileName}_${cs.uploadedAt}`;
                                if (!allProjectSheetsMap.has(key)) allProjectSheetsMap.set(key, cs);
                              });
                              if (it.costSheetFile && objList(it.costSheets).length === 0) {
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
                                  <span className="text-[11px] font-black uppercase text-slate-800 tracking-wider">
                                    {language === 'ar' ? `سجل طلبات المشروع — ${projName} (${groupOrders.length} ${groupOrders.length === 1 ? 'طلب' : 'طلبات'})` : `Project Orders History — ${projName} (${groupOrders.length} ${groupOrders.length === 1 ? 'Order' : 'Orders'})`}
                                  </span>
                                </div>
                                <span className="text-[9px] text-slate-500 font-bold">
                                  {language === 'ar' ? 'عرض كافة طلبات هذا المشروع وكشوف التكاليف المرفوعة خلال شهر كل أمر شراء' : "Showing all orders in this project & cost sheets uploaded during each order's PO month"}
                                </span>
                              </div>

                              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-xs">
                                <div className="grid grid-cols-12 gap-3 px-4 py-2.5 bg-slate-100/80 border-b border-slate-200 text-[9px] font-black uppercase text-slate-600 tracking-wider">
                                  <SortDiv sorter={fs} table={`projHist-${group.groupId}`} col="customerPo" className="col-span-3">{language === 'ar' ? 'رقم أمر شراء العميل' : 'Customer PO Number'}</SortDiv>
                                  <SortDiv sorter={fs} table={`projHist-${group.groupId}`} col="internal" className="col-span-2">{language === 'ar' ? 'رقم الطلب الداخلي #' : 'Internal Order #'}</SortDiv>
                                  <SortDiv sorter={fs} table={`projHist-${group.groupId}`} col="received" className="col-span-2">{language === 'ar' ? 'تاريخ الاستلام' : 'Received Date'}</SortDiv>
                                  <SortDiv sorter={fs} table={`projHist-${group.groupId}`} col="sheets" className="col-span-5">{language === 'ar' ? 'كشوف التكاليف المرفوعة بشهر أمر الشراء' : 'Cost Sheets Uploaded in PO Month'}</SortDiv>
                                </div>

                                <div className="divide-y divide-slate-100">
                                  {fs.sort(`projHist-${group.groupId}`, groupOrders, {
                                    customerPo: (x: any) => x.customerReferenceNumber, internal: (x: any) => x.internalOrderNumber,
                                    received: (x: any) => asDate(x.orderDate || x.dataEntryTimestamp),
                                    sheets: (x: any) => {
                                      const raw = x.orderDate || x.dataEntryTimestamp; const d = raw ? new Date(raw) : null;
                                      if (!d || isNaN(d.getTime())) return 0;
                                      return allProjectSheets.filter((cs: any) => { if (!cs.uploadedAt) return false; const u = new Date(cs.uploadedAt); return !isNaN(u.getTime()) && u.getMonth() === d.getMonth() && u.getFullYear() === d.getFullYear(); }).length;
                                    },
                                  }).map(ord => {
                                    const isOrdLatest = ord.id === latestOrder.id;
                                    const poDateRaw = ord.orderDate || ord.dataEntryTimestamp;
                                    const poDate = poDateRaw ? new Date(poDateRaw) : null;
                                    const poValid = Boolean(poDate && !isNaN(poDate.getTime()));
                                    const poMonth = poValid && poDate ? poDate.getMonth() : -1;
                                    const poYear = poValid && poDate ? poDate.getFullYear() : -1;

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
                                            <span className="text-[8px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-300 px-1.5 py-0.5 rounded leading-none">
                                              ★ {language === 'ar' ? 'الأحدث' : 'Latest'}
                                            </span>
                                          )}
                                        </div>

                                        {/* Internal Order # */}
                                        <div className="col-span-2 font-mono font-bold text-blue-700 text-[11px]">
                                          {ord.internalOrderNumber || '—'}
                                        </div>

                                        {/* Received Date */}
                                        <div className="col-span-2 text-[11px] font-medium text-slate-700">
                                          {poValid && poDate ? poDate.toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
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
                                                    downloadCostSheetFile(cs.fileData, cs.fileName || `CostSheet-${ord.internalOrderNumber || ord.customerReferenceNumber}.xlsx`);
                                                  }
                                                }}
                                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-black hover:bg-emerald-100 transition-all cursor-pointer shadow-2xs group/btn"
                                                title={`Uploaded: ${new Date(cs.uploadedAt).toLocaleDateString()} | ${cs.workingResourceCount || 0} resources, ${cs.realCost || 0} LE. Click to download.`}
                                              >
                                                <i className="fa-solid fa-file-excel text-emerald-600 group-hover/btn:scale-110 transition-transform"></i>
                                                <span className="truncate max-w-[140px]">{plainText(cs.fileName)}</span>
                                                <span className="text-[8px] text-emerald-700 opacity-80 font-mono">
                                                  ({new Date(cs.uploadedAt).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US', { month: 'short', day: 'numeric' })})
                                                </span>
                                                <i className="fa-solid fa-download text-[8px] text-emerald-600 ml-0.5"></i>
                                              </button>
                                            ))
                                          ) : (
                                            <span className="text-[10px] text-slate-400 italic">{language === 'ar' ? 'لا توجد كشوف تكاليف في هذا الشهر' : 'No cost sheets in this month'}</span>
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

                        {/* ── EXPANDED ORDERS & FINANCIAL DETAILS ── */}
                        {isExpanded && (
                          <div className="p-6 bg-slate-50/70 border-t border-slate-200 space-y-4">
                            <div className="flex items-center justify-between">
                              <div className="font-mono text-xs font-black uppercase text-slate-700 tracking-wider flex items-center gap-2">
                                <i className="fa-solid fa-list-check text-blue-600"></i>
                                <span>{language === 'ar' ? `طلبات المشروع والاعتمادات المالية (${groupOrders.length})` : `Project Orders & Financial Authorizations (${groupOrders.length})`}</span>
                              </div>
                              <span className="text-[10px] text-slate-500 font-bold">
                                {language === 'ar' ? 'إدارة الفواتير والمدفوعات وإيصالات التسليم لكل طلب في هذا المشروع' : 'Manage invoices, payments, and dispatch receipts for each order in this project'}
                              </span>
                            </div>

                            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
                              <table className="w-full text-start" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                                <thead className="bg-slate-900 text-[10px] font-black uppercase text-slate-400 tracking-widest border-b border-white/5">
                                  <tr>
                                    {columnOrder.map(col => {
                                      if (col === 'context') return <SortTh key={col} sorter={fs} table={`grpOrders-${group.groupId}`} col="internalOrderNumber" className="px-4 py-3 text-white">{language === 'ar' ? 'تفاصيل الطلب' : 'Order Details'}</SortTh>;
                                      if (col === 'date') return <SortTh key={col} sorter={fs} table={`grpOrders-${group.groupId}`} col="orderDate" className="px-3 py-3 text-white">{language === 'ar' ? 'تاريخ أمر الشراء' : 'PO Date'}</SortTh>;
                                      if (col === 'currency') return <SortTh key={col} sorter={fs} table={`grpOrders-${group.groupId}`} col="currency" className="px-2.5 py-3 text-white">{language === 'ar' ? 'العملة' : 'Currency'}</SortTh>;
                                      if (col === 'revenue') return <SortTh key={col} sorter={fs} table={`grpOrders-${group.groupId}`} col="grossRevenue" className="px-3.5 py-3 text-white">{language === 'ar' ? 'مؤشرات الإيراد' : 'Revenue Metrics'}</SortTh>;
                                      if (col === 'markup') return <SortTh key={col} sorter={fs} table={`grpOrders-${group.groupId}`} col="markupPct" className="px-3 py-3 text-white">{language === 'ar' ? 'هامش الإضافة' : 'Markup'}</SortTh>;
                                      if (col === 'status') return <SortTh key={col} sorter={fs} table={`grpOrders-${group.groupId}`} col="status" className="px-3 py-3 text-white">{language === 'ar' ? 'الحالة' : 'Status'}</SortTh>;
                                      if (col === 'actions') return <th key={col} className="px-4 py-3 text-white text-end">{language === 'ar' ? 'إجراءات الاعتماد' : 'Auth Actions'}</th>;
                                      return null;
                                    })}
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                  {fs.sort(`grpOrders-${group.groupId}`, groupOrders, {
                                    internalOrderNumber: (x: any) => x.internalOrderNumber, orderDate: (x: any) => asDate(x.orderDate || x.dataEntryTimestamp),
                                    currency: (x: any) => getOrderCurrency(x), grossRevenue: (x: any) => ((x as any).pl || getPL(x)).grossRevenue,
                                    markupPct: (x: any) => ((x as any).pl || getPL(x)).markupPct, status: (x: any) => orderStatusRank(x.status),
                                  }).map((ord, subIdx) => renderOrderRowContent(ord, subIdx))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              };

              if (activeTab === 'orders') {
                return groupedFinanceOrderItems.map((item, itemIdx) => {
                  if (item.type === 'blanket_project_group') {
                    return renderBlanketCard({
                      groupId: item.groupId,
                      projectName: item.projectName,
                      latestOrder: item.latestOrder,
                      orders: item.orders,
                      isProjectConsolidated: true
                    });
                  }
                  if (item.type === 'blanket_single') {
                    return renderBlanketCard({
                      groupId: item.order.id,
                      projectName: getOrderProjectName(item.order),
                      latestOrder: item.order,
                      orders: [item.order],
                      isProjectConsolidated: false
                    });
                  }
                  return renderOrderRowContent(item.order, item.orderIdx);
                });
              }

              return filteredOrders.map((o, orderIdx) => renderOrderRowContent(o, orderIdx));
            })()}
          </tbody>
        </table>
        {
          (activeTab === 'orders' ? metricFilteredOrders.length === 0 : filteredOrders.length === 0) && !loading && (
            <div className="p-20 text-center flex flex-col items-center gap-3 text-slate-300 italic uppercase font-black tracking-widest text-xs">
              <i className="fa-solid fa-vault text-5xl opacity-10 mb-4"></i>
              {activeTab === 'orders' && orderMetricFilter !== 'gross_revenue'
                ? (language === 'ar' ? 'لا توجد أوامر شراء مطابقة لمعيار البطاقة المحددة' : 'No purchase orders matching selected card metric')
                : (language === 'ar' ? 'قائمة العمليات المالية فارغة' : 'Financial queue is empty')}
            </div>
          )
        }

      </div>
    </div>
    ) : null}

      {/* History Tab Content - Read-only transaction history only */}
      {activeTab === 'history' ? (
        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-x-auto min-h-[60vh]">
          <div className="p-8">
            <div className="flex items-center gap-3 mb-8">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-600 flex items-center justify-center">
                <i className="fa-solid fa-history text-xl"></i>
              </div>
              <div>
                <div className="font-black text-slate-800 uppercase tracking-widest text-lg">
                  {language === 'ar' ? 'سجل العمليات المالية' : 'Financial Transaction History'}
                </div>
                <div className="text-[10px] text-slate-500 font-bold uppercase mt-1">
                  {language === 'ar' ? 'عرض للقراءة فقط لكل العمليات المالية، كل عملية مرة واحدة: دفعات العملاء وإلغاؤها، مدفوعات ومرتجعات الموردين، القيود اليدوية، الدفعات المقدمة والمردودات والتحويلات، الأرصدة الافتتاحية وسداد الضرائب، وأحداث الفواتير' : 'Read-only list of every money event, each once: customer payments and voids, supplier payments and refunds, manual ledger entries, advances, refunds and wallet transfers, opening balances and tax settlements, plus invoice events'}
                </div>
                <div className="text-[11px] text-slate-400 font-medium mt-1">
                  {language === 'ar' ? 'لا توجد أزرار تشغيلية - للعرض فقط' : 'No operational buttons - view only'}
                </div>
              </div>
            </div>

            {/* R36 item F (finance user request 2026-11-28): every money event ONCE (shared/operationsLog.js, the same list as
                GET /api/v1/finance/operations-log), with a type filter, a date range (local day, both days included), print and Excel.
                The 'Sort by' list keeps its own state (v1.0001247). */}
            {(() => {
              const isAr = language === 'ar';
              const typeLabel = (ty: string) => (OPS_TYPE_LABELS[ty] || [ty, ty])[isAr ? 1 : 0];
              const dirLabel = (d: string) => (OPS_DIRECTION_LABELS[d] || [d, d])[isAr ? 1 : 0];
              const arCashSide = (r: any, txt: string) => !txt ? txt : txt === r.moneyAccountName ? r.moneyAccountNameAr : String(txt).replace(/\(Unassigned\)$/, '(غير محدد)'); // R39
              const rangeErr = historyFrom && historyTo && historyFrom > historyTo ? (isAr ? `تاريخ البداية ${historyFrom} بعد تاريخ النهاية ${historyTo}` : `The start date ${historyFrom} is after the end date ${historyTo}`) : null;
              let allHistoryEntries: any[] = filterOperations(computeOperationsLog({ orders, ledger: ledgerEntries, supplierPayments, ...(maListInnerR39 ? { moneyAccounts: maListInnerR39 } : {}) }, { asoLeftOut: opsLeftOut }), {
                from: rangeErr ? '' : historyFrom, to: rangeErr ? '' : historyTo, types: historyType ? [historyType] : null,
              }).map(r => ({ ...r, timestamp: r.date, message: r.description }))
                // R39: on an Arabic screen the cash box / bank shows by its Arabic name
                .map(r => (isAr && r.moneyAccount) ? { ...r, fromAccount: arCashSide(r, r.fromAccount), toAccount: arCashSide(r, r.toAccount) } : r);
              if (historySearch.trim()) {
                const searchTerm = historySearch.trim().toLowerCase();
                allHistoryEntries = allHistoryEntries.filter(entry => [
                  entry.orderNumber, entry.customerReference, entry.customerName, entry.supplierName, entry.orderStatus, entry.type, typeLabel(entry.type),
                  entry.description, entry.reason, entry.fromAccount, entry.toAccount, entry.moneyAccountName || '', entry.moneyAccountNameAr || '', entry.amount !== null && entry.amount !== undefined ? String(entry.amount) : '',
                  entry.reference, entry.user, new Date(entry.date).toLocaleString()
                ].join(' ').toLowerCase().includes(searchTerm));
              }
              const orderRevenue = (orderId: string) => {
                const o = orders.find(x => x.id === orderId);
                return o ? (o.items?.reduce((sum, item) => sum + (getItemEffectiveQty(item) * item.pricePerUnit * (1 + (item.taxPercent / 100))), 0) || 0) : 0;
              };
              const historyValue = (e: any): unknown => {
                switch (historySort.key) {
                  case 'orderNumber': return e.orderNumber;
                  case 'customerName': return e.customerName || e.supplierName;
                  case 'type': return typeLabel(e.type);
                  case 'amount': return e.amount;
                  case 'revenue': return e.orderId ? orderRevenue(e.orderId) : '';
                  default: return asDate(e.timestamp);
                }
              };
              allHistoryEntries = sortRows(allHistoryEntries, historyValue, historySort.direction);
              const cur = isAr ? 'ج.م' : 'L.E.';
              // R39: a row whose money went through Cash / Bank names its cash box / bank (customer payments show Customer -> PO)
              const maShown = (e: any) => e.moneyAccount ? (isAr ? e.moneyAccountNameAr : e.moneyAccountName) : '';
              const accountsOf = (e: any) => { const base = [e.fromAccount, e.toAccount].filter(Boolean).join(' → '); const m = maShown(e);
                return (m && !base.includes(m)) ? `${base} · ${isAr ? 'الخزينة / البنك' : 'cash box / bank'}: ${m}` : base; };
              const partyOf = (e: any) => [e.orderNumber, e.customerName || e.supplierName].filter(Boolean).join(' · ');
              // R36 round 3k (LIMITS-coder-16 6c): rows of a customer with an older void / reopen record carry the one needs-review mark
              // (shared/reviewMark.js via shared/operationsLog.js): shown on the row, above the list, in print and in Excel
              const reviewOf = (e: any) => e && e.needsReview ? ((isAr ? e.needsReview.ar : e.needsReview.en) || e.needsReview.en || '') : '';
              const opsReviewLines = Array.from(new Set(allHistoryEntries.map(reviewOf).filter(Boolean))) as string[];
              const sumDir = (d: string) => Math.round(allHistoryEntries.filter(e => e.direction === d && typeof e.amount === 'number').reduce((t, e) => t + e.amount, 0) * 100) / 100;
              const report = (): { meta: ReportMeta; table: ReportTable } => ({
                meta: {
                  company: config.settings.companyName || 'Nexus ERP', title: isAr ? 'سجل العمليات المالية' : 'Financial operations log',
                  account: historyType ? typeLabel(historyType) : (isAr ? 'كل الأنواع' : 'All types'), accountLabel: isAr ? 'النوع' : 'Type', landscape: true, // R36 round 2 (W1, W2)
                  range: (historyFrom || historyTo) && !rangeErr ? `${historyFrom || '…'} → ${historyTo || '…'}` : (isAr ? 'كل التواريخ' : 'All dates'),
                  printedBy: currentUser?.username || '', isAr, lines: (historySearch.trim() ? [`${isAr ? 'البحث' : 'Search'}: ${historySearch.trim()}`] : []).concat(opsReviewLines),
                },
                table: {
                  sheetName: isAr ? 'سجل العمليات' : 'Operations',
                  columns: [{ label: isAr ? 'التاريخ والوقت' : 'Date / time' }, { label: isAr ? 'النوع' : 'Type' }, { label: isAr ? 'الحساب / الحسابات' : 'Account(s)' },
                    { label: isAr ? 'المبلغ' : 'Amount', align: 'end' }, { label: isAr ? 'الاتجاه' : 'Direction' }, { label: isAr ? 'المستخدم' : 'User' },
                    { label: isAr ? 'المرجع' : 'Reference' }, { label: isAr ? 'الطلب / العميل / المورد' : 'Order / customer / supplier' }, { label: isAr ? 'البيان / السبب' : 'Description / reason' }],
                  rows: allHistoryEntries.map(e => [isNaN(new Date(e.date).getTime()) ? String(e.date || '') : stampOf(new Date(e.date)), typeLabel(e.type) + (e.legacy ? (isAr ? ' (قديم)' : ' (old data)') : ''), accountsOf(e),
                    typeof e.amount === 'number' ? e.amount : null, dirLabel(e.direction), e.user || '', e.reference || '', partyOf(e), [e.description, e.reason, reviewOf(e)].filter(Boolean).join(' - ')]),
                  footer: [['', isAr ? `عدد العمليات: ${allHistoryEntries.length}` : `Operations: ${allHistoryEntries.length}`, '', null, '', '', '', '', ''],
                    ['', isAr ? 'إجمالي الوارد' : 'Total in', '', sumDir('in'), '', '', '', '', ''], ['', isAr ? 'إجمالي المنصرف' : 'Total out', '', sumDir('out'), '', '', '', '', '']],
                  emptyText: isAr ? 'لم يتم العثور على معاملات مالية' : 'No financial transactions found',
                },
              });
              const doPrint = () => { const r = report(); printReport(r.meta, [r.table]); };
              const doExcel = () => { const r = report(); exportReportExcel(`operations-log_${fileStamp(r.meta.account || '')}_${fileStamp(r.meta.range || '')}.xlsx`, r.meta, [r.table]); };
              const inputCls = 'px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium focus:border-blue-500 outline-none';
              return (
                <>
                  {/* Sorting Controls */}
                  <div className="flex flex-wrap gap-4 mb-6 items-end">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-600 uppercase tracking-widest">
                        {language === 'ar' ? 'ترتيب حسب:' : 'Sort by:'}
                      </span>
                      <select data-testid="history-sort-key" value={historySort.key} onChange={(e) => setHistorySort({ key: e.target.value, direction: historySort.direction })} className={inputCls}>
                        <option value="timestamp">{t("finance.history.dateTime") || (language === 'ar' ? 'التاريخ والوقت' : 'Date / Time')}</option>
                        <option value="orderNumber">{t("finance.history.poNumber") || (language === 'ar' ? 'رقم أمر الشراء' : 'PO Number')}</option>
                        <option value="customerName">{t("finance.history.customer") || (language === 'ar' ? 'العميل' : 'Customer')}</option>
                        <option value="type">{t("finance.history.transactionType") || (language === 'ar' ? 'نوع المعاملة' : 'Transaction Type')}</option>
                        <option value="amount">{t("common.amount") || (language === 'ar' ? 'المبلغ' : "Amount")}</option>
                        <option value="revenue">{t("finance.history.poRevenue") || (language === 'ar' ? 'إيراد أمر الشراء' : 'PO Revenue')}</option>
                      </select>
                      <button data-testid="history-sort-dir" onClick={() => setHistorySort({ ...historySort, direction: historySort.direction === 'asc' ? 'desc' : 'asc' })}
                        className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm font-medium hover:bg-slate-100 transition-all">
                        {historySort.direction === 'asc' ? '↑' : '↓'}
                      </button>
                    </div>
                    <label className="flex flex-col gap-1"><span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{isAr ? 'النوع' : 'Type'}</span>
                      <select data-testid="history-type" value={historyType} onChange={e => setHistoryType(e.target.value)} className={inputCls}>
                        <option value="">{isAr ? 'كل الأنواع' : 'All types'}</option>
                        {OPS_TYPES.map(ty => <option key={ty} value={ty}>{typeLabel(ty)}</option>)}
                      </select></label>
                    <label className="flex flex-col gap-1"><span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{isAr ? 'من' : 'From'}</span>
                      <input type="date" data-testid="history-from" value={historyFrom} onChange={e => setHistoryFrom(e.target.value)} className={inputCls} /></label>
                    <label className="flex flex-col gap-1"><span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{isAr ? 'إلى' : 'To'}</span>
                      <input type="date" data-testid="history-to" value={historyTo} onChange={e => setHistoryTo(e.target.value)} className={inputCls} /></label>
                    <button data-testid="history-clear" onClick={() => { setHistoryType(''); setHistoryFrom(''); setHistoryTo(''); }} className="px-3 py-2 bg-slate-100 text-slate-600 rounded-lg text-xs font-bold hover:bg-slate-200">{isAr ? 'مسح الفلتر' : 'Clear'}</button>
                    <span className="flex-1"></span>
                    <button data-testid="history-print" onClick={doPrint} className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-black uppercase hover:bg-black inline-flex items-center gap-2"><i className="fa-solid fa-print"></i> {isAr ? 'طباعة' : 'Print'}</button>
                    <button data-testid="history-excel" onClick={doExcel} className="px-4 py-2 bg-emerald-600 text-white rounded-lg text-xs font-black uppercase hover:bg-emerald-700 inline-flex items-center gap-2"><i className="fa-solid fa-file-excel"></i> Excel</button>
                  </div>
                  {rangeErr && <div className="mb-4 p-3 bg-rose-50 text-rose-600 rounded-xl text-xs font-bold border border-rose-100" data-testid="history-range-error">{rangeErr}</div>}
                  <div className="mb-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest" data-testid="history-summary">
                    {isAr ? `العمليات: ${allHistoryEntries.length} · إجمالي الوارد ${sumDir('in').toLocaleString()} ج.م · إجمالي المنصرف ${sumDir('out').toLocaleString()} ج.م` : `Operations: ${allHistoryEntries.length} · total in ${sumDir('in').toLocaleString()} L.E. · total out ${sumDir('out').toLocaleString()} L.E.`}
                  </div>

                  {/* Read-only Transaction History - No Operational Buttons */}
                  <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-6">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-600 flex items-center justify-center">
                        <i className="fa-solid fa-info-circle"></i>
                      </div>
                      <div>
                        <div className="text-sm font-bold text-amber-800 uppercase tracking-widest">
                          {language === 'ar' ? 'عرض السجل (للقراءة فقط)' : 'Read-Only History View'}
                        </div>
                        <div className="text-xs text-amber-700 mt-1">
                          {language === 'ar' ? 'يعرض هذا التبويب سجل المعاملات المالية فقط. لإدارة الطلبات، يرجى الانتقال إلى تبويب الطلبات أو الفوترة.' : 'This tab shows only financial transaction records. For order management, use the Orders or Billing Details tabs.'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {opsReviewLines.length > 0 && <div className="mb-4 p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] font-black text-amber-700" data-testid="history-review">{opsReviewLines.map((t, i) => <div key={i} data-testid="history-review-line"><i className="fa-solid fa-triangle-exclamation"></i> {t}</div>)}</div>}
                  <div className="space-y-4">
                    {allHistoryEntries.length === 0 ? (
                      <div className="text-center py-20 text-slate-400 italic" data-testid="history-empty">
                        <i className="fa-solid fa-receipt text-5xl mb-4 opacity-20"></i>
                        <div className="text-sm font-bold uppercase tracking-widest">{language === 'ar' ? 'لم يتم العثور على معاملات مالية' : 'No financial transactions found'}</div>
                        <div className="text-xs font-medium mt-2">{language === 'ar' ? 'ستظهر هنا كل العمليات المالية' : 'Every money event will appear here'}</div>
                      </div>
                    ) : allHistoryEntries.map((entry, idx) => {
                      const order = entry.orderId ? orders.find(o => o.id === entry.orderId) : undefined;
                      const isPayment = entry.type === 'CUSTOMER_PAYMENT';
                      const amt = typeof entry.amount === 'number' ? entry.amount : null;
                      const heading = isPayment
                        ? `${amt !== null ? amt.toLocaleString() : ''} ${isAr ? 'ج.م' : 'L.E.'} ${isAr ? 'دفعة مسددة' : 'Payment'}`
                        : entry.type === 'INVOICE' ? (/Invoice/i.test(entry.description) ? (isAr ? 'تم إصدار الفاتورة الضريبية' : 'Tax Invoice Generated') : (isAr ? 'اعتماد مالي' : 'Finance Authorization'))
                        : `${amt !== null ? amt.toLocaleString() : ''} ${cur} ${typeLabel(entry.type)}`;
                      const tone = entry.direction === 'in' ? 'bg-emerald-100 text-emerald-600' : entry.direction === 'out' ? 'bg-rose-100 text-rose-600' : entry.direction === 'move' ? 'bg-slate-100 text-slate-600' : entry.direction === 'opening' ? 'bg-blue-100 text-blue-600' : 'bg-amber-100 text-amber-600';
                      const receiptPay = isPayment && entry.reference && order && !entry.voided ? (asList<any>(order.payments).find((p: any) => isObj(p) && p.receiptNumber === entry.reference) || { amount: entry.amount, date: entry.date, receiptNumber: entry.reference, user: entry.user, memo: entry.description }) : null;
                      const iconCls = `fa-solid ${isPayment ? 'fa-money-bill-wave' : entry.type === 'PAYMENT_VOID' ? 'fa-ban' : entry.type.startsWith('SUPPLIER') ? 'fa-truck-field' : entry.type === 'INVOICE' ? 'fa-file-invoice' : entry.type === 'OPENING' ? 'fa-flag-checkered' : entry.type.startsWith('WALLET') ? 'fa-right-left' : 'fa-book'}`;
                      // Short line (default) or the full card: the view switch, or this entry opened / closed on its own
                      const hid = String(entry.id);
                      const isOpen = historyOpenIds[hid] ?? (historyView === 'expanded');
                      const when = (() => { const dt = entry.timestamp ? new Date(entry.timestamp) : null; return dt && !Number.isNaN(dt.getTime()) ? dt.toLocaleString(language === 'ar' ? 'ar-EG' : 'en-US') : '-'; })();
                      const amountTone = entry.direction === 'in' ? 'text-emerald-600' : entry.direction === 'out' ? 'text-rose-600' : 'text-slate-700';
                      return (
                        <div key={`${entry.id}-${idx}`} data-testid="finance-history-entry" data-op-type={entry.type} data-op-id={entry.id} data-order-number={entry.orderNumber || ''} data-amount={entry.amount ?? ''} data-open={isOpen ? 'true' : 'false'}>
                          {!isOpen ? (
                            <div
                              data-testid="history-compact"
                              onClick={() => setHistoryEntryOpen(hid, true)}
                              className="bg-slate-50 rounded-xl border border-slate-200 px-5 py-3 hover:bg-white hover:shadow-sm transition-all cursor-pointer select-none flex flex-wrap lg:grid lg:grid-cols-[minmax(11rem,0.9fr)_minmax(11rem,1fr)_minmax(8rem,0.8fr)_minmax(12rem,1.6fr)_auto] items-center gap-x-6 gap-y-1"
                              title={isAr ? 'انقر لعرض التفاصيل' : 'Click to show details'}
                            >
                              <span className="text-[13px] font-semibold text-slate-700 sm:whitespace-nowrap">{when}</span>
                              <span className="flex items-center gap-2 min-w-0 text-[13px] font-semibold text-slate-800">
                                <span className={`w-6 h-6 rounded-lg flex items-center justify-center text-[11px] shrink-0 ${tone}`}><i className={iconCls}></i></span>
                                <span className="truncate">{typeLabel(entry.type)}{entry.legacy ? (isAr ? ' (قديم)' : ' (old data)') : ''}</span>
                              </span>
                              <span className={`text-[13px] font-bold whitespace-nowrap ${amountTone}`}>{amt !== null ? `${amt.toLocaleString()} ${cur}` : '—'}</span>
                              <span className="text-[13px] font-semibold text-slate-600 truncate min-w-0">
                                {reviewOf(entry) && <i className="fa-solid fa-triangle-exclamation text-amber-600 me-1.5" title={reviewOf(entry)}></i>}
                                {partyOf(entry) || '—'}
                              {plainText(entry.reason) && <span data-testid="history-compact-reason" className="block whitespace-normal break-words text-[12px] font-bold text-rose-700" title={plainText(entry.reason)}>{isAr ? 'السبب:' : 'Reason:'} {plainText(entry.reason)}</span>}
                              </span>
                              <button type="button" data-testid={`history-open-${hid}`} onClick={e => focusNext(e, `history-less-${hid}`)} className="ms-auto lg:ms-0 lg:justify-self-end text-[11px] font-semibold text-blue-600 whitespace-nowrap hover:underline">
                                {isAr ? 'التفاصيل' : 'Details'} <i className="fa-solid fa-chevron-down text-[9px]"></i>
                              </button>
                            </div>
                          ) : (
                        <div className="bg-slate-50 rounded-xl border border-slate-200 p-6 hover:bg-white hover:shadow-sm transition-all">
                          <div className="flex items-start justify-between gap-6">
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-3 mb-3">
                                <div className={`w-10 h-10 rounded-xl flex items-center justify-center text-lg shrink-0 ${tone}`}>
                                  <i className={iconCls}></i>
                                </div>
                                <div className="min-w-0">
                                  <div className="font-black text-slate-800 text-base uppercase tracking-tight" data-testid="history-heading">{heading}</div>
                                  <div className="text-[10px] text-slate-500 font-bold uppercase tracking-widest flex items-center gap-2 flex-wrap">
                                    <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 normal-case" data-testid="history-type-badge">{typeLabel(entry.type)}{entry.legacy ? (isAr ? ' (قديم)' : ' (old data)') : ''}</span>
                                    {entry.direction !== 'none' && <span data-testid="history-direction">{dirLabel(entry.direction)}</span>}
                                    {entry.orderNumber && <span>{entry.orderNumber}</span>}
                                    {entry.customerReference && (
                                      <span className="text-slate-400 font-bold normal-case text-[9px] bg-slate-200/60 px-1 py-0.5 rounded">
                                        {language === 'ar' ? 'أمر شراء:' : 'PO:'} {entry.customerReference}
                                      </span>
                                    )}
                                    {(entry.customerName || entry.supplierName) && <><span>•</span><span>{entry.customerName || entry.supplierName}</span></>}
                                    {entry.orderStatus && <><span>•</span><span>{String(entry.orderStatus).replace(/_/g, ' ')}</span></>}
                                  </div>
                                </div>
                              </div>
                              {accountsOf(entry) && <div className="text-xs font-bold text-blue-700 mb-1 break-words" data-testid="history-accounts">{accountsOf(entry)}</div>}
                              <div className="text-sm text-slate-700 font-medium leading-relaxed mb-1 break-words">{plainText(entry.description)}</div>
                              {reviewOf(entry) && <div className="text-xs font-black text-amber-700 mb-1 break-words" data-testid="history-row-review"><i className="fa-solid fa-triangle-exclamation"></i> {reviewOf(entry)}</div>}
                              {/* blank page fix: reason, reference and user come from stored order payment, void and log entries; never rendered raw */}
                              {plainText(entry.reason) && <div className="text-xs font-bold text-rose-700 mb-2 break-words" data-testid="history-reason">{isAr ? 'السبب:' : 'Reason:'} {plainText(entry.reason)}</div>}
                              {plainText(entry.reference) && (
                                <div className="text-xs font-bold text-emerald-600 uppercase tracking-widest bg-emerald-50 px-3 py-1 rounded-lg inline-block">
                                  {isPayment || entry.type === 'PAYMENT_VOID' ? (language === 'ar' ? 'إيصال:' : 'Receipt:') : (isAr ? 'مرجع:' : 'Ref:')} {plainText(entry.reference)}
                                </div>
                              )}
                            </div>
                            <div className="flex items-start justify-end gap-3">
                              <div className="text-end">
                                <div className="text-[9px] text-slate-400 font-bold uppercase tracking-widest">
                                  {/* R38 B11 (row 79): an entry with no readable date (an older API-made ledger entry) shows '-', never "Invalid Date" */}
                                  {(() => { const dt = entry.timestamp ? new Date(entry.timestamp) : null; return dt && !Number.isNaN(dt.getTime()) ? dt.toLocaleString(language === 'ar' ? 'ar-EG' : 'en-US') : '-'; })()}
                                </div>
                                <div className="text-xs font-bold text-slate-600 mt-1">{plainText(entry.user)}</div>
                              </div>
                              {/* Only the receipt download for payment entries - no other operational buttons */}
                              {receiptPay && order && (
                                <button onClick={() => generateReceiptPDF(order, receiptPay)}
                                  className="px-3 py-2 bg-blue-600 text-white rounded-lg text-[9px] font-black uppercase shadow-sm hover:bg-blue-700 transition-all flex items-center gap-1"
                                  title={language === 'ar' ? "تحميل إيصال PDF" : "Download Receipt PDF"}>
                                  <i className="fa-solid fa-file-pdf"></i>
                                  {language === 'ar' ? 'إيصال استلام' : 'Receipt'}
                                </button>
                              )}
                              {/* Back to the short line */}
                              <button
                                type="button"
                                data-testid="history-show-less"
                                data-focus={`history-less-${hid}`}
                                onClick={e => { focusNext(e, `history-open-${hid}`); setHistoryEntryOpen(hid, false); }}
                                className="w-8 h-8 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-500 flex items-center justify-center shrink-0"
                                title={isAr ? 'عرض مختصر' : 'Show less'}
                              >
                                <i className="fa-solid fa-chevron-up text-[11px]"></i>
                              </button>
                            </div>
                          </div>
                        </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              );
            })()}
          </div>
        </div>
      ) : null}

      {activeTab === 'stock_orders' && (
        <div className="space-y-6">
          {/* Header Notice Banner with Grand Total Stock Value */}
          <div className="bg-gradient-to-r from-emerald-900 via-slate-900 to-slate-900 text-white p-8 rounded-[2.5rem] shadow-xl relative overflow-hidden">
            <div className="relative z-10 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-semibold mb-3 border border-emerald-500/30">
                  <i className="fa-solid fa-boxes-stacked"></i> {language === 'ar' ? 'عمليات تعزيز وتغذية المخزون الداخلي' : 'Internal Stock Replenishment Operations'}
                </div>
                <h3 className="text-2xl font-black tracking-tight">
                  {language === 'ar' ? 'دفتر تقييم وجرد المخزون ومستودعات الشركة' : 'Warehouse Inventory & Stock Valuation Ledger'}
                </h3>
                <p className="text-xs text-slate-300 font-medium max-w-2xl mt-1 leading-relaxed">
                  {language === 'ar' 
                    ? 'تُخصص أوامر المخزون حصرياً لتعزيز الرصيد الاحتياطي للمستودعات وتوريدات المخزون الداخلي. هذه الأوامر لا تحمل إيراد عميل (0)، ومعفاة تماماً من الفوترة الضريبية، ولا ترتبط بمحافظ عملاء، وتعكس ديناميكياً قيم المكونات المنقولة.'
                    : 'Stock orders are dedicated exclusively to warehouse buffer replenishment and internal stock sourcing. These orders carry 0 customer revenue, are completely exempt from billing/tax invoicing, have no customer wallet, and dynamically reflect transferred component values.'}
                </p>
              </div>
              <div className="text-start md:text-end bg-white/5 backdrop-blur-sm px-6 py-4 rounded-3xl border border-white/10 shrink-0">
                <div className="text-[12px] font-semibold text-emerald-400 flex items-center gap-1.5 md:justify-end">
                  <i className="fa-solid fa-vault"></i> {language === 'ar' ? 'إجمالي قيمة المخزون الكلية' : 'Grand Total Inventory Value'}
                </div>
                <div className="text-3xl font-black text-white mt-1 font-mono">
                  {language === 'ar' ? 'ج.م' : 'L.E.'} {stockStats.grandTotalInventoryValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <div className="text-[10px] font-bold text-slate-300 mt-0.5">
                  {stockStats.insideStockCount} {language === 'ar' ? 'مكونات مستلمة بمستودع المركز' : 'received components in warehouse hub'}
                  {stockStats.inTransitionValue > 0 && (
                    <span className="text-cyan-300 ml-1">
                      · {language === 'ar' ? 'ج.م' : 'L.E.'} {stockStats.inTransitionValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'في الطريق' : 'in transit'}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* 3-Way Split Cards + Total Stock Orders: white cards; the small line under the number shows on demand (CardDetail) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* 1. Inside Stock */}
            <div {...cardOnDemand()} className="group/card bg-white p-5 rounded-2xl border border-slate-200 hover:border-slate-300 hover:shadow-sm flex items-center gap-4 transition-all">
              <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-xl shrink-0">
                <i className="fa-solid fa-circle-check"></i>
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-slate-600">{language === 'ar' ? 'داخل المخزون (بالمستودع)' : 'Inside Inventory (Stock)'}</div>
                <div className="text-xl font-black text-slate-900 font-mono mt-0.5 truncate">
                  {language === 'ar' ? 'ج.م' : 'L.E.'} {stockStats.insideStockValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <CardDetail className="text-[11px] font-semibold text-slate-500 mt-0.5">
                  {stockStats.insideStockCount} {language === 'ar' ? 'مكونات مستلمة بالمستودع' : 'received components in warehouse'}
                </CardDetail>
              </div>
            </div>

            {/* 2. In Transition */}
            <div {...cardOnDemand()} className="group/card bg-white p-5 rounded-2xl border border-slate-200 hover:border-slate-300 hover:shadow-sm flex items-center gap-4 transition-all">
              <div className="w-12 h-12 rounded-2xl bg-cyan-50 text-cyan-700 flex items-center justify-center text-xl shrink-0">
                <i className="fa-solid fa-truck-fast"></i>
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-slate-600">{language === 'ar' ? 'قيد التوريد (في الطريق)' : 'In Transition (On The Way)'}</div>
                <div className="text-xl font-black text-slate-900 font-mono mt-0.5 truncate">
                  {language === 'ar' ? 'ج.م' : 'L.E.'} {stockStats.inTransitionValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <CardDetail className="text-[11px] font-semibold text-slate-500 mt-0.5">
                  {stockStats.inTransitionCount} {language === 'ar' ? 'بأمر شراء صادر، بانتظار الاستلام' : 'ordered via PO, pending receipt'}
                </CardDetail>
              </div>
            </div>

            {/* 3. Not Ordered Yet */}
            <div {...cardOnDemand()} className="group/card bg-white p-5 rounded-2xl border border-slate-200 hover:border-slate-300 hover:shadow-sm flex items-center gap-4 transition-all">
              <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center text-xl shrink-0">
                <i className="fa-solid fa-clock-rotate-left"></i>
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-slate-600">{language === 'ar' ? 'لم يتم طلبه بعد' : 'Not Ordered Yet'}</div>
                <div className="text-xl font-black text-slate-900 font-mono mt-0.5 truncate">
                  {language === 'ar' ? 'ج.م' : 'L.E.'} {stockStats.notOrderedValue.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <CardDetail className="text-[11px] font-semibold text-slate-500 mt-0.5">
                  {stockStats.notOrderedCount} {language === 'ar' ? 'في مرحلة الدراسة / العروض / الترسية' : 'in study / RFP / award phase'}
                </CardDetail>
              </div>
            </div>

            {/* 4. Total Stock Orders */}
            <div {...cardOnDemand()} className="group/card bg-white p-5 rounded-2xl border border-slate-200 hover:border-slate-300 hover:shadow-sm flex items-center gap-4 transition-all">
              <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center text-xl shrink-0">
                <i className="fa-solid fa-clipboard-list"></i>
              </div>
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-slate-600">{language === 'ar' ? 'طلبات المخزون' : 'Stock Orders'}</div>
                <div className="text-xl font-black text-slate-900 font-mono mt-0.5">{stockStats.totalOrders}</div>
                <CardDetail className="text-[11px] font-semibold text-slate-500 mt-0.5">
                  {stockStats.activeOrdersCount} {language === 'ar' ? 'نشط' : 'Active'} · {stockStats.fulfilledOrdersCount} {language === 'ar' ? 'مكتمل' : 'Fulfilled'}
                </CardDetail>
              </div>
            </div>
          </div>

          {/* Stock Orders List */}
          <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-6 bg-slate-900 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <i className="fa-solid fa-layer-group text-emerald-400"></i>
                <span className="text-[13px] font-semibold">
                  {language === 'ar' ? `أوامر تعزيز المخزون (${filteredStockOrders.length})` : `Stock Replenishment Orders (${filteredStockOrders.length})`}
                </span>
              </div>
              {/* Compact / Full rows / Expand All: the view switch next to the search box (it replaced the Expand All link here) */}
            </div>

            {filteredStockOrders.length === 0 ? (
              <div className="p-20 text-center">
                <div className="w-16 h-16 rounded-3xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto mb-4 text-2xl">
                  <i className="fa-solid fa-box-open"></i>
                </div>
                <h4 className="text-sm font-bold text-slate-700">
                  {language === 'ar' ? 'لم يتم العثور على أوامر مخزون' : 'No Stock Orders Found'}
                </h4>
                <p className="text-xs text-slate-400 font-medium mt-1">
                  {search ? (language === 'ar' ? 'لا توجد أوامر مخزون تطابق استعلام البحث الحالي.' : 'No stock orders match your current search query.') : (language === 'ar' ? 'أنشئ أوامر مخزون من إدارة الطلبات ← تبويب أوامر المخزون.' : 'Create stock orders under Order Management → Stock Orders tab.')}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredStockOrders.map(order => {
                  const isExpanded = !!expandedOrderIds[order.id];
                  const allComps = (order.items || []).flatMap(it =>
                    (it.components || []).map(c => {
                      const remQty = getStockCompRemainingQty(order.id, it, c);
                      const allocQty = getStockCompAllocatedQty(order.id, it, c);
                      const recQty = getStockCompReceivedQty(order.id, it, c);
                      const unitCost = Number(c.unitCost) || 0;
                      const cat = getStockCompCategory(c, remQty);
                      const unreceivedQty = Math.max(0, remQty - recQty);
                      const inTransitVal = cat === 'in_transition' ? unreceivedQty * unitCost : 0;
                      const notOrderedVal = cat === 'not_ordered' ? unreceivedQty * unitCost : 0;
                      return {
                        ...c,
                        remainingQty: remQty,
                        allocatedQty: allocQty,
                        receivedQty: recQty,
                        inventoryVal: recQty * unitCost,
                        inTransitVal,
                        notOrderedVal,
                        category: cat
                      };
                    })
                  );
                  const totalOrderInventoryVal = allComps.reduce((sum, c) => sum + c.inventoryVal, 0);
                  const totalOrderInTransitVal = allComps.reduce((sum, c) => sum + c.inTransitVal, 0);
                  const totalOrderNotOrderedVal = allComps.reduce((sum, c) => sum + c.notOrderedVal, 0);
                  const receivedComps = allComps.filter(c => c.receivedQty > 0 || c.category === 'inside_stock').length;
                  const isFulfilled = order.status === OrderStatus.FULFILLED;
                  const hasReceived = receivedComps > 0;
                  const hasInTransit = allComps.some(c => c.category === 'in_transition');
                  // Levels, as on Finance > Orders: 1 the compact row (default) -> click -> 2 the full row -> click -> 3 the opened line items.
                  const showFullRow = isExpanded || isFullStockRow(order.id);
                  const stockStatus = STATUS_CONFIG[order.status || OrderStatus.LOGGED] || STATUS_CONFIG[OrderStatus.LOGGED];
                  const compactRow = (
                    <div
                      data-testid={`finance-compact-row-${order.id}`}
                      onClick={() => showOrderDetail(order.id)}
                      className="px-6 py-3 flex flex-wrap lg:grid lg:grid-cols-[minmax(10rem,1.3fr)_minmax(7rem,0.8fr)_minmax(8rem,1fr)_minmax(10rem,1fr)_minmax(9rem,1fr)_auto] items-center gap-x-6 gap-y-1 cursor-pointer select-none hover:bg-blue-50/60 transition-colors"
                      title={language === 'ar' ? 'انقر لعرض التفاصيل' : 'Click to show details'}
                    >
                      <span className="font-mono text-[12px] font-bold text-blue-600 truncate">{order.internalOrderNumber || order.customerReferenceNumber}</span>
                      <span className="text-[13px] font-semibold text-slate-700">
                        {order.orderDate ? new Date(order.orderDate).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US') : '—'}
                      </span>
                      <span className={`text-[13px] font-semibold ${isFulfilled ? 'text-emerald-600' : 'text-slate-700'}`}>
                        {receivedComps} / {allComps.length} {language === 'ar' ? 'بالمخزن' : 'in stock'}
                        {/* The mark of the full row, with its condition: the amount beside it is missing when the parts have no price yet (t272) */}
                        {!isFulfilled && !hasReceived && !hasInTransit && (
                          <span data-testid={`finance-compact-notyet-${order.id}`} className="block w-fit mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">{language === 'ar' ? 'لم يتم طلبه بعد' : 'Not Ordered Yet'}</span>
                        )}
                      </span>
                      <span className="text-[13px] font-bold text-slate-800 whitespace-nowrap">
                        {language === 'ar' ? 'ج.م' : 'L.E.'} {totalOrderInventoryVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        {totalOrderNotOrderedVal > 0 && (
                          <span data-testid={`finance-compact-notordered-${order.id}`} className="block text-[11px] font-bold text-amber-600 whitespace-normal">
                            (+ {language === 'ar' ? 'ج.م' : 'L.E.'} {totalOrderNotOrderedVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'لم يُطلب بعد' : 'not ordered yet'})
                          </span>
                        )}
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-bold border w-fit bg-${stockStatus.color}-50 text-${stockStatus.color}-600 border-${stockStatus.color}-200`}>
                        {stockStatus.label}
                      </span>
                      <button type="button" data-testid={`finance-compact-open-${order.id}`} onClick={e => focusNext(e, `finance-compact-back-${order.id}`)} className="ms-auto lg:ms-0 lg:justify-self-end text-[11px] font-semibold text-blue-600 whitespace-nowrap hover:underline">
                        {language === 'ar' ? 'التفاصيل' : 'Details'} <i className="fa-solid fa-chevron-down text-[9px]"></i>
                      </button>
                    </div>
                  );
                  return (
                    <div key={order.id} className="transition-colors hover:bg-slate-50/50">
                      {!showFullRow ? compactRow : (
                      <>
                      {/* Order Row Header */}
                      <div
                        onClick={() => toggleOrderExpand(order.id)}
                        className="p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 cursor-pointer select-none"
                      >
                        <div className="flex items-start lg:items-center gap-4">
                          {/* Back to the compact row (level 1) */}
                          <button
                            data-testid={`finance-compact-back-${order.id}`}
                            className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center text-xs shrink-0 transition-all"
                            onClick={(e) => { e.stopPropagation(); focusNext(e, `finance-compact-open-${order.id}`); backToCompactRow(order.id); }}
                            title={language === 'ar' ? 'عرض مختصر' : 'Show less'}
                          >
                            <i className="fa-solid fa-chevron-up"></i>
                          </button>
                          <button
                            className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center text-xs shrink-0 transition-all"
                            onClick={(e) => { e.stopPropagation(); toggleOrderExpand(order.id); }}
                          >
                            <i className={`fa-solid ${isExpanded ? 'fa-chevron-down' : 'fa-chevron-right'}`}></i>
                          </button>
                          <div>
                            <div className="flex items-center gap-3 flex-wrap">
                              <span className="font-mono font-black text-sm text-slate-900">
                                {order.internalOrderNumber || order.customerReferenceNumber}
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 border border-emerald-200">
                                {language === 'ar' ? 'أمر شراء:' : 'PO:'} {order.customerReferenceNumber}
                              </span>
                              <span className="px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-slate-100 text-slate-600">
                                {language === 'ar' ? 'مخزون داخلي' : 'Internal Stock'}
                              </span>
                              {(() => {
                                const supplierPos = Array.from(new Set(allComps.map(c => c.poNumber).filter((p): p is string => Boolean(p))));
                                return supplierPos.map(po => (
                                  <span key={po} className="px-2.5 py-0.5 rounded-full text-[9px] font-black font-mono uppercase tracking-wider bg-blue-50 text-blue-700 border border-blue-200" title="Issued Supplier PO Number">
                                    <i className="fa-solid fa-file-invoice mr-1 text-[8px]"></i>{po}
                                  </span>
                                ));
                              })()}
                              {(() => {
                                const st = STATUS_CONFIG[order.status || OrderStatus.LOGGED] || STATUS_CONFIG[OrderStatus.LOGGED];
                                return (
                                  <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider bg-${st.color}-50 text-${st.color}-700 border border-${st.color}-200`}>
                                    <i className={`fa-solid ${st.icon} mr-1 text-[8px]`}></i>{st.label}
                                  </span>
                                );
                              })()}
                              <span className="hidden">
                              </span>
                              {order.orderDate && (
                                <span className="text-[10px] font-bold text-slate-400">
                                  <i className="fa-regular fa-calendar mr-1"></i>
                                  {new Date(order.orderDate).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US')}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 font-medium mt-1">
                              {order.items.length} {language === 'ar' ? (order.items.length === 1 ? 'بند' : 'بنود') : (order.items.length !== 1 ? 'Line Items' : 'Line Item')} · {allComps.length} {language === 'ar' ? (allComps.length === 1 ? 'مكون مورد' : 'مكونات موردة') : (allComps.length !== 1 ? 'Sourced Components' : 'Sourced Component')}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-6 self-end lg:self-center">
                          {/* Progress Indicator */}
                          <div className="text-right">
                            <div className="text-[11px] font-semibold text-slate-500 mb-1">
                              {language === 'ar' ? 'معدل الاستلام' : 'Receiving Progress'}
                            </div>
                            <div className="flex items-center gap-2">
                              <span className={`text-xs font-black ${isFulfilled ? 'text-emerald-600' : 'text-blue-600'}`}>
                                {receivedComps} / {allComps.length} {language === 'ar' ? 'بالمخزن' : 'In Stock'}
                              </span>
                              <span className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase ${
                                isFulfilled
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : hasReceived
                                    ? 'bg-blue-100 text-blue-700'
                                    : hasInTransit
                                      ? 'bg-cyan-100 text-cyan-800'
                                      : 'bg-amber-100 text-amber-800'
                              }`}>
                                {isFulfilled
                                  ? (language === 'ar' ? 'مكتمل التوريد ✓' : 'Fulfilled ✓')
                                  : hasReceived
                                    ? (language === 'ar' ? 'مستلم جزئياً بالمخزن' : 'Partially In Stock')
                                    : hasInTransit
                                      ? (language === 'ar' ? 'في الطريق (صدر أمر شراء)' : 'In Transit (PO Issued)')
                                      : (language === 'ar' ? 'لم يتم طلبه بعد' : 'Not Ordered Yet')}
                              </span>
                            </div>
                          </div>

                          {/* Current Stock Inventory Value */}
                          <div className="text-right min-w-36">
                            <div className="text-[11px] font-semibold text-emerald-600 mb-1">
                              {language === 'ar' ? 'قيمة المخزون' : 'Inventory Value'}
                            </div>
                            <div className="text-sm font-black text-slate-900 font-mono">
                              {language === 'ar' ? 'ج.م' : 'L.E.'} {totalOrderInventoryVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </div>
                            {totalOrderInTransitVal > 0 && (
                              <div className="text-[8px] font-bold text-cyan-600 mt-0.5">
                                (+ {language === 'ar' ? 'ج.م' : 'L.E.'} {totalOrderInTransitVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'في الطريق' : 'in transit'})
                              </div>
                            )}
                            {totalOrderNotOrderedVal > 0 && (
                              <div className="text-[8px] font-bold text-amber-600 mt-0.5">
                                (+ {language === 'ar' ? 'ج.م' : 'L.E.'} {totalOrderNotOrderedVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'لم يُطلب بعد' : 'not ordered yet'})
                              </div>
                            )}
                          </div>

                          {/* Cancel Order (the status is the coloured badge next to the order number) */}
                          <div className="min-w-28 text-end flex items-center justify-end gap-2">
                            {order.status !== OrderStatus.REJECTED && (
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setDecisionModal({
                                    type: 'orderReject',
                                    entityId: order.id,
                                    entityName: order.internalOrderNumber || order.customerReferenceNumber
                                  });
                                }}
                                className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-600 text-rose-600 hover:text-white border border-rose-200 hover:border-rose-600 text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
                                title={language === 'ar' ? 'إلغاء / رفض أمر المخزون' : 'Cancel / Reject Stock Order'}
                              >
                                <i className="fa-solid fa-ban text-[10px]"></i>
                                <span>{language === 'ar' ? 'إلغاء الطلب' : 'Cancel Order'}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Expanded Line Items & Component Breakdown */}
                      {isExpanded && (
                        <div className="px-8 pb-8 pt-2 bg-slate-50/70 border-t border-slate-100">
                          <div className="space-y-4">
                            {order.items.map((item, itemIdx) => (
                              <div key={item.id || itemIdx} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs">
                                <div className="flex justify-between items-center mb-3">
                                  <div>
                                    <div className="text-[13px] font-bold text-slate-800 flex items-center gap-2">
                                      <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-600 flex items-center justify-center text-[10px]">
                                        {itemIdx + 1}
                                      </span>
                                      <span>{plainText(item.description)}</span>
                                    </div>
                                    <div className="text-[10px] font-bold text-slate-400 mt-0.5 ml-7">
                                      {language === 'ar' ? 'المطلوب:' : 'Requested:'} {plainText(item.quantity)} {plainText(item.unit) || (language === 'ar' ? 'قطعة' : 'pcs')} · {language === 'ar' ? 'الإنتاج:' : 'Production:'} {plainText(item.productionType) || 'MANUFACTURING'}
                                    </div>
                                  </div>
                                </div>

                                {/* Components Table with per-component Current Stock Value */}
                                {item.components && item.components.length > 0 ? (
                                  <div className="ml-7 overflow-x-auto">
                                    <table className="w-full text-left text-xs">
                                      <thead>
                                        <tr className="border-b border-slate-100 text-[11px] font-semibold text-slate-500">
                                          <SortTh sorter={fs} table={`stockComp-${order.id}-${item.id || itemIdx}`} col="component" className="py-2">{language === 'ar' ? 'المكون / كود الصنف' : 'Component / SKU'}</SortTh>
                                          <SortTh sorter={fs} table={`stockComp-${order.id}-${item.id || itemIdx}`} col="category" className="py-2">{language === 'ar' ? 'تصنيف المخزون' : 'Stock Category'}</SortTh>
                                          <SortTh sorter={fs} table={`stockComp-${order.id}-${item.id || itemIdx}`} col="supplier" className="py-2">{language === 'ar' ? 'المورد' : 'Supplier'}</SortTh>
                                          <SortTh sorter={fs} table={`stockComp-${order.id}-${item.id || itemIdx}`} col="remaining" className="py-2 text-right">{language === 'ar' ? 'الكمية المتبقية' : 'Remaining Qty'}</SortTh>
                                          <SortTh sorter={fs} table={`stockComp-${order.id}-${item.id || itemIdx}`} col="received" className="py-2 text-right">{language === 'ar' ? 'الكمية المستلمة' : 'Received Qty'}</SortTh>
                                          <SortTh sorter={fs} table={`stockComp-${order.id}-${item.id || itemIdx}`} col="unitCost" className="py-2 text-right">{language === 'ar' ? 'سعر الوحدة' : 'Unit Cost'}</SortTh>
                                          <SortTh sorter={fs} table={`stockComp-${order.id}-${item.id || itemIdx}`} col="stockValue" className="py-2 text-right text-emerald-700">{language === 'ar' ? 'قيمة المخزون الحالية' : 'Current Stock Value'}</SortTh>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-50 font-medium">
                                        {fs.sort(`stockComp-${order.id}-${item.id || itemIdx}`, item.components, {
                                          component: (c: any) => c.description, category: (c: any) => getStockCompCategory(c, getStockCompRemainingQty(order.id, item, c)),
                                          supplier: (c: any) => c.supplierName, remaining: (c: any) => getStockCompRemainingQty(order.id, item, c),
                                          received: (c: any) => getStockCompReceivedQty(order.id, item, c), unitCost: (c: any) => Number(c.unitCost) || 0,
                                          stockValue: (c: any) => getStockCompReceivedQty(order.id, item, c) * (Number(c.unitCost) || 0),
                                        }).map((comp, compIdx) => {
                                          const remainingQty = getStockCompRemainingQty(order.id, item, comp);
                                          const allocatedQty = getStockCompAllocatedQty(order.id, item, comp);
                                          const receivedInStockQty = getStockCompReceivedQty(order.id, item, comp);
                                          const unitCost = Number(comp.unitCost) || 0;
                                          const currentInventoryVal = receivedInStockQty * unitCost;
                                          const cat = getStockCompCategory(comp, remainingQty);
                                          const unreceivedQty = Math.max(0, remainingQty - receivedInStockQty);
                                          const inTransitVal = cat === 'in_transition' ? unreceivedQty * unitCost : 0;
                                          const notOrderedVal = cat === 'not_ordered' ? unreceivedQty * unitCost : 0;
                                          // blank page fix: a stored non-text value in a line field is never rendered raw
                                          const partNum = plainText(comp.supplierPartNumber) || plainText(comp.componentNumber) || '—';

                                          return (
                                            <tr key={comp.id || compIdx} className="hover:bg-slate-50">
                                              <td className="py-2.5 pr-4">
                                                <div className="font-bold text-slate-800">{plainText(comp.description)}</div>
                                                <div className="text-[10px] font-mono text-slate-400">SKU: {partNum}</div>
                                              </td>
                                              <td className="py-2.5 pr-4">
                                                {cat === 'inside_stock' ? (
                                                  <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase inline-flex items-center gap-1 bg-emerald-100 text-emerald-800 border border-emerald-200">
                                                    <i className="fa-solid fa-circle-check text-emerald-600"></i> {language === 'ar' ? 'داخل المخزون' : 'Inside Stock'}
                                                  </span>
                                                ) : cat === 'in_transition' ? (
                                                  <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase inline-flex items-center gap-1 bg-cyan-100 text-cyan-800 border border-cyan-200">
                                                    <i className="fa-solid fa-truck-fast text-cyan-600"></i> {language === 'ar' ? 'في الطريق' : 'In Transition'} {comp.poNumber ? `(${comp.poNumber})` : ''}
                                                  </span>
                                                ) : (
                                                  <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase inline-flex items-center gap-1 bg-amber-100 text-amber-800 border border-amber-200">
                                                    <i className="fa-solid fa-clock-rotate-left text-amber-600"></i> {language === 'ar' ? 'لم يُطلب' : 'Not Ordered'} ({plainText(comp.status) || 'NEW'})
                                                  </span>
                                                )}
                                              </td>
                                              <td className="py-2.5 pr-4 text-slate-600 font-bold">
                                                {plainText(comp.supplierName) || '—'}
                                              </td>
                                              <td className="py-2.5 pr-4 text-right font-bold text-slate-700">
                                                <div>{remainingQty} {plainText(comp.unit) || (language === 'ar' ? 'قطعة' : 'pcs')}</div>
                                                {allocatedQty > 0 && (
                                                  <div className="text-[8px] text-teal-600 font-bold tracking-tight">
                                                    {language === 'ar' ? `(${allocatedQty} مخصص لأوامر شراء)` : `(${allocatedQty} allocated to POs)`}
                                                  </div>
                                                )}
                                              </td>
                                              <td className="py-2.5 pr-4 text-right font-black">
                                                <span className={receivedInStockQty > 0 ? 'text-emerald-600 font-bold' : 'text-slate-400 font-medium'}>
                                                  {receivedInStockQty}
                                                </span>
                                              </td>
                                              <td className="py-2.5 pr-4 text-right text-slate-700 font-mono">
                                                {language === 'ar' ? 'ج.م' : 'L.E.'} {unitCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                              </td>
                                              <td className="py-2.5 text-right font-black font-mono">
                                                {receivedInStockQty > 0 ? (
                                                  <>
                                                    <div className="text-emerald-700">
                                                      {language === 'ar' ? 'ج.م' : 'L.E.'} {currentInventoryVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                    </div>
                                                    {inTransitVal > 0 && (
                                                      <div className="text-[8px] font-bold text-cyan-600">
                                                        (+ {language === 'ar' ? 'ج.م' : 'L.E.'} {inTransitVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'في الطريق' : 'in transit'})
                                                      </div>
                                                    )}
                                                    {notOrderedVal > 0 && (
                                                      <div className="text-[8px] font-bold text-amber-600">
                                                        (+ {language === 'ar' ? 'ج.م' : 'L.E.'} {notOrderedVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {language === 'ar' ? 'لم يُطلب بعد' : 'not ordered yet'})
                                                      </div>
                                                    )}
                                                  </>
                                                ) : (
                                                  <>
                                                    <div className="text-slate-400 font-medium">{language === 'ar' ? 'ج.م 0.00' : 'L.E. 0.00'}</div>
                                                    {cat === 'in_transition' ? (
                                                      <div className="text-[8px] font-bold text-cyan-600 uppercase tracking-tight">
                                                        {language === 'ar' ? 'في الطريق' : 'In Transition'} ({language === 'ar' ? 'ج.م' : 'L.E.'} {inTransitVal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                                                      </div>
                                                    ) : (
                                                      <div className="text-[8px] font-bold text-amber-600 uppercase tracking-tight">
                                                        {language === 'ar' ? 'لم يُطلب' : 'Not Ordered'} ({plainText(comp.status) || 'NEW'})
                                                      </div>
                                                    )}
                                                  </>
                                                )}
                                              </td>
                                            </tr>
                                          );
                                        })}
                                      </tbody>
                                    </table>
                                  </div>
                                ) : (
                                  <div className="ml-7 text-xs text-slate-400 italic py-2">
                                    {language === 'ar' ? 'لم يتم تحديد مكونات بعد (بانتظار دراسة المراجعة الفنية).' : 'No components defined yet (pending Technical Review study).'}
                                  </div>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* R36 batch B2 (GAP E3): supplier payment correction = a supplier refund linked to this payment (reason required) */}
      {supCorr && (
        <div data-testid="sup-correct-modal" className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[210] flex items-center justify-center p-4" dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-lg p-8 border border-slate-100">
            <h3 className="text-lg font-black text-slate-800 mb-1">{language === 'ar' ? 'تصحيح دفعة المورد' : 'Correct supplier payment'}</h3>
            <p className="text-[11px] font-bold text-slate-500 mb-4">
              {language === 'ar'
                ? `الدفعة: ${supCorr.pay.memo || supCorr.pay.id} - ${Number(supCorr.pay.amount).toLocaleString()} ج.م، غير المخصص منها ${Number(supCorr.pay.unallocatedAdvance).toLocaleString()} ج.م. يُسجل مرتجع من المورد مرتبط بهذه الدفعة بتاريخ اليوم.`
                : `Payment: ${supCorr.pay.memo || supCorr.pay.id} - ${Number(supCorr.pay.amount).toLocaleString()} L.E., unallocated ${Number(supCorr.pay.unallocatedAdvance).toLocaleString()} L.E. A supplier refund linked to this payment is recorded, dated today.`}
            </p>
            {supCorr.error && <div data-testid="sup-correct-error" className="mb-4 p-3 bg-rose-50 text-rose-600 rounded-xl text-xs font-bold border border-rose-100">{supCorr.error}</div>}
            <label className="text-[10px] font-black text-slate-500 uppercase">{language === 'ar' ? 'المبلغ المسترد من المورد' : 'Amount taken back from the supplier'}</label>
            <input data-testid="sup-correct-amount" type="number" value={supCorr.amount} onChange={e => setSupCorr({ ...supCorr, amount: e.target.value })} className="w-full p-3 border rounded-xl text-sm font-bold mb-3" />
            <label className="text-[10px] font-black text-slate-500 uppercase">{language === 'ar' ? 'السبب (إلزامي)' : 'Reason (required)'}</label>
            <div className="mb-3"><MoneyAccountSelect value={supCorr.moneyAccount !== undefined ? supCorr.moneyAccount : (supCorr.pay && supCorr.pay.moneyAccount) || ''} onChange={v => setSupCorr({ ...supCorr, moneyAccount: v })} direction="in" testId="sup-correct-money-account" /></div>
            <textarea data-testid="sup-correct-reason" value={supCorr.reason} onChange={e => setSupCorr({ ...supCorr, reason: e.target.value })} className="w-full p-3 border rounded-xl text-sm font-bold h-20 mb-4" />
            <div className="flex gap-3">
              <button data-testid="sup-correct-cancel" onClick={() => setSupCorr(null)} className="flex-1 py-3 rounded-xl text-[10px] font-black uppercase border bg-white text-slate-500">{language === 'ar' ? 'إلغاء' : 'Cancel'}</button>
              <button data-testid="sup-correct-confirm" disabled={supCorr.busy} onClick={submitSupCorr} className="flex-[2] py-3 rounded-xl text-[10px] font-black uppercase bg-rose-600 text-white disabled:opacity-50">{language === 'ar' ? 'تأكيد التصحيح' : 'Confirm correction'}</button>
            </div>
          </div>
        </div>
      )}
      {moveModal && (
        <AccountMoveModal mode={moveModal.mode} customers={customers || []} orders={orders || []} suppliers={suppliers || []} ledgerAccounts={config.settings.ledgerAccounts || []}
          walletCustomerId={moveModal.customerId} presetToOrderId={moveModal.orderId} onClose={() => setMoveModal(null)} onDone={() => fetchData()} />
      )}
      {decisionModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[100] flex items-center justify-center p-4">
          <div className={`bg-white rounded-[2.5rem] shadow-2xl w-full p-8 md:p-10 animate-in zoom-in-95 border border-slate-100 max-h-[92vh] overflow-y-auto ${decisionModal.type === 'payment' ? 'max-w-2xl' : 'max-w-lg'}`}>
            <div className="flex items-center gap-6 mb-8">
              <div className={`w-16 h-16 rounded-3xl flex items-center justify-center text-3xl shadow-inner ${
                decisionModal.type === 'payment' ? 'bg-emerald-50 text-emerald-600' :
                decisionModal.type === 'cancelInvoice' || decisionModal.type === 'cancelPayment' || decisionModal.type === 'revertToSourcing' ? 'bg-rose-50 text-rose-600' : 'bg-blue-50 text-blue-600'
                }`}>
                <i className={`fa-solid ${
                  decisionModal.type === 'billing' ? 'fa-file-invoice-dollar' :
                  decisionModal.type === 'payment' ? 'fa-receipt' :
                    decisionModal.type === 'marginRelease' ? 'fa-chart-line-down' :
                      decisionModal.type === 'cancelInvoice' ? 'fa-file-circle-xmark' :
                      decisionModal.type === 'correctInvoice' ? 'fa-file-pen' :
                        decisionModal.type === 'revertToSourcing' ? 'fa-rotate-left' : 'fa-shield-halved'
                  }`}></i>
              </div>
              <div>
                <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">
                  {decisionModal.type === 'payment' ? (t("finance.orders.receivePayment") || (language === 'ar' ? 'استلام دفعة' : "Receive Payment")) :
                    decisionModal.type === 'cancelInvoice' ? (language === 'ar' ? 'إلغاء الفاتورة الضريبية الرسمية' : 'Void Official Invoice') :
                    decisionModal.type === 'correctInvoice' ? (language === 'ar' ? 'تصحيح الفاتورة (إشعار دائن)' : 'Correct invoice (credit note)') :
                    decisionModal.type === 'cancelPayment' ? (language === 'ar' ? 'إلغاء الدفعة' : 'Void payment') :
                    decisionModal.type === 'revertToSourcing' ? (language === 'ar' ? 'إرجاع استراتيجي لمرحلة التوريد' : 'Strategic Lifecycle Revert') :
                    decisionModal.type === 'supplierBlacklist' ? (decisionModal.currentValue ? t("finance.entities.restoreVendor") : t("finance.entities.blacklistVendor")) :
                      decisionModal.type.replace(/([A-Z])/g, ' $1') + ' Task'}
                </h3>
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{language === 'ar' ? 'الهدف:' : 'Target:'} {decisionModal.entityName}</p>
              </div>
            </div>

            {errorMsg && <div data-testid="decision-error" className="mb-6 p-4 bg-rose-50 text-rose-600 rounded-2xl text-xs font-bold border border-rose-100 flex items-center gap-3 animate-pulse"><i className="fa-solid fa-circle-exclamation"></i>{errorMsg}</div>}

            {decisionModal.type === 'payment' ? (() => {
              const paymentOrder = orders.find(o => o.id === decisionModal.entityId);
              let grossSum = 0;
              ((paymentOrder?.items) || []).forEach(it => grossSum += (getItemEffectiveQty(it) * (it.pricePerUnit || 0) * (1 + ((it.taxPercent || 0) / 100))));
              const totalPaid = asList<any>(paymentOrder?.payments).reduce((s: number, p: any) => s + (isObj(p) ? numOf(p.amount) : 0), 0); // gap fix: entries that are not objects count for nothing; second gap fix: a text amount is never added as text
              const outstanding = Math.max(0, grossSum - totalPaid);
              const pCurr = paymentOrder ? getOrderCurrency(paymentOrder) : 'L.E.';
              const displayCurr = pCurr === 'L.E.' && language === 'ar' ? 'ج.م' : pCurr;
              // gap fix: rows of the payment entries that are objects, each with its STORED position (the receipt fallback number uses it)
              const prevRows: any[] = asList<any>(paymentOrder?.payments).map((p: any, idx: number) => ({ p, idx })).filter((r: any) => isObj(r.p));
              const prevPayments: any[] = prevRows.map((r: any) => r.p);
              const isFullySettled = outstanding <= 0.01;

              return (
                <div className="space-y-6">
                  {/* Order Context Details */}
                  {paymentOrder && (
                    <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 flex flex-col gap-2">
                      <div className="flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-black px-2 py-0.5 rounded bg-blue-100 text-blue-800 border border-blue-200">
                            {paymentOrder.internalOrderNumber}
                          </span>
                          {paymentOrder.customerReferenceNumber && (
                            <span className="font-mono text-[10px] text-slate-600 bg-white px-2 py-0.5 rounded border border-slate-200">
                              {language === 'ar' ? 'أمر شراء:' : 'PO:'} {paymentOrder.customerReferenceNumber}
                            </span>
                          )}
                        </div>
                        <span className={`text-[9px] font-black uppercase px-2.5 py-0.5 rounded-full border ${isFullySettled ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-amber-100 text-amber-800 border-amber-300'}`}>
                          {isFullySettled ? (language === 'ar' ? 'تمت التسوية بالكامل ✓' : 'Fully Settled ✓') : (language === 'ar' ? 'مستحق سداد' : 'Payment Due')}
                        </span>
                      </div>
                      <div className="text-sm font-black text-slate-800">
                        {paymentOrder.customerName}
                      </div>
                    </div>
                  )}

                  {/* Financial Metrics Cards */}
                  <div className="grid grid-cols-3 gap-3">
                    <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200">
                      <div className="text-[9px] font-black uppercase text-slate-400 tracking-wider">
                        {language === 'ar' ? 'الإجمالي الشامل' : 'Total Gross'}
                      </div>
                      <div className="text-sm font-black text-slate-800 mt-1 font-mono">
                        {grossSum.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="text-[8px] font-bold text-slate-400 mt-0.5">{displayCurr}</div>
                    </div>

                    <div className="p-3.5 bg-emerald-50/60 rounded-2xl border border-emerald-200/80">
                      <div className="text-[9px] font-black uppercase text-emerald-700 tracking-wider">
                        {language === 'ar' ? 'إجمالي المسدد' : 'Total Paid'}
                      </div>
                      <div className="text-sm font-black text-emerald-800 mt-1 font-mono">
                        {totalPaid.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className="text-[8px] font-bold text-emerald-600 mt-0.5">{displayCurr}</div>
                    </div>

                    <div className={`p-3.5 rounded-2xl border ${outstanding > 0 ? 'bg-amber-50/70 border-amber-200' : 'bg-slate-50 border-slate-200'}`}>
                      <div className={`text-[9px] font-black uppercase tracking-wider ${outstanding > 0 ? 'text-amber-800' : 'text-slate-400'}`}>
                        {language === 'ar' ? 'المتبقي المستحق' : 'Outstanding'}
                      </div>
                      <div className={`text-sm font-black mt-1 font-mono ${outstanding > 0 ? 'text-amber-900' : 'text-slate-700'}`}>
                        {outstanding.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                      <div className={`text-[8px] font-bold mt-0.5 ${outstanding > 0 ? 'text-amber-700' : 'text-slate-400'}`}>{displayCurr}</div>
                    </div>
                  </div>

                  {/* Previous Payments & Receipts List */}
                  {prevPayments.length > 0 && (
                    <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
                      <div className="px-4 py-2.5 bg-slate-100/80 border-b border-slate-200 flex justify-between items-center">
                        <span className="text-[10px] font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                          <i className="fa-solid fa-clock-rotate-left text-blue-600"></i>
                          <span>{t("finance.orders.paymentHistoryReceipts") || (language === 'ar' ? 'سجل المدفوعات والإيصالات' : "Payment History / Receipts")} ({prevPayments.length})</span>
                        </span>
                        <span className="text-[9px] text-slate-500 font-bold">
                          {t("finance.orders.regenerateReceiptHint") || (language === 'ar' ? 'انقر أدناه لإعادة إصدار إيصال PDF' : "Click below to regenerate receipt PDF")}
                        </span>
                      </div>
                      <div className="max-h-44 overflow-y-auto divide-y divide-slate-100">
                        {prevRows.map(({ p, idx: pIdx }: any) => {
                          const rcvNum = plainText(p.receiptNumber) || `RCV-${(paymentOrder?.internalOrderNumber || '').replace(/[^\w]/g, '').slice(-6)}-${String(pIdx + 1).padStart(2, '0')}`;
                          return (
                            <div key={pIdx} className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50/80 transition-colors">
                              <div className="flex flex-col">
                                <span className="font-mono text-xs font-black text-blue-700">{rcvNum}</span>
                                <span className="text-[9px] font-bold text-slate-400">
                                  {p.date ? new Date(p.date).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US') : 'N/A'} {plainText(p.memo) ? `• ${plainText(p.memo)}` : ''}
                                </span>
                                {/* R39: the cash box / bank the payment came into (a payment fully from the wallet moved no cash) */}
                                <span data-testid="payment-history-account" className="text-[9px] font-bold text-emerald-700">
                                  {(p as any).fromWallet ? (language === 'ar' ? 'من المحفظة (بدون نقدية)' : 'From the wallet (no cash)')
                                    : `${language === 'ar' ? 'مستلم في' : 'Received into'}: ${moneyAccountLabel(maListInnerR39 || [], (p as any).moneyAccount, language === 'ar')}`}
                                </span>
                              </div>
                              <div className="flex items-center gap-3">
                                <span className="font-black text-slate-800 text-xs font-mono">
                                  {(Number(p.amount) || 0).toLocaleString()} {displayCurr}
                                </span>
                                {paymentOrder && (
                                  <button
                                    type="button"
                                    disabled={isDownloadingReceipt}
                                    onClick={() => generateReceiptPDF(paymentOrder, p)}
                                    className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white rounded-lg text-[9px] font-black uppercase transition-all border border-blue-200 flex items-center gap-1 cursor-pointer"
                                    title={language === 'ar' ? "تحميل إيصال PDF لهذه الدفعة" : "Download PDF Receipt for this payment"}
                                  >
                                    {isDownloadingReceipt ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-file-pdf"></i>}
                                    <span>{t("finance.orders.generateReceipt") || (language === 'ar' ? 'إصدار إيصال' : "Generate Receipt")}</span>
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Customer Wallet Balance Credit (if available) */}
                  {paymentOrder && (() => {
                    // R38 B7 (row 27): the credit a pay-from-wallet can really use is the general wallet plus the project general
                    // wallet of this order's own project (the server draws the project money first, then general money, and books any
                    // rest as cash received). The customer's walletBalance / walletBalances from the server also hold the money
                    // already paid on its orders (this order included), so they are not credit. Until the Account Status rows are
                    // in, only the general wallet is offered.
                    // Dollar wallet fix (2026-12-03): the wallet figures are L.E. On an order in another currency the payment is
                    // typed in the order currency and the server takes amount x the order rate from the wallet, so the credit is shown
                    // and applied in the order currency (L.E. / rate, cut down to cents) next to its L.E. figure. Without a usable rate
                    // nothing is offered (the server would read the rate as 1); usdwfix: rate 1 on such an order counts as no rate.
                    // An L.E. order keeps every text and figure as before. (usdwfix: figures from paymentWalletView, shared with the
                    // save buttons' stale-tick check.)
                    const wv = paymentWalletView(paymentOrder)!;
                    const { projName, generalWallet, projectWallet, totalCustomerWallet, oc } = wv;
                    const tickNote = walletTickNote
                      ? <div data-testid="wallet-tick-cleared" className="text-[9px] text-rose-700 font-bold">{walletTickNote}</div>
                      : null;

                    // R46 fix round: the "money elsewhere" hint (and its move button) shows whenever the customer holds wallet money this
                    // window cannot use, also when some credit is usable here (before: only when the usable credit was 0)
                    const elsewhereBox = (Array.isArray(wv.elsewhere) && wv.elsewhere.length > 0) ? (() => {
                              const fmtE = (x: number) => x.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                              const ar = language === 'ar';
                              const parts = wv.elsewhere.map((w: any) => w.kind === 'project'
                                ? (ar ? `محفظة مشروع ${w.name}: ${fmtE(w.amount)} ج.م` : `project ${w.name} wallet: ${fmtE(w.amount)} L.E.`)
                                : (ar ? `عقد إطاري ${w.name}${w.project ? ` (مشروع ${w.project})` : ''}: ${fmtE(w.amount)} ج.م` : `blanket contract ${w.name}${w.project ? ` (project ${w.project})` : ''}: ${fmtE(w.amount)} L.E.`));
                              const hasProj = wv.elsewhere.some((w: any) => w.kind === 'project');
                              const hasBlanket = wv.elsewhere.some((w: any) => w.kind === 'blanket');
                              const why = ar
                                ? [hasProj ? 'أموال المشروع تُستخدم فقط في أوامر نفس المشروع' : '', hasBlanket ? 'أموال العقد الإطاري تبقى للعقد حتى تسويته من المالية' : ''].filter(Boolean).join('؛ ')
                                : [hasProj ? 'project money is used only on orders of that same project' : '', hasBlanket ? 'blanket contract money stays with its contract until finance settles it' : ''].filter(Boolean).join('; ');
                              return (
                                <div data-testid="wallet-credit-elsewhere" className="text-[10px] text-amber-700 font-bold">
                                  {ar
                                    ? `لدى العميل أموال في محافظ لا يمكن استخدامها لهذا الأمر: ${parts.join('؛ ')} (${why}).`
                                    : `The customer holds wallet money this order cannot use: ${parts.join('; ')} (${why}).`}
                                  {(() => { // R46: an explicit move by the user may bring the customer's own project money to this PO
                                    // R46 fix round (G2): the customer whose name is EXACTLY the order's (the one the server's move accepts)
                                    const exR46 = (customers || []).filter(c => c && typeof c.name === 'string' && c.name === paymentOrder.customerName);
                                    const cR46 = exR46.length === 1 ? exR46[0] : null;
                                    if (!cR46 || !hasProj) return null;
                                    return (
                                      <button type="button" data-testid="wallet-move-from-payment" onClick={() => { const oid = paymentOrder.id; setDecisionModal(null); setMoveModal({ mode: 'wallet', customerId: cR46.id, orderId: oid }); }}
                                        className="mt-1 block px-2 py-1 rounded-lg bg-blue-600 text-white text-[9px] font-black uppercase">
                                        {ar ? 'نقل أموال المحفظة إلى هذا الأمر' : 'Move wallet money to this PO'}
                                      </button>
                                    );
                                  })()}
                                </div>
                              );
                            })() : null;
                    // Wallet use (user order 2026-12-05): the wallet section stays in the window also when the customer has no wallet
                    // credit for this order (once the Account Status rows are in), so the user always finds it; nothing can be applied
                    // then (no tick). Money paid on orders is not wallet credit (R39), money of another project is not offered here.
                    if (totalCustomerWallet <= 0) {
                      if (!wv.loaded) return tickNote;
                      return (
                        <div data-testid="wallet-credit-none" className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center font-bold">
                            <i className="fa-solid fa-wallet"></i>
                          </div>
                          <div>
                            <div className="text-xs font-black text-slate-700">
                              {language === 'ar' ? 'محفظة العميل: لا يوجد رصيد متاح لهذا الأمر' : 'Customer wallet: no credit available for this order'}
                            </div>
                            <div className="text-[10px] text-slate-500 font-bold">
                              {language === 'ar'
                                ? `المحفظة العامة: 0${isRealProjectName(projName) ? ` + مشروع ${projName}: 0` : ''} ج.م. المبالغ المدفوعة على الأوامر تُحسب على أوامرها فقط ولا تُعد رصيد محفظة.`
                                : `General wallet: 0${isRealProjectName(projName) ? ` + project ${projName}: 0` : ''} L.E. Money paid on orders counts only on its own order and is not wallet credit.`}
                            </div>
                            {elsewhereBox}
                            {tickNote}
                          </div>
                        </div>
                      );
                    }

                    const leCurr = language === 'ar' ? 'ج.م' : 'L.E.';
                    const fmt2 = (x: number) => x.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                    const canApply = !oc.foreign || (oc.usable && oc.creditOC > 0);
                    const applicableCredit = oc.foreign ? oc.creditOC : totalCustomerWallet;
                    const typedAmt = parseFloat(paymentAmount) || 0;
                    // usdwfix O2: above the converted credit the figures are worked out the way the server books them (walletPayBooking)
                    const booking = oc.foreign && oc.usable && oc.rate && useCustomerWallet && typedAmt > oc.creditOC + 0.0000001
                      ? walletPayBooking(typedAmt, oc.creditLE, oc.rate) : null;
                    const restOC = booking ? booking.cashOC : 0;
                    const restLE = booking ? booking.cashLE : 0;
                    const leSuffix = oc.foreign ? ` ${leCurr}` : '';

                    return (
                      <div className="p-3.5 bg-emerald-50 rounded-2xl border border-emerald-200 flex items-center justify-between flex-wrap gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">
                            <i className="fa-solid fa-wallet"></i>
                          </div>
                          <div>
                            <div className="text-xs font-black text-emerald-900">
                              {language === 'ar' ? 'رصيد دائن متاح بمحفظة العميل' : 'Customer Wallet Credit Available'}
                            </div>
                            <div className="text-[10px] text-emerald-700 font-bold">
                              {!oc.foreign
                                ? <>{totalCustomerWallet.toLocaleString()} {displayCurr} {language === 'ar' ? 'متاح بالحساب' : 'available on account'}</>
                                : oc.usable
                                  ? (language === 'ar'
                                    ? `${fmt2(oc.creditOC)} ${displayCurr} (= ${fmt2(oc.creditLE)} ${leCurr} بسعر ${oc.rate}) متاح بالحساب`
                                    : `${fmt2(oc.creditOC)} ${displayCurr} (= ${fmt2(oc.creditLE)} ${leCurr} at rate ${oc.rate}) available on account`)
                                  : `${fmt2(oc.creditLE)} ${leCurr} ${language === 'ar' ? 'متاح بالحساب' : 'available on account'}`}
                            </div>
                            {oc.foreign && (
                              <div data-testid="wallet-credit-fx" className="text-[9px] text-amber-700 font-bold">
                                {!oc.usable && oc.rateProblem === 'placeholder'
                                  ? (language === 'ar'
                                    ? `سعر هذا الأمر بعملة ${displayCurr} هو 1 (القيمة الافتراضية، لم يُدخل سعر التحويل)، لذلك لا يمكن استخدام رصيد المحفظة (بالجنيه المصري) هنا. أدخل سعر التحويل للأمر (Conv.) أولاً.`
                                    : `This ${displayCurr} order still has the default rate 1 (no conversion rate entered), so the wallet (kept in L.E.) cannot be applied here. Enter the order's conversion rate (Conv.) first.`)
                                  : !oc.usable
                                  ? (language === 'ar'
                                    ? `لا يوجد سعر صرف لهذا الأمر بعملة ${displayCurr}، لذلك لا يمكن استخدام رصيد المحفظة (بالجنيه المصري) هنا. أدخل سعر الأمر أولاً.`
                                    : `This ${displayCurr} order has no exchange rate, so the wallet (kept in L.E.) cannot be applied here. Set the order rate first.`)
                                  : oc.creditOC <= 0
                                    ? (language === 'ar'
                                      ? `رصيد المحفظة أقل من 0.01 ${displayCurr} بسعر الأمر ${oc.rate}؛ لا يمكن استخدام شيء منه.`
                                      : `The wallet holds less than 0.01 ${displayCurr} at the order rate ${oc.rate}; nothing can be applied.`)
                                    : (language === 'ar'
                                      ? `رصيد المحفظة بالجنيه المصري؛ يُستخدم في هذا الأمر بسعر الأمر ${oc.rate} (1 ${displayCurr} = ${oc.rate} ${leCurr}).`
                                      : `Wallet money is kept in L.E.; on this ${displayCurr} order it is applied at the order rate ${oc.rate} (1 ${displayCurr} = ${oc.rate} L.E.).`)}
                              </div>
                            )}
                            {booking && restLE > 0 && (
                              <div data-testid="wallet-cash-rest" className="text-[9px] text-rose-700 font-bold">
                                {language === 'ar'
                                  ? `يمكن استخدام ${fmt2(booking.walletOC)} ${displayCurr} فقط (${fmt2(booking.walletLE)} ${leCurr}) من المحفظة. الباقي، نحو ${restOC >= 0.01 ? fmt2(restOC) : '< 0.01'} ${displayCurr} (${fmt2(restLE)} ${leCurr})، يُسجَّل كمبلغ نقدي مستلم.`
                                  : `Only ${fmt2(booking.walletOC)} ${displayCurr} (${fmt2(booking.walletLE)} L.E.) can come from the wallet. The rest, about ${restOC >= 0.01 ? fmt2(restOC) : '< 0.01'} ${displayCurr} (${fmt2(restLE)} L.E.), will be booked as cash received.`}
                              </div>
                            )}
                            {tickNote}
                            {elsewhereBox}
                            <div data-testid="wallet-credit-split" className="text-[9px] text-emerald-700/80 font-bold">
                              {projectWallet > 0 && isRealProjectName(projName)
                                ? (language === 'ar'
                                  ? `مشروع ${projName}: ${projectWallet.toLocaleString()}${leSuffix} (يُستخدم أولاً) + المحفظة العامة: ${generalWallet.toLocaleString()}${leSuffix}`
                                  : `Project ${projName}: ${projectWallet.toLocaleString()}${leSuffix} (used first) + general wallet: ${generalWallet.toLocaleString()}${leSuffix}`)
                                : (language === 'ar' ? `المحفظة العامة: ${generalWallet.toLocaleString()}${leSuffix}` : `General wallet: ${generalWallet.toLocaleString()}${leSuffix}`)}
                            </div>
                          </div>
                        </div>
                        {canApply && <label className="flex items-center gap-2 cursor-pointer bg-white px-3 py-1.5 rounded-xl border border-emerald-300 hover:border-emerald-400 transition-all shadow-xs">
                          <input
                            type="checkbox"
                            checked={useCustomerWallet}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setUseCustomerWallet(checked);
                              setWalletTickNote(null);
                              if (!checked) setWalletTickSnap(null);
                              if (checked) {
                                const maxApplicable = Math.min(outstanding, applicableCredit); // order currency (L.E. order: the L.E. credit as before)
                                setPaymentAmount(maxApplicable.toFixed(2));
                                setWalletTickSnap({ key: wv.key, foreign: oc.foreign, filled: maxApplicable.toFixed(2), credit: applicableCredit, full: wv.loaded }); // usdwfix, usdwfix2
                                // NC2b (ERP-PAYACCT-RCPT): the note names the wallets that give the money (the project wallet first, then the general
                                // wallet, as the server takes it); before it named only the project even when the general wallet gave all or part
                                const needLE = applicableCredit > 0 ? (maxApplicable / applicableCredit) * totalCustomerWallet : 0;
                                const fromProj = isRealProjectName(projName) ? Math.min(Math.max(0, projectWallet), needLE) : 0;
                                const fromGen = isRealProjectName(projName) && needLE - fromProj > 0.004;
                                const wName = !isRealProjectName(projName) ? null : fromProj > 0.004 ? (fromGen ? 'both' : 'project') : 'general';
                                const lblEn = wName === 'both' ? `${projName} + general wallet` : wName === 'general' ? 'general wallet' : (projName || 'Advance Prepayment');
                                const lblAr = wName === 'both' ? `${projName} + المحفظة العامة` : wName === 'general' ? 'المحفظة العامة' : (projName || 'دفعة مقدمة');
                                if (!comment) setComment(language === 'ar' ? `تسوية من رصيد محفظة العميل (${lblAr})` : `Settled from customer wallet credit (${lblEn})`);
                              }
                            }}
                            className="w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500"
                          />
                          <span className="text-[10px] font-black uppercase text-emerald-900">
                            {language === 'ar' ? 'استخدام من المحفظة' : 'Apply from Wallet'}
                          </span>
                        </label>}
                      </div>
                    );
                  })()}

                  {/* Receive New Payment Form */}
                  <div className="space-y-4 pt-2 border-t border-slate-100">
                    <div className="space-y-1.5">
                      <div className="flex justify-between items-center">
                        <label className="text-[10px] font-black text-slate-600 uppercase tracking-widest ml-1">
                          {t("finance.orders.receivePayment") || (language === 'ar' ? 'مبلغ الدفعة المستلمة' : "Receive Payment Amount")} ({displayCurr})
                        </label>
                        {outstanding > 0 && (
                          <button
                            type="button"
                            onClick={() => setPaymentAmount(outstanding.toFixed(2))}
                            className="text-[9px] font-black text-blue-600 hover:text-blue-800 uppercase tracking-wider hover:underline cursor-pointer"
                          >
                            {language === 'ar' ? `تعيين كامل الرصيد (${outstanding.toLocaleString()} ${displayCurr})` : `Set Full Balance (${outstanding.toLocaleString()} ${pCurr})`}
                          </button>
                        )}
                      </div>
                      <input
                        type="number" step="any" min="0" autoFocus
                        className="w-full p-3.5 border-2 rounded-2xl bg-slate-50 font-black text-xl outline-none focus:ring-4 focus:ring-emerald-50 focus:border-emerald-500 focus:bg-white transition-all font-mono"
                        placeholder="0.00"
                        value={paymentAmount} onChange={e => setPaymentAmount(e.target.value)}
                      />
                    </div>
                    {(() => {
                      // R39: a payment taken fully from the wallet moves no cash (no account asked); a part-wallet payment asks for the
                      // account of its cash part, named with its amount
                      const typedR = parseFloat(paymentAmount) || 0;
                      const cashR = paymentCashPart(paymentOrder, typedR, useCustomerWallet);
                      if (useCustomerWallet && typedR > 0 && cashR <= 0.004) return (
                        <div data-testid="payment-money-account-none" className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                          {language === 'ar' ? 'الدفعة مأخوذة بالكامل من المحفظة: لا تدخل نقدية، فلا يلزم اختيار خزينة أو بنك، ولا يتغير رصيد أي خزينة أو بنك ولا يُضاف قيد في دفتر الأستاذ (المبلغ سُجِّل عند استلامه أول مرة).' : 'Taken fully from the wallet: no cash comes in, so no cash box or bank is needed; no cash box or bank balance changes and no ledger row is added (the money was recorded when it first came in).'}
                        </div>
                      );
                      return (
                        <>
                          <MoneyAccountSelect value={payMoneyAccount} onChange={setPayMoneyAccount} direction="in" testId="payment-money-account" />
                          {useCustomerWallet && cashR > 0.004 && (
                            <div data-testid="payment-money-account-cashpart" className="text-[10px] font-bold text-amber-700">
                              {language === 'ar' ? `الجزء النقدي ${cashR.toLocaleString()} ${displayCurr} (فوق رصيد المحفظة): اختر الخزينة أو البنك الذي استلمه. هذا الجزء وحده يدخل الخزينة أو البنك ودفتر الأستاذ؛ جزء المحفظة لا يغيرهما.` : `Cash part ${cashR.toLocaleString()} ${displayCurr} (above the wallet credit): choose the cash box or bank it came into. Only this part goes into the cash box / bank and the ledger; the wallet part changes neither.`}
                            </div>
                          )}
                        </>
                      );
                    })()}

                    <div className="space-y-1.5">
                      <label className="text-[10px] font-black text-slate-600 uppercase tracking-widest ml-1">
                        {t("finance.orders.paymentMemo") || (language === 'ar' ? 'بيان / مرجع السداد' : "Payment Memo / Reference")}
                      </label>
                      <input
                        type="text"
                        placeholder={t("finance.ledger.whatIsThisFor") || (language === 'ar' ? 'مرجع تحويل بنكي، شيك #، إيصال نقدي...' : "Bank transfer ref, check #, cash receipt...")}
                        className="w-full p-3.5 border-2 rounded-2xl bg-slate-50 text-xs font-bold outline-none focus:ring-4 focus:ring-blue-50 focus:border-blue-500 focus:bg-white transition-all"
                        value={comment} onChange={e => setComment(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Action Buttons inside Payment Modal */}
                  <div className="mt-8 flex gap-2.5 flex-wrap items-center">
                    <button
                      type="button"
                      onClick={closeModals}
                      className="px-5 py-3.5 bg-slate-100 text-slate-500 hover:bg-slate-200 font-black rounded-2xl uppercase text-[10px] tracking-widest transition-all cursor-pointer"
                    >
                      {t("common.cancel") || (language === 'ar' ? 'إلغاء' : "Cancel")}
                    </button>

                    <div className="flex-1 flex gap-2 justify-end items-center flex-wrap">
                      {prevPayments.length > 0 && paymentOrder && (
                        <button
                          type="button"
                          disabled={isDownloadingReceipt}
                          onClick={() => generateReceiptPDF(paymentOrder, prevPayments[prevPayments.length - 1])}
                          className="px-4 py-3.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-black rounded-2xl uppercase text-[10px] tracking-wider transition-all flex items-center gap-1.5 cursor-pointer"
                          title={language === 'ar' ? "إصدار إيصال لأحدث دفعة" : "Generate receipt for latest payment"}
                        >
                          {isDownloadingReceipt ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-file-pdf"></i>}
                          <span>{t("finance.orders.latestReceipt") || (language === 'ar' ? 'أحدث إيصال' : "Latest Receipt")}</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleExecuteDecision}
                        disabled={isProcessing || isDownloadingReceipt || !paymentAmount || parseFloat(paymentAmount) <= 0}
                        className="px-4 py-3.5 bg-slate-800 hover:bg-slate-900 text-white font-black rounded-2xl uppercase text-[10px] tracking-wider transition-all disabled:opacity-40 flex items-center gap-1.5 cursor-pointer"
                        title={language === 'ar' ? "حفظ الدفعة دون تحميل إيصال PDF" : "Save payment without downloading PDF receipt"}
                      >
                        {isProcessing ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-check"></i>}
                        <span>{t("finance.orders.recordOnly") || (language === 'ar' ? 'تسجيل فقط' : "Record Only")}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleRecordAndGenerateReceipt}
                        disabled={isProcessing || isDownloadingReceipt || !paymentAmount || parseFloat(paymentAmount) <= 0}
                        className="py-3.5 px-6 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-2xl uppercase text-[10px] tracking-wider shadow-lg shadow-emerald-200 transition-all disabled:opacity-40 flex items-center justify-center gap-2 cursor-pointer"
                        title={language === 'ar' ? "تسجيل الدفعة وإصدار إيصال PDF الرسمي" : "Record payment and generate the official PDF receipt"}
                      >
                        {isProcessing || isDownloadingReceipt ? (
                          <i className="fa-solid fa-circle-notch fa-spin"></i>
                        ) : (
                          <i className="fa-solid fa-file-invoice-dollar text-sm"></i>
                        )}
                        <span>{t("finance.orders.generateReceipt") || (language === 'ar' ? 'إصدار إيصال' : "Generate Receipt")}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })() : (
              <>
                <div className="space-y-6">
                  {decisionModal.type === 'cancelInvoice' && (
                    <div className="p-4 bg-rose-50 rounded-2xl border border-rose-100 mb-2">
                      <p className="text-xs font-bold text-rose-800 leading-relaxed">
                        {language === 'ar' 
                          ? 'تنبيه حرج: سيؤدي إلغاء هذه الفاتورة إلى حذف رقم الفاتورة الضريبية وإرجاع الطلب إلى مرحلة إصدار الفاتورة. هذا الإجراء نهائي ويتم تسجيله لأغراض التدقيق.'
                          : 'Critical: Voiding this invoice will remove the Tax Invoice number and return the order to the Issue Invoice stage. This action is permanent and recorded for audit purposes.'}
                      </p>
                    </div>
                  )}
                  {decisionModal.type === 'correctInvoice' && (
                    <div className="p-4 bg-amber-50 rounded-2xl border border-amber-100 mb-2" data-testid="correct-invoice-dialog">
                      <p className="text-xs font-bold text-amber-800 leading-relaxed">
                        {language === 'ar'
                          ? 'سيصدر إشعار دائن يلغي الفاتورة الحالية، ثم تصدر فاتورة مصححة من بنود الطلب الحالية. حالة الطلب والمدفوعات والقيود لا تتغير. يتم تسجيل ذلك لأغراض التدقيق.'
                          : 'A credit note cancels the current invoice and a corrected invoice is issued from the order\'s current lines. The order status, payments and ledger do not change. Recorded for audit.'}
                      </p>
                    </div>
                  )}
                  {decisionModal.type === 'cancelPayment' && (
                    <div className="p-4 bg-rose-50 rounded-2xl border border-rose-100 mb-2 space-y-1" data-testid="void-payment-dialog" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                      <p className="text-xs font-black text-rose-900" data-testid="void-payment-target">
                        {language === 'ar' ? 'الدفعة:' : 'Payment:'} {plainText(decisionModal.extraData?.receiptNumber) || '-'} · {Number(decisionModal.extraData?.amount || 0).toLocaleString()} {decisionModal.extraData?.currency} · {decisionModal.extraData?.date ? new Date(decisionModal.extraData.date).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US') : ''}
                      </p>
                      <p className="text-xs font-bold text-rose-800 leading-relaxed">
                        {language === 'ar'
                          ? 'سيتم إلغاء هذه الدفعة: تُحذف من مدفوعات الطلب، وتُسجل في سجل الطلب مع السبب واسم المستخدم والوقت، وتظهر في حالة الحسابات كحركة منصرف بتاريخ اليوم. السبب إلزامي. بعد الإلغاء سجّل الدفعة الصحيحة إن لزم.'
                          : 'This payment will be voided: it leaves the order payments, the order log keeps the reason, the user and the time, and Account Status shows it as a dated "paid" movement today. A reason is required. Record the right payment afterwards if needed.'}
                      </p>
                    </div>
                  )}
                  {decisionModal.type === 'orderReject' && (
                    <div className="p-4 bg-rose-50 rounded-2xl border border-rose-100 mb-2 space-y-2">
                      <p className="text-xs font-bold text-rose-800 leading-relaxed">
                        {language === 'ar' ? 'تحذير: سيؤدي رفض هذا الطلب إلى تعيين حالته كـ مرفوض.' : 'Warning: Rejecting this order will mark it as REJECTED.'}
                      </p>
                      <p className="text-xs font-bold text-rose-900 leading-relaxed bg-rose-100/60 p-2.5 rounded-xl border border-rose-200">
                        <i className="fa-solid fa-boxes-stacked mr-1.5 text-rose-700"></i>
                        {t('finance.orders.stockReleaseNotice', language === 'ar' ? 'تنبيه: البنود المستلمة (مكونات أو منتجات مخزنية) ستفقد حجز العميل وتُنقل إلى المخزون العام.' : 'Notice: Received items (components or product stock) will lose customer reservation and be moved to general component stock.')}
                      </p>
                    </div>
                  )}
                  {decisionModal.type === 'revertToSourcing' && (
                    <div className="p-4 bg-amber-50 rounded-2xl border border-amber-100 mb-2 space-y-2">
                      <p className="text-xs font-bold text-amber-800 leading-relaxed">
                        {language === 'ar'
                          ? 'تحذير: سيؤدي هذا الإجراء إلى إلغاء الفاتورة الحالية وإرجاع الطلب إلى المشتريات، وستتم إعادة تعيين المكونات لحالة "تم إرسال طلب عروض الأسعار" لإعادة الترسية.'
                          : 'Warning: This action will void the existing invoice and return the order to Procurement. Components will be reset to "RFP Sent" status to allow re-awarding.'}
                      </p>
                      <p className="text-xs font-bold text-amber-900 leading-relaxed bg-amber-100/60 p-2.5 rounded-xl border border-amber-200">
                        <i className="fa-solid fa-boxes-stacked mr-1.5 text-amber-700"></i>
                        {t('finance.orders.stockReleaseNotice', language === 'ar' ? 'تنبيه: البنود المستلمة (مكونات أو منتجات مخزنية) ستفقد حجز العميل وتُنقل إلى المخزون العام.' : 'Notice: Received items (components or product stock) will lose customer reservation and be moved to general component stock.')}
                      </p>
                    </div>
                  )}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">{decisionModal.type === 'cancelPayment' || decisionModal.type === 'cancelInvoice' ? (language === 'ar' ? 'سبب الإلغاء (إلزامي)' : 'Reason for the void (required)') : decisionModal.type === 'correctInvoice' ? (language === 'ar' ? 'سبب التصحيح (إلزامي)' : 'Reason for the correction (required)') : !['payment', 'billing'].includes(decisionModal.type) ? (language === 'ar' ? 'السبب (إلزامي)' : 'Reason (required)') : (t("finance.orders.paymentMemo") || (language === 'ar' ? 'بيان / مرجع السداد' : "Payment Memo / Reference"))}</label>
                    <textarea data-testid="decision-comment"
                      placeholder={t("finance.ledger.whatIsThisFor") || (language === 'ar' ? 'البيان / الغرض...' : "What is this for?")}
                      className="w-full p-4 border rounded-2xl bg-slate-50 text-sm font-bold outline-none focus:ring-4 focus:ring-blue-50 focus:bg-white h-24"
                      value={comment} onChange={e => setComment(e.target.value)}
                    />
                  </div>
                </div>

                <div className="mt-10 flex gap-3">
                  <button onClick={closeModals} className="flex-1 py-4 bg-slate-100 text-slate-500 font-black rounded-2xl uppercase text-[10px] tracking-widest hover:bg-slate-200">{t("common.cancel") || (language === 'ar' ? 'إلغاء' : "Cancel")}</button>
                  <button
                    onClick={handleExecuteDecision} disabled={isProcessing}
                    data-testid="decision-confirm"
                    className={`flex-[2] py-4 rounded-2xl font-black text-[10px] uppercase shadow-xl transition-all flex items-center justify-center gap-2 ${decisionModal.type === 'cancelInvoice' || decisionModal.type === 'cancelPayment' ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-rose-100' :
                      decisionModal.type === 'revertToSourcing' ? 'bg-amber-600 hover:bg-amber-700 text-white shadow-amber-100' :
                        'bg-slate-900 text-white hover:bg-black'
                      }`}
                  >
                    {isProcessing ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-check-double"></i>}
                    {decisionModal.type === 'cancelInvoice' ? (t('finance.orders.cancelInvoice') || (language === 'ar' ? 'إلغاء الفاتورة' : 'Cancel Invoice')) :
                      decisionModal.type === 'cancelPayment' ? (language === 'ar' ? 'تأكيد إلغاء الدفعة' : 'Confirm void') :
                      decisionModal.type === 'correctInvoice' ? (language === 'ar' ? 'تصحيح الفاتورة' : 'Correct invoice') :
                      decisionModal.type === 'revertToSourcing' ? (t('finance.orders.revertToSourcing') || (language === 'ar' ? 'إرجاع للتوريد' : 'Revert to Sourcing')) : (t('finance.orders.authActions') || (language === 'ar' ? 'اعتماد' : 'Authorize'))}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {stmtTarget && (
        <StatementModal kind={stmtTarget.kind} id={stmtTarget.id} name={stmtTarget.name} onClose={() => setStmtTarget(null)} companyName={config.settings.companyName} printedBy={currentUser?.username} />
      )}

      {/* Payment History / Receipts Modal */}
      {
        viewPaymentsOrder && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[110] flex items-center justify-center p-4">
            <div className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-2xl p-10 animate-in zoom-in-95 border border-slate-100 flex flex-col max-h-[90vh]">
              <div className="flex justify-between items-start mb-8">
                <div className="flex items-center gap-6">
                  <div className="w-16 h-16 rounded-3xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-3xl shadow-inner">
                    <i className="fa-solid fa-receipt"></i>
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">{t("finance.orders.previousPayments") || (language === 'ar' ? 'المدفوعات السابقة' : 'Previous Payments')}</h3>
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">{language === 'ar' ? 'الطلب:' : 'Order:'} {viewPaymentsOrder.internalOrderNumber}</p>
                  </div>
                </div>
                <button onClick={() => setViewPaymentsOrder(null)} className="w-10 h-10 rounded-full bg-slate-100 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-all flex items-center justify-center">
                  <i className="fa-solid fa-xmark"></i>
                </button>
              </div>

              <div className="flex-1 overflow-y-auto pr-2 custom-scrollbar">
                <table className="w-full text-start" dir={language === 'ar' ? 'rtl' : 'ltr'}>
                  <thead className="sticky top-0 bg-white z-10 text-[10px] font-black uppercase text-slate-400 tracking-widest border-b border-slate-100">
                    <tr>
                      <SortTh sorter={fs} table="prevPayments" col="receipt" className="px-4 py-4">{t("finance.ledger.receipt") || (language === 'ar' ? 'الإيصال' : 'Receipt')} #</SortTh>
                      <SortTh sorter={fs} table="prevPayments" col="date" className="px-4 py-4">{t("common.date") || (language === 'ar' ? 'التاريخ' : "Date")}</SortTh>
                      <SortTh sorter={fs} table="prevPayments" col="amount" className="px-4 py-4">{t("common.amount") || (language === 'ar' ? 'المبلغ' : "Amount")}</SortTh>
                      <th className="px-4 py-4 text-end">{t("finance.orders.authActions") || (language === 'ar' ? 'الإجراء' : "Auth Actions")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {/* v1.0001244: rows keep their original position (idx) for the running paid total and the receipt number, then are sorted */}
                    {fs.sort('prevPayments', asList<any>(viewPaymentsOrder.payments).map((p, idx) => ({ p, idx })).filter(r => isObj(r.p)), { // gap fix: stored index kept
                      receipt: (r: any) => plainText(r.p.receiptNumber) || `RCV-${(viewPaymentsOrder.internalOrderNumber || '').replace(/[^\w]/g, '').slice(-6)}-${String(r.idx + 1).padStart(2, '0')}`, date: (r: any) => asDate(r.p.date), amount: (r: any) => numOf(r.p.amount),
                    }).map(({ p, idx }) => {
                      const totalPaidAtThisPoint = asList<any>(viewPaymentsOrder.payments).slice(0, idx + 1).reduce((s, pay) => s + (isObj(pay) ? numOf(pay.amount) : 0), 0) || 0; // second gap fix H1: a missing or text amount reads as the money helpers read it
                      let grossSum = 0;
                      viewPaymentsOrder.items.forEach(it => grossSum += (getItemEffectiveQty(it) * it.pricePerUnit * (1 + (it.taxPercent / 100))));
                      const isClosingPayment = totalPaidAtThisPoint >= grossSum;
                      const orderCurr = getOrderCurrency(viewPaymentsOrder);
                      const displayCurr = orderCurr === 'L.E.' && language === 'ar' ? 'ج.م' : orderCurr;

                      return (
                        <tr key={idx} className="hover:bg-slate-50 transition-colors">
                          <td className="px-4 py-5 font-mono text-xs font-black text-blue-600 uppercase">{plainText(p.receiptNumber) || `RCV-${(viewPaymentsOrder.internalOrderNumber || '').replace(/[^\w]/g, '').slice(-6)}-${String(idx + 1).padStart(2, '0')}-${Date.now().toString().slice(-4)}`}</td>
                          <td className="px-4 py-5 font-bold text-slate-500 text-xs">{new Date(p.date).toLocaleDateString(language === 'ar' ? 'ar-EG' : 'en-US')}</td>
                          <td className="px-4 py-5 font-black text-slate-800">{numOf(p.amount).toLocaleString()} {displayCurr}</td>
                          <td className="px-4 py-5 text-end">
                            <button
                              onClick={() => {
                                generateReceiptPDF(viewPaymentsOrder, p);
                              }}
                              disabled={isDownloadingReceipt}
                              className="px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-[10px] uppercase shadow-sm inline-flex items-center gap-1.5 transition-all cursor-pointer"
                              title={t("finance.orders.generateReceipt") || (language === 'ar' ? 'إصدار إيصال' : "Generate Receipt")}
                            >
                              {isDownloadingReceipt ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-file-pdf"></i>}
                              <span>{t("finance.orders.generateReceipt") || (language === 'ar' ? 'إصدار إيصال' : "Generate Receipt")}</span>
                            </button>
                            {/* R36 item E2 (finance user request 2026-11-28): void a payment from its row. The button opens the existing
                                cancel-payment action (finance, reason required; the server keeps order.voidedPayments and the order log).
                                Only the payment roles see it (finance, management, admin: the server gate of cancel-payment). */}
                            {canVoidPayments && (
                              <button
                                data-testid={`void-payment-${idx}`}
                                onClick={() => {
                                  const rc = plainText(p.receiptNumber) || `#${idx + 1}`;
                                  setViewPaymentsOrder(null);
                                  setDecisionModal({ type: 'cancelPayment', entityId: viewPaymentsOrder.id, entityName: `${viewPaymentsOrder.internalOrderNumber} / ${rc}`, extraData: { index: idx, receiptNumber: p.receiptNumber || '', amount: p.amount, currency: displayCurr, date: p.date, transfer: Boolean((p as any).transfer) } });
                                }}
                                className="ms-2 px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-black text-[10px] uppercase shadow-sm inline-flex items-center gap-1.5 transition-all cursor-pointer"
                                title={language === 'ar' ? 'إلغاء هذه الدفعة مع ذكر السبب' : 'Void this payment (a reason is required)'}
                              >
                                <i className="fa-solid fa-ban"></i>
                                <span>{language === 'ar' ? 'إلغاء الدفعة' : 'Void payment'}</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="mt-8 pt-8 border-t border-slate-100 flex justify-between items-center text-[10px] font-black uppercase tracking-widest text-slate-400">
                <div className="flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                  {language === 'ar' ? 'إجمالي المقبوضات:' : 'Total Received:'} {asList<any>(viewPaymentsOrder.payments).reduce((s, p) => s + (isObj(p) ? numOf(p.amount) : 0), 0).toLocaleString()} {getOrderCurrency(viewPaymentsOrder) === 'L.E.' && language === 'ar' ? 'ج.م' : getOrderCurrency(viewPaymentsOrder)}
                </div>
                <button onClick={() => setViewPaymentsOrder(null)} className="px-8 py-3 bg-slate-900 text-white rounded-xl hover:bg-black transition-all">{t("common.close") || (language === 'ar' ? 'إغلاق' : "Close")}</button>
              </div>
            </div>
          </div>
        )
      }

      {/* Settle Blanket Contract Modal */}
      {settleModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[120] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-lg p-10 animate-in zoom-in-95 border border-slate-100">
            <div className="flex items-center gap-6 mb-8">
              <div className="w-16 h-16 rounded-3xl bg-teal-50 text-teal-600 flex items-center justify-center text-3xl shadow-inner">
                <i className="fa-solid fa-scale-balanced"></i>
              </div>
              <div>
                <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">
                  {language === 'ar' ? 'تسوية العقد الإطاري' : 'Settle Blanket Contract'}
                </h3>
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                  {language === 'ar' ? 'العقد:' : 'Contract:'} {settleModal.contract.internalOrderNumber}
                </p>
              </div>
            </div>

            {contractMsg && <div className="mb-6 p-4 bg-rose-50 text-rose-600 rounded-2xl text-xs font-bold border border-rose-100 flex items-center gap-3"><i className="fa-solid fa-circle-exclamation"></i>{contractMsg}</div>}

            <div className="space-y-6">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">
                  {language === 'ar' ? 'معرف الطلب المراد تسويته / الرقم الداخلي' : 'Settling Order ID / Internal Number'}
                </label>
                <input
                  type="text" autoFocus
                  className="w-full p-4 border rounded-2xl bg-slate-50 font-black text-lg outline-none focus:ring-4 focus:ring-teal-50 focus:bg-white"
                  placeholder={language === 'ar' ? 'مثال: INT-2024-0001 أو معرف سجل الطلب' : 'e.g. INT-2024-0001 or order record ID'}
                  value={settleOrderId} onChange={e => setSettleOrderId(e.target.value)}
                />
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">
                  {language === 'ar' ? 'ذكر طلب التسوية لا يحصر الإجراء فيه: الإجراء يغلق العقد الإطاري كاملًا ويسوّي كل طلبات السحب التابعة له (يحتفظ كل طلب سحب بحالته)، ولا يمكن تعديل كمياتها بعد ذلك.' : 'Naming a settling order does not limit the action: it closes the whole blanket contract and settles all its call-offs (each call-off keeps its own status); their quantities cannot change afterwards.'}
                </p>
                {/* R38 B11 (row 44): what the close does with the money, before the finance user confirms (R27 / R30) */}
                <p data-testid="settle-money-note" className="text-[10px] font-bold text-slate-500 ml-1 mt-2">
                  {language === 'ar'
                    ? 'المدفوع فوق القيمة الإجمالية لكميات طلبات السحب (الكمية المطلوبة أو المعدَّلة × السعر، شاملة الضريبة) يُضاف إلى المحفظة العامة للعميل. إذا كان المدفوع أقل، لا تتحرك أي أموال ويبقى الفرق في حسابات العملاء المدينة.'
                    : 'Payments above the called-off gross value (ordered or altered quantities of the call-offs x price, VAT included) go to the customer general wallet. If less was paid, no money moves: the open amount stays in Accounts Receivable.'}
                </p>
              </div>
            </div>

            <div className="mt-10 flex gap-3">
              <button onClick={() => { setSettleModal(null); setContractMsg(null); }} className="flex-1 py-4 bg-slate-100 text-slate-500 font-black rounded-2xl uppercase text-[10px] tracking-widest hover:bg-slate-200">{t("common.cancel") || (language === 'ar' ? 'إلغاء' : "Cancel")}</button>
              <button
                onClick={handleSettleBlanket}
                className="flex-[2] py-4 bg-teal-600 hover:bg-teal-700 text-white rounded-2xl font-black text-[10px] uppercase shadow-xl flex items-center justify-center gap-2 transition-all"
              >
                <i className="fa-solid fa-check-double"></i>
                {language === 'ar' ? 'تسوية العقد' : 'Settle Contract'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Financial Request Modal for Blanket Contracts */}
      {finReqModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[120] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-lg p-10 animate-in zoom-in-95 border border-slate-100">
            <div className="flex items-center gap-6 mb-8">
              <div className="w-16 h-16 rounded-3xl bg-slate-900 text-white flex items-center justify-center text-3xl shadow-inner">
                <i className="fa-solid fa-file-invoice-dollar"></i>
              </div>
              <div>
                <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">
                  {language === 'ar' ? 'طلب مالي' : 'Financial Request'}
                </h3>
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                  {language === 'ar' ? 'العقد:' : 'Contract:'} {finReqModal.contract.internalOrderNumber}
                </p>
              </div>
            </div>

            {contractMsg && <div className="mb-6 p-4 bg-rose-50 text-rose-600 rounded-2xl text-xs font-bold border border-rose-100 flex items-center gap-3"><i className="fa-solid fa-circle-exclamation"></i>{contractMsg}</div>}

            <div className="space-y-6">
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">
                  {language === 'ar' ? 'المبلغ المطلوب (اختياري)' : 'Requested Amount (Optional)'}
                </label>
                <input
                  type="number" step="any"
                  className="w-full p-4 border rounded-2xl bg-slate-50 font-black text-lg outline-none focus:ring-4 focus:ring-blue-50 focus:bg-white"
                  placeholder="0.00"
                  value={finReqAmount} onChange={e => setFinReqAmount(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">
                  {language === 'ar' ? 'ربط طلب التسوية (اختياري)' : 'Link Settling Order (Optional)'}
                </label>
                <input
                  type="text"
                  className="w-full p-4 border rounded-2xl bg-slate-50 text-sm font-bold outline-none focus:ring-4 focus:ring-blue-50 focus:bg-white"
                  placeholder={language === 'ar' ? 'معرف طلب التسوية أو رقمه الداخلي' : 'Settling order ID or internal number'}
                  value={finReqTarget} onChange={e => setFinReqTarget(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">
                  {language === 'ar' ? 'البيان / الغرض' : 'Memo / Purpose'}
                </label>
                <textarea
                  className="w-full p-4 border rounded-2xl bg-slate-50 text-sm font-bold outline-none focus:ring-4 focus:ring-blue-50 focus:bg-white h-24"
                  placeholder={language === 'ar' ? 'وصف الطلب المالي...' : 'Describe the financial request...'}
                  value={finReqMemo} onChange={e => setFinReqMemo(e.target.value)}
                />
              </div>
            </div>

            <div className="mt-10 flex gap-3">
              <button onClick={() => { setFinReqModal(null); setContractMsg(null); }} className="flex-1 py-4 bg-slate-100 text-slate-500 font-black rounded-2xl uppercase text-[10px] tracking-widest hover:bg-slate-200">{t("common.cancel") || (language === 'ar' ? 'إلغاء' : "Cancel")}</button>
              <button
                onClick={handleFinancialRequest}
                className="flex-[2] py-4 bg-slate-900 hover:bg-black text-white rounded-2xl font-black text-[10px] uppercase shadow-xl flex items-center justify-center gap-2 transition-all"
              >
                <i className="fa-solid fa-file-arrow-down"></i>
                {language === 'ar' ? 'تسجيل الطلب المالي' : 'Log Financial Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interactive Spreadsheet Viewer Modal */}
      {costSheetModalData && (() => {
        let sheetNames: string[] = [];
        let sheetData: any[][] = [];
        let parseError: string | null = null;

        try {
          const raw = costSheetModalData.fileData.includes(',')
            ? costSheetModalData.fileData.split(',')[1]
            : costSheetModalData.fileData;
          const wb = XLSX.read(raw, { type: 'base64' });
          sheetNames = wb.SheetNames || [];
          const activeIndex = Math.min(costSheetActiveSheetIndex, Math.max(0, sheetNames.length - 1));
          const activeName = sheetNames[activeIndex];
          if (activeName && wb.Sheets[activeName]) {
            sheetData = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[activeName], { header: 1, defval: '' });
          }
        } catch (err: any) {
          parseError = err?.message || (language === 'ar' ? 'فشل تحليل ملف جدول البيانات.' : 'Failed to parse spreadsheet file.');
        }

        return (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[70] flex items-center justify-center p-4 animate-fadeIn">
            <div className="bg-white w-full max-w-6xl max-h-[90vh] rounded-[2.5rem] shadow-2xl border border-slate-200 flex flex-col overflow-hidden animate-scaleUp">
              {/* Header */}
              <div className="px-8 py-6 bg-slate-900 text-white flex items-center justify-between border-b border-white/10 shrink-0">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-xl border border-emerald-500/30">
                    <i className="fa-solid fa-file-excel"></i>
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-lg font-black tracking-tight">{costSheetModalData.fileName}</h3>
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-black uppercase tracking-wider border border-emerald-500/30">
                        {language === 'ar' ? 'مستعرض جدول البيانات' : 'Spreadsheet Viewer'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 font-medium mt-0.5">
                      {costSheetModalData.orderTitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => downloadCostSheetFile(costSheetModalData.fileData, costSheetModalData.fileName)}
                    className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-black uppercase tracking-wider transition-all flex items-center gap-2 shadow-lg shadow-emerald-900/20"
                    title={language === 'ar' ? "تحميل ملف Excel" : "Download Excel file"}
                  >
                    <i className="fa-solid fa-download"></i>
                    <span>{language === 'ar' ? 'تحميل' : 'Download'}</span>
                  </button>
                  <button
                    onClick={() => {
                      setCostSheetModalData(null);
                      setCostSheetActiveSheetIndex(0);
                    }}
                    className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white flex items-center justify-center transition-all"
                    title={language === 'ar' ? "إغلاق" : "Close"}
                  >
                    <i className="fa-solid fa-xmark text-lg"></i>
                  </button>
                </div>
              </div>

              {/* Sheet Tabs if multiple sheets */}
              {sheetNames.length > 1 && (
                <div className="px-8 py-2.5 bg-slate-100 border-b border-slate-200 flex items-center gap-2 overflow-x-auto shrink-0">
                  <span className="text-[10px] font-black uppercase text-slate-400 tracking-wider mr-2">
                    {language === 'ar' ? 'أوراق العمل:' : 'Sheets:'}
                  </span>
                  {sheetNames.map((name, idx) => {
                    const isActive = idx === costSheetActiveSheetIndex;
                    return (
                      <button
                        key={name}
                        onClick={() => setCostSheetActiveSheetIndex(idx)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-black uppercase tracking-wide transition-all ${
                          isActive
                            ? 'bg-blue-600 text-white shadow-xs'
                            : 'bg-white text-slate-600 hover:bg-slate-200 border border-slate-300/60'
                        }`}
                      >
                        {name}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Spreadsheet Content */}
              <div className="flex-1 overflow-auto p-6 bg-slate-50 min-h-[300px]">
                {parseError ? (
                  <div className="h-full flex flex-col items-center justify-center p-12 text-center">
                    <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-500 flex items-center justify-center text-2xl mb-4 border border-rose-200">
                      <i className="fa-solid fa-triangle-exclamation"></i>
                    </div>
                    <div className="text-sm font-black uppercase text-slate-800 tracking-wider">
                      {language === 'ar' ? 'فشل تحميل جدول البيانات' : 'Failed to Load Spreadsheet'}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 max-w-md">{parseError}</div>
                  </div>
                ) : sheetData.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center p-12 text-center">
                    <div className="w-16 h-16 rounded-3xl bg-slate-100 text-slate-400 flex items-center justify-center text-2xl mb-4">
                      <i className="fa-solid fa-table-cells-large"></i>
                    </div>
                    <div className="text-sm font-black uppercase text-slate-700 tracking-wider">
                      {language === 'ar' ? 'ورقة العمل فارغة' : 'Sheet is Empty'}
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      {language === 'ar' ? 'لا تحتوي ورقة العمل هذه على أي صفوف أو أعمدة مرئية.' : 'This sheet contains no visible rows or columns.'}
                    </div>
                  </div>
                ) : (
                  <div className="border border-slate-300 rounded-2xl overflow-hidden bg-white shadow-xs">
                    <div className="overflow-x-auto max-h-[60vh]">
                      <table className="w-full text-left border-collapse font-sans text-xs">
                        <tbody>
                          {sheetData.map((row, rIdx) => {
                            const isHeaderRow = rIdx === 0;
                            return (
                              <tr
                                key={rIdx}
                                className={`border-b border-slate-200 transition-colors ${
                                  isHeaderRow
                                    ? 'bg-slate-900 text-white font-black sticky top-0 shadow-xs z-10'
                                    : rIdx % 2 === 0
                                      ? 'bg-white hover:bg-blue-50/40'
                                      : 'bg-slate-50/70 hover:bg-blue-50/40'
                                }`}
                              >
                                <td className={`px-3 py-2 text-center text-[10px] font-mono border-r select-none ${
                                  isHeaderRow ? 'bg-slate-950 text-slate-400 border-slate-800' : 'bg-slate-100 text-slate-400 border-slate-200 font-bold'
                                }`}>
                                  {rIdx + 1}
                                </td>
                                {Array.isArray(row) && row.map((cell, cIdx) => (
                                  <td
                                    key={cIdx}
                                    className={`px-3 py-2 border-r border-slate-200 text-slate-800 whitespace-nowrap ${
                                      isHeaderRow ? 'text-white font-black tracking-wider border-slate-800' : ''
                                    }`}
                                  >
                                    {cell !== null && cell !== undefined ? String(cell) : ''}
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="px-8 py-4 bg-white border-t border-slate-200 flex items-center justify-between shrink-0">
                <div className="text-xs font-bold text-slate-400 flex items-center gap-2">
                  <i className="fa-solid fa-info-circle text-blue-500"></i>
                  <span>{language === 'ar' ? `عرض ${sheetData.length} صف` : `Showing ${sheetData.length} row(s)`}</span>
                </div>
                <button
                  onClick={() => {
                    setCostSheetModalData(null);
                    setCostSheetActiveSheetIndex(0);
                  }}
                  className="px-6 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-black rounded-xl uppercase text-xs tracking-wider transition-all"
                >
                  {language === 'ar' ? 'إغلاق' : 'Close'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Customer Advance Prepayment Modal */}
      {advanceModalCustomer && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[100] flex items-center justify-center p-4">
          <div className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-lg p-8 md:p-10 animate-in zoom-in-95 border border-slate-100 space-y-6">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-2xl shadow-inner">
                <i className="fa-solid fa-hand-holding-dollar"></i>
              </div>
              <div>
                <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">
                  {language === 'ar' ? 'تسجيل دفعة مقدمة من العميل' : 'Record Customer Advance'}
                </h3>
                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                  {language === 'ar' ? `إيداع دفعة غير مكتسبة بحساب ${advanceModalCustomer.name}` : `Deposit unearned prepayment to ${advanceModalCustomer.name}`}
                </p>
              </div>
            </div>

            <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 text-xs">
              <div className="flex justify-between items-center text-slate-600 mb-1">
                <span>{language === 'ar' ? 'العميل:' : 'Customer:'}</span>
                <span className="font-black text-slate-800">{advanceModalCustomer.name}</span>
              </div>
              <div className="flex justify-between items-center text-slate-600">
                <span>{language === 'ar' ? 'رصيد المحفظة الحالي:' : 'Current Wallet Balance:'}</span>
                <span className="font-mono font-bold text-emerald-700">
                  {/* R39 gap fix (sweep): the customer's credit of the model (general + project + blanket PO wallets), not the company
                      wallet total that also holds the money paid on its normal orders */}
                  {customerCreditTotal(liveWalletIdx, (customers.find(c => c.id === advanceModalCustomer.id) || advanceModalCustomer) as any, orders, supplierPayments).toLocaleString()} {language === 'ar' ? 'ج.م' : 'L.E.'}
                </span>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 block">
                  {language === 'ar' ? 'مبلغ الإيداع (ج.م)' : 'Deposit Amount (L.E.)'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  autoFocus
                  placeholder="0.00"
                  className="w-full p-3.5 border-2 rounded-2xl bg-slate-50 font-black text-xl outline-none focus:ring-4 focus:ring-emerald-50 focus:border-emerald-500 focus:bg-white transition-all font-mono"
                  value={advanceAmount}
                  onChange={e => setAdvanceAmount(e.target.value)}
                />
              </div>

              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 block">
                  {language === 'ar' ? 'تاريخ الدفعة' : 'Payment Date'}
                </label>
                <input
                  type="date"
                  className="w-full p-3.5 border-2 border-slate-200 rounded-2xl text-xs font-bold outline-none focus:border-emerald-500 transition-all"
                  value={advanceDate}
                  onChange={e => setAdvanceDate(e.target.value)}
                />
              </div>

              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 block">
                  {language === 'ar' ? 'مرجع السداد / البيان' : 'Payment Reference / Memo'}
                </label>
                <input
                  type="text"
                  placeholder={language === 'ar' ? 'مثال: تحويل بنكي مرجع #12345، شيك #...' : 'e.g. Bank transfer ref #12345, check #...'}
                  className="w-full p-3.5 border-2 border-slate-200 rounded-2xl text-xs font-bold outline-none focus:border-emerald-500 transition-all"
                  value={advanceMemo}
                  onChange={e => setAdvanceMemo(e.target.value)}
                />
              </div>
              <MoneyAccountSelect value={advanceMoneyAccount} onChange={setAdvanceMoneyAccount} direction="in" testId="advance-money-account" />

              <div>
                <label className="text-[10px] font-black uppercase tracking-widest text-slate-400 mb-1 block">
                  {language === 'ar' ? 'تخصيص لمشروع (اختياري)' : 'Project Allocation (Optional)'}
                </label>
                <input
                  type="text"
                  placeholder={language === 'ar' ? 'اتركه فارغاً لدفعة عامة / طلبات مستقبلية' : 'Leave empty for general advance / future orders'}
                  className="w-full p-3.5 border-2 border-slate-200 rounded-2xl text-xs font-bold outline-none focus:border-emerald-500 transition-all"
                  value={advanceProject}
                  onChange={e => setAdvanceProject(e.target.value)}
                />
              </div>
            </div>

            <div className="flex gap-3 justify-end pt-2">
              <button
                type="button"
                onClick={() => {
                  setAdvanceModalCustomer(null);
                  setAdvanceAmount('');
                  setAdvanceMemo('');
                  setAdvanceProject('');
                }}
                className="px-6 py-3.5 bg-slate-100 text-slate-600 hover:bg-slate-200 font-black rounded-2xl uppercase text-[10px] tracking-widest transition-all cursor-pointer"
              >
                {language === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={advanceLoading || !advanceAmount || parseFloat(advanceAmount) <= 0}
                onClick={handleRecordCustomerAdvance}
                className="px-8 py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-black rounded-2xl uppercase text-[10px] tracking-widest shadow-lg shadow-emerald-200 transition-all disabled:opacity-50 cursor-pointer"
              >
                {advanceLoading ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : <i className="fa-solid fa-check mr-2"></i>}
                {language === 'ar' ? 'إيداع في المحفظة' : 'Deposit to Wallet'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div >
  );
};

export const FinanceModule: React.FC<FinanceModuleProps> = (props) => (
  <LanguageProvider pageId="finance">
    <FinanceModuleInner {...props} />
  </LanguageProvider>
);



