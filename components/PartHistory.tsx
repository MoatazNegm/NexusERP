import React, { useState, useMemo } from 'react';
import { isInternalStockOrder } from '../shared/orderMoney';
import { useLanguage } from '../contexts/LanguageContext';
import { CustomerOrder, ManufacturingComponent, Supplier, ReplacementRequest, OrderStatus } from '../types';
import { plainText, objList, lowerText, numOf } from '../utils';

interface PartHistoryProps {
    orders: CustomerOrder[];
    suppliers: Supplier[];
}

interface PartRow {
    id: string;
    internalPN: string;
    mfrPN: string;
    description: string;
    qty: number;
    unit: string;
    purchaseDate: string;
    usageDate: string;
    price: number;
    supplier: string;
    orderRef: string;
    // Detail fields
    customerName: string;
    poNumber: string;
    status: string;
    itemDescription: string;
    rfpId: string;
    awardId: string;
    sendPoId: string;
    statusUpdatedAt: string;
    procurementStartedAt: string;
    source: string;
    productionType: string;
    isStockOrder?: boolean;
    allocatedFromStockOrderRef?: string;
    orderLogs: { timestamp: string; message: string; status?: string; user?: string }[];
    replacementHistory?: ReplacementRequest[];
    contractNumber?: string;
    contractDuration?: string;
    contractStartDate?: string;
    scopeOfWork?: string;
    cancellationReason?: string;
    revertReason?: string;
    lastAction?: string;
    lastActionComment?: string;
    cancelledPoNumber?: string;
    revertedPoNumber?: string;
}

type ColKey = keyof Pick<PartRow, 'customerName' | 'internalPN' | 'mfrPN' | 'description' | 'qty' | 'purchaseDate' | 'usageDate' | 'price' | 'supplier'>;

const DEFAULT_COLUMNS: { key: ColKey; label: string; contractLabel: string; labelAr: string }[] = [
    { key: 'customerName', label: 'Customer', contractLabel: 'Client', labelAr: 'العميل' },
    { key: 'internalPN', label: 'Internal P#', contractLabel: 'Service ID', labelAr: 'الرقم الداخلي' },
    { key: 'mfrPN', label: 'Mfr/Supplier P#', contractLabel: 'Contract Ref', labelAr: 'رقم المصنع' },
    { key: 'description', label: 'Description', contractLabel: 'Scope of Work', labelAr: 'الوصف' },
    { key: 'qty', label: 'Qty', contractLabel: 'Qty / Goal', labelAr: 'الكمية' },
    { key: 'purchaseDate', label: 'Date of Purchase', contractLabel: 'Contract Date', labelAr: 'تاريخ الشراء' },
    { key: 'usageDate', label: 'Date of Usage', contractLabel: 'Completion Date', labelAr: 'تاريخ الاستخدام' },
    { key: 'price', label: 'Price', contractLabel: 'Contract Value', labelAr: 'السعر' },
    { key: 'supplier', label: 'Supplier', contractLabel: 'Contractor', labelAr: 'المورد' },
];

const STATUS_COLORS: Record<string, string> = {
    'NEW': 'bg-blue-50 text-blue-700 border border-blue-200',
    'IN_TECHNICAL_REVIEW': 'bg-blue-50 text-blue-700 border border-blue-200',
    'PENDING_OFFER': 'bg-slate-100 text-slate-700 border border-slate-300',
    'RFP_SENT': 'bg-blue-100 text-blue-800 border border-blue-300',
    'AWARDED': 'bg-amber-100 text-amber-800 border border-amber-300',
    'ORDERED': 'bg-indigo-100 text-indigo-800 border border-indigo-300',
    'RECEIVED': 'bg-emerald-100 text-emerald-800 border border-emerald-300',
    'IN_STOCK': 'bg-emerald-100 text-emerald-800 border border-emerald-300',
    'IN_MANUFACTURING': 'bg-purple-100 text-purple-700 border border-purple-300',
    'MANUFACTURED': 'bg-teal-100 text-teal-700 border border-teal-300',
    'RESERVED': 'bg-cyan-100 text-cyan-800 border border-cyan-300',
    'CANCELLED': 'bg-rose-100 text-rose-700 border border-rose-300',
    'REVERTED_TO_AWARD': 'bg-amber-100 text-amber-800 border border-amber-300 font-black',
};

const sentenceCase = (code: string) => { const w = String(code || '').replace(/_/g, ' ').toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1); };

