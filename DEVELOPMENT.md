# DEVELOPMENT.md

NexusVSC / NexusERP — a per-customer ERP (Finance, Procurement, Inventory, Manufacturing, Shipment, CRM, Gov E-Invoice). One repo = one customer copy, distributed as an installed app (not SaaS).

This file is the **single source of project truth for developers and AI agents** — it consolidates and absorbs all developer specifications, agent guidelines, and operational procedures. If you change a project rule or feature architecture, update it here.

---

## Tech stack

| Layer | Tech |
|---|---|
| Frontend | React 19 + TypeScript + Vite 6 |
| Styling | Tailwind CSS 4 (via `@tailwindcss/postcss`) + PostCSS |
| Backend | Node.js + Express 5 (single `server.js`) |
| State | React hooks only — no Redux/Zustand |
| DB | Local JSON (`db.json` + `db.sandbox.*.json`) + optional Turso cloud sync (`@libsql/client`) |
| Archiving | Streaming `.nxarchive` v2 with `archiver` + `unzipper` + AES-256-GCM |
| Reporting & PDF | `jspdf` + `html2canvas` (with Arabic ligatures & bidirectional formatting) |
| i18n | Custom `LanguageContext` + `locales/translations.ts` (full Arabic + RTL support) |
| AI | Gemini (`@google/genai`) + OpenRouter/OpenAI with multi-model fallback engine |
| Auth | `x-user` header (always) + `x-sandbox-owner` header (in sandboxes) + `x-api-key` (machine/test clients) |


---

## Fastest path to a code change

1. **Find the feature module.** `components/{Feature}Module.tsx` — one file per business domain (see "Components by business domain" below).
2. **Read the type.** `types.ts` is the domain model. Add/modify interfaces here first.
3. **Read or add the API surface.** `services/dataService.ts` is the only HTTP client. Never call `fetch()` from a component.
4. **Read or add the server handler.** `server.js` registers routes near the top and a generic dispatch action endpoint `{ orderId, action, payload }` for mutations; generic CRUD lives at `/api/v1/<collection>`.
5. **Touch the DB carefully.** Roles and module mappings live in `db.json` `settings.availableRoles` / `settings.roleMappings`. Do not edit `db.json` by hand — use the schema migration system (see "Hard rules" §5).

---

## Setup commands

```bash
npm install            # install deps
npm run dev            # Vite dev server on :5005, proxies /api -> :3006
node server.js         # production-style: Express serves dist/ + API on :5005
npm run build          # Vite build -> dist/
```

> The backend listens **exclusively on port 5005** (or `process.env.PORT`). Ports 3005 / 4005 are intentionally free for external services. To restart, kill only the PID bound to 5005 — **never** `Stop-Process -Name node` or `taskkill /IM node.exe /F` (see "Build, Run, and Deploy Lifecycle" below).

**`VITE_BACKEND_URL`:** defaults to empty string → relative paths → same origin. Leave it unset in dev (Vite proxies `/api` to `:3006`) and in production (Express serves `dist/` on the same origin). Set it only when API and frontend are deployed to **different origins**.

There is no `npm test`. Functional tests are Node scripts in repo root (`test_*.js`, `verify_*.js`) and `scripts/*.cjs` (one-off maintenance). Run them with `node test_*.js`.

---

## Project layout (entry points only — for the rest, `ls <dir>`)

```
DEVELOPMENT.md           # this file (the single consolidated project truth)
AGENTS.md                # pointer to DEVELOPMENT.md for AI agent discovery
README.md                # AI-Studio stub; ignore for real work
App.tsx                  # root component, view router, sandbox banner, login/logout
index.tsx                # ReactDOM.createRoot mount
server.js                # Express: routes, dispatch, sandbox middleware, encryption, migrations
types.ts                 # domain model + enums (OrderStatus, UserRole, etc.)
constants.tsx            # APP_VERSION, status colors, role defaults, INITIAL_CONFIG
utils.ts                 # getItemEffectiveQty, getStatusLimitHours, calculateCatalogMatchScore
shared/margin.js         # isMarginBreach (used by both client and server)
convert_backup_format.js # migration utility for .nxarchive v2 streaming format
vite.config.ts           # port 5005, /api -> :3006 proxy, sandbox files in watch.ignored
tsconfig.json            # ES2022, react-jsx, path alias "@/*" -> ./*
render.yaml              # Render deploy (buildCommand + startCommand)

components/              # one file per business feature (see "Components by business domain")
services/dataService.ts  # the only HTTP client; getAuthHeaders() centralizes x-user + x-sandbox-owner
contexts/                # LanguageContext (i18n)
locales/translations.ts  # translation keys (full English + Arabic dictionaries)

.postman/  postman/      # Postman collection + workspace globals
uploads/                 # user uploads (pod, einvoices, wht_certificates, cost_sheets) — gitignored
dist/                    # vite build output — gitignored
db.json                  # live DB — gitignored, never commit
db.sandbox.*.json        # per-user / shared team sandboxes — gitignored
db.stub.json             # fresh-install template (commit-worthy; no prod data)
```

### Components by business domain

| Module | File | Approx. size |
|---|---|---|
| Finance (invoicing, payments, receipt PDF, P&L, stock orders, contracts) | `components/FinanceModule.tsx` | ~349 KB (largest) |
| Procurement (POs, outsourcing, tenders, supplier contracts) | `components/ProcurementModule.tsx` | ~344 KB |
| Inventory (stock, hub, metric filters, stock cards, reservations) | `components/InventoryModule.tsx` | ~191 KB |
| Settings / thresholds / ledger / backups / Turso sync / users | `components/DataMaintenance.tsx` | ~191 KB |
| Technical review, BoM, stock allocation, catalog sourcing | `components/TechnicalReviewModule.tsx` | ~142 KB |
| Order entry, line items, stock orders, blanket orders, contracts | `components/OrderManagement.tsx` | ~140 KB |
| Suppliers / deleted-suppliers vault / price lists | `components/SupplierModule.tsx` | ~75 KB |
| Dedicated part usage, order history & stock allocation tracking | `components/PartHistory.tsx` | ~54 KB |
| Profitability analysis & reporting | `components/ProfitabilityReport.tsx` | ~47 KB |
| Dispatch, POD, transit tracking | `components/ShipmentModule.tsx` | ~41 KB |
| Sourcing & delivery authorization (تسليمات / Taslemat) | `components/SourcingModule.tsx` | ~44 KB |
| CRM (customers, contacts, opportunities) | `components/CRMModule.tsx` | ~40 KB |
| Order details modal & tracking timeline | `components/OrderDetailsModal.tsx` | ~35 KB |
| Strategic AI assistant (Gemini + multi-model fallback) | `components/AIAssistant.tsx` | ~29 KB |
| Component studying & catalog match suggestions | `components/StudyingModule.tsx` | ~26 KB |
| Government e-invoice upload/tracking | `components/GovEInvoiceModule.tsx` | ~25 KB |
| Audit trails & system logs | `components/SystemLogs.tsx` | ~22 KB |
| Stock goods-in reception & warehouse check | `components/StockReceptionModule.tsx` | ~19 KB |
| Manufacturing floor execution & BOM tracking | `components/FactoryModule.tsx` | ~19 KB |
| Order executive reporting & management dashboard search | `components/OrderReport.tsx` | ~18 KB |
| Customer minimum profit margins management | `components/MinimumsModule.tsx` | ~10 KB |
| Help center + admin-managed links/videos | `components/HelpModule.tsx` | ~10 KB |
| Login + environment dropdown | `components/Login.tsx` | ~9 KB |
| Customer quick creation modal | `components/AddCustomerModal.tsx` | ~8 KB |
| Reusable sortable/draggable table | `components/SortableTable.tsx` | ~7 KB |
| Reusable stat card | `components/DashboardCard.tsx` | ~3 KB |
| Language switcher (EN/AR with RTL) | `components/LanguageToggle.tsx` | ~2 KB |
| Role-gated access wrapper | `components/ModuleGate.tsx` | <1 KB |

> **Module size matters:** Finance, Procurement, Inventory, DataMaintenance, and Technical Review are the five heavyweight modules. Don't try to read them top-to-bottom — use the entry points below.

---

## Feature entry points (read these first, then dive in)

When asked to change a feature, land on the row below, not on the file. All line numbers are in the current tree as of v1.0001099.

### Order Management

- **Module:** `components/OrderManagement.tsx` (top of file = "New Orders" tab + item form)
- **Order details modal:** `components/OrderDetailsModal.tsx:1` (the longest single screen the user sees)
- **Type:** `OrderStatus` enum + `CustomerOrder` interface in `types.ts`
- **Server dispatch:** `server.js:3446` `POST /api/v1/orders/:id/dispatch-action` — every status change, BoM commit, blanket-order link, stock allocation, item qty alter goes through here
- **Server switch (action cases):** `server.js:3580` `switch (action) { ... }` — add your new `case 'your_action':` here
- **Effective qty helper (used everywhere revenue/BoM is computed):** `utils.ts` `getItemEffectiveQty`
- **Contracts (Blanket Orders):** `server.js:3227` `COLLECTIONS` registry has `'contracts'`; `OrderManagement.tsx` 'Blanket Orders' tab; `FinanceModule.tsx` 'contracts' tab renders them via `SortableTable`
- **Blanket classification rule:** `isOrderBlanket` evaluates only the explicit `blanketOrder: true` flag — outsourcing items or component contracts no longer classify as Blanket Orders. Procurement's "Blanket Orders" tab was renamed to "Outsourcing" to avoid confusion (see i18n keys).
- **Blanket Order Trading Mode:** Blanket orders (`order.blanketOrder === true`) support the `TRADING` production type with multi-component sourcing. Unlike standard trade orders that enforce a 1:1 mirror component, blanket trade orders allow Technical Reviewers to add arbitrary components with any required quantities without clamping or overwriting.
- **Internal Stock Orders:** Dedicated classification when customer name is `"internal stock"` or customer reference / PO starts with `"STOCK-"` (`isStockOrder(order)` in `server.js`). Creation defaults: payment SLA = 0 days, applies withholding tax = false, project name = '', blanket contract ID = '', currency = 'L.E.', conversion rate = 1, price per unit = 0. Stock orders are exempt from customer wallet debt calculations, compliance logging violations, and margin blocks.
- **Sortable columns & Last Edited:** Table supports sorting by `lastEdited` (computed via `getLastEditedInfo(order)` inspecting human user logs while excluding `System`), `dataEntryTimestamp`, `customer`, etc.

### Technical Review

- **Module:** `components/TechnicalReviewModule.tsx`
- **SLA tracking & auto-transition:** Technical Review SLA starts from initial order logging or rollback (`technicalReviewStartedAt`, computed via `getTechReviewStartTime` in `utils.ts`). Item acceptance via `toggleAcceptItem` automatically moves orders in `LOGGED` status to `TECHNICAL_REVIEW`. When the order leaves technical review or is rejected, `technicalReviewFinishedAt` is recorded.
- **Header indicators:** Order header displays `ThresholdDisplay` for SLA countdown / overdue metrics.
- **Rollback to Logged & Dimmed Lock:** When a PO in Technical Review (blanket or non-blanket) is rolled back to `LOGGED`, it is assigned `rolledBackToLogged: true` and receives a fresh SLA clock (`dataEntryTimestamp` and `technicalReviewStartedAt` reset). The PO remains visible in the Technical Review queue but is styled as **dimmed** with a lock badge (`Rolled Back — Pending Logging Update`), and all editing actions (workflow switching, component addition, BoM modifications, position approval, finalization, and re-rollback) are locked with an explicit message that it cannot be edited until the Order Management / Logging team updates it. When the Order Management team updates the order in Order Management (`PUT /api/v1/orders/:id`), `rolledBackToLogged` is cleared, fresh SLA clocks are initialized, and full Technical Review edit capability is restored.
- **Stock Component Allocation (`allocate-stock-component`, `server.js:5212`):**
  - Technical Review operators can allocate components directly from available internal stock orders via `dataService.allocateStockComponent(...)`.
  - When allocating:
    - The source stock order tracks `allocatedQty`, reduces remaining `quantity`, sets `status = 'DEPLETED'` when exhausted (`remaining <= 0.0001`), generates audit logs on the source stock order, and reconciles inventory (`reconcileInventory`).
    - The target order item receives a component linked to the source stock order (`allocatedFromStockOrderId`, `allocatedFromStockOrderRef`, `allocatedFromStockCompId`, `allocatedFromStockItemId`).
    - If the requested quantity exceeds available stock, a remainder component is automatically created in `PENDING_OFFER` for standard procurement.
  - Background reconciliation: `reconcileStockAllocations(db, targetPath)` (`server.js:1411`) runs on startup and mutations, auditing all active customer orders to ensure stock order remaining quantities accurately reflect live non-rejected allocations.
- **Trading Line Item Auto-Mirror:** If a line item is TRADING and missing its initial mirror component, it is automatically restored (`repairTradingMirrorOrders` in `server.js`).
- **Binary Cost Sheet Upload (`POST /api/upload-cost-sheet`):** Physical file upload via `dataService.uploadCostSheet` (`multipart/form-data`), saving to `uploads/cost_sheets/` (or `uploads/sandbox/<owner>/cost_sheets/`) instead of embedding bloated base64 strings in `db.json`.

### Procurement

- **Module:** `components/ProcurementModule.tsx` (~344 KB — uses `SortableTable` everywhere; purchases, tenders, and outsourcing in one file)
- **Server:** `server.js:3119` `GET /api/v1/procurement/history` (cross-order procurement history)
- **Type:** `ProcurementLine` in `types.ts`
- **PO reference / project badges:** procurement headers always render the customer's PO ref + project/non-project indicator
- **Cost sheet data population & per-project extraction:** For outsourcing orders, cost sheet metrics (working resource count and total real cost) are extracted per project from the uploaded cost sheet by matching the order's project name to its `"اجمالى <project>"` block (person count + right-most column sum). If an order specifies a project not present in the sheet, it displays 0/0 and warns the user with available sheet projects. Falls back to whole-sheet extraction if no project block is matched.
- **Interactive Cost Sheet Cascading Formulas & Excel Baking:**
  - In the interactive cost sheet editor, formulas are recomputed live via `computeResolvedCostSheetValues(cells, rowOffset, colOffset)` using a multi-pass (up to 6 passes) fixed-point engine. Formulas referencing other calculated cells dynamically update as editable green cells are typed into.
  - On save, resolved formula values are written into each formula cell's cached value (`worksheetCell.v = val`), allowing downstream parsers using `XLSX.utils.sheet_to_json` to immediately reflect updated Working Resource counts, Real Costs, and invoice totals.
- **Cost sheet history, latest active sheet & deletion rollback:**
  - `targetItem.costSheets[]` maintains full upload history. History chips displayed on Outsourcing order cards are filtered strictly to cost sheets uploaded/modified in the **current calendar month**, while the latest active sheet drives the card's main metrics (working resources and real cost).
  - The latest uploaded sheet in the current month is highlighted (`★ Latest`, green border and ring).
  - "View Sheet" and "Real Cost to Company" always show and evaluate against the latest active uploaded sheet.
  - Older historical sheets are download-only and cannot be opened in the interactive editor.
  - A small Delete button appears under the latest sheet chip. Clicking it triggers `delete-cost-sheet-record` (`server.js:4214`), which removes the record, promotes the previous record as active, restores previous `costSheetFile` and metrics (`workingResourceCount`, `realCost`, `invoiceTotal`), and syncs component costs. When only 1 sheet remains, the Delete button is disabled/dimmed to preserve the active cost sheet.
- **Blanket Order Project Consolidation & Project Orders History:**
  - In the Procurement Outsourcing tab (`components/ProcurementModule.tsx`), blanket orders (`isOrderBlanketType(order)`) sharing the same project name (`getOrderProjName(order)`) are consolidated into a single card ("as if they were one large order").
  - The card header prominently displays quick info for the "latest" order in that project: Customer PO Number, Internal Order Number, and PO Received Date.
  - A toggleable "Project Orders History" dropdown link in the header opens an embedded subcard showing all orders in the project row by row: Customer PO Number, Internal Order Number, Received Date, and download pills for all cost sheets uploaded during that order's PO calendar month.
- **PO Cancellation vs PO Extension & Amendment Architecture (Two-Case Lifecycle):**
  - **Case 1: Standard Direct Cancellation** (`cancel-po` / `cancel-po-batch`):
    - Applies when components on the PO have **zero goods received** (`receivedQty === 0`) and **zero supplier payments** recorded (`compPaidAmount <= 0.01`).
    - The PO is cancelled directly, and the full component quantity returns to `PENDING_OFFER` for immediate re-procurement from alternative suppliers.
  - **Case 2: PO Extension & Amendment (Superseding Original PO)** (`amend-po-extension`):
    - When any component has already been received into stock (`receivedQty > 0`) or paid for by Finance (`paidAmount > 0.01`), **direct PO cancellation is strictly blocked**.
    - The user must approve the PO Extension & Amendment workflow:
      - The system calculates the new amended PO quantity: `newPoQty = min(originalQty, max(receivedQty, round(paidUnits * 1000) / 1000))`.
      - The existing component PO quantity is amended down to `newPoQty`, flagged with `isExtension: true`, `supersededOriginalPo: true`, and stores `originalPoQuantity`, `supersededPoNumber`, `extensionReason`, and `extendedAt`.
      - **Subcase 2-1 (Paid Equals Received Goods Value):** Payment matches received items value. PO is amended to received quantity and superseded. The supplier order in Finance is 100% fulfilled and settled.
      - **Subcase 2-2 (Advance Payment Exceeds Received Goods):** Finance paid for more items than currently received. The PO is adjusted to the paid quantity and superseded. Unreceived paid items are tracked in Inventory (awaiting receipt) and Finance (`paidUnreceivedQty`).
      - **Subcase 2-3 (Delivered Goods Exceed Payments):** Delivered goods exceed paid amounts. The PO is adjusted to the received quantity to protect warehouse inventory, and Finance continues tracking the remaining Accounts Payable (AP) balance due.
      - **Leftover Re-Procurement:** If there is unfulfilled leftover quantity (`leftoverQty = originalQty - newPoQty > 0`), a new component is automatically created for the customer order in `PENDING_OFFER` with `splitFromExtensionPo: oldPoNumber` and `splitReason: cancelReason`, allowing Procurement to immediately procure the remainder.
      - **Automatic Order Status Rollback:** If the customer order was in `WAITING_FACTORY`, `MANUFACTURING`, or `READY_FOR_PRODUCTION`, unfulfilled leftover components automatically revert the order back to `WAITING_SUPPLIERS`.
  - **PO Reversion to Award** (`revert-po-to-award`): Returns the order lines to the awarded supplier state for renegotiation, releasing any received items to free stock via `transferReceivedItemsToFreeStock`.
- **Action Modals UX (Send RFP & Award Tender):**
  - Action popups (`activeAction`) use a viewport-constrained layout (`max-h-[88vh]` with pinned header, pinned footer, and scrollable middle container) so that submission/abort buttons are always visible without scrolling the browser window.
  - In Send RFP, suppliers are selected via a compact multi-select list box with search filtering and Select All / Clear controls, replacing bulky card grids.
  - In Award Tender, suppliers are selected via a matching compact single-select list box with search.
  - i18n support in `ProcurementModule.tsx` leverages `const { t, language } = useLanguage(); const isAr = language === 'ar';`.

### Inventory

- **Module:** `components/InventoryModule.tsx` (~191 KB)
- **Stock-reception sub-view:** `components/StockReceptionModule.tsx` (PO goods-in; creates inventory)
- **Stock Goods-In for Amended / Extended POs:** When receiving items for amended POs (`comp.isExtension`), the table prominently displays an "Amended PO Qty" badge with the original PO quantity tooltip. Expected quantity is accurately computed as `Math.max(0, quantity - receivedQty)`, displaying previously received counts to prevent duplicate reception.
- **Full Arabic Localization & Bidirectional RTL:** Fully localized using `useLanguage()`, RTL direction support (`dir={isAr ? 'rtl' : 'ltr'}`), and persistent language state across reloads.
- **Clickable Metric Filter Cards (`StockMetricFilter`):**
  - Metric cards for Total Stock, PO-Linked, Reserved, and Free Warehouse Stock with active ring highlights.
  - Clicking a metric card dynamically filters the item list across both Component Stock and Product Hub subtabs.
- **Item Stock Card Modal (`ItemStockCardModal`):** Comprehensive drill-down modal showing an item's complete transaction history, stock movements, batch numbers, bin locations, reservations, allocations, and valuation metrics.
- **Unique SKU rule:** enforced in `InventoryModule.tsx` (case-insensitive, whitespace-trimmed)
- **Warehouse Stock Receipt for Stock Orders:** Components received from internal stock orders are recorded into general warehouse stock (action `RECEIVE`, logging to `invItem.logs`), auto-fulfilling when all components are delivered. External customer trading products route to Product Hub (`item.hubReceivedQty`).
- **Automatic Stock Release (`transferReceivedItemsToFreeStock`, `server.js:3509`):** When orders are rolled back to logged, rejected, or POs cancelled/reverted, all received components and Product Hub trading items are safely transferred to General Component Stock in `db.inventory` with `RELEASED_TO_STOCK` logs.
- **Server:** generic `GET/POST/PUT/DELETE /api/v1/inventory` (registered in `COLLECTIONS` at `server.js:3227`)

### Suppliers & Part History

- **Suppliers Module:** `components/SupplierModule.tsx` (~75 KB)
- **Part History Module:** `components/PartHistory.tsx` (~54 KB — dedicated historical analysis of components, part usage, supplier POs, contracts, cancellation/revert reasons, and stock order allocations)
- **Deleted-Suppliers vault** (admin-only, strictly immutable): handled inside `SupplierModule.tsx`
- **Admin-only inline edit:** `isAdmin = userRoles.includes('admin')` gate — preserve when extending
- **Type:** `Supplier` + `SupplierPart` in `types.ts`
- **Server:** generic `GET/POST/PUT/DELETE /api/v1/suppliers`; autofill rank `calculateCatalogMatchScore` in `utils.ts`

### Manufacturing (Factory)

- **Module:** `components/FactoryModule.tsx`
- **Production start / finish flows:** see `test_production_start.js`, `test_production_finish.js` in repo root for the exact HTTP shape
- **Test scripts:** `test_mfg_consumption.js`, `test_mfg_consumption_v2.js`, `test_mfg_start_consumption.js` are the canary scripts for this area

### Shipment / Dispatch

- **Module:** `components/ShipmentModule.tsx`
- **POD uploads:** land in `uploads/{pod,einvoices,wht_certificates}/` (or `uploads/sandbox/<owner>/...`); file-serving is local-only, no CDN
- **Server:** `/api/v1/integrations/storage/upload` at `server.js:6390`; Google Drive upload at `server.js:6326`

### CRM

- **Module:** `components/CRMModule.tsx`
- **Add-customer modal:** `components/AddCustomerModal.tsx`
- **Customer merge:** `server.js:3167` `POST /api/v1/customers/merge`
- **Type:** `Customer` in `types.ts`

### Sourcing & Delivery Authorization (تسليمات / Taslemat)

- **Module:** `components/SourcingModule.tsx`
- **Role:** `sourcing` (mapped in `constants.tsx` and initialized via schema v9 migration in `server.js`).
- **Dashboard & Authorization:** Sourcing operators inspect orders and line items that have arrived in the Product Hub.
- **Dual Financial Intelligence:** Each order card displays (1) Order Financial Status (Gross Revenue, Amount Paid, Remaining Balance, Downpayment Coverage %) and (2) Overall Customer Financial Status (Invoiced, Collected, Balance, Prepayment Wallet).
- **Delivery Clearance:** Operators can authorize deliveries up to downpayment coverage ("Max Paid") or exercise manual discretion ("All in Hub") to bypass the suggested quantity, with explicit reason logging via `approve-dispatch-receipt`.

### Finance

- **Module:** `components/FinanceModule.tsx` (~349 KB — largest module in the codebase)
- **General Ledger Combobox (`GeneralLedgerView`):** "To Account" selection combines standard ledger accounts, system customers, and individual customer purchase orders (sorted descending from newest to oldest by date/timestamp).
- **Multi-Field Real-Time Search:** Search filters across account names, customer names, PO reference numbers, internal order numbers, and project names.
- **Automatic PO Payment Synchronization (`server.js`):** When an addition entry is saved with a target PO (`orderId` / `poNumber`), the server automatically appends a payment to `order.payments` and records an entry in `order.history`. `companyFinancials` and unified entry views exclude duplicate ledger payments to ensure double-entry precision.
- **Collapsible order cards** (default closed) + Expand All/Collapse All toolbar control — preserve this UX
- **Universal multi-query search** supports `project` / `non-project` keywords — preserve
- **Finance Stock Orders Tab (`stock_orders`):** Dedicated tab isolating internal stock orders from commercial customer receivables, billings, and wallets. Highlights Grand Total Stock Value, active lines, allocated vs remaining stock quantities, and per-line valuation breakdown.
- **Payment Receipt PDF Generation (`generateReceiptPDF`, `FinanceModule.tsx:641`):**
  - Generates high-fidelity PDF payment receipts on demand for any historical or newly recorded customer payment using `safeHtml2Canvas` + `jsPDF`.
  - Enforces `fontVariantLigatures: 'normal'` and bidirectional Arabic regex detection (`/[\u0600-\u06FF]/`) to ensure proper Arabic glyph shaping and correct RTL text alignment.
  - Exports cleanly formatted A4 PDF (`Receipt-${safeOrderNum}-${safeReceiptNum}.pdf`) with multi-page support, company rasterized logo, customer information, tax clearances, order balance, and previous payments history.
  - Direct "Generate Receipt" download button in the order payments history table and payment recording modal.
- **Decision Modals Stock Release Warnings:** Modals for Void Invoice, Reject Order, and Revert to Sourcing render clear advisories warning that received goods are released to free warehouse stock.
- **Blanket History Tab (`blanket_history`):** Dedicated monthly archive view grouping blanket orders by creation month (descending order) with search filtering and direct one-click download buttons for each order's latest uploaded cost sheet (`downloadCostSheetFile`).
- **Blanket vs. Non-Blanket Indicators:**
  - `showBlanketBadge` displays a teal **Blanket** badge only when the order is associated with a blanket contract (`blanketOrder || contractId || blanketContractId`) **and** Procurement has certified that "No RFP Needed" (`isOrderNoRfpNeeded(o)`).
  - Otherwise, displays a **Non-Blanket** badge with tooltip explaining whether it is a standard order or awaiting Procurement's No RFP Needed clearance.
- **Supplier AP PO Extension & Paid-Unreceived Tracking:** The Supplier AP tab tracks amended/extended supplier POs with a purple "Amended PO" badge (`po.isExtension`). If Finance recorded payments that exceed currently received warehouse quantities (`paidUnits > receivedQty`), the system computes and renders an indigo `paidUnreceivedQty` badge (e.g. `X units paid but unreceived`) and tracks total company `paidUnreceivedValue`. This provides immediate visibility into supplier prepayments awaiting fulfillment without distorting inventory or invoice liability.
- **Settle blanket order / financial request** action lives in the contracts table within this module
- **Type:** `LedgerEntry` in `types.ts`
- **Server:** generic `GET/POST/PUT /api/v1/ledger` (there is NO DELETE route: `deleteFromCollection` is not registered for any collection, a ledger row is never deleted); writes are role-gated, money fields are locked on PUT and every generic write is logged on the row (v1.0001249, R36 item P, see "Finance reports ... ledger protection"); supplier payments in `server.js` routes `POST /api/v1/supplierPayments`, `POST /api/v1/supplierRefunds` and `GET /api/v1/supplier-ledger/:supplierId` (route names, not line numbers: the lines move)
- **PDF export:** dashboard's executive snapshot (status distribution, critical margin alerts, customer/supplier summaries) is restricted to the `management` role; uses `jspdf`, lives in `App.tsx`.

### Government e-Invoice

- **Module:** `components/GovEInvoiceModule.tsx`
- **WHT certificates** also stored in `uploads/wht_certificates/`

### AI Assistant (strategic + OCR)

- **Module:** `components/AIAssistant.tsx`
- **Server proxy (OpenAI-compatible):** `server.js:6914` `POST /api/v1/ai-proxy/chat` — single point where browser calls go through
- **Multi-model fallback queue:** the OCR engine in `OrderManagement.tsx` and this module share the same queue; do not bypass with raw SDK calls
- **Sandbox context:** the assistant ingests `isSandbox` / `sandboxOwner` / `environmentName` automatically

### Settings / Data Maintenance

- **Module:** `components/DataMaintenance.tsx` (largest settings surface — thresholds, ledger accounts, encryption, backups, Turso cloud sync, help content, integrations, user management, sandbox admin)
- **Turso Database Cloud Sync:** UI toggle and configuration (`useTurso`, `tursoUrl`, `tursoAuthToken`) for write-through background sync to Turso cloud.
- **Integrations:** Google Drive OAuth routes at `server.js:6115-6390`; local storage at `server.js:6139-6189`
- **Backups:** full backup `server.js:5424` (streaming `.nxarchive` v2); users+groups `server.js:5694`; restore `server.js:5490`; full-restore `server.js:5563` (disk-based streaming extraction)
- **Settings persistence (encryption):** see "Sensitive data encryption" below

### Help Center

- **Module:** `components/HelpModule.tsx` (user-facing; displays `settings.helpLinks` + `settings.helpVideos` as clickable cards and YouTube embeds)
- **Admin editor:** inside `components/DataMaintenance.tsx` (admin-only) — add/edit/delete links and video URLs
- **Backed by:** `settings.helpLinks` + `settings.helpVideos`. Initialized empty by schema migration v2.

### Login & Auth

- **Module:** `components/Login.tsx` (300 ms debounced `/api/v1/auth/environments` lookup)
- **Server login:** `server.js:6045` `POST /api/v1/login` (4 branches: factory backdoor, live, self, shared)
- **Sandbox discovery cache:** `server.js:44` `discoveryCache = new Map()` (30 s TTL, 60 s sweeper)
- **Auth environments endpoint:** `server.js:5848`
- **App shell (login/logout/sandbox banner/router):** `App.tsx:1-120` (entry) — rest of file is the view router; the persistent sandbox banner lives around `App.tsx:807-835`

### Sandbox (v3.5.1) — entry-point summary

- **Multi-tenant middleware:** `server.js:2461` (sets `req.sandboxDbPath`, `req.sandboxOwner`, `req.roles` — once, before any route)
- **Admin check hard rule (`isAdminUser(req)`):** `server.js:730`. Live mode has `req.roles = []` by design (zero disk I/O); sandbox mode populates `req.roles` from the live-synced user. Handlers checking admin authorization MUST call `isAdminUser(req)`. Calling `req.roles.includes('admin')` directly will silently fail in live mode.
- **API key authentication (`x-api-key` or `Authorization: Bearer <key>`):** `server.js:2462` allows ERP Test Tool, machine clients, and third-party integrations to authenticate via API key. Inherits all live user roles. Calls are **strictly routed to the owner's personal sandbox by default**, unless explicitly created/toggled with `allowLive: true`.
- **API User Guide (`GET /api/v1/user-guide`):** `server.js` and `api_user_guide.js` provide complete, machine-readable (JSON) and downloadable Markdown REST documentation. Client helper: `dataService.get_user_guide()`.
- **`getDbPath` / `isSandbox` / `getDb` helpers:** `server.js:41-42`
- **Sync authoritative users:** `server.js:72`; sweeps all sandboxes on boot and on every user mutation
- **Migrations at startup:** `server.js:6959` `migrateAllSandboxesOnStartup()` (before `app.listen()`)
- **`app.listen`:** `server.js:7011` — wrap this in `if (require.main === module)` for Vercel compatibility (see "Deploying to Vercel" below)
- **`/api/v1/wipe` (live only):** `server.js:3238`
- **`/api/v1/sandbox/reset` (sandbox only):** `server.js:3246`
- **`/api/v1/sandbox/revert-login`:** `server.js:3262`
- **Admin sandbox list:** `server.js:5916`; client polling (`App.tsx`) is guarded by `currentUser.roles.includes('admin')` to avoid 403 Forbidden errors when non-admin users work in sandbox mode.
- **Admin switch-sandbox:** `server.js:5983`
- **Schema migration chain:** `server.js` `const migrations = [...]`; `CURRENT_SCHEMA_VERSION = 11` at `server.js:119`
- **Spec doc:** `C:\Users\moata\.local\share\kilo\plans\1786643099095-user-sandbox-plan.md` (Amendment v3.5.1 at the top)

### Shared utilities (used by both client and server)

- **Margin breach check:** `shared/margin.js` `isMarginBreach(cost, markupPct, minMargin)` — used by Order Management and server `dispatchAction`
- **Effective qty:** `utils.ts` `getItemEffectiveQty`
- **Status-time limits:** `utils.ts` `getStatusLimitHours(status, settings)`
- **Catalog match score:** `utils.ts` `calculateCatalogMatchScore` (Technical Review + Studying autocomplete)
- **`safeHtml2Canvas` (Tailwind CSS 4 & Arabic Ligatures Safe Wrapper):** `utils.ts` `safeHtml2Canvas(element, options)`. Sanitizes modern CSS color spaces (`oklch()`, `oklab()`, `lch()`, `lab()`, `color()`) by evaluating them onto an offscreen canvas to produce standard `rgba(...)` before `html2canvas` parses them (preventing render crashes under Tailwind CSS 4). Neutralizes `letter-spacing` on Arabic text (`/[\u0600-\u06FF]/`) to `0px` to prevent cursive Arabic ligatures from breaking apart during canvas rasterization. Used across `FinanceModule.tsx`, `ProcurementModule.tsx`, `ShipmentModule.tsx`, and `OrderDetailsModal.tsx`.

---

## Coding patterns (must follow)

1. **Module-per-feature.** One large file per business domain. Extract to `SortableTable` / `ModuleGate` / `DashboardCard` only when reused >1x.
2. **Data service abstraction.** All server calls go through `services/dataService.ts`. `getAuthHeaders()` adds `x-user` (always) and `x-sandbox-owner` (in sandboxes). The header drives tenancy; the URL does not. Mutations use generic dispatch `{ orderId, action, payload }`. **Server-side collection safety:** `addToCollection` in `server.js` initializes `db[col] = []` before pushing, so missing collections are created on the fly. `updateInCollection` treats `settings` and `modules` as upserts (encrypts `settings` via `encryptSettings` on creation).
3. **Quantity alteration.** When an item's qty is lowered post-creation, use `alteredQty` + `alterationComment`. Always compute revenue/fulfillment/BoM via `getItemEffectiveQty(item)`. Original `quantity` is never mutated. PO line items with `0`/blank qty are read-only `1`s via the same helper. `processedOrderInternal` does **not** write `quantity` back.
4. **Margin protection.** `NEGATIVE_MARGIN` is sticky. `isMarginBreach(cost, markupPct, minMargin)` lives in `shared/margin.js` (shared client/server). The `NEGATIVE_MARGIN` block fires only when component costs are actually identified (`totalCost > 0`) **and** markup is below the configured minimum. Newly logged POs with no costs stay in `LOGGED`. The status only exits when costs appear, the markup recovers, or components are removed — preventing silent auto-regression while costs are still unknown.
   - **Procurement-safe NEGATIVE_MARGIN recovery (critical rule):** When recovering from `NEGATIVE_MARGIN`, `evaluateMarginStatus` MUST check if any component is still in an active procurement state (`PENDING_OFFER`, `RFP_SENT`, `AWARDED`, `ORDERED`, `WAITING_CONTRACT_START`). If yes, the order must recover to `WAITING_SUPPLIERS` — **not** `TECHNICAL_REVIEW`. Returning to `TECHNICAL_REVIEW` silently hides the order from the Procurement module (which filters out `TECHNICAL_REVIEW` orders at `purchaseGroups` line 1304). The primary fix is in `evaluateMarginStatus` Priority 3 (`server.js:~383`); a secondary belt-and-suspenders guard is in `processOrderInternal` after the `evaluateMarginStatus` call (`server.js:~1737`). This applies to Non-Blanket TRADING and MANUFACTURING POs only (blanket orders are exempt from margin checks entirely at Priority 0).
