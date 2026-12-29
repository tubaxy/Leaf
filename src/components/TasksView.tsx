import React, { useEffect, useState } from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  ExternalLink,
  Flame,
  Globe,
  Headphones,
  Megaphone,
  MessageCircle,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import type { AppSettings, TaskItem } from '../../shared/types.ts';
import { LeafWatermark } from './LeafCardEffects.tsx';
import { SponsoredTaskCard } from './SponsoredTaskCard.tsx';
import { openExternalLink, triggerHaptic } from '../lib/telegram.ts';

const DEFAULT_CHANNEL_URL = 'https://t.me/leaftaru';

function safeHttpUrl(raw?: string): string {
  const clean = (raw || '').trim();
  return clean.startsWith('https://') || clean.startsWith('http://') ? clean : '';
}

interface TasksViewProps {
  tasks: TaskItem[];
  busyTaskId: string | null;
  leafStreak: number;
  adsgramTaskBlockId: string;
  settings?: AppSettings;
  adGuardBlocked?: boolean;
  onStartTask: (task: TaskItem) => void;
  onSponsoredTaskReward: () => void;
  onAdGuardDetected?: () => void;
  onOpenAdGuardTutorial?: () => void;
  onAdLoadTimeout?: () => void;
  onNotify?: (kind: 'success' | 'error', text: string) => void;
}