const formatComponentStatus = (status: string, poNumber?: string, isAr: boolean = false) => {
    switch (status) {
        case 'NEW':
        case 'IN_TECHNICAL_REVIEW':
            return isAr ? 'قيد الدراسة الفنية' : 'In Technical Review';
        case 'PENDING_OFFER':
            return isAr ? 'في المشتريات (انتظار العروض)' : 'In Procurement (Pending Offer)';
        case 'RFP_SENT':
            return isAr ? 'في المشتريات (تم إرسال RFP)' : 'In Procurement (RFP Sent)';
        case 'AWARDED':
            return isAr ? 'في المشتريات (تمت الترسية)' : 'In Procurement (Awarded)';
        case 'ORDERED':
            return isAr
                ? `قيد الشحن / تم إصدار أمر الشراء${poNumber ? ` (${poNumber})` : ''}`
                : `In Transit / PO Issued${poNumber ? ` (${poNumber})` : ''}`;
        case 'RECEIVED':
            return isAr ? 'تم الاستلام في المخزن' : 'Received in Stock';
        case 'IN_STOCK':
            return isAr ? 'في المخزن' : 'In Stock';
        case 'RESERVED':
            return isAr ? 'محجوز للإنتاج' : 'Reserved';
        case 'IN_MANUFACTURING':
            return isAr ? 'قيد التصنيع' : 'In Manufacturing';
        case 'MANUFACTURED':
            return isAr ? 'تم التصنيع' : 'Manufactured';
        case 'CANCELLED':
            return isAr ? 'ملغي' : 'Cancelled';
        case 'REVERTED_TO_AWARD':
            return isAr ? 'مرتجع إلى الترسية' : 'Reverted to Award';
        default:
            return status ? sentenceCase(status) : (isAr ? 'غير محدد' : 'N/A');
    }
};

