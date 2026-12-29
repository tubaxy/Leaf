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
  Send,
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

  const visitTasks = tasks.filter((t) => {
    if (t.category !== 'social') return false;
    const cooldownMs = t.nextAvailableAt ? Date.parse(t.nextAvailableAt) : 0;
    return !Number.isFinite(cooldownMs) || cooldownMs <= nowMs;
  });

  const channelJoinTask = tasks.find((t) => t.id === 'channel-join-onetime');
  const channelJoinDone = channelJoinTask ? channelJoinTask.completedToday >= 1 : false;
  const channelJoinBusy = channelJoinTask ? busyTaskId === channelJoinTask.id : false;

  const dailyTask = tasks.find((t) => t.id === 'daily-leaf-checkin');
  const dailyDone = dailyTask ? dailyTask.completedToday >= dailyTask.dailyLimit : false;
  const dailyBusy = dailyTask ? busyTaskId === dailyTask.id : false;

  const sponsoredMeta = tasks.find((t) => t.id === 'sponsored-task-1');

  const channelUrl = safeHttpUrl(settings?.channelUrl) || DEFAULT_CHANNEL_URL;
  const paymentGroupUrl = safeHttpUrl(settings?.paymentGroupUrl);
  const supportUrl = safeHttpUrl(settings?.supportUrl);

  return (
    <div className="mx-auto max-w-2xl space-y-3.5">
      {/* Redesigned Top Hero Banner */}
      <section className="leaf-tint-emerald relative overflow-hidden rounded-[22px] p-4 text-white sm:p-5">
        <LeafWatermark className="-right-8 -bottom-10 h-28 w-28 rotate-[-12deg]" opacity={0.14} />
        <div className="relative z-10 flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/25 bg-white/15">
            <Sparkles className="h-5 w-5 text-[#A7F3D0]" strokeWidth={2.1} />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold tracking-tight sm:text-base">
                আনলিমিটেড টাস্ক জোন
              </h2>
              <span className="rounded-lg border border-white/20 bg-white/15 px-2 py-0.5 text-[10px] font-bold text-[#ECFDF5]">
                Auto Refresh
              </span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-[#D1FAE5]">
              এখানে আনলিমিটেড টাস্ক দেওয়া হয়। টাস্ক লোড হতে কিছুটা সময় লাগতে পারে — লোড হলেই করতে পারবেন।
            </p>
            {adGuardBlocked && onOpenAdGuardTutorial && (
              <button
                type="button"
                onClick={onOpenAdGuardTutorial}
                className="mt-2 inline-flex items-center gap-1 rounded-lg border border-white/25 bg-white/15 px-2.5 py-1 text-[11px] font-bold text-[#ECFDF5] hover:bg-white/20"
              >
                <ShieldAlert className="h-3 w-3 text-[#FDE68A]" />
                অ্যাড লোড না হলে? AdGuard DNS বন্ধের নিয়ম দেখুন
              </button>
            )}
          </div>
        </div>
      </section>

      {/* AdGuard DNS Warning Banner (Shown Only When Detected) */}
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

      {/* 2. Compact Daily Check-in Strip */}
      {dailyTask && (
        <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#F5D799] bg-gradient-to-r from-[#FFFDF5] via-[#FFF9EA] to-[#F3FBF4] px-3.5 py-2.5 shadow-xs">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#F59E0B] to-[#D97706] text-white shadow-xs">
              <CalendarCheck className="h-4.5 w-4.5" strokeWidth={2.1} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h3 className="truncate text-xs font-extrabold text-[#0C2316] sm:text-sm">
                  {dailyTask.titleBn}
                </h3>
                <span className="rounded-md bg-white px-1.5 py-0.5 text-[11px] font-extrabold text-[#15803D] ring-1 ring-[#D4E9D8] tabular-nums">
                  +৳{dailyTask.rewardBdt.toFixed(2)}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-1 text-[11px] font-semibold text-[#B45309] tabular-nums">
                <Flame className="h-3 w-3" />
                <span>Streak: {leafStreak} day{leafStreak === 1 ? '' : 's'}</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={dailyDone || dailyBusy}
            onClick={() => onStartTask(dailyTask)}
            className={`inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-all ${
              dailyDone
                ? 'border border-[#D4E9D8] bg-white/90 text-[#15803D] cursor-default'
                : 'bg-gradient-to-r from-[#F59E0B] to-[#D97706] text-white shadow-xs hover:brightness-105 active:scale-[0.97]'
            }`}
          >
            {dailyDone ? (
              <>
                <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" />
                সম্পন্ন
              </>
            ) : dailyBusy ? (
              'Wait...'
            ) : (
              `Claim ৳${dailyTask.rewardBdt.toFixed(0)}`
            )}
          </button>
        </div>
      )}

      {/* 3. 5-Hour Link Visit Tasks (Task 1 & Task 2) */}
      {visitTasks.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h3 className="text-xs font-extrabold tracking-tight text-[#0C2316]">
              ভিজিট বোনাস টাস্ক
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {visitTasks.map((task) => {
              const busy = busyTaskId === task.id;
              return (
                <div
                  key={task.id}
                  className="relative flex flex-col justify-between overflow-hidden rounded-[20px] border border-[#BEE3C8] bg-gradient-to-br from-[#FFFFFF] via-[#F5FCF7] to-[#EAF7EE] p-4 shadow-[0_12px_26px_-18px_rgba(21,128,61,0.3)]"
                >
                  <LeafWatermark className="-right-7 -bottom-8 h-20 w-20 rotate-[12deg]" opacity={0.07} />
                  <div className="relative z-10">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#16A34A] to-[#0D9488] text-white shadow-xs">
                          <Globe className="h-5 w-5" strokeWidth={2} />
                        </div>
                        <div>
                          <h4 className="text-sm font-extrabold text-[#0C2316]">
                            {task.titleBn || task.title}
                          </h4>
                          <p className="text-[11px] font-semibold text-[#15803D]">
                            স্পেশাল ভিজিট টাস্ক
                          </p>
                        </div>
                      </div>
                      <span className="rounded-lg bg-white px-2 py-0.5 text-sm font-extrabold text-[#15803D] ring-1 ring-[#CBE6D0] tabular-nums">
                        +৳{task.rewardBdt.toFixed(2)}
                      </span>
                    </div>

                    <p className="mt-2.5 text-[11.5px] leading-relaxed text-[#506C5B]">
                      {task.description}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onStartTask(task)}
                    className="leaf-btn-primary relative z-10 mt-3.5 flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-bold disabled:opacity-60"
                  >
                    <ExternalLink className="h-3.5 w-3.5" strokeWidth={2.2} />
                    {busy ? 'Claiming...' : `ভিজিট ও ক্লেইম ৳${task.rewardBdt.toFixed(2)}`}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. One-Time Channel Join Task (Rate: ৳2.00) */}
      {channelJoinTask && (
        <section className="relative overflow-hidden rounded-[20px] border border-[#BFDBFE] bg-gradient-to-br from-[#FFFFFF] via-[#F4F9FF] to-[#EBF4FF] p-4 shadow-[0_12px_26px_-18px_rgba(2,132,199,0.28)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0284C7] to-[#0369A1] text-white shadow-xs">
                <Send className="h-4.5 w-4.5" strokeWidth={2.1} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h4 className="text-sm font-extrabold text-[#0C2316]">
                    {channelJoinTask.titleBn || 'অফিসিয়াল চ্যানেল জয়েন'}
                  </h4>
                  <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#0369A1] ring-1 ring-[#BAE6FD] tabular-nums">
                    +৳{channelJoinTask.rewardBdt.toFixed(2)}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] text-[#475569]">
                  ওয়ান-টাইম বোনাস • একবার জয়েন করে ক্লেইম করুন
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={channelJoinDone || channelJoinBusy}
              onClick={() => onStartTask(channelJoinTask)}
              className={`inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-bold transition-all ${
                channelJoinDone
                  ? 'border border-[#CBE6D0] bg-white text-[#15803D] cursor-default'
                  : 'bg-gradient-to-r from-[#0284C7] to-[#0369A1] text-white shadow-xs hover:brightness-105 active:scale-[0.98]'
              }`}
            >
              {channelJoinDone ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#15803D]" />
                  সম্পন্ন হয়েছে
                </>
              ) : channelJoinBusy ? (
                'Claiming...'
              ) : (
                <>
                  <ExternalLink className="h-3.5 w-3.5" />
                  জয়েন ও ক্লেইম ৳{channelJoinTask.rewardBdt.toFixed(2)}
                </>
              )}
            </button>
          </div>
        </section>
      )}

      {/* 5. Bottom Official Channel, Payment Channel & Support Links */}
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
            className="group flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#CBE6D0] bg-gradient-to-b from-white to-[#F3FAFF] px-2 py-2.5 text-center transition-all hover:border-[#7DD3FC] hover:shadow-sm active:scale-[0.97]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#0284C7] to-[#0369A1] text-white shadow-xs transition-transform group-hover:scale-105">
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
            className="group flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#CBE6D0] bg-gradient-to-b from-white to-[#EFFBF8] px-2 py-2.5 text-center transition-all hover:border-[#5EEAD4] hover:shadow-sm active:scale-[0.97]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#0D9488] to-[#0F766E] text-white shadow-xs transition-transform group-hover:scale-105">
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
            className="group flex min-h-[76px] flex-col items-center justify-center gap-1.5 rounded-2xl border border-[#CBE6D0] bg-gradient-to-b from-white to-[#F1FAF3] px-2 py-2.5 text-center transition-all hover:border-[#86EFAC] hover:shadow-sm active:scale-[0.97]"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#16A34A] to-[#15803D] text-white shadow-xs transition-transform group-hover:scale-105">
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
