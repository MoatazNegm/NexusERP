export interface CashBankBreakdown { customerCashIn: number; advancesIn: number; refundsOut: number; manualAdditions: number; manualCosts: number; supplierCashOut: number; balance: number; }
export declare function directPaymentIds(supplierPayments?: any[]): Set<string>;
export declare function isDirectRecord(x: any, ids: Set<string>): boolean;
export declare function computeCashBank(orders?: any[], ledger?: any[], supplierPayments?: any[]): CashBankBreakdown;
export interface CashBankMovement { date: string; amount: number; source: string; description: string; ref: string; }
export declare function cashBankMovements(orders?: any[], ledger?: any[], supplierPayments?: any[], tagOf?: ((kind: string, record: any) => string) | null): CashBankMovement[];
export declare function legacyVoidOrigin(led: any[], e: any, byId: Map<string, any>, paymentLedgerIds?: Iterable<string>): string | null;
export declare function isLegacyVoidReversal(e: any): boolean;
export interface LegacyVoidGroup { orderId: string; t: number; voidedAt: string; rows: any[]; total: number; addition: any | null; date: string; cashLE: number; receiptNumber: string; walletLE: number; }
export declare function legacyVoidGroups(orders?: any[], ledger?: any[]): { byRow: Map<any, LegacyVoidGroup>; byOrder: Map<string, LegacyVoidGroup[]>; voidAdds: Set<any>; liveTransfers: Set<any>; voidTransfers: Set<any>; };
