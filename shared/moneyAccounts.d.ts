// R39: types for shared/moneyAccounts.js (the screens use the display helpers)
export declare const UNASSIGNED_MONEY_ACCOUNT: string;
export declare const UNASSIGNED_LABEL: { name: string; nameAr: string };
export declare const DEFAULT_MONEY_ACCOUNTS: any[];
export declare function moneyAccountsOf(db: any): any[];
export declare function findMoneyAccount(list: any, value: any): any | null;
export declare function isMoneyAccountLabel(list: any, label: any): boolean;
export declare function moneyAccountOfRecord(list: any, kind: string, x: any, ledgerById: any): string;
export declare function moneyAccountMovements(db: any): any[];
export declare function computeTreasuryReport(db: any, opts: any): any;
export declare function lowestBalanceFrom(db: any, accountId: string, day: string, dayOf: any, bankBalance: number): number;
export declare const GENERIC_CASH_LABELS: string[];
export declare function isGenericCashLabel(s: any): boolean;
export declare function moneyAccountLabel(list: any, id: any, isAr: boolean): string;
export declare function cashSideText(list: any, id: any, raw: any, isAr: boolean): string;
export declare function paymentLinks(orders: any): { byPayId: Map<string, any>; byReceipt: Map<string, any>; byVoid: Map<string, any> };
export declare function ledgerRowMoneyAccount(list: any, e: any, links: any): string;
export declare function shownCashSides(list: any, e: any, id: any, isAr: boolean): { fromAccount: string; toAccount: string };
