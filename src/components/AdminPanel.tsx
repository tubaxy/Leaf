import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  FileSearch,
  Gift,
  Headphones,
  Loader2,
  LogOut,
  Megaphone,
  MessageCircle,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Save,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Tv,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  MIN_WITHDRAW_REFERRALS,
  WITHDRAW_METHODS,
  type AdminBroadcastJob,
  type AdminOverviewPayload,
  type AdminUserAuditPayload,
  type AdminUserRow,
  type AdminWithdrawalsSearchPayload,
  type AppSettings,
  type GiftCodeItem,
  type WithdrawMethodId,
} from '../../shared/types.ts';
import { getTelegramInitData, initTelegramWebApp, triggerHaptic } from '../lib/telegram.ts';
import { LeafLogo } from './LeafLogo.tsx';
import { AmbientLeafBackdrop } from './LeafCardEffects.tsx';
import { PaymentMethodIcon } from './PaymentMethodIcon.tsx';

type AdminTab = 'users' | 'audit' | 'withdrawals' | 'broadcast' | 'giftcodes' | 'settings';

const DEFAULT_SUPPORT_WELCOME_SMS = `আসসালামু আলাইকুম! 🍃
Leaf | তরু অফিসিয়াল সাপোর্টে আপনাকে স্বাগতম।

🛡️ আমরা ১০০% বিশ্বস্ত ও ভেরিফাইড টিম — আপনার অ্যাকাউন্ট, টাস্ক, রেফারেল বা উইথড্র সংক্রান্ত যেকোনো সমস্যায় সরাসরি সাহায্য করতে প্রস্তুত।

📌 দ্রুত সাহায্যের জন্য অনুগ্রহ করে লিখুন:
১. আপনার Telegram UID / Username
২. কী সমস্যা হচ্ছে (উইথড্র / রেফার / টাস্ক)
৩. প্রয়োজন হলে একটি স্ক্রিনশট দিন

⚠️ নিরাপত্তার জন্য মনে রাখবেন: সাপোর্ট টিম কখনোই আপনার কাছে কোনো টাকা, OTP বা পাসওয়ার্ড চাইবে না। ১টি ফোনে শুধু ১টি অ্যাকাউন্ট ব্যবহারযোগ্য।`;

interface SessionResponse {
  authenticated: boolean;
  mode: 'telegram' | 'password' | null;
  telegramId: number | null;
  passwordConfigured: boolean;
}

function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getMethodConfig(id: WithdrawMethodId) {
  return WITHDRAW_METHODS.find((m) => m.id === id);
}

