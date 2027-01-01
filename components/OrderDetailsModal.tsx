import React, { useState, useEffect, useRef } from 'react';
import { CustomerOrder, LogEntry, ManufacturingComponent, OrderStatus, AppConfig } from '../types';
import { getItemEffectiveQty, getOrderCurrency, getOrderConversionRate, getOrderPoType, getPoTypeConfig, safeHtml2Canvas, getOrderHoldInfo, einvoiceHref, plainText, objList, lowerText, numOf } from '../utils';
import { useLanguage } from '../contexts/LanguageContext';
import { poReleasedQty } from '../shared/allocHeld'; // v1.0001347 (ERP-1334-NONCRIT c): cost of a released PO part = its whole PO lot
import { STATUS_CONFIG, getDynamicOrderStatusStyle } from '../constants';
import { dataService } from '../services/dataService';
import { jsPDF } from 'jspdf';
import { PaymentScheduleButton } from './OrderInvoices'; // t224
import { SupplierScheduleButton, SupplierInvoicesButton } from './SupplierInvoices'; // t260
import { supplierPurchases } from '../shared/supplierPos';
import { isInternalStockOrder } from '../shared/orderMoney';
import { unreadableFigures, UnreadableNotice } from './UnreadableFigures';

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

// R38 B11 fix (validation G1): the line history (Line Item Activity, filled by B11) and the order log read every stored entry safely:
// a log list that is not a list, an entry that is not an object, or a message / user / next step that is not text shows nothing.
const LogTimeline: React.FC<{ logs: LogEntry[], title?: string }> = ({ logs: rawLogs, title }) => {
  const logs: any[] = Array.isArray(rawLogs) ? rawLogs.filter((l: any) => l && typeof l === 'object' && !Array.isArray(l)) : [];
  return (
  <div className="space-y-4">
    {title && <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-4 flex items-center gap-2">
      <i className="fa-solid fa-timeline"></i>
      {title}
    </h5>}
    <div className="relative pl-6 border-l-2 border-slate-100 space-y-6">
      {logs.slice().reverse().map((log, i) => (
        <div key={i} className="relative">
          <div className="absolute -left-[29px] top-1.5 w-3 h-3 rounded-full bg-white border-4 border-blue-500 shadow-sm"></div>
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-4">
              <span className="text-[11px] font-black text-slate-800 leading-tight">{plainText(log.message)}</span>
              <span className="px-2 py-0.5 bg-slate-100 rounded text-[8px] font-black uppercase text-slate-500 border border-slate-200 shrink-0">
                User: {plainText(log.user) || 'System'}
              </span>
            </div>
            <div className="text-[9px] text-slate-400 font-bold uppercase tracking-tight flex items-center gap-2">
              <i className="fa-solid fa-clock opacity-50"></i>
              {(() => { const ts: any = log.timestamp; const dt = typeof ts === 'number' ? new Date(ts) : (plainText(ts) ? new Date(plainText(ts)) : null); return dt && !Number.isNaN(dt.getTime()) ? dt.toLocaleString() : '-'; })()}
              {plainText(log.status) && <span className="ml-2 text-blue-500">[{plainText(log.status)}]</span>}
            </div>
            {plainText(log.nextStep) && (
              <div className="mt-2 p-3 bg-blue-50 rounded-xl border border-blue-100 animate-in slide-in-from-left-1">
                <div className="text-[8px] font-black text-blue-600 uppercase tracking-widest mb-1">Recommended Next Step</div>
                <div className="text-[10px] font-bold text-blue-800 flex items-center gap-2">
                  <i className="fa-solid fa-arrow-right-to-bracket text-blue-400"></i>
                  {plainText(log.nextStep)}
                </div>
              </div>
            )}
          </div>
        </div>
      ))}
      {logs.length === 0 && <div className="text-[11px] text-slate-400 italic py-8 text-center bg-slate-50 rounded-2xl border-2 border-dashed border-slate-200">No activity recorded yet.</div>}
    </div>
  </div>
  );
};

