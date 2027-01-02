import React, { useEffect, useRef, useState } from 'react';
import { Check, CheckCircle2, ExternalLink, X } from 'lucide-react';
import { openExternalLink, triggerHaptic } from '../lib/telegram.ts';

export interface SponsoredHouseAd {
  id: string;
  brandName: string;
  domainLabel: string;
  monogram: string;
  headline: string;
  leadText: string;
  bullets: string[];
  closingText: string;
  ctaLabel: string;
  imageUrl: string;
  targetUrl: string;
  durationSeconds: number;
  supplierName: string;
}

export const HOUSE_AD_COOLDOWN_MS = 5 * 60 * 60 * 1000; // 5 hours
const HOUSE_AD_STORAGE_KEY = 'leaf_sp_ad_state_v1';

export const SPONSORED_HOUSE_ADS: SponsoredHouseAd[] = [
  {
    id: 'sp-inspireq-1',
    brandName: 'InspireQ',
    domainLabel: 'inspireq.store',
    monogram: 'IQ',
    headline: 'আপনি জানেন কি? 🤔',
    leadText: 'InspireQ-তে প্রতিদিন ৬০০+ টাকা পর্যন্ত ইনকামের সুযোগ রয়েছে, একদম বিনামূল্যে!',
    bullets: [
      'কোনো ডিপোজিট নেই',
      'বিভিন্ন ধরনের কাজ ও মাইক্রো টাস্ক',
      'ফ্রি মাইনিং ও রিওয়ার্ড',
      'সহজে উইথড্র করার সুবিধা',
    ],
    closingText: 'আজই শুরু করুন!',
    ctaLabel: 'শুরু করুন • Open',
    imageUrl: 'https://i.ibb.co.com/4wJ2btdd/IMG-20270102-122253-161.jpg',
    targetUrl: 'https://www.inspireq.store',
    durationSeconds: 30,
    supplierName: 'CX Ad Inc',
  },
];

interface StoredHouseAdState {
  lastShownAt: number;
  lastIndex: number;
}

function readHouseAdState(): StoredHouseAdState {
  try {
    const raw = window.localStorage.getItem(HOUSE_AD_STORAGE_KEY);
    if (!raw) return { lastShownAt: 0, lastIndex: -1 };
    const parsed = JSON.parse(raw) as Partial<StoredHouseAdState>;
    return {
      lastShownAt: typeof parsed.lastShownAt === 'number' && Number.isFinite(parsed.lastShownAt)
        ? parsed.lastShownAt
        : 0,
      lastIndex: typeof parsed.lastIndex === 'number' && Number.isFinite(parsed.lastIndex)
        ? parsed.lastIndex
        : -1,
    };
  } catch {
    return { lastShownAt: 0, lastIndex: -1 };
  }
}

export function getDueHouseAd(): SponsoredHouseAd | null {
  if (typeof window === 'undefined' || SPONSORED_HOUSE_ADS.length === 0) return null;
  const state = readHouseAdState();
  if (state.lastShownAt > 0 && Date.now() - state.lastShownAt < HOUSE_AD_COOLDOWN_MS) {
    return null;
  }
  const nextIndex = (state.lastIndex + 1) % SPONSORED_HOUSE_ADS.length;
  return SPONSORED_HOUSE_ADS[nextIndex] || SPONSORED_HOUSE_ADS[0];
}

