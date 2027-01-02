import { useEffect, useState, useCallback, useRef } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Home,
  ListChecks,
  ShieldAlert,
  Sprout,
  User,
  Wallet,
  X,
} from 'lucide-react';
import {
  buildReferralLink,
  type AppBootstrapPayload,
  type TabKey,
  type TaskItem,
  type WithdrawMethodId,
} from '../shared/types.ts';
import {
  completeTask,
  fetchBootstrap,
  submitWithdrawal,
} from './lib/api.ts';
import {
  acquireAdFlowLock,
  getTelegramStartParam,
  initTelegramWebApp,
  isAdFlowActive,
  markAdFlowCompleted,
  normalizeAdsgramVideoBlockId,
  openExternalLink,
  releaseAdFlowLock,
  shareTelegramUrl,
  triggerHaptic,
  tryShowAdsgramSdk,
} from './lib/telegram.ts';
import { LeafLogo } from './components/LeafLogo.tsx';
import { AmbientLeafBackdrop } from './components/LeafCardEffects.tsx';
import { HomeView } from './components/HomeView.tsx';
import { TasksView } from './components/TasksView.tsx';
import { TreeGameView } from './components/TreeGameView.tsx';
import { WithdrawView } from './components/WithdrawView.tsx';
import { ProfileView } from './components/ProfileView.tsx';
import { AdsgramModal } from './components/AdsgramModal.tsx';
import { AdGuardTutorialModal } from './components/AdGuardTutorialModal.tsx';
import { AdLoadTimeoutModal } from './components/AdLoadTimeoutModal.tsx';
import { GlobalNoticeModal } from './components/GlobalNoticeModal.tsx';
import { SupportWidget } from './components/SupportWidget.tsx';
import {
  getDueHouseAd,
  markHouseAdShown,
  preloadDueHouseAdImage,
  SponsoredAdInterstitial,
  type SponsoredHouseAd,
} from './components/SponsoredAdInterstitial.tsx';
import { checkAdGuardDnsBlock, isAnyAdSdkLoaded, reloadAdsgramSdkScript } from './lib/adguard.ts';

