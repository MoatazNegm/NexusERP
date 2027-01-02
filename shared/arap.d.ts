export declare function computeReceivables(orders?: any[], ledger?: any[] | null, customers?: any[] | null): { total: number; byOrder: any[]; byCustomer: any[]; byProject: any[] };
export declare function computePayables(db: { orders?: any[]; supplierPayments?: any[]; suppliers?: any[]; ledger?: any[] }): { total: number; byOrderSupplier: any[]; byOrder: any[]; bySupplier: any[]; byProject: any[] };
export declare function orderPaidInAP(order: any): number;
export declare function orderWhtAmountAP(order: any): number;
export declare function orderCommitmentGrossAP(order: any): number;
export declare function orderCommittedLE(order: any, paidLE?: number): number;
export declare function orderKeepsAP(order: any): number;
export declare function orderKeepsGrossAP(order: any): number;
export declare function orderKeepsGrossLE(order: any): number;
export declare function contractValueLE(root: any, fx: number, paidLE: number): number;
export declare function orderFxAP(order: any): number;
export declare function orderPaidInLE(order: any): number;
export declare function orderReceivableLE(order: any, orders?: any[]): number; // R46
export declare function keptDeliveredPoCostByOrder(orders?: any[]): Map<string, number>;
export declare function figAP(v: unknown): number;
export declare function compTaxPctAP(comp: any, nullAs: number): number;
export declare function taxPctLabel(rates: Iterable<number>, ar: boolean): string;
export declare function poDocTotals(comps: any[]): { subtotal: number; tax: number; total: number; rates: number[]; label: string };
export declare function taxPctOrDefault(v: any, dflt?: number): number;
export declare function isSupplierPoPartAP(comp: any): boolean; // ERP-AP-CONSUMED-UNKNOWN (v1.0001333)
export declare function isOwnSupplierPoRowAP(comp: any, orders?: any[], own?: any): boolean; // v1.0001341 (ERP-ALLOC-G1)
export declare function isOutsourcingNoSupplierPartAP(comp: any): boolean; // v1.0001342 (ERP-AP-CARD-UNKNOWN)
export declare function apPoQtyAP(idx: Map<string, number>, order: any, comp: any, orders?: any[]): number; // v1.0001341 (ERP-INTRANSIT-AP-DOUBLE)
export declare function apOwnRowIndexAP(orders: any[]): Map<string, number>; // v1.0001341
export declare function supplierAllocViewAP(orders: any[], sps: any[], idx?: Map<string, number>): { perComp: Record<string, number>; byPayment: Map<any, { componentId: string; amount: number }[]>; excess: { paymentId: any; supplierId: any; date: any; amount: number }[]; excessBySupplier: Record<string, number>; excessTotal: number; paidOf(comp: any): number; paidByPaymentOf(comp: any): Map<any, number> | null }; // v1.0001341 round 2 (ERP-1341-F1)
export declare function viewAllocationsOfAP(view: any, sp: any): any[]; // v1.0001341 round 2
