// R47 CnP (Cost & Profit) accounts: pure rules shared by the server and the screens (design erp-cnp-design.md section 5.3).
import type { MovePlan, MoveAccount } from './accountMoves.js';

export type CnpNature = 'EXPENSE' | 'INCOME';
export type PartyKind = 'customer' | 'supplier' | 'user' | 'money' | 'ledger';
export interface PartyRef { kind: PartyKind; id: string; name: string; }
export interface CnpAccount {
  id: string;            // 'cnp_<ts>_<rand>' | 'ORDER:<orderId>' | 'PROJECT:<customerId>:<encodeURIComponent(project)>'
  kind: 'CUSTOM' | 'ORDER' | 'PROJECT';
  name: string; nameAr?: string; note?: string;
  active: boolean;
  orderId?: string; poNumber?: string; customerName?: string; customerId?: string; projectName?: string;
  createdAt?: string; createdBy?: string; logs?: { date: string; user: string; action: string }[];
}
export interface CnpLineInput { cnpId: string; pct?: number; amount?: number; }
export interface CnpLine { cnpId: string; amount: number; pct: number; }
export interface Refusal { en: string; ar: string; }
export interface PartyGroup { key: 'customer' | 'settings' | 'supplier' | 'user'; label: Refusal; subgroups?: { key: 'money' | 'ledger'; label: Refusal; parties: PartyRef[] }[]; parties: PartyRef[]; }
export interface EntryPlan extends MovePlan { cnpAllowed: boolean; defaultNature: CnpNature | null; customerSide: boolean; }   // customerSide: A1 applies, book through POST /api/v1/finance/cnp/customer-entry
// AMENDMENT A1 (user 2026-12-10 ~14:30): where the money of an entry with a customer as payer or receiver goes. Lines naming an
// order of that customer -> that PO (as Receive Payment does today); lines naming a project of that customer -> that project
// wallet; the rest (CUSTOM lines + the unallocated remainder) -> the customer's general wallet (income when the customer pays,
// wallet expense when we pay the customer). The popup shows these bookings before saving; the server books all or nothing.
export interface CnpBooking { target: 'WALLET' | 'ORDER' | 'PROJECT'; amount: number; orderId?: string; poNumber?: string; projectName?: string; lines: CnpLine[]; }
export interface CnpDestination { ok: true; bookings: CnpBooking[]; effect: { en: string; ar: string } }
export interface CnpDestinationRefusal { ok: false; refusal: { en: string; ar: string } }
export interface CnpCustomerEntryBody { payer: PartyRef; receiver: PartyRef; amount: number; description: string; nature: CnpNature; cnp: CnpLineInput[]; date?: string; }

export interface CnpOfEntry { nature: CnpNature | null; lines: CnpLine[]; derived: boolean; }
export interface CnpPositionRow { cnpId: string; kind: 'CUSTOM' | 'ORDER' | 'PROJECT'; name: string; nameAr?: string; active: boolean; income: number; expense: number; net: number; count: number; }
export interface CnpPositions {
  from: string; to: string;
  rows: CnpPositionRow[];
  unallocated: { income: number; expense: number; net: number; count: number };
  totals: { income: number; expense: number; net: number };
}
export interface CnpEntryRow {
  eventId: string; ledgerId?: string; date: string; description: string;
  payerLabel: string; receiverLabel: string; nature: CnpNature; direction: 'in' | 'out';
  amount: number; lineAmount: number; signed: number; derived: boolean;
}

export declare const CNP_ORDER_PREFIX: 'ORDER:';
export declare const CNP_PROJECT_PREFIX: 'PROJECT:';
export declare const CNP_UNALLOCATED: 'UNALLOCATED';
export declare const CNP_MAX_LINES: 20;
export declare const USER_LABEL_PREFIX: 'User ';

export declare const cnpAccountList: (db: { cnpAccounts?: CnpAccount[]; orders?: any[]; customers?: any[] }, opts?: { includeInactive?: boolean }) => CnpAccount[];
export declare const normalizeCnpLines: (lines: CnpLineInput[] | null | undefined, amount: number, accounts: CnpAccount[]) => { ok: true; lines: CnpLine[] } | { ok: false; refusal: Refusal };
export declare const planCustomerDestination: (payer: PartyRef | null | undefined, receiver: PartyRef | null | undefined, amount: number, lines: CnpLine[], accounts: CnpAccount[], orders?: any[]) => CnpDestination | CnpDestinationRefusal;
export declare const planEntry: (payer: PartyRef | null | undefined, receiver: PartyRef | null | undefined) => EntryPlan;
export declare const partyToMoveAccount: (p: PartyRef | null | undefined) => MoveAccount | null;
export declare const partyLabel: (p: PartyRef | null | undefined, isAr?: boolean) => string;
export declare const buildPartyGroups: (parties: { customers?: { id: string; name: string }[]; suppliers?: { id: string; name: string }[]; users?: { id: string; username: string; name: string }[]; moneyAccounts?: { id: string; name: string; nameAr?: string; kind?: string }[]; ledgerAccounts?: string[] } | null | undefined) => PartyGroup[];
export declare const cnpOfEntry: (row: any, ordersById: Map<string, any> | Record<string, any>) => CnpOfEntry;
export declare const defaultNatureOfEvent: (opsRow: any) => CnpNature;
export declare const computeCnpPositions: (db: any, opts: { from?: string; to?: string; tzMin?: number; asoLeftOut?: string[] | Set<string>; includeInactive?: boolean }) => CnpPositions;
export declare const cnpEntriesOf: (db: any, opts: { from?: string; to?: string; tzMin?: number; cnpId: string; asoLeftOut?: string[] | Set<string> }) => CnpEntryRow[];