export const TasksView: React.FC<TasksViewProps> = ({
  tasks,
  busyTaskId,
  leafStreak,
  adsgramTaskBlockId,
  settings,
  adGuardBlocked = false,
  onStartTask,
  onSponsoredTaskReward,
  onAdGuardDetected,
  onOpenAdGuardTutorial,
  onAdLoadTimeout,
  onNotify,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const specialTask = tasks.find((t) => t.id === 'ad-view-special');
  const dailyTask = tasks.find((t) => t.id === 'daily-leaf-checkin');
  const sponsoredMeta = tasks.find((t) => t.id === 'sponsored-task-1');

  const specialCooldownMs = specialTask?.nextAvailableAt ? Date.parse(specialTask.nextAvailableAt) : 0;
  const showSpecialTask = Boolean(
    specialTask &&
      specialTask.completedToday < specialTask.dailyLimit &&
      (!Number.isFinite(specialCooldownMs) || specialCooldownMs <= nowMs),
  );
  const specialBusy = specialTask ? busyTaskId === specialTask.id : false;

  const dailyDone = dailyTask ? dailyTask.completedToday >= dailyTask.dailyLimit : false;
  const dailyBusy = dailyTask ? busyTaskId === dailyTask.id : false;

  const channelUrl = safeHttpUrl(settings?.channelUrl) || DEFAULT_CHANNEL_URL;
  const paymentGroupUrl = safeHttpUrl(settings?.paymentGroupUrl);
  const supportUrl = safeHttpUrl(settings?.supportUrl);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {/* Top Unlimited Tasks Notice */}
      <div className="leaf-tint-emerald relative overflow-hidden rounded-[22px] p-4 text-white sm:p-5">
        <LeafWatermark className="-right-8 -bottom-10 h-28 w-28 rotate-[-12deg]" opacity={0.14} />
        <div className="relative z-10 flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/15">
            <Sparkles className="h-5 w-5 text-[#A7F3D0]" strokeWidth={2} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-extrabold tracking-tight sm:text-base">
              আনলিমিটেড টাস্ক জোন
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#D1FAE5]">
              এখানে আনলিমিটেড টাস্ক দেওয়া হয়, জাস্ট লোড হলেই করতে পারবেন। লোড হতে ৩০ সেকেন্ড থেকে ১.৫ মিনিট সময় লাগতে পারে।
            </p>
            {adGuardBlocked && onOpenAdGuardTutorial && (
              <button
                type="button"
                onClick={onOpenAdGuardTutorial}
                className="mt-2 inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/12 px-2.5 py-1 text-[11px] font-bold text-[#ECFDF5] hover:bg-white/20"
              >
                <ShieldAlert className="h-3 w-3 text-[#FDE68A]" />
                অ্যাড লোড না হলে? AdGuard DNS বন্ধের নিয়ম দেখুন
              </button>
            )}
          </div>
        </div>
      </div>

      {/* AdGuard DNS Warning Banner */}
      {adGuardBlocked && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F5D799] bg-[#FFFBEB] p-3.5 text-xs text-[#78350F] shadow-xs">
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
            <div>
              <p className="font-extrabold text-[#92400E]">AdGuard / Private DNS চালু আছে!</p>
              <p className="mt-0.5 text-[11px] leading-relaxed">
                অ্যাড ও টাস্ক চালু রাখতে ফোনের Private DNS (AdGuard) বন্ধ করুন।
              </p>
            </div>
          </div>
          {onOpenAdGuardTutorial && (
            <button
              type="button"
              onClick={onOpenAdGuardTutorial}
              className="shrink-0 rounded-xl bg-[#D97706] px-3 py-1.5 text-[11px] font-bold text-white hover:bg-[#B45309]"
            >
              টিউটোরিয়াল দেখুন
            </button>
          )}
        </div>
      )}

      {/* 1. Partner Tasks Section (TOP) */}
      {adsgramTaskBlockId && (
        <SponsoredTaskCard
          blockId={adsgramTaskBlockId}
          rewardBdt={sponsoredMeta?.rewardBdt ?? 0.9}
          onReward={onSponsoredTaskReward}
          onAdGuardDetected={onAdGuardDetected}
          onOpenAdGuardTutorial={onOpenAdGuardTutorial}
          onAdLoadTimeout={onAdLoadTimeout}
        />
      )}

      {/* 2. Ad View Special (7-Hour Link Visit Task, Zero Timer, Hides on Completion) */}
      {showSpecialTask && specialTask && (
        <div className="relative flex flex-col justify-between overflow-hidden rounded-[24px] border border-[#BEE3C8] bg-gradient-to-br from-[#FFFFFF] via-[#F4FBF6] to-[#E9F7EE] p-5 shadow-[0_14px_30px_-18px_rgba(21,128,61,0.28)]">
          <LeafWatermark className="-right-7 -bottom-8 h-24 w-24 rotate-[12deg]" opacity={0.08} />
          <div className="relative z-10">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#16A34A] to-[#0D9488] text-white shadow-[0_8px_18px_-6px_rgba(21,128,61,0.48)]">
                  <Globe className="h-6 w-6" strokeWidth={2} />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#0C2316]">
                    {specialTask.titleBn || specialTask.title}
                  </h3>
                  <p className="mt-0.5 text-xs font-semibold text-[#15803D]">
                    স্পেশাল ভিজিট টাস্ক
                  </p>
                </div>
              </div>
              <div className="rounded-xl bg-white px-2.5 py-1 text-base font-extrabold text-[#15803D] ring-1 ring-[#CBE6D0] tabular-nums">
                +৳{specialTask.rewardBdt.toFixed(2)}
              </div>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-[#506C5B]">
              নিচের বাটনে ট্যাপ করে লিংক ভিজিট করুন — সাথে সাথেই ৳{specialTask.rewardBdt.toFixed(2)} বোনাস যোগ হয়ে যাবে।
            </p>
          </div>

          <button
            type="button"
            disabled={specialBusy}
            onClick={() => onStartTask(specialTask)}
            className="leaf-btn-primary relative z-10 mt-4 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold disabled:opacity-60"
          >
            <ExternalLink className="h-4 w-4" strokeWidth={2.2} />
            {specialBusy ? 'Claiming...' : `ভিজিট ও ক্লেইম ৳${specialTask.rewardBdt.toFixed(2)}`}
          </button>
        </div>
      )}

      {/* 3. Daily Check-in Card */}
      {dailyTask && (
        <div className="relative flex flex-col justify-between overflow-hidden rounded-[24px] border border-[#F5D799] bg-gradient-to-br from-[#FFFDF5] via-[#FFF8E6] to-[#F1FAF3] p-5 shadow-[0_14px_30px_-18px_rgba(217,119,6,0.28)]">
          <LeafWatermark className="-right-7 -bottom-8 h-24 w-24 rotate-[16deg]" opacity={0.08} />
          <div className="relative z-10">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white shadow-[0_8px_18px_-6px_rgba(217,119,6,0.5)]">
                  <CalendarCheck className="h-6 w-6" strokeWidth={2} />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-[#0C2316]">
                    {dailyTask.titleBn}
                  </h3>
                  <div className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-[#B45309] tabular-nums">
                    <Flame className="h-3.5 w-3.5" />
                    <span>Streak: {leafStreak} day{leafStreak === 1 ? '' : 's'}</span>
                  </div>
                </div>
              </div>
              <div className="rounded-xl bg-white/85 px-2.5 py-1 text-base font-extrabold text-[#15803D] ring-1 ring-[#D4E9D8] tabular-nums">
                +৳{dailyTask.rewardBdt.toFixed(2)}
              </div>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-[#506C5B]">
              প্রতিদিন একবার চেক-ইন করে ফ্রি বোনাস নিন এবং আপনার স্ট্রিক ধরে রাখুন।
            </p>
          </div>

          <button
            type="button"
            disabled={dailyDone || dailyBusy}
            onClick={() => onStartTask(dailyTask)}
            className={`relative z-10 mt-4 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition-all ${
              dailyDone
                ? 'border border-[#D4E9D8] bg-white/80 text-[#506C5B] cursor-default'
                : 'bg-gradient-to-r from-[#F59E0B] to-[#D97706] text-white shadow-[0_8px_18px_-8px_rgba(217,119,6,0.65)] hover:brightness-105 active:scale-[0.985]'
            }`}
          >
            {dailyDone ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-[#15803D]" />
                আজকের চেক-ইন সম্পন্ন
              </>
            ) : dailyBusy ? (
              'Claiming...'
            ) : (
              `Claim ৳${dailyTask.rewardBdt.toFixed(2)} Daily Bonus`
            )}
          </button>
        </div>
      )}

      {/* 4. Bottom Official Channel, Payment Channel & Support Links */}
      <section className="leaf-card-soft p-4">
        <div className="mb-3 flex items-center justify-between px-0.5">
          <h3 className="text-xs font-extrabold tracking-tight text-[#0C2316]">
            চ্যানেল ও সাপোর্ট লিংক
          </h3>
          <span className="text-[10px] font-semibold text-[#15803D]">যুক্ত থাকুন</span>
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              openExternalLink(channelUrl);
            }}
            className="group flex min-h-[78px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#CBE6D0] bg-gradient-to-b from-white to-[#F3FAFF] px-2 py-3 text-center transition-all hover:border-[#7DD3FC] hover:shadow-sm active:scale-[0.97]"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#0284C7] to-[#0369A1] text-white shadow-[0_6px_14px_-6px_rgba(2,132,199,0.55)] transition-transform group-hover:scale-105">
              <Megaphone className="h-4 w-4" strokeWidth={2.2} />
            </span>
            <span className="text-[11px] font-extrabold leading-tight text-[#0C2316]">
              অফিসিয়াল চ্যানেল
            </span>
            <span className="text-[9.5px] font-medium leading-none text-[#506C5B]">
              আপডেট ও গিফট কোড
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              if (paymentGroupUrl) {
                openExternalLink(paymentGroupUrl);
              } else {
                onNotify?.('error', 'Admin Settings-এ Payment Channel লিংক সেট করুন।');
              }
            }}
            className="group flex min-h-[78px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#CBE6D0] bg-gradient-to-b from-white to-[#EFFBF8] px-2 py-3 text-center transition-all hover:border-[#5EEAD4] hover:shadow-sm active:scale-[0.97]"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[#0D9488] to-[#0F766E] text-white shadow-[0_6px_14px_-6px_rgba(13,148,136,0.55)] transition-transform group-hover:scale-105">
              <MessageCircle className="h-4 w-4" strokeWidth={2.2} />
            </span>
            <span className="text-[11px] font-extrabold leading-tight text-[#0C2316]">
              পেমেন্ট চ্যানেল
            </span>
            <span className="text-[9.5px] font-medium leading-none text-[#506C5B]">
              লাইভ পেমেন্ট প্রুফ
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              triggerHaptic('light');
              if (supportUrl) {
                openExternalLink(supportUrl);
              } else {
                onNotify?.('error', 'Admin Settings-এ Support লিংক সেট করুন।');
              }
            }}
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
        </div>
      </section>
    </div>
  );
};
