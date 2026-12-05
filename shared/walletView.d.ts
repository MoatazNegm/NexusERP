export declare const GENERAL_WALLET_KEY: string;
export declare const NO_PROJECT_KEY: string;
export interface WalletAccountsIndex { self: Map<string, number>; project: Map<string, number>; projectNames?: Map<string, string>; po: Map<string, { balance: number; customerName: string; projectName: string }>; loaded: boolean; }
export declare function isBlanketLinkedOrder(order: any): boolean;
export declare function isRealProjectName(projectName: any): boolean;
export declare function projectKey(projectName: any): string;
export declare function sameProject(a: any, b: any): boolean;
export declare function walletAccountsIndex(accounts: any): WalletAccountsIndex;
export declare function spendableWalletCredit(index: WalletAccountsIndex | null, customerName: any, projectName: any): { general: number; project: number; total: number } | null;
export declare function customerProjectWallet(index: WalletAccountsIndex | null, customerName: any, projectName: any, orders: any[]): number | null;
export declare function walletDataFingerprint(lists: any[]): string;
export declare function customerMoneyReceivedLE(customer: any, orders: any[]): number;
export interface WalletCreditOC { foreign: boolean; usable: boolean; rate: number | null; currency: string; creditLE: number; creditOC: number; rateProblem: null | 'missing' | 'placeholder' }
export declare function orderHasUsableRate(order: any): boolean;
export declare function walletCreditInOrderCurrency(creditLE: any, order: any): WalletCreditOC;
export declare function orderRateProblem(order: any): null | 'missing' | 'placeholder';
export declare function walletPayBooking(typedOC: any, creditLE: any, rate: any): { walletOC: number; walletLE: number; cashLE: number; cashOC: number };
export declare function walletRateKey(order: any, projectName: any): string;
export declare function customerCreditTotal(index: WalletAccountsIndex | null, customer: any, orders: any[], supplierPayments?: any[]): number;
export declare function isWalletAccountLabel(label: any): boolean;
export declare function isWalletOnlyLedgerEntry(e: any): boolean;
export declare const WALLET_OPENING_KEY_PREFIXES: string[];
export declare function isWalletOpeningLedgerEntry(e: any): boolean;
export declare function isWalletLedgerEntry(e: any): boolean;
export declare function paymentIsWalletOnly(p: any, amountLE: any, rate: any): boolean;
export interface WalletElsewhere { kind: 'project' | 'blanket'; name: string; project?: string; amount: number }
export declare function walletCreditElsewhere(index: WalletAccountsIndex | null, customerName: any, projectName: any, orders: any[], orderId?: any): WalletElsewhere[];
