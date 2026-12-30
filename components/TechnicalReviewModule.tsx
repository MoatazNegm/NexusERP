import React, { useState, useMemo, useEffect } from 'react';
import { dataService } from '../services/dataService';
import { CustomerOrder, CustomerOrderItem, InventoryItem, ManufacturingComponent, OrderStatus, Supplier, SupplierPart, AppConfig, CompStatus, User, getItemEffectiveStatus } from '../types';
import { getItemEffectiveQty, getOrderCurrency, getOrderConversionRate, calculateCatalogMatchScore, getTechReviewStartTime, getOrderPoType, getPoTypeConfig, plainText, objList, lowerText, numOf } from '../utils';
import { isMarginBreach } from '../shared/margin';
import { marginBlanket } from '../shared/contractLink'; // t193
import { stockPartOffer } from '../shared/stockOffer';
import { stockDupFree } from '../shared/orderPermissions';
import { isInternalStockOrder, orderFxRate } from '../shared/orderMoney';
import { canRollbackToLogged, ROLLBACK_TO_LOGGED_DENIED, rollbackToLoggedStateRefusal } from '../shared/orderPermissions';
import { canOfferStock } from '../shared/stockChoice';
import { PartHistory } from './PartHistory';

interface AlterLineItemsViewProps {
  orders: CustomerOrder[];
  onRefresh: () => void;
}

