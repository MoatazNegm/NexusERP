// R47 CnP (Cost & Profit) accounts: pure rules shared by the server and the screens (design erp-cnp-design.md section 5.3).
import type { MovePlan, MoveAccount } from './accountMoves.js';

export type CnpNature = 'EXPENSE' | 'INCOME';
export type PartyKind = 'customer' | 'supplier' | 'user' | 'money' | 'ledger';
export interface PartyRef { kind: PartyKind; id: string; name: string; }
export interface CnpAccount {
  id: string;            // 'cnp_<ts>_<rand>' | 'ORDER:<orderId>' | 'PROJECT:<customerId>:<encodeURIComponent(project)>' | 'PARTY:customer|supplier:<id>'
  kind: 'CUSTOM' | 'ORDER' | 'PROJECT' | 'PARTY' | 'CUSTOMER' | 'SUPPLIER' | 'MONEY' | 'LEDGER' | 'TAX' | 'USER';   // R48 release 2: values of the other kinds as pickable accounts
  name: string; nameAr?: string; note?: string;
  active: boolean;
  orderId?: string; poNumber?: string; orderDate?: string; customerName?: string; customerId?: string; projectName?: string;
  supplierIds?: string[];                                   // ORDER: suppliers with a committed PO component on that order (A2)
  partyKind?: 'customer' | 'supplier'; partyId?: string;    // PARTY
  createdAt?: string; createdBy?: string; logs?: { date: string; user: string; action: string }[];
}
export interface CnpLineInput { cnpId: string; pct?: number; amount?: number; }
export interface CnpLine { cnpId: string; amount: number; pct: number; }
export interface Refusal { en: string; ar: string; }
export interface PartyGroup { key: 'customer' | 'settings' | 'supplier' | 'user'; label: Refusal; subgroups?: { key: 'money' | 'ledger'; label: Refusal; parties: PartyRef[] }[]; parties: PartyRef[]; }
export interface EntryPlan extends MovePlan { cnpAllowed: boolean; defaultNature: CnpNature | null; partySide: boolean; }   // partySide: A1/A2 apply (customer or supplier with a cash box / bank), book through POST /api/v1/finance/cnp/party-entry
// AMENDMENTS A1 + A2 (user 2026-12-10): where the money of an entry with a customer or supplier as payer or receiver goes
// ("party entry"). CUSTOM lines are carved first (they stay in the party's general wallet, tagged); the selected ORDER picks of that
// party are then filled OLDEST first (orderDate, ties by order number; fully paid orders skipped) up to what each still owes; what
// is left goes to the selected PROJECT wallet (customer only, at most one) or else the party's general wallet. Money that does not
// cover every selected order is a WARNING, not a refusal. The server recomputes all of it (never trusts the client) and books all
// or nothing; the popup shows the server's preview before saving.
export interface CnpOrderPick { cnpId: string; orderId: string; poNumber: string; orderDate: string; due: number; }
export interface CnpOrderFill extends CnpOrderPick { amount: number; closed: boolean; skipped?: 'PAID'; }
export interface CnpOrderFillResult { fills: CnpOrderFill[]; rest: number; warning: { en: string; ar: string } | null; }
export interface CnpBooking { target: 'WALLET' | 'ORDER' | 'PROJECT'; party: 'customer' | 'supplier'; amount: number; orderId?: string; poNumber?: string; projectName?: string; lines: CnpLine[]; }
export interface CnpDestination { ok: true; bookings: CnpBooking[]; fills: CnpOrderFill[]; lines: CnpLine[]; warning: { en: string; ar: string } | null; effect: { en: string; ar: string } }
export interface CnpDestinationRefusal { ok: false; refusal: { en: string; ar: string } }
export interface CnpPartyEntryBody { payer: PartyRef; receiver: PartyRef; amount: number; description: string; nature: CnpNature; cnp: CnpLineInput[]; date?: string; }
export interface CnpPreview { cnpAllowed: boolean; partySide: boolean; defaultNature: CnpNature | null; effect?: { en: string; ar: string }; lines: CnpLine[]; destination?: CnpDestination; }

