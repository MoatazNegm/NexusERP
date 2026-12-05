export interface MoveAccount {
  key: string;
  kind: 'money' | 'customer' | 'customerProject' | 'customerPO' | 'supplier' | 'ledger';
  group: 'money' | 'customer' | 'supplier' | 'ledger';
  label: string;
  labelAr: string;
  moneyAccountId?: string;
  cashKind?: string;
  customerId?: string;
  customerName?: string;
  projectName?: string;
  orderId?: string;
  poNumber?: string;
  currency?: string;
  supplierId?: string;
  supplierName?: string;
  ledgerName?: string;
}
export interface MovePlan {
  ok: boolean;
  action?: 'moneyTransfer' | 'customerAdvance' | 'poPayment' | 'customerRefund' | 'walletTransfer' | 'supplierPayment' | 'supplierRefund' | 'customerToSupplier' | 'ledgerCost' | 'ledgerAddition';
  effect?: { en: string; ar: string };
  refusal?: { en: string; ar: string };
  customerId?: string;
  supplierId?: string;
  projectName?: string;
  body?: { from: { type: string; ref?: string }; to: { type: string; ref?: string } };
}
export declare const ACCOUNT_GROUPS: Record<string, { en: string; ar: string }>;
export declare const buildMoveAccounts: (args: { moneyAccounts?: any[]; customers?: any[]; orders?: any[]; suppliers?: any[]; ledgerAccounts?: string[]; projectWallets?: { customerName: string; projectName: string }[] }) => MoveAccount[];
export declare const searchMoveAccounts: (list: MoveAccount[], q: string) => MoveAccount[];
export declare const planMove: (from: MoveAccount | null | undefined, to: MoveAccount | null | undefined) => MovePlan;
export declare const findCustomerOrder: (orders: any[], customerName: string, ref: any) => any;
export declare const poDueLE: (order: any, orders: any[], arap: any) => number;
export declare const partyOfLedgerLabel: (label: any, customers?: any[], suppliers?: any[]) => { kind: 'customer' | 'supplier'; name: string } | null;