const AlterLineItemsView: React.FC<AlterLineItemsViewProps> = ({ orders, onRefresh }) => {
  const [savingId, setSavingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const runningOrders = useMemo(() => {
    const terminal = [OrderStatus.FULFILLED, OrderStatus.REJECTED];
    return orders.filter(o => !terminal.includes(o.status!)).sort((a, b) => new Date(a.dataEntryTimestamp || 0).getTime() - new Date(b.dataEntryTimestamp || 0).getTime());
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return runningOrders;
    return runningOrders.filter(o =>
      o.internalOrderNumber?.toLowerCase().includes(q) ||
      o.customerName.toLowerCase().includes(q) ||
      objList<any>(o.items).some(i => lowerText(i.description).includes(q)) // line-description fix: odd stored lines read safely
    );
  }, [runningOrders, search]);

  const handleSave = async (orderId: string, itemId: string, newQty: number, reason: string) => {
    setSavingId(`${orderId}-${itemId}`);
    try {
      await dataService.alterLineItemQty(orderId, itemId, newQty, reason);
      await onRefresh();
    } catch (e: any) {
      alert(e.message || 'Failed to update quantity');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200 flex flex-col md:flex-row justify-between items-center gap-6">
        <div>
          <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tight">Line Items to be Altered</h2>
          <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">Adjust order quantities lower (cannot exceed original or go below delivered)</p>
        </div>
        <div className="relative w-full md:w-96">
          <i className="fa-solid fa-magnifying-glass absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"></i>
          <input
            type="text"
            placeholder="Search orders or items..."
            className="w-full p-4 pl-12 border border-slate-200 rounded-xl focus:border-blue-500 outline-none font-medium bg-white"
            value={search} onChange={e => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="space-y-4">
        {filteredOrders.length === 0 && (
          <div className="bg-white p-12 rounded-[2rem] shadow-sm border border-slate-200 text-center text-slate-400">
            <i className="fa-solid fa-inbox text-3xl mb-3 opacity-50"></i>
            <div className="text-sm font-bold">No running orders found</div>
          </div>
        )}

        {filteredOrders.map(order => (
          <AlterOrderCard key={order.id} order={order} savingId={savingId} onSave={handleSave} />
        ))}
      </div>
    </div>
  );
};

const AlterOrderCard: React.FC<{ order: CustomerOrder; savingId: string | null; onSave: (orderId: string, itemId: string, newQty: number, reason: string) => Promise<void> }> = ({ order, savingId, onSave }) => {
  const [drafts, setDrafts] = useState<Record<string, { qty: string; reason: string }>>(() => {
    const initial: Record<string, { qty: string; reason: string }> = {};
    objList<CustomerOrderItem>(order.items).forEach(it => {
      initial[it.id] = { qty: String(getItemEffectiveQty(it)), reason: it.alterationComment || '' };
    });
    return initial;
  });

  // Only sync drafts when a completely different order is loaded (by ID)
  useEffect(() => {
    const synced: Record<string, { qty: string; reason: string }> = {};
    objList<CustomerOrderItem>(order.items).forEach(it => {
      synced[it.id] = { qty: String(getItemEffectiveQty(it)), reason: it.alterationComment || '' };
    });
    setDrafts(synced);
  }, [order.id]);

  const handleDraftChange = (itemId: string, field: 'qty' | 'reason', value: string) => {
    setDrafts(prev => ({ ...prev, [itemId]: { ...prev[itemId], [field]: value } }));
  };

  return (
    <div className="bg-white rounded-[2rem] shadow-sm border border-slate-200 overflow-hidden">
      <div className="px-6 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
        <div>
          <div className="text-sm font-black text-slate-800">{order.internalOrderNumber}</div>
          <div className="text-xs font-bold text-slate-500">{order.customerName}</div>
        </div>
        <span className="px-3 py-1 rounded-lg text-[10px] font-black uppercase bg-blue-100 text-blue-700">{order.status}</span>
      </div>
      <div className="divide-y divide-slate-100">
        {objList<CustomerOrderItem>(order.items).map(item => {
          const originalQty = getItemEffectiveQty({ ...item, alteredQty: undefined }); // second gap fix: the stored quantity (an object reads as missing, 1)
          const effQty = getItemEffectiveQty(item);
          const delivered = item.deliveredQty || 0;
          const isAltered = item.alteredQty !== undefined && item.alteredQty !== null;
          const draft = drafts[item.id] || { qty: String(effQty), reason: '' };
          const pending = savingId === `${order.id}-${item.id}`;
          const draftQtyNum = parseFloat(draft.qty);
          const canSave = !isNaN(draftQtyNum) && draftQtyNum <= originalQty && draftQtyNum >= delivered && draftQtyNum !== effQty && draft.reason.trim() !== '';
          return (
            <div key={item.id} className="px-6 py-4 flex flex-col md:flex-row md:items-center gap-4">
              <div className="flex-1 min-w-0">
                <div className="font-bold text-slate-800 text-sm">{plainText(item.description)}</div>
                <div className="text-xs text-slate-500 mt-1">
                  Original: <span className="font-black text-slate-700">{plainText(originalQty)}</span>
                  {isAltered && <span className="ml-2 text-amber-600 font-bold">Altered to: {effQty}</span>}
                  <span className="ml-2 text-blue-600 font-bold">Delivered: {delivered}</span>
                </div>
              </div>
              <div className="flex items-center gap-3 flex-1">
                <input
                  type="number"
                  min={delivered}
                  max={originalQty}
                  step="any"
                  value={draft.qty}
                  onChange={e => handleDraftChange(item.id, 'qty', e.target.value)}
                  className="w-24 px-3 py-2 border border-slate-200 rounded-xl font-black text-sm outline-none focus:border-blue-500"
                />
                <input
                  type="text"
                  placeholder="Reason for alteration..."
                  value={draft.reason}
                  onChange={e => handleDraftChange(item.id, 'reason', e.target.value)}
                  className="flex-1 px-3 py-2 border border-slate-200 rounded-xl text-xs font-bold outline-none focus:border-blue-500"
                />
                <button
                  onClick={() => onSave(order.id, item.id, draftQtyNum, draft.reason)}
                  disabled={pending || !canSave}
                  className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${pending || !canSave ? 'bg-slate-100 text-slate-300 cursor-not-allowed' : 'bg-blue-600 text-white hover:bg-blue-700 shadow-lg'
                    }`}
                >
                  {pending ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-check mr-1"></i>}
                  Save
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// ERP-NULL-PART (odd-parts gap G6, screen side): a line's stored parts read for this screen's costs and part table. A value that is
// not a list (object, text, number, true) reads as an empty list and a null or plain-value entry is skipped (utils objList), so such
// stored data no longer blanks the page; a missing value stays missing (shown as before). Nothing is written back.
const partsView = (v: unknown): any[] | undefined => (v === undefined || v === null ? undefined : objList<any>(v));
// R38 B10 (ERP-T66-S12-CRASH, ERP-T74-REGSEARCH): declared at module level. It used to be a const inside the component,
// declared AFTER the search filter (allReviewableOrders) that calls it while rendering, so the first letter typed in
// "Search Registry..." threw "Cannot access 'isOrderBlanket' before initialization" and blanked the whole page.
const isOrderBlanket = (o: CustomerOrder) => {
  return Boolean(o.blanketOrder || o.contractId || o.blanketContractId);
};

interface TechnicalReviewModuleProps {
  config: AppConfig;
  refreshKey?: number;
  contracts?: any[] | null; // null = not loaded
  currentUser: User;
}

const getCompLimit = (status: CompStatus, settings: any) => {
  switch (status) {
    case 'PENDING_OFFER': return settings.pendingOfferLimitHrs;
    case 'RFP_SENT': return settings.rfpSentLimitHrs;
    case 'AWARDED': return settings.issuePoLimitHrs;
    case 'ORDERED': return settings.orderedLimitHrs;
    default: return 0;
  }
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

const ThresholdDisplay: React.FC<{ order: CustomerOrder, config: AppConfig }> = ({ order, config }) => {
  const [remaining, setRemaining] = useState<number>(0);

  const limitHrs = config.settings.technicalReviewLimitHrs;

  useEffect(() => {
    const calc = () => {
      if (!limitHrs || limitHrs <= 0) return;
      const startTime = getTechReviewStartTime(order);
      const isStillInReview = [OrderStatus.LOGGED, OrderStatus.TECHNICAL_REVIEW, OrderStatus.NEGATIVE_MARGIN].includes(order.status);
      const endTime = (!isStillInReview && order.technicalReviewFinishedAt)
        ? new Date(order.technicalReviewFinishedAt).getTime()
        : Date.now();
      const elapsedMs = Math.max(0, endTime - startTime);
      setRemaining((limitHrs * 3600000) - elapsedMs);
    };
    calc();
    const timer = setInterval(calc, 60000);
    return () => clearInterval(timer);
  }, [order.status, order.dataEntryTimestamp, order.technicalReviewStartedAt, order.technicalReviewFinishedAt, limitHrs]);

  if (!limitHrs || limitHrs <= 0) return null;

  const isStillInReview = [OrderStatus.LOGGED, OrderStatus.TECHNICAL_REVIEW, OrderStatus.NEGATIVE_MARGIN].includes(order.status);
  const isOver = remaining < 0;
  const absRemaining = Math.abs(remaining);
  const hrs = Math.floor(absRemaining / 3600000);
  const mins = Math.floor((absRemaining % 3600000) / 60000);
  const timeStr = hrs > 0 ? `${hrs}h ${mins}m` : `${mins}m`;

  return (
    <div className={`text-[10px] font-black uppercase flex items-center gap-1.5 ${isOver ? 'text-rose-500 animate-pulse' : 'text-emerald-500'}`}>
      <i className={`fa-solid ${isOver ? 'fa-clock-rotate-left' : 'fa-stopwatch'}`}></i>
      {!isStillInReview
        ? (isOver ? `Completed over S.O.P limit by ${timeStr}` : `Completed in S.O.P limit (${timeStr} remaining)`)
        : (isOver ? `Over S.O.P limit by ${timeStr}` : `Targeted Finish: ${timeStr} remaining`)
      }
    </div>
  );
};

export const TechnicalReviewModule: React.FC<TechnicalReviewModuleProps> = ({ config, refreshKey, currentUser, contracts }) => {
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  // R34 round 7 (validator 6, defect 5): the customer's own minimum margin (server.js evaluateMarginStatus customer override)
  const [customerMinMargins, setCustomerMinMargins] = useState<Record<string, number>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<CustomerOrder | null>(null);
  const [selectedItem, setSelectedItem] = useState<CustomerOrderItem | null>(null);
  const [isPoPreviewExpanded, setIsPoPreviewExpanded] = useState(false);
  const [compSearch, setCompSearch] = useState('');
  const [partNumSearch, setPartNumSearch] = useState('');
  const [compQty, setCompQty] = useState(1);
  const [compDurationVal, setCompDurationVal] = useState<number | string>('');
  const [compDurationUnit, setCompDurationUnit] = useState<'Months' | 'Years'>('Months');
  const [compScope, setCompScope] = useState('');
  const [showCompSuggestions, setShowCompSuggestions] = useState(false);
  const [selectedCatalogMatch, setSelectedCatalogMatch] = useState<
    | { type: 'STOCK'; item: InventoryItem }
    | { type: 'SUPPLIER'; supplier: Supplier; part: SupplierPart }
    | null
  >(null);

  const [isProcessing, setIsProcessing] = useState(false);
  const [sortConfig, setSortConfig] = useState<{ key: string, direction: 'asc' | 'desc' }>({ key: 'orderDate', direction: 'asc' });


  // Rollback state
  const [rollbackReason, setRollbackReason] = useState<string | null>(null);

  // Procurement resolution state (for ordered components during rollback)
  type CompResolution = 'CANCEL_PO' | 'RECEIVE_TO_STOCK';
  interface OrderedCompRecord {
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
  const [orderedComponents, setOrderedComponents] = useState<OrderedCompRecord[] | null>(null);
  const [componentResolutions, setComponentResolutions] = useState<Record<string, CompResolution>>({});

  // Edit component state
  const [editingComp, setEditingComp] = useState<ManufacturingComponent | null>(null);
  const [editQty, setEditQty] = useState<number | string>(1);
  const [editDesc, setEditDesc] = useState('');
  const [editComponentNumber, setEditComponentNumber] = useState('');
  const [editContractNumber, setEditContractNumber] = useState('');
  const [editContractStartDate, setEditContractStartDate] = useState('');
  const [editDurationVal, setEditDurationVal] = useState<number | string>('');
  const [editDurationUnit, setEditDurationUnit] = useState<'Months' | 'Years'>('Months');
  const [editScope, setEditScope] = useState('');

  // History state
  const [compHistory, setCompHistory] = useState<any[] | null>(null);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'review' | 'history' | 'alter_items'>('review');
  const [manufactureSubTab, setManufactureSubTab] = useState<'blanket' | 'non_blanket'>('blanket');

  useEffect(() => {
    fetchData();
  }, [refreshKey]);

  useEffect(() => {
    setIsPoPreviewExpanded(false);
  }, [selectedOrder?.id]);

  useEffect(() => {
    if (selectedOrder && selectedItem && !selectedOrder.rolledBackToLogged && !selectedOrder.blanketOrder) {
      const pType = selectedItem.productionType || 'TRADING';
      if (pType === 'TRADING' && (!selectedItem.components || selectedItem.components.length === 0)) {
        dataService.setProductionType(selectedOrder.id, selectedItem.id, 'TRADING').then(o => updateOrderInState(o));
      }
    }
  }, [selectedOrder?.id, selectedItem?.id, selectedItem?.productionType, selectedItem?.components?.length, selectedOrder?.blanketOrder]);

  const fetchData = async (keepSelection = true) => {
    const [o, i, s] = await Promise.all([
      dataService.getOrders(),
      dataService.getInventory(),
      dataService.getSuppliers()
    ]);
    setOrders(o);
    setInventory(i);
    setSuppliers(s);
    dataService.getCustomers().then(cs => {
      const m: Record<string, number> = {};
      (cs || []).forEach((c: any) => { if (c && c.name && c.minimumMarginPct !== undefined && c.minimumMarginPct !== null && c.minimumMarginPct !== '' && Number.isFinite(Number(c.minimumMarginPct))) m[c.name] = Number(c.minimumMarginPct); });
      setCustomerMinMargins(m);
    }).catch(() => { /* no customer access: the company minimum applies */ });

    if (keepSelection && selectedOrder) {
      const updatedOrder = o.find(x => x.id === selectedOrder.id);
      if (updatedOrder) {
        setSelectedOrder(updatedOrder);
        if (selectedItem) {
          const updatedItem = updatedOrder.items.find(x => x.id === selectedItem.id);
          if (updatedItem) setSelectedItem(updatedItem);
        }
      }
    }
  };

  const updateOrderInState = (updated: CustomerOrder, preferredItemId?: string) => {
    setSelectedOrder(updated);
    setOrders(prev => prev.map(o => o.id === updated.id ? updated : o));
    const targetItemId = preferredItemId || selectedItem?.id;
    if (targetItemId) {
      const match = updated.items.find((i: any) => i.id === targetItemId);
      if (match) {
        setSelectedItem(match);
      } else if (updated.items.length > 0) {
        setSelectedItem(updated.items[0]);
      }
    }
  };

  // R38 B5 (d) (2026-10-19 ruling, erp-rules: LOGGED -> TECHNICAL_REVIEW on the technical user's touch): opening a LOGGED order in
  // this screen asks the server for the order (GET by id). The server moves it to TECHNICAL_REVIEW when the user is a technical-review
  // user (a member of a group that may approve the technical review) and answers the order as stored; other users get it unchanged.
  // The answer replaces the order in the list and, while it is still the one open, in the detail panel.
  const openLoggedOrder = (o: CustomerOrder) => {
    dataService.getOrderById(o.id).then(fresh => {
      if (!fresh || fresh.id !== o.id) return;
      setOrders(prev => prev.map(x => x.id === fresh.id ? fresh : x));
      setSelectedOrder(prev => (prev && prev.id === fresh.id ? fresh : prev));
      setSelectedItem(prev => {
        if (!prev) return prev;
        const match = fresh.items.find((i: any) => i.id === prev.id);
        return match || prev;
      });
    }).catch(() => { /* keep the order as listed */ });
  };

  const allReviewableOrders = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return orders.filter(o => {
      const isReviewable = [OrderStatus.LOGGED, OrderStatus.TECHNICAL_REVIEW, OrderStatus.NEGATIVE_MARGIN].includes(o.status);
      if (!isReviewable) return false;

      if (!q) return true;
      const matchPO = (o.internalOrderNumber || '').toLowerCase().includes(q);
      const matchCustomer = (o.customerName || '').toLowerCase().includes(q);
      const matchRef = (o.customerReferenceNumber || '').toLowerCase().includes(q);
      const matchItems = objList<any>(o.items).some(it => lowerText(it.description).includes(q));
      const poType = isOrderBlanket(o) ? 'Blanket' : getOrderPoType(o);
      const poCfg = getPoTypeConfig(poType);
      const matchType = `${poCfg.searchKeywords} normal standard`.includes(q);

      return matchPO || matchCustomer || matchRef || matchItems || matchType;
    });
  }, [searchQuery, orders]);

  const blanketOrdersCount = useMemo(() => {
    return allReviewableOrders.filter(o => isOrderBlanket(o)).length;
  }, [allReviewableOrders]);

  const nonBlanketOrdersCount = useMemo(() => {
    return allReviewableOrders.filter(o => !isOrderBlanket(o)).length;
  }, [allReviewableOrders]);

  const queueOrders = useMemo(() => {
    let filtered = allReviewableOrders.filter(o => {
      if (manufactureSubTab === 'blanket') {
        return isOrderBlanket(o);
      } else {
        return !isOrderBlanket(o);
      }
    });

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
        case 'customer':
          aVal = a.customerName || '';
          bVal = b.customerName || '';
          break;
        case 'lineCount':
          aVal = objList(a.items).length;
          bVal = objList(b.items).length;
          break;
        default:
          aVal = a.orderDate || a.dataEntryTimestamp || '';
          bVal = b.orderDate || b.dataEntryTimestamp || '';
      }

      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  }, [allReviewableOrders, manufactureSubTab, sortConfig]);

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


  const historyData = useMemo(() => {
    const history: Record<string, {
      description: string;
      componentNumber?: string;
      prices: { price: number; date: string; supplierId?: string; supplierName?: string }[];
      orders: { id: string; orderNo: string; orderDate: string; receivedDate?: string }[];
    }> = {};

    orders.forEach(o => {
      // Line-description fix: lines and components read through objList; a description that is not text is no part key.
      objList<CustomerOrderItem>(o.items).forEach(it => {
        objList<ManufacturingComponent>(it.components).forEach(c => {
          const key = lowerText(c.description).trim();
          if (!key) return;
          if (!history[key]) {
            history[key] = {
              description: c.description,
              componentNumber: c.componentNumber,
              prices: [],
              orders: []
            };
          }
          const supp = suppliers.find(s => s.id === c.supplierId);
          history[key].prices.push({
            price: c.unitCost,
            date: o.orderDate || o.dataEntryTimestamp || '',
            supplierId: c.supplierId,
            supplierName: supp?.name
          });
          history[key].orders.push({
            id: o.id,
            orderNo: o.internalOrderNumber || '',
            orderDate: o.orderDate || '',
            receivedDate: c.status === 'RECEIVED' ? c.statusUpdatedAt : undefined
          });
        });
      });
    });
    return history;
  }, [orders, suppliers]);

  type RankedCatalogSuggestion =
    | { type: 'INVENTORY'; score: number; inventory: InventoryItem }
    | { type: 'SUPPLIER'; score: number; supplier: Supplier; part: SupplierPart }
    | {
        type: 'STOCK_ORDER';
        score: number;
        order: CustomerOrder;
        item: CustomerOrderItem;
        comp: ManufacturingComponent;
        isInStock: boolean;
        availableQty: number;
        purchaseDate: string;
      };

  const rankedSuggestions = useMemo<RankedCatalogSuggestion[]>(() => {
    if (selectedItem?.productionType === 'OUTSOURCING') return [];
    const descQuery = compSearch.toLowerCase().trim();
    const partQuery = partNumSearch.toLowerCase().trim();
    if (!descQuery && !partQuery) return [];

    const list: RankedCatalogSuggestion[] = [];

    // 1. Inventory (In-Stock Real Catalog)
    inventory.forEach(inv => {
      const scorePart = partQuery ? calculateCatalogMatchScore(inv.sku, inv.description, '', partQuery) : 0;
      const scoreDesc = descQuery ? calculateCatalogMatchScore(inv.sku, inv.description, '', descQuery) : 0;
      if (scorePart === 0 && scoreDesc === 0) return;
      const totalScore = (scorePart > 0 && scoreDesc > 0)
        ? (scorePart + scoreDesc + 500)
        : Math.max(scorePart, scoreDesc) + 15; // slight boost for in-stock
      list.push({ type: 'INVENTORY', score: totalScore, inventory: inv });
    });

    // 2. Suppliers (Active Real Commercial Catalogs Only - Non-deleted)
    suppliers
      .filter(supp => !supp.isDeletedSupplier && supp.name.trim().toLowerCase() !== 'deleted suppliers' && supp.name.trim().toLowerCase() !== 'deleted suppleirs')
      .forEach(supp => {
      (supp.priceList || []).forEach(part => {
        const scorePart = partQuery ? calculateCatalogMatchScore(part.partNumber, part.description, supp.name, partQuery) : 0;
        const scoreDesc = descQuery ? calculateCatalogMatchScore(part.partNumber, part.description, supp.name, descQuery) : 0;
        if (scorePart === 0 && scoreDesc === 0) return;
        const totalScore = (scorePart > 0 && scoreDesc > 0)
          ? (scorePart + scoreDesc + 500)
          : Math.max(scorePart, scoreDesc);
        list.push({ type: 'SUPPLIER', score: totalScore, supplier: supp, part });
      });
    });

    // 3. Post-Review Stock Orders (Internal Stock orders where technical review is completed)
    const stockOrders = (orders || []).filter(o =>
      o.id !== selectedOrder?.id &&
      isInternalStockOrder(o as any) && // R36 round 3e (validation 6, OB5): the shared order reading (shared/orderMoney.js isInternalStockOrder, also drops rej_<date>_), the same test as the server
      (Boolean(o.technicalReviewFinishedAt) || (o.status && o.status !== OrderStatus.LOGGED && o.status !== OrderStatus.TECHNICAL_REVIEW))
    );

    // Map total allocated quantities from stock orders across all active orders
    const stockAllocationMap = new Map<string, number>();
    (orders || []).forEach(o => {
      if (o.status === OrderStatus.REJECTED || (o.status as string) === 'REJECTED') return;
      objList<CustomerOrderItem>(o.items).forEach(it => {
        objList<ManufacturingComponent>(it.components).forEach(comp => {
          if (comp.allocatedFromStockOrderId) {
            const qty = Number(comp.quantity) || 0;
            const sCompId = comp.allocatedFromStockCompId;
            const descKey = `${comp.allocatedFromStockOrderId}:::${String(comp.description || '').trim().toLowerCase()}`;
            if (sCompId) stockAllocationMap.set(sCompId, (stockAllocationMap.get(sCompId) || 0) + qty);
            stockAllocationMap.set(descKey, (stockAllocationMap.get(descKey) || 0) + qty);
          }
        });
      });
    });

    const stockSuggestions: Extract<RankedCatalogSuggestion, { type: 'STOCK_ORDER' }>[] = [];
    // Round 1325 (ERP-STOCK-DUPPART-ALLOC): a stock order that holds one part id more than once (older data) is one stock part: it is
    // offered once, with what the server will really allocate from it (shared stockDupFree; before: every copy offered its own quantity)
    const dupOffered = new Set<string>();

    stockOrders.forEach(stockOrd => {
      objList<CustomerOrderItem>(stockOrd.items).forEach(it => {
        objList<ManufacturingComponent>(it.components).forEach(c => {
          if (c.status === 'CANCELLED') return;
          const sku = c.supplierPartNumber || c.componentNumber || '';
          const scorePart = partQuery ? calculateCatalogMatchScore(sku, c.description, 'Internal Stock', partQuery) : 0;
          const scoreDesc = descQuery ? calculateCatalogMatchScore(sku, c.description, 'Internal Stock', descQuery) : 0;
          if (scorePart === 0 && scoreDesc === 0) return;

          const totalScore = (scorePart > 0 && scoreDesc > 0)
            ? (scorePart + scoreDesc + 500)
            : Math.max(scorePart, scoreDesc) + 20;

          const descKey = `${stockOrd.id}:::${String(c.description || '').trim().toLowerCase()}`;
          const allocatedTotal = (c.id && stockAllocationMap.get(c.id)) || stockAllocationMap.get(descKey) || 0;
          // ERP-ALLOC-SHORT: received stock offers its received quantity, but never more than the part still holds
          // (shared/stockOffer.js; before: 5 received with 3 allocated still showed AVAILABLE 5)
          const offer = stockPartOffer(c, it, allocatedTotal);
          const { isInStock } = offer;
          let { effQty: effCompQty, availableQty } = offer;
          const dup = c.id ? stockDupFree(stockOrd, c.id, orders || []) : null;
          if (dup) {
            const dk = `${stockOrd.id}\u0000${c.id}`;
            if (dupOffered.has(dk)) return;
            dupOffered.add(dk);
            availableQty = Math.min(availableQty, dup.free);
            effCompQty = Math.min(Number(effCompQty) || 0, dup.free);
          }

          if (availableQty <= 0) return; // Skip depleted stock order components

          const purchaseDate = c.statusUpdatedAt || c.procurementStartedAt || stockOrd.orderDate || '';

          stockSuggestions.push({
            type: 'STOCK_ORDER',
            score: totalScore,
            order: stockOrd,
            item: it,
            comp: { ...c, quantity: effCompQty },
            isInStock,
            availableQty,
            purchaseDate
          });
        });
      });
    });

    // In-transition stock components sorted chronologically earliest to latest by purchaseDate
    stockSuggestions.sort((a, b) => {
      if (a.isInStock && !b.isInStock) return -1;
      if (!a.isInStock && b.isInStock) return 1;
      if (!a.isInStock && !b.isInStock) {
        const dateA = a.purchaseDate ? new Date(a.purchaseDate).getTime() : Infinity;
        const dateB = b.purchaseDate ? new Date(b.purchaseDate).getTime() : Infinity;
        if (dateA !== dateB) return dateA - dateB;
      }
      return b.score - a.score;
    });

    list.push(...stockSuggestions);

    // Sort strictly descending by relevance score, preserving chronological order for in-transition stock orders
    list.sort((a, b) => {
      if (a.type === 'STOCK_ORDER' && b.type === 'STOCK_ORDER' && !a.isInStock && !b.isInStock) {
        const dateA = a.purchaseDate ? new Date(a.purchaseDate).getTime() : Infinity;
        const dateB = b.purchaseDate ? new Date(b.purchaseDate).getTime() : Infinity;
        if (dateA !== dateB) return dateA - dateB;
      }
      return b.score - a.score;
    });
    return list;
  }, [compSearch, partNumSearch, inventory, suppliers, selectedItem, orders, selectedOrder]);

  const generateContractNumber = (item?: CustomerOrderItem, comp?: ManufacturingComponent, hint?: string) => {
    if (hint && hint.trim()) return hint.trim();
    const rawBase = plainText(comp?.componentNumber) || plainText(item?.id) || 'OUTSRC';
    const base = rawBase.slice(-6).replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'OUTSRC';
    const timeCode = `${Date.now() % 100000}`.padStart(5, '0');
    const randomCode = Math.floor(Math.random() * 900) + 100;
    return `CTR-${base}-${timeCode}-${randomCode}`;
  };

  const invResults = useMemo(() => {
    return rankedSuggestions
      .filter((r): r is Extract<RankedCatalogSuggestion, { type: 'INVENTORY' }> => r.type === 'INVENTORY')
      .map(r => r.inventory);
  }, [rankedSuggestions]);

  const supplierResults = useMemo(() => {
    return rankedSuggestions
      .filter((r): r is Extract<RankedCatalogSuggestion, { type: 'SUPPLIER' }> => r.type === 'SUPPLIER')
      .map(r => ({ supplier: r.supplier, part: r.part }));
  }, [rankedSuggestions]);

  const openHistory = async (name: string, sku?: string) => {
    setIsHistoryLoading(true);
    try {
      const history = await dataService.getComponentHistory(name, sku);
      setCompHistory(history);
    } catch (e) {
      alert("Failed to load history.");
    } finally {
      setIsHistoryLoading(false);
    }
  };

  const handleAddComponent = async (inv: InventoryItem) => {
    if (!selectedOrder || !selectedItem) return;
    const available = inv.quantityInStock - (inv.quantityReserved || 0);

    try {
      if (compQty <= available) {
        // Full stock availability
        const updated = await dataService.addComponentToItem(selectedOrder.id, selectedItem.id, {
          description: inv.description,
          quantity: compQty,
          unit: inv.unit,
          unitCost: inv.lastCost,
          taxPercent: 14,
          source: 'STOCK',
          inventoryItemId: inv.id,
          status: 'RESERVED'
        });
        updateOrderInState(updated);
      } else {
        // Partial stock or Out of stock
        let currentOrder = selectedOrder;

        // 1. Reserve what's available
        if (available > 0) {
          currentOrder = await dataService.addComponentToItem(currentOrder.id, selectedItem.id, {
            description: inv.description,
            quantity: available,
            unit: inv.unit,
            unitCost: inv.lastCost,
            taxPercent: 14,
            source: 'STOCK',
            inventoryItemId: inv.id,
            status: 'RESERVED'
          });
        }

        // 2. Procure the rest
        const remainder = compQty - (available > 0 ? available : 0);
        const finalDuration = compDurationVal ? `${compDurationVal} ${compDurationUnit}` : '';
        const finalOrder = await dataService.addComponentToItem(currentOrder.id, selectedItem.id, {
          description: inv.description,
          quantity: remainder,
          unit: inv.unit,
          unitCost: inv.lastCost,
          taxPercent: 14,
          source: 'PROCUREMENT',
          status: 'NEW',
          contractNumber: selectedItem.productionType === 'OUTSOURCING' ? generateContractNumber(selectedItem, undefined, partNumSearch.trim()) : undefined,
          contractDuration: finalDuration,
          scopeOfWork: compScope || inv.description
        });

        updateOrderInState(finalOrder);
      }

      setCompSearch('');
      setPartNumSearch('');
      setCompDurationVal('');
      setCompDurationUnit('Months');
      setCompScope('');
      setShowCompSuggestions(false);
      fetchData();
    } catch (e: any) {
      alert(e.message || 'Failed to add component');
    }
  };


  const handleSelectCatalogSuggestion = (
    description: string,
    partNumber: string,
    match: { type: 'STOCK'; item: InventoryItem } | { type: 'SUPPLIER'; supplier: Supplier; part: SupplierPart } | null
  ) => {
    setCompSearch(description);
    setPartNumSearch(partNumber);
    setSelectedCatalogMatch(match);
    setShowCompSuggestions(false);
  };

  const handleAddSupplierPart = async (supp: Supplier, part: SupplierPart) => {
    if (!selectedOrder || !selectedItem) return;
    const finalDuration = compDurationVal ? `${compDurationVal} ${compDurationUnit}` : '';
    const updated = await dataService.addComponentToItem(selectedOrder.id, selectedItem.id, {
      description: part.description,
      quantity: compQty,
      unit: 'pcs',
      unitCost: part.price,
      taxPercent: 14,
      source: 'PROCUREMENT',
      supplierId: supp.id,
      supplierPartId: part.id,
      supplierPartNumber: part.partNumber,
      contractNumber: selectedItem.productionType === 'OUTSOURCING' ? generateContractNumber(selectedItem, undefined, part.partNumber) : undefined,
      contractDuration: finalDuration,
      scopeOfWork: compScope || part.description,
      status: 'NEW'
    });
    updateOrderInState(updated);
    setCompSearch('');
    setPartNumSearch('');
    setCompDurationVal('');
    setCompDurationUnit('Months');
    setCompScope('');
    setShowCompSuggestions(false);
    setSelectedCatalogMatch(null);
    fetchData();
  };

  const handleAddStockOrderComponent = async (stockComp: ManufacturingComponent, stockOrd: CustomerOrder, isInStock: boolean, availableQty: number = 0) => {
    if (!selectedOrder || !selectedItem) return;

    const requestedQty = compQty > 0 ? compQty : 1;
    let qtyToAllocate = requestedQty;
    let remainderQty = 0;

    const effAvailable = availableQty > 0 ? availableQty : (Number(stockComp.quantity) || 0);

    if (requestedQty > effAvailable) {
      const proceed = window.confirm(
        `Only ${effAvailable} ${stockComp.unit || 'pcs'} are available from Stock Order ${stockOrd.customerReferenceNumber || stockOrd.internalOrderNumber}.\n\nDo you want to allocate all ${effAvailable} from the stock order, and request the remaining ${requestedQty - effAvailable} via procurement?`
      );
      if (!proceed) return;
      qtyToAllocate = effAvailable;
      remainderQty = requestedQty - effAvailable;
    }

    const finalDuration = compDurationVal ? `${compDurationVal} ${compDurationUnit}` : '';
    const partNum = stockComp.supplierPartNumber || stockComp.componentNumber || '';
    const contractNum = selectedItem.productionType === 'OUTSOURCING' ? generateContractNumber(selectedItem, undefined, partNum) : undefined;

    try {
      setIsProcessing(true);
      const updated = await dataService.allocateStockComponent(
        selectedOrder.id,
        selectedItem.id,
        stockOrd.id,
        stockComp.id,
        qtyToAllocate,
        remainderQty,
        {
          contractNumber: contractNum,
          contractDuration: finalDuration,
          scopeOfWork: compScope || stockComp.description,
          description: stockComp.description,
          partNumber: partNum
        }
      );
      updateOrderInState(updated);

      setCompSearch('');
      setPartNumSearch('');
      setCompDurationVal('');
      setCompDurationUnit('Months');
      setCompScope('');
      setShowCompSuggestions(false);
      setSelectedCatalogMatch(null);
      await fetchData();
    } catch (e: any) {
      alert(e.message || 'Failed to allocate stock order component');
    } finally {
      setIsProcessing(false);
    }
  };


  const handleAddCustomProcurement = async () => {
    if (!selectedOrder || !selectedItem) return;
    if (selectedItem.productionType === 'OUTSOURCING') {
      const hasCostSheet = !!(selectedItem.costSheetFile || selectedItem.costSheetText);
      if (!hasCostSheet && (!compDurationVal || !compScope.trim())) return;
    } else {
      if (!compSearch.trim() && !partNumSearch.trim()) return;
    }

    const finalDuration = compDurationVal ? `${compDurationVal} ${compDurationUnit}` : '';
    const contractIdVal = selectedOrder.contractId || selectedOrder.blanketContractId || selectedOrder.customerReferenceNumber || generateContractNumber(selectedItem);

    const updated = await dataService.addComponentToItem(selectedOrder.id, selectedItem.id, {
      description: compSearch.trim() || (selectedItem.productionType === 'OUTSOURCING' ? selectedItem.description : 'Custom Part'),
      quantity: compQty,
      unit: 'pcs',
      unitCost: 0,
      taxPercent: 14,
      source: 'PROCUREMENT',
      status: 'NEW',
      supplierPartNumber: partNumSearch.trim() || undefined,
      contractNumber: selectedItem.productionType === 'OUTSOURCING' ? contractIdVal : undefined,
      contractDuration: finalDuration,
      scopeOfWork: compScope || compSearch.trim()
    });
    updateOrderInState(updated);
    setCompSearch('');
    setPartNumSearch('');
    setCompDurationVal('');
    setCompDurationUnit('Months');
    setCompScope('');
    setShowCompSuggestions(false);
    setSelectedCatalogMatch(null);
    fetchData();
  };

  const handleCommitSearchSelection = async () => {
    if (selectedCatalogMatch?.type === 'STOCK') {
      await handleAddComponent(selectedCatalogMatch.item);
    } else if (selectedCatalogMatch?.type === 'SUPPLIER') {
      await handleAddSupplierPart(selectedCatalogMatch.supplier, selectedCatalogMatch.part);
    } else {
      await handleAddCustomProcurement();
    }
  };

  const handleToggleAcceptance = async (item: CustomerOrderItem) => {
    if (!selectedOrder) return;
    setIsProcessing(true);
    try {
      const updated = await dataService.toggleItemAcceptance(selectedOrder.id, item.id);
      updateOrderInState(updated, item.id);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const startEditingComponent = (comp: ManufacturingComponent) => {
    setEditingComp(comp);
    setEditQty(comp.quantity);
    setEditDesc(comp.description);
    setEditComponentNumber(comp.componentNumber || '');
    setEditContractNumber(comp.contractNumber || generateContractNumber(selectedItem, comp));
    setEditContractStartDate(comp.contractStartDate || '');

    if (selectedItem?.productionType === 'OUTSOURCING') {
      const duration = plainText(comp.contractDuration);
      const parts = duration ? duration.split(' ') : ['', 'Months'];
      setEditDurationVal(parts[0]);
      setEditDurationUnit((parts[1] || 'Months') as 'Months' | 'Years');
      setEditScope(comp.scopeOfWork || '');
    }
  };

  const handleUpdateComponent = async () => {
    if (!selectedOrder || !selectedItem || !editingComp) return;

    setIsProcessing(true);
    try {
      const updates: any = {
        quantity: Number(editQty),
        description: editDesc,
        componentNumber: editComponentNumber
      };

      if (selectedItem.productionType === 'OUTSOURCING') {
        const dVal = editDurationVal || 0;
        updates.contractDuration = `${dVal} ${editDurationUnit}`;
        updates.scopeOfWork = editScope;
        updates.contractNumber = generateContractNumber(selectedItem, editingComp, editContractNumber);
        if (editContractStartDate) {
          updates.contractStartDate = editContractStartDate;
        }
      }

      const updatedOrder = await dataService.updateComponent(selectedOrder.id, selectedItem.id, editingComp.id, updates);
      updateOrderInState(updatedOrder);
      setEditingComp(null);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleFinalizeReview = async () => {
    if (!selectedOrder) return;
    setIsProcessing(true);
    try {
      await dataService.finalizeTechnicalReview(selectedOrder.id);
      setSelectedOrder(null);
      setSelectedItem(null);
      fetchData(false);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setIsProcessing(false);
    }
  };

  // Step 1: Check for outstanding ORDERED components before rollback
  const handleInitiateRollback = () => {
    // v1.0001227: only the roles that may cancel the order may roll it back to Logged (the server refuses the others too).
    if (!canRollbackToLogged(currentUser?.roles)) { alert('Refused: ' + ROLLBACK_TO_LOGGED_DENIED + '.'); return; }
    if (!selectedOrder) return;
    // v1.0001233: state guard (already LOGGED, FULFILLED, closed blanket contract or its call-off): the server refuses the same way.
    { const stRef = rollbackToLoggedStateRefusal(selectedOrder, orders); if (stRef) { alert(stRef); return; } }
    const found: OrderedCompRecord[] = [];
    selectedOrder.items.forEach(item => {
      objList<ManufacturingComponent>(item.components).forEach(comp => {
        if (comp.status === 'ORDERED' || comp.status === 'AWARDED') {
          const supplier = suppliers.find(s => s.id === comp.supplierId);
          found.push({
            itemId: item.id,
            itemDesc: item.description,
            compId: comp.id,
            compDesc: comp.description,
            componentNumber: comp.componentNumber,
            supplierName: supplier?.name || 'Unknown Supplier',
            quantity: comp.quantity,
            status: comp.status,
            poNumber: comp.poNumber,
            canStock: canOfferStock(comp, selectedOrder, orders)
          });
        }
      });
    });

    if (found.length > 0) {
      // Show resolution dialog first
      const defaultResolutions: Record<string, CompResolution> = {};
      found.forEach(c => { defaultResolutions[c.compId] = 'CANCEL_PO'; });
      setOrderedComponents(found);
      setComponentResolutions(defaultResolutions);
    } else {
      // No outstanding POs, go straight to rollback reason
      setRollbackReason('');
    }
  };

  // Step 2: Confirm resolutions & proceed to rollback reason dialog
  const handleConfirmResolutions = async () => {
    if (!selectedOrder || !orderedComponents) return;
    setIsProcessing(true);
    try {
      // Apply each resolution via dispatch actions
      const toStock = (rec: OrderedCompRecord) => componentResolutions[rec.compId] === 'RECEIVE_TO_STOCK';
      // Stock requests can be refused, so they all go before any cancellation.
      for (const rec of [...orderedComponents.filter(toStock), ...orderedComponents.filter(r => !toStock(r))]) {
        if (toStock(rec)) {
          await dataService.dispatchAction(selectedOrder.id, 'convert-to-stock-order', { itemId: rec.itemId, compId: rec.compId });
        } else {
          // CANCEL_PO: just update component status to CANCELLED via a PUT on the order
          // We'll update the component's status gracefully by sending a patch
          await dataService.cancelComponentPo(selectedOrder.id, rec.itemId, rec.compId);
        }
      }
      setOrderedComponents(null);
      // Advance to rollback reason
      setRollbackReason('');
    } catch (e: any) {
      alert(`Failed to apply resolutions: ${e.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // Step 3: Execute the actual rollback
  const handleRollback = async () => {
    if (!selectedOrder || !rollbackReason) return;
    setIsProcessing(true);
    try {
      await dataService.rollbackOrderToLogged(selectedOrder.id, rollbackReason);
      setSelectedOrder(null);
      setSelectedItem(null);
      setRollbackReason(null);
      fetchData();
    } catch (e: any) {
      // v1.0001233: show the server's reason (role gate, state guard) instead of a bare 'Rollback failed.'
      alert(`Rollback failed. ${e?.message || ''}`.trim());
      fetchData();
    } finally {
      setIsProcessing(false);
    }
  };

  const orderFinancials = useMemo(() => {
    if (!selectedOrder) return { revenue: 0, cost: 0, costInOrderCurrency: 0, marginPct: 0, isViolated: false, currency: 'L.E.' };

    let totalRevenue = 0;
    let totalCost = 0;

    objList<CustomerOrderItem>(selectedOrder.items).forEach(it => {
      totalRevenue += (getItemEffectiveQty(it) * it.pricePerUnit);
      objList<ManufacturingComponent>(it.components).forEach(c => {
        totalCost += (c.quantity * (c.unitCost || 0));
      });
    });

    // R34 round 6 (validator 5, O1, ruling R22 C23): procurement costs are entered in L.E.; only the revenue (order currency) is
    // converted at the order rate, and only for a non-L.E. order (an L.E. order with a stray rate is not converted). The same
    // rule as the server margin gate (server.js evaluateMarginStatus / canIssuePoForOrder). The markup is computed in L.E.
    const rate = orderFxRate(selectedOrder);
    const revenueLE = totalRevenue * rate;
    const costInOrderCurrency = rate > 0 ? totalCost / rate : totalCost; // display only: the L.E. cost expressed in the order currency
    const marginAmt = revenueLE - totalCost;
    const markupPct = totalCost > 0 ? (marginAmt / totalCost) * 100 : (revenueLE > 0 ? 100 : 0);
    const isInternalStock = isInternalStockOrder(selectedOrder);
    // R34 round 7 (validator 6, defect 5): the same threshold as the server: the customer's own minimum margin when it is set,
    // else the company minimum (a customer with 5% is not blocked at 11.1%, a 15% company minimum would be).
    const custMin = customerMinMargins[selectedOrder.customerName];
    const minMarginEff = custMin !== undefined ? custMin : config.settings.minimumMarginPct;
    const isViolated = !isInternalStock && !marginBlanket(selectedOrder, { contracts, orders }) && isMarginBreach(totalCost, markupPct, minMarginEff);

    return {
      revenue: totalRevenue,
      cost: totalCost,
      costInOrderCurrency,
      conversionRate: rate,
      currency: getOrderCurrency(selectedOrder),
      marginPct: markupPct,
      isViolated
    };
  }, [selectedOrder, config.settings.minimumMarginPct, customerMinMargins]);

  const allItemsAccepted = (selectedOrder ? objList<any>(selectedOrder.items).every(it => it.isAccepted) : false) || false;

  return (
    <div className="space-y-6">
      {/* Tab Bar */}
      <div className="flex flex-wrap gap-1 bg-white p-1.5 rounded-2xl shadow-sm border border-slate-200 w-fit max-w-full">
        <button
          onClick={() => setActiveTab('review')}
          className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeTab === 'review' ? 'bg-slate-900 text-white shadow-lg' : 'text-slate-400 hover:bg-slate-50'}`}
        >
          <i className="fa-solid fa-microscope mr-2"></i> Trade/Manufacture
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeTab === 'history' ? 'bg-slate-900 text-white shadow-lg' : 'text-slate-400 hover:bg-slate-50'}`}
        >
          <i className="fa-solid fa-clock-rotate-left mr-2"></i> Part History
        </button>
        <button
          onClick={() => setActiveTab('alter_items')}
          className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${activeTab === 'alter_items' ? 'bg-slate-900 text-white shadow-lg' : 'text-slate-400 hover:bg-slate-50'}`}
        >
          <i className="fa-solid fa-pen-ruler mr-2"></i> Line Items to be Altered
        </button>
      </div>

      {activeTab === 'history' ? (
        <PartHistory orders={orders.filter(o => o.status !== OrderStatus.REJECTED)} suppliers={suppliers} />
      ) : activeTab === 'alter_items' ? (
        <AlterLineItemsView orders={orders} onRefresh={() => fetchData(true)} />
      ) : (
        <>
          <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200 flex flex-col md:flex-row justify-between items-center gap-6">
            <div>
              <div className="flex flex-wrap items-center gap-4 mb-2">
                <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tight">Technical Workflow Registry</h2>
                <div className="flex gap-1 bg-slate-100 p-1 rounded-xl">
                  <button
                    onClick={() => setManufactureSubTab('blanket')}
                    className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase transition-all flex items-center gap-2 ${manufactureSubTab === 'blanket' ? 'bg-violet-600 text-white shadow-md' : 'text-slate-500 hover:text-slate-900'
                      }`}
                  >
                    <i className="fa-solid fa-scroll"></i> Blanket ({blanketOrdersCount})
                  </button>
                  <button
                    onClick={() => setManufactureSubTab('non_blanket')}
                    className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase transition-all flex items-center gap-2 ${manufactureSubTab === 'non_blanket' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-500 hover:text-slate-900'
                      }`}
                  >
                    <i className="fa-solid fa-boxes-stacked"></i> Non Blanket ({nonBlanketOrdersCount})
                  </button>
                </div>
              </div>
              <p className="text-xs font-bold text-slate-400 uppercase tracking-widest mt-1">
                {manufactureSubTab === 'blanket' ? 'Blanket Orders' : 'Non Blanket Orders'} • {queueOrders.length} Records Pending Engineering Study
              </p>
            </div>
            <div className="relative w-full md:w-96">
              <input
                type="text"
                placeholder="Search Registry..."
                className="w-full px-5 py-4 pl-12 bg-white border-2 border-slate-100 rounded-2xl outline-none focus:ring-4 focus:ring-blue-50 focus:border-blue-500 transition-all font-bold text-sm"
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
              />
              <i className="fa-solid fa-magnifying-glass absolute left-4 top-1/2 -translate-y-1/2 text-slate-300 text-lg"></i>
            </div>
          </div>

          <div className="bg-white rounded-[2rem] shadow-sm border border-slate-200 overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-slate-50 border-b border-slate-100 text-[10px] font-black uppercase text-slate-400 tracking-widest">
                <tr>
                  <th className="px-8 py-5 cursor-pointer group hover:text-blue-600 transition-colors" onClick={() => requestSort('id')}>
                    PO Identifier <SortIcon column="id" />
                  </th>
                  <th className="px-8 py-5 cursor-pointer group hover:text-blue-600 transition-colors" onClick={() => requestSort('orderDate')}>
                    PO Received <SortIcon column="orderDate" />
                  </th>
                  <th className="px-8 py-5 cursor-pointer group hover:text-blue-600 transition-colors" onClick={() => requestSort('customer')}>
                    Customer Entity <SortIcon column="customer" />
                  </th>
                  <th className="px-8 py-5">
                    Project Name
                  </th>
                  <th className="px-8 py-5 cursor-pointer group hover:text-blue-600 transition-colors" onClick={() => requestSort('lineCount')}>
                    Line Count <SortIcon column="lineCount" />
                  </th>
                  <th className="px-8 py-5">SLA Threshold</th>
                  <th className="px-8 py-5 text-right">BoM Status</th>
                </tr>
              </thead>

              <tbody className="divide-y divide-slate-50">
                {queueOrders.map(o => {
                  const acceptedCount = objList<any>(o.items).filter(it => it.isAccepted).length;
                  const progress = (acceptedCount / objList(o.items).length) * 100;
                  const isRolledBack = Boolean(o.rolledBackToLogged);

                  return (
                    <tr
                      key={o.id}
                      onClick={() => { setSelectedOrder(o); if (objList(o.items).length > 0) setSelectedItem(objList<any>(o.items)[0]); if (o.status === OrderStatus.LOGGED) openLoggedOrder(o); }}
                      className={`transition-all group ${
                        isRolledBack
                          ? 'opacity-60 bg-slate-100/80 hover:bg-slate-200/70 border-l-4 border-l-amber-500 cursor-pointer'
                          : o.status === OrderStatus.NEGATIVE_MARGIN
                          ? 'bg-rose-50/30 hover:bg-blue-50/40 cursor-pointer'
                          : 'hover:bg-blue-50/40 cursor-pointer'
                      }`}
                    >
                      <td className="px-8 py-6">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-black text-blue-600 uppercase">{o.internalOrderNumber}</span>
                          {(() => {
                            const poType = isOrderBlanket(o) ? 'Blanket' : getOrderPoType(o);
                            const cfg = getPoTypeConfig(poType);
                            return (
                              <span className={`text-[9px] font-black ${cfg.badgeClass} px-1.5 py-0.5 rounded border uppercase tracking-wider`}>
                                <i className={`fa-solid ${cfg.icon} text-[8px] mr-1`}></i>{cfg.shortLabel}
                              </span>
                            );
                          })()}
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold uppercase mt-1">Ref: {o.customerReferenceNumber || 'N/A'}</div>
                        {isRolledBack && (
                          <div className="mt-1.5 flex items-center gap-1">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wider bg-amber-100 text-amber-800 border border-amber-300 shadow-sm" title="Rolled back to Logged registry. Cannot be edited until the Order Management team updates it.">
                              <i className="fa-solid fa-lock text-[8px] text-amber-600"></i> Rolled Back — Pending Logging Update
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="px-8 py-6">
                        <div className="text-xs font-black text-slate-700">{o.orderDate ? new Date(o.orderDate).toLocaleDateString() : 'N/A'}</div>
                        <div className="text-[9px] text-slate-400 font-bold uppercase mt-1">FIFO Rank</div>
                      </td>

                      <td className="px-8 py-6">
                        <div className="font-black text-slate-800 text-sm tracking-tight">{o.customerName}</div>
                        {o.status === OrderStatus.WAITING_SUPPLIERS && (() => {
                          const itemsInFactoryCount = objList<any>(o.items).filter(i => {
                            const eff = getItemEffectiveStatus(i);
                            return ['WAITING_FACTORY', 'MANUFACTURING', 'MANUFACTURED'].includes(eff);
                          }).length;
                          return itemsInFactoryCount > 0 ? (
                            <div className="text-[9px] font-bold text-orange-600 mt-1 uppercase" title={`${itemsInFactoryCount} of ${objList(o.items).length} line items have all components ready for the factory.`}>
                              <i className="fa-solid fa-bolt mr-1"></i> {itemsInFactoryCount}/{objList(o.items).length} Items Factory-Ready
                            </div>
                          ) : null;
                        })()}
                      </td>
                      <td className="px-8 py-6">
                        {o.projectName ? (
                          <div className="text-xs font-black text-violet-600 flex items-center gap-1.5">
                            <i className="fa-solid fa-diagram-project text-[10px]"></i>
                            {o.projectName}
                          </div>
                        ) : (
                          <span className="text-[10px] text-slate-300 italic">—</span>
                        )}
                      </td>
                      <td className="px-8 py-6">
                        <div className="text-xs font-black text-slate-600">{objList(o.items).length} Positions</div>
                      </td>
                      <td className="px-8 py-6">
                        <ThresholdDisplay order={o} config={config} />
                      </td>
                      <td className="px-8 py-6">
                        <div className="flex items-center gap-4 justify-end">
                          {isRolledBack ? (
                            <span className="px-2.5 py-1 bg-amber-50 text-amber-700 text-[9px] font-black uppercase rounded-lg border border-amber-200 flex items-center gap-1.5">
                              <i className="fa-solid fa-clock-rotate-left text-[8px]"></i> Pending Logging
                            </span>
                          ) : (
                            <>
                              {o.status === OrderStatus.NEGATIVE_MARGIN && !marginBlanket(o, { contracts, orders }) && (
                                <span className="px-2 py-0.5 bg-rose-600 text-white text-[8px] font-black uppercase rounded animate-pulse">Margin Breach</span>
                              )}
                              <div className="flex-1 max-w-[100px] h-2 bg-slate-100 rounded-full overflow-hidden">
                                <div className={`h-full transition-all duration-700 ${progress === 100 ? 'bg-emerald-500' : 'bg-blue-500'}`} style={{ width: `${progress}%` }}></div>
                              </div>
                              <span className="text-[10px] font-black text-slate-400">{acceptedCount}/{objList(o.items).length}</span>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {queueOrders.length === 0 && (
              <div className="p-20 text-center flex flex-col items-center gap-4 text-slate-300">
                <i className="fa-solid fa-clipboard-check text-6xl opacity-10"></i>
                <p className="font-black text-xs uppercase tracking-[0.3em]">Engineering Queue Clear</p>
              </div>
            )}
          </div>

          {selectedOrder && (
            <div className="fixed inset-0 bg-slate-900/90 backdrop-blur-xl z-[100] flex items-center justify-center p-2 md:p-12 overflow-hidden animate-in fade-in duration-300">
              {/* R34 round 8 (validator 7, observation): phone width stacks the positions above the study and wraps the header; no horizontal scroll at 375 / 768 / 1366. */}
              <div data-testid="tr-study-modal" className="bg-white w-full min-w-0 max-w-7xl h-full rounded-[2rem] md:rounded-[3rem] shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-500 border border-white/20">

                <div className="px-4 md:px-8 py-4 md:py-5 bg-slate-900 text-white flex flex-wrap gap-3 justify-between items-center shrink-0">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-12 h-12 rounded-2xl bg-blue-600 flex items-center justify-center text-xl shadow-xl">
                      <i className="fa-solid fa-microscope"></i>
                    </div>
                    <div>
                      <div className="text-[9px] font-black uppercase tracking-[0.3em] text-blue-400 mb-0.5 leading-none">Active Engineering Study</div>
                      <h3 className="text-xl font-black tracking-tight leading-tight">{selectedOrder.customerName}</h3>
                      <div className="text-[9px] font-bold text-slate-400 mt-0.5 uppercase flex flex-wrap items-center gap-2">
                        <span className="bg-slate-800 px-2 py-0.5 rounded leading-none">ID: {selectedOrder.internalOrderNumber}</span>
                        <span className="bg-slate-800 px-2 py-0.5 rounded leading-none">PO: {selectedOrder.customerReferenceNumber}</span>
                        {(() => {
                          const poType = isOrderBlanket(selectedOrder) ? 'Blanket' : getOrderPoType(selectedOrder);
                          const cfg = getPoTypeConfig(poType);
                          return (
                            <span className={`px-2 py-0.5 rounded leading-none ${cfg.badgeClass} border text-[9px] font-black uppercase flex items-center gap-1`}>
                              <i className={`fa-solid ${cfg.icon} text-[8px]`}></i> {cfg.shortLabel}
                            </span>
                          );
                        })()}
                        <span className="bg-slate-800 px-2.5 py-0.5 rounded leading-none"><ThresholdDisplay order={selectedOrder} config={config} /></span>
                        {selectedOrder.googleDriveLink && (
                          <a
                            href={selectedOrder.googleDriveLink}
                            target="_blank"
                            rel="noreferrer"
                            className="bg-emerald-600 hover:bg-emerald-500 px-2 py-0.5 rounded leading-none text-white transition-colors"
                            title={selectedOrder.googleDriveFileName || 'Open attached PO in Google Drive'}
                          >
                            Open PO
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {!selectedOrder.rolledBackToLogged && canRollbackToLogged(currentUser?.roles) && !rollbackToLoggedStateRefusal(selectedOrder, orders) && (
                      <button
                        data-testid="tr-rollback-btn"
                        onClick={handleInitiateRollback}
                        className="px-4 py-2 bg-rose-600 text-white font-black text-[10px] uppercase rounded-xl hover:bg-rose-700 transition-all flex items-center gap-2"
                      >
                        <i className="fa-solid fa-rotate-left"></i> Rollback to Logged Registry
                      </button>
                    )}
                    <button
                      onClick={() => { setSelectedOrder(null); setSelectedItem(null); }}
                      className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center transition-all text-white"
                    >
                      <i className="fa-solid fa-xmark text-base"></i>
                    </button>
                  </div>
                </div>

                {selectedOrder.rolledBackToLogged && (
                  <div className="px-8 py-3.5 bg-amber-500 text-white flex items-center justify-between gap-4 shrink-0 shadow-md">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 rounded-xl bg-amber-600/60 flex items-center justify-center text-base shrink-0">
                        <i className="fa-solid fa-lock"></i>
                      </div>
                      <div>
                        <div className="text-[10px] font-black uppercase tracking-widest text-amber-100">Order Locked After Rollback</div>
                        <div className="text-xs font-bold">This PO was rolled back to Logged. It cannot be edited until the Order Management (Logging) team updates it.</div>
                      </div>
                    </div>
                    <span className="px-3 py-1 bg-amber-600 rounded-lg text-[9px] font-black uppercase tracking-wider text-amber-100 border border-amber-400 shrink-0">
                      Read Only Mode
                    </span>
                  </div>
                )}

                <div className="flex-1 flex flex-col md:flex-row overflow-y-auto md:overflow-hidden min-w-0">
                  <div className="w-full md:w-80 shrink-0 max-h-60 md:max-h-none bg-slate-50 border-b md:border-b-0 md:border-r border-slate-100 flex flex-col overflow-hidden">
                    <div className="p-6 border-b border-slate-200">
                      <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Order Positions</h4>
                    </div>
                    <div className="flex-1 overflow-y-auto p-4 space-y-2 custom-scrollbar">
                      {objList<any>(selectedOrder.items).map(item => {
                        const itemCost = partsView(item.components)?.reduce((s, c) => s + (c.quantity * c.unitCost), 0) || 0;
                        // R34 round 6 (O1, C23): component costs are L.E.; the line price is in the order currency -> compare in L.E.
                        const itemRev = getItemEffectiveQty(item) * item.pricePerUnit * orderFxRate(selectedOrder);
                        const isItemNegative = itemRev > 0 && itemCost > itemRev;

                        return (
                          <button
                            key={item.id}
                            onClick={() => setSelectedItem(item)}
                            className={`w-full text-left p-5 rounded-2xl border transition-all flex flex-col gap-1 relative overflow-hidden group ${selectedItem?.id === item.id ? 'bg-indigo-600 border-indigo-700 shadow-xl' : 'bg-white border-slate-100 hover:border-slate-300'}`}
                          >
                            <div className="flex justify-between items-center mb-1">
                              <span className={`text-[8px] font-mono font-black uppercase ${selectedItem?.id === item.id ? 'text-indigo-200' : 'text-blue-500'}`}>{plainText(item.orderNumber)}</span>
                              {item.isAccepted && <i className={`fa-solid fa-circle-check text-[10px] ${selectedItem?.id === item.id ? 'text-white' : 'text-emerald-500'}`}></i>}
                            </div>
                            <div className={`text-sm font-black tracking-tight leading-tight ${selectedItem?.id === item.id ? 'text-white' : 'text-slate-800'}`}>{plainText(item.description)}</div>
                            {isItemNegative && (
                              <div data-testid="tr-item-breach" className="mt-1 text-[8px] font-black text-rose-500 uppercase bg-rose-50 px-1.5 py-0.5 rounded border border-rose-100">Profitability Integrity Breach</div>
                            )}
                            <div className={`text-[9px] font-bold mt-2 flex justify-between ${selectedItem?.id === item.id ? 'text-indigo-200' : 'text-slate-400'}`}>
                              <span>{getItemEffectiveQty(item)} {plainText(item.unit)}</span>
                              <span className="uppercase">{item.isAccepted ? 'Ready' : 'In Study'}</span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex-1 min-w-0 md:overflow-y-auto p-4 md:p-10 space-y-8 custom-scrollbar bg-slate-50/30">
                    {selectedItem ? (
                      <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in slide-in-from-right-4 duration-500">
                        <div className="flex justify-between items-end border-b-2 border-slate-100 pb-6">
                          <div>
                            <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] mb-1">Studying Line Item</h4>
                            <h2 className="text-3xl font-black text-slate-800 tracking-tight">{plainText(selectedItem.description)}</h2>
                            {selectedOrder.googleDriveFileId && (
                              <div className="mt-5 rounded-[2rem] border border-slate-200 overflow-hidden bg-white shadow-sm">
                                <button
                                  type="button"
                                  onClick={() => setIsPoPreviewExpanded(prev => !prev)}
                                  className="w-full px-4 py-3 bg-slate-50 border-b border-slate-100 flex items-center justify-between hover:bg-slate-100 transition-colors"
                                >
                                  <div>
                                    <div className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-400">Attached PO Preview</div>
                                    <div className="text-[9px] font-bold text-slate-500 uppercase tracking-widest">
                                      {selectedOrder.googleDriveFileName || 'Google Drive attachment'}
                                    </div>
                                  </div>
                                  <span className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-[10px] font-black uppercase tracking-widest">
                                    {isPoPreviewExpanded ? 'Collapse' : 'Expand'}
                                  </span>
                                </button>
                                {isPoPreviewExpanded && (
                                  <div className="p-3 space-y-3">
                                    <div className="flex items-center justify-between gap-3">
                                      <span className="text-[10px] font-black uppercase tracking-widest text-slate-400">
                                        Preview loads inside the app
                                      </span>
                                      <a
                                        href={`https://drive.google.com/file/d/${selectedOrder.googleDriveFileId}/view`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-[10px] font-black uppercase tracking-widest hover:bg-slate-700 transition-colors"
                                      >
                                        Open Full View
                                      </a>
                                    </div>
                                    <iframe
                                      title="Attached PO Preview"
                                      src={`https://drive.google.com/file/d/${selectedOrder.googleDriveFileId}/preview`}
                                      className="w-full h-[520px] bg-white rounded-[1.5rem] border border-slate-100"
                                    />
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                          <div className="text-right">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Accumulated BoM Cost</p>
                            <div className="text-4xl font-black text-slate-900" data-testid="tr-bom-cost">
                              {partsView(selectedItem.components)?.reduce((s, c) => s + (c.quantity * c.unitCost), 0).toLocaleString()} <span className="text-sm font-bold opacity-30">L.E.</span>
                            </div>
                          </div>
                        </div>

                        {selectedOrder.rolledBackToLogged ? (
                          <div className="bg-white p-8 rounded-[2.5rem] border border-amber-200 shadow-sm flex items-center gap-5">
                            <div className="w-14 h-14 bg-amber-100 text-amber-600 rounded-2xl flex items-center justify-center text-2xl shrink-0">
                              <i className="fa-solid fa-lock"></i>
                            </div>
                            <div>
                              <h4 className="text-sm font-black text-amber-950 uppercase tracking-wide">Technical Study Locked</h4>
                              <p className="text-xs text-amber-700 font-medium mt-1">
                                This order was rolled back to Logged registry. It cannot be edited until the Order Management (Logging) team updates it.
                              </p>
                            </div>
                          </div>
                        ) : (!selectedItem.isAccepted || (selectedItem.productionType === 'MANUFACTURING' || selectedItem.productionType === 'OUTSOURCING' || Boolean(selectedOrder.blanketOrder))) && (

                          <div className="bg-white p-4 md:p-8 rounded-[2.5rem] border border-slate-200 shadow-xl space-y-6">
                            <div className="flex flex-wrap gap-3 justify-between items-center border-b border-slate-100 pb-4">
                              <div className="flex flex-wrap items-center gap-3 md:gap-6 min-w-0">
                                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Workflow Mode</h4>
                                <div className="flex flex-wrap bg-slate-100 p-1 rounded-xl">
                                  <button
                                    onClick={() => dataService.setProductionType(selectedOrder.id, selectedItem.id, 'TRADING').then(o => updateOrderInState(o))}
                                    className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase transition-all ${selectedItem.productionType === 'TRADING' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                                  >
                                    <i className="fa-solid fa-cart-shopping mr-2"></i> Trading
                                  </button>
                                  <button
                                    onClick={() => {
                                      if (selectedItem.productionType === 'TRADING' && selectedItem.components?.length && !selectedOrder.blanketOrder) {
                                        if (!confirm("Switching to Outsourcing will remove the automatically generated mirror component. Continue?")) return;
                                      }
                                      dataService.setProductionType(selectedOrder.id, selectedItem.id, 'OUTSOURCING').then(o => updateOrderInState(o));
                                    }}
                                    className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase transition-all ${selectedItem.productionType === 'OUTSOURCING' ? 'bg-white text-violet-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                                  >
                                    <i className="fa-solid fa-handshake mr-2"></i> Outsourcing
                                  </button>
                                  <button
                                    onClick={() => {
                                      if (selectedItem.productionType === 'TRADING' && selectedItem.components?.length && !selectedOrder.blanketOrder) {
                                        if (!confirm("Switching to Manufacturing will remove the automatically generated mirror component. Continue?")) return;
                                      }
                                      dataService.setProductionType(selectedOrder.id, selectedItem.id, 'MANUFACTURING').then(o => updateOrderInState(o));
                                    }}
                                    className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase transition-all ${selectedItem.productionType === 'MANUFACTURING' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                                  >
                                    <i className="fa-solid fa-gears mr-2"></i> Manufacturing
                                  </button>
                                </div>
                              </div>
                              <div className="text-[10px] font-bold text-blue-600 uppercase tracking-tight">
                                <i className="fa-solid fa-brain-circuit mr-1"></i> {selectedOrder.blanketOrder ? (selectedItem.productionType === 'TRADING' ? 'Blanket Trade Sourcing Active' : selectedItem.productionType === 'OUTSOURCING' ? 'Blanket Outsourcing Active' : 'Blanket Manufacturing Active') : (selectedItem.productionType === 'TRADING' ? 'Trading Mirror Active' : 'Sourcing Engine Active')}
                              </div>

                            </div>

                            {(selectedItem.productionType === 'MANUFACTURING' || selectedItem.productionType === 'OUTSOURCING' || (selectedOrder.blanketOrder && selectedItem.productionType === 'TRADING')) && (

                              <div className="flex justify-between items-center border-b border-slate-100 pb-4">
                                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Add Components / Services</h4>
                              </div>
                            )}                            {selectedItem.productionType === 'OUTSOURCING' ? (
                              <div className="space-y-4 w-full">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                  <div className="w-full space-y-1.5">
                                    <label className="text-[9px] font-black text-violet-600 uppercase ml-1">Contract ID</label>
                                    <div className="p-4 border-2 border-violet-100 rounded-2xl text-sm font-mono font-black text-violet-900 bg-violet-50/50 flex items-center gap-2">
                                      <i className="fa-solid fa-file-contract text-violet-400"></i>
                                      <span>{selectedOrder?.contractId || selectedOrder?.blanketContractId || selectedOrder?.customerReferenceNumber || 'N/A'}</span>
                                    </div>
                                  </div>
                                  <div className="w-full space-y-1.5">
                                    <label className="text-[9px] font-black text-violet-600 uppercase ml-1">PO Number</label>
                                    <div className="p-4 border-2 border-violet-100 rounded-2xl text-sm font-mono font-black text-violet-900 bg-violet-50/50 flex items-center gap-2">
                                      <i className="fa-solid fa-hashtag text-violet-400"></i>
                                      <span>{selectedOrder?.customerReferenceNumber || selectedOrder?.internalOrderNumber || 'N/A'}</span>
                                    </div>
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-violet-50/50 border border-violet-100 rounded-2xl">
                                  <div>
                                    <div className="text-[10px] font-black text-violet-900 uppercase tracking-wider flex items-center gap-2">
                                      <i className="fa-solid fa-file-excel text-violet-600"></i> Outsourcing Cost Sheet
                                    </div>
                                    <div className="text-xs text-violet-600 font-medium mt-0.5">
                                      {selectedItem.costSheetFileName ? (
                                        <span className="font-bold text-slate-800">{selectedItem.costSheetFileName}</span>
                                      ) : (
                                        'No cost sheet file attached yet'
                                      )}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    {selectedItem.costSheetFile && (
                                      <a
                                        href={selectedItem.costSheetFile}
                                        download={selectedItem.costSheetFileName || 'cost-sheet'}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-all shadow-sm flex items-center gap-2"
                                      >
                                        <i className="fa-solid fa-download"></i> View / Download
                                      </a>
                                    )}
                                    <label className="px-4 py-2.5 bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-[10px] font-black uppercase tracking-wider transition-all shadow-sm cursor-pointer flex items-center gap-2">
                                      <i className="fa-solid fa-cloud-arrow-up"></i>
                                      {selectedItem.costSheetFile ? 'Replace Cost Sheet' : 'Upload Cost Sheet'}
                                      <input
                                        type="file"
                                        accept=".xlsx,.xls,.csv,.pdf,.doc,.docx"
                                        className="hidden"
                                        onChange={async (e) => {
                                          const file = e.target.files?.[0];
                                          if (!file || !selectedOrder || !selectedItem) return;
                                          try {
                                            setIsProcessing(true);
                                            const updated = await dataService.uploadCostSheet(selectedOrder.id, selectedItem.id, file, file.name);
                                            updateOrderInState(updated);
                                          } catch (err: any) {
                                            alert(err.message || 'Failed to upload cost sheet');
                                          } finally {
                                            setIsProcessing(false);
                                          }
                                        }}
                                      />
                                    </label>
                                    {selectedItem.costSheetFile && (
                                      <button
                                        onClick={async () => {
                                          if (!confirm("Are you sure you want to remove the uploaded cost sheet?")) return;
                                          try {
                                            setIsProcessing(true);
                                            const updated = await dataService.uploadCostSheet(selectedOrder.id, selectedItem.id, null, null);
                                            updateOrderInState(updated);
                                          } catch (err: any) {
                                            alert(err.message || 'Failed to remove cost sheet');
                                          } finally {
                                            setIsProcessing(false);
                                          }
                                        }}
                                        className="p-2.5 text-rose-500 hover:bg-rose-50 rounded-xl transition-all"
                                        title="Remove Cost Sheet"
                                      >
                                        <i className="fa-solid fa-trash-can"></i>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </div>
                            ) : (
                              <div className="flex flex-col md:flex-row gap-4 w-full">
                                <div className="w-full md:w-24 space-y-1.5">
                                  <label className="text-[9px] font-black text-slate-400 uppercase ml-1">Quantity</label>
                                  <input
                                    type="number"
                                    className="w-full p-4 border-2 border-slate-100 rounded-2xl text-sm font-black outline-none focus:border-blue-500 transition-all text-center"
                                    value={compQty}
                                    onChange={e => setCompQty(parseInt(e.target.value) || 1)}
                                  />
                                </div>
                                <div className="flex-1 space-y-1.5">
                                  <label className="text-[9px] font-black uppercase ml-1 text-slate-400">Search Sourcing Catalogs (Stock or Market)</label>
                                  <div className="flex gap-2 relative">
                                    <input
                                      type="text"
                                      placeholder="Mfr. Part Number..."
                                      className="w-1/3 p-4 border-2 border-blue-50 rounded-2xl text-sm font-mono outline-none transition-all placeholder:font-sans placeholder:text-slate-300 text-blue-800 focus:border-blue-500"
                                      value={partNumSearch}
                                      onChange={e => { setPartNumSearch(e.target.value); setSelectedCatalogMatch(null); setShowCompSuggestions(true); }}
                                      onFocus={() => setShowCompSuggestions(true)}
                                    />
                                    <div className="relative flex-1 group">
                                      <textarea
                                        placeholder="Enter component SKU or Name..."
                                        className="w-full p-4 pl-12 border-2 border-slate-100 rounded-2xl text-sm font-bold outline-none focus:border-blue-500 transition-all resize-none min-h-[58px]"
                                        rows={1}
                                        value={compSearch}
                                        onChange={e => { setCompSearch(e.target.value); setSelectedCatalogMatch(null); setShowCompSuggestions(true); }}
                                        onFocus={() => setShowCompSuggestions(true)}
                                      />
                                      <i className="fa-solid fa-search absolute left-4 top-5 text-slate-300"></i>
                                    </div>

                                    {showCompSuggestions && (rankedSuggestions.length > 0 || (compSearch || partNumSearch)) && (
                                      <div className="absolute top-14 left-0 right-0 mt-3 bg-white border border-slate-200 rounded-[2rem] shadow-2xl z-[110] overflow-hidden divide-y divide-slate-50 max-h-80 overflow-y-auto animate-in slide-in-from-top-2 duration-300">
                                        {rankedSuggestions.map((suggestion) => {
                                          if (suggestion.type === 'INVENTORY') {
                                            const i = suggestion.inventory;
                                            const available = i.quantityInStock - (i.quantityReserved || 0);
                                            const isLow = available > 0 && available <= compQty;
                                            const isOut = available <= 0;
                                            return (
                                              <button key={`inv-${i.id}`} onMouseDown={() => handleAddComponent(i)} className={`w-full text-left p-5 hover:bg-blue-50 flex justify-between items-center group transition-colors ${isOut ? 'opacity-50' : ''}`}>
                                                <div>
                                                  <div className="font-black text-slate-800 group-hover:text-blue-600 text-xs">{i.description}</div>
                                                  <div className="text-[10px] font-bold text-slate-400 mt-1 uppercase flex gap-4">
                                                    <span className="font-mono font-bold text-blue-700">SKU: {i.sku}</span>
                                                    <span className={`font-black ${isOut ? 'text-rose-500' : isLow ? 'text-amber-500' : 'text-emerald-600'}`}>
                                                      Available: {available} {plainText(i.unit)}
                                                    </span>
                                                    {(i.quantityReserved || 0) > 0 && (
                                                      <span className="text-blue-500">Reserved: {i.quantityReserved}</span>
                                                    )}
                                                  </div>
                                                </div>
                                                <div className="flex flex-col items-end gap-1">
                                                  <span className={`text-[8px] font-black uppercase px-2 py-0.5 rounded-full ${isOut ? 'bg-rose-100 text-rose-600' : 'bg-blue-100 text-blue-700'}`}>
                                                    {isOut ? 'Out of Stock' : 'In-Stock Catalog'}
                                                  </span>
                                                  <div className="text-[9px] font-black text-slate-800">L.E. {i.lastCost?.toLocaleString()}</div>
                                                </div>
                                              </button>
                                            );
                                          }

                                          if (suggestion.type === 'SUPPLIER') {
                                            const { supplier, part } = suggestion;
                                            return (
                                              <button key={`supp-${part.id || `${supplier.id}-${part.partNumber}`}`} onMouseDown={() => handleAddSupplierPart(supplier, part)} className="w-full text-left p-5 hover:bg-amber-50 flex justify-between items-center group transition-colors">
                                                <div>
                                                  <div className="font-black text-slate-800 group-hover:text-amber-700 text-xs">{part.description}</div>
                                                  <div className="text-[10px] font-bold text-slate-400 mt-1 uppercase flex gap-4 flex-wrap">
                                                    <span className="text-amber-800 font-mono font-bold">Part / SKU: {part.partNumber}</span>
                                                    <span>Vendor: {supplier.name}</span>
                                                    <span className="text-amber-600 font-black">L.E. {part.price?.toLocaleString()}</span>
                                                  </div>
                                                </div>
                                                <div className="flex flex-col items-end gap-1">
                                                  <span className="text-[8px] font-black uppercase px-2 py-0.5 bg-amber-100 text-amber-700 rounded-full">Procurement Market</span>
                                                  <button
                                                    onMouseDown={(e) => { e.stopPropagation(); openHistory(part.description, part.partNumber); }}
                                                    className="text-[9px] font-black text-blue-600 hover:underline"
                                                  >
                                                    View History
                                                  </button>
                                                </div>
                                              </button>
                                            );
                                          }

                                          if (suggestion.type === 'STOCK_ORDER') {
                                            const { comp, order: stockOrd, isInStock, availableQty, purchaseDate } = suggestion;
                                            const partNumber = comp.supplierPartNumber || comp.componentNumber || 'N/A';

                                            let statusLabel = 'In Transition';
                                            let statusBadge = 'bg-slate-100 text-slate-700 border border-slate-300';
                                            let statusIcon = 'fa-solid fa-clock text-slate-500';

                                            if (isInStock || comp.status === 'RECEIVED' || comp.status === 'IN_STOCK') {
                                              statusLabel = 'Received in Stock';
                                              statusBadge = 'bg-emerald-100 text-emerald-800 border border-emerald-300';
                                              statusIcon = 'fa-solid fa-circle-check text-emerald-600';
                                            } else if (comp.status === 'ORDERED') {
                                              statusLabel = comp.poNumber ? `In Transit / PO Issued (${comp.poNumber})` : 'In Transit / PO Issued';
                                              statusBadge = 'bg-indigo-100 text-indigo-800 border border-indigo-300';
                                              statusIcon = 'fa-solid fa-truck-fast text-indigo-600';
                                            } else if (comp.status === 'AWARDED') {
                                              statusLabel = 'In Procurement (Awarded)';
                                              statusBadge = 'bg-amber-100 text-amber-800 border border-amber-300';
                                              statusIcon = 'fa-solid fa-award text-amber-600';
                                            } else if (comp.status === 'RFP_SENT') {
                                              statusLabel = 'In Procurement (RFP Sent)';
                                              statusBadge = 'bg-blue-100 text-blue-800 border border-blue-300';
                                              statusIcon = 'fa-solid fa-paper-plane text-blue-600';
                                            } else if (comp.status === 'PENDING_OFFER') {
                                              statusLabel = 'In Procurement (Pending Offer)';
                                              statusBadge = 'bg-slate-100 text-slate-700 border border-slate-300';
                                              statusIcon = 'fa-solid fa-clock text-slate-500';
                                            } else if (comp.status === 'NEW') {
                                              statusLabel = 'In Technical Review';
                                              statusBadge = 'bg-blue-50 text-blue-700 border border-blue-200';
                                              statusIcon = 'fa-solid fa-microscope text-blue-500';
                                            } else if (comp.status === 'RESERVED') {
                                              statusLabel = 'Reserved';
                                              statusBadge = 'bg-cyan-100 text-cyan-800 border border-cyan-300';
                                              statusIcon = 'fa-solid fa-lock text-cyan-600';
                                            }

                                            return (
                                              <button
                                                key={`stock-comp-${comp.id || `${stockOrd.id}-${partNumber}`}`}
                                                onMouseDown={() => handleAddStockOrderComponent(comp, stockOrd, isInStock, availableQty)}
                                                className="w-full text-left p-5 hover:bg-emerald-50/70 flex justify-between items-center group transition-colors"
                                              >
                                                <div>
                                                  <div className="font-black text-slate-800 group-hover:text-emerald-700 text-xs flex items-center gap-2">
                                                    <span>{plainText(comp.description)}</span>
                                                    <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1">
                                                      <i className="fa-solid fa-boxes-stacked text-[8px]"></i>
                                                      Stock Order: {stockOrd.customerReferenceNumber || stockOrd.internalOrderNumber}
                                                    </span>
                                                  </div>
                                                  <div className="text-[10px] font-bold text-slate-400 mt-1 uppercase flex gap-3 flex-wrap items-center">
                                                    <span className="text-emerald-800 font-mono font-bold">Part / SKU: {partNumber}</span>
                                                    <span className="font-black text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                                                      Available: {availableQty} {plainText(comp.unit) || 'pcs'}
                                                    </span>
                                                    <span className="text-slate-600 font-bold">
                                                      Cost: L.E. {numOf(comp.unitCost).toLocaleString()}
                                                    </span>
                                                    {comp.poNumber && (
                                                      <span className="text-indigo-700 font-mono font-black">
                                                        PO#: {plainText(comp.poNumber)}
                                                      </span>
                                                    )}
                                                    {comp.supplierName && (
                                                      <span className="text-slate-500">
                                                        Supplier: {plainText(comp.supplierName)}
                                                      </span>
                                                    )}
                                                    {purchaseDate && !isInStock && (
                                                      <span className="text-slate-400 font-medium flex items-center gap-1">
                                                        <i className="fa-solid fa-clock text-[9px]"></i>
                                                        {new Date(purchaseDate).toLocaleDateString()}
                                                      </span>
                                                    )}
                                                  </div>
                                                </div>
                                                <div className="flex flex-col items-end gap-1 shrink-0 ml-3">
                                                  <span className={`text-[8px] font-black uppercase px-2.5 py-1 rounded-full flex items-center gap-1.5 shadow-sm ${statusBadge}`}>
                                                    <i className={statusIcon}></i>
                                                    {statusLabel}
                                                  </span>
                                                  <div className="text-[9px] font-black text-slate-800">
                                                    L.E. {(comp.unitCost || 0).toLocaleString()}
                                                  </div>
                                                </div>
                                              </button>
                                            );
                                          }

                                          return null;
                                        })}
                                        <button
                                          onMouseDown={handleAddCustomProcurement}
                                          disabled={!compSearch.trim() && !partNumSearch.trim()}
                                          className="w-full text-left p-5 bg-slate-900 hover:bg-black text-white flex justify-between items-center transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                          <div>
                                            <div className="font-black text-xs">Request custom component: "{compSearch || 'Custom Part'}"</div>
                                            <div className="text-[10px] font-bold text-slate-400 mt-1 uppercase">Initialize new sourcing workflow</div>
                                          </div>
                                          <i className="fa-solid fa-plus-circle text-blue-400 text-xl"></i>
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>
                            )}

                            {selectedItem.productionType === 'OUTSOURCING' && (
                              <div className="flex flex-col gap-4 animate-in fade-in slide-in-from-top-2 duration-300 w-full mt-4">
                                <div className="flex flex-col md:flex-row gap-4 items-end">
                                  <div className="w-full md:w-32 space-y-1.5 px-1">
                                    <div className="flex justify-between items-center ml-1">
                                      <label className="text-[9px] font-black text-violet-400 uppercase">
                                        Duration {!compDurationVal && <span className="text-rose-500">*</span>}
                                      </label>
                                      <div className="flex bg-violet-50 p-0.5 rounded-lg border border-violet-100 scale-90 origin-right shrink-0">
                                        <button
                                          onClick={() => {
                                            if (compDurationUnit === 'Years' && compDurationVal) {
                                              const v = parseFloat(compDurationVal.toString());
                                              setCompDurationVal(Math.round(v * 12));
                                            }
                                            setCompDurationUnit('Months');
                                          }}
                                          className={`px-1.5 py-0.5 rounded-md text-[8px] font-black uppercase transition-all ${compDurationUnit === 'Months' ? 'bg-white text-violet-600 shadow-sm border border-violet-100' : 'text-slate-400 hover:text-slate-600'}`}
                                        >
                                          Mo
                                        </button>
                                        <button
                                          onClick={() => {
                                            if (compDurationUnit === 'Months' && compDurationVal) {
                                              const v = parseInt(compDurationVal.toString());
                                              setCompDurationVal(parseFloat((v / 12).toFixed(2)));
                                            }
                                            setCompDurationUnit('Years');
                                          }}
                                          className={`px-1.5 py-0.5 rounded-md text-[8px] font-black uppercase transition-all ${compDurationUnit === 'Years' ? 'bg-white text-violet-600 shadow-sm border border-violet-100' : 'text-slate-400 hover:text-slate-600'}`}
                                        >
                                          Yr
                                        </button>
                                      </div>
                                    </div>
                                    <input
                                      type="number"
                                      placeholder="0"
                                      step={compDurationUnit === 'Months' ? "1" : "0.01"}
                                      className="w-full h-[58px] p-4 border-2 border-violet-50 rounded-2xl text-sm font-black outline-none focus:border-violet-500 transition-all bg-violet-50/20 text-center"
                                      value={compDurationVal}
                                      onChange={e => {
                                        const raw = e.target.value;
                                        if (compDurationUnit === 'Months') {
                                          setCompDurationVal(parseInt(raw) || '');
                                        } else {
                                          setCompDurationVal(parseFloat(raw) || '');
                                        }
                                      }}
                                    />
                                  </div>
                                  <div className="w-full md:w-80 space-y-1.5 px-1">
                                    <label className="text-[9px] font-black text-violet-400 uppercase ml-1">
                                      Scope of Work Summary {!compScope.trim() && <span className="text-rose-500">*</span>}
                                    </label>
                                    <textarea
                                      placeholder="Detailed scope (Required)..."
                                      className="w-full p-4 border-2 border-violet-50 rounded-2xl text-sm font-bold outline-none focus:border-violet-500 transition-all bg-violet-50/20 resize-none h-[58px]"
                                      value={compScope}
                                      onChange={e => setCompScope(e.target.value)}
                                    />
                                  </div>
                                  <div className="shrink-0 px-1">
                                    <button
                                      onClick={handleAddCustomProcurement}
                                      disabled={!(selectedItem?.costSheetFile || selectedItem?.costSheetText) && (!compDurationVal || !compScope.trim())}
                                      className="px-6 h-[58px] bg-violet-600 hover:bg-violet-700 text-white rounded-xl text-[10px] font-black uppercase tracking-widest shadow-md shadow-violet-100 transition-all active:scale-95 flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed"
                                      title="Add to BoM — upload a cost sheet, or fill Duration and Scope of Work"
                                    >
                                      <i className="fa-solid fa-plus text-xs"></i>
                                      Add
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )}

                            {selectedItem.productionType === 'TRADING' && !selectedOrder.blanketOrder && (
                              <div className="p-4 bg-blue-50 border border-blue-100 rounded-2xl flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                  <div className="w-10 h-10 bg-blue-100 rounded-full flex items-center justify-center text-blue-600">
                                    <i className="fa-solid fa-repeat animate-spin-slow"></i>
                                  </div>
                                  <div>
                                    <div className="text-[10px] font-black text-blue-900 uppercase">Trading Mode Active</div>
                                    <div className="text-xs text-blue-600 font-medium italic">Component is automatically mirrored from the line item descriptor.</div>
                                  </div>
                                </div>
                                <div className="text-[10px] font-black text-blue-400 uppercase tracking-widest bg-white px-3 py-1 rounded-lg border border-blue-50">Locked for Trading</div>
                              </div>
                            )}

                            {selectedItem.productionType === 'TRADING' && selectedOrder.blanketOrder && (
                              <div className="p-4 bg-teal-50 border border-teal-100 rounded-2xl flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                  <div className="w-10 h-10 bg-teal-100 rounded-full flex items-center justify-center text-teal-600">
                                    <i className="fa-solid fa-cart-shopping"></i>
                                  </div>
                                  <div>
                                    <div className="text-[10px] font-black text-teal-900 uppercase">Blanket Order Trade Mode Active</div>
                                    <div className="text-xs text-teal-600 font-medium">Add trade components with any quantity required for this blanket order. These components will proceed through standard trade procurement.</div>
                                  </div>
                                </div>
                                <div className="text-[10px] font-black text-teal-700 uppercase tracking-widest bg-white px-3 py-1 rounded-lg border border-teal-100 shadow-sm">Blanket Trade Active</div>
                              </div>
                            )}

                          </div>
                        )}

                        <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-x-auto">
                          <div className="p-6 bg-slate-900 text-slate-400 text-[10px] font-black uppercase tracking-widest flex flex-wrap gap-2 justify-between items-center">
                            <span>Bill of Materials (BoM) Study</span>
                            {selectedItem.isAccepted && <span className="text-emerald-400 flex items-center gap-2"><i className="fa-solid fa-lock"></i> Accepted Configuration</span>}
                          </div>
                          <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 border-b border-slate-100 text-[9px] font-black uppercase text-slate-400 tracking-widest">
                              <tr>
                                <th className="px-6 py-4">Component Descriptor</th>
                                <th className="px-6 py-4">Source</th>
                                <th className="px-6 py-4 text-center">Qty</th>
                                <th className="px-6 py-4 text-right">Unit Cost</th>
                                <th className="px-6 py-4 text-right">Subtotal</th>
                                <th className="px-6 py-4 w-10"></th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {partsView(selectedItem.components)?.map(c => (
                                <tr key={c.id} className="group hover:bg-slate-50/50 transition-colors">
                                  <td className="px-6 py-4">
                                    <div className="font-black text-slate-800 text-xs">
                                      {selectedItem.productionType === 'OUTSOURCING' && plainText(c.scopeOfWork) ? plainText(c.scopeOfWork) : plainText(c.description)}
                                    </div>
                                    <div className="flex flex-col gap-0.5 mt-1">
                                      <div className="font-mono text-[9px] text-blue-500">
                                        {selectedItem.productionType === 'OUTSOURCING' ? (plainText(c.contractNumber) || plainText(c.componentNumber)) : plainText(c.componentNumber)}
                                      </div>
                                      {selectedItem.productionType === 'OUTSOURCING' && (c.contractDuration || c.contractStartDate) && (
                                        <div className="flex flex-col gap-1 mt-1">
                                          {c.contractStartDate && (
                                            <div className="text-[8px] font-black text-purple-600 uppercase bg-purple-50 px-2 py-0.5 rounded-lg w-fit border border-purple-200">
                                              <i className="fa-solid fa-calendar-check mr-1"></i>Start: {new Date(c.contractStartDate).toLocaleDateString()}
                                            </div>
                                          )}
                                          {c.contractDuration && (
                                            <div className="text-[8px] font-black text-violet-600 uppercase bg-violet-50 px-2 py-0.5 rounded-lg w-fit border border-violet-200">
                                              <i className="fa-solid fa-hourglass-end mr-1"></i>Duration: {plainText(c.contractDuration)}
                                            </div>
                                          )}
                                          {c.contractStartDate && c.contractDuration && (() => {
                                            const endDate = calculateContractEndDate(c.contractStartDate, c.contractDuration);
                                            return endDate ? (
                                              <div className="text-[8px] font-black text-emerald-600 uppercase bg-emerald-100 px-2 py-0.5 rounded-lg w-fit border border-emerald-300 shadow-sm">
                                                <i className="fa-solid fa-flag-checkered mr-1"></i>End: {endDate.toLocaleDateString()} ✓
                                              </div>
                                            ) : null;
                                          })()}
                                        </div>
                                      )}
                                      {selectedItem.productionType !== 'OUTSOURCING' && c.supplierPartNumber && c.supplierPartNumber !== c.componentNumber && (
                                        <div className="font-mono text-[9px] text-amber-600 font-bold uppercase tracking-widest">MFR P/N: {plainText(c.supplierPartNumber)}</div>
                                      )}
                                    </div>

                                  </td>
                                  <td className="px-6 py-4">
                                    <span className={`px-2 py-0.5 rounded text-[8px] font-black uppercase border ${c.source === 'STOCK' ? 'bg-blue-50 text-blue-600 border-blue-100' : 'bg-amber-50 text-amber-600 border-amber-100'}`}>{plainText(c.source)}</span>
                                  </td>
                                  <td className="px-6 py-4 text-center font-bold text-slate-700">{plainText(c.quantity)} <span className="text-[10px] text-slate-400 font-normal">{plainText(c.unit)}</span></td>
                                  <td className="px-6 py-4 text-right font-black text-slate-500">{numOf(c.unitCost).toLocaleString()}</td>
                                  <td className="px-6 py-4 text-right font-black text-slate-900">{(c.quantity * c.unitCost).toLocaleString()}</td>
                                  <td className="px-6 py-4 text-right">
                                    {!selectedOrder.rolledBackToLogged && (
                                      <div className="flex justify-end gap-2">
                                        <button
                                          onClick={() => startEditingComponent(c)}
                                          className="p-2 text-slate-300 hover:text-blue-500 transition-colors"
                                        >
                                          <i className="fa-solid fa-pen-to-square"></i>
                                        </button>
                                        <button
                                          onClick={() => dataService.removeComponent(selectedOrder.id, selectedItem.id, c.id).then(o => updateOrderInState(o))}
                                          className="p-2 text-slate-300 hover:text-rose-500 transition-colors"
                                        >
                                          <i className="fa-solid fa-trash-can"></i>
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              ))}
                              {(!Array.isArray(selectedItem.components) || selectedItem.components.length === 0) && (
                                <tr>
                                  <td colSpan={6} className="px-6 py-16 text-center">
                                    <div className="flex flex-col items-center gap-3 text-slate-300">
                                      <i className="fa-solid fa-layer-group text-3xl opacity-20"></i>
                                      <p className="font-black text-[9px] uppercase tracking-[0.2em]">BoM is currently empty</p>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </tbody>
                          </table>
                        </div>

                        <div className="pt-10 flex flex-col items-center gap-6 border-t-2 border-slate-100">
                          <div className="flex justify-between items-center w-full">
                            <div className="flex gap-6">
                              <div className="text-center">
                                <div className="text-[8px] font-black text-slate-400 uppercase tracking-widest mb-1">BoM Weight</div>
                                <div className="text-lg font-black text-slate-800">{(Array.isArray(selectedItem.components) ? selectedItem.components.length : 0) || 0} Items</div>
                              </div>
                              <div className="w-px h-10 bg-slate-200"></div>
                              <div className="text-center">
                                <div className="text-[8px] font-black text-slate-400 uppercase tracking-widest mb-1">Position Status</div>
                                <div className={`text-[10px] font-black uppercase px-3 py-1 rounded-full mt-1 ${selectedItem.isAccepted ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'}`}>
                                  {selectedItem.isAccepted ? 'Line Ready' : 'In Study'}
                                </div>
                              </div>
                            </div>

                            {selectedOrder.rolledBackToLogged ? (
                              <div className="px-8 py-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-center gap-3 text-amber-800">
                                <i className="fa-solid fa-lock text-amber-600"></i>
                                <span className="text-[10px] font-black uppercase tracking-wider">Cannot be edited until logging team updates it</span>
                              </div>
                            ) : (
                              <button
                                disabled={isProcessing}
                                onClick={() => handleToggleAcceptance(selectedItem)}
                                className={`px-12 py-5 rounded-3xl font-black uppercase text-[10px] tracking-[0.2em] transition-all shadow-xl active:scale-95 flex items-center gap-3 ${selectedItem.isAccepted ? 'bg-rose-50 text-rose-600 border-2 border-rose-200' : 'bg-emerald-600 text-white hover:bg-emerald-700'}`}
                              >
                                {isProcessing ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className={`fa-solid ${selectedItem.isAccepted ? 'fa-rotate-left' : 'fa-check'}`}></i>}
                                {selectedItem.isAccepted ? 'Revoke Approval' : 'Approve Position'}
                              </button>
                            )}
                          </div>

                          {allItemsAccepted && !selectedOrder.rolledBackToLogged && (
                            <div className={`w-full p-8 rounded-[2.5rem] shadow-2xl animate-in slide-in-from-bottom-4 duration-500 flex flex-col md:flex-row justify-between items-center gap-6 text-white ${orderFinancials.isViolated ? 'bg-rose-600' : 'bg-blue-600'}`}>
                              <div className="flex items-center gap-6">
                                <div className="w-16 h-16 rounded-3xl bg-white/20 flex items-center justify-center text-3xl shrink-0">
                                  <i className={`fa-solid ${orderFinancials.isViolated ? 'fa-triangle-exclamation animate-pulse' : 'fa-shield-check'}`}></i>
                                </div>
                                <div>
                                  <h4 className="text-lg font-black tracking-tight" data-testid="tr-margin-gate">{orderFinancials.isViolated ? 'Profitability Integrity Breach' : 'Full Engineering Authorization'}</h4>
                                  <p className="text-xs font-medium opacity-80 mt-1">
                                    {orderFinancials.isViolated
                                      ? `Order cannot be finalized due to profitability integrity breach. Please review BoM components or escalate for commercial adjustment.`
                                      : `All ${objList(selectedOrder.items).length} line items have been technically vetted. System ready for workflow transition.`}
                                  </p>
                                </div>
                              </div>
                              <button
                                disabled={isProcessing || orderFinancials.isViolated}
                                onClick={handleFinalizeReview}
                                className={`px-12 py-5 rounded-[2rem] font-black uppercase text-xs tracking-[0.2em] transition-all shadow-xl active:scale-95 flex items-center gap-3 ${orderFinancials.isViolated ? 'bg-rose-900/40 text-rose-200 cursor-not-allowed border border-rose-400/30' : 'bg-white text-blue-600 hover:bg-blue-50'}`}
                              >
                                {isProcessing ? <i className="fa-solid fa-spinner fa-spin"></i> : (orderFinancials.isViolated ? <i className="fa-solid fa-lock"></i> : <i className="fa-solid fa-paper-plane"></i>)}
                                {orderFinancials.isViolated ? 'Blocked: Profitability Breach' : 'Finalize Review & Route PO'}
                              </button>
                            </div>
                          )}
                        </div>

                      </div>
                    ) : (
                      <div className="h-full flex flex-col items-center justify-center p-20 text-slate-300">
                        <i className="fa-solid fa-arrow-left text-4xl mb-4 animate-bounce-x"></i>
                        <h4 className="font-black text-sm uppercase tracking-[0.3em]">Select Line Position</h4>
                        <p className="text-[10px] font-bold text-slate-400 mt-1 uppercase tracking-widest">Awaiting Engineering context selection</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* --- STEP 1: Procurement Resolution Modal (ORDERED components) --- */}
          {orderedComponents && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-[200] flex items-center justify-center p-4">
              <div className="bg-white rounded-[3rem] shadow-2xl w-full max-w-2xl p-10 animate-in zoom-in-95 duration-200 border border-slate-100">
                <div className="flex items-center gap-6 mb-8">
                  <div className="w-16 h-16 rounded-3xl bg-amber-50 text-amber-600 flex items-center justify-center text-3xl shadow-inner">
                    <i className="fa-solid fa-triangle-exclamation"></i>
                  </div>
                  <div>
                    <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">Outstanding Supplier POs Detected</h3>
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">
                      {orderedComponents.length} Component{orderedComponents.length > 1 ? 's' : ''} — Resolve before rollback
                    </p>
                  </div>
                </div>

                <p className="text-sm text-slate-500 font-medium leading-relaxed mb-6">
                  The following components already have issued supplier POs. You must decide the fate of each before rolling back this order:
                </p>

                <div className="space-y-3 max-h-72 overflow-y-auto custom-scrollbar pr-2">
                  {orderedComponents.map(rec => (
                    <div key={rec.compId} className="bg-slate-50 border border-slate-100 rounded-2xl p-5">
                      <div className="flex justify-between items-start mb-3">
                        <div>
                          <div className="font-black text-slate-800 text-sm">{plainText(rec.compDesc)}</div>
                          <div className="text-[10px] font-bold text-slate-400 uppercase mt-0.5 flex gap-3">
                            <span>Ref: {plainText(rec.componentNumber) || 'N/A'}</span>
                            <span>Supplier: {rec.supplierName}</span>
                            <span>Qty: {plainText(rec.quantity)}</span>
                          </div>
                          <div className="text-[9px] font-bold text-amber-600 uppercase bg-amber-50 px-2 py-0.5 rounded mt-1.5 w-fit border border-amber-100">Awaiting Delivery</div>
                        </div>
                      </div>
                      <div className={rec.canStock ? 'grid grid-cols-2 gap-2' : 'grid grid-cols-1 gap-2'}>
                        <button
                          onClick={() => setComponentResolutions(prev => ({ ...prev, [rec.compId]: 'CANCEL_PO' }))}
                          className={`px-4 py-3 rounded-xl font-black text-[10px] uppercase tracking-widest border-2 transition-all flex items-center justify-center gap-2 ${componentResolutions[rec.compId] === 'CANCEL_PO'
                            ? 'bg-rose-600 text-white border-rose-600 shadow-lg'
                            : 'bg-white text-rose-600 border-rose-200 hover:border-rose-400'
                            }`}
                        >
                          <i className="fa-solid fa-ban"></i> Cancel Supplier PO
                        </button>
                        {rec.canStock && (
                          <button
                            onClick={() => setComponentResolutions(prev => ({ ...prev, [rec.compId]: 'RECEIVE_TO_STOCK' }))}
                            className={`px-4 py-3 rounded-xl font-black text-[10px] uppercase tracking-widest border-2 transition-all flex items-center justify-center gap-2 ${componentResolutions[rec.compId] === 'RECEIVE_TO_STOCK'
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-lg'
                              : 'bg-white text-emerald-600 border-emerald-200 hover:border-emerald-400'
                              }`}
                          >
                            <i className="fa-solid fa-boxes-stacked"></i> Receive to Stock
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-8 flex gap-3">
                  <button
                    onClick={() => { setOrderedComponents(null); setComponentResolutions({}); }}
                    className="flex-1 py-4 bg-slate-100 text-slate-500 font-black rounded-2xl uppercase text-[10px] tracking-widest hover:bg-slate-200"
                  >
                    Abort
                  </button>
                  <button
                    disabled={isProcessing}
                    onClick={handleConfirmResolutions}
                    className="flex-[2] py-4 bg-amber-500 text-white font-black rounded-2xl uppercase text-[10px] tracking-widest shadow-xl shadow-amber-200 hover:bg-amber-600 transition-all flex items-center justify-center gap-2"
                  >
                    {isProcessing ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-arrow-right"></i>}
                    Confirm Resolutions & Continue
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* --- STEP 2: Rollback Reason Modal --- */}
          {rollbackReason !== null && (
            <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-md z-[200] flex items-center justify-center p-4">
              <div className="bg-white rounded-[3rem] shadow-2xl w-full max-w-lg p-10 animate-in zoom-in-95 duration-200 border border-slate-100">
                <div className="flex items-center gap-6 mb-8">
                  <div className="w-16 h-16 rounded-3xl bg-rose-50 text-rose-600 flex items-center justify-center text-3xl shadow-inner"><i className="fa-solid fa-rotate-left"></i></div>
                  <div>
                    <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">PO Workflow Rollback</h3>
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Reverting to logged state</p>
                  </div>
                </div>
                <div className="space-y-4">
                  <p className="text-sm text-slate-500 font-medium leading-relaxed">This will pull the order out of Engineering Review and move it back to the Logged Registry. This action is tracked in the permanent audit logs.</p>
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest ml-1">Reason for Rollback</label>
                    <textarea
                      className="w-full p-4 border rounded-2xl bg-slate-50 font-bold text-sm outline-none focus:ring-4 focus:ring-rose-50 h-32"
                      placeholder="e.g. Fundamental entry error, Customer requested scope change..."
                      value={rollbackReason} onChange={e => setRollbackReason(e.target.value)}
                    />
                  </div>
                </div>
                <div className="mt-8 flex gap-3">
                  <button onClick={() => setRollbackReason(null)} className="flex-1 py-4 bg-slate-100 text-slate-500 font-black rounded-2xl uppercase text-[10px] tracking-widest hover:bg-slate-200">Abort</button>
                  <button
                    disabled={!rollbackReason.trim() || isProcessing}
                    onClick={handleRollback}
                    className="flex-[2] py-4 bg-rose-600 text-white font-black rounded-2xl uppercase text-[10px] tracking-widest shadow-xl shadow-rose-200 hover:bg-rose-700 transition-all flex items-center justify-center gap-2"
                  >
                    {isProcessing ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-check"></i>}
                    Confirm Rollback
                  </button>
                </div>
              </div>
            </div>
          )}

          {compHistory && (
            <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-md z-[300] flex items-center justify-center p-4">
              <div className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-4xl p-8 md:p-10 animate-in zoom-in-95 duration-300 max-h-[90vh] flex flex-col">
                <div className="flex justify-between items-center mb-6">
                  <div>
                    <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight flex items-center gap-2">
                      <i className="fa-solid fa-clock-rotate-left text-blue-600"></i>
                      <span>Component Order & Sourcing History</span>
                    </h3>
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mt-1">Found {compHistory.length} historical order instances</p>
                  </div>
                  <button onClick={() => setCompHistory(null)} className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-slate-400 hover:bg-rose-50 hover:text-rose-500 transition-all">
                    <i className="fa-solid fa-xmark"></i>
                  </button>
                </div>

                <div className="overflow-y-auto flex-1 border border-slate-100 rounded-3xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-400 tracking-widest border-b border-slate-100 sticky top-0">
                      <tr>
                        <th className="px-6 py-4">Order / Customer</th>
                        <th className="px-6 py-4">Component Details</th>
                        <th className="px-6 py-4">Supplier</th>
                        <th className="px-6 py-4 text-right">Qty</th>
                        <th className="px-6 py-4 text-right">Unit Price</th>
                        <th className="px-6 py-4 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {compHistory.map((h, idx) => (
                        <tr key={idx} className="hover:bg-blue-50/30 transition-colors">
                          <td className="px-6 py-4">
                            <div className="font-bold text-slate-800">{h.orderNumber || 'Historical Order'}</div>
                            <div className="text-[10px] text-slate-500 font-medium">{h.customerName}</div>
                            <div className="text-[9px] text-slate-400 mt-0.5">{new Date(h.date).toLocaleDateString()}</div>
                          </td>
                          <td className="px-6 py-4">
                            <div className="font-bold text-slate-800">{plainText(h.description)}</div>
                            {plainText(h.componentNumber) && <div className="text-[10px] font-mono text-blue-600 font-bold">PN: {plainText(h.componentNumber)}</div>}
                            {plainText(h.productName) && <div className="text-[9px] text-slate-400 italic">Item: {plainText(h.productName)}</div>}
                          </td>
                          <td className="px-6 py-4">
                            <div className="font-bold text-slate-700">{plainText(h.supplierName)}</div>
                            {plainText(h.poNumber) && <div className="text-[9px] text-slate-400">PO: {plainText(h.poNumber)}</div>}
                          </td>
                          <td className="px-6 py-4 text-right font-bold text-slate-700">{plainText(h.quantity)} <span className="text-[9px] text-slate-400 font-normal">{plainText(h.unit) || ''}</span></td>
                          <td className="px-6 py-4 text-right">
                            <div className="font-black text-slate-900">{h.price == null ? undefined : numOf(h.price).toLocaleString()} <span className="text-[9px] text-slate-400 font-normal">L.E.</span></div>
                          </td>
                          <td className="px-6 py-4 text-center">
                            <span className="px-2 py-0.5 rounded-full text-[8px] font-black uppercase bg-slate-100 text-slate-700 border border-slate-200">
                              {h.status || 'LOGGED'}
                            </span>
                          </td>
                        </tr>
                      ))}
                      {compHistory.length === 0 && (
                        <tr>
                          <td colSpan={6} className="px-6 py-12 text-center text-[10px] font-black uppercase text-slate-300 italic tracking-[0.2em]">
                            No historical records found for this component
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="mt-6 flex justify-end">
                  <button onClick={() => setCompHistory(null)} className="px-8 py-3 bg-slate-900 text-white rounded-xl text-[10px] font-black uppercase shadow-lg shadow-slate-200 hover:bg-black transition-colors">Close History</button>
                </div>
              </div>
            </div>
          )}

          {isHistoryLoading && (
            <div className="fixed inset-0 z-[350] bg-white/50 backdrop-blur-[2px] flex items-center justify-center">
              <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
            </div>
          )}

          {editingComp && (
            <div className="fixed inset-0 z-[400] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-6 animate-in fade-in duration-300">
              <div className="bg-white rounded-[2.5rem] shadow-2xl w-full max-w-2xl overflow-hidden animate-in zoom-in-95 duration-300">
                <div className="p-8 border-b-2 border-slate-50 flex justify-between items-center bg-slate-50/50">
                  <div>
                    <h3 className="text-xl font-black text-slate-900 tracking-tight">Edit BoM Component</h3>
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mt-1">Component Ref: {plainText(editingComp.componentNumber)}</p>
                  </div>
                  <button onClick={() => setEditingComp(null)} className="w-10 h-10 rounded-2xl bg-white shadow-sm flex items-center justify-center text-slate-400 hover:text-rose-500 transition-all active:scale-90">
                    <i className="fa-solid fa-xmark"></i>
                  </button>
                </div>

                <div className="p-8 space-y-6">
                  <div className="flex gap-4">
                    <div className="w-32 space-y-2">
                      <label className="text-[10px] font-black text-slate-400 uppercase ml-1">Quantity</label>
                      <input
                        type="number"
                        className="w-full p-4 border-2 border-slate-100 rounded-2xl text-sm font-black outline-none focus:border-blue-500 transition-all text-center"
                        value={editQty}
                        onChange={e => setEditQty(e.target.value)}
                      />
                    </div>
                    <div className="flex-1 space-y-2">
                      <label className="text-[10px] font-black text-slate-400 uppercase ml-1">Description</label>
                      <input
                        type="text"
                        className="w-full p-4 border-2 border-slate-100 rounded-2xl text-sm font-bold outline-none focus:border-blue-500 transition-all"
                        value={editDesc}
                        onChange={e => setEditDesc(e.target.value)}
                      />
                    </div>
                  </div>

                  {selectedItem?.productionType !== 'OUTSOURCING' && (
                    <div className="space-y-2 animate-in slide-in-from-top-4 duration-500">
                      <label className="text-[10px] font-black text-slate-400 uppercase ml-1">Manufacturer ID / Part Number</label>
                      <input
                        type="text"
                        className="w-full p-4 border-2 border-slate-100 rounded-2xl text-sm font-mono outline-none focus:border-blue-500 transition-all bg-slate-50/30"
                        value={editComponentNumber}
                        onChange={e => setEditComponentNumber(e.target.value)}
                        placeholder="CMP-..."
                      />
                    </div>
                  )}

                  {selectedItem?.productionType === 'OUTSOURCING' && (
                    <div className="space-y-6 animate-in slide-in-from-top-4 duration-500">
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <div className="space-y-2">
                          <label className="text-[9px] font-black text-violet-400 uppercase ml-1">Service / Contract ID</label>
                          <input
                            type="text"
                            className="w-full p-4 border-2 border-violet-50 rounded-2xl text-sm font-black outline-none focus:border-violet-500 transition-all bg-violet-50/20"
                            value={editContractNumber}
                            onChange={e => setEditContractNumber(e.target.value)}
                            placeholder="Contract number or service reference"
                          />
                          <div className="text-[8px] text-slate-500 uppercase tracking-[0.2em]">Auto-generated if left blank</div>
                        </div>
                        <div className="space-y-2">
                          <label className="text-[9px] font-black text-violet-400 uppercase ml-1">Contract Start Date</label>
                          <input
                            type="date"
                            className="w-full p-4 border-2 border-violet-50 rounded-2xl text-sm font-black outline-none focus:border-violet-500 transition-all bg-violet-50/20"
                            value={editContractStartDate}
                            onChange={e => setEditContractStartDate(e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="flex flex-col md:flex-row gap-4">
                        <div className="w-full md:w-32 space-y-1.5">
                          <div className="flex justify-between items-center ml-1">
                            <label className="text-[9px] font-black text-violet-400 uppercase">Duration</label>
                            <div className="flex bg-violet-50 p-0.5 rounded-lg border border-violet-100 scale-90 origin-right shrink-0">
                              <button
                                onClick={() => {
                                  if (editDurationUnit === 'Years' && editDurationVal) {
                                    setEditDurationVal(Math.round(Number(editDurationVal) * 12));
                                  }
                                  setEditDurationUnit('Months');
                                }}
                                className={`px-1.5 py-0.5 rounded-md text-[8px] font-black uppercase transition-all ${editDurationUnit === 'Months' ? 'bg-white text-violet-600 shadow-sm border border-violet-100' : 'text-slate-400 hover:text-slate-600'}`}
                              >
                                Mo
                              </button>
                              <button
                                onClick={() => {
                                  if (editDurationUnit === 'Months' && editDurationVal) {
                                    setEditDurationVal(parseFloat((Number(editDurationVal) / 12).toFixed(2)));
                                  }
                                  setEditDurationUnit('Years');
                                }}
                                className={`px-1.5 py-0.5 rounded-md text-[8px] font-black uppercase transition-all ${editDurationUnit === 'Years' ? 'bg-white text-violet-600 shadow-sm border border-violet-100' : 'text-slate-400 hover:text-slate-600'}`}
                              >
                                Yr
                              </button>
                            </div>
                          </div>
                          <input
                            type="number"
                            step={editDurationUnit === 'Months' ? "1" : "0.01"}
                            className="w-full p-4 border-2 border-violet-50 rounded-2xl text-sm font-black outline-none focus:border-violet-500 transition-all bg-violet-50/20 text-center"
                            value={editDurationVal}
                            onChange={e => setEditDurationVal(e.target.value)}
                          />
                          {editContractStartDate && editDurationVal && (() => {
                            const endDate = calculateContractEndDate(editContractStartDate, `${editDurationVal} ${editDurationUnit}`);
                            return endDate ? (
                              <div className="text-[8px] font-black text-emerald-600 uppercase bg-emerald-100 px-2 py-2 rounded-lg border border-emerald-300 text-center mt-2">
                                <i className="fa-solid fa-flag-checkered mr-1"></i>End: {endDate.toLocaleDateString()} ✓
                              </div>
                            ) : null;
                          })()}
                        </div>
                        <div className="flex-1 space-y-1.5">
                          <label className="text-[9px] font-black text-violet-400 uppercase ml-1">Scope of Work Summary</label>
                          <textarea
                            placeholder="Detailed scope..."
                            className="w-full p-4 border-2 border-violet-50 rounded-2xl text-sm font-bold outline-none focus:border-violet-500 transition-all bg-violet-50/20 resize-none h-[58px]"
                            value={editScope}
                            onChange={e => setEditScope(e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="p-8 bg-slate-50 border-t-2 border-slate-100 flex justify-end gap-4">
                  <button onClick={() => setEditingComp(null)} className="px-8 py-4 font-black uppercase text-[10px] tracking-widest text-slate-400 hover:text-slate-600 transition-colors">Cancel</button>
                  <button
                    onClick={handleUpdateComponent}
                    disabled={isProcessing}
                    className="px-12 py-4 bg-blue-600 text-white rounded-[1.5rem] font-black uppercase text-[10px] tracking-[0.2em] shadow-xl shadow-blue-200 hover:bg-blue-700 active:scale-95 transition-all flex items-center gap-2"
                  >
                    {isProcessing ? <i className="fa-solid fa-spinner fa-spin"></i> : <i className="fa-solid fa-cloud-arrow-up"></i>}
                    Update Component
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
