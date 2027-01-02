
/**
 * Supported order currencies. The application NEVER converts between currencies —
 * revenue and cost are tracked in the order's native currency. Currency conversion
 * is only used to bring the cost side into the order's revenue currency when
 * checking the P/L threshold (see the `conversionRate` field on CustomerOrder).
 *
 * 'L.E.' (Egyptian Pound) is the default for any order that does not explicitly
 * identify a currency.
 */
export type Currency = 'L.E.' | 'USD' | 'EUR' | 'SAR' | 'AED' | 'GBP';

export const DEFAULT_CURRENCY: Currency = 'L.E.';
export const SUPPORTED_CURRENCIES: Currency[] = ['L.E.', 'USD', 'EUR', 'SAR', 'AED', 'GBP'];

export enum OrderStatus {
  LOGGED = 'LOGGED',
  TECHNICAL_REVIEW = 'TECHNICAL_REVIEW',
  IN_HOLD = 'IN_HOLD',
  REJECTED = 'REJECTED',
  NEGATIVE_MARGIN = 'NEGATIVE_MARGIN',
  WAITING_SUPPLIERS = 'WAITING_SUPPLIERS',
  WAITING_FACTORY = 'WAITING_FACTORY',
  DELIVERY = 'DELIVERY',
  MANUFACTURING = 'MANUFACTURING',
  MANUFACTURING_COMPLETED = 'MANUFACTURING_COMPLETED',
  UNDER_TEST = 'UNDER_TEST',
  TRANSITION_TO_STOCK = 'TRANSITION_TO_STOCK',
  IN_PRODUCT_HUB = 'IN_PRODUCT_HUB',
  ISSUE_INVOICE = 'ISSUE_INVOICE',
  INVOICED = 'INVOICED',
  HUB_RELEASED = 'HUB_RELEASED',
  DELIVERED = 'DELIVERED',
  WAITING_GOVE = 'WAITING_GOVE',
  FULFILLED = 'FULFILLED',
  RUNNING_OUTSOURCING_CONTRACT = 'RUNNING_OUTSOURCING_CONTRACT'
}

export type UserRole = 'admin' | 'management' | 'order_management' | 'factory' | 'procurement' | 'finance' | 'crm' | 'inventory' | 'Gov.EInvoice' | 'planning' | 'suppliers' | 'shipment' | 'sales' | 'warehouse' | 'logistics' | 'sourcing';

export interface UserGroup {
  id: string;
  name: string;
  description: string;
  roles: UserRole[];
  permissions?: {
    canViewFinancials?: boolean;
    canApproveTechReview?: boolean;
    canReleaseHub?: boolean;
    canManageUsers?: boolean;
    [key: string]: boolean | undefined;
  };
}

export interface User {
  id: string;
  username: string;
  name: string;
  email: string;
  roles: UserRole[];
  groupIds?: string[];
  avatar?: string;
  logs?: LogEntry[];
  sandboxAccess?: boolean;
  /**
   * Controls whether the user can sign in to the Live ERP environment.
   * `true` (default) or `undefined` = login allowed.
   * `false` = login to Live is blocked; the user can still log in to
   * any personal or shared sandbox they have been granted access to.
   * Toggled in Settings → Users (admin only).
   */
  liveAccess?: boolean;
  sandbox?: boolean;
  sandboxOwner?: string;
  sandboxLabel?: string;
}

export interface AuthEnvironment {
  id: string;
  label: string;
  type: 'live' | 'personal' | 'shared';
  owner?: string;
}

export interface AdminSandboxInfo {
  owner: string;
  name: string;
  label: string;
  isSelf: boolean;
  isCurrent: boolean;
  ordersCount?: number;
  usersCount?: number;
}

/**
 * A user record as it exists inside one specific sandbox DB
 * (`db.sandbox.<owner>.json` `users[]`). Mirrors the live `User`
 * shape minus identity-only fields like `password` / `logs`, and
 * exposes the sandbox-only `sandboxAccess` flag plus the live-role
 * snapshot used to detect drift.
 */
