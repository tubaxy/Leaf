import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Settings,
  ShieldAlert,
  Smartphone,
  WifiOff,
  X,
} from 'lucide-react';
import { checkAdGuardDnsBlock, reloadAdsgramSdkScript } from '../lib/adguard.ts';
import { triggerHaptic } from '../lib/telegram.ts';

interface AdGuardTutorialModalProps {
  open: boolean;
  detectedBlocked: boolean;
  onClose: () => void;
  onResolved: () => void;
}

export const AdGuardTutorialModal: React.FC<AdGuardTutorialModalProps> = ({
  open,
  detectedBlocked,
  onClose,
  onResolved,
}) => {
  const [checking, setChecking] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'error' | 'info' | 'success'; text: string } | null>(null);

  if (!open) return null;

  const handleRecheck = async () => {
    if (checking) return;
    triggerHaptic('light');
    setChecking(true);
    setStatusMsg(null);
    try {
      const res = await checkAdGuardDnsBlock();
      if (res.offline) {
        triggerHaptic('error');
        setStatusMsg({
          kind: 'error',
          text: 'ইন্টারনেট সংযোগ পাওয়া যাচ্ছে না। মোবাইল ডাটা বা Wi-Fi চেক করে আবার চেষ্টা করুন।',
        });
        return;
      }
      if (res.blocked) {
        triggerHaptic('error');
        setStatusMsg({
          kind: 'error',
          text: 'এখনো AdGuard / Private DNS চালু আছে! নিচের ধাপগুলো অনুসরণ করে Off করে আবার চেক করুন।',
        });
        return;
      }
      await reloadAdsgramSdkScript();
      triggerHaptic('success');
      setStatusMsg({
        kind: 'success',
        text: 'দারুণ! AdGuard DNS বন্ধ হয়েছে — এখন সব অ্যাড ও টাস্ক কাজ করবে।',
      });
      window.setTimeout(() => {
        onResolved();
      }, 900);
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="adguard-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-3xl border border-[#F3C5A2] bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FFF3E6] text-[#D97706] ring-1 ring-[#FCD9B6]">
              <ShieldAlert className="h-5 w-5" strokeWidth={2.2} />
            </span>
            <div>
              <h2 id="adguard-modal-title" className="text-sm font-extrabold text-[#0C2316] sm:text-base">
                {detectedBlocked
                  ? 'AdGuard / Private DNS শনাক্ত হয়েছে!'
                  : 'অ্যাড লোড না হলে AdGuard DNS বন্ধ করুন'}
              </h2>
              <p className="text-[11px] font-semibold text-[#B45309]">
                অ্যাড ও টাস্ক চালু রাখতে DNS বন্ধ করা জরুরি
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F1F5F2] text-[#506C5B] hover:text-[#0C2316]"
            aria-label="বন্ধ করুন"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3.5 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs leading-relaxed text-[#78350F]">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
            <span>
              আপনার ফোনে <b>AdGuard DNS (dns.adguard.com)</b> অথবা কোনো অ্যাড-ব্লকার চালু থাকলে ভিডিও অ্যাড ও স্পনসর টাস্ক লোড হবে না। নিচের সহজ নিয়মে এটি বন্ধ করুন:
            </span>
          </div>
        </div>

        {/* Step-by-step Tutorial */}
        <div className="mt-4 space-y-3">
          <div className="rounded-2xl border border-[#DCECE0] bg-[#F7FCF8] p-3.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0C2316]">
              <Settings className="h-4 w-4 text-[#15803D]" />
              <span>পদ্ধতি ১: ফোনের Private DNS বন্ধ করুন (Android)</span>
            </div>
            <ol className="mt-2 space-y-1.5 text-xs leading-relaxed text-[#344E3F]">
              <li>
                <b>১.</b> ফোনের <b>Settings (সেটিংস)</b> ওপেন করুন।
              </li>
              <li>
                <b>২.</b> উপরে Search বক্সে লিখুন <b>Private DNS</b> (অথবা <i>Network &amp; Internet / Connection &amp; Sharing</i>-এ যান)।
              </li>
              <li>
                <b>৩.</b> <b>Private DNS</b> অপশনে ট্যাপ করুন — সেখানে <code className="rounded bg-[#E5F2E8] px-1 py-0.5 font-mono text-[11px] text-[#0C2316]">dns.adguard.com</code> লেখা থাকলে সেটি বদলে <b>Off</b> (অথবা <b>Automatic</b>) সিলেক্ট করে <b>Save</b> দিন।
              </li>
            </ol>
          </div>

          <div className="rounded-2xl border border-[#DCECE0] bg-[#F7FCF8] p-3.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0C2316]">
              <Smartphone className="h-4 w-4 text-[#0284C7]" />
              <span>পদ্ধতি ২: AdGuard অ্যাপ / VPN / ব্রাউজার ব্লকার</span>
            </div>
            <ol className="mt-2 space-y-1.5 text-xs leading-relaxed text-[#344E3F]">
              <li>
                <b>১.</b> ফোনে <b>AdGuard অ্যাপ</b>, VPN বা AdBlocker চালু থাকলে সেটি কিছু সময়ের জন্য <b>Off / Pause</b> করুন।
              </li>
              <li>
                <b>২.</b> বন্ধ করার পর নিচের <b>“আবার চেক করুন”</b> বাটনে চাপ দিন — সাথে সাথেই অ্যাড লোড হবে!
              </li>
            </ol>
          </div>
        </div>

        {statusMsg && (
          <div
            className={`mt-3.5 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold ${
              statusMsg.kind === 'success'
                ? 'border-[#BCE2C5] bg-[#EDF9F0] text-[#15803D]'
                : 'border-[#F3CCCC] bg-[#FFF5F5] text-[#B91C1C]'
            }`}
          >
            {statusMsg.kind === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <WifiOff className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </div>
        )}

        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-xl border border-[#D4E9D8] bg-white px-3 text-xs font-bold text-[#344E3F] hover:bg-[#F3FAF4]"
          >
            পরে করবো
          </button>
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleRecheck()}
            className="leaf-btn-primary flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-bold disabled:opacity-60"
          >
            {checking ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                চেক হচ্ছে...
              </>
            ) : (
              <>
                <RefreshCw className="h-3.5 w-3.5" />
                আবার চেক করুন
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