const BoMTable: React.FC<{ components: ManufacturingComponent[]; orderCurrency: string; orders?: CustomerOrder[]; order?: CustomerOrder }> = ({ components: rawComponents, orderCurrency, orders, order }) => {
  // Line-description fix: components read through objList; a description, unit or status that is not text shows as ''.
  const components = objList<ManufacturingComponent>(rawComponents);
  const { language } = useLanguage();
  const readyCount = components.filter(c => c.status === 'AVAILABLE' || c.status === 'RECEIVED' || c.status === 'STOCKED').length;
  const progressPercent = components.length > 0 ? (readyCount / components.length) * 100 : 0;

  return (
    <div className="space-y-4 mt-2">
      <div className="bg-white p-3 rounded-xl border border-slate-100 flex items-center gap-4">
        <div className="flex-1">
          <div className="flex justify-between items-center mb-1.5">
            <span className="text-[10px] font-bold text-slate-500 uppercase">Manufacturing Readiness</span>
            <span className="text-[10px] font-black text-blue-600">{readyCount} / {components.length} Ready</span>
          </div>
          <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div className="h-full bg-blue-500 transition-all duration-700 ease-out" style={{ width: `${progressPercent}%` }}></div>
          </div>
        </div>
        <div className="text-right">
          <div className="text-[10px] font-bold text-slate-400 uppercase">Est. Mfg Cost</div>
          <div className="text-sm font-black text-slate-900">
            {components.reduce((sum, c) => sum + ((numOf(c.quantity) + poReleasedQty(c, orders, order)) * numOf(c.unitCost)), 0).toLocaleString()} {orderCurrency}
          </div>
        </div>
      </div>
      <div className="overflow-hidden rounded-xl border border-slate-100 shadow-sm bg-white">
        <table className="w-full text-left text-[11px]">
          <thead className="bg-slate-50 text-slate-400 font-bold uppercase tracking-widest text-[9px] border-b border-slate-100">
            <tr>
              <th className="px-4 py-3">ID</th>
              <th className="px-4 py-3">Component / Service</th>
              <th className="px-4 py-3">Qty</th>
              <th className="px-4 py-3">Source</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Subtotal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {components.map((comp) => {
              const isService = lowerText(comp.unit) === 'hr' || lowerText(comp.description).includes('labor');
              return (
                <tr key={comp.id} className="hover:bg-slate-50/50 transition-colors">
                  <td className="px-4 py-3">
                    <div className="font-mono text-[9px] text-blue-600 font-black">{plainText(comp.componentNumber)}</div>
                    {/* second gap fix (sweep): component number, PO number and supplier name are shown only as stored text or number */}
                    {plainText(comp.poNumber) && (
                      <div className="font-mono text-[8px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded font-black uppercase mt-1 inline-block">
                        PO: {plainText(comp.poNumber)}
                      </div>
                    )}
                    {plainText(comp.supplierName) && (
                      <div className="text-[8px] text-slate-400 font-bold uppercase mt-0.5 truncate max-w-[140px]">
                        {plainText(comp.supplierName)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3"><div className="flex items-center gap-2"><i className={`fa-solid ${isService ? 'fa-user-gear text-indigo-400' : 'fa-box text-amber-400'} text-[10px]`}></i><span className="font-bold text-slate-700">{plainText(comp.description)}</span></div></td>
                  <td className="px-4 py-3 font-medium text-slate-500">{plainText(comp.quantity)} <span className="text-[9px] uppercase">{plainText(comp.unit)}</span>{poReleasedQty(comp, orders, order) > 0 && <span data-testid="part-released" className="block text-[9px] text-slate-400">{language === 'ar' ? `+ ${poReleasedQty(comp, orders, order)} أعيدت إلى المخزون الحر (ضمن أمر الشراء)` : `+ ${poReleasedQty(comp, orders, order)} released to free stock (on the PO)`}</span>}</td>
                  <td className="px-4 py-3"><span className={`px-2 py-0.5 rounded-md text-[8px] font-black border uppercase tracking-tighter ${comp.source === 'STOCK' ? 'bg-blue-50 text-blue-600 border-blue-100' : 'bg-amber-50 text-amber-600 border-amber-100'}`}>{plainText(comp.source)}</span></td>
                  <td className="px-4 py-3"><div className="flex items-center gap-1.5"><div className={`w-1.5 h-1.5 rounded-full ${comp.status === 'RECEIVED' || comp.status === 'AVAILABLE' || comp.status === 'RESERVED' ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.4)]' : 'bg-amber-400'}`}></div><span className="text-[9px] font-bold text-slate-500 uppercase">{plainText(comp.status).replace('_', ' ')}</span></div></td>
                  <td className="px-4 py-3 text-right font-mono font-black text-slate-900">{comp.unitCost > 0 ? `${((numOf(comp.quantity) + poReleasedQty(comp, orders, order)) * numOf(comp.unitCost)).toLocaleString()} ${orderCurrency}` : 'PENDING'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

interface OrderDetailsModalProps {
  order: CustomerOrder;
  orders?: CustomerOrder[]; // every order (t179: a dead stock link is only seen against the whole list)
  onClose: () => void;
  delayReason?: string | null;
  config: AppConfig;
}

export const OrderDetailsModal: React.FC<OrderDetailsModalProps> = ({ order: initialOrder, orders, onClose, delayReason, config }) => {
  const [order, setOrder] = useState<CustomerOrder>(initialOrder);
  const [expandedItemId, setExpandedItemId] = useState<string | null>(null);
  const [expandedTab, setExpandedTab] = useState<'bom' | 'logs'>('bom');
  const [isOverdue, setIsOverdue] = useState(false);
  const [orderWallet, setOrderWallet] = useState<any>(null);
  
  // Hard Delete State
  const [showHardDeleteConfirm, setShowHardDeleteConfirm] = useState(false);
  const [hardDeleteReason, setHardDeleteReason] = useState('');
  const [hardDeleteConfirm1, setHardDeleteConfirm1] = useState(false);
  const [hardDeleteConfirm2, setHardDeleteConfirm2] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const savedUserStr = localStorage.getItem('nexus_user');
  const currentUser = savedUserStr ? JSON.parse(savedUserStr) : null;
  // R38 B5 (a): the hard delete is for an admin only (the server refuses every other role, management included).
  const isSuperUser = Boolean(currentUser?.roles?.includes('admin'));

  useEffect(() => {
    const checkOverdue = async () => {
      const result = await dataService.isCustomerOverdue(order.customerName);
      setIsOverdue(result);
    };
    checkOverdue();
  }, [order.customerName]);

  const canSeeWallet = currentUser?.roles?.some((r: string) => ['admin', 'management', 'finance'].includes(r));
  useEffect(() => {
    if (!canSeeWallet || !order.id) return;
    dataService.getOrderWallet(order.id).then(setOrderWallet).catch(() => setOrderWallet(null));
  }, [order.id, order.payments?.length]);

  // Line-description fix: lines and order logs read through objList (a stored value that is not a list, or a null entry, blanked the app).
  const lineList = objList<any>(order.items);
  const orderLogList = objList<any>(order.logs);
  const totalSalesValue = lineList.reduce((s, i) => s + (numOf(getItemEffectiveQty(i)) * numOf(i.pricePerUnit)), 0); // NaN leftovers: unreadable figures count as 0
  // REL-OBS item 2: the printed tax invoice rows include VAT (gross), so its totals print Subtotal (net), VAT and GRAND TOTAL
  // (gross = net + VAT, the ledger-gross ruling), each rounded to cents so the printed figures add up. Display only; the order
  // window's own total (Total Contract Value) stays net.
  // INV-ROUND (validation G1): with prices of more than 2 decimals the old Grand total (rounded net + rounded VAT) could differ by
  // 0.01 from the rows. Now the Grand total is the rows' exact sum (net + VAT) rounded to cents once, and the printed VAT is
  // Grand total minus Subtotal, so the three printed figures add up and match the rows. When the net is already whole cents
  // (every order with whole-cent prices) the figures are computed as before, except that the VAT is rounded float-safe (G1b: a VAT of
  // exactly half a cent, e.g. 452.685, could round down through float noise and print a Grand total 0.01 below the rows).
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const roundCents = (n: number) => Math.round(Number((n * 100).toPrecision(15))) / 100; // drops float noise first (28.499999999999996 -> 28.5)
  const netIsWholeCents = Math.abs(totalSalesValue - round2(totalSalesValue)) < 1e-7;
  const invoiceNet = netIsWholeCents ? round2(totalSalesValue) : roundCents(totalSalesValue);
  const invoiceVatExact = lineList.reduce((s, i) => s + (numOf(getItemEffectiveQty(i)) * numOf(i.pricePerUnit)) * numOf(i.taxPercent) / 100, 0);
  const invoiceVatWholeNet = roundCents(invoiceVatExact); // used only when the net is whole cents (then Grand = net + VAT rounded)
  const invoiceGross = netIsWholeCents ? round2(invoiceNet + invoiceVatWholeNet) : roundCents(totalSalesValue + invoiceVatExact);
  const invoiceVat = netIsWholeCents ? invoiceVatWholeNet : roundCents(invoiceGross - invoiceNet);
  const money2 = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
  // R38 B11 (row 40): an API hold (flag isHold, status unchanged) is a hold too; the reason is the stored one (or the strategic-hold log line).
  const holdInfo = getOrderHoldInfo(order);
  // R38 B11 fix (validation G1): the stored deliveries and lines read safely for the Deliveries section (older or hand-made data).
  const deliveryRows: any[] = Array.isArray((order as any).deliveries) ? (order as any).deliveries.filter((d: any) => d && typeof d === 'object' && !Array.isArray(d)) : [];
  // ERP-R49-NONCRIT N7 / N3: the delivery note buttons follow the server's role checks, with the roles of the user's groups counted as the
  // server counts them. Download: an admin or an inventory role (Settings roleMappings.inventory, default ['inventory']; group roles count),
  // or the user's own role management, finance, order management, sales, warehouse, logistics (others get 403: button hidden). Filing the signed note later
  // (a delivery without one, e.g. a keeper delivery): an admin, management, an inventory role or a Shipment role (roleMappings.shipment).
  const [dnGroups, setDnGroups] = useState<any[]>([]);
  useEffect(() => {
    if (deliveryRows.length === 0) return;
    let live = true;
    dataService.getUserGroups().then((g: any) => { if (live && Array.isArray(g)) setDnGroups(g); }).catch(() => {});
    return () => { live = false; };
  }, [deliveryRows.length > 0]);
  const dnOwn: string[] = Array.isArray(currentUser?.roles) ? currentUser.roles.filter((r: any) => typeof r === 'string') : [];
  const dnRoles: string[] = (() => {
    const set = new Set<string>(dnOwn);
    const gids: any[] = Array.isArray(currentUser?.groupIds) ? currentUser.groupIds : [];
    dnGroups.forEach((g: any) => { if (g && gids.includes(g.id) && Array.isArray(g.roles)) g.roles.forEach((r: any) => { if (typeof r === 'string') set.add(r); }); });
    return Array.from(set);
  })();
  const dnMap: any = (config && (config.settings as any) && (config.settings as any).roleMappings) || {};
  const dnInv: string[] = Array.isArray(dnMap.inventory) && dnMap.inventory.length ? dnMap.inventory : ['inventory'];
  const dnShip: string[] = Array.isArray(dnMap.shipment) && dnMap.shipment.length ? dnMap.shipment : ['shipment'];
  const dnIsAdmin = dnRoles.includes('admin');
  // as the server: group roles count for admin and the inventory roles; the other note roles are the user's own stored roles
  const canDownloadNote = dnIsAdmin || dnRoles.some(r => dnInv.includes(r)) || dnOwn.some(r => ['management', 'finance', 'order_management', 'sales', 'warehouse', 'logistics'].includes(r));
  const canAttachNote = dnIsAdmin || dnRoles.includes('management') || dnRoles.some(r => dnInv.includes(r) || dnShip.includes(r));
  const [dnBusy, setDnBusy] = useState<string | null>(null);
  const attachSignedNote = async (deliveryId: string, file: File | undefined) => {
    if (!file || dnBusy) return;
    setDnBusy(deliveryId);
    try {
      const up: any = await dataService.uploadProofOfDelivery(file);
      const saved: any = await dataService.attachDeliveryNote(order.id, deliveryId, up && up.filePath);
      if (saved && typeof saved === 'object' && saved.id === order.id) setOrder(saved);
    } catch (e: any) {
      alert((isAr && e && e.errorAr) || (e && e.message) || 'Failed');
    } finally {
      setDnBusy(null);
    }
  };
  const orderLines: any[] = Array.isArray(order.items) ? order.items.filter((i: any) => i && typeof i === 'object') : [];
  const { language } = useLanguage();
  const isAr = language === 'ar';
  const isFinanceBlocked = holdInfo.onHold || isOverdue;
  // Multi-currency amendment: order details always render in the order's
  // native currency. costLine in the BoM remains in its PO currency (which
  // is its native denomination) — currency only applies to revenue-side
  // totals and per-line price.
  const orderCurrency = getOrderCurrency(order);
  const invoiceTemplateRef = React.useRef<HTMLDivElement>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [rasterizedLogo, setRasterizedLogo] = useState<string>('');

  useEffect(() => {
    if (config?.settings.companyLogo) {
      rasterizeLogo(config.settings.companyLogo).then(setRasterizedLogo);
    }
  }, [config?.settings.companyLogo]);

  const handleDownloadInvoice = async () => {
    if (!invoiceTemplateRef.current) return;
    setIsDownloading(true);
    
    // Add stable rendering delay
    setTimeout(async () => {
      try {
        if (!invoiceTemplateRef.current) return;
        const canvas = await safeHtml2Canvas(invoiceTemplateRef.current, {
          scale: 2,
          useCORS: true,
          logging: false,
          backgroundColor: '#ffffff'
        });
        const imgData = canvas.toDataURL('image/png');
        const pdf = new jsPDF('p', 'mm', 'a4');
        const pageWidth = pdf.internal.pageSize.getWidth();
        const imgWidth = pageWidth;
        const imgHeight = (canvas.height * imgWidth) / canvas.width;
        pdf.addImage(imgData, 'PNG', 0, 0, imgWidth, imgHeight);
        pdf.save(`Invoice-${order.invoiceNumber || order.internalOrderNumber}.pdf`);
      } catch (err) {
        console.error("PDF generation failed:", err);
        alert("Failed to generate PDF. Check console for details.");
      } finally {
        setIsDownloading(false);
      }
    }, 600);
  };

  const handleHardDelete = async () => {
    if (!hardDeleteReason.trim() || !hardDeleteConfirm1 || !hardDeleteConfirm2) return;
    setIsDeleting(true);
    try {
      await dataService.dispatchAction(order.id, 'hard-delete-order', { reason: hardDeleteReason });
      alert("Order permanently deleted and traces completely erased.");
      // Hard reload since data is completely wiped behind the scenes, ensuring the frontend pulls fresh DB without caching issues.
      window.location.reload();
    } catch (e: any) {
      alert("Failed to hard delete: " + e.message);
      setIsDeleting(false);
    }
  };

  const handleExportOrderPdf = () => {
    const pdf = new jsPDF('p', 'mm', 'a4');
    let y = 15;
    const line = (t: string, size = 10) => { pdf.setFontSize(size); pdf.text(t, 14, y); y += size > 10 ? 9 : 6; if (y > 280) { pdf.addPage(); y = 15; } };
    line(`Order ${order.internalOrderNumber || order.id}`, 16);
    line(`PO reference: ${order.customerReferenceNumber || '-'}`);
    line(`Customer: ${order.customerName || '-'}`);
    line(`Status: ${order.status}`);
    line(`Order date: ${order.orderDate || '-'}`);
    y += 3;
    line('Line items', 12);
    lineList.forEach((it: any, i: number) => line(`${i + 1}. ${String(plainText(it.description) || plainText(it.name) || plainText(it.itemName) || 'Item').slice(0, 60)}  qty ${getItemEffectiveQty(it)}  price ${numOf(it.pricePerUnit).toLocaleString('en-US')}`)); // the same line figures as the window and the invoice (lowered quantity, pricePerUnit)
    y += 3;
    line('History', 12);
    orderLogList.forEach((l: any) => line(`${plainText(l.timestamp).slice(0, 19)}  ${plainText(l.user)}  ${plainText(l.message).slice(0, 70)}`));
    pdf.save(`Order-${order.internalOrderNumber || order.id}.pdf`);
  };

  const supplierPos = supplierPurchases([order]).filter(p => p.poNumber); // t260

  // t224: this template prints the whole PO, so not for a PO invoiced in parts (Finance > Orders > Invoices prints each part)
  const showInvoiceButton = !(order.invoices?.length && (order.invoices.length > 1 || !order.invoiceNumber)) && [OrderStatus.INVOICED, OrderStatus.HUB_RELEASED, OrderStatus.DELIVERED].includes(order.status);

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-50 flex items-center justify-center p-4">
      {/* Hidden Invoice Template */}
      <div className="fixed -left-[2000px] top-0 overflow-visible">
        <div ref={invoiceTemplateRef} className="p-12" style={{ width: '800px', minHeight: '1100px', fontVariantLigatures: 'normal', direction: 'ltr', backgroundColor: '#ffffff', color: '#0f172a' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '40px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              {rasterizedLogo && (
                <div style={{ height: '64px', display: 'flex', alignItems: 'flex-start' }}>
                  <img src={rasterizedLogo} alt="Company Logo" style={{ maxHeight: '100%', maxWidth: '200px', objectFit: 'contain' }} />
                </div>
              )}
              <div style={{ direction: 'rtl', textAlign: 'right', alignSelf: 'flex-start' }}>
                <div style={{ fontSize: '20px', fontWeight: 900, color: '#0f172a' }}>{config?.settings.companyName || 'Nexus ERP'}</div>
                <div style={{ fontSize: '12px', fontWeight: 700, color: '#475569', whiteSpace: 'pre-line', lineHeight: '1.6' }}>{config?.settings.companyAddress || 'Cairo, Egypt'}</div>
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
            </div>
          </div>
          <div className="border-t-2 border-b-2 border-slate-200 py-3 mb-8 flex justify-center items-center">
            <h2 className="text-xl font-black uppercase flex items-center gap-6"><span>TAX INVOICE / فاتورة ضريبية</span></h2>
          </div>
          <div className="grid grid-cols-2 gap-8 mb-10">
            <div className="border-2 border-slate-900 divide-y-2 divide-slate-900">
              <div className="grid grid-cols-3"><div className="col-span-1 p-3 bg-slate-50 border-r-2 border-slate-900 font-bold text-xs text-right">Customer:</div><div className="col-span-2 p-3 font-black text-sm uppercase">{order.customerName}</div></div>
              <div className="grid grid-cols-3"><div className="col-span-1 p-3 bg-slate-50 border-r-2 border-slate-900 font-bold text-xs text-right">Invoice No:</div><div className="col-span-2 p-3 font-mono font-black text-blue-600 text-xs">{order.invoiceNumber || 'DRAFT'}</div></div>
            </div>
            <div className="border-2 border-slate-900 divide-y-2 divide-slate-900">
              <div className="grid grid-cols-3"><div className="col-span-2 p-3 font-black text-sm text-center tracking-widest">{new Date().toLocaleDateString()}</div><div className="col-span-1 p-3 bg-slate-50 border-l-2 border-slate-900 font-bold text-xs">Date:</div></div>
              <div className="p-3 bg-slate-50 text-center font-bold text-[10px]">Tax Authority - Cairo</div>
              <div className="grid grid-cols-3"><div className="col-span-2 p-3 font-mono font-black text-xs text-center tracking-widest">522 803 435</div><div className="col-span-1 p-3 bg-slate-50 border-l-2 border-slate-900 font-bold text-[9px]">Tax ID:</div></div>
            </div>
          </div>
          <div className="border-2 border-slate-900 mb-10 min-h-[400px] flex flex-col">
            <div className="grid grid-cols-12 border-b-2 border-slate-900 bg-slate-50 text-[11px] font-black uppercase text-center">
              <div className="col-span-6 p-3 border-r-2 border-slate-900">Description</div>
              <div className="col-span-1 p-3 border-r-2 border-slate-900">Price</div>
              <div className="col-span-1 p-3 border-r-2 border-slate-900">Qty</div>
              <div className="col-span-2 p-3 border-r-2 border-slate-900">Tax %</div>
              <div className="col-span-2 p-3">Total</div>
            </div>
            {lineList.map(item => (
              <div key={item.id} className="grid grid-cols-12 border-b-2 border-slate-900 text-center font-black text-sm">
                <div className="col-span-6 p-4 border-r-2 border-slate-900 text-left">{plainText(item.description)}</div>
                <div className="col-span-1 p-4 border-r-2 border-slate-900">{numOf(item.pricePerUnit).toLocaleString()}</div>
                <div className="col-span-1 p-4 border-r-2 border-slate-900">{getItemEffectiveQty(item)}</div>
                <div className="col-span-2 p-4 border-r-2 border-slate-900">{plainText(item.taxPercent)}%</div>
                <div className="col-span-2 p-4">{((numOf(getItemEffectiveQty(item)) * numOf(item.pricePerUnit)) * (1 + numOf(item.taxPercent) / 100)).toLocaleString()}</div>
              </div>
            ))}
          </div>
          <div className="flex justify-end">
            <div className="w-64 border-2 border-slate-900 divide-y-2 divide-slate-900 font-black">
              <div className="grid grid-cols-2">
                <div className="p-3 border-r-2 border-slate-900 text-xs uppercase">SUBTOTAL (NET)</div>
                <div data-testid="invoice-subtotal" className="p-3 text-right text-sm">{money2(invoiceNet)} {orderCurrency}</div>
              </div>
              <div className="grid grid-cols-2">
                <div className="p-3 border-r-2 border-slate-900 text-xs uppercase">VAT</div>
                <div data-testid="invoice-vat" className="p-3 text-right text-sm">{money2(invoiceVat)} {orderCurrency}</div>
              </div>
              <div className="grid grid-cols-2 bg-slate-100">
                <div className="p-3 border-r-2 border-slate-900 text-sm uppercase">GRAND TOTAL</div>
                <div data-testid="invoice-grand-total" className="p-3 text-right text-xl">{money2(invoiceGross)} {orderCurrency}</div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-300">

        {isFinanceBlocked && (
          <div className="bg-amber-600 text-white px-6 py-3 flex items-center justify-between shadow-lg z-10">
            <div className="flex items-center gap-3">
              <i className="fa-solid fa-triangle-exclamation text-xl"></i>
              <div>
                <span className="font-black uppercase tracking-widest text-sm">Financial Control Active</span>
                <p data-testid="order-hold-banner" className="text-[10px] font-bold opacity-80 uppercase">
                  {holdInfo.onHold
                    ? (holdInfo.kind === 'strategic'
                        ? (isAr ? `الطلب موقوف من الإدارة المالية: ${holdInfo.reason || 'لم يُذكر سبب'}` : `Order paused by Finance: ${holdInfo.reason || 'No reason provided'}`)
                        : (isAr ? `الطلب معلّق (إيقاف عبر الواجهة البرمجية): ${holdInfo.reason || 'لم يُذكر سبب'}` : `Order on hold (API hold): ${holdInfo.reason || 'No reason provided'}`))
                    : 'Customer has overdue payments / Credit Hold.'}
                </p>
              </div>
            </div>
          </div>
        )}

        {orderWallet && (
          <div data-testid="order-wallet" className="bg-emerald-50 border-b border-emerald-100 px-6 py-3 flex flex-wrap items-center gap-x-8 gap-y-1 text-[11px] font-bold uppercase tracking-wide text-emerald-900">
            <span><i className="fa-solid fa-wallet mr-2"></i>Order wallet</span>
            <span>Received from customer: {Number(orderWallet.paid).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
            <span>Paid to suppliers: {Number(orderWallet.paidOut || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
            <span>Wallet (paid money): {Number(orderWallet.walletBalance).toLocaleString(undefined, { minimumFractionDigits: 2 })}</span>
            <span>Project: {orderWallet.projectName}</span>
          </div>
        )}

        {delayReason && (
          <div className="bg-rose-50 border-b border-rose-100 px-6 py-4 flex items-center gap-4 animate-in slide-in-from-top-2">
            <div className="w-10 h-10 rounded-full bg-rose-600 text-white flex items-center justify-center shadow-lg shadow-rose-200">
              <i className="fa-solid fa-clock-rotate-left"></i>
            </div>
            <div>
              <h4 className="text-xs font-black text-rose-900 uppercase tracking-widest">Process Latency Alert</h4>
              <p className="text-sm font-bold text-rose-600">This PO has been in the status of '<span className="uppercase">{getDynamicOrderStatusStyle(order, config).label}</span>' for <span className="underline decoration-rose-300 underline-offset-4">{delayReason}</span>.</p>
            </div>
          </div>
        )}

        <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-white">
          <div className="flex items-center gap-5">
            <div className={`w-14 h-14 rounded-2xl flex items-center justify-center text-2xl shadow-inner bg-${getDynamicOrderStatusStyle(order, config).color}-50 text-${getDynamicOrderStatusStyle(order, config).color}-600`}>
              <i className={`fa-solid ${getDynamicOrderStatusStyle(order, config).icon}`}></i>
            </div>
            <div>
              <div className="flex items-center gap-3">
                <h3 className="text-2xl font-black text-slate-800 tracking-tight">{order.customerName}</h3>
                <span className="px-3 py-1 bg-slate-100 text-slate-600 rounded-full text-[10px] font-black uppercase tracking-widest border border-slate-200">
                  {order.internalOrderNumber}
                </span>
                <span className="px-3 py-1 bg-slate-900 text-white rounded-full text-[10px] font-black uppercase tracking-widest" title="Order currency">
                  <i className="fa-solid fa-coins mr-1 opacity-60"></i>{orderCurrency}
                </span>
                {(() => {
                  const poType = getOrderPoType(order);
                  const cfg = getPoTypeConfig(poType);
                  return (
                    <span className={`px-3 py-1 ${cfg.badgeClass} rounded-full text-[10px] font-black uppercase tracking-widest border flex items-center gap-1.5 shadow-xs`} title={cfg.label}>
                      <i className={`fa-solid ${cfg.icon} text-[9px]`}></i> {cfg.shortLabel}
                    </span>
                  );
                })()}
                {order.projectName && order.projectName.trim() !== '' && (
                  <span className="px-3 py-1 bg-violet-50 text-violet-700 rounded-full text-[10px] font-black uppercase tracking-widest border border-violet-200 flex items-center gap-1.5 shadow-xs">
                    <i className="fa-solid fa-diagram-project text-[9px] text-violet-500"></i> Project: {order.projectName}
                  </span>
                )}
                {order.status === OrderStatus.REJECTED && (
                  <span className="bg-red-100 text-red-600 px-3 py-1 rounded-full text-[10px] font-black uppercase border border-red-200">Permanently Closed</span>
                )}
              </div>
              <div className="flex items-center gap-4 mt-1 flex-wrap">
                <div className={`text-xs font-bold uppercase tracking-widest text-${getDynamicOrderStatusStyle(order, config).color}-600`}>
                  {getDynamicOrderStatusStyle(order, config).label} Stage
                </div>
                <div className="w-1 h-1 bg-slate-300 rounded-full"></div>
                <div className="text-xs text-slate-400 font-medium">Ref: {order.customerReferenceNumber || 'None'}</div>
                {order.contractId && (
                  <>
                    <div className="w-1 h-1 bg-slate-300 rounded-full"></div>
                    <div className="text-xs text-teal-600 font-bold uppercase">Contract: {order.contractId}</div>
                  </>
                )}
                {order.blanketContractId && (
                  <>
                    <div className="w-1 h-1 bg-slate-300 rounded-full"></div>
                    <div className="text-xs text-indigo-600 font-bold uppercase">Settling: {order.blanketContractId}</div>
                  </>
                )}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {!isInternalStockOrder(order as any) && <PaymentScheduleButton orderId={order.id} name={`${order.internalOrderNumber || order.id} - ${order.customerName}`} testid="order-schedule" />}
            {isSuperUser && (
              <button 
                onClick={() => setShowHardDeleteConfirm(!showHardDeleteConfirm)}
                className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${
                  showHardDeleteConfirm ? 'bg-red-600 text-white shadow-lg shadow-red-200' : 'bg-red-50 text-red-600 hover:bg-red-100 hover:shadow-inner'
                }`}
              >
                <i className="fa-solid fa-trash-can mr-2"></i>
                {showHardDeleteConfirm ? 'Cancel Deletion' : 'Hard Delete PO'}
              </button>
            )}
            <button
              onClick={handleExportOrderPdf}
              className="px-6 py-3 bg-slate-700 text-white rounded-xl text-[10px] font-black uppercase shadow-lg hover:bg-slate-800 transition-all flex items-center gap-2"
            >
              <i className="fa-solid fa-file-pdf"></i>
              Export Order PDF
            </button>
            {showInvoiceButton && (
              <button
                onClick={handleDownloadInvoice}
                disabled={isDownloading}
                className="px-6 py-3 bg-blue-600 text-white rounded-xl text-[10px] font-black uppercase shadow-lg shadow-blue-200 hover:bg-blue-700 transition-all flex items-center gap-2"
              >
                {isDownloading ? <i className="fa-solid fa-circle-notch fa-spin"></i> : <i className="fa-solid fa-file-invoice-dollar"></i>}
                Download Tax Invoice
              </button>
            )}
            <button onClick={onClose} className="w-12 h-12 flex items-center justify-center rounded-2xl bg-slate-50 hover:bg-slate-100 text-slate-400 hover:text-slate-800 transition-all active:scale-90"><i className="fa-solid fa-xmark text-lg"></i></button>
          </div>
        </div>

        {supplierPos.length > 0 && ( // t260: each supplier PO of this order, in a row of their own: an order can have many
          <div data-testid="order-supplier-pos" className="shrink-0 max-h-40 overflow-y-auto border-b border-slate-100 px-6 py-3 flex flex-wrap items-center gap-x-6 gap-y-2">
            {supplierPos.map(p => (
              <span key={p.key} className="inline-flex min-w-0 flex-wrap items-center gap-2 text-[10px] font-black text-slate-600"><bdi dir="ltr" className="min-w-0 break-all">{p.poNumber}</bdi>
                <SupplierInvoicesButton supplierId={p.supplierId} poNumber={p.poNumber} name={`${p.poNumber} - ${p.supplierName}`} testid={`order-supplier-invoices-${p.poNumber}`} />
                <SupplierScheduleButton supplierId={p.supplierId} poNumber={p.poNumber} name={`${p.poNumber} - ${p.supplierName}`} testid={`order-supplier-schedule-${p.poNumber}`} /></span>
            ))}
          </div>
        )}

        {showHardDeleteConfirm && (
          <div className="bg-red-50 border-b-2 border-red-200 p-6 flex flex-col items-center justify-center space-y-4 animate-in slide-in-from-top-4 z-20">
            <h4 className="text-xl font-black text-red-900 uppercase tracking-widest flex items-center gap-3">
              <i className="fa-solid fa-triangle-exclamation text-red-600 text-2xl"></i>
              Critical Action: Permanent Deletion
            </h4>
            <div className="max-w-xl text-center text-sm font-bold text-red-700">
              This action will completely erase the order, its trace, line items, and revert financial/inventory allocations. This cannot be undone by ANY user.
            </div>
            <div className="w-full max-w-xl flex flex-col gap-3 bg-white p-6 rounded-2xl border border-red-100 shadow-sm mt-2">
              <input 
                type="text"
                placeholder="Required: State the reason for complete deletion..."
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-red-500 mb-2"
                value={hardDeleteReason}
                onChange={(e) => setHardDeleteReason(e.target.value)}
              />
              <label className="flex items-center gap-3 cursor-pointer group">
                <input 
                  type="checkbox"
                  className="w-4 h-4 rounded text-red-600 focus:ring-red-500 border-slate-300 pointer-events-none"
                  checked={hardDeleteConfirm1}
                  onChange={(e) => setHardDeleteConfirm1(e.target.checked)}
                />
                <span className="text-xs font-bold text-slate-700 group-hover:text-red-600 transition-colors">I confirm the Superuser action to permanently delete this PO.</span>
              </label>
              <label className="flex items-center gap-3 cursor-pointer group">
                <input 
                  type="checkbox"
                  className="w-4 h-4 rounded text-red-600 focus:ring-red-500 border-slate-300 pointer-events-none"
                  checked={hardDeleteConfirm2}
                  onChange={(e) => setHardDeleteConfirm2(e.target.checked)}
                />
                <span className="text-xs font-bold text-slate-700 group-hover:text-red-600 transition-colors">I confirm this action was explicitly approved by Management.</span>
              </label>
            </div>
            <button 
              onClick={handleHardDelete}
              disabled={!hardDeleteConfirm1 || !hardDeleteConfirm2 || !hardDeleteReason.trim() || isDeleting}
              className="px-8 py-3 mt-2 bg-red-600 disabled:opacity-50 disabled:cursor-not-allowed hover:bg-red-700 text-white font-black uppercase text-xs rounded-xl shadow-lg shadow-red-200 transition-all focus:ring-4 focus:ring-red-100"
            >
              {isDeleting ? 'Erasing...' : 'Confirm & Execute Hard Delete'}
            </button>
          </div>
        )}

        <div className="flex-1 overflow-hidden flex">
          <div className="flex-1 overflow-y-auto p-8 space-y-10 custom-scrollbar">
            {order.status === OrderStatus.REJECTED && (
              <div className="bg-red-50 border border-red-200 p-6 rounded-2xl flex gap-4">
                <i className="fa-solid fa-circle-exclamation text-red-600 text-xl"></i>
                <div>
                  <h5 className="font-black text-red-900 uppercase tracking-widest text-xs">Closed Workflow: Order Rejected</h5>
                  <p className="text-sm text-red-700 mt-1 italic">"{order.rejectionReason}"</p>
                </div>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="bg-slate-50 p-5 rounded-2xl border border-slate-100 group hover:border-blue-200 transition-colors">
                <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Order Progress</div>
                <div className="flex items-end gap-2"><div className="text-2xl font-black text-slate-800">{lineList.filter(i => i.isAccepted).length}</div><div className="text-sm text-slate-400 font-bold mb-1">/ {lineList.length} Lines Study Complete</div></div>
              </div>
              <div className="bg-slate-50 p-5 rounded-2xl border border-slate-100 group hover:border-emerald-200 transition-colors">
                <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Total Contract Value</div>
                <div className="text-2xl font-black text-emerald-600">{totalSalesValue.toLocaleString()} <span className="text-xs font-bold opacity-60">{orderCurrency}</span></div>
              </div>
              <div className="bg-slate-50 p-5 rounded-2xl border border-slate-100 group hover:border-indigo-200 transition-colors">
                <div className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2">Logged Date</div>
                <div className="text-sm font-bold text-slate-800 flex items-center gap-2">
                  <i className="fa-solid fa-calendar-day text-slate-300"></i>
                  {new Date(orderLogList.find(l => l.status === OrderStatus.LOGGED)?.timestamp || order.dataEntryTimestamp).toLocaleDateString()}
                </div>
              </div>
            </div>
            <div className="space-y-4">
              <UnreadableNotice entries={unreadableFigures([order])} ar={language === 'ar'} />
              <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                <h4 className="text-[11px] font-black text-slate-400 uppercase tracking-[0.2em]">Detailed Line Items</h4>
                <span className="text-[10px] text-slate-400 font-bold italic">Click any item to view manufacturing parts & log history</span>
              </div>
              <div className="space-y-3">
                {lineList.map(item => (
                  <div key={item.id} className={`rounded-2xl border transition-all duration-300 overflow-hidden ${expandedItemId === item.id ? 'border-blue-200 ring-4 ring-blue-50 bg-white' : 'border-slate-200 bg-slate-50/30 hover:bg-white hover:border-slate-300'}`}>
                    <div className="p-5 flex justify-between items-center group cursor-pointer" onClick={() => setExpandedItemId(expandedItemId === item.id ? null : item.id)}>
                      <div className="flex-1">
                        <div className="flex items-center gap-3"><div className={`w-2 h-2 rounded-full ${item.isAccepted ? 'bg-green-500 shadow-[0_0_8px_rgba(34,197,94,0.5)]' : 'bg-slate-300'}`}></div><div className="font-mono text-[10px] text-blue-500 font-black uppercase tracking-wider">{plainText(item.orderNumber)}</div></div>
                        <div className="font-bold text-slate-800 text-lg group-hover:text-blue-600 transition-colors">{plainText(item.description)}</div>
                        <div className="text-xs text-slate-500 mt-1 flex items-center gap-4"><span className="font-medium">{getItemEffectiveQty(item)} {plainText(item.unit)} @ {numOf(item.pricePerUnit).toLocaleString()} {orderCurrency}</span></div>
                      </div>
                      <div className="text-right flex items-center gap-6">
                        <div className="hidden sm:block"><div className="text-[10px] font-black text-slate-400 uppercase mb-0.5">Line Total</div><div className="font-black text-slate-900 text-lg">{(numOf(getItemEffectiveQty(item)) * numOf(item.pricePerUnit)).toLocaleString()} <span className="text-[10px] opacity-40">{orderCurrency}</span></div></div>
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center bg-white border border-slate-200 text-slate-400 transition-transform duration-300 ${expandedItemId === item.id ? 'rotate-180 bg-blue-600 border-blue-600 text-white shadow-lg' : 'group-hover:border-blue-300 group-hover:text-blue-500'}`}><i className="fa-solid fa-chevron-down text-xs"></i></div>
                      </div>
                    </div>
                    {expandedItemId === item.id && (
                      <div className="px-6 pb-6 pt-2 bg-slate-50/50 border-t border-slate-100 animate-in slide-in-from-top-2 duration-300">
                        <div className="flex gap-8 mb-6 border-b border-slate-200">
                          <button onClick={(e) => { e.stopPropagation(); setExpandedTab('bom'); }} className={`pb-3 text-[10px] font-black uppercase tracking-[0.15em] transition-all relative ${expandedTab === 'bom' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'}`}>Manufacturing BoM{expandedTab === 'bom' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 rounded-full"></div>}</button>
                          <button onClick={(e) => { e.stopPropagation(); setExpandedTab('logs'); }} className={`pb-3 text-[10px] font-black uppercase tracking-[0.15em] transition-all relative ${expandedTab === 'logs' ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'}`}>Line Item Activity{expandedTab === 'logs' && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-600 rounded-full"></div>}</button>
                        </div>
                        {expandedTab === 'bom' ? (<div className="animate-in fade-in duration-500">{objList(item.components).length > 0 ? (<BoMTable components={item.components} orderCurrency={orderCurrency} orders={orders} order={order} />) : (<div className="py-12 text-center bg-white rounded-2xl border-2 border-dashed border-slate-100"><div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4"><i className="fa-solid fa-microscope text-2xl text-slate-200"></i></div><p className="text-xs text-slate-400 font-bold uppercase tracking-widest">No manufacturing study complete</p></div>)}</div>) : (<div className="animate-in fade-in duration-500"><div className="bg-white p-6 rounded-2xl border border-slate-100 shadow-sm"><LogTimeline logs={item.logs} /></div></div>)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="w-80 bg-slate-50 border-l border-slate-100 overflow-y-auto p-8 custom-scrollbar">
            <div className="sticky top-0">
              {/* R38 B11 (row 41): the deliveries of the order (date, lines and quantities, proof of delivery) */}
              {/* R38 B11 fix (validation G1): every stored value is read safely (a list that is not a list, a line that is not an object,
                  a quantity, id, date or file that is not text or a number): such a value shows '-' or is skipped, the page never blanks. */}
              {deliveryRows.length > 0 && (
                <div data-testid="order-deliveries" className="mb-6 bg-white rounded-2xl border border-slate-100 p-4">
                  <h4 className="text-[11px] font-black text-slate-600 uppercase tracking-widest mb-3">{isAr ? `التسليمات (${deliveryRows.length})` : `Deliveries (${deliveryRows.length})`}</h4>
                  {deliveryRows.map((d, di) => {
                    const dv: any = (d as any).date;
                    const t = typeof dv === 'number' ? new Date(dv) : (plainText(dv) ? new Date(plainText(dv)) : null);
                    const did = plainText((d as any).id);
                    const lines: any[] = Array.isArray((d as any).items) ? (d as any).items.filter((x: any) => x && typeof x === 'object' && !Array.isArray(x)) : [];
                    const pod = einvoiceHref((d as any).podFilePath);
                    return (
                      <div key={did || di} className="text-[10px] text-slate-600 border-t border-slate-100 pt-2 mt-2 first:border-t-0 first:pt-0 first:mt-0">
                        <div className="font-black">{t && !Number.isNaN(t.getTime()) ? t.toLocaleDateString(isAr ? 'ar-EG' : 'en-US') : '-'} <span className="font-mono text-slate-400">{did}</span></div>
                        {lines.map((di2, k) => {
                          const line: any = orderLines.find((i: any) => i.id === di2.itemId);
                          return <div key={k}>{plainText(line && line.description) || plainText(di2.itemId) || '-'}: {isAr ? 'الكمية' : 'qty'} {plainText(di2.qty) || '-'}</div>;
                        })}
                        {pod && <a href={pod} target="_blank" rel="noreferrer" className="text-blue-600 font-bold">{isAr ? 'إثبات التسليم' : 'Proof of delivery'}</a>}
                        {/* R49 (ERP-DELIVERY-OVERRIDE): a keeper delivery under the finance delegation is marked; any delivery's note can be downloaded again */}
                        {(d as any).delegated === true && <div data-testid="delivery-delegated" className="text-violet-700 font-bold">{isAr ? 'تسليم بتفويض أمين المخزن (دون اعتماد المالية)' : 'Keeper delivery (finance approval delegated)'}{plainText((d as any).keeper) ? ` · ${plainText((d as any).keeper)}` : ''}</div>}
                        {!pod && did && canAttachNote && (
                          <label data-testid="delivery-note-attach" className={`text-emerald-700 font-bold underline cursor-pointer ${isAr ? 'mr-2' : 'ml-2'}`}>
                            {dnBusy === did ? (isAr ? 'جارٍ الرفع...' : 'Uploading...') : (isAr ? 'إرفاق إذن التسليم الموقّع' : 'Attach signed delivery note')}
                            <input type="file" className="hidden" disabled={dnBusy !== null} onChange={(e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; attachSignedNote(did, f || undefined); }} />
                          </label>
                        )}
                        {did && canDownloadNote && <button type="button" data-testid="delivery-note-download" onClick={() => dataService.downloadDeliveryNote(order.id, did).catch((e: any) => alert((isAr && e.errorAr) || e.message))} className={`text-blue-600 font-bold underline ${isAr ? 'mr-2' : 'ml-2'}`}>{isAr ? 'إذن التسليم' : 'Delivery note'}</button>}
                      </div>
                    );
                  })}
                </div>
              )}
              {/* R38 B11 (row 14 part): the attached Gov. e-invoice (or that it is requested and not attached yet) */}
              {(order.einvoiceFile || order.einvoiceRequested) && (
                <div data-testid="order-einvoice" className="mb-6 bg-white rounded-2xl border border-slate-100 p-4 text-[10px] text-slate-600">
                  <h4 className="text-[11px] font-black text-slate-600 uppercase tracking-widest mb-2">{isAr ? 'الفاتورة الإلكترونية الحكومية' : 'Gov. E-Invoice'}</h4>
                  {order.einvoiceFile
                    ? (einvoiceHref(order.einvoiceFile)
                        ? <a href={einvoiceHref(order.einvoiceFile)} target="_blank" rel="noreferrer" className="text-blue-600 font-bold break-all">{isAr ? 'مرفقة: ' : 'Attached: '}{plainText(order.einvoiceFile).split('/').pop()}</a>
                        : <span className="font-bold">{isAr ? 'مرفقة: ' : 'Attached: '}-</span>)
                    : <span className="text-amber-600 font-bold">{isAr ? 'مطلوبة، لم تُرفق بعد' : 'Requested, not attached yet'}</span>}
                </div>
              )}
              <div className="flex items-center gap-3 mb-8 border-b border-slate-200 pb-4"><div className="w-8 h-8 rounded-lg bg-white flex items-center justify-center shadow-sm text-blue-500"><i className="fa-solid fa-timeline text-xs"></i></div><h4 className="text-[11px] font-black text-slate-600 uppercase tracking-widest">Lifecycle Audit</h4></div>
              <LogTimeline logs={order.logs} />
            </div>
          </div>
        </div>
        <div className="p-6 bg-slate-50 border-t border-slate-100 flex justify-between items-center">
          <div className="flex gap-4 text-[10px] font-bold text-slate-400"><span className="flex items-center gap-1.5"><i className="fa-solid fa-circle-check text-green-500"></i> Auto-saved to Cloud</span><span className="flex items-center gap-1.5"><i className="fa-solid fa-shield-halved text-blue-500"></i> Audit logs secured</span></div>
          <button onClick={onClose} className="px-12 py-3 bg-slate-900 text-white font-black text-xs uppercase tracking-[0.2em] rounded-2xl hover:bg-black hover:shadow-xl active:scale-95 transition-all">Close Dashboard</button>
        </div>
      </div>
    </div>
  );
};
