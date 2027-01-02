
import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { INITIAL_CONFIG, STATUS_CONFIG } from './constants';
import { OrderManagement, ManagementTab, ORDER_TABS, ORDER_TAB_LABELS, loggedOrdersCount } from './components/OrderManagement';
import { ProcurementModule, ProcurementTab, PROCUREMENT_TABS, PROCUREMENT_TAB_LABEL_KEYS } from './components/ProcurementModule';
import { TechnicalReviewModule, TechReviewTab, TECH_REVIEW_TABS, TECH_REVIEW_TAB_LABELS, techReviewTabCounts } from './components/TechnicalReviewModule';
import { InventoryModule, InventoryTab, visibleInventoryTabs } from './components/InventoryModule';
import { SupplierModule, SupplierMainTab, SUPPLIER_TAB_LABELS } from './components/SupplierModule';
import { ShipmentModule, ShipmentTab, SHIPMENT_TABS, SHIPMENT_TAB_LABELS, shipmentTabCounts } from './components/ShipmentModule';
import { ModuleGate } from './components/ModuleGate';
import { DashboardCard } from './components/DashboardCard';
import { DashboardFinanceCards, AccountStatusView } from './components/FinanceBalances';
import { OrderDetailsModal } from './components/OrderDetailsModal';
import { FinanceModule, FinanceTab, visibleFinanceTabs } from './components/FinanceModule';
import FinanceDashboard, { FinanceDashboardFilter } from './components/FinanceDashboard';
import type { PlanView } from './components/PaymentPlan';
import { LanguageProvider, LANGUAGE_CHANGE_EVENT, Language } from './contexts/LanguageContext';
import { translations } from './locales/translations';
import { unreadableFigures, UnreadableNotice } from './components/UnreadableFigures';
import { GovEInvoiceModule } from './components/GovEInvoiceModule';
import { FactoryModule } from './components/FactoryModule';
import { CRMModule } from './components/CRMModule';
import { DataMaintenance, SettingsTab, SETTINGS_TABS, settingsTabLabel } from './components/DataMaintenance';
import { ProfitabilityReport } from './components/ProfitabilityReport';
import { AIAssistant } from './components/AIAssistant';
import { OrderReport } from './components/OrderReport';
import { SystemLogs } from './components/SystemLogs';
import { MinimumsModule } from './components/MinimumsModule';
import { SourcingModule } from './components/SourcingModule';
import { HelpModule } from './components/HelpModule';
import { VersionFooter } from './components/VersionFooter';
import { Login } from './components/Login';

import { dataService } from './services/dataService';
import { AppConfig, OrderStatus, CustomerOrder, AIProvider, User, UserRole, UserGroup, DEFAULT_CURRENCY, AdminSandboxInfo } from './types';
import { getItemEffectiveQty, getOrderCurrency, objList, plainText, numOf } from './utils';
import { poReleasedQty } from './shared/allocHeld';
import { marginBlanket } from './shared/contractLink'; // t193
import { screenToOpen } from './shared/startScreen'; // t271

// Backend handles threshold calculation (isOverdue flag)

interface SubMenu {
  tabs: string[];
  label: (tab: string) => string;
  badges?: Record<string, number | undefined>;
  badgeCalm?: Record<string, boolean>;
}
interface MenuState {
  owner: string;
  opened: Partial<Record<View, boolean>>; // the tab lists that are unfolded
  current: Partial<Record<View, string>>; // the open tab of a screen, as the screen reports it
  requests: Partial<Record<View, { tab: string; n: number }>>; // the tab picked in the menu; n counts the picks, so the same tab can be picked again
  badges: Partial<Record<View, Record<string, number | undefined>>>;
}
const EMPTY_MENU: MenuState = { owner: '', opened: {}, current: {}, requests: {}, badges: {} };

const sliceTab = (f: FinanceDashboardFilter) => f.poKeys ? 'supplier_reporting' : 'orders'; // the Finance tab that lists a slice of the Finance Dashboard

