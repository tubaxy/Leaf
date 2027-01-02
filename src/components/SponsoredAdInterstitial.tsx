import React, { useEffect, useRef, useState } from 'react';
import { Check, ExternalLink, X } from 'lucide-react';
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
    ctaLabel: 'শুরু করুন',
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
      lastShownAt:
        typeof parsed.lastShownAt === 'number' && Number.isFinite(parsed.lastShownAt)
          ? parsed.lastShownAt
          : 0,
      lastIndex:
        typeof parsed.lastIndex === 'number' && Number.isFinite(parsed.lastIndex)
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
  const onFinishRef = useRef(onFinish);
  onFinishRef.current = onFinish;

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

    let autoCloseTimer: number | null = null;
    const tick = window.setInterval(() => {
      const next = Math.min(durationMs, Date.now() - startedAtRef.current);
      setElapsedMs(next);
      if (next >= durationMs) {
        window.clearInterval(tick);
        if (!closedRef.current) {
          triggerHaptic('success');
          autoCloseTimer = window.setTimeout(() => {
            if (closedRef.current) return;
            closedRef.current = true;
            onFinishRef.current(true);
          }, 400);
        }
      }
    }, 100);

    return () => {
      window.clearInterval(tick);
      if (autoCloseTimer !== null) window.clearTimeout(autoCloseTimer);
      document.body.style.overflow = prevOverflow;
    };
  }, [ad, durationMs]);

  if (!ad) return null;

  const progress = Math.min(100, (elapsedMs / durationMs) * 100);
  const remainingSec = Math.max(0, Math.ceil((durationMs - elapsedMs) / 1000));
  const completed = elapsedMs >= durationMs;
  const canShowEarlyClose = elapsedMs >= 3000;

  const ringRadius = 11;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - progress / 100);

  const finishOnce = (isCompleted: boolean) => {
    if (closedRef.current) return;
    closedRef.current = true;
    onFinishRef.current(isCompleted);
  };

  const handleCloseClick = () => {
    if (completed) {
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
      className="sp-ad-fade fixed inset-0 z-[100] flex flex-col bg-[#0D1117] text-[#F0F6FC] select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Advertisement"
    >
      {/* Minimal 2px Progress Bar */}
      <div className="h-[2px] w-full bg-white/10">
        <div
          className={`h-full transition-[width] duration-150 ease-linear ${
            completed ? 'bg-[#22C55E]' : 'bg-[#3B82F6]'
          }`}
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Minimal Header */}
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 rounded border border-white/15 bg-white/8 px-1.5 py-0.5 text-[10px] font-semibold tracking-wider text-white/80 uppercase">
            Ad
          </span>
          <span className="truncate text-xs font-medium text-white/60">
            {ad.domainLabel}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {!completed ? (
            <>
              <div className="relative flex h-7 w-7 items-center justify-center">
                <svg className="h-7 w-7 -rotate-90" viewBox="0 0 28 28" aria-hidden="true">
                  <circle
                    cx="14"
                    cy="14"
                    r={ringRadius}
                    fill="none"
                    stroke="rgba(255,255,255,0.14)"
                    strokeWidth="2"
                  />
                  <circle
                    cx="14"
                    cy="14"
                    r={ringRadius}
                    fill="none"
                    stroke="#3B82F6"
                    strokeWidth="2"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                    strokeLinecap="round"
                  />
                </svg>
                <span className="absolute text-[10px] font-semibold text-white/90 tabular-nums">
                  {remainingSec}
                </span>
              </div>
              {canShowEarlyClose && (
                <button
                  type="button"
                  onClick={handleCloseClick}
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-white/10 bg-white/5 text-white/60 transition-colors hover:bg-white/10 hover:text-white"
                  aria-label="Close ad"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={handleCloseClick}
              className="sp-ad-pop flex h-7 w-7 items-center justify-center rounded-full bg-[#22C55E] text-[#052E16]"
              aria-label="Complete"
            >
              <Check className="h-4 w-4" strokeWidth={3} />
            </button>
          )}
        </div>
      </div>

      {/* Main Content */}
      <div className="flex flex-1 items-center overflow-y-auto px-4 pb-4">
        <div className="mx-auto flex w-full max-w-sm flex-col gap-3">
          {/* Creative Image */}
          <button
            type="button"
            onClick={handleOpenCta}
            className="sp-ad-card block w-full overflow-hidden rounded-xl border border-white/10 bg-[#161B22] focus:outline-none"
          >
            {!imgFailed ? (
              <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#161B22]">
                {!imgLoaded && <div className="absolute inset-0 animate-pulse bg-white/5" />}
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
              </div>
            ) : (
              <div className="flex aspect-[16/10] w-full flex-col items-center justify-center bg-[#161B22] px-4 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/10 text-base font-bold text-white">
                  {ad.monogram}
                </div>
                <div className="mt-2 text-sm font-semibold text-white">{ad.brandName}</div>
              </div>
            )}
          </button>

          {/* Clean Copy Block */}
          <div
            className="sp-ad-card rounded-xl border border-white/10 bg-[#161B22] p-4"
            style={{ animationDelay: '90ms' }}
          >
            <div className="flex items-center gap-2.5 border-b border-white/8 pb-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-xs font-bold tracking-tight text-white">
                {ad.monogram}
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-white">{ad.brandName}</div>
                <div className="truncate text-[11px] text-white/50">{ad.domainLabel}</div>
              </div>
            </div>

            <div className="mt-3 space-y-2 text-[13px] leading-relaxed text-[#E6EDF3]">
              <p
                className="sp-ad-item text-[14px] font-semibold text-white"
                style={{ animationDelay: '180ms' }}
              >
                {ad.headline}
              </p>
              <p
                className="sp-ad-item text-white/80"
                style={{ animationDelay: '280ms' }}
              >
                {ad.leadText}
              </p>
              <ul className="space-y-1.5 pt-1">
                {ad.bullets.map((line, idx) => (
                  <li
                    key={line}
                    className="sp-ad-item flex items-center gap-2 text-[12.5px] text-white/85"
                    style={{ animationDelay: `${380 + idx * 110}ms` }}
                  >
                    <Check className="h-3.5 w-3.5 shrink-0 text-[#4ADE80]" strokeWidth={2.5} />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
              <p
                className="sp-ad-item pt-1 text-[13px] font-medium text-[#93C5FD]"
                style={{ animationDelay: `${380 + ad.bullets.length * 110 + 100}ms` }}
              >
                {ad.closingText}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Minimal Bottom CTA */}
      <div className="border-t border-white/8 bg-[#0D1117] px-4 pt-3 pb-4 pb-safe">
        <div className="mx-auto w-full max-w-sm space-y-2">
          <button
            type="button"
            onClick={handleOpenCta}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#1D4ED8] active:scale-[0.99]"
          >
            <span>{ad.ctaLabel}</span>
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>

          <div className="flex items-center justify-between text-[10.5px] text-white/45 tabular-nums">
            <span>Ad Supplier: {ad.supplierName}</span>
            <span>{completed ? 'Closing...' : `${remainingSec}s`}</span>
          </div>
        </div>
      </div>

      {/* Early Exit Confirmation */}
      {confirmExit && !completed && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-xs rounded-xl border border-white/12 bg-[#161B22] p-4 text-center shadow-2xl">
            <h3 className="text-sm font-semibold text-white">অ্যাড বন্ধ করবেন?</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-white/65">
              এখন বন্ধ করলে রিওয়ার্ড যোগ হবে না।
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmExit(false)}
                className="min-h-[38px] rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white"
              >
                চালিয়ে যান
              </button>
              <button
                type="button"
                onClick={() => finishOnce(false)}
                className="min-h-[38px] rounded-lg border border-white/12 bg-white/6 px-3 text-xs font-medium text-white/80"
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