export default function AdminPanel() {
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [authMode, setAuthMode] = useState<'telegram' | 'password' | null>(null);
  const [passwordConfigured, setPasswordConfigured] = useState(true);

  const [passwordInput, setPasswordInput] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  const [tab, setTab] = useState<AdminTab>('users');
  const [overview, setOverview] = useState<AdminOverviewPayload | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [activeSearch, setActiveSearch] = useState('');

  const [balanceTargetId, setBalanceTargetId] = useState<string | null>(null);
  const [balanceAmount, setBalanceAmount] = useState('');
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [busyWithdrawalId, setBusyWithdrawalId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [withdrawUidInput, setWithdrawUidInput] = useState('');
  const [withdrawSearchUid, setWithdrawSearchUid] = useState('');
  const [withdrawSearchBusy, setWithdrawSearchBusy] = useState(false);
  const [withdrawSearchResult, setWithdrawSearchResult] =
    useState<AdminWithdrawalsSearchPayload | null>(null);

  const [settingsForm, setSettingsForm] = useState<AppSettings>({
    supportUrl: '',
    channelUrl: '',
    paymentGroupUrl: '',
    channelChatId: '',
    paymentGroupChatId: '',
    globalNotice: '',
    autoPaymentPostsEnabled: true,
    minWithdrawReferrals: MIN_WITHDRAW_REFERRALS,
    adsgramBlockId: '',
    adsgramBlockId2: '',
    adsgramTaskBlockId: '',
  });
  const [savingSettings, setSavingSettings] = useState(false);
  const [testingGroupPost, setTestingGroupPost] = useState(false);
  const [sendingSamplePost, setSendingSamplePost] = useState(false);
  const [testPostResult, setTestPostResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastIncludeAppBtn, setBroadcastIncludeAppBtn] = useState(true);
  const [broadcastBtnText, setBroadcastBtnText] = useState('');
  const [broadcastBtnUrl, setBroadcastBtnUrl] = useState('');
  const [broadcastTestId, setBroadcastTestId] = useState('');
  const [broadcastBusy, setBroadcastBusy] = useState(false);
  const [broadcastTestBusy, setBroadcastTestBusy] = useState(false);
  const [broadcastJob, setBroadcastJob] = useState<AdminBroadcastJob | null>(null);
  const [broadcastFeedback, setBroadcastFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [broadcastTarget, setBroadcastTarget] = useState<'all' | 'pending_withdrawals_9h'>('all');
  const [broadcastPendingHours, setBroadcastPendingHours] = useState(9);
  const [pendingBroadcastSummary, setPendingBroadcastSummary] = useState<{
    count: number;
    withdrawalCount: number;
    minHours: number;
  } | null>(null);
  const [pendingCountLoading, setPendingCountLoading] = useState(false);

  const [giftCodeInput, setGiftCodeInput] = useState('');
  const [giftRewardInput, setGiftRewardInput] = useState('10');
  const [giftMaxClaimsInput, setGiftMaxClaimsInput] = useState('20');
  const [creatingGiftCode, setCreatingGiftCode] = useState(false);
  const [busyGiftCodeId, setBusyGiftCodeId] = useState<string | null>(null);

  const [supportWelcomeSms, setSupportWelcomeSms] = useState(DEFAULT_SUPPORT_WELCOME_SMS);
  const [supportSmsCopied, setSupportSmsCopied] = useState(false);

  const [auditQuery, setAuditQuery] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditData, setAuditData] = useState<AdminUserAuditPayload | null>(null);
  const [auditMemberFilter, setAuditMemberFilter] = useState<'all' | 'active' | 'zero_ads'>('all');

  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3200);
  }, []);

  const buildHeaders = useCallback(
    (includeJson = false, tokenOverride?: string | null): Record<string, string> => {
      const headers: Record<string, string> = {
        'X-Requested-With': 'LeafAdmin',
      };
      if (includeJson) headers['Content-Type'] = 'application/json';
      const initData = getTelegramInitData();
      if (initData) headers['x-telegram-init-data'] = initData;
      const effectiveToken = tokenOverride !== undefined ? tokenOverride : authToken;
      if (effectiveToken) headers.Authorization = `Bearer ${effectiveToken}`;
      return headers;
    },
    [authToken],
  );

  const loadOverview = useCallback(
    async (query = activeSearch, tokenOverride?: string | null) => {
      setLoadingOverview(true);
      try {
        const qs = query.trim() ? `?q=${encodeURIComponent(query.trim())}` : '';
        const res = await fetch(`/api/admin/overview${qs}`, {
          credentials: 'include',
          headers: buildHeaders(false, tokenOverride),
        });
        if (res.status === 401) {
          setAuthenticated(false);
          setAuthMode(null);
          setAuthToken(null);
          return;
        }
        const json = (await res.json()) as AdminOverviewPayload & { error?: string };
        if (!res.ok) {
          showToast('error', json.error || 'Failed to load admin overview.');
          return;
        }
        setOverview(json);
        if (json.settings) {
          setSettingsForm({
            supportUrl: json.settings.supportUrl || '',
            channelUrl: json.settings.channelUrl || '',
            paymentGroupUrl: json.settings.paymentGroupUrl || '',
            channelChatId: json.settings.channelChatId || '',
            paymentGroupChatId: json.settings.paymentGroupChatId || '',
            globalNotice: json.settings.globalNotice || '',
            autoPaymentPostsEnabled:
              typeof json.settings.autoPaymentPostsEnabled === 'boolean'
                ? json.settings.autoPaymentPostsEnabled
                : true,
            minWithdrawReferrals:
              typeof json.settings.minWithdrawReferrals === 'number'
                ? json.settings.minWithdrawReferrals
                : MIN_WITHDRAW_REFERRALS,
            adsgramBlockId: json.settings.adsgramBlockId || '',
            adsgramBlockId2: json.settings.adsgramBlockId2 || '',
            adsgramTaskBlockId: json.settings.adsgramTaskBlockId || '',
          });
        }
      } catch {
        showToast('error', 'Network error while loading dashboard.');
      } finally {
        setLoadingOverview(false);
      }
    },
    [activeSearch, buildHeaders, showToast],
  );

  useEffect(() => {
    initTelegramWebApp();
    let cancelled = false;

    const checkSession = async () => {
      try {
        const initHeaders: Record<string, string> = { 'X-Requested-With': 'LeafAdmin' };
        const initData = getTelegramInitData();
        if (initData) initHeaders['x-telegram-init-data'] = initData;

        const res = await fetch('/api/admin/session', {
          credentials: 'include',
          headers: initHeaders,
        });
        if (!res.ok) {
          if (!cancelled) setAuthenticated(false);
          return;
        }
        const data = (await res.json()) as SessionResponse;
        if (cancelled) return;
        setAuthenticated(Boolean(data.authenticated));
        setAuthMode(data.mode);
        setPasswordConfigured(Boolean(data.passwordConfigured));
        if (data.telegramId) {
          setBroadcastTestId((prev) => prev || String(data.telegramId));
        }
        if (data.authenticated) {
          setLoadingOverview(true);
          try {
            const ovRes = await fetch('/api/admin/overview', {
              credentials: 'include',
              headers: initHeaders,
            });
            if (!cancelled && ovRes.ok) {
              const ovJson = (await ovRes.json()) as AdminOverviewPayload;
              setOverview(ovJson);
              if (ovJson.settings) {
                setSettingsForm({
                  supportUrl: ovJson.settings.supportUrl || '',
                  channelUrl: ovJson.settings.channelUrl || '',
                  paymentGroupUrl: ovJson.settings.paymentGroupUrl || '',
                  channelChatId: ovJson.settings.channelChatId || '',
                  paymentGroupChatId: ovJson.settings.paymentGroupChatId || '',
                  globalNotice: ovJson.settings.globalNotice || '',
                  autoPaymentPostsEnabled:
                    typeof ovJson.settings.autoPaymentPostsEnabled === 'boolean'
                      ? ovJson.settings.autoPaymentPostsEnabled
                      : true,
                  minWithdrawReferrals:
                    typeof ovJson.settings.minWithdrawReferrals === 'number'
                      ? ovJson.settings.minWithdrawReferrals
                      : MIN_WITHDRAW_REFERRALS,
                  adsgramBlockId: ovJson.settings.adsgramBlockId || '',
                  adsgramBlockId2: ovJson.settings.adsgramBlockId2 || '',
                  adsgramTaskBlockId: ovJson.settings.adsgramTaskBlockId || '',
                });
              }
            }
          } finally {
            if (!cancelled) setLoadingOverview(false);
          }
        }
      } catch {
        if (!cancelled) setAuthenticated(false);
      } finally {
        if (!cancelled) setSessionLoading(false);
      }
    };

    void checkSession();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!passwordInput.trim()) {
      setLoginError('Please enter your admin password.');
      return;
    }
    setLoginBusy(true);
    setLoginError(null);
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(true, null),
        body: JSON.stringify({ password: passwordInput }),
      });
      const json = (await res.json()) as { ok?: boolean; token?: string; error?: string };
      if (!res.ok || !json.ok) {
        triggerHaptic('error');
        setLoginError(json.error || 'Invalid password.');
        return;
      }
      const nextToken = json.token || null;
      setAuthToken(nextToken);
      setAuthenticated(true);
      setAuthMode('password');
      setPasswordInput('');
      triggerHaptic('success');
      await loadOverview('', nextToken);
    } catch {
      setLoginError('Network error. Please try again.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/admin/logout', {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(false),
      });
    } catch {
      // ignore network error on logout
    }
    setAuthToken(null);
    setAuthenticated(false);
    setAuthMode(null);
    setOverview(null);
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = searchInput.trim().replace(/\D+/g, '');
    setSearchInput(cleaned);
    setActiveSearch(cleaned);
    void loadOverview(cleaned);
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setActiveSearch('');
    void loadOverview('');
  };

  const handleAddBalance = async (user: AdminUserRow) => {
    const amount = Number(balanceAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > 100000) {
      showToast('error', 'Enter a valid amount (৳1 – ৳100,000).');
      return;
    }
    setBusyUserId(user.id);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}/balance`, {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(true),
        body: JSON.stringify({ amountBdt: amount }),
      });
      const json = (await res.json()) as { ok?: boolean; user?: AdminUserRow; error?: string };
      if (!res.ok || !json.ok || !json.user) {
        triggerHaptic('error');
        showToast('error', json.error || 'Could not add balance.');
        return;
      }
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              users: prev.users.map((u) => (u.id === json.user!.id ? json.user! : u)),
            }
          : prev,
      );
      setBalanceTargetId(null);
      setBalanceAmount('');
      triggerHaptic('success');
      showToast('success', `Added ৳${amount.toFixed(2)} to ${user.firstName}`);
    } catch {
      showToast('error', 'Network error while updating balance.');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleBan = async (user: AdminUserRow) => {
    const nextBanned = !user.isBanned;
    setBusyUserId(user.id);
    try {
      const res = await fetch(`/api/admin/users/${encodeURIComponent(user.id)}/ban`, {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(true),
        body: JSON.stringify({ banned: nextBanned }),
      });
      const json = (await res.json()) as { ok?: boolean; user?: AdminUserRow; error?: string };
      if (!res.ok || !json.ok || !json.user) {
        triggerHaptic('error');
        showToast('error', json.error || 'Could not update ban status.');
        return;
      }
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              users: prev.users.map((u) => (u.id === json.user!.id ? json.user! : u)),
            }
          : prev,
      );
      triggerHaptic('success');
      showToast('success', nextBanned ? `${user.firstName} banned.` : `${user.firstName} unbanned.`);
    } catch {
      showToast('error', 'Network error while updating user.');
    } finally {
      setBusyUserId(null);
    }
  };

  const runWithdrawUidSearch = useCallback(
    async (rawUid: string) => {
      const cleaned = rawUid.trim();
      if (!/^\d{3,16}$/.test(cleaned)) {
        triggerHaptic('error');
        showToast('error', 'সঠিক Telegram UID (সংখ্যা) লিখুন।');
        return;
      }
      setWithdrawSearchBusy(true);
      setWithdrawSearchUid(cleaned);
      try {
        const res = await fetch(
          `/api/admin/withdrawals/search?uid=${encodeURIComponent(cleaned)}`,
          {
            credentials: 'include',
            headers: buildHeaders(false),
          },
        );
        const json = (await res.json()) as AdminWithdrawalsSearchPayload;
        if (!res.ok || !json.ok) {
          setWithdrawSearchResult({
            ok: false,
            user: null,
            withdrawals: [],
            error: json.error || 'No user found for this UID.',
          });
          triggerHaptic('error');
          return;
        }
        setWithdrawSearchResult(json);
        triggerHaptic('light');
      } catch {
        setWithdrawSearchResult({
          ok: false,
          user: null,
          withdrawals: [],
          error: 'Network error while searching withdrawals.',
        });
      } finally {
        setWithdrawSearchBusy(false);
      }
    },
    [buildHeaders, showToast],
  );

  const handleClearWithdrawUidSearch = () => {
    setWithdrawUidInput('');
    setWithdrawSearchUid('');
    setWithdrawSearchResult(null);
  };

  const handleProcessWithdrawal = async (withdrawalId: string, action: 'paid' | 'rejected') => {
    setBusyWithdrawalId(withdrawalId);
    try {
      const res = await fetch(
        `/api/admin/withdrawals/${encodeURIComponent(withdrawalId)}/process`,
        {
          method: 'POST',
          credentials: 'include',
          headers: buildHeaders(true),
          body: JSON.stringify({ action }),
        },
      );
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        triggerHaptic('error');
        showToast('error', json.error || 'Could not process withdrawal.');
        return;
      }
      triggerHaptic('success');
      showToast(
        'success',
        action === 'paid' ? 'Withdrawal marked as Paid.' : 'Withdrawal rejected & refunded.',
      );
      await loadOverview(activeSearch);
      if (withdrawSearchUid) {
        await runWithdrawUidSearch(withdrawSearchUid);
      }
    } catch {
      showToast('error', 'Network error while processing withdrawal.');
    } finally {
      setBusyWithdrawalId(null);
    }
  };

  const handleCopyAccount = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      triggerHaptic('light');
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === id ? null : curr));
      }, 1800);
    } catch {
      showToast('error', 'Could not copy to clipboard.');
    }
  };

  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(true),
        body: JSON.stringify(settingsForm),
      });
      const json = (await res.json()) as { ok?: boolean; settings?: AppSettings; error?: string };
      if (!res.ok || !json.ok) {
        triggerHaptic('error');
        showToast('error', json.error || 'Could not save settings.');
        return;
      }
      if (json.settings) {
        setSettingsForm({
          supportUrl: json.settings.supportUrl,
          channelUrl: json.settings.channelUrl,
          paymentGroupUrl: json.settings.paymentGroupUrl,
          channelChatId: json.settings.channelChatId || '',
          paymentGroupChatId: json.settings.paymentGroupChatId || '',
          globalNotice: json.settings.globalNotice,
          autoPaymentPostsEnabled:
            typeof json.settings.autoPaymentPostsEnabled === 'boolean'
              ? json.settings.autoPaymentPostsEnabled
              : true,
          minWithdrawReferrals:
            typeof json.settings.minWithdrawReferrals === 'number'
              ? json.settings.minWithdrawReferrals
              : MIN_WITHDRAW_REFERRALS,
          adsgramBlockId: json.settings.adsgramBlockId || '',
          adsgramBlockId2: json.settings.adsgramBlockId2 || '',
          adsgramTaskBlockId: json.settings.adsgramTaskBlockId || '',
        });
        setOverview((prev) => (prev ? { ...prev, settings: json.settings } : prev));
      }
      triggerHaptic('success');
      showToast('success', 'Settings saved successfully!');
    } catch {
      showToast('error', 'Network error while saving settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestPaymentGroup = async () => {
    setTestingGroupPost(true);
    setTestPostResult(null);
    try {
      const res = await fetch('/api/admin/settings/test-payment-group', {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(true),
        body: JSON.stringify({
          paymentGroupChatId: settingsForm.paymentGroupChatId || '',
          paymentGroupUrl: settingsForm.paymentGroupUrl || '',
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        chatId?: string;
        error?: string;
      };
      if (!res.ok || !json.ok) {
        triggerHaptic('error');
        setTestPostResult({
          ok: false,
          message: json.error || 'Could not post test message to Payment Group.',
        });
        return;
      }
      triggerHaptic('success');
      setTestPostResult({
        ok: true,
        message: `Test post sent successfully to ${json.chatId || 'Payment Group'}!`,
      });
    } catch {
      setTestPostResult({
        ok: false,
        message: 'Network error while contacting Telegram API.',
      });
    } finally {
      setTestingGroupPost(false);
    }
  };

  const handleSendSampleAutoPost = async () => {
    setSendingSamplePost(true);
    setTestPostResult(null);
    try {
      const res = await fetch('/api/admin/settings/trigger-auto-post', {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(true),
        body: JSON.stringify({}),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        sample?: { userName: string; method: string; amountBdt: number; status: string };
      };
      if (!res.ok || !json.ok) {
        triggerHaptic('error');
        setTestPostResult({
          ok: false,
          message: json.error || 'Could not send sample auto post.',
        });
        return;
      }
      triggerHaptic('success');
      const s = json.sample;
      setTestPostResult({
        ok: true,
        message: s
          ? `Auto post sent: ${s.method} · ৳${s.amountBdt} (${s.status})`
          : 'Sample Bangla auto-post sent to Payment Group!',
      });
    } catch {
      setTestPostResult({
        ok: false,
        message: 'Network error while sending auto post.',
      });
    } finally {
      setSendingSamplePost(false);
    }
  };

  const fetchBroadcastStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/broadcast/status', {
        credentials: 'include',
        headers: buildHeaders(false),
      });
      if (!res.ok) return;
      const json = (await res.json()) as { ok?: boolean; job?: AdminBroadcastJob | null };
      if (json.ok) {
        setBroadcastJob(json.job ?? null);
      }
    } catch {
      // ignore transient poll error
    }
  }, [buildHeaders]);

  const fetchPendingBroadcastCount = useCallback(
    async (hoursValue?: number) => {
      const targetHours = Math.max(1, Math.min(720, Math.round(hoursValue ?? broadcastPendingHours)));
      setPendingCountLoading(true);
      try {
        const res = await fetch(`/api/admin/broadcast/pending-count?hours=${targetHours}`, {
          credentials: 'include',
          headers: buildHeaders(false),
        });
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok?: boolean;
          count?: number;
          withdrawalCount?: number;
          minHours?: number;
        };
        if (json.ok && typeof json.count === 'number') {
          setPendingBroadcastSummary({
            count: json.count,
            withdrawalCount: json.withdrawalCount ?? json.count,
            minHours: json.minHours ?? targetHours,
          });
        }
      } catch {
        // ignore transient fetch error
      } finally {
        setPendingCountLoading(false);
      }
    },
    [broadcastPendingHours, buildHeaders],
  );

  useEffect(() => {
    if (!authenticated || tab !== 'broadcast') return;
    void fetchBroadcastStatus();
    void fetchPendingBroadcastCount(broadcastPendingHours);
  }, [authenticated, tab, fetchBroadcastStatus, fetchPendingBroadcastCount, broadcastPendingHours]);

  useEffect(() => {
    if (!authenticated || broadcastJob?.status !== 'running') return;
    const timer = window.setInterval(() => {
      void fetchBroadcastStatus();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [authenticated, broadcastJob?.status, fetchBroadcastStatus]);

  const handleSendBroadcast = async (testOnly: boolean) => {
    if (!broadcastMessage.trim()) {
      setBroadcastFeedback({ ok: false, text: 'অনুগ্রহ করে ব্রডকাস্ট মেসেজ লিখুন।' });
      return;
    }
    if (testOnly && !broadcastTestId.trim()) {
      setBroadcastFeedback({ ok: false, text: 'Test DM পাঠাতে আপনার Telegram User ID লিখুন।' });
      return;
    }

    if (testOnly) setBroadcastTestBusy(true);
    else setBroadcastBusy(true);
    setBroadcastFeedback(null);

    try {
      const res = await fetch('/api/admin/broadcast', {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(true),
        body: JSON.stringify({
          message: broadcastMessage,
          includeMiniAppButton: broadcastIncludeAppBtn,
          customButtonText: broadcastBtnText.trim(),
          customButtonUrl: broadcastBtnUrl.trim(),
          target: broadcastTarget,
          minPendingHours: broadcastPendingHours,
          ...(testOnly ? { testTelegramId: broadcastTestId.trim() } : {}),
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        testSent?: boolean;
        job?: AdminBroadcastJob;
      };
      if (!res.ok || !json.ok) {
        triggerHaptic('error');
        setBroadcastFeedback({
          ok: false,
          text: json.error || 'Could not send broadcast.',
        });
        return;
      }

      triggerHaptic('success');
      if (json.testSent) {
        setBroadcastFeedback({
          ok: true,
          text: `Test DM সফলভাবে ${broadcastTestId.trim()} আইডিতে পাঠানো হয়েছে!`,
        });
      } else if (json.job) {
        setBroadcastJob(json.job);
        setBroadcastFeedback({
          ok: true,
          text: `${json.job.total} জন ইউজারের কাছে ব্রডকাস্ট শুরু হয়েছে!`,
        });
      }
    } catch {
      setBroadcastFeedback({ ok: false, text: 'Network error while sending broadcast.' });
    } finally {
      setBroadcastTestBusy(false);
      setBroadcastBusy(false);
    }
  };

  const handleGenerateGiftCode = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 5; i++) {
      suffix += chars[Math.floor(Math.random() * chars.length)];
    }
    setGiftCodeInput(`LEAF${suffix}`);
    triggerHaptic('light');
  };

  const handleCreateGiftCode = async (e: FormEvent) => {
    e.preventDefault();
    const cleanCode = giftCodeInput.trim().toUpperCase();
    const rewardBdt = Number(giftRewardInput);
    const maxClaims = Math.floor(Number(giftMaxClaimsInput));

    if (!cleanCode) {
      showToast('error', 'অনুগ্রহ করে গিফট কোড লিখুন।');
      return;
    }
    if (!Number.isFinite(rewardBdt) || rewardBdt < 0.1 || rewardBdt > 10000) {
      showToast('error', 'প্রতি জন কত টাকা পাবে তা সঠিকভাবে লিখুন (৳0.10 – ৳10,000)।');
      return;
    }
    if (!Number.isFinite(maxClaims) || maxClaims < 1 || maxClaims > 100000) {
      showToast('error', 'কতজন পাবে তা সঠিকভাবে লিখুন (১ – ১,০০,০০০)।');
      return;
    }

    setCreatingGiftCode(true);
    try {
      const res = await fetch('/api/admin/gift-codes', {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(true),
        body: JSON.stringify({ code: cleanCode, rewardBdt, maxClaims }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        giftCode?: GiftCodeItem;
      };
      if (!res.ok || !json.ok || !json.giftCode) {
        triggerHaptic('error');
        showToast('error', json.error || 'Could not create gift code.');
        return;
      }
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              giftCodes: [json.giftCode!, ...(prev.giftCodes || [])],
            }
          : prev,
      );
      setGiftCodeInput('');
      triggerHaptic('success');
      showToast('success', `Gift Code "${json.giftCode.code}" created!`);
    } catch {
      showToast('error', 'Network error while creating gift code.');
    } finally {
      setCreatingGiftCode(false);
    }
  };

  const loadUserAudit = useCallback(
    async (rawUid: string, switchToAuditTab = true) => {
      const cleaned = rawUid.trim();
      if (!cleaned) {
        setAuditError('অনুগ্রহ করে ইউজারের Telegram UID লিখুন।');
        return;
      }
      if (switchToAuditTab) setTab('audit');
      setAuditQuery(cleaned);
      setAuditLoading(true);
      setAuditError(null);
      try {
        const res = await fetch(`/api/admin/user-audit?uid=${encodeURIComponent(cleaned)}`, {
          credentials: 'include',
          headers: buildHeaders(false),
        });
        const json = (await res.json()) as {
          ok?: boolean;
          error?: string;
          audit?: AdminUserAuditPayload;
        };
        if (!res.ok || !json.ok || !json.audit) {
          setAuditData(null);
          setAuditError(json.error || 'এই UID দিয়ে কোনো ইউজার পাওয়া যায়নি।');
          return;
        }
        setAuditData(json.audit);
        setAuditMemberFilter('all');
      } catch {
        setAuditError('নেটওয়ার্ক সমস্যা হয়েছে, আবার চেষ্টা করুন।');
      } finally {
        setAuditLoading(false);
      }
    },
    [buildHeaders],
  );

  const handleToggleGiftCode = async (item: GiftCodeItem) => {
    setBusyGiftCodeId(item.id);
    try {
      const res = await fetch(`/api/admin/gift-codes/${encodeURIComponent(item.id)}/toggle`, {
        method: 'POST',
        credentials: 'include',
        headers: buildHeaders(true),
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        error?: string;
        giftCode?: GiftCodeItem;
      };
      if (!res.ok || !json.ok || !json.giftCode) {
        triggerHaptic('error');
        showToast('error', json.error || 'Could not update gift code.');
        return;
      }
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              giftCodes: (prev.giftCodes || []).map((g) =>
                g.id === json.giftCode!.id ? json.giftCode! : g,
              ),
            }
          : prev,
      );
      triggerHaptic('success');
      showToast(
        'success',
        json.giftCode.isActive ? `${item.code} resumed.` : `${item.code} paused.`,
      );
    } catch {
      showToast('error', 'Network error while updating gift code.');
    } finally {
      setBusyGiftCodeId(null);
    }
  };

  const handleDeleteGiftCode = async (item: GiftCodeItem) => {
    setBusyGiftCodeId(item.id);
    try {
      const res = await fetch(`/api/admin/gift-codes/${encodeURIComponent(item.id)}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: buildHeaders(false),
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        triggerHaptic('error');
        showToast('error', json.error || 'Could not delete gift code.');
        return;
      }
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              giftCodes: (prev.giftCodes || []).filter((g) => g.id !== item.id),
            }
          : prev,
      );
      triggerHaptic('success');
      showToast('success', `${item.code} deleted.`);
    } catch {
      showToast('error', 'Network error while deleting gift code.');
    } finally {
      setBusyGiftCodeId(null);
    }
  };

  if (sessionLoading) {
    return (
      <div className="leaf-canvas-bg flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <div className="leaf-card-soft flex h-18 w-18 items-center justify-center">
          <LeafLogo size={48} animated />
        </div>
        <p className="mt-4 text-sm font-semibold text-[#506C5B]">Checking admin access...</p>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <div className="leaf-canvas-bg relative flex min-h-screen items-center justify-center p-4">
        <AmbientLeafBackdrop />
        <div className="leaf-card relative z-10 w-full max-w-md p-6 sm:p-8">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[#CBE6D0] bg-[#EBF7EE]">
              <LeafLogo size={42} animated />
            </div>
            <h1 className="mt-4 text-xl font-extrabold tracking-tight text-[#0C2316]">
              Leaf | তরু Admin
            </h1>
            <p className="mt-1 text-xs text-[#506C5B]">
              Sign in with your admin password, or open inside Telegram from an authorized admin account.
            </p>
          </div>

          {!passwordConfigured && (
            <div className="mt-5 rounded-2xl border border-[#F2D9A6] bg-[#FFF8EB] p-3.5 text-left text-xs text-[#92400E]">
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-bold">Password login not configured</p>
                  <p className="mt-0.5 leading-relaxed">
                    Set <span className="font-mono font-semibold">ADMIN_PASSWORD</span> in your
                    server <span className="font-mono">.env</span> and restart to enable password
                    access.
                  </p>
                </div>
              </div>
            </div>
          )}

          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="admin-password"
                className="mb-1.5 block text-xs font-semibold text-[#0C2316]"
              >
                Admin Password
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? 'text' : 'password'}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="Enter admin password"
                  autoComplete="current-password"
                  disabled={!passwordConfigured || loginBusy}
                  className="h-11 w-full rounded-xl border border-[#CBE6D0] bg-white pl-3.5 pr-10 text-sm text-[#0C2316] outline-none transition-colors focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15 disabled:bg-[#F3F8F4] disabled:text-[#7D9485]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-[#506C5B] hover:text-[#0C2316]"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {loginError && (
              <div className="flex items-center gap-2 rounded-xl border border-[#F5C6C6] bg-[#FEF2F2] px-3 py-2.5 text-xs font-medium text-[#B91C1C]">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={!passwordConfigured || loginBusy}
              className="leaf-btn-primary flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold disabled:opacity-60"
            >
              {loginBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Signing in...
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4" />
                  Sign In to Admin
                </>
              )}
            </button>
          </form>

          <div className="mt-5 text-center">
            <a
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#15803D] hover:underline"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Leaf | তরু
            </a>
          </div>
        </div>
      </div>
    );
  }

  const stats = overview?.stats || {
    totalUsers: 0,
    todayUsers: 0,
    totalAdsWatched: 0,
    todayAdsWatched: 0,
    pendingWithdrawalsCount: 0,
  };
  const users = overview?.users || [];
  const pendingWithdrawals = overview?.pendingWithdrawals || [];
  const giftCodes = overview?.giftCodes || [];

  return (
    <div className="leaf-canvas-bg relative min-h-screen pb-14 text-[#0C2316]">
      <AmbientLeafBackdrop />

      {/* Header */}
      <header className="sticky top-0 z-30 border-b border-[#D2E8D6] bg-[#F4FAF5]/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <LeafLogo size={28} animated={false} />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="truncate text-base font-extrabold tracking-tight text-[#0C2316]">
                  Leaf | তরু
                </span>
                <span className="rounded-md bg-[#E6F6EA] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#15803D]">
                  Admin
                </span>
              </div>
              <p className="truncate text-[11px] text-[#506C5B]">
                {authMode === 'telegram' ? 'Verified Telegram Admin' : 'Password Session'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => void loadOverview(activeSearch)}
              disabled={loadingOverview}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#CBE6D0] bg-white text-[#15803D] transition-colors hover:bg-[#ECF8EE] disabled:opacity-50"
              aria-label="Refresh dashboard"
            >
              <RefreshCw className={`h-4 w-4 ${loadingOverview ? 'animate-spin' : ''}`} />
            </button>
            <a
              href="/"
              className="flex h-9 items-center gap-1.5 rounded-xl border border-[#CBE6D0] bg-white px-3 text-xs font-semibold text-[#0C2316] transition-colors hover:bg-[#ECF8EE]"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-[#15803D]" />
              <span className="hidden sm:inline">App</span>
            </a>
            {authMode === 'password' && (
              <button
                type="button"
                onClick={handleLogout}
                className="flex h-9 items-center gap-1.5 rounded-xl border border-[#F2CCCC] bg-[#FFF5F5] px-3 text-xs font-semibold text-[#B91C1C] transition-colors hover:bg-[#FEE8E8]"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Logout</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-5xl space-y-5 px-4 pt-5 sm:px-6">
        {/* 4 KPI Cards */}
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          <div className="leaf-balance-surface p-4">
            <div className="flex items-center justify-between text-[#506C5B]">
              <span className="text-xs font-semibold">Total Users</span>
              <Users className="h-4 w-4 text-[#15803D]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-extrabold text-[#0C2316]">
              {stats.totalUsers.toLocaleString()}
            </p>
          </div>

          <div className="leaf-card-soft p-4">
            <div className="flex items-center justify-between text-[#506C5B]">
              <span className="text-xs font-semibold">Today Users</span>
              <Users className="h-4 w-4 text-[#059669]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-extrabold text-[#15803D]">
              +{stats.todayUsers.toLocaleString()}
            </p>
          </div>

          <div className="leaf-balance-surface p-4">
            <div className="flex items-center justify-between text-[#506C5B]">
              <span className="text-xs font-semibold">Total Ads Watched</span>
              <Tv className="h-4 w-4 text-[#0F766E]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-extrabold text-[#0C2316]">
              {stats.totalAdsWatched.toLocaleString()}
            </p>
          </div>

          <div className="leaf-card-soft p-4">
            <div className="flex items-center justify-between text-[#506C5B]">
              <span className="text-xs font-semibold">Today Ads Watched</span>
              <Tv className="h-4 w-4 text-[#059669]" />
            </div>
            <p className="tabular-nums mt-2 text-2xl font-extrabold text-[#0F766E]">
              +{stats.todayAdsWatched.toLocaleString()}
            </p>
          </div>
        </section>

        {/* Tab Switcher */}
        <section className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#D2E8D6] bg-white/90 p-1.5 sm:grid-cols-6">
          <button
            type="button"
            onClick={() => setTab('users')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all sm:text-sm ${
              tab === 'users'
                ? 'leaf-tint-emerald text-white'
                : 'text-[#506C5B] hover:bg-[#EFF7F1] hover:text-[#0C2316]'
            }`}
          >
            <Users className="h-4 w-4" />
            Users ({users.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all sm:text-sm ${
              tab === 'audit'
                ? 'leaf-tint-emerald text-white'
                : 'text-[#506C5B] hover:bg-[#EFF7F1] hover:text-[#0C2316]'
            }`}
          >
            <FileSearch className="h-4 w-4" />
            User Audit
          </button>
          <button
            type="button"
            onClick={() => setTab('withdrawals')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all sm:text-sm ${
              tab === 'withdrawals'
                ? 'leaf-tint-emerald text-white'
                : 'text-[#506C5B] hover:bg-[#EFF7F1] hover:text-[#0C2316]'
            }`}
          >
            <Wallet className="h-4 w-4" />
            <span>Withdrawals</span>
            <span
              className={`tabular-nums rounded-full px-1.5 py-0.5 text-[11px] font-extrabold ${
                tab === 'withdrawals'
                  ? 'bg-white/20 text-white'
                  : stats.pendingWithdrawalsCount > 0
                    ? 'bg-[#FEF3C7] text-[#B45309]'
                    : 'bg-[#EFF7F1] text-[#506C5B]'
              }`}
            >
              {stats.pendingWithdrawalsCount}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab('broadcast')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all sm:text-sm ${
              tab === 'broadcast'
                ? 'leaf-tint-emerald text-white'
                : 'text-[#506C5B] hover:bg-[#EFF7F1] hover:text-[#0C2316]'
            }`}
          >
            <Send className="h-4 w-4" />
            <span>Broadcast</span>
            {broadcastJob?.status === 'running' && (
              <span className="h-2 w-2 animate-pulse rounded-full bg-[#FDE047]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('giftcodes')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all sm:text-sm ${
              tab === 'giftcodes'
                ? 'leaf-tint-emerald text-white'
                : 'text-[#506C5B] hover:bg-[#EFF7F1] hover:text-[#0C2316]'
            }`}
          >
            <Gift className="h-4 w-4" />
            <span>Codes ({giftCodes.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('settings')}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition-all sm:text-sm ${
              tab === 'settings'
                ? 'leaf-tint-emerald text-white'
                : 'text-[#506C5B] hover:bg-[#EFF7F1] hover:text-[#0C2316]'
            }`}
          >
            <Settings className="h-4 w-4" />
            <span>Settings</span>
          </button>
        </section>

        {/* Users Management Tab */}
        {tab === 'users' && (
          <section className="space-y-4">
            <form onSubmit={handleSearchSubmit} className="leaf-card-soft flex items-center gap-2 p-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#506C5B]" />
                <input
                  type="text"
                  inputMode="numeric"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search by Telegram User ID (e.g. 7760352532)"
                  className="h-10 w-full rounded-xl border border-[#D2E8D6] bg-white pl-9 pr-8 text-sm text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                />
                {searchInput && (
                  <button
                    type="button"
                    onClick={handleClearSearch}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[#506C5B] hover:text-[#0C2316]"
                    aria-label="Clear search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                className="leaf-btn-primary h-10 shrink-0 rounded-xl px-4 text-xs font-bold"
              >
                Search
              </button>
            </form>

            {activeSearch && (
              <div className="flex items-center justify-between px-1 text-xs text-[#506C5B]">
                <span>
                  Showing results for TG ID:{' '}
                  <strong className="font-mono text-[#0C2316]">{activeSearch}</strong>
                </span>
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="font-semibold text-[#15803D] hover:underline"
                >
                  Show all
                </button>
              </div>
            )}

            {loadingOverview && !overview ? (
              <div className="leaf-card-soft flex items-center justify-center gap-2 p-10 text-sm text-[#506C5B]">
                <Loader2 className="h-4 w-4 animate-spin text-[#15803D]" />
                Loading users...
              </div>
            ) : users.length === 0 ? (
              <div className="leaf-card-soft p-10 text-center">
                <Users className="mx-auto h-8 w-8 text-[#96B8A0]" />
                <p className="mt-2 text-sm font-bold text-[#0C2316]">No users found</p>
                <p className="mt-1 text-xs text-[#506C5B]">
                  {activeSearch
                    ? 'Check the Telegram User ID and try again.'
                    : 'Registered members will appear here.'}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {users.map((user) => {
                  const isBusy = busyUserId === user.id;
                  const isAdding = balanceTargetId === user.id;

                  return (
                    <div key={user.id} className="leaf-card p-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-extrabold text-[#0C2316]">
                              {`${user.firstName} ${user.lastName}`.trim() || 'Member'}
                            </h3>
                            {user.username && (
                              <span className="text-xs font-medium text-[#506C5B]">
                                @{user.username}
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                                user.isBanned
                                  ? 'bg-[#FEE2E2] text-[#B91C1C]'
                                  : 'bg-[#E6F6EA] text-[#15803D]'
                              }`}
                            >
                              {user.isBanned ? 'Banned' : 'Active'}
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-xs text-[#506C5B]">
                            TG ID: <span className="font-semibold text-[#0C2316]">{user.telegramId}</span>
                          </p>

                          <div className="mt-3 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                            <div className="rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] px-2.5 py-2">
                              <span className="block text-[10px] font-semibold uppercase text-[#506C5B]">
                                Balance
                              </span>
                              <span className="tabular-nums font-extrabold text-[#15803D]">
                                ৳{user.balanceBdt.toFixed(2)}
                              </span>
                            </div>
                            <div className="rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] px-2.5 py-2">
                              <span className="block text-[10px] font-semibold uppercase text-[#506C5B]">
                                Earned
                              </span>
                              <span className="tabular-nums font-bold text-[#0C2316]">
                                ৳{user.totalEarnedBdt.toFixed(2)}
                              </span>
                            </div>
                            <div className="rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] px-2.5 py-2">
                              <span className="block text-[10px] font-semibold uppercase text-[#506C5B]">
                                Ads
                              </span>
                              <span className="tabular-nums font-bold text-[#0C2316]">
                                {user.adsWatched}
                              </span>
                            </div>
                            <div className="rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] px-2.5 py-2">
                              <span className="block text-[10px] font-semibold uppercase text-[#506C5B]">
                                Refs
                              </span>
                              <span className="tabular-nums font-bold text-[#0C2316]">
                                {user.referralCount}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => void loadUserAudit(String(user.telegramId), true)}
                            className="flex h-9 items-center gap-1.5 rounded-xl border border-[#C7DCEB] bg-[#EFF7FD] px-3 text-xs font-bold text-[#0369A1] transition-colors hover:bg-[#E0F0FA]"
                          >
                            <FileSearch className="h-3.5 w-3.5" />
                            Audit
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              if (isAdding) {
                                setBalanceTargetId(null);
                                setBalanceAmount('');
                              } else {
                                setBalanceTargetId(user.id);
                                setBalanceAmount('');
                              }
                            }}
                            className="flex h-9 items-center gap-1.5 rounded-xl border border-[#BFE3C6] bg-[#EBF7EE] px-3 text-xs font-bold text-[#15803D] transition-colors hover:bg-[#DCF1E1] disabled:opacity-60"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            Add Balance
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleBan(user)}
                            className={`flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors disabled:opacity-60 ${
                              user.isBanned
                                ? 'border-[#BFE3C6] bg-white text-[#15803D] hover:bg-[#ECF8EE]'
                                : 'border-[#F3CCCC] bg-[#FFF5F5] text-[#B91C1C] hover:bg-[#FEE8E8]'
                            }`}
                          >
                            <Ban className="h-3.5 w-3.5" />
                            {user.isBanned ? 'Unban' : 'Ban'}
                          </button>
                        </div>
                      </div>

                      {isAdding && (
                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#DFEFE2] pt-3">
                          <input
                            type="number"
                            min="1"
                            max="100000"
                            step="0.01"
                            value={balanceAmount}
                            onChange={(e) => setBalanceAmount(e.target.value)}
                            placeholder="Amount in ৳ (e.g. 50)"
                            className="h-9 flex-1 min-w-[150px] rounded-xl border border-[#CBE6D0] bg-white px-3 text-xs font-semibold text-[#0C2316] outline-none focus:border-[#15803D]"
                          />
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleAddBalance(user)}
                            className="leaf-btn-primary flex h-9 items-center gap-1.5 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
                          >
                            {isBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                            Credit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setBalanceTargetId(null);
                              setBalanceAmount('');
                            }}
                            className="h-9 rounded-xl border border-[#D2E8D6] bg-white px-3 text-xs font-semibold text-[#506C5B]"
                          >
                            Cancel
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* User Audit Tab */}
        {tab === 'audit' && (
          <section className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void loadUserAudit(auditQuery, false);
              }}
              className="leaf-card-soft flex items-center gap-2 p-3"
            >
              <div className="relative flex-1">
                <FileSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#506C5B]" />
                <input
                  type="text"
                  value={auditQuery}
                  onChange={(e) => setAuditQuery(e.target.value)}
                  placeholder="User UID লিখুন (যেমন: 7760352532) অথবা @username"
                  className="h-10 w-full rounded-xl border border-[#D2E8D6] bg-white pl-9 pr-8 text-sm text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                />
                {auditQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setAuditQuery('');
                      setAuditData(null);
                      setAuditError(null);
                    }}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[#506C5B] hover:text-[#0C2316]"
                    aria-label="Clear UID"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <button
                type="submit"
                disabled={auditLoading}
                className="leaf-btn-primary flex h-10 shrink-0 items-center gap-1.5 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
              >
                {auditLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    খোঁজা হচ্ছে...
                  </>
                ) : (
                  <>
                    <Search className="h-3.5 w-3.5" />
                    Audit User
                  </>
                )}
              </button>
            </form>

            {auditError && (
              <div className="flex items-start gap-2 rounded-2xl border border-[#F3CCCC] bg-[#FFF5F5] p-3.5 text-xs font-semibold text-[#B91C1C]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{auditError}</span>
              </div>
            )}

            {!auditData && !auditLoading && !auditError && (
              <div className="leaf-card-soft p-10 text-center">
                <FileSearch className="mx-auto h-9 w-9 text-[#96B8A0]" />
                <p className="mt-2.5 text-sm font-extrabold text-[#0C2316]">
                  ইউজার অডিট (UID Search)
                </p>
                <p className="mt-1 text-xs text-[#506C5B]">
                  যেকোনো ইউজারের Telegram UID লিখে সার্চ করলে তার সব তথ্য, কাদের রেফার করেছে এবং কোন মেম্বার কতগুলো অ্যাড দেখেছে সব একসাথে দেখা যাবে।
                </p>
              </div>
            )}

            {auditData && (
              <div className="space-y-4">
                {/* 1. User Identity & Core Profile */}
                <div className="leaf-card p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-extrabold text-[#0C2316]">
                          {`${auditData.user.firstName} ${auditData.user.lastName}`.trim() || 'Member'}
                        </h3>
                        {auditData.user.username && (
                          <span className="text-xs font-semibold text-[#506C5B]">
                            @{auditData.user.username}
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                            auditData.user.isBanned
                              ? 'bg-[#FEE2E2] text-[#B91C1C]'
                              : 'bg-[#E6F6EA] text-[#15803D]'
                          }`}
                        >
                          {auditData.user.isBanned ? 'Banned' : 'Active'}
                        </span>
                      </div>

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#506C5B]">
                        <span>
                          TG UID:{' '}
                          <strong className="font-mono text-[#0C2316]">
                            {auditData.user.telegramId}
                          </strong>
                        </span>
                        <span>
                          Ref Code:{' '}
                          <strong className="font-mono text-[#0C2316]">
                            {auditData.user.referralCode}
                          </strong>
                        </span>
                        <span>Joined: {formatDateTime(auditData.user.createdAt)}</span>
                      </div>

                      {auditData.referredByUser && (
                        <div className="mt-2.5 inline-flex flex-wrap items-center gap-1.5 rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] px-3 py-1.5 text-xs">
                          <span className="text-[#506C5B]">রেফার করেছে:</span>
                          <span className="font-bold text-[#0C2316]">
                            {`${auditData.referredByUser.firstName} ${auditData.referredByUser.lastName}`.trim()}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              void loadUserAudit(String(auditData.referredByUser!.telegramId), false)
                            }
                            className="font-mono font-bold text-[#0369A1] hover:underline"
                          >
                            (UID: {auditData.referredByUser.telegramId})
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void loadUserAudit(String(auditData.user.telegramId), false)}
                        className="flex h-9 items-center gap-1.5 rounded-xl border border-[#CBE6D0] bg-white px-3 text-xs font-bold text-[#15803D] hover:bg-[#ECF8EE]"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${auditLoading ? 'animate-spin' : ''}`} />
                        Refresh
                      </button>
                      <button
                        type="button"
                        disabled={busyUserId === auditData.user.id}
                        onClick={async () => {
                          await handleToggleBan({
                            id: auditData.user.id,
                            telegramId: auditData.user.telegramId,
                            username: auditData.user.username,
                            firstName: auditData.user.firstName,
                            lastName: auditData.user.lastName,
                            balanceBdt: auditData.user.balanceBdt,
                            totalEarnedBdt: auditData.user.totalEarnedBdt,
                            totalWithdrawnBdt: auditData.user.totalWithdrawnBdt,
                            adsWatched: auditData.user.adsWatched,
                            referralCount: auditData.user.referralCount,
                            isBanned: Boolean(auditData.user.isBanned),
                            createdAt: auditData.user.createdAt,
                          });
                          void loadUserAudit(String(auditData.user.telegramId), false);
                        }}
                        className={`flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors disabled:opacity-60 ${
                          auditData.user.isBanned
                            ? 'border-[#BFE3C6] bg-white text-[#15803D] hover:bg-[#ECF8EE]'
                            : 'border-[#F3CCCC] bg-[#FFF5F5] text-[#B91C1C] hover:bg-[#FEE8E8]'
                        }`}
                      >
                        <Ban className="h-3.5 w-3.5" />
                        {auditData.user.isBanned ? 'Unban' : 'Ban User'}
                      </button>
                    </div>
                  </div>

                  {/* All User Financial & Activity Stats */}
                  <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] p-3">
                      <span className="block text-[10px] font-semibold uppercase text-[#506C5B]">
                        Current Balance
                      </span>
                      <span className="mt-0.5 block text-base font-extrabold text-[#15803D] tabular-nums">
                        ৳{auditData.user.balanceBdt.toFixed(2)}
                      </span>
                    </div>
                    <div className="rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] p-3">
                      <span className="block text-[10px] font-semibold uppercase text-[#506C5B]">
                        Total Earned
                      </span>
                      <span className="mt-0.5 block text-base font-extrabold text-[#0C2316] tabular-nums">
                        ৳{auditData.user.totalEarnedBdt.toFixed(2)}
                      </span>
                    </div>
                    <div className="rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] p-3">
                      <span className="block text-[10px] font-semibold uppercase text-[#506C5B]">
                        Total Withdrawn
                      </span>
                      <span className="mt-0.5 block text-base font-extrabold text-[#0C2316] tabular-nums">
                        ৳{auditData.user.totalWithdrawnBdt.toFixed(2)}
                      </span>
                    </div>
                    <div className="rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] p-3">
                      <span className="block text-[10px] font-semibold uppercase text-[#506C5B]">
                        Ref Earnings
                      </span>
                      <span className="mt-0.5 block text-base font-extrabold text-[#0F766E] tabular-nums">
                        ৳{auditData.user.referralEarningsBdt.toFixed(2)}
                      </span>
                    </div>
                    <div className="rounded-xl border border-[#C7DCEB] bg-[#F2F9FD] p-3">
                      <span className="block text-[10px] font-semibold uppercase text-[#0369A1]">
                        Ads Watched (নিজে)
                      </span>
                      <span className="mt-0.5 block text-base font-extrabold text-[#0369A1] tabular-nums">
                        {auditData.user.adsWatched}
                      </span>
                    </div>
                    <div className="rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] p-3">
                      <span className="block text-[10px] font-semibold uppercase text-[#506C5B]">
                        Tasks Completed
                      </span>
                      <span className="mt-0.5 block text-base font-extrabold text-[#0C2316] tabular-nums">
                        {auditData.user.tasksCompleted}
                      </span>
                    </div>
                    <div className="rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] p-3">
                      <span className="block text-[10px] font-semibold uppercase text-[#506C5B]">
                        Total Referrals
                      </span>
                      <span className="mt-0.5 block text-base font-extrabold text-[#15803D] tabular-nums">
                        {auditData.referredMembersSummary.totalMembers}
                      </span>
                    </div>
                    <div className="rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] p-3">
                      <span className="block text-[10px] font-semibold uppercase text-[#506C5B]">
                        Streak / Tree Stage
                      </span>
                      <span className="mt-0.5 block text-base font-extrabold text-[#0C2316] tabular-nums">
                        {auditData.user.leafStreak}d · Lv.{auditData.user.treeStage}
                      </span>
                    </div>
                  </div>

                  {/* Device / Multi-Account Check Info */}
                  {auditData.deviceInfo.deviceCount > 0 && (
                    <div
                      className={`mt-3.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                        auditData.deviceInfo.linkedTelegramIds.length > 1 ||
                        auditData.deviceInfo.blockedReferralAttempts > 0
                          ? 'border-[#F5D799] bg-[#FFFBEB] text-[#92400E]'
                          : 'border-[#DCEEE0] bg-[#F8FCF9] text-[#506C5B]'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        <ShieldAlert className="h-4 w-4 shrink-0" />
                        <span>
                          <b>Device Bindings:</b> {auditData.deviceInfo.deviceCount} ·{' '}
                          <b>Linked UIDs:</b>{' '}
                          <span className="font-mono">
                            {auditData.deviceInfo.linkedTelegramIds.join(', ')}
                          </span>
                        </span>
                      </div>
                      {auditData.deviceInfo.blockedReferralAttempts > 0 && (
                        <span className="rounded-full bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-extrabold text-[#B91C1C]">
                          Blocked Ref Attempts: {auditData.deviceInfo.blockedReferralAttempts}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. Referred Members & Ad-Watch Audit */}
                <div className="leaf-card p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCECE0] pb-3.5">
                    <div>
                      <h3 className="text-sm font-extrabold text-[#0C2316]">
                        কাদের রেফার করেছে ও কে কতগুলো অ্যাড দেখেছে ({auditData.referredMembersSummary.totalMembers})
                      </h3>
                      <p className="mt-0.5 text-xs text-[#506C5B]">
                        প্রতিটি রেফার্ড মেম্বারের মোট অ্যাড দেখা, টাস্ক, ব্যালেন্স ও এক-ক্লিক অডিট
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                      <span className="rounded-full bg-[#E6F6EA] px-2.5 py-1 text-[#15803D] tabular-nums">
                        মেম্বারদের মোট অ্যাড: {auditData.referredMembersSummary.totalAdsWatchedByMembers}টি
                      </span>
                      <span className="rounded-full bg-[#EFF7FD] px-2.5 py-1 text-[#0369A1] tabular-nums">
                        অ্যাক্টিভ: {auditData.referredMembersSummary.activeMembersCount} জন
                      </span>
                      <span className="rounded-full bg-[#FEF3C7] px-2.5 py-1 text-[#B45309] tabular-nums">
                        ০ অ্যাড: {auditData.referredMembersSummary.zeroAdMembersCount} জন
                      </span>
                    </div>
                  </div>

                  {auditData.referredMembers.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#506C5B]">
                      এই ইউজার এখনো কাউকে রেফার করেনি।
                    </div>
                  ) : (
                    <>
                      <div className="mt-3 flex flex-wrap gap-2">
                        {[
                          {
                            id: 'all' as const,
                            label: `সবাই (${auditData.referredMembers.length})`,
                          },
                          {
                            id: 'active' as const,
                            label: `অ্যাড দেখেছে (${
                              auditData.referredMembers.filter((m) => m.adsWatched > 0).length
                            })`,
                          },
                          {
                            id: 'zero_ads' as const,
                            label: `০ অ্যাড (${auditData.referredMembersSummary.zeroAdMembersCount})`,
                          },
                        ].map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setAuditMemberFilter(f.id)}
                            className={`rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors ${
                              auditMemberFilter === f.id
                                ? 'border-[#15803D] bg-[#E6F6EA] text-[#15803D]'
                                : 'border-[#DCEEE0] bg-white text-[#506C5B] hover:text-[#0C2316]'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>

                      <div className="mt-3 space-y-2.5">
                        {auditData.referredMembers
                          .filter((m) => {
                            if (auditMemberFilter === 'active') return m.adsWatched > 0;
                            if (auditMemberFilter === 'zero_ads') return m.adsWatched === 0;
                            return true;
                          })
                          .map((member) => (
                            <div
                              key={member.id}
                              className="flex flex-col gap-2.5 rounded-2xl border border-[#DCEEE0] bg-[#F9FDFA] p-3.5 sm:flex-row sm:items-center sm:justify-between"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-extrabold text-[#0C2316]">
                                    {`${member.firstName} ${member.lastName}`.trim() || 'Member'}
                                  </span>
                                  {member.username && (
                                    <span className="text-xs font-medium text-[#506C5B]">
                                      @{member.username}
                                    </span>
                                  )}
                                  <span className="rounded-md bg-white px-2 py-0.5 font-mono text-[11px] font-bold text-[#0C2316] ring-1 ring-[#DCEEE0]">
                                    UID: {member.telegramId}
                                  </span>
                                  {member.isBanned && (
                                    <span className="rounded-full bg-[#FEE2E2] px-2 py-0.5 text-[10px] font-bold text-[#B91C1C]">
                                      Banned
                                    </span>
                                  )}
                                </div>

                                <div className="mt-2 flex flex-wrap items-center gap-2 text-[11px]">
                                  <span
                                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 font-extrabold tabular-nums ${
                                      member.adsWatched > 0
                                        ? 'bg-[#DCFCE7] text-[#15803D]'
                                        : 'bg-[#FEF3C7] text-[#B45309]'
                                    }`}
                                  >
                                    <Tv className="h-3.5 w-3.5" />
                                    অ্যাড দেখেছে: {member.adsWatched}টি
                                  </span>
                                  <span className="rounded-lg border border-[#DCEEE0] bg-white px-2 py-1 font-semibold text-[#0C2316] tabular-nums">
                                    টাস্ক: {member.tasksCompleted}
                                  </span>
                                  <span className="rounded-lg border border-[#DCEEE0] bg-white px-2 py-1 font-semibold text-[#0C2316] tabular-nums">
                                    ব্যালেন্স: ৳{member.balanceBdt.toFixed(2)}
                                  </span>
                                  <span className="rounded-lg border border-[#DCEEE0] bg-white px-2 py-1 font-semibold text-[#15803D] tabular-nums">
                                    আয়: ৳{member.totalEarnedBdt.toFixed(2)}
                                  </span>
                                  <span className="rounded-lg border border-[#DCEEE0] bg-white px-2 py-1 font-semibold text-[#506C5B] tabular-nums">
                                    রেফার: {member.referralCount}
                                  </span>
                                  <span className="text-[#506C5B]">
                                    {formatDateTime(member.referredAt)}
                                  </span>
                                </div>
                              </div>

                              <button
                                type="button"
                                onClick={() => void loadUserAudit(String(member.telegramId), false)}
                                className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-xl border border-[#C7DCEB] bg-white px-3 text-xs font-bold text-[#0369A1] hover:bg-[#EFF7FD]"
                              >
                                <FileSearch className="h-3.5 w-3.5" />
                                Audit →
                              </button>
                            </div>
                          ))}
                      </div>
                    </>
                  )}
                </div>

                {/* 3. User Withdrawals & Recent Task/Ad Completions */}
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {/* Withdrawals History */}
                  <div className="leaf-card p-5">
                    <div className="flex items-center justify-between border-b border-[#DCECE0] pb-3">
                      <h3 className="text-sm font-extrabold text-[#0C2316]">
                        উইথড্র ইতিহাস ({auditData.withdrawals.length})
                      </h3>
                      <Wallet className="h-4 w-4 text-[#15803D]" />
                    </div>
                    {auditData.withdrawals.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#506C5B]">
                        কোনো উইথড্র রিকোয়েস্ট নেই।
                      </p>
                    ) : (
                      <div className="mt-2 divide-y divide-[#E4F1E7] max-h-80 overflow-y-auto pr-1">
                        {auditData.withdrawals.map((w) => (
                          <div key={w.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                            <div className="min-w-0">
                              <div className="font-bold text-[#0C2316]">
                                {getMethodConfig(w.method)?.name || w.method} ·{' '}
                                <span className="font-mono text-[#506C5B]">{w.accountNumber}</span>
                              </div>
                              <div className="text-[11px] text-[#506C5B]">
                                {formatDateTime(w.createdAt)} · {w.receiveLabel}
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className="font-extrabold text-[#0C2316] tabular-nums">
                                ৳{w.amountBdt.toFixed(2)}
                              </div>
                              <span
                                className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                                  w.status === 'paid'
                                    ? 'bg-[#DCFCE7] text-[#15803D]'
                                    : w.status === 'rejected'
                                      ? 'bg-[#FEE2E2] text-[#B91C1C]'
                                      : 'bg-[#FEF3C7] text-[#B45309]'
                                }`}
                              >
                                {w.status}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Recent Task & Ad Completions */}
                  <div className="leaf-card p-5">
                    <div className="flex items-center justify-between border-b border-[#DCECE0] pb-3">
                      <h3 className="text-sm font-extrabold text-[#0C2316]">
                        সাম্প্রতিক অ্যাড ও টাস্ক ({auditData.recentCompletions.length})
                      </h3>
                      <Tv className="h-4 w-4 text-[#0369A1]" />
                    </div>
                    {auditData.recentCompletions.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#506C5B]">
                        এখনো কোনো অ্যাড বা টাস্ক সম্পন্ন করেনি।
                      </p>
                    ) : (
                      <div className="mt-2 divide-y divide-[#E4F1E7] max-h-80 overflow-y-auto pr-1">
                        {auditData.recentCompletions.map((c) => (
                          <div key={c.id} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                            <div className="min-w-0">
                              <div className="truncate font-bold text-[#0C2316]">{c.title}</div>
                              <div className="text-[11px] text-[#506C5B]">
                                {formatDateTime(c.createdAt)} · {c.source}
                              </div>
                            </div>
                            <div className="shrink-0 font-extrabold text-[#15803D] tabular-nums">
                              +৳{c.rewardBdt.toFixed(2)}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Withdrawals Tab (Pending + UID Full History Search) */}
        {tab === 'withdrawals' && (
          <section className="space-y-3">
            {/* UID Search Bar */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runWithdrawUidSearch(withdrawUidInput);
              }}
              className="leaf-card flex flex-wrap items-center gap-2 p-3.5"
            >
              <div className="relative min-w-[180px] flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6B8976]" />
                <input
                  type="text"
                  inputMode="numeric"
                  value={withdrawUidInput}
                  onChange={(e) => setWithdrawUidInput(e.target.value.replace(/\D/g, '').slice(0, 16))}
                  placeholder="Telegram UID দিয়ে উইথড্র খুঁজুন..."
                  className="h-10 w-full rounded-xl border border-[#CBE6D0] bg-[#F8FCF9] pr-3 pl-9 font-mono text-xs font-bold text-[#0C2316] outline-none focus:border-[#15803D] focus:bg-white focus:ring-2 focus:ring-[#15803D]/15"
                />
              </div>
              <button
                type="submit"
                disabled={withdrawSearchBusy || !withdrawUidInput.trim()}
                className="leaf-btn-primary inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
              >
                {withdrawSearchBusy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Search className="h-3.5 w-3.5" />
                )}
                Search
              </button>
              {withdrawSearchUid && (
                <button
                  type="button"
                  onClick={handleClearWithdrawUidSearch}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1 rounded-xl border border-[#CBE6D0] bg-white px-3 text-xs font-semibold text-[#506C5B] hover:bg-[#F3FAF4]"
                >
                  <X className="h-3.5 w-3.5" />
                  Clear
                </button>
              )}
            </form>

            {withdrawSearchUid ? (
              withdrawSearchBusy && !withdrawSearchResult ? (
                <div className="leaf-card-soft flex items-center justify-center gap-2 p-8 text-xs font-semibold text-[#506C5B]">
                  <Loader2 className="h-4 w-4 animate-spin text-[#15803D]" />
                  Loading withdrawal data for UID {withdrawSearchUid}...
                </div>
              ) : !withdrawSearchResult?.ok || !withdrawSearchResult.user ? (
                <div className="leaf-card-soft p-8 text-center">
                  <AlertCircle className="mx-auto h-8 w-8 text-[#B91C1C]" />
                  <p className="mt-2 text-sm font-bold text-[#0C2316]">
                    {withdrawSearchResult?.error || `No withdrawal data found for UID ${withdrawSearchUid}.`}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="leaf-card-soft flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                    <div>
                      <div className="text-sm font-extrabold text-[#0C2316]">
                        {withdrawSearchResult.user.name}
                        {withdrawSearchResult.user.username
                          ? ` (@${withdrawSearchResult.user.username})`
                          : ''}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] font-semibold text-[#506C5B]">
                        UID: {withdrawSearchResult.user.telegramId}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-3 tabular-nums">
                      <div className="rounded-lg bg-white px-2.5 py-1 ring-1 ring-[#D4E9D8]">
                        <span className="text-[#506C5B]">Balance: </span>
                        <strong className="text-[#0C2316]">
                          ৳{withdrawSearchResult.user.balanceBdt.toFixed(2)}
                        </strong>
                      </div>
                      <div className="rounded-lg bg-white px-2.5 py-1 ring-1 ring-[#D4E9D8]">
                        <span className="text-[#506C5B]">Withdrawn: </span>
                        <strong className="text-[#15803D]">
                          ৳{withdrawSearchResult.user.totalWithdrawnBdt.toFixed(2)}
                        </strong>
                      </div>
                      <div className="rounded-lg bg-[#ECF8EE] px-2.5 py-1 font-bold text-[#15803D]">
                        {withdrawSearchResult.withdrawals.length} records
                      </div>
                    </div>
                  </div>

                  {withdrawSearchResult.withdrawals.length === 0 ? (
                    <div className="leaf-card-soft p-8 text-center">
                      <Wallet className="mx-auto h-8 w-8 text-[#6B8976]" />
                      <p className="mt-2 text-sm font-bold text-[#0C2316]">
                        এই UID-এর কোনো উইথড্র হিস্ট্রি নেই
                      </p>
                    </div>
                  ) : (
                    withdrawSearchResult.withdrawals.map((w) => {
                      const method = getMethodConfig(w.method);
                      const isBusy = busyWithdrawalId === w.id;
                      const statusBadge =
                        w.status === 'paid' || w.status === 'approved'
                          ? { label: 'Paid', cls: 'bg-[#DCFCE7] text-[#15803D]' }
                          : w.status === 'rejected'
                            ? { label: 'Rejected', cls: 'bg-[#FEE2E2] text-[#B91C1C]' }
                            : { label: 'Pending', cls: 'bg-[#FEF3C7] text-[#B45309]' };

                      return (
                        <div key={w.id} className="leaf-card p-4">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                {method && <PaymentMethodIcon method={method} size="sm" />}
                                <span
                                  className="rounded-lg px-2 py-0.5 text-[11px] font-extrabold"
                                  style={{
                                    backgroundColor: method?.softBg || '#E6F6EA',
                                    color: method?.accentColor || '#15803D',
                                  }}
                                >
                                  {method?.name || w.method}
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${statusBadge.cls}`}
                                >
                                  {statusBadge.label}
                                </span>
                                <span className="text-[11px] text-[#506C5B]">
                                  {formatDateTime(w.createdAt)}
                                </span>
                              </div>

                              <div className="flex flex-wrap items-baseline gap-2.5">
                                <span className="tabular-nums text-xl font-extrabold text-[#0C2316]">
                                  ৳{w.amountBdt.toFixed(2)}
                                </span>
                                <span className="text-xs font-bold text-[#15803D]">
                                  → {w.receiveLabel}
                                </span>
                              </div>

                              <div className="flex items-center gap-2 rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] px-3 py-2">
                                <span className="min-w-0 flex-1 truncate font-mono text-xs font-bold text-[#0C2316]">
                                  {w.accountNumber}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => void handleCopyAccount(w.id, w.accountNumber)}
                                  className="flex shrink-0 items-center gap-1 rounded-lg border border-[#CBE6D0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#15803D] hover:bg-[#ECF8EE]"
                                >
                                  {copiedId === w.id ? (
                                    <>
                                      <Check className="h-3 w-3" />
                                      Copied
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="h-3 w-3" />
                                      Copy
                                    </>
                                  )}
                                </button>
                              </div>
                            </div>

                            {w.status === 'pending' && (
                              <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-stretch">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleProcessWithdrawal(w.id, 'paid')}
                                  className="leaf-btn-primary flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
                                >
                                  {isBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <CheckCircle2 className="h-3.5 w-3.5" />
                                  )}
                                  Mark Paid
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleProcessWithdrawal(w.id, 'rejected')}
                                  className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#F3CCCC] bg-[#FFF5F5] px-4 text-xs font-bold text-[#B91C1C] transition-colors hover:bg-[#FEE8E8] disabled:opacity-60"
                                >
                                  <X className="h-3.5 w-3.5" />
                                  Reject & Refund
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )
            ) : (
              <>
                <div className="flex items-center justify-between px-1 text-xs text-[#506C5B]">
                  <span>Showing pending withdrawal requests only.</span>
                  <span className="tabular-nums font-bold text-[#0C2316]">
                    {pendingWithdrawals.length} pending
                  </span>
                </div>

                {pendingWithdrawals.length === 0 ? (
                  <div className="leaf-card-soft p-10 text-center">
                    <CheckCircle2 className="mx-auto h-9 w-9 text-[#15803D]" />
                    <p className="mt-2 text-sm font-bold text-[#0C2316]">No pending withdrawals</p>
                    <p className="mt-1 text-xs text-[#506C5B]">
                      All withdrawal requests have been reviewed.
                    </p>
                  </div>
                ) : (
                  pendingWithdrawals.map((w) => {
                    const method = getMethodConfig(w.method);
                    const isBusy = busyWithdrawalId === w.id;

                    return (
                      <div key={w.id} className="leaf-card p-4">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0 flex-1 space-y-2">
                            <div className="flex flex-wrap items-center gap-2">
                              {method && <PaymentMethodIcon method={method} size="sm" />}
                              <span
                                className="rounded-lg px-2 py-0.5 text-[11px] font-extrabold"
                                style={{
                                  backgroundColor: method?.softBg || '#E6F6EA',
                                  color: method?.accentColor || '#15803D',
                                }}
                              >
                                {method?.name || w.method}
                              </span>
                              <span className="rounded-full bg-[#FEF3C7] px-2 py-0.5 text-[10px] font-bold uppercase text-[#B45309]">
                                Pending
                              </span>
                              <span className="text-[11px] text-[#506C5B]">
                                {formatDateTime(w.createdAt)}
                              </span>
                            </div>

                            <div className="flex flex-wrap items-baseline gap-2.5">
                              <span className="tabular-nums text-xl font-extrabold text-[#0C2316]">
                                ৳{w.amountBdt.toFixed(2)}
                              </span>
                              <span className="text-xs font-bold text-[#15803D]">
                                → {w.receiveLabel}
                              </span>
                            </div>

                            <div className="text-xs text-[#506C5B]">
                              <strong className="text-[#0C2316]">{w.userName}</strong>
                              {w.userUsername ? ` (@${w.userUsername})` : ''} · TG ID:{' '}
                              <span className="font-mono font-semibold text-[#0C2316]">
                                {w.telegramId}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 rounded-xl border border-[#DCEEE0] bg-[#F4FAF5] px-3 py-2">
                              <span className="min-w-0 flex-1 truncate font-mono text-xs font-bold text-[#0C2316]">
                                {w.accountNumber}
                              </span>
                              <button
                                type="button"
                                onClick={() => void handleCopyAccount(w.id, w.accountNumber)}
                                className="flex shrink-0 items-center gap-1 rounded-lg border border-[#CBE6D0] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#15803D] hover:bg-[#ECF8EE]"
                              >
                                {copiedId === w.id ? (
                                  <>
                                    <Check className="h-3 w-3" />
                                    Copied
                                  </>
                                ) : (
                                  <>
                                    <Copy className="h-3 w-3" />
                                    Copy
                                  </>
                                )}
                              </button>
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-stretch">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleProcessWithdrawal(w.id, 'paid')}
                              className="leaf-btn-primary flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold disabled:opacity-60"
                            >
                              {isBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              )}
                              Mark Paid
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleProcessWithdrawal(w.id, 'rejected')}
                              className="flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#F3CCCC] bg-[#FFF5F5] px-4 text-xs font-bold text-[#B91C1C] transition-colors hover:bg-[#FEE8E8] disabled:opacity-60"
                            >
                              <X className="h-3.5 w-3.5" />
                              Reject & Refund
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </>
            )}
          </section>
        )}

        {/* Broadcast Tab */}
        {tab === 'broadcast' && (
          <section className="leaf-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DCECE0] pb-4">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#16A34A] to-[#0F766E] text-white">
                  <Send className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-[#0C2316]">
                    {broadcastTarget === 'pending_withdrawals_9h'
                      ? `Special Broadcast (Pending Withdraw ${broadcastPendingHours}h+)`
                      : 'In-Chat Broadcast (All Users)'}
                  </h2>
                  <p className="text-xs text-[#506C5B]">
                    {broadcastTarget === 'pending_withdrawals_9h'
                      ? `যাদের উইথড্র ${broadcastPendingHours} ঘণ্টার বেশি Pending আছে শুধু তাদের DM পাঠান।`
                      : '@leaftaru_bot চ্যাটে সরাসরি সব মেম্বারকে নোটিশ বা অফার পাঠান।'}
                  </p>
                </div>
              </div>
              <span
                className={`rounded-full border px-3 py-1 text-xs font-bold ${
                  broadcastTarget === 'pending_withdrawals_9h'
                    ? 'border-[#FCD34D] bg-[#FFFBEB] text-[#B45309]'
                    : 'border-[#CBE6D0] bg-[#ECF8EE] text-[#15803D]'
                }`}
              >
                {broadcastTarget === 'pending_withdrawals_9h'
                  ? `${pendingBroadcastSummary?.count ?? 0} Stuck Users`
                  : `${stats.totalUsers.toLocaleString()} Users`}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setBroadcastTarget('all');
                  setBroadcastFeedback(null);
                }}
                className={`flex flex-col items-start rounded-2xl border p-3 text-left transition-all ${
                  broadcastTarget === 'all'
                    ? 'border-[#15803D] bg-[#ECF8EE] ring-2 ring-[#15803D]/15'
                    : 'border-[#DCECE0] bg-white hover:bg-[#F7FBF8]'
                }`}
              >
                <span className="text-xs font-extrabold text-[#0C2316]">All Users</span>
                <span className="mt-0.5 text-[11px] text-[#506C5B]">
                  {stats.totalUsers.toLocaleString()} জন ইউজার
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBroadcastTarget('pending_withdrawals_9h');
                  setBroadcastFeedback(null);
                  void fetchPendingBroadcastCount(broadcastPendingHours);
                }}
                className={`flex flex-col items-start rounded-2xl border p-3 text-left transition-all ${
                  broadcastTarget === 'pending_withdrawals_9h'
                    ? 'border-[#D97706] bg-[#FFFBEB] ring-2 ring-[#D97706]/15'
                    : 'border-[#DCECE0] bg-white hover:bg-[#FFFDF5]'
                }`}
              >
                <span className="text-xs font-extrabold text-[#92400E]">
                  Pending Withdraw ({broadcastPendingHours}h+)
                </span>
                <span className="mt-0.5 text-[11px] text-[#B45309]">
                  {pendingCountLoading
                    ? 'গণনা হচ্ছে...'
                    : `${pendingBroadcastSummary?.count ?? 0} জন ইউজার (${pendingBroadcastSummary?.withdrawalCount ?? 0} রিকোয়েস্ট)`}
                </span>
              </button>
            </div>

            {broadcastTarget === 'pending_withdrawals_9h' && (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F5D799] bg-[#FFFBEB] p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor="broadcast-pending-hours"
                    className="text-xs font-bold text-[#92400E]"
                  >
                    Pending সময় (ঘণ্টা+):
                  </label>
                  <input
                    id="broadcast-pending-hours"
                    type="number"
                    min={1}
                    max={720}
                    value={broadcastPendingHours}
                    onChange={(e) => {
                      const val = Math.max(1, Math.min(720, Number(e.target.value) || 9));
                      setBroadcastPendingHours(val);
                    }}
                    className="h-8 w-20 rounded-lg border border-[#F5C563] bg-white px-2 text-center text-xs font-extrabold text-[#78350F] outline-none focus:border-[#D97706]"
                  />
                  <button
                    type="button"
                    disabled={pendingCountLoading}
                    onClick={() => void fetchPendingBroadcastCount(broadcastPendingHours)}
                    className="flex h-8 items-center gap-1 rounded-lg border border-[#F5C563] bg-white px-2.5 text-[11px] font-bold text-[#92400E] hover:bg-[#FEF3C7] disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3 w-3 ${pendingCountLoading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setBroadcastMessage(
                      `⏳ আপনার উইথড্র রিকোয়েস্ট আপডেট\n\nপ্রিয় ইউজার,\nআপনার উইথড্র রিকোয়েস্টটি ${broadcastPendingHours} ঘণ্টার বেশি সময় ধরে Pending রয়েছে। আমাদের টিম যাচাই করছে — অনুগ্রহ করে আর কিছুক্ষণ অপেক্ষা করুন। ধৈর্য ধরার জন্য ধন্যবাদ!`,
                    );
                    if (!broadcastBtnText.trim()) {
                      setBroadcastBtnText('📢 পেমেন্ট আপডেট / সাপোর্ট');
                    }
                    if (!broadcastBtnUrl.trim()) {
                      setBroadcastBtnUrl(settingsForm.supportUrl || settingsForm.channelUrl || '');
                    }
                  }}
                  className="rounded-lg bg-[#D97706] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#B45309]"
                >
                  Sample Message বসান
                </button>
              </div>
            )}

            <div className="mt-5 space-y-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="broadcast-message"
                    className="text-xs font-semibold text-[#0C2316]"
                  >
                    Broadcast Message (Bangla / English)
                  </label>
                  <span className="tabular-nums text-[11px] text-[#506C5B]">
                    {broadcastMessage.length}/3500
                  </span>
                </div>
                <textarea
                  id="broadcast-message"
                  rows={5}
                  maxLength={3500}
                  value={broadcastMessage}
                  onChange={(e) => setBroadcastMessage(e.target.value)}
                  placeholder="উদাহরণ: 🎉 আজকে নতুন টাস্ক যোগ হয়েছে!&#10;এখনই অ্যাপ ওপেন করে বোনাস ক্লেইম করুন।"
                  className="w-full rounded-xl border border-[#CBE6D0] bg-white p-3.5 text-sm leading-relaxed text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                />
                <p className="mt-1 text-[11px] text-[#506C5B]">
                  মেসেজের প্রথম লাইনটি অটোমেটিক <b>Bold</b> আকারে পাঠানো হবে।
                </p>
              </div>

              <div className="flex items-start justify-between gap-4 rounded-2xl border border-[#DCECE0] bg-[#F4FAF5] p-3.5">
                <div>
                  <p className="text-xs font-bold text-[#0C2316]">
                    Include &ldquo;ইনকাম করুন | LEAF 🍃&rdquo; Button
                  </p>
                  <p className="mt-0.5 text-[11px] text-[#506C5B]">
                    মেসেজের নিচে সরাসরি Mini App ওপেন করার বাটন যুক্ত করবে।
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={broadcastIncludeAppBtn}
                  onClick={() => setBroadcastIncludeAppBtn((prev) => !prev)}
                  className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                    broadcastIncludeAppBtn ? 'bg-[#15803D]' : 'bg-[#B8CBBF]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      broadcastIncludeAppBtn ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#DCECE0] bg-white p-3.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="broadcast-btn-text"
                    className="mb-1 block text-xs font-semibold text-[#0C2316]"
                  >
                    Optional Link Button Label
                  </label>
                  <input
                    id="broadcast-btn-text"
                    type="text"
                    maxLength={64}
                    value={broadcastBtnText}
                    onChange={(e) => setBroadcastBtnText(e.target.value)}
                    placeholder="যেমন: 📢 চ্যানেল জয়েন করুন"
                    className="h-10 w-full rounded-xl border border-[#CBE6D0] bg-white px-3 text-xs text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                  />
                </div>
                <div>
                  <label
                    htmlFor="broadcast-btn-url"
                    className="mb-1 block text-xs font-semibold text-[#0C2316]"
                  >
                    Optional Button URL
                  </label>
                  <input
                    id="broadcast-btn-url"
                    type="url"
                    value={broadcastBtnUrl}
                    onChange={(e) => setBroadcastBtnUrl(e.target.value)}
                    placeholder="https://t.me/..."
                    className="h-10 w-full rounded-xl border border-[#CBE6D0] bg-white px-3 text-xs text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                  />
                </div>
              </div>

              {broadcastMessage.trim() && (() => {
                const normalized = broadcastMessage.trim().replace(/\r\n/g, '\n');
                const idx = normalized.indexOf('\n');
                const firstLine = idx === -1 ? normalized : normalized.slice(0, idx);
                const rest = idx === -1 ? '' : normalized.slice(idx + 1);
                return (
                  <div className="rounded-2xl border border-[#CBE6D0] bg-[#ECF8EE]/60 p-3.5">
                    <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#506C5B]">
                      Telegram Chat Preview
                    </p>
                    <div className="rounded-xl border border-[#D2E8D6] bg-white p-3 text-xs leading-relaxed text-[#0C2316]">
                      <p className="whitespace-pre-wrap break-words font-bold">{firstLine}</p>
                      {rest.trim().length > 0 && (
                        <p className="whitespace-pre-wrap break-words">{rest}</p>
                      )}
                    </div>
                    {(broadcastBtnText.trim() || broadcastIncludeAppBtn) && (
                      <div className="mt-2 space-y-1.5">
                        {broadcastBtnText.trim() && broadcastBtnUrl.trim() && (
                          <div className="rounded-lg border border-[#CBE6D0] bg-[#F4FAF5] px-3 py-1.5 text-center text-[11px] font-bold text-[#0F766E]">
                            {broadcastBtnText.trim()}
                          </div>
                        )}
                        {broadcastIncludeAppBtn && (
                          <div className="rounded-lg border border-[#CBE6D0] bg-[#ECF8EE] px-3 py-1.5 text-center text-[11px] font-bold text-[#15803D]">
                            ইনকাম করুন | LEAF 🍃
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div className="flex flex-col gap-3 rounded-2xl border border-[#DCECE0] bg-[#F4FAF5] p-3.5 sm:flex-row sm:items-end">
                <div className="flex-1">
                  <label
                    htmlFor="broadcast-test-id"
                    className="mb-1 block text-xs font-semibold text-[#0C2316]"
                  >
                    Test DM First (Telegram User ID)
                  </label>
                  <input
                    id="broadcast-test-id"
                    type="text"
                    inputMode="numeric"
                    value={broadcastTestId}
                    onChange={(e) => setBroadcastTestId(e.target.value.replace(/\D+/g, ''))}
                    placeholder="e.g. 7760352532"
                    className="h-10 w-full rounded-xl border border-[#CBE6D0] bg-white px-3 font-mono text-xs text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                  />
                </div>
                <button
                  type="button"
                  disabled={broadcastTestBusy || broadcastBusy}
                  onClick={() => void handleSendBroadcast(true)}
                  className="flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#CBE6D0] bg-white px-4 text-xs font-bold text-[#0F766E] transition-colors hover:bg-[#ECF8EE] disabled:opacity-60"
                >
                  {broadcastTestBusy ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <MessageCircle className="h-3.5 w-3.5" />
                  )}
                  Send Test DM
                </button>
              </div>

              <button
                type="button"
                disabled={
                  broadcastBusy ||
                  broadcastTestBusy ||
                  broadcastJob?.status === 'running' ||
                  !broadcastMessage.trim() ||
                  (broadcastTarget === 'pending_withdrawals_9h' &&
                    (pendingBroadcastSummary?.count ?? 0) === 0)
                }
                onClick={() => void handleSendBroadcast(false)}
                className={`flex h-12 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold text-white transition-all disabled:opacity-60 ${
                  broadcastTarget === 'pending_withdrawals_9h'
                    ? 'bg-gradient-to-r from-[#D97706] to-[#B45309] shadow-sm hover:brightness-105'
                    : 'leaf-btn-primary'
                }`}
              >
                {broadcastBusy || broadcastJob?.status === 'running' ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Broadcasting to Users...
                  </>
                ) : broadcastTarget === 'pending_withdrawals_9h' ? (
                  <>
                    <Send className="h-4 w-4" />
                    Send to Stuck Withdraw Users ({pendingBroadcastSummary?.count ?? 0} · {broadcastPendingHours}h+)
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    Send Broadcast to All Users ({stats.totalUsers.toLocaleString()})
                  </>
                )}
              </button>

              {broadcastFeedback && (
                <div
                  className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    broadcastFeedback.ok
                      ? 'border-[#BCE2C5] bg-[#EDF9F0] text-[#15803D]'
                      : 'border-[#F3CCCC] bg-[#FFF5F5] text-[#B91C1C]'
                  }`}
                >
                  {broadcastFeedback.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <span className="break-words">{broadcastFeedback.text}</span>
                </div>
              )}

              {broadcastJob && broadcastJob.status !== 'idle' && (
                <div className="rounded-2xl border border-[#CBE6D0] bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0C2316]">
                      Broadcast Status
                      {broadcastJob.target === 'pending_withdrawals_9h'
                        ? ` (Pending ${broadcastJob.minPendingHours ?? 9}h+)`
                        : ' (All Users)'}
                      :{' '}
                      <span
                        className={
                          broadcastJob.status === 'completed'
                            ? 'text-[#15803D]'
                            : broadcastJob.status === 'failed'
                              ? 'text-[#B91C1C]'
                              : 'text-[#D97706]'
                        }
                      >
                        {broadcastJob.status === 'running'
                          ? 'Sending...'
                          : broadcastJob.status === 'completed'
                            ? 'Completed'
                            : 'Stopped'}
                      </span>
                    </span>
                    <span className="tabular-nums text-xs font-extrabold text-[#0C2316]">
                      {broadcastJob.processed} / {broadcastJob.total}
                    </span>
                  </div>

                  <div className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-[#E6F4E9]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-[#16A34A] to-[#0F766E] transition-all duration-300"
                      style={{
                        width: `${
                          broadcastJob.total > 0
                            ? Math.min(100, Math.round((broadcastJob.processed / broadcastJob.total) * 100))
                            : 0
                        }%`,
                      }}
                    />
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[11px]">
                    <div className="rounded-xl bg-[#ECF8EE] px-2 py-1.5 font-bold text-[#15803D]">
                      Sent: {broadcastJob.sent}
                    </div>
                    <div className="rounded-xl bg-[#FFFBEB] px-2 py-1.5 font-bold text-[#B45309]">
                      Blocked: {broadcastJob.blocked}
                    </div>
                    <div className="rounded-xl bg-[#FFF5F5] px-2 py-1.5 font-bold text-[#B91C1C]">
                      Failed: {broadcastJob.failed}
                    </div>
                  </div>
                  {broadcastJob.lastError && (
                    <p className="mt-2 text-[11px] text-[#B91C1C]">
                      Last notice: {broadcastJob.lastError}
                    </p>
                  )}
                </div>
              )}
            </div>
          </section>
        )}

        {/* Gift Codes Tab */}
        {tab === 'giftcodes' && (
          <section className="space-y-4">
            <div className="leaf-card p-5 sm:p-6">
              <div className="flex items-center gap-2.5 border-b border-[#DCECE0] pb-4">
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white">
                  <Gift className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-[#0C2316]">
                    Create Gift Code (গিফট কোড তৈরি)
                  </h2>
                  <p className="text-xs text-[#506C5B]">
                    কোড, প্রতি জন কত টাকা পাবে এবং সর্বোচ্চ কতজন ক্লেইম করতে পারবে তা সেট করুন।
                  </p>
                </div>
              </div>

              <form onSubmit={handleCreateGiftCode} className="mt-5 space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="gift-code-input"
                      className="mb-1.5 block text-xs font-semibold text-[#0C2316]"
                    >
                      Gift Code
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="gift-code-input"
                        type="text"
                        maxLength={24}
                        value={giftCodeInput}
                        onChange={(e) => setGiftCodeInput(e.target.value.toUpperCase())}
                        placeholder="e.g. LEAF50"
                        className="h-11 min-w-0 flex-1 rounded-xl border border-[#CBE6D0] bg-white px-3.5 font-mono text-sm font-bold tracking-wider text-[#0C2316] uppercase outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                      />
                      <button
                        type="button"
                        onClick={handleGenerateGiftCode}
                        className="flex h-11 shrink-0 items-center gap-1 rounded-xl border border-[#CBE6D0] bg-[#F4FAF5] px-3 text-xs font-bold text-[#15803D] hover:bg-[#E7F5EA]"
                        title="Generate random code"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        Auto
                      </button>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="gift-reward-input"
                      className="mb-1.5 block text-xs font-semibold text-[#0C2316]"
                    >
                      Amount Per User (৳ কত টাকা)
                    </label>
                    <input
                      id="gift-reward-input"
                      type="number"
                      min="0.1"
                      max="10000"
                      step="0.01"
                      value={giftRewardInput}
                      onChange={(e) => setGiftRewardInput(e.target.value)}
                      placeholder="10"
                      className="h-11 w-full rounded-xl border border-[#CBE6D0] bg-white px-3.5 text-sm font-bold text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="gift-max-claims-input"
                      className="mb-1.5 block text-xs font-semibold text-[#0C2316]"
                    >
                      Max Users (কতজন পাবে)
                    </label>
                    <input
                      id="gift-max-claims-input"
                      type="number"
                      min="1"
                      max="100000"
                      step="1"
                      value={giftMaxClaimsInput}
                      onChange={(e) => setGiftMaxClaimsInput(e.target.value)}
                      placeholder="20"
                      className="h-11 w-full rounded-xl border border-[#CBE6D0] bg-white px-3.5 text-sm font-bold text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                    />
                  </div>
                </div>

                {Number(giftRewardInput) > 0 && Number(giftMaxClaimsInput) > 0 && (
                  <div className="rounded-xl border border-[#DCECE0] bg-[#F4FAF5] px-3.5 py-2.5 text-xs font-semibold text-[#0C2316]">
                    মোট বাজেট: সর্বোচ্চ{' '}
                    <span className="font-extrabold text-[#15803D]">
                      {Math.floor(Number(giftMaxClaimsInput))} জন
                    </span>{' '}
                    প্রত্যেকে{' '}
                    <span className="font-extrabold text-[#15803D]">
                      ৳{Number(giftRewardInput).toFixed(2)}
                    </span>{' '}
                    করে মোট{' '}
                    <span className="font-extrabold text-[#B45309]">
                      ৳{(Math.floor(Number(giftMaxClaimsInput)) * Number(giftRewardInput)).toFixed(2)}
                    </span>{' '}
                    পাবে।
                  </div>
                )}

                <button
                  type="submit"
                  disabled={creatingGiftCode}
                  className="leaf-btn-primary flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold disabled:opacity-60 sm:w-auto sm:px-6"
                >
                  {creatingGiftCode ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Creating...
                    </>
                  ) : (
                    <>
                      <Plus className="h-4 w-4" />
                      Create Gift Code
                    </>
                  )}
                </button>
              </form>
            </div>

            {giftCodes.length === 0 ? (
              <div className="leaf-card-soft p-10 text-center">
                <Gift className="mx-auto h-9 w-9 text-[#96B8A0]" />
                <p className="mt-2 text-sm font-bold text-[#0C2316]">No gift codes yet</p>
                <p className="mt-1 text-xs text-[#506C5B]">
                  Create a gift code above and share it in your Telegram channel or broadcast!
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {giftCodes.map((gc) => {
                  const isBusy = busyGiftCodeId === gc.id;
                  const isFull = gc.claimedCount >= gc.maxClaims;
                  const pct =
                    gc.maxClaims > 0
                      ? Math.min(100, Math.round((gc.claimedCount / gc.maxClaims) * 100))
                      : 0;
                  const copyKey = `gift-${gc.id}`;

                  return (
                    <div key={gc.id} className="leaf-card p-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-lg border border-[#FCD34D] bg-[#FFFBEB] px-2.5 py-1 font-mono text-sm font-black tracking-wider text-[#B45309]">
                              {gc.code}
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyAccount(copyKey, gc.code)}
                              className="flex h-7 items-center gap-1 rounded-lg border border-[#CBE6D0] bg-[#F4FAF5] px-2 text-[11px] font-bold text-[#15803D] hover:bg-[#E7F5EA]"
                            >
                              {copiedId === copyKey ? (
                                <>
                                  <Check className="h-3 w-3" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  Copy
                                </>
                              )}
                            </button>
                            <span
                              className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                                isFull
                                  ? 'bg-[#E5E7EB] text-[#374151]'
                                  : gc.isActive
                                    ? 'bg-[#E6F6EA] text-[#15803D]'
                                    : 'bg-[#FEF3C7] text-[#B45309]'
                              }`}
                            >
                              {isFull ? 'Completed' : gc.isActive ? 'Active' : 'Paused'}
                            </span>
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#506C5B]">
                            <span>
                              Per user:{' '}
                              <strong className="font-extrabold text-[#15803D]">
                                ৳{gc.rewardBdt.toFixed(2)}
                              </strong>
                            </span>
                            <span className="tabular-nums">
                              Claimed:{' '}
                              <strong className="font-extrabold text-[#0C2316]">
                                {gc.claimedCount} / {gc.maxClaims}
                              </strong>
                            </span>
                            <span>{formatDateTime(gc.createdAt)}</span>
                          </div>

                          <div className="mt-2 h-2 w-full max-w-sm overflow-hidden rounded-full bg-[#E6F4E9]">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#16A34A] to-[#F59E0B] transition-all duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleGiftCode(gc)}
                            className={`flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors disabled:opacity-60 ${
                              gc.isActive
                                ? 'border-[#F3D8A8] bg-[#FFFBEB] text-[#B45309] hover:bg-[#FEF3C7]'
                                : 'border-[#BFE3C6] bg-[#EBF7EE] text-[#15803D] hover:bg-[#DCF1E1]'
                            }`}
                          >
                            {gc.isActive ? (
                              <>
                                <Pause className="h-3.5 w-3.5" />
                                Pause
                              </>
                            ) : (
                              <>
                                <Play className="h-3.5 w-3.5" />
                                Resume
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleDeleteGiftCode(gc)}
                            className="flex h-9 items-center gap-1.5 rounded-xl border border-[#F3CCCC] bg-[#FFF5F5] px-3 text-xs font-bold text-[#B91C1C] transition-colors hover:bg-[#FEE8E8] disabled:opacity-60"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Settings Tab */}
        {tab === 'settings' && (
          <section className="leaf-card p-5 sm:p-6">
            <div className="flex items-center gap-2.5 border-b border-[#DCECE0] pb-4">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#16A34A] to-[#0F766E] text-white">
                <Settings className="h-4 w-4" />
              </span>
              <div>
                <h2 className="text-base font-extrabold text-[#0C2316]">App Settings</h2>
                <p className="text-xs text-[#506C5B]">
                  Update support links, Telegram channels, and the global dashboard notice.
                </p>
              </div>
            </div>

            <form onSubmit={handleSaveSettings} className="mt-5 space-y-4">
              <div>
                <label
                  htmlFor="setting-support-url"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#0C2316]"
                >
                  <Headphones className="h-3.5 w-3.5 text-[#15803D]" />
                  Support Link
                </label>
                <input
                  id="setting-support-url"
                  type="url"
                  value={settingsForm.supportUrl}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, supportUrl: e.target.value }))
                  }
                  placeholder="https://t.me/your_support_username"
                  className="h-11 w-full rounded-xl border border-[#CBE6D0] bg-white px-3.5 text-sm text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="setting-channel-url"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#0C2316]"
                >
                  <Megaphone className="h-3.5 w-3.5 text-[#0284C7]" />
                  Telegram Channel Link
                </label>
                <input
                  id="setting-channel-url"
                  type="url"
                  value={settingsForm.channelUrl}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, channelUrl: e.target.value }))
                  }
                  placeholder="https://t.me/your_channel"
                  className="h-11 w-full rounded-xl border border-[#CBE6D0] bg-white px-3.5 text-sm text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                />
              </div>

              <div>
                <label
                  htmlFor="setting-payment-url"
                  className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-[#0C2316]"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-[#0F766E]" />
                  Payment Group Link
                </label>
                <input
                  id="setting-payment-url"
                  type="url"
                  value={settingsForm.paymentGroupUrl}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, paymentGroupUrl: e.target.value }))
                  }
                  placeholder="https://t.me/your_payment_group"
                  className="h-11 w-full rounded-xl border border-[#CBE6D0] bg-white px-3.5 text-sm text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 rounded-2xl border border-[#DCECE0] bg-[#F4FAF5] p-3.5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="setting-channel-chat-id"
                    className="mb-1 block text-xs font-semibold text-[#0C2316]"
                  >
                    Channel Chat ID <span className="font-normal text-[#506C5B]">(Optional)</span>
                  </label>
                  <input
                    id="setting-channel-chat-id"
                    type="text"
                    value={settingsForm.channelChatId || ''}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({ ...prev, channelChatId: e.target.value }))
                    }
                    placeholder="-100xxxxxxxxxx or @channel"
                    className="h-10 w-full rounded-xl border border-[#CBE6D0] bg-white px-3 font-mono text-xs text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                  />
                </div>
                <div>
                  <label
                    htmlFor="setting-payment-chat-id"
                    className="mb-1 block text-xs font-semibold text-[#0C2316]"
                  >
                    Payment Group Chat ID <span className="font-normal text-[#506C5B]">(Optional)</span>
                  </label>
                  <input
                    id="setting-payment-chat-id"
                    type="text"
                    value={settingsForm.paymentGroupChatId || ''}
                    onChange={(e) =>
                      setSettingsForm((prev) => ({ ...prev, paymentGroupChatId: e.target.value }))
                    }
                    placeholder="-100xxxxxxxxxx or @group"
                    className="h-10 w-full rounded-xl border border-[#CBE6D0] bg-white px-3 font-mono text-xs text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                  />
                </div>
                <p className="text-[11px] leading-relaxed text-[#506C5B] sm:col-span-2">
                  পাবলিক <span className="font-mono">https://t.me/username</span> লিংক দিলে অটো কাজ করে।
                  প্রাইভেট চ্যানেল/গ্রুপ (<span className="font-mono">t.me/+...</span>) হলে বটকে{' '}
                  <span className="font-semibold text-[#0C2316]">Admin</span> করে গ্রুপে{' '}
                  <span className="font-mono font-semibold text-[#15803D]">/id</span> লিখুন, তারপর পাওয়া{' '}
                  <span className="font-mono">-100...</span> Chat ID এখানে বসান।
                </p>

                {((/^https?:\/\/(?:t\.me|telegram\.me)\/(?:\+|joinchat\/)/i.test(
                  settingsForm.channelUrl.trim(),
                ) &&
                  !settingsForm.channelChatId?.trim()) ||
                  (/^https?:\/\/(?:t\.me|telegram\.me)\/(?:\+|joinchat\/)/i.test(
                    settingsForm.paymentGroupUrl.trim(),
                  ) &&
                    !settingsForm.paymentGroupChatId?.trim())) && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#F3D8A8] bg-[#FFFBEB] px-3 py-2.5 text-[11px] leading-relaxed text-[#92400E] sm:col-span-2">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                    <span>
                      আপনার লিংকটি প্রাইভেট ইনভাইট লিংক (<span className="font-mono">t.me/+...</span>)।
                      পাশের <span className="font-bold">Chat ID (-100...)</span> ঘরটি ফাঁকা রাখলে প্রাইভেট
                      গ্রুপে অটো পোস্ট বা মেম্বার চেক হবে না।
                    </span>
                  </div>
                )}
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label
                    htmlFor="setting-global-notice"
                    className="flex items-center gap-1.5 text-xs font-semibold text-[#0C2316]"
                  >
                    <Bell className="h-3.5 w-3.5 text-[#D97706]" />
                    Global Notice (Dashboard popup every 2 hours)
                  </label>
                  <span className="tabular-nums text-[11px] text-[#506C5B]">
                    {settingsForm.globalNotice.length}/600
                  </span>
                </div>
                <textarea
                  id="setting-global-notice"
                  rows={4}
                  maxLength={600}
                  value={settingsForm.globalNotice}
                  onChange={(e) =>
                    setSettingsForm((prev) => ({ ...prev, globalNotice: e.target.value }))
                  }
                  placeholder="Leave empty to disable popup notice..."
                  className="w-full rounded-xl border border-[#CBE6D0] bg-white p-3.5 text-sm leading-relaxed text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                />
              </div>

              <div className="rounded-2xl border border-[#DCECE0] bg-[#F4FAF5] p-3.5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <label
                      htmlFor="setting-min-referrals"
                      className="flex items-center gap-1.5 text-xs font-bold text-[#0C2316]"
                    >
                      <Users className="h-3.5 w-3.5 text-[#15803D]" />
                      উইথড্র করতে ন্যূনতম রেফারেল (Min Withdraw Referrals)
                    </label>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#506C5B]">
                      উইথড্র রিকোয়েস্ট পাঠাতে ইউজারের কমপক্ষে এতটি সফল রেফারেল থাকতে হবে (ডিফল্ট: ৪)।
                    </p>
                  </div>
                  <input
                    id="setting-min-referrals"
                    type="number"
                    min={0}
                    max={50}
                    step={1}
                    value={settingsForm.minWithdrawReferrals ?? MIN_WITHDRAW_REFERRALS}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      setSettingsForm((prev) => ({
                        ...prev,
                        minWithdrawReferrals: Number.isFinite(val)
                          ? Math.max(0, Math.min(50, Math.round(val)))
                          : 0,
                      }));
                    }}
                    className="h-10 w-24 shrink-0 rounded-xl border border-[#CBE6D0] bg-white px-3 text-center font-mono text-sm font-extrabold text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                  />
                </div>
              </div>

              <div className="flex items-start justify-between gap-4 rounded-2xl border border-[#DCECE0] bg-[#F4FAF5] p-3.5">
                <div>
                  <p className="text-xs font-bold text-[#0C2316]">
                    Auto Bangla Activity Posts (Payment Group)
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[#506C5B]">
                    দিনে ২–৪ মিনিট পরপর এবং রাতে ১০–১৫ মিনিট পরপর অটো বাংলা উইথড্রয়াল রিকোয়েস্ট ও পেমেন্ট পোস্ট পাঠাবে (৳২৫০–৳১০০০, ৭০% সফল / ৩০% সাবমিট)।
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settingsForm.autoPaymentPostsEnabled !== false}
                  onClick={() =>
                    setSettingsForm((prev) => ({
                      ...prev,
                      autoPaymentPostsEnabled: prev.autoPaymentPostsEnabled === false,
                    }))
                  }
                  className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                    settingsForm.autoPaymentPostsEnabled !== false ? 'bg-[#15803D]' : 'bg-[#B8CBBF]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                      settingsForm.autoPaymentPostsEnabled !== false ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              {/* Adsgram Block IDs Configuration */}
              <div className="rounded-2xl border border-[#DCECE0] bg-[#F4FAF5] p-4">
                <div className="flex items-start gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#DCFCE7] text-[#15803D]">
                    <Tv className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h3 className="text-xs font-extrabold text-[#0C2316]">
                      Adsgram Ad Block IDs (অ্যাড সেটআপ)
                    </h3>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[#506C5B]">
                      প্রাইমারি ব্লকে অ্যাড না থাকলে অটোমেটিক রিট্রাই ও ব্যাকআপ ব্লক থেকে অ্যাড চালু হবে। ফাঁকা রাখলে সার্ভারের ডিফল্ট (.env) আইডি ব্যবহার হবে।
                    </p>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label
                      htmlFor="setting-ads-primary"
                      className="mb-1 block text-[11px] font-bold text-[#0C2316]"
                    >
                      Primary Video Block ID
                    </label>
                    <input
                      id="setting-ads-primary"
                      type="text"
                      value={settingsForm.adsgramBlockId || ''}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({ ...prev, adsgramBlockId: e.target.value }))
                      }
                      placeholder="e.g. 66932"
                      className="h-10 w-full rounded-xl border border-[#CBE6D0] bg-white px-3 font-mono text-xs font-semibold text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="setting-ads-backup"
                      className="mb-1 block text-[11px] font-bold text-[#0C2316]"
                    >
                      Backup / Fallback Block ID
                    </label>
                    <input
                      id="setting-ads-backup"
                      type="text"
                      value={settingsForm.adsgramBlockId2 || ''}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({ ...prev, adsgramBlockId2: e.target.value }))
                      }
                      placeholder="e.g. int-12345 বা 2nd ID"
                      className="h-10 w-full rounded-xl border border-[#CBE6D0] bg-white px-3 font-mono text-xs font-semibold text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="setting-ads-task"
                      className="mb-1 block text-[11px] font-bold text-[#0C2316]"
                    >
                      Sponsored Task Block ID
                    </label>
                    <input
                      id="setting-ads-task"
                      type="text"
                      value={settingsForm.adsgramTaskBlockId || ''}
                      onChange={(e) =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          adsgramTaskBlockId: e.target.value,
                        }))
                      }
                      placeholder="e.g. task-66933"
                      className="h-10 w-full rounded-xl border border-[#CBE6D0] bg-white px-3 font-mono text-xs font-semibold text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
                    />
                  </div>
                </div>

                <div className="mt-2.5 rounded-xl border border-[#DCECE0] bg-white px-3 py-2 text-[11px] leading-relaxed text-[#506C5B]">
                  <b>গুরুত্বপূর্ণ:</b> <span className="font-mono text-[#0C2316]">partner.adsgram.ai</span> ড্যাশবোর্ডে আপনার অ্যাপের URL অবশ্যই <span className="font-mono text-[#15803D]">https://taskwallet.online</span> ও বট আইডি সঠিক আছে কিনা এবং ব্লক স্ট্যাটাস <b>Active</b> আছে কিনা চেক করুন। লো-ফিল এড়াতে একটি Rewarded ও একটি Interstitial (<span className="font-mono text-[#0C2316]">int-...</span>) ব্যাকআপ ব্লক রাখলে সবচেয়ে ভালো ফল পাওয়া যায়।
                </div>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="leaf-btn-primary flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold disabled:opacity-60 sm:w-auto sm:px-6"
                >
                  {savingSettings ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save className="h-4 w-4" />
                      Save Settings
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={testingGroupPost}
                  onClick={() => void handleTestPaymentGroup()}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#CBE6D0] bg-[#F4FAF5] px-5 text-sm font-bold text-[#0F766E] transition-colors hover:bg-[#E7F5EA] disabled:opacity-60 sm:w-auto"
                >
                  {testingGroupPost ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Testing Post...
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4" />
                      Test Payment Group Post
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={sendingSamplePost}
                  onClick={() => void handleSendSampleAutoPost()}
                  className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#DCECE0] bg-white px-4 text-sm font-bold text-[#15803D] transition-colors hover:bg-[#F4FAF5] disabled:opacity-60 sm:w-auto"
                >
                  {sendingSamplePost ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Sending Auto Post...
                    </>
                  ) : (
                    <>
                      <Megaphone className="h-4 w-4" />
                      Send Sample Auto Post
                    </>
                  )}
                </button>
              </div>

              {testPostResult && (
                <div
                  className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold ${
                    testPostResult.ok
                      ? 'border-[#BCE2C5] bg-[#EDF9F0] text-[#15803D]'
                      : 'border-[#F3CCCC] bg-[#FFF5F5] text-[#B91C1C]'
                  }`}
                >
                  {testPostResult.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <span className="break-words">{testPostResult.message}</span>
                </div>
              )}
            </form>

            {/* Manual Support Welcome SMS (Copy & Paste only — not sent by bot) */}
            <div className="mt-6 rounded-2xl border border-[#CBE6D0] bg-[#F4FAF5] p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#DCFCE7] text-[#15803D]">
                    <Headphones className="h-4 w-4" />
                  </span>
                  <div>
                    <h3 className="text-xs font-extrabold text-[#0C2316]">
                      Support Welcome SMS (Manual Copy)
                    </h3>
                    <p className="text-[11px] text-[#506C5B]">
                      সাপোর্ট ইনবক্সে ইউজারদের ম্যানুয়ালি পাঠানোর জন্য বিশ্বস্ত ওয়েলকাম মেসেজ।
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSupportWelcomeSms(DEFAULT_SUPPORT_WELCOME_SMS)}
                    className="rounded-lg border border-[#CBE6D0] bg-white px-2.5 py-1.5 text-[11px] font-semibold text-[#506C5B] hover:text-[#0C2316]"
                  >
                    Reset
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(supportWelcomeSms);
                        triggerHaptic('success');
                        setSupportSmsCopied(true);
                        showToast('success', 'Support Welcome SMS কপি হয়েছে!');
                        window.setTimeout(() => setSupportSmsCopied(false), 1800);
                      } catch {
                        showToast('error', 'কপি করা যায়নি, টেক্সট সিলেক্ট করে কপি করুন।');
                      }
                    }}
                    className="leaf-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-bold"
                  >
                    {supportSmsCopied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {supportSmsCopied ? 'Copied!' : 'Copy SMS'}
                  </button>
                </div>
              </div>

              <textarea
                rows={8}
                value={supportWelcomeSms}
                onChange={(e) => setSupportWelcomeSms(e.target.value)}
                aria-label="Manual Support Welcome SMS"
                className="mt-3 w-full rounded-xl border border-[#CBE6D0] bg-white p-3.5 text-xs leading-relaxed text-[#0C2316] outline-none focus:border-[#15803D] focus:ring-2 focus:ring-[#15803D]/15"
              />
            </div>
          </section>
        )}
      </main>

      {/* Toast */}
      {toast && (
        <div className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4">
          <div
            className={`flex max-w-md items-center gap-2 rounded-2xl border px-4 py-3 text-xs font-bold shadow-lg ${
              toast.kind === 'success'
                ? 'border-[#BFE3C6] bg-[#0C3B24] text-white'
                : 'border-[#F5C6C6] bg-[#991B1B] text-white'
            }`}
          >
            {toast.kind === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#6EE7B7]" />
            ) : (
              <AlertCircle className="h-4 w-4 shrink-0 text-[#FCA5A5]" />
            )}
            <span className="break-words">{toast.text}</span>
          </div>
        </div>
      )}
    </div>
  );
}