const App: React.FC = () => {
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    const saved = localStorage.getItem('nexus_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [activeView, setActiveView] = useState<View>('dashboard');
  // the Finance Dashboard slice the user clicked; Finance Operations shows only what is in it until cleared
  const [financeDashboardFilter, setFinanceDashboardFilter] = useState<FinanceDashboardFilter | null>(null);
  const [paymentPlan, setPaymentPlan] = useState<PlanView | null>(null); // the time plan open on the Finance Dashboard, with its search, order and page (t279, t280)
  // t277: whatever is opened from the Finance Dashboard starts at the top of the page, and so does the dashboard itself. Before the browser draws, so nothing jumps.
  const [dashboardClicks, setDashboardClicks] = useState(0);
  const onDashboard = activeView === 'financeDashboard';
  useLayoutEffect(() => { if (dashboardClicks) window.scrollTo(0, 0); }, [dashboardClicks]);
  useLayoutEffect(() => { if (onDashboard) window.scrollTo(0, 0); }, [onDashboard]);
  useEffect(() => { setFinanceDashboardFilter(null); setPaymentPlan(null); }, [currentUser?.username, currentUser?.sandboxOwner]); // it names orders of the data it was made from: gone with another user or sandbox
  const [config, setConfig] = useState<AppConfig>(INITIAL_CONFIG);

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(true);
  const [isSidebarHovered, setIsSidebarHovered] = useState(false);
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [contracts, setContracts] = useState<any[] | null>(null); // t193: null = not known (yet)
  const [userGroups, setUserGroups] = useState<UserGroup[]>([]);
  const [groupsLoadedFor, setGroupsLoadedFor] = useState(''); // t271: the user whose groups (and so all roles) are known
  const [isDbReady, setIsDbReady] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedOrderForModal, setSelectedOrderForModal] = useState<CustomerOrder | null>(null);
  const [dashboardStatusFilter, setDashboardStatusFilter] = useState<OrderStatus | null>(null);
  const [isChangePassOpen, setIsChangePassOpen] = useState(false);
  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [passError, setPassError] = useState('');
  const [passSuccess, setPassSuccess] = useState(false);
  const [connectionError, setConnectionError] = useState(false);
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [showRevertLoginModal, setShowRevertLoginModal] = useState(false);
  const [isRevertingLogin, setIsRevertingLogin] = useState(false);
  const [adminSandboxes, setAdminSandboxes] = useState<AdminSandboxInfo[]>([]);
  const [isSwitchingSandbox, setIsSwitchingSandbox] = useState(false);

  const [isSidebarFocused, setIsSidebarFocused] = useState(false); // the keyboard focus is in the menu: it unfolds as under the mouse

  // Opened under the mouse or the keyboard focus the menu lies over the page (z-60; windows lie above it). The page beside it follows isSidebarCollapsed only, so it never moves then (t281).
  const effectivelyCollapsed = isSidebarCollapsed && !isSidebarHovered && !isSidebarFocused;

  const handleConfirmReset = async () => {
    try {
      await dataService.resetSandbox();
      setShowResetModal(false);
      setResetConfirmText('');
      setRefreshKey(prev => prev + 1);
    } catch (err) {
      console.error("Failed to reset sandbox:", err);
    }
  };

  const handleConfirmRevertLogin = async () => {
    setIsRevertingLogin(true);
    try {
      await dataService.revertSandboxToLogin();
      setShowRevertLoginModal(false);
      setRefreshKey(prev => prev + 1);
    } catch (err: any) {
      console.error("Failed to revert sandbox to login state:", err);
      alert(err.message || "Failed to revert sandbox to login state");
    } finally {
      setIsRevertingLogin(false);
    }
  };

  const handleSwitchSandbox = async (targetOwner: string) => {
    if (!targetOwner || !currentUser || targetOwner === currentUser.sandboxOwner) return;
    setIsSwitchingSandbox(true);
    try {
      const switchedUser = await dataService.switchAdminSandbox(targetOwner);
      setCurrentUser(switchedUser);
      localStorage.setItem('nexus_user', JSON.stringify(switchedUser));
      const freshSandboxes = await dataService.getAdminSandboxes();
      setAdminSandboxes(freshSandboxes);
      setRefreshKey(prev => prev + 1);
    } catch (err: any) {
      console.error("Failed to switch sandbox:", err);
      alert(err.message || "Failed to switch sandbox");
    } finally {
      setIsSwitchingSandbox(false);
    }
  };

  const handleLogout = () => {
    dataService.signOut();
    localStorage.removeItem('nexus_user');
    setCurrentUser(null);
    setOrders([]);
    setContracts(null);
    setAdminSandboxes([]);
    setActiveView('dashboard'); // the next user starts on the own first screen (the access check below moves on from the dashboard)
    setIsSidebarFocused(false);
    setRefreshKey(prev => prev + 1);
  };

  const handleLogin = (user: User) => {
    localStorage.setItem('nexus_user', JSON.stringify(user));
    setCurrentUser(user);
    setRefreshKey(prev => prev + 1);
  };

  useEffect(() => {
    const isAdmin = currentUser?.roles?.includes('admin');
    if (currentUser?.sandbox && isAdmin) {
      dataService.getAdminSandboxes().then(setAdminSandboxes).catch(() => setAdminSandboxes([]));
    } else {
      setAdminSandboxes([]);
    }
  }, [currentUser?.sandbox, currentUser?.sandboxOwner, currentUser?.roles, refreshKey]);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem('nexus_user', JSON.stringify(currentUser));
    } else {
      localStorage.removeItem('nexus_user');
    }
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    const syncInterval = setInterval(() => {
      setRefreshKey(prev => prev + 1);
    }, 5000);
    return () => clearInterval(syncInterval);
  }, [currentUser]);

  useEffect(() => {
    const initDb = async () => {
      // v1.0001262 (R36 sign-in batch): the server answers data requests only for a signed-in session, so nothing is
      // loaded before sign-in; the sign-in page shows with the built-in defaults.
      if (!currentUser) {
        setIsDbReady(true);
        setConnectionError(false);
        return;
      }
      try {
        await dataService.init();
        const [allOrders, allGroups, backendConfig, allContracts] = await Promise.all([
          dataService.getOrders(),
          dataService.getUserGroups(),
          dataService.getAppConfig(),
          dataService.getContracts().catch(() => null)
        ]);
        setOrders(allOrders);
        setContracts(allContracts);
        setUserGroups(allGroups);
        setGroupsLoadedFor(currentUser.username);

        // AUTHORITATIVE SYNC: Backend config overwrites local state on startup
        if (backendConfig && (Object.keys(backendConfig.settings || {}).length > 0 || Object.keys(backendConfig.modules || {}).length > 0)) {
          setConfig(prev => ({
            ...prev,
            settings: { ...prev.settings, ...backendConfig.settings },
            modules: { ...prev.modules, ...backendConfig.modules }
          }));
        }

        // BOOTSTRAP: If backend has no settings yet, seed them now so the audit service can find them
        // Only do this on Live — sandboxes get settings initialized by the login endpoint
        const isSandboxUser = currentUser?.sandbox;
        const needsSettingsBootstrap = !(backendConfig?.settings as any)?.id;
        const needsModulesBootstrap = !(backendConfig?.modules as any)?.id;
        if (!isSandboxUser && (needsSettingsBootstrap || needsModulesBootstrap)) {
          console.debug("[App] Bootstrapping missing settings/modules to backend");
          try {
            if (needsSettingsBootstrap) await dataService.updateSettings({ ...INITIAL_CONFIG.settings, id: 'system_settings' });
            if (needsModulesBootstrap) await dataService.updateModules({ ...INITIAL_CONFIG.modules, id: 'system_modules' });
          } catch (e) {
            console.debug("[App] Settings bootstrap deferred (no admin logged in yet)");
          }
        }

        setIsDbReady(true);
        setConnectionError(false);
      } catch (e) {
        console.error("Initialization failed: Backend unreachable", e);
        setConnectionError(true);
      }
    };
    initDb();
  }, [refreshKey, currentUser]);

  const effectiveRoles = useMemo(() => {
    if (!currentUser) return [] as UserRole[];
    const directRoles = currentUser.roles || [];
    const groupRoles: UserRole[] = [];
    if (currentUser.groupIds?.length) {
      currentUser.groupIds.forEach(gid => {
        const group = userGroups.find(g => g.id === gid);
        if (group) groupRoles.push(...group.roles);
      });
    }
    return Array.from(new Set([...directRoles, ...groupRoles]));
  }, [currentUser, userGroups]);

  const hasRole = (role: UserRole) => effectiveRoles.includes('admin') || effectiveRoles.includes(role);

  useEffect(() => {
    if (currentUser) {
      dataService.performThresholdAudit(config, (msg) => console.debug(msg), true);
    }
  }, [currentUser]);

  const isManager = useMemo(() => {
    return currentUser && currentUser.groupIds && currentUser.groupIds.some(gid => {
      const group = userGroups.find(g => g.id === gid);
      return group && (group.name === 'Managers' || group.name === 'superusers');
    });
  }, [currentUser, userGroups]);

  const navItems = useMemo(() => {
    // Determine the active role mapping from the backend configuration.
    // Fallback to empty mapping if config doesn't provide it during initialization.
    const mapping = config.settings.roleMappings || {};

    const items = [
      { id: 'dashboard', icon: 'fa-gauge-high', label: 'Dashboard', roles: mapping['dashboard'] || ['management'] as UserRole[] },
      { id: 'orders', icon: 'fa-clipboard-list', label: 'Order Management', roles: mapping['orders'] || ['order_management'] as UserRole[], module: 'orderManagement' as keyof AppConfig['modules'] },
      { id: 'technicalReview', icon: 'fa-microscope', label: 'Technical Review', roles: mapping['technicalReview'] || ['planning'] as UserRole[], module: 'technicalReview' as keyof AppConfig['modules'] },
      { id: 'finance', icon: 'fa-hand-holding-dollar', label: 'Finance Operations', roles: mapping['finance'] || ['finance'] as UserRole[], module: 'finance' as keyof AppConfig['modules'] },
      { id: 'financeDashboard', icon: 'fa-chart-pie', label: 'Finance Dashboard', roles: ['finance'] as UserRole[], module: 'finance' as keyof AppConfig['modules'] }, // finance and admin, as the server; a finance user starts here (shared/startScreen.js)
      { id: 'sourcing', icon: 'fa-dolly', label: 'Sourcing (تسليمات)', roles: mapping['sourcing'] || ['sourcing', 'admin', 'management'] as UserRole[] },
      { id: 'procurement', icon: 'fa-diagram-project', label: 'Procurement', roles: mapping['procurement'] || ['procurement'] as UserRole[], module: 'procurement' as keyof AppConfig['modules'] },
      { id: 'factory', icon: 'fa-industry', label: 'Factory Build', roles: mapping['factory'] || ['factory'] as UserRole[], module: 'factory' as keyof AppConfig['modules'] },
      { id: 'inventory', icon: 'fa-warehouse', label: 'Inventory & Hub', roles: mapping['inventory'] || ['inventory'] as UserRole[], module: 'inventory' as keyof AppConfig['modules'] },
      { id: 'shipment', icon: 'fa-truck-ramp-box', label: 'Shipment', roles: mapping['shipment'] || ['shipment'] as UserRole[], module: 'shipping' as keyof AppConfig['modules'] },
      { id: 'crm', icon: 'fa-users', label: 'CRM Contacts', roles: mapping['crm'] || ['crm'] as UserRole[], module: 'crm' as keyof AppConfig['modules'] },
      { id: 'suppliers', icon: 'fa-truck-field', label: 'Suppliers', roles: mapping['suppliers'] || ['procurement'] as UserRole[], module: 'suppliers' as keyof AppConfig['modules'] },
      // R35 round 2 (validator 1 G5): management reads Finance > Account Status (read-only; the API already allows management) without
      // the Finance Operations module; a finance user (and admin) has it inside Finance Operations, so the extra item is hidden there.
      { id: 'accountStatus', icon: 'fa-money-bill-transfer', label: 'Account Status', roles: mapping['accountStatus'] || ['management'] as UserRole[], module: 'finance' as keyof AppConfig['modules'], hidden: hasRole('finance') },
      { id: 'reporting', icon: 'fa-chart-column', label: 'Profitability', roles: mapping['reporting'] || ['management'] as UserRole[], module: 'finance' as keyof AppConfig['modules'] },
      { id: 'govEInvoice', icon: 'fa-file-invoice-dollar', label: 'Gov.EInvoice', roles: mapping['govEInvoice'] || ['Gov.EInvoice'] as UserRole[], module: 'govEInvoice' as keyof AppConfig['modules'] },
      { id: 'minimums', icon: 'fa-percent', label: 'Minimums', roles: ['management'] as UserRole[], hidden: !isManager },
      { id: 'systemLogs', icon: 'fa-shield-halved', label: 'System Audit', roles: ['admin'] as UserRole[] },
      { id: 'help', icon: 'fa-circle-question', label: 'Help Center', roles: ['admin', 'management', 'order_management', 'factory', 'procurement', 'finance', 'crm', 'inventory', 'Gov.EInvoice', 'planning', 'suppliers', 'shipment', 'sourcing'] as UserRole[] },
      { id: 'settings', icon: 'fa-gears', label: 'Settings', roles: ['admin'] as UserRole[] },
    ];
    return items.filter((item: any) => {
      const roleAllowed = item.roles.some((r: UserRole) => hasRole(r));
      const moduleAllowed = !item.module || config.modules[item.module];
      const isHidden = item.hidden === true;
      return roleAllowed && moduleAllowed && !isHidden;
    });
  }, [effectiveRoles, config.modules, isManager]);

  // Side menu language: follows the language chosen on the screen that is open. Only the screens below have a
  // language switch (each remembers its own choice under nexus_lang_<pageId>); on every other screen the menu is English.
  const MENU_LANG_PAGE: Partial<Record<View, string>> = {
    finance: 'finance', financeDashboard: 'financeDashboard', accountStatus: 'finance', sourcing: 'sourcing', procurement: 'procurement', factory: 'factory', inventory: 'inventory',
  };
  const [menuLangTick, setMenuLangTick] = useState(0);
  useEffect(() => {
    const onLangChange = () => setMenuLangTick(n => n + 1);
    window.addEventListener(LANGUAGE_CHANGE_EVENT, onLangChange);
    return () => window.removeEventListener(LANGUAGE_CHANGE_EVENT, onLangChange);
  }, []);
  const menuLanguage: Language = useMemo(() => {
    const pageId = MENU_LANG_PAGE[activeView];
    if (!pageId) return 'en';
    try { return localStorage.getItem(`nexus_lang_${pageId}`) === 'ar' ? 'ar' : 'en'; } catch { return 'en'; }
  }, [activeView, menuLangTick]);
  const menuLabel = (item: { id: string; label: string }) =>
    menuLanguage === 'ar' ? (translations.ar?.sideMenu?.[item.id] || item.label) : item.label;

  // Side menu tabs: an item with tabs lists them under it (the tab bars inside the screens were removed).
  // What is open belongs to one sign-in (user and sandbox): the next user never gets the tab of the one before.
  const menuOwner = currentUser ? `${currentUser.username}_${currentUser.sandboxOwner || 'live'}` : '';
  const [menuState, setMenuState] = useState<MenuState>({ ...EMPTY_MENU, owner: menuOwner });
  const menu: MenuState = menuState.owner === menuOwner ? menuState : { ...EMPTY_MENU, owner: menuOwner };
  const changeMenu = (change: (m: MenuState) => Partial<MenuState>) =>
    setMenuState(prev => { const m = prev.owner === menuOwner ? prev : { ...EMPTY_MENU, owner: menuOwner }; return { ...m, ...change(m) }; });
  const openTab = (view: View, tab: string) => {
    changeMenu(m => ({ requests: { ...m.requests, [view]: { tab, n: (m.requests[view]?.n || 0) + 1 } }, opened: { ...m.opened, [view]: true } }));
    setActiveView(view);
  };
  // What every screen with tabs gets: the tab picked in the menu (only one this user has there), and where it reports its open tab.
  const tabProps = <T extends string>(view: View) => {
    const request = menu.requests[view];
    return {
      requestedTab: request && subMenus[view]?.tabs.includes(request.tab) ? request as { tab: T; n: number } : undefined,
      onTabChange: (tab: T) => changeMenu(m => ({ current: { ...m.current, [view]: tab } })),
    };
  };
  const onTabBadges = (view: View) => (badges: Record<string, number | undefined>) => changeMenu(m => ({ badges: { ...m.badges, [view]: badges } }));
  // The counts of an open screen are the ones it reports (as its tab bar had them). For a closed screen they come from the orders
  // loaded here, which are refreshed all the time, or are not shown: never an old number.
  const badgesOf = (view: View, closed: Record<string, number | undefined> = {}) => (activeView === view && menu.badges[view]) || closed;
  // Side menu text is in normal case, so a tab name stored in lower case ("modules") starts with a capital.
  const sentenceCase = (text: string) => text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  const tabText = (section: string, tab: string) => translations[menuLanguage]?.[section]?.tabs?.[tab] || translations.en?.[section]?.tabs?.[tab];
  const loggedBadge = loggedOrdersCount(orders);
  // One entry per screen with tabs. badgeCalm: a count shown in blue (information) instead of red.
  const subMenus: Partial<Record<View, SubMenu>> = {
    // Order Management
    orders: { tabs: ORDER_TABS, label: t => ORDER_TAB_LABELS[t as ManagementTab], badges: { logged: loggedBadge.count }, badgeCalm: { logged: !loggedBadge.alert } },
    // Technical Review
    technicalReview: { tabs: TECH_REVIEW_TABS, label: t => TECH_REVIEW_TAB_LABELS[menuLanguage][t as TechReviewTab], badges: techReviewTabCounts(orders), badgeCalm: { review: true } },
    // Finance Operations
    finance: { tabs: visibleFinanceTabs(((currentUser as any)?.roles || []) as string[], config.settings), label: t => tabText('finance', t) || t.replace(/_/g, ' ') },
    // Procurement
    procurement: { tabs: PROCUREMENT_TABS, label: t => tabText('procurement', PROCUREMENT_TAB_LABEL_KEYS[t as ProcurementTab]) || t },
    // Inventory & Hub
    inventory: { tabs: visibleInventoryTabs(config.settings), label: t => t === 'opening' ? (menuLanguage === 'ar' ? 'الرصيد الافتتاحي' : 'Opening Balance') : tabText('inventory', t) || t, badges: badgesOf('inventory') },
    // Shipment
    shipment: { tabs: SHIPMENT_TABS, label: t => SHIPMENT_TAB_LABELS[menuLanguage][t as ShipmentTab], badges: shipmentTabCounts(orders) },
    // Suppliers
    suppliers: { tabs: effectiveRoles.includes('admin') ? ['active', 'deleted'] : ['active'], label: t => SUPPLIER_TAB_LABELS[menuLanguage][t as SupplierMainTab], badges: badgesOf('suppliers'), badgeCalm: { active: true, deleted: true } }, // Deleted Parts: admins only
    // Settings
    settings: { tabs: SETTINGS_TABS, label: t => settingsTabLabel(t as SettingsTab) },
  };

  // View Access Enforcement: Redirect if activeView is not in navItems (missing permission)
  // t271: and the first screen after a sign-in (shared/startScreen.js), once; not when the user already opened another one.
  const start = useRef({ settled: false, view: 'dashboard' as View });
  useEffect(() => {
    if (!currentUser) { start.current = { settled: false, view: 'dashboard' }; return; }
    if (!isDbReady) return;
    const s = start.current;
    if (activeView !== s.view) s.settled = true;
    const rolesKnown = !currentUser.groupIds?.length || groupsLoadedFor === currentUser.username;
    const next = screenToOpen({ view: activeView, ids: navItems.map(item => item.id), roles: effectiveRoles, own: currentUser.roles || [], starting: !s.settled && rolesKnown }) as View | null;
    if (rolesKnown) s.settled = true;
    if (next) { s.view = next; setActiveView(next); }
  }, [activeView, navItems, isDbReady, currentUser, effectiveRoles, groupsLoadedFor]);


  const dashboardMetrics = useMemo(() => {
    // Multi-currency amendment: revenue is split by currency so the dashboard
    // shows L.E. + other currencies as-is (no conversion). Margin still uses
    // the order's native currency via per-order conversionRate.
    // Blanket order amendment: separate blanket orders from regular orders
    const revenueByCurrency: Record<string, number> = {};
    const blanketRevenueByCurrency: Record<string, number> = {};
    let totalCost = 0;
    let blanketCost = 0;
    // CX17: the margin compares revenue and cost in L.E.: revenue is converted with the order rate, component costs are L.E. already.
    let marginRevenue = 0;
    let blanketMarginRevenue = 0;
    const open = orders.filter(o => ![OrderStatus.FULFILLED, OrderStatus.REJECTED].includes(o.status));

    open.forEach(o => {
      const orderCurrency = getOrderCurrency(o);
      const convRate = (Number.isFinite(Number(o.conversionRate)) && Number(o.conversionRate) > 0) ? Number(o.conversionRate) : 1;
      
      if (o.blanketOrder) {
        objList<any>(o.items).forEach(it => { // line-description fix: odd stored lines and components read safely
          blanketRevenueByCurrency[orderCurrency] = (blanketRevenueByCurrency[orderCurrency] || 0) + (numOf(getItemEffectiveQty(it)) * numOf(it.pricePerUnit)); // NaN leftovers: an unreadable quantity or price counts as 0
          blanketMarginRevenue += numOf(getItemEffectiveQty(it)) * numOf(it.pricePerUnit) * convRate;
          objList<any>(it.components).forEach(c => blanketCost += ((numOf(c.quantity) + poReleasedQty(c, orders, o)) * numOf(c.unitCost))); // v1.0001347 (ERP-1334-NONCRIT c): + released PO units // second gap fix: text figures read as numbers or 0 (no NaN margin)
        });
      } else {
        objList<any>(o.items).forEach(it => {
          revenueByCurrency[orderCurrency] = (revenueByCurrency[orderCurrency] || 0) + (numOf(getItemEffectiveQty(it)) * numOf(it.pricePerUnit)); // NaN leftovers: an unreadable line no longer wipes the lines before it
          marginRevenue += numOf(getItemEffectiveQty(it)) * numOf(it.pricePerUnit) * convRate;
          objList<any>(it.components).forEach(c => totalCost += ((numOf(c.quantity) + poReleasedQty(c, orders, o)) * numOf(c.unitCost))); // v1.0001347 (ERP-1334-NONCRIT c): + released PO units
        });
      }
    });

    const totalRevenue = Object.values(revenueByCurrency).reduce((s, v) => s + v, 0);
    const blanketTotalRevenue = Object.values(blanketRevenueByCurrency).reduce((s, v) => s + v, 0);

    const statusCounts = Object.keys(STATUS_CONFIG).reduce((acc, status) => {
      const ordersInStatus = orders.filter(o => o.status === status);
      acc[status] = {
        count: ordersInStatus.length,
        hasOverdue: ordersInStatus.some(o => o.isOverdue),
        hasViolation: ordersInStatus.some(o => o.loggingComplianceViolation)
      };
      return acc;
    }, {} as Record<string, { count: number, hasOverdue: boolean, hasViolation: boolean }>);

    const underMargin = (o: CustomerOrder) => o.status === OrderStatus.NEGATIVE_MARGIN && !marginBlanket(o, { contracts, orders });
    const negativeMarginOrders = orders.filter(underMargin);

    return {
      totalRevenue,
      revenueByCurrency,
      blanketRevenue: blanketTotalRevenue,
      blanketRevenueByCurrency,
      totalCost,
      blanketCost,
      blanketMarginPct: blanketMarginRevenue > 0 ? ((blanketMarginRevenue - blanketCost) / blanketMarginRevenue) * 100 : 0,
      marginPct: marginRevenue > 0 ? ((marginRevenue - totalCost) / marginRevenue) * 100 : 0,
      statusCounts,
      negativeMarginOrders,
      riskCount: orders.filter(o => underMargin(o) || o.status === OrderStatus.IN_HOLD).length
    };
  }, [orders, contracts, config.settings]);

  const canExportDashboardPdf = effectiveRoles.includes('management');

  const handleExportDashboardSummaryPdf = async () => {
    if (!canExportDashboardPdf) return;

    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const left = 14;
    const right = pageWidth - 14;
    const contentWidth = right - left;
    let y = 16;

    const writeLine = (text: string, step = 6, x = left) => {
      doc.text(text, x, y);
      y += step;
    };

    const ensurePageSpace = (requiredHeight: number) => {
      if (y + requiredHeight > pageHeight - 14) {
        doc.addPage();
        y = 16;
      }
    };

    const addSectionTitle = (title: string) => {
      ensurePageSpace(14);
      doc.setFont('helvetica', 'bold');
      writeLine(title, 7, left);
      doc.setFont('helvetica', 'normal');
    };

    const drawTable = (headers: string[], rows: string[][], colWidths: number[]) => {
      const rowHeight = 7;
      const drawRow = (cells: string[], isHeader = false) => {
        ensurePageSpace(rowHeight);

        let x = left;
        if (isHeader) {
          doc.setFillColor(241, 245, 249);
          doc.rect(left, y - 5.5, contentWidth, rowHeight, 'F');
          doc.setFont('helvetica', 'bold');
        } else {
          doc.setFont('helvetica', 'normal');
        }

        cells.forEach((cell, idx) => {
          const text = String(cell ?? '');
          const cellWidth = colWidths[idx] || 20;
          doc.text(text, x + 1.5, y);
          doc.rect(x, y - 5.5, cellWidth, rowHeight);
          x += cellWidth;
        });

        y += rowHeight;
      };

      drawRow(headers, true);
      rows.forEach(r => drawRow(r, false));
      y += 3;
    };

    const openOrders = orders.filter(o => ![OrderStatus.FULFILLED, OrderStatus.REJECTED].includes(o.status)).length;
    const generatedAt = new Date().toLocaleString();

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('Dashboard Summary Report', left, y);
    y += 8;
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    writeLine(`Generated: ${generatedAt}`, 6, left);
    writeLine(`User: ${currentUser?.name || currentUser?.username || 'Unknown'}`, 6, left);
    doc.line(left, y, right, y);
    y += 8;

    addSectionTitle('Executive Snapshot');
    // Multi-currency amendment: per-currency revenue lines for the executive snapshot.
    // Blanket order amendment: include blanket revenue in the snapshot.
    const currencyRows: string[][] = Object.entries(dashboardMetrics.revenueByCurrency)
      .sort(([a], [b]) => (a === DEFAULT_CURRENCY ? -1 : b === DEFAULT_CURRENCY ? 1 : a.localeCompare(b)))
      .map(([cur, val]) => [`Revenue (${cur})`, `${val.toLocaleString()} ${cur}`]);
    if (currencyRows.length === 0) currencyRows.push(['Revenue', '0.00 L.E.']);
    
    const blanketCurrencyRows: string[][] = Object.entries(dashboardMetrics.blanketRevenueByCurrency)
      .sort(([a], [b]) => (a === DEFAULT_CURRENCY ? -1 : b === DEFAULT_CURRENCY ? 1 : a.localeCompare(b)))
      .map(([cur, val]) => [`Blanket Revenue (${cur})`, `${val.toLocaleString()} ${cur}`]);
    
    drawTable(
      ['Metric', 'Value'],
      [
        ...currencyRows,
        ...blanketCurrencyRows,
        ['Portfolio Margin', `${dashboardMetrics.marginPct.toFixed(1)}%`],
        ['Blanket Margin', `${dashboardMetrics.blanketMarginPct.toFixed(1)}%`],
        ['Active Records', `${openOrders}`],
        ['Risk Alerts', `${dashboardMetrics.riskCount}`]
      ],
      [contentWidth * 0.6, contentWidth * 0.4]
    );

    addSectionTitle('Status Distribution');
    const statusRows = Object.entries(STATUS_CONFIG).map(([status, cfg]) => {
      const stats = dashboardMetrics.statusCounts[status] || { count: 0, hasOverdue: false, hasViolation: false };
      const flags: string[] = [];
      if (stats.hasOverdue) flags.push('overdue');
      if (stats.hasViolation) flags.push('violation');
      return [cfg.label, `${stats.count}`, flags.length ? flags.join(', ') : '-'];
    });
    drawTable(
      ['Status', 'Count', 'Flags'],
      statusRows,
      [contentWidth * 0.5, contentWidth * 0.2, contentWidth * 0.3]
    );

    addSectionTitle('Critical Margin Alerts');
    if (dashboardMetrics.negativeMarginOrders.length === 0) {
      drawTable(
        ['Order', 'Customer'],
        [['-', 'No orders in negative margin status.']],
        [contentWidth * 0.35, contentWidth * 0.65]
      );
    } else {
      const alertRows = dashboardMetrics.negativeMarginOrders.slice(0, 20).map(order => [
        order.internalOrderNumber || order.id,
        order.customerName || '-'
      ]);

      if (dashboardMetrics.negativeMarginOrders.length > 20) {
        alertRows.push(['...', `and ${dashboardMetrics.negativeMarginOrders.length - 20} more`]);
      }

      drawTable(
        ['Order', 'Customer'],
        alertRows,
        [contentWidth * 0.35, contentWidth * 0.65]
      );
    }

    addSectionTitle('Customers & Suppliers Summary');
    const customerSummaryMap = new Map<string, { orders: number; valueByCurrency: Record<string, number> }>();
    const supplierSummaryMap = new Map<string, { components: number; spendByCurrency: Record<string, number> }>();

    orders.forEach(order => {
      const customerName = order.customerName || 'Unknown Customer';
      const orderCurrency = getOrderCurrency(order);
      let orderValue = 0;

      objList<any>(order.items).forEach(item => {
        orderValue += numOf(item.quantity) * numOf(item.pricePerUnit); // NaN leftovers: unreadable figures count as 0
        objList<any>(item.components).forEach(comp => {
          // CX17: only components given to a supplier count; the supplier is shown by name and the spend is the gross committed (net + VAT).
          const supplierName = plainText(comp.supplierName) || plainText(comp.supplierId); // second gap fix: stored text only (an object was a map key and a cell)
          if (!supplierName || comp.status === 'CANCELLED') return;
          const prevSupplier = supplierSummaryMap.get(supplierName) || { components: 0, spendByCurrency: {} as Record<string, number> };
          const prevSpend = prevSupplier.spendByCurrency[orderCurrency] || 0;
          const compNet = (numOf(comp.quantity) + poReleasedQty(comp, orders, order)) * numOf(comp.unitCost); // v1.0001347 (ERP-1334-NONCRIT c): the whole PO lot
          prevSupplier.spendByCurrency[orderCurrency] = prevSpend + compNet + compNet * (numOf(comp.taxPercent ?? 14) / 100); // NaN leftovers: 14 only when no tax percent is stored, unreadable counts as 0
          prevSupplier.components += 1;
          supplierSummaryMap.set(supplierName, prevSupplier);
        });
      });

      const prevCustomer = customerSummaryMap.get(customerName) || { orders: 0, valueByCurrency: {} as Record<string, number> };
      prevCustomer.orders += 1;
      prevCustomer.valueByCurrency[orderCurrency] = (prevCustomer.valueByCurrency[orderCurrency] || 0) + orderValue;
      customerSummaryMap.set(customerName, prevCustomer);
    });

    // Multi-currency amendment: customer/supplier totals are shown as
    // "<value> <currency>" lines joined by comma, not collapsed to L.E.
    const formatValueByCurrency = (m: Record<string, number>) => Object.entries(m)
      .sort(([a], [b]) => (a === DEFAULT_CURRENCY ? -1 : b === DEFAULT_CURRENCY ? 1 : a.localeCompare(b)))
      .map(([c, v]) => `${v.toLocaleString()} ${c}`)
      .join(' • ');

    const topCustomers = Array.from(customerSummaryMap.entries())
      .sort((a, b) => {
        const sumA = Object.values(a[1].valueByCurrency).reduce((s, v) => s + v, 0);
        const sumB = Object.values(b[1].valueByCurrency).reduce((s, v) => s + v, 0);
        return sumB - sumA;
      })
      .slice(0, 5)
      .map(([name, stats]) => [name, `${stats.orders}`, formatValueByCurrency(stats.valueByCurrency) || '-']);

    const topSuppliers = Array.from(supplierSummaryMap.entries())
      .sort((a, b) => {
        const sumA = Object.values(a[1].spendByCurrency).reduce((s, v) => s + v, 0);
        const sumB = Object.values(b[1].spendByCurrency).reduce((s, v) => s + v, 0);
        return sumB - sumA;
      })
      .slice(0, 5)
      .map(([name, stats]) => [name, `${stats.components}`, formatValueByCurrency(stats.spendByCurrency) || '-']);

    const summaryRows: string[][] = [];
    const maxRows = Math.max(topCustomers.length, topSuppliers.length, 1);

    for (let i = 0; i < maxRows; i++) {
      const customer = topCustomers[i] || ['-', '-', '-'];
      const supplier = topSuppliers[i] || ['-', '-', '-'];
      summaryRows.push([
        customer[0],
        customer[1],
        customer[2],
        supplier[0],
        supplier[1],
        supplier[2]
      ]);
    }

    drawTable(
      ['Customer', 'Orders', 'Value', 'Supplier', 'Components', 'Spend'],
      summaryRows,
      [contentWidth * 0.2, contentWidth * 0.08, contentWidth * 0.22, contentWidth * 0.2, contentWidth * 0.1, contentWidth * 0.2]
    );

    const fileTimestamp = new Date().toISOString().replace(/[:.]/g, '-');
    doc.save(`dashboard-summary-${fileTimestamp}.pdf`);
  };

  const renderContent = () => {
    if (!isDbReady || !currentUser) return null;
    switch (activeView) {
      case 'dashboard':
        return (
          <div className="space-y-8 animate-in fade-in duration-500">
            <UnreadableNotice entries={unreadableFigures(orders)} />
            {/* High Level Cards */}
            <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
              <DashboardCard id="revenue" title="Gross Portfolio" icon="fa-coins" onClose={() => { }}>
                <div className="p-4 space-y-2">
                  {/* Multi-currency amendment: always show L.E. as the headline
                      value plus any other currencies as-is (no conversion). */}
                  <div>
                    <div className="text-2xl font-black text-slate-800">
                      {(dashboardMetrics.revenueByCurrency[DEFAULT_CURRENCY] || 0).toLocaleString()} {DEFAULT_CURRENCY}
                    </div>
                    <div className="text-[12px] text-slate-400 font-bold mt-1">Open Contract Value</div>
                  </div>
                  {Object.entries(dashboardMetrics.revenueByCurrency)
                    .filter(([cur]) => cur !== DEFAULT_CURRENCY)
                    .map(([cur, val]) => (
                      <div key={cur} className="flex justify-between items-baseline pt-2 border-t border-slate-100">
                        <span className="text-[12px] font-bold text-slate-400">{cur} Revenue</span>
                        <span className="text-sm font-black text-slate-700">{val.toLocaleString()} {cur}</span>
                      </div>
                    ))}
                </div>
              </DashboardCard>
              <DashboardCard id="blanket" title="Blanket Portfolio" icon="fa-layer-group" onClose={() => { }}>
                <div className="p-4 space-y-2">
                  <div>
                    <div className="text-2xl font-black text-teal-600">
                      {(dashboardMetrics.blanketRevenueByCurrency[DEFAULT_CURRENCY] || 0).toLocaleString()} {DEFAULT_CURRENCY}
                    </div>
                    <div className="text-[12px] text-slate-400 font-bold mt-1">Blanket Order Value</div>
                  </div>
                  {Object.entries(dashboardMetrics.blanketRevenueByCurrency)
                    .filter(([cur]) => cur !== DEFAULT_CURRENCY)
                    .map(([cur, val]) => (
                      <div key={cur} className="flex justify-between items-baseline pt-2 border-t border-slate-100">
                        <span className="text-[12px] font-bold text-slate-400">{cur} Revenue</span>
                        <span className="text-sm font-black text-slate-700">{val.toLocaleString()} {cur}</span>
                      </div>
                    ))}
                </div>
              </DashboardCard>
              <DashboardCard id="margin" title="Portfolio Margin" icon="fa-chart-pie" onClose={() => { }}>
                <div className="p-4"><div className="text-2xl font-bold text-emerald-600">{dashboardMetrics.marginPct.toFixed(1)}%</div><div className="text-[12px] text-slate-400 font-bold mt-1">Average Yield</div></div>
              </DashboardCard>
              <DashboardCard id="active" title="Active Records" icon="fa-folder-tree" onClose={() => { }}>
                <div className="p-4"><div className="text-2xl font-bold text-blue-600">{orders.filter(o => ![OrderStatus.FULFILLED, OrderStatus.REJECTED].includes(o.status)).length}</div><div className="text-[12px] text-slate-400 font-bold mt-1">Orders in Pipeline</div></div>
              </DashboardCard>
              <DashboardCard id="risk" title="Risk Alerts" icon="fa-triangle-exclamation" onClose={() => { }}>
                <div className="p-4"><div className="text-2xl font-bold text-rose-600">{dashboardMetrics.riskCount}</div><div className="text-[12px] text-slate-400 font-bold mt-1">Blocked POs</div></div>
              </DashboardCard>
            </div>

            {/* R34: account balances summary + stock value (finance, management, admin) */}
            <DashboardFinanceCards refreshKey={refreshKey} />

            {/* Severe Margin Alerts Section */}
            {dashboardMetrics.negativeMarginOrders.length > 0 && (
              <div className="bg-rose-600 rounded-[2rem] p-8 text-white shadow-2xl shadow-rose-900/40 animate-pulse-slow">
                <div className="flex items-center gap-4 mb-6">
                  <div className="w-12 h-12 rounded-2xl bg-white/20 flex items-center justify-center text-2xl">
                    <i className="fa-solid fa-triangle-exclamation"></i>
                  </div>
                  <div>
                    <h3 className="text-xl font-bold">Severe Strategic Alerts</h3>
                    <p className="text-xs font-bold opacity-80">Immediate intervention required: Negative Margin Violation</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {dashboardMetrics.negativeMarginOrders.map(o => (
                    <div key={o.id} onClick={() => setSelectedOrderForModal(o)} className="bg-white/10 hover:bg-white/20 border border-white/10 p-4 rounded-2xl cursor-pointer transition-all">
                      <div className="flex justify-between items-start">
                        <span className="font-mono text-[12px] font-bold text-rose-200">{o.internalOrderNumber}</span>
                        <span className="text-[11px] font-bold px-1.5 py-0.5 bg-rose-900/50 rounded">Critical</span>
                      </div>
                      <div className="font-black text-sm mt-1 truncate">{o.customerName}</div>
                      <div className="text-[11px] font-bold opacity-70 mt-2 flex justify-between">
                        <span>SOP Breach</span>
                        <span>View BoM Breakdown <i className="fa-solid fa-chevron-right ml-1"></i></span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Status Health Matrix */}
            <div className="bg-white p-8 rounded-[2.5rem] border border-slate-200 shadow-sm space-y-6">
              <div className="flex justify-between items-center border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-lg font-bold text-slate-800">Pipeline Lifecycle Health</h3>
                  <p className="text-[12px] font-bold text-slate-400 mt-0.5">Global Status Distribution & Threshold Monitoring</p>
                </div>
                <div className="flex items-center gap-2">
                  {canExportDashboardPdf && (
                    <button
                      onClick={handleExportDashboardSummaryPdf}
                      className="text-[12px] font-bold text-blue-700 px-3 py-1 bg-blue-50 border border-blue-200 rounded-full hover:bg-blue-100 transition-colors"
                    >
                      Export Dashboard PDF
                    </button>
                  )}
                  {dashboardStatusFilter && (
                    <button onClick={() => setDashboardStatusFilter(null)} className="text-[12px] font-bold text-rose-500 px-3 py-1 bg-rose-50 border border-rose-100 rounded-full">Clear Stage Filter</button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
                {Object.entries(STATUS_CONFIG).map(([status, cfg]) => {
                  const stats = dashboardMetrics.statusCounts[status] || { count: 0, hasOverdue: false, hasViolation: false };
                  const isActive = dashboardStatusFilter === status;

                  return (
                    <button
                      key={status}
                      onClick={() => {
                        setDashboardStatusFilter(status as OrderStatus);
                        document.getElementById('ledger-view')?.scrollIntoView({ behavior: 'smooth' });
                      }}
                      className={`p-4 rounded-2xl border-2 transition-all text-left flex flex-col justify-between group relative overflow-hidden ${stats.hasOverdue ? 'border-rose-500 bg-rose-50/50' :
                        isActive ? 'border-blue-600 bg-blue-50/30' : 'border-slate-100 bg-white hover:border-slate-300'
                        }`}
                    >
                      {stats.hasOverdue && (
                        <div className="absolute top-0 right-0 p-2 text-[11px] text-rose-600 animate-pulse">
                          <i className="fa-solid fa-clock-rotate-left"></i>
                        </div>
                      )}
                      {stats.hasViolation && (
                        <div className="absolute top-0 right-6 p-2 text-[11px] text-rose-600 animate-bounce">
                          <i className="fa-solid fa-triangle-exclamation"></i>
                        </div>
                      )}
                      <div className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs mb-3 ${stats.hasOverdue || stats.hasViolation ? 'bg-rose-600 text-white' :
                        isActive ? 'bg-blue-600 text-white' : 'bg-slate-50 text-slate-400 group-hover:bg-slate-100'
                        }`}>
                        <i className={`fa-solid ${cfg.icon}`}></i>
                      </div>
                      <div>
                        <div className={`text-[11px] font-bold leading-tight mb-1 ${stats.hasOverdue || stats.hasViolation ? 'text-rose-700' : isActive ? 'text-blue-700' : 'text-slate-500'
                          }`}>{cfg.label}</div>
                        <div className={`text-xl font-black ${stats.hasOverdue || stats.hasViolation ? 'text-rose-600' : 'text-slate-800'}`}>{stats.count}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div id="ledger-view">
              <OrderReport config={config} dashboardFilter={dashboardStatusFilter} />
            </div>

            {/* ERP-DASH-MODAL-LANG: inside a LanguageProvider so the details follow the dashboard language (English) instead of the Arabic fallback */}
            {selectedOrderForModal && <LanguageProvider pageId="dashboard"><OrderDetailsModal order={selectedOrderForModal} orders={orders} config={config} onClose={() => setSelectedOrderForModal(null)} /></LanguageProvider>}
          </div>
        );
      case 'orders': return <OrderManagement config={config} refreshKey={refreshKey} currentUser={currentUser} {...tabProps<ManagementTab>('orders')} />;
      case 'technicalReview': return <TechnicalReviewModule config={config} contracts={contracts} refreshKey={refreshKey} currentUser={currentUser} {...tabProps<TechReviewTab>('technicalReview')} />;
      case 'financeDashboard': return <FinanceDashboard refreshKey={refreshKey} onSliceClick={(f) => { setFinanceDashboardFilter(f); openTab('finance', sliceTab(f)); setDashboardClicks(n => n + 1); }}
        plan={paymentPlan} onPlan={(v) => { if (!v || !paymentPlan) setDashboardClicks(n => n + 1); setPaymentPlan(v); }} />;
      case 'finance': return <FinanceModule config={config} refreshKey={refreshKey} currentUser={currentUser} dashboardFilter={financeDashboardFilter} onClearDashboardFilter={() => setFinanceDashboardFilter(null)} onBackToPlan={paymentPlan ? () => setActiveView('financeDashboard') : undefined} {...tabProps<FinanceTab>('finance')} />;
      case 'sourcing': return <SourcingModule config={config} refreshKey={refreshKey} currentUser={currentUser} />;
      case 'procurement': return <ProcurementModule config={config} contracts={contracts} refreshKey={refreshKey} currentUser={currentUser} {...tabProps<ProcurementTab>('procurement')} />;
      case 'factory': return <FactoryModule config={config} refreshKey={refreshKey} currentUser={currentUser} />;
      case 'inventory': return <InventoryModule config={config} refreshKey={refreshKey} currentUser={currentUser} userRoles={effectiveRoles} {...tabProps<InventoryTab>('inventory')} onTabBadges={onTabBadges('inventory')} />;
      case 'shipment': return <ShipmentModule config={config} refreshKey={refreshKey} currentUser={currentUser} {...tabProps<ShipmentTab>('shipment')} />;
      case 'suppliers': return <SupplierModule currentUser={currentUser} userRoles={effectiveRoles} refreshKey={refreshKey} config={config} {...tabProps<SupplierMainTab>('suppliers')} onTabBadges={onTabBadges('suppliers')} />;
      case 'crm': return <CRMModule refreshKey={refreshKey} currentUser={currentUser} />;
      case 'reporting': return <ProfitabilityReport orders={orders} contracts={contracts} config={config} printedBy={currentUser?.username} />;
      case 'accountStatus': return <LanguageProvider pageId="finance"><div className="p-4 md:p-8 max-w-[1600px] mx-auto" data-testid="mgmt-account-status"><AccountStatusView refreshKey={refreshKey} companyName={config.settings.companyName} printedBy={currentUser?.username} /></div></LanguageProvider>;
      case 'systemLogs': return <SystemLogs refreshKey={refreshKey} />;
      case 'govEInvoice': return <GovEInvoiceModule refreshKey={refreshKey} currentUser={currentUser} />;
      case 'minimums': return <MinimumsModule currentUser={currentUser} refreshKey={refreshKey} />;
      case 'help': return <HelpModule config={config} currentUser={currentUser} />;
      case 'settings': return <DataMaintenance config={config} onConfigUpdate={setConfig} onRefresh={() => setRefreshKey(p => p + 1)} currentUser={currentUser} isAdmin={hasRole('admin')} {...tabProps<SettingsTab>('settings')} />;
      default: return null;
    }
  };

  if (connectionError) {
    return (
      <div className="fixed inset-0 bg-slate-950/90 backdrop-blur-xl z-[1000] flex items-center justify-center p-6 text-center">
        <div className="max-w-md w-full space-y-8 animate-in zoom-in-95 duration-300">
          <div className="w-24 h-24 bg-rose-600/20 rounded-full flex items-center justify-center mx-auto text-rose-500 text-4xl border border-rose-500/30">
            <i className="fa-solid fa-cloud-slash animate-pulse"></i>
          </div>
          <div className="space-y-2">
            <h2 className="text-2xl font-black text-white uppercase tracking-tight">Backend Service Offline</h2>
            <p className="text-slate-400 text-sm font-medium leading-relaxed">
              The authoritative connection to the Nexus ERP backend has been lost. To prevent data inconsistency, access to local cached data is prohibited.
            </p>
          </div>
          <div className="pt-4">
            <button
              onClick={() => { setConnectionError(false); setRefreshKey(prev => prev + 1); }}
              className="px-10 py-5 bg-white text-slate-950 font-black rounded-2xl uppercase text-[10px] tracking-widest shadow-2xl hover:bg-slate-100 transition-all active:scale-95"
            >
              Attempt Reconnection
            </button>
          </div>
          <p className="text-[9px] text-slate-600 font-bold uppercase tracking-widest">ERROR_CODE: BACKEND_UNREACHABLE</p>
        </div>
      </div>
    );
  }

  if (!isDbReady) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6">
        <div className="w-16 h-16 bg-blue-600 rounded-2xl flex items-center justify-center text-white text-3xl font-black mb-6 animate-bounce">N</div>
        <p className="text-slate-400 text-xs font-black uppercase tracking-[0.3em]">Initializing Nexus Environment...</p>
      </div>
    );
  }

  if (!currentUser) return <Login onLogin={handleLogin} config={config} />;

  return (
    <div className={`min-h-screen flex bg-slate-50`}>
      <aside
        onMouseEnter={() => setIsSidebarHovered(true)}
        onMouseLeave={() => setIsSidebarHovered(false)}
        onFocus={e => { if (e.target.matches(':focus-visible')) setIsSidebarFocused(true); }}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setIsSidebarFocused(false); }}
        className={`${effectivelyCollapsed ? 'w-20' : 'w-72'} bg-slate-900 text-slate-300 fixed h-full z-[60] overflow-hidden transition-all duration-300 shadow-2xl border-r border-white/5`}
      >
        {/* as wide as the menu will be, from the start: while it opens no label breaks into lines and no entry moves under the mouse (t281) */}
        <div className={`h-full flex flex-col ${effectivelyCollapsed ? 'w-20' : 'w-72'}`}>
        <div className="p-6 mb-2 min-h-32">{/* the same height folded and open, and no movement: the entries below stay where they are */}
          <div className="flex items-start justify-between w-full">
            <div className={`flex items-center ${effectivelyCollapsed ? 'flex-col gap-2 w-full justify-center' : 'gap-4'}`}>
              <div className={`flex items-center justify-center ${effectivelyCollapsed ? 'w-10 h-10' : 'w-20 h-20'}`}>
                {config.settings.companyLogo ? (
                  <img 
                    src={config.settings.companyLogo} 
                    alt="Logo" 
                    className="max-w-full max-h-full object-contain drop-shadow-xl" 
                  />
                ) : (
                  <div className="w-full h-full bg-blue-600 rounded-2xl flex items-center justify-center font-black text-2xl text-white shadow-lg shadow-blue-900/50">N</div>
                )}
              </div>
              {!effectivelyCollapsed && (
                <div className="flex flex-col min-w-0">
                  <span 
                    className="font-black tracking-tighter text-white uppercase leading-tight"
                    style={{
                      width: '150px',
                      fontSize: `clamp(0.4rem, ${150 / (Math.max(10, (config.settings.companyName || 'NEXUS ERP').length) * 0.55)}px, 1rem)`,
                      whiteSpace: 'nowrap',
                      display: 'block',
                      minHeight: '1.2rem'
                    }}
                  >
                    {config.settings.companyName || 'NEXUS ERP'}
                  </span>
                  <div className="flex items-center gap-0 mt-1 opacity-70">
                    <span className="text-[6px] text-blue-400 uppercase font-black tracking-[0.2em] whitespace-nowrap">ERP system powered by</span>
                    <img src="/assets/quickstor-logo.png" alt="Quickstor" className="h-[18px] w-auto brightness-200 contrast-125 scale-[1.7] origin-left" />
                  </div>
                </div>
              )}
            </div>
            {!effectivelyCollapsed && (
              <button 
                onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)} 
                className="w-8 h-8 flex items-center justify-center hover:opacity-100 transition-all opacity-40 bg-transparent border-none self-start mt-4 -mr-2"
              >
                <i className={`fa-solid ${isSidebarCollapsed ? 'fa-chevron-right' : 'fa-chevron-left'} text-[5px] text-white`}></i>
              </button>
            )}
          </div>
          {effectivelyCollapsed && (
            <div className="w-full h-px bg-white/5 mt-6"></div>
          )}
        </div>
        <nav className="flex-1 px-4 space-y-1 overflow-y-auto custom-scrollbar">
          {navItems.map(item => {
            const view = item.id as View;
            const sub = subMenus[view];
            const isOpen = Boolean(menu.opened[view]);
            const isAr = menuLanguage === 'ar';
            return (
              <React.Fragment key={item.id}>
                <div className="relative">
                  <button
                    onClick={() => {
                      // From another screen an item with tabs opens its first tab, as before; Finance with a slice of the dashboard applied opens the tab of that slice (t271).
                      if (sub && activeView !== view) openTab(view, view === 'finance' && financeDashboardFilter ? sliceTab(financeDashboardFilter) : sub.tabs[0]);
                      else if (sub) changeMenu(m => ({ opened: { ...m.opened, [view]: true } }));
                      else { if (view === 'financeDashboard') { setPaymentPlan(null); setDashboardClicks(n => n + 1); } setActiveView(view); } // the menu entry shows the dashboard itself, never a plan left open
                    }}
                    data-testid={`sidebar-${item.id}`}
                    aria-current={activeView === view ? 'page' : undefined}
                    aria-label={effectivelyCollapsed ? menuLabel(item) : undefined}
                    className={`w-full flex items-center gap-4 px-4 py-3.5 rounded-2xl transition-all group ${sub && !effectivelyCollapsed ? 'pr-11' : ''} ${activeView === view ? 'bg-blue-600 text-white shadow-lg shadow-blue-900/50' : 'hover:bg-white/5 hover:text-white'}`}
                  >
                    <div className={`w-5 h-5 flex items-center justify-center ${activeView === view ? 'text-white' : 'text-slate-500 group-hover:text-blue-400'}`}>
                      <i className={`fa-solid ${item.icon} text-sm`}></i>
                    </div>
                    {!effectivelyCollapsed && (isAr
                      // Arabic: no letter-spacing (spacing breaks the joined letters), slightly larger to stay readable.
                      ? <span dir="rtl" className="font-bold text-[14px]">{menuLabel(item)}</span>
                      : <span className="font-semibold text-[13px] text-left">{item.label}</span>)}
                  </button>
                  {sub && !effectivelyCollapsed && (
                    <button
                      type="button"
                      data-testid={`sidebar-${item.id}-toggle`}
                      aria-expanded={isOpen}
                      aria-label={isAr ? `تبويبات ${menuLabel(item)}` : `${item.label}: tabs`}
                      title={isOpen ? (isAr ? 'إخفاء التبويبات' : 'Hide tabs') : (isAr ? 'عرض التبويبات' : 'Show tabs')}
                      onClick={() => changeMenu(m => ({ opened: { ...m.opened, [view]: !m.opened[view] } }))}
                      className={`absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 flex items-center justify-center rounded-lg hover:bg-white/10 hover:text-white ${activeView === view ? 'text-white' : 'text-slate-400'}`}
                    >
                      <i className={`fa-solid ${isOpen ? 'fa-chevron-up' : 'fa-chevron-down'} text-[9px]`}></i>
                    </button>
                  )}
                </div>
                {sub && isOpen && !effectivelyCollapsed && (
                  <div className="ml-9 mt-1 mb-2 pl-3 border-l border-white/10 space-y-0.5" data-testid={`sidebar-${item.id}-tabs`}>
                    {sub.tabs.map(tab => {
                      const isCurrent = activeView === view && (menu.current[view] || sub.tabs[0]) === tab;
                      const count = sub.badges?.[tab] || 0;
                      return (
                        <button
                          key={tab}
                          type="button"
                          data-testid={`sidebar-${item.id}-tab-${tab}`}
                          onClick={() => openTab(view, tab)}
                          aria-current={isCurrent ? 'true' : undefined}
                          dir={isAr ? 'rtl' : undefined}
                          className={`w-full px-3 py-2 rounded-xl transition-all ${isAr ? 'text-right text-[13px] font-bold' : 'text-left text-[12px] font-semibold'} ${isCurrent ? 'bg-white/10 text-white' : 'text-slate-400 hover:bg-white/5 hover:text-white'}`}
                        >
                          {isAr ? sub.label(tab) : sentenceCase(sub.label(tab))}
                          {count > 0 && (
                            <span className={`${isAr ? 'mr-2' : 'ml-2'} px-1.5 py-0.5 rounded-full ${sub.badgeCalm?.[tab] ? 'bg-blue-600' : 'bg-rose-600'} text-white text-[10px] font-bold`} data-testid={`sidebar-${item.id}-badge-${tab}`}>{count}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </nav>


        {!effectivelyCollapsed && (
          <div className="p-6 border-t border-white/5">
            <div className="flex items-center gap-3 p-3 rounded-2xl bg-white/5 border border-white/5">
              <div className="w-8 h-8 rounded-xl bg-slate-800 flex items-center justify-center text-xs font-black text-blue-400 shadow-inner uppercase">
                {currentUser.username.slice(0, 2)}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-[13px] font-bold text-white truncate leading-tight">{currentUser.name}</p>
                <p className="text-[11px] text-slate-400 mt-0.5 font-semibold truncate leading-tight">{effectiveRoles[0]}</p>
              </div>
              <button onClick={() => setIsChangePassOpen(true)} className="text-slate-500 hover:text-blue-400 transition-colors">
                <i className="fa-solid fa-key text-xs"></i>
              </button>
              <button onClick={handleLogout} className="text-slate-500 hover:text-rose-500 transition-colors">
                <i className="fa-solid fa-power-off text-xs"></i>
              </button>
            </div>
          </div>
        )}
        </div>
      </aside>
       <main key={currentUser ? `${currentUser.username}_${currentUser.sandboxOwner || 'live'}` : 'anonymous'} className={`flex-1 transition-all duration-300 min-w-0 ${isSidebarCollapsed ? 'ml-20' : 'ml-72'}`}>
         {currentUser?.sandbox && (
           <div className="bg-amber-500/10 border-b border-amber-500/30 px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-amber-400 text-xs font-semibold">
             <div className="flex items-center gap-2 flex-wrap">
               <span className="flex h-2 w-2 relative">
                 <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                 <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
               </span>
               <span className="font-black uppercase tracking-wider">
                 {currentUser.sandboxOwner === currentUser.username ? 'Personal Sandbox' : 'Operating in Sandbox'}
               </span>
               <span className="text-amber-200/70">
                 | Environment: <strong>{currentUser.sandboxLabel || currentUser.sandboxOwner}</strong>
                 | User: <strong>{currentUser.name} ({currentUser.username})</strong>
               </span>
             </div>
             <div className="flex items-center gap-3 flex-wrap min-w-0 max-w-full">
                {adminSandboxes.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2 bg-amber-950/80 px-3 py-1 rounded-xl border border-amber-500/50 shadow-md max-w-full min-w-0">
                    <i className="fa-solid fa-users-gear text-amber-400 text-xs"></i>
                    <span className="text-[11px] font-black uppercase text-amber-300 tracking-wider">Switch Sandbox:</span>
                    <select
                      value={currentUser.sandboxOwner || currentUser.username}
                      disabled={isSwitchingSandbox}
                      onChange={e => handleSwitchSandbox(e.target.value)}
                      className="bg-slate-900 text-amber-200 border border-amber-500/50 rounded-lg px-2.5 py-1 text-xs font-bold outline-none cursor-pointer hover:bg-slate-800 focus:ring-2 focus:ring-amber-400 transition-all max-w-[11rem] sm:max-w-full min-w-0 truncate"
                    >
                      {adminSandboxes.map(sb => (
                        <option key={sb.owner} value={sb.owner} className="bg-slate-900 text-white">
                          {sb.isSelf ? `🧪 ${sb.label}` : `👥 ${sb.label}`}
                        </option>
                      ))}
                    </select>
                    {isSwitchingSandbox && <i className="fa-solid fa-circle-notch fa-spin text-amber-400 text-xs"></i>}
                  </div>
                )}
                <button 
                  onClick={() => setShowRevertLoginModal(true)}
                  className="px-2.5 py-1 bg-sky-500/20 hover:bg-sky-500/30 text-sky-300 rounded border border-sky-500/40 text-[11px] font-bold transition-colors flex items-center gap-1"
                  title="Revert database back to the snapshot taken when you logged on"
                >
                  <i className="fa-solid fa-clock-rotate-left mr-1"></i> Revert to Login State
                </button>
                <button 
                  onClick={() => setShowResetModal(true)}
                  className="px-2.5 py-1 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 rounded border border-amber-500/40 text-[11px] font-bold transition-colors"
                >
                  <i className="fa-solid fa-rotate-left mr-1"></i> Reset Data
                </button>
               <button 
                 onClick={handleLogout}
                 className="text-amber-300 hover:text-white underline text-[11px]"
               >
                 Exit Sandbox
               </button>
             </div>
           </div>
         )}
         <div className="p-8 max-w-[1600px] mx-auto min-h-screen">
           {renderContent()}
           <VersionFooter />
         </div>
       </main>
      {isChangePassOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] w-full max-w-sm p-8 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-blue-600 to-indigo-600"></div>
            <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight mb-2">Update Credentials</h3>
            <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-6 border-b border-slate-100 pb-4">Authorized Identity Preservation</p>

            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Active Passcode</label>
                <input
                  type="password"
                  className="w-full p-4 border-2 border-slate-50 rounded-2xl bg-slate-50 font-bold text-sm outline-none focus:border-blue-500 focus:bg-white transition-all"
                  value={oldPass}
                  onChange={e => setOldPass(e.target.value)}
                  placeholder="••••••••"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Experimental Passcode (New)</label>
                <input
                  type="password"
                  className="w-full p-4 border-2 border-slate-50 rounded-2xl bg-slate-50 font-bold text-sm outline-none focus:border-blue-500 focus:bg-white transition-all"
                  value={newPass}
                  onChange={e => setNewPass(e.target.value)}
                  placeholder="••••••••"
                />
              </div>

              {passError && <div className="text-[9px] font-black text-rose-500 uppercase flex items-center gap-2"><i className="fa-solid fa-triangle-exclamation"></i> {passError}</div>}
              {passSuccess && <div className="text-[9px] font-black text-emerald-500 uppercase flex items-center gap-2"><i className="fa-solid fa-circle-check"></i> Credential successfully rotated.</div>}

              <div className="flex gap-2 pt-4">
                <button
                  onClick={() => { setIsChangePassOpen(false); setOldPass(''); setNewPass(''); setPassError(''); setPassSuccess(false); }}
                  className="flex-1 py-3 bg-slate-100 text-slate-500 font-black text-[10px] uppercase rounded-xl hover:bg-slate-200 transition-colors"
                >
                  Discard
                </button>
                <button
                  onClick={async () => {
                    if (!currentUser) return;
                    try {
                      await dataService.changePassword(currentUser.id, oldPass, newPass);
                      setPassSuccess(true);
                      setPassError('');
                      setTimeout(() => { setIsChangePassOpen(false); setOldPass(''); setNewPass(''); setPassError(''); setPassSuccess(false); }, 2000);
                    } catch (err: any) {
                      setPassError(err.message);
                    }
                  }}
                  className="flex-1 py-3 bg-blue-600 text-white font-black text-[10px] uppercase rounded-xl shadow-lg shadow-blue-200 hover:bg-blue-700 transition-all"
                >
                  Commit Rotation
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {showResetModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] w-full max-w-sm p-8 shadow-2xl relative overflow-hidden">
            <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight mb-2">Reset Sandbox Data</h3>
            <p className="text-sm font-bold text-slate-500 mb-6">Type "RESET" to confirm purging all test data in this sandbox. This action cannot be undone.</p>
            <input
              type="text"
              className="w-full p-4 border-2 border-slate-50 rounded-2xl bg-slate-50 font-bold text-sm outline-none focus:border-amber-500 transition-all mb-4 uppercase"
              value={resetConfirmText}
              onChange={e => setResetConfirmText(e.target.value.toUpperCase())}
              placeholder="RESET"
            />
            <div className="flex gap-2">
              <button
                onClick={() => setShowResetModal(false)}
                className="flex-1 py-3 bg-slate-100 text-slate-500 font-black text-[10px] uppercase rounded-xl hover:bg-slate-200 transition-colors"
              >
                Cancel
              </button>
              <button
                disabled={resetConfirmText !== 'RESET'}
                onClick={handleConfirmReset}
                className="flex-1 py-3 bg-rose-600 text-white font-black text-[10px] uppercase rounded-xl hover:bg-rose-700 disabled:opacity-50 transition-colors"
              >
                Confirm Reset
              </button>
            </div>
          </div>
        </div>
      )}
      {showRevertLoginModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-6 bg-slate-950/80 backdrop-blur-md animate-in fade-in duration-300">
          <div className="bg-white rounded-[2.5rem] w-full max-w-md p-8 shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-sky-500 to-blue-600"></div>
            <div className="flex items-center gap-3 mb-3">
              <div className="w-10 h-10 rounded-2xl bg-sky-100 text-sky-600 flex items-center justify-center text-lg font-black">
                <i className="fa-solid fa-clock-rotate-left"></i>
              </div>
              <div>
                <h3 className="text-xl font-black text-slate-800 uppercase tracking-tight">Revert to Login State</h3>
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest">Restore Initial Session Snapshot</p>
              </div>
            </div>
            <p className="text-sm font-semibold text-slate-600 mb-6 leading-relaxed">
              This will restore all sandbox orders, customers, inventory, and records back to the exact snapshot captured when you logged into this sandbox session. All test data created since logon will be undone so you can practice a fresh scenario.
            </p>
            <div className="flex gap-2">
              <button
                onClick={() => setShowRevertLoginModal(false)}
                disabled={isRevertingLogin}
                className="flex-1 py-3 bg-slate-100 text-slate-500 font-black text-[10px] uppercase rounded-xl hover:bg-slate-200 transition-colors"
              >
                Cancel
              </button>
              <button
                disabled={isRevertingLogin}
                onClick={handleConfirmRevertLogin}
                className="flex-1 py-3 bg-sky-600 text-white font-black text-[10px] uppercase rounded-xl hover:bg-sky-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 shadow-lg shadow-sky-200"
              >
                {isRevertingLogin ? (
                  <>
                    <i className="fa-solid fa-circle-notch fa-spin"></i> Reverting...
                  </>
                ) : (
                  <>
                    <i className="fa-solid fa-clock-rotate-left"></i> Confirm Revert
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {hasRole('management') && <AIAssistant orders={orders} config={config} currentUser={currentUser} />}
      </div>
  );
};

export type View = 'dashboard' | 'financeDashboard' | 'accountStatus' | 'orders' | 'technicalReview' | 'procurement' | 'inventory' | 'shipment' | 'suppliers' | 'crm' | 'settings' | 'finance' | 'sourcing' | 'factory' | 'reporting' | 'systemLogs' | 'govEInvoice' | 'minimums' | 'help';
export default App;