export function markHouseAdShown(adId: string): void {
  if (typeof window === 'undefined') return;
  const idx = SPONSORED_HOUSE_ADS.findIndex((item) => item.id === adId);
  const state: StoredHouseAdState = {
    lastShownAt: Date.now(),
    lastIndex: idx >= 0 ? idx : 0,
  };
  try {
    window.localStorage.setItem(HOUSE_AD_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function preloadDueHouseAdImage(): void {
  const ad = getDueHouseAd();
  if (!ad || !ad.imageUrl || typeof Image === 'undefined') return;
  const img = new Image();
  img.src = ad.imageUrl;
}

interface SponsoredAdInterstitialProps {
  ad: SponsoredHouseAd | null;
  onFinish: (completed: boolean) => void;
}

export const SponsoredAdInterstitial: React.FC<SponsoredAdInterstitialProps> = ({
  ad,
  onFinish,
}) => {
  const [elapsedMs, setElapsedMs] = useState(0);
  const [imgFailed, setImgFailed] = useState(false);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [confirmExit, setConfirmExit] = useState(false);
  const startedAtRef = useRef<number>(0);
  const closedRef = useRef(false);

  const durationMs = (ad?.durationSeconds ?? 30) * 1000;

  useEffect(() => {
    if (!ad) return;
    startedAtRef.current = Date.now();
    closedRef.current = false;
    setElapsedMs(0);
    setImgFailed(false);
    setImgLoaded(false);
    setConfirmExit(false);

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const tick = window.setInterval(() => {
      const next = Math.min(durationMs, Date.now() - startedAtRef.current);
      setElapsedMs(next);
      if (next >= durationMs) {
        window.clearInterval(tick);
      }
    }, 100);

    return () => {
      window.clearInterval(tick);
      document.body.style.overflow = prevOverflow;
    };
  }, [ad, durationMs]);

  if (!ad) return null;

  const progress = Math.min(100, (elapsedMs / durationMs) * 100);
  const remainingSec = Math.max(0, Math.ceil((durationMs - elapsedMs) / 1000));
  const unlocked = remainingSec === 0;
  const canShowEarlyClose = elapsedMs >= 3000;

  const ringRadius = 12;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progress / 100);

  const finishOnce = (completed: boolean) => {
    if (closedRef.current) return;
    closedRef.current = true;
    onFinish(completed);
  };

  const handleCloseClick = () => {
    if (unlocked) {
      triggerHaptic('success');
      finishOnce(true);
      return;
    }
    triggerHaptic('light');
    setConfirmExit(true);
  };

  const handleOpenCta = () => {
    triggerHaptic('light');
    openExternalLink(ad.targetUrl);
  };

  return (
    <div
      className="sp-ad-fade fixed inset-0 z-[100] flex flex-col overflow-hidden bg-[#0B0F17] text-white select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Sponsored advertisement"
    >
      {/* Subtle Ambient Animated Glow */}
      <div
        className="sp-ad-glow pointer-events-none absolute -top-24 -left-16 h-64 w-64 rounded-full bg-[#0EA5E9]/20 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="sp-ad-glow pointer-events-none absolute right-[-60px] bottom-16 h-64 w-64 rounded-full bg-[#2563EB]/20 blur-3xl"
        style={{ animationDelay: '2.5s' }}
        aria-hidden="true"
      />

      {/* Top Progress Bar */}
      <div className="relative z-10 h-[3px] w-full bg-white/10">
        <div
          className="h-full bg-gradient-to-r from-[#38BDF8] via-[#60A5FA] to-[#22C55E] transition-[width] duration-150 ease-linear"
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Top Controls */}
      <div className="relative z-10 flex items-center justify-between px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded-md border border-white/20 bg-white/10 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white/90 uppercase">
            Ad
          </span>
          <span className="truncate text-[11px] font-medium text-white/70">
            {ad.supplierName}
          </span>
          <span className="text-[11px] text-white/30" aria-hidden="true">·</span>
          <span className="truncate text-[11px] text-white/55">
            {ad.domainLabel}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {unlocked ? (
            <button
              type="button"
              onClick={handleCloseClick}
              className="sp-ad-pop flex h-8 w-8 items-center justify-center rounded-full bg-white text-[#0B0F17] shadow-md transition-transform active:scale-95"
              aria-label="Close ad"
            >
              <X className="h-4 w-4" strokeWidth={2.5} />
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <div className="relative flex h-8 w-8 items-center justify-center rounded-full bg-white/10">
                <svg className="h-8 w-8 -rotate-90" viewBox="0 0 32 32" aria-hidden="true">
                  <circle
                    cx="16"
                    cy="16"
                    r={ringRadius}
                    fill="none"
                    stroke="rgba(255,255,255,0.18)"
                    strokeWidth="2.5"
                  />
                  <circle
                    cx="16"
                    cy="16"
                    r={ringRadius}
                    fill="none"
                    stroke="#38BDF8"
                    strokeWidth="2.5"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    strokeLinecap="round"
                  />
                </svg>
                <span className="absolute text-[11px] font-bold text-white tabular-nums">
                  {remainingSec}
                </span>
              </div>
              {canShowEarlyClose && (
                <button
                  type="button"
                  onClick={handleCloseClick}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/12 text-white/75 transition-colors hover:bg-white/20"
                  aria-label="Skip ad"
                >
                  <X className="h-4 w-4" strokeWidth={2.2} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Main Ad Content */}
      <div className="relative z-10 flex-1 overflow-y-auto px-4 pb-4">
        <div className="mx-auto flex w-full max-w-md flex-col gap-3">
          {/* Creative Image with Ken Burns motion */}
          <button
            type="button"
            onClick={handleOpenCta}
            className="sp-ad-card relative block w-full overflow-hidden rounded-2xl border border-white/12 bg-[#141B29] text-left shadow-xl focus:outline-none"
          >
            {!imgFailed ? (
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#141B29]">
                {!imgLoaded && (
                  <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-[#162033] via-[#1E2B42] to-[#162033]" />
                )}
                <img
                  src={ad.imageUrl}
                  alt={ad.brandName}
                  loading="eager"
                  decoding="async"
                  onLoad={() => setImgLoaded(true)}
                  onError={() => setImgFailed(true)}
                  className={`h-full w-full object-cover transition-opacity duration-500 ${
                    imgLoaded ? 'sp-ad-kenburns opacity-100' : 'opacity-0'
                  }`}
                />
                <div
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#0B0F17]/65 to-transparent"
                  aria-hidden="true"
                />
              </div>
            ) : (
              <div className="flex aspect-[16/9] w-full flex-col items-center justify-center bg-gradient-to-br from-[#0F2942] via-[#103A5C] to-[#0D4A5E] px-4 text-center">
                <div className="sp-ad-pop flex h-14 w-14 items-center justify-center rounded-2xl bg-white/15 text-xl font-black tracking-tight text-white ring-1 ring-white/25">
                  {ad.monogram}
                </div>
                <div className="mt-2.5 text-lg font-extrabold text-white">{ad.brandName}</div>
                <div className="text-xs text-sky-200/85">{ad.domainLabel}</div>
              </div>
            )}
          </button>

          {/* Advertiser Header + Staggered Animated Copy Card */}
          <div
            className="sp-ad-card rounded-2xl border border-white/12 bg-[#131926]/95 p-4 shadow-xl"
            style={{ animationDelay: '100ms' }}
          >
            <div className="flex items-center gap-3 border-b border-white/8 pb-3">
              <div className="sp-ad-pop flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0EA5E9] to-[#2563EB] text-sm font-black tracking-tight text-white shadow-sm">
                {ad.monogram}
              </div>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-white">{ad.brandName}</div>
                <div className="truncate text-[11px] text-white/55">{ad.domainLabel}</div>
              </div>
            </div>

            <div className="mt-3 space-y-2.5 text-[13.5px] leading-relaxed text-white/92">
              <p
                className="sp-ad-item text-[15px] font-bold text-white"
                style={{ animationDelay: '220ms' }}
              >
                {ad.headline}
              </p>
              <p
                className="sp-ad-item text-white/88"
                style={{ animationDelay: '340ms' }}
              >
                {ad.leadText}
              </p>
              <ul className="space-y-1.5 pt-0.5">
                {ad.bullets.map((line, idx) => (
                  <li
                    key={line}
                    className="sp-ad-item flex items-start gap-2 text-[13px] text-white/90"
                    style={{ animationDelay: `${480 + idx * 140}ms` }}
                  >
                    <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#22C55E] text-[#052E16]">
                      <Check className="h-2.5 w-2.5" strokeWidth={3.5} />
                    </span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
              <p
                className="sp-ad-item pt-0.5 font-semibold text-[#7DD3FC]"
                style={{ animationDelay: `${480 + ad.bullets.length * 140 + 120}ms` }}
              >
                {ad.closingText}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Sticky CTA with Shimmer */}
      <div className="relative z-10 border-t border-white/10 bg-[#0F1521]/95 px-4 pt-3 pb-4 pb-safe">
        <div className="mx-auto w-full max-w-md space-y-2">
          <button
            type="button"
            onClick={handleOpenCta}
            className="sp-ad-shimmer flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0EA5E9] to-[#2563EB] px-4 text-sm font-bold text-white shadow-lg transition-transform hover:brightness-105 active:scale-[0.985]"
          >
            <span>{ad.ctaLabel}</span>
            <ExternalLink className="h-4 w-4" strokeWidth={2.2} />
          </button>

          {unlocked ? (
            <button
              type="button"
              onClick={handleCloseClick}
              className="sp-ad-pop flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#22C55E]/35 bg-[#22C55E]/15 px-3 text-xs font-bold text-[#86EFAC] transition-colors hover:bg-[#22C55E]/22"
            >
              <CheckCircle2 className="h-4 w-4" strokeWidth={2.2} />
              রিওয়ার্ড আনলক হয়েছে — বন্ধ করুন
            </button>
          ) : (
            <div className="text-center text-[11px] font-medium text-white/55 tabular-nums">
              রিওয়ার্ড পেতে {remainingSec} সেকেন্ড অপেক্ষা করুন
            </div>
          )}

          <div className="text-center text-[10px] font-medium tracking-wide text-white/40">
            Ad Supplier: {ad.supplierName}
          </div>
        </div>
      </div>

      {/* Early Exit Confirmation */}
      {confirmExit && !unlocked && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xs rounded-2xl border border-white/15 bg-[#161E2E] p-4 text-center shadow-2xl">
            <h3 className="text-sm font-bold text-white">অ্যাড বন্ধ করবেন?</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-white/70">
              এখন বন্ধ করলে এই অ্যাডের রিওয়ার্ড যোগ হবে না।
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmExit(false)}
                className="min-h-[38px] rounded-xl bg-[#2563EB] px-3 text-xs font-bold text-white active:scale-[0.98]"
              >
                চালিয়ে যান
              </button>
              <button
                type="button"
                onClick={() => finishOnce(false)}
                className="min-h-[38px] rounded-xl border border-white/15 bg-white/10 px-3 text-xs font-semibold text-white/85 active:scale-[0.98]"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
