export interface OperationRow {
  id: string; date: string; type: string; direction: 'in' | 'out' | 'move' | 'opening' | 'none'; amount: number | null;
  fromAccount: string; toAccount: string; user: string; reference: string; reason: string; description: string;
  moneyAccount?: string; moneyAccountName?: string; moneyAccountNameAr?: string; // R39: the cash box / bank of a row that moved cash
  orderId: string; orderNumber: string; customerReference: string; customerName: string; supplierName: string; orderStatus: string;
  legacy: boolean; voided?: boolean; paymentIndex?: number; ledgerId?: string;
}
export declare const OPS_TYPES: string[];
export declare const OPS_TYPE_LABELS: Record<string, [string, string]>;
export declare const OPS_DIRECTION_LABELS: Record<string, [string, string]>;
export declare function computeOperationsLog(db: any, opts?: { asoLeftOut?: Iterable<string> | null }): OperationRow[];
export declare function opsDay(d: any, tzMin?: number | null): string;
export declare function filterOperations(rows: OperationRow[], opts?: { from?: string; to?: string; types?: string[] | null; tzMin?: number | null }): OperationRow[];