5. **Modal action pattern.** User actions open a local modal with draft state → validate → call `dataService` → parent refresh via callback → modal cleans up.
6. **Status-driven workflow.** `OrderStatus` enum in `types.ts`. Server `dispatchAction` enforces valid transitions. Frontend renders by `order.status`, never derived flags.
7. **Role-based gating.** Every top-level module route checks `ModuleGate` against the user's role. The actual list of available roles and module mappings live in `db.json` (`settings.availableRoles`, `settings.roleMappings`); the frontend pulls them at runtime via API.
8. **Blanket Order Project Grouping & Cost Sheet Extraction (Procurement & Finance).**
   - Blanket orders sharing the same `projectName` are consolidated into a single unified project group card in both Procurement (`components/ProcurementModule.tsx`) and Finance Operations (`components/FinanceModule.tsx`).
   - In Finance (`'orders'` tab), blanket orders group at the position of the first sorted order among them, preserving table sorting order while consolidating project items.
   - The blanket card provides quick info for the latest order (`Customer PO #`, `Internal #`, `PO Date`), an expandable `Project Orders History (N)` dropdown subcard showing past orders with their respective calendar-month cost sheet download links, and cost sheet history chips filtered strictly to the current calendar month.
   - Outsourcing metrics dynamically extract Working Resources, Real Cost (`اجمالى <project>` / right-most cost column), and Total Invoice (`اجمالي الفاتورة` / `اجمالى الفاتورة` column) directly from the uploaded Excel cost sheets. Finance includes an interactive spreadsheet viewer modal for inspecting parsed sheets.
   - **Wallet Badges & Project Wallets View:**
     - The Finance Blanket Project card displays both a **Project Wallet** badge (project-specific balance for the customer) and a **Customer Wallet** badge (aggregate customer credit/debt balance).
     - Standard non-blanket orders in Finance (`renderOrderRowContent`) display a **Customer Wallet** badge in the context column.
     - Finance Operations provides a dedicated **Project Wallets** tab (`project_wallets`) mirroring Customer Wallets, aggregating per-project credit and debt across all customers with deep search, summary totals, and nested customer allocation tables (`GET /api/v1/project-wallets`).
   - **Strict Exclusion of Rejected Orders & Cost Sheets (`OrderStatus.REJECTED`):**
     - Rejected blanket orders and standard orders MUST NOT appear in any operational view (Procurement, Finance, Orders, Technical Review, Inventory, Shipment, Contracts, History, or Part History).
     - The **Management Dashboard Search** (`OrderReport.tsx` under `activeView === 'dashboard'`) is the **ONLY** view authorized to display and search rejected orders.
     - Rejected blanket orders are never counted in project groups, and all their linked cost sheets and history are strictly excluded from history chips and Project Orders History dropdowns. If all blanket orders for a project are rejected, the project card does not appear at all.
     - **Wallet Isolation:** Rejected orders never generate commitments, debts, or settlement adjustments. Projects that only have rejected orders are completely purged from `customer.walletBalances` and `GET /api/v1/project-wallets`.
9. **Internal Stock Orders & Stock Component Allocation.**
   - Internal stock orders (`customerName === 'internal stock'` or customer PO starting with `STOCK-`) represent internal warehouse inventory replenishment. They are strictly segregated from commercial customer revenues, billing SLAs, withholding tax, and customer/project wallets.
   - They are exempt from margin checks and `NEGATIVE_MARGIN` status auto-transitions.
   - When components are allocated to a customer order (`dataService.allocateStockComponent` / `allocate-stock-component`), the stock order tracks `allocatedQty`, decrements remaining quantity, marks `DEPLETED` on exhaustion (`<= 0.0001`), and reconciles via `reconcileInventory` and `reconcileStockAllocations`.
   - Remainder components (when requested quantity exceeds available stock) automatically generate standard procurement components in `PENDING_OFFER`.
10. **Automatic Stock Release on Order Lifecycle Events (`transferReceivedItemsToFreeStock`).**
    - Whenever an order is rolled back to `LOGGED`, rejected (`reject-order`), or has a supplier PO cancelled (`cancel-po` / `cancel-po-batch`) or reverted to award (`revert-po-to-award`), all received items (both components and Product Hub trading items) MUST be automatically transferred to General Component Stock in `db.inventory` with `RELEASED_TO_STOCK` audit logs.
    - Prevents orphaned reservations and phantom inventory locks. Resets `receivedQty = 0`, clears `inventoryItemId`. If the order was in factory/production (`WAITING_FACTORY`, `MANUFACTURING`, `READY_FOR_PRODUCTION`), automatically reverts order status to `WAITING_SUPPLIERS`.
11. **Binary File Uploads for Spreadsheets & Cost Sheets (Memory Safety).**
    - Never read large spreadsheets or document attachments as base64 data URLs in React components.
    - Upload binary `File` objects directly via `dataService.uploadCostSheet` (`POST /api/upload-cost-sheet` with `multipart/form-data`) saving to `uploads/cost_sheets/`. Store only the file relative path in `db.json`.
12. **Multi-Language (i18n), RTL Layouts, and Ligature-Safe PDF Generation.**
    - All user-facing strings must use `useLanguage()` and `t(...)` from `locales/translations.ts`.
    - Support bidirectional RTL layout dynamically (`dir={isAr ? 'rtl' : 'ltr'}`).
    - For PDF receipt generation involving Arabic text (`generateReceiptPDF`), enforce `fontVariantLigatures: 'normal'` and bidirectional regex detection (`/[\u0600-\u06FF]/`) to preserve proper Arabic glyph shaping and layout alignment.
13. **Server Tenancy & Admin Authentication (`isAdminUser(req)`).**
    - In Sandbox mode (`x-sandbox-owner` present), `req.roles` is populated from the live-synced user.
    - In Live mode (no header), `req.roles` is `[]` BY DESIGN for zero disk I/O.
    - Any admin check on the backend MUST use `isAdminUser(req)` instead of `(req.roles || []).includes('admin')`. Calling `req.roles.includes('admin')` in live mode will silently deny every live caller.

---

## Adding a new feature (canonical 7-step)

1. **Component:** `components/{Feature}Module.tsx` (or a `{Action}Modal.tsx` for actions).
2. **Types:** add interfaces to `types.ts`. Co-locate runtime helpers there if needed.
3. **Service:** add API methods to `services/dataService.ts`.
4. **Server:** add dispatch action cases / CRUD handlers to `server.js`. Register new collections in the `COLLECTIONS` registry.
5. **Constants:** register role mapping in `constants.tsx`.
6. **Database:** if the feature introduces new roles / settings, **add a migration** in `server.js` and bump `CURRENT_SCHEMA_VERSION` (see Hard rule §5). Do not hand-edit `db.json`. **`db.json` is the runtime authority** — if you skip this step the feature will not appear on a machine even though the code is correct.
7. **Router:** wire the component + `ModuleGate` into `App.tsx`.

---

## Conventions

- **Branch from `master`.** Conventional commit messages (`feat:` / `fix:` / `docs:` / `refactor:`).
- **Branch topology (AI work):** `origin/AI_Nexus` is the AI-development stream and is a *linear descendant* of `NexusVSC` - it branches off the current `NexusVSC` tip, so the two never diverge. Integrate it with `git merge --ff-only origin/AI_Nexus`: no conflicts, and the incoming commit keeps its original hash. **Do not cherry-pick a single `AI_Nexus` commit.** `server.js` drifts ~1,500 lines across the stream, so the patch context does not apply (verified: `git apply --3way` fails on both `constants.tsx` and `server.js`), and features like `lineStatus` / `costBasisQty` were introduced by *earlier* commits in the stream - a lone cherry-pick lands half-wired code.
- **TypeScript strict-ish** (`tsconfig.json` has `noEmit: true` + `allowImportingTsExtensions`). Run `npx tsc --noEmit` to typecheck (no script wired; use that command).
- **Path alias:** `@/foo` -> `./foo` (configured in both `vite.config.ts` and `tsconfig.json`).
- **i18n:** add keys to `locales/translations.ts`, never hardcode user-facing strings in a component if the codebase has them in the catalog.
- **Postman:** new API endpoints go in `.postman/` (collection) and `postman/` (workspace globals).
- **Tailwind 4:** config in `tailwind.config.js`, plugin in `postcss.config.js`. No `tailwind.config.js` directives — uses `@tailwindcss/postcss`.

---

## Build, Run, and Deploy Lifecycle

Two-step lifecycle — Step 1 and Step 2 are intentionally separate. Do not commit and push without explicit user instruction.

### Step 1: Rebuild and restart (local / staging)

Trigger phrase: "rebuild" / "rebuild and restart". Runs only this sequence — does not commit or push.

1. **Advance the version:** open `constants.tsx`, find `export const APP_VERSION = 'X.XXXXXX';`, increment by `0.000001`, save. (See "Application versioning" below for the rule.)
2. **Install deps:** `npm ci`
3. **Build:** `npm run build` → `dist/`
4. **Restart the app on port 5005:** find the PID bound to 5005, kill only that one, start `node server.js`.

> ⚠️ **Windows restart rule — never wildcard-kill node.** Other apps on ports 3005 / 3006 / 4005 may also be using node. Always:

```powershell
# Mavis / MiniMax Code agent — use WMI Terminate, NOT Stop-Process.
# See "Restarting the app — Mavis / MiniMax Code agent note" below for why.
Get-NetTCPConnection -LocalPort 5005              # find the PID
$proc = Get-CimInstance Win32_Process -Filter "ProcessId=<pid>"
Invoke-CimMethod -InputObject $proc -MethodName Terminate   # kill via WMI
# then start a new instance in a non-elevated shell:
#   cd "C:\Users\moata\Documents\antigravity\sharp-rutherford"; node server.js
```

Local URL: `http://localhost:5005`.

### Step 2: Commit and push (separate, on explicit request only)

Trigger phrase: "commit and push" / "push it". Never auto-triggered.

```bash
git add .
git commit -m "..."
git push origin <branch>
```

---

## Restarting the app — Mavis / MiniMax Code agent note

> **Applies to Mavis / MiniMax Code only.** This section is for any Mavis (MiniMax Code) session that needs to restart the running `node server.js` on port 5005. If you arrived here from **Antigravity**, this section is **not** for you — Antigravity's process-management path does not have the restriction described below and can use `Stop-Process -Id <pid> -Force` directly. Read it only so you understand the Mavis-side workaround, then proceed with whichever kill path your environment actually requires.

### The problem