export interface SandboxMember {
  id: string;
  username: string;
  name: string;
  email: string;
  liveRoles: UserRole[];
  liveGroups?: string[];
  liveAccess?: boolean;
  sandboxAccess: boolean;
  isOwner: boolean;
}

export type AIProvider = 'gemini' | 'openai' | 'claude';

export interface LogEntry {
  timestamp: string;
  message: string;
  status?: string;
  user?: string;
  nextStep?: string;
}

export interface Payment {
  amount: number;
  date: string;
  user: string;
  memo: string;
  receiptNumber: string;
}

export interface Customer {
  id?: string;
  name: string;
  email: string;
  secondaryEmail?: string;
  phone: string;
  address: string;
  deliveryAddress?: string;
  location?: string;
  contactName?: string;
  contactPhone?: string;
  contactAddress?: string;
  contactEmail?: string;
  contactName2?: string;
  contactPhone2?: string;
  contactAddress2?: string;
  contactEmail2?: string;
  contactName3?: string;
  contactPhone3?: string;
  contactAddress3?: string;
  contactEmail3?: string;
  paymentTermDays: number;
  isHold?: boolean;
  holdReason?: string;
  appliesWithholdingTax?: boolean;
  minimumMarginPct?: number;
  walletBalance?: number;
  /** Per-project wallet balances (key = project name). `walletBalance` is the aggregate total. */
  walletBalances?: Record<string, number>;
  logs?: LogEntry[];
}

export interface ProjectWalletAllocation {
  customerId: string;
  customerName: string;
  customerEmail?: string;
  balance: number;
}

export interface ProjectWallet {
  projectName: string;
  balance: number;
  customerName?: string;
  customerId?: string;
  ordersCount?: number;
  allocations: ProjectWalletAllocation[];
}

export interface SupplierPart {
  id: string;
  partNumber: string;
  description: string;
  price: number;
  currency: string;
  originalSupplierId?: string;
  originalSupplierName?: string;
  deletedAt?: string;
}

export interface Supplier {
  id?: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  location?: string;
  contactName?: string;
  contactPhone?: string;
  contactAddress?: string;
  contactEmail?: string;
  isBlacklisted?: boolean;
  blacklistReason?: string;
  isDeletedSupplier?: boolean;
  priceList?: SupplierPart[];
  logs?: LogEntry[];
}

export interface SupplierPaymentAllocation {
  componentId: string;
  orderId: string;
  orderNumber: string;
  itemDescription: string;
  amount: number;
}

export interface SupplierPayment {
  id: string;
  supplierId: string;
  supplierName: string;
  amount: number;
  date: string;
  memo: string;
  user: string;
  allocations: SupplierPaymentAllocation[];
  receiptFile?: string;
  orderId?: string;
  poNumber?: string;
  poNumbers?: string[]; // t260: the POs of a payment on invoices of several POs
  unallocatedAdvance?: number;
}

export interface LedgerEntry {
  id: string;
  date: string;
  type: 'COST' | 'ADDITION';
  amount: number;
  description: string;
  category?: string;
  fromAccount?: string;
  toAccount?: string;
  user: string;
  receiptFile?: string;
  receiptNumber?: string;
  supplierId?: string;
  orderId?: string;
  poNumber?: string;
  // R47 CnP (all optional; absent on every row written before R47)
  payer?: PartyRef;
  receiver?: PartyRef;
  nature?: CnpNature;
  cnp?: CnpLine[];
  cnpVersion?: 1;
  cnpEntryId?: string;   // A1: rows booked together by one customer entry share this id
  cnpAuto?: CnpAutoStamp; // R48: automatic analysis tags of the document, stamped when the row is written (absent before R48)
}

