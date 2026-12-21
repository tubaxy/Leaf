import React from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  Flame,
  Sparkles,
} from 'lucide-react';
import type { TaskItem } from '../../shared/types.ts';
import { LeafWatermark } from './LeafCardEffects.tsx';
import { SponsoredTaskCard } from './SponsoredTaskCard.tsx';

interface TasksViewProps {
  tasks: TaskItem[];
  busyTaskId: string | null;
  leafStreak: number;
  adsgramTaskBlockId: string;
  onStartTask: (task: TaskItem) => void;
  onSponsoredTaskReward: () => void;
}

export const TasksView: React.FC<TasksViewProps> = ({
  tasks,
  busyTaskId,
  leafStreak,
  adsgramTaskBlockId,
  onStartTask,
  onSponsoredTaskReward,
}) => {
  const dailyTask = tasks.find((t) => t.id === 'daily-leaf-checkin');
  const sponsoredMeta = tasks.find((t) => t.id === 'sponsored-task-1');

  const dailyDone = dailyTask ? dailyTask.completedToday >= dailyTask.dailyLimit : false;
  const dailyBusy = dailyTask ? busyTaskId === dailyTask.id : false;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      {/* Top Unlimited Tasks Notice */}
      <div className="leaf-tint-emerald relative overflow-hidden rounded-[22px] p-4 text-white sm:p-5">
        <LeafWatermark className="-right-8 -bottom-10 h-28 w-28 rotate-[-12deg]" opacity={0.14} />
        <div className="relative z-10 flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/20 bg-white/15">
            <Sparkles className="h-5 w-5 text-[#A7F3D0]" strokeWidth={2} />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-extrabold tracking-tight sm:text-base">
              আনলিমিটেড টাস্ক জোন
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-[#D1FAE5]">
              এখানে আনলিমিটেড টাস্ক দেওয়া হয়, জাস্ট লোড হলেই করতে পারবেন। লোড হতে ৩০ সেকেন্ড থেকে ২ মিনিট সময় লাগতে পারে।
            </p>
          </div>
        </div>
      </div>

      {/* 1. Partner Tasks Section (TOP) */}
      {adsgramTaskBlockId && (
        <SponsoredTaskCard
          blockId={adsgramTaskBlockId}
          rewardBdt={sponsoredMeta?.rewardBdt ?? 2.5}
          onReward={onSponsoredTaskReward}
        />
      )}

      {/* 2. Daily Check-in Card (BELOW Tasks) */}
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
    </div>
  );
};
