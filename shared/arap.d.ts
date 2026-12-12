export declare function computeReceivables(orders?: any[], ledger?: any[] | null, customers?: any[] | null): { total: number; byOrder: any[]; byCustomer: any[]; byProject: any[] };
export declare function computePayables(db: { orders?: any[]; supplierPayments?: any[]; suppliers?: any[]; ledger?: any[] }): { total: number; byOrderSupplier: any[]; byOrder: any[]; bySupplier: any[]; byProject: any[] };
export declare function orderPaidInAP(order: any): number;
export declare function orderWhtAmountAP(order: any): number;
export declare function orderCommitmentGrossAP(order: any): number;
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