export interface CnpOfEntry { nature: CnpNature | null; lines: CnpLine[]; derived: boolean; }
export interface CnpPositionRow { cnpId: string; kind: 'CUSTOM' | 'ORDER' | 'PROJECT' | 'PARTY'; name: string; nameAr?: string; active: boolean; income: number; expense: number; net: number; count: number; }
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
export declare const CNP_PARTY_PREFIX: 'PARTY:';
export declare const CNP_UNALLOCATED: 'UNALLOCATED';
export declare const CNP_MAX_LINES: 20;
export declare const USER_LABEL_PREFIX: 'User ';

export declare const cnpAccountList: (db: { cnpAccounts?: CnpAccount[]; orders?: any[]; customers?: any[]; suppliers?: any[] }, opts?: { includeInactive?: boolean }) => CnpAccount[];
export declare const normalizeCnpLines: (lines: CnpLineInput[] | null | undefined, amount: number, accounts: CnpAccount[]) => { ok: true; lines: CnpLine[] } | { ok: false; refusal: Refusal };
// A2: fill the picked orders oldest first (orderDate, ties by order number); fully paid (due 0) skipped; warning when not all covered
export declare const fillOrdersOldestFirst: (amount: number, picks: CnpOrderPick[]) => CnpOrderFillResult;
// A1 + A2: the bookings of a party entry. dues: what each picked order still owes that party side, in L.E. (the server computes it)
export declare const planPartyDestination: (payer: PartyRef | null | undefined, receiver: PartyRef | null | undefined, amount: number, lines: CnpLineInput[] | null | undefined, accounts: CnpAccount[], dues: Record<string, number>) => CnpDestination | CnpDestinationRefusal;
export declare const planEntry: (payer: PartyRef | null | undefined, receiver: PartyRef | null | undefined) => EntryPlan;
export declare const partyToMoveAccount: (p: PartyRef | null | undefined) => MoveAccount | null;
export declare const partyLabel: (p: PartyRef | null | undefined, isAr?: boolean) => string;
export declare const buildPartyGroups: (parties: { customers?: { id: string; name: string }[]; suppliers?: { id: string; name: string }[]; users?: { id: string; username: string; name: string }[]; moneyAccounts?: { id: string; name: string; nameAr?: string; kind?: string }[]; ledgerAccounts?: string[] } | null | undefined) => PartyGroup[];
export declare const cnpOfEntry: (row: any, ordersById: Map<string, any> | Record<string, any>, opsRow?: any) => CnpOfEntry;
export declare const defaultNatureOfEvent: (opsRow: any) => CnpNature;
export declare const computeCnpPositions: (db: any, opts: { from?: string; to?: string; tzMin?: number; asoLeftOut?: string[] | Set<string>; includeInactive?: boolean }) => CnpPositions;
export declare const cnpEntriesOf: (db: any, opts: { from?: string; to?: string; tzMin?: number; cnpId: string; asoLeftOut?: string[] | Set<string> }) => CnpEntryRow[];
// WP1 helpers (additive)
export declare const orderCnpId: (orderId: string) => string;
export declare const projectCnpId: (customerId: string, project: string) => string;
export declare const partyCnpId: (kind: 'customer' | 'supplier', id: string) => string;
export declare const cnpNameRefusal: (name: any, nameAr: any, others: CnpAccount[]) => Refusal | null;
export declare const partyStoredLabel: (p: PartyRef | null | undefined) => string;
export declare const partySideOf: (payer: PartyRef | null | undefined, receiver: PartyRef | null | undefined) => { party: 'customer' | 'supplier'; dir: 'in' | 'out'; ref: PartyRef; money: PartyRef } | null;