// R48 (design erp-cnp-r48-design.md): analysis DIMENSIONS. Every master record is a value of its kind; one entry carries many tags,
// each kind up to 100 % of the entry (R48-D1); automatic tags are facts of the document (locked, R48-D2). Analysis only (D3).
export type CnpDimensionKind = 'CUSTOM' | 'CUSTOMER' | 'SUPPLIER' | 'ORDER' | 'PROJECT' | 'WALLET' | 'MONEY' | 'LEDGER' | 'TAX' | 'USER';
export interface CnpAutoTag { kind: CnpDimensionKind; id: string; name: string; amount: number; ofOrder?: boolean; }
export interface CnpAutoStamp { v: 2; tags: CnpAutoTag[]; }
export interface CnpTag extends CnpAutoTag { nameAr?: string; source: 'auto' | 'manual' | 'derived'; byAllocation?: boolean; }
export interface CnpDimensionValue { id: string; kind: CnpDimensionKind; name: string; nameAr: string; active: boolean; }
export interface CnpNamed { id: string; name: string; nameAr: string; }
export interface CnpDimensionRow { cnpId: string; kind: CnpDimensionKind; name: string; nameAr: string; active: boolean; income: number; expense: number; net: number; count: number; }
export interface CnpDimensionPositions {
  from: string; to: string; kind: CnpDimensionKind; slice: (CnpNamed & { kind: CnpDimensionKind }) | null; includeZero: boolean; q: string;
  page: number; pages: number; pageSize: number; totalRows: number;
  rows: CnpDimensionRow[];
  unallocated: { income: number; expense: number; net: number; count: number };
  totals: { income: number; expense: number; net: number };
  reconcile: { totalIn: number; totalOut: number; net: number; equal: boolean };   // A8: the operations log's counted money of the range
}
export interface CnpDimensionEntry {
  eventId: string; ledgerId?: string; date: string; description: string; type: string;
  moneyAccount: CnpNamed; counterAccount: CnpNamed; order: CnpNamed | null; project: CnpNamed | null;
  payerLabel: string; receiverLabel: string; nature: CnpNature; direction: 'in' | 'out';
  amount: number; lineAmount: number; signed: number; derived: boolean; tags: CnpTag[];
}

// R47: CnP (Cost & Profit) accounts. Analytics only; a CnP line never moves money (design D3).
export type CnpNature = 'EXPENSE' | 'INCOME';
export type PartyKind = 'customer' | 'supplier' | 'user' | 'money' | 'ledger';   // money + ledger = "Settings accounts" (D1)
export interface PartyRef { kind: PartyKind; id: string; name: string; }      // id: customer id | supplier id | user id | money account id | ledger account name
export interface CnpAccount {
  // custom: 'cnp_<ts>_<rand>'; derived: 'ORDER:<orderId>' | 'PROJECT:<customerId>:<encodeURIComponent(project)>' (A1) |
  // 'PARTY:customer:<id>' / 'PARTY:supplier:<id>' = that party's general wallet (A2: "customer / supplier name only")
  id: string;
  kind: 'CUSTOM' | 'ORDER' | 'PROJECT' | 'PARTY' | 'CUSTOMER' | 'SUPPLIER' | 'MONEY' | 'LEDGER' | 'TAX' | 'USER';   // R48 release 2: the other analysis kinds as pickable values
  name: string; nameAr?: string; note?: string;
  active: boolean;
  orderId?: string; poNumber?: string; orderDate?: string; customerName?: string; customerId?: string; projectName?: string;
  supplierIds?: string[];                                   // ORDER: suppliers with a committed PO component on that order (A2)
  refundSupplierIds?: string[];                             // ORDER: suppliers whose refund may name it (committed PO part, or its money was allocated there)
  partyKind?: 'customer' | 'supplier'; partyId?: string;    // PARTY
  createdAt?: string; createdBy?: string; logs?: { date: string; user: string; action: string }[];
}
export interface CnpLineInput { cnpId: string; pct?: number; amount?: number; }
export interface CnpLine { cnpId: string; amount: number; pct: number; }
// AMENDMENTS A1 + A2 (user 2026-12-10): where the money of an entry with a customer or supplier as payer or receiver goes
// ("party entry"). CUSTOM lines are carved first (they stay in the party's general wallet, tagged); the selected ORDER picks of that
// party are then filled OLDEST first (orderDate, ties by order number; fully paid orders skipped) up to what each still owes; what
// is left goes to the selected PROJECT wallet (customer only, at most one) or else the party's general wallet. Money that does not
// cover every selected order is a WARNING, not a refusal. The server recomputes all of it (never trusts the client) and books all
// or nothing; the popup shows the server's preview before saving.
export interface CnpOrderPick { cnpId: string; orderId: string; poNumber: string; orderDate: string; due: number; }
export interface CnpOrderFill extends CnpOrderPick { amount: number; closed: boolean; skipped?: 'PAID'; }
export interface CnpOrderFillResult { fills: CnpOrderFill[]; rest: number; warning: { en: string; ar: string } | null; }
export interface CnpBooking { target: 'WALLET' | 'ORDER' | 'PROJECT'; party: 'customer' | 'supplier'; amount: number; orderId?: string; poNumber?: string; projectName?: string; lines: CnpLine[];
  refundOrderId?: string; refundPoNumber?: string; }   // supplier refund booked against one of our orders (analysis only)
