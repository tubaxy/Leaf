import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Gift,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  AppBootstrapPayload,
  TreeBirdState,
  UserProfile,
} from '../../shared/types.ts';
import { claimBirdMysteryBox, hatchBirdEgg } from '../lib/api.ts';
import { triggerHaptic } from '../lib/telegram.ts';
import { TreeSimulator3D } from './TreeSimulator3D.tsx';

interface TreeGameViewProps {
  user: UserProfile;
  initialBirdState?: TreeBirdState;
  onPayloadUpdate?: (payload: AppBootstrapPayload) => void;
  onNotify?: (kind: 'success' | 'error', text: string) => void;
}

const DEFAULT_BIRD_STATE: TreeBirdState = {
  phase: 'egg_ready',
  nextEggAt: new Date(0).toISOString(),
  cooldownSecondsRemaining: 0,
  totalHatched: 0,
  lastRewardBdt: null,
  lastOpenedAt: null,
};

const TWELVE_HOURS_SEC = 12 * 60 * 60;

function formatCountdownHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const TreeGameView: React.FC<TreeGameViewProps> = ({
  user,
  initialBirdState,
  onPayloadUpdate,
  onNotify,
}) => {
  const [birdState, setBirdState] = useState<TreeBirdState>(
    initialBirdState || DEFAULT_BIRD_STATE,
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [isHatching, setIsHatching] = useState(false);
  const [isBoxOpening, setIsBoxOpening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [rewardPopupBdt, setRewardPopupBdt] = useState<number | null>(null);

  useEffect(() => {
    if (initialBirdState) {
      setBirdState(initialBirdState);
    }
  }, [initialBirdState]);

  // Live 1s countdown ticker during 12-hour cooldown
  useEffect(() => {
    if (birdState.phase !== 'cooldown') return;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [birdState.phase]);

  const effectiveRemainingSec = useMemo(() => {
    if (birdState.phase !== 'cooldown') return 0;
    const targetMs = Date.parse(birdState.nextEggAt);
    if (!Number.isFinite(targetMs)) return 0;
    return Math.max(0, Math.ceil((targetMs - nowMs) / 1000));
  }, [birdState.nextEggAt, birdState.phase, nowMs]);

  const effectivePhase =
    birdState.phase === 'cooldown' && effectiveRemainingSec <= 0
      ? 'egg_ready'
      : birdState.phase;

  const handleHatchEgg = useCallback(async () => {
    if (busy || effectivePhase !== 'egg_ready') return;
    triggerHaptic('light');
    setBusy(true);
    setIsHatching(true);
    try {
      const [res] = await Promise.all([
        hatchBirdEgg(),
        new Promise((r) => window.setTimeout(r, 700)),
      ]);
      if (!res.ok) {
        triggerHaptic('error');
        if (res.birdState) setBirdState(res.birdState);
        onNotify?.('error', res.error || 'ডিম ফোটানো যায়নি।');
        return;
      }
      if (res.birdState) setBirdState(res.birdState);
      triggerHaptic('success');
      setDockCollapsed(false);
    } catch {
      triggerHaptic('error');
      onNotify?.('error', 'নেটওয়ার্ক সমস্যা, আবার চেষ্টা করুন।');
    } finally {
      setIsHatching(false);
      setBusy(false);
    }
  }, [busy, effectivePhase, onNotify]);

  const handleOpenBox = useCallback(async () => {
    if (busy || effectivePhase !== 'box_ready') return;
    triggerHaptic('light');
    setBusy(true);
    setIsBoxOpening(true);
    try {
      const [res] = await Promise.all([
        claimBirdMysteryBox(),
        new Promise((r) => window.setTimeout(r, 820)),
      ]);
      if (!res.ok) {
        triggerHaptic('error');
        if (res.birdState) setBirdState(res.birdState);
        onNotify?.('error', res.error || 'মিস্ট্রি বক্স খোলা যায়নি।');
        return;
      }
      if (res.birdState) setBirdState(res.birdState);
      if (res.payload) onPayloadUpdate?.(res.payload);
      if (typeof res.rewardBdt === 'number') {
        setRewardPopupBdt(res.rewardBdt);
        triggerHaptic('success');
      }
      setNowMs(Date.now());
    } catch {
      triggerHaptic('error');
      onNotify?.('error', 'নেটওয়ার্ক সমস্যা, আবার চেষ্টা করুন।');
    } finally {
      setIsBoxOpening(false);
      setBusy(false);
    }
  }, [busy, effectivePhase, onNotify, onPayloadUpdate]);

  const handleTapBirdNest = useCallback(() => {
    if (effectivePhase === 'egg_ready') {
      void handleHatchEgg();
    } else if (effectivePhase === 'box_ready') {
      void handleOpenBox();
    } else {
      triggerHaptic('light');
      setDockCollapsed(false);
    }
  }, [effectivePhase, handleHatchEgg, handleOpenBox]);

  const cooldownProgressPct = useMemo(() => {
    if (effectivePhase !== 'cooldown') return 100;
    const elapsed = Math.max(0, TWELVE_HOURS_SEC - effectiveRemainingSec);
    return Math.min(100, Math.max(2, (elapsed / TWELVE_HOURS_SEC) * 100));
  }, [effectivePhase, effectiveRemainingSec]);

  return (
    <div className="fixed inset-0 z-20 lg:top-16">
      <TreeSimulator3D
        stage={Math.max(4, user.treeStage)}
        fullscreen
        minimal
        birdPhase={effectivePhase}
        isHatching={isHatching}
        isBoxOpening={isBoxOpening}
        onTapBirdNest={handleTapBirdNest}
      />

      {/* Top compact Nest & Mystery Status Bar (solid card, zero backdrop-blur) */}
      <div className="pointer-events-none fixed top-3 right-3 left-3 z-30 flex items-center justify-between gap-2 lg:top-20 lg:mx-auto lg:max-w-4xl">
        <div className="pointer-events-auto flex items-center gap-2.5 rounded-2xl border border-[#CBE4D0] bg-[#F7FCF8] px-3.5 py-2 shadow-[0_10px_24px_-12px_rgba(15,36,24,0.28)]">
          <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#DCFCE7] text-sm">
            {effectivePhase === 'box_ready'
              ? '🎁'
              : effectivePhase === 'egg_ready'
                ? '🥚'
                : '🐦'}
          </span>
          <div className="leading-tight">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0F2418]">
              <span>পাখির মিস্ট্রি বাসা</span>
              <span className="rounded-md border border-[#F59E0B]/40 bg-[#FEF3C7] px-1.5 py-0.5 text-[9px] font-black tracking-wide text-[#92400E]">
                🎉 ২০২৭
              </span>
            </div>
            <div className="text-[10px] font-semibold text-[#3F624C] tabular-nums">
              {effectivePhase === 'egg_ready'
                ? 'ডিম ফোটানোর জন্য প্রস্তুত!'
                : effectivePhase === 'box_ready'
                  ? 'মিস্ট্রি বক্স প্রস্তুত!'
                  : `পরের ডিম: ${formatCountdownHms(effectiveRemainingSec)}`}
            </div>
          </div>
        </div>

        <div className="pointer-events-none hidden items-center gap-1.5 rounded-2xl border border-[#FCD34D] bg-[#064E3B] px-3.5 py-2 text-xs font-black tracking-wide text-[#FEF08A] shadow-[0_10px_24px_-12px_rgba(6,78,59,0.5)] sm:flex">
          <Sparkles className="h-3.5 w-3.5 text-[#FDE047]" />
          <span>Happy New Year 2027</span>
        </div>

        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="pointer-events-auto flex h-9 items-center gap-1 rounded-xl border border-[#CBE4D0] bg-[#F7FCF8] px-2.5 text-[11px] font-bold text-[#0F2418] shadow-[0_8px_18px_-10px_rgba(15,36,24,0.28)] transition-transform active:scale-95"
          aria-label={dockCollapsed ? 'প্যানেল খুলুন' : 'লুকান'}
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5 text-[#15803D]" />
              <span>বাসা</span>
            </>
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-[#506C5B]" />
          )}
        </button>
      </div>

      {/* Collapsible Bottom Interactive Nest Dock (above mobile nav) */}
      {!dockCollapsed && (
        <div className="pointer-events-none fixed right-3 bottom-24 left-3 z-30 lg:bottom-5">
          <div className="pointer-events-auto mx-auto max-w-md rounded-2xl border border-[#CBE4D0] bg-[#FFFFFF] p-3.5 shadow-[0_18px_38px_-14px_rgba(12,35,22,0.34)]">
            {effectivePhase === 'egg_ready' && (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0F2418]">
                    <span>🥚 পাখি নতুন ডিম দিয়েছে!</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#526B5C]">
                    ডিম ফোটালে মিস্ট্রি বক্স বের হবে (৳১–৳১০০)
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleHatchEgg()}
                  className="leaf-btn-primary shrink-0 rounded-xl px-4 py-2.5 text-xs font-extrabold disabled:opacity-60"
                >
                  {isHatching ? 'ফুটছে...' : 'ডিম ফোটান'}
                </button>
              </div>
            )}

            {effectivePhase === 'box_ready' && (
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0F2418]">
                    <Gift className="h-4 w-4 shrink-0 text-[#D97706]" />
                    <span>মিস্ট্রি বক্স তৈরি!</span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-[#526B5C]">
                    পুরস্কার: ৳১ থেকে সর্বোচ্চ ৳১০০
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleOpenBox()}
                  className="shrink-0 rounded-xl bg-gradient-to-r from-[#D97706] to-[#F59E0B] px-4 py-2.5 text-xs font-extrabold text-white shadow-sm transition-transform active:scale-95 disabled:opacity-60"
                >
                  {isBoxOpening ? 'খুলছে...' : 'বক্স খুলুন'}
                </button>
              </div>
            )}

            {effectivePhase === 'cooldown' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-[#EEF7F0] text-[#15803D]">
                      <Clock className="h-4 w-4" />
                    </span>
                    <div>
                      <div className="text-xs font-extrabold text-[#0F2418]">
                        পরবর্তী ডিমের অপেক্ষা (১২ ঘণ্টা)
                      </div>
                      <div className="text-[11px] text-[#526B5C]">
                        প্রতি ১২ ঘণ্টা পর পাখি একটি নতুন ডিম দেবে
                      </div>
                    </div>
                  </div>
                  <span className="rounded-xl bg-[#F4FAF5] px-2.5 py-1 font-mono text-xs font-black text-[#15803D] tabular-nums">
                    {formatCountdownHms(effectiveRemainingSec)}
                  </span>
                </div>

                <div className="h-2 w-full overflow-hidden rounded-full bg-[#E3F1E7]">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#16A34A] to-[#0D9488] transition-all duration-500"
                    style={{ width: `${cooldownProgressPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mystery Box Reward Celebration Modal (solid surface, zero backdrop-blur) */}
      {rewardPopupBdt !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-xs rounded-3xl border border-[#FCD34D] bg-[#FFFFFF] p-5 text-center shadow-2xl">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setRewardPopupBdt(null)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F4FAF5] text-[#526B5C]"
                aria-label="বন্ধ করুন"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] text-3xl shadow-sm">
              {rewardPopupBdt >= 50 ? '👑' : '🎁'}
            </div>

            <div className="mt-3 flex items-center justify-center gap-1 text-xs font-extrabold text-[#B45309]">
              <Sparkles className="h-3.5 w-3.5" />
              <span>মিস্ট্রি বক্স পুরস্কার</span>
            </div>

            <div className="mt-1 text-3xl font-black text-[#15803D] tabular-nums">
              +৳{rewardPopupBdt.toFixed(2)}
            </div>

            <p className="mt-1.5 text-xs font-medium text-[#526B5C]">
              {rewardPopupBdt >= 50
                ? 'অবিশ্বাস্য জ্যাকপট! আপনি ৳৫০–৳১০০ বড় পুরস্কার জিতেছেন!'
                : rewardPopupBdt >= 15
                  ? 'দারুণ! আপনি স্পেশাল পুরস্কার জিতেছেন!'
                  : 'টাকা আপনার মূল ব্যালেন্সে যোগ হয়েছে। ১২ ঘণ্টা পর আবার ডিম পাবেন!'}
            </p>

            <button
              type="button"
              onClick={() => setRewardPopupBdt(null)}
              className="leaf-btn-primary mt-4 w-full rounded-xl py-2.5 text-sm font-extrabold"
            >
              দারুণ!
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
