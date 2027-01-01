import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Gift,
  Headphones,
  Loader2,
  Megaphone,
  MessageCircle,
  Play,
  Share2,
  Sparkles,
  Ticket,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  buildReferralLink,
  REFERRAL_BONUS_BDT,
  type AppBootstrapPayload,
  type AppSettings,
  type TabKey,
  type TaskItem,
  type UserProfile,
} from '../../shared/types.ts';
import { LeafWatermark } from './LeafCardEffects.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { redeemGiftCode } from '../lib/api.ts';
import {
  ADSGRAM_FALLBACK_AFTER_MS,
  ADSGRAM_LOAD_TIMEOUT_MS,
  getAdsgramCooldownRemainingMs,
  isValidAdsgramVideoBlockId,
  openExternalLink,
  PRIMARY_AD_NETWORK,
  triggerHaptic,
  warmUpAdsgramController,
} from '../lib/telegram.ts';
import { reloadAdsgramSdkScript, reloadMonetagSdkScript } from '../lib/adguard.ts';

interface HomeViewProps {
  user: UserProfile;
  tasks: TaskItem[];
  botUsername: string;
  miniAppShortName: string;
  adsgramBlockId?: string;
  adsgramBlockId2?: string;
  settings?: AppSettings;
  busyTaskId?: string | null;
  adGuardBlocked?: boolean;
  adRetryNonce?: number;
  onNavigate: (tab: TabKey) => void;
  onStartTask: (task: TaskItem) => void;
  onShareReferral: () => void;
  onAdLoadTimeout?: () => void;
  onPayloadUpdate?: (payload: AppBootstrapPayload) => void;
  onNotify?: (kind: 'success' | 'error', text: string) => void;
}

function safeHttpUrl(raw?: string): string {
  const clean = (raw || '').trim();
  return clean.startsWith('https://') || clean.startsWith('http://') ? clean : '';
}