export interface CnpDestination { ok: true; bookings: CnpBooking[]; fills: CnpOrderFill[]; lines: CnpLine[]; warning: { en: string; ar: string } | null; effect: { en: string; ar: string } }
export interface CnpDestinationRefusal { ok: false; refusal: { en: string; ar: string } }
export interface CnpPartyEntryBody { payer: PartyRef; receiver: PartyRef; amount: number; description: string; nature: CnpNature; cnp: CnpLineInput[]; date?: string; }
export interface CnpPreview { cnpAllowed: boolean; partySide: boolean; defaultNature: CnpNature | null; effect?: { en: string; ar: string }; lines: CnpLine[]; destination?: CnpDestination;
  autoTags?: { kind: CnpDimensionKind; id: string; name: string }[]; lockedKinds?: CnpDimensionKind[]; extraLines?: CnpLine[]; }   // R48 release 2
// R48 release 2 (WP-D): the analysis tags of one row of the Ledger list (GET /api/v1/finance/cnp/ledger-tags)
export interface CnpLedgerTags { eventId: string; amount: number; direction: 'in' | 'out'; nature: CnpNature; derived: boolean; tags: CnpTag[]; lines: CnpLine[]; locked: CnpDimensionKind[]; editId: string | null; }
export interface CnpStamp { payer?: PartyRef; receiver?: PartyRef; nature?: CnpNature; cnp?: CnpLineInput[]; }
export interface FinanceParties {
  customers: { id: string; name: string }[];
  suppliers: { id: string; name: string }[];
  users: { id: string; username: string; name: string }[];
  moneyAccounts: { id: string; name: string; nameAr?: string; kind?: string }[];
  ledgerAccounts: string[];
}
export interface CnpPositionRow { cnpId: string; kind: 'CUSTOM' | 'ORDER' | 'PROJECT' | 'PARTY'; name: string; nameAr?: string; active: boolean; income: number; expense: number; net: number; count: number; }
export interface CnpPositions {
  from: string; to: string;
  rows: CnpPositionRow[];
  unallocated: { income: number; expense: number; net: number; count: number };
  totals: { income: number; expense: number; net: number };
  reconcile?: { totalIn: number; totalOut: number; net: number; equal: boolean };   // R48 A8 (additive)
}
export interface CnpEntryRow {
  eventId: string; ledgerId?: string; date: string; description: string;
  payerLabel: string; receiverLabel: string; nature: CnpNature; direction: 'in' | 'out';
  amount: number; lineAmount: number; signed: number; derived: boolean;
}

export type CompStatus = 'AVAILABLE' | 'PENDING_OFFER' | 'RFP_SENT' | 'AWARDED' | 'ORDERED' | 'ORDERED_FOR_STOCK' | 'WAITING_CONTRACT_START' | 'RUNNING_CONTRACT' | 'RUNNING_OUTSOURCING_CONTRACT' | 'RECEIVED' | 'STOCKED' | 'RESERVED' | 'IN_MANUFACTURING' | 'MANUFACTURED' | 'CANCELLED';