When this `node server.js` was started by **Mavis / MiniMax Code** (or by VS Code's `language_server.exe`, or by any elevated parent process), the resulting `node.exe` inherits a restricted DACL on its process handle. From a normal Mavis-spawned PowerShell — even one where `whoami` shows the same user — the following all fail with **"Access is denied"**:

- `Stop-Process -Id <pid> -Force`
- `taskkill /F /PID <pid>`
- `Get-Process -Id <pid> | Stop-Process -Force`
- `Get-Process -Id <pid> | ForEach-Object { $_.Kill() }` (uses `TerminateProcess` under the hood — same DACL check)
- A scheduled task registered as `SYSTEM` with `RunLevel=Highest` running `taskkill /F`
- `Start-Process powershell -Verb RunAs` (triggers UAC; the agent cannot auto-click the consent prompt)
- `wmic process where ProcessId=<pid> call terminate` (`wmic` is not on PATH on Windows 11)

This is **not** a missing-elevation problem. The shell appears non-elevated because the IDE/agent's parent process tree is running with a restricted token, and the agent shell inherits that restriction.

### The path that works

**WMI `Win32_Process.Terminate()` via `Invoke-CimMethod`** — goes through the WMI service (which runs as SYSTEM in a different session) and bypasses the per-process DACL check.

```powershell
# 1. Find the PID on port 5005
$pid5005 = (Get-NetTCPConnection -LocalPort 5005 -ErrorAction SilentlyContinue |
            Where-Object OwningProcess -ne 0).OwningProcess | Select-Object -First 1

# 2. Kill it via WMI (returns ReturnValue=0 on success)
$proc = Get-CimInstance -ClassName Win32_Process -Filter "ProcessId=$pid5005"
Invoke-CimMethod -InputObject $proc -MethodName Terminate

# 3. Start a new node server.js in a non-elevated shell
#    (do this from a regular PowerShell, NOT from this agent shell)
Set-Location "C:\Users\moata\Documents\antigravity\sharp-rutherford"
Start-Process node -ArgumentList "server.js" -WorkingDirectory (Get-Location) -WindowStyle Hidden
```

### Verify the kill actually took effect

After the WMI `Terminate` returns 0, the kernel recycles the PID almost immediately. If you query `Get-NetTCPConnection -LocalPort 5005` right away and see a PID, that may be a **recycled PID holding the same number**, not your old process. Verify with:

```powershell
$test = Get-Process -Id $pid5005 -ErrorAction SilentlyContinue
if (-not $test) { "old PID $pid5005 is gone — kernel recycled the number" }
$realPid = (Get-NetTCPConnection -LocalPort 5005).OwningProcess
"actual new PID: $realPid  started: $((Get-Process -Id $realPid).StartTime)"
```

### Detect the restriction without burning tokens on failed kills

```powershell
Add-Type @"
using System; using System.Runtime.InteropServices;
public class P { [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(uint a, bool i, uint p); }
"@
$h = [P]::OpenProcess(0x001F0FFF, $false, $pid5005)   # PROCESS_ALL_ACCESS
if ($h -eq 0) {
    "restricted DACL — use WMI Terminate path"
} else {
    "normal DACL — Stop-Process -Id $pid5005 -Force will work"
}
```

### Why Antigravity doesn't have this issue

Antigravity's runtime spawns the `node server.js` under a different process tree whose security descriptor allows the agent shell to open the child with `PROCESS_ALL_ACCESS`. Antigravity's `Stop-Process -Id <pid> -Force` works directly. **Do not** conclude from the Mavis workaround that there is a bug in your machine or in Node — the restriction is purely a Windows token-inheritance artifact of the Mavis/MiniMax Code parent process.

### Long-term fix (optional)

If you want the agent to fully control its own server restarts without this dance, the cleanest options are:

- **Use `pm2` or `nodemon`** instead of bare `node server.js`. Both can be told to reload via `pm2 reload nexus` / `rs nodemon`, and `pm2 kill` does not go through the same DACL check.
- **Wrap as a Windows Service** with `nssm` or `node-windows`. The agent can `Stop-Service nexuserp` / `Start-Service nexuserp` from PowerShell without DACL issues.
- **Run `node server.js` outside the IDE process tree** (e.g., from a `cmd.exe` started via `schtasks /create /sc once`). The resulting `node.exe` won't inherit the IDE's restricted token.

None of these are required for the app to work — they're quality-of-life improvements that remove the WMI Terminate dance from the rebuild flow.

---

## Application versioning

- **`APP_VERSION` is defined in `constants.tsx`** (string format).
- Current base version: `1.0001099`.
- **Increment by `0.000001` per update** — every rebuild, no exceptions.
- Displayed at the bottom of every page in small font via `components/VersionFooter.tsx`.

---

## DB & data persistence

### `db.json` is machine-local

`db.json` contains all live data: users, user groups, settings, orders, customers, uploaded file references. It is already in `.gitignore` and **must never be committed**. If accidentally tracked:

```bash
git rm --cached db.json
git commit -m "Remove db.json from version control"
```

### How new environments are bootstrapped

When the server starts and `db.json` is missing:

1. It first checks for `db.json.local.bak` (a safety copy created on every start).
2. If no backup exists, it copies `db.stub.json` as the initial database.

### Safe update workflow for production

When pulling a new update on a production or staging machine:

1. Ensure `db.json` is not overwritten by the pull (it is `.gitignored`).
2. **Settings and roles are not automatically migrated.** If the update introduces a new role (e.g., `suppliers`), an admin must update settings via the UI (Settings → Roles), or run a data migration script if provided.
3. `db.stub.json` is the template for fresh installations. It should remain minimal and not contain any production data.

### Cloud deployments & persistent volumes (e.g., Render)

In ephemeral hosting environments (Render, Docker containers), the local disk is wiped on every deploy/restart. To prevent data loss:

1. **Option A: Turso Cloud Database Sync (Recommended for ephemeral cloud):**
   - Configure **Turso Sync** in System Core Control → Settings (`useTurso`, `tursoUrl`, `tursoAuthToken`).
   - The backend runs a write-through background sync (`pushToTursoAsync`) to a remote Turso (libSQL) database on every write, and automatically restores latest state on startup (`pullFromTursoOnStartup`).
   - Requires zero local disk persistence across container restarts.
   - On Render switch it on with the `TURSO_ENABLED` env var (see **Render persistence guard** below): the Settings switch lives inside `db.json`, so an empty disk can never turn it on by itself.
2. **Option B: Persistent disk volume:**
   - Mount a persistent volume (e.g. at `/data`) in your cloud provider's console.
   - Set environment variables:
     - `DB_PATH=/data/db.json` (live DB)
     - `UPLOADS_PATH=/data/uploads` (uploaded files, logos)

### Render.com & Cloud Container Memory Optimization (512 MB Free / Starter Tier)

Render standard starter/free web services are constrained to a strict 512 MB memory limit (cgroups). Exceeding this boundary triggers immediate Linux Kernel OOM (exit code 137). Four co-dependent architectural safeguards guarantee the app stays within memory budget at both build time and runtime:

1. **V8 Heap Capping (`--max-old-space-size=450`):**
   - Configured in `render.yaml` (`NODE_OPTIONS: --max-old-space-size=450`) and `package.json` (`node --max-old-space-size=450 server.js`).
   - Prevents the Node.js V8 runtime from delaying garbage collection until it surpasses the 512 MB OS threshold.
2. **Vite / Rollup Code Splitting (`manualChunks`):**
   - Configured in `vite.config.ts` under `build.rollupOptions.output.manualChunks`.
   - Divides heavy third-party vendor modules into isolated chunks (`pdf-vendor` [html2canvas, jspdf, pdfjs-dist], `xlsx-vendor` [xlsx], `diagram-vendor` [mermaid], and `react-vendor` [react, lucide-react]).
   - Prevents Rollup from allocating single massive ASTs during build, dropping peak build memory by >40% and eliminating monolithic 4MB+ index bundles.
3. **Dynamic Asynchronous Imports for Heavy Runtimes:**
   - `html2canvas` is dynamically imported on demand inside `utils.ts:safeHtml2Canvas`.
   - `jsPDF` is dynamically imported on demand in `FinanceModule.tsx` and `App.tsx` during actual export actions.
   - Eliminates heavy PDF/canvas modules from the initial page load graph.
4. **Physical Storage & XLSX Workbook Cache for Spreadsheets:**
   - Spreadsheet uploads are stored on disk under `uploads/cost_sheets/` (never embedded as base64 in `db.json`).
   - `server.js:getCostSheetWorkbook` reuses the parsed workbook instance across metric extractions and block lookups, eliminating redundant multi-megabyte XML/ZIP parsing.
   - Schema migration v10 purges any legacy base64 strings into physical files.

### `db.stub.json` template

`db.stub.json` should only contain the empty structure for a fresh database. Do not add production data, users, or custom settings to it.

---

## Render persistence guard (v1.0001200)

Why: on Render the disk is ephemeral and `db.json` is gitignored, so every deploy/restart booted from `db.stub.json` (0 records). The Turso switch (`settings[0].useTurso`) is stored *inside* the data it should restore, so an empty boot never asked Turso, and any later write replaced the whole remote row with no guard. Code: `server.js`, block `PERSISTENCE GUARD (v1.0001200)` (`resolveTursoConfig`, `hydrateLiveFromTurso`, `schedulePush`/`pushOnce`, `findShrink`, `writeDb`, `persistenceHealth`), boot block at the end of the file.

### What to set in Render (names only; values in the dashboard, never in git)

| Env var | Value | Notes |
|---|---|---|
| `TURSO_ENABLED` | `1` | Turns Turso on at boot, independent of `db.json`. `0` forces it off. Unset = old behaviour (Settings switch). |
| `TURSO_DATABASE_URL` | the `libsql://...` URL | `TURSO_URL` is read as a fallback. |
| `TURSO_AUTH_TOKEN` | Turso token | Secret (`sync: false`). `TURSO_TOKEN` / `TURSO_TOKEN_FILE` also work. |
| `DB_PATH`, `UPLOADS_PATH` | `/var/data/db.json`, `/var/data/uploads` | On the persistent disk from `render.yaml` (`disk:` block, mount `/var/data`, paid instance type). |
| `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `DROPBOX_REFRESH_TOKEN` | Dropbox app creds | Uploaded files only; the database JSON is never in Dropbox. |
| optional: `TURSO_MIN_RECORDS` (1), `TURSO_SHRINK_MAX_PCT` (20), `TURSO_SHRINK_MIN_DROP` (3), `TURSO_SNAPSHOT_KEEP` (10), `TURSO_HYDRATE_RETRY_SEC` (60) | defaults in brackets | Guard tuning. |

With env on, the env URL/token win over any URL/token inside the restored data. The Settings switch in the UI cannot turn Turso off while `TURSO_ENABLED=1`.

### Rules the server follows

1. **Hydrate first.** `pullFromTursoOnStartup` (`hydrateLiveFromTurso`) runs before the startup repairs and before `app.listen`. The remote row `live` replaces the local file when it has at least as many orders (or the local copy is empty); a local copy with more orders (persistent disk) is kept and pushed up; a missing remote row is seeded from a non-empty local copy.
2. **Read-only instead of empty.** Hydrate error, env on without URL/token, a remote below `TURSO_MIN_RECORDS`, no remote row and no local data, or a revision conflict -> `readOnly`: every non-GET `/api/*` call answers **503 `READ_ONLY`** (login, `/api/v1/restore`, `/api/v1/full-restore` and `/api/v1/admin/persistence/*` stay open), live `writeDb` returns false, nothing is pushed. The hydrate is retried every `TURSO_HYDRATE_RETRY_SEC`; an admin can retry at once with `POST /api/v1/admin/persistence/retry-hydrate`. A brand-new empty Turso: restore a backup (forced, below) or start once with `TURSO_MIN_RECORDS=0`.
3. **Never shrink the remote.** A live write (and its push) is refused and logged (`[Persistence] Live write REFUSED` / `Turso push REFUSED`, `guard.lastRefusal` in health) when orders, users, customers, suppliers or supplierPayments drop by at least `TURSO_SHRINK_MIN_DROP` rows and by more than `TURSO_SHRINK_MAX_PCT` % (or to 0), or the whole DB becomes empty, against the last known remote copy. Restores and `/api/v1/wipe` are forced (explicit admin actions) and skip this check.
4. **Snapshots, revisions, order.** Before row `live` is replaced it is copied to `live.<ISO-timestamp>`; the newest `TURSO_SNAPSHOT_KEEP` are kept. Column `revision` (added with `ALTER TABLE`, additive) grows by 1 per push, and a push only lands when the remote revision is still the one this process read; otherwise conflict -> read-only -> re-hydrate (remote wins). Pushes run one at a time per target; queued writes coalesce to the newest state.
5. **Restores wait for the push.** `/api/v1/restore` and `/api/v1/full-restore` (live) await the push and return `push: { ok, revision, snapshot | error }` and `readOnly`. When Turso is on by env the restored data is pushed even if the backup has no Turso settings. A failed push keeps the restored data locally, stays read-only and pushes it (forced) on the next retry.
6. **Health.** `GET /api/health` (no auth, also the Render `healthCheckPath`) returns `status` (`ok` / `degraded` / `read-only`), `appVersion`, `dbSchemaVersion`, `dataSource` (`turso` / `local` / `stub` / `restore`), `counts`, `readOnly` + reason, `turso.enabled`/`enabledBy`/`remoteRevision`/`hydrate`/`lastPush`, `guard`. It never contains URLs, tokens or paths. The boot log prints the same as one `[Persistence] ...` line.

### How to verify after a deploy

1. `curl -s https://<service>/api/health` -> `dataSource: "turso"`, `turso.enabled: true`, `turso.enabledBy: "env"`, `readOnly: false`, `counts.orders` as expected.
2. Render logs at boot: `[Turso] Cloud Sync enabled (by env)`, `[Turso] Live database successfully restored from cloud (N orders, revision R)`, `[Persistence] v... source=turso ...`.
3. Change one record, then health `turso.lastPush.ok: true` and a higher `remoteRevision`. In Turso: `SELECT id, revision, updated_at FROM nexus_state WHERE id LIKE 'live%' ORDER BY id;`.
4. Roll back by hand from a snapshot (Turso shell): `UPDATE nexus_state SET json_data=(SELECT json_data FROM nexus_state WHERE id='live.<ts>'), revision=revision+1 WHERE id='live';` then restart the service (it re-hydrates).

### Failure modes

| Symptom | Cause | Action |
|---|---|---|
| health `readOnly: true`, reason `Turso hydrate failed ...` | Turso unreachable / wrong token | Fix env; the server retries by itself. |
| reason `TURSO_ENABLED is set but the Turso URL or token is missing` | env incomplete | Set `TURSO_DATABASE_URL` + `TURSO_AUTH_TOKEN`. |
| reason `no live row in Turso and no local data` | new empty Turso DB | Restore a backup (pushed, forced) or boot once with `TURSO_MIN_RECORDS=0`. |
| reason `Turso conflict ...` | another instance (old one during a deploy) wrote | Automatic re-hydrate, remote wins; local writes since the last push are lost. A disk (single instance) avoids overlapping instances. |
| writes answer 500 and log `Live write REFUSED` | local state would wipe/shrink the remote | Check why the local copy is small (lost disk?); restore if the shrink is wanted. |
| status `degraded` | last push failed | See `turso.lastPush.error`; the next write retries. |

Sandbox DB files (`db.sandbox.*.json`) still live next to `server.js`, not on the disk: they come back from Turso rows `sandbox.<owner>` only when the local file is missing, with no guard or snapshot (sandboxes are test data).

---

## Strict remote mode (v1.0001201)

Why: on Render (v1.0001200, health right after a deploy) Turso showed `enabledBy: "settings"` and `hydrate {ok: null, remoteFound: null}`, `dataSource: "restore"`, `guard.refusedWrites: 9` (`Live write: orders 61 -> 0`). **Root cause:** no `TURSO_ENABLED` env on the service, so the boot hydrate asked the Settings switch; the disk was empty, `db.stub.json` has no settings, so Turso was *off* at hydrate time and the remote row was never read (`ok: null` = skipped, not failed). The browser then seeded the `INITIAL_CONFIG` settings (with `useTurso: true` and the URL/token), which switched Turso on *after* the hydrate; every following write tried to push the empty state, and the shrink guard refused it (61 orders kept safe), until the user restored a backup. The user's demand: the Render app uses Turso (database) and Dropbox (uploaded files) as soon as it is deployed, with **no** fallback to a local db or local uploads.

Code: `server.js`, blocks `STRICT REMOTE MODE (v1.0001201)` (switch, `INITIAL_REMOTE_DEFAULTS`), `resolveTursoConfig` (strict branch), `hydrateLiveFromTurso`, `runPushQueue`, `settleForcedLivePush`, the `STRICT_NOT_LOADED` middleware, `STRICT DROPBOX (v1.0001201)` (`storeUploadInDropbox`, `strictUploadGate`, `finishUpload`, `checkDropboxRemote`, `dropboxHealth`), `getDropboxConfig` (strict branch), the `/uploads` route, `persistBase64CostSheet`; UI `components/DataMaintenance.tsx` (switches).

### Switch

| `STRICT_REMOTE` | Result |
|---|---|
| `1` / `true` | strict on |
| `0` / `false` | strict off (old behaviour, v1.0001200 rules) |
| unset | **on when the `RENDER` env var is set** (Render sets it on every service), else off |

`NODE_ENV=production` alone does **not** switch it on: the local test container `nexuserp` runs with `NODE_ENV=production` and must keep Turso/Dropbox off. Local sandbox/test runs: leave `RENDER` unset (or set `STRICT_REMOTE=0` explicitly). `render.yaml` lists `STRICT_REMOTE: "1"`; it only applies when the service is managed by the Blueprint, the `RENDER` default covers a dashboard-managed service.

### Rules in strict mode

1. **Turso always on.** The Settings switch and `TURSO_ENABLED=0` cannot turn it off (`turso.enabledBy: "strict"`). URL: `TURSO_DATABASE_URL` / `TURSO_URL`, then the stored settings, then `INITIAL_CONFIG.settings.tursoUrl` (constants.tsx). Token: `TURSO_AUTH_TOKEN` / `TURSO_TOKEN` / `TURSO_TOKEN_FILE`, then the stored settings, then `INITIAL_CONFIG.settings.tursoAuthToken`. The constants values are read once at boot from `constants.tsx`, never logged or exposed. So an empty disk with no env reads the remote row `live` before `app.listen`.
2. **Remote wins.** At hydrate the `live` row always replaces the local file (a differing local copy is kept once as `db.json.pre-hydrate.bak`). A local copy is never pushed up as the source: no remote row -> read-only (`strict mode: no live row in Turso ...`), except `TURSO_MIN_RECORDS=0` with an empty local copy (deliberate empty start). A brand-new Turso is filled by a restore (forced push).
3. **Not loaded = not served.** Until the live data was loaded from Turso (or a forced restore push was confirmed) in this process, every `/api/*` call answers **503 `STRICT_NOT_LOADED`**, GETs included. Open: `/api/health`, login/logout/auth, `/api/v1/restore`, `/api/v1/full-restore`, `/api/v1/admin/persistence/*`, `/api/v1/integrations/{turso,dropbox}/status`.
4. **Read-only on any Turso problem.** URL/token not resolvable, hydrate error, remote below `TURSO_MIN_RECORDS`, conflict: read-only (writes 503 `READ_ONLY`) with the reason, as in v1.0001200 (never the legacy local-only path). New: a failed normal live push also switches to read-only (`pendingPush`); the retry pushes the local cache revision-checked (no data lost when nobody else wrote); a conflict or shrink refusal drops it and the remote wins. A restore/wipe counts as stored only with a confirmed push (`push.ok === true`).
5. **Uploads only via Dropbox.** Dropbox is always on (`enabled: true`); credentials: stored settings, then `DROPBOX_APP_KEY` / `DROPBOX_APP_SECRET` / `DROPBOX_REFRESH_TOKEN` (and `DROPBOX_FOLDER_PATH`), then `INITIAL_CONFIG.settings.dropboxConfig`. Not configured -> the upload routes answer **503 `DROPBOX_REQUIRED`** before anything is written. Configured -> the file is uploaded to Dropbox and the answer waits for it; a failed upload deletes the local file and answers **503 `DROPBOX_UPLOAD_FAILED`** with the reason. Applies to `/api/upload-pod`, `-einvoice`, `-wht-certificate`, `-cost-sheet`, `-supplier-receipt`, and the base64 cost sheet of the dispatch action `upload-cost-sheet` (503 + `code`). A full restore waits for the Dropbox copy of the restored uploads and reports `dropbox: {count, errors, localOnlyFiles}`.
6. **Serving files.** `/uploads/...` serves a local file only as the cache of a file known to be in Dropbox (folder scan, confirmed upload or download); otherwise it downloads from Dropbox (and caches). A file that exists only locally answers **503 `LOCAL_ONLY_FILE`** (admin: Dropbox *sync-all*).
7. **Dropbox check.** At boot (background, never blocks the start) and every `DROPBOX_CHECK_SEC` (default 300 s) the server lists the Dropbox folder: `reachable`, known files and `localOnlyFiles` (local upload files not in Dropbox).

### Health (`GET /api/health`) additions

`strict: {on, by, remoteLoaded, pendingPush}` and `dropbox: {strict, enabled, configured, reachable, lastCheck, lastUpload {at, ok, error}, uploadsOk, uploadsFailed, uploadsRefused, localOnlyFiles, localOnlyCheckedAt}`. No URLs, tokens, keys or paths. In strict mode `status` is `degraded` while Dropbox is not configured/unreachable or the data is not loaded. `/api/v1/integrations/turso/status` and `/dropbox/status` carry `strict`; the Settings switches then show **forced on (strict)** and are disabled.

### Legacy path fix (non-strict)

If the boot hydrate ran with Turso off (`hydrate.skippedRemote: true`) and Turso is switched on later (Settings / browser bootstrap), the first live push is not sent: the server first runs the hydrate (`turso-switched-on`), so the remote row wins over an empty local copy instead of 9 refused shrinking writes.

### Render checklist (names only)

`STRICT_REMOTE=1` (or rely on `RENDER`), `TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN` (recommended over the constants defaults), `DROPBOX_APP_KEY`, `DROPBOX_APP_SECRET`, `DROPBOX_REFRESH_TOKEN`, optional `DROPBOX_FOLDER_PATH`, `DROPBOX_CHECK_SEC`, and the guard tuning of v1.0001200. After a deploy: health `strict.on: true`, `strict.remoteLoaded: true`, `turso.enabledBy: "strict"`, `turso.hydrate.ok: true`, `remoteFound: true`, `counts.orders` as in Turso, `readOnly: false`, `dropbox.configured: true`, `dropbox.reachable: true`, `dropbox.localOnlyFiles: 0`.

---

## Finance initial balances, balances & stock value, dashboard (v1.0001202, round 2 v1.0001203, round 3 v1.0001204, round 4 v1.0001205, round 5 v1.0001206, round 6 v1.0001207, round 7 v1.0001208, round 8 v1.0001209, round 9 v1.0001210, round 10 v1.0001211, round 11 v1.0001212, R34)

User order 2026-11-08. Code: `server.js` section "R34 ... FINANCE INITIAL BALANCES" (before the `COLLECTIONS` routes), `shared/stockValue.js`, `components/FinanceBalances.tsx`, tabs wired in `components/FinanceModule.tsx`, dashboard cards in `App.tsx`, client calls in `services/dataService.ts`.

- **Account registry** `computeFinanceAccounts(db)`: every account the finance ledger uses, with the app's own balance plus the opening deltas. Keys: `BANK` (same formula as the Ledger tab cash figure), `TAX_VAT` (same net VAT formula as the Ledger tab), `TAX_WHT` (flow of `Tax Authority / Withholding`), per customer `CUST_SELF:<id>` (general wallet bucket), `CUST_PROJECT:<id>:<project>` (project general wallet = stored bucket), `PO:<orderId>` (PO wallet, `computeOrderWallet`), `AR:<id>` (receivable), per supplier `SUP_GEN:<id>` (unallocated advances) and `AP:<id>` (payable), and `LEDGER:<name>` for the configured ledger accounts plus every other label used in ledger entries (money in - money out).
- **Opening balance** = ledger entry `type: 'OPENING'`, `category: 'Opening Balance'`, signed whole-unit `amount` (delta), `accountKey`, `account`, `reason`, `user`, `date`, `oldBalance`, `newBalance`, `fromAccount: 'Opening Balance Equity'`. It is ADDED to the current balance, never overwrites. `openingSumFor(ledger, key)` adds it in `computeOrderWallet`, `computeCustomerWallet` (PO deltas into the project bucket), `computeReceivables` (per customer, `openingBalance`), `computePayables` (per supplier, `openingBalance`), the supplier general wallet and the registry. Customer Self / project general deltas are ALSO added to the stored `customer.walletBalances` bucket so refunds, transfers and pay-from-wallet see them. Without OPENING entries every figure is unchanged.
- **Two steps (double confirmation):** `POST /api/v1/finance/opening-balances/review {accountKey, amount, reason}` validates (finance role only, whole non-zero number, reason >= 3 chars, known account), writes nothing and returns old / delta / new balance plus a one-time token (10 min, bound to user and sandbox). `POST /api/v1/finance/opening-balances/confirm {reviewToken, confirm: true}` writes; refused when confirm is not true, the token is unknown / used / expired / of another user, or the balance changed since the review (409). Direct `POST /api/v1/ledger` with type OPENING or category 'Opening Balance' and any `PUT` of an opening entry are refused (403): corrections are new reverse deltas.
- **Roles:** entry = `finance` only (admin/management without finance are refused). Read (`GET /api/v1/finance/position`, `GET /api/v1/finance/opening-balances`) = finance, management, admin. Roles come from `req.roles`, or the live user record of `x-user` when the request carries no key.
- **Stock value** `computeStockValue(inventory, orders)` (`shared/stockValue.js`), valued AT COST (round 3; the categories follow the Inventory module, the valuation does not use its selling-price rules): components `quantityInStock x lastCost`, products `qty x` unit cost (real cost, else component cost per unit, else price per unit; round 2). Categories: finished products currently in the product hub (`hubReceivedQty - dispatchedQty`), components reserved for customer POs, free stock (not tied to a PO), trading goods, in transit for POs (`ORDERED`, not received), in transit ordered for stock (`ORDERED_FOR_STOCK`). Total on hand = first four; in transit shown apart.
- **UI:** Finance tab "Initial Balances" (account list with group filter + search, table on md+, stacked cards on phones, entry dialog step 1 of 2 -> review step 2 of 2 -> confirm, audit history) and tab "Balances & Stock Value" (summary tiles, stock categories with item lines, all account balances). Dashboard: `DashboardFinanceCards` ("Account Balances", "Stock Value", built with `DashboardCard`), hidden for roles without read access. Ledger tab: OPENING badge, opening entries not counted in Total additions / costs, bank openings in "Cash in Bank", "Opening Balance Equity" line (bank openings - customer wallet openings) keeps the equation balanced.
- **Round 2 (v1.0001203, validator defects D1-D6, M1-M4):**
  - **Cash / Bank (D1)** is ONE shared formula, `shared/cashBank.js` `computeCashBank(orders, ledger, supplierPayments)`, used by the server (`finCashBankBase`) and the Ledger tab: customer cash paid on POs (payments flagged `transfer` and the wallet part of a pay-from-wallet, ledger TRANSFER with `orderId` + `receiptNumber`, are no cash; a cancelled PO's paid cash still counts until voided or refunded) + customer advances (`adv_cust_*`) - customer refunds (REFUND; the REFUND of a voided cancelled-PO payment, `voidOfPayment`, is not taken twice) + manual additions (no PO, no advance, no supplier refund) - supplier payments (not `isOpening`) - manual costs, plus BANK openings.
  - **Stock value (D2, D3):** product-hub units of a TRADING line that are warehouse-backed (`viaWarehouse` received - consumed, or `source: 'STOCK'` allocated - consumed) are not counted again in the hub (they are inventory until delivered). Finished products are valued at COST: `realCost` per unit, else component cost per unit, the price per unit only as the last fallback (supervisor ruling 2026-11-08).
  - **Supplier general wallet opening (D4)** is stored as a supplier advance `supplierPayments` record (`isOpening: true`, `amount` = delta, `unallocatedAdvance` = delta, `autoCover` when positive, `openingLedgerId`; the OPENING entry carries `supplierPaymentId`). Allocate, the automatic cover of the supplier's later issued POs (ruling 2026-10-22) and supplier refunds use it; it is no cash, is not deducted from a single customer's general wallet and is hidden from the ledger tab's supplier-payment rows.
  - **Internal labels (D5)** `Customer Deposit`, `Customer X / Withholding held by customer`, unresolved `Customer X / Self|Project|PO` and `Supplier X / Advance`, and `Tax Authority` (part of the Net VAT liability) are not listed as other ledger accounts.
  - **Ledger tab totals (M1):** AR, AP, VAT, withholding and supplier-wallet openings are in the totals (assets: bank, AR, supplier wallets still unallocated; liabilities: AP, VAT, withholding line, customer wallets); "Opening Balance Equity" = asset openings - liability openings, so the equation stays balanced. Other-ledger-account openings are not part of the equation.
  - **Amount input (M2):** only a JSON number or a plain decimal string (`^[+-]?\d+(\.\d+)?$`); booleans, arrays, objects, hex, exponents, `Infinity` are refused ('Refused: amount must be a number').
  - **AR opening (M3)** is keyed by customer ID (`AR:<id>`), the current customer name is looked up (a rename keeps it; `byCustomer[].customerId`). `GET /api/v1/ar?projectName=` leaves customer-level openings out of the project total and returns `openingExcluded` and `openingNote`.
  - **PO wallet hint (M4)** under the PO row/card and in the dialog: a PO wallet opening does not reduce the PO receivable (use the customer's Accounts receivable account); the supplier general wallet row explains the auto-cover.
- **Round 3 (v1.0001204, validator 2 items 1-8):**
  - **Cash / Bank in foreign currency (1):** `computeCashBank` counts order cash payments x the order rate (`cash * fx - walletPartLE`; the wallet part is the L.E. ledger TRANSFER). Pay-from-wallet on a foreign-currency PO takes `amount x rate` L.E. from the wallet (at most what the wallet holds).
  - **Manual ADDITION naming a PO (2):** the generic `POST /api/v1/ledger` ADDITION that matches an order by `poNumber` (internal number or customer reference) is stored with that `orderId` and becomes the order payment (`payment.ledgerEntryId`); `computeCashBank` also skips ADDITIONs referenced by a `ledgerEntryId`, so the money is counted once.
  - **Wallet total in sync (3):** refund and void-from-wallet lower `customer.walletBalance` with the bucket; pay-from-wallet uses the stored buckets (sum of positive buckets) and takes the amount from the buckets in order until covered.
  - **Supplier refund (4):** `POST /api/v1/supplierRefunds` lowers the supplier's unallocated advances it returns (`supplierPaymentId` first, else oldest first; `refunded` on the advance, `refundOf` and `openingRefund` on the refund record); only the part above all advances stays as a negative `unallocatedAdvance` on the refund record. `autoCoverFromExcess` never covers more than the supplier's NET unallocated money (also for refunds recorded before round 3). A refunded opening advance is opening money: no customer-wallet effect.
  - **Ledger tab (5, 6):** AR and AP come from `shared/arap.js` (`computeReceivables`, `computePayables`: the server code moved there unchanged, one implementation for /ar, /ap, Initial Balances and the Ledger tab; orders of the 'Internal Stock' customer are no receivable). Balance sheet: Assets = Cash / Bank + AR + supplier general wallets (sum of `unallocatedAdvance`) + WIP + withholding kept by customers (invoiced WHT orders) + stock bought on stock POs; Liabilities = AP + customer wallets outside POs (`storedWalletBalance` = stored general / project buckets, + PO wallet openings) + open orders not invoiced yet (received + still due) + net VAT + withholding opening + realized profit + other ledger entries (manual additions - non-tax manual costs) + costs without a supplier payable (component cost not on an issued PO or from stock) + opening balance equity. Exact for L.E. orders; foreign-currency invoiced orders keep the legacy unconverted revenue / VAT. Supplier refund records are not listed again as supplier-payment rows.
  - **Customer rename (7):** `PUT /api/v1/customers/:id` with a new name renames the customer's orders, contracts and ledger entries (`customerName`, `Customer <name> / ...` labels) and refuses a duplicate name (case / spaces ignored).
  - **Stock label (8):** "Valued at cost: components at last cost, products at real or component cost (selling price only when no cost is known)".
- **Round 4 (v1.0001205, validator 3 D1-D8, rulings D4 D5):**
  - **Ledger ADDITION on a foreign-currency PO (D1):** `POST /api/v1/ledger` ADDITION naming a PO stays in L.E.; the order payment is `amount / rate` in the order currency (5,000 L.E. on a USD PO at rate 50 = 100 USD; the entry keeps `orderCurrency`, `orderAmount`, `conversionRate`, `receiptNumber`). The surplus rule of record-payment is shared (`moveOrderSurplusToGeneralWallet`): money above the PO gross moves to the customer general wallet.
  - **Unknown orderId (D2):** an ADDITION whose `orderId` matches no order is saved with `orderNotFound: true` and counts in Cash / Bank (`computeCashBank` excludes an ADDITION only when its orderId names an existing order or it is linked to an order payment).
  - **Foreign currency in AR / VAT / revenue (D3):** `computeReceivables` converts committed and paid at the order rate (`orderFxAP`; byOrder rows of a foreign order also carry `currency`, `conversionRate`, `committedOrderCurrency`, `paidOrderCurrency`, `receivableOrderCurrency`). Net VAT (`finVatBase`) and the Ledger tab convert output VAT, revenue and withholding kept at the rate; procurement costs and input VAT are L.E. already (ruling R22 C23) and are not converted.
  - **Pay-from-wallet (ruling D4):** the PO's own project bucket first, then the general wallet; another project's bucket is never used; the rest is cash. The payment records `walletPart` (and `fromWallet` when fully from the wallet).
  - **Rule G1 on wallet use (ruling D5):** `availableGeneralWallet(db, customer)` = stored general bucket minus `unlinkedCompanyCosts` (one-customer company, as in `computeCustomerWallet`) = Initial Balances general wallet. Pay-from-wallet and `POST /customers/:id/refund` never take more (refusal text names the available figure). `computeCustomerWallet` returns `unlinkedCostsDeducted`; the Ledger line 'Customer Wallets & Advances' = stored buckets - G1 deduction (= Initial Balances general + project wallets), plus own lines 'PO wallet openings' and 'Company costs linked to no PO (rule G1)' keep the equation balanced. Wallet transfers are unchanged (not in the ruling).
  - **Customer merge (D6):** `POST /api/v1/customers/merge` re-keys the secondary's opening entries (`AR:`, `CUST_SELF:`, `CUST_PROJECT:` -> primary id, `mergedFromCustomerId`), moves ledger `customerName` and the `Customer <name> / ...` / opening labels, and contracts, to the primary.
  - **Ledger list and totals (D7):** an order payment with a ledger entry of the same `receiptNumber` is listed once (by the ledger entry); a wallet / transfer payment row is a TRANSFER in L.E.; totals count ADDITION as additions and only COST / REFUND as costs (TRANSFER and OPENING are neither).
  - **Phone layout (D8):** balance-sheet rows stack the label above the value below `sm`, values wrap inside their card, column totals wrap; tighter padding on phones.
  - **Consistency:** summary `customerWallets` = `customerWalletsOutsidePOs` (= Ledger line) + `poWallets` (the tile shows the split). Other ledger accounts (`LEDGER:<name>`) now show money taken FROM the account minus money paid TO it (income +, expense -), the same sign as the Ledger 'Other ledger entries (net)'; their openings are part of that line and of Opening Balance Equity.
- **Round 5 (v1.0001206, validator 4 items 1-7):**
  - **Rule G1 on account transfers (1):** `POST /api/v1/customers/:id/wallet-transfer` out of the general wallet (`from.type SELF`, to a PO or to a project) is limited by `availableGeneralWallet()` like refund and pay-from-wallet; refusal 'Insufficient general wallet credit: X available (stored S minus D company costs linked to no PO), transfer A'. The general wallet never goes negative and money G1 already took cannot reach a PO through a project wallet.
  - **Transfer = one ledger row (2):** the transfer writes ONE receipt number (`TRF-...`) on the order payment(s) and on its ledger TRANSFER (`walletTransfer: true`, no `orderId`, so Cash / Bank does not read it as the wallet part of a pay-from-wallet); the Ledger list skips the order payment whose receipt is on a ledger entry (older transfers: matched by their note). Type badges: ADDITION green, OPENING blue, TRANSFER grey, REFUND amber, COST red.
  - **Customer merge (3):** refused (400) when `secondaryIds` contains `primaryId`; role gate (403 when the caller's roles are known) = admin, management, finance and crm (the CRM role owns the merge screen; same pattern as the payment / allocation gates). sales / order_management are refused.
  - **Exact L.E. amounts (4):** a payment entered in L.E. on a foreign-currency PO (ledger ADDITION naming the PO, account transfer to / from a PO) keeps `amountLE` (and `conversionRate`); its `amount` is the order-currency figure (L.E. / rate, 2 decimals). `shared/orderMoney.js` `paymentLE` / `orderPaymentsLE` and `shared/arap.js` `orderPaidInLE` give the L.E. money of a PO; used by Cash / Bank, AR, the PO / customer wallets, the Ledger tab and the transfer source check. The money moved to the general wallet keeps its L.E. value too (`surplusMovedToWalletLE`, `paymentMovedToWalletLE`), so 5,000 + 7,000 L.E. at rate 47.3 on a 228 USD PO give PO 10,784.40, general wallet 1,215.60, Cash / Bank 12,000.00 with no rounding cent.
  - **Ruling C23 on every P/L screen (5):** procurement costs (and input VAT) are already L.E.; the billing list (`getPL`), the Profitability report (audit and customer analysis) and the Ledger 'supplier committed' figure no longer multiply them by the rate. Revenue, output VAT and payments are converted at the order rate (only for a non-L.E. order, as `orderFxAP`), so every money figure is L.E. and equals the Ledger tab / Initial Balances; the order-currency figures are shown under them ('228 USD @ 50', '200 USD') and the payment dialog is still pre-filled in the order currency (`outstandingOrderCurrency`). The order-status margin gate (Technical Review / `evaluateMarginStatus`) is unchanged.
  - **Transfers to / from a USD PO (6):** the transfer amount is L.E.; the PO payment is amount / rate in the order currency (5,000 L.E. at rate 50 = 100 USD, AR 6,400, Ledger balanced); the PO source check is in L.E. ('order X holds N L.E.').
  - **Internal stock orders (7):** one helper `isInternalStockOrder` (customer 'Internal Stock' or customer PO reference 'STOCK-...', case-insensitive) in `shared/orderMoney.js`, used by Cash / Bank, AR (`computeReceivables`), stock value and the server (`isStockOrder`, `finIsInternalOrder`).
  - **Rulings kept as they are (supervisor, validator 4 observations):** rule G1 applies only when the company has exactly ONE customer; a pay-from-wallet with nothing usable in the wallets is plain cash; the source label of a wallet TRANSFER stays the general wallet ('Customer X / Self').
  - **Profitability tab bar** wraps on phones (no horizontal page scroll at 375 px).
- **Round 6 (v1.0001207, validator 5 D1-D4, O1-O5):**
  - **Pay-from-wallet at a non-round rate (D1):** the ledger TRANSFER is the exact L.E. taken from the wallet (`walletPartLE` on the payment, next to `walletPart` in the order currency) and the cash ADDITION is `amount x rate - walletPartLE`: 228 USD at 47.3 with 5,000 L.E. in the wallet = TRANSFER 5,000.00 + cash 5,784.40 (before 5,000.08 + 5,784.32); Cash / Bank 10,784.40 = customer wallets.
  - **USD blanket close (D2):** `close-blanket-order` computes the difference in the order currency AND in L.E. (payments via `orderPaymentsLE`, called-off gross x the call-off rate); the general wallet, the ledger TRANSFER and `surplusMovedToWalletLE` get the L.E. value (86 USD x 50 = 4,300.00 L.E.), `surplusMovedToWallet` keeps the order-currency 86. Wallets total = Cash / Bank, Ledger balanced.
  - **Transfer out of a PO (D3):** `wallet-transfer` with `from.type ORDER` is limited by the PO WALLET (`computeOrderWallet`: L.E. received - supplier payments for the PO + opening; moved surplus already off), not by the money received; refusal 'Insufficient balance: order X holds N L.E., transfer A (PO wallet = received R minus supplier payments S)'.
  - **Customer Performance (D4):** `ProfitabilityReport` customer analysis uses the NET component cost (input VAT is recoverable, it is in the Net VAT liability), like the Financial Audit tab, the billing list and the Ledger; column header 'Cost (Excl Tax)'.
  - **Margin gate (O1):** server `marginFx(order)` (hoisted, = `orderFx`): the revenue is converted only for a non-L.E. order (`evaluateMarginStatus` callers, `canIssuePoForOrder`, `marginReleaseSig`); Technical Review compares L.E. revenue (x `orderFxRate`) with the L.E. cost (C23, no cost x rate), uses `isInternalStockOrder`, shows the BoM cost in L.E. and the per-line breach in L.E.
  - **Per-PO double entry in the billing list (O2):** assets = cash collected - paid to the PO's suppliers + AR + WIP (the supplier allocations match `orderId` or the internal order number); a 'Paid to Suppliers' line in the card. A fully paid order no longer shows a variance equal to its supplier payments.
  - **Orders report (O3):** `GET /api/v1/reports/orders` counts INVOICED orders (status INVOICED / HUB_RELEASED / DELIVERED / WAITING_GOVE / FULFILLED, or an invoice number) as realized revenue / cost, the same rule as the Ledger realized profit; foreign orders at their rate in `totalRevenue`, in their own currency in `revenueByCurrency`.
  - **Customer money role gate (O4):** advance, refund, wallet transfer and pay-from-wallet (`record-payment` with `fromWallet`) use `customerMoneyGate` = the merge gate (admin, management, finance, crm; 403 only when the caller's roles are known). The stricter existing `record-payment` gate (finance) still applies after it.
  - **Blanket close VAT and Ledger (O5):** the rulings R27 / R28 / R29 are silent on VAT at the close, so (coder rule, listed for the supervisor): a CLOSED blanket contract's own lines are no sale and the call-offs of a closed contract are realized (`shared/orderMoney.js` `ownLinesAreSales`, `isRealizedSale`; used by `finVatBase` and the Ledger tab). Output VAT = VAT of the called-off value only (L.E. example 14.00, not 140.00). The Ledger tab nets AR per customer, so a line 'Paid on another PO of the customer (blanket contracts)' (`blanketNetting` = money left on realized orders above their value - the per-customer AR netting) keeps the equation balanced before and after the close.
- **Round 7 (v1.0001208, validator 6 defects 1-10, observations O-a..O-d):**
  - **Closed blanket (1):** `POST /api/v1/orders` with a `blanketContractId` of a CLOSED contract (`contractClosed`) is refused 400 'Blanket contract "X" is closed; no new call-off can be raised on it.'
  - **Transfer out of a PO (2):** besides the PO-wallet limit, `wallet-transfer` from an ORDER may not exceed the money paid IN by payments (`computeOrderWallet().paid`, L.E., moved surplus off): the transfer is a negative payment, so more would raise AR above the PO gross. A PO funded only by its opening holds no payment money (refusal 'Refused: a transfer out of order X may not exceed the money paid in by payments ...').
  - **Transfer into a PO (9):** after the transfer `moveOrderSurplusToGeneralWallet` runs (record-payment ruling 2026-10-21 21:45): the part above the PO gross moves on to the customer general wallet (TRANSFER PO -> Self); the response carries `excessToGeneralWallet` (L.E.). Blanket contracts and call-offs are left as before (the helper skips them).
  - **Orders report (3, 4):** `GET /api/v1/reports/orders` leaves internal stock orders (`isInternalStockOrder`) out of the totals even with an invoice number; a blanket contract's `totalPriceOrderCurrency` (used by `revenueByCurrency`) is the called-off value in the CONTRACT currency (`blanketNetRevenueOC`; the contract lines while nothing is called off), `totalPrice` stays L.E.
  - **Technical Review gate (5):** the screen uses the customer's own `minimumMarginPct` when set (customers loaded with the orders), else the company minimum, the same threshold as the server `evaluateMarginStatus`.
  - **Closed blanket BoM (6):** a closed contract's own component cost and input VAT are no realized cost (`ownLinesAreSales` false): skipped in the server Net VAT (`finVatBase`) and in the Ledger tab (`netCost`, `orderInputTax`); the Ledger realized profit equals `/reports/orders` (80 in FB24).
  - **Void of a payment (7):** `cancel-payment` works in L.E.: removed payment L.E. = `amountLE` or amount x rate; the wallet part (`walletPartLE`) goes back to the wallet bucket(s) it came from (`walletBuckets` is stored on new pay-from-wallet payments; the general wallet otherwise) with a TRANSFER PO -> Self (`voidOfPayment`), and only the cash part is reversed (DEDUCTION in L.E., e.g. 5,784.40 for 228 USD at 47.3 with 5,000 from the wallet). `shared/cashBank.js` counts the wallet part of a pay-from-wallet only while the payment with that receipt still exists, so Cash / Bank keeps the advance money. On a cancelled PO only the cash part is refunded out of the general wallet.
  - **Generic money writes (8):** `genericMoneyWriteGate` in `addToCollection` / `updateInCollection`: a change of `customers.walletBalances` / `walletBalance`, of `orders.payments` / `surplusMovedToWallet(LE)` / `paymentMovedToWallet(LE)`, and a ledger customer payment (ADDITION naming a PO, category 'Customer Payment' / 'Customer Payment Reversal', not 'Supplier Refund') use `customerMoneyGate` (crm / finance / management / admin; only when roles are known). An unchanged value re-sent by a client is not refused. `CRMModule` (edit) and `MinimumsModule` no longer send the computed wallet figures back (they were written over the stored buckets before).
  - **cancel-payment role gate (10):** `ACTION_ROLE_GATES['cancel-payment']` = finance (admin / management always), 'wrong role: cancelling a payment is finance'.
  - **Observations:** O-a pay-from-wallet rounding residue (0.06) and O-b crm on pay-from-wallet stay as they are; the pay-from-wallet gate now names its own role list (finance / management / admin), and every `customerMoneyGate` refusal names who is refused ('...; sales1 (role order_management) is refused'). O-c: Financial Audit and Customer Performance no longer cut revenue by 1% on withholding orders and do not count a blanket contract's lines when it has call-offs or is closed (same rule as the orders report); internal stock orders are no sale there. O-d: sheet headers per sheet (FB22-FB29).
  - **Test ids:** `ledger-realized-profit` (Ledger tab), `ca-rev-<orderId>`, `ca-total-revenue` (Customer Performance).
- **Round 8 (v1.0001209, validator 7 defects 1-6, observations):**
  - **Void of a wallet-transfer row (1):** `cancel-payment` refuses (400) any payment row with `transfer: true` (into a PO, or the negative row of a transfer out): 'Refused: payment <receipt> is a wallet transfer (into / out of PO X), not a cash payment; it cannot be voided - use a wallet transfer back instead.' Cash / Bank stays equal to the customer wallets; the correction is a `wallet-transfer` back. Cash payments and pay-from-wallet payments are voided as in round 7.
  - **Customer money ledger gate (2):** `isCustomerMoneyLedgerEntry` also covers a REFUND naming a customer / order (or category 'Customer Refunds'), an ADDITION 'Customer Advance', any `adv_cust_*` row (PUT) and a TRANSFER naming an `orderId` or a `receiptNumber` (Cash / Bank reads such a TRANSFER as the wallet part of a pay-from-wallet). Same `customerMoneyGate` roles (crm / finance / management / admin); the message names the kind ('a customer refund / advance / wallet transfer / payment ledger entry').
  - **Generic customer PUT (3):** `updateInCollection('customers')` never stores `walletBalances`, `walletBalance`, `unlinkedCostsDeducted` (or `storedWalletBalance`): the stored values are kept and a customer log line says the wallet figures were ignored. `genericMoneyWriteGate` treats an echo of the GET record (equal to the stored OR the computed wallet) as no change, so a sales user re-sending the GET record is not refused; a different wallet value from a non-money role is still 403.
  - **Orders report (4):** `blanketNetRevenue` / `blanketNetRevenueOC` and the blanket cost: a CLOSED contract with nothing called off has revenue and cost 0 (no fallback to the contract lines), the same as `ownLinesAreSales` in the Ledger and Profitability. An open contract with no call-off still shows its lines.
  - **Cancelled PO (5):** `record-payment` (cash or `fromWallet`) on a REJECTED order is refused 400; `wallet-transfer` into or out of a REJECTED order is refused 400 (its paid money already moved to the general wallet at the cancel); a ledger ADDITION naming a REJECTED order is refused 400.
  - **PUT link to a blanket (6):** `PUT /api/v1/orders/:id` with a NEW non-empty `blanketContractId` follows the POST rules: not found / not a blanket order / closed -> 400 (same messages); an open contract links (`isSettlingOrder` true); an unchanged link is not checked again. Lookup by id or internal number, and by the customer reference of a blanket contract.
  - **Observations:** Technical Review is responsive (queue table scrolls inside its card, filter bar wraps, the study dialog wraps its header and stacks the order positions above the study below `md`; the admin 'Switch Sandbox' select is capped on a phone): no horizontal page scroll at 375 / 768 / 1366 px (test id `tr-study-modal`). The Financial Audit flag (`ProfitabilityReport`, test id `prof-markup-<orderId>` with `data-breach`) and the billing-list markup badge (`FinanceModule`, `bill-markup-<orderId>`) use the customer's own minimum margin when set, else the company minimum (= the Technical Review gate and the server).
- **Round 9 (v1.0001210, validator 8 defects 1-6; sandbox run API FB01-FB42 224/224, UI 90/90, tsc 88 = baseline):**
  - **Void after money moved out (1):** `cancel-payment` refuses (400) a cash payment void when the money still paid in afterwards (the payments without the `transfer` rows, L.E.) would be less than the net moved out by wallet transfers (-(sum of the transfer rows)): 'Refused: X L.E. of PO P was moved out by wallet transfer; voiding payment R would leave only Y L.E. paid in - transfer the moved money back first (wallet transfer into the PO), then void the payment.' Invariant after any void: PO wallet >= 0, AR <= PO gross, Cash / Bank = customer wallets. A void that keeps enough paid in, or after the transfer back, works as before.
  - **Void on a closed blanket (2):** for a payment on a CLOSED blanket contract or on a call-off of one (`blanketRootOf`), the void recomputes the close: keep = max(0, paid of contract + call-offs after the void - called-off gross) in L.E. (same formula as `close-blanket-order`); back = `surplusMovedToWalletLE` - keep is taken from the customer general wallet and the contract's `surplusMovedToWallet(LE)` becomes keep (log line on the order and the contract). When the general wallet holds less than back the void is refused (400 '... takes back B L.E., but the general wallet holds only G L.E. ...'). Open contracts unchanged.
  - **POST customer (3):** `addToCollection('customers')` drops `walletBalances`, `walletBalance`, `unlinkedCostsDeducted`, `storedWalletBalance` (like the generic PUT); a non-zero figure adds the customer log line 'Customer created: wallet figures in the request were ignored (...)'; the CRM form's walletBalance 0 is dropped silently. The role gate still refuses a non-money role sending wallet figures (403). Opening money only through Initial Balances.
  - **System money rows (4):** `systemMoneyRowRefusal` (after the role gate, so non-money roles still get 403) refuses with 400, for every role, on the generic POST / PUT: ledger rows of shape customer refund (REFUND naming a customer / PO or category 'Customer Refunds'), customer advance ('Customer Advance', `adv_cust_*`), customer wallet transfer (TRANSFER naming `orderId` / `receiptNumber`), payment reversal ('Customer Payment Reversal'); on PUT also a ledger payment naming a PO (ADDITION with orderId / poNumber, not `orderNotFound`). A PUT of such a row may change `description` only (an echo of unchanged fields is fine); a PUT turning a plain row into such a shape is refused. Orders: a POST / PUT whose `payments` or moved-to-wallet figures differ from the stored ones (also on REJECTED orders) is refused. The message names the action to use (refund, advance-payment, wallet-transfer, record-payment, cancel-payment). Plain COST / ADDITION / TRANSFER rows and the ledger payment naming a PO (POST) stay allowed; the UI ledger form posts only COST / ADDITION.
  - **Unlink from a closed blanket (5):** `PUT /api/v1/orders/:id` that changes the `blanketContractId` of a call-off of a CLOSED contract (to '' / null or to another contract, also the same contract by another reference) is refused 400 'Refused: order X is a call-off of the closed blanket contract Y; the closed settlement is final - it cannot be unlinked or moved to another contract.' An unchanged link is allowed; call-offs of open contracts can be unlinked.
  - **Responsive tables (6):** Finance > Ledger 'General Ledger' table scrolls inside its card (`ledger-gl-scroll` wrapper `overflow-x-auto`, table `ledger-gl-table` `min-w-[900px]`); the project wallet rows (Project Wallets), the missing withholding certificates table and the supplier payment allocation table got the same wrapper. Sweep at 375 / 768 / 1366 px (Dashboard, Ledger, Initial Balances, Balances & Stock Value, Technical Review queue + study) measures text cut inside an overflow-hidden card, not only the page width.
- **Round 10 (v1.0001211, validator 9 defects 1-5 + sheet corrections; sandbox run API FB01-FB48 251/251, UI 96/96, tsc 88 = baseline):**
  - **Void never pushes the general wallet below zero (1):** before anything changes, `cancel-payment` computes what the void takes from the customer general wallet on a NORMAL PO: (a) the R30 surplus take-back (`surplusMovedToWallet` minus what the PO still holds above its gross after the void, in L.E.) and (b) on a cancelled (REJECTED) PO the cash part of the payment that the R24 / C17 path refunds from the general wallet (min(cash part, payment L.E., `paymentMovedToWalletLE`)). The general-wallet share of the wallet part that the same void returns counts as held. If the stored general bucket holds less: 400 'Refused: voiding payment R of PO P takes back X L.E. from the customer general wallet (the PO surplus moved there | the paid money of the cancelled PO moved there), but the general wallet holds only Y L.E. - bring the money back to the general wallet first, then void the payment.' (same rule as the closed-blanket path of round 9). Correction: an advance into the general wallet, then the void.
  - **No reopen of a closed blanket (2):** `updateInCollection('orders')` refuses (400, every role, admin included) a change of `contractClosed` or `closedDeliveredGross` on any order, and of the `blanketOrder` flag on a closed contract, on a blanket with call-offs and on a call-off of a closed contract; the message says why (closed / has call-offs / close action only). Unchanged echoes pass. `addToCollection('orders')` refuses a create with `contractClosed` true or `closedDeliveredGross`. The close action (`close-blanket-order`) is the only way to close; no reopen path exists.
  - **Call-off lines of a closed contract are final (3):** for an order whose `blanketRootOf` is closed, the generic PUT refuses any change of a line's effective quantity (`alteredQty` or `quantity`), price or tax and any line added / removed ('... its line quantities and prices cannot change (Pump: quantity 2 -> 5).'); the `alter-line-item-qty` action and `POST /api/v1/orders/:id/items` are refused the same way. Helpers `closedRootOfCallOff`, `callOffLinesChange`. Also: a PUT echo of `blanketContractId` with stray spaces keeps the stored reference, and `blanketRootOf` (`shared/orderMoney.js`) trims the reference (before, a trailing-space echo detached the call-off from its closed contract and every closed-contract guard).
  - **Project Wallets header (4):** the dark header of each project card wraps the project name (`break-words`, `[overflow-wrap:anywhere]`, no `truncate`), the 'Blanket Orders' badge and the 'Customer(s)' line; phone paddings `px-3 sm:px-8`, `px-4 sm:px-6`, `p-3 sm:p-6`; test ids `pw-header`, `pw-name`, `pw-customers`. Sweep at 375 / 768 / 1366 px over Dashboard and all 13 Finance tabs.
  - **Ledger row id (5):** `PUT /api/v1/ledger/:id` refuses (400, every row, every role, after the money role gate) a body `id` that differs from the stored id ('Refused: the id of a ledger row cannot change (stored ID); the generic ledger edit may send it only unchanged.'); the same id sent back is accepted.
  - **Sheets:** FB38 step 5 expects AR 0.00 (driver checks == 0); FB41 step 1 note: with the sheet's own data the report read 200 -> 0 before round 9. New FB43-FB48.
- **Round 11 (v1.0001212, validator 10 defects 1-5 + low; sandbox run API FB01-FB54 279/279, UI 96/96, tsc 88 = baseline):**
  - **Reject of a blanket (1):** `reject-order` refuses (400, before any change) a CLOSED blanket contract ('Refused: blanket contract X is closed; the closed settlement is final - the contract cannot be rejected.') and an OPEN blanket that has call-offs ('... has N call-off(s) (...); it cannot be rejected, or the call-offs would lose their contract - close it with the finance close action (close-blanket-order) instead.'). Helpers `blanketCallOffsOf` (links by id, internal number or customer reference, like `blanketRootOf`) and `rejectSettlementRefusal`. A blanket without call-offs and normal POs are rejected as before.
  - **Generic PUT status / references (2):** `updateInCollection('orders')` refuses (400, every role) a `status` change to or from REJECTED (the reject-order action is the only way in; a rejected order stays rejected), and on a closed contract or a blanket with call-offs any change of `status` or `internalOrderNumber`, and of `customerReferenceNumber` when a call-off is linked by it. Unchanged echoes pass.
  - **Line endpoints (3):** `PUT` and `DELETE /api/v1/orders/:id/items/:itemId` on a call-off of a closed contract are refused 400 ('... the closed settlement is final - no line can be changed.' / '... removed.'), like `POST /items`.
  - **Void and rule G1 (4):** both void checks of `cancel-payment` (normal PO surplus / cancelled PO, round 10; closed blanket take-back, round 9) compare with `availableGeneralWallet(db, customer)` (stored general bucket minus the company costs linked to no PO when there is exactly one customer), the same figure as refund and pay-from-wallet.
  - **Reject of a call-off of a closed contract (5):** refused 400 ('Refused: order X is a call-off of the closed blanket contract Y; the closed settlement is final - the call-off cannot be rejected.'), also when the call-off paid itself; call-offs of open contracts are rejected as before.
  - **Low:** an unchanged echo of `contractClosed`, `closedDeliveredGross`, `blanketOrder` keeps the stored boolean / number (or stays absent).
  - **Sheets:** new FB49-FB54.
- **Round 12 (v1.0001213, validator 11 defects 1-5; sandbox run API FB01-FB59 304/304, UI 96/96, tsc 88 = baseline):**
  - **One link rule (1, 2):** `shared/orderMoney.js` `trimRef`, `refNamesOrder`, `blanketRootOf` and the new `callOffsOfBlanket(root, orders, includeRejected)`: a call-off names its contract by id, internal number or customer reference, both sides compared trimmed; the call-offs of a contract are the orders whose `blanketRootOf` is that contract. Used by the close action, the drawdown (`withBlanketDrawdown`), the guards (`blanketCallOffsOf`, the blanket-flag check), the void take-back, blanket revenue / cost in the orders report, the project-name lookups and AR.
  - **Whitespace echo (1):** the generic order PUT keeps the STORED `internalOrderNumber` / `customerReferenceNumber` when the sent value is equal after trimming (' INT-2024-0001 ' no longer replaces 'INT-2024-0001' and so cannot break the call-off link of a closed or open contract). A real change is checked by the round 11 guards as before.
  - **Close by customer reference (2):** `close-blanket-order` settles the call-offs linked by the contract's customer reference too (closedDeliveredGross 228, 272 to the general wallet, AR 0, the same as a link by number or id).
  - **REJECTED spellings (3):** the generic-edit REJECTED guard is trimmed and case-insensitive ('rejected', ' REJECTED ' refused; an echo on a rejected order keeps the stored 'REJECTED').
  - **Rejected call-offs (4):** `blanketCallOffsOf` skips REJECTED call-offs, so a rejected call-off no longer blocks reject-order (or a rename / status change) of its open contract.
  - **AR of a call-off of a closed contract (5), coder choice:** `shared/arap.js closedContractCoverage` applies the money a closed contract kept at its close (paid - surplus moved to the general wallet) to its open call-offs (same customer, in order): AR by order shows the call-off as `coveredByContract` and 0 owing, the contract row as `appliedToCallOffs`; totals unchanged. `closedCallOffPaymentRefusal` refuses (400) a payment on a call-off of a closed contract above what it still owes after that coverage (record-payment, a ledger ADDITION naming the PO, a wallet transfer into the PO); what an underpaid call-off still owes is paid as usual. Call-offs have no D1 surplus move, so a call-off that paid itself takes no extra money after the close either (record a customer advance instead).
  - **Sheets:** new FB55-FB59.
- **Round 13 (v1.0001214, validator 12 defects 1-5; sandbox run API FB01-FB66 340/340, UI 96/96, tsc 88 = baseline):**
  - **Link never crosses customers, fixed key priority (1, 5):** `shared/orderMoney.js resolveBlanketLink(ref, orders, customerName, excludeId)` is the ONE resolver: candidates are only the live (not REJECTED) blanket contracts (blanketOrder, no blanketContractId of their own) of the call-off's own customer (names trimmed, case-insensitive, `sameCustomerName`); among them the link names the contract whose id matches, else whose internal number matches, else whose customer reference matches. `blanketRootOf` / `callOffsOfBlanket` use it, so the close, the drawdown, the guards, the void take-back, the orders report, AR (`closedContractCoverage`) and the project-name lookups (server and `shared/arap.js`, which no longer use `refNamesOrder`) all agree. The POST and PUT link use the same resolver and refuse with the reason (`blanketLinkRefusal`): not found, not a blanket order, another customer's contract ('Blanket contract "X" belongs to customer "A"; a call-off of customer "B" cannot be linked to it ...'), or a cancelled contract ('... is cancelled (REJECTED); no call-off can be raised on it or linked to it.', by id, rej_ number or rej_ reference). The POST link now also accepts the customer reference (as the PUT did).
  - **No silent move (1):** `blanketLinkMap` (live call-off id -> resolved contract) is compared before / after every generic order create and edit (`blanketLinkShiftRefusal`): a change that would move or drop another live call-off's link (a contract renamed to a number another call-off names by reference, a new contract with such a number, a contract or call-off moved to another customer) is refused (400 'Refused: this change would move call-off X (linked by "R") from blanket contract A to B ...'). The edited call-off's own explicit relink is checked by the link rule instead. Rejected call-offs are outside the map.
  - **Ledger payment naming a PO (1):** the ADDITION lookup is orderId, then internal number, then customer reference; a reference is matched within `customerName` when the entry names one, and a reference shared by orders of several customers without a customer name is refused (400), so the money cannot land on another customer's order.
  - **Payment on the closed contract itself (2):** `closedCallOffPaymentRefusal` also covers the closed contract: record-payment (cash or from the wallet), a ledger ADDITION naming it and a wallet transfer into it are accepted up to what its call-offs still owe after the close (an underpaid close topped up on the contract) and refused above that ('Refused: blanket contract X is closed; the closed settlement is final and its call-offs still owe N L.E. - a payment of M L.E. is above that; record a customer advance to the general wallet instead.').
  - **AR rows add up (3):** `closedContractCoverage` reads the close as one account: each call-off keeps its own payments up to what it owes; what a call-off paid above that joins the money the contract kept (paid - surplus moved, negative when the surplus came from the call-off) and pays the call-offs that still owe, in order. Row fields: `coveredByContract` (+), `overpaymentSettledByClose` (call-off overpayment already settled by the close), `appliedToCallOffs` / `callOffOverpaymentsSettled` on the contract. The byOrder receivables minus overpaid equal the total; the payment refusal uses the same figures.
  - **Status spellings (4):** generic PUT and POST /orders store only an OrderStatus value: trim, upper case, spaces / hyphens -> '_' ('fulfilled', ' FULFILLED', 'delivered', 'in hold', 'technical-review'); anything else ('Cancelled', 'REJECT', '', null, a number) is 400 'Refused: "X" is not an order status; the status must be one of ...'. An unchanged echo keeps the stored value; the round 12 REJECTED rules and the contract-with-call-offs status guard compare the normalised value.
  - **Sheets:** new FB60-FB66 (FB60-FB62 defect 1, FB63 defect 2, FB64 defect 3, FB65 defect 4, FB66 defect 5); FB01-FB59 unchanged.
- **Round 14 (v1.0001215, merge of the maintainer's v1.0001202/1203 + validator 13 low; sandbox run on a COPY instance, API FB01-FB71 365/365, UI 96/96, tsc 83 = baseline 88 minus 5, live DB md5 unchanged):**
  - **Merge:** origin/NexusVSC v1.0001202 (PO search, procurement workflow badge, PO PDF modal) and v1.0001203 (finance may run reject-order, `isStockOrder` also matches `REJ_<ts>_STOCK-` references) merged without force; conflicts kept the round-13 `isInternalStockOrder` alias plus the maintainer's rejected-stock pattern.
  - **Finance in the reject-order gate:** `ACTION_ROLE_GATES['reject-order']` now includes `finance` (maintainer). FB49 step 1: fin1 gets the closed-settlement 400 like admin / sales1; crm1 keeps the 403 role refusal.
  - **Types:** `ManufacturingComponent` gains optional `partNumber` and `originalQuantity` (read by the maintainer's search / stock-order views; `originalQuantity` is set by `reconcileStockAllocations`). The 6 new TS2551 errors are gone, and 5 older ones of the same kind (PartHistory, TechnicalReviewModule, ProcurementModule) too.
  - **Ledger payment customer check (validator 13, low):** a ledger ADDITION that names a customer searches only that customer's orders (order id, then internal number, then customer reference). An order id or internal number that matches only ANOTHER customer's order is refused 400 'Refused: order X (named by order id / internal number "K") belongs to customer "A", but the ledger entry names customer "B"; ...'; an explicit order id never falls back to the number. Entries without a customer name are unchanged (number beats reference across customers; shared reference refused).
  - **Boot repair (maintainer, `reconcileStockAllocations` part 2):** runs at boot AND on every `readDb` of any DB file (live and sandboxes): backfills `items[].orderNumber` = `<internal number>-<n>`, sets `isAccepted` true on every item of an order past technical review (also items deliberately not accepted), and a hard-coded award fix (`yangyse` -> PO-829515). Idempotent, but unaudited and unguarded; on the baseline live copy it rewrites 55 orderNumbers and 5 isAccepted (orders INT-2024-0001..0005, all revoked earlier by the old BoM-mutation check). Never boot this build on the live DB without a decision.
  - **Sheets:** new FB67-FB71 (ledger customer check: validator scenario, edges, roles, neighbours, money); FB49 step 1 text updated.
- **Round 15 (v1.0001216 local only, never pushed; superseded by v1.0001217 below; ERP loop test 124 OS07 step 10):**
  - **Order cancel with a RUNNING_CONTRACT outsourcing PO:** `RUNNING_CONTRACT` (set by `sweepContractStarts` on the order-list read once the contract start date is reached) was missing from the CX12 status list of `reject-order`, so a cancelled order kept its running PO and the supplier commitment stayed open. v1.0001216 added it. Its guard "received nothing" read `comp.receivedQty` AFTER `transferReceivedItemsToFreeStock` had set it to 0 (moved to `releasedToStockQty`), so the guard was always true: v1.0001216 also cancelled running contracts that had receipts and the supplier ledger lost the delivered value (validator review of round 15). The same always-true guard already cancelled partly delivered `ORDERED` / `WAITING_CONTRACT_START` POs before v1.0001216 (pre-existing loss). Both are fixed in v1.0001217.
  - **Calendar drift:** sheet contract start dates (OS sheets 2026-11-01..11-15) are now in the past, so the app shows RUNNING_CONTRACT where older expectations say WAITING_CONTRACT_START; the new sheets use 2026-11-01 (always past) and 2030 dates (always future) and move the sandbox day with `x-sandbox-today` only.
  - **Sheets:** new FB72-FB76 (FB72 validator scenario, FB73 start day / two POs / later day, FB74 roles + paid running contract -> supplier general wallet + second cancel refused, FB75 neighbours ORDERED / WAITING_CONTRACT_START / Cancel PO / Revert to Award / receipt, FB76 every role with the cancel right + cancel-reopen-cancel cycle). On v1.0001215 (copy instance :5015) they give 12/25 (every cancel step fails, FB75 passes), on v1.0001216 and v1.0001217 25/25 (none of them has a receipt before the cancel).
- **Round 15b (v1.0001217, validator review of round 15; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owner fin1; API FB01-FB83 425/425; live DB md5 unchanged):**
  - **Delivered part kept on order cancel (`reject-order`, CX12 loop):** what each supplier PO delivered (`receivedQty + releasedToStockQty`) is captured BEFORE the release to free stock. A PROCUREMENT component in `ORDERED`, `WAITING_CONTRACT_START`, `RUNNING_CONTRACT` or `RUNNING_OUTSOURCING_CONTRACT` with a PO: delivered 0 -> PO cancelled as before (component PENDING_OFFER, `cancelledPoNumber`, supplier commitment 0); delivered everything -> PO kept exactly as issued (log 'Supplier PO X kept for: ...'); delivered part -> PO amended to the delivered quantity through the extension path of `executeComponentPoCancelOrExtension` (new option `orderCancelled`: `originalPoQuantity`, `isExtension`, no leftover PENDING_OFFER component, nothing re-procured for a cancelled order). PO number, supplier and delivered value stay, so the supplier ledger shows committed = delivered, pending 0. Goods on a kept PO are IN_STOCK (released to free stock); a service keeps its contract status. Paid money is released to the supplier general wallet as before (FB74), so a paid PO shows delivered minus paid (probe P6: 437.76 - 500.00 = -62.24).
  - **Fully received goods (`RESERVED` / `RECEIVED` / `STOCKED`) on order cancel:** the final release loop no longer deletes PO number and supplier of a delivered PROCUREMENT component (before: supplier ledger lost the delivered value, probe P7 1,094.40).
  - **Service receipts are never stock (CX06):** `transferReceivedItemsToFreeStock` skips the received procurement part of an Outsourcing line of a customer order (no inventory row, no stock movement, received quantity stays on the component, order log 'Service receipt kept: ...'). Applies to reject-order, revert-po and rollback-to-logged.
  - **Delivered = received + released:** `executeComponentPoCancelOrExtension` and the `cancel-po-batch` pre-check count `releasedToStockQty` as delivered, so a kept PO of a cancelled order cannot be cancelled afterwards without the extension.
  - **Receipts on a cancelled order are refused:** `receive-component` on a REJECTED customer order -> 400 'Refused: receive-component is not possible on a cancelled (REJECTED) order; ...' (a kept goods PO has received 0 after the release and would otherwise accept the same units again).
  - **Role gate (CX09 `ACTION_ROLE_GATES`):** `cancel-component-po`, `cancel-po-batch`, `amend-po-extension` -> procurement, sourcing, order_management, planning, sales, finance (procurement plus the reject-order roles; Technical Review and Procurement rollback screens resolve open POs with Cancel PO); `revert-po` -> procurement, sourcing. Admin and management always pass; refused 403 'refused: no permission to cancel a supplier PO' / 'refused: procurement role required'. Before, crm1 and inv1 got 200.
  - **Open (not decided here):** whether money released to the supplier general wallet is applied to a later PO of the supplier by itself (FB74 step 5 now records the value only); AP (`computePayables`) still skips REJECTED orders, so the delivered part kept on a cancelled order shows in Supplier Reporting but not in AP; reopening a cancelled order (rollback-to-logged) clears all components, including a kept delivered PO. (AP and reopen: fixed in round 15c, v1.0001218.)
  - **Probes (validator rows, :5015, pre = v1.0001216, fix = v1.0001217; supplier ledger committed / delivered / pending / paid / overall):** P1 running 4/10: pre 0 / 0 / 0 / 0 / 0 + inventory row 4, fix 437.76 / 437.76 / 0 / 0 / 437.76, no inventory row; P2 running 10/10: pre 0 / 0 / 0 / 0 / 0, fix 1,094.40 / 1,094.40 / 0 / 0 / 1,094.40; P3 waiting 4/10: pre 0, fix 437.76 / 437.76; P4 ordered goods 4/10: pre 0, fix 437.76 / 437.76, inventory 4 free; P5 crm1 cancel-component-po: pre 200, fix 403; P6 paid 500 + 4/10: pre 0 / 0 / 0 / 500 / -500, fix 437.76 / 437.76 / 0 / 500 / -62.24; P7 goods 10/10 RESERVED: pre 0, fix 1,094.40 / 1,094.40; P9 one PO over two components (4/10 and 0/5): pre 0, fix 437.76 (coating cancelled).
  - **Sheets:** new FB77-FB83 (FB77 running contract 4/10 then cancel, FB78 fully delivered service and goods POs, FB79 paid 500 + 4/10 -> -62.24, FB80 ORDERED and WAITING_CONTRACT_START 4/10, FB81 service receipts never stock on cancel / revert / reopen, FB82 role gate on the four PO actions, FB83 one PO over two components); FB74 step 5 records the released 500 without judging auto-application. On v1.0001216 FB72-FB83 give 35/60 (FB72-FB76 25/25, FB77-FB83 10/35); on v1.0001217 60/60. Expectation `/home/erp/qc/design2/expected/OS07.json` step 10: supplier cost and ledger ordered 0.00 after the cancel (was a stale 11,662.20).
- **Round 15c (v1.0001218, validator review of v1.0001217; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owner fin1; API FB01-FB89 455/455; live DB md5 unchanged):**
  - **G1 receipt on a cancelled stock order:** the v1.0001217 guard 'no receive-component on a REJECTED order' exempted internal stock orders (`&& !isStockOrder(order)`). A STOCK- order cancelled after 4 of 10 (PO kept at 4, received moved to `releasedToStockQty`) took the same 4 again: stock 8, supplier delivered 875.52 on 437.76, REJECTED -> FULFILLED. The exemption is removed: every receipt on a REJECTED order is refused 400.
  - **G2 money on a kept delivered PO (wallet model: supplier PO wallet = money paid to that PO up to the PO price, the excess is the supplier general wallet):** `releaseSupplierAllocationsOfOrder` (start of reject-order and rollback-to-logged) still releases everything first (a PO with nothing delivered must be cancellable), but now returns what it released; `reattachKeptSupplierAllocations` (end of both actions) puts the money back onto every PO the order kept, up to the kept PO's gross value (`supplierPoGrossValue` = (quantity + allocatedQty) x unit cost x (1 + tax)), same payment records, oldest first. Paid 500 + 4 of 10: 437.76 stays on the kept PO, 62.24 unallocated (supplier general wallet); before: 0 / 500, so Initial Balances (general wallet 500, AP 0) differed from the supplier ledger (-62.24) by 437.76. `orderPaidOut` (customer and PO wallets) leaves money on a kept PO out: it is a company cost of the cancelled order, not the customer's (customer wallets read as before).
  - **Kept marker:** reject-order marks every PROCUREMENT / CONSUMED component that keeps its PO and supplier because the supplier delivered on it `keptOnOrderCancel: true` (the partly / fully delivered ORDERED, WAITING_CONTRACT_START, RUNNING_CONTRACT POs and the fully received RESERVED / RECEIVED / STOCKED ones). `isKeptDeliveredPo` (server) / `isKeptDeliveredPoAP` (shared/arap.js) also accept `lastAction 'KEPT_ON_ORDER_CANCEL'` from v1.0001217 cancels.
  - **G3 AP:** `computePayables` skipped every REJECTED order. A REJECTED order now adds only its kept delivered POs (everything else of a cancelled order stays out, as before). Unpaid 4 of 10: AP 437.76 (was 0), equal to the supplier ledger.
  - **Reopen keeps the delivered PO:** rollback-to-logged of a cancelled order moved every component away, so a kept PO dropped from the supplier ledger (437.76 -> 0) while its goods stayed in free stock. Now the kept POs leave the order lines into `order.keptSupplierPos` (copy of the component plus `keptFromItemId`, `keptFromItemDescription`, `movedOffOrderLinesAt`; log 'Delivered supplier PO X kept on reopen'); the reopened order is planned from scratch and cannot receive on them ('Component not found'). `orderPoComponents(order)` (= order lines + keptSupplierPos) feeds the supplier ledger, `poComponentEntries` (payment allocation and auto-cover) and the release / reattach pair; `computePayables` reads `keptSupplierPos` for any order status. `keptSupplierPos` is server-owned: the generic order create drops it and the generic order update keeps the stored value.
  - **Probes (:5015, pre = v1.0001217, fix = v1.0001218):** PA service 4/10 cancel: AP pre 0, fix 437.76; PB service 10/10: AP pre 0, fix 1,094.40; PC paid 500 + 4/10: allocation pre none / 500 unallocated, general wallet 500, AP 0; fix 437.76 allocated / 62.24 unallocated, general wallet 62.24, AP 0 (ledger -62.24 both); PH goods 4/10 cancel then reopen: ledger pre 0 / 0, fix 437.76 / 437.76, stock 4 free both; PJ stock order 4/10 cancel then receive 4: pre 200, stock 8, delivered 875.52, FULFILLED; fix 400, stock 4, delivered 437.76, REJECTED; PE / PK unchanged.
  - **Sheets:** new FB84-FB89 (FB84 G1 cancelled stock order refuses receipts, live stock order still receives; FB85 G2 paid 500 + 4/10 -> PO wallet 437.76 / general 62.24, customer wallets untouched, allocate refused; FB86 G3 AP of the kept PO, nothing-delivered neighbour, payment by PO number, fully received goods; FB87 G2 edges: below (300), above (1,200 on 10/10), two payments (200 + 300), nothing delivered (500 all released); FB88 reopen of a paid kept service PO, new PO, second cancel; FB89 reopen of a kept goods PO, payment by PO number after reopen, reopen without delivery, receipt refused). FB79 steps 3 and 5 updated (437.76 allocated / 62.24 unallocated instead of 0 / 500). On v1.0001217 FB79 + FB84-FB89 give 9/35; on v1.0001218 35/35.
  - **Open:** auto-application of the supplier general wallet to a later PO (FB74 step 5, unchanged); rollback-to-logged of a LIVE (not cancelled) order with delivered POs still clears them (pre-existing, same class, not a cancelled order); the UI has no screen listing `keptSupplierPos` (visible in Supplier Reporting and AP only).
- **Round 16 (v1.0001219, validator pass 4 on v1.0001218 'changes required'; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owner fin1; live DB md5 unchanged):**
  - **Gap 1, money per supplier PO (wallet model: supplier PO wallet = money paid to that PO up to the PO price):** `reattachKeptSupplierAllocations` capped the released money per componentId, so on a PO over two components (CNC 10 x 96 + powder 5 x 120, 14 %) paid 1,000 (all allocated to CNC) with CNC 4/10 and powder 2/5 delivered, the cancel put back 437.76 on CNC only and left powder (273.60) unpaid in AP with 562.24 in the supplier general wallet. Now `releaseSupplierAllocationsOfOrder` records the PO each released allocation sat on (`supplierPoKey` = supplier + PO number, captured before the cancel / reopen changes the components) and the reattach caps per PO: money released from ANY component of a PO (a cancelled sibling included) goes back onto ANY kept component of the same PO (the same component first, then its kept siblings in order), up to the total kept value, oldest payment first (`sp.date`); the excess stays in the supplier general wallet; a payment never lands on another supplier's PO. Moved rows carry `movedFromComponentId`; one allocation row per payment and component. Results: 1,000 paid, 4/10 + 2/5 -> 437.76 + 273.60 = 711.36 on the PO, 288.64 general wallet, AP 0; 500 paid, CNC 0/10 (cancelled), powder 2/5 -> 273.60 on powder, 226.40 general wallet, AP 0 (the same as the manual allocate by PO number).
  - **Gap 2, Finance > Ledger balance check:** AP includes the kept delivered PO of a cancelled order (v1.0001218) but the equation skipped REJECTED orders on the cost side: 'Variance 437.76'. New `keptDeliveredPoCostByOrder(orders)` (shared/arap.js, same formula and filters as the AP rows: kept components on the lines of a REJECTED order plus `keptSupplierPos` of any order, (quantity + allocatedQty) x unit cost x (1 + tax)) feeds a new line 'Kept delivered POs of cancelled or reopened orders (cost)' (`data-testid=ledger-kept-po-cost`, shown negative on the Liabilities & Equity / Profit side): Liabilities & Equity / Profit = ... - kept cost. For a reopened (open) order its AP rows still contain the kept PO, so 'Costs without a supplier payable' and 'Stock bought on stock POs' now subtract only the order's own AP (AP minus kept value) and the kept value is on the new line alone (before, a reopened order netted it inside 'Costs without a supplier payable'). Checks: unpaid 4/10 cancel -> AP 437.76, kept -437.76, balanced 0.00; paid 500 -> Cash -500.00 + supplier wallets 62.24 = -437.76 = AP 0 - kept 437.76; reopen (normal order) -> AR 1,824.00, AP 437.76, kept -437.76, balanced 1,824.00.
  - **Item 3, Finance > Supplier Reporting (Supplier Purchase Orders):** the list skipped REJECTED orders and never read `keptSupplierPos`. It now lists the kept delivered POs of cancelled orders (kept components on the lines) and of reopened orders (`keptSupplierPos`, item description from `keptFromItemDescription`) with a 'Kept on order cancel' badge (`data-testid=supplier-po-kept-badge`); a kept PO counts as fully received (it was amended to the delivered quantity); it is read-only there (`data-testid=supplier-po-kept-readonly`, no Pay Supplier / Add New Payment); a PO of a cancelled order that delivered nothing is not listed. The list's summary totals include the kept POs (same as AP).
  - **Unchanged on purpose (documented choice):** the profit report and the reopened order's wallet (`orderPaidOut` leaves money on a kept PO out). **Open ruling for the user:** the P/L (Finance profit report) does not show the kept cost of a cancelled order; only the Ledger balance check shows it as a company cost. Also seen (pre-existing, not changed): rollback-to-logged without `isBlanket` turns an order with an Outsourcing line into a blanket order (line 'order.blanketOrder = Boolean(... OUTSOURCING ...)'), so its AR is 0 after the reopen; the sheets reopen with `isBlanket: false`.
  - **Sheets:** new FB90-FB94 (FB90 one PO over two kept components, 1,000 paid -> 711.36 / 288.64, allocate refused, reopen keeps both; FB91 money on a cancelled sibling -> 273.60 / 226.40, unpaid variant AP 273.60, two payments oldest first 200 + 73.60 / 226.40, Balances & Stock Value; FB92 Ledger balanced after a cancel with an unpaid kept PO, after the reopen and at 375 px; FB93 Ledger balanced with a paid kept PO (-437.76) and with a second supplier's two-component kept PO (-1,149.12), 768 px; FB94 Supplier Reporting lists the kept PO read-only, cancelled-without-delivery PO hidden, kept PO still listed after the reopen). API steps in `run_fb.py` (FB90, FB91, FB92 steps 1/3/4, FB93 steps 1/3, FB94 step 1), UI steps in `ui_fb.py --r16` (FB92 steps 2-5, FB93 steps 2/4/5, FB94 steps 2-5).
- **Round 17 (v1.0001220, finding N1 of validator 15d; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owner fin1; live DB md5 unchanged):**
  - **N1, reopen of a paid cancelled order counted the customer money twice:** the cancel (`reject-order`, R23 / C17) moves what the customer paid on the order to the customer general wallet and records it as `order.paymentMovedToWallet(LE)`; `rollback-to-logged` never undid that, and `orderPaidIn` / `orderPaidInAP` / `orderPaidInLE` took the moved amount off only while the order was REJECTED. Paid 1,000, cancel, reopen: customer wallets 2,000.00 (general 1,000 + PO 1,000) for 1,000 received, Finance > Ledger 'Variance: 1,000.00'. Choice (wallet model: PO wallet = payments dedicated to that PO; customer general wallet = money not linked to a PO): the reopened order's payments are dedicated to it again, so **the reopen takes the moved money back from the general wallet onto the order** (ledger TRANSFER 'Reopened PO X: paid amount taken back from the customer general wallet' SELF -> ORDER, order log 'Reopen: paid amount N L.E. taken back ...', `paymentMovedToWallet(LE)` cleared; stored bucket and stored total both follow). It takes back only what the spendable general wallet holds (`availableGeneralWallet`, rule G1, as void / refund / pay-from-wallet); a part the customer spent (pay-from-wallet on another PO) or got refunded meanwhile stays recorded as `paymentMovedToWallet` (log 'Reopen: X L.E. of the paid amount is no longer in the customer general wallet (spent or refunded); it stays off this order, which shows it as unpaid.'), so the general wallet never goes below zero and the reopened order shows that part in AR.
  - **Moved money is off the PO whatever the status:** `orderPaidIn` (server), `orderPaidInAP`, `orderPaidInLE` (shared/arap.js) subtract surplus moved + paid moved for every status (a REJECTED order still floors at 0). Before the fix this only mattered for REJECTED orders; now it covers the left-over part of a partial reopen and orders reopened by v1.0001219 or older (their moved money is in the general wallet: the order reads it as unpaid instead of counting it twice; no data migration). `isOrderFullyPaid` (non-REJECTED) and `moveOrderSurplusToGeneralWallet` (OC and L.E.) take the left-over moved part off the payments too, so a payment that replaces spent credit is not a surplus.
  - **Cancel moves only what the PO still holds:** payments - surplus already moved (R30) - paid money of an earlier cancel still in the general wallet. Before, (a) a cancel of an overpaid order moved the whole payment although the surplus was already in the general wallet (paid 1,340 on 1,140: general wallet 1,540.00 for 1,340 received; found while testing, same class as N1, the validator should confirm), and (b) a second cancel after a reopen moved nothing (`!order.paymentMovedToWallet`), so a payment made after the first reopen stayed on the cancelled order. The log names the surplus ('... The surplus 200 was already there.'); the stored total `walletBalance` now follows the bucket on the cancel as well.
  - **Void of a payment on a reopened order with a left-over moved part:** the refund-from-wallet branch refunds the moved part as before; the rest of the voided cash was on the order again and gets the normal 'Payment VOIDED' DEDUCTION entry (REJECTED orders unchanged).
  - **Unchanged on purpose:** round 16 kept-supplier-PO logic (`releaseSupplierAllocationsOfOrder` / `reattachKeptSupplierAllocations`, `keptSupplierPos`, AP and Ledger kept-cost line; FB01-FB94 unchanged); supplier money released by a cancel is not put back on the reopened order (only onto kept POs). Seen, not changed: every cancel prefixes the order and customer reference with `rej_<date>_` again and the reopen keeps the prefix (`rej_..._rej_..._INT-...` after three cancels); a sandbox reopen tries the rollback e-mail alert (SMTP auth fails, ~8 s per reopen).
  - **Probes (:5015, pre = v1.0001219, fix = v1.0001220; customer wallets / general wallet / PO wallet / AR / Cash):** paid 1,000 on 1,140, cancel, reopen: pre 2,000 / 1,000 / 1,000 / 140 / 1,000, fix 1,000 / 0 / 1,000 / 140 / 1,000; paid 1,340 on 1,140, cancel: pre 1,540 / 1,540 / 0 / 0 / 1,340, fix 1,340 / 1,340 / 0 / 0 / 1,340; paid 600, cancel, reopen, pay 300, cancel: pre general 600 + 300 left on the cancelled PO, fix general 900; credit 1,140 spent 570 + refunded 270, reopen: pre 2,010 / 300 / 1,140 / 0 / 870, fix 870 / 0 / 300 / 840 / 870.
  - **Sheets:** new FB95-FB99 (FB95 normal path paid 1,000 -> cancel -> reopen -> pay the rest, Initial Balances; FB96 partial: credit partly spent by pay-from-wallet and refunded, reopen takes back 300, 840 stays off the order, paying it is no surplus; FB97 double cycle cancel / reopen / pay / cancel / reopen, then cancel + void + reopen; FB98 neighbours: overpaid order cancel (surplus not credited twice), unpaid order cancel / reopen, paid outsourcing order with a kept delivered supplier PO (AP 437.76 stays, customer money back on the order); FB99 Finance > Ledger balanced after cancel / reopen / partial reopen and Initial Balances, 1366 / 375 / 768 px). API steps FB95-FB98 in `run_fb.py`, UI steps FB99 in `ui_fb.py --r17`. On v1.0001219 FB95-FB98 give 7/20; on v1.0001220 20/20, FB99 UI 5/5. Full runs on v1.0001220: API FB01-FB98 491/491, UI 112/112 (375 / 768 / 1366 px), tsc 83 (= baseline); USD order (rate 50) paid 80 USD, cancel, reopen: general wallet 4,000 -> 0, PO wallet 4,000, AR 1,700.
- **Round 18 (v1.0001221, validator 15e on v1.0001220: gaps G1-G5 on the reopen / cancel / void handling of the paid money a cancel moved; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owners fin1 / admin; live DB md5 unchanged):**
  - **One marker model (order fields, all server-owned, refused on the generic order create / edit like the other moved-to-wallet figures):** `paymentMovedToWallet(LE)` = all paid money that is off the order (the credit of the current cancel + money of an earlier cancel that a reopen could not take back, spent or refunded there; `orderPaidIn` / `orderPaidInAP` / `orderPaidInLE` unchanged). New `paymentMovedByCancel(LE)` = what THIS cancel moved to the customer general wallet (set by `reject-order`, reduced by a void while cancelled, deleted by `rollback-to-logged`). Left-over = `paymentMovedToWallet - paymentMovedByCancel`. New payment flag `paidBeforeMovedLeftover` = the payments that existed at a reopen that could not take back the whole credit (set by that reopen). An order cancelled before v1.0001221 has no `paymentMovedByCancel`: all of its moved money counts as the credit (old behaviour).
  - **G1 second rollback:** `rollback-to-logged` takes money back only when the order WAS cancelled (`rollbackOld.status === REJECTED`) and at most `paymentMovedByCancel` (never more than the spendable general wallet). Before, every rollback of an order with a moved amount took money back: after a partial reopen + payment of the 840 + an unrelated advance of 1,000, a second rollback (from LOGGED) took 840 of the advance (general 160, PO wallet 1,980, marker cleared); now general 1,000, PO wallet 1,140, marker 840 (unpaid variant: general 1,000, AR 840).
  - **G2 old left-over vs this cancel:** the cancel still moves payments - surplus - everything already off the order, and records that amount as its credit; the reopen takes back min(credit, spendable general wallet). L.E. case (partial reopen 840 left, pay 1,040 = 840 + 200 surplus, cancel, reopen): before general 0 / PO wallet 1,340 / moved 640, now general 200 / PO wallet 1,140 / moved 840 / surplus 200. USD case (228 USD at 50): before PO wallet 12,010.00 for gross 11,400.00 and general 0, now PO wallet 11,400.00, general 610.00, moved 79.8 USD / 3,990.00 L.E.
  - **G3 void on a reopened order:** one plan (`vPlan`) for the refusal check and the void. The voided payment's money comes from (a) the R30 surplus it no longer covers (computed without the left-over), (b) on a cancelled order the credit of this cancel, (c) the left-over. On a reopened order (c) applies only to a payment flagged `paidBeforeMovedLeftover` (or, on an order without any flag, every payment = old behaviour); a later payment is voided as usual (cash part DEDUCTION out of the bank, wallet part back to its wallet bucket, marker unchanged). F1 (void of a later 840 cash): before refused 'takes back 840.00 ... (the PO surplus moved there)', now 200, DEDUCTION 840, moved 840, AR 840. F2 (same + unrelated advance 1,000): before REFUND 840 'cancelled PO', general 160, moved 0, AR 0; now general 1,000, moved 840, AR 840. E5 (void of a later pay-from-wallet 540): before general 0, AR 0, marker cleared; now general 540, AR 540, marker 540. A flagged payment keeps the v1.0001220 behaviour (its spent part comes back from the general wallet as a REFUND, the rest is a DEDUCTION; refused when the general wallet lacks it).
  - **G4 void on a cancelled overpaid order:** the cancelled-order branch takes (cash part - surplus already taken back) from the general wallet, so the surplus is never taken twice, and the REFUND row states the whole cash part. Paid 1,000 + 340 (surplus 200), cancel, void the 340: before general 800, moved 800, PO wallet 200 on the cancelled order, Ledger variance 200; now general 1,000, moved 1,000, PO wallet 0, Ledger balanced. Single 1,340 voided while cancelled: REFUND row 1,340 (was 1,140).
  - **G5 and suggestions:** cancel and reopen logs name the order currency and add the L.E. value on a foreign-currency order ('Reopen: paid amount 228 USD (11400.00 L.E.) taken back ...', 'Paid amount 200 USD (10000.00 L.E.) moved ...'; L.E. orders keep the old text); the cancel log names an earlier left-over; a reopen that again cannot take back everything says how much is off the order in all; the void refusal on a reopened order names the spent credit of the earlier cancel instead of 'the PO surplus moved there' (texts on a cancelled order and for a plain surplus unchanged). A second cancel replaces the `rej_<date>_` prefix instead of stacking it. The rollback alert e-mail gets the request, so it is simulated in sandbox mode (live mode unchanged).
  - **Unchanged on purpose:** FB01-FB99 figures (API FB01-FB98 491/491 on v1.0001221 before the new sheets), overpaid cancel moves 1,140 (general wallet 1,340), USD single cycle, void after a later advance (flagged payment), round 16 kept-supplier-PO logic; a void on a cancelled order still leaves the wallet part of a pay-from-wallet payment in the general wallet (no return to a project bucket), as before.
  - **Sheets:** new FB100-FB105 (FB100 G1 second rollback with paid / unpaid left-over; FB101 G2 L.E. surplus case + Initial Balances; FB102 G2 USD case + currency in the logs; FB103 G3 voids: later cash, later cash with an advance, later pay-from-wallet, flagged payment refused with the new text, then allowed after an advance; FB104 G4 two payments + void of the 340, reopen, single 1,340 REFUND row; FB105 neighbours: void role gate, one rej_ prefix, repeated partial reopen, PUT of the credit refused). API steps in `run_fb.py` (FB100-FB105), UI checks `ui_fb.py --r18` (Ledger balanced after FB101 / FB104 at 1366 and 375 px, Initial Balances after FB101). On v1.0001220 FB100-FB105 give 8/30; on v1.0001221 30/30. Full runs on v1.0001221: API FB01-FB105 521/521, UI 116/116 (112 + 4 new, 375 / 768 / 1366 px), tsc 83 (= baseline).
- **Round 19 (v1.0001222, validator 16 on v1.0001221 'not approved': G1b, G3b, G5 remainder; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owners fin1 / admin; live DB md5 unchanged):**
  - **G1b, a cancel that moves nothing:** `reject-order` now always writes `paymentMovedByCancel = 0` / `paymentMovedByCancelLE = 0` before it moves anything (before: it deleted both fields, and a later `rollback-to-logged` read the missing field as an order of an earlier version = all moved money is credit). Pay 1,000, cancel, refund 1,000, reopen (takes 0), cancel again (moves nothing), unrelated advance 1,000, reopen: before TRANSFER 1,000 'taken back', general wallet 0, PO wallet 1,000, AR 140, moved cleared; now nothing taken, general wallet 1,000, PO wallet 0, AR 1,140, moved 1,000. An order without the field (cancelled before v1.0001221) keeps the old reading.
  - **G3b, per-payment share of the left-over:** the yes/no payment flag `paidBeforeMovedLeftover` (v1.0001221, never pushed) is replaced by an amount per payment, `payments[].movedLeftoverLE` (L.E., server-owned: payments change only through the money actions). A reopen that cannot take back the whole credit spreads the new left-over (so that the shares add up to `paymentMovedToWalletLE` after the reopen) over the payments with `spreadMovedLeftoverLE`: in proportion to what each payment still held on the order for that cancel = its L.E. value minus its share so far minus its part of the R30 surplus (the surplus is the newest payments), two decimals, the cent rest on the largest part. A void (`cancel-payment`) on an order with shares takes back from the general wallet only the voided payment's own share (first), then, on a cancelled order, this cancel's credit; a share the void could not take (cash part used by the surplus step) moves to the remaining payments; when nothing is off the order any more the shares are cleared. An order without shares (earlier versions) keeps the v1.0001221 rule (credit first, then the whole left-over; a flagged payment only when flags exist). P2 (P1 1,140; partial reopen 840 off; P2 840; cancel #2; refund 100; reopen #2: 940 off): shares 866.32 / 73.68; void P2 with an empty wallet: refused 'takes back 73.68 L.E.' (before 840.00); after an advance of 1,000: REFUND 73.68 + DEDUCTION 766.32, general wallet 926.32, moved 866.32, PO wallet 273.68 (before REFUND 840, general wallet 160, moved 100, PO wallet 1,040). Two payments 500 + 640 with 840 off: shares 368.42 / 471.58, voids in either order end the same (general wallet 1,160, AR 1,140). Overpaid chain (1,140 + 300 surplus, cancel, refund 1,000, reopen 440): share [700, none]; voiding the 300 takes only the surplus.
  - **G5 remainder:** void logs carry the order currency ('Payment of 40 USD (2000.00 L.E.) VOIDED: ...', 'Payment of 340 L.E. VOIDED: ...', 'Payment voided: 12.00 USD (600.00 L.E.) of the surplus taken back ...', L.E. order '200.00 L.E. of the surplus'). A void refusal that takes more than one part names each part with its amount, in the order the void takes them ('takes back 1140.00 L.E. ... (840.00 L.E. of the paid money of an earlier cancel ...; 300.00 L.E. of the paid money of the cancelled PO moved there)', '(200.00 L.E. of the PO surplus moved there; 140.00 L.E. of the paid money of the cancelled PO moved there)'); a single-part refusal keeps its text (the total is its amount).
  - **Open (not changed, ruling needed):** `rollback-to-logged` has no role gate (`ACTION_ROLE_GATES`): sales1 can reopen a cancelled order and so move customer money from the general wallet onto the order. A gate (finance / management / admin, at least for a cancelled order) would change existing flows and platform tests that reopen as other roles; left for a user ruling.
  - **Unchanged on purpose:** FB01-FB105 figures (FB100 steps 1-2 and FB105 step 5 now read the share instead of the flag; FB103 step 4 text unchanged: single-part refusal), adv.py A/A2/B/B2/B3/C/D/E/F1/F2/G identical to v1.0001221 apart from the D6 refusal text (same amount); kept-supplier-PO logic, overpaid cancel, USD cycle.
  - **Sheets:** new FB106-FB110 (FB106 G1b cancel moving nothing + unrelated advance + void while cancelled; FB107 G3b void of the later payment after two partial reopens, refusal 73.68, then REFUND 73.68 / DEDUCTION 766.32 + Ledger at 1366 / 375 px; FB108 P4 two payments with own shares voided in both orders + Ledger; FB109 P8 chain full reopen / surplus / partial reopen, share skips the surplus payment; FB110 G5 currency in the void logs (USD, L.E.) and a two-part refusal with amounts). API steps in `run_fb.py` (FB106-FB110), UI checks `ui_fb.py --r19` (FB101 / FB104 of round 18 + FB107-5 at 1366 / 375 px + FB108-3). Full runs on v1.0001222: API FB01-FB110 546/546 (FB106-FB110 25/25), UI 119/119 (116 + 3 new), tsc 83 (= baseline), validator 16 probes P1-P8 and adv.py A-G all balanced (Cash / Bank = customer wallets, no money held by a cancelled order).
- **Round 20 (v1.0001223, validator 17 on v1.0001222 'not approved': G3c, G3d; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owners fin1 / admin; live DB md5 unchanged):**
  - **G3c, the surplus step of a void:** a void (`cancel-payment`) on a normal PO first takes back the R30 surplus the order no longer covers without the payment. It computed the money still on the order as all payments minus the voided one minus the WHOLE left-over (`paymentMovedToWallet - paymentMovedByCancel`), the voided payment's own share included: the surplus kept was too low, the surplus taken too high, and the payment's share was only partly taken; the untaken share was spread over ALL payments, also one recorded after the reopen (which never existed at the cancel). Example X1 (gross 1,140; P1 1,000 + P2 140; cancel; refund 1,100; reopen takes 40; shares 964.91 / 135.09; P3 1,140 after the reopen, surplus 40; advance 1,000): voiding P2 took 40 surplus + 100 share and gave P3 34.04; the end figures depended on the order of the voids (general wallet 865.96 vs 864.91). Now the step subtracts only the OTHER payments' left-over (left-over minus this payment's share, in the order currency and in L.E.), so the share is taken in full (P2: REFUND 135.09, DEDUCTION 4.91, surplus kept 35.09) and both orders end alike (general wallet 864.91, moved 964.91, PO wallet 35.09, AR 1,104.91). X9 (P1 140 + P2 1,000, P3 2,000 after the reopen, surplus 900): P2's void is REFUND 964.91 / DEDUCTION 35.09, the order keeps surplus 864.91, P3 has no share and a refused P3 void names 864.91 of the PO surplus. A share a void still cannot take (only when the stored surplus no longer fits the payments) is re-spread with `spreadMovedLeftoverLE(order, d, { holdersOnly: true })` over the payments that already carry a share; a payment without one never gets one (also not as the fallback base).
  - **G3d, staying on the share model:** `spreadMovedLeftoverLE` sets `order.movedLeftoverShared = true`; `hasMovedLeftoverShares` is true with the marker or with any payment share, so the rule of an earlier version (whole left-over, every payment) applies only to an order without any share data. Wallet-transfer rows INTO the PO (`payments[].transfer`, amount > 0) now hold their own share like cash payments (rows out of the PO hold none); they cannot be voided, so their share simply stays off the order. Example X2 / X2b (advance 1,040 transferred into the PO + cash 100; cancel; refund 840; reopen): shares 766.32 / 73.68 (before: the cash payment 840, more than its amount); the cash void after an advance is REFUND 73.68 / DEDUCTION 26.32 (moved 766.32); a later payment of 840 is voided as usual: DEDUCTION 840, general wallet and moved unchanged (before: REFUND 740 of unrelated advance money from the general wallet + DEDUCTION 100). `clearMovedLeftoverShares` drops the shares and the marker when nothing is off the order any more (reopen that takes everything back, void that takes the last of it). The marker is server-owned: the generic `POST /api/v1/orders` drops it, the generic `PUT /api/v1/orders/:id` keeps the stored value (like `keptSupplierPos`).
  - **Not changed:** the rollback-to-logged role gate (open user ruling); the reopen spread itself (proportional to what each payment held for the cancel, surplus = newest payments), the order of the parts a void takes (own share, then this cancel's credit, surplus on a cancelled order), refusal texts; FB01-FB110 figures; validator 16 probes P1-P8 and adv.py A-G identical to v1.0001222.
  - **Sheets:** new FB111-FB116 (FB111 X1 voids in both orders; FB112 X1b later payment refused for the PO surplus 35.09, then voided, then P1 refused for its share 964.91 and voided, share model cleared; FB113 X9 surplus 900, both orders with the refusals; FB114 X2 / X2b wallet-transfer row holds 766.32, cash share 73.68, transfer void refused, later payment void DEDUCTION 840; FB115 regression: later payment void on a share order (X8), marker server-owned on generic POST / PUT, cleared with the last share, full reopen writes none; FB116 X1 in USD at rate 50, shares in L.E., surplus 7.02 USD kept, both orders). API steps in `run_fb.py` (FB111-FB116: 30/30 on v1.0001223, 8/30 on v1.0001222), UI checks `ui_fb.py --r20` (round 18-19 checks + FB111-4/5 at 1366 / 375 px, FB113-4, FB114-5 at 1366 / 768 px; default page timeout 90 s via UI_TIMEOUT_MS because of the host load). Full runs on v1.0001223: API FB01-FB116 576/576 (FB111-FB116 30/30), UI 126/126 (119 + 7 new), tsc 83 (= baseline), validator 16 probes P1-P8 and adv.py A-G identical to v1.0001222 (Cash / Bank = customer wallets, no money held by a cancelled order), validator 17 sequences X1 (both orders), X1b, X9, X2 / X2b, X8 as expected.
- **Round 21 (v1.0001224, validator 18 on v1.0001223: G3e; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owners fin1 / admin; live DB md5 unchanged):**
  - **G3e, a surplus moved BEFORE a cancel:** the surplus step of a void computed what the order keeps above its gross only from the payments after the void (`keepSOC = max(0, paidNow - gross)`). After a partial reopen of an order that was overpaid before the cancel, the order holds less than its gross while `surplusMovedToWallet` still records the old surplus (stale): every void then took the WHOLE surplus back, whichever payment was voided, while the reopen spread (`spreadMovedLeftoverLE`) counts that surplus as the newest payments' money. Example X10 (gross 1,140; P1 1,000 + P2 340, surplus 200; cancel; refund 1,000; reopen takes 340, 800 off; shares 701.75 / 98.25): voiding P1 with 750 in the general wallet was refused for 901.75 (200 surplus + 701.75 share); with 2,000 it left general wallet 1,098.25 / PO wallet 241.75 / AR 898.25 / surplus 0. Now the step takes back (covered surplus before - covered surplus after) + the voided payment's OWN slice of the stale part: covered before = max(0, all payments - whole left-over - gross), stale = max(0, surplus - covered before), sliced newest first over the payments (free = payment L.E. - its share) by the new `surplusSlicesLE`, the same rule the spread uses. X10: P1's void is REFUND 701.75 / DEDUCTION 298.25, surplus 200 kept (general wallet 48.25 or 1,298.25, PO wallet 41.75, AR 1,098.25); P2's void takes surplus 200 + share 98.25; both void orders end alike. N9 (two cycles, stale surplus 40 of P3): P1's void is REFUND 981.53 / DEDUCTION 18.47 (was 960 / 40 with a re-spread of 21.53), surplus 40 stays with P3. A surplus that fits the payments has no stale part: figures unchanged (X1, X9, FB111-FB116, N16).
  - **Reopen mark:** the reopen spread marks every payment that existed at that reopen (`payments[].movedLeftoverAtSpread = true`, also a payment whose share is 0 because it was wholly surplus); the stale slices of a void (and the surplus of a `holdersOnly` re-spread) are taken from the marked payments first, newest first, and only then from the others, so a payment recorded after the latest reopen never holds an earlier surplus (N9 + P4 100 later: P4's void is DEDUCTION 100 with the general wallet unchanged, v1.0001223 took the surplus 40; after P1-P3 are voided P4's 100 stays on the order). An order without marks (earlier version) takes the payments with a share first. The mark is server-owned (payments are written only by the money actions; the generic order PUT / POST refuse any payments change) and is cleared with the shares (`clearMovedLeftoverShares`).
  - **Not changed:** the rollback-to-logged role gate (open user ruling); the reopen spread figures (shares), the order of the parts a void takes, refusal texts, voids on a cancelled (REJECTED) order (its surplus fits: no stale part), FB01-FB116 figures; validator 16 probes P1-P8, adv.py A-G, validator 17 X1-X9 and validator 18 N2 / N11 / N13 / N15 / N16 output identical to v1.0001223.
  - **Sheets:** new FB117-FB122 (FB117 X10 with 750: P1 void keeps the surplus, P2 refused for 200 + 98.25, both orders; FB118 X10 with 2,000, both orders, no refusal; FB119 N9 two cycles, stale surplus 40 stays with P3, both orders; FB120 negative: a payment after the latest reopen never holds the stale surplus, no reopen mark; FB121 X10 in USD at rate 50 (surplus 40 USD, shares in L.E.); FB122 regression: wholly-surplus payment voided last keeps its surplus (FB109 chain in the other order), fitting surplus X1, cancelled overpaid order void, full reopen writes no mark, reopen mark server-owned). API steps in `run_fb.py` (FB117-FB122: 30/30 on v1.0001224, 8/30 on v1.0001223), UI checks `ui_fb.py --r21` (round 18-20 checks + FB117-2 at 1366 / 375 px, FB119-4 at 1366 / 768 px, FB121-2). Full runs on v1.0001224: API FB01-FB122 606/606 (FB117-FB122 30/30), UI 131/131 (126 + 5 new: FB117-2 at 1366 / 375 px, FB119-4 at 1366 / 768 px, FB121-2; the Ledger card shows the general wallet outside any PO, 48.25 / 482.46), tsc 83 (= baseline, same error set), probes as above (Cash / Bank = customer wallets in every probe, no money held by a cancelled order).
- **Round 22 (v1.0001225, validator 19 on v1.0001224 'not approved': G3g, G3f; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owners fin1 / admin; live DB md5 unchanged):**
  - **G3g, the stale-surplus slice only on the share model (regression of v1.0001224):** the round-21 rule (a surplus the order no longer covers is the newest payments' money, a void takes back only its own slice) also ran on a plain order that never had a cancel or reopen. Any order whose gross went up after an overpayment has such an uncovered surplus. Example V5: line 8 pcs (gross 912), P1 500 + P2 640 (surplus 228 to the general wallet), line back to 10 (gross 1,140: PO wallet 912, AR 228), advance 2,000, void P1: v1.0001224 kept the 228 in the general wallet (general wallet 2,228.00, PO wallet 412.00, AR 728.00) although P2 alone (640) has no excess over the price. Now the stale part is computed only when the order is on the share model (`hasMovedLeftoverShares`: shares / `movedLeftoverShared`); otherwise the v1.0001223 rule applies (surplus kept = what the remaining payments hold above the gross, the R30 drop): general wallet 2,000.00, PO wallet 640.00, AR 500.00, surplus 0, log '228.00 L.E. of the surplus taken back'. Gross raised part of the way (9 pcs, gross 1,026): v1.0001224 took 114, now the whole 228 (refused while the general wallet holds less).
  - **G3f, a payment recorded after the latest reopen never holds an earlier surplus (also not on its void):** when a later payment re-covered the order (made it overpaid again), the stale surplus of the payments of the reopen counted as covered before the void and the void took the WHOLE surplus back. Example V2 (X10, then P3 1,000 after the reopen: it fills the 800 still owed and moves 200, surplus 400; advance 3,000): voiding P3 took 400 (general wallet 2,800.00, PO wallet 540.00, AR 600.00, surplus 0). Now the reopen spread records the surplus the payments of that reopen hold (`order.surplusAtSpread` / `surplusAtSpreadLE`, order currency / L.E., server-owned: dropped by the generic POST, the stored value kept by the generic PUT, cleared with the shares by `clearMovedLeftoverShares`), and the void surplus step treats the order as the sequence of events: the payments of the reopen hold that surplus (covered part + stale part, sliced newest first as in round 21), a later payment first fills what the order is still owed and only its rest is its own surplus (exactly what record-payment moved). Surplus kept after a void = the larger of (a) the marked payments' surplus after the void (their covered part + their stale part without the voided payment's own slice; for a later payment unchanged) and (b) what all remaining payments hold above the gross; (a) is then stored as the new `surplusAtSpread`. V2: P3's void takes back 200 (general wallet 3,000.00, PO wallet 340.00, AR 800.00, surplus 200), then P1 / P2 give the X10 figures (2,298.25 / 41.75 / 1,098.25, then 2,000 / 0 / 1,140). P3 900 (moved 100): its void takes 100 (v1.0001224: 300). P3 700 (moved nothing, re-covered 100 of the stale part): its void is DEDUCTION 700 with the general wallet unchanged (v1.0001224 took 100). Voiding P1 while a later payment is on the order now gives the figures of voiding P1 before that payment was recorded (V2 P1 first: general wallet 2,298.25, PO wallet 1,041.75, AR 98.25, surplus 200; v1.0001224: 2,200.00 / 1,140.00 / 0.00 / 101.75). Without a later payment (b) is never above (a) and (a) equals the v1.0001224 figure, so X10, N9, N9 + P4, X1-X9, FB109 / FB111-FB122 are unchanged. A void on a cancelled (REJECTED) order and an order of an earlier version without the field keep the v1.0001224 rule; they only lower a stored `surplusAtSpread` to the surplus the order still records.
  - **Not changed:** the rollback-to-logged role gate (open user ruling); the reopen spread figures (shares, marks), the order of the parts a void takes, refusal texts, record-payment; validator 16 probes P1-P8, adv.py A-G, validator 17 X1-X9 and validator 18 / 19 N2 / N9 / N9 + P4 / N11 / N13 / N15 / N16 / X10 / V1 / V3 / V4 output identical to v1.0001224 (ids and receipt numbers aside); V2 and V5 as above.
  - **Open (ruling):** validator 19 noted a possible conflict between the round-21 convention (a surplus moved before a cancel stays with the newest payment of the reopen, so the general wallet keeps it while the remaining payment is below the price, X10 / FB109 chain) and the wallet-model wording 'customer general wallet = excess paid over the price'. Round 22 keeps the round-21 rule on share-model orders and restores the wallet-model (v1.0001223) rule on plain orders, as the gap file states; one rule for both needs the user's word.
  - **Sheets:** new FB123-FB128 (FB123 G3g plain order, gross raised after the overpayment, P1 void takes the 228 back, both orders; FB124 G3g gross raised part of the way, refusal for the whole 228 with 128 in the general wallet, fitting surplus R30 drop; FB125 G3f V2, P3 1,000 void takes back 200, then X10 figures, P3 900 takes back 100; FB126 G3f P3 700 re-covers without moving, void takes nothing, P1 first = the order of events; FB127 G3f in USD at rate 50, 40 USD (2,000.00 L.E.) taken back, P1 first; FB128 regression: N9 + P4, V3, server-owned surplusAtSpread, cleared with the shares, V4 cancelled-order path). API steps in `run_fb.py` (FB123-FB128: 30/30 on v1.0001225, 12/30 on v1.0001224), UI checks `ui_fb.py --r22` (round 18-21 checks + FB123-3 at 1366 / 375 px, FB125-2 at 1366 / 768 px, FB127-2; --r22 subset 24/24). Full runs on v1.0001225 (sequential, nothing else on the copy instance): API FB01-FB128 636/636 (FB123-FB128 30/30), UI 136/136 (131 + 5 new), tsc 83 (= baseline, same error set), `node --check server.js` ok; the old sheet files FB01-FB122 and the other design2 sheets are byte-identical after the generator run.
- **Round 23 (v1.0001226, validator 20 on v1.0001225 'not approved': G3f-c; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owners fin1 / admin; live DB md5 unchanged):**
  - **G3f-c, a void while the order is cancelled again keeps the round-22 surplus rule:** round 22 left the cancelled (REJECTED) order on the v1.0001224 rule (`useSM = perPay && hasMarks && !rejected && ...`). With a payment recorded after the latest reopen, that rule counts the later payment as covering the stale surplus, takes the WHOLE surplus back and pays less of the cash part from this cancel's credit, so the reopen afterwards took the larger credit back onto the order and the figures differed from voiding the same payment in the LOGGED state. Probe W4 (X10 = P1 1,000 + P2 340 on 1,140, cancel, refund 1,000, reopen; P3 1,000 after the reopen moves 200, surplus 400; advance 3,000; cancel #2, credit 1,140): void P3 while cancelled, reopen: v1.0001225 general wallet 2,800.00 / PO wallet 540.00 / AR 600.00 / surplus 0 (400 taken back, credit 1,140 -> 540); void P1 while cancelled, reopen: 2,200.00 / 1,140.00 / 0.00 / 101.75. Now the surplus keep of round 22 ((a) the marked payments' surplus after the void, (b) what the remaining payments hold above the gross, the larger one) also runs on a cancelled order (`!rejected` dropped): the money counted on the order is the same there, because `leftOC` / `leftLE` are the old left-over only (this cancel's credit is not part of it) and the later payments are kept out of the marked payments' covered part. The rest of the cash part still comes from this cancel's credit (`fromC`), the whole cash part is still refunded from the general wallet (REFUND row, as before). W4: void P3 while cancelled takes back 200 of the surplus and 800 from the credit (credit 340), the reopen gives 3,000.00 / 340.00 / 800.00 / 200 (= void P3 in the LOGGED state, cancel #2, reopen = P3 never paid); void P1 while cancelled takes back 200 of the surplus, its share 701.75 and 98.25 from the credit (credit 1,041.75), the reopen gives 2,298.25 / 1,041.75 / 98.25 / 200 (= void P1 in the LOGGED state, cancel #2, reopen). Cash / Bank = customer wallets in every state. A cancelled order without a later payment gives the v1.0001225 figures (V4 / FB128 step 5 unchanged: without a later payment (a) is the v1.0001224 figure and (b) is never above it); an order of an earlier version without `surplusAtSpread` and a later payment, and an order with no reopen marks, keep the v1.0001224 rule as before. The round-22 sentence 'A void on a cancelled (REJECTED) order ... keep the v1.0001224 rule' is superseded for the cancelled order.
  - **Not changed:** the reopen spread, record-payment, the refusal check and its texts (they now name the round-22 parts on a cancelled order too: FB133 '200.00 L.E. of the PO surplus; 800.00 L.E. of the paid money of the cancelled PO', v1.0001225 400.00 / 600.00), the role gate (cancel-payment is finance; the rollback-to-logged role gate stays an open user ruling). Validator 16-20 probe set re-run on v1.0001226 (P1-P8, X1-X10, adv A-G, N2 / N9 / N9 + P4 / N11 / N13 / N15 / N16, V1-V5, V2 all six void orders, ALL_COMMUTE 53, ALL_UNDO 57, W1 / W3 / W5 / W8 / W9 / W10 / W13): normalised output identical to validator 20's v1.0001225 run except W4 E1 / E3, which now equal W4 U / E4.
  - **Older issue noted, not fixed (validator 20 W5f, pre-existing since v1.0001224):** X10 + 300 moved out of the PO by wallet transfer, then void P1 (no later payment): PO wallet -258.25, AR 1,398.25. The transfer-out refusal checks only the paid-in money (40 >= 0), not paid-in minus the remaining share (40 - 98.25) and the stale surplus. Candidate for a later round; needs its own validator figures.
  - **Sheets:** new FB129-FB134 (FB129 W4 E1: cancel #2, P3 voided while cancelled, reopen 3,000 / 340 / 800 / 200, then X10 voids; FB130 W4 E3: P1 voided while cancelled, reopen 2,298.25 / 1,041.75 / 98.25 / 200, P3 void = {P1, P3} LOGGED figures, LOGGED-first reference; FB131 second reopen: cancel #3, P1 voided while cancelled, reopen = X10 P1 figures, both voids while cancelled in either order; FB132 USD at rate 50: 40 USD (not 80) taken back, reopen = FB127 step 2, P1 variant = FB127 step 5; FB133 refusal with 840.00 in the general wallet (P3 needs 200 + 800, P1 needs 200 + 701.75 + 98.25), sales1 403, then the void and the reopen = 'P3 never paid, 340 refunded'; FB134 edges P3 900 / 700 / 1,500 moved 100 / 0 / 700, reopen 3,000 / 340 / 800 / 200, LOGGED-first reference). FB123 step 1 text: stray ';' before the final '.' removed (no figure change). API steps in `run_fb.py` (FB129-FB134: 30/30 on v1.0001226, 9/30 on v1.0001225: every sheet fails there, 21 steps), UI checks `ui_fb.py --r23` (round 18-22 checks + FB129-3 at 1366 / 375 px, FB130-2 at 1366 / 768 px, FB132-3).
  - **Full runs on v1.0001226** (sequential, nothing else on the copy instance): API FB01-FB134 666/666 (FB129-FB134 30/30), UI `--r23` subset 29/29 (24 round 18-22 checks + 5 new), tsc 83 (= baseline, same error set), `node --check server.js` ok; the full UI suite (136 + 5 checks) was still running at commit time with 0 FAIL (44 PASS at 11:10; `/home/erp/qc/fb/ui_fb.r23-full.out`); the old sheet files except FB123 (text nit) and the other design2 sheets are byte-identical after the generator run.
- **Round 24 (v1.0001227, supervisor ruling 2026-11-11: rollback-to-logged role gate; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owner fin1; live DB md5 unchanged):** see section 'Order rollback to Logged: role gate (v1.0001227)' below.
  - **Change:** `rollback-to-logged` joins `ACTION_ROLE_GATES` with the reject-order roles (`ORDER_CANCEL_ROLES`, shared with the UI in `shared/orderPermissions.js`); the generic order edit to status LOGGED uses the same gate; the Technical Review and Procurement rollback buttons are hidden for the other roles. No calculation changed.
  - **Sheets:** new FB135-FB140 (FB135 allowed roles sales1 / planner1 / fin1 / mgmt1 / admin + reopen of a paid cancelled order; FB136 refused roles proc1 / inv1 / factory1 / ship1 / crm1 on the action, the generic edit and the reopen; FB137 UI buttons (Procurement 1366 / 375 px, Technical Review opened to procurement, planner1 rollback through the dialog); FB138 allowed role but blocked by the state (cancelled order on the generic edit, active PO lock, rolled-back lock, hold); FB139 regression (cancel gate and money, order lock after Technical Review, other gated actions); FB140 two-role users pf1 / pc1, 13-user cancel = rollback matrix, a refused rollback leaves no trace). API steps in `run_fb.py`, UI checks `ui_fb.py --r24` (FB137 steps 1-5, FB138 steps 3-4).
  - **Full runs on v1.0001227:** API FB01-FB140 696/696 (FB135-FB140 30/30; on v1.0001226 FB135-FB140 give 17/30: the 13 gate steps fail, FB135 / FB139 / FB138 steps 1-4 pass on both), UI `--r24` 7/7 (on v1.0001226 proc1 sees 'Rollback Order' in Procurement and 'Rollback to Logged Registry' in Technical Review), tsc 83 (= baseline), `node --check server.js` ok; full UI suite 148/148 (141 + 7 new; `/home/erp/qc/fb/ui_fb.r24-full.out`, `ui-results-r24full.json`); fbexec FB135-FB140 30/30 (`/home/erp/qc/fb/fbexec.r24.out`; `/home/erp/qc/fbexec.py` now reads `ui_fb.r24-full.out`). The Procurement screen scrolls sideways at 375 px (page 565 px) on v1.0001226 as well: recorded in FB137 step 1, not part of this change.
- **Round 25 (v1.0001228, validator r24b: the rollback-to-logged default classification; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owner fin1; live DB md5 unchanged):** see section 'Order rollback to Logged: classification (v1.0001228)' below.
  - **Change:** in `rollback-to-logged` an order whose `blanketOrder` flag was never set defaults to `Boolean(order.contractId)` only (before: `contractId || blanketContractId || any OUTSOURCING line`, commit fc8f38b); `payload.isBlanket` stays authoritative. No other code changed; no calculation rule changed (the AR / wallet code already reported normal orders on line values, it was fed the wrong flag).
  - **Sheets:** new FB141-FB146 (FB141 OS12-like reopen of a cancelled Outsourcing order paid 40,000.00 of 50,787.00: committed 50,787.00 / receivable 10,787.00 / overpaid 0.00, processed again; FB142 rollback without cancel by planner1 / fin1 / mgmt1, twice, explicit isBlanket false / true; FB143 mixed Trading + Outsourcing order reopened and processed again up to an issued PO, Manufacturing + Outsourcing and Manufacturing-only rollbacks; FB144 regression: genuine blanket root, call-off with an Outsourcing line stays a call-off (callOffOf kept), finance close of the contract, contract-linked order (contractId) defaults to blanket; FB145 Outsourcing order vs Trading twin after cancel / reopen: paid in full, overpaid 12,000.00, USD at rate 50, two cycles, totals; FB146 generic edit to LOGGED as finance, refused generic edit of a cancelled order, reopen by finance, proc1 refused, mgmt1 rollback of an overpaid order). API steps in `run_fb.py` (FB141-FB146: 30/30 on v1.0001228, 12/30 on v1.0001227), UI checks `ui_fb.py --r25` (FB141-3 Technical Review Non Blanket list, FB141-4 Ledger AR card 10,787.00 at 1366 / 375 px, FB144-2 blanket stays in the Blanket list: 4/4 on v1.0001228, 1/4 on v1.0001227).
  - **Full runs on v1.0001228:** API FB01-FB146 726/726 (FB141-FB146 30/30), UI `--r25` 4/4, full UI suite 152/152 (148 + 4 new; `/home/erp/qc/fb/ui_fb.r25-full.out`, `ui-results-r25full.json`); fbexec FB141-FB146 30/30 (`/home/erp/qc/fb/fbexec.r25.out`; `/home/erp/qc/fbexec.py` now reads `ui_fb.r25-full.out`), tsc 83 (= baseline, same error set), `node --check server.js` ok; the old sheet files FB01-FB140 and the other design2 sheets are byte-identical after the generator run. ERP test OS12 (driver `design2/run/osdrv.py` on :5015, sandbox erptest of the copy instance) 34/34; after the reopen (step 17) `/api/v1/ar` gives committed 50,787.00, paid 40,000.00, receivable 10,787.00, overpaid 0.00 and the Finance position AR 10,787.00 (v1.0001227: 0.00 / 0.00 / 40,000.00 overpaid), equal to `expected/OS12.json` customer_AR 10,787.00 / advance 0.00; step 31 receivable 6,472.20 (expected 6,472.20).
- **Round 26 (v1.0001229, coder 13 open item 1 / supervisor ruling 2026-11-11 19:38: the Procurement rollback dialog default; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owner fin1; live DB md5 unchanged):** see 'UI (v1.0001229)' in section 'Order rollback to Logged: classification (v1.0001228)' below.
  - **Change:** `components/ProcurementModule.tsx` only: new `rollbackDefaultIsBlanket(order)` (the order's `blanketOrder` flag when set, otherwise `Boolean(order.contractId)`, the same rule as the server default of v1.0001228) replaces `isOrderBlanketType(order) || activeTab === 'outsourcing'` at the two places that open the 'Order Workflow Rollback' dialog (direct and after the in-transit resolution dialog). The dialog still sends the selected classification as `isBlanket` (explicit choice authoritative). No server change, no calculation change; `isOrderBlanketType` (badge, search, grouping, NEGATIVE_MARGIN exemption) unchanged.
  - **No migration:** orders that an earlier rollback flagged as blanket keep `blanketOrder: true`; the dialog now opens on 'Blanket Order' for them, and a rollback with 'Standard Order' selected (or a data fix) makes them normal again (FB149 steps 4-5).
  - **Sheets:** new FB147-FB151 (FB147 normal Outsourcing order from the Outsourcing tab: Standard pre-selected, isBlanket false, AR 11,400.00 / 5,000.00 / 6,400.00 / 0.00, Ledger AR card, Technical Review Non Blanket; FB148 mixed Trading + Outsourcing from Trade/Manufacture, Manufacturing + Outsourcing from Outsourcing, the in-transit resolution path (awarded component), Trading-only neighbour, Finance position 37,128.00; FB149 explicit switch to Blanket and back, Abort resets the dialog, explicit Blanket honoured, an order already flagged opens on Blanket and is made normal by 'Standard Order'; FB150 blanket contract and contract-linked order open on Blanket, a call-off opens on Standard and stays a call-off, finance close counts it (Technical Review lists a call-off under Blanket by its own rule, unchanged); FB151 proc1 no button and 403 with isBlanket false / true, fin1 with Procurement opened to finance, admin at 375 px, Technical Review rollback sends no classification, Ledger AR 24,200.00). API steps in `run_fb.py` (send the request the fixed dialog sends: 25/25 on v1.0001229 and on v1.0001228, the server did not change), UI checks `ui_fb.py --r26` (dialog pre-selection, request captured from the browser, state and screens: 22/22 on v1.0001229, 9/22 on v1.0001228 where the dialog pre-selects 'Blanket Order' for FB147-A, FB148-A/B/C, FB149-A, FB150-CO, FB151-A/B).
  - **Full runs on v1.0001229:** API FB01-FB151 751/751 (`/home/erp/qc/fb/run_fb.r26-full.out`, `results.r26.json`), UI `--r26` 22/22 (`ui_fb.r26.out`), tsc 83 (= baseline, same error set; ProcurementModule line numbers +9), `node --check server.js` ok; the old sheet files FB01-FB146 and the other design2 sheets are byte-identical after the generator run. ERP test OS12 (`/home/erp/qc/fb/tmp/os12r26`, :5015, sandbox erptest) 34/34, after the reopen (step 17) AR committed 50,787.00 / paid 40,000.00 / receivable 10,787.00 / overpaid 0.00, step 31 receivable 6,472.20, step 34 0.00. Full UI suite 174/174 (152 + 22 new; `/home/erp/qc/fb/ui_fb.r26-full.out`, `ui-results-r26full.json`); fbexec FB147-FB151 25/25 (`/home/erp/qc/fb/fbexec.r26.out`; `/home/erp/qc/fbexec.py` now reads `ui_fb.r26-full.out`, backup `fbexec.r25.py`).
- **Round 30 (v1.0001233, supervisor decision 2026-11-15: rollback-to-logged state guard, open item 2 of validator r24; proven on the copy instance nexuserp-r14 :5015, data `/home/erp/data-r14`, TURSO_ENABLED=0, sandbox owner fin1; live DB md5 unchanged):** see section 'Order rollback to Logged: state guard (v1.0001233)' below.
  - **Change:** `shared/orderPermissions.js` `rollbackToLoggedStateRefusal(order, orders)` (one rule for server and UI): refused when the order is already LOGGED, was rolled back and still waits for the Order Management update, is a closed blanket contract or a call-off of one, or is FULFILLED. Server: `rollback-to-logged` throws it (400) before any change; the generic order edit to status LOGGED answers it (400) after the role gate and the closed-contract check. UI: Technical Review 'Rollback to Logged Registry' and Procurement 'Rollback Order' are hidden where the guard refuses and their handlers refuse with the same text; the Technical Review rollback failure alert now shows the server's reason (was 'Rollback failed.'). No calculation changed.
  - **Sheets:** new FB169-FB174 (FB169 normal path: WAITING_SUPPLIERS, TECHNICAL_REVIEW, IN_HOLD, reopen of a paid cancelled order, second rollback after the order went back to Technical Review; FB170 already LOGGED for every allowed role, after a rollback, after the Order Management update, with isBlanket, and a locked order touched back to TECHNICAL_REVIEW; FB171 FULFILLED (action and generic edit), closed blanket contract, call-off of a closed contract (action and generic edit), call-off of an open contract still allowed; FB172 order date, data entry time, Technical Review start, status time, logs, ledger and money unchanged after refusals, contrast rollback from TECHNICAL_REVIEW restarts them, money of a reopened order with an unrelated advance unchanged; FB173 role-gate regression: matrix, role gate before the state guard, two-role users, generic edit, cancel and reopen; FB174 UI: Technical Review button hidden on a LOGGED Outsourcing order and shown after Workflow Mode, shown again after the Order Management update at 375 px, Procurement button hidden on a call-off of a closed contract, stale screen gets the server refusal in the alert). Existing sheets that rolled back a LOGGED order now first move it to Technical Review (texts and drivers): FB100 steps 4-5 (G1 second rollback: Order Management save + Technical Review touch, figures unchanged), FB137 steps 4-5 (planner1 clicks Workflow Mode 'Trading' first; no button while LOGGED), FB144 steps 2 and 5, FB151 step 4 (Workflow Mode click, button hidden while LOGGED); design2 MF09 step 3 text names the Workflow Mode click and `design2/run/mfdrv.py` drives it. Drivers: `run_fb.py` (`rb_to_review`, `r36_*`, FB169-FB174), `ui_fb.py --r36` (FB151-4 and FB174).
  - **Full runs on v1.0001233:** API FB01-FB174 851/851 (`/home/erp/qc/fb/run_fb.r30.out`, `results.r30.json`; FB169-FB174 30/30; with the v1.0001232 server code FB169-FB174 give 8/30, the 22 refusal steps fail, and the adapted FB100 / FB137 / FB144 / FB151 steps pass on both), full UI suite 195/195 (`ui_fb.r30-full.out`: 190 + 5 new `--r36` FB174 checks, FB137-4 and FB151-4 updated), fbexec FB100, FB137, FB144, FB151, FB169-FB174 50/50 steps PASS with the UI steps merged (`/home/erp/qc/fbexec.py` default `FB_UI_OUT` = `ui_fb.r30-full.out`); the other platform tests with a rollback give the iteration-12 verdicts: TR09 27/27, MF10 34/34, OS07 and the OS12 probe unchanged, MF09 35/35 (mfdrv drives the Workflow Mode touch), O06 / S07 (Workflow Mode touch in `s_o06.py` / `s_s07.py`) and S05 unchanged; tsc 83 (= baseline, same error set), `node --check server.js` ok, live db.json md5 unchanged.
- **Round 37 (v1.0001234, R35 follow-up: Account Status Apply button; proven on the copy instance nexuserp-r14 :5015, live DB md5 unchanged):** `components/FinanceBalances.tsx` `AccountStatusView` only: the From/To inputs are a draft; the list is fetched for the applied range, set by the Apply button (`data-testid=as-apply`, disabled on an invalid draft, Arabic 'تطبيق'), Enter in a date input or This month (applies at once). Chip `as-applied-range` shows the applied range, hint `as-pending` shows a draft that differs from it. No calculation or API change.
  - **Sheets:** new FB175-FB179 (25 steps: normal, edge ranges, negative/invalid draft and API 400, regression of default month/search/movements/This month, keyboard/management/sales1 403/Arabic/375 px). Runs: `ui_fb.py --r37` 22/22, `run_fb.py` FB175-FB179 5/5, fbexec FB175-FB179 25/25, full UI suite 216/216 (before the sheet text fix).
- **Tests:** sheets FB01-FB179 (round 37: FB175-FB179 new; round 30: FB169-FB174 new, FB100 / FB137 / FB144 / FB151 step texts; rounds 27-29: FB152-FB168 new; round 26: FB147-FB151 new; round 25: FB141-FB146 new; round 24: FB135-FB140 new; round 23: FB129-FB134 new, FB123 step 1 text; round 22: FB123-FB128 new; round 21: FB117-FB122 new; round 20: FB111-FB116 new; round 19: FB106-FB110 new, FB100 steps 1-2 / FB103 story / FB105 step 5 text for the per-payment share; round 18: FB100-FB105 new; round 17: FB95-FB99 new; round 16: FB90-FB94 new; round 15c: FB84-FB89 new, FB79 steps 3 and 5 updated; round 15b: FB77-FB83 new, FB74 step 5 updated; round 15: FB72-FB76 new; round 14: FB67-FB71 new, FB49 step 1 updated; round 13: FB60-FB66 new; round 12: FB55-FB59 new; round 11: FB49-FB54 new; round 10: FB43-FB48 new; round 9: FB37-FB42 new; round 8: FB30-FB36 new; round 7: FB24-FB29 new; `/home/erp/qc/design2/sheets`, FB07-FB11 added in round 2, FB01/FB04/FB06 adjusted; FB12-FB17 added in round 3, FB08/FB09/FB10/FB11 updated; round 4: FB18-FB20 new, steps FB12 7-9, FB13 6-8, FB17 7 new, FB04/FB14/FB15/FB16 corrected; round 5: FB21 new, steps FB12 10-12, FB13 9-11, FB17 8-9, FB18 6-7, FB20 6 new; round 6: FB22, FB23 new), generator `/home/erp/qc/fb/mksheets.py`, sandbox drivers `/home/erp/qc/fb/run_fb.py` (API) and `/home/erp/qc/fb/ui_fb.py` (headless UI at 375 / 768 / 1366 px).

## Order rollback to Logged: role gate (v1.0001227)

Supervisor ruling 2026-11-11: rolling an order back to LOGGED is allowed only for the roles that may cancel that order.

- **One role set, one place:** `shared/orderPermissions.js` (`ORDER_CANCEL_ROLES` = order_management, planning, sales, finance; admin and management always pass; `canCancelOrder` / `canRollbackToLogged`; `ROLLBACK_TO_LOGGED_DENIED`). The server (`ACTION_ROLE_GATES['reject-order']` and `['rollback-to-logged']`) and the UI import it, so cancel and rollback can never drift apart.
- **Server:** `POST /api/v1/orders/:id/dispatch-action` with `rollback-to-logged` (Rollback to Logged, and the reopen of a cancelled order) and the generic `PUT /api/v1/orders/:id` that changes the status to LOGGED (any spelling) answer 403 `refused: no permission to roll the order back to Logged; only the roles that may cancel the order may do it (order management, planning, sales, finance, management, admin)` for every other role (procurement, inventory, factory, shipment, crm, ...). The refusal comes before any change: status, components, logs, order date, SLA clock, money and the rollback alert stay as they were. Like every `ACTION_ROLE_GATES` entry the gate is enforced when the caller's roles are known (sandbox, API key); a user with several roles passes when one of them is in the set.
- **Order of checks unchanged:** the generic edit still refuses any status change of a REJECTED order first (400 'a rejected order stays rejected', every role); a cancelled order is reopened only by `rollback-to-logged`.
- **UI:** Technical Review 'Rollback to Logged Registry' and Procurement 'Rollback Order' / 'POs Active — Rollback Locked' are rendered only when `canRollbackToLogged(currentUser.roles)`; the handlers refuse with the same text as a second guard. The Procurement lock while a PO is active and the 'Order Locked After Rollback' banner are unchanged.
- **Not changed:** calculations (money, totals, wallets, AR / AP), the reopen money rules, the order lock after Technical Review (`ORDER_EDIT_LOCKED_REASON`), the reject-order gate itself (same roles, now read from the shared list). Up to v1.0001232 the rollback action had no state refusal of its own (an order with an active PO is blocked only by the Procurement button); v1.0001233 adds the state guard, see 'Order rollback to Logged: state guard (v1.0001233)'.

## Order rollback to Logged: classification (v1.0001228)

Validator r24b, supervisor decision 2026-11-11: a rollback to Logged (and the reopen of a cancelled order, which is the same action) never turns a normal order into a blanket order.

- **Rule:** `rollback-to-logged` sets `order.blanketOrder` from `payload.isBlanket` when the request carries it (the Procurement rollback dialog choice 'Standard Order' / 'Blanket Order'); otherwise it keeps a flag that is already set, and an order without the flag gets `Boolean(order.contractId)` (an order linked to a blanket contract). An Outsourcing line or a call-off link (`blanketContractId`) no longer counts: before v1.0001228 such an order became a blanket ROOT on rollback, so `shared/arap.js` reported it with committed 0 (receivable 0, overpaid = paid), about twenty other blanket branches switched with it (surplus / share steps, call-off linking `isCallOff = blanketContractId && !blanketOrder`, close-contract guard, Technical Review Blanket list), and the log read '(Blanket Order)'.
- **Who carries the flag:** a blanket order gets `blanketOrder: true` at creation (Order Management 'Blanket Orders' tab sends it); a call-off has `blanketContractId` and no flag; a normal order has no flag or `false`. The generic order edit (PUT, also to status LOGGED) never changes the flag.
- **Effect:** a reopened cancelled normal Outsourcing order is reported on LINE values like any normal order (OS12: committed 50,787.00, receivable 10,787.00, overpaid 0.00, Finance position AR 10,787.00) and gives the same AR / wallet / surplus figures as a Trading twin; a call-off rolled back stays a call-off of its contract (the finance close counts it); Technical Review lists the order under Non Blanket.
- **Not changed:** blanket roots and contract-linked orders (still blanket), the explicit isBlanket choice, the role gate of v1.0001227, the reopen money rules, the order lock after Technical Review. Orders already turned into blanket roots by an earlier rollback keep `blanketOrder: true` in their data (no migration); a later rollback with isBlanket false, or a data fix, makes them normal again.
- **UI (v1.0001229):** the Procurement 'Rollback Order' dialog ('Target Order Classification in Logged Registry': 'Standard Order' / 'Blanket Order') starts on the same rule (`ProcurementModule.tsx` `rollbackDefaultIsBlanket`: the order's `blanketOrder` flag when it is set, otherwise `Boolean(order.contractId)`); the line type and the tab (Trade/Manufacture or Outsourcing) no longer matter, a call-off starts on 'Standard Order' and stays a call-off. The dialog always sends the selected value as `isBlanket`, so the user's explicit switch stays authoritative; Abort discards it. Up to v1.0001228 it pre-selected 'Blanket Order' for any order with an Outsourcing line or opened from the Outsourcing tab (`isOrderBlanketType || activeTab === 'outsourcing'`) and a plain 'Execute Rollback' made a normal order a blanket root. Technical Review ('Rollback to Logged Registry') and Finance send no classification (server default). `isOrderBlanketType` itself is unchanged: it still drives the Procurement 'Blanket' badge, the search keywords, the project grouping on the Outsourcing tab and the NEGATIVE_MARGIN exemption (display / grouping only, no money). Orders already flagged blanket by an earlier rollback keep `blanketOrder: true` (no migration); the dialog opens on 'Blanket Order' for them and a rollback with 'Standard Order' selected makes them normal again.

## Order rollback to Logged: state guard (v1.0001233)

Supervisor decision 2026-11-15 (validator r24 open item 2): a rollback to Logged restarts the order date (today), the data entry time and the Technical Review SLA clock and clears the study, so it is refused where it means nothing or would reopen a final state. Before v1.0001233 an order that was already LOGGED could be rolled back again and again, each time resetting its SLA clock and order date.

- **Rule (one place):** `shared/orderPermissions.js` `rollbackToLoggedStateRefusal(order, orders)` returns '' (allowed) or the refusal text; `canRollbackToLoggedState` is its boolean. Checked in this order:
  1. status LOGGED (any spelling): 'Refused: order <N> is already in LOGGED status; a rollback to Logged would only restart its order date and Technical Review SLA clock. Nothing was changed.'
  2. `rolledBackToLogged` true and status not REJECTED (rolled back, a later action such as set-production-type moved it on, Order Management has not updated it yet): 'Refused: order <N> was already rolled back to Logged and waits for the Order Management update; it cannot be rolled back again. Nothing was changed.'
  3. `contractClosed` (closed blanket contract): 'Refused: blanket contract <N> is closed (the settlement is final); it cannot be rolled back to Logged. Nothing was changed.'
  4. call-off whose blanket root (`blanketRootOf`) is closed: 'Refused: order <N> is a call-off of the closed blanket contract <root N> (the settlement is final); it cannot be rolled back to Logged. Nothing was changed.'
  5. status FULFILLED: 'Refused: order <N> is FULFILLED (closed); a fulfilled order cannot be rolled back to Logged. Nothing was changed.'
- **Allowed as before:** TECHNICAL_REVIEW, NEGATIVE_MARGIN, IN_HOLD, WAITING_SUPPLIERS, WAITING_FACTORY, RUNNING_OUTSOURCING_CONTRACT and every other procurement / production / delivery state up to DELIVERED / INVOICED, and the reopen of a cancelled (REJECTED) order. A call-off of an open contract still rolls back and stays a call-off. A second rollback is possible once Order Management updated the order and the Technical Review touched it again (LOGGED -> TECHNICAL_REVIEW).
- **Server:** `POST /api/v1/orders/:id/dispatch-action` `rollback-to-logged`: after the role gate (403 first), the guard throws (400 with the text) before anything changes (no supplier allocation release, no log, no date, no money). Generic `PUT /api/v1/orders/:id` changing the status to LOGGED: after the role gate and the existing REJECTED / closed-contract checks, the guard answers 400 (FULFILLED, call-off of a closed contract; an unchanged LOGGED echo is no status change and passes).
- **UI:** Technical Review 'Rollback to Logged Registry' is rendered only when the guard allows (so not on a LOGGED order: opening the order changes nothing - only a Trading line without any component gets its Workflow Mode set by the screen - and the order moves to TECHNICAL_REVIEW with the planner's first action, e.g. the Workflow Mode click); Procurement 'Rollback Order' is hidden on a call-off of a closed contract (LOGGED and FULFILLED orders are not listed there). Both handlers refuse with the guard text as a second guard; a stale screen gets the server text (Procurement already showed it; the Technical Review failure alert now reads 'Rollback failed. <server reason>' instead of 'Rollback failed.').
- **Not changed:** the role gate (v1.0001227), the classification rule (v1.0001228 / v1.0001229), the reopen money rules, the Procurement lock while a PO is active, calculations.
- **Known limit (by design of this rule):** a planner who wants to send a never-touched LOGGED order back to Order Management cannot use the rollback (it would only reset the dates); the planner's first Technical Review action (e.g. the Workflow Mode click) moves it to TECHNICAL_REVIEW, then the rollback is offered.

## Finance > Account Status (v1.0001230, R35)

User order 2026-11-15: a Finance tab where the accountant sees, for each money account, how much was paid, how much was entered and the balance in a date range (default the current month), with a search by any part of the account name in any language.

- **Where:** Finance tab 'Account Status' (`account_status`, `components/FinanceBalances.tsx` `AccountStatusView`), next to 'Initial Balances' and 'Balances & Stock Value'; same theme, group pills and search box; table from 1024 px, cards below (375 / 768 px), no page scroll sideways. Click a row (or the card button) for the movements of the range (date, description, entered, paid).
- **API:** `GET /api/v1/finance/account-status?from=YYYY-MM-DD&to=YYYY-MM-DD&q=<text>&tz=<getTimezoneOffset minutes>`; finance, management and admin (403 'Refused: the account status is for finance and management' for every other role); `from` / `to` inclusive, default the current month (the sandbox day `x-sandbox-today` in a sandbox); 400 for a date that is not a real YYYY-MM-DD day or a start after the end. Read only.
- **Accounts:** Cash / Bank, Tax Authority / Withholding, every other ledger account (configured `settings.ledgerAccounts` and every label used in ledger entries, e.g. 'Transportation', a user's account), customer general / project / PO wallets, supplier general wallets. Receivables, payables and the net VAT liability are commitments computed from order values (no dated money movement); they stay in 'Balances & Stock Value'.
- **Figures per account:** `closingBalance` = the account's current balance (`computeFinanceAccounts`, the same figure as Initial Balances / Balances & Stock Value) minus the dated movements after `to`; `entered` / `paid` = the positive / negative movements in the range; `openingBalance` = closing - entered + paid. So a range that ends today closes on the current balance, opening + entered - paid = closing always, and two adjacent ranges chain. `undated` = the part of the balance no dated movement explains; it sits in every opening and the row says so ('Includes X with no dated movement'). Cash / Bank, withholding, other ledger accounts and supplier general wallets: 0 in every state of the FB01-FB157 runs. Customer general wallets and PO wallets: 0 for advances, refunds, transfers, payments, pay-from-wallet, surplus moves and a cancel / reopen; not 0 after some void / close / reopen chains (a void after a blanket close, a void or second cancel of a reopened order), because those paths change the stored moved-money fields without a dated ledger move of their own (121 of 2,020 account states of the FB01-FB157 run, r35/recon.json).
- **Movements (`computeAccountMovements`):** Cash / Bank = `shared/cashBank.js` `cashBankMovements` (the events of `computeCashBank`, one dated row each; the wallet part of a pay-from-wallet payment is taken off that payment); other ledger accounts = ledger entries, money FROM the account = entered, TO the account = paid (the sign of their balance); withholding = to +, from -; customer general / project wallets = customer advances (`account` label), refunds, transfers and the app's moves (surplus above the PO gross, paid money of a cancel) by their from / to labels, rule G1 company costs for a single-customer company; PO wallets = order payments (incl. wallet transfers, L.E.), supplier payments allocated to the PO (kept delivered POs excluded), app moves PO <-> customer wallet; supplier general wallets = the advance a supplier payment left unallocated plus what a later supplier refund took back from it (`refundOf`), the refund on its own date; opening balances (ledger OPENING) on their date. Supplier allocations carry no date: an advance allocated later counts as never unallocated.
- **Days:** a stored timestamp is dated by the user's local day (`tz`); a plain YYYY-MM-DD date stays as it is.
- **Search:** `shared/accountSearch.js` (server `q` and the UI box): case-insensitive substring on the English and Arabic labels and the customer / supplier / PO / project name; Unicode NFKC, Latin accents folded, Arabic tashkeel / tatweel removed, alef forms -> ا, ى -> ي, ة -> ه, ؤ -> و, ئ -> ي, Arabic-Indic digits -> 0-9.
- **Not changed:** every money figure of the other features (balances, wallets, AR / AP, Cash / Bank, VAT), the Initial Balances and Balances & Stock Value tabs and their search.
- **Sheets:** FB152-FB157 (`/home/erp/qc/fb/mksheets.py`, drivers `run_fb.py`, UI `ui_fb.py --r35`). Coder run on sandbox nexuserp-r14 :5015 (v1.0001230): API FB01-FB157 776/776 (FB01-FB151 751/751 unchanged, FB152-FB157 25/25), UI --r35 6/6 (1366 / 768 / 375 px, Arabic), tsc 83 (baseline), live db.json md5 unchanged.

### Account Status round 2 (v1.0001231, R35 validator 1 G1-G6)

The first version projected today's data backwards: a void, a later supplier allocation or a wallet change with no money row rewrote or lost the history of a closed month, and void / close / reopen chains left an undated part. Round 2 keeps every past day stable and every balance fully dated. No stored balance and no money figure of any other feature changes; the new fields are metadata read only by Account Status.

- **G1, voided payments keep their history:** `cancel-payment` records the removed payment on the order (`order.voidedPayments[]`: receiptNumber, date, memo, amount, amountLE, cashLE, walletLE, poDeltaLE, voidedAt, user, reason; server-owned, the generic order create / edit never writes it) and tags the void's ledger rows `voidRecorded`. Cash / Bank (`cashBankMovements`) shows the cash part in on the payment date and out on the void date (`PAYMENT_VOID`); the PO wallet shows the payment on its date and, on the void date, what the PO wallet itself lost (`poDeltaLE`, the PO wallet before minus after the void). The part a void takes from the customer general wallet (surplus, blanket close overpayment, a cancel's credit) shows on the general wallet (G3 row). Voids recorded before this version: the reversal row (DEDUCTION / REFUND `voidOfPayment` without `voidRecorded`) gives the cash part, dated in on the payment's own ADDITION (same order, no longer linked to a payment; `legacyVoidOrigin`) and out on the reversal date.
- **G2, supplier allocation and release dates:** every LATER change of a supplier payment's allocations is a dated move on the payment (`sp.allocationMoves[]`: date, du = change of the unallocated advance, kind ALLOCATE / RELEASE, orderId, orderNumber, componentId): `POST /supplierPayments/:id/allocate`, auto-cover of a later PO, the release of a cancel / reopen (`releaseSupplierAllocationsOfOrder`), a PO revert, the put-back onto a kept PO (`reattachKeptSupplierAllocations`). A later allocation row also carries `date`. Account Status: the supplier general wallet holds, on the payment date, today's unallocated advance + what refunds took + the allocations made later - the releases; each move then shows on its own date (supplier general wallet and PO wallet); rule G1 (only one customer) follows the same dates on that customer's general wallet, and a supplier refund that returns such an advance raises it again on the refund date. Records without moves fall back to the payment date.
- **G3, display-only wallet rows:** every order action (`POST /orders/:id/dispatch-action`) measures, for the customer's general / project / PO wallets, the balance part no dated movement explains, before and after the action; a change is written as a dated ledger TRANSFER marked `accountStatusOnly` + `walletTransfer` (fromKey / toKey name the accounts; paired from the wallet that lost to the wallet that gained; a void's one-sided change names 'Bank Account' as the other side: the void reverses it out through the bank). The row has no orderId and no receipt: Cash / Bank, AR / AP, VAT, other ledger accounts and every stored balance ignore it; only Account Status reads it; the generic ledger create / edit refuses it. In the round-28 runs these rows are written only by voids that take money from the general wallet (e.g. the void after a blanket close: 'Customer Cairo Co / Self' -> 'Bank Account' 2,000.00). A row written before a cancel names the PO number of that day; the report matches it to the renamed order (`rej_<date>_<number>`) of the same customer.
- **G4, customer PO reference:** a PO wallet carries `customerReference` (the order's `customerReferenceNumber`); the search matches it, the row / card shows 'Customer PO: <reference>'.
- **G5, management:** the API already allowed management; management (without the Finance Operations module) now has a read-only navigation item 'Account Status' (`App.tsx`, view `accountStatus`, the same `AccountStatusView`, language as Finance). Finance users and admin keep it inside Finance Operations (the extra item is hidden for them).
- **G6, phones / tablets:** the cards (below 1024 px) list each movement stacked (date and 'Entered' / 'Paid' amount on one line, the description below): no sideways swipe inside the card. '1 movement' is singular.
- **Known limit:** rule G1 depends on the customer count today: when a second customer is created, the first customer's general wallet no longer carries the company costs linked to no PO, so its past months are restated (FB18 step 5). Documented, not changed (the rule is the user's wallet model).
- **Diagnostic:** `/home/erp/qc/fb/r35/recon_step.py` reads the all-time account status after EVERY step of FB01-FB163 and reports undated parts, opening + in - out != closing, history rewrites (a movement dated before the previous check that disappeared) and the display-only rows.
- **Sheets:** FB158-FB163 new (void in a later month, supplier allocation / release / refund dates, void after a blanket close, reopen / cancel / void chain, PO reference / USD / withholding, phone / tablet / management screens); FB156 step 3 updated (general wallet 0.00 / 2,100.00 / 1,800.00 / 300.00: rule G1 dated, PO reference); FB157 copies made identical. Drivers: `run_fb.py` (`on_day` dates the records of an action on a named day in the sandbox file), `ui_fb.py` `r35b`; `fbexec.py` reads the round-28 full UI output by default.
- **Coder run (sandbox nexuserp-r14 :5015, v1.0001231):** API FB01-FB163 802/802 (`run_fb.r28.out`), full UI suite 184/184 (`ui_fb.r28-full.out`, includes r35 + r35b), fbexec FB154-FB163 all steps PASS with the UI steps merged, per-step recon FB01-FB163: 1,059 checks, undated 0 everywhere, 1 history restatement (FB18 step 5, the rule G1 limit above), 58 display-only rows (57 of them void -> 'Bank Account'), tsc 83 (baseline), live db.json md5 unchanged.

### Account Status round 3 (v1.0001232, R35 validator 2 N1-N3)

- **N1, old-data pay-from-wallet voids:** a pay-from-wallet payment voided before v1.0001231 (no `order.voidedPayments` entry, no `voidRecorded` tag) showed only its cash part on the PO wallet history. `computeAccountMovements` now pairs, for such a void, the payment's wallet TRANSFER (customer wallet -> PO, orderId + receipt, the receipt no longer on the order and not in `voidedPayments`) with the void's return TRANSFER ('Payment VOIDED: wallet part of <receipt> returned from PO ...', `voidOfPayment` + `walletTransfer`): + on the transfer date, - on the return date. Together with the legacy DEDUCTION pair (cash part) the PO wallet shows the same figures as a void of this version. Report only; no stored balance changes.
- **N2, sheet text:** the void movement reads 'Payment voided (<receipt>): <customer> - PO <number> - <reason>' on Cash / Bank and 'Payment voided (<receipt>) - <reason>' on the PO wallet (FB158 step 3 now states both; the driver checks both). FB161 step 5: the chain writes no display-only row.
- **N3, Finance > Ledger:** a display-only row (`accountStatusOnly`) is muted (lighter, italic) and carries a second badge 'Display only' / 'للعرض فقط' next to its TRANSFER badge, tooltip `finance.ledger.displayOnlyHint` (English and Arabic in `locales/translations.ts`); test ids `ledger-row-display-only`, `ledger-display-only-badge`.
- **Sheets:** FB164-FB168 new (old-data pay-from-wallet void, old-data cash voids L.E. / USD, mixed old and new voids on one order and the two void texts, ledger badge at 1366 / 375 px with search and the generic-ledger refusal, Arabic / admin 768 px / regression); FB158 step 3 and FB161 step 5 text. Drivers: `run_fb.py` (`old_shape()` edits the sandbox file to the pre-v1.0001231 shape), `ui_fb.py` `r35c` (`--r35 --r35c` runs only it).
- **Coder run (sandbox nexuserp-r14 :5015, v1.0001232):** API FB01-FB168 821/821 (`run_fb.r29.out`), full UI suite 190/190 (`ui_fb.r29-full.out`, includes r35 + r35b + r35c; rerun after the 2026-11-15 host reboot), fbexec FB152-FB168 85/85 steps PASS with the UI steps merged (`fbexec.py` default `FB_UI_OUT` = `ui_fb.r29-full.out`), tsc 83 (same error set as v1.0001231), live db.json md5 unchanged.

## Finance reports: print, Excel, operations log, statements, ledger protection (v1.0001249, R36)

Finance user request R36 (2026-11-28, four points: reports for any account and printing them, what the financial operations log does, a treasury and bank report, how to edit an entry). Gap analysis: `/home/erp/qc/results/finance-comments/GAP.md`. Batch 1 = items A, E2, B, F, C and P below. Not built yet (later items): reverse / correct buttons for ledger rows (E1 buttons), supplier payment correction (E3), real cash box and bank accounts (D1) and transfers between them (D2).

Common rules: no stored money figure and no existing calculation changes. Every new figure is derived from the data the existing reports already read and reconciles with an existing total (named per item). Print and Excel use ONE helper, `utils/reportExport.ts`: `printReport()` writes a stand-alone A4 page into a hidden iframe and opens the browser print dialog (Save as PDF works the same); the header (company name from Settings, report name, account, range, printed by and at) and the column header sit in the table `<thead>`, so Chromium repeats both on every printed page; Arabic page -> `dir=rtl`, `lang=ar`, Arabic labels; no sidebar, tabs or filters are printed. `exportReportExcel()` writes the same tables with the `xlsx` package (numbers stay numbers; the workbook view is right-to-left in Arabic). The last printed page / Excel file is kept on `window.__nexusLastPrint` / `window.__nexusLastExcel` for the automated print checks (only what the user printed). Roles are unchanged: finance writes; finance, management and admin read.

### A. Account Status: print, Excel, running balance

- Server (`computeAccountStatus`): every movement of the range gets `balance` = opening balance + the movements of the range up to and including this one, in the list order (date order). The last `balance` equals `closingBalance` (opening + entered - paid). Nothing else changes in the response.
- Screen (`components/FinanceBalances.tsx` `AccountStatusView`): the movements table has a 'Balance / الرصيد' column (not sortable: it is the date-order running balance of each row) and, above it, the opening and closing lines plus 'Print this account / طباعة كشف الحساب' and 'Excel' (`as-print-account-<key>`, `as-excel-account-<key>`). Next to 'This month': 'Print / طباعة' and 'Excel' for the list (`as-print-list`, `as-excel-list`).
- Printed list: the accounts shown (search and group pill applied, screen order) with opening, entered, paid, balance at end, movement count, and a totals line (plain sum of the rows shown). Printed account statement: opening line (range start), the movements in date order with entered / paid / running balance, closing line (range end, entered and paid totals, balance at end); a range without movements prints one 'No movements in this range' line and opening = closing. Excel of the list: sheet 1 = the list with totals, sheet 2 = the statement of every shown account (account name on each line).
- Sheets FB254-FB258 (driver `/home/erp/qc/fb/finance_fb.py`).

### E2. 'Void payment' button on customer payments (screen only)

- Finance > Orders > 'Paid: ...' (payment history / receipts window): each payment row has 'Void payment / إلغاء الدفعة' (`void-payment-<index>`, the payment's position in `order.payments`, also when the list is sorted) next to 'Generate Receipt'. It opens the existing decision dialog with type `cancelPayment` (title 'Void payment / إلغاء الدفعة', the receipt, amount and date, a warning, reason 'Reason for the void (required) / سبب الإلغاء (إلزامي)', confirm 'Confirm void / تأكيد إلغاء الدفعة'; an empty reason is refused on screen). Confirm calls the existing `dataService.cancelPayment(orderId, index, reason)` = dispatch action `cancel-payment`: no new server code and no new calculation. The server keeps its rules (finance gate, wallet-transfer rows refused, blanket take-back, `order.voidedPayments`, order log, Account Status pair on the payment and void dates); its refusal text is shown in the dialog.
- Visible only to the payment roles (`finance`, `admin`, `management`, the gate of `cancel-payment`); other roles that can open Finance Operations through a role mapping see 'Generate Receipt' only.
- Sheets FB259-FB263.
- Round 2 (validation 1, G5): the window sends the receipt and amount of the payment it shows with the index (`dataService.cancelPayment(id, index, reason, receiptNumber, amount)`). `cancel-payment` refuses (nothing changes) when the payment at that index is no longer that payment, e.g. another user voided one meanwhile: `Refused: the payment shown in this window (<receipt>) changed since the window was opened - ... Nothing was voided. Close the window and open the payment history again. / مرفوض: تغيّرت الدفعة المعروضة ...`. A call without a receipt (old API clients) keeps the index rule. Sheets FB284-FB288.

### B. Ledger tab: date range, account filter, totals, print and Excel

- `GeneralLedgerView` (`components/FinanceModule.tsx`): a filter bar under 'Add Entry' with From / To (`gl-from`, `gl-to`, both days included; a row's day is its local day, a plain `YYYY-MM-DD` date stays as it is, the Account Status rule; a row without a valid date is left out only while a date filter is set), an account picker (`gl-account`: the configured ledger accounts plus every account shown in the From or To column) and 'Clear' (`gl-clear`). The account filter keeps the rows whose shown From (`fromAccount`, else `category`) or To column is that account; a description naming the account does not match (the search box still does). It works together with the search box. A start date after the end date shows a message (`gl-range-error`) and the date filter is not applied. `gl-filter-summary` = 'Rows shown: N of M'.
- The three totals cards (Total Additions, Total Costs, Net Balance) follow the filtered rows with the unchanged rule (ADDITION adds; COST and REFUND are costs; OPENING and TRANSFER are not counted, an opening row keeps its badge). The balance-sheet block above them is not filtered (it is the company position).
- 'Print' / 'Excel' (`gl-print`, `gl-excel`): the rows shown (filters, search and column sort applied) with date, description, from, to, source, type, amount, user, and the three totals lines; the header names the account (or 'All accounts'), the range (or 'All dates') and the search text.
- Sheets FB264-FB268.

### F. Complete financial operations log (Transaction History)

- ONE list, `shared/operationsLog.js` `computeOperationsLog(db)`, used by Finance > Transaction History (client) and `GET /api/v1/finance/operations-log?from&to&type&tz` (finance / management / admin, 403 otherwise; 400 on an invalid date, a start after the end, or an unknown type). Each money event appears ONCE, in L.E. (an order payment x its order rate). Types (`OPS_TYPES`, labels EN / AR): customer payment, payment void, wallet transfer, automatic wallet move, customer advance, customer refund, supplier payment, supplier refund, manual ledger entry, opening balance, tax settlement, invoice event (no amount). Each row: date and time, type, direction (in / out / move / opening), from and to accounts, amount, user, reference (receipt or record id), reason, description, order / customer / supplier.
- De-duplication rules (the source of each event): customer payments come from `order.payments` (also on cancelled orders); the ledger ADDITION / TRANSFER that `record-payment`, pay-from-wallet or a ledger payment wrote for the same receipt is the same event and is skipped (a pay-from-wallet payment notes its wallet part). Voids come from `order.voidedPayments` (the payment on its date + the void on the void date with reason and user); the void's own ledger rows (`voidRecorded`) are skipped, older voids are listed from their ledger rows. A customer wallet transfer is its ONE ledger TRANSFER (the order payment rows with `transfer: true` and the same receipt are skipped). Supplier payments and refunds come from `supplierPayments` (their ledger rows `sp_ledg_*` / 'Supplier Refund' are skipped; an opening supplier advance is listed by its OPENING row). Display-only rows of Account Status are not listed. The order history entries of type 'payment' and the 'Payment of ... recorded' log lines are NOT listed when the payment exists (this removes the duplicate and the 'UNDEFINED L.E. PAYMENT' rows of the old view: 3 payments gave 9 rows, now 3); a history 'payment' entry with no payment of its receipt (old data) is listed once, marked 'old data'.
- Screen: the 'Sort by' list (own state, unchanged keys) plus Type (`history-type`), From / To (`history-from`, `history-to`, local day, both included; a start after the end shows `history-range-error` and is not applied), Clear, Print and Excel (`history-print`, `history-excel`), a summary line (`history-summary`: count, total in, total out of the rows shown). Cards keep the old look (a customer payment heading stays '<amount> L.E. Payment'), with a type badge, direction, accounts, reason, reference; the receipt PDF button stays on payment cards. The subtitle now lists what the log contains.
- Print / Excel columns: date / time, type, account(s), amount, direction, user, reference, order / customer / supplier, description / reason; footer: number of operations, total in, total out (sums of the rows shown, by direction; information only, not a balance).
- Sheets FB269-FB273.
- Round 2 (calc G3): a payment paid partly or fully from the customer wallet lists its cash part as the customer payment ('in') and its wallet part as a wallet transfer ('move', `payw_` row; one `WALLET_TRANSFER` row only when all of it came from the wallet), so Total in = the money that really reached Cash / Bank (Total in - Total out = the Cash / Bank movement of the rows). A voided payment lists its cash part in / out and its wallet part as moves (`vpayw_`, `voidw_`); older void records without `cashLE` keep the whole amount. (Calc G4) the wallet money a payment void took back from the general wallet (a display-only `accountStatusOnly` row written by cancel-payment, `journalAction: 'cancel-payment'`; older rows by their leading words) is listed as an automatic wallet move; other display-only rows stay out. (W1, W2) the printed log is A4 landscape, words no longer break inside a word (`word-break: normal; overflow-wrap: break-word`), and the header line names the filter 'Type / النوع' (`ReportMeta.accountLabel`). Sheets FB304-FB308 (Total in, log roles), FB309-FB313 (void take-back, old data shapes); FB263 step 1 (stored order differs from the shown order), FB269 step 1 (whole count map) and FB272 step 3 (Type label) were tightened.

### C. Dated customer receivable and supplier payable statements

- `GET /api/v1/finance/statement?kind=customer|supplier&id=&from&to&tz` (finance / management / admin; 400 on a bad kind, a missing id or bad dates, 404 on an unknown customer / supplier; default range = the current month, `x-sandbox-today` in a sandbox), `server.js` `computeStatement`. Screen: `components/FinanceStatement.tsx` `StatementModal`, opened by 'Statement / كشف حساب' on each row of Customer Accounts & Wallets (`cust-statement-<id>`) and by 'Dated statement / كشف بالتاريخ' next to 'Statement' in Suppliers AP > Supplier Accounts & Ledgers (`sup-statement-<id>`). From / To, Apply, This month, summary (opening, debit, credit, balance at end, and the Balances & Stock Value figure), the table with a running balance, information lines, Print and Excel (`stmt-print`, `stmt-excel`).
- How each figure is derived (no new money rule): `currentBalance` = the AR of the customer (`computeReceivables(...).byCustomer`, openings included) or the AP of the supplier (`computePayables(db).bySupplier`, GROSS = net + tax, openings included): the same figures as Balances & Stock Value (`AR:<id>` / `AP:<id>`). `closingBalance` = currentBalance - the dated movements after `to`; `openingBalance` = closing - debit + credit of the range; each row's `balance` = opening + the movements up to the row (date order). A range that ends today (or later) closes exactly on the Balances & Stock Value figure. A part of the current figure that no dated movement explains is `undated` (shown, inside the opening balance), e.g. a closed blanket contract's coverage or the 0-floor of AR per customer.
- Customer movements: + every open (non-cancelled, non-stock) order's committed gross in L.E. (net of the 1% withholding the customer keeps; a blanket contract commits nothing itself) on its order date (with the invoice number when invoiced); - each payment on the order on its date (cash, pay-from-wallet, a wallet transfer into the PO; a transfer out of the PO is a +); a voided payment - on its date and + on the void date; + the surplus moved to the general wallet ('PO <n>: payment above the PO gross ...' ledger TRANSFER) on its date; + / - AR openings. Information lines (no effect on the balance): customer advances and refunds of the general wallet, a cancelled order's paid money moved to the general wallet (wallet model).
- Supplier movements: + every issued supplier PO line of the supplier (the same lines and filters as AP: source PROCUREMENT / CONSUMED, not NEW / PENDING_OFFER / RFP_SENT / AWARDED / CANCELLED, a cancelled order only its kept delivered POs) at quantity x unit cost x (1 + VAT %) on its issue date (`procurementStartedAt`); - what each supplier payment allocated to those lines on the payment date, and later allocations / releases on their own dates (`allocationMoves`); AP openings. Information lines: the part of a payment not allocated to a PO and supplier refunds (supplier general wallet).
- Test numbers (FB274-FB276): order C-1 1 x 1,000 VAT 14% = 1,140.00 (2026-11-02), order C-2 2 x 500 = 1,140.00 (2026-11-03), payment 400 -> customer closing 1,880.00 = AR; supplier PO-C-1 2 x 300 + 14% = 684.00 (2026-11-04), payment 500 allocated -> payable 184.00 = AP, advance 200 = supplier general wallet (information line); AR opening +500 -> 2,380.00.
- Sheets FB274-FB278.
- Round 2 (calc G1, G2, G5; the rows add up from opening to closing and no opening is invented for a period before any event; AR and wallet figures are unchanged):
  - A void that took the PO surplus (or a blanket close overpayment) back from the customer general wallet adds a row - on the void date (`voidedPayments[].surplusBackLE` / `closeTakeBackLE`, written by cancel-payment from now on; older voids are read from the order log line the void wrote at the same moment).
  - The overpayment a blanket close moved to the general wallet ('Blanket close <n>: overpayment ...', ledger TRANSFER with orderId) is a + row on the close date.
  - The 0 floor of AR (AR per customer = max(0, owed - paid) + openings): at the end of every day on which the rows would take the balance below 0, or use such credit up, one row 'Paid above what the customer owes: <x> kept as customer credit' (+) or 'Covered by the customer's credit from earlier payments: <x>' (-) is added (`kind: 'CREDIT'`). So the balance at each day's end is that day's receivable; the payment rows keep their full amounts. Openings stay outside the floor, as in AR. Presentation choice: wallets hold payments only and the customer's credit is not shown as a negative receivable (the AR rule); the credit itself is in the customer wallet / Account Status.
  - A rollback / reopen (`rollback-to-logged`) moves the order date to today; it now keeps `order.reopenHistory[]` (server-owned: earlier order date and value, whether the order was cancelled, the cancel time from the 'ORDER REJECTED' log, the reopen time, the paid money moved to the general wallet before the reopen and what was left there after it). The statement then dates the order value on the FIRST order date, takes it off on the cancel day (+ the paid money that moved to the general wallet) and puts it back on the reopen day (- the paid money the reopen took back). Orders reopened before this version have no such record (the earlier order date was never stored): they keep the order date only, as before.
  - Round 3 (validation 2, V2-G6; figures still to be confirmed by the calculation validator): a cancelled (REJECTED, not reopened) order gets dated rows too: its value on the order date, its payments (and voids, surplus moves under the pre-cancel number) on their dates, and on the cancel day (the last 'ORDER REJECTED' log, else the last 'Cancelled PO' transfer) the value taken off ('order cancelled - its value is no longer owed') and the paid money this cancel moved to the customer general wallet (`paymentMovedByCancelLE`; an order cancelled before that field: `paymentMovedToWalletLE`). So a period before the cancel shows what was owed then; the current and closing balances are unchanged (the order adds up to 0). The info note 'cancelled: paid money moved to the customer general wallet' stays. Sheets FB359-FB363 (driver `/home/erp/wt-finance-c6/t/sheets6.py`, dates relative to the run day, any run day; round 3 fix, V3-G3).
  - Round 3 fix (calculation validation 3, C3-G1 / C3-G2 / C3-N1): (1) a payment voided AFTER the cancel takes the cancel's paid money back from the customer general wallet (`paymentMovedByCancelLE` drops); the void stores that part as `voidedPayments[].cancelCreditBackLE` (older voids: the void's REFUND row 'Payment VOIDED (cancelled PO ...' minus its surplus take-back). The cancel day shows what the cancel moved (stored figure + the later take-backs of its period) and the void date adds the row 'paid money the cancel had moved to the customer general wallet taken back' (kind CANCEL_BACK), so the days between the cancel and the void keep their figures; a void between an earlier cancel and its reopen is added to that cancel the same way. (2) An order stored as REJECTED with no cancel record (no 'ORDER REJECTED' log, no 'Cancelled PO' transfer: imported / old data or a generic create with that status) keeps the earlier reading: the info note only, no dated rows (before: its value taken off on no day went into every opening). (3) The surplus rows 'PO <n>: payment above the PO gross' count only for the order's own customer (`customerName`, older rows: the from-account label) and never for another orderId: an order number used again by another customer no longer moves both statements. Open: the same number used again by the SAME customer still shares its surplus rows. Sheets FB365-FB369 (void after cancel), FB370-FB374 (REJECTED without cancel record), FB375-FB379 (surplus rows per customer).
  - Sheets FB289-FB293 (surplus take-back), FB294-FB298 (credit floor), FB299-FB303 (reopen).
  - Round 3c fix (validation 4, V4-G1 / V4-G2; calculation validation 4, CALC4-G1 / G2 / G3): (1) a void that takes paid money an EARLIER cancel left in the customer general wallet (spent or refunded there, so the reopen could not take it back; cancel-payment `fromL`) stores it as `voidedPayments[].leftBackLE` and the statement shows it as one - row on the void date (no cancel-day counterpart: the reopen row already kept it off the order); on a cancelled and on a reopened live order alike. Older voids: the order log of a live-order void, else the REFUND row minus the surplus and the cancel credit, else (no `cancelCreditBackLE`) what the left-over lost since the last reopen. (2) The cancel take-back of an older void (no `cancelCreditBackLE`) subtracts the surplus the void took as the void row reads it (`surplusBackLE`, else the order log), so an overpaid order is no longer counted twice between the cancel and the void. (3) A surplus row ('PO <n>: payment above the PO gross') names its order in `surplusOfOrderId` (not `orderId`, which Cash / Bank and the log read as a wallet payment); when the SAME customer has another order with the same number, an older row goes to the order whose payment was recorded with it (within 10 s), else to the order whose life (first order date) holds the row date. AR, wallets, Cash / Bank and the log are unchanged.
  - Sheets FB390-FB395 (left-over void), FB396-FB400 (older void shape), FB401-FB405 (number reused by the same customer).
  - Round 3d fix (calculation validation 5, CALC5-G1 / G2 / N1; validation 5, V5-G1, O2): (1) a void on a cancelled order takes the WHOLE voided payment (its wallet part too) out of the money the cancels moved, while its REFUND row is only the cash part; older void records are therefore read from the void's own `amountLE` minus the surplus it took: a 7d10f8b record (`cancelCreditBackLE`, no `leftBackLE`) gets left money = amountLE - surplus - cancel credit; a 406d697 or older record (no `cancelCreditBackLE`) uses amountLE - surplus as the total for the left-over estimate and the cancel take-back (a record without `amountLE` keeps the REFUND row). A void counts as one on a cancelled order when it has that REFUND row or its date lies in a cancelled period of the order (a payment wholly from the wallet writes no REFUND row). Cash-only voids are unchanged. (2) An order reopened before `reopenHistory` existed: the left money a later live-order void read from its log gets a matching row 'order reopened (older record)' on the reopen day (the last reopen log before the void), so undated stays 0; without such a log the void gets no left-money row. An older reopen without a void keeps the documented limit. (3) A reopened order keeps its rej_<date>_ number, so the surplus rows: a row with `surplusOfOrderId` belongs to that order whatever number it was written with; an older row is matched by its number with every rej_<date>_ prefix dropped on both sides, then by the twin rule (O1 unchanged); the blanket close row likewise. (4) The surplus row of a ledger payment typed with an earlier date carries the payment's date (`moveOrderSurplusToGeneralWallet(..., { date })`); record-payment and wallet transfers keep the entry time.
  - Sheets FB411-FB416 (7d10f8b voids), FB417-FB422 (406d697 and older voids), FB423-FB427 (older reopens), FB428-FB433 (reopened order surplus), FB444-FB447 (cases missing from FB390-FB410); driver `/home/erp/wt-finance-c8/t/sheets8.py`.
  - Round 3e fix (calculation validation 6, CALC6-G2 / G3 / G4; validation 6, OB3): (1) a void recorded before `voidedPayments` existed (before f9df83f, v1.0001231) removed the payment row; its own ledger rows stay (the ADDITION of the cash part and the TRANSFER of the wallet part, both with the payment's receipt, plus the reversal DEDUCTION / REFUND). The operations log lists that payment once, from its ledger rows: its order-history entry with the same receipt is no longer listed as a second payment (Total in was too high by the voided amount). (2) The customer statement rebuilds such a void as a void record (`legacyStatementVoids`: payment date = the ADDITION date, as Cash / Bank and Account Status; void date = the reversal date; amount = cash part + wallet part; each ADDITION serves one void, closest amount, then the latest date before the void; a payment wholly from the wallet is rebuilt from its wallet-part TRANSFER and the 'wallet part of <receipt> returned' row), so it gets its payment row and void row and the cancel / surplus take-back rules read it like a newer void. (3) An older reopen (no `reopenHistory` entry) wrote the money it could not take back in its own log ('Reopen: 150.00 L.E. of the paid amount is no longer in the customer general wallet ...'); that line now gives the 'order reopened (older record)' row on its own day, with or without a later void (a later live-order void no longer adds a second one), and counts as the last reopen for the left-money share of a later void on the cancelled order. Without that log line nothing is added (no figure is made up). Read only; no data is changed.
  - Sheets FB454-FB458 (operations log, older voids), FB459-FB463 (statement, older voids), FB464-FB469 (older reopens), FB475-FB478 (cases missing from FB411-FB447: blanket close after a reopen, more refusals, the two coder choices, back-dated USD / plain-date ledger payment); driver `/home/erp/wt-finance-c9/t/sheets9.py`. FB424 step 2 (no row, undated 150) is superseded by FB464 (an older reopen now gets its row from its log line).

### P. Ledger write protection (the protection part of item E1)

- `POST /api/v1/ledger` and `PUT /api/v1/ledger/:id` (generic collection routes, `addToCollection` / `updateInCollection`), checks in this order: the existing customer-money gate (`genericMoneyWriteGate`, 403), the id check (400), the system-row rule (`systemMoneyRowRefusal`, 400), then the new ones, so every earlier refusal keeps its message:
  1. Role gate `ledgerRoleRefusal` (403). Round 2 (validation 1, G1): the gate is chosen from what the row REALLY is, never from the client's category or orderId. POST: a ledger payment that names an EXISTING order (orderId, internal number or customer reference; it books the order payment) is customer money and keeps its roles `crm`, `finance`, `management`, `admin` (as before, R34 round 7, sheet FB69; sales is refused); every other row (a COST or ADDITION whatever its category, an ADDITION naming an order that does not exist = plain bank money) is written only by `finance`, `management` or `admin`. PUT: the STORED row decides: a customer money row the app wrote (order payment ADDITION linked to an existing order, customer refund / advance / wallet transfer / payment reversal, display-only wallet row) keeps the customer money roles (crm may still edit its description); every other row needs `finance`, `management` or `admin` (an admin through a group counts). A caller with no known role (an unknown user name) is refused on every generic ledger write, whatever the row. The roles come from the sandbox user or, in live mode, from the live user record. Message: `refused: wrong role: ledger entries are written by finance / management / admin; <user> (role <roles or none>) is refused` (payment: `a ledger payment on an order is booked by crm / finance / management / admin; ...` for a known role outside that set; sales gets the older customer money message first).
  2. Locked fields `ledgerLockRefusal` (400) on EVERY row. Round 2 (G3): an allow-list: the generic PUT changes `description` (and free `notes`) only; every other field whose value differs from the stored one is refused (amount, type, accounts, date, category and the money links, the money flags `voidOfPayment`, `voidRecorded`, `walletTransfer`, `accountStatusOnly`, `orderNotFound`, `fromKey` / `toKey`, the user, the receipt, and any field the row did not have). A field sent with its stored value is no change; `logs` is server-owned. Message ends with `(refused: <fields>)`. (G2) The leading words that carry a meaning stay as the app wrote them (text may be added after them): 'Payment VOIDED' (rows of a void written before the `voidOfPayment` flag existed; Cash / Bank and the log still read them, on REFUND / DEDUCTION / TRANSFER rows only), 'PO <n>: payment above the PO gross', 'Blanket close <n>:', 'Cancelled PO <n>:', 'Reopened PO <n>:' and the lead of a display-only wallet row; an edit can neither add nor remove them. A wrong entry is corrected with a new entry (the reverse / correct buttons are a later item).
  2b. Create rules `ledgerCreateRefusal` (400, round 2 G3 / G4): the generic POST cannot send a system id (`led_`, `sp_ledg_`, `adv_cust_`, `ob_`, `sp_open_`, `sp_`, `nt_`) or the id of a row that exists (Cash / Bank and the log skip some prefixes, an order payment points at its ledger row by id), a money flag (`voidOfPayment`, `voidRecorded`, `walletTransfer`, `accountStatusOnly`, `orderNotFound`, `fromKey`, `toKey`, `ledgerEntryId`, `supplierPaymentId`, `isOpening`), or a description starting with one of the marked leading words above.
  2c. Round 3 (validation 2, V2-G1 to V2-G5): the POST stores `type` trimmed and in upper case before every gate (so the gate, the order payment booking, Cash / Bank and the operations log read the same type) and `ledgerCreateRefusal` refuses (400) a type outside ADDITION / COST / REFUND / TRANSFER / DEDUCTION (OPENING keeps its own 403), an amount that is not a number above 0 (the screens send only positive amounts; record-payment is not changed), and the categories `Supplier Payment` / `Supplier Refund` in any case or spacing (only the supplier payment and refund actions write them; Cash / Bank and the log count them from `supplierPayments`). The role gate and the booking use ONE order lookup, `ledgerBookingTarget` (orderId, internal number, customer reference; when the entry names a customer only that customer's orders count): an entry the booking would refuse keeps the customer money gate and gets the booking's 400; an entry that books on no order is plain bank money, finance / management / admin only (crm 403), also when its `poNumber` is another customer's reference. Sheets FB334-FB338 (one lookup), FB339-FB343 (type case), FB344-FB348 (amount above 0), FB349-FB353 (supplier categories), FB354-FB358 (Cash / Bank and log agree), FB364 (PUT allow-list, a field the row never had).
  2d. Round 3 fix (validation 3, V3-G1 / V3-G2): an internal stock order (shared `isInternalStockOrder`: customer 'Internal Stock' or a reference STOCK-..., the test of Cash / Bank, AR and stock value) takes no customer payment: the ledger booking (400) and `record-payment` (400; a negative amount keeps its earlier handling) refuse it; the operations log lists money rows stored earlier on such an order with direction 'none' and the note '(internal stock order: not customer cash, not in Cash / Bank)', so Total in - Total out stays equal to Cash / Bank. The POST stores `amount` as the number the check accepted (text such as '0x1F4', '1e2' or ' 7 ' was stored as text). Sheets FB380-FB384 (internal stock), FB385-FB389 (amount stored as a number); driver `/home/erp/wt-finance-c6/t/sheets6.py`.
  2e. Round 3c (validation 4, O1 / CALC4-G4): `POST /api/v1/customers/:id/wallet-transfer` refuses (400) a transfer INTO an internal stock order (the same shared test); a transfer OUT of money such an order already holds stays allowed, so old money can be moved back. Sheets FB406-FB410.
  2f. Round 3d (validation 5, V5-G2 / O4): an order that holds money (a payment row, or paid money / surplus moved to the customer wallet) never becomes an internal stock order by another route: the order edit `PUT /api/v1/orders/:id` (a reference STOCK-... or the customer 'Internal Stock', any case or spacing), `POST /api/v1/customers/merge` into 'Internal Stock', and a customer rename to 'Internal Stock' are refused (400, nothing changed: `stockMoneyRefusal`); edits of orders without money and edits that do not change whether the order is internal stock are unchanged. The shared `isInternalStockOrder` drops the rej_<date>_ prefix of the reference, so a STOCK- order that was cancelled and reopened stays an internal stock order (no payment, no wallet transfer into it). Sheets FB434-FB443 (FB442-FB443: the back-dated surplus row, O2).
  2g. Round 3e (calculation validation 6, CALC6-G1; validation 6, OB1, OB2, OB5): two readings of an internal stock order (shared/orderMoney.js). The ORDER reading `isInternalStockOrder` (rej_<date>_ prefix dropped) decides sale, receivable, stock value, the statement and the refusals of new money (record-payment, wallet transfer in). The MONEY reading `isInternalStockMoneyOrder` (customer 'Internal Stock' or a reference that itself starts 'STOCK-') decides whether money stored on an order is internal stock money (not in Cash / Bank, the operations log, the customer wallets). So money that the released c6fcea8 (or any later version up to 5357111) let onto a STOCK- order of a normal customer that was cancelled (rej_<date>_STOCK-..., cancelled or reopened), paid before or after the cancel, keeps counting as customer money as it was booked: Cash / Bank, closed Account Status months and the operations log are unchanged against those versions; the order is still no receivable; and its money (`isRenamedStockOrder`) is shown in the customer GENERAL wallet (it owes nothing, so all money on it is paid above its price; supplier payments for the stock are company costs and are not deducted), in the customer record, the position (outside POs, not a PO wallet), Account Status (its dated payment rows are rows of the general wallet) and the Finance > Ledger tab balance sheet (customer wallets line). The stored general bucket that pay-from-wallet, refund and transfers spend is unchanged: a wallet transfer OUT of the order moves the money there and changes no figure. Money on a STOCK- order that was never cancelled stays internal stock money (unchanged). `stockMoneyRefusal` refuses an edit that makes a money order internal by either reading (e.g. rej_<date>_STOCK-K1 edited back to STOCK-K1). No data is moved. Screens: the Order Management save shows 'Transaction failed: <server reason>' and the CRM customer save shows 'Save failed: <server reason>' (before: 'Transaction failed.' / nothing); the front-end stock-order tests (utils isStockOrder, Order Management, Finance dashboard / stock orders / P&L list, Part History, Sourcing, Tax Clearances, Technical Review, the order search) use the shared `isInternalStockOrder`. Moves OUT of internal stock (validation 6, OB6) and the withholding observation O1 are unchanged. Sheets FB448-FB453 (money on a cancelled STOCK- order), FB470-FB474 (screens); driver `/home/erp/wt-finance-c9/t/sheets9.py`.
  3. Audit (`logs` on the row, server-owned, a client value is ignored): the generic POST writes `Ledger entry created: <TYPE> <amount> (<from> -> <to>)`; a PUT that changes the description appends `Description changed from "<old>" to "<new>"` (other changed free fields: `Ledger entry updated: ...`), each with user and time.
- Checked before the change: no screen and no server flow used the generic PUT to change those fields (`dataService.updateLedgerEntry` has no caller; record-payment, cancel-payment, advances, refunds, transfers, openings and supplier payments write `db.ledger` directly). The only generic ledger writers on screen are Ledger > Add Entry and the tax settlement dialog (both finance). Behaviour change on purpose: a non-finance role (e.g. sales) can no longer add a plain manual ledger entry through the API (earlier sheet FB31 step 5 expected 201; it now gets 403).
- Note: the Ledger tab shows the source 'Manual' for every ledger row that is not an order payment or a supplier payment row, including rows the app wrote itself (customer payment cash part, advance deposit). 'Manual' there means 'from db.ledger', not 'typed by hand'; the protection above applies to all ledger rows whatever their source.
- Sheets FB279-FB283; round 2: FB314-FB318 (G1 role gate), FB319-FB323 (G2 leading words), FB324-FB328 (G3 locked fields), FB329-FB333 (G4 ids and flags on create); FB31 step 5 updated (a sales user is refused a company cost, fin1 posts it).

## Backup segregation & streaming archives (.nxarchive v2)

Two backup endpoints, two scopes — do not collapse them.

| Endpoint | Scope | Includes |
|---|---|---|
| `GET /api/v1/full-backup` | All business data | orders, customers, inventory, ledger, contracts, supplier payments, settings, etc. **Excludes** `users` and `userGroups`. Settings stay encrypted. |
| `POST /api/v1/full-restore` | Restores full-backup | Disk-based streaming restore via `unzipper` to a temporary directory; idempotent encryption handling. |
| `GET /api/v1/backup-users-groups` | Identity | `users` + `userGroups` + **`settings.helpLinks` + `settings.helpVideos`** (help content travels with identity, not with full backup). |
| `POST /api/v1/restore-users-groups` | Restores identity backup | — |
| `GET /api/v1/backup` | Lightweight settings-only | Just the settings object. |
| `POST /api/v1/restore` | Restores settings | — |

### Streaming Archive Architecture (.nxarchive v2)

To avoid Node.js memory exhaustion and heap crash errors on large databases or file directories:
- **Streaming export (`GET /api/v1/full-backup`):** Pipes `archiver.ZipArchive` directly into an AES-256-GCM cipher and streams chunks to the HTTP response.
  Binary layout: `[16 bytes salt] [12 bytes IV] [Encrypted Payload] [16 bytes AuthTag]`.
- **Disk-based restore (`POST /api/v1/full-restore`):** Receives the uploaded archive via `multer({ dest: os.tmpdir() })`, decrypts to disk, and extracts files via `unzipper` into a temporary directory before applying them to `db.json` and `uploads/`.
- **Archive conversion utility (`convert_backup_format.js`):** Run `node convert_backup_format.js <old-backup.nxarchive>` to convert legacy format archives (`[salt][iv][tag][payload]`) to the v2 streaming format.

Restore is **idempotent** for sensitive values: if an incoming value is already encrypted, re-encryption is skipped. Full-backup archives are AES-256-GCM-encrypted with the user's passcode; full-restore decrypts and writes as-is.

---

## Sensitive data encryption

Six fields are AES-256-CBC encrypted at rest in `db.json` using a key derived from the factory server passphrase (`FACTORY_PASS`).

**Encrypted fields (`SENSITIVE_PATHS` in `server.js:769`):**

- `settings.geminiConfig.apiKey`
- `settings.openaiConfig.apiKey`
- `settings.emailConfig.password`
- `settings.googleDriveConfig.clientSecret`
- `settings.googleDriveConfig.refreshToken`
- `settings.localStorageConfig.secretKey`

**Lifecycle:**

- **On read (`GET /api/v1/settings`):** server decrypts before sending to the frontend.
- **On write (`PUT/POST /api/v1/settings`):** server encrypts before saving.
- **On backup (`/api/v1/backup`):** settings remain encrypted in the backup file; not decrypted for export.
- **On restore (`/api/v1/restore`):** server checks if incoming values are already encrypted (skips re-encryption) or encrypts plaintext values. Idempotent and safe.
- **On full-backup (`/api/v1/full-backup`):** the entire archive is encrypted with the user's passcode using AES-256-GCM. On full-restore, the archive is decrypted and extracted as-is (settings remain encrypted on disk).

**Critical rule:** **Never rotate `FACTORY_PASS` after go-live** — it will brick all existing encrypted values. Treat it as the root credential.

---

## Google Drive integration (per-customer instance)

This app is distributed per customer copy (not SaaS), so each customer configures Google Drive from the UI:

- Open **System Core Control → Integrations**
- Enter **Google Client ID** and **Google Client Secret**
- Optionally set **OAuth Redirect URI** (leave blank to auto-generate from current origin)
- Set **Target Drive Folder Name**
- Save settings, then click **Connect Google Account**

Folder targeting uses a human-friendly folder name in settings (`googleDriveConfig.folderName`). During upload the backend searches Google Drive for a folder with that exact name, reuses it if found, otherwise creates it, and caches its ID internally (`googleDriveConfig.folderId`).

**Recommended OAuth redirect URIs for this project:**

- `http://localhost:3005/api/v1/integrations/google-drive/callback`
- `https://nexuserp-nrh3.onrender.com/api/v1/integrations/google-drive/callback`

---

## Per-User & Shared Team Sandboxes (v3.5.1)

Each user can log into one of three environments:

1. **🏢 Live ERP (Production)** — the canonical `db.json`; no header, no isolation.
2. **🧪 My Own Sandbox** — a per-user `db.sandbox.<username>.json` that is clean & empty on first login (no live credentials copied), seeded with four departmental `userGroups` and the creator's own `users` row.
3. **👥 Shared Team Sandbox** — a sandbox created by another user who invited you via User Management inside their sandbox.

The feature is **header-driven, not URL-driven**: every authenticated request carries the `x-user` header (always) and optionally `x-sandbox-owner` (when in a sandbox). The server resolves tenancy in a single middleware and every downstream handler is unaware of which DB it is reading.

### Architecture diagram

```mermaid
graph TD
    Login[Login Screen<br/>Environment Dropdown] -->|POST /api/v1/login| LoginRoute
    LoginRoute -->|env=live| Live[db.json]
    LoginRoute -->|env=self| Self[db.sandbox.&lt;me&gt;.json]
    LoginRoute -->|env=&lt;owner&gt;| Shared[db.sandbox.&lt;owner&gt;.json]
    Browser[Browser] -->|x-user + x-sandbox-owner| Middleware
    Middleware -->|resolve| GetDb[getDb req]
    GetDb --> SelfDB[Read sandbox DB]
    GetDb --> LiveDB[Read live DB]
```

### How the multi-tenant middleware works

`server.js` registers one middleware (after `cors()` / `bodyParser.json`, before any `/api/v1/*` route) that:

1. Reads `x-user` and (optionally) `x-sandbox-owner` from the request headers.
2. Sanitizes the sandbox owner with `sanitizeUsername()` (NFC normalize → lower → strip non-`[a-z0-9_]` → collapse runs of `_` → trim → 32-char cap → fallback `'user'`).
3. Looks up the user in `db.sandbox.<owner>.json`'s `users` array.
4. If the user is present → sets `req.sandboxDbPath`, `req.sandboxOwner`, `req.roles`. Live-only requests pass through with `req.sandboxDbPath = null` and **zero extra disk I/O**.
5. If the user is **not** in the sandbox → returns `403 ACCESS_REVOKED` and stops the request chain (revocation enforcement).

Once the middleware has run, every handler can call:

| Helper | Purpose |
|---|---|
| `getDbPath(req)` | Returns `req.sandboxDbPath ?? DB_PATH`. The single argument to every `readDb()` / `writeDb()` call. |
| `isSandbox(req)` | `Boolean(req.sandboxDbPath)`. Used in guards (`/api/v1/wipe`, `/api/v1/sandbox/reset`) and in `sendEmail` to short-circuit with `{ simulated: true }`. |
| `getDb(req)` | `readDb(getDbPath(req))`. The 27-call-site replacement for `readDb()`. |

### File layout

| Path | Lives in | Notes |
|---|---|---|
| `db.json` | repo root | Live production DB. Always in `.gitignore`. |
| `db.sandbox.<sanitized>.json` | repo root | One per user. In `.gitignore` (added in v3.5.1). |
| `db.sandbox.<sanitized>.json.local.bak` | repo root | One-write safety copy, same convention as live. |
| `uploads/` | repo root | Live uploads (PODs, e-invoices, WHT). |
| `uploads/sandbox/<sanitized>/{pod,einvoices,wht_certificates}/` | repo root | Sandbox uploads. Created on first write. `resolveUploadDir(req, subDir)` (server.js) picks the right root based on `req.sandboxOwner`. |

> **Single source of truth warning:** the four default `userGroups` in `db.stub.json`, in the personal-sandbox bootstrap at `server.js:6098-6103`, and in the spec doc are currently duplicated. A future refactor should centralize them.

### Login flow

`POST /api/v1/login` (server.js:6045) has four branches, in this order:

1. **Factory backdoor** — only valid for the first 5 minutes after `SERVER_START_TIME`, only into Live, password checked against `FACTORY_PASS`.
2. **Live** — verify against `db.json` users.
3. **Self** — verify against `db.json` (user must exist in Live); if `db.sandbox.<me>.json` is missing, bootstrap it from `db.stub.json` + 4 default `userGroups` + the live user entry; return `{ sandbox: true, sandboxOwner: <sanitized>, sandboxLabel: "My Own Sandbox (<name>)" }`.
4. **Shared** — verify against `db.sandbox.<owner>.json` users; return the matching user with `sandboxOwner = <owner>`.

The login response is stored in `localStorage` under `nexus_user`. Every subsequent request sends `x-sandbox-owner` if the saved user has `sandbox: true` (wired in `services/dataService.ts:46-62`).

### Login discovery endpoint

`/api/v1/auth/environments` evaluates `req.query.username || req.headers['x-user']`. If no username has been entered yet, it immediately provides both **Live ERP (Production)** and **Personal Sandbox (Isolated Testing)** so the sandbox option is always available on the login screen. When a username is typed, it debounces (250 ms) to resolve `My Own Sandbox (<User Name>)` and any shared team sandboxes.

### Frontend UX

- **Login screen** (`components/Login.tsx`): the username field triggers a 300 ms debounced call to `/api/v1/auth/environments` (TTL-cached server-side for 30 s; 60 s eviction sweeper on a `Map`). The dropdown shows Live ERP, My Own Sandbox, and any shared team sandboxes the user has access to. Selecting one POSTs to `/api/v1/login` with `environment: <id>`.
- **Persistent banner** (`App.tsx:807-835`): when `currentUser.sandbox` is true, a top banner shows the environment label, the active user, and three actions:
  - **Reset Data** → opens a modal that requires the user to type `"RESET"` (uppercase) before posting to `/api/v1/sandbox/reset`.
  - **Revert to Login State** → restores the auto-captured `db.sandbox.<owner>.login_snapshot.json` (sky-blue button beside Reset).
  - **Exit Sandbox** → clears `localStorage` and returns to the login screen.
- **Footer version** (`components/Login.tsx:158`): bumped to `v3.5.0-Sandbox` in this release.

### Sandbox session login snapshots

On every sandbox login (or admin sandbox switch), the backend auto-saves a snapshot `db.sandbox.<owner>.login_snapshot.json`. The "Revert to Login State" button in the top sandbox banner restores it. Useful for repeatable training and demo scenarios.

### Safety guards

| Guard | Where | Behavior |
|---|---|---|
| `/api/v1/wipe` | `server.js:3238` | Returns `400 Direct wipe is disabled in sandbox mode. Use /api/v1/sandbox/reset.` when `isSandbox(req)`. |
| `/api/v1/sandbox/reset` | `server.js:3246` | Returns `400 Must be in sandbox mode.` if called from Live. On success: clears the business collections in the user's sandbox DB, preserves `users` and `userGroups`, deletes and recreates `uploads/sandbox/<owner>/`. |
| `sendEmail(..., req)` | `server.js:1480` | Short-circuits with `{ success: true, simulated: true }` when `isSandbox(req)`. |

### Startup migration sweep & schema version history (v0 → v11)

`CURRENT_SCHEMA_VERSION = 11` (`server.js:119`). `migrateAllSandboxesOnStartup()` runs synchronously **before `app.listen()`** and:

1. Reads `__dirname` for any `db.sandbox.*.json` (excluding `.local.bak` and `.tmp`).
2. For each, checks `settings[0].dbSchemaVersion` against `CURRENT_SCHEMA_VERSION`.
3. If behind, runs the migration chain via `applySchemaMigrations(db, targetPath)`.
4. Logs `migrated / skipped / errored` counts.

**Complete Migration History:**

| From → To | Feature | Behavior |
|---|---|---|
| v0 → v1 | Roles & Mappings | Ensures `shipment`, `suppliers`, and `planning` exist and decouples shipment from order_management. |
| v1 → v2 | Help Center | Initializes `settings.helpLinks = []` and `settings.helpVideos = []`. |
| v2 → v3 | Multi-Currency | Backfills `currency = 'L.E.'` and `conversionRate = 1` on all existing orders. |
| v3 → v4 | Contracts Collection | Initializes `db.contracts = []` if missing. |
| v4 → v5 | API Keys Support | Initializes `db.apiKeys = []` for header authentication (`x-api-key`). |
| v5 → v6 | Outsourcing No RFP | Sets `noRfpNeeded = true` and updates status to `RUNNING_OUTSOURCING_CONTRACT`. |
| v6 → v7 | Live Access Control | Enables per-user `liveAccess` toggling in User Management. |
| v7 → v8 | Cost Sheet Extraction | Extracts legacy inline base64 cost sheets from order items to physical files under `uploads/cost_sheets/`. |
| v8 → v9 | Sourcing Role | Registers `sourcing` (taslemat) role and navigation mapping across all environments. |
| v9 → v10 | Complete Base64 Sweep | Purges all remaining embedded base64 cost sheets across `orders[].costSheets[]` and `items[].costSheets[]` into physical files under `uploads/cost_sheets/`, completely unbloating `db.json` and preventing V8 heap exhaustion on low-memory servers (e.g. Render 512MB). |
| v10 → v11 | Dropbox Storage Integration | Initializes `settings.dropboxConfig` with default configuration (`enabled: false`, `autoUploadExternalSubmissions: true`, `folderPath: '/NexusERP_Uploads'`) and registers `dropboxConfig.appSecret` and `dropboxConfig.refreshToken` in `SENSITIVE_PATHS` for automatic AES-256-CBC encryption at rest and in backups. Uploads (POD, e-invoices, WHT certificates, cost sheets, supplier receipts) auto-sync to Dropbox, and missing local files stream directly from Dropbox with local disk caching. |

On-read migration in `readDb()` remains an active backstop, so any sandbox DB created after server boot is automatically migrated on first read.

### Discovery cache

`/api/v1/auth/environments` is cached in a `Map` keyed by username with a 30 s TTL. A `setInterval(..., 60000).unref()` sweeper evicts expired entries. The endpoint also requires `x-user` and `?username=` to match (case-insensitive) before returning the personal + shared lists. Without a match, only the Live environment is returned — preventing unauthenticated enumeration.

### Authoritative user role & profile synchronization across sandboxes

**Live database is the source of truth** for user roles, group assignments, names, emails, credentials. A universal multi-layer sync pipeline keeps sandboxes current:

1. **Startup sweep** — `syncAuthoritativeUsersToSandboxes(startupDb)` runs on server boot, sweeping all existing sandbox DBs and propagating live user roles/profiles.
2. **User Management mutation hook** — any user creation, role update, or deletion in User Management immediately triggers `syncAuthoritativeUsersToSandboxes`.
3. **Login & sandbox switch verification** — during `/api/v1/login` and `/api/v1/admin/switch-sandbox`, the backend synchronizes the authenticating user against `liveDb.users` and returns the latest live `roles` and `groupIds`.
4. **Multi-tenant middleware check** — requests dispatched with `x-sandbox-owner` continuously reconcile `userEntry.roles` with `liveUser.roles`, ensuring role amendments immediately grant or restrict module views across all sandboxes.

### Multi-User Sandbox Collaboration & Membership

Sandbox owners and administrators can invite other live users to collaborate directly inside an existing sandbox:

1. **Invitation & Access Model**: Live users are invited by username into `db.sandbox.<owner>.json`'s `users[]` list. Their active roles from the Live environment are mirrored into the sandbox.
2. **Access State**: `sandboxAccess: boolean` determines whether the invited user can currently access that sandbox. Inactive members can be re-enabled without losing identity history.
3. **API Endpoints**:
   - `GET /api/v1/sandbox/:owner/members` — lists all members and their access status.
   - `POST /api/v1/sandbox/:owner/members` — invites a user (payload: `{ username, sandboxAccess }`).
   - `PATCH /api/v1/sandbox/:owner/members/:username` — updates member status (e.g. toggles `sandboxAccess`).
   - `DELETE /api/v1/sandbox/:owner/members/:username` — soft-revokes access (`sandboxAccess = false`).
4. **Permissions Guard**: `assertCanManageSandbox(req, targetOwner)` ensures only the sandbox owner or an administrator can manage membership. The owner record itself cannot be modified or deleted.
5. **UI Management**: Managed from `components/DataMaintenance.tsx` via the "Invite Sandbox Member" modal and member list.

### Per-User Live Access Control (`liveAccess`)

To safely allow external, junior, or training personnel to work in sandboxes without risking live production records, administrators can restrict access to the Live ERP environment:

- **Flag**: `User.liveAccess?: boolean` (defaults to `true` or `undefined`).
- **Enforcement**: In `POST /api/v1/login`, if the user attempts to log into the `'live'` environment and has `liveAccess === false`, the server responds with `403 Forbidden` (`Live login is disabled for this account. Please use a sandbox environment or contact your administrator.`).
- **Sandbox Access Unaffected**: The user can still log into their personal sandbox (`env=self`) or any shared sandbox they have been granted access to (`env=<owner>`).
- **Admin Protection**: Administrators cannot revoke their own `liveAccess` via the UI, and the root `admin` account is hard-coded to always retain Live access.

### RESTful API Architecture, Automated Token Sandboxing & API User Guide

To enable full-fidelity headless automation, scripts, and third-party integrations matching 100% of the Web UI's capabilities:

1. **Role Inheritance**:
   - Every generated API Key (`ApiKey`) records its creating username and automatically inherits the user's active authoritative roles (`roles: liveUser.roles || []`).
   - Requests authenticated via `x-api-key: <key>` or `Authorization: Bearer <key>` possess the full operational permissions granted to that user.

2. **Sandbox-by-Default Protection & Live Checkmark (`allowLive`)**:
   - By default, API tokens have `allowLive: false` (unchecked in the UI).
   - In the tenancy middleware (`server.js`), any request carrying an API key where `allowLive !== true` is **strictly forced into the token owner's personal sandbox** (`sandboxOwner = keyRec.username`), auto-provisioning `db.sandbox.<username>.json` if it does not already exist.
   - **Zero Live Leakage**: Even if an API request explicitly sets `targetEnv = 'live'`, passes `x-sandbox-owner: null`, or queries live routes, the request is unconditionally diverted to the user's sandbox. Live production data cannot be touched or corrupted.
   - **Explicit Live Bypass**: Only when an administrator or user explicitly checks **"Allow Live Data Access"** (`allowLive: true`) on the API key will requests authenticated by that key target the live production database (`db.json`).
   - In `components/DataMaintenance.tsx`, API keys display visual badges for "Live Allowed" (emerald) vs "Sandbox Only" (amber), show inherited roles, and provide a quick toggle button to switch environments with instant effect.

3. **Programmatic REST API User Guide (`get_user_guide`)**:
   - Backend module: `api_user_guide.js` exports comprehensive Markdown documentation and JSON specifications detailing all 12 business domains, dispatch action payloads, sub-resources, parameters, headers, and code examples.
   - REST Endpoints:
     - `GET /api/v1/user-guide` — returns structured documentation (supports `?format=json` or `?format=markdown`, plus `?download=true` for browser file downloads).
     - `GET /api/v1/user-guide/download` — dedicated direct download endpoint serving `NexusERP_REST_API_User_Guide.md`.
   - Client DataService Method: `dataService.get_user_guide(format, download)` facilitates programmatic retrieval and file downloads from any React component or script.
   - User Interface: Direct download buttons are surfaced in both the **Help Center** (`components/HelpModule.tsx`) under a Developer RESTful API card and the **Data Maintenance** API Key manager (`components/DataMaintenance.tsx`).

4. **Web UI Functional Parity & Sub-Resource Endpoints**:
   To ensure every button and action across all Web UI modules is executable over REST:
   - `POST /api/v1/orders/:id/items` — add line item to order.
   - `PUT /api/v1/orders/:id/items/:itemId` — update line item properties.
   - `DELETE /api/v1/orders/:id/items/:itemId` — remove line item.
   - `POST /api/v1/orders/:id/hold` — toggle hold status with reason.
   - `POST /api/v1/customers/:id/hold` — toggle customer-wide operational hold.
   - `POST /api/v1/suppliers/:id/parts` — add new priced part to supplier catalog.
   - `PUT /api/v1/suppliers/:id/parts/:partId` — update supplier part.
   - `DELETE /api/v1/suppliers/:id/parts/:partId` — soft-delete part into Deleted Suppliers Vault.
   - `POST /api/v1/suppliers/:id/blacklist` — blacklist/unblacklist supplier.
   - `POST /api/v1/inventory/adjust` — adjust warehouse stock with reason and audit log.
   - `GET /api/v1/procurement/unique-po-number` — generate collision-free PO sequence number.
   - `GET /api/v1/reports/orders` — aggregate financial and order execution metrics.

### Configuration

- **No new environment variables.** The feature uses the existing `DB_PATH` (for live) and derives sandbox paths via `path.join(__dirname, 'db.sandbox.' + sanitizeUsername(owner) + '.json')`.
- **`vite.config.ts`** `server.watch.ignored` was extended to `**/db.sandbox.*.json` and `**/db.sandbox.*.json.local.bak` so HMR does not restart on every sandbox write during development.

### Where to read the full spec

`C:\Users\moata\.local\share\kilo\plans\1786643099095-user-sandbox-plan.md` (Amendment v3.5.1 at the top). Anyone touching sandbox code should re-read the amendment first.

### Open concerns (from Amendment v3.5.1)

- **`/uploads` static-serve guard + HMAC signed file URLs** — deferred together; only matter if a static-serve path is ever added. Right now no `app.use('/uploads', express.static(...))` exists.
- **`db.stub.json` userGroups triplication** — duplicated in `db.stub.json`, `server.js:6098-6103`, and the spec doc. Centralize when convenient.

---

## Part number & sourcing rules

1. **Mandatory Part Number / SKU Uniqueness Rule.** Every component Part Number / SKU must be **strictly unique** within its catalog domain:
   - **Supplier Price Lists:** `partNumber` must be unique per supplier (enforced in `dataService.addPartToSupplier`, `dataService.updatePartInSupplier`, `SupplierModule.tsx` manual form, and inline editing).
   - **Inventory Items:** `sku` must be unique across all inventory records (enforced in `InventoryModule.tsx`).
   - **Validation:** all comparisons are normalized (whitespace-trimmed and case-insensitive). Duplicate Part Number throws a validation error and blocks saving.
2. **Sourcing Catalog Auto-Complete Relevance Ranking Engine.** The auto-complete dropdown in **Technical Review** (`TechnicalReviewModule.tsx`) and **Studying** (`StudyingModule.tsx`) uses `calculateCatalogMatchScore` (`utils.ts`):
   - Score 1000: exact Part Number / SKU match.
   - Score 800: Part Number prefix match.
   - Score 600: Item Description prefix match.
   - Score 400: Part Number substring match.
   - Score 200: Item Description substring match.
   - Score 100: Vendor / Supplier name match.
   - **Dual-Field Matching:** if both Part Number and Component Description have search terms, dual matches receive a `+500` bonus. Permissive scoring prevents one-field terms from rejecting matches in the other.
3. **Role-Gated Supplier Part Editing (Administrators Only).** Inline part editing in `SupplierModule.tsx` is strictly restricted to users with the `admin` role (`isAdmin = userRoles.includes('admin')`). Non-admins cannot see or trigger the edit button. Updates go through `dataService.updatePartInSupplier` and audit-trail in `db.json`.
4. **Dedicated 'Active Suppliers' & 'Deleted Suppliers' Navigation Tabs.** Two top-level tabs: Active Suppliers (commercial vendors + price list mgmt) and Deleted Suppliers (admin-only immutable vault).
5. **Part Deletion, 'Deleted Suppliers' Vault, and Strict Immutability.**
   - **Automatic migration on deletion:** removed from supplier → moved to `'Deleted Suppliers'` (`isDeletedSupplier: true`). Metadata preserved (`originalSupplierId`, `originalSupplierName`, `deletedAt`).
   - **Hidden from non-admins:** filtered out of `SupplierModule.tsx`, sourcing catalogs, and procurement selection.
   - **Strict immutability:** parts inside `'Deleted Suppliers'` are permanently locked — no edit/delete by anyone, including administrators.
6. **Real-Parts Only Autocomplete & Dedicated Part Order History.** Autocomplete dropdowns in Sourcing Catalogs strictly search **real, active catalog items** (INVENTORY stock and active SUPPLIERS price lists) — past customer order components are excluded. Click the clock-rotate icon in Commercial Price List, Deleted Suppliers Vault, or Technical Review to see historical customer order usage.
7. **Procurement PO Reference Display, Project/Non-Project Tagging & Universal Search.** Every order card header in `ProcurementModule.tsx` shows the customer's PO ref badge and project/non-project indicator. The universal multi-field search box filters in real time across internal order numbers, customer PO references, customer names, project names (with explicit `non-project` / `project` keywords), item order numbers & descriptions, part numbers, component descriptions, supplier names, supplier part numbers, PO numbers, RFP IDs, and manufacturing steps.
8. **Strict Blanket Order Classification & Procurement UI Clarity.** `isOrderBlanket` exclusively evaluates the explicit `blanketOrder: true` flag — outsourcing items or component contracts no longer classify as Blanket Orders. The "Blanket Orders" tab in `ProcurementModule.tsx` (and i18n keys) was renamed to "Outsourcing" / "Outsourcing Workflow" to eliminate confusion with true blanket orders.
9. **Unified Strategic AI Engine & Sandbox Intelligence Digestion.** `AIAssistant.tsx` shares the same multi-model fallback engine, benchmarks (`nexus_ocr_model_benchmarks_v2`), and failover queue as Order Management OCR. In OpenRouter/OpenAI mode, requests sequence through `nvidia/nemotron-3-nano-omni-30b`, `dots-studio/dots-3-note-preview`, `google/gemma-4-26b`, `minimax/minimax-m3`, `openrouter/auto` with per-model timeouts and instant recovery. In Gemini mode, native Google GenAI is invoked. The assistant ingests `isSandbox` / `sandboxOwner` / `environmentName` and the full sandbox order ledger for targeted bottleneck analysis, Mermaid diagrams, and 8-stage operational guidance.
10. **Finance View Project Tagging, Universal Project Search & Collapsible Cards.** Finance cells show project name (violet badge) or "Non-Project" indicator. The search filter supports project name substrings and explicit keywords `non-project` / `non project` / `nonproject` (isolates non-project orders) and `project` / `projects` (isolates project-linked orders). All order rows start collapsed by default; an "Expand All / Collapse All" toolbar toggle is available. Interactive buttons (Invoice, Payment, Void, Gov E-Invoice, Hold, Reject, Download) and numeric inputs (currency conversion, dispatch authorization) prevent event propagation, ensuring actions can be performed without toggling card expansion.
11. **Finance Blanket Orders History & RFP Requirement Clearance.** The dedicated 'Blanket History' tab (`blanket_history`) groups blanket orders by calendar month in descending order, providing real-time multi-query search and instant direct downloads of each order's latest active cost sheet. In the main Finance view, the teal 'Blanket' indicator is strictly gated: an order displays 'Blanket' only when it has a blanket contract link AND Procurement has explicitly certified it as 'No RFP Needed' (`isOrderNoRfpNeeded`). Orders linked to blanket contracts that still require RFP work are rendered as 'Non-Blanket' with explanatory tooltips.
12. **Procurement Live Cost Sheet Recalculation & Formula Cascade Engine.** The interactive cost sheet spreadsheet editor employs a fixed-point evaluation engine (`computeResolvedCostSheetValues`, up to 6 passes) to dynamically resolve cascading formula-of-formula references in real-time as users modify green editable cells. On saving, calculated formula outcomes are baked directly into the workbook cell values (`worksheetCell.v = val`) so downstream consumers reading through `sheet_to_json` immediately observe updated Working Resource counts and Real Costs without requiring an external spreadsheet recalculation.
13. **Stock Component Allocation & Dynamic Remaining Balance.** Internal stock orders (`customerName === 'internal stock'` or PO starting with `STOCK-`) maintain an `allocatedQty` and reduce remaining quantity dynamically. Allocation is audited cross-order via `reconcileStockAllocations`. Depleted stock components are flagged `DEPLETED` (`remaining <= 0.0001`). When requested allocation quantity exceeds available stock, the system automatically fulfills available units and provisions a remainder component in `PENDING_OFFER` for regular procurement.
14. **Automatic Stock Release on Order Modification or Cancellation.** Any customer order rollback (`rollback-to-logged`), rejection (`reject-order`), or supplier PO cancellation/reversion (`cancel-po`, `cancel-po-batch`, `revert-po-to-award`) automatically returns all received components and Product Hub trading items to General Component Stock in `db.inventory` with `RELEASED_TO_STOCK` audit logs. This ensures zero phantom reservations and avoids inventory lockouts.
15. **Inventory Metric Filter Cards & Dual-Subtab Filtering.** The Inventory module provides clickable stat cards for Total Stock, PO-Linked, Reserved, and Free Warehouse Stock with active ring highlights. Clicking a filter dynamically restricts the table view across both Component Stock and Product Hub subtabs.
17. **Turso Cloud Database Write-Through Sync.** When enabled in settings, every database mutation writes through to a remote Turso (libSQL) database (`nexus_state`), and server startup automatically synchronizes the latest cloud state, ensuring persistence across ephemeral container restarts.
18. **Enterprise Finance Operations, Accounting Equation & Multi-Level Financial Architecture.**
   - **Double-Entry Accounting Balance:** Follows the fundamental accounting equation verified across all stages: `Assets (Cash Collected + Customer AR + WIP Inventory) = Liabilities & Equity (Supplier AP + Customer Advance Prepayments + Net VAT Owed to Gov + Realized Profit)`. The General Ledger tab features an Enterprise Balance Sheet Dashboard proving zero company variance with a balanced shield status badge.
   - **PO-Level Financial Tracking (`components/FinanceModule.tsx`):**
     - **Projected vs Realized Profit:** Pipeline margin is tracked as *Projected Profit*. Revenue and profit are recognized in the company P&L only upon issuing an official tax invoice (*Realized Profit*). Pre-invoice sourced costs sit as an asset in *Work In Progress (WIP) Inventory*.
     - **Accounts Receivable (AR) vs Customer Advance:** Issued invoice debt is categorized under *Customer AR* (`Invoice Gross - Payments Applied`). Pre-invoicing customer payments and overpayments are held as balance-sheet liabilities under *Customer Advance*.
     - **Supplier Accounts Payable (AP):** Per-order supplier obligations are calculated as `Sourced Gross Purchases - Sourced Payments Allocated`.
     - **VAT 14% Tax Ledger:** Calculates Output Tax (billed on customer invoice) and Input Tax (deductible on supplier purchases) to maintain real-time Net Tax Owed to the government.
     - **Expanded PO Audit Card:** Each order row expands to show a 4-pillar double-entry ledger card (Assets, Liabilities, Profit & Equity, Tax Ledger) and a detailed Sourced Components & Supplier AP table.
   - **Customer Accounts & Wallets Tab (`customer_wallets`):**
     - **All Customer Accounts (AR & Profitability):** Comprehensive master table across all customer accounts displaying Active Orders, Total Invoiced Sales (Gross & Net), Collections, Customer AR, Wallet/Advance Balances, Realized Profit, Output VAT, and status pills.
     - **Direct Advance Prepayment Recording:** Action button to deposit customer advance payments directly to customer liability wallets via `POST /api/v1/customers/:id/advance-payment` with audit logging and General Ledger additions.
     - **Wallet Application in Invoice Settlement:** When recording invoice payments in the payment modal, users can check "Apply from Customer Wallet" to pay down outstanding AR directly from customer deposit funds.
     - **Expandable Order History:** Instant subtable showing all past and active POs with gross/net revenues, paid collections, AR, WIP, and realized profitability.
   - **Supplier Accounts Payable (AP) & Reporting Tab (`supplier_reporting`):**
     - **6 Top KPI Summary Cards:** Total Suppliers, Committed POs, Delivered Value (goods received in hub), Paid to Date, Fulfilled AP (owed for delivered goods), and Total Open AP (total committed debt).
     - **All Suppliers AP Master Table:** Overview table of all suppliers with components count, committed purchases, delivered value, paid collections, fulfilled AP, total open AP, deductible input VAT (14%), and accounting status.
     - **Single-Supplier Ledger View:** Immediate drill-down with payment dispatching, invoice reference generator, and full allocation ledger.
19. **Universal Supplier PO Search & Order Workflow Status Badges (`v1.0001202`).**
   - **Universal Supplier PO Search:** Dashboard Report search (`OrderReport.tsx`), Backend Report search (`GET /api/v1/reports/orders` in `server.js`), and Finance search (`FinanceModule.tsx`) match component Supplier PO numbers (`comp.poNumber`, e.g. `PO-829515`), superseded/cancelled/reverted PO numbers, supplier names, part numbers, RFP/Award IDs, and `stock` / `internal stock` keywords.
   - **Workflow Status & Supplier PO Badges:** Every order card in Procurement (`ProcurementModule.tsx`), Finance Stock Orders (`FinanceModule.tsx`), Dashboard Report rows (`OrderReport.tsx`), and Order Details BoM (`OrderDetailsModal.tsx`) displays explicit Order Workflow Status badges (e.g. `Waiting Suppliers`) and issued Supplier PO badges (`PO-XXXXXX`).
   - **Post-Approval Acceptance Preservation:** Once an order has completed Technical Review (`technicalReviewFinishedAt` or status beyond `LOGGED` / `TECHNICAL_REVIEW`), subsequent procurement status updates in `processedOrderInternal` do not revoke `item.isAccepted`, and missing `item.orderNumber` identifiers are automatically backfilled (`${order.internalOrderNumber}-${idx + 1}`).
20. **Procurement PO Download Mode Popup & Award/RFP Group Selection (`v1.0001202`).**
   - **Download Purchase Order (PO) Modal:** Clicking the order-header **PO** download button in `ProcurementModule.tsx` when multiple ordered components exist opens an interactive popup modal allowing the user to choose between **Grouped by Supplier** (combines all items sharing the same supplier/PO into a single consolidated PO PDF) and **Per Individual Item** (downloads a separate PO PDF for each component sequentially via `poPrintQueue`).
   - **Full Award/RFP Group Pre-Selection:** Clicking row-level **Award Tender** or **Issue PO** buttons pre-selects all sibling components sharing the same `rfpId` or `awardId` (and supplier) across the order so multi-item supplier awards are issued under a single unified PO number by default.
21. **Finance Stock Order Cancellation (`v1.0001203`).**
   - Finance users can cancel/reject any active Stock Order for any reason directly from the **Stock Orders** tab (`stock_orders`) in `FinanceModule.tsx` via the **Cancel Order** (`orderReject`) button and audit memo modal.
   - Stock Order cancellation executes the exact same lifecycle behavior as a rejected standard order (`case 'reject-order'` in `server.js`, with `'finance'` included in `ACTION_ROLE_GATES['reject-order']`): releases any supplier advance payment allocations back to the supplier's general wallet (`unallocatedAdvance`), renames `internalOrderNumber` and `customerReferenceNumber` with `rej_YYYY-MM-DD_`, marks `order.status = OrderStatus.REJECTED`, cancels unreceived supplier POs (`executeComponentPoCancelOrExtension`), and leaves any already-received stock in free general warehouse inventory without double-decrementing reservations. `isStockOrder(order)` also recognizes rejected stock orders prefixed with `rej_YYYY-MM-DD_STOCK-`.

---

## Deploying to Vercel (not currently supported out of the box)

The project ships for **Render + local** by default (see `render.yaml`). Vercel needs significant adaptation because the DB is a JSON file and `server.js` calls `app.listen()` (which Vercel doesn't support).

### Structural challenges (be aware before you start)

1. **Vercel is serverless.** The current `server.js` ends with `app.listen(PORT)`. Vercel needs `module.exports = app` (or `export default app`) — you can't bind a port.
2. **The filesystem is read-only except `/tmp`.** `db.json`, `db.sandbox.*.json`, and `uploads/` cannot live in the project tree on Vercel. They need an external store (Vercel KV, Postgres, S3, etc.) pointed at via `DB_PATH` / `UPLOADS_PATH`.
3. **Cold starts wipe `/tmp`.** Anything not in external storage is gone on the next cold start.
4. **Sandboxes (`db.sandbox.*.json`) don't work** as designed. Either (a) disable sandboxes in production on Vercel, or (b) move each sandbox DB to its own KV/S3 key.
5. **Function timeouts:** 10s on Hobby, 60s on Pro. Long ops (full backup, large import) need to be split or backgrounded.
6. **Per-customer model:** Vercel is multi-tenant. For a single-customer Vercel deploy, create one Vercel project per customer. The `render.yaml` does not apply.
7. **Google Drive OAuth callback URL** (`/api/v1/integrations/google-drive/callback`) must be added to the Google Cloud console for the Vercel origin.

### Minimum changes required

| File | Change |
|---|---|
| **New `vercel.json`** | Routes config: build static frontend, route `/api/*` to a serverless function, set framework to none (Vite static + Express handler) |
| **New `api/index.js`** | Re-exports the Express `app` from `server.js` as a Vercel-compatible handler. `server.js` must export `app` without calling `app.listen()` on Vercel. |
| **`server.js`** | Wrap the `app.listen(PORT)` call in `if (require.main === module) { ... }` so it only runs when started directly (local/Render), not when imported by Vercel. |
| **`readDb` / `writeDb`** | Replace the local filesystem calls with a storage adapter that talks to Vercel KV / Postgres / S3. This is the biggest refactor. |
| **`uploads/`** | Move to Vercel Blob or S3; the local `multer.diskStorage` path needs to swap for a streaming uploader. |
| **Sandbox writes** | Either disable on Vercel (gate by `process.env.VERCEL === '1'`) or move per-owner files to per-owner KV keys. |

### Minimum `vercel.json` template

```json
{
  "version": 2,
  "buildCommand": "npm run build",
  "outputDirectory": "dist",
  "framework": null,
  "functions": {
    "api/index.js": {
      "maxDuration": 60,
      "memory": 1024
    }
  },
  "routes": [
    { "src": "/api/(.*)", "dest": "/api/index.js" },
    { "src": "/(.*\\.(?:js|css|svg|png|jpg|jpeg|gif|ico|woff2?|ttf|eot))", "dest": "/$1" },
    { "src": "/(.*)", "dest": "/index.html" }
  ]
}
```

### Minimum `api/index.js` template

```js
// Vercel serverless entry — re-exports the Express app built by server.js.
// Local: `node server.js` still calls app.listen() (wrapped in
// `if (require.main === module)`). Vercel imports the default export.
import app from '../server.js';
export default app;
```

### Required environment variables (Vercel Project Settings → Environment Variables)

| Var | Purpose | Example |
|---|---|---|
| `DB_PATH` | External storage path/key for `db.json` | `vercel-kv://nexus-prod-db` or `s3://bucket/db.json` |
| `UPLOADS_PATH` | External storage for uploads | `s3://nexus-uploads` |
| `FACTORY_PASS` | AES key seed (must match the key that encrypted existing values) | `<set once, never rotate>` |
| `NODE_ENV` | `production` | `production` |
| `VITE_BACKEND_URL` | Empty (same origin) or your API subdomain | `''` or `https://api.example.com` |
| `VERCEL` | Auto-set by Vercel to `'1'` — use to gate sandbox/code paths | (auto) |

### What does NOT work on Vercel without further work

- The **factory backdoor login** (the 5-minute `FACTORY_PASS` window at boot) — Vercel functions don't share boot state across invocations, so each cold start re-arms it. Either disable via env flag or accept the risk.
- **Sandbox login snapshots** (`db.sandbox.*.login_snapshot.json`) — same reason. Needs per-customer external storage.
- **Local `/uploads` static serving** — Vercel never serves those paths; your uploader must return signed URLs (e.g. S3 presigned, Vercel Blob signed).
- **Multer `diskStorage`** — replace with `memoryStorage` + streaming uploader to your blob store.

### Recommended approach for a first Vercel deploy

1. Start a **fresh customer copy** (per the per-customer distribution model). Don't try to migrate an existing Render or local install.
2. **Disable sandboxes** in this build by gating sandbox routes on `!process.env.VERCEL`. Sandboxes can be re-enabled later once per-customer external KV is wired.
3. Wire `DB_PATH` to **Vercel KV** (simplest), or to a single **Postgres** instance for heavier use.
4. Wire `UPLOADS_PATH` to **Vercel Blob** (simplest), or to **S3**.
5. **Set `FACTORY_PASS` once** before the first deploy — never rotate it.
6. Add the Vercel callback URL to Google Cloud OAuth for the new origin.
7. Do a full `/api/v1/full-backup` from the local/Render instance first so you have a recovery point.

---

## Hard rules (read before coding)

1. **Never commit `db.json` or any `db.sandbox.*.json`.** They are `.gitignore`d. If already tracked: `git rm --cached db.json` (keep local file), then commit.
2. **Never commit and push without explicit user instruction.** Step 1 (rebuild) and Step 2 (commit + push) are intentionally separate. See "Build, Run, and Deploy Lifecycle".
3. **Never `Stop-Process -Name node` or `taskkill /IM node.exe /F`.** Find the specific PID with `Get-NetTCPConnection -LocalPort 5005` and stop that one. Other apps on other ports may be using node.
4. **Bump `APP_VERSION` in `constants.tsx` by +0.000001** before every rebuild (current: `1.0001219`). Displayed by `components/VersionFooter.tsx`.
5. **Add a schema migration, never edit `db.json` by hand.** Bump `CURRENT_SCHEMA_VERSION` in `server.js` (currently `11`) and add a function in the `migrations` array. The server runs migrations on startup across live and all sandboxes (`migrateAllSandboxesOnStartup`) and after restore. Business data (orders, customers, etc.) is never touched.
6. **Never call `fetch()` from a component.** Add a method to `services/dataService.ts` and call it.
7. **Never store sensitive fields in plaintext** — `settings.geminiConfig.apiKey`, `settings.openaiConfig.apiKey`, `settings.emailConfig.password`, `settings.googleDriveConfig.clientSecret`, `settings.googleDriveConfig.refreshToken`, `settings.localStorageConfig.secretKey`, `settings.dropboxConfig.appSecret`, `settings.dropboxConfig.refreshToken`, `settings.tursoAuthToken` are AES-256-CBC encrypted at rest using a key derived from `FACTORY_PASS`. **Do not rotate `FACTORY_PASS` after go-live** — it will brick all existing encrypted values.
8. **Role changes are three-place:** (a) `types.ts` `UserRole` union, (b) `constants.tsx` `availableRoles` + `roleMappings` defaults, (c) `server.js` migration that adds the role to live `settings` and bumps `CURRENT_SCHEMA_VERSION`. The `settings` array in `db.json` is the runtime authority — the migration is what gets it there.
9. **PO line-item qty is a fallback, not a mutation.** `processedOrderInternal` does not write `quantity` back; it is read-only enforced via `getItemEffectiveQty`.
10. **`/api/v1/wipe` is disabled in sandbox mode.** Sandboxes use `/api/v1/sandbox/reset`. `/api/v1/sandbox/reset` is only valid in a sandbox.
11. **Always use `isAdminUser(req)` for admin route checks in `server.js`.** Live mode requests keep `req.roles = []` by design for zero-disk-IO pass-through. Using `(req.roles || []).includes('admin')` directly will silently deny every live caller.
12. **Never embed base64 documents or spreadsheets in `db.json`.** Upload binary files via dedicated upload endpoints (e.g., `POST /api/upload-cost-sheet` into `uploads/cost_sheets/`, `POST /api/upload-supplier-receipt` into `uploads/supplier_receipts/`, `POST /api/upload-pod` into `uploads/pod/`, `POST /api/upload-einvoice` into `uploads/einvoices/`, `POST /api/upload-wht-certificate` into `uploads/wht_certificates/`). All physical files reside under unified `UPLOADS_BASE/<subdir>/` (`resolveUploadDir`), and in sandboxes are mirrored to sandbox storage (`mirrorToSandboxIfApplicable`). Store only relative file paths in `db.json`.
13. **Internal Stock Orders must remain isolated.** Internal stock orders (`customerName === 'internal stock'` or PO starting with `STOCK-`) must never generate customer wallet balances, commitments, billing SLAs, or margin violation blocks.
14. **Always transfer received items to free stock on lifecycle rollbacks.** Cancelling or reverting a PO, rejecting an order, or rolling back to `LOGGED` must invoke `transferReceivedItemsToFreeStock` to release items to general inventory with `RELEASED_TO_STOCK` logs.

---

## Prospects / things to know if you're going to extend this

- **Per-customer distribution model** — there is no multi-tenant control plane. Each customer is a fresh `git clone` + `npm install` + their own `db.json` + their own Google Drive OAuth client. Don't add a SaaS billing layer unless the user asks.
- **Local-only deployment by default.** No SaaS, no multi-region. The "production" deployment is `render.yaml` for a single Render web service. For persistent storage, set `DB_PATH` and `UPLOADS_PATH` env vars pointing at a mounted volume.
- **AI engine is multi-model fallback.** `AIAssistant.tsx` and Order Management OCR share a queue (`nvidia/nemotron-3-nano-omni-30b`, `dots-studio/dots-3-note-preview`, `google/gemma-4-26b`, `minimax/minimax-m3`, `openrouter/auto`). Models and per-model timeouts are in `nexus_ocr_model_benchmarks_v2`. Don't bypass the queue with raw SDK calls.
- **Claude (Anthropic) provider (v1.0001235).** Settings > AI Engine has a third provider button, *Anthropic Claude*: model picked from the fixed list in `shared/aiModels.js` (`claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5` default, `claude-haiku-5-5`; client + server share it) and the admin's own API key. The key is stored like the other settings keys (`claudeConfig.apiKey` in `SENSITIVE_PATHS`, AES-256-CBC `ENC:` on disk via `encryptSettings`, so `/backup` carries it encrypted and `/restore` re-encrypts plaintext and keeps `ENC:` values). Unlike Gemini/OpenAI it never leaves the server: every settings response (GET list/item, PUT, POST) carries `claudeConfig = { apiKey: '', modelName, hasKey, keyHint: '••••last4' }`; an empty or masked key on save keeps the stored key; an unknown model or provider is 400; changing the Claude key/model needs admin (`isAdminUser`, 403 otherwise). Since v1.0001236 the same guard also covers the two settings create paths (`POST /settings`, `PUT /settings/<id not found>`): a non-admin sending a real key or a non-default Claude model gets 403, and creating a second settings record when one exists is 409 (everything reads `settings[0]`). Claude calls go through `POST /api/v1/ai/claude` (`{prompt, system?, attachment?{mimeType,data}, maxTokens?}` -> `{text, model}`; PDF as `document`, JPEG/PNG/GIF/WebP as `image`), used by the AI assistant, the PO scan and the supplier import mapping. Sandboxes mirror the live AI settings as before, except a sandbox that saved its own Claude key / selected Claude uses its own. No schema migration: a missing `claudeConfig` is read as the default (no key, Sonnet).
- **AI "Test configuration" (v1.0001237).** Settings > AI Engine has a *Test Configuration* button for each provider (Gemini, OpenAI / Compatible, Claude). It calls `POST /api/v1/ai/test-config` `{ provider, apiKey?, modelName?, baseUrl? }` (admin only, `isAdminUser`), which makes ONE minimal call (1-5 output tokens, 15 s timeout, no retries, one test per user/provider at a time and >= 3 s apart) with the typed key or else the saved key (decrypted in memory only) and answers `{ ok, model, code, reason, keyHint }`; codes `no_key`, `invalid_key`, `model_not_found`, `quota`, `permission`, `timeout`, `network`, `provider_unavailable`, `provider_error`, `bad_request`. The key is never returned or logged; provider error text is trimmed to 200 characters and scrubbed of key-like strings. The UI shows a spinner, then green "Working (model X)" or the red reason.
- **Client ciphertext and backups (v1.0001238, validator G1/P8).** `ENC:` values are made by the server only. The AI test call refuses a typed key that starts with `ENC:` (400, never decrypted). On every settings create/update (`POST /settings`, `PUT /settings/<id>`) a client `ENC:` value in a sensitive field (all `SENSITIVE_PATHS` and `tursoAuthToken`) is replaced by the value stored for that field, or dropped when nothing is stored (`stripClientCipher`); this keeps the sandbox UI round trip, which sends the live `ENC:` blobs back. Only an admin's `/restore` / `/full-restore` keeps the `ENC:` blobs of a backup; other callers' blobs are dropped. `GET /backup` and `GET /full-backup` need admin (403 otherwise). Settings responses never carry the Claude key in plain text in any field (`blankClaudeKeyEchoes`), and the AI test never sends a saved Gemini/OpenAI key that equals the Claude key. The test call also refuses a typed OpenAI base URL on loopback/private/link-local hosts unless it equals the saved one, and does not follow redirects; the shown test result is cleared when the key, model or base URL is edited. Pre-existing and unchanged: Gemini/OpenAI keys and the other secrets are still returned in plain to the browser by `GET /settings` (the browser calls Gemini/OpenAI itself).
- **Restore guard, key-copy blanking, base-URL DNS check (v1.0001239, validator G5/G6/G7).** `/restore`, `/full-restore`, `/restore-users-groups` and `/backup-users-groups` are admin-only (`requireAdminFor`, 403, checked before the multer upload), like `/backup` and `/full-backup`. Every restore path blanks, in each restored settings record (live and sandboxes), any non-Claude key field that equals a Claude key known at restore time (keys in force before the restore on disk + every `claudeConfig` key being restored), so a blob swap cannot reveal an old Claude key in plain text via `GET /settings`. The OpenAI test call resolves a typed base URL's host name (all A/AAAA) and refuses private/loopback/link-local/CGNAT/multicast results or an unresolvable name; the saved base URL stays allowed. Residual: DNS rebinding between the check and the fetch; `/api/v1/wipe` has no admin check; identity is still the `x-user` header.
- **AI proxy uses the saved key; admin guards F1-F5 (v1.0001240).** F6 (user report "All 5 AI models failed ... Authentication required."): the order scan, the AI assistant and the supplier price-list mapping called `POST /api/v1/ai-proxy/chat` with a bare `fetch` (no `x-user`), so since v1.0001138 (CX09, anonymous writes refused) every call got 401 from the auth middleware; in a sandbox the browser also held only the `ENC:` blob of the OpenAI key. Now the callers use `dataService.aiChat(payload, signal)` (auth headers) and the route requires a known live user and uses the SAVED OpenAI-compatible key and base URL server-side (sandboxes mirror the live AI settings); `endpoint`/`apiKey` in the body are ignored (no open relay), only `model, messages, max_tokens (<= 8192), temperature, response_format, top_p` are forwarded, no redirects, 60 s timeout, the Claude key is never sent. F1: `init-defaults` with `force` is admin-only. F2: `integrations/turso/test` is admin-only and sends the saved Turso token only to the saved URL; a different typed URL needs its own typed token (not the saved one, not `ENC:`) and may not be local/private. F3: the live `/wipe` is admin-only (sandbox still 400). F4: storage configuration routes are admin-only (`requireAdminFor(STORAGE_ADMIN_ERROR)`: dropbox test/auth-url/exchange-token/disconnect/sync-all, google-drive auth-url/disconnect, local-storage/buckets); both OAuth callbacks accept only a one-time 15-min `state` issued by the admin auth-url route; upload routes stay open to signed-in users. F5: `isAdminUser` also counts admin through a LIVE user group (as the client's `effectiveRoles`; sandbox groups never count, same helper for the sandbox access check); creating/changing user groups is admin-only and a non-admin self edit may not change `groupIds`. Note: there is no generic DELETE route for collections (the group delete button gets 404, pre-existing).
- **AI integration model list (v1.0001241, user order 2026-11-19).** The OpenAI-compatible integration stores an ordered list of models in the DB next to its key (`settings.openaiConfig.models`, same persistence path as the key, so Turso or any configured DB; backups carry it). `shared/aiModels.js` holds the helpers (`effectiveOpenAiModels`, `normalizeModelList`, `isOpenRouterUrl`, `AI_MODEL_NAME_RE`, max `MAX_AI_MODELS` = 20) and `OPENROUTER_DEFAULT_MODELS`, the five former hard-coded models, used ONLY as the OpenRouter seed. Reads go through `withOpenAiModels` (server): a saved array is used as saved (also empty); a record that never saved a list shows its old single `modelName`, plus the OpenRouter seed when the base URL host is `openrouter.ai`; `modelsSource` (`saved|openrouter-default|legacy|none`, response-only) says which. The next settings PUT stores that effective list once; after that the defaults never come back by themselves (the UI offers "Use OpenRouter defaults" on an empty OpenRouter list and fills them in when the base URL is switched to OpenRouter with an empty list). PUT validates names (trimmed, `AI_MODEL_NAME_RE`, duplicates/blanks dropped, max 20, 400 otherwise), keeps the stored list when the body has no `models`, keeps the stored key on an empty or masked key, sets `modelName = models[0]`; a change of key, base URL or list needs admin (403 "Admin privileges are required to change the AI integration settings.", compared with what the client was shown: the record in live mode, the live AI settings in a sandbox); non-admin create with a key or list is 403 too. `GET /api/v1/ai/models` (signed-in user, no key) returns `{ provider, models, source, openRouter, max }` from the DB on every call. The order scan, the AI Assistant and the supplier price-list mapping call `dataService.getAiModels()` before each run and loop over the list in the SAVED order (first success wins; the old benchmark re-ordering is gone, the benchmark table is still recorded); empty list -> "No AI model is configured". `POST /api/v1/ai-proxy/chat` takes the model only from the saved list (none -> first saved; not in the list -> 400; empty list -> 400). Test configuration tests the model picked with the "Test" radio (default: first in the list); `no_model` when the list is empty. No model name is hard-coded in a code path any more (`gpt-4o` fallbacks removed; the dead `server_backup.js` copy is not used). Gemini and Claude keep their single model (not part of this order).
- **AI model list fixes (v1.0001242, validator 1241 gaps).** (A) In the settings PUT a sent `ENC:` OpenAI key (only the server makes those; `stripClientCipher` swaps it for the stored blob) or a key equal to the stored one (blob or plain) is "no change", so a non-admin's whole-settings save in a sandbox (which echoes the live blob) is no longer refused. (B) `GET /settings`, `GET /settings/:id` and the settings PUT/POST responses mask the OpenAI-compatible key for everyone like the Claude key (`apiKey: ''`, `hasKey`, `keyHint` = '••••' + last 4; response-only, never stored); the callers (order scan, AI Assistant, price list) check `hasKey`; the admin types a new key to replace it (empty keeps it). (C) `dataService.updateSettings(settings, { openai?, aiProvider? })` leaves `openaiConfig` and `aiProvider` out of the body unless the caller saves them on purpose: only the AI Engine OpenAI save sends the OpenAI config, only the provider switch sends `aiProvider`; so a stale browser cannot revert a newer list and a stale non-admin is not refused. Switching `aiProvider` needs admin (403, compared with the provider the client was shown; create too). In a sandbox an admin's key / base URL / list change is refused with 409 and a note (sandboxes mirror the live AI integration); the UI shows the note. The create paths validate and normalise `models` like PUT (400). Sandbox stubs no longer copy `modelsSource`. Callers order the SAVED list by this browser's speed history (`orderModelsByHealth` in `shared/aiModels.js`, used by `dataService.getAiModels`: healthy fastest first, untested next, errored last by oldest error; saved order is the tie-break and the order without history). Boot seed: `seedOpenAiModelListOnce()` (run by `runStartupRepairs`, i.e. after the boot hydrate and after a successful retry hydrate, never while read-only) writes the effective list ONCE into a live record whose `openaiConfig` has no `models`; a stored list (also `[]`) is never touched; no schema bump. Proof: `/home/erp/qc/results/ai-models-1242-proof/`.
- **Order upload notice: not-configured targets are not upload issues (v1.0001243, user report 2026-11-23).** `POST /api/v1/integrations/storage/upload` lists a target that is switched on (enabled + auto-upload) but has no connection or credentials (Google Drive without refresh token, Dropbox without app key/secret/refresh token, local storage without IP/username/password) in `skipped` (`notConfigured: true`) instead of `errors`; it is not contacted, exactly as before. `errors` holds only configured targets that really failed. When no target stored the file the answer is still HTTP 500, now `noTargetStored: true` and the text 'No storage target stored the file.' plus every reason. Order Management shows only real failures as 'Upload issues' (amber warning), nothing extra when one target stored the file, and a clear amber warning 'the source file was NOT archived' when none did. Storage targets and upload behaviour are unchanged. Sheets FB222-FB226.
- **Finance Operations tables sort by every column (v1.0001244, user order 2026-11-24).** `components/useTableSort.tsx` (`useTableSort`, `SortTh`, `SortDiv`, `sortRows`) gives every table in the 14 Finance Operations tabs (and the Account Status menu item) the same header sort as the Finance Orders tab: first click descending (mark ▼), again ascending (▲), unsorted sortable headers show ⇅. Numbers sort as numbers, ISO dates as dates, text with a natural case-insensitive collator; empty cells stay last in both directions; the sort is stable and only re-orders the rows already computed (running totals such as the previous-payments receipt numbers keep their original position), totals/summary cards are outside the sorted rows. One hook per component keeps one sort per table id, so nested tables inside a `.map()` (per order, per supplier PO, per customer, per project, per account) are sorted with ids like `spoComp-<poId>`. Headers carry `data-sort-table`, `data-sort-col`, `data-sort-dir`; tab buttons `data-testid=finance-tab-<tab>`. The Blacklist & Hold tab is now one list of customers and suppliers (unsorted: customers first, as before). Finance Orders tab: the Currency header now sorts on the order currency (it sorted on a missing field before). Tax Clearances keeps its own header sort (first click ascending) and gained Output VAT, Input VAT, Settled, Settlement Status and WHT columns. Not sorted on purpose: action-only columns (buttons), the dispatch-receipt input column, the cost-sheet spreadsheet preview (a document shown as-is) and the printed invoice layout. Sheets FB227-FB234 (`/home/erp/qc/fb/sort_fb.py`).
- **Finance sort round 2 (v1.0001245, validator pass 1).** (1) Previous Payments: the Receipt sort key for a payment without a stored receipt number uses the same `RCV-<last 6 of order no>-NN` prefix as the shown cell (the shown time suffix is unchanged). (2) One first-click direction in Finance Operations: the Tax Clearances main table and the Contracts table now sort descending on the first click like the Orders tab; the shared `SortableTable` got an optional prop `firstSortDir` (default `'asc'`, so Orders and Inventory module tables are unchanged) and Finance Contracts passes `'desc'`. (3) Status columns (blanket history, customer accounts, customer order breakdown, AP master, supplier ledger components, project group orders) sort by a rank of the shown label (`orderStatusRank`, `compStatusRank`, `customerAccountStatusRank`, `supplierApStatusRank` at the top of `FinanceModule.tsx`; order workflow order, outsourcing right after Technical Review), not by the raw code text. Sheets FB235-FB241 (driver `/home/erp/qc/fb/sort2_fb.py`).
- **Finance sort round 3 (v1.0001246, validator pass 2).** No behaviour change: the `rasterizeLogo` comment in `FinanceModule.tsx` is back above its function (it had ended up above the new `rankBy` block); sheet FB240 now seeds a customer with no orders so its Customer Wallets status step tells rank order from code order, and new sheet FB242 proves the status rank of the customer order breakdown (`orderStatusRank`) and of the supplier ledger components (`compStatusRank`).
- **Finance sort real-UI fix (v1.0001247, user report 2026-11-25: sorting "not working at all").** Reproduced by clicking every Finance Operations header in a throwaway and judging only the visible cell text (`/home/erp/qc/fb/sortreal_fb.py` + `sortreal_an.py`). Causes and fixes: (1) the History tab's *Sort by* list shared `sortConfig` with the Orders tab headers, so a History key made the Orders headers sort on a field orders lack (no effect) and NaN timestamps / text amounts broke the History compare: History has its own `historySort` now; (2) the Orders tab compared with `<`/`>` (invalid date first, status by code alphabet, `PO-10` before `PO-9`): it uses `sortRows` with `orderStatusRank`; (3) Tax Clearances used its own compare and Input VAT (shown as a deduction, `-205.80`) sorted by magnitude: `sortRows`, Input VAT by the shown signed value; (4) `useTableSort` `normalize()` now reads numbers kept as text (`'75.5'`, `'1,200.50'`, `'L.E. 300'`), slash and month-name dates, and treats `Invalid Date`/`NaN`/objects as empty (last); an accessor that throws counts as empty; (5) ties are broken by the row id instead of the position in the fetched array (the data is re-fetched every 5 s, equal rows used to swap); (6) AR-by-project rows without a customer no longer sort as `undefined / ...`; (7) `SortableTable` has a `sharedSort` prop (Finance Contracts) for the same rule, other modules keep their sort. Test ids: `finance-history-entry`, `history-sort-key`, `history-sort-dir`.
- **Finance Contracts date sort (v1.0001248, validator 5 gap G3).** The Contracts table's Contract Date reads the stored date with `asDate()` like every other date column: a contract without a readable date (none, or text such as 'not a date') shows '-' (it showed today's date) and is an empty cell, last in both directions (raw text sorted first when descending). The default order (no header clicked) is oldest first with such contracts last, and the contract search no longer fails on a contract without a customer name. Sheets FB249-FB253 (local); driver changes for G1/G2/G4/G5 in `/home/erp/qc/fb` (FB244 finds the History 'Sort by:' list by its label and reads visible text, FB246 step 6 swaps the stored order of two equal ledger rows before a refresh, judge empty list = the app's).
- **Schema migrations are a first-class pattern.** Any new role / new collection / new setting must be a migration, not a manual `db.json` edit. The system has been at it since v2; the convention is durable.
- **Encryption uses `FACTORY_PASS`** as the key-derivation seed. The first 5 minutes after server boot, this passphrase also unlocks a "factory backdoor" login (server.js:6062, `/api/v1/login` branch 1). Treat `FACTORY_PASS` as the root credential.
- **Universal multi-field search boxes** are an established UX pattern (Procurement, Finance, Order Management, Inventory). New list views should ship with one — search across PO ref, project, item description, supplier, status, etc.
- **Two open sandbox items** (Amendment v3.5.1): static-serve HMAC signed URLs for `/uploads`, and centralizing the four default `userGroups` (currently duplicated in `db.stub.json`, `server.js:6098-6103`, and the spec doc). Don't expand the duplication while touching these.
- **Windows-specific traps:** `db.json` may be OneDrive-locked (EPERM) — `writeDb` already has a `.tmp` rename with a direct-write fallback, so don't re-implement that. `vite.config.ts` `server.watch.ignored` already excludes sandbox files to keep HMR alive.

---

## Useful commands

```powershell
# Find what's bound to port 5005 (before killing it)
Get-NetTCPConnection -LocalPort 5005

# Typecheck (no npm script)
npx tsc --noEmit

# Run a functional test script
node test_invoice_generation.js

# View one user's sandbox
Get-Content db.sandbox.<sanitized>.json | ConvertFrom-Json

# Tail server logs while iterating
node server.js   # or watch in your shell
```

---

## Where to read first (priority order)

1. **This file, in this order:** Tech stack → Fastest path → Setup commands → Feature entry points (for the feature you're touching) → Coding patterns → Adding a new feature.
2. **`App.tsx` lines 1-120** — top-level shell.
3. **`server.js` lines 1-1450** — encryption, schema migrations, helpers, Turso sync, stock allocation reconciliation, tenancy middleware.
4. **`services/dataService.ts` lines 1-80** — the only HTTP client; everything else uses it.
5. **`types.ts`** — domain model and enums.
6. **`components/{Feature}Module.tsx`** for the feature you're touching.
7. **The full sandbox spec** at `C:\Users\moata\.local\share\kilo\plans\1786643099095-user-sandbox-plan.md` (Amendment v3.5.1) — only when touching sandbox code.
