import { CustomerOrder, CustomerOrderItem, ManufacturingComponent, DEFAULT_CURRENCY, OrderStatus } from './types';
import type { Options } from 'html2canvas';
import { isInternalStockOrder } from './shared/orderMoney';

export const getItemEffectiveQty = (item: CustomerOrderItem): number => {
    const qty = item.alteredQty !== undefined && item.alteredQty !== null ? item.alteredQty : item.quantity;
    // second gap fix (sweep): a stored quantity that is an object reads as a missing one (1), so screens that show the quantity never
    // get an object child (it blanked the page); numbers, text and every app-written value read exactly as before
    if (qty !== null && typeof qty === 'object' && !Array.isArray(qty)) return 1;
    // v1.0001341 (ERP-IT18-ZEROQTY, money): a line altered to 0 units counts 0 (was 1, so the screens kept one unit of revenue, VAT and
    // receivable); a missing, 0 or unreadable stored quantity without an alteration (older data) still reads 1 as before
    if (item.alteredQty === 0) return 0;
    return qty || 1;
};

// R36 round 3e (validation 6, OB5): the shared order reading (shared/orderMoney.js isInternalStockOrder, also drops rej_<date>_), the same test as the server
export const isStockOrder = (order?: Partial<CustomerOrder> | null): boolean => isInternalStockOrder(order as any);

export type PoClassification = 'Stock' | 'Blanket' | 'Trade' | 'Manufacturing';

export const getOrderPoType = (
    order?: Partial<CustomerOrder> | null,
    item?: Partial<CustomerOrderItem> | null,
    comp?: Partial<ManufacturingComponent> | null
): PoClassification => {
    if (isStockOrder(order) || comp?.status === 'ORDERED_FOR_STOCK' || comp?.source === 'STOCK') {
        return 'Stock';
    }
    if (order?.blanketOrder || Boolean(order?.contractId) || Boolean(order?.blanketContractId)) {
        return 'Blanket';
    }
    const itemType = plainText(item?.productionType).toUpperCase().trim();
    if (itemType === 'TRADING') return 'Trade';
    if (itemType === 'MANUFACTURING' || itemType === 'OUTSOURCING') return 'Manufacturing';

    const lines = objList<any>(order?.items);
    if (lines.length > 0) {
        const hasMfg = lines.some(i => {
            const pt = plainText(i.productionType).toUpperCase().trim();
            return pt === 'MANUFACTURING' || pt === 'OUTSOURCING';
        });
        if (hasMfg) return 'Manufacturing';

        const hasTrading = lines.some(i => plainText(i.productionType).toUpperCase().trim() === 'TRADING');
        if (hasTrading) return 'Trade';
    }
    return 'Manufacturing';
};

// R38 B11 (rows 40, 42): one reading of "this order is on hold" for every screen. A strategic hold (Finance screen, status IN_HOLD) and
// an API hold (POST /orders/:id/hold, flag isHold, status unchanged) both count. The reason is the stored holdReason; for a strategic
// hold written by an older version (no stored reason) it is read back from the latest "Order placed in STRATEGIC HOLD: ..." log line.
// R38 B11 fix (validation G1): a stored value shown as text on a page is text or a finite number; any other stored shape (object,
// list, true/false, null) shows as '' so React never gets an object child (it blanked the whole app).
export const plainText = (v: unknown): string =>
    typeof v === 'string' ? v : (typeof v === 'number' && Number.isFinite(v)) ? String(v) : '';
// Line-description fix (older stored data): a stored list read on a screen that shows an order (lines, order and line logs,
// deliveries, payments, components) is read through objList: a value that is not a list reads as an empty list and an entry that is
// null or not an object is skipped. lowerText is plainText in lower case, for searches and comparisons. Nothing is written back:
// the stored order keeps its odd value; only what the screen reads is made safe.
export const objList = <T = any>(v: unknown): T[] =>
    Array.isArray(v) ? (v.filter((x: any) => x !== null && typeof x === 'object' && !Array.isArray(x)) as T[]) : [];
