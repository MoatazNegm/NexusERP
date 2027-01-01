import React, { useState, useRef, useEffect } from 'react';
import { dataService } from '../services/dataService';
import { MoneyAccountsEditor, moneyErrorText, useMoneyAccounts, ledgerAccountLabel } from './TreasuryBankView'; // R36 B3: money accounts (cash boxes and banks) in Settings
import { useLanguage } from '../contexts/LanguageContext';
import { CnpAccountsEditor } from './CnpAccountsEditor'; // R47 WP4: Settings > CnP accounts
import { CLAUDE_MODELS, DEFAULT_CLAUDE_MODEL, OPENROUTER_DEFAULT_MODELS, MAX_AI_MODELS, AI_MODEL_NAME_RE, isOpenRouterUrl, normalizeModelList } from '../shared/aiModels';
import { AppConfig, UserGroup, UserRole, User, OpenAIConfig, EmailConfig, HelpLink, GoogleDriveConfig, LocalStorageConfig, StorageBackend, ApiKey, SandboxMember, DropboxConfig } from '../types';

// Client-side mirror of server.js `sanitizeUsername`. Used for client
// comparisons only (e.g. "is the current user the sandbox owner?") —
// the server re-validates every server-side decision with its own copy.
const sanitizeUsernameLocal = (raw: string | undefined | null): string => {
  if (!raw || typeof raw !== 'string') return 'user';
  const cleaned = raw
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_{2,}/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return cleaned || 'user';
};

interface DataMaintenanceProps {
  config: AppConfig;
  onConfigUpdate: (newConfig: AppConfig) => void;
  onRefresh: () => void;
  currentUser: User;
  isAdmin: boolean;
}

type SettingsTab = 'modules' | 'thresholds' | 'groups' | 'users' | 'intelligence' | 'integrations' | 'email' | 'ledger' | 'cnp' | 'data' | 'help' | 'apikeys';

// R37 (v1.0001249): the relay (mail) settings shown by the Relay Node tab, without any password (the server never sends it).
type RelayDraft = { smtpServer: string; smtpPort: number; username: string; senderName: string; senderEmail: string; useSsl: boolean };
const relayFromSaved = (ec: any): RelayDraft => ({
  smtpServer: String(ec?.smtpServer || ''), smtpPort: Number(ec?.smtpPort) || 0, username: String(ec?.username || ''),
  senderName: String(ec?.senderName || ''), senderEmail: String(ec?.senderEmail || ''), useSsl: !!ec?.useSsl
});
const RELAY_DEST_KEYS: (keyof RelayDraft)[] = ['smtpServer', 'smtpPort', 'username', 'useSsl'];
const relayNorm = (v: any) => String(v).trim().toLowerCase();

// ERP-R37-SETTINGSLEAK (v1.0001262): the server sends a saved secret as '' plus "<field>Set" and never its value. A blank
// field then means "keep the saved one" (the server keeps it), so the page must not fall back to a built-in default for it.
const savedOrDefault = (value: any, isSet: any, fallback: any) => (value ? value : (isSet ? '' : fallback));