export interface ReplacementRequest {
  id: string;
  requestDate: string;
  reason: string;
  originalStartDate: string;
  newStartDate: string;
  remainingDuration: string;
}

export interface CostSheetRecord {
  id: string;
  fileName: string;
  uploadedAt: string;
  fileData?: string;
  workingResourceCount?: number;
  realCost?: number;
  invoiceTotal?: number;
  monthLabel?: string;
  notes?: string;
}

export interface ManufacturingComponent {
  id?: string;
  componentNumber?: string;
  poNumber?: string;
  description: string;
  quantity: number;
  unit: string;
  unitCost: number;
  taxPercent: number;
  source: 'STOCK' | 'PROCUREMENT';
  inventoryItemId?: string;
  supplierId?: string;
  supplierName?: string;
  supplierPartId?: string;
  supplierPartNumber?: string;
  rfpSupplierIds?: string[];
  rfpId?: string;
  awardId?: string;
  sendPoId?: string;
  issuedPoNumber?: string; // t157: same as poNumber = the PO names no supplier and is owed to none (outsourcing)
  issuedToId?: string;
  issuedToName?: string;
  status?: CompStatus;
  statusUpdatedAt?: string;
  procurementStartedAt?: string;
  consumedQty?: number;
  receivedQty?: number;
  contractNumber?: string;
  contractDuration?: string;
  scopeOfWork?: string;
  contractStartDate?: string;
  originalStartDate?: string;
  replacementHistory?: ReplacementRequest[];
  cancellationReason?: string;
  revertReason?: string;
  lastAction?: string;
  lastActionComment?: string;
  cancelledPoNumber?: string;
  revertedPoNumber?: string;
  noRfpNeeded?: boolean;
  costSheets?: CostSheetRecord[];
  workingResourceCount?: number;
  realCost?: number;
  invoiceTotal?: number;
  isExtension?: boolean;
  originalPoQuantity?: number;
  supersededOriginalPo?: boolean;
  supersededPoNumber?: string;
  extensionReason?: string;
  extendedAt?: string;
  splitFromExtensionPo?: string;
  splitReason?: string;
  // v1.0001215: fields the maintainer's v1.0001202 search / stock-order views read (set by the server's stock reconcile)
  partNumber?: string;
  originalQuantity?: number;
}


export interface CustomerOrderItem {
  id: string;
  orderNumber: string;
  description: string;
  quantity: number;
  unit: string;
  pricePerUnit: number;
  taxPercent: number;
  logs: LogEntry[];
  isAccepted?: boolean;
  components?: ManufacturingComponent[];
  productionType?: 'MANUFACTURING' | 'TRADING' | 'OUTSOURCING';
  manufacturedQty?: number;
  hubReceivedQty?: number;
  approvedForDispatchQty?: number;
  delegatedDispatchQty?: number; // R49: the part of approvedForDispatchQty approved under the inventory keeper's delegation
  dispatchedQty?: number;
  shippedQty?: number;
  deliveredQty?: number;
  alteredQty?: number;
  alterationComment?: string;
  costSheetFile?: string;
  costSheetFileName?: string;
  costSheetText?: string;
  costSheetEditableCells?: string[];
  costSheetCellColors?: Record<string, string>;
  noRfpNeeded?: boolean;
  costSheets?: CostSheetRecord[];
  removedCostSheets?: (Partial<CostSheetRecord> & { removedAt: string; removedBy: string; removedReason?: string; fromPartId?: string; fromPartDescription?: string })[]; // t249, t254, t256: what was removed, replaced or rolled back, server owned
  workingResourceCount?: number;
  realCost?: number;
  invoiceTotal?: number;
}