export const lowerText = (v: unknown): string => plainText(v).toLowerCase();
// Blank page gap fix (validation of 680dcea): where a screen needs the STORED position of an entry (a payment's index is what Void sends,
// row keys, running totals), the stored list is read through asList (not a list -> empty list, entries kept in place) and each entry is
// tested with isObj (null, number, text and list entries are skipped there, as objList skips them).
export const asList = <T = any>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
export const isObj = (x: unknown): x is Record<string, any> => x !== null && typeof x === 'object' && !Array.isArray(x);
// Blank page second gap fix (validation of 5c03eaa, H1 and sweep): a stored figure of an entry (payment amount, line quantity / price /
// tax, component quantity / cost, delivery qty) is read as the shared money helpers read it (shared/orderMoney.js paymentLE:
// Number(v) || 0): a number stays the same number, numeric text reads as its number, a missing, null, object or other text value reads
// as 0. Used where a screen calls a number method on the figure or adds it up, so a missing or text figure can no longer blank the
// page (undefined.toLocaleString) or turn a total into text ("0abc".toFixed). Nothing is written back.
export const numOf = (v: unknown): number => Number(v) || 0;
// orderView: the order itself when its lines, logs, payments and deliveries (and each line's components and logs) are lists of objects,
// which is every order the app writes, so normal data is read exactly as before; otherwise a display-only shallow copy whose odd lists
// are read through objList. Used where a shared helper whose code is not open to this fix reads the order (getPartialStateMetrics).
const isObjList = (v: unknown) => v === undefined || v === null || (Array.isArray(v) && v.every(x => x !== null && typeof x === 'object' && !Array.isArray(x)));
export const orderView = <T = any>(o: T): T => {
    const x: any = o;
    if (!x || typeof x !== 'object') return o;
    const linesOk = isObjList(x.items) && (x.items || []).every((i: any) => isObjList(i.components) && isObjList(i.logs));
    if (linesOk && isObjList(x.logs) && isObjList(x.payments) && isObjList(x.deliveries)) return o;
    const fix = (v: unknown) => (v === undefined || v === null) ? v : objList(v);
    return {
        ...x, logs: fix(x.logs), payments: fix(x.payments), deliveries: fix(x.deliveries),
        items: (x.items === undefined || x.items === null) ? x.items : objList<any>(x.items).map((i: any) => (isObjList(i.components) && isObjList(i.logs)) ? i : { ...i, components: fix(i.components), logs: fix(i.logs) })
    } as T;
};
export type OrderHoldInfo = { onHold: boolean; kind: 'strategic' | 'api' | null; reason: string };
// R38 B11 fix (validation G3): the server writes "No reason provided" into the log line of a hold made without a reason; that text
// counts as no reason, so the screen shows its own fallback in the screen language ("لم يُذكر سبب" in Arabic).
const NO_HOLD_REASON = ['', 'undefined', 'null', 'no reason provided'];
export const getOrderHoldInfo = (order?: Partial<CustomerOrder> | null): OrderHoldInfo => {
    if (!order) return { onHold: false, kind: null, reason: '' };
    const strategic = order.status === OrderStatus.IN_HOLD;
    const api = Boolean((order as any).isHold);
    if (!strategic && !api) return { onHold: false, kind: null, reason: '' };
    let reason = plainText(order.holdReason).trim();
    if (!reason && strategic) {
        const pre = 'Order placed in STRATEGIC HOLD:';
        const logs = (Array.isArray(order.logs) ? order.logs : []).filter(l => l && typeof l.message === 'string' && l.message.startsWith(pre));
        reason = logs.length ? String(logs[logs.length - 1].message).slice(pre.length).trim() : '';
    }
    if (NO_HOLD_REASON.includes(reason.toLowerCase())) reason = '';
    return { onHold: true, kind: strategic ? 'strategic' : 'api', reason };
};
// R38 B11 (row 14 part): the link of an attached Gov. e-invoice file (stored as an uploads path or a full URL).
// R38 B11 fix (G1): a stored value that is not text gives no link ('').
export const einvoiceHref = (file?: unknown): string => {
    const f = (typeof file === 'string' ? file : '').trim();
    if (!f) return '';
    return /^https?:\/\//i.test(f) || f.startsWith('/') ? f : `/${f}`;
};

export const getPoTypeConfig = (poType: PoClassification) => {
    switch (poType) {
        case 'Stock':
            return {
                type: 'Stock' as const,
                label: 'Stock Order',
                shortLabel: 'Stock',
                arLabel: 'طلب مخزن',
                arShortLabel: 'مخزون',
                badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
                icon: 'fa-boxes-stacked',
                searchKeywords: 'stock stock-order stock order internal-stock internal stock طلب مخزن'
            };
        case 'Blanket':
            return {
                type: 'Blanket' as const,
                label: 'Blanket Order',
                shortLabel: 'Blanket',
                arLabel: 'عقد إطاري',
                arShortLabel: 'إطاري',
                badgeClass: 'bg-teal-50 text-teal-700 border-teal-200',
                icon: 'fa-layer-group',
                searchKeywords: 'blanket blanket-order blanket order contract عقود عقد عقد توريد'
            };
        case 'Trade':
            return {
                type: 'Trade' as const,
                label: 'Trade Order',
                shortLabel: 'Trade',
                arLabel: 'طلب تجارة',
                arShortLabel: 'تجارة',
                badgeClass: 'bg-cyan-50 text-cyan-700 border-cyan-200',
                icon: 'fa-cart-shopping',
                searchKeywords: 'trade trading trade-order trade order trading-order طلب تجارة تجارة'
            };
        case 'Manufacturing':
        default:
            return {
                type: 'Manufacturing' as const,
                label: 'Manufacturing Order',
                shortLabel: 'Manufacturing',
                arLabel: 'طلب تصنيع',
                arShortLabel: 'تصنيع',
                badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
                icon: 'fa-industry',
                searchKeywords: 'manufacturing mfg mfg-order manufacturing-order تصنيع طلب تصنيع'
            };
    }
};