export const HomeView: React.FC<HomeViewProps> = ({
  user,
  tasks,
  botUsername,
  miniAppShortName,
  adsgramBlockId,
  adsgramBlockId2,
  settings,
  busyTaskId = null,
  adGuardBlocked = false,
  adRetryNonce = 0,
  onNavigate,
  onStartTask,
  onShareReferral,
  onAdLoadTimeout,
  onPayloadUpdate,
  onNotify,
}) => {
  const [copied, setCopied] = useState(false);
  const insideTelegram =
    typeof window !== 'undefined' && Boolean(window.Telegram?.WebApp?.initData);
  const [adSdkReady, setAdSdkReady] = useState(
    () =>
      typeof window !== 'undefined' &&
      (PRIMARY_AD_NETWORK === 'monetag_only'
        ? typeof window.show_12596147 === 'function'
        : typeof window.show_12596147 === 'function' || Boolean(window.Adsgram)),
  );
  const [adSdkTimedOut, setAdSdkTimedOut] = useState(false);
  const [cooldownMs, setCooldownMs] = useState(() => getAdsgramCooldownRemainingMs());

  const videoAdTasks = tasks.filter(
    (t) =>
      t.category === 'adsgram' &&
      t.id !== 'sponsored-task-1' &&
      !(t.adsgramBlockId || '').trim().toLowerCase().startsWith('task-') &&
      (!t.adsgramBlockId || isValidAdsgramVideoBlockId(t.adsgramBlockId)),
  );
  const primaryAdTask = videoAdTasks[0] || null;
  const primaryBlockTarget = primaryAdTask?.adsgramBlockId || adsgramBlockId;
  const onAdLoadTimeoutRef = useRef(onAdLoadTimeout);
  onAdLoadTimeoutRef.current = onAdLoadTimeout;

  useEffect(() => {
    if (!insideTelegram) return;
    let disposed = false;
    void reloadMonetagSdkScript();

    if (PRIMARY_AD_NETWORK === 'monetag_only') {
      if (typeof window.show_12596147 === 'function') {
        setAdSdkReady(true);
        setAdSdkTimedOut(false);
        return;
      }
      setAdSdkReady(false);
      setAdSdkTimedOut(false);
      const monetagPoll = window.setInterval(() => {
        if (disposed) return;
        if (typeof window.show_12596147 === 'function') {
          setAdSdkReady(true);
          setAdSdkTimedOut(false);
          window.clearInterval(monetagPoll);
        }
      }, 250);
      const retryMonetag = window.setTimeout(() => {
        if (!disposed && typeof window.show_12596147 !== 'function') {
          void reloadMonetagSdkScript().then((ok) => {
            if (!disposed && (ok || typeof window.show_12596147 === 'function')) {
              setAdSdkReady(true);
            }
          });
        }
      }, 10_000);
      const monetagTimeout = window.setTimeout(() => {
        if (!disposed && typeof window.show_12596147 !== 'function') {
          setAdSdkTimedOut(true);
          onAdLoadTimeoutRef.current?.();
        }
        window.clearInterval(monetagPoll);
      }, ADSGRAM_LOAD_TIMEOUT_MS);
      return () => {
        disposed = true;
        window.clearInterval(monetagPoll);
        window.clearTimeout(retryMonetag);
        window.clearTimeout(monetagTimeout);
      };
    }

    if (window.Adsgram) {
      warmUpAdsgramController(primaryBlockTarget, adsgramBlockId2);
      setAdSdkReady(true);
      setAdSdkTimedOut(false);
      return;
    }

    if (typeof window.show_12596147 === 'function') {
      setAdSdkReady(true);
      setAdSdkTimedOut(false);
    } else {
      setAdSdkReady(false);
      setAdSdkTimedOut(false);
    }

    // Wait cleanly for the primary sad.min.js script without prematurely destroying it
    void reloadAdsgramSdkScript(false).then((loaded) => {
      if (disposed) return;
      if (loaded || window.Adsgram) {
        warmUpAdsgramController(primaryBlockTarget, adsgramBlockId2);
        setAdSdkReady(true);
      } else if (typeof window.show_12596147 === 'function') {
        setAdSdkReady(true);
      }
    });

    const interval = window.setInterval(() => {
      if (disposed) return;
      if (window.Adsgram) {
        warmUpAdsgramController(primaryBlockTarget, adsgramBlockId2);
        setAdSdkReady(true);
        window.clearInterval(interval);
      } else if (typeof window.show_12596147 === 'function') {
        setAdSdkReady(true);
      }
    }, 250);

    // Gentle mid-flight retry at 15s, 45s & 120s only if Adsgram still hasn't loaded
    const retry15 = window.setTimeout(() => {
      if (!disposed && !window.Adsgram) {
        void reloadAdsgramSdkScript(false).then((loaded) => {
          if (disposed) return;
          if (loaded || window.Adsgram) {
            warmUpAdsgramController(primaryBlockTarget, adsgramBlockId2);
            setAdSdkReady(true);
          } else if (typeof window.show_12596147 === 'function') {
            setAdSdkReady(true);
          }
        });
      }
    }, 15_000);

    const retry45 = window.setTimeout(() => {
      if (!disposed && !window.Adsgram) {
        void reloadAdsgramSdkScript(true).then((loaded) => {
          if (disposed) return;
          if (loaded || window.Adsgram) {
            warmUpAdsgramController(primaryBlockTarget, adsgramBlockId2);
            setAdSdkReady(true);
          } else if (typeof window.show_12596147 === 'function') {
            setAdSdkReady(true);
          }
        });
      }
    }, 45_000);

    const retry60 = window.setTimeout(() => {
      if (!disposed && !window.Adsgram) {
        void reloadMonetagSdkScript().then((monetagOk) => {
          if (!disposed && (monetagOk || typeof window.show_12596147 === 'function')) {
            setAdSdkReady(true);
          }
        });
      }
    }, ADSGRAM_FALLBACK_AFTER_MS);

    const retry120 = window.setTimeout(() => {
      if (!disposed && !window.Adsgram) {
        if (typeof window.show_12596147 === 'function') {
          setAdSdkReady(true);
        }
        void reloadAdsgramSdkScript(true).then((loaded) => {
          if (!disposed && (loaded || window.Adsgram)) {
            warmUpAdsgramController(primaryBlockTarget, adsgramBlockId2);
            setAdSdkReady(true);
          }
        });
      }
    }, 120_000);

    const retry210 = window.setTimeout(() => {
      if (!disposed && !window.Adsgram) {
        void reloadAdsgramSdkScript(true).then((loaded) => {
          if (!disposed && (loaded || window.Adsgram)) {
            warmUpAdsgramController(primaryBlockTarget, adsgramBlockId2);
            setAdSdkReady(true);
          }
        });
      }
    }, 210_000);

    // 5-minute timeout -> show popup telling user to exit & reopen app if neither Adsgram nor Monetag is ready
    const timeout = window.setTimeout(() => {
      if (!disposed && !window.Adsgram && typeof window.show_12596147 !== 'function') {
        setAdSdkTimedOut(true);
        onAdLoadTimeoutRef.current?.();
      }
      window.clearInterval(interval);
    }, ADSGRAM_LOAD_TIMEOUT_MS);

    return () => {
      disposed = true;
      window.clearInterval(interval);
      window.clearTimeout(retry15);
      window.clearTimeout(retry45);
      window.clearTimeout(retry60);
      window.clearTimeout(retry120);
      window.clearTimeout(retry210);
      window.clearTimeout(timeout);
    };
  }, [adRetryNonce, adsgramBlockId2, insideTelegram, primaryBlockTarget]);

  // Keep Watch Video button disabled during Adsgram's 5s post-reward cooldown
  useEffect(() => {
    const syncCooldown = () => {
      const rem = getAdsgramCooldownRemainingMs();
      setCooldownMs(rem);
      return rem;
    };
    const rem = syncCooldown();
    if (rem <= 0 && !busyTaskId) return;
    const id = window.setInterval(() => {
      if (syncCooldown() <= 0 && !busyTaskId) {
        window.clearInterval(id);
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [busyTaskId, user.adsWatched]);
  const [giftCode, setGiftCode] = useState('');
  const [giftBusy, setGiftBusy] = useState(false);
  const [giftResult, setGiftResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const channelUrl = safeHttpUrl(settings?.channelUrl);
  const paymentGroupUrl = safeHttpUrl(settings?.paymentGroupUrl);
  const supportUrl = safeHttpUrl(settings?.supportUrl);
  const hasCommunityLinks = Boolean(channelUrl || paymentGroupUrl || supportUrl);

  const inviteLink = buildReferralLink(botUsername, miniAppShortName, user.referralCode);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard unavailable fallback
    }
  };

  const handleRedeemGiftCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = giftCode.trim().toUpperCase();
    if (!cleaned || giftBusy) return;
    triggerHaptic('light');
    setGiftBusy(true);
    setGiftResult(null);
    try {
      const res = await redeemGiftCode(cleaned);
      if (!res.ok) {
        triggerHaptic('error');
        const msg = res.error || 'গিফট কোডটি সঠিক নয়।';
        setGiftResult({ ok: false, text: msg });
        onNotify?.('error', msg);
        return;
      }
      if (res.payload) onPayloadUpdate?.(res.payload);
      const bonus = typeof res.rewardBdt === 'number' ? res.rewardBdt : 0;
      const okMsg = `অভিনন্দন! +৳${bonus.toFixed(2)} গিফট বোনাস যোগ হয়েছে!`;
      setGiftCode('');
      setGiftResult({ ok: true, text: okMsg });
      triggerHaptic('success');
      onNotify?.('success', okMsg);
    } catch {
      triggerHaptic('error');
      const errMsg = 'নেটওয়ার্ক সমস্যা, আবার চেষ্টা করুন।';
      setGiftResult({ ok: false, text: errMsg });
      onNotify?.('error', errMsg);
    } finally {
      setGiftBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl space-y-4 py-1 sm:py-4">
      {/* 1. Premium Centered Profile + Atmospheric Gradient Card */}
      <section className="leaf-profile-hero overflow-hidden px-6 pt-7 pb-6 text-center">
        <LeafWatermark className="-left-10 -top-10 h-36 w-36 rotate-[165deg]" opacity={0.055} />
        <LeafWatermark className="-right-10 -bottom-12 h-36 w-36 rotate-[-12deg]" opacity={0.065} />

        <div className="relative z-10 flex flex-col items-center">
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="transition-transform active:scale-95"
            aria-label="Open Profile"
          >
            <UserAvatar
              avatarUrl={user.avatarUrl}
              firstName={user.firstName}
              streak={user.leafStreak}
              size="lg"
              animated
            />
          </button>

          <h1 className="mt-4 text-xl font-extrabold tracking-tight text-[#0C2316]">
            {user.firstName} {user.lastName}
          </h1>
          <div className="mt-0.5 text-xs font-medium text-[#506C5B] tabular-nums">
            {user.username &&
            user.username !== 'guest' &&
            user.username !== 'member' &&
            !user.username.startsWith('user_') ? (
              <>
                @{user.username}
                <span className="mx-1.5 text-[#9ABAA2]" aria-hidden="true">·</span>
                UID {user.telegramId}
              </>
            ) : (
              <>UID {user.telegramId}</>
            )}
          </div>
        </div>
      </section>

      {/* 2. Premium Split Gradient Balance Card */}
      <div>
        <section className="leaf-balance-surface overflow-hidden p-5 sm:p-6">
        <LeafWatermark className="-right-10 -bottom-10 h-36 w-36 rotate-[18deg]" opacity={0.08} />

        <div className="relative z-10 grid grid-cols-2 divide-x divide-[#CBE4D0]">
          {/* Left: Available Balance */}
          <div className="pr-4">
            <div className="flex items-center gap-2 text-xs font-medium text-[#506C5B]">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-[#16A34A] to-[#059669] text-white">
                <Wallet className="h-3.5 w-3.5" strokeWidth={2.1} />
              </span>
              Balance
            </div>
            <div className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#0C2316] tabular-nums sm:text-3xl">
              ৳{user.balanceBdt.toFixed(2)}
            </div>
          </div>

          {/* Right: Total Earned */}
          <div className="pl-4 sm:pl-6">
            <div className="flex items-center gap-2 text-xs font-medium text-[#506C5B]">
              <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-gradient-to-br from-[#0D9488] to-[#0F766E] text-white">
                <TrendingUp className="h-3.5 w-3.5" strokeWidth={2.1} />
              </span>
              Total Earned
            </div>
            <div className="mt-2.5 text-2xl font-extrabold tracking-tight text-[#15803D] tabular-nums sm:text-3xl">
              ৳{user.totalEarnedBdt.toFixed(2)}
            </div>
          </div>
        </div>

        {/* Dual Modern SaaS Actions */}
        <div className="relative z-10 mt-6 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('withdraw')}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#C6E2CB] bg-white px-4 text-sm font-semibold text-[#0C2316] shadow-xs hover:bg-[#F3FAF4] active:scale-[0.985] transition-all whitespace-nowrap"
          >
            <Wallet className="h-4 w-4 text-[#15803D]" strokeWidth={2} />
            Withdraw
          </button>
          {(() => {
            const isAdBusy = Boolean(primaryAdTask && busyTaskId === primaryAdTask.id);
            const isCooldown = Boolean(primaryAdTask && cooldownMs > 0);
            const isAdWarmingUp = Boolean(
              primaryAdTask && insideTelegram && !adSdkReady && !adSdkTimedOut && !adGuardBlocked,
            );
            const isAdNotReady = Boolean(
              primaryAdTask && insideTelegram && (!adSdkReady || adSdkTimedOut),
            );
            const buttonDisabled = Boolean(isAdBusy || isCooldown || isAdNotReady);

            return (
              <button
                type="button"
                disabled={buttonDisabled}
                onClick={() => {
                  if (primaryAdTask) {
                    onStartTask(primaryAdTask);
                  } else {
                    onNavigate('tasks');
                  }
                }}
                className="leaf-btn-primary flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-65"
              >
                {isAdBusy || isAdWarmingUp || isCooldown ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" strokeWidth={2.2} />
                    অ্যাড লোড হচ্ছে...
                  </>
                ) : adGuardBlocked && !adSdkReady && primaryAdTask ? (
                  <>
                    <Play className="h-4 w-4" strokeWidth={2} />
                    DNS বন্ধ করুন
                  </>
                ) : adSdkTimedOut && primaryAdTask && !adSdkReady ? (
                  <>
                    <Play className="h-4 w-4" strokeWidth={2} />
                    লোড হয়নি
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" strokeWidth={2} />
                    অ্যাড দেখুন
                  </>
                )}
              </button>
            );
          })()}
        </div>

        {primaryAdTask && insideTelegram && adSdkTimedOut && !adSdkReady && !adGuardBlocked && (
          <div className="relative z-10 mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#F5C6C6] bg-[#FEF2F2] px-3 py-2 text-[11px] font-semibold text-[#B91C1C]">
            <span>৫ মিনিটে অ্যাড লোড হয়নি। অ্যাপ থেকে বের হয়ে আবার ঢুকুন।</span>
            <button
              type="button"
              onClick={() => onAdLoadTimeout?.()}
              className="shrink-0 rounded-lg bg-[#DC2626] px-2.5 py-1 text-[10px] font-bold text-white"
            >
              সমাধান
            </button>
          </div>
        )}
        </section>

        <div className="mt-2 rounded-xl border border-[#D4E9D8] bg-[#F5FBF6] px-3.5 py-2 text-center text-xs font-bold text-[#15803D] tabular-nums">
          প্রতি ৩০ সেকেন্ডের এড{' '}
          {(primaryAdTask?.rewardBdt ?? 0.8)
            .toFixed(2)
            .replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)])}{' '}
          টাকা
        </div>
      </div>

      {/* 2.5 Gift Code Redeem Card */}
      <section className="leaf-card p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white shadow-[0_6px_14px_-6px_rgba(217,119,6,0.55)]">
              <Ticket className="h-4 w-4" strokeWidth={2.2} />
            </span>
            <div>
              <h2 className="text-sm font-extrabold tracking-tight text-[#0C2316]">
                গিফট কোড (Gift Code)
              </h2>
              <p className="text-[11px] text-[#506C5B]">
                অফিসিয়াল চ্যানেল থেকে পাওয়া কোড দিয়ে বোনাস নিন
              </p>
            </div>
          </div>
          <Sparkles className="h-4 w-4 shrink-0 text-[#D97706]" />
        </div>

        <form onSubmit={handleRedeemGiftCode} className="mt-3 flex items-center gap-2">
          <input
            type="text"
            maxLength={24}
            value={giftCode}
            onChange={(e) => {
              setGiftCode(e.target.value.toUpperCase());
              if (giftResult) setGiftResult(null);
            }}
            placeholder="কোড লিখুন (যেমন: LEAF50)"
            disabled={giftBusy}
            className="h-11 min-w-0 flex-1 rounded-xl border border-[#CBE6D0] bg-[#F8FCF9] px-3.5 font-mono text-xs font-bold tracking-wider text-[#0C2316] uppercase outline-none transition-colors focus:border-[#15803D] focus:bg-white focus:ring-2 focus:ring-[#15803D]/15"
          />
          <button
            type="submit"
            disabled={giftBusy || !giftCode.trim()}
            className="leaf-btn-primary flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-extrabold disabled:opacity-55"
          >
            {giftBusy ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                চেক হচ্ছে
              </>
            ) : (
              'ক্লেইম'
            )}
          </button>
        </form>

        {giftResult && (
          <div
            className={`mt-2.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
              giftResult.ok
                ? 'border-[#BCE2C5] bg-[#EDF9F0] text-[#15803D]'
                : 'border-[#F3CCCC] bg-[#FFF5F5] text-[#B91C1C]'
            }`}
          >
            {giftResult.text}
          </div>
        )}
      </section>

      {/* 3. Easy & Meaningful Emerald-Teal Refer Box */}
      <section className="leaf-tint-emerald relative overflow-hidden rounded-[26px] p-5 text-white sm:p-6">
        <LeafWatermark className="-right-10 -bottom-12 h-40 w-40 rotate-[-12deg]" opacity={0.14} />

        <div className="relative z-10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/14 border border-white/18">
              <Gift className="h-5 w-5 text-[#A7F3D0]" strokeWidth={2} />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight">
                সহজ রেফার — দুজনেই ৳{REFERRAL_BONUS_BDT} পান!
              </h2>
              <p className="mt-0.5 text-xs text-[#D1FAE5]">
                প্রতি সফল রেফারে আপনি ও বন্ধু দুজনেই পাবেন ৳{REFERRAL_BONUS_BDT} বোনাস
              </p>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[10px] font-medium text-[#A7F3D0]">মোট রেফার</div>
            <div className="text-xl font-extrabold tabular-nums">{user.referralCount}</div>
          </div>
        </div>

        <div className="relative z-10 mt-3.5 grid grid-cols-3 gap-2 rounded-xl border border-white/15 bg-black/15 p-2.5 text-center text-[10.5px] leading-snug text-[#E2FCEB]">
          <div>
            <div className="font-extrabold text-[#A7F3D0]">১. শেয়ার</div>
            <div className="mt-0.5 opacity-95">লিংক পাঠান</div>
          </div>
          <div className="border-x border-white/15 px-1">
            <div className="font-extrabold text-[#A7F3D0]">২. ক্লিক</div>
            <div className="mt-0.5 opacity-95">Start ও “ইনকাম করুন”</div>
          </div>
          <div>
            <div className="font-extrabold text-[#A7F3D0]">৩. বোনাস</div>
            <div className="mt-0.5 opacity-95">দুজনেই +৳{REFERRAL_BONUS_BDT}</div>
          </div>
        </div>

        <p className="relative z-10 mt-2 text-[11px] text-[#D1FAE5]">
          📌 ১টি ফোনে শুধু ১টি অ্যাকাউন্ট — বন্ধুকে বট স্টার্ট করে অবশ্যই <b>“ইনকাম করুন”</b> এ ক্লিক করতে বলুন।
        </p>

        <div className="relative z-10 mt-3.5 flex items-center gap-2 rounded-xl border border-white/18 bg-black/18 px-3.5 py-2.5">
          <span className="flex-1 truncate font-mono text-xs text-white/95">{inviteLink}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="flex h-8 shrink-0 items-center justify-center gap-1 rounded-lg bg-white/16 px-2.5 text-[11px] font-bold text-white hover:bg-white/26 transition-colors"
            aria-label="Copy referral link"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#6EE7B7]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'কপি হয়েছে' : 'কপি'}
          </button>
        </div>

        <button
          type="button"
          onClick={onShareReferral}
          className="relative z-10 mt-3 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-[#0F3D24] shadow-md hover:bg-[#F0FDF4] active:scale-[0.985] transition-all"
        >
          <Share2 className="h-4 w-4" strokeWidth={2} />
          বন্ধুদের শেয়ার করুন (৳{REFERRAL_BONUS_BDT})
        </button>
      </section>

      {/* 4. Dashboard Community & Support CTAs (Bengali) */}
      {hasCommunityLinks && (
        <section className="leaf-card-soft p-4">
          <div className="mb-3 flex items-center justify-between px-0.5">
            <h3 className="text-xs font-extrabold tracking-tight text-[#0C2316]">
              কমিউনিটি ও ভেরিফাইড সাপোর্ট
            </h3>
            <span className="text-[10px] font-semibold text-[#15803D]">১০০% বিশ্বস্ত</span>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {channelUrl && (
              <button
                type="button"
                onClick={() => openExternalLink(channelUrl)}
                className="group flex min-h-[78px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#CBE6D0] bg-gradient-to-b from-white to-[#F3FAFF] px-2 py-3 text-center transition-all hover:border-[#7DD3FC] hover:shadow-sm active:scale-[0.97]"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#0284C7] to-[#0369A1] text-white shadow-[0_6px_14px_-6px_rgba(2,132,199,0.55)] transition-transform group-hover:scale-105">
                  <Megaphone className="h-4 w-4" strokeWidth={2.2} />
                </span>
                <span className="text-[11px] font-extrabold leading-tight text-[#0C2316]">
                  চ্যানেল
                </span>
                <span className="text-[9.5px] font-medium leading-none text-[#506C5B]">
                  আপডেট দেখুন
                </span>
              </button>
            )}
            {paymentGroupUrl && (
              <button
                type="button"
                onClick={() => openExternalLink(paymentGroupUrl)}
                className="group flex min-h-[78px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#CBE6D0] bg-gradient-to-b from-white to-[#EFFBF8] px-2 py-3 text-center transition-all hover:border-[#5EEAD4] hover:shadow-sm active:scale-[0.97]"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#0D9488] to-[#0F766E] text-white shadow-[0_6px_14px_-6px_rgba(13,148,136,0.55)] transition-transform group-hover:scale-105">
                  <MessageCircle className="h-4 w-4" strokeWidth={2.2} />
                </span>
                <span className="text-[11px] font-extrabold leading-tight text-[#0C2316]">
                  পেমেন্ট গ্রুপ
                </span>
                <span className="text-[9.5px] font-medium leading-none text-[#506C5B]">
                  পেমেন্ট প্রুফ
                </span>
              </button>
            )}
            {supportUrl && (
              <button
                type="button"
                onClick={() => openExternalLink(supportUrl)}
                className="group flex min-h-[78px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#CBE6D0] bg-gradient-to-b from-white to-[#F1FAF3] px-2 py-3 text-center transition-all hover:border-[#86EFAC] hover:shadow-sm active:scale-[0.97]"
              >
                <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#16A34A] to-[#15803D] text-white shadow-[0_6px_14px_-6px_rgba(21,128,61,0.55)] transition-transform group-hover:scale-105">
                  <Headphones className="h-4 w-4" strokeWidth={2.2} />
                </span>
                <span className="text-[11px] font-extrabold leading-tight text-[#0C2316]">
                  সাপোর্ট
                </span>
                <span className="text-[9.5px] font-medium leading-none text-[#506C5B]">
                  সাহায্য নিন
                </span>
              </button>
            )}
          </div>
        </section>
      )}

      {/* 5. How to Work Video CTA */}
      <button
        type="button"
        onClick={() => {
          triggerHaptic('light');
          openExternalLink('https://t.me/leaftaru/85');
        }}
        className="leaf-card leaf-card-interactive flex w-full items-center justify-between gap-3 border-[#BFE3C8] bg-gradient-to-r from-[#F0FDF4] via-[#FFFFFF] to-[#ECFDF5] px-4 py-3.5 text-left"
      >
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#16A34A] to-[#0D9488] text-white shadow-[0_6px_14px_-6px_rgba(21,128,61,0.55)]">
            <Play className="h-4.5 w-4.5" strokeWidth={2.3} />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-extrabold text-[#0C2316]">
              কীভাবে কাজ করবেন?
            </div>
            <div className="truncate text-[11px] font-medium text-[#506C5B]">
              সম্পূর্ণ নিয়ম জানতে ভিডিও দেখুন
            </div>
          </div>
        </div>
        <span className="leaf-btn-primary shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold">
          ভিডিও দেখুন
        </span>
      </button>
    </div>
  );
};
