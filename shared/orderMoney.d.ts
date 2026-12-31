export declare function isInternalStockOrder(order: any): boolean;
export declare function isInternalStockMoneyOrder(order: any): boolean;
export declare function isRenamedStockOrder(order: any): boolean;
export declare function orderFxRate(order: any): number;
export declare function paymentLE(payment: any, fx?: number): number;
export declare function orderPaymentsLE(order: any, filter?: ((p: any) => boolean) | null): number;
export declare function isBlanketRootOrder(order: any): boolean;
export declare function isClosedBlanketRoot(order: any): boolean;
export declare function blanketRootOf(order: any, orders?: any[]): any | null;
export declare function sameCustomerName(a: any, b: any): boolean;
export declare function isRejectedStatus(s: any): boolean;
export declare function resolveBlanketLink(ref: any, orders?: any[], customerName?: any, excludeId?: any): { root: any | null; key?: string; reason?: string; hit?: any };
export declare function blanketLinkRefusal(ref: any, res: any, customerName?: any): string | null;
export declare function blanketLinkMap(orders?: any[]): Map<any, string>;
export declare function isRealizedSale(order: any, orders?: any[]): boolean;
export interface SoldFigures { net: number; vat: number; gross: number; wht: number }
export declare function soldOf(order: any, orders?: any[]): SoldFigures & { state: 'none' | 'part' | 'all'; share: number[]; rest: SoldFigures };
export declare function soldInBooks(order: any, sold: any, lineCosts: number[], paid?: number, receivable?: number): { revenue: number; outputVat: number; withheld: number; cost: number; profit: number; inProgress: number; openOrder: number };
export declare function ownLinesAreSales(order: any): boolean;