export interface InventoryItem {
  id: string;
  sku: string;
  description: string;
  category: string;
  quantityInStock: number;
  quantityReserved?: number;
  unit: string;
  lastCost: number;
  location?: string;
  poNumber?: string;
  orderRef?: string;
  logs?: LogEntry[];
  sellingPrice?: number; // R50: price per unit entered with the inventory opening balance
  openingLots?: { id: string; partNumber: string; description: string; cost: number; price: number; quantity: number; unit: string; user: string; date: string; editedBy?: string; editedAt?: string; edits?: number; createdPart?: boolean; supplierId?: string; supplierName?: string }[]; // R50, server-owned
  openingBaseline?: number; // R50: on hand right after the last opening change (server-owned)
  supplierLots?: { supplierId: string | null; supplierName: string; quantity: number; reserved: number }[]; // stock per supplier, read only; absent = no recorded supplier
}

export interface ProcurementLine {
  id: string;
  customerOrderItemId: string;
  componentId?: string;
  itemDescription: string;
  quantity: number;
  status: 'ORDERED' | 'RECEIVED' | 'PENDING';
  logs: LogEntry[];
}

export interface CustomerOrder {
  id: string;
  internalOrderNumber?: string;
  customerReferenceNumber: string;
  customerName: string;
  orderDate: string;
  dataEntryTimestamp?: string;
  status?: OrderStatus;
  previousStatus?: OrderStatus;
  invoiceNumber?: string; // t224: set once the PO is invoiced in full (several numbers: joined with ', ')
  invoices?: { id: string; number: string; amount: number; net: number; vat: number; wht: number; parts: { lineId: string; description: string; unit: string; qty: number; pricePerUnit: number; taxPercent: number; net: number; vat: number; wht: number }[]; rate: number; netLE: number; vatLE: number; grossLE: number; issueDate: string; netDays: number; dueDate: string; issuedAt: string; user: string }[];
  googleDriveLink?: string;
  googleDriveFileId?: string;
  googleDriveFileName?: string;
  paymentSlaDays: number;
  items: CustomerOrderItem[];
  logs?: LogEntry[];
  payments?: Payment[];
  rejectionReason?: string;
  holdReason?: string;
  financeOverride?: {
    user: string;
    comment: string;
    timestamp: string;
    type: 'HOLD_RELEASE' | 'MARGIN_RELEASE';
  };
  deliveries?: { id: string, date: string, items: { itemId: string, qty: number }[], podFilePath?: string, delegated?: boolean, keeper?: string, requestId?: string, mode?: string, note?: string, noteAr?: string }[];
  keeperDeliveryRequests?: string[]; // R49: request ids of the keeper deliveries (a repeat is refused)
  loggingComplianceViolation?: boolean;
  isOverdue?: boolean;
  einvoiceRequested?: boolean;
  einvoiceFile?: string;
  targetDeliveryDays?: number;
  targetDeliveryDate?: string;
  appliesWithholdingTax?: boolean;
  whtCertificateFile?: string;
  /**
   * Native currency for this order. Prices, costs, payments and any revenue
   * figure derived from this order are denominated in this currency. Defaults
   * to 'L.E.' if not explicitly set.
   */
  currency?: Currency;
  /**
   * Multiplier used to bring costs (which are denominated in their own PO
   * currency) into the order's revenue currency for the P/L threshold check.
   * Defaults to 1 (i.e. no conversion). Editable from the Finance view.
   */
  conversionRate?: number;
  blanketOrder?: boolean;
  /**
   * Project name associated with a blanket order. Used to identify which
   * project a blanket contract belongs to across Order Management, Procurement,
   * and Technical Review modules.
   */
  projectName?: string;
  /**
   * When a new order is created as a settling order against an existing blanket
   * contract, this holds the blanket contract's order ID (or internal order number).
   * The server auto-sets isSettlingOrder to true for any order carrying this field.
   */
  blanketContractId?: string;
  /**
   * Auto-set by the server when an order is submitted with a blanketContractId.
   * Settling orders appear in Finance with a "Blanket Settling" badge and can be
   * invoiced at any point in the lifecycle.
   */
  isSettlingOrder?: boolean;
  contractId?: string;
  technicalReviewStartedAt?: string;
  technicalReviewFinishedAt?: string;
  /**
   * Set when an order is rolled back to LOGGED from Technical Review (or later).
   * While true, the order appears dimmed and read-only in Technical Review until
   * the Order Management / Logging team updates it.
   */
  rolledBackToLogged?: boolean;
}

