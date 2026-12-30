import React, { useState } from 'react';
import {
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Gift,
  Headphones,
  Megaphone,
  MessageCircle,
  PlayCircle,
  Share2,
  ShieldCheck,
  Users,
} from 'lucide-react';
import {
  buildReferralLink,
  MIN_WITHDRAW_REFERRALS,
  REFERRAL_BONUS_BDT,
  type AppSettings,
  type ReferralEntry,
  type UserProfile,
} from '../../shared/types.ts';
import { LeafWatermark } from './LeafCardEffects.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { openExternalLink, triggerHaptic } from '../lib/telegram.ts';

interface ProfileViewProps {
  user: UserProfile;
  referrals: ReferralEntry[];
  botUsername: string;
  miniAppShortName: string;
  isAdmin?: boolean;
  settings?: AppSettings;
  onShareReferral: () => void;
}

function hasRealUsername(username?: string | null): boolean {
  if (!username) return false;
  const clean = username.trim().replace(/^@/, '');
  if (!clean) return false;
  const lower = clean.toLowerCase();
  return (
    lower !== 'telegram_user' &&
    lower !== 'member' &&
    lower !== 'guest' &&
    !lower.startsWith('user_')
  );
}

function maskText(value: string): string {
  const clean = value.trim().replace(/^@/, '');
  if (clean.length <= 1) return '*';
  if (clean.length === 2) return `${clean[0]}*`;
  if (clean.length === 3) return `${clean[0]}*${clean[2]}`;
  if (clean.length <= 5) return `${clean.slice(0, 2)}***`;
  return `${clean.slice(0, 2)}***${clean.slice(-2)}`;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  referrals,
  botUsername,
  miniAppShortName,
  isAdmin = false,
  settings,
  onShareReferral,
}) => {
  const [copied, setCopied] = useState(false);

  const safeLink = (raw?: string) => {
    const clean = (raw || '').trim();
    return clean.startsWith('https://') || clean.startsWith('http://') ? clean : '';
  };
  const supportUrl = safeLink(settings?.supportUrl);
  const channelUrl = safeLink(settings?.channelUrl);
  const paymentGroupUrl = safeLink(settings?.paymentGroupUrl);
  const hasCommunityLinks = Boolean(supportUrl || channelUrl || paymentGroupUrl);

  const inviteLink = buildReferralLink(botUsername, miniAppShortName, user.referralCode);
  const showOwnUsername = hasRealUsername(user.username);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked fallback
    }
  };

  return (
    <div className="space-y-5">
      {/* Premium Luminous Profile Hero Card */}
      <section className="leaf-profile-hero overflow-hidden p-6 sm:p-7">
        <LeafWatermark className="-left-10 -top-10 h-36 w-36 rotate-[165deg]" opacity={0.055} />
        <LeafWatermark className="-right-8 -bottom-10 h-36 w-36 rotate-[-10deg]" opacity={0.075} />

        <div className="relative z-10 flex flex-col items-center gap-6 sm:flex-row sm:justify-between">
          <div className="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
            <UserAvatar
              avatarUrl={user.avatarUrl}
              firstName={user.firstName}
              streak={user.leafStreak}
              size="md"
              animated={false}
            />
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-[#0C2316]">
                {user.firstName} {user.lastName}
              </h1>
              <div className="mt-0.5 text-xs font-medium text-[#506C5B] tabular-nums">
                {showOwnUsername ? (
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
          </div>

          <div className="grid w-full grid-cols-3 gap-4 border-t border-[#D6EADB] pt-4 text-center sm:w-auto sm:gap-7 sm:border-t-0 sm:pt-0 sm:text-right">
            <div>
              <div className="text-[11px] font-medium text-[#506C5B]">Earned</div>
              <div className="mt-0.5 text-lg font-extrabold text-[#0C2316] tabular-nums">
                ৳{user.totalEarnedBdt.toFixed(0)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-[#506C5B]">Withdrawn</div>
              <div className="mt-0.5 text-lg font-extrabold text-[#0C2316] tabular-nums">
                ৳{user.totalWithdrawnBdt.toFixed(0)}
              </div>
            </div>
            <div>
              <div className="text-[11px] font-medium text-[#506C5B]">Referrals</div>
              <div className="mt-0.5 text-lg font-extrabold text-[#15803D] tabular-nums">
                {user.referralCount}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Admin Panel CTA (visible only for verified admin Telegram accounts) */}
      {isAdmin && (
        <a
          href="/admin"
          className="leaf-card leaf-card-interactive flex items-center justify-between gap-4 border-[#9FD4AA] bg-gradient-to-r from-[#ECF9EF] via-[#FFFFFF] to-[#E6F6F2] p-4 sm:p-5"
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0C3B24] to-[#0F766E] text-white shadow-[0_8px_18px_-8px_rgba(12,59,36,0.5)]">
              <ShieldCheck className="h-5 w-5" strokeWidth={2.1} />
            </span>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-[#0C2316]">Admin Panel</div>
              <div className="truncate text-xs text-[#506C5B]">
                Manage users, balances, bans, withdrawals & settings
              </div>
            </div>
          </div>
          <span className="leaf-btn-primary inline-flex h-9 shrink-0 items-center gap-1 rounded-xl px-3.5 text-xs font-bold">
            Open
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        </a>
      )}

      {/* Support & Community Links (managed via /admin -> Settings) */}
      {hasCommunityLinks && (
        <section className="leaf-card-soft grid grid-cols-1 gap-2.5 p-3.5 sm:grid-cols-3 sm:p-4">
          {supportUrl && (
            <button
              type="button"
              onClick={() => openExternalLink(supportUrl)}
              className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-[#CBE6D0] bg-white px-3.5 text-xs font-bold text-[#0C2316] transition-colors hover:bg-[#ECF8EE]"
            >
              <span className="flex items-center gap-2">
                <Headphones className="h-4 w-4 text-[#15803D]" />
                Support
              </span>
              <ExternalLink className="h-3.5 w-3.5 text-[#506C5B]" />
            </button>
          )}
          {channelUrl && (
            <button
              type="button"
              onClick={() => openExternalLink(channelUrl)}
              className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-[#CBE6D0] bg-white px-3.5 text-xs font-bold text-[#0C2316] transition-colors hover:bg-[#ECF8EE]"
            >
              <span className="flex items-center gap-2">
                <Megaphone className="h-4 w-4 text-[#0284C7]" />
                TG Channel
              </span>
              <ExternalLink className="h-3.5 w-3.5 text-[#506C5B]" />
            </button>
          )}
          {paymentGroupUrl && (
            <button
              type="button"
              onClick={() => openExternalLink(paymentGroupUrl)}
              className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl border border-[#CBE6D0] bg-white px-3.5 text-xs font-bold text-[#0C2316] transition-colors hover:bg-[#ECF8EE]"
            >
              <span className="flex items-center gap-2">
                <MessageCircle className="h-4 w-4 text-[#0F766E]" />
                Payment Group
              </span>
              <ExternalLink className="h-3.5 w-3.5 text-[#506C5B]" />
            </button>
          )}
        </section>
      )}

      {/* How to Work Video CTA */}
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
            <PlayCircle className="h-5 w-5" strokeWidth={2.2} />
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

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Easy & Meaningful Referral Card */}
        <section className="leaf-tint-emerald relative space-y-4 overflow-hidden rounded-[26px] p-6 text-white lg:col-span-6">
          <LeafWatermark className="-right-10 -bottom-12 h-36 w-36 rotate-[-12deg]" opacity={0.14} />
          <div className="relative z-10 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/18 bg-white/14">
                <Gift className="h-5 w-5 text-[#A7F3D0]" strokeWidth={2} />
              </div>
              <div>
                <h2 className="text-base font-bold tracking-tight">
                  সহজ রেফার — দুজনেই ৳{REFERRAL_BONUS_BDT} পান!
                </h2>
                <p className="mt-0.5 text-xs text-[#D1FAE5]">
                  বট Start করে “ইনকাম করুন” এ ক্লিক করলেই বোনাস যোগ হবে
                </p>
              </div>
            </div>
            {(() => {
              const target = settings?.minWithdrawReferrals ?? MIN_WITHDRAW_REFERRALS;
              if (target <= 0) return null;
              return (
                <span className="shrink-0 rounded-full border border-white/25 bg-white/15 px-2.5 py-1 text-[11px] font-bold text-[#ECFDF5] tabular-nums">
                  {user.referralCount >= target
                    ? 'উইথড্র আনলক ✓'
                    : `আনলক: ${user.referralCount}/${target}`}
                </span>
              );
            })()}
          </div>

          <div className="relative z-10 grid grid-cols-3 gap-2 rounded-xl border border-white/15 bg-black/15 p-2.5 text-center text-[10.5px] leading-snug text-[#E2FCEB]">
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

          <p className="relative z-10 text-[11px] leading-relaxed text-[#D1FAE5]">
            📌 ১টি ফোনে শুধু ১টি অ্যাকাউন্ট ব্যবহারযোগ্য। বন্ধু বট স্টার্ট করে <b>“ইনকাম করুন”</b> এ ক্লিক করলেই রেফারেল সফল হবে।
          </p>

          <div className="relative z-10 rounded-xl border border-white/18 bg-black/18 p-3.5">
            <div className="text-[11px] font-medium text-[#A7F3D0]">আপনার সহজ রেফারেল লিংক</div>
            <div className="mt-1 truncate font-mono text-xs text-white/95">{inviteLink}</div>
          </div>

          <div className="relative z-10 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleCopy}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/14 px-4 text-xs font-semibold text-white hover:bg-white/24 active:scale-[0.985] transition-all"
            >
              {copied ? <Check className="h-4 w-4 text-[#6EE7B7]" /> : <Copy className="h-4 w-4" />}
              {copied ? 'কপি হয়েছে' : 'লিংক কপি'}
            </button>
            <button
              type="button"
              onClick={onShareReferral}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-bold text-[#0F3D24] shadow-md hover:bg-[#F0FDF4] active:scale-[0.985] transition-all"
            >
              <Share2 className="h-4 w-4" />
              শেয়ার করুন
            </button>
          </div>
        </section>

        {/* Invited Friends (masked name/username + UID) */}
        <section className="leaf-card relative overflow-hidden p-5 sm:p-6 lg:col-span-6">
          <LeafWatermark className="-right-8 -bottom-10 h-28 w-28" opacity={0.07} />
          <div className="relative z-10 flex items-center justify-between border-b border-[#DCECE0] pb-3.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#16A34A] to-[#059669] text-white">
                <Users className="h-3.5 w-3.5" strokeWidth={2.1} />
              </span>
              <h2 className="text-base font-bold text-[#0C2316]">Invited Friends</h2>
            </div>
            <span className="text-xs font-bold text-[#15803D] tabular-nums">
              Earned ৳{user.referralEarningsBdt.toFixed(2)}
            </span>
          </div>

          {referrals.length === 0 ? (
            <div className="relative z-10 py-10 text-center">
              <p className="text-sm font-semibold text-[#0C2316]">এখনো কোনো রেফার নেই</p>
              <p className="mt-1 text-xs text-[#506C5B]">
                বন্ধুকে লিংক শেয়ার করুন — বট Start করে “ইনকাম করুন” এ ক্লিক করলেই দুজনেই ৳{REFERRAL_BONUS_BDT} পাবেন।
              </p>
            </div>
          ) : (
            <div className="relative z-10 mt-1 divide-y divide-[#E4F1E7]">
              {referrals.map((ref) => {
                const showRefUsername = hasRealUsername(ref.referredUsername);
                const maskedName = maskText(ref.referredName || 'Member');
                const dateLabel = new Date(ref.createdAt).toLocaleDateString('en-US', {
                  month: 'short',
                  day: 'numeric',
                });
                return (
                  <div key={ref.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#0C2316]">
                        {maskedName}
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-[#506C5B] tabular-nums">
                        {showRefUsername ? (
                          <span>@{maskText(ref.referredUsername)}</span>
                        ) : null}
                        {ref.referredTelegramId ? (
                          <>
                            {showRefUsername && <span aria-hidden="true">·</span>}
                            <span className="font-mono font-semibold text-[#0C2316]">
                              UID: {ref.referredTelegramId}
                            </span>
                          </>
                        ) : !showRefUsername ? (
                          <span>Telegram User</span>
                        ) : null}
                        <span aria-hidden="true">·</span>
                        <span>{dateLabel}</span>
                      </div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-bold text-[#15803D] tabular-nums">
                        +৳{ref.bonusBdt.toFixed(2)}
                      </div>
                      <div className="text-[10px] font-semibold text-[#15803D]">সফল ✓</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