export const DataMaintenance: React.FC<DataMaintenanceProps> = ({ config, onConfigUpdate, onRefresh, currentUser, isAdmin }) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('modules');
  const [isProcessing, setIsProcessing] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error' | 'info', text: string } | null>(null);
  const { language } = useLanguage(); // R36 B3c: refusal text of a ledger account name in the screen language
  // REL-OBS item 1: the money accounts (read only) so the Ledger accounts list can show a money account's English name on an English screen
  const { list: moneyAccountList } = useMoneyAccounts();
  const ledgerLabel = (account: string) => ledgerAccountLabel(account, moneyAccountList, language === 'ar');

  const [aiDraftGemini, setAiDraftGemini] = useState(config.settings.geminiConfig || { apiKey: '', modelName: 'gemini-3.5-flash' });
  const [aiDraftOpenAI, setAiDraftOpenAI] = useState<any>(() => {
    const c: any = config.settings.openaiConfig || { apiKey: '', baseUrl: 'https://api.openai.com/v1', modelName: '' };
    return { ...c, models: Array.isArray(c.models) ? c.models : [] };
  });
  // v1.0001241 (AI integration model list): the model typed into "Add model", and the model the Test button checks.
  const [aiNewModel, setAiNewModel] = useState('');
  const [aiTestModel, setAiTestModel] = useState<string>('');
  const aiModelsOf = (d: any): string[] => (Array.isArray(d?.models) ? d.models : []);
  const aiOaSyncedRef = useRef<any>(config.settings.openaiConfig || null); // v1.0001242: last settings view the draft follows
  const setAiModels = (fn: (list: string[]) => string[]) => setAiDraftOpenAI((prev: any) => ({ ...prev, models: fn(aiModelsOf(prev)) }));
  const addAiModel = () => {
    const m = aiNewModel.trim();
    if (!m) return;
    if (!AI_MODEL_NAME_RE.test(m)) { setMessage({ type: 'error', text: `The model name "${m.slice(0, 60)}" has invalid characters.` }); return; }
    if (aiModelsOf(aiDraftOpenAI).includes(m)) { setMessage({ type: 'error', text: `The model "${m}" is already in the list.` }); return; }
    if (aiModelsOf(aiDraftOpenAI).length >= MAX_AI_MODELS) { setMessage({ type: 'error', text: `At most ${MAX_AI_MODELS} AI models can be saved.` }); return; }
    setAiModels(list => [...list, m]);
    setAiNewModel('');
  };
  const moveAiModel = (i: number, d: -1 | 1) => setAiModels(list => {
    const j = i + d;
    if (j < 0 || j >= list.length) return list;
    const next = [...list]; [next[i], next[j]] = [next[j], next[i]]; return next;
  });
  // v1.0001235: Claude draft. The stored key is never sent to the browser; the draft key starts empty and an empty key on save keeps the stored one.
  const [aiDraftClaude, setAiDraftClaude] = useState<{ apiKey: string; modelName: string }>({ apiKey: '', modelName: config.settings.claudeConfig?.modelName || DEFAULT_CLAUDE_MODEL });
  const [showClaudeKey, setShowClaudeKey] = useState(false);
  // v1.0001237: "Test configuration" per provider: idle -> testing (spinner) -> ok (green "Working (model X)") / fail (red reason).
  type AiTestProvider = 'gemini' | 'openai' | 'claude';
  const [aiTest, setAiTest] = useState<Record<AiTestProvider, { state: 'idle' | 'testing' | 'ok' | 'fail'; text: string }>>({
    gemini: { state: 'idle', text: '' }, openai: { state: 'idle', text: '' }, claude: { state: 'idle', text: '' }
  });
  const runAiTest = async (provider: AiTestProvider) => {
    setAiTest(prev => ({ ...prev, [provider]: { state: 'testing', text: '' } }));
    const draft: any = provider === 'gemini' ? aiDraftGemini : provider === 'openai' ? aiDraftOpenAI : aiDraftClaude;
    try {
      const testModel = provider === 'openai' ? ((aiTestModel && aiModelsOf(draft).includes(aiTestModel) ? aiTestModel : aiModelsOf(draft)[0]) || '') : (draft.modelName || '');
      const r = await dataService.testAiConfig({ provider, apiKey: draft.apiKey || '', modelName: testModel, baseUrl: provider === 'openai' ? (draft.baseUrl || '') : undefined });
      setAiTest(prev => ({ ...prev, [provider]: r.ok
        ? { state: 'ok', text: `Working (model ${r.model || testModel})` }
        : { state: 'fail', text: r.reason || 'Test failed.' } }));
    } catch (e: any) {
      setAiTest(prev => ({ ...prev, [provider]: { state: 'fail', text: 'Network error: the ERP server could not be reached.' } }));
    }
  };
  // v1.0001238 (validator G4): a shown green/red result belongs to the key/model (and base URL) it tested; editing them clears it.
  const clearAiTest = (provider: AiTestProvider) => setAiTest(prev => (prev[provider].state === 'ok' || prev[provider].state === 'fail')
    ? { ...prev, [provider]: { state: 'idle', text: '' } } : prev);
  useEffect(() => { clearAiTest('gemini'); }, [aiDraftGemini.apiKey, aiDraftGemini.modelName]);
  useEffect(() => { clearAiTest('openai'); }, [aiDraftOpenAI.apiKey, aiDraftOpenAI.baseUrl, aiTestModel, JSON.stringify(aiDraftOpenAI.models || [])]);
  useEffect(() => { clearAiTest('claude'); }, [aiDraftClaude.apiKey, aiDraftClaude.modelName]);
  const AI_TEST_TONES: Record<AiTestProvider, { base: string; hover: string }> = {
    gemini: { base: 'border-indigo-200 text-indigo-700', hover: 'hover:bg-indigo-50' },
    openai: { base: 'border-emerald-200 text-emerald-700', hover: 'hover:bg-emerald-50' },
    claude: { base: 'border-amber-200 text-amber-700', hover: 'hover:bg-amber-50' }
  };
  const renderAiTest = (provider: AiTestProvider, canTest: boolean) => {
    const t = aiTest[provider];
    const testing = t.state === 'testing';
    const tone = AI_TEST_TONES[provider];
    return (
      <>
        <button
          type="button"
          disabled={testing || !canTest}
          data-testid={`ai-test-${provider}`}
          title={canTest ? 'Make one minimal call to the provider with this key and model' : 'Enter or save a key first'}
          onClick={() => runAiTest(provider)}
          className={`px-8 py-3 bg-white border-2 ${tone.base} rounded-xl font-black text-[10px] uppercase transition-all ${testing || !canTest ? 'opacity-50 cursor-not-allowed' : tone.hover}`}
        >
          {testing ? <><i className="fa-solid fa-circle-notch fa-spin mr-2"></i> Testing...</> : 'Test Configuration'}
        </button>
        {(t.state === 'ok' || t.state === 'fail') && (
          <p data-testid={`ai-test-result-${provider}`} className={`w-full text-xs font-bold ${t.state === 'ok' ? 'text-green-600' : 'text-red-600'}`}>
            <i className={`fa-solid ${t.state === 'ok' ? 'fa-circle-check' : 'fa-circle-xmark'} mr-2`}></i>{t.text}
          </p>
        )}
      </>
    );
  };
  const DEFAULT_DROPBOX_CLIENT_CONFIG: DropboxConfig = {
    enabled: true,
    autoUploadExternalSubmissions: true,
    appKey: '',
    appSecret: '',
    refreshToken: '',
    folderPath: '/NexusERP_Uploads',
    connectedAccount: 'Moataz Allam'
  };

  const [storageBackendDraft, setStorageBackendDraft] = useState<StorageBackend>(config.settings.storageBackend || 'dropbox');
  const [driveDraft, setDriveDraft] = useState<GoogleDriveConfig>(config.settings.googleDriveConfig || { enabled: true, autoUploadExternalSubmissions: true, clientId: '', clientSecret: '', redirectUri: '', folderName: '', folderId: '' });
  const [driveStatus, setDriveStatus] = useState<{ configured: boolean; connected: boolean; connectedEmail?: string; connectedAt?: string; callbackUrl?: string } | null>(null);
  const [localStorageDraft, setLocalStorageDraft] = useState<LocalStorageConfig>(config.settings.localStorageConfig || { enabled: true, autoUploadExternalSubmissions: true, storageIp: '', apiPort: 9000, consolePort: 9001, accessKey: '', secretKey: '', bucketName: '' });
  
  const DEFAULT_TURSO_CLIENT_CONFIG = {
    useTurso: true,
    tursoUrl: 'libsql://qualitycheck-moataznegm.aws-us-west-2.turso.io',
    tursoAuthToken: 'eyJhbGciOiJFZERTQSIsInR5cCI6IkpXVCJ9.eyJhIjoicnciLCJpYXQiOjE3ODM5MzExMjQsImlkIjoiMDE5ZjVhOTQtNTMwMS03YTgwLTk1MDYtOTU3OTljNTAwZWNhIiwia2lkIjoiTUp2cjVTOE5zX0lrVkdNSDdXMERpUVpXaTlsWEhXNWJlX0gxaUstUXl0ZyIsInJpZCI6IjYzNjZjN2IyLTk0NTYtNDAxOS05YTg1LTQzOWE5ZTUwOTk5NCJ9.DWfcpfDucO88Hx5vALyFDEuuznNBh6P4R7wU12OV8DgMpAPyG0vL_7t7PYr6MVoBqQhGflCBney-1W0SAsFLDg'
  };

  const [tursoUrl, setTursoUrl] = useState(config.settings.tursoUrl || DEFAULT_TURSO_CLIENT_CONFIG.tursoUrl);
  const [tursoAuthToken, setTursoAuthToken] = useState(savedOrDefault(config.settings.tursoAuthToken, (config.settings as any).tursoAuthTokenSet, DEFAULT_TURSO_CLIENT_CONFIG.tursoAuthToken));
  const [showTursoToken, setShowTursoToken] = useState(false);
  const [useTurso, setUseTurso] = useState(config.settings.useTurso !== undefined ? !!config.settings.useTurso : DEFAULT_TURSO_CLIENT_CONFIG.useTurso);
  const [tursoStatus, setTursoStatus] = useState<{ configured: boolean; connected: boolean; enabled: boolean; strict?: boolean; enabledBy?: string; databaseUrl?: string; syncedStatesCount?: number; error?: string } | null>(null);
  const [isTursoBusy, setIsTursoBusy] = useState(false);
  const [localStorageStatus, setLocalStorageStatus] = useState<{ configured: boolean; reachable: boolean; enabled: boolean; autoUploadExternalSubmissions: boolean; storageIp: string; apiPort: number; consolePort: number; bucketName: string; buckets: string[] } | null>(null);
  const [dropboxDraft, setDropboxDraft] = useState<DropboxConfig>({
    ...DEFAULT_DROPBOX_CLIENT_CONFIG,
    ...(config.settings.dropboxConfig || {}),
    appKey: config.settings.dropboxConfig?.appKey || DEFAULT_DROPBOX_CLIENT_CONFIG.appKey,
    appSecret: savedOrDefault(config.settings.dropboxConfig?.appSecret, (config.settings.dropboxConfig as any)?.appSecretSet, DEFAULT_DROPBOX_CLIENT_CONFIG.appSecret),
    refreshToken: savedOrDefault(config.settings.dropboxConfig?.refreshToken, (config.settings.dropboxConfig as any)?.refreshTokenSet, DEFAULT_DROPBOX_CLIENT_CONFIG.refreshToken),
    folderPath: config.settings.dropboxConfig?.folderPath || DEFAULT_DROPBOX_CLIENT_CONFIG.folderPath
  });
  const [dropboxStatus, setDropboxStatus] = useState<{ configured: boolean; connected: boolean; enabled: boolean; strict?: boolean; reachable?: boolean | null; autoUploadExternalSubmissions: boolean; folderPath: string; appKey: string; appSecretConfigured: boolean; refreshTokenConfigured: boolean; connectedAccount?: string; connectedAt?: string; callbackUrl?: string } | null>(null);
  const [isDropboxBusy, setIsDropboxBusy] = useState(false);
  const [showDropboxSecret, setShowDropboxSecret] = useState(false);
  const [showDropboxRefreshToken, setShowDropboxRefreshToken] = useState(false);
  const [isDriveBusy, setIsDriveBusy] = useState(false);
  const [driveDraftDirty, setDriveDraftDirty] = useState(false);
  const [showDriveClientSecret, setShowDriveClientSecret] = useState(false);
  const [showLocalStorageSecret, setShowLocalStorageSecret] = useState(false);
  const [newBucketName, setNewBucketName] = useState('');
  const [isSavingAI, setIsSavingAI] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showOpenAIKey, setShowOpenAIKey] = useState(false);
  const [confirmReset, setConfirmReset] = useState<boolean>(false);
  const [showPasscodeModal, setShowPasscodeModal] = useState<{ type: 'export' | 'import' | 'full-export' | 'full-import' | 'users-groups-export' | 'users-groups-import', file?: File } | null>(null);
  const [passcode, setPasscode] = useState('');
  const [backupFileName, setBackupFileName] = useState('');

  // API keys (ERP Test Tool machine authentication)
  const [apiKeys, setApiKeys] = useState<ApiKey[]>([]);
  const [isLoadingApiKeys, setIsLoadingApiKeys] = useState(false);
  const [showCreateApiKeyModal, setShowCreateApiKeyModal] = useState(false);
  const [newApiKeyName, setNewApiKeyName] = useState('');
  const [newApiKeyOwner, setNewApiKeyOwner] = useState(currentUser.username);
  const [newApiKeyAllowLive, setNewApiKeyAllowLive] = useState(false);
  const [createdApiKeySecret, setCreatedApiKeySecret] = useState<ApiKey | null>(null);
  const [apiKeySecretSecondsLeft, setApiKeySecretSecondsLeft] = useState(0);
  const [copiedKeyPrefix, setCopiedKeyPrefix] = useState<string | null>(null);


  const [groups, setGroups] = useState<UserGroup[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [editingGroup, setEditingGroup] = useState<Partial<UserGroup> | null>(null);
  const [editingUser, setEditingUser] = useState<Partial<User & { password?: string }> | null>(null);

  // --- Sandbox Team management (multi-sandbox collaboration) ---
  // Visible only when the caller is signed into a sandbox they own
  // (or is a live admin acting in any sandbox). Members are fetched
  // lazily when the Users tab opens.
  const [sandboxMembers, setSandboxMembers] = useState<SandboxMember[]>([]);
  const [isLoadingSandboxMembers, setIsLoadingSandboxMembers] = useState(false);
  const [showInviteMemberModal, setShowInviteMemberModal] = useState(false);
  const [inviteMemberUsername, setInviteMemberUsername] = useState('');
  const [inviteMemberAccess, setInviteMemberAccess] = useState(true);
  const [isInvitingMember, setIsInvitingMember] = useState(false);

  const canManageSandboxTeam = !!currentUser?.sandbox && !!currentUser?.sandboxOwner && (
    currentUser.roles.includes('admin') ||
    sanitizeUsernameLocal(currentUser.username) === sanitizeUsernameLocal(currentUser.sandboxOwner)
  );
  const sandboxOwnerSanitized = currentUser?.sandboxOwner ? sanitizeUsernameLocal(currentUser.sandboxOwner) : '';

  const [testEmailRecipient, setTestEmailRecipient] = useState('');
  const [isTestingEmail, setIsTestingEmail] = useState(false);
  const [showSmtpPassword, setShowSmtpPassword] = useState(false);
  // R37: relay tab draft. The saved password never reaches the browser: relayPassword holds only what the user types now.
  const relaySavedKey = JSON.stringify(relayFromSaved(config.settings.emailConfig));
  const [relayDraft, setRelayDraft] = useState<RelayDraft>(() => relayFromSaved(config.settings.emailConfig));
  const [relayPassword, setRelayPassword] = useState('');
  const [relayRemovePassword, setRelayRemovePassword] = useState(false);
  const [isSavingRelay, setIsSavingRelay] = useState(false);
  const [relayStatus, setRelayStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  useEffect(() => {
    setRelayDraft(relayFromSaved(config.settings.emailConfig));
    setRelayPassword('');
    setRelayRemovePassword(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [relaySavedKey]);
  const [smtpLogs, setSmtpLogs] = useState<{ text: string, type: 'tx' | 'rx' | 'err', timestamp: string }[]>([]);
  const [auditLogs, setAuditLogs] = useState<{ text: string, type: 'info' | 'alert' | 'error' | 'success', timestamp: string }[]>([]);
  const [isAuditing, setIsAuditing] = useState(false);
  const [auditProgress, setAuditProgress] = useState({ current: 0, total: 0 });
  const auditLogRef = useRef<HTMLDivElement>(null);

  // Ledger accounts management
  const [ledgerAccounts, setLedgerAccounts] = useState<string[]>(config.settings.ledgerAccounts || []);
  const [ledgerAccountGroups, setLedgerAccountGroups] = useState<Record<string, string[]>>(config.settings.ledgerAccountGroups || {});
  const [accountSearch, setAccountSearch] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [selectedGroup, setSelectedGroup] = useState<string | null>(null);
  const [editingAccount, setEditingAccount] = useState<{ index: number, name: string } | null>(null);

  const [helpVideos, setHelpVideos] = useState<string[]>(config.settings.helpVideos || []);
  const [helpLinks, setHelpLinks] = useState<HelpLink[]>(config.settings.helpLinks || []);
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');
  const [newLinkDesc, setNewLinkDesc] = useState('');
  const [showUserGuideVideos, setShowUserGuideVideos] = useState(false);

  const handleAddVideo = () => {
    if (newVideoUrl.trim()) {
      const updatedVideos = [...helpVideos, newVideoUrl.trim()];
      setHelpVideos(updatedVideos);
      setNewVideoUrl('');
      updateSetting('settings', 'helpVideos', updatedVideos);
    }
  };

  const handleRemoveVideo = (indexToRemove: number) => {
    const updatedVideos = helpVideos.filter((_, idx) => idx !== indexToRemove);
    setHelpVideos(updatedVideos);
    updateSetting('settings', 'helpVideos', updatedVideos);
  };

  const handleAddHelpLink = () => {
    if (newLinkUrl.trim() && newLinkDesc.trim()) {
      const updatedLinks = [...helpLinks, { url: newLinkUrl.trim(), description: newLinkDesc.trim() }];
      setHelpLinks(updatedLinks);
      setNewLinkUrl('');
      setNewLinkDesc('');
      updateSetting('settings', 'helpLinks', updatedLinks);
    }
  };

  const handleRemoveHelpLink = (indexToRemove: number) => {
    const updatedLinks = helpLinks.filter((_, idx) => idx !== indexToRemove);
    setHelpLinks(updatedLinks);
    updateSetting('settings', 'helpLinks', updatedLinks);
  };

  // Check if an account has any transactions
  // TODO: Implement transaction checking when ledgerEntries is available
  const accountHasTransactions = (accountName: string) => {
    // For now, assume accounts don't have transactions to allow deletion
    // This should be implemented when ledgerEntries is passed to this component
    return false;
  };

  // Get group for an account
  const getAccountGroup = (accountName: string) => {
    for (const [groupName, accounts] of Object.entries(ledgerAccountGroups)) {
      if (accounts.includes(accountName)) {
        return groupName;
      }
    }
    return 'Ungrouped';
  };

  // Add account to group (accounts can be in multiple groups)
  const addAccountToGroup = async (accountName: string, groupName: string) => {
    const newGroups = { ...ledgerAccountGroups };
    if (!newGroups[groupName]) {
      newGroups[groupName] = [];
    }
    if (!newGroups[groupName].includes(accountName)) {
      newGroups[groupName].push(accountName);
    }
    // Note: No longer removing from other groups - accounts can be in multiple groups
    setLedgerAccountGroups(newGroups);
    await updateSetting('settings', 'ledgerAccountGroups', newGroups);
  };

  // Create new group
  const createGroup = async (groupName: string) => {
    if (!groupName.trim() || ledgerAccountGroups[groupName]) return;
    const newGroups = { ...ledgerAccountGroups, [groupName.trim()]: [] };
    setLedgerAccountGroups(newGroups);
    await updateSetting('settings', 'ledgerAccountGroups', newGroups);
    setNewGroupName('');
  };

  // Delete group
  const deleteGroup = async (groupName: string) => {
    const newGroups = { ...ledgerAccountGroups };
    delete newGroups[groupName];
    setLedgerAccountGroups(newGroups);
    await updateSetting('settings', 'ledgerAccountGroups', newGroups);
  };

  // Filter accounts based on search
  const filteredAccounts = ledgerAccounts.filter(account =>
    account.toLowerCase().includes(accountSearch.toLowerCase())
  );

  // Check if the search term matches an existing account
  const searchMatchesExisting = ledgerAccounts.some(account =>
    account.toLowerCase() === accountSearch.toLowerCase().trim()
  );

  // Check if search term is valid for new account
  const canAddNewAccount = accountSearch.trim() &&
    !searchMatchesExisting &&
    accountSearch.trim().length > 0;

  // Sync ledger accounts and groups with config changes
  useEffect(() => {
    setLedgerAccounts(config.settings?.ledgerAccounts || []);
    setLedgerAccountGroups(config.settings?.ledgerAccountGroups || {});
  }, [config.settings.ledgerAccounts, config.settings.ledgerAccountGroups]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const fullBackupInputRef = useRef<HTMLInputElement>(null);
  const usersGroupsBackupInputRef = useRef<HTMLInputElement>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadMetadata();
  }, []);

  useEffect(() => {
    if (logEndRef.current) {
      logEndRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [smtpLogs]);

  const loadMetadata = async () => {
    const [g, u] = await Promise.all([
      dataService.getUserGroups(),
      dataService.getUsers()
    ]);
    setGroups(g);
    setUsers(u);
  };

  const loadSandboxMembers = async () => {
    if (!canManageSandboxTeam || !sandboxOwnerSanitized) return;
    setIsLoadingSandboxMembers(true);
    try {
      const data = await dataService.getSandboxMembers(sandboxOwnerSanitized);
      setSandboxMembers(data.members || []);
    } catch (err: any) {
      alert(err?.message || 'Failed to load sandbox members.');
    } finally {
      setIsLoadingSandboxMembers(false);
    }
  };

  const handleInviteMember = async () => {
    const u = inviteMemberUsername.trim();
    if (!u) return;
    setIsInvitingMember(true);
    try {
      await dataService.addSandboxMember(sandboxOwnerSanitized, u, { sandboxAccess: inviteMemberAccess });
      setShowInviteMemberModal(false);
      setInviteMemberUsername('');
      setInviteMemberAccess(true);
      await loadSandboxMembers();
    } catch (err: any) {
      alert(err?.message || 'Failed to invite member.');
    } finally {
      setIsInvitingMember(false);
    }
  };

  const handleToggleMemberAccess = async (member: SandboxMember) => {
    try {
      await dataService.updateSandboxMember(sandboxOwnerSanitized, member.username, { sandboxAccess: !member.sandboxAccess });
      await loadSandboxMembers();
    } catch (err: any) {
      alert(err?.message || 'Failed to update member access.');
    }
  };

  const handleRemoveMember = async (member: SandboxMember) => {
    if (!confirm(`Revoke "${member.username}"'s access to this sandbox? You can re-invite them later.`)) return;
    try {
      await dataService.removeSandboxMember(sandboxOwnerSanitized, member.username);
      await loadSandboxMembers();
    } catch (err: any) {
      alert(err?.message || 'Failed to revoke member.');
    }
  };

  // --- API KEYS (ERP Test Tool machine authentication) ---
  const loadApiKeys = async () => {
    setIsLoadingApiKeys(true);
    try {
      setApiKeys((await dataService.getApiKeys()) || []);
    } catch (e: any) {
      setMessage({ type: 'error', text: e?.message || 'Failed to load API keys.' });
    } finally {
      setIsLoadingApiKeys(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'apikeys') {
      loadMetadata();
      loadApiKeys();
    }
    if (activeTab === 'users') {
      loadMetadata();
      loadSandboxMembers();
    }
  }, [activeTab]);

  const handleCreateApiKey = async () => {
    if (!newApiKeyName.trim()) {
      setMessage({ type: 'error', text: 'Key name is required.' });
      return;
    }
    setIsProcessing(true);
    try {
      const created = await dataService.createApiKey({
        name: newApiKeyName.trim(),
        username: newApiKeyOwner.trim() || undefined,
        allowLive: newApiKeyAllowLive
      });
      setCreatedApiKeySecret(created);
      setNewApiKeyName('');
      setNewApiKeyAllowLive(false);
      setMessage({ type: 'success', text: `API key generated successfully (${created.allowLive ? 'Live ERP Access Allowed' : 'Restricted to Sandbox Only'}). It has been copied to your clipboard and will be cleared from this view in 60 seconds.` });
      await loadApiKeys();
    } catch (e: any) {
      setMessage({ type: 'error', text: e?.message || 'Failed to generate API key.' });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleToggleApiKeyLive = async (key: ApiKey) => {
    try {
      const nextAllowLive = !key.allowLive;
      await dataService.updateApiKey(key.id, { allowLive: nextAllowLive });
      setMessage({
        type: 'success',
        text: `API key "${key.name}" environment scope changed to: ${nextAllowLive ? 'Live ERP Allowed' : 'Sandbox Only'}.`
      });
      await loadApiKeys();
    } catch (e: any) {
      setMessage({ type: 'error', text: e?.message || 'Failed to toggle API key environment access.' });
    }
  };

  const handleDownloadApiUserGuide = async () => {
    try {
      await dataService.get_user_guide('markdown', true);
      setMessage({ type: 'success', text: 'NexusERP RESTful API User Guide download initiated.' });
    } catch (e: any) {
      setMessage({ type: 'error', text: e?.message || 'Failed to download user guide.' });
    }
  };

  // Auto-copy the freshly generated key to the clipboard and auto-dismiss the
  // secret display after 60 s. The key is sensitive — minimizing the window it
  // is visible reduces the chance it is captured by a screen-share, screenshot,
  // or shoulder-surf. The user can still copy it again with the explicit Copy
  // button if the auto-copy failed (e.g. clipboard permission denied).
  useEffect(() => {
    if (!createdApiKeySecret || !createdApiKeySecret.key) return;
    let dismissed = false;
    setApiKeySecretSecondsLeft(60);
    (async () => {
      try {
        if (navigator?.clipboard?.writeText) {
          await navigator.clipboard.writeText(createdApiKeySecret.key!);
          setCopiedKeyPrefix(createdApiKeySecret.prefix);
          setTimeout(() => setCopiedKeyPrefix(null), 2000);
        }
      } catch {
        // Clipboard write blocked (e.g. insecure context or permission denied).
        // The Copy button remains available; the user just has to click it.
      }
    })();
    const tick = setInterval(() => {
      setApiKeySecretSecondsLeft(s => Math.max(0, s - 1));
    }, 1000);
    const dismissAt = setTimeout(() => {
      dismissed = true;
      setCreatedApiKeySecret(null);
      setApiKeySecretSecondsLeft(0);
      clearInterval(tick);
    }, 60_000);
    return () => {
      if (!dismissed) {
        clearTimeout(dismissAt);
        clearInterval(tick);
      }
    };
  }, [createdApiKeySecret]);

  const handleToggleApiKey = async (k: ApiKey) => {
    try {
      await dataService.updateApiKey(k.id, { enabled: !k.enabled });
      setApiKeys(prev => prev.map(x => x.id === k.id ? { ...x, enabled: !k.enabled } : x));
      setMessage({ type: 'success', text: `API key "${k.name}" ${k.enabled ? 'disabled' : 'enabled'}.` });
    } catch (e: any) {
      setMessage({ type: 'error', text: e?.message || 'Failed to update API key.' });
    }
  };

  const handleRevokeApiKey = async (k: ApiKey) => {
    if (!window.confirm(`Revoke API key "${k.name}" (${k.prefix}…)? This cannot be undone.`)) return;
    try {
      await dataService.deleteApiKey(k.id);
      setApiKeys(prev => prev.filter(x => x.id !== k.id));
      if (createdApiKeySecret?.id === k.id) setCreatedApiKeySecret(null);
      setMessage({ type: 'success', text: `API key "${k.name}" revoked.` });
    } catch (e: any) {
      setMessage({ type: 'error', text: e?.message || 'Failed to revoke API key.' });
    }
  };

  const handleCopyApiKey = async (k: ApiKey) => {
    if (!k.key) return;
    try {
      await navigator.clipboard.writeText(k.key);
      setCopiedKeyPrefix(k.prefix);
      setTimeout(() => setCopiedKeyPrefix(null), 2000);
    } catch {
      setMessage({ type: 'error', text: 'Copy failed — select and copy the key manually.' });
    }
  };

  useEffect(() => {
    // Only reset drafts if they are empty, preventing mid-typing erasures.
    // ERP-R37-SETTINGSLEAK: the saved Gemini key is never sent back (apiKey '' + apiKeySet); the draft follows the model only.
    if (!aiDraftGemini.apiKey && config.settings.geminiConfig && (config.settings.geminiConfig.apiKey || (config.settings.geminiConfig as any).apiKeySet)) {
      setAiDraftGemini({ ...config.settings.geminiConfig, apiKey: '' });
    }
    // v1.0001242 (Gap B): the OpenAI key is masked (apiKey '' + hasKey/keyHint), so the draft follows newly loaded settings
    // as long as the admin has not typed a key or edited the base URL / model list since the last sync.
    const c: any = config.settings.openaiConfig;
    if (c && c !== aiOaSyncedRef.current) {
      const prev: any = aiOaSyncedRef.current || {};
      const untouched = !aiDraftOpenAI.apiKey
        && String(aiDraftOpenAI.baseUrl || '') === String(prev.baseUrl || aiDraftOpenAI.baseUrl || '')
        && JSON.stringify(aiModelsOf(aiDraftOpenAI)) === JSON.stringify(Array.isArray(prev.models) ? prev.models : aiModelsOf(aiDraftOpenAI));
      aiOaSyncedRef.current = c;
      if (untouched) setAiDraftOpenAI({ ...c, apiKey: '', models: Array.isArray(c.models) ? c.models : [] });
    }
  }, [config.settings.geminiConfig, config.settings.openaiConfig]);

  useEffect(() => {
    const m = config.settings.claudeConfig?.modelName;
    if (m) setAiDraftClaude(prev => ({ ...prev, modelName: m }));
  }, [config.settings.claudeConfig?.modelName]);

  useEffect(() => {
    if (driveDraftDirty) return;
    setDriveDraft(config.settings.googleDriveConfig || { enabled: true, autoUploadExternalSubmissions: true, clientId: '', clientSecret: '', redirectUri: '', folderName: '', folderId: '' });
    setLocalStorageDraft(config.settings.localStorageConfig || { enabled: true, autoUploadExternalSubmissions: true, storageIp: '', apiPort: 9000, consolePort: 9001, accessKey: '', secretKey: '', bucketName: '' });
    const cfg = config.settings.dropboxConfig || {};
    setDropboxDraft({
      ...DEFAULT_DROPBOX_CLIENT_CONFIG,
      ...cfg,
      appKey: cfg.appKey || DEFAULT_DROPBOX_CLIENT_CONFIG.appKey,
      appSecret: savedOrDefault(cfg.appSecret, (cfg as any).appSecretSet, DEFAULT_DROPBOX_CLIENT_CONFIG.appSecret),
      refreshToken: savedOrDefault(cfg.refreshToken, (cfg as any).refreshTokenSet, DEFAULT_DROPBOX_CLIENT_CONFIG.refreshToken),
      folderPath: cfg.folderPath || DEFAULT_DROPBOX_CLIENT_CONFIG.folderPath
    });
    setStorageBackendDraft(config.settings.storageBackend || 'dropbox');
    setTursoUrl(config.settings.tursoUrl || DEFAULT_TURSO_CLIENT_CONFIG.tursoUrl);
    setTursoAuthToken(savedOrDefault(config.settings.tursoAuthToken, (config.settings as any).tursoAuthTokenSet, DEFAULT_TURSO_CLIENT_CONFIG.tursoAuthToken));
    setUseTurso(config.settings.useTurso !== undefined ? !!config.settings.useTurso : DEFAULT_TURSO_CLIENT_CONFIG.useTurso);
  }, [config.settings.googleDriveConfig, config.settings.localStorageConfig, config.settings.dropboxConfig, config.settings.storageBackend, config.settings.tursoUrl, config.settings.tursoAuthToken, config.settings.useTurso, driveDraftDirty]);

  const refreshGoogleDriveStatus = async () => {
    try {
      const status = await dataService.getGoogleDriveStatus();
      setDriveStatus(status);
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to fetch Google Drive status.' });
    }
  };

  const refreshLocalStorageStatus = async () => {
    try {
      const status = await dataService.getLocalStorageStatus();
      setLocalStorageStatus(status);
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to fetch local storage status.' });
    }
  };

  const refreshDropboxStatus = async () => {
    try {
      const status = await dataService.getDropboxStatus();
      setDropboxStatus(status);
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to fetch Dropbox status.' });
    }
  };

  const refreshTursoStatus = async () => {
    try {
      const status = await dataService.getTursoStatus();
      setTursoStatus(status);
    } catch (error: any) {
      console.warn('Failed to fetch Turso status:', error?.message);
    }
  };

  useEffect(() => {
    if (activeTab === 'integrations') {
      refreshGoogleDriveStatus();
      refreshLocalStorageStatus();
      refreshDropboxStatus();
      refreshTursoStatus();
    }
  }, [activeTab]);

  const saveGoogleDriveConfig = async () => {
    setIsDriveBusy(true);
    try {
      const existing = config.settings.googleDriveConfig || { enabled: true, autoUploadExternalSubmissions: true, clientId: '', clientSecret: '', redirectUri: '', folderName: '', folderId: '' };
      const folderNameChanged = (existing.folderName || '').trim() !== (driveDraft.folderName || '').trim();
      const credsChanged =
        (existing.clientId || '').trim() !== (driveDraft.clientId || '').trim() ||
        (existing.clientSecret || '').trim() !== (driveDraft.clientSecret || '').trim() ||
        (existing.redirectUri || '').trim() !== (driveDraft.redirectUri || '').trim();
      const next: GoogleDriveConfig = {
        ...existing,
        enabled: !!driveDraft.enabled,
        autoUploadExternalSubmissions: !!driveDraft.autoUploadExternalSubmissions,
        clientId: (driveDraft.clientId || '').trim(),
        clientSecret: (driveDraft.clientSecret || '').trim(),
        redirectUri: (driveDraft.redirectUri || '').trim(),
        folderName: (driveDraft.folderName || '').trim(),
        folderId: folderNameChanged ? '' : (existing.folderId || ''),
        refreshToken: credsChanged ? '' : (existing.refreshToken || ''),
        connectedEmail: credsChanged ? '' : (existing.connectedEmail || ''),
        connectedAt: credsChanged ? '' : (existing.connectedAt || '')
      };
      // ERP-R37-SETTINGSLEAK: a new client id / secret clears the saved Drive sign-in (blank with the set flag false)
      if (credsChanged) (next as any).refreshTokenSet = false;
      await persistSettings({
        storageBackend: storageBackendDraft,
        googleDriveConfig: next
      });
      setDriveDraft(next);
      setDriveDraftDirty(false);
      setMessage({ type: 'success', text: 'Google Drive settings saved.' });
      await refreshGoogleDriveStatus();
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to save Google Drive settings.' });
    } finally {
      setIsDriveBusy(false);
    }
  };

  const connectGoogleDrive = async () => {
    setIsDriveBusy(true);
    try {
      const result = await dataService.getGoogleDriveAuthUrl();
      const popup = window.open(result.url, '_blank', 'width=520,height=720');
      if (!popup) {
        setMessage({ type: 'error', text: 'Popup blocked by browser. Allow popups and try again.' });
      } else {
        setMessage({ type: 'info', text: 'Google authorization window opened. Waiting for completion...' });
        const timer = window.setInterval(async () => {
          if (!popup || popup.closed) {
            window.clearInterval(timer);
            await refreshGoogleDriveStatus();
            setMessage({ type: 'success', text: 'Google authorization finished. Status refreshed.' });
          }
        }, 800);
      }
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to start Google OAuth flow.' });
    } finally {
      setIsDriveBusy(false);
    }
  };

  const disconnectGoogleDrive = async () => {
    setIsDriveBusy(true);
    try {
      await dataService.disconnectGoogleDrive();
      const next = {
        ...driveDraft,
        refreshToken: '',
        refreshTokenSet: false, // ERP-R37-SETTINGSLEAK: blank with the flag false clears it
        connectedAt: '',
        connectedEmail: ''
      };
      setDriveDraft(next);
      await updateSetting('settings', 'googleDriveConfig', next);
      setDriveDraftDirty(false);
      setMessage({ type: 'success', text: 'Google Drive disconnected.' });
      await refreshGoogleDriveStatus();
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to disconnect Google Drive.' });
    } finally {
      setIsDriveBusy(false);
    }
  };

  const saveLocalStorageConfig = async () => {
    setIsDriveBusy(true);
    try {
      const next: LocalStorageConfig = {
        enabled: !!localStorageDraft.enabled,
        autoUploadExternalSubmissions: !!localStorageDraft.autoUploadExternalSubmissions,
        storageIp: (localStorageDraft.storageIp || '').trim(),
        apiPort: Number(localStorageDraft.apiPort) || 9000,
        consolePort: Number(localStorageDraft.consolePort) || 9001,
        accessKey: (localStorageDraft.accessKey || '').trim(),
        secretKey: (localStorageDraft.secretKey || '').trim(),
        bucketName: (localStorageDraft.bucketName || '').trim()
      };
      await persistSettings({
        storageBackend: storageBackendDraft,
        localStorageConfig: next
      });
      setLocalStorageDraft(next);
      setDriveDraftDirty(false);
      setMessage({ type: 'success', text: 'Local storage settings saved.' });
      await refreshLocalStorageStatus();
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to save local storage settings.' });
    } finally {
      setIsDriveBusy(false);
    }
  };

  const handleCreateBucket = async () => {
    if (!newBucketName.trim()) {
      setMessage({ type: 'error', text: 'Bucket name is required.' });
      return;
    }
    setIsDriveBusy(true);
    try {
      const result = await dataService.createLocalStorageBucket(newBucketName.trim());
      const next = { ...localStorageDraft, bucketName: result.bucketName };
      setLocalStorageDraft(next);
      setNewBucketName('');
      await persistSettings({ localStorageConfig: next });
      await refreshLocalStorageStatus();
      setMessage({ type: 'success', text: `Bucket ${result.bucketName} created.` });
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to create bucket.' });
    } finally {
      setIsDriveBusy(false);
    }
  };

  const saveTursoConfig = async () => {
    setIsTursoBusy(true);
    try {
      await persistSettings({
        useTurso: useTurso || !!tursoStatus?.strict,
        tursoUrl: (tursoUrl || '').trim() || DEFAULT_TURSO_CLIENT_CONFIG.tursoUrl,
        tursoAuthToken: (tursoAuthToken || '').trim() || savedOrDefault('', (config.settings as any).tursoAuthTokenSet, DEFAULT_TURSO_CLIENT_CONFIG.tursoAuthToken)
      });
      setMessage({ type: 'success', text: 'Turso DB settings saved successfully. The server will sync in the background.' });
      refreshTursoStatus();
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to save Turso DB settings.' });
    } finally {
      setIsTursoBusy(false);
    }
  };

  const testTursoConfig = async () => {
    setIsTursoBusy(true);
    try {
      const res = await dataService.testTursoConnection({
        tursoUrl: (tursoUrl || '').trim() || DEFAULT_TURSO_CLIENT_CONFIG.tursoUrl,
        tursoAuthToken: (tursoAuthToken || '').trim() || savedOrDefault('', (config.settings as any).tursoAuthTokenSet, DEFAULT_TURSO_CLIENT_CONFIG.tursoAuthToken)
      });
      setMessage({ type: 'success', text: res.message || 'Successfully connected to Turso database!' });
      refreshTursoStatus();
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to connect to Turso database.' });
    } finally {
      setIsTursoBusy(false);
    }
  };

  const saveDropboxConfig = async () => {
    setIsDropboxBusy(true);
    try {
      const existing = config.settings.dropboxConfig || DEFAULT_DROPBOX_CLIENT_CONFIG;
      const next: DropboxConfig = {
        ...existing,
        enabled: dropboxStatus?.strict ? true : (dropboxDraft.enabled !== undefined ? !!dropboxDraft.enabled : true),
        autoUploadExternalSubmissions: !!dropboxDraft.autoUploadExternalSubmissions,
        appKey: (dropboxDraft.appKey || '').trim() || DEFAULT_DROPBOX_CLIENT_CONFIG.appKey,
        appSecret: dropboxDraft.appSecret !== undefined && dropboxDraft.appSecret.trim() ? dropboxDraft.appSecret.trim() : savedOrDefault(existing.appSecret, (existing as any).appSecretSet, DEFAULT_DROPBOX_CLIENT_CONFIG.appSecret),
        refreshToken: dropboxDraft.refreshToken !== undefined && dropboxDraft.refreshToken.trim() ? dropboxDraft.refreshToken.trim() : savedOrDefault(existing.refreshToken, (existing as any).refreshTokenSet, DEFAULT_DROPBOX_CLIENT_CONFIG.refreshToken),
        folderPath: (dropboxDraft.folderPath || '').trim() || '/NexusERP_Uploads',
        connectedAccount: existing.connectedAccount || DEFAULT_DROPBOX_CLIENT_CONFIG.connectedAccount
      };
      await persistSettings({
        storageBackend: storageBackendDraft,
        dropboxConfig: next
      });
      setDropboxDraft(next);
      setDriveDraftDirty(false);
      setMessage({ type: 'success', text: 'Dropbox settings saved successfully.' });
      await refreshDropboxStatus();
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to save Dropbox settings.' });
    } finally {
      setIsDropboxBusy(false);
    }
  };

  const handleTestDropbox = async () => {
    setIsDropboxBusy(true);
    try {
      const result = await dataService.testDropbox({
        appKey: (dropboxDraft.appKey || '').trim() || DEFAULT_DROPBOX_CLIENT_CONFIG.appKey,
        appSecret: (dropboxDraft.appSecret || '').trim() || savedOrDefault('', (config.settings.dropboxConfig as any)?.appSecretSet, DEFAULT_DROPBOX_CLIENT_CONFIG.appSecret),
        refreshToken: (dropboxDraft.refreshToken || '').trim() || savedOrDefault('', (config.settings.dropboxConfig as any)?.refreshTokenSet, DEFAULT_DROPBOX_CLIENT_CONFIG.refreshToken)
      });
      setMessage({ type: 'success', text: `Dropbox connection successful! Connected Account: ${result.account || result.email || 'Verified'}` });
      await refreshDropboxStatus();
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Dropbox connection test failed.' });
    } finally {
      setIsDropboxBusy(false);
    }
  };

  const connectDropbox = async () => {
    setIsDropboxBusy(true);
    try {
      const result = await dataService.getDropboxAuthUrl();
      const popup = window.open(result.url, '_blank', 'width=560,height=720');
      if (!popup) {
        setMessage({ type: 'error', text: 'Popup blocked by browser. Allow popups and try again.' });
      } else {
        setMessage({ type: 'info', text: 'Dropbox authorization window opened. Waiting for completion...' });
        const timer = window.setInterval(async () => {
          if (!popup || popup.closed) {
            window.clearInterval(timer);
            await refreshDropboxStatus();
            setMessage({ type: 'success', text: 'Dropbox authorization finished. Status refreshed.' });
          }
        }, 800);
      }
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to start Dropbox OAuth flow.' });
    } finally {
      setIsDropboxBusy(false);
    }
  };

  const disconnectDropbox = async () => {
    setIsDropboxBusy(true);
    try {
      await dataService.disconnectDropbox();
      const next = {
        ...dropboxDraft,
        refreshToken: '',
        refreshTokenSet: false, // ERP-R37-SETTINGSLEAK: blank with the flag false clears it
        connectedAccount: '',
        connectedAt: ''
      };
      setDropboxDraft(next);
      await persistSettings({
        storageBackend: storageBackendDraft,
        dropboxConfig: next
      });
      setDriveDraftDirty(false);
      setMessage({ type: 'success', text: 'Dropbox disconnected.' });
      await refreshDropboxStatus();
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.message || 'Failed to disconnect Dropbox.' });
    } finally {
      setIsDropboxBusy(false);
    }
  };

  const handleSyncAllToDropbox = async () => {
    setIsDropboxBusy(true);
    setMessage({ type: 'info', text: 'Syncing all existing documents to Dropbox in the background...' });
    try {
      const res = await dataService.syncDropboxDocuments();
      setMessage({ type: 'success', text: res.message || `Successfully synced ${res.count} documents to Dropbox!` });
      await refreshDropboxStatus();
    } catch (err: any) {
      setMessage({ type: 'error', text: err?.message || 'Failed to sync documents to Dropbox.' });
    } finally {
      setIsDropboxBusy(false);
    }
  };

  const persistSettings = async (settingsPatch: Partial<AppConfig['settings']>) => {
    const mergedSettings = {
      ...config.settings,
      ...settingsPatch
    };

    onConfigUpdate({
      ...config,
      settings: mergedSettings
    });

    try {
      await dataService.updateSettings(mergedSettings);
    } catch (error) {
      onConfigUpdate(config);
      throw error;
    }
  };



  // R36 B3d fix (v1.0001298): one handler may call updateSetting twice (Ledger accounts: delete, then the groups); the second call
  // starts from the config the first one made, not from the config of the click's render (which still held the deleted name).
  const latestConfigRef = useRef<AppConfig>(config);
  latestConfigRef.current = config;
  const updateSetting = async (section: 'modules' | 'settings', key: string, value: any) => {
    const before = latestConfigRef.current;
    const newConfig = {
      ...before,
      [section]: {
        ...(before[section as keyof AppConfig] as any),
        [key]: value
      }
    };

    // Update local state
    latestConfigRef.current = newConfig;
    onConfigUpdate(newConfig);

    // Persist to database
    try {
      if (section === 'settings') {
        // v1.0001242 (Gap C): only the provider switch sends aiProvider; nothing here sends the OpenAI config.
        // R36 B3d fix: only the Ledger accounts save sends ledgerAccounts, with the list shown before the change.
        const ledger = key === 'ledgerAccounts';
        await dataService.updateSettings(newConfig.settings, {
          aiProvider: key === 'aiProvider',
          ledger,
          ledgerBefore: ledger && Array.isArray(before.settings?.ledgerAccounts) ? before.settings.ledgerAccounts : undefined
        });
      } else if (section === 'modules') {
        await dataService.updateModules(newConfig.modules);
      }
    } catch (error) {
      console.error('Failed to persist config to database:', error);
      // Revert local state if persistence failed
      latestConfigRef.current = before;
      onConfigUpdate(before);
      throw error;
    }
  };

  // R37: the relay fields change the draft only; the Save button stores them (the old handler changed the screen state only
  // and never saved, so a change was lost on the next reload).
  const relaySavedView = relayFromSaved(config.settings.emailConfig);
  const relayHasSavedPassword = !!(config.settings.emailConfig as any)?.hasPassword;
  const relayFieldsChanged = (Object.keys(relaySavedView) as (keyof RelayDraft)[]).some(k => String(relayDraft[k]) !== String(relaySavedView[k]));
  const relayDestChanged = RELAY_DEST_KEYS.some(k => relayNorm(relayDraft[k]) !== relayNorm(relaySavedView[k]));
  const relayDirty = relayFieldsChanged || relayPassword !== '' || relayRemovePassword;
  const relayNeedsRetype = relayHasSavedPassword && relayDestChanged && relayPassword === '' && !relayRemovePassword;
  const relayRetypeText = 'The server, port, account name or security mode changed: type the password again. The saved password is never sent to a different server.';

  const updateEmailConfig = (key: keyof RelayDraft, value: any) => {
    setRelayDraft(prev => ({ ...prev, [key]: value }));
    setRelayStatus(null);
  };

  const handleSaveRelay = async () => {
    if (!relayDirty || relayNeedsRetype || isSavingRelay) return;
    setIsSavingRelay(true);
    setRelayStatus(null);
    try {
      const emailConfig: any = { ...relayDraft, password: relayRemovePassword ? '' : relayPassword };
      if (relayRemovePassword) emailConfig.passwordAction = 'remove';
      const saved: any = await dataService.updateSettings({ ...config.settings, emailConfig }, { relay: true });
      const shown = (saved && saved.emailConfig) ? saved.emailConfig : { ...relayDraft, hasPassword: relayRemovePassword ? false : (relayPassword !== '' || relayHasSavedPassword) };
      onConfigUpdate({ ...config, settings: { ...config.settings, emailConfig: { ...shown, password: '' } } });
      setRelayPassword('');
      setRelayRemovePassword(false);
      setShowSmtpPassword(false);
      setRelayStatus({ type: 'success', text: 'Relay settings saved.' });
      setMessage({ type: 'success', text: 'Relay settings saved.' });
    } catch (e: any) {
      const text = `Relay settings NOT saved: ${e?.message || 'the server did not accept the change.'}`;
      setRelayStatus({ type: 'error', text });
      setMessage({ type: 'error', text });
    } finally {
      setIsSavingRelay(false);
    }
  };

  const handleTestEmail = async () => {
    if (!testEmailRecipient) {
      setMessage({ type: 'error', text: 'Enter a test recipient address first.' });
      return;
    }
    if (relayNeedsRetype) {
      setMessage({ type: 'error', text: relayRetypeText });
      return;
    }
    setIsTestingEmail(true);
    setSmtpLogs([]);
    setMessage({ type: 'info', text: 'Initiating backend dispatch request...' });

    try {
      await dataService.sendTestEmail(
        testEmailRecipient,
        { ...relayDraft, password: relayRemovePassword ? '' : relayPassword } as EmailConfig,
        (text, type) => {
          setSmtpLogs(prev => [...prev, { text, type, timestamp: new Date().toLocaleTimeString() }]);
        }
      );
      setMessage({ type: 'success', text: 'Test mail dispatched by the backend relay.' });
    } catch (e: any) {
      setMessage({ type: 'error', text: e.message || 'API Communication Fault.' });
    } finally {
      setIsTestingEmail(false);
    }
  };

  useEffect(() => {
    if (auditLogRef.current) {
      auditLogRef.current.scrollTop = auditLogRef.current.scrollHeight;
    }
  }, [auditLogs]);

  const handleForceSweep = async () => {
    if (!isAdmin) return;
    setIsAuditing(true);
    setAuditLogs([{ text: 'Initializing global audit sequence...', type: 'info', timestamp: new Date().toLocaleTimeString() }]);
    setMessage({ type: 'info', text: 'Audit in progress. See Live Monitor below for details.' });

    try {
      const results = await dataService.performThresholdAudit(config, (msg) => {
        let type: 'info' | 'alert' | 'error' | 'success' = 'info';
        if (msg.includes('[ALERT]')) type = 'alert';
        if (msg.includes('[ERROR]')) type = 'error';
        if (msg.includes('[FINISH]') || msg.includes('[SUMMARY]')) type = 'success';

        // Extract numeric progress if available
        const progressMatch = msg.match(/\((\d+)\/(\d+)\)/);
        if (progressMatch) {
          setAuditProgress({ current: parseInt(progressMatch[1]), total: parseInt(progressMatch[2]) });
        }

        setAuditLogs(prev => [...prev, { text: msg, type, timestamp: new Date().toLocaleTimeString() }]);
      });

      const errorPart = results.errorsHandled > 0 ? ` (${results.errorsHandled} errors bypassed)` : '';
      setMessage({ type: 'success', text: `Audit Complete. ${results.notificationsSent} alerts processed via Relay${errorPart}.` });
      onRefresh();
    } catch (e: any) {
      setAuditLogs(prev => [...prev, { text: `[FATAL] Audit Halted: ${e.message}`, type: 'error', timestamp: new Date().toLocaleTimeString() }]);
      setMessage({ type: 'error', text: e.message || 'Audit interupted.' });
    } finally {
      setIsAuditing(false);
      setAuditProgress({ current: 0, total: 0 });
    }
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onloadend = () => updateSetting('settings', 'companyLogo', reader.result as string);
    reader.readAsDataURL(file);
  };

  const handleExport = async () => {
    if (passcode.length < 4) { alert("Passphrase too short."); return; }
    setIsProcessing(true);
    setShowPasscodeModal(null);
    try {
      const blob = await dataService.exportSecureBackup(config, passcode);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = backupFileName.endsWith('.nxback') ? backupFileName : `${backupFileName}.nxback`;
      link.click();

      setMessage({ type: 'success', text: 'Encrypted backup generated.' });
      setPasscode('');
    } catch (e) {
      setMessage({ type: 'error', text: 'Backup failed.' });
    } finally { setIsProcessing(false); }
  };

  const handleFullExport = async () => {
    if (passcode.length < 4) { alert("Passphrase too short. Minimum 4 characters required for secure archive."); return; }
    setIsProcessing(true);
    setShowPasscodeModal(null);
    setMessage({ type: 'info', text: 'Encrypting full system archive (Database + Assets)...' });
    try {
      const blob = await dataService.exportFullSystemBackup(passcode);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = backupFileName.endsWith('.nxarchive') ? backupFileName : `${backupFileName}.nxarchive`;
      link.click();

      setMessage({ type: 'success', text: 'Secure full system archive generated successfully.' });
      setPasscode('');
    } catch (e) {
      setMessage({ type: 'error', text: 'Secure full backup failed.' });
    } finally { setIsProcessing(false); }
  };

  
  const handleUsersGroupsExport = async () => {
    if (passcode.length < 4) { alert("Passphrase too short. Minimum 4 characters required for secure archive."); return; }
    setIsProcessing(true);
    setShowPasscodeModal(null);
    setMessage({ type: 'info', text: 'Encrypting users and groups archive...' });
    try {
      const blob = await dataService.exportUsersGroupsBackup(passcode);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = backupFileName.endsWith('.nxusers') ? backupFileName : `${backupFileName}.nxusers`;
      link.click();

      setMessage({ type: 'success', text: 'Users and groups archive generated successfully.' });
      setPasscode('');
    } catch (e) {
      setMessage({ type: 'error', text: 'Users and groups backup failed.' });
    } finally { setIsProcessing(false); }
  };

  const handleUsersGroupsImport = async () => {
    if (!showPasscodeModal?.file || !passcode) return;
    setIsProcessing(true);
    const file = showPasscodeModal.file;
    setShowPasscodeModal(null);
    setMessage({ type: 'info', text: 'Decrypting and restoring users and groups...' });
    try {
      await dataService.importUsersGroupsBackup(file, passcode);
      setMessage({ type: 'success', text: 'Users and groups restored. Refreshing metadata...' });
      setTimeout(() => window.location.reload(), 1500);
    } catch (e: any) {
      setMessage({ type: 'error', text: e.message || 'Users and groups restoration failed. Incorrect password or corrupted archive.' });
    } finally {
      setIsProcessing(false);
      setPasscode('');
      if (usersGroupsBackupInputRef.current) usersGroupsBackupInputRef.current.value = '';
    }
  };

  const handleFullImport = async () => {
    if (!showPasscodeModal?.file || !passcode) return;
    setIsProcessing(true);
    const file = showPasscodeModal.file;
    setShowPasscodeModal(null);
    setMessage({ type: 'info', text: 'Decrypting and restoring full system environment...' });
    try {
      await dataService.importFullSystemBackup(file, passcode);
      setMessage({ type: 'success', text: 'Restoration complete. The system will now reload.' });
      setTimeout(() => window.location.reload(), 2000);
    } catch (e: any) {
      setMessage({ type: 'error', text: (language === 'ar' && e.errorAr) || e.message || 'Restoration failed. Incorrect password or corrupted archive.' });
    } finally {
      setIsProcessing(false);
      setPasscode('');
      if (fullBackupInputRef.current) fullBackupInputRef.current.value = '';
    }
  };

  const handleImport = async () => {
    if (!showPasscodeModal?.file || !passcode) return;
    setIsProcessing(true);
    const file = showPasscodeModal.file;
    setShowPasscodeModal(null);
    try {
      const newConfig = await dataService.importSecureBackup(file, passcode);
      if (newConfig) {
        onConfigUpdate(newConfig);
        setMessage({ type: 'success', text: 'Restoration complete. Refreshing...' });
        setTimeout(() => window.location.reload(), 1500);
      }
    } catch (e: any) {
      setMessage({ type: 'error', text: e.message || 'Unlock failed.' });
    } finally { setIsProcessing(false); setPasscode(''); }
  };

  const saveUser = async () => {
    if (!editingUser?.username || !editingUser?.name) return;
    if (editingUser.id) await dataService.updateUser(editingUser.id, editingUser);
    else await dataService.addUser(editingUser as any);
    setEditingUser(null);
    loadMetadata();
    onRefresh();
  };

  const toggleNotification = (configKey: string) => {
    const current = config.settings.thresholdNotifications || {};
    const updated = { ...current, [configKey]: !current[configKey] };
    updateSetting('settings', 'thresholdNotifications', updated);
  };

  const saveGroup = async () => {
    if (!editingGroup?.name) return;
    if (editingGroup.id) await dataService.updateUserGroup(editingGroup.id, editingGroup as any);
    else await dataService.addUserGroup(editingGroup as any);
    setEditingGroup(null);
    loadMetadata();
  };

  const toggleGroupRole = (role: UserRole) => {
    if (!editingGroup) return;
    const currentRoles = editingGroup.roles || [];
    const newRoles = currentRoles.includes(role)
      ? currentRoles.filter(r => r !== role)
      : [...currentRoles, role];
    setEditingGroup({ ...editingGroup, roles: newRoles });
  };

  const toggleGroupNotification = (configKey: string, groupId: string) => {
    const current = (config.settings.thresholdNotifications?.[configKey] || []);
    // Handle migration from boolean if it exists (safety check)
    const currentArray = Array.isArray(current) ? current : [];

    const updated = currentArray.includes(groupId)
      ? currentArray.filter(id => id !== groupId)
      : [...currentArray, groupId];

    const newConfig = {
      ...config,
      settings: {
        ...config.settings,
        thresholdNotifications: {
          ...config.settings.thresholdNotifications,
          [configKey]: updated
        }
      }
    };
    onConfigUpdate(newConfig);
  };

  const toggleNewOrderGroup = (groupId: string) => {
    const current = config.settings.newOrderAlertGroupIds || [];
    const updated = current.includes(groupId)
      ? current.filter(id => id !== groupId)
      : [...current, groupId];
    updateSetting('settings', 'newOrderAlertGroupIds', updated);
  };

  const toggleRollbackGroup = (groupId: string) => {
    const current = config.settings.rollbackAlertGroupIds || [];
    const updated = current.includes(groupId)
      ? current.filter(id => id !== groupId)
      : [...current, groupId];
    updateSetting('settings', 'rollbackAlertGroupIds', updated);
  };

  const toggleDeliveryGroup = (groupId: string) => {
    const current = config.settings.deliveryAlertGroupIds || [];
    const updated = current.includes(groupId)
      ? current.filter(id => id !== groupId)
      : [...current, groupId];
    updateSetting('settings', 'deliveryAlertGroupIds', updated);
  };

  const [activeTooltip, setActiveTooltip] = React.useState<string | null>(null);

  const ThresholdInput = ({ label, configKey, helpText }: { label: string, configKey: keyof AppConfig['settings'], helpText?: string }) => {
    const activeGroupIds = config.settings.thresholdNotifications?.[configKey] || [];
    const activeGroupsArray = Array.isArray(activeGroupIds) ? activeGroupIds : [];
    const tooltipId = `tooltip_${configKey}`;

    return (
      <div className="space-y-2.5 p-4 bg-slate-50 rounded-2xl border border-slate-100 flex flex-col">
        <div className="flex justify-between items-start">
          <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest ml-1">{label}</label>
          {helpText && <div className="relative"
            onMouseEnter={() => setActiveTooltip(tooltipId)}
            onMouseLeave={() => setActiveTooltip(null)}
            onClick={() => setActiveTooltip(activeTooltip === tooltipId ? null : tooltipId)}
          >
            <i className="fa-solid fa-circle-question text-sm text-blue-400 hover:text-blue-600 cursor-help transition-colors"></i>
            {activeTooltip === tooltipId && <div style={{ position: 'absolute', bottom: '100%', right: 0, marginBottom: 8, width: 220, padding: 12, backgroundColor: '#1e293b', color: 'white', fontSize: 11, borderRadius: 12, boxShadow: '0 10px 25px rgba(0,0,0,0.3)', zIndex: 9999, lineHeight: 1.5, fontWeight: 500 }}>
              {helpText}
              <div style={{ position: 'absolute', top: '100%', right: 8, width: 0, height: 0, borderLeft: '5px solid transparent', borderRight: '5px solid transparent', borderTop: '5px solid #1e293b' }}></div>
            </div>}
          </div>}
        </div>

        <input type="number" className="w-full p-3 border-2 border-white rounded-xl font-black bg-white focus:border-blue-500 outline-none text-sm" value={config.settings[configKey] as number} onChange={e => updateSetting('settings', configKey, parseFloat(e.target.value) || 0)} />

        <div className="mt-2 space-y-2">
          <div className="flex items-center gap-2 border-t border-slate-200/50 pt-2">
            <i className="fa-solid fa-bell text-[8px] text-blue-500"></i>
            <span className="text-[7px] font-black text-slate-400 uppercase tracking-widest">Recipient Groups</span>
          </div>
          <div className="flex flex-wrap gap-1">
            {groups.map(g => (
              <button
                key={g.id}
                onClick={() => toggleGroupNotification(configKey as string, g.id)}
                className={`px-2 py-1 rounded-md text-[7px] font-black uppercase transition-all border ${activeGroupsArray.includes(g.id)
                  ? 'bg-blue-600 border-blue-600 text-white shadow-sm'
                  : 'bg-white border-slate-200 text-slate-400 hover:border-slate-300'
                  }`}
              >
                {g.name}
              </button>
            ))}
            {groups.length === 0 && <span className="text-[7px] italic text-slate-400">No groups defined</span>}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-20">
      <div className="flex justify-between items-center">
        <div>
          <h2 className="text-2xl font-black text-slate-800 uppercase tracking-tight">System Core Control</h2>
          <p className="text-sm text-slate-500 font-medium">Administrator Environment Configuration</p>
        </div>
      </div>

      {message && (
        <div className={`p-4 rounded-2xl text-sm font-bold flex items-center gap-3 animate-in fade-in slide-in-from-top-2 ${message.type === 'success' ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' :
          message.type === 'error' ? 'bg-rose-50 text-rose-700 border border-rose-100' : 'bg-blue-50 text-blue-700 border border-blue-100'
          }`}>
          <i className={`fa-solid ${message.type === 'success' ? 'fa-circle-check' : message.type === 'error' ? 'fa-triangle-exclamation' : 'fa-circle-notch fa-spin'}`}></i>
          {message.text}
        </div>
      )}

      <div className="bg-white rounded-[2.5rem] border border-slate-200 shadow-sm overflow-hidden">
        <div className="flex border-b border-slate-100 bg-slate-50/50 overflow-x-auto custom-scrollbar">
          {(['modules', 'thresholds', 'ledger', 'cnp', 'groups', 'users', 'intelligence', 'integrations', 'email', 'apikeys', 'data', 'help'] as const).map(tab => (
            <button key={tab} onClick={() => setActiveTab(tab)} data-testid={`settings-tab-${tab}`} className={`px-10 py-5 text-[10px] font-black uppercase tracking-[0.2em] transition-all relative whitespace-nowrap ${activeTab === tab ? 'text-blue-600 bg-white' : 'text-slate-400 hover:text-slate-600'}`}>
              {tab === 'email' ? 'Relay Node' : tab === 'intelligence' ? 'AI Engine' : tab === 'integrations' ? 'Integrations' : tab === 'apikeys' ? 'API Keys' : tab === 'help' ? 'Help' : tab === 'cnp' ? 'CnP accounts' : tab}
              {activeTab === tab && <div className="absolute bottom-0 left-0 right-0 h-1 bg-blue-600"></div>}
            </button>
          ))}
        </div>

        <div className="p-10">
          {activeTab === 'modules' && (
            <div className="space-y-10">
              <div className="space-y-6">
                <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                  <i className="fa-solid fa-building text-blue-500"></i>
                  <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Company Profile</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-6">
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Name</label>
                      <input className="w-full p-4 border rounded-2xl font-bold bg-white focus:border-blue-500 outline-none text-sm" value={config.settings.companyName} onChange={e => updateSetting('settings', 'companyName', e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Address</label>
                      <textarea className="w-full p-4 border rounded-2xl font-bold bg-white focus:border-blue-500 outline-none text-sm h-24" value={config.settings.companyAddress} onChange={e => updateSetting('settings', 'companyAddress', e.target.value)} />
                    </div>
                  </div>
                  <div>
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Logo</label>
                    <div className="flex items-center gap-6 mt-2">
                      <div className="w-32 h-32 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center overflow-hidden">
                        {config.settings.companyLogo ? <img src={config.settings.companyLogo} className="w-full h-full object-contain" /> : <i className="fa-solid fa-image text-slate-300"></i>}
                      </div>
                      <input type="file" ref={logoInputRef} className="hidden" accept="image/*" onChange={handleLogoUpload} />
                      <button onClick={() => logoInputRef.current?.click()} className="py-3 px-6 bg-slate-900 text-white font-black text-[10px] uppercase rounded-xl">Upload</button>
                    </div>
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {Object.keys(config.modules).map(mod => (
                  <label key={mod} className="flex items-center justify-between p-5 bg-slate-50 rounded-2xl border border-slate-100 cursor-pointer">
                    <span className="text-xs font-black text-slate-700 capitalize">{mod.replace(/([A-Z])/g, ' $1')}</span>
                    <input type="checkbox" className="w-6 h-6 rounded border-slate-200 text-blue-600 focus:ring-blue-50" checked={(config.modules as any)[mod]} onChange={e => updateSetting('modules', mod, e.target.checked)} />
                  </label>
                ))}
              </div>
            </div>
          )}


          {activeTab === 'intelligence' && (
            <div className="space-y-10 animate-in fade-in">
              <div className="p-8 bg-indigo-900 rounded-[2.5rem] text-white flex items-center justify-between gap-6 shadow-2xl shadow-indigo-900/30">
                <div className="flex items-center gap-6">
                  <div className="w-16 h-16 rounded-3xl bg-white/10 flex items-center justify-center text-3xl">
                    <i className="fa-solid fa-brain"></i>
                  </div>
                  <div>
                    <h4 className="text-lg font-black uppercase tracking-tight">AI Neural Engine</h4>
                    <p className="text-xs text-indigo-200 font-medium opacity-80">Configure system intelligence provider.</p>
                  </div>
                </div>
                <div className="flex bg-indigo-950/50 p-1.5 rounded-xl border border-indigo-500/30">
                  <button
                    onClick={() => updateSetting('settings', 'aiProvider', 'gemini')}
                    className={`px-6 py-2 rounded-lg text-[10px] font-black uppercase transition-all ${config.settings.aiProvider === 'gemini' ? 'bg-indigo-500 text-white shadow-lg' : 'text-indigo-300 hover:text-white'}`}
                  >
                    Google Gemini
                  </button>
                  <button
                    onClick={() => updateSetting('settings', 'aiProvider', 'openai')}
                    className={`px-6 py-2 rounded-lg text-[10px] font-black uppercase transition-all ${config.settings.aiProvider === 'openai' ? 'bg-indigo-500 text-white shadow-lg' : 'text-indigo-300 hover:text-white'}`}
                  >
                    OpenAI / Compatible
                  </button>
                  <button
                    onClick={() => updateSetting('settings', 'aiProvider', 'claude')}
                    className={`px-6 py-2 rounded-lg text-[10px] font-black uppercase transition-all ${config.settings.aiProvider === 'claude' ? 'bg-indigo-500 text-white shadow-lg' : 'text-indigo-300 hover:text-white'}`}
                  >
                    Anthropic Claude
                  </button>
                </div>
              </div>

              {config.settings.aiProvider === 'claude' ? (
                <div className="p-8 bg-white rounded-3xl border-2 border-amber-100 shadow-sm space-y-6" data-testid="claude-config">
                  <div className="flex items-center gap-3 border-b border-amber-50 pb-4">
                    <i className="fa-solid fa-robot text-amber-600 text-xl"></i>
                    <h4 className="text-sm font-black text-slate-700 uppercase tracking-widest">Anthropic Claude Configuration</h4>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between ml-1">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">API Key</label>
                      {config.settings.claudeConfig?.hasKey ? (
                        <span className="text-[8px] font-black text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full uppercase" data-testid="claude-key-hint">
                           Active: {config.settings.claudeConfig?.keyHint || '••••'}
                        </span>
                      ) : (
                        <span className="text-[8px] font-black text-slate-400 bg-slate-50 px-2 py-0.5 rounded-full uppercase">No key stored</span>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type={showClaudeKey ? "text" : "password"}
                        autoComplete="off"
                        data-testid="claude-api-key"
                        className="w-full p-4 border-2 border-slate-100 rounded-2xl font-bold text-sm outline-none focus:border-amber-500 transition-all pr-12"
                        value={aiDraftClaude.apiKey}
                        onChange={e => setAiDraftClaude(prev => ({ ...prev, apiKey: e.target.value.trim() }))}
                        placeholder={config.settings.claudeConfig?.hasKey ? 'Enter a new key to replace the stored one...' : 'Enter your Anthropic API key (sk-ant-...)'}
                      />
                      <button type="button" onClick={() => setShowClaudeKey(!showClaudeKey)} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-600 transition-colors">
                        <i className={`fa-solid ${showClaudeKey ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                      </button>
                    </div>
                    <p className="text-[9px] text-slate-400 font-medium ml-1">The key is stored encrypted on the server and is never shown again; leave empty to keep the stored key.</p>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between ml-1">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Model</label>
                      <span className="text-[8px] font-black text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full uppercase">
                         Active: {config.settings.claudeConfig?.modelName || DEFAULT_CLAUDE_MODEL}
                      </span>
                    </div>
                    <select
                      data-testid="claude-model"
                      className="w-full p-4 border-2 border-slate-100 rounded-2xl font-bold text-sm outline-none focus:border-amber-500 transition-all bg-white"
                      value={aiDraftClaude.modelName}
                      onChange={e => setAiDraftClaude(prev => ({ ...prev, modelName: e.target.value }))}
                    >
                      {CLAUDE_MODELS.map(m => <option key={m.id} value={m.id}>{m.label} ({m.id})</option>)}
                    </select>
                  </div>
                  <div className="pt-4 flex flex-wrap gap-3">
                    <button
                      disabled={isSavingAI}
                      data-testid="claude-save"
                      onClick={async () => {
                        setIsSavingAI(true);
                        try {
                          const saved: any = await dataService.updateSettings({ ...config.settings, claudeConfig: { apiKey: aiDraftClaude.apiKey, modelName: aiDraftClaude.modelName } });
                          const masked = saved?.claudeConfig || { apiKey: '', modelName: aiDraftClaude.modelName, hasKey: !!(aiDraftClaude.apiKey || config.settings.claudeConfig?.hasKey) };
                          onConfigUpdate({ ...config, settings: { ...config.settings, claudeConfig: masked } });
                          setAiDraftClaude(prev => ({ ...prev, apiKey: '' }));
                          setShowClaudeKey(false);
                          setMessage({ type: 'success', text: 'Claude Configuration Saved Successfully.' });
                        } catch (e: any) {
                          setMessage({ type: 'error', text: e?.message || 'Error saving to backend.' });
                        } finally {
                          setIsSavingAI(false);
                        }
                      }}
                      className={`px-8 py-3 bg-amber-600 text-white rounded-xl font-black text-[10px] uppercase shadow-lg shadow-amber-200 transition-all ${isSavingAI ? 'opacity-70 cursor-wait' : 'hover:bg-amber-700'}`}
                    >
                      {isSavingAI ? <><i className="fa-solid fa-circle-notch fa-spin mr-2"></i> Saving...</> : 'Save Configuration'}
                    </button>
                    {renderAiTest('claude', !!(aiDraftClaude.apiKey || config.settings.claudeConfig?.hasKey))}
                  </div>
                </div>
              ) : config.settings.aiProvider === 'gemini' ? (
                <div className="p-8 bg-white rounded-3xl border-2 border-indigo-100 shadow-sm space-y-6">
                  <div className="flex items-center gap-3 border-b border-indigo-50 pb-4">
                    <i className="fa-brands fa-google text-indigo-600 text-xl"></i>
                    <h4 className="text-sm font-black text-slate-700 uppercase tracking-widest">Gemini Configuration</h4>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between ml-1">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">API Key</label>
                      {(config.settings.geminiConfig?.apiKey || (config.settings.geminiConfig as any)?.apiKeySet) && (
                        <span className="text-[8px] font-black text-indigo-400 bg-indigo-50 px-2 py-0.5 rounded-full uppercase">
                           Active: •••• saved (hidden)
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type={showGeminiKey ? "text" : "password"}
                        className="w-full p-4 border-2 border-slate-100 rounded-2xl font-bold text-sm outline-none focus:border-indigo-500 transition-all pr-12"
                        value={aiDraftGemini.apiKey}
                        onChange={e => setAiDraftGemini(prev => ({ ...prev, apiKey: e.target.value.trim() }))}
                        placeholder="Enter your Gemini API Key..."
                      />
                      <button type="button" onClick={() => setShowGeminiKey(!showGeminiKey)} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-indigo-600 transition-colors">
                        <i className={`fa-solid ${showGeminiKey ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                      </button>
                    </div>
                    <p className="text-[9px] text-slate-400 font-medium ml-1">Key is stored locally in your secure configuration.</p>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between ml-1">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Model Name</label>
                      <span className="text-[8px] font-black text-indigo-400 bg-indigo-50 px-2 py-0.5 rounded-full uppercase">
                         Active: {config.settings.geminiConfig?.modelName || 'gemini-3.5-flash'}
                      </span>
                    </div>
                    <input
                      type="text"
                      className="w-full p-4 border-2 border-slate-100 rounded-2xl font-bold text-sm outline-none focus:border-indigo-500 transition-all"
                      value={aiDraftGemini.modelName}
                      onChange={e => setAiDraftGemini(prev => ({ ...prev, modelName: e.target.value }))}
                      placeholder="e.g. gemini-3.5-flash"
                    />
                  </div>
                  <div className="pt-4 flex flex-wrap gap-3">
                    <button 
                      disabled={isSavingAI}
                      onClick={async () => {
                        setIsSavingAI(true);
                        try {
                          // ERP-R37-SETTINGSLEAK: one save; afterwards the page keeps only "saved" (the typed key is cleared, never shown again)
                          const newConfig = { ...config, settings: { ...config.settings, geminiConfig: aiDraftGemini } };
                          await dataService.updateSettings(newConfig.settings);
                          const gemKeySaved = !!(aiDraftGemini.apiKey || (config.settings.geminiConfig as any)?.apiKeySet);
                          onConfigUpdate({ ...config, settings: { ...config.settings, geminiConfig: { ...aiDraftGemini, apiKey: '', apiKeySet: gemKeySaved } as any } });
                          setAiDraftGemini(prev => ({ ...prev, apiKey: '' }));
                          setShowGeminiKey(false);
                          setMessage({ type: 'success', text: 'Gemini Configuration Saved Successfully.' });
                        } catch (e) {
                          setMessage({ type: 'error', text: 'Error saving to backend.' });
                        } finally {
                          setIsSavingAI(false);
                        }
                      }}
                      className={`px-8 py-3 bg-indigo-600 text-white rounded-xl font-black text-[10px] uppercase shadow-lg shadow-indigo-200 transition-all ${isSavingAI ? 'opacity-70 cursor-wait' : 'hover:bg-indigo-700'}`}
                    >
                      {isSavingAI ? <><i className="fa-solid fa-circle-notch fa-spin mr-2"></i> Saving...</> : 'Save Configuration'}
                    </button>
                    {renderAiTest('gemini', !!(aiDraftGemini.apiKey || config.settings.geminiConfig?.apiKey || (config.settings.geminiConfig as any)?.apiKeySet))}
                  </div>
                </div>
              ) : (
                <div className="p-8 bg-white rounded-3xl border-2 border-emerald-100 shadow-sm space-y-6">
                  <div className="flex items-center gap-3 border-b border-emerald-50 pb-4">
                    <i className="fa-solid fa-bolt text-emerald-600 text-xl"></i>
                    <h4 className="text-sm font-black text-slate-700 uppercase tracking-widest">OpenAI / Compatible Configuration</h4>
                  </div>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between ml-1">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">API Key</label>
                      {config.settings.openaiConfig?.hasKey && (
                        <span className="text-[8px] font-black text-emerald-400 bg-emerald-50 px-2 py-0.5 rounded-full uppercase" data-testid="openai-key-hint">
                           Active: {config.settings.openaiConfig.keyHint || '••••'}
                        </span>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type={showOpenAIKey ? "text" : "password"}
                        className="w-full p-4 border-2 border-slate-100 rounded-2xl font-bold text-sm outline-none focus:border-emerald-500 transition-all pr-12"
                        value={aiDraftOpenAI.apiKey}
                        disabled={!isAdmin}
                        onChange={e => setAiDraftOpenAI((prev: any) => ({ ...prev, apiKey: e.target.value.trim() }))}
                        placeholder={config.settings.openaiConfig?.hasKey ? 'Saved key kept (type a new key to replace it)' : 'sk-...'}
                      />
                      <button type="button" onClick={() => setShowOpenAIKey(!showOpenAIKey)} className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-emerald-600 transition-colors">
                        <i className={`fa-solid ${showOpenAIKey ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between ml-1">
                        <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Base URL</label>
                        <span className="text-[8px] font-black text-emerald-400 bg-emerald-50 px-2 py-0.5 rounded-full uppercase truncate max-w-[100px]">
                           Active: {config.settings.openaiConfig?.baseUrl || 'N/A'}
                        </span>
                      </div>
                      <input
                        type="text"
                        className="w-full p-4 border-2 border-slate-100 rounded-2xl font-bold text-sm outline-none focus:border-emerald-500 transition-all"
                        value={aiDraftOpenAI.baseUrl}
                        onChange={e => { const v = e.target.value; setAiDraftOpenAI((prev: any) => {
                          // v1.0001241: switching the base URL to OpenRouter with an empty list shows the OpenRouter defaults
                          // (editable; stored only when the admin saves).
                          const toRouter = isOpenRouterUrl(v) && !isOpenRouterUrl(prev.baseUrl) && aiModelsOf(prev).length === 0;
                          return { ...prev, baseUrl: v, ...(toRouter ? { models: [...OPENROUTER_DEFAULT_MODELS] } : {}) };
                        }); }}
                        placeholder="https://api.openai.com/v1"
                      />
                    </div>
                  </div>
                  {/* v1.0001241 (AI integration model list): ordered list saved in the DB with the key; the order scan, the AI
                      Assistant and the price-list mapping try the models in this order, first success wins. */}
                  <div className="space-y-2" data-testid="openai-models">
                    <div className="flex items-center justify-between ml-1">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Models (tried in this order)</label>
                      <span className="text-[8px] font-black text-emerald-400 bg-emerald-50 px-2 py-0.5 rounded-full uppercase" data-testid="openai-models-source">
                        {(config.settings.openaiConfig as any)?.modelsSource === 'openrouter-default' ? 'OpenRouter defaults (not saved yet)'
                          : (config.settings.openaiConfig as any)?.modelsSource === 'legacy' ? 'Older single model (not saved yet)'
                          : `Active: ${((config.settings.openaiConfig as any)?.models || []).length} model(s)`}
                      </span>
                    </div>
                    {aiModelsOf(aiDraftOpenAI).length === 0 && (
                      <div className="p-3 rounded-xl bg-amber-50 text-amber-700 text-[11px] font-bold flex flex-wrap items-center gap-3" data-testid="openai-models-empty">
                        <span>No model in the list: the AI features cannot run until at least one model is added.</span>
                        {isOpenRouterUrl(aiDraftOpenAI.baseUrl) && (
                          <button type="button" disabled={!isAdmin} data-testid="openai-models-defaults"
                            onClick={() => setAiModels(() => [...OPENROUTER_DEFAULT_MODELS])}
                            className="px-3 py-1 rounded-lg border-2 border-amber-200 text-[10px] font-black uppercase hover:bg-amber-100 disabled:opacity-50">
                            Use OpenRouter defaults ({OPENROUTER_DEFAULT_MODELS.length})
                          </button>
                        )}
                      </div>
                    )}
                    <ol className="space-y-2">
                      {aiModelsOf(aiDraftOpenAI).map((m: string, i: number) => (
                        <li key={`${i}-${m}`} className="flex items-center gap-2" data-testid={`openai-model-row-${i}`}>
                          <span className="w-6 text-[10px] font-black text-slate-400 text-right">{i + 1}.</span>
                          <input
                            type="text"
                            disabled={!isAdmin}
                            data-testid={`openai-model-${i}`}
                            className="flex-1 p-3 border-2 border-slate-100 rounded-xl font-bold text-xs outline-none focus:border-emerald-500"
                            value={m}
                            onChange={e => { const v = e.target.value; setAiModels(list => list.map((x, k) => k === i ? v : x)); }}
                          />
                          <label className="flex items-center gap-1 text-[9px] font-black text-slate-400 uppercase" title="Model used by Test configuration">
                            <input type="radio" name="openai-test-model" data-testid={`openai-model-test-${i}`}
                              checked={(aiTestModel && aiModelsOf(aiDraftOpenAI).includes(aiTestModel) ? aiTestModel : aiModelsOf(aiDraftOpenAI)[0]) === m}
                              onChange={() => setAiTestModel(m)} /> Test
                          </label>
                          <button type="button" disabled={!isAdmin || i === 0} data-testid={`openai-model-up-${i}`} onClick={() => moveAiModel(i, -1)}
                            className="px-2 py-1 text-slate-400 hover:text-emerald-600 disabled:opacity-30" title="Move up"><i className="fa-solid fa-arrow-up"></i></button>
                          <button type="button" disabled={!isAdmin || i === aiModelsOf(aiDraftOpenAI).length - 1} data-testid={`openai-model-down-${i}`} onClick={() => moveAiModel(i, 1)}
                            className="px-2 py-1 text-slate-400 hover:text-emerald-600 disabled:opacity-30" title="Move down"><i className="fa-solid fa-arrow-down"></i></button>
                          <button type="button" disabled={!isAdmin} data-testid={`openai-model-remove-${i}`} onClick={() => setAiModels(list => list.filter((_, k) => k !== i))}
                            className="px-2 py-1 text-slate-400 hover:text-red-600 disabled:opacity-30" title="Remove"><i className="fa-solid fa-trash"></i></button>
                        </li>
                      ))}
                    </ol>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        disabled={!isAdmin}
                        data-testid="openai-model-new"
                        className="flex-1 p-3 border-2 border-slate-100 rounded-xl font-bold text-xs outline-none focus:border-emerald-500"
                        value={aiNewModel}
                        onChange={e => setAiNewModel(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addAiModel(); } }}
                        placeholder="Model name as the provider spells it (e.g. vendor/model)"
                      />
                      <button type="button" disabled={!isAdmin || !aiNewModel.trim()} data-testid="openai-model-add" onClick={addAiModel}
                        className="px-4 py-3 rounded-xl border-2 border-emerald-200 text-emerald-700 text-[10px] font-black uppercase hover:bg-emerald-50 disabled:opacity-50">
                        <i className="fa-solid fa-plus mr-1"></i> Add model
                      </button>
                    </div>
                    {!isAdmin && <p className="text-[10px] font-bold text-slate-400 ml-1">Only an admin can change the AI integration.</p>}
                    {currentUser?.sandbox && (
                      <p className="text-[10px] font-bold text-sky-600 ml-1" data-testid="openai-sandbox-note">
                        In a sandbox the OpenAI / Compatible integration (key, base URL and model list) mirrors the live settings and cannot be changed here. Change it in live mode.
                      </p>
                    )}
                  </div>
                  <div className="pt-4 flex flex-wrap gap-3">
                    <button 
                      disabled={isSavingAI}
                      onClick={async () => {
                        setIsSavingAI(true);
                        try {
                          // v1.0001241: one PUT (key, base URL, ordered model list), then the settings are read back from the
                          // server (DB) so the app uses exactly what was stored (no stale in-memory copy).
                          const models = normalizeModelList(aiModelsOf(aiDraftOpenAI));
                          const bad = aiModelsOf(aiDraftOpenAI).find((m: string) => m.trim() && !AI_MODEL_NAME_RE.test(m.trim()));
                          if (bad !== undefined) throw new Error(`The model name "${String(bad).slice(0, 60)}" has invalid characters.`);
                          const { modelsSource, hasKey, keyHint, ...draftOa } = aiDraftOpenAI;
                          // v1.0001242 (Gap C): the only save that sends the OpenAI config (key, base URL, list).
                          await dataService.updateSettings({ ...config.settings, openaiConfig: { ...draftOa, models, modelName: models[0] || '' } }, { openai: true });
                          const fresh = await dataService.getAppConfig();
                          const freshOa: any = fresh?.settings?.openaiConfig || { ...draftOa, apiKey: '', models };
                          aiOaSyncedRef.current = freshOa;
                          onConfigUpdate({ ...config, settings: { ...config.settings, openaiConfig: freshOa } });
                          setAiDraftOpenAI({ ...freshOa, apiKey: '', models: Array.isArray(freshOa.models) ? freshOa.models : [] });
                          setMessage({ type: 'success', text: `OpenAI Configuration Saved Successfully (${(freshOa.models || []).length} model(s)).` });
                        } catch (e: any) {
                          setMessage({ type: 'error', text: e?.message || 'Error saving to backend.' });
                        } finally {
                          setIsSavingAI(false);
                        }
                      }}
                      className={`px-8 py-3 bg-emerald-600 text-white rounded-xl font-black text-[10px] uppercase shadow-lg shadow-emerald-200 transition-all ${isSavingAI ? 'opacity-70 cursor-wait' : 'hover:bg-emerald-700'}`}
                    >
                      {isSavingAI ? <><i className="fa-solid fa-circle-notch fa-spin mr-2"></i> Saving...</> : 'Save Configuration'}
                    </button>
                    {renderAiTest('openai', !!(aiDraftOpenAI.apiKey || config.settings.openaiConfig?.hasKey))}
                  </div>
                </div>

              )}

              <div className="p-10 bg-slate-50 rounded-[3rem] border border-slate-200 space-y-8 animate-in slide-in-from-bottom-4">
                <div className="flex items-center gap-3 border-b border-slate-200 pb-4">
                  <i className="fa-solid fa-palette text-indigo-600"></i>
                  <h5 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Visual Analysis Settings</h5>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Chart Theme</label>
                    <select
                      className="w-full p-4 border-2 border-white rounded-2xl bg-white font-bold text-sm outline-none focus:border-indigo-500 transition-all shadow-sm"
                      value={config.settings.chartConfig?.theme || 'neutral'}
                      onChange={e => {
                        const newConfig = { ...config.settings.chartConfig, theme: e.target.value };
                        updateSetting('settings', 'chartConfig', newConfig);
                      }}
                    >
                      <option value="neutral">Neutral (Recommended)</option>
                      <option value="base">Base (Light)</option>
                      <option value="forest">Forest (Green)</option>
                      <option value="dark">Dark Mode</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Primary Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        className="w-12 h-12 p-1 bg-white border-2 border-white rounded-xl cursor-pointer shadow-sm"
                        value={config.settings.chartConfig?.primaryColor || '#6366f1'}
                        onChange={e => {
                          const newConfig = { ...config.settings.chartConfig, primaryColor: e.target.value };
                          updateSetting('settings', 'chartConfig', newConfig);
                        }}
                      />
                      <input
                        type="text"
                        className="flex-1 p-4 border-2 border-white rounded-2xl bg-white font-bold text-sm outline-none focus:border-indigo-500 transition-all shadow-sm"
                        value={config.settings.chartConfig?.primaryColor || '#6366f1'}
                        onChange={e => {
                          const newConfig = { ...config.settings.chartConfig, primaryColor: e.target.value };
                          updateSetting('settings', 'chartConfig', newConfig);
                        }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Background Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        className="w-12 h-12 p-1 bg-white border-2 border-white rounded-xl cursor-pointer shadow-sm"
                        value={config.settings.chartConfig?.backgroundColor || '#ffffff'}
                        onChange={e => {
                          const newConfig = { ...config.settings.chartConfig, backgroundColor: e.target.value };
                          updateSetting('settings', 'chartConfig', newConfig);
                        }}
                      />
                      <input
                        type="text"
                        className="flex-1 p-4 border-2 border-white rounded-2xl bg-white font-bold text-sm outline-none focus:border-indigo-500 transition-all shadow-sm"
                        value={config.settings.chartConfig?.backgroundColor || '#ffffff'}
                        onChange={e => {
                          const newConfig = { ...config.settings.chartConfig, backgroundColor: e.target.value };
                          updateSetting('settings', 'chartConfig', newConfig);
                        }}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Text Color</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        className="w-12 h-12 p-1 bg-white border-2 border-white rounded-xl cursor-pointer shadow-sm"
                        value={config.settings.chartConfig?.textColor || '#1e293b'}
                        onChange={e => {
                          const newConfig = { ...config.settings.chartConfig, textColor: e.target.value };
                          updateSetting('settings', 'chartConfig', newConfig);
                        }}
                      />
                      <input
                        type="text"
                        className="flex-1 p-4 border-2 border-white rounded-2xl bg-white font-bold text-sm outline-none focus:border-indigo-500 transition-all shadow-sm"
                        value={config.settings.chartConfig?.textColor || '#1e293b'}
                        onChange={e => {
                          const newConfig = { ...config.settings.chartConfig, textColor: e.target.value };
                          updateSetting('settings', 'chartConfig', newConfig);
                        }}
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'email' && (
            <div className="space-y-10 animate-in fade-in">
              <div className="p-6 bg-slate-900 rounded-3xl text-white flex items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 rounded-2xl bg-blue-600 flex items-center justify-center text-2xl shadow-xl shadow-blue-900/40">
                    <i className="fa-solid fa-server"></i>
                  </div>
                  <div>
                    <h4 className="text-sm font-black uppercase tracking-widest">Enterprise API Dispatcher</h4>
                    <p className="text-[10px] text-slate-400 font-medium leading-relaxed">This module issues POST requests to your secure backend relay.</p>
                  </div>
                </div>
                <div className="px-4 py-2 bg-emerald-900/30 text-emerald-400 border border-emerald-500/30 rounded-xl flex items-center gap-2 font-black text-[9px] uppercase tracking-widest">
                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></div>
                  Backend Link: Active
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-10">
                <div className="space-y-8">
                  <div className="p-6 bg-slate-50 rounded-3xl border border-slate-200 space-y-4" data-testid="relay-settings">
                    <h5 className="text-[10px] font-black text-slate-700 uppercase tracking-widest">Dispatch Credentials (Server-Side Only)</h5>
                    <div className="space-y-4">
                      <div className="grid grid-cols-3 gap-4">
                        <div className="col-span-2 space-y-1.5">
                          <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Target Host</label>
                          <input data-testid="relay-host" className="w-full p-3 border rounded-xl bg-white font-bold text-sm text-slate-700 focus:border-blue-500 outline-none" value={relayDraft.smtpServer} onChange={e => updateEmailConfig('smtpServer', e.target.value)} />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Port</label>
                          <input data-testid="relay-port" type="number" min={1} max={65535} className="w-full p-3 border rounded-xl bg-white font-bold text-sm text-slate-700 focus:border-blue-500 outline-none" value={relayDraft.smtpPort || ''} onChange={e => updateEmailConfig('smtpPort', parseInt(e.target.value) || 0)} />
                        </div>
                      </div>
                      <label className="flex items-center gap-3 text-[10px] font-black text-slate-600 uppercase tracking-widest">
                        <input data-testid="relay-ssl" type="checkbox" className="w-5 h-5 rounded border-slate-200 text-blue-600" checked={relayDraft.useSsl} onChange={e => updateEmailConfig('useSsl', e.target.checked)} />
                        Use SSL/TLS (secure connection)
                      </label>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Auth User</label>
                        <input data-testid="relay-username" className="w-full p-3 border rounded-xl bg-white font-bold text-sm text-slate-700 focus:border-blue-500 outline-none" value={relayDraft.username} onChange={e => updateEmailConfig('username', e.target.value)} />
                      </div>
                      <div className="space-y-1.5">
                        <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Auth Password</label>
                        <div className="relative">
                          <input data-testid="relay-password" type={showSmtpPassword ? 'text' : 'password'} autoComplete="new-password" className="w-full p-3 border rounded-xl bg-white font-bold text-sm text-slate-700 focus:border-blue-500 outline-none" value={relayPassword} disabled={relayRemovePassword}
                            placeholder={relayRemovePassword ? 'The saved password will be removed' : relayHasSavedPassword ? 'Leave blank to keep the saved password' : 'No password saved'}
                            onChange={e => { setRelayPassword(e.target.value); setRelayStatus(null); }} />
                          <button type="button" onClick={() => setShowSmtpPassword(!showSmtpPassword)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" title="Show or hide what you type">
                            <i className={`fa-solid ${showSmtpPassword ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                          </button>
                        </div>
                        <p data-testid="relay-password-note" className="text-[9px] font-bold text-slate-500">
                          {relayRemovePassword
                            ? 'The saved password will be removed when you save. No password will be used.'
                            : relayHasSavedPassword
                              ? 'A password is saved. It is never shown. Leave the box blank to keep it, or type a new one to replace it.'
                              : 'No password is saved.'}
                        </p>
                        {relayHasSavedPassword && (
                          <button data-testid="relay-remove-password" type="button" onClick={() => { setRelayRemovePassword(v => !v); setRelayPassword(''); setRelayStatus(null); }}
                            className="text-[9px] font-black uppercase tracking-widest text-rose-600 hover:text-rose-700">
                            <i className={`fa-solid ${relayRemovePassword ? 'fa-rotate-left' : 'fa-trash'} mr-1`}></i>{relayRemovePassword ? 'Keep the saved password' : 'Remove the saved password'}
                          </button>
                        )}
                        {relayNeedsRetype && <p data-testid="relay-retype" className="text-[9px] font-black text-rose-600">{relayRetypeText}</p>}
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5">
                          <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Sender Name</label>
                          <input data-testid="relay-sender-name" className="w-full p-3 border rounded-xl bg-white font-bold text-sm text-slate-700 focus:border-blue-500 outline-none" value={relayDraft.senderName} onChange={e => updateEmailConfig('senderName', e.target.value)} />
                        </div>
                        <div className="space-y-1.5">
                          <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Sender Address</label>
                          <input data-testid="relay-sender-email" className="w-full p-3 border rounded-xl bg-white font-bold text-sm text-slate-700 focus:border-blue-500 outline-none" value={relayDraft.senderEmail} onChange={e => updateEmailConfig('senderEmail', e.target.value)} />
                        </div>
                      </div>
                      {relayDirty && (
                        <div className="pt-2 flex flex-wrap items-center gap-3">
                          <button data-testid="relay-save" disabled={isSavingRelay || relayNeedsRetype} onClick={handleSaveRelay}
                            className={`px-8 py-3 bg-blue-600 text-white rounded-xl font-black text-[10px] uppercase shadow-lg shadow-blue-200 transition-all ${(isSavingRelay || relayNeedsRetype) ? 'opacity-50 cursor-not-allowed' : 'hover:bg-blue-700'}`}>
                            {isSavingRelay ? <><i className="fa-solid fa-circle-notch fa-spin mr-2"></i> Saving...</> : 'Save Relay Settings'}
                          </button>
                          <button data-testid="relay-discard" type="button" disabled={isSavingRelay} onClick={() => { setRelayDraft(relayFromSaved(config.settings.emailConfig)); setRelayPassword(''); setRelayRemovePassword(false); setRelayStatus(null); }}
                            className="px-6 py-3 bg-white border border-slate-200 text-slate-600 rounded-xl font-black text-[10px] uppercase hover:bg-slate-50">Discard Changes</button>
                        </div>
                      )}
                      {relayStatus && (
                        <p data-testid="relay-status" className={`text-[10px] font-black ${relayStatus.type === 'success' ? 'text-emerald-600' : 'text-rose-600'}`}>
                          <i className={`fa-solid ${relayStatus.type === 'success' ? 'fa-circle-check' : 'fa-circle-exclamation'} mr-1`}></i>{relayStatus.text}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="p-8 bg-blue-50 rounded-3xl border border-blue-100">
                    <h4 className="text-[10px] font-black text-blue-800 uppercase tracking-widest mb-4">API Execution Test</h4>
                    <div className="flex gap-2">
                      <input data-testid="relay-test-recipient" type="email" className="flex-1 p-3 border rounded-xl bg-white font-bold text-sm outline-none focus:border-blue-500" placeholder="recipient@example.com" value={testEmailRecipient} onChange={e => setTestEmailRecipient(e.target.value)} />
                      <button data-testid="relay-test" disabled={isTestingEmail || relayNeedsRetype} onClick={handleTestEmail} className="px-6 py-3 bg-blue-600 text-white rounded-xl font-black text-[10px] uppercase disabled:opacity-50">
                        {isTestingEmail ? <i className="fa-solid fa-circle-notch fa-spin"></i> : 'Send Test'}
                      </button>
                    </div>
                    <p className="text-[8px] text-blue-400 font-bold uppercase mt-4 text-center">The test uses the values on screen; with the password box blank it uses the saved password for the saved server only</p>
                  </div>
                </div>

                <div className="flex flex-col h-[500px]">
                  <div className="flex justify-between items-center mb-4 px-2">
                    <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em] flex items-center gap-2">
                      <i className="fa-solid fa-terminal"></i> Nexus API Gateway Monitor
                    </h4>
                    <button onClick={() => setSmtpLogs([])} className="text-[8px] font-black text-slate-300 hover:text-slate-600 uppercase">Clear Buffer</button>
                  </div>
                  <div className="flex-1 bg-slate-950 rounded-[2rem] border border-slate-800 p-6 font-mono text-[10px] overflow-y-auto shadow-2xl custom-scrollbar">
                    {smtpLogs.length === 0 ? (
                      <div className="h-full flex flex-col items-center justify-center text-slate-700 italic opacity-50 space-y-4">
                        <i className="fa-solid fa-network-wired text-4xl"></i>
                        <span>Awaiting Backend Request...</span>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {smtpLogs.map((l, i) => (
                          <div key={i} className="flex gap-4 group py-0.5">
                            <span className="text-slate-700 select-none opacity-40">[{l.timestamp}]</span>
                            <span className={`font-black shrink-0 ${l.type === 'tx' ? 'text-blue-500' : l.type === 'err' ? 'text-rose-500 animate-pulse' : 'text-emerald-500'}`}>
                              {l.type === 'tx' ? '>>' : '<<'}
                            </span>
                            <span className={`${l.type === 'err' ? 'text-rose-400 font-bold' : l.type === 'tx' ? 'text-blue-200' : 'text-slate-300'} break-all`}>
                              {l.text}
                            </span>
                          </div>
                        ))}
                        <div ref={logEndRef} />
                      </div>
                    )}
                  </div>
                  <div className="mt-4 p-4 bg-blue-900/10 border border-blue-500/20 rounded-2xl">
                    <p className="text-[9px] font-bold text-blue-400 leading-relaxed uppercase tracking-tight">
                      <i className="fa-solid fa-shield-check mr-1"></i> Architecture Vetted: Dispatching emails via Backend Proxy ensures the client browser never initiates raw SMTP traffic, preventing CORS/TLS blocks and securing credentials.
                    </p>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'integrations' && (
            <div className="space-y-8 animate-in fade-in">
              <div className="p-8 bg-white rounded-3xl border border-slate-200 shadow-sm space-y-6">
                <div>
                  <h4 className="text-sm font-black text-slate-700 uppercase tracking-widest flex items-center gap-2">
                    <i className="fa-solid fa-database text-slate-700"></i>
                    Storage Backend
                  </h4>
                  <p className="text-xs text-slate-500 mt-1">Choose where externally submitted files are archived after order creation.</p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <button
                    type="button"
                    onClick={() => {
                      setDriveDraftDirty(true);
                      setStorageBackendDraft('google-drive');
                    }}
                    className={`p-5 rounded-2xl border-2 text-left transition-all ${storageBackendDraft === 'google-drive' ? 'border-blue-500 bg-blue-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}
                  >
                    <div className="text-xs font-black uppercase tracking-widest text-slate-700">Google Drive</div>
                    <p className="text-xs text-slate-500 mt-2">OAuth-based upload to a Google Drive folder.</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDriveDraftDirty(true);
                      setStorageBackendDraft('local-storage');
                    }}
                    className={`p-5 rounded-2xl border-2 text-left transition-all ${storageBackendDraft === 'local-storage' ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}
                  >
                    <div className="text-xs font-black uppercase tracking-widest text-slate-700">Local Storage</div>
                    <p className="text-xs text-slate-500 mt-2">S3-compatible bucket storage such as MinIO using the fixed API and console ports.</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDriveDraftDirty(true);
                      setStorageBackendDraft('dropbox');
                    }}
                    className={`p-5 rounded-2xl border-2 text-left transition-all ${storageBackendDraft === 'dropbox' ? 'border-sky-500 bg-sky-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}
                  >
                    <div className="text-xs font-black uppercase tracking-widest text-slate-700 flex items-center gap-2">
                      <i className="fa-brands fa-dropbox text-sky-600"></i>
                      Dropbox
                    </div>
                    <p className="text-xs text-slate-500 mt-2">Cloud document storage for scanned documents, PDFs, and uploaded sheets.</p>
                  </button>
                </div>
              </div>

              {storageBackendDraft === 'google-drive' && (
              <div className="p-8 bg-white rounded-3xl border border-slate-200 shadow-sm space-y-6">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <h4 className="text-sm font-black text-slate-700 uppercase tracking-widest flex items-center gap-2">
                      <i className="fa-brands fa-google text-blue-600"></i>
                      Google Drive Archival
                    </h4>
                    <p className="text-xs text-slate-500 mt-1">Archive externally submitted files (for example customer PO PDFs) directly to Drive after order creation.</p>
                  </div>
                  <div className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border ${driveStatus?.connected ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                    {driveStatus?.connected ? 'Connected' : 'Not Connected'}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="space-y-2">
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Google Client ID</label>
                    <input
                      className="w-full p-3 border rounded-xl bg-white font-bold text-sm"
                      placeholder="e.g. 1234567890-abc.apps.googleusercontent.com"
                      value={driveDraft.clientId || ''}
                      onChange={e => {
                        setDriveDraftDirty(true);
                        setDriveDraft(prev => ({ ...prev, clientId: e.target.value }));
                      }}
                    />
                  </div>

                  <div className="space-y-2">
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Google Client Secret</label>
                    <div className="relative">
                      <input
                        type={showDriveClientSecret ? 'text' : 'password'}
                        className="w-full p-3 border rounded-xl bg-white font-bold text-sm pr-10"
                        placeholder={(config.settings.googleDriveConfig as any)?.clientSecretSet ? '•••••••••••••••• (saved; leave blank to keep)' : 'GOCSPX-...'}
                        value={driveDraft.clientSecret || ''}
                        onChange={e => {
                          setDriveDraftDirty(true);
                          setDriveDraft(prev => ({ ...prev, clientSecret: e.target.value }));
                        }}
                      />
                      <button type="button" onClick={() => setShowDriveClientSecret(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-blue-600">
                        <i className={`fa-solid ${showDriveClientSecret ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">OAuth Redirect URI (Optional Override)</label>
                    <input
                      className="w-full p-3 border rounded-xl bg-white font-bold text-sm"
                      placeholder="Leave blank to use: {origin}/api/v1/integrations/google-drive/callback"
                      value={driveDraft.redirectUri || ''}
                      onChange={e => {
                        setDriveDraftDirty(true);
                        setDriveDraft(prev => ({ ...prev, redirectUri: e.target.value }));
                      }}
                    />
                    <p className="text-[10px] text-slate-400">If blank, the system automatically builds callback URL from the current app URL.</p>
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Target Drive Folder Name</label>
                    <input
                      className="w-full p-3 border rounded-xl bg-white font-bold text-sm"
                      placeholder="e.g. External PO Archive"
                      value={driveDraft.folderName || ''}
                      onChange={e => {
                        setDriveDraftDirty(true);
                        setDriveDraft(prev => ({ ...prev, folderName: e.target.value, folderId: '' }));
                      }}
                    />
                    <p className="text-[10px] text-slate-400">If this folder exists in Drive, it is reused. Otherwise it is created automatically.</p>
                  </div>

                  <div className="space-y-3 md:col-span-2">
                    <label className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer">
                      <span className="text-xs font-black text-slate-700 uppercase tracking-wider">Enable Integration</span>
                      <input type="checkbox" checked={!!driveDraft.enabled} onChange={e => { setDriveDraftDirty(true); setDriveDraft(prev => ({ ...prev, enabled: e.target.checked })); }} />
                    </label>
                    <label className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer">
                      <span className="text-xs font-black text-slate-700 uppercase tracking-wider">Auto Upload External Submissions</span>
                      <input type="checkbox" checked={!!driveDraft.autoUploadExternalSubmissions} onChange={e => { setDriveDraftDirty(true); setDriveDraft(prev => ({ ...prev, autoUploadExternalSubmissions: e.target.checked })); }} />
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    onClick={saveGoogleDriveConfig}
                    disabled={isDriveBusy}
                    className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest text-white ${isDriveBusy ? 'bg-slate-400 cursor-wait' : 'bg-blue-600 hover:bg-blue-700'}`}
                  >
                    Save Integration Settings
                  </button>
                  <button
                    onClick={connectGoogleDrive}
                    disabled={isDriveBusy}
                    className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border ${isDriveBusy ? 'border-slate-200 text-slate-300 cursor-not-allowed' : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'}`}
                  >
                    Connect Google Account
                  </button>
                  <button
                    onClick={disconnectGoogleDrive}
                    disabled={isDriveBusy || !driveStatus?.connected}
                    className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border ${isDriveBusy || !driveStatus?.connected ? 'border-slate-200 text-slate-300 cursor-not-allowed' : 'border-rose-300 text-rose-700 hover:bg-rose-50'}`}
                  >
                    Disconnect
                  </button>
                  <button
                    onClick={refreshGoogleDriveStatus}
                    disabled={isDriveBusy}
                    className="px-4 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border border-slate-300 text-slate-600 hover:bg-slate-50"
                  >
                    Refresh Status
                  </button>
                </div>

                <div className="p-6 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                  <h5 className="text-[11px] font-black text-slate-700 uppercase tracking-widest">Google Cloud Setup Guide</h5>
                  <ol className="list-decimal pl-5 text-xs text-slate-600 space-y-1">
                    <li>Open Google Cloud Console and create/select a project.</li>
                    <li>Enable the Google Drive API for that project.</li>
                    <li>Configure OAuth Consent Screen (External or Internal) and add your admin email as a test user if needed.</li>
                    <li>Create OAuth Client ID of type Web Application.</li>
                    <li>Add your app origin in Authorized JavaScript origins.</li>
                    <li>Add callback URL in Authorized redirect URIs: <span className="font-black">{driveStatus?.callbackUrl || 'current-origin/api/v1/integrations/google-drive/callback'}</span></li>
                    <li>Copy Google Client ID and Google Client Secret into the fields above, save, then connect account.</li>
                  </ol>
                </div>
              </div>
              )}

              {storageBackendDraft === 'local-storage' && (
                <div className="p-8 bg-white rounded-3xl border border-slate-200 shadow-sm space-y-6">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h4 className="text-sm font-black text-slate-700 uppercase tracking-widest flex items-center gap-2">
                        <i className="fa-solid fa-hard-drive text-emerald-600"></i>
                        Local Storage Archive
                      </h4>
                      <p className="text-xs text-slate-500 mt-1">Connect a MinIO or compatible local storage node for archived submission files.</p>
                    </div>
                    <div className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border ${localStorageStatus?.reachable ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                      {localStorageStatus?.reachable ? 'Reachable' : 'Not Connected'}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Storage IP</label>
                      <input
                        className="w-full p-3 border rounded-xl bg-white font-bold text-sm"
                        placeholder="e.g. 10.11.11.242"
                        value={localStorageDraft.storageIp || ''}
                          onChange={e => {
                            setDriveDraftDirty(true);
                            setLocalStorageDraft(prev => ({ ...prev, storageIp: e.target.value }));
                          }}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">API Port</label>
                        <input className="w-full p-3 border rounded-xl bg-slate-50 font-bold text-sm text-slate-600" value={localStorageDraft.apiPort || 9000} readOnly />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Console Port</label>
                        <input className="w-full p-3 border rounded-xl bg-slate-50 font-bold text-sm text-slate-600" value={localStorageDraft.consolePort || 9001} readOnly />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Username / Access Key</label>
                      <input
                        className="w-full p-3 border rounded-xl bg-white font-bold text-sm"
                        value={localStorageDraft.accessKey || ''}
                        onChange={e => {
                          setDriveDraftDirty(true);
                          setLocalStorageDraft(prev => ({ ...prev, accessKey: e.target.value }));
                        }}
                      />
                    </div>

                    <div className="space-y-2">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Password / Secret Key</label>
                      <div className="relative">
                        <input
                          type={showLocalStorageSecret ? 'text' : 'password'}
                          className="w-full p-3 border rounded-xl bg-white font-bold text-sm pr-10"
                          placeholder={(config.settings.localStorageConfig as any)?.secretKeySet ? '•••••••••••••••• (saved; leave blank to keep)' : ''}
                          value={localStorageDraft.secretKey || ''}
                          onChange={e => {
                            setDriveDraftDirty(true);
                            setLocalStorageDraft(prev => ({ ...prev, secretKey: e.target.value }));
                          }}
                        />
                        <button type="button" onClick={() => setShowLocalStorageSecret(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-emerald-600">
                          <i className={`fa-solid ${showLocalStorageSecret ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2 md:col-span-2">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Bucket</label>
                      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3">
                        <select
                          className="w-full p-3 border rounded-xl bg-white font-bold text-sm"
                          value={localStorageDraft.bucketName || ''}
                          onChange={e => {
                            setDriveDraftDirty(true);
                            setLocalStorageDraft(prev => ({ ...prev, bucketName: e.target.value }));
                          }}
                        >
                          <option value="">Select existing bucket</option>
                          {(localStorageStatus?.buckets || []).map(bucket => (
                            <option key={bucket} value={bucket}>{bucket}</option>
                          ))}
                        </select>
                        <button type="button" onClick={refreshLocalStorageStatus} disabled={isDriveBusy} className="px-4 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border border-slate-300 text-slate-600 hover:bg-slate-50">Refresh Buckets</button>
                      </div>
                    </div>

                    <div className="space-y-2 md:col-span-2">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Create New Bucket</label>
                      <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3">
                        <input
                          className="w-full p-3 border rounded-xl bg-white font-bold text-sm"
                          placeholder="Enter new bucket name"
                          value={newBucketName}
                          onChange={e => {
                            setDriveDraftDirty(true);
                            setNewBucketName(e.target.value);
                          }}
                        />
                        <button type="button" onClick={handleCreateBucket} disabled={isDriveBusy} className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest text-white ${isDriveBusy ? 'bg-slate-400 cursor-wait' : 'bg-emerald-600 hover:bg-emerald-700'}`}>Create Bucket</button>
                      </div>
                      <p className="text-[10px] text-slate-400">Use an existing bucket if available, or create one here when the list is empty.</p>
                    </div>

                    <div className="space-y-3 md:col-span-2">
                      <label className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer">
                        <span className="text-xs font-black text-slate-700 uppercase tracking-wider">Enable Integration</span>
                        <input type="checkbox" checked={!!localStorageDraft.enabled} onChange={e => { setDriveDraftDirty(true); setLocalStorageDraft(prev => ({ ...prev, enabled: e.target.checked })); }} />
                      </label>
                      <label className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer">
                        <span className="text-xs font-black text-slate-700 uppercase tracking-wider">Auto Upload External Submissions</span>
                        <input type="checkbox" checked={!!localStorageDraft.autoUploadExternalSubmissions} onChange={e => { setDriveDraftDirty(true); setLocalStorageDraft(prev => ({ ...prev, autoUploadExternalSubmissions: e.target.checked })); }} />
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      onClick={saveLocalStorageConfig}
                      disabled={isDriveBusy}
                      className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest text-white ${isDriveBusy ? 'bg-slate-400 cursor-wait' : 'bg-emerald-600 hover:bg-emerald-700'}`}
                    >
                      Save Local Storage Settings
                    </button>
                    <button
                      type="button"
                      onClick={refreshLocalStorageStatus}
                      disabled={isDriveBusy}
                      className="px-4 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border border-slate-300 text-slate-600 hover:bg-slate-50"
                    >
                      Refresh Status
                    </button>
                  </div>
                </div>
              )}

              {storageBackendDraft === 'dropbox' && (
                <div className="p-8 bg-white rounded-3xl border border-slate-200 shadow-sm space-y-6">
                  <div className="flex items-center justify-between gap-4">
                    <div>
                      <h4 className="text-sm font-black text-slate-700 uppercase tracking-widest flex items-center gap-2">
                        <i className="fa-brands fa-dropbox text-sky-600"></i>
                        Dropbox Document Storage
                      </h4>
                      <p className="text-xs text-slate-500 mt-1">
                        Store and serve all documents (scanned files, PDFs, cost sheets, supplier receipts, e-invoices, and WHT certificates) via Dropbox cloud storage.
                      </p>
                    </div>
                    <div className={`px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border ${dropboxStatus?.connected ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
                      {dropboxStatus?.connected ? `Connected: ${dropboxStatus.connectedAccount || 'Yes'}` : 'Not Connected'}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-2">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Dropbox App Key</label>
                      <input
                        className="w-full p-3 border rounded-xl bg-white font-bold text-sm"
                        placeholder="e.g. abc123def456ghi"
                        value={dropboxDraft.appKey || ''}
                        onChange={e => {
                          setDriveDraftDirty(true);
                          setDropboxDraft(prev => ({ ...prev, appKey: e.target.value }));
                        }}
                      />
                      <p className="text-[10px] text-slate-400">Found in your Dropbox App Console under Settings &gt; "App key".</p>
                    </div>

                    <div className="space-y-2">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Dropbox App Secret</label>
                      <div className="relative">
                        <input
                          type={showDropboxSecret ? 'text' : 'password'}
                          className="w-full p-3 border rounded-xl bg-white font-bold text-sm pr-10"
                          placeholder={dropboxStatus?.appSecretConfigured ? '•••••••••••••••• (Encrypted in DB)' : 'App secret from Dropbox'}
                          value={dropboxDraft.appSecret || ''}
                          onChange={e => {
                            setDriveDraftDirty(true);
                            setDropboxDraft(prev => ({ ...prev, appSecret: e.target.value }));
                          }}
                        />
                        <button type="button" onClick={() => setShowDropboxSecret(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-sky-600">
                          <i className={`fa-solid ${showDropboxSecret ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-400">Found in your Dropbox App Console under Settings &gt; "App secret".</p>
                    </div>

                    <div className="space-y-2 md:col-span-2">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Dropbox Refresh Token</label>
                      <div className="relative">
                        <input
                          type={showDropboxRefreshToken ? 'text' : 'password'}
                          className="w-full p-3 border rounded-xl bg-white font-bold text-sm pr-10"
                          placeholder={dropboxStatus?.refreshTokenConfigured ? '•••••••••••••••• (Encrypted in DB)' : 'Paste existing refresh token OR click Connect with Dropbox'}
                          value={dropboxDraft.refreshToken || ''}
                          onChange={e => {
                            setDriveDraftDirty(true);
                            setDropboxDraft(prev => ({ ...prev, refreshToken: e.target.value }));
                          }}
                        />
                        <button type="button" onClick={() => setShowDropboxRefreshToken(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-sky-600">
                          <i className={`fa-solid ${showDropboxRefreshToken ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                        </button>
                      </div>
                      <p className="text-[10px] text-slate-400">
                        Can be pasted directly, or automatically generated by clicking <strong>Connect with Dropbox (OAuth)</strong> below.
                      </p>
                    </div>

                    <div className="space-y-2 md:col-span-2">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Target Folder Path in Dropbox</label>
                      <input
                        className="w-full p-3 border rounded-xl bg-white font-bold text-sm"
                        placeholder="e.g. /NexusERP_Uploads"
                        value={dropboxDraft.folderPath || ''}
                        onChange={e => {
                          setDriveDraftDirty(true);
                          setDropboxDraft(prev => ({ ...prev, folderPath: e.target.value }));
                        }}
                      />
                      <p className="text-[10px] text-slate-400">Folder in Dropbox where uploaded documents and scans will be stored (e.g. /NexusERP_Uploads).</p>
                    </div>

                    <div className="space-y-3 md:col-span-2">
                      {/* v1.0001201: in strict mode (Render) uploads are stored only in Dropbox; the switch cannot turn it off. */}
                      <label className={`flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200 ${dropboxStatus?.strict ? 'cursor-not-allowed' : 'cursor-pointer'}`} title={dropboxStatus?.strict ? 'Strict mode: uploaded files are stored only in Dropbox; an upload is refused when Dropbox does not accept it.' : undefined}>
                        <span className="text-xs font-black text-slate-700 uppercase tracking-wider">
                          Enable Dropbox Integration
                          {dropboxStatus?.strict && <span className="ml-2 px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 text-[9px] font-black normal-case tracking-normal">forced on (strict)</span>}
                        </span>
                        <input
                          type="checkbox"
                          checked={!!dropboxDraft.enabled || !!dropboxStatus?.strict}
                          disabled={!!dropboxStatus?.strict}
                          onChange={e => {
                            if (dropboxStatus?.strict) return;
                            setDriveDraftDirty(true);
                            setDropboxDraft(prev => ({ ...prev, enabled: e.target.checked }));
                          }}
                        />
                      </label>
                      <label className="flex items-center justify-between p-3 bg-slate-50 rounded-xl border border-slate-200 cursor-pointer">
                        <span className="text-xs font-black text-slate-700 uppercase tracking-wider">Auto-Upload External Submissions</span>
                        <input
                          type="checkbox"
                          checked={!!dropboxDraft.autoUploadExternalSubmissions}
                          onChange={e => {
                            setDriveDraftDirty(true);
                            setDropboxDraft(prev => ({ ...prev, autoUploadExternalSubmissions: e.target.checked }));
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      onClick={saveDropboxConfig}
                      disabled={isDropboxBusy}
                      className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest text-white ${isDropboxBusy ? 'bg-slate-400 cursor-wait' : 'bg-sky-600 hover:bg-sky-700'}`}
                    >
                      Save Integration Settings
                    </button>
                    <button
                      onClick={handleTestDropbox}
                      disabled={isDropboxBusy || (!dropboxDraft.refreshToken && !dropboxStatus?.refreshTokenConfigured)}
                      className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border ${isDropboxBusy || (!dropboxDraft.refreshToken && !dropboxStatus?.refreshTokenConfigured) ? 'border-slate-200 text-slate-300 cursor-not-allowed' : 'border-indigo-300 text-indigo-700 hover:bg-indigo-50'}`}
                    >
                      Test Connection
                    </button>
                    <button
                      onClick={connectDropbox}
                      disabled={isDropboxBusy || !dropboxDraft.appKey}
                      className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border ${isDropboxBusy || !dropboxDraft.appKey ? 'border-slate-200 text-slate-300 cursor-not-allowed' : 'border-emerald-300 text-emerald-700 hover:bg-emerald-50'}`}
                    >
                      Connect with Dropbox (OAuth)
                    </button>
                    <button
                      onClick={disconnectDropbox}
                      disabled={isDropboxBusy || !dropboxStatus?.connected}
                      className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border ${isDropboxBusy || !dropboxStatus?.connected ? 'border-slate-200 text-slate-300 cursor-not-allowed' : 'border-rose-300 text-rose-700 hover:bg-rose-50'}`}
                    >
                      Disconnect
                    </button>
                    <button
                      onClick={handleSyncAllToDropbox}
                      disabled={isDropboxBusy || !dropboxStatus?.connected}
                      className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border ${isDropboxBusy || !dropboxStatus?.connected ? 'border-slate-200 text-slate-300 cursor-not-allowed' : 'border-sky-400 text-sky-700 hover:bg-sky-50'}`}
                      title="Upload all existing local documents, PDFs, and cost sheets to Dropbox"
                    >
                      <i className="fa-solid fa-cloud-arrow-up mr-1.5"></i>
                      Sync All Existing Documents
                    </button>
                    <button
                      onClick={refreshDropboxStatus}
                      disabled={isDropboxBusy}
                      className="px-4 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest border border-slate-300 text-slate-600 hover:bg-slate-50"
                    >
                      Refresh Status
                    </button>
                  </div>

                  <div className="p-6 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                    <h5 className="text-[11px] font-black text-slate-700 uppercase tracking-widest flex items-center gap-2">
                      <i className="fa-brands fa-dropbox text-sky-600"></i>
                      Dropbox Developer Console Setup Guide
                    </h5>
                    <ol className="list-decimal pl-5 text-xs text-slate-600 space-y-2">
                      <li>
                        Go to <a href="https://www.dropbox.com/developers/apps" target="_blank" rel="noreferrer" className="text-sky-600 underline font-bold">Dropbox App Console</a> and click <strong>Create app</strong>.
                      </li>
                      <li>
                        Choose <strong>Scoped access</strong> and <strong>Full Dropbox</strong> access. Name your app (e.g. <code>NexusERP-Storage</code>).
                      </li>
                      <li>
                        Under the <strong>Permissions</strong> tab, check and enable the following scopes:
                        <ul className="list-disc pl-5 mt-1 font-mono text-[11px] text-slate-700">
                          <li>files.content.write</li>
                          <li>files.content.read</li>
                          <li>files.metadata.read</li>
                          <li>account_info.read</li>
                        </ul>
                        Click <strong>Submit</strong> at the bottom of the Permissions tab.
                      </li>
                      <li>
                        Under the <strong>Settings</strong> tab:
                        <ul className="list-disc pl-5 mt-1 text-[11px] text-slate-600 space-y-1">
                          <li>Copy <strong>App key</strong> and paste it into the <em>Dropbox App Key</em> field above.</li>
                          <li>Click <strong>Show</strong> on <strong>App secret</strong>, copy it, and paste it into the <em>Dropbox App Secret</em> field above.</li>
                          <li>In <strong>Redirect URIs</strong>, add your published Render app callback URL: <code className="bg-slate-200 px-1 py-0.5 rounded font-bold text-slate-800">{dropboxStatus?.callbackUrl || 'https://<your-render-app>.onrender.com/api/v1/integrations/dropbox/callback'}</code></li>
                        </ul>
                      </li>
                      <li>
                        Save your settings above, then click <strong>Connect with Dropbox (OAuth)</strong> to authorize and link your account automatically, or paste a pre-generated Refresh Token into the field.
                      </li>
                    </ol>
                  </div>
                </div>
              )}
              
              <div className="p-8 bg-slate-50 border border-slate-200 rounded-3xl mt-8 space-y-6 relative overflow-hidden">
                <div className="absolute top-0 right-0 p-8 text-slate-100"><i className="fa-solid fa-database text-9xl"></i></div>
                <div className="relative z-10 flex items-center gap-4 border-b border-slate-200 pb-4">
                  <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-600 flex items-center justify-center text-lg"><i className="fa-solid fa-cloud"></i></div>
                  <div>
                    <h5 className="font-black text-slate-800 text-sm tracking-widest uppercase">Turso Cloud Database Sync</h5>
                    <p className="text-[10px] text-slate-500 font-medium">Continuously sync your local flat-file database with a remote SQLite database for serverless persistence.</p>
                  </div>
                </div>
                
                <div className="relative z-10 space-y-4 max-w-2xl">
                  {tursoStatus && (
                    <div className={`p-4 rounded-2xl border text-xs flex items-center justify-between ${
                      tursoStatus.connected 
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800' 
                        : 'bg-amber-50 border-amber-200 text-amber-800'
                    }`}>
                      <div className="flex items-center gap-3">
                        <i className={`fa-solid ${tursoStatus.connected ? 'fa-circle-check text-emerald-600' : 'fa-circle-exclamation text-amber-600'} text-base`}></i>
                        <div>
                          <p className="font-bold">{tursoStatus.connected ? 'Connected to Turso Cloud' : 'Not Connected'}</p>
                          <p className="text-[10px] opacity-80">
                            {tursoStatus.connected 
                              ? `${tursoStatus.databaseUrl} (${tursoStatus.syncedStatesCount || 0} system states in cloud)`
                              : (tursoStatus.error || 'Please verify URL and Auth Token')}
                          </p>
                        </div>
                      </div>
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wider ${
                        tursoStatus.connected ? 'bg-emerald-200/60 text-emerald-900' : 'bg-amber-200/60 text-amber-900'
                      }`}>
                        {tursoStatus.connected ? 'Active Sync' : 'Offline'}
                      </span>
                    </div>
                  )}

                  {/* v1.0001201: in strict mode (Render) the server keeps Turso on; the switch cannot turn it off. */}
                  <label className={`flex items-center justify-between p-3 bg-white rounded-xl border border-slate-200 ${tursoStatus?.strict ? 'cursor-not-allowed' : 'cursor-pointer'}`} title={tursoStatus?.strict ? 'Strict mode: the server always uses Turso as its database; there is no local fallback.' : undefined}>
                    <span className="text-xs font-black text-slate-700 uppercase tracking-wider">
                      Enable Turso Sync
                      {tursoStatus?.strict && <span className="ml-2 px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[9px] font-black normal-case tracking-normal">forced on (strict)</span>}
                    </span>
                    <input type="checkbox" checked={useTurso || !!tursoStatus?.strict} disabled={!!tursoStatus?.strict} onChange={e => { if (!tursoStatus?.strict) setUseTurso(e.target.checked); }} />
                  </label>
                  
                  {(useTurso || !!tursoStatus?.strict) && (
                    <>
                      <div className="space-y-2">
                        <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Turso Database URL</label>
                        <input
                          type="text"
                          value={tursoUrl}
                          onChange={e => setTursoUrl(e.target.value)}
                          placeholder="libsql://your-db-url.turso.io"
                          className="w-full p-3 border rounded-xl bg-white font-bold text-sm"
                        />
                      </div>
                      <div className="space-y-2">
                        <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Auth Token</label>
                        <div className="relative">
                          <input
                            type={showTursoToken ? 'text' : 'password'}
                            value={tursoAuthToken}
                            onChange={e => setTursoAuthToken(e.target.value)}
                            placeholder={(config.settings.tursoAuthToken || (config.settings as any).tursoAuthTokenSet) ? '•••••••••••••••• (Encrypted in DB)' : 'Paste Turso auth token (ey...)'}
                            className="w-full p-3 border rounded-xl bg-white font-bold text-sm pr-10"
                          />
                          <button
                            type="button"
                            onClick={() => setShowTursoToken(v => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-purple-600"
                          >
                            <i className={`fa-solid ${showTursoToken ? 'fa-eye-slash' : 'fa-eye'}`}></i>
                          </button>
                        </div>
                        <p className="text-[10px] text-slate-400">Database auth token is automatically encrypted with AES-256-CBC at rest and in backups.</p>
                      </div>
                    </>
                  )}
                  
                  <div className="pt-2 flex items-center gap-3">
                    <button
                      onClick={saveTursoConfig}
                      disabled={isTursoBusy}
                      className={`px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest text-white ${isTursoBusy ? 'bg-slate-400 cursor-wait' : 'bg-purple-600 hover:bg-purple-700'}`}
                    >
                      Save Turso Settings
                    </button>
                    <button
                      type="button"
                      onClick={testTursoConfig}
                      disabled={isTursoBusy}
                      className="px-6 py-3 rounded-xl text-[10px] font-black uppercase tracking-widest bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300"
                    >
                      {isTursoBusy ? 'Testing...' : 'Test Connection'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'thresholds' && (
            <div className="space-y-10 animate-in fade-in">
              <div className="p-8 bg-blue-900 rounded-[2.5rem] text-white flex items-center justify-between gap-6 shadow-2xl shadow-blue-900/30">
                <div className="flex items-center gap-6">
                  <div className="w-16 h-16 rounded-3xl bg-white/10 flex items-center justify-center text-3xl">
                    <i className="fa-solid fa-radar"></i>
                  </div>
                  <div>
                    <h4 className="text-lg font-black uppercase tracking-tight">Manual Threshold Sweep</h4>
                    <p className="text-xs text-blue-200 font-medium opacity-80">Force a system-wide audit of all orders and components against defined compliance rules.</p>
                  </div>
                </div>
                <button
                  disabled={!isAdmin || isAuditing}
                  onClick={handleForceSweep}
                  className={`px-10 py-5 rounded-2xl font-black text-xs uppercase tracking-widest transition-all ${!isAdmin ? 'bg-white/5 text-white/20 cursor-not-allowed border border-white/5' :
                    isAuditing ? 'bg-amber-500 text-white animate-pulse' : 'bg-white text-blue-900 hover:scale-105 active:scale-95 shadow-xl'
                    }`}
                >
                  {isAuditing ? (
                    <>
                      <i className="fa-solid fa-circle-notch fa-spin mr-2"></i>
                      {auditProgress.total > 0 ? `Scanning ${auditProgress.current}/${auditProgress.total}` : 'Scanning...'}
                    </>
                  ) : 'Execute Global Audit'}
                </button>
              </div>

              {(isAuditing || auditLogs.length > 0) && (
                <div className="space-y-3 animate-in fade-in slide-in-from-top-4 duration-500">
                  <div className="flex items-center justify-between px-2">
                    <div className="flex items-center gap-2">
                      <div className={`w-2 h-2 rounded-full ${isAuditing ? 'bg-amber-500 animate-ping' : 'bg-slate-300'}`}></div>
                      <span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">Live Audit Monitor</span>
                    </div>
                    {isAuditing && <span className="text-[9px] font-medium text-slate-400">DO NOT CLOSE TAB - Network relay in progress</span>}
                  </div>
                  <div
                    ref={auditLogRef}
                    className="bg-slate-900 rounded-3xl p-6 h-64 overflow-y-auto font-mono text-[10px] border border-slate-800 shadow-inner scroll-smooth"
                  >
                    <div className="space-y-1.5">
                      {auditLogs.map((log, idx) => {
                        const colors: Record<string, string> = {
                          info: 'text-slate-400',
                          alert: 'text-amber-400 font-bold',
                          error: 'text-rose-400 font-bold',
                          success: 'text-emerald-400 font-bold'
                        };
                        return (
                          <div key={idx} className="flex gap-4 border-b border-white/5 pb-1">
                            <span className="text-white/20 shrink-0">[{log.timestamp}]</span>
                            <span className={colors[log.type]}>{log.text}</span>
                          </div>
                        );
                      })}
                      {isAuditing && (
                        <div className="flex gap-2 items-center text-blue-400 mt-2">
                          <i className="fa-solid fa-ellipsis fa-fade"></i>
                          <span className="italic">Awaiting backend delegate response...</span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-6">
                <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                  <i className="fa-solid fa-bell text-blue-500"></i>
                  <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Order Acquisition Alerts</h3>
                </div>
                <div className="p-6 bg-blue-50/50 rounded-3xl border border-blue-100 flex flex-col md:flex-row md:items-center justify-between gap-6">
                  <div className="space-y-1">
                    <h4 className="text-sm font-black text-blue-900 uppercase">New Order Notifications</h4>
                    <p className="text-[10px] text-blue-700 font-medium">Notify specific groups immediately when a new PO is logged.</p>
                  </div>
                  <div className="flex items-center gap-6">
                    <div className="flex flex-wrap gap-1 max-w-xs">
                      {groups.map(g => (
                        <button
                          key={g.id}
                          onClick={() => toggleNewOrderGroup(g.id)}
                          className={`px-3 py-1.5 rounded-xl text-[8px] font-black uppercase transition-all border ${config.settings.newOrderAlertGroupIds?.includes(g.id)
                            ? 'bg-blue-600 border-blue-600 text-white shadow-md'
                            : 'bg-white border-blue-200 text-blue-400 hover:border-blue-300'
                            }`}
                        >
                          {g.name}
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={() => updateSetting('settings', 'enableNewOrderAlerts', !config.settings.enableNewOrderAlerts)}
                      className={`relative w-14 h-8 rounded-full transition-colors duration-300 ${config.settings.enableNewOrderAlerts ? 'bg-blue-600' : 'bg-slate-300'}`}
                    >
                      <div className={`absolute top-1.5 w-5 h-5 bg-white rounded-full transition-all duration-300 ${config.settings.enableNewOrderAlerts ? 'left-8 shadow-sm' : 'left-1'}`}></div>
                    </button>
                  </div>
                </div>

                <div className="p-6 bg-rose-50/50 rounded-3xl border border-rose-100 flex flex-col md:flex-row md:items-center justify-between gap-6">
                  <div className="space-y-1">
                    <h4 className="text-sm font-black text-rose-900 uppercase">Rollback Notifications</h4>
                    <p className="text-[10px] text-rose-700 font-medium">Notify specific groups when an order is rolled back to Registry.</p>
                  </div>
                  <div className="flex items-center gap-6">
                    <div className="flex flex-wrap gap-1 max-w-xs">
                      {groups.map(g => (
                        <button
                          key={g.id}
                          onClick={() => toggleRollbackGroup(g.id)}
                          className={`px-3 py-1.5 rounded-xl text-[8px] font-black uppercase transition-all border ${config.settings.rollbackAlertGroupIds?.includes(g.id)
                            ? 'bg-rose-600 border-rose-600 text-white shadow-md'
                            : 'bg-white border-rose-200 text-rose-400 hover:border-rose-300'
                            }`}
                        >
                          {g.name}
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={() => updateSetting('settings', 'enableRollbackAlerts', !config.settings.enableRollbackAlerts)}
                      className={`relative w-14 h-8 rounded-full transition-colors duration-300 ${config.settings.enableRollbackAlerts ? 'bg-rose-600' : 'bg-slate-300'}`}
                    >
                      <div className={`absolute top-1.5 w-5 h-5 bg-white rounded-full transition-all duration-300 ${config.settings.enableRollbackAlerts ? 'left-8 shadow-sm' : 'left-1'}`}></div>
                    </button>
                  </div>
                </div>

                <div className="p-6 bg-amber-50/50 rounded-3xl border border-amber-100 flex flex-col md:flex-row md:items-center justify-between gap-6">
                  <div className="space-y-1">
                    <h4 className="text-sm font-black text-amber-900 uppercase">Delivery Deadline Alerts</h4>
                    <p className="text-[10px] text-amber-700 font-medium">Notify specific groups when an order approaches or passes its defined Target Delivery Date.</p>
                  </div>
                  <div className="flex items-center gap-6">
                    <div className="flex flex-wrap gap-1 max-w-xs">
                      {groups.map(g => (
                        <button
                          key={g.id}
                          onClick={() => toggleDeliveryGroup(g.id)}
                          className={`px-3 py-1.5 rounded-xl text-[8px] font-black uppercase transition-all border ${config.settings.deliveryAlertGroupIds?.includes(g.id)
                            ? 'bg-amber-600 border-amber-600 text-white shadow-md'
                            : 'bg-white border-amber-200 text-amber-400 hover:border-amber-300'
                            }`}
                        >
                          {g.name}
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={() => updateSetting('settings', 'enableDeliveryAlerts', !config.settings.enableDeliveryAlerts)}
                      className={`relative w-14 h-8 rounded-full transition-colors duration-300 ${config.settings.enableDeliveryAlerts ? 'bg-amber-600' : 'bg-slate-300'}`}
                    >
                      <div className={`absolute top-1.5 w-5 h-5 bg-white rounded-full transition-all duration-300 ${config.settings.enableDeliveryAlerts ? 'left-8 shadow-sm' : 'left-1'}`}></div>
                    </button>
                  </div>
                </div>
                {/* R49 (ERP-DELIVERY-OVERRIDE): the inventory keeper may deliver to the customer under the finance delegation (Inventory >
                    Product Hub: deliver from stock; Reception: receive and deliver in one step). On when not stored; off hides both buttons and
                    the server refuses both actions. */}
                <div data-testid="r49-setting" className="p-6 bg-violet-50/50 rounded-3xl border border-violet-100 flex flex-col md:flex-row md:items-center justify-between gap-6">
                  <div className="space-y-1">
                    <h4 className="text-sm font-black text-violet-900 uppercase">{language === 'ar' ? 'تسليم أمين المخزن (بتفويض المالية)' : 'Inventory Keeper Delivery (Finance Delegated)'}</h4>
                    <p className="text-[10px] text-violet-700 font-medium">{language === 'ar' ? 'يسمح لأمين المخزن بتسليم البضاعة المستلمة للعميل دون انتظار اعتماد المالية، وبالاستلام والتسليم في خطوة واحدة، مع إذن تسليم للتوقيع.' : 'Lets the inventory keeper deliver received goods to the customer without waiting for the finance approval, and receive and deliver in one step, with a delivery note to sign.'}</p>
                  </div>
                  <button
                    data-testid="r49-setting-toggle"
                    onClick={() => updateSetting('settings', 'inventoryDeliveryOverrideEnabled', (config.settings as any).inventoryDeliveryOverrideEnabled === false)}
                    className={`relative w-14 h-8 rounded-full transition-colors duration-300 ${(config.settings as any).inventoryDeliveryOverrideEnabled !== false ? 'bg-violet-600' : 'bg-slate-300'}`}
                  >
                    <div className={`absolute top-1.5 w-5 h-5 bg-white rounded-full transition-all duration-300 ${(config.settings as any).inventoryDeliveryOverrideEnabled !== false ? 'left-8 shadow-sm' : 'left-1'}`}></div>
                  </button>
                </div>
                {/* R50: admin switches of the opening balances. Shown = default (not stored). Hidden: the tab is not shown to anyone and the
                    server refuses its writes; stored openings stay and keep counting. Closed: the inventory opening balance is read only. */}
                <div data-testid="r50-settings" className="p-6 bg-teal-50/50 rounded-3xl border border-teal-100 space-y-4">
                  <div className="space-y-1">
                    <h4 className="text-sm font-black text-teal-900 uppercase">{language === 'ar' ? 'الأرصدة الافتتاحية' : 'Opening Balances'}</h4>
                    <p className="text-[10px] text-teal-700 font-medium">{language === 'ar' ? 'بعد إدخال الأرصدة الافتتاحية يمكن للمسؤول إخفاء تبويباتها؛ تبقى البيانات المحفوظة كما هي وتظل محسوبة في التقارير، ويمكن إظهارها لاحقًا.' : 'After the opening balances are entered the admin can hide their tabs; saved openings stay and keep counting in the reports, and a tab can be shown again later.'}</p>
                  </div>
                  {([
                    ['showFinanceOpeningTab', language === 'ar' ? 'إظهار تبويب الأرصدة الافتتاحية للمالية' : 'Show finance opening balance tab', true],
                    ['showInventoryOpeningTab', language === 'ar' ? 'إظهار تبويب الرصيد الافتتاحي للمخزون' : 'Show inventory opening balance tab', true],
                    ['inventoryOpeningClosed', language === 'ar' ? 'إغلاق الرصيد الافتتاحي للمخزون (للقراءة فقط)' : 'Close the inventory opening balance (read only)', false],
                  ] as [string, string, boolean][]).map(([key, text, def]) => {
                    const v = (config.settings as any)[key];
                    const onNow = v === undefined ? def : v === true;
                    return (
                      <div key={key} className="flex items-center justify-between gap-6">
                        <span className="text-xs font-bold text-teal-900">{text}</span>
                        <button
                          data-testid={`r50-setting-${key}`}
                          aria-pressed={onNow}
                          onClick={() => updateSetting('settings', key, !onNow)}
                          className={`relative w-14 h-8 rounded-full transition-colors duration-300 shrink-0 ${onNow ? 'bg-teal-600' : 'bg-slate-300'}`}
                        >
                          <div className={`absolute top-1.5 w-5 h-5 bg-white rounded-full transition-all duration-300 ${onNow ? 'left-8 shadow-sm' : 'left-1'}`}></div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-6">
                <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                  <i className="fa-solid fa-shield-halved text-blue-500"></i>
                  <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Global Compliance & Audit</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <ThresholdInput label="Delivery Warning (Days)" configKey="deliveryWarningDays" helpText="Orders ending within this many days of the Target Delivery Date trigger a Warning state / notification. Past this limit triggers a Deadline Passed alert." />
                  <ThresholdInput label="Min Margin %" configKey="minimumMarginPct" helpText="Orders with margin % below this value will be flagged as NEGATIVE_MARGIN and an alert will be sent to the assigned groups." />
                  <ThresholdInput label="Logging Delay Threshold (Days)" configKey="loggingDelayThresholdDays" helpText="If the gap between PO date and the data entry date exceeds this many days, a compliance violation alert is triggered." />
                  <ThresholdInput label="Default Payment SLA (d)" configKey="defaultPaymentSlaDays" helpText="Days after invoicing/delivery before a payment overdue alert is sent. Per-order SLA overrides this default." />
                  <ThresholdInput label="Gov. E-Invoice SLA (h)" configKey="govEInvoiceLimitHrs" helpText="Max hours after a Gov. E-Invoice is requested before it is flagged as overdue." />
                </div>
              </div>

              <div className="space-y-6">
                <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                  <i className="fa-solid fa-clipboard-check text-blue-500"></i>
                  <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Pre-Production Thresholds</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <ThresholdInput label="Order Draft Window (h)" configKey="orderEditTimeLimitHrs" helpText="Max hours an order can stay in LOGGED status before an alert is sent. The editorial team should finalize the order within this window." />
                  <ThresholdInput label="Tech Review Limit (h)" configKey="technicalReviewLimitHrs" helpText="Max hours an order can remain in TECHNICAL_REVIEW status before an overdue alert is triggered." />
                  <ThresholdInput label="Pending Offer Limit (h)" configKey="pendingOfferLimitHrs" helpText="Max hours an order can stay in NEGATIVE_MARGIN / IN_HOLD / WAITING_SUPPLIERS status before an alert is triggered." />
                  <ThresholdInput label="RFP Response Window (h)" configKey="rfpSentLimitHrs" helpText="Max hours a component can stay in RFP_SENT status (awaiting supplier quotes) before an alert is triggered. This is a component-level procurement threshold." />
                </div>
              </div>

              <div className="space-y-6">
                <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                  <i className="fa-solid fa-industry text-blue-500"></i>
                  <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Manufacturing & Procurement</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <ThresholdInput label="Award Review (h)" configKey="awardedLimitHrs" helpText="Max hours a component can stay in AWARDED status (supplier selected, PO pending). Procurement must issue the order before this limit." />
                  <ThresholdInput label="Issue PO Window (h)" configKey="issuePoLimitHrs" helpText="Reserved for future use. Will define the maximum time to issue a purchase order after component award." />
                  <ThresholdInput label="Supplier Fulfillment (h)" configKey="orderedLimitHrs" helpText="Max hours a component can remain in ORDERED status (PO sent to supplier, awaiting parts delivery). Component-level procurement threshold." />
                  <ThresholdInput label="Waiting Factory (h)" configKey="waitingFactoryLimitHrs" helpText="Max hours an order can stay in WAITING_FACTORY status before an alert is triggered. All components received, awaiting manufacturing start." />
                  <ThresholdInput label="Manufacturing Run (h)" configKey="mfgFinishLimitHrs" helpText="Max hours an order can remain in MANUFACTURING or MANUFACTURING_COMPLETED status before an alert is triggered." />
                </div>
              </div>

              <div className="space-y-6">
                <div className="flex items-center gap-3 border-b border-slate-100 pb-3">
                  <i className="fa-solid fa-truck-fast text-blue-500"></i>
                  <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Logistics & Post-Ops</h3>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                  <ThresholdInput label="Transit to Hub (h)" configKey="transitToHubLimitHrs" helpText="Max hours an order can stay in TRANSITION_TO_STOCK status before an alert. Products are in transit to the product hub." />
                  <ThresholdInput label="Hub Processing (h)" configKey="productHubLimitHrs" helpText="Max hours an order can remain in IN_PRODUCT_HUB status. Products are at the hub awaiting invoice or dispatch." />
                  <ThresholdInput label="Invoice Generation (h)" configKey="invoicedLimitHrs" helpText="Max hours an order can stay in ISSUE_INVOICE status before an alert. Finance should generate the invoice within this window." />
                  <ThresholdInput label="Hub Release Sync (h)" configKey="hubReleasedLimitHrs" helpText="Max hours an order can remain in INVOICED or HUB_RELEASED status before alert. Awaiting hub release or delivery scheduling." />
                  <ThresholdInput label="Delivery Transit (h)" configKey="deliveryLimitHrs" helpText="Max hours an order can stay in DELIVERY status before an alert. Products are in transit to the customer." />
                  <ThresholdInput label="Post-Delivery Archiving (h)" configKey="deliveredLimitHrs" helpText="Max hours an order can stay in DELIVERED status before an alert. Order should be archived or payment confirmed." />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'groups' && (
            <div className="space-y-6 animate-in fade-in">
              <div className="flex justify-between items-center">
                <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Organizational Units</h3>
                {!editingGroup && <button onClick={() => setEditingGroup({ name: '', description: '', roles: [] })} className="px-4 py-2 bg-blue-600 text-white font-black text-[10px] uppercase rounded-xl">Create Group</button>}
              </div>

              {editingGroup && (
                <div className="p-8 bg-slate-50 rounded-[2.5rem] border border-slate-200 space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Group Name</label>
                      <input className="w-full p-4 border-2 border-white rounded-2xl bg-white font-bold text-sm outline-none focus:border-blue-500 transition-all" value={editingGroup.name} onChange={e => setEditingGroup({ ...editingGroup, name: e.target.value })} placeholder="e.g. Finance Team" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Description</label>
                      <input className="w-full p-4 border-2 border-white rounded-2xl bg-white font-bold text-sm outline-none focus:border-blue-500 transition-all" value={editingGroup.description} onChange={e => setEditingGroup({ ...editingGroup, description: e.target.value })} placeholder="Brief mission statement..." />
                    </div>
                  </div>

                  <div className="space-y-4">
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block">Functional Authorities (Roles)</label>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                      {(config.settings.availableRoles || []).map(role => {
                        const isActive = editingGroup.roles?.includes(role);
                        return (
                          <button
                            key={role}
                            onClick={() => toggleGroupRole(role)}
                            className={`px-4 py-3 rounded-xl text-[10px] font-black uppercase tracking-tighter transition-all border-2 ${isActive ? 'bg-blue-600 border-blue-600 text-white shadow-lg shadow-blue-200' : 'bg-white border-slate-100 text-slate-400 hover:border-slate-200'
                              }`}
                          >
                            {role.replace('_', ' ')}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex gap-3 pt-4 border-t border-slate-200/50">
                    <button onClick={() => setEditingGroup(null)} className="px-8 py-3 bg-slate-200 text-slate-600 font-black text-[10px] uppercase rounded-xl hover:bg-slate-300 transition-colors">Abort</button>
                    <button onClick={saveGroup} className="px-10 py-3 bg-slate-900 text-white font-black text-[10px] uppercase rounded-xl shadow-xl hover:shadow-2xl transition-all">Save Changes</button>
                  </div>
                </div>
              )}

              <div className="bg-white rounded-[2.5rem] border border-slate-100 overflow-hidden shadow-sm">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-slate-50/50 border-b border-slate-100">
                      <th className="px-8 py-5 text-[9px] font-black text-slate-400 uppercase tracking-widest">Group Profile</th>
                      <th className="px-8 py-5 text-[9px] font-black text-slate-400 uppercase tracking-widest">Permissions</th>
                      <th className="px-8 py-5 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-50">
                    {groups.map(g => (
                      <tr key={g.id} className="hover:bg-slate-50/50 transition-colors group">
                        <td className="px-8 py-6">
                          <div className="font-black text-slate-800 text-sm tracking-tight">{g.name}</div>
                          <div className="text-[10px] text-slate-400 font-medium truncate max-w-xs">{g.description}</div>
                        </td>
                        <td className="px-8 py-6">
                          <div className="flex flex-wrap gap-1">
                            {g.roles.map(r => (
                              <span key={r} className="px-2 py-0.5 bg-blue-50 text-blue-600 text-[8px] font-black uppercase rounded border border-blue-100">{r.replace('_', ' ')}</span>
                            ))}
                          </div>
                        </td>
                        <td className="px-8 py-6 text-right">
                          <div className="flex justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button onClick={() => setEditingGroup(g)} className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50">
                              <i className="fa-solid fa-pen-to-square text-xs"></i>
                            </button>
                            <button onClick={() => dataService.deleteUserGroup(g.id).then(loadMetadata)} className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50">
                              <i className="fa-solid fa-trash-can text-xs"></i>
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'users' && (
            <div className="space-y-6">
              {canManageSandboxTeam && (
                <div className="p-8 bg-gradient-to-r from-indigo-50 to-blue-50 rounded-[2.5rem] border border-indigo-100 space-y-5">
                  <div className="flex items-start justify-between gap-4 flex-wrap">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center text-white shadow-lg">
                        <i className="fa-solid fa-users-gear text-xl"></i>
                      </div>
                      <div>
                        <h4 className="text-base font-black text-slate-700 uppercase tracking-tight">Sandbox Team</h4>
                        <p className="text-xs text-slate-500 font-bold">
                          Manage who can sign in to <span className="font-mono text-indigo-700">@{sandboxOwnerSanitized}</span>'s sandbox.
                          Each member keeps their own dedicated live roles inside this sandbox.
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => setShowInviteMemberModal(true)}
                      className="px-4 py-2 bg-indigo-600 text-white font-black text-[10px] uppercase rounded-xl shadow-lg hover:bg-indigo-700 transition-all"
                    >
                      <i className="fa-solid fa-user-plus mr-2"></i>Invite Member
                    </button>
                  </div>

                  {isLoadingSandboxMembers ? (
                    <div className="text-center py-6 text-slate-400 text-xs font-black uppercase tracking-widest">
                      <i className="fa-solid fa-circle-notch fa-spin mr-2"></i>Loading sandbox members…
                    </div>
                  ) : sandboxMembers.length === 0 ? (
                    <div className="text-center py-6 text-slate-400 text-xs font-black uppercase tracking-widest border-2 border-dashed border-indigo-100 rounded-2xl">
                      No members yet. Invite a live user to collaborate.
                    </div>
                  ) : (
                    <div className="bg-white rounded-2xl border border-indigo-100 overflow-hidden">
                      <table className="w-full text-left">
                        <thead>
                          <tr className="bg-indigo-50/40 border-b border-indigo-100">
                            <th className="px-6 py-3 text-[9px] font-black text-indigo-700 uppercase tracking-widest">Member</th>
                            <th className="px-6 py-3 text-[9px] font-black text-indigo-700 uppercase tracking-widest">Live Roles</th>
                            <th className="px-6 py-3 text-[9px] font-black text-indigo-700 uppercase tracking-widest">Sandbox Access</th>
                            <th className="px-6 py-3 text-[9px] font-black text-indigo-700 uppercase tracking-widest text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sandboxMembers.map(m => (
                            <tr key={m.id} className="hover:bg-slate-50">
                              <td className="px-6 py-3">
                                <div className="font-black text-slate-800">{m.name}</div>
                                <div className="font-mono text-xs text-blue-600">@{m.username}{m.isOwner && <span className="ml-2 text-[9px] text-indigo-600 font-black">(OWNER)</span>}</div>
                                {m.liveAccess === false && (
                                  <div className="text-[9px] text-rose-500 font-black uppercase mt-1">
                                    <i className="fa-solid fa-ban mr-1"></i>Live disabled
                                  </div>
                                )}
                              </td>
                              <td className="px-6 py-3">
                                <div className="flex flex-wrap gap-1">
                                  {(m.liveRoles || []).map(r => (
                                    <span key={r} className="px-2 py-1 rounded-lg text-[9px] font-black uppercase bg-slate-100 text-slate-600">{r}</span>
                                  ))}
                                  {(!m.liveRoles || m.liveRoles.length === 0) && <span className="text-slate-400 text-xs">—</span>}
                                </div>
                              </td>
                              <td className="px-6 py-3">
                                {m.isOwner ? (
                                  <span className="text-[10px] font-black uppercase text-emerald-600"><i className="fa-solid fa-check mr-1"></i>Always</span>
                                ) : (
                                  <label className="flex items-center gap-2 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={!!m.sandboxAccess}
                                      onChange={() => handleToggleMemberAccess(m)}
                                      className="w-4 h-4 rounded text-indigo-600 border-slate-300"
                                    />
                                    <span className="text-[10px] uppercase font-bold text-slate-500">
                                      {m.sandboxAccess ? 'Granted' : 'Revoked'}
                                    </span>
                                  </label>
                                )}
                              </td>
                              <td className="px-6 py-3 text-right">
                                {!m.isOwner && (
                                  <button
                                    onClick={() => handleRemoveMember(m)}
                                    className="p-2 text-slate-400 hover:text-rose-600"
                                    title="Revoke access"
                                  >
                                    <i className="fa-solid fa-user-slash"></i>
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              <div className="flex justify-between items-center">
                <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Active System Identities</h3>
                {!editingUser && <button onClick={() => setEditingUser({ name: '', username: '', roles: [], groupIds: [], liveAccess: true })} className="px-4 py-2 bg-blue-600 text-white font-black text-[10px] uppercase rounded-xl">Add User</button>}
              </div>
              {editingUser && (
                <div className="p-8 bg-slate-50 rounded-[2.5rem] border border-slate-200 space-y-6">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Full Identity Name</label>
                      <input className="w-full p-4 border-2 border-white rounded-2xl bg-white font-bold text-sm outline-none focus:border-blue-500 transition-all" value={editingUser.name} onChange={e => setEditingUser({ ...editingUser, name: e.target.value })} placeholder="e.g. John Doe" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">System Username</label>
                      <input className="w-full p-4 border-2 border-white rounded-2xl bg-white font-bold text-sm outline-none focus:border-blue-500 transition-all" value={editingUser.username} onChange={e => setEditingUser({ ...editingUser, username: e.target.value })} placeholder="jdoe" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Email Address</label>
                      <input type="email" className="w-full p-4 border-2 border-white rounded-2xl bg-white font-bold text-sm outline-none focus:border-blue-500 transition-all" value={editingUser.email} onChange={e => setEditingUser({ ...editingUser, email: e.target.value })} placeholder="jdoe@nexus.com" />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Access Password</label>
                      <input type="password" className="w-full p-4 border-2 border-white rounded-2xl bg-white font-bold text-sm outline-none focus:border-blue-500 transition-all" value={editingUser.password} onChange={e => setEditingUser({ ...editingUser, password: e.target.value })} placeholder="••••••••" />
                    </div>
                  </div>

                  <div className="space-y-4">
                    <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest block">Direct Roles & Group Membership</label>

                    {isAdmin && editingUser.username !== 'admin' && (
                      <div className="p-4 rounded-2xl border border-emerald-100 bg-emerald-50/40 flex items-center justify-between gap-4">
                        <div>
                          <div className="text-[10px] font-black text-emerald-700 uppercase tracking-widest">Live ERP Access</div>
                          <div className="text-xs text-slate-600 mt-1">
                            When disabled, this user can no longer sign in to the Live environment.
                            Sandbox logins remain available.
                            {editingUser.username === currentUser?.username && (
                              <span className="block mt-1 text-rose-600 font-bold">
                                You are editing your own account — toggling this will lock you out of Live.
                              </span>
                            )}
                          </div>
                        </div>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editingUser.liveAccess !== false}
                            onChange={e => setEditingUser({ ...editingUser, liveAccess: e.target.checked })}
                            className="w-5 h-5 rounded text-emerald-600 border-slate-300"
                          />
                          <span className="text-[10px] font-black uppercase text-emerald-700">
                            {editingUser.liveAccess === false ? 'Disabled' : 'Enabled'}
                          </span>
                        </label>
                      </div>
                    )}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                      <div className="space-y-2">
                        <span className="text-[8px] font-black text-slate-400 uppercase">Assigned Roles</span>
                        <div className="flex flex-wrap gap-1">
                          {(config.settings.availableRoles || []).map(role => {
                            const active = editingUser.roles?.includes(role);
                            return (
                              <button key={role} onClick={() => setEditingUser({ ...editingUser, roles: active ? editingUser.roles?.filter(r => r !== role) : [...(editingUser.roles || []), role] })} className={`px-3 py-1.5 rounded-lg text-[9px] font-black uppercase border-2 transition-all ${active ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-100 text-slate-400'}`}>
                                {role}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                      <div className="space-y-2">
                        <span className="text-[8px] font-black text-slate-400 uppercase">Assigned Groups</span>
                        <div className="flex flex-wrap gap-1">
                          {groups.map(grp => {
                            const active = editingUser.groupIds?.includes(grp.id);
                            return (
                              <button key={grp.id} onClick={() => setEditingUser({ ...editingUser, groupIds: active ? editingUser.groupIds?.filter(id => id !== grp.id) : [...(editingUser.groupIds || []), grp.id] })} className={`px-3 py-1.5 rounded-lg text-[9px] font-black uppercase border-2 transition-all ${active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-100 text-slate-400'}`}>
                                {grp.name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-3 pt-4 border-t border-slate-200/50">
                    <button onClick={() => setEditingUser(null)} className="px-8 py-3 bg-slate-200 text-slate-600 font-black text-[10px] uppercase rounded-xl">Abort</button>
                    <button onClick={saveUser} className="px-10 py-3 bg-slate-900 text-white font-black text-[10px] uppercase rounded-xl shadow-xl">Commit Identity</button>
                  </div>
                </div>
              )}

              {showInviteMemberModal && (
                <div className="p-8 bg-white rounded-[2.5rem] border border-indigo-200 shadow-lg space-y-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center text-white shadow-lg">
                        <i className="fa-solid fa-user-plus text-xl"></i>
                      </div>
                      <div>
                        <h4 className="text-base font-black text-slate-700 uppercase tracking-tight">Invite Sandbox Member</h4>
                        <p className="text-xs text-slate-500 font-bold">
                          The invited user must already exist in the Live database. Their live roles will be applied inside this sandbox.
                        </p>
                      </div>
                    </div>
                    <button
                      onClick={() => { setShowInviteMemberModal(false); setInviteMemberUsername(''); setInviteMemberAccess(true); }}
                      className="text-slate-400 hover:text-slate-600 p-2"
                    >
                      <i className="fa-solid fa-xmark text-lg"></i>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Live Username</label>
                      <input
                        className="w-full p-4 border-2 border-white rounded-2xl bg-slate-50 font-mono text-sm outline-none focus:border-indigo-500 transition-all"
                        value={inviteMemberUsername}
                        onChange={e => setInviteMemberUsername(e.target.value)}
                        placeholder="e.g. finance"
                        autoFocus
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Sandbox Access</label>
                      <label className="flex items-center gap-3 p-4 rounded-2xl border-2 border-white bg-slate-50 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={inviteMemberAccess}
                          onChange={e => setInviteMemberAccess(e.target.checked)}
                          className="w-5 h-5 rounded text-indigo-600 border-slate-300"
                        />
                        <div>
                          <div className="text-[10px] font-black uppercase text-slate-700">
                            {inviteMemberAccess ? 'Granted on invite' : 'Inactive (owner can enable later)'}
                          </div>
                          <div className="text-[9px] text-slate-500 font-bold uppercase tracking-widest">
                            {inviteMemberAccess ? 'Member can sign in immediately.' : 'Member row exists but login is blocked until you enable.'}
                          </div>
                        </div>
                      </label>
                    </div>
                  </div>

                  <div className="flex gap-3 pt-4 border-t border-indigo-100">
                    <button
                      onClick={() => { setShowInviteMemberModal(false); setInviteMemberUsername(''); setInviteMemberAccess(true); }}
                      className="px-8 py-3 bg-slate-200 text-slate-600 font-black text-[10px] uppercase rounded-xl"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={handleInviteMember}
                      disabled={!inviteMemberUsername.trim() || isInvitingMember}
                      className="px-10 py-3 bg-indigo-600 text-white font-black text-[10px] uppercase rounded-xl shadow-xl disabled:opacity-50"
                    >
                      {isInvitingMember ? <><i className="fa-solid fa-circle-notch fa-spin mr-2"></i>Inviting…</> : 'Send Invite'}
                    </button>
                  </div>
                </div>
              )}
              <div className="overflow-x-auto" data-testid="users-table-wrap">
              <table className="w-full text-left">
                <tbody className="divide-y divide-slate-100">
                  {users.map(u => (
                    <tr key={u.id} className="hover:bg-slate-50">
                      <td className="py-4 font-black text-slate-800">{u.name}</td>
                      <td className="py-4 font-mono text-xs text-blue-600">@{u.username}</td>
                      <td className="py-4" data-testid={`user-roles-${u.username}`}>
                        <div className="flex flex-wrap gap-1 max-w-[260px]">
                          {(u.roles || []).length === 0 && (u.groupIds || []).length === 0 && (
                            <span className="text-[9px] font-bold text-slate-300 uppercase">No roles / لا أدوار</span>
                          )}
                          {(u.roles || []).map(r => (
                            <span key={`r-${r}`} data-testid="user-role-pill" className="px-2 py-0.5 bg-blue-50 text-blue-600 text-[8px] font-black uppercase rounded border border-blue-100">{String(r).replace('_', ' ')}</span>
                          ))}
                          {(u.groupIds || []).map(gid => {
                            const grp = groups.find(x => x.id === gid);
                            return grp ? (
                              <span key={`g-${gid}`} data-testid="user-group-pill" title="Group / مجموعة" className="px-2 py-0.5 bg-slate-100 text-slate-600 text-[8px] font-black uppercase rounded border border-slate-200">{grp.name}</span>
                            ) : null;
                          })}
                        </div>
                      </td>
                      {isAdmin && (
                        <td className="py-4">
                          <label className="flex items-center gap-2 cursor-pointer opacity-90 hover:opacity-100 transition-opacity">
                            <input
                              type="checkbox"
                              checked={u.username === 'admin' ? true : u.liveAccess !== false}
                              onChange={async (e) => {
                                if (u.username === currentUser?.username) {
                                  alert("You cannot change your own Live Access. Ask another administrator to do it for you.");
                                  return;
                                }
                                try {
                                  const updatedUser = { ...u, liveAccess: e.target.checked };
                                  await dataService.updateUser(updatedUser.id, updatedUser);
                                  loadMetadata();
                                  onRefresh();
                                } catch (err) {
                                  alert("Failed to update Live Access.");
                                }
                              }}
                              className="w-4 h-4 rounded text-emerald-600 border-slate-300"
                              disabled={u.username === 'admin'}
                              title="Disable this user's login to Live ERP. Sandbox login still works."
                            />
                            <span className="text-[10px] uppercase font-bold text-slate-500">Live Access</span>
                          </label>
                        </td>
                      )}
                      {currentUser?.sandbox && (currentUser.sandboxOwner === currentUser.username || currentUser.roles.includes('admin')) && (
                        <td className="py-4">
                            <label className="flex items-center gap-2 cursor-pointer opacity-90 hover:opacity-100 transition-opacity">
                              <input
                                type="checkbox"
                                checked={u.username === 'admin' || (currentUser.sandboxOwner && u.username.toLowerCase() === currentUser.sandboxOwner.toLowerCase()) ? true : !!u.sandboxAccess}
                                onChange={async (e) => {
                                  try {
                                    const updatedUser = { ...u, sandboxAccess: e.target.checked };
                                    await dataService.updateUser(updatedUser.id, updatedUser);
                                    loadMetadata();
                                  } catch (err) {
                                    alert("Failed to update access.");
                                  }
                                }}
                                className="w-4 h-4 rounded text-blue-600 border-slate-300"
                                disabled={u.username === 'admin' || (currentUser.sandboxOwner && u.username.toLowerCase() === currentUser.sandboxOwner.toLowerCase())}
                              />
                              <span className="text-[10px] uppercase font-bold text-slate-500">Sandbox Access</span>
                            </label>
                        </td>
                      )}
                      <td className="py-4 text-right">
                        <button onClick={() => setEditingUser(u)} className="p-2 text-slate-400 hover:text-blue-600"><i className="fa-solid fa-pen"></i></button>
                        {u.username !== 'admin' && <button onClick={() => dataService.deleteUser(u.id).then(loadMetadata)} className="p-2 text-slate-400 hover:text-rose-600"><i className="fa-solid fa-trash"></i></button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}

          {activeTab === 'ledger' && (
            <div className="space-y-8">
              <MoneyAccountsEditor />
              <div className="p-8 bg-gradient-to-r from-blue-50 to-indigo-50 rounded-[2.5rem] border border-blue-100">
                <div className="flex items-center gap-4 mb-6">
                  <div className="w-14 h-14 bg-blue-600 rounded-2xl flex items-center justify-center text-white shadow-lg">
                    <i className="fa-solid fa-book text-2xl"></i>
                  </div>
                  <div>
                    <h4 className="text-xl font-black text-slate-700 uppercase tracking-tight">Ledger Accounts & Groups</h4>
                    <p className="text-sm text-slate-500 font-bold uppercase tracking-tight">Organize accounts into groups for better financial management</p>
                  </div>
                </div>

                {/* Group Management */}
                <div className="mb-8">
                  <h5 className="text-sm font-black text-slate-600 uppercase tracking-widest mb-4">Account Groups</h5>
                  <div className="flex gap-3 mb-4">
                    <input
                      type="text"
                      value={newGroupName}
                      onChange={(e) => setNewGroupName(e.target.value)}
                      placeholder="New group name..."
                      className="flex-1 p-3 border border-slate-200 rounded-xl focus:border-blue-500 outline-none font-medium"
                    />
                    <button
                      onClick={() => createGroup(newGroupName)}
                      disabled={!newGroupName.trim()}
                      className="px-6 py-3 bg-green-600 text-white rounded-xl font-bold text-sm uppercase tracking-widest hover:bg-green-700 disabled:opacity-50 transition-all"
                    >
                      Create Group
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {Object.entries(ledgerAccountGroups).map(([groupName, accounts]) => (
                      <div key={groupName} className="bg-white rounded-xl border border-slate-200 p-4 hover:border-blue-300 transition-all">
                        <div className="flex items-center justify-between mb-3">
                          <div className="font-bold text-slate-700 text-sm">{groupName}</div>
                          <div className="flex gap-2">
                            <button
                              onClick={() => setSelectedGroup(selectedGroup === groupName ? null : groupName)}
                              className="p-1.5 text-slate-400 hover:text-blue-600 transition-colors"
                              title="Manage accounts in this group"
                            >
                              <i className="fa-solid fa-cog text-xs"></i>
                            </button>
                            <button
                              onClick={async () => {
                                if (window.confirm(`Delete group "${groupName}"? Accounts will become ungrouped.`)) {
                                  await deleteGroup(groupName);
                                }
                              }}
                              className="p-1.5 text-slate-400 hover:text-rose-600 transition-colors"
                              title="Delete group"
                            >
                              <i className="fa-solid fa-trash text-xs"></i>
                            </button>
                          </div>
                        </div>
                        <div className="text-xs text-slate-500">
                          {accounts.length} account{accounts.length !== 1 ? 's' : ''}
                        </div>
                        {selectedGroup === groupName && (
                          <div className="mt-3 pt-3 border-t border-slate-100">
                            <div className="text-xs font-bold text-slate-600 mb-2 uppercase tracking-widest">Assign Accounts:</div>
                            <div className="space-y-1 max-h-32 overflow-y-auto">
                              {ledgerAccounts.map(account => (
                                <label key={account} className="flex items-center gap-2 text-xs">
                                  <input
                                    type="checkbox"
                                    checked={accounts.includes(account)}
                                    onChange={async (e) => {
                                      if (e.target.checked) {
                                        await addAccountToGroup(account, groupName);
                                      } else {
                                        // Remove from group
                                        const newGroups = { ...ledgerAccountGroups };
                                        newGroups[groupName] = accounts.filter(acc => acc !== account);
    setLedgerAccountGroups(newGroups);
    await updateSetting('settings', 'ledgerAccountGroups', newGroups);
                                      }
                                    }}
                                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                                  />
                                  {ledgerLabel(account)}
                                </label>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                    {Object.keys(ledgerAccountGroups).length === 0 && (
                      <div className="col-span-full text-center py-8 text-slate-400 italic">
                        <i className="fa-solid fa-layer-group text-2xl mb-2 opacity-50"></i>
                        <div className="text-sm font-bold">No groups created</div>
                        <div className="text-xs mt-1">Create groups to organize your accounts</div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Account Management */}
                <div className="mb-6">
                  <h5 className="text-sm font-black text-slate-600 uppercase tracking-widest mb-4">Account Management</h5>
                  <div className="flex gap-3">
                    <div className="relative flex-1">
                      <input
                        type="text"
                        value={accountSearch}
                        onChange={(e) => setAccountSearch(e.target.value)}
                        placeholder="Search accounts or type new account name..."
                        className="w-full p-4 pl-12 border border-slate-200 rounded-xl focus:border-blue-500 outline-none font-medium bg-white"
                      />
                      <i className="fa-solid fa-magnifying-glass absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"></i>
                    </div>
                    {accountSearch.trim() && !ledgerAccounts.some(acc => acc.toLowerCase() === accountSearch.toLowerCase().trim()) && accountSearch.trim().length > 0 && (
                      <button
                        onClick={async () => {
                          const newAccounts = [...ledgerAccounts, accountSearch.trim()];
                          setLedgerAccounts(newAccounts);
                          // R36 B3c: the server refuses a name of a money account; show its reason and keep the typed name
                          try {
                            await updateSetting('settings', 'ledgerAccounts', newAccounts);
                          } catch (e: any) {
                            setLedgerAccounts(ledgerAccounts);
                            setMessage({ type: 'error', text: moneyErrorText(e, language === 'ar') });
                            return;
                          }
                          // R36 settings-guard follow-up (v1.0001304): an accepted add clears the refusal banner of an earlier try
                          setMessage(null);
                          setAccountSearch('');
                        }}
                        className="px-6 py-4 bg-blue-600 text-white rounded-xl font-bold text-sm uppercase tracking-widest hover:bg-blue-700 transition-all"
                      >
                        Add Account
                      </button>
                    )}
                  </div>
                  <div className="mt-2 text-xs text-slate-500">
                    {accountSearch.trim() && !ledgerAccounts.some(acc => acc.toLowerCase() === accountSearch.toLowerCase().trim()) && accountSearch.trim().length > 0 && (
                      <span className="text-blue-600 font-medium">Click "Add Account" to create new account: "{accountSearch.trim()}"</span>
                    )}
                  </div>
                </div>

                {/* Accounts List */}
                <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="px-6 py-4 bg-slate-50 border-b border-slate-200">
                    <h5 className="text-sm font-black text-slate-600 uppercase tracking-widest">
                      Accounts ({ledgerAccounts.length})
                    </h5>
                  </div>

                  <div className="max-h-96 overflow-y-auto">
                    {ledgerAccounts.length === 0 ? (
                      <div className="px-6 py-12 text-center text-slate-400 italic">
                        <i className="fa-solid fa-inbox text-3xl mb-3 opacity-50"></i>
                        <div className="text-sm font-bold">No accounts configured</div>
                        <div className="text-xs mt-1">Type an account name above and click "Add Account"</div>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {ledgerAccounts
                          .filter(account => !accountSearch || account.toLowerCase().includes(accountSearch.toLowerCase()) || ledgerLabel(account).toLowerCase().includes(accountSearch.toLowerCase()))
                          .map((account, index) => {
                            const accountGroup = getAccountGroup(account);
                            const shownName = ledgerLabel(account); // REL-OBS item 1 (display only)
                            return (
                              <div key={account} className="px-6 py-4 hover:bg-slate-50 transition-colors">
                                <div className="flex items-center justify-between">
                                  <div className="flex items-center gap-3">
                                    <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center text-sm font-bold">
                                      {shownName.charAt(0).toUpperCase()}
                                    </div>
                                    <div>
                                      <div className="font-bold text-slate-800 text-sm">{shownName}</div>
                                      <div className="text-xs text-slate-500">
                                        {(() => {
                                          const groups = Object.entries(ledgerAccountGroups)
                                            .filter(([_, accounts]) => accounts.includes(account))
                                            .map(([groupName]) => groupName);

                                          if (groups.length === 0) {
                                            return (
                                              <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-600">
                                                Ungrouped
                                              </span>
                                            );
                                          } else {
                                            return (
                                              <div className="flex flex-wrap gap-1">
                                                {groups.map(group => (
                                                  <span key={group} className="px-2 py-0.5 rounded text-[10px] font-bold bg-green-100 text-green-700">
                                                    {group}
                                                  </span>
                                                ))}
                                              </div>
                                            );
                                          }
                                        })()}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2">
                                    <button
                                      onClick={async () => {
                                        if (window.confirm(`Are you sure you want to delete the account "${shownName}"?`)) {
                                          const newAccounts = ledgerAccounts.filter(acc => acc !== account);
                                          setLedgerAccounts(newAccounts);
                                          await updateSetting('settings', 'ledgerAccounts', newAccounts);
                                          setMessage(null); // R36 settings-guard follow-up (v1.0001304): no stale refusal banner after an accepted delete
                                          // Also remove from groups
                                          const newGroups = { ...ledgerAccountGroups };
                                          Object.keys(newGroups).forEach(group => {
                                            newGroups[group] = newGroups[group].filter(acc => acc !== account);
                                          });
                                          setLedgerAccountGroups(newGroups);
                                          await updateSetting('settings', 'ledgerAccountGroups', newGroups);
                                        }
                                      }}
                                      className="p-2 text-slate-400 hover:text-rose-600 transition-colors"
                                      title="Delete account"
                                    >
                                      <i className="fa-solid fa-trash text-sm"></i>
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>
                </div>

                <div className="mt-4 text-xs text-slate-500 italic">
                  Account names are used in the Finance module's ledger for categorizing transactions between accounts.
                  Groups help organize accounts for better financial reporting and management.
                </div>
              </div>
            </div>
          )}

          {activeTab === 'cnp' && (
            <div className="space-y-8">
              <CnpAccountsEditor roles={currentUser?.roles || []} />
            </div>
          )}

          {activeTab === 'data' && (
            <div className="space-y-6">
              <div className="p-8 bg-sky-50/50 rounded-[2.5rem] border border-sky-100 space-y-4">
                <div className="flex items-center gap-4 mb-2">
                  <div className="w-12 h-12 bg-sky-600 rounded-2xl flex items-center justify-center text-white shadow-lg">
                    <i className="fa-solid fa-file-zipper text-xl"></i>
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-slate-700 uppercase">Full System Archive</h4>
                    <p className="text-[10px] text-slate-500 font-bold uppercase tracking-tight">Comprehensive Protection • All Data & Attachments</p>
                  </div>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed italic">Recommended for server migrations or disaster recovery. Bundles `db.json` and the entire `uploads/` directory into a single archive.</p>
                <div className="grid grid-cols-2 gap-4 pt-2">
                  <button onClick={() => {
                    setBackupFileName(`nexus-full-archive-${new Date().toISOString().slice(0, 10)}`);
                    setShowPasscodeModal({ type: 'full-export' });
                  }} disabled={isProcessing} className="py-4 bg-white border border-sky-200 text-sky-700 font-black text-[10px] uppercase tracking-widest rounded-2xl shadow-sm hover:bg-sky-50 transition-colors disabled:opacity-50">
                    {isProcessing ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : ''}Download Archive
                  </button>
                  <button onClick={() => fullBackupInputRef.current?.click()} disabled={isProcessing} className="py-4 bg-sky-600 text-white font-black text-[10px] uppercase tracking-widest rounded-2xl shadow-lg hover:bg-sky-700 transition-all disabled:opacity-50">
                    {isProcessing ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : ''}Restore Archive
                  </button>
                  <input type="file" ref={fullBackupInputRef} className="hidden" accept=".nxarchive,.zip" onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      if (!confirm("RESTORE WARNING: This will overwrite ALL data and uploaded documents with the contents of this archive. This action is irreversible. Proceed?")) {
                        e.target.value = '';
                        return;
                      }
                      setShowPasscodeModal({ type: 'full-import', file });
                    }
                  }} />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="p-8 bg-slate-50 rounded-[2.5rem] border border-slate-100 space-y-4">
                  <h4 className="text-sm font-black text-slate-700 uppercase">System JSON Records</h4>
                  <p className="text-xs text-slate-500 leading-relaxed">Generates an AES-256 encrypted snapshot of database records (excludes physical files).</p>
                  <button onClick={() => {
                    setBackupFileName(`nexus-archive-${new Date().toISOString().slice(0, 10)}`);
                    setShowPasscodeModal({ type: 'export' });
                  }} className="w-full py-4 bg-white border border-slate-200 text-slate-700 font-black text-[10px] uppercase tracking-widest rounded-2xl shadow-sm hover:bg-slate-50 transition-colors">Export Snapshot</button>
                </div>
                <div className="p-8 bg-blue-50/30 rounded-[2.5rem] border border-blue-100 space-y-4">
                  <h4 className="text-sm font-black text-slate-700 uppercase">Import JSON Snapshot</h4>
                  <p className="text-xs text-slate-500 leading-relaxed">Restore all data and settings from a valid .nxback archive file.</p>
                  <input
                    type="file"
                    ref={fileInputRef}
                    className="hidden"
                    accept=".nxback"
                    onChange={e => {
                      const file = e.target.files?.[0];
                      if (file) setShowPasscodeModal({ type: 'import', file });
                    }}
                  />
                  <button onClick={() => fileInputRef.current?.click()} className="w-full py-4 bg-blue-600 text-white font-black text-[10px] uppercase tracking-widest rounded-2xl shadow-lg hover:bg-blue-700 transition-all">Import Snapshot</button>
                </div>
              </div>


              <div className="p-8 bg-indigo-50/50 rounded-[2.5rem] border border-indigo-100 space-y-4">
                <div className="flex items-center gap-4 mb-2">
                  <div className="w-12 h-12 bg-indigo-600 rounded-2xl flex items-center justify-center text-white shadow-lg">
                    <i className="fa-solid fa-users-rectangle text-xl"></i>
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-slate-700 uppercase">Users & Groups Archive</h4>
                    <p className="text-[10px] text-slate-500 font-bold uppercase tracking-tight">Encrypted Export • All Identities & Organizational Units</p>
                  </div>
                </div>
                <p className="text-xs text-slate-500 leading-relaxed italic">Generates an AES-256 encrypted archive containing all user accounts, passwords, group configurations with their role mappings, and help center content (links and videos).</p>
                <div className="grid grid-cols-2 gap-4 pt-2">
                  <button onClick={() => {
                    setBackupFileName(`nexus-users-groups-${new Date().toISOString().slice(0, 10)}`);
                    setShowPasscodeModal({ type: 'users-groups-export' });
                  }} disabled={isProcessing} className="py-4 bg-white border border-indigo-200 text-indigo-700 font-black text-[10px] uppercase tracking-widest rounded-2xl shadow-sm hover:bg-indigo-50 transition-colors disabled:opacity-50">
                    {isProcessing ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : <i className="fa-solid fa-download mr-1"></i>}Export Identities
                  </button>
                  <button onClick={() => usersGroupsBackupInputRef.current?.click()} disabled={isProcessing} className="py-4 bg-indigo-600 text-white font-black text-[10px] uppercase tracking-widest rounded-2xl shadow-lg hover:bg-indigo-700 transition-all disabled:opacity-50">
                    {isProcessing ? <i className="fa-solid fa-spinner fa-spin mr-2"></i> : <i className="fa-solid fa-upload mr-1"></i>}Restore Identities
                  </button>
                  <input type="file" ref={usersGroupsBackupInputRef} className="hidden" accept=".nxusers" onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      if (!confirm("RESTORE WARNING: This will overwrite ALL existing users and groups with the contents of this archive. This action is irreversible. Proceed?")) {
                        e.target.value = '';
                        return;
                      }
                      setShowPasscodeModal({ type: 'users-groups-import', file });
                    }
                  }} />
                </div>
              </div>

              <div className="p-8 bg-rose-50/30 rounded-[2.5rem] border border-rose-100 space-y-4">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                  <div className="space-y-1">
                    <h4 className="text-sm font-black text-rose-900 uppercase">Production Wipe</h4>
                    <p className="text-xs text-rose-700 font-medium">Permanently deletes all orders, CRM, and inventory. User accounts and configurations are preserved.</p>
                  </div>
                  <button onClick={() => setConfirmReset(true)} className="px-10 py-4 bg-rose-600 text-white font-black text-[10px] uppercase tracking-widest rounded-2xl shadow-xl hover:bg-rose-700 transition-all shrink-0">Execute Full Purge</button>
                </div>
              </div>
            </div>
          )}
          {activeTab === 'help' && (
            <div className="space-y-10 animate-in fade-in slide-in-from-bottom-4 duration-500">
              {/* Help Links Management */}
              <div className="p-8 bg-blue-50 rounded-[2.5rem] border border-blue-100 space-y-6">
                <div className="flex items-center gap-3 border-b border-blue-100 pb-4">
                  <i className="fa-solid fa-link text-blue-600 text-xl"></i>
                  <h4 className="text-sm font-black text-slate-700 uppercase tracking-widest">Help Links</h4>
                </div>
                <p className="text-sm text-slate-600">Add or remove links that appear in the Help Center for all users. Each link requires a URL and a short description.</p>

                <div className="space-y-4">
                  {/* Add new link form */}
                  <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-sm space-y-3">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Link URL</label>
                        <input
                          type="url"
                          placeholder="https://example.com/guide"
                          value={newLinkUrl}
                          onChange={(e) => setNewLinkUrl(e.target.value)}
                          className="w-full p-3 text-xs border rounded-xl outline-none focus:border-blue-500 font-medium"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Description</label>
                        <input
                          type="text"
                          placeholder="Short description of the link..."
                          value={newLinkDesc}
                          onChange={(e) => setNewLinkDesc(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleAddHelpLink()}
                          className="w-full p-3 text-xs border rounded-xl outline-none focus:border-blue-500 font-medium"
                        />
                      </div>
                    </div>
                    <button
                      onClick={handleAddHelpLink}
                      disabled={!newLinkUrl.trim() || !newLinkDesc.trim()}
                      className="px-4 py-2 bg-blue-600 text-white text-[10px] font-black uppercase rounded-xl disabled:opacity-50 hover:bg-blue-700 transition-colors"
                    >
                      <i className="fa-solid fa-plus mr-2"></i>Add Link
                    </button>
                  </div>

                  {/* Existing links list */}
                  {helpLinks.length > 0 ? (
                    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                      <table className="w-full text-left">
                        <thead>
                          <tr className="bg-slate-50/50 border-b border-slate-100">
                            <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">Description</th>
                            <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">URL</th>
                            <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {helpLinks.map((link, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/50 transition-colors">
                              <td className="px-6 py-3">
                                <span className="text-xs font-bold text-slate-700">{link.description}</span>
                              </td>
                              <td className="px-6 py-3">
                                <a href={link.url} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline truncate block max-w-xs">
                                  {link.url}
                                </a>
                              </td>
                              <td className="px-6 py-3 text-right">
                                <button
                                  onClick={() => handleRemoveHelpLink(idx)}
                                  className="w-6 h-6 rounded-md flex items-center justify-center text-rose-400 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                                >
                                  <i className="fa-solid fa-trash-can text-[10px]"></i>
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-8 bg-white rounded-xl border border-slate-200 text-center">
                      <i className="fa-solid fa-link-slash text-slate-300 text-2xl mb-2"></i>
                      <p className="text-xs text-slate-400 font-bold">No help links configured yet.</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Video Guides Management */}
              <div className="p-8 bg-red-50 rounded-[2.5rem] border border-red-100 space-y-6">
                <div className="flex items-center gap-3 border-b border-red-100 pb-4">
                  <i className="fa-brands fa-youtube text-red-600 text-xl"></i>
                  <h4 className="text-sm font-black text-slate-700 uppercase tracking-widest">Video Guides</h4>
                </div>
                <p className="text-sm text-slate-600">Manage YouTube video links that appear in the Help Center.</p>

                <div className="space-y-4">
                  {/* Add new video form */}
                  <div className="p-4 bg-white rounded-xl border border-slate-200 shadow-sm space-y-3">
                    <div className="space-y-1">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Video URL</label>
                      <div className="flex gap-2">
                        <input
                          type="url"
                          placeholder="https://youtube.com/watch?v=..."
                          value={newVideoUrl}
                          onChange={(e) => setNewVideoUrl(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleAddVideo()}
                          className="flex-1 p-3 text-xs border rounded-xl outline-none focus:border-red-500 font-medium"
                        />
                        <button
                          onClick={handleAddVideo}
                          disabled={!newVideoUrl.trim()}
                          className="px-4 py-2 bg-red-600 text-white text-[10px] font-black uppercase rounded-xl disabled:opacity-50 hover:bg-red-700 transition-colors"
                        >
                          <i className="fa-solid fa-plus mr-2"></i>Add Video
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Existing videos list */}
                  {helpVideos.length > 0 ? (
                    <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                      <table className="w-full text-left">
                        <thead>
                          <tr className="bg-slate-50/50 border-b border-slate-100">
                            <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">Video URL</th>
                            <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                          {helpVideos.map((url, idx) => (
                            <tr key={idx} className="hover:bg-slate-50/50 transition-colors">
                              <td className="px-6 py-3">
                                <a href={url} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline truncate block max-w-md flex items-center gap-2">
                                  <i className="fa-brands fa-youtube text-red-500"></i>
                                  {url}
                                </a>
                              </td>
                              <td className="px-6 py-3 text-right">
                                <button
                                  onClick={() => handleRemoveVideo(idx)}
                                  className="w-6 h-6 rounded-md flex items-center justify-center text-rose-400 hover:bg-rose-50 hover:text-rose-600 transition-colors"
                                >
                                  <i className="fa-solid fa-trash-can text-[10px]"></i>
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="p-8 bg-white rounded-xl border border-slate-200 text-center">
                      <i className="fa-brands fa-youtube text-slate-300 text-2xl mb-2"></i>
                      <p className="text-xs text-slate-400 font-bold">No videos configured yet.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
{activeTab === 'apikeys' && (
            <div className="space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-500">
              <div className="p-8 bg-gradient-to-r from-indigo-50 to-violet-50 rounded-[2.5rem] border border-indigo-100 space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="w-11 h-11 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-200">
                      <i className="fa-solid fa-key"></i>
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-slate-800 uppercase tracking-widest">API Keys</h3>
                      <p className="text-xs text-slate-500 font-medium">Machine-level authentication for the ERP Test Tool &amp; external integrations</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={handleDownloadApiUserGuide}
                      className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-black uppercase rounded-xl transition-all flex items-center gap-2 border border-slate-200"
                      title="Download complete RESTful API documentation"
                    >
                      <i className="fa-solid fa-file-arrow-down text-indigo-600"></i>Download API Guide
                    </button>
                    <button
                      onClick={() => { setShowCreateApiKeyModal(true); setCreatedApiKeySecret(null); setNewApiKeyAllowLive(false); }}
                      className="px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-black uppercase rounded-xl shadow-lg shadow-indigo-200 transition-all disabled:opacity-50"
                      disabled={!isAdmin}
                    >
                      <i className="fa-solid fa-plus mr-2"></i>Generate New Key
                    </button>
                  </div>
                </div>

                <div className="p-4 bg-white/70 border border-indigo-100 rounded-2xl text-xs text-slate-600 leading-relaxed">
                  <span className="font-black text-slate-800 uppercase tracking-widest text-[9px] block mb-1.5">How to use in the ERP Test Tool</span>
                  API keys replace <code className="font-mono bg-slate-100 px-1 rounded text-indigo-600">--username / --password</code> for remote / production test runs:
                  <pre className="mt-2 p-3 bg-slate-900 text-emerald-300 font-mono text-[11px] rounded-xl whitespace-pre-wrap">node runners/run-NexusERP-tests.js --target production --api-key nex_… --environment self</pre>
                  Or set <code className="font-mono bg-slate-100 px-1 rounded text-indigo-600">NEXUSERP_API_KEY</code> in the test tool's <code className="font-mono bg-slate-100 px-1 rounded text-indigo-600">.env</code>. The key is shown only once, at creation time.
                </div>
              </div>
      {/* Create-key modal / inline form */}
              {showCreateApiKeyModal && isAdmin && (
                <div className="p-8 bg-white rounded-[2.5rem] border border-slate-200 shadow-sm space-y-6">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black text-slate-700 uppercase tracking-widest">
                      <i className="fa-solid fa-key text-indigo-500 mr-2"></i>Generate API Key
                    </h4>
                    <button onClick={() => setShowCreateApiKeyModal(false)} className="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-50">
                      <i className="fa-solid fa-xmark"></i>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Key Name</label>
                      <input
                        className="w-full p-3 border rounded-xl bg-slate-50 font-bold text-sm outline-none focus:border-indigo-500 focus:bg-white transition-all"
                        placeholder="e.g. ERP Test Tool — CI pipeline"
                        value={newApiKeyName}
                        onChange={e => setNewApiKeyName(e.target.value)}
                        onKeyDown={e => e.key === 'Enter' && handleCreateApiKey()}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Owner User (optional — defaults to you)</label>
                      <select
                        className="w-full p-3 border rounded-xl bg-slate-50 font-bold text-sm outline-none focus:border-indigo-500 focus:bg-white transition-all"
                        value={newApiKeyOwner}
                        onChange={e => setNewApiKeyOwner(e.target.value)}
                      >
                        {users.map(u => (
                          <option key={u.id} value={u.username}>@{u.username} — {u.name}</option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-start gap-3 p-4 bg-slate-50 border border-slate-200 rounded-xl md:col-span-2">
                      <input
                        type="checkbox"
                        id="newApiKeyAllowLive"
                        checked={newApiKeyAllowLive}
                        onChange={e => setNewApiKeyAllowLive(e.target.checked)}
                        className="mt-0.5 w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 border-slate-300 cursor-pointer"
                      />
                      <label htmlFor="newApiKeyAllowLive" className="cursor-pointer">
                        <span className="block text-xs font-black text-slate-700 uppercase tracking-wider">
                          Allow Live Data Access
                        </span>
                        <span className="block text-[11px] text-slate-500 mt-0.5">
                          Unset by default. When unset, all API calls using this token route strictly to the user's personal sandbox, even if live data is requested. Check this box only to allow calling live ERP data.
                        </span>
                      </label>
                    </div>
                  </div>

                  <div className="flex gap-3 pt-2">
                    <button
                      onClick={handleCreateApiKey}
                      disabled={isProcessing || !newApiKeyName.trim()}
                      className="px-8 py-3 bg-slate-900 text-white font-black text-[10px] uppercase rounded-xl shadow-xl disabled:opacity-50"
                    >
                      {isProcessing ? <><i className="fa-solid fa-circle-notch fa-spin mr-2"></i>Generating…</> : <><i className="fa-solid fa-bolt mr-2"></i>Generate Key</>}
                    </button>
                    <button onClick={() => setShowCreateApiKeyModal(false)} className="px-8 py-3 bg-slate-100 text-slate-500 font-black text-[10px] uppercase rounded-xl">Cancel</button>
                  </div>
                </div>
              )}

              {/* Newly generated key — shown exactly once, auto-cleared after 60 s */}
              {createdApiKeySecret && createdApiKeySecret.key && (
                <div className="p-6 bg-emerald-50 border-2 border-emerald-300 rounded-[2rem] space-y-4 animate-in fade-in">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div className="flex items-center gap-3">
                      <i className="fa-solid fa-circle-check text-emerald-600 text-xl"></i>
                      <h4 className="text-xs font-black text-emerald-800 uppercase tracking-widest">Key Generated — Copy It Now</h4>
                    </div>
                    <div className="text-[10px] font-black text-emerald-700 uppercase tracking-widest">
                      <i className="fa-regular fa-clock mr-1"></i>Auto-clears in {apiKeySecretSecondsLeft}s
                    </div>
                  </div>
                  <p className="text-sm text-emerald-700 font-medium -mt-2">This is the only time the full key is shown. Treat it like a password.</p>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="flex-1 min-w-[280px] p-3 bg-slate-900 text-emerald-300 font-mono text-xs rounded-xl break-all">
                      {createdApiKeySecret.key}
                    </code>
                    <button
                      onClick={() => handleCopyApiKey(createdApiKeySecret)}
                      className="px-5 py-3 bg-emerald-600 text-white font-black text-[10px] uppercase rounded-xl shadow-lg shadow-emerald-200"
                    >
                      {copiedKeyPrefix === createdApiKeySecret.prefix ? <><i className="fa-solid fa-check mr-2"></i>Copied</> : <><i className="fa-regular fa-copy mr-2"></i>Copy</>}
                    </button>
                    <button
                      onClick={() => setCreatedApiKeySecret(null)}
                      className="px-5 py-3 bg-white text-emerald-700 border border-emerald-200 font-black text-[10px] uppercase rounded-xl"
                    >
                      Done
                    </button>
                  </div>
                  <p className="text-[10px] text-emerald-600 font-bold uppercase tracking-widest">Owner: @{createdApiKeySecret.username} · Prefix: {createdApiKeySecret.prefix}… · Scope: {createdApiKeySecret.allowLive ? 'Live Allowed' : 'Sandbox Only'}</p>
                </div>
              )}

      {/* Existing keys table */}
              <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
                  <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Active API Keys</h4>
                  {isLoadingApiKeys && <i className="fa-solid fa-circle-notch fa-spin text-indigo-400 text-xs"></i>}
                </div>
                {apiKeys.length > 0 ? (
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-slate-50/50 border-b border-slate-100">
                        <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">Name</th>
                        <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">Owner</th>
                        <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">Scope</th>
                        <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">Key</th>
                        <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">Created</th>
                        <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">Last Used</th>
                        <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest">Status</th>
                        <th className="px-6 py-3 text-[9px] font-black text-slate-400 uppercase tracking-widest text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-50">
                      {apiKeys.map(k => (
                        <tr key={k.id} className="hover:bg-slate-50/50 transition-colors">
                          <td className="px-6 py-3 font-bold text-slate-700 text-xs">{k.name}</td>
                          <td className="px-6 py-3">
                            <span className="inline-flex items-center gap-1 text-[10px] font-black text-blue-600 bg-blue-50 rounded-lg px-2 py-1">@{k.username}</span>
                          </td>
                          <td className="px-6 py-3">
                            <div className="space-y-1">
                              <span className={`inline-flex items-center gap-1.5 text-[9px] font-black uppercase ${k.allowLive ? 'text-emerald-700 bg-emerald-50 border border-emerald-200' : 'text-amber-700 bg-amber-50 border border-amber-200'} rounded-lg px-2 py-0.5`}>
                                <i className={`fa-solid ${k.allowLive ? 'fa-database' : 'fa-flask'} text-[9px]`}></i>
                                {k.allowLive ? 'Live Allowed' : 'Sandbox Only'}
                              </span>
                              {k.roles && k.roles.length > 0 && (
                                <div className="text-[9px] font-mono text-slate-400 truncate max-w-[120px]" title={k.roles.join(', ')}>
                                  {k.roles.join(', ')}
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="px-6 py-3 font-mono text-[11px] text-slate-500">{k.prefix}…</td>
                          <td className="px-6 py-3 text-[11px] text-slate-500">{new Date(k.createdAt).toLocaleString()}</td>
                          <td className="px-6 py-3 text-[11px] text-slate-500">{k.lastUsedAt ? new Date(k.lastUsedAt).toLocaleString() : <span className="italic text-slate-400">never</span>}</td>
                          <td className="px-6 py-3">
                            <span className={`inline-flex items-center gap-1.5 text-[9px] font-black uppercase ${k.enabled ? 'text-emerald-600 bg-emerald-50' : 'text-slate-400 bg-slate-100'} rounded-lg px-2 py-1`}>
                              <span className={`w-1.5 h-1.5 rounded-full ${k.enabled ? 'bg-emerald-500' : 'bg-slate-400'}`}></span>
                              {k.enabled ? 'Enabled' : 'Disabled'}
                            </span>
                          </td>
                          <td className="px-6 py-3">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                onClick={() => handleToggleApiKeyLive(k)}
                                title={k.allowLive ? 'Restrict to Sandbox only' : 'Allow Live access'}
                                className={`w-8 h-8 rounded-lg flex items-center justify-center transition-colors ${k.allowLive ? 'text-emerald-600 hover:bg-emerald-50' : 'text-slate-400 hover:text-amber-600 hover:bg-amber-50'}`}
                              >
                                <i className={`fa-solid ${k.allowLive ? 'fa-database' : 'fa-flask'} text-xs`}></i>
                              </button>
                              <button
                                onClick={() => handleToggleApiKey(k)}
                                title={k.enabled ? 'Disable key' : 'Enable key'}
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 transition-colors"
                              >
                                <i className={`fa-solid ${k.enabled ? 'fa-toggle-on' : 'fa-toggle-off'} text-base`}></i>
                              </button>
                              <button
                                onClick={() => handleRevokeApiKey(k)}
                                title="Revoke key"
                                className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                              >
                                <i className="fa-solid fa-trash-can text-[11px]"></i>
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  !isLoadingApiKeys && (
                    <div className="p-10 bg-white text-center">
                      <i className="fa-solid fa-key text-slate-300 text-2xl mb-3"></i>
                      <p className="text-xs text-slate-400 font-bold">No API keys yet. Generate one to authenticate the ERP Test Tool.</p>
                    </div>
                  )
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {
        showPasscodeModal && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[100] flex items-center justify-center p-4">
            <div className="bg-white rounded-[3rem] shadow-2xl w-full max-sm p-8 border border-slate-100">
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center text-white mb-6 mx-auto ${showPasscodeModal.type.includes('import') ? 'bg-amber-500 shadow-amber-100' : 'bg-blue-600 shadow-blue-100'} shadow-lg`}>
                <i className={`fa-solid ${showPasscodeModal.type.includes('import') ? 'fa-unlock-keyhole' : 'fa-lock'} text-xl`}></i>
              </div>
              <h3 className="text-xl font-black text-slate-800 mb-2 uppercase text-center tracking-tight">
                {showPasscodeModal.type.includes('import') ? 'Security Clearance' : 'Encrypt Archive'}
              </h3>
              <p className="text-xs font-bold text-slate-500 mb-6 text-center">
                {showPasscodeModal.type.includes('import')
                  ? 'Enter the administrative passphrase used to encrypt this archive to proceed.'
                  : 'Set a highly secure passphrase. You will need this to decrypt the archive later.'}
              </p>

              {(showPasscodeModal.type === 'export' || showPasscodeModal.type === 'full-export' || showPasscodeModal.type === 'users-groups-export') && (
                <div className="mb-4 space-y-1">
                  <label className="text-[10px] uppercase font-black tracking-widest text-slate-400">Archive Name</label>
                  <input
                    type="text"
                    className="w-full p-4 bg-slate-50 border rounded-2xl text-center text-sm font-bold outline-none focus:border-blue-500 transition-all"
                    value={backupFileName}
                    onChange={e => setBackupFileName(e.target.value)}
                  />
                </div>
              )}

              <input
                type="password"
                autoFocus
                className="w-full p-5 bg-slate-50 border rounded-2xl text-center text-2xl tracking-[0.3em] font-black outline-none focus:border-blue-500 transition-all mb-6"
                placeholder="••••"
                value={passcode}
                onChange={e => setPasscode(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Enter') {
                    if (showPasscodeModal.type === 'export') handleExport();
                    else if (showPasscodeModal.type === 'import') handleImport();
                    else if (showPasscodeModal.type === 'full-export') handleFullExport();
                    else if (showPasscodeModal.type === 'full-import') handleFullImport();
                    else if (showPasscodeModal.type === 'users-groups-export') handleUsersGroupsExport();
                    else if (showPasscodeModal.type === 'users-groups-import') handleUsersGroupsImport();
                  }
                }}
              />
              <div className="flex gap-3">
                <button onClick={() => { setShowPasscodeModal(null); setPasscode(''); }} className="flex-1 py-4 bg-slate-100 text-slate-500 font-bold rounded-2xl uppercase text-[10px] tracking-widest hover:bg-slate-200 transition-colors">Abort</button>
                <button
                  onClick={() => {
                    if (showPasscodeModal.type === 'export') handleExport();
                    else if (showPasscodeModal.type === 'import') handleImport();
                    else if (showPasscodeModal.type === 'full-export') handleFullExport();
                    else if (showPasscodeModal.type === 'full-import') handleFullImport();
                    else if (showPasscodeModal.type === 'users-groups-export') handleUsersGroupsExport();
                    else if (showPasscodeModal.type === 'users-groups-import') handleUsersGroupsImport();
                  }}
                  disabled={isProcessing}
                  className={`flex-[2] py-4 text-white font-black rounded-2xl uppercase text-[10px] tracking-widest shadow-xl transition-all disabled:opacity-50 ${showPasscodeModal.type.includes('import') ? 'bg-amber-500 hover:bg-amber-600' : 'bg-blue-600 hover:bg-blue-700'}`}
                >
                  {isProcessing ? 'Processing...' : showPasscodeModal.type.includes('import') ? 'Decrypt & Restore' : 'Encrypt & Download'}
                </button>
              </div>
            </div>
          </div>
        )
      }

      {
        confirmReset && (
          <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-md z-[100] flex items-center justify-center p-4">
            <div className="bg-white rounded-[3rem] shadow-2xl w-full max-w-md p-10 text-center border border-slate-100">
              <i className="fa-solid fa-skull-crossbones text-rose-600 text-5xl mb-6"></i>
              <h3 className="text-xl font-black text-slate-800 uppercase mb-4 tracking-tight">Irreversible Wipe</h3>
              <p className="text-sm text-slate-600 leading-relaxed mb-8">All business records (Orders, CRM, Inventory) will be permanently deleted.</p>
              <div className="flex gap-4">
                <button onClick={() => setConfirmReset(false)} className="flex-1 py-4 bg-slate-100 text-slate-600 font-black rounded-2xl uppercase text-[10px]">Cancel</button>
                <button onClick={async () => { await dataService.clearAllData(); window.location.reload(); }} className="flex-[2] py-4 bg-rose-600 text-white font-black rounded-2xl uppercase text-[10px] shadow-xl">Confirm Delete</button>
              </div>
            </div>
          </div>
        )
      }
    </div>
  );
};