/**
 * Returns the native currency for a customer order, defaulting to 'L.E.'
 * when the order was created before the currency feature existed.
 */
export const getOrderCurrency = (order: CustomerOrder | null | undefined): string => {
    return order?.currency || DEFAULT_CURRENCY;
};

/**
 * Returns the conversion rate used to bring costs (denominated in PO currency)
 * into the order's revenue currency for the P/L threshold check. Defaults to 1
 * (no conversion) when the rate is missing or non-finite.
 */
export const getOrderConversionRate = (order: CustomerOrder | null | undefined): number => {
    const r = Number(order?.conversionRate);
    if (!Number.isFinite(r) || r <= 0) return 1;
    return r;
};

export const getStatusLimitHours = (status: OrderStatus, settings: any): number => {
    switch (status) {
        case OrderStatus.LOGGED: return settings.orderEditTimeLimitHrs;
        case OrderStatus.NEGATIVE_MARGIN: return settings.pendingOfferLimitHrs;
        case OrderStatus.TECHNICAL_REVIEW: return settings.technicalReviewLimitHrs;
        case OrderStatus.WAITING_SUPPLIERS: return settings.pendingOfferLimitHrs;
        case OrderStatus.WAITING_FACTORY: return settings.waitingFactoryLimitHrs;
        case OrderStatus.MANUFACTURING: return settings.mfgFinishLimitHrs;
        case OrderStatus.TRANSITION_TO_STOCK: return settings.transitToHubLimitHrs;
        case OrderStatus.IN_PRODUCT_HUB: return settings.productHubLimitHrs;
        case OrderStatus.ISSUE_INVOICE: return settings.invoicedLimitHrs;
        case OrderStatus.INVOICED: return settings.hubReleasedLimitHrs;
        case OrderStatus.HUB_RELEASED: return settings.deliveryLimitHrs;
        case OrderStatus.DELIVERY: return settings.deliveredLimitHrs;
        default: return 0;
    }
};

/**
 * Returns the start timestamp (in ms) for the Technical Review SLA.
 * The Technical Review SLA starts directly after the order is logged (or rolled back to logged)
 * and continues until the order moves out of the technical review list.
 */
export const getTechReviewStartTime = (order: CustomerOrder | null | undefined): number => {
    if (!order) return Date.now();
    if (order.technicalReviewStartedAt) {
        const t = new Date(order.technicalReviewStartedAt).getTime();
        if (!isNaN(t) && t > 0) return t;
    }
    const logs = objList<any>(order.logs);
    for (let i = logs.length - 1; i >= 0; i--) {
        const l = logs[i];
        const msg = lowerText(l.message);
        if (l.status === OrderStatus.LOGGED || msg.includes('rollback to logged') || msg.includes('order acquisition')) {
            const t = new Date(l.timestamp).getTime();
            if (!isNaN(t) && t > 0) return t;
        }
    }
    if (order.dataEntryTimestamp) {
        const t = new Date(order.dataEntryTimestamp).getTime();
        if (!isNaN(t) && t > 0) return t;
    }
    if (order.orderDate) {
        const t = new Date(order.orderDate).getTime();
        if (!isNaN(t) && t > 0) return t;
    }
    return Date.now();
};


/**
 * Calculates relevance score for auto-complete search across parts, descriptions, and vendors.
 * Exact part number matches score highest (1000), followed by part number prefix (800),
 * description prefix (600), part number substring (400), description substring (200),
 * and vendor name substring (100).
 */
export const calculateCatalogMatchScore = (partNumber?: string, description?: string, vendorName?: string, query?: string): number => {
    if (!query) return 0;
    const q = query.toLowerCase().trim();
    if (!q) return 0;
    const p = (partNumber || '').toLowerCase().trim();
    const d = lowerText(description).trim();
    const v = (vendorName || '').toLowerCase().trim();

    const qClean = q.replace(/[\s\-_]/g, '');
    const pClean = p.replace(/[\s\-_]/g, '');

    if (p === q || (qClean && pClean === qClean)) return 1000;
    if (p.startsWith(q) || (qClean && pClean.startsWith(qClean))) return 800;
    if (d.startsWith(q)) return 600;
    if (p.includes(q) || (qClean && pClean.includes(qClean))) return 400;
    if (d.includes(q)) return 200;
    if (v.includes(q)) return 100;
    return 0;
};