// ---- R48 analysis dimensions (design erp-cnp-r48-design.md) ----
export type CnpDimensionKind = 'CUSTOM' | 'CUSTOMER' | 'SUPPLIER' | 'ORDER' | 'PROJECT' | 'WALLET' | 'MONEY' | 'LEDGER' | 'TAX' | 'USER';
export interface CnpAutoTag { kind: CnpDimensionKind; id: string; name: string; amount: number; ofOrder?: boolean; }
export interface CnpTag extends CnpAutoTag { nameAr?: string; source: 'auto' | 'manual' | 'derived'; byAllocation?: boolean; }
export interface CnpDimensionValue { id: string; kind: CnpDimensionKind; name: string; nameAr: string; active: boolean; }
export declare const DIMENSION_KINDS: CnpDimensionKind[];
export declare const DIMENSION_LABELS: Record<CnpDimensionKind, Refusal>;
export declare const CNP_TAX_SETTLEMENT: 'TAX:SETTLEMENT';
export declare const CNP_MONEY_UNASSIGNED: 'MONEY:UNASSIGNED';
export declare const CNP_PAGE_SIZE: 200;
export declare const customerCnpId: (id: string) => string;
export declare const supplierCnpId: (id: string) => string;
export declare const moneyCnpId: (id: string) => string;
export declare const ledgerCnpId: (name: string) => string;
export declare const userCnpId: (username: string) => string;
export declare const kindOfValueId: (id: string) => CnpDimensionKind;
export declare const isDimensionKind: (k: any) => boolean;
export declare const isPartyRow: (row: any) => boolean;
export declare const dimContext: (db: any) => any;
export declare const dimensionValues: (db: any, kind: CnpDimensionKind, opts?: { includeInactive?: boolean }) => CnpDimensionValue[];
export declare const allDimensionValues: (db: any, opts?: { includeInactive?: boolean }) => CnpDimensionValue[];
export declare const autoTagsOfMovement: (mv: any, ctx: any) => CnpAutoTag[];
export declare const movementOfLedgerRow: (row: any, ctx: any, kindHint?: string) => any;
export declare const cnpAutoOfRow: (db: any, row: any, kindHint?: string, ctx?: any) => { v: 2; tags: CnpAutoTag[] } | null;
export declare const cnpAutoOfSupplierRecord: (db: any, sp: any, ctx?: any) => { v: 2; tags: CnpAutoTag[] } | null;
export declare const cnpAutoCopyOf: (db: any, orig: any) => { v: 2; tags: CnpAutoTag[] } | null;
export declare const tagsOfEvent: (ev: any, row: any, ctx: any) => { nature: CnpNature; tags: CnpTag[] };
export declare const valueNameOf: (ctx: any, id: string, storedName?: string, isAr?: boolean) => string;
export declare const computeCnpDimension: (db: any, opts: { kind: CnpDimensionKind; slice?: string; includeZero?: boolean; q?: string; page?: number | string; from?: string; to?: string; tzMin?: number; asoLeftOut?: string[] | Set<string>; includeInactive?: boolean; isAr?: boolean }) => any;
export declare const cnpDimensionEntries: (db: any, opts: { kind: CnpDimensionKind; cnpId: string; slice?: string; from?: string; to?: string; tzMin?: number; asoLeftOut?: string[] | Set<string> }) => any;
export declare const lockedKindsOf: (db: any, row: any, ev?: any) => { ctx: any; locked: Set<CnpDimensionKind>; tags: CnpTag[] };
export declare const cnpDimensionCounts: (db: any) => { countedEvents: number; stampedRows: number; perKind: Record<CnpDimensionKind, { events: number; auto: number; manual: number; derived: number }>; totalsEqualForAllKinds: boolean; totalNet: number };
// R48 release 2 (WP-D): Ledger > Add entry with every analysis kind; locked kinds of a planned entry; Ledger list chips
export declare const R47_LINE_KINDS: CnpDimensionKind[];
export declare const R48_ONLY_KINDS: CnpDimensionKind[];
export declare const entryAutoOfPair: (payer: PartyRef | null | undefined, receiver: PartyRef | null | undefined) => { cnpAllowed: boolean; partySide: boolean; tags: { kind: CnpDimensionKind; id: string; name: string }[]; locked: CnpDimensionKind[] };
export declare const spreadLinesOverParts: (lines: CnpLine[], partAmounts: number[], total: number) => CnpLine[][];
export declare const cnpRowOfEvent: (ev: any, ctx: any) => any;
