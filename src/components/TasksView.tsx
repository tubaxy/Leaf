import React from 'react';
import { CalendarCheck, CheckCircle2, ExternalLink, Play, Send } from 'lucide-react';
import type { TaskItem } from '../../shared/types.ts';
import { LeafWatermark } from './LeafCardEffects.tsx';
import { SponsoredTaskCard } from './SponsoredTaskCard.tsx';

interface TasksViewProps {
  tasks: TaskItem[];
  busyTaskId: string | null;
  adsgramTaskBlockId: string;
  onStartTask: (task: TaskItem) => void;
  onSponsoredTaskReward: () => void;
}

export const TasksView: React.FC<TasksViewProps> = ({
  tasks,
  busyTaskId,
  adsgramTaskBlockId,
  onStartTask,
  onSponsoredTaskReward,
}) => {
  const sponsoredMeta = tasks.find((t) => t.id === 'sponsored-task-1');
  const visibleTasks = tasks.filter((t) => t.id !== 'sponsored-task-1');

  return (
    <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
      {adsgramTaskBlockId && (
        <SponsoredTaskCard
          blockId={adsgramTaskBlockId}
          rewardBdt={sponsoredMeta?.rewardBdt ?? 2.5}
          onReward={onSponsoredTaskReward}
        />
      )}
      {visibleTasks.map((task) => {
        const isDone = task.completedToday >= task.dailyLimit;
        const isBusy = busyTaskId === task.id;
        const pct = Math.min(100, (task.completedToday / task.dailyLimit) * 100);

        const Icon =
          task.category === 'adsgram'
            ? Play
            : task.category === 'daily'
            ? CalendarCheck
            : task.category === 'telegram'
            ? Send
            : ExternalLink;

        return (
          <div
            key={task.id}
            className="leaf-card leaf-card-interactive relative flex flex-col justify-between overflow-hidden p-5"
          >
            <LeafWatermark className="-right-6 -bottom-7 h-24 w-24 rotate-[16deg]" opacity={0.08} />
            <div className="relative z-10">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white shadow-[0_6px_14px_-6px_rgba(15,118,110,0.45)] ${
                      task.category === 'adsgram'
                        ? 'bg-gradient-to-br from-[#0D9488] to-[#0F766E]'
                        : task.category === 'daily'
                        ? 'bg-gradient-to-br from-[#F59E0B] to-[#D97706]'
                        : 'bg-gradient-to-br from-[#16A34A] to-[#059669]'
                    }`}
                  >
                    <Icon className="h-5 w-5" strokeWidth={2} />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-[#0C2316]">{task.titleBn}</h3>
                    <div className="text-xs text-[#506C5B]">{task.title}</div>
                  </div>
                </div>
                <div className="text-base font-extrabold text-[#15803D] tabular-nums shrink-0">
                  +৳{task.rewardBdt.toFixed(2)}
                </div>
              </div>

              <p className="mt-3 text-xs leading-relaxed text-[#506C5B]">
                {task.description}
              </p>

              <div className="mt-4">
                <div className="flex items-center justify-between text-[11px] font-medium text-[#506C5B] tabular-nums">
                  <span>
                    {task.completedToday}/{task.dailyLimit} completed
                  </span>
                  <span>
                    {task.category === 'adsgram' ? 'Video Reward' : 'Instant Credit'}
                  </span>
                </div>
                <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E3F1E6]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#16A34A] to-[#0D9488] transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={isDone || isBusy}
              onClick={() => onStartTask(task)}
              className={`relative z-10 mt-4 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition-all whitespace-nowrap ${
                isDone
                  ? 'border border-[#D4E9D8] bg-[#EFF7F1] text-[#506C5B] cursor-default'
                  : 'leaf-btn-primary'
              }`}
            >
              {isDone ? (
                <>
                  <CheckCircle2 className="h-4 w-4 text-[#15803D]" />
                  Completed Today
                </>
              ) : isBusy ? (
                'Processing...'
              ) : task.category === 'adsgram' ? (
                <>
                  <Play className="h-3.5 w-3.5" />
                  Watch Video
                </>
              ) : task.actionUrl ? (
                <>
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open & Claim ৳{task.rewardBdt.toFixed(2)}
                </>
              ) : (
                `Claim ৳${task.rewardBdt.toFixed(2)}`
              )}
            </button>
          </div>
        );
      })}
    </div>
  );
};