const NAV_ITEMS: { id: TabKey; label: string; icon: typeof Home }[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'tasks', label: 'Tasks', icon: ListChecks },
  { id: 'tree', label: 'Tree', icon: Sprout },
  { id: 'withdraw', label: 'Withdraw', icon: Wallet },
  { id: 'profile', label: 'Profile', icon: User },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabKey>('home');
  const [data, setData] = useState<AppBootstrapPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null);
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [adModalTask, setAdModalTask] = useState<TaskItem | null>(null);
  const [multiAccountDismissed, setMultiAccountDismissed] = useState(false);
  const [adGuardBlocked, setAdGuardBlocked] = useState(false);
  const [adGuardModalOpen, setAdGuardModalOpen] = useState(false);
  const [adTimeoutModalOpen, setAdTimeoutModalOpen] = useState(false);
  const [adRetryNonce, setAdRetryNonce] = useState(0);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [houseAdState, setHouseAdState] = useState<{
    task: TaskItem;
    ad: SponsoredHouseAd;
  } | null>(null);
  const refreshingRef = useRef(false);
  const adWatchLockRef = useRef(false);
  const lastBootstrapSyncRef = useRef(0);

  const showToast = useCallback((kind: 'success' | 'error', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3200);
  }, []);

  const refreshBootstrapSilently = useCallback(async (force = false) => {
    if (refreshingRef.current) return;
    if (!force && Date.now() - lastBootstrapSyncRef.current < 15_000) return;
    refreshingRef.current = true;
    lastBootstrapSyncRef.current = Date.now();
    try {
      const payload = await fetchBootstrap();
      setData((prev) => {
        if (prev && payload.user.referralCount > prev.user.referralCount) {
          const added = payload.user.referralCount - prev.user.referralCount;
          triggerHaptic('success');
          showToast(
            'success',
            `🎉 ${added}টি নতুন রেফারেল যুক্ত হয়েছে! (+৳${(added * payload.referralBonusBdt).toFixed(2)})`,
          );
        }
        return payload;
      });
    } catch {
      // Ignore silent background sync errors
    } finally {
      refreshingRef.current = false;
    }
  }, [showToast]);

  useEffect(() => {
    initTelegramWebApp();
    const params = new URLSearchParams(window.location.search);
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const refParam =
      params.get('ref') ||
      params.get('tgWebAppStartParam') ||
      hashParams.get('tgWebAppStartParam') ||
      hashParams.get('ref') ||
      getTelegramStartParam() ||
      undefined;

    fetchBootstrap(refParam)
      .then((payload) => {
        setData(payload);
        setError(null);
        if (payload.multiAccountDetected) {
          triggerHaptic('error');
        } else if (payload.referralJustApplied) {
          triggerHaptic('success');
          showToast(
            'success',
            `🎉 রেফারেল সফল! +৳${payload.referralBonusBdt.toFixed(2)} ওয়েলকাম বোনাস যোগ হয়েছে।`,
          );
        }
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Unable to load Leaf | তরু.');
      })
      .finally(() => {
        setLoading(false);
      });
  }, [showToast]);

  useEffect(() => {
    if (!data) return;
    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'visible' && !adWatchLockRef.current) {
        void refreshBootstrapSilently(false);
      }
    };
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible' && !adWatchLockRef.current) {
        void refreshBootstrapSilently(false);
      }
    }, 60_000);
    return () => {
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.clearInterval(intervalId);
    };
  }, [Boolean(data), refreshBootstrapSilently]);

  useEffect(() => {
    if (!data) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled || isAnyAdSdkLoaded()) return;
      void checkAdGuardDnsBlock().then((res) => {
        if (!cancelled && res.blocked && !isAnyAdSdkLoaded()) {
          setAdGuardBlocked(true);
          setAdGuardModalOpen(true);
          triggerHaptic('error');
        }
      });
    }, 5500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [Boolean(data)]);

  // Preload 5-hour sponsored creative in the background when due
  useEffect(() => {
    if (!data) return;
    preloadDueHouseAdImage();
  }, [Boolean(data)]);

  // Automatically clear any stale AdGuard warning as soon as either ad SDK becomes available
  useEffect(() => {
    if (!adGuardBlocked) return;
    const id = window.setInterval(() => {
      if (isAnyAdSdkLoaded()) {
        setAdGuardBlocked(false);
        setAdGuardModalOpen(false);
        window.clearInterval(id);
      }
    }, 600);
    return () => window.clearInterval(id);
  }, [adGuardBlocked]);

  const handleAdLoadTimeout = useCallback(() => {
    triggerHaptic('error');
    setAdTimeoutModalOpen(true);
  }, []);

  const finishTaskCompletion = useCallback(
    async (task: TaskItem, source: 'miniapp' | 'adsgram') => {
      setBusyTaskId(task.id);
      try {
        const res = await completeTask(task.id, source);
        if (!res.ok) {
          triggerHaptic('error');
          showToast('error', res.error || 'Could not claim reward.');
          return;
        }
        if (res.payload) setData(res.payload);
        triggerHaptic('success');
        showToast('success', `+৳${(res.rewardBdt ?? task.rewardBdt).toFixed(2)} added to your balance!`);
      } catch {
        triggerHaptic('error');
        showToast('error', 'Network error while claiming reward.');
      } finally {
        setBusyTaskId(null);
      }
    },
    [showToast],
  );

  const handleStartTask = useCallback(
    async (task: TaskItem) => {
      if (task.category !== 'adsgram' && task.completedToday >= task.dailyLimit) return;
      triggerHaptic('light');

      if (task.category === 'adsgram') {
        const rawTaskBlock = (task.adsgramBlockId || '').trim().toLowerCase();
        if (task.id === 'sponsored-task-1' || rawTaskBlock.startsWith('task-')) {
          setActiveTab('tasks');
          return;
        }
        if (adWatchLockRef.current || isAdFlowActive()) return;

        // Strictly mutually exclusive: if the 5-hour sponsored interstitial is due,
        // run ONLY it — never trigger Adsgram or Monetag on the same click.
        const tgPresent = Boolean(window.Telegram?.WebApp?.initData);
        const dueHouseAd = tgPresent ? getDueHouseAd() : null;
        if (dueHouseAd) {
          if (!acquireAdFlowLock()) return;
          adWatchLockRef.current = true;
          markHouseAdShown(dueHouseAd.id);
          setBusyTaskId(task.id);
          setHouseAdState({ task, ad: dueHouseAd });
          return;
        }

        adWatchLockRef.current = true;
        const blockId =
          normalizeAdsgramVideoBlockId(task.adsgramBlockId) ||
          normalizeAdsgramVideoBlockId(data?.adsgramBlockId);
        const backupBlockId = normalizeAdsgramVideoBlockId(data?.adsgramBlockId2);
        setBusyTaskId(task.id);
        let sdkResult: Awaited<ReturnType<typeof tryShowAdsgramSdk>>;
        try {
          sdkResult = await tryShowAdsgramSdk(blockId, backupBlockId);
        } finally {
          adWatchLockRef.current = false;
          setBusyTaskId(null);
        }
        if (!sdkResult.usedSdk) {
          triggerHaptic('error');
          if (sdkResult.reason === 'adblock') {
            setAdGuardBlocked(true);
            setAdGuardModalOpen(true);
            showToast('error', 'AdGuard / Private DNS চালু আছে! অ্যাড দেখতে DNS বন্ধ করুন।');
          } else if (sdkResult.reason === 'unconfigured') {
            showToast('error', 'ভিডিও অ্যাড এই মুহূর্তে সেটআপ করা হয়নি। কিছুক্ষণ পর আবার চেষ্টা করুন।');
          } else {
            showToast('error', 'ভিডিও অ্যাড দেখে আয় করতে Telegram এর ভেতরে অ্যাপ ওপেন করুন।');
          }
          return;
        }
        setAdGuardBlocked(false);
        if (sdkResult.done) {
          await finishTaskCompletion(task, 'adsgram');
        } else {
          triggerHaptic('error');
          if (sdkResult.reason === 'timeout' || sdkResult.reason === 'too_long_session') {
            setAdTimeoutModalOpen(true);
          }
          showToast(
            'error',
            sdkResult.message || 'পুরো ভিডিও দেখার পর বোনাস যোগ হবে, অনুগ্রহ করে আবার চেষ্টা করুন।',
          );
        }
        return;
      }

      if (task.actionUrl) {
        openExternalLink(task.actionUrl);
      } else if (task.id === 'channel-join-onetime') {
        const ch = (data?.settings?.channelUrl || '').trim();
        openExternalLink(
          ch.startsWith('https://') || ch.startsWith('http://') ? ch : 'https://t.me/leaftaru',
        );
      }
      await finishTaskCompletion(task, 'miniapp');
    },
    [data?.adsgramBlockId, data?.adsgramBlockId2, data?.settings?.channelUrl, finishTaskCompletion, showToast],
  );

  const handleAdModalClaim = useCallback(
    async (task: TaskItem) => {
      setAdModalTask(null);
      await finishTaskCompletion(task, 'adsgram');
    },
    [finishTaskCompletion],
  );

  const handleHouseAdFinish = useCallback(
    async (completed: boolean) => {
      const current = houseAdState;
      setHouseAdState(null);
      if (!current) {
        releaseAdFlowLock();
        adWatchLockRef.current = false;
        setBusyTaskId(null);
        return;
      }
      try {
        if (completed) {
          markAdFlowCompleted();
          await finishTaskCompletion(current.task, 'adsgram');
        } else {
          triggerHaptic('error');
          showToast(
            'error',
            'অ্যাড সম্পূর্ণ দেখার আগেই বন্ধ করা হয়েছে। বোনাস পেতে পুরো অ্যাড দেখুন।',
          );
        }
      } finally {
        releaseAdFlowLock();
        adWatchLockRef.current = false;
        setBusyTaskId(null);
      }
    },
    [finishTaskCompletion, houseAdState, showToast],
  );

  const handleSponsoredTaskReward = useCallback(() => {
    const meta = data?.tasks.find((t) => t.id === 'sponsored-task-1') || {
      id: 'sponsored-task-1',
      title: 'Sponsored Partner Task',
      titleBn: 'স্পনসরড চ্যানেল টাস্ক',
      description: '',
      category: 'adsgram' as const,
      rewardBdt: 0.9,
      dailyLimit: 999999,
      completedToday: 0,
      cooldownSeconds: 10,
      actionUrl: null,
      adsgramBlockId: data?.adsgramTaskBlockId || null,
    };
    void finishTaskCompletion(meta, 'adsgram');
  }, [data?.adsgramTaskBlockId, data?.tasks, finishTaskCompletion]);

  const handleWithdraw = useCallback(
    async (
      method: WithdrawMethodId,
      amountBdt: number,
      accountNumber: string,
    ): Promise<boolean> => {
      setWithdrawBusy(true);
      try {
        const res = await submitWithdrawal(method, amountBdt, accountNumber);
        if (!res.ok) {
          triggerHaptic('error');
          showToast('error', res.error || 'Withdrawal failed.');
          return false;
        }
        if (res.payload) setData(res.payload);
        triggerHaptic('success');
        return true;
      } catch {
        triggerHaptic('error');
        showToast('error', 'Network error while submitting withdrawal.');
        return false;
      } finally {
        setWithdrawBusy(false);
      }
    },
    [showToast],
  );

  const handleShareReferral = useCallback(() => {
    if (!data) return;
    triggerHaptic('light');
    const url = buildReferralLink(data.botUsername, data.miniAppShortName, data.user.referralCode);
    const text = `🍃 Leaf | তরু — বট স্টার্ট করে “ইনকাম করুন” এ ক্লিক করলেই দুজনেই পাবো ৳১০ বোনাস! বিশ্বস্ত ও দ্রুত পেমেন্ট।`;
    shareTelegramUrl(url, text);
  }, [data]);

  const selectTab = (tab: TabKey) => {
    triggerHaptic('light');
    setActiveTab(tab);
    if (tab === 'home' || tab === 'profile' || tab === 'withdraw') {
      void refreshBootstrapSilently();
    }
  };

  if (loading) {
    return (
      <div className="leaf-canvas-bg flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <div className="leaf-card-soft flex h-20 w-20 items-center justify-center">
          <LeafLogo size={54} animated />
        </div>
        <div className="mt-4 text-2xl font-bold tracking-tight text-[#0F2418]">
          Leaf | তরু
        </div>
        <p className="mt-1 text-xs text-[#526B5C]">Loading your wallet...</p>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="leaf-canvas-bg flex min-h-screen flex-col items-center justify-center p-6 text-center">
        <AlertCircle className="h-10 w-10 text-[#B91C1C]" />
        <h1 className="mt-3 text-lg font-bold text-[#0F2418]">Connection Issue</h1>
        <p className="mt-1 max-w-xs text-xs text-[#526B5C]">{error || 'Please try again.'}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="leaf-btn-primary mt-4 min-h-[42px] rounded-xl px-6 text-sm font-semibold"
        >
          Reload
        </button>
      </div>
    );
  }

  const isTreeView = activeTab === 'tree';

  return (
    <div className={`leaf-canvas-bg relative min-h-screen text-[#0F2418] ${isTreeView ? 'overflow-hidden' : 'pb-28 lg:pb-12'}`}>
      {!isTreeView && <AmbientLeafBackdrop />}

      {/* Clean Modern Top Bar (hidden on mobile during fullscreen Tree view) */}
      <header className={`${isTreeView ? 'hidden lg:block' : 'block'} sticky top-0 z-30 h-[56px] border-b border-[#D2E8D6] bg-[#F4FAF5]/92 lg:h-16`}>
        <div className="mx-auto flex h-full max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => selectTab('home')}
            className="flex items-center gap-2 whitespace-nowrap shrink-0"
          >
            <LeafLogo size={28} animated />
            <span className="text-base font-extrabold tracking-tight text-[#0C2316] sm:text-lg">
              Leaf | তরু
            </span>
          </button>

          <nav className="hidden items-center gap-1 lg:flex" aria-label="Main navigation">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className={`rounded-xl px-4 py-1.5 text-sm font-semibold transition-all whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-gradient-to-r from-[#E6F6EA] to-[#DCF2E6] text-[#15803D] shadow-xs'
                      : 'text-[#506C5B] hover:text-[#0C2316]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => selectTab('withdraw')}
            className="flex min-h-[34px] items-center rounded-xl border border-[#C6E2CB] bg-gradient-to-r from-[#FFFFFF] to-[#ECF9EF] px-3.5 text-xs font-extrabold text-[#15803D] shadow-xs hover:border-[#9FD0A9] transition-all tabular-nums whitespace-nowrap shrink-0"
          >
            ৳{data.user.balanceBdt.toFixed(2)}
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className={isTreeView ? 'relative z-10' : 'relative z-10 mx-auto max-w-6xl px-4 py-5 sm:px-6 lg:py-7'}>
        {!isTreeView && data.multiAccountDetected && (
          <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-[#F5C6C6] bg-[#FEF2F2] p-3.5 text-xs font-semibold text-[#B91C1C] shadow-xs">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
            <span>
              {data.referralCancelled
                ? '⚠️ সতর্কবার্তা: একই ডিভাইস/ব্রাউজারে একাধিক অ্যাকাউন্ট ব্যবহারের কারণে আপনার রেফারেল বাতিল (Cancel) করা হয়েছে।'
                : '⚠️ সতর্কবার্তা: এই ডিভাইস/ব্রাউজারে আগে থেকেই আরেকটি অ্যাকাউন্ট শনাক্ত হয়েছে। প্রতিটি ডিভাইসে শুধু একটি অ্যাকাউন্ট ব্যবহার করুন।'}
            </span>
          </div>
        )}
        {!isTreeView && adGuardBlocked && (
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#F5D799] bg-[#FFFBEB] p-3.5 text-xs text-[#78350F] shadow-xs">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
              <span>
                <b>AdGuard / Private DNS চালু আছে!</b> অ্যাড ও টাস্ক চালু করতে AdGuard DNS বন্ধ করুন।
              </span>
            </div>
            <button
              type="button"
              onClick={() => setAdGuardModalOpen(true)}
              className="shrink-0 rounded-xl bg-[#D97706] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#B45309]"
            >
              বন্ধ করার নিয়ম (Tutorial)
            </button>
          </div>
        )}
        {!isTreeView && data.user.isBanned && (
          <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-[#F5C6C6] bg-[#FEF2F2] p-3.5 text-xs font-semibold text-[#B91C1C]">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Your account has been suspended. Task rewards and withdrawals are disabled.</span>
          </div>
        )}
        {activeTab === 'home' && (
          <HomeView
            user={data.user}
            tasks={data.tasks}
            botUsername={data.botUsername}
            miniAppShortName={data.miniAppShortName}
            adsgramBlockId={data.adsgramBlockId}
            adsgramBlockId2={data.adsgramBlockId2}
            settings={data.settings}
            busyTaskId={busyTaskId}
            adGuardBlocked={adGuardBlocked}
            adRetryNonce={adRetryNonce}
            onNavigate={setActiveTab}
            onStartTask={handleStartTask}
            onShareReferral={handleShareReferral}
            onAdLoadTimeout={handleAdLoadTimeout}
            onPayloadUpdate={setData}
            onNotify={showToast}
          />
        )}

        {activeTab === 'tasks' && (
          <TasksView
            tasks={data.tasks}
            busyTaskId={busyTaskId}
            leafStreak={data.user.leafStreak}
            adsgramTaskBlockId={data.adsgramTaskBlockId}
            settings={data.settings}
            adGuardBlocked={adGuardBlocked}
            onStartTask={handleStartTask}
            onSponsoredTaskReward={handleSponsoredTaskReward}
            onAdGuardDetected={() => {
              setAdGuardBlocked(true);
              setAdGuardModalOpen(true);
            }}
            onOpenAdGuardTutorial={() => setAdGuardModalOpen(true)}
            onAdLoadTimeout={handleAdLoadTimeout}
            onNotify={showToast}
          />
        )}

        {activeTab === 'tree' && (
          <TreeGameView
            user={data.user}
            initialBirdState={data.birdState}
            onPayloadUpdate={setData}
            onNotify={showToast}
          />
        )}

        {activeTab === 'withdraw' && (
          <WithdrawView
            user={data.user}
            withdrawals={data.withdrawals}
            busy={withdrawBusy}
            isAdmin={data.isAdmin}
            settings={data.settings}
            onShareReferral={handleShareReferral}
            onWithdraw={handleWithdraw}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            user={data.user}
            referrals={data.referrals}
            botUsername={data.botUsername}
            miniAppShortName={data.miniAppShortName}
            isAdmin={data.isAdmin}
            settings={data.settings}
            onShareReferral={handleShareReferral}
          />
        )}
      </main>

      {/* Modern Light SaaS Floating Bottom Navigation Dock */}
      <div className="pointer-events-none fixed right-0 bottom-0 left-0 z-40 px-3 pb-3 pb-safe lg:hidden">
        <nav
          className="leaf-bottom-dock pointer-events-auto mx-auto grid h-[64px] max-w-md grid-cols-5 items-center rounded-2xl px-1.5"
          aria-label="Bottom navigation"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const isCenter = item.id === 'tree';

            if (isCenter) {
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTab(item.id)}
                  className="flex h-full flex-col items-center justify-center active:scale-95 transition-transform"
                  aria-label="Tree Game"
                >
                  <span
                    className={`-mt-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-[#16A34A] via-[#059669] to-[#0F766E] text-white ring-[3px] ring-white transition-all ${
                      active
                        ? 'shadow-[0_12px_26px_-6px_rgba(5,150,105,0.78)] scale-[1.03]'
                        : 'shadow-[0_8px_20px_-6px_rgba(5,150,105,0.62)] hover:brightness-105'
                    }`}
                  >
                    <Icon className="h-[22px] w-[22px]" strokeWidth={2.1} />
                  </span>
                </button>
              );
            }

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTab(item.id)}
                className={`relative flex h-full flex-col items-center justify-center gap-1 transition-colors ${
                  active ? 'text-[#15803D]' : 'text-[#5A7564] hover:text-[#0C2316]'
                }`}
              >
                <Icon className="h-[20px] w-[20px]" strokeWidth={active ? 2.25 : 1.75} />
                <span className={`text-[10px] leading-none ${active ? 'font-bold' : 'font-medium'}`}>
                  {item.label}
                </span>
                {active && (
                  <span className="absolute bottom-1 h-0.5 w-5 rounded-full bg-gradient-to-r from-[#16A34A] to-[#0D9488]" />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Floating Support Widget */}
      {!isTreeView && <SupportWidget settings={data.settings} />}

      {/* Global Notice Popup (once every 2 hours on Dashboard) */}
      {activeTab === 'home' && !data.multiAccountDetected && !houseAdState && (
        <GlobalNoticeModal notice={data.settings?.globalNotice} />
      )}

      {/* Multi-Account & Referral Cancelled Warning Modal */}
      {data.multiAccountDetected && !multiAccountDismissed && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-sm rounded-3xl border border-[#FCA5A5] bg-white p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FEF2F2] text-[#DC2626] ring-1 ring-[#FECACA]">
                  <ShieldAlert className="h-5 w-5" />
                </span>
                <div>
                  <h2 className="text-sm font-extrabold text-[#7F1D1D]">
                    একাধিক অ্যাকাউন্ট সতর্কবার্তা!
                  </h2>
                  <p className="text-[11px] font-semibold text-[#B91C1C]">
                    {data.referralCancelled ? 'রেফারেল বাতিল (Cancelled)' : 'ডিভাইস কুকি শনাক্ত'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMultiAccountDismissed(true)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F8FAFC] text-[#64748B]"
                aria-label="বন্ধ করুন"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3.5 rounded-2xl border border-[#FECACA] bg-[#FFF5F5] p-3.5 text-xs leading-relaxed text-[#7F1D1D]">
              {data.referralCancelled ? (
                <>
                  এই ব্রাউজার / ডিভাইসে আগে থেকেই আরেকটি <b>Leaf | তরু</b> অ্যাকাউন্ট লগইন করা ছিল। একই ডিভাইস থেকে ২–৩টি Telegram অ্যাকাউন্ট দিয়ে রেফার করা সম্পূর্ণ নিষিদ্ধ — তাই আপনার এই রেফারেল বোনাসটি <b>বাতিল (Cancel)</b> করা হয়েছে।
                </>
              ) : (
                <>
                  এই ব্রাউজার / ডিভাইসে আগে থেকেই আরেকটি <b>Leaf | তরু</b> অ্যাকাউন্টের কুকি পাওয়া গেছে। অনুগ্রহ করে প্রতিটি ডিভাইসে একটি মাত্র অ্যাকাউন্ট ব্যবহার করুন — একাধিক অ্যাকাউন্টে কোনো রেফারেল বোনাস দেওয়া হয় না।
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMultiAccountDismissed(true)}
              className="mt-4 w-full rounded-xl bg-[#DC2626] py-2.5 text-sm font-extrabold text-white shadow-sm hover:bg-[#B91C1C] active:scale-[0.985] transition-all"
            >
              বুঝেছি
            </button>
          </div>
        </div>
      )}

      {/* AdGuard DNS Warning & Off Tutorial Modal */}
      <AdGuardTutorialModal
        open={adGuardModalOpen && !houseAdState}
        detectedBlocked={adGuardBlocked}
        onClose={() => setAdGuardModalOpen(false)}
        onResolved={() => {
          setAdGuardBlocked(false);
          setAdGuardModalOpen(false);
          setAdRetryNonce((n) => n + 1);
          showToast('success', '🎉 AdGuard DNS বন্ধ হয়েছে! এখন সব অ্যাড ও টাস্ক চলবে।');
        }}
      />

      {/* 5-Minute Ad Load Timeout Popup */}
      <AdLoadTimeoutModal
        open={adTimeoutModalOpen && !houseAdState}
        onClose={() => setAdTimeoutModalOpen(false)}
        onRetry={() => {
          setAdTimeoutModalOpen(false);
          void reloadAdsgramSdkScript(true);
          setAdRetryNonce((n) => n + 1);
        }}
      />

      {/* Adsgram Modal */}
      <AdsgramModal
        task={adModalTask}
        onClose={() => setAdModalTask(null)}
        onRewardReady={handleAdModalClaim}
      />

      {/* 5-Hour Sponsored Rewarded Interstitial (mutually exclusive with Adsgram & Monetag) */}
      <SponsoredAdInterstitial
        ad={houseAdState?.ad ?? null}
        onFinish={handleHouseAdFinish}
      />

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className={`fixed top-16 left-1/2 z-50 flex w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold shadow-lg border ${
            toast.kind === 'success'
              ? 'bg-[#0F2418] text-white border-[#15803D]'
              : 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]'
          }`}
        >
          {toast.kind === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-[#4ADE80] shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 text-[#B91C1C] shrink-0" />
          )}
          <span className="leading-snug break-words">{toast.text}</span>
        </div>
      )}
    </div>
  );
}