export const PartHistory: React.FC<PartHistoryProps> = ({ orders, suppliers }) => {
    const { t, language } = useLanguage();
    const isAr = language === 'ar';
    const [search, setSearch] = useState('');
    const [columnOrder, setColumnOrder] = useState<ColKey[]>(DEFAULT_COLUMNS.map(c => c.key));
    const [sortKey, setSortKey] = useState<ColKey | null>('purchaseDate');
    const [sortAsc, setSortAsc] = useState(false);
    const [dragCol, setDragCol] = useState<ColKey | null>(null);
    const [expandedRowId, setExpandedRowId] = useState<string | null>(null);
    const [activeTab, setActiveTab] = useState<'parts' | 'contracts'>('parts');

    // Map total allocated quantities from stock orders across all active orders
    const stockAllocationMap = useMemo(() => {
        const map = new Map<string, number>();
        orders.forEach(order => {
            if (order.status === OrderStatus.REJECTED || (order.status as string) === 'REJECTED') return;
            objList<CustomerOrder['items'][number]>(order.items).forEach(item => {
                objList<ManufacturingComponent>(item.components).forEach(comp => {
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

    // Flatten all components from all orders into PartRow[]
    const allParts = useMemo<PartRow[]>(() => {
        const rows: PartRow[] = [];
        orders.forEach(order => {
            if (order.status === OrderStatus.REJECTED || (order.status as string) === 'REJECTED') return;
            // Line-description fix: lines, components and order logs read through objList; a description that is not text reads as ''.
            objList<CustomerOrder['items'][number]>(order.items).forEach(item => {
                objList<ManufacturingComponent>(item.components).forEach(comp => {
                    const isStockOrder = isInternalStockOrder(order as any); // R36 round 3e (validation 6, OB5): the shared order reading (shared/orderMoney.js isInternalStockOrder, also drops rej_<date>_), the same test as the server

                    let compQty = Number(comp.quantity) || 0;
                    if (isStockOrder) {
                        const descKey = `${order.id}:::${String(comp.description || '').trim().toLowerCase()}`;
                        const allocatedTotal = (comp.id && stockAllocationMap.get(comp.id)) || stockAllocationMap.get(descKey) || 0;
                        if (allocatedTotal > 0) {
                            const baseQty = comp.originalQuantity !== undefined
                                ? comp.originalQuantity
                                : (item.originalQuantity !== undefined
                                    ? item.originalQuantity
                                    : (((comp.allocatedQty || 0) > 0)
                                        ? (comp.quantity + comp.allocatedQty)
                                        : comp.quantity));
                            compQty = Math.max(0, Number((baseQty - allocatedTotal).toFixed(3)));
                        }
                    }
                    if (compQty <= 0) return;
                    const supp = suppliers.find(s => s.id === comp.supplierId);

                    // Purchase date: use procurementStartedAt, statusUpdatedAt, or order date as fallback
                    const purchaseDate = comp.procurementStartedAt || comp.statusUpdatedAt || order.orderDate || order.dataEntryTimestamp || '';

                    // Determine usage date: when went into manufacturing
                    let usageDate = '';
                    if (['IN_MANUFACTURING', 'MANUFACTURED'].includes(comp.status || '')) {
                        usageDate = comp.statusUpdatedAt || '';
                    }

                    let partStatus = comp.status || 'NEW';
                    const isOrderUnderReview = (order.status === OrderStatus.LOGGED || order.status === OrderStatus.TECHNICAL_REVIEW) && !order.technicalReviewFinishedAt;
                    if (isOrderUnderReview && (!comp.poNumber && !comp.rfpId && !comp.awardId && (!comp.status || comp.status === 'NEW' || comp.status === 'PENDING_OFFER'))) {
                        partStatus = 'NEW';
                    } else if ((comp.lastAction === 'CANCELLED' || comp.cancellationReason) && comp.status === 'PENDING_OFFER') {
                        // the tag stands only while the part still waits after the cancel; a re-tendered, re-awarded or re-ordered part
                        // shows its present status (the cancel's lastAction is never cleared)
                        partStatus = 'CANCELLED';
                    } else if (comp.lastAction === 'REVERTED_TO_AWARD' || (comp.revertReason && comp.status === 'AWARDED')) {
                        partStatus = 'REVERTED_TO_AWARD';
                    }

                    rows.push({
                        id: comp.id || `${order.id}-${item.id}-${comp.description}`,
                        internalPN: plainText(comp.componentNumber), // second gap fix: stored text (or number) only; searched and shown
                        mfrPN: plainText(comp.supplierPartNumber),
                        description: plainText(comp.description),
                        qty: compQty,
                        unit: plainText(comp.unit),
                        purchaseDate,
                        usageDate,
                        price: numOf(comp.unitCost), // second gap fix: the price cell calls toLocaleString on it
                        supplier: supp?.name || '',
                        orderRef: order.internalOrderNumber || '',
                        // Detail fields
                        customerName: isStockOrder ? (isAr ? 'طلب مخزن' : 'Internal Stock') : (order.customerName || ''),
                        // NC2b (ERP-APPBUGS): a part released by a cancel (reject-order) keeps its PO number in releasedPoNumber; before, it was gone here
                        poNumber: plainText(comp.poNumber) || plainText((comp as any).releasedPoNumber),
                        status: plainText(partStatus), // raw-render sweep: every shown field of a part row is stored text (or number) only
                        cancellationReason: plainText(comp.cancellationReason),
                        revertReason: plainText(comp.revertReason),
                        lastAction: comp.lastAction,
                        lastActionComment: plainText(comp.lastActionComment),
                        cancelledPoNumber: plainText(comp.cancelledPoNumber),
                        revertedPoNumber: plainText(comp.revertedPoNumber),
                        itemDescription: plainText(item.description),
                        rfpId: plainText(comp.rfpId),
                        awardId: plainText(comp.awardId),
                        sendPoId: plainText(comp.sendPoId),
                        statusUpdatedAt: comp.statusUpdatedAt || '',
                        procurementStartedAt: comp.procurementStartedAt || '',
                        source: plainText(comp.source),
                        productionType: plainText(item.productionType) || 'MANUFACTURING',
                        isStockOrder,
                        allocatedFromStockOrderRef: plainText(comp.allocatedFromStockOrderRef),
                        orderLogs: objList<any>(order.logs).filter(l =>
                            lowerText(l.message).includes(lowerText(comp.description).substring(0, 15)) ||
                            lowerText(l.message).includes(lowerText(comp.componentNumber)) || // second gap fix: a component number that is not text no longer throws
                            lowerText(l.message).includes('component') ||
                            lowerText(l.message).includes('rfp') ||
                            lowerText(l.message).includes('award') ||
                            lowerText(l.message).includes('po ') ||
                            lowerText(l.message).includes('cancel') ||
                            lowerText(l.message).includes('revert')
                        ),
                        replacementHistory: objList<any>(comp.replacementHistory).map(h => ({ ...h, remainingDuration: plainText(h.remainingDuration), reason: plainText(h.reason) })),
                        contractNumber: plainText(comp.contractNumber),
                        contractDuration: plainText(comp.contractDuration),
                        contractStartDate: comp.contractStartDate || '',
                        scopeOfWork: plainText(comp.scopeOfWork),
                    });
                });
            });
        });
        return rows;
    }, [orders, suppliers]);

    // Filter by type
    const typedParts = useMemo(() => {
        return allParts.filter(p => activeTab === 'contracts' ? p.productionType === 'OUTSOURCING' : p.productionType !== 'OUTSOURCING');
    }, [allParts, activeTab]);

    // Filter by search
    const filtered = useMemo(() => {
        const q = search.toLowerCase().trim();
        if (!q) return typedParts;
        return typedParts.filter(r =>
            r.internalPN.toLowerCase().includes(q) ||
            r.mfrPN.toLowerCase().includes(q) ||
            r.description.toLowerCase().includes(q) ||
            r.supplier.toLowerCase().includes(q) ||
            r.orderRef.toLowerCase().includes(q) ||
            r.customerName.toLowerCase().includes(q)
        );
    }, [typedParts, search]);

    // Sort
    const sorted = useMemo(() => {
        if (!sortKey) return filtered;
        const copy = [...filtered];
        copy.sort((a, b) => {
            const va = a[sortKey];
            const vb = b[sortKey];
            if (typeof va === 'number' && typeof vb === 'number') {
                return sortAsc ? va - vb : vb - va;
            }
            const sa = String(va).toLowerCase();
            const sb = String(vb).toLowerCase();
            return sortAsc ? sa.localeCompare(sb) : sb.localeCompare(sa);
        });
        return copy;
    }, [filtered, sortKey, sortAsc]);

    const handleSort = (key: ColKey) => {
        if (sortKey === key) {
            setSortAsc(!sortAsc);
        } else {
            setSortKey(key);
            setSortAsc(true);
        }
    };

    // Drag & drop column reorder
    const handleDragStart = (key: ColKey) => {
        setDragCol(key);
    };

    const handleDragOver = (e: React.DragEvent, targetKey: ColKey) => {
        e.preventDefault();
        if (!dragCol || dragCol === targetKey) return;
    };

    const handleDrop = (targetKey: ColKey) => {
        if (!dragCol || dragCol === targetKey) return;
        const newOrder = [...columnOrder];
        const fromIdx = newOrder.indexOf(dragCol);
        const toIdx = newOrder.indexOf(targetKey);
        newOrder.splice(fromIdx, 1);
        newOrder.splice(toIdx, 0, dragCol);
        setColumnOrder(newOrder);
        setDragCol(null);
    };

    const colMeta = DEFAULT_COLUMNS.reduce((acc, c) => {
        acc[c.key] = c;
        return acc;
    }, {} as Record<ColKey, typeof DEFAULT_COLUMNS[0]>);

    const formatDate = (d: string) => {
        if (!d) return '-';
        try { return new Date(d).toLocaleDateString(); } catch { return d; }
    };

    const formatDateTime = (d: string) => {
        if (!d) return '-';
        try {
            const dt = new Date(d);
            return `${dt.toLocaleDateString()} ${dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
        } catch { return d; }
    };

    const renderCell = (row: PartRow, key: ColKey) => {
        switch (key) {
            case 'customerName': return (
                <div className="flex items-center gap-1.5">
                    {row.isStockOrder ? (
                        <span className="text-[12px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 flex items-center gap-1">
                            <i className="fa-solid fa-boxes-stacked text-[8px]"></i>
                            {isAr ? 'طلب مخزن' : 'Internal Stock'}
                        </span>
                    ) : (
                        <span className="font-bold text-slate-800 text-xs">{row.customerName || '-'}</span>
                    )}
                </div>
            );
            case 'price': return <span className="font-mono">{row.price.toLocaleString()} <span className="text-[9px] text-slate-400">L.E.</span></span>;
            case 'qty': return <span>{row.qty} <span className="text-[9px] text-slate-400">{row.unit}</span></span>;
            case 'purchaseDate': return formatDate(row.purchaseDate);
            case 'usageDate': return formatDate(row.usageDate);
            case 'internalPN': return <span className="font-mono text-blue-600">{row.internalPN || '-'}</span>;
            case 'mfrPN': return <span className="font-mono text-amber-700">{row.mfrPN || '-'}</span>;
            case 'description': return (
                <div className="flex flex-col">
                    <span className="font-bold text-slate-800">{row.description || '-'}</span>
                    {row.status && (
                        <span className={`w-fit mt-1 text-[11px] font-bold px-2 py-0.5 rounded-full ${STATUS_COLORS[row.status] || 'bg-slate-100 text-slate-600'}`}>
                            {formatComponentStatus(row.status, row.poNumber, isAr)}
                        </span>
                    )}
                </div>
            );
            default: return String(row[key] || '-');
        }
    };

    const totalCols = columnOrder.length + 3; // # + columns + Order Ref + Actions

    return (
        <div className="space-y-6">
            <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-slate-200">
                <div className="flex flex-col md:flex-row justify-between items-center gap-4">
                    <div>
                        <h2 className="text-2xl font-bold text-slate-800">
                            {isAr ? (activeTab === 'contracts' ? 'سجل عقود التعهيد' : 'سجل القطع والمكونات') : (activeTab === 'contracts' ? 'Outsourcing Contract History' : 'Part & Component History')}
                        </h2>
                        <p className="text-xs font-bold text-slate-400 mt-1">
                            {isAr ? `سجل ${activeTab === 'contracts' ? 'العقود' : 'القطع'} الكامل • ${typedParts.length} سجلات • اسحب رؤوس الأعمدة لإعادة الترتيب` : `Complete ${activeTab === 'contracts' ? 'Contract' : 'Part'} Registry • ${typedParts.length} Records • Drag column headers to reorder`}
                        </p>
                    </div>

                    <div className="flex gap-1 bg-slate-50 p-1 rounded-xl border border-slate-100">
                        <button
                            onClick={() => setActiveTab('parts')}
                            className={`px-4 py-2 rounded-lg text-[12px] font-bold transition-all ${activeTab === 'parts' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                        >
                            {isAr ? 'القطع' : 'Parts'}
                        </button>
                        <button
                            onClick={() => setActiveTab('contracts')}
                            className={`px-4 py-2 rounded-lg text-[12px] font-bold transition-all ${activeTab === 'contracts' ? 'bg-white text-violet-600 shadow-sm' : 'text-slate-400 hover:text-slate-600'}`}
                        >
                            {isAr ? 'العقود' : 'Contracts'}
                        </button>
                    </div>

                    <div className="relative w-full md:w-96">
                        <input
                            type="text"
                            placeholder={isAr ? "بحث برقم القطعة، الوصف، المورد..." : "Search by part number, description, supplier..."}
                            className="w-full px-5 py-4 pl-12 bg-white border-2 border-slate-100 rounded-2xl outline-none focus:ring-4 focus:ring-blue-50 focus:border-blue-500 transition-all font-bold text-sm"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                        />
                        <i className="fa-solid fa-magnifying-glass absolute left-4 top-1/2 -translate-y-1/2 text-slate-300 text-lg"></i>
                    </div>
                </div>
            </div>

            <div className="bg-white rounded-[2rem] shadow-sm border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left">
                        <thead className="bg-slate-50 border-b border-slate-100">
                            <tr>
                                <th className="px-4 py-4 text-[12px] font-bold text-slate-400 w-8">#</th>
                                {columnOrder.map(key => (
                                    <th
                                        key={key}
                                        draggable
                                        onDragStart={() => handleDragStart(key)}
                                        onDragOver={(e) => handleDragOver(e, key)}
                                        onDrop={() => handleDrop(key)}
                                        onClick={() => handleSort(key)}
                                        className={`px-4 py-4 text-[12px] font-bold cursor-pointer select-none transition-colors hover:bg-slate-100 ${dragCol === key ? 'bg-blue-50 text-blue-600' : 'text-slate-400'}`}
                                        style={{ cursor: 'grab' }}
                                    >
                                        <div className="flex items-center gap-2">
                                            <i className="fa-solid fa-grip-vertical text-[8px] text-slate-300"></i>
                                            <span>{isAr ? colMeta[key].labelAr : (activeTab === 'contracts' ? colMeta[key].contractLabel : colMeta[key].label)}</span>
                                            {sortKey === key && (
                                                <i className={`fa-solid ${sortAsc ? 'fa-sort-up' : 'fa-sort-down'} text-blue-500`}></i>
                                            )}
                                        </div>
                                    </th>
                                ))}
                                <th className="px-4 py-4 text-[12px] font-bold text-slate-400">{isAr ? 'مرجع الطلب' : 'Order Ref'}</th>
                                <th className="px-4 py-4 text-[12px] font-bold text-slate-400 w-12"></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {sorted.map((row, idx) => (
                                <React.Fragment key={row.id + idx}>
                                    <tr
                                        className={`transition-colors cursor-pointer ${expandedRowId === row.id ? 'bg-blue-50' : 'hover:bg-blue-50/30'}`}
                                        onClick={() => setExpandedRowId(expandedRowId === row.id ? null : row.id)}
                                    >
                                        <td className="px-4 py-3 text-[10px] font-mono text-slate-300">{idx + 1}</td>
                                        {columnOrder.map(key => (
                                            <td key={key} className="px-4 py-3 text-xs font-bold text-slate-700 whitespace-nowrap">
                                                {renderCell(row, key)}
                                            </td>
                                        ))}
                                        <td className="px-4 py-3 whitespace-nowrap">
                                            <div className="flex flex-col">
                                                <span className="text-[10px] font-mono font-black text-blue-600">{row.orderRef}</span>
                                                {row.isStockOrder ? (
                                                    <span className="w-fit mt-0.5 text-[11px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 flex items-center gap-1">
                                                        <i className="fa-solid fa-boxes-stacked text-[7px]"></i>
                                                        {isAr ? 'طلب مخزن' : 'Stock'}
                                                    </span>
                                                ) : row.contractNumber ? (
                                                    <span className="w-fit mt-0.5 text-[11px] font-bold px-1.5 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200 flex items-center gap-1">
                                                        <i className="fa-solid fa-layer-group text-[7px]"></i>
                                                        {isAr ? 'عقد توريد' : 'Blanket'}
                                                    </span>
                                                ) : row.productionType === 'TRADING' ? (
                                                    <span className="w-fit mt-0.5 text-[11px] font-bold px-1.5 py-0.5 rounded bg-cyan-50 text-cyan-700 border border-cyan-200 flex items-center gap-1">
                                                        <i className="fa-solid fa-cart-shopping text-[7px]"></i>
                                                        {isAr ? 'تجارة' : 'Trade'}
                                                    </span>
                                                ) : (
                                                    <span className="w-fit mt-0.5 text-[11px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200 flex items-center gap-1">
                                                        <i className="fa-solid fa-industry text-[7px]"></i>
                                                        {isAr ? 'تصنيع' : 'Manufacturing'}
                                                    </span>
                                                )}
                                                {row.allocatedFromStockOrderRef && (
                                                    <span className="w-fit mt-0.5 text-[8px] font-bold text-slate-500 flex items-center gap-1" title={`Allocated from Stock Order ${row.allocatedFromStockOrderRef}`}>
                                                        <i className="fa-solid fa-share-nodes text-[7px] text-blue-500"></i>
                                                        {row.allocatedFromStockOrderRef}
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="px-4 py-3 text-center">
                                            <i className={`fa-solid ${expandedRowId === row.id ? 'fa-chevron-up text-blue-500' : 'fa-chevron-down text-slate-300'} text-[10px] transition-transform`}></i>
                                        </td>
                                    </tr>
                                    {expandedRowId === row.id && (
                                        <tr>
                                            <td colSpan={totalCols} className="p-0">
                                                <div className="bg-slate-50 border-t border-b border-slate-200 p-6 animate-in slide-in-from-top-1 duration-200">
                                                    <div className="sticky left-6 max-w-5xl">
                                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                                            {/* Component Info */}
                                                            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
                                                                 <h4 className="text-[11px] font-bold text-slate-400 mb-4 flex items-center gap-2">
                                                                    <i className="fa-solid fa-microchip text-blue-500"></i> {isAr ? 'تفاصيل المكون' : 'Component Details'}
                                                                </h4>
                                                                <div className="space-y-3">
                                                                    <div className="flex justify-between items-center">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'الحالة' : 'Status'}</span>
                                                                        <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${STATUS_COLORS[row.status] || 'bg-slate-100 text-slate-600'}`}>
                                                                            {formatComponentStatus(row.status, row.poNumber, isAr)}
                                                                        </span>
                                                                    </div>
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'المصدر' : 'Source'}</span>
                                                                        <span className="text-xs font-black text-slate-700">{row.source ? sentenceCase(row.source) : ''}</span>
                                                                    </div>
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'رقم أمر الشراء' : 'PO Number'}</span>
                                                                        <span className="text-xs font-mono font-black text-indigo-600">{row.poNumber || '-'}</span>
                                                                    </div>
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'تكلفة الوحدة' : 'Unit Cost'}</span>
                                                                        <span className="text-xs font-black text-slate-700">{row.price.toLocaleString()} L.E.</span>
                                                                    </div>
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'التكلفة الإجمالية' : 'Total Cost'}</span>
                                                                        <span className="text-xs font-black text-slate-900">{(row.price * row.qty).toLocaleString()} L.E.</span>
                                                                    </div>
                                                                </div>
                                                            </div>

                                                            {/* Order Info */}
                                                            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
                                                                <h4 className="text-[11px] font-bold text-slate-400 mb-4 flex items-center gap-2">
                                                                    <i className="fa-solid fa-file-invoice text-amber-500"></i> {isAr ? 'سياق الطلب' : 'Order Context'}
                                                                </h4>
                                                                <div className="space-y-3">
                                                                    <div className="flex justify-between items-center">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'نوع الطلب' : 'Order Type'}</span>
                                                                        {row.isStockOrder ? (
                                                                            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200">
                                                                                <i className="fa-solid fa-boxes-stacked mr-1"></i>{isAr ? 'طلب مخزن' : 'Stock Order'}
                                                                            </span>
                                                                        ) : row.contractNumber ? (
                                                                            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-teal-50 text-teal-700 border border-teal-200">
                                                                                <i className="fa-solid fa-layer-group mr-1"></i>{isAr ? 'عقد توريد' : 'Blanket Order'}
                                                                            </span>
                                                                        ) : row.productionType === 'TRADING' ? (
                                                                            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-cyan-50 text-cyan-700 border border-cyan-200">
                                                                                <i className="fa-solid fa-cart-shopping mr-1"></i>{isAr ? 'تجارة' : 'Trade Order'}
                                                                            </span>
                                                                        ) : (
                                                                            <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-indigo-50 text-indigo-700 border border-indigo-200">
                                                                                <i className="fa-solid fa-industry mr-1"></i>{isAr ? 'تصنيع' : 'Manufacturing Order'}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'العميل' : 'Customer'}</span>
                                                                        <span className="text-xs font-black text-slate-700">{row.customerName}</span>
                                                                    </div>
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'مرجع الطلب' : 'Order Ref'}</span>
                                                                        <span className="text-xs font-mono font-black text-blue-600">{row.orderRef}</span>
                                                                    </div>
                                                                    {row.allocatedFromStockOrderRef && (
                                                                        <div className="flex justify-between">
                                                                            <span className="text-[12px] font-bold text-slate-400">{isAr ? 'مخصص من' : 'Allocated From'}</span>
                                                                            <span className="text-xs font-bold text-blue-600">Stock PO: {row.allocatedFromStockOrderRef}</span>
                                                                        </div>
                                                                    )}
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'بند الطلب' : 'Line Item'}</span>
                                                                        <span className="text-xs font-bold text-slate-600 truncate max-w-[150px]">{row.itemDescription}</span>
                                                                    </div>
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'المورد' : 'Supplier'}</span>
                                                                        <span className="text-xs font-black text-slate-700">{row.supplier || '-'}</span>
                                                                    </div>
                                                                </div>
                                                            </div>

                                                            {/* Tracking IDs */}
                                                            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
                                                                <h4 className="text-[11px] font-bold text-slate-400 mb-4 flex items-center gap-2">
                                                                    <i className="fa-solid fa-fingerprint text-emerald-500"></i> {isAr ? 'معرفات التتبع' : 'Tracking IDs'}
                                                                </h4>
                                                                <div className="space-y-3">
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'رقم طلب العرض' : 'RFP ID'}</span>
                                                                        <span className="text-[10px] font-mono font-bold text-blue-600">{row.rfpId ? row.rfpId.substring(0, 8) + '...' : '-'}</span>
                                                                    </div>
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'رقم الترسية' : 'Award ID'}</span>
                                                                        <span className="text-[10px] font-mono font-bold text-amber-600">{row.awardId ? row.awardId.substring(0, 8) + '...' : '-'}</span>
                                                                    </div>
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'رقم دفعة أمر الشراء' : 'PO Batch ID'}</span>
                                                                        <span className="text-[10px] font-mono font-bold text-indigo-600">{row.sendPoId ? row.sendPoId.substring(0, 8) + '...' : '-'}</span>
                                                                    </div>
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'بدء المشتريات' : 'Procurement Started'}</span>
                                                                        <span className="text-[10px] font-bold text-slate-600">{formatDateTime(row.procurementStartedAt)}</span>
                                                                    </div>
                                                                    <div className="flex justify-between">
                                                                        <span className="text-[12px] font-bold text-slate-400">{isAr ? 'آخر تحديث للحالة' : 'Last Status Update'}</span>
                                                                        <span className="text-[10px] font-bold text-slate-600">{formatDateTime(row.statusUpdatedAt)}</span>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        </div>

                                                        {/* Cancellation / Revert Details */}
                                                        {(row.cancellationReason || row.revertReason) && (
                                                            <div className="mt-6">
                                                                {row.cancellationReason && (
                                                                    <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4">
                                                                        <div className="flex items-center gap-2 text-rose-700 font-bold text-xs">
                                                                            <i className="fa-solid fa-ban"></i>
                                                                            <span>{isAr ? 'تم إلغاء أمر الشراء (تم الإرجاع إلى طلب عرض الأسعار)' : 'PO Cancelled (Returned to Send RFP)'}</span>
                                                                            {row.cancelledPoNumber && <span className="font-mono text-rose-800 font-bold">({row.cancelledPoNumber})</span>}
                                                                        </div>
                                                                        <p className="text-xs font-bold text-rose-900 mt-1.5 leading-relaxed">
                                                                            <span className="text-rose-600 font-semibold">{isAr ? 'سبب الإلغاء: ' : 'Reason: '}</span>
                                                                            {row.cancellationReason}
                                                                        </p>
                                                                    </div>
                                                                )}
                                                                {row.revertReason && (
                                                                    <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4">
                                                                        <div className="flex items-center gap-2 text-amber-700 font-bold text-xs">
                                                                            <i className="fa-solid fa-rotate-left"></i>
                                                                            <span>{isAr ? 'تم الإرجاع إلى الترسية' : 'Reverted to Award Status'}</span>
                                                                            {row.revertedPoNumber && <span className="font-mono text-amber-800 font-bold">({row.revertedPoNumber})</span>}
                                                                        </div>
                                                                        <p className="text-xs font-bold text-amber-900 mt-1.5 leading-relaxed">
                                                                            <span className="text-amber-600 font-semibold">{isAr ? 'سبب الإرجاع: ' : 'Reason: '}</span>
                                                                            {row.revertReason}
                                                                        </p>
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}

                                                        {/* Order Logs Timeline */}
                                                        {row.orderLogs.length > 0 && (
                                                            <div className="mt-6 bg-white rounded-2xl p-5 border border-slate-200 shadow-sm">
                                                                <h4 className="text-[11px] font-bold text-slate-400 mb-4 flex items-center gap-2">
                                                                    <i className="fa-solid fa-timeline text-violet-500"></i> {isAr ? 'سجل نشاط الطلب' : 'Order Activity Log'}
                                                                </h4>
                                                                <div className="space-y-0 relative">
                                                                    <div className="absolute left-[7px] top-3 bottom-3 w-[2px] bg-slate-100"></div>
                                                                    {row.orderLogs.slice().reverse().map((log, logIdx) => (
                                                                        <div key={logIdx} className="flex items-start gap-4 py-2 relative">
                                                                            <div className="w-4 h-4 rounded-full bg-white border-2 border-slate-300 shrink-0 relative z-10 mt-0.5"></div>
                                                                            <div className="flex-1 min-w-0">
                                                                                <div className="flex items-center gap-3 flex-wrap">
                                                                                    <span className="text-[10px] font-mono font-bold text-slate-400">{formatDateTime(log.timestamp)}</span>
                                                                                    {plainText(log.status) && (
                                                                                        <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${STATUS_COLORS[log.status] || 'bg-slate-100 text-slate-500'}`}>
                                                                                            {sentenceCase(plainText(log.status))}
                                                                                        </span>
                                                                                    )}
                                                                                    {plainText(log.user) && <span className="text-[9px] font-bold text-slate-400">{isAr ? `بواسطة ${plainText(log.user)}` : `by ${plainText(log.user)}`}</span>}
                                                                                </div>
                                                                                <p className="text-xs font-bold text-slate-600 mt-0.5 whitespace-pre-wrap leading-relaxed">
                                                                                    {plainText(log.message)}
                                                                                    {row.productionType === 'OUTSOURCING' && plainText(log.message).startsWith('Component updated:') && (
                                                                                        <span className="block mt-1 font-normal italic text-[10px] text-violet-500">
                                                                                            {isAr ? `(العقد: ${row.contractNumber || row.orderRef}، المدة: ${row.contractDuration || 'غ/م'}، تاريخ البدء: ${row.contractStartDate ? formatDate(row.contractStartDate) : 'غ/م'}، السبب: ${row.scopeOfWork || row.description})` : `(Contract: ${row.contractNumber || row.orderRef}, Duration: ${row.contractDuration || 'N/A'}, Start Date: ${row.contractStartDate ? formatDate(row.contractStartDate) : 'N/A'}, Reason: ${row.scopeOfWork || row.description})`}
                                                                                        </span>
                                                                                    )}
                                                                                </p>
                                                                            </div>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        )}

                                                        {/* Resource Replacement History */}
                                                        {row.replacementHistory && row.replacementHistory.length > 0 && (
                                                            <div className="mt-6 bg-white rounded-2xl p-5 border border-slate-200 shadow-sm border-l-4 border-l-violet-500">
                                                                <h4 className="text-[11px] font-bold text-violet-600 mb-4 flex items-center gap-2">
                                                                    <i className="fa-solid fa-clock-rotate-left"></i> {isAr ? 'سجل استبدال الموارد' : 'Resource Replacement History'}
                                                                </h4>
                                                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                                                    {row.replacementHistory.map((req, ridx) => (
                                                                        <div key={ridx} className="bg-slate-50 p-3 rounded-xl border border-slate-100 text-[10px]">
                                                                            <div className="flex justify-between items-center mb-2">
                                                                                <span className="font-bold text-slate-700">{isAr ? `تاريخ الطلب: ${formatDate(req.requestDate)}` : `Request Date: ${formatDate(req.requestDate)}`}</span>
                                                                                <span className="bg-rose-100 text-rose-700 px-2 py-0.5 rounded-full font-black">{req.remainingDuration}</span>
                                                                            </div>
                                                                            <div className="text-slate-500 font-bold italic mb-2">"{req.reason}"</div>
                                                                            <div className="flex items-center gap-2 text-slate-400 font-black">
                                                                                <span>{isAr ? `البداية: ${formatDate(req.originalStartDate)}` : `Start: ${formatDate(req.originalStartDate)}`}</span>
                                                                                <i className="fa-solid fa-arrow-right text-[8px] opacity-40"></i>
                                                                                <span className="text-violet-600">{isAr ? `الجديد: ${formatDate(req.newStartDate)}` : `New: ${formatDate(req.newStartDate)}`}</span>
                                                                            </div>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </React.Fragment>
                            ))}
                        </tbody>
                    </table>
                </div>
                {sorted.length === 0 && (
                    <div className="p-20 text-center flex flex-col items-center gap-4 text-slate-300">
                        <i className="fa-solid fa-box-open text-6xl opacity-10"></i>
                        <p className="font-bold text-xs">
                            {isAr ? (search ? 'لا توجد سجلات مطابقة' : 'لا يوجد سجل مكونات متاح') : (search ? 'No matching records found' : 'No component history available')}
                        </p>
                    </div>
                )}
            </div>
        </div>
    );
};
