import React, { useState } from 'react';
import { Check, Copy, Gift, Share2, Users } from 'lucide-react';
import {
  buildReferralLink,
  REFERRAL_BONUS_BDT,
  type ReferralEntry,
  type UserProfile,
} from '../../shared/types.ts';
import { LeafLogo } from './LeafLogo.tsx';
import { LeafWatermark } from './LeafCardEffects.tsx';

interface ProfileViewProps {
  user: UserProfile;
  referrals: ReferralEntry[];
  botUsername: string;
  miniAppShortName: string;
  onShareReferral: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  user,
  referrals,
  botUsername,
  miniAppShortName,
  onShareReferral,
}) => {
  const [copied, setCopied] = useState(false);

  const inviteLink = buildReferralLink(botUsername, miniAppShortName, user.referralCode);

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
            <div className="relative flex h-[78px] w-[78px] shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-[#15803D] via-[#10B981] to-[#6EE7B7] p-[3px] shadow-[0_12px_26px_-10px_rgba(16,185,129,0.5)]">
              <div className="flex h-full w-full items-center justify-center rounded-full bg-gradient-to-b from-[#FFFFFF] to-[#EDF9F0]">
                <LeafLogo size={38} animated={false} />
              </div>
              <span className="absolute -bottom-1.5 flex h-5 min-w-[24px] items-center justify-center rounded-full bg-gradient-to-r from-[#0F3D24] to-[#15803D] px-1.5 text-[10px] font-bold text-white ring-2 ring-white tabular-nums">
                {user.leafStreak}d
              </span>
            </div>
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-[#0C2316]">
                {user.firstName} {user.lastName}
              </h1>
              <div className="mt-0.5 text-xs font-medium text-[#506C5B] tabular-nums">
                @{user.username}
                <span className="mx-1.5 text-[#9ABAA2]" aria-hidden="true">·</span>
                ID {user.telegramId}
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

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Bot-Link Referral Card (no manual code input) */}
        <section className="leaf-tint-emerald relative space-y-4 overflow-hidden rounded-[26px] p-6 text-white lg:col-span-6">
          <LeafWatermark className="-right-10 -bottom-12 h-36 w-36 rotate-[-12deg]" opacity={0.14} />
          <div className="relative z-10 flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/18 bg-white/14">
              <Gift className="h-5 w-5 text-[#A7F3D0]" strokeWidth={2} />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight">
                Refer & Earn ৳{REFERRAL_BONUS_BDT} Each
              </h2>
              <p className="mt-0.5 text-xs text-[#D1FAE5]">
                বন্ধু আপনার লিংক দিয়ে বট স্টার্ট করলেই অটোমেটিক ৳{REFERRAL_BONUS_BDT} জমা হবে
              </p>
            </div>
          </div>

          <div className="relative z-10 rounded-xl border border-white/18 bg-black/18 p-3.5">
            <div className="text-[11px] font-medium text-[#A7F3D0]">Your Bot Referral Link</div>
            <div className="mt-1 truncate font-mono text-xs text-white/95">{inviteLink}</div>
          </div>

          <div className="relative z-10 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={handleCopy}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/20 bg-white/14 px-4 text-xs font-semibold text-white hover:bg-white/24 active:scale-[0.985] transition-all"
            >
              {copied ? <Check className="h-4 w-4 text-[#6EE7B7]" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copied' : 'Copy Link'}
            </button>
            <button
              type="button"
              onClick={onShareReferral}
              className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-white px-4 text-xs font-bold text-[#0F3D24] shadow-md hover:bg-[#F0FDF4] active:scale-[0.985] transition-all"
            >
              <Share2 className="h-4 w-4" />
              Share on TG
            </button>
          </div>
        </section>

        {/* Invited Friends */}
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
              <p className="text-sm font-semibold text-[#0C2316]">No referrals yet</p>
              <p className="mt-1 text-xs text-[#506C5B]">
                Share your bot link to earn ৳{REFERRAL_BONUS_BDT} per friend.
              </p>
            </div>
          ) : (
            <div className="relative z-10 mt-1 divide-y divide-[#E4F1E7]">
              {referrals.map((ref) => (
                <div key={ref.id} className="flex items-center justify-between py-3">
                  <div>
                    <div className="text-sm font-semibold text-[#0C2316]">{ref.referredName}</div>
                    <div className="text-xs text-[#506C5B]">
                      @{ref.referredUsername}
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      {new Date(ref.createdAt).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                      })}
                    </div>
                  </div>
                  <div className="text-sm font-bold text-[#15803D] tabular-nums">
                    +৳{ref.bonusBdt.toFixed(2)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
