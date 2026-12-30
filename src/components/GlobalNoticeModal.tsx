import React, { useEffect, useState } from 'react';
import { Bell, PlayCircle, X } from 'lucide-react';
import { openExternalLink, triggerHaptic } from '../lib/telegram.ts';

interface GlobalNoticeModalProps {
  notice?: string;
}

const STORAGE_KEY = 'leaf_global_notice_seen_v1';
const TWO_HOURS_MS = 2 * 60 * 60 * 1000;
const HOW_TO_WORK_VIDEO_URL = 'https://t.me/leaftaru/85';

interface StoredNoticeState {
  text: string;
  shownAt: number;
}

export const GlobalNoticeModal: React.FC<GlobalNoticeModalProps> = ({ notice }) => {
  const cleanNotice = (notice || '').trim();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!cleanNotice) {
      setOpen(false);
      return;
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredNoticeState>;
        const isSameNotice = parsed.text === cleanNotice;
        const withinTwoHours =
          typeof parsed.shownAt === 'number' && Date.now() - parsed.shownAt < TWO_HOURS_MS;
        if (isSameNotice && withinTwoHours) {
          return;
        }
      }
      setOpen(true);
    } catch {
      setOpen(true);
    }
  }, [cleanNotice]);

  const handleClose = () => {
    setOpen(false);
    if (!cleanNotice) return;
    try {
      const payload: StoredNoticeState = {
        text: cleanNotice,
        shownAt: Date.now(),
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage errors inside restricted WebViews
    }
  };

  if (!open || !cleanNotice) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C2316]/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="leaf-global-notice-title"
    >
      <div className="leaf-card relative w-full max-w-sm overflow-hidden p-5 sm:p-6">
        <button
          type="button"
          onClick={handleClose}
          className="absolute right-3.5 top-3.5 flex h-8 w-8 items-center justify-center rounded-full bg-[#EFF7F1] text-[#506C5B] transition-colors hover:bg-[#DCECE0] hover:text-[#0C2316]"
          aria-label="Close notice"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#16A34A] to-[#0F766E] text-white shadow-[0_8px_18px_-8px_rgba(21,128,61,0.6)]">
            <Bell className="h-5 w-5" strokeWidth={2.1} />
          </div>
          <div>
            <h2
              id="leaf-global-notice-title"
              className="text-base font-extrabold tracking-tight text-[#0C2316]"
            >
              Important Notice
            </h2>
            <p className="text-[11px] font-medium text-[#15803D]">Leaf | তরু Announcement</p>
          </div>
        </div>

        <div className="mt-4 rounded-2xl border border-[#DCECE0] bg-[#F4FAF5] p-3.5 text-sm leading-relaxed text-[#0C2316] whitespace-pre-wrap break-words">
          {cleanNotice}
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic('light');
            openExternalLink(HOW_TO_WORK_VIDEO_URL);
          }}
          className="mt-3 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#BFE3C8] bg-[#EFFAF2] px-4 text-sm font-bold text-[#15803D] transition-colors hover:bg-[#E1F5E7] active:scale-[0.985]"
        >
          <PlayCircle className="h-4.5 w-4.5 shrink-0" strokeWidth={2.2} />
          কীভাবে কাজ করবেন? ভিডিও দেখুন
        </button>

        <button
          type="button"
          onClick={handleClose}
          className="leaf-btn-primary mt-2.5 flex min-h-[44px] w-full items-center justify-center rounded-xl text-sm font-bold"
        >
          ঠিক আছে
        </button>
      </div>
    </div>
  );
};