/**
 * Robust wrapper around html2canvas that sanitizes modern color functions (oklch, oklab, lch, lab, color)
 * to standard rgba/rgb colors using an in-memory canvas context, and neutralizes letter-spacing on Arabic text
 * to prevent cursive ligatures from breaking.
 */
export const safeHtml2Canvas = async (element: HTMLElement, options: Partial<Options> = {}): Promise<HTMLCanvasElement> => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
        throw new Error('Browser environment required for safeHtml2Canvas');
    }

    let cvs: HTMLCanvasElement | null = null;
    let ctx: CanvasRenderingContext2D | null = null;
    try {
        cvs = document.createElement('canvas');
        cvs.width = 1;
        cvs.height = 1;
        ctx = cvs.getContext('2d', { willReadFrequently: true });
    } catch {}

    const oklchToRgb = (str: string): string => {
        if (!str || typeof str !== 'string') return str;
        if (!str.includes('oklch') && !str.includes('oklab') && !str.includes('lch') && !str.includes('lab') && !str.includes('color(')) {
            return str;
        }
        return str.replace(
            /oklch\([^)]+\)|oklab\([^)]+\)|lch\([^)]+\)|lab\([^)]+\)|color\([^)]+\)/gi,
            (match) => {
                try {
                    if (!ctx) return match;
                    ctx.clearRect(0, 0, 1, 1);
                    ctx.fillStyle = match;
                    ctx.fillRect(0, 0, 1, 1);
                    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
                    return `rgba(${r},${g},${b},${a / 255})`;
                } catch {
                    return match;
                }
            }
        );
    };

    const createStyleProxy = (origGetComputedStyle: typeof window.getComputedStyle, targetWindow: Window) => {
        return function(el: Element, pseudo?: string | null) {
            const cs = origGetComputedStyle.call(targetWindow, el, pseudo);
            return new Proxy(cs, {
                get(target: any, prop: string | symbol) {
                    // Never allow letter-spacing on Arabic text (prevents html2canvas from splitting cursive Arabic letters)
                    if (prop === 'letterSpacing') {
                        if (el && el.textContent && /[\u0600-\u06FF]/.test(el.textContent)) {
                            return '0px';
                        }
                    }
                    if (prop === 'getPropertyValue') {
                        return function(property: string) {
                            if (property === 'letter-spacing' && el && el.textContent && /[\u0600-\u06FF]/.test(el.textContent)) {
                                return '0px';
                            }
                            const res = target.getPropertyValue(property);
                            return typeof res === 'string' ? oklchToRgb(res) : res;
                        };
                    }
                    const val = target[prop];
                    if (typeof val === 'string') {
                        return oklchToRgb(val);
                    }
                    if (typeof val === 'function') {
                        return val.bind(target);
                    }
                    return val;
                }
            });
        };
    };

    const origWinGetComputedStyle = window.getComputedStyle;
    window.getComputedStyle = createStyleProxy(origWinGetComputedStyle, window);

    const userOnClone = options.onclone;
    const html2canvasModule = await import('html2canvas');
    const html2canvas = html2canvasModule.default || html2canvasModule;

    try {
        return await html2canvas(element, {
            ...options,
            onclone: (clonedDoc: Document, el: HTMLElement) => {
                try {
                    const clonedWin = clonedDoc.defaultView || window;
                    clonedWin.getComputedStyle = createStyleProxy(clonedWin.getComputedStyle, clonedWin);
                } catch {}

                try {
                    const allEls = clonedDoc.querySelectorAll('*');
                    allEls.forEach((node) => {
                        const htmlEl = node as HTMLElement;
                        if (htmlEl.style) {
                            for (let i = 0; i < htmlEl.style.length; i++) {
                                const prop = htmlEl.style[i];
                                const val = htmlEl.style.getPropertyValue(prop);
                                if (val && (val.includes('oklch') || val.includes('oklab') || val.includes('lch') || val.includes('lab') || val.includes('color('))) {
                                    htmlEl.style.setProperty(prop, oklchToRgb(val));
                                }
                            }
                        }
                    });
                } catch {}

                if (typeof userOnClone === 'function') {
                    userOnClone(clonedDoc, el);
                }
            }
        });
    } finally {
        window.getComputedStyle = origWinGetComputedStyle;
    }
};