export interface Contract {
  id: string;
  customerName: string;
  description: string;
  targetLineItems: string;
  receivedDate?: string;
  createdAt?: string;
}

export interface HelpLink {
  url: string;
  description: string;
}

/**
 * Machine / ERP Test Tool API key. The full secret (`key`) is returned ONLY in
 * the create response and is never stored or served back in plaintext.
 */
export interface ApiKey {
  id: string;
  name: string;
  /** Owner user the key authenticates as. */
  username: string;
  /** Leading characters of the secret, for display/identification. */
  prefix: string;
  createdAt: string;
  createdBy: string;
  lastUsedAt?: string | null;
  enabled: boolean;
  /** Whether the API key is permitted to call live data. Defaults to false (sandbox only). */
  allowLive?: boolean;
  /** Granted user roles inherited from the linked user. */
  roles?: string[];
  /** Present only on the create response. */
  key?: string;
}

export interface OpenAIConfig {
  apiKey: string;
  baseUrl: string;
  modelName: string; // primary model = models[0] (kept for older readers)
  models?: string[]; // v1.0001241: ordered model list (DB); the AI callers loop over it, first success wins
  modelsSource?: 'saved' | 'openrouter-default' | 'legacy' | 'none'; // response-only
  hasKey?: boolean; // v1.0001242: response-only, the key itself never reaches the browser (apiKey is '')
  keyHint?: string; // v1.0001242: response-only, '••••' + last 4 characters
}

export interface GeminiConfig {
  apiKey: string;
  modelName: string;
}

// v1.0001235: Claude (Anthropic). The server never returns the key: apiKey is always '' in responses and
// hasKey/keyHint (masked, last 4 characters) say whether one is stored. Sending '' keeps the stored key.
export interface ClaudeConfig {
  apiKey: string;
  modelName: string;
  hasKey?: boolean;
  keyHint?: string;
}

export interface GoogleDriveConfig {
  enabled: boolean;
  autoUploadExternalSubmissions: boolean;
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  folderName: string;
  folderId?: string;
  refreshToken?: string;
  connectedEmail?: string;
  connectedAt?: string;
}

export type StorageBackend = 'google-drive' | 'local-storage' | 'dropbox';

export interface DropboxConfig {
  enabled: boolean;
  autoUploadExternalSubmissions: boolean;
  appKey: string;
  appSecret?: string;
  refreshToken?: string;
  folderPath: string;
  connectedAccount?: string;
  connectedAt?: string;
}

export interface LocalStorageConfig {
  enabled: boolean;
  autoUploadExternalSubmissions: boolean;
  storageIp: string;
  apiPort: number;
  consolePort: number;
  accessKey: string;
  secretKey?: string;
  bucketName: string;
}

export interface EmailConfig {
  smtpServer: string;
  smtpPort: number;
  username: string;
  password?: string;
  senderName: string;
  senderEmail: string;
  useSsl: boolean;
}

