import React, { useState } from 'react';
import {
  Check,
  Copy,
  Gift,
  Play,
  Share2,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  buildReferralLink,
  REFERRAL_BONUS_BDT,
  type TabKey,
  type TaskItem,
  type UserProfile,
} from '../../shared/types.ts';
import { LeafLogo } from './LeafLogo.tsx';
import { LeafWatermark } from './LeafCardEffects.tsx';

interface HomeViewProps {
  user: UserProfile;
  tasks: TaskItem[];
  botUsername: string;
  miniAppShortName: string;
  onNavigate: (tab: TabKey) => void;
  onStartTask: (task: TaskItem) => void;
  onShareReferral: () => void;
}

export const HomeView: React.FC<HomeViewProps> = ({
  user,
  tasks,
  botUsername,
  miniAppShortName,
  onNavigate,
  onStartTask,
  onShareReferral,
}) => {
  const [copied, setCopied] = useState(false);

  const primaryAdTask = tasks.find(
    (t) => t.category === 'adsgram' && t.completedToday < t.dailyLimit,
  );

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

  return (
    <div className="mx-auto max-w-xl space-y-4 py-1 sm:py-4">
      {/* 1. Premium Centered Profile + Atmospheric Gradient Card */}
      <section className="leaf-profile-hero overflow-hidden px-6 pt-7 pb-6 text-center">
        <LeafWatermark className="-left-10 -top-10 h-36 w-36 rotate-[165deg]" opacity={0.055} />
        <LeafWatermark className="-right-10 -bottom-12 h-36 w-36 rotate-[-12deg]" opacity={0.065} />

        <div className="relative z-10 flex flex-col items-center">
          {/* Glowing Emerald Ringed Avatar */}
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="relative flex h-[86px] w-[86px] items-center justify-center rounded-full bg-gradient-to-tr from-[#15803D] via-[#10B981] to-[#6EE7B7] p-[3px] shadow-[0_12px_28px_-10px_rgba(16,185,129,0.55)] transition-transform active:scale-95"
            aria-label="Open Profile"
          >
            <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-b from-[#FFFFFF] to-[#EDF9F0]">
              <LeafLogo size={42} animated />
            </div>
            <span className="absolute -bottom-2 flex h-6 min-w-[24px] items-center justify-center rounded-full bg-gradient-to-r from-[#0F3D24] to-[#15803D] px-2 text-[10px] font-bold text-white ring-2 ring-white tabular-nums">
              {user.leafStreak}d
            </span>
          </button>

          <h1 className="mt-4 text-xl font-extrabold tracking-tight text-[#0C2316]">
            {user.firstName} {user.lastName}
          </h1>
          <div className="mt-0.5 text-xs font-medium text-[#506C5B] tabular-nums">
            @{user.username}
            <span className="mx-1.5 text-[#9ABAA2]" aria-hidden="true">·</span>
            ID {user.telegramId}
          </div>
        </div>
      </section>

      {/* 2. Premium Split Gradient Balance Card */}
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
          <button
            type="button"
            onClick={() => (primaryAdTask ? onStartTask(primaryAdTask) : onNavigate('tasks'))}
            className="leaf-btn-primary flex min-h-[46px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold whitespace-nowrap"
          >
            <Play className="h-4 w-4" strokeWidth={2} />
            Watch Video
          </button>
        </div>
      </section>

      {/* 3. Premium Emerald-Teal Gradient Refer Box */}
      <section className="leaf-tint-emerald relative overflow-hidden rounded-[26px] p-5 text-white sm:p-6">
        <LeafWatermark className="-right-10 -bottom-12 h-40 w-40 rotate-[-12deg]" opacity={0.14} />

        <div className="relative z-10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/14 border border-white/18">
              <Gift className="h-5 w-5 text-[#A7F3D0]" strokeWidth={2} />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight">
                Refer & Earn ৳{REFERRAL_BONUS_BDT}
              </h2>
              <p className="mt-0.5 text-xs text-[#D1FAE5]">
                লিংক দিয়ে বট স্টার্ট করলেই প্রতি রেফারে ৳{REFERRAL_BONUS_BDT}
              </p>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className="text-[10px] font-medium text-[#A7F3D0]">Invited</div>
            <div className="text-xl font-extrabold tabular-nums">{user.referralCount}</div>
          </div>
        </div>

        <div className="relative z-10 mt-5 flex items-center gap-2 rounded-xl border border-white/18 bg-black/18 px-3.5 py-2.5">
          <span className="flex-1 truncate font-mono text-xs text-white/95">{inviteLink}</span>
          <button
            type="button"
            onClick={handleCopy}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/16 text-white hover:bg-white/26 transition-colors"
            aria-label="Copy referral link"
          >
            {copied ? <Check className="h-4 w-4 text-[#6EE7B7]" /> : <Copy className="h-4 w-4" />}
          </button>
        </div>

        <button
          type="button"
          onClick={onShareReferral}
          className="relative z-10 mt-3.5 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-bold text-[#0F3D24] shadow-md hover:bg-[#F0FDF4] active:scale-[0.985] transition-all"
        >
          <Share2 className="h-4 w-4" strokeWidth={2} />
          Invite Friends
        </button>
      </section>
    </div>
  );
};
