import React from 'react';
import { AlertTriangle, LogOut, RefreshCw, X } from 'lucide-react';
import { closeOrRestartMiniApp } from '../lib/telegram.ts';

interface AdLoadTimeoutModalProps {
  open: boolean;
  onClose: () => void;
  onRetry: () => void;
}

export const AdLoadTimeoutModal: React.FC<AdLoadTimeoutModalProps> = ({
  open,
  onClose,
  onRetry,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ad-timeout-title"
    >
      <div className="w-full max-w-sm rounded-3xl border border-[#F5C6C6] bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#FEF2F2] text-[#DC2626] ring-1 ring-[#FECACA]">
              <AlertTriangle className="h-5 w-5" />
            </span>
            <div>
              <h2 id="ad-timeout-title" className="text-sm font-extrabold text-[#7F1D1D]">
                অ্যাড লোড হতে পারেনি
              </h2>
              <p className="text-[11px] font-semibold text-[#B91C1C]">
                ১.৫ মিনিটের বেশি সময় ধরে লোড হচ্ছে
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F8FAFC] text-[#64748B] hover:bg-[#F1F5F9]"
            aria-label="বন্ধ করুন"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3.5 rounded-2xl border border-[#FECACA] bg-[#FFF5F5] p-3.5 text-xs leading-relaxed text-[#7F1D1D]">
          ১.৫ মিনিটের মধ্যে অ্যাড লোড হয়নি। অনুগ্রহ করে <b>অ্যাপস থেকে বের হয়ে আবার নতুন করে ঢুকুন</b>{' '}
          (উপরে ✕ দিয়ে বন্ধ করে বট থেকে আবার “ইনকাম করুন” এ ক্লিক করুন) — তাহলে অ্যাড স্মুথলি চলে আসবে।
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={closeOrRestartMiniApp}
            className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#DC2626] px-4 text-sm font-extrabold text-white shadow-sm hover:bg-[#B91C1C] active:scale-[0.985] transition-all"
          >
            <LogOut className="h-4 w-4" />
            অ্যাপস থেকে বের হোন
          </button>
          <button
            type="button"
            onClick={onRetry}
            className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl border border-[#CBE6D0] bg-[#F4FAF5] px-4 text-xs font-bold text-[#15803D] hover:bg-[#E7F5EA] active:scale-[0.985] transition-all"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            পুনরায় লোড চেষ্টা করুন
          </button>
        </div>
      </div>
    </div>
  );
};