export interface AppConfig {
  modules: {
    orderManagement: boolean;
    procurement: boolean;
    crm: boolean;
    inventory: boolean;
    technicalReview: boolean;
    suppliers: boolean;
    shipping: boolean;
    reception: boolean;
    finance: boolean;
    factory: boolean;
    govEInvoice?: boolean;
  };
  settings: {
    aiProvider: AIProvider;
    openaiConfig: OpenAIConfig;
    geminiConfig: GeminiConfig;
    claudeConfig?: ClaudeConfig;
    storageBackend?: StorageBackend;
    googleDriveConfig: GoogleDriveConfig;
    localStorageConfig?: LocalStorageConfig;
    dropboxConfig?: DropboxConfig;
    useTurso?: boolean;
    tursoUrl?: string;
    tursoAuthToken?: string;
    emailConfig: EmailConfig;
    companyName: string;
    companyAddress: string;
    companyLogo: string;
    orderEditTimeLimitHrs: number;
    technicalReviewLimitHrs: number;
    pendingOfferLimitHrs: number;
    rfpSentLimitHrs: number;
    awardedLimitHrs: number;
    issuePoLimitHrs: number;
    orderedLimitHrs: number;
    waitingFactoryLimitHrs: number;
    mfgFinishLimitHrs: number;
    transitToHubLimitHrs: number;
    productHubLimitHrs: number;
    invoicedLimitHrs: number;
    hubReleasedLimitHrs: number;
    deliveryLimitHrs: number;
    govEInvoiceLimitHrs: number;
    deliveredLimitHrs: number;
    defaultPaymentSlaDays: number;
    minimumMarginPct: number;
    loggingDelayThresholdDays: number;
    thresholdNotifications: Record<string, string[]>;
    enableNewOrderAlerts: boolean;
    inventoryDeliveryOverrideEnabled?: boolean; // R49: inventory keeper may deliver under the finance delegation (on when not stored)
    showFinanceOpeningTab?: boolean; // R50: Finance > Initial Balances shown (shown when not stored); admin switch
    showInventoryOpeningTab?: boolean; // R50: Inventory > Opening Balance shown (shown when not stored); admin switch
    inventoryOpeningClosed?: boolean; // R50: inventory opening balance closed by the admin (read only)
    newOrderAlertGroupIds: string[];
    enableRollbackAlerts: boolean;
    rollbackAlertGroupIds: string[];
    enableDeliveryAlerts: boolean;
    deliveryAlertGroupIds: string[];
    deliveryWarningDays: number;
    chartConfig?: {
      theme: 'neutral' | 'dark' | 'forest' | 'base';
      primaryColor?: string; // Hex code for main elements
      backgroundColor?: string; // Hex code for background (if base theme)
      textColor?: string; // Hex code for text elements
    };
    ledgerAccounts?: string[];
    ledgerAccountGroups?: Record<string, string[]>; // groupName -> [accountNames]
    availableRoles?: UserRole[];
    helpLinks?: HelpLink[];
    helpVideos?: string[];
    roleMappings?: Record<string, UserRole[]>;
  };
}

export const getItemEffectiveStatus = (item: CustomerOrderItem): string => {
  // Line-description fix: components that are not a list read as none, a null entry is skipped (older stored data).
  // Blank page gap fix (O2): read exactly as objList (utils.ts) reads them: a list entry is skipped too, like a null, number or text entry.
  const comps = Array.isArray(item?.components) ? item.components.filter(c => c !== null && typeof c === 'object' && !Array.isArray(c)) : [];
  if (comps.length === 0) return 'NO_COMPONENTS';
  const statuses = comps.map(c => c.status || 'NEW');
  // If any component is running outsourcing contract
  if (statuses.some(s => s === 'RUNNING_OUTSOURCING_CONTRACT')) return 'RUNNING_OUTSOURCING_CONTRACT';
  // If any component still needs procurement action
  if (statuses.some(s => ['PENDING_OFFER', 'RFP_SENT', 'AWARDED', 'ORDERED', 'WAITING_CONTRACT_START', 'RUNNING_CONTRACT'].includes(s))) return 'WAITING_SUPPLIERS';
  // If all components are reserved/received (ready to manufacture)
  if (statuses.every(s => ['RESERVED', 'RECEIVED', 'CANCELLED', 'ORDERED_FOR_STOCK'].includes(s))) return 'WAITING_FACTORY';
  // If any are actively being manufactured
  if (statuses.some(s => s === 'IN_MANUFACTURING')) return 'MANUFACTURING';
  // If all are manufactured
  if (statuses.every(s => ['MANUFACTURED', 'CANCELLED'].includes(s))) return 'MANUFACTURED';
  return 'MIXED';
};

