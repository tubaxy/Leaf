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
    targetUrl: 'https://www.inspireq.store/signup?ref=IQGJLDQQ0',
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

function formatTimer(seconds: number): string {
  const s = Math.max(0, seconds);
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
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
          }, 350);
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
  const canShowEarlyClose = elapsedMs >= 5000;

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
      className="sp-ad-fade fixed inset-0 z-[100] flex flex-col bg-black text-white select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Rewarded advertisement"
    >
      {/* Full-bleed Upper Media Stage (Classic Telegram Mini App Rewarded Ad Style) */}
      <div className="relative flex min-h-0 flex-1 flex-col justify-end overflow-hidden bg-[#0A0C10]">
        {/* Background Creative Image with smooth subtle motion */}
        {!imgFailed ? (
          <button
            type="button"
            onClick={handleOpenCta}
            className="absolute inset-0 block h-full w-full overflow-hidden focus:outline-none"
            aria-label={ad.brandName}
          >
            {!imgLoaded && <div className="absolute inset-0 animate-pulse bg-[#14171D]" />}
            <img
              src={ad.imageUrl}
              alt={ad.brandName}
              loading="eager"
              decoding="async"
              onLoad={() => setImgLoaded(true)}
              onError={() => setImgFailed(true)}
              className={`h-full w-full object-cover object-top transition-opacity duration-500 ${
                imgLoaded ? 'sp-ad-kenburns opacity-100' : 'opacity-0'
              }`}
            />
            {/* Seamless bottom vignette blending into the bottom sheet */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/65 to-transparent"
              aria-hidden="true"
            />
            <div
              className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black via-black/80 to-transparent"
              aria-hidden="true"
            />
          </button>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0F141C] pb-32">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#2AABEE]/18 text-2xl font-bold text-[#2AABEE]">
              {ad.monogram}
            </div>
          </div>
        )}

        {/* Floating Top Overlay Bar (Rewarded Ad Standard) */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between px-3.5 pt-3 pt-safe">
          <div className="flex items-center gap-1.5 rounded-lg bg-black/55 px-2.5 py-1 text-[11px] font-medium text-white/95 tabular-nums">
            <span className="font-semibold text-white/75">Ad</span>
            <span className="text-white/40" aria-hidden="true">·</span>
            <span>{completed ? '0:00' : formatTimer(remainingSec)}</span>
          </div>

          <div className="pointer-events-auto flex items-center gap-2">
            {!completed ? (
              <>
                {canShowEarlyClose ? (
                  <button
                    type="button"
                    onClick={handleCloseClick}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white/85 transition-colors hover:bg-black/75"
                    aria-label="Close ad"
                  >
                    <X className="h-4 w-4" strokeWidth={2.2} />
                  </button>
                ) : (
                  <div className="relative flex h-8 w-8 items-center justify-center rounded-full bg-black/55">
                    <svg className="h-7 w-7 -rotate-90" viewBox="0 0 28 28" aria-hidden="true">
                      <circle
                        cx="14"
                        cy="14"
                        r={ringRadius}
                        fill="none"
                        stroke="rgba(255,255,255,0.22)"
                        strokeWidth="2.2"
                      />
                      <circle
                        cx="14"
                        cy="14"
                        r={ringRadius}
                        fill="none"
                        stroke="#2AABEE"
                        strokeWidth="2.2"
                        strokeDasharray={ringCircumference}
                        strokeDashoffset={ringOffset}
                        strokeLinecap="round"
                      />
                    </svg>
                    <span className="absolute text-[10px] font-semibold text-white tabular-nums">
                      {remainingSec}
                    </span>
                  </div>
                )}
              </>
            ) : (
              <button
                type="button"
                onClick={handleCloseClick}
                className="sp-ad-pop flex h-8 w-8 items-center justify-center rounded-full bg-[#22C55E] text-[#052E16]"
                aria-label="Done"
              >
                <Check className="h-4 w-4" strokeWidth={3} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Native Rewarded Interstitial Panel (Edge-to-Edge, No Heavy Box Borders) */}
      <div className="relative z-10 bg-black px-4 pt-3 pb-3 pb-safe">
        <div className="mx-auto w-full max-w-md space-y-3">
          {/* App / Advertiser Row */}
          <div className="sp-ad-card flex items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#2AABEE] text-sm font-bold tracking-tight text-white">
              {ad.monogram}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-bold leading-tight text-white">
                {ad.brandName}
              </div>
              <div className="mt-0.5 truncate text-xs text-white/55">
                {ad.domainLabel} · Free
              </div>
            </div>
          </div>

          {/* Crisp Ad Copy */}
          <div className="space-y-1.5 text-[13px] leading-snug text-white/88">
            <p className="sp-ad-item text-[13.5px] font-semibold text-white" style={{ animationDelay: '120ms' }}>
              {ad.headline}
            </p>
            <p className="sp-ad-item text-white/80" style={{ animationDelay: '220ms' }}>
              {ad.leadText}
            </p>
            <ul className="grid grid-cols-1 gap-1 pt-0.5">
              {ad.bullets.map((line, idx) => (
                <li
                  key={line}
                  className="sp-ad-item flex items-center gap-2 text-[12.5px] text-white/82"
                  style={{ animationDelay: `${320 + idx * 95}ms` }}
                >
                  <Check className="h-3.5 w-3.5 shrink-0 text-[#22C55E]" strokeWidth={2.5} />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
            <p className="sp-ad-item pt-0.5 text-[12.5px] font-medium text-[#7DD3FC]" style={{ animationDelay: `${320 + ad.bullets.length * 95 + 80}ms` }}>
              {ad.closingText}
            </p>
          </div>

          {/* Telegram-Native Blue Primary CTA */}
          <button
            type="button"
            onClick={handleOpenCta}
            className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#2AABEE] px-4 text-[14px] font-semibold text-white transition-colors hover:bg-[#229ED9] active:scale-[0.99]"
          >
            <span>{ad.ctaLabel}</span>
            <ExternalLink className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>

          {/* Subtle Footer Meta */}
          <div className="flex items-center justify-between text-[10px] text-white/40 tabular-nums">
            <span>Ad Supplier: {ad.supplierName}</span>
            <span>{completed ? 'Reward added' : `Closes in ${remainingSec}s`}</span>
          </div>
        </div>
      </div>

      {/* Edge-to-Edge Bottom Playback Progress Line */}
      <div className="h-[3px] w-full bg-white/12">
        <div
          className={`h-full transition-[width] duration-150 ease-linear ${
            completed ? 'bg-[#22C55E]' : 'bg-[#2AABEE]'
          }`}
          style={{ width: `${progress}%` }}
        />
      </div>

      {/* Early Exit Confirmation */}
      {confirmExit && !completed && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-xs rounded-2xl bg-[#1C1C1E] p-4 text-center shadow-2xl">
            <h3 className="text-sm font-semibold text-white">অ্যাড বন্ধ করবেন?</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-white/65">
              এখন বন্ধ করলে এই অ্যাডের রিওয়ার্ড যোগ হবে না।
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setConfirmExit(false)}
                className="min-h-[38px] rounded-xl bg-[#2AABEE] px-3 text-xs font-semibold text-white"
              >
                চালিয়ে যান
              </button>
              <button
                type="button"
                onClick={() => finishOnce(false)}
                className="min-h-[38px] rounded-xl bg-white/10 px-3 text-xs font-medium text-white/85"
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
