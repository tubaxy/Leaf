import React, { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Clock, Share2, ShieldCheck, Sparkles, Users, Wallet, X } from 'lucide-react';
import {
  MIN_WITHDRAW_BDT,
  MIN_WITHDRAW_REFERRALS,
  STAR_RATE_BDT,
  WITHDRAW_METHODS,
  formatReceiveLabel,
  maskAccountNumber,
  type AppSettings,
  type UserProfile,
  type WithdrawMethodConfig,
  type WithdrawMethodId,
  type WithdrawalEntry,
} from '../../shared/types.ts';
import { LeafWatermark } from './LeafCardEffects.tsx';
import { PaymentMethodIcon } from './PaymentMethodIcon.tsx';

interface WithdrawViewProps {
  user: UserProfile;
  withdrawals: WithdrawalEntry[];
  busy: boolean;
  isAdmin?: boolean;
  settings?: AppSettings;
  onShareReferral?: () => void;
  onWithdraw: (method: WithdrawMethodId, amountBdt: number, accountNumber: string) => Promise<boolean>;
}

const PRESET_AMOUNTS = [250, 500, 1000, 2000];

export const WithdrawView: React.FC<WithdrawViewProps> = ({
  user,
  withdrawals,
  busy,
  isAdmin = false,
  settings,
  onShareReferral,
  onWithdraw,
}) => {
  const [selectedId, setSelectedId] = useState<WithdrawMethodId>('bkash');
  const [amountInput, setAmountInput] = useState(String(MIN_WITHDRAW_BDT));
  const [accountNumber, setAccountNumber] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [successPopup, setSuccessPopup] = useState<{
    method: WithdrawMethodConfig;
    amountBdt: number;
    receiveLabel: string;
    maskedAccount: string;
  } | null>(null);

  const requiredReferrals = Math.max(
    0,
    Math.min(50, Math.round(settings?.minWithdrawReferrals ?? MIN_WITHDRAW_REFERRALS)),
  );
  const missingReferrals = Math.max(0, requiredReferrals - user.referralCount);
  const referralReady = isAdmin || requiredReferrals === 0 || user.referralCount >= requiredReferrals;
  const referralProgressPct =
    requiredReferrals > 0 ? Math.min(100, Math.round((user.referralCount / requiredReferrals) * 100)) : 100;

  const method = WITHDRAW_METHODS.find((m) => m.id === selectedId) || WITHDRAW_METHODS[0];
  const numericAmount = Number(amountInput) || 0;
  const receivePreview = numericAmount > 0 ? formatReceiveLabel(method.id, numericAmount) : '—';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (numericAmount < method.minBdt) {
      setLocalError(`Minimum withdrawal for ${method.name} is ৳${method.minBdt}.`);
      return;
    }
    if (!isAdmin && requiredReferrals > 0 && user.referralCount < requiredReferrals) {
      setLocalError(
        `উইথড্র করতে কমপক্ষে ${requiredReferrals}টি সফল রেফারেল প্রয়োজন (আপনার রেফার: ${user.referralCount}/${requiredReferrals})।`,
      );
      return;
    }
    if (numericAmount > user.balanceBdt) {
      setLocalError('Insufficient balance in your wallet.');
      return;
    }
    const cleanAccount = accountNumber.trim();
    if (cleanAccount.length < 4) {
      setLocalError(`Please enter a valid ${method.accountLabel}.`);
      return;
    }

    const ok = await onWithdraw(method.id, numericAmount, cleanAccount);
    if (ok) {
      setSuccessPopup({
        method,
        amountBdt: numericAmount,
        receiveLabel: formatReceiveLabel(method.id, numericAmount),
        maskedAccount: maskAccountNumber(cleanAccount),
      });
      setAccountNumber('');
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Left: Request Form */}
      <form
        onSubmit={handleSubmit}
        className="leaf-card relative space-y-5 overflow-hidden p-5 sm:p-6 lg:col-span-7"
      >
        <LeafWatermark className="-right-10 -top-10 h-32 w-32 rotate-[180deg]" opacity={0.055} />

        {/* Gradient Available Balance Strip */}
        <div className="leaf-balance-surface relative z-10 flex items-center justify-between gap-4 p-4 sm:p-5">
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-[#0C2316] sm:text-xl">
              Withdraw Funds
            </h1>
            <p className="mt-0.5 text-xs text-[#506C5B]">
              বিকাশ, নগদ, রকেট, উপায়, Binance বা Stars-এ উত্তোলন
            </p>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[11px] font-medium text-[#506C5B]">Available</div>
            <div className="text-xl font-extrabold text-[#15803D] tabular-nums sm:text-2xl">
              ৳{user.balanceBdt.toFixed(2)}
            </div>
          </div>
        </div>

        {/* 6 Payment Methods */}
        <div className="relative z-10">
          <label className="mb-2.5 block text-xs font-semibold text-[#0C2316]">
            Select Payment Method
          </label>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {WITHDRAW_METHODS.map((m) => {
              const active = m.id === selectedId;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(m.id);
                    if (numericAmount < m.minBdt) setAmountInput(String(m.minBdt));
                    setLocalError(null);
                  }}
                  className={`flex min-h-[68px] flex-col items-start justify-center rounded-xl border p-3 text-left transition-all ${
                    active
                      ? 'border-[#16A34A] bg-gradient-to-br from-[#F0FDF4] to-[#E2F5E7] shadow-[0_6px_16px_-10px_rgba(21,128,61,0.45)]'
                      : 'border-[#D4E9D8] bg-white hover:border-[#A9D5B2]'
                  }`}
                >
                  <div className="flex w-full items-center justify-between gap-2">
                    <PaymentMethodIcon method={m} size="md" />
                    <span className="text-[10px] font-medium text-[#506C5B] tabular-nums">
                      Min ৳{m.minBdt}
                    </span>
                  </div>
                  <div className="mt-2 text-xs font-bold text-[#0C2316]">
                    {m.name}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Amount Input */}
        <div className="relative z-10">
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="withdraw-amount" className="text-xs font-semibold text-[#0C2316]">
              Amount (BDT ৳)
            </label>
            <span className="text-[11px] text-[#506C5B]">{method.rateLabel}</span>
          </div>
          <input
            id="withdraw-amount"
            type="number"
            min={method.minBdt}
            step="1"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            className="min-h-[46px] w-full rounded-xl border border-[#CBE4D0] bg-white px-4 text-base font-bold text-[#0C2316] tabular-nums outline-none transition-colors focus:border-[#16A34A] focus:ring-2 focus:ring-[#16A34A]/15"
            placeholder={`Minimum ৳${method.minBdt}`}
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {PRESET_AMOUNTS.map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => setAmountInput(String(amt))}
                className="min-h-[34px] rounded-lg border border-[#D4E9D8] bg-[#F1FAF3] px-3 text-xs font-semibold text-[#0C2316] hover:bg-[#E2F4E6] transition-colors tabular-nums"
              >
                ৳{amt}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setAmountInput(String(Math.floor(user.balanceBdt)))}
              className="min-h-[34px] rounded-lg border border-[#CBE4D0] bg-[#E5F6E9] px-3 text-xs font-bold text-[#15803D] hover:bg-[#D5EEDC] transition-colors"
            >
              Max
            </button>
          </div>
        </div>

        {/* Account Input */}
        <div className="relative z-10">
          <label htmlFor="withdraw-account" className="mb-1.5 block text-xs font-semibold text-[#0C2316]">
            {method.accountLabel}
          </label>
          <input
            id="withdraw-account"
            type="text"
            value={accountNumber}
            onChange={(e) => setAccountNumber(e.target.value)}
            placeholder={method.placeholder}
            className="min-h-[46px] w-full rounded-xl border border-[#CBE4D0] bg-white px-4 text-sm font-medium text-[#0C2316] outline-none transition-colors focus:border-[#16A34A] focus:ring-2 focus:ring-[#16A34A]/15"
          />
        </div>

        {/* Withdrawal Requirement & Rate Summary */}
        <div
          className={`relative z-10 space-y-2.5 rounded-2xl border px-4 py-3.5 ${
            referralReady
              ? 'border-[#CBE4D0] bg-gradient-to-r from-[#F4FBF5] to-[#E6F6EA]'
              : 'border-[#F5D799] bg-gradient-to-r from-[#FFFDF4] to-[#FEF5DC]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-[#0C2316]">
              {isAdmin ? (
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#15803D]" />
              ) : (
                <Users className={`h-4 w-4 shrink-0 ${referralReady ? 'text-[#15803D]' : 'text-[#B45309]'}`} />
              )}
              <span>
                {isAdmin
                  ? `সর্বনিম্ন উইথড্র ৳${MIN_WITHDRAW_BDT} · সাধারণ ইউজারদের ${requiredReferrals}টি রেফার লাগবে`
                  : requiredReferrals > 0
                    ? `সর্বনিম্ন উইথড্র ৳${MIN_WITHDRAW_BDT} · ${requiredReferrals}টি রেফারেল প্রয়োজন`
                    : `সর্বনিম্ন উইথড্র ৳${MIN_WITHDRAW_BDT}`}
              </span>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-extrabold tabular-nums ${
                referralReady ? 'bg-[#DCFCE7] text-[#15803D]' : 'bg-[#FDE68A] text-[#92400E]'
              }`}
            >
              {isAdmin
                ? 'Admin ✓'
                : requiredReferrals > 0
                  ? `রেফার: ${user.referralCount}/${requiredReferrals}`
                  : 'রেডি ✓'}
            </span>
          </div>

          {!isAdmin && requiredReferrals > 0 && (
            <div className="space-y-2">
              <div className="h-2 w-full overflow-hidden rounded-full bg-white/80 ring-1 ring-black/5">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    referralReady ? 'bg-[#16A34A]' : 'bg-[#D97706]'
                  }`}
                  style={{ width: `${referralProgressPct}%` }}
                />
              </div>
              {missingReferrals > 0 ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-semibold text-[#92400E]">
                    <span>
                      উইথড্র আনলক করতে আরও <b>{missingReferrals}টি</b> সফল রেফারেল করুন।
                    </span>
                    {onShareReferral && (
                      <button
                        type="button"
                        onClick={onShareReferral}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#D97706] px-2.5 py-1 text-[11px] font-bold text-white shadow-xs transition-colors hover:bg-[#B45309]"
                      >
                        <Share2 className="h-3 w-3" />
                        এখনই রেফার করুন
                      </button>
                    )}
                  </div>
                  <p className="text-[10.5px] leading-relaxed text-[#78350F]">
                    ⚠️ <b>শর্ত:</b> ১টি ফোনে শুধু ১টি অ্যাকাউন্ট থাকতে হবে এবং বন্ধুকে বট স্টার্ট করে অবশ্যই <b>অ্যাপ ওপেন</b> করতে হবে — নইলে রেফার কাউন্ট হবে না।
                  </p>
                </div>
              ) : (
                <p className="text-[11px] font-bold text-[#15803D]">
                  রেফারেল শর্ত পূরণ হয়েছে ✓ — আপনি এখন উইথড্র করতে পারবেন।
                </p>
              )}
            </div>
          )}

          {method.id === 'binance' && (
            <div className="flex items-center justify-between border-t border-[#D2E8D6] pt-1.5 text-[11px] font-medium text-[#B45309] tabular-nums">
              <span>Estimated USDT</span>
              <span className="font-bold">{receivePreview}</span>
            </div>
          )}
          {method.id === 'telegram_stars' && (
            <div className="flex items-center justify-between border-t border-[#D2E8D6] pt-1.5 text-[11px] font-medium text-[#0369A1] tabular-nums">
              <span>দাম: প্রতি ১ Star = ৳{STAR_RATE_BDT.toFixed(2)}</span>
              <span className="font-bold">
                ৳{numericAmount > 0 ? numericAmount : MIN_WITHDRAW_BDT} ={' '}
                {Math.floor((numericAmount > 0 ? numericAmount : MIN_WITHDRAW_BDT) / STAR_RATE_BDT)}{' '}
                ★
              </span>
            </div>
          )}
        </div>

        {localError && (
          <div className="relative z-10 rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#B91C1C]">
            {localError}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="leaf-btn-primary relative z-10 flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-5 text-sm font-semibold disabled:opacity-60"
        >
          <ArrowUpRight className="h-4 w-4" />
          {busy ? 'Submitting Request...' : `Withdraw via ${method.name}`}
        </button>
      </form>

      {/* Right: History */}
      <section className="leaf-card relative overflow-hidden p-5 sm:p-6 lg:col-span-5">
        <LeafWatermark className="-right-6 -bottom-8 h-28 w-28" opacity={0.07} />
        <div className="relative z-10 flex items-center gap-2.5 border-b border-[#DCECE0] pb-4">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#0D9488] to-[#0F766E] text-white">
            <Wallet className="h-3.5 w-3.5" strokeWidth={2.1} />
          </span>
          <h2 className="text-base font-bold text-[#0C2316]">Withdrawal History</h2>
        </div>

        {withdrawals.length === 0 ? (
          <div className="relative z-10 py-12 text-center">
            <p className="text-sm font-semibold text-[#0C2316]">No withdrawals yet</p>
            <p className="mt-1 text-xs text-[#506C5B]">Your payout requests will appear here.</p>
          </div>
        ) : (
          <div className="relative z-10 mt-2 divide-y divide-[#E4F1E7]">
            {withdrawals.map((w) => {
              const cfg = WITHDRAW_METHODS.find((m) => m.id === w.method);
              const dateLabel = new Date(w.createdAt).toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric',
              });
              return (
                <div key={w.id} className="flex items-center justify-between gap-3 py-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    {cfg && <PaymentMethodIcon method={cfg} size="sm" />}
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#0C2316]">
                        {cfg?.name || w.method} · {w.receiveLabel}
                      </div>
                      <div className="mt-0.5 truncate text-xs text-[#506C5B] tabular-nums">
                        {maskAccountNumber(w.accountNumber)}
                        <span className="mx-1.5" aria-hidden="true">·</span>
                        {dateLabel}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 text-xs font-semibold">
                    {w.status === 'paid' || w.status === 'approved' ? (
                      <span className="flex items-center gap-1 text-[#15803D]">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Paid
                      </span>
                    ) : w.status === 'rejected' ? (
                      <span className="text-[#B91C1C]">Rejected</span>
                    ) : (
                      <span className="flex items-center gap-1 text-[#B45309]">
                        <Clock className="h-3.5 w-3.5" />
                        Pending
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Withdrawal Submit Success Modal (Masked Account Number) */}
      {successPopup && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="relative w-full max-w-sm overflow-hidden rounded-3xl border border-[#BCE2C5] bg-white p-5 shadow-2xl">
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setSuccessPopup(null)}
                className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F4FAF5] text-[#506C5B] hover:text-[#0C2316]"
                aria-label="বন্ধ করুন"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#16A34A] to-[#0D9488] text-white shadow-[0_12px_26px_-8px_rgba(21,128,61,0.55)]">
              <CheckCircle2 className="h-8 w-8" strokeWidth={2.2} />
            </div>

            <div className="mt-3 text-center">
              <div className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#15803D]">
                <Sparkles className="h-3.5 w-3.5" />
                <span>Leaf | তরু পেআউট</span>
              </div>
              <h2 className="mt-1 text-lg font-extrabold text-[#0C2316]">
                উইথড্র রিকোয়েস্ট সফল!
              </h2>
              <p className="mt-0.5 text-xs text-[#506C5B]">
                আপনার রিকোয়েস্টটি সফলভাবে সাবমিট হয়েছে।
              </p>
            </div>

            <div className="mt-4 space-y-2.5 rounded-2xl border border-[#CBE6D0] bg-[#F4FAF5] p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#506C5B]">পেমেন্ট মাধ্যম</span>
                <span className="flex items-center gap-1.5 font-extrabold text-[#0C2316]">
                  <PaymentMethodIcon method={successPopup.method} size="sm" />
                  {successPopup.method.nameBn}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#506C5B]">টাকার পরিমাণ</span>
                <span className="font-extrabold text-[#15803D] tabular-nums">
                  ৳{successPopup.amountBdt.toFixed(2)}
                  {(successPopup.method.id === 'binance' ||
                    successPopup.method.id === 'telegram_stars') &&
                    ` (${successPopup.receiveLabel})`}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[#506C5B]">অ্যাকাউন্ট / নম্বর</span>
                <span className="rounded-lg bg-white px-2 py-0.5 font-mono font-bold text-[#0C2316] ring-1 ring-[#D4E9D8]">
                  {successPopup.maskedAccount}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 border-t border-[#DCECE0] pt-2">
                <span className="font-medium text-[#506C5B]">স্ট্যাটাস</span>
                <span className="flex items-center gap-1 font-bold text-[#B45309]">
                  <Clock className="h-3.5 w-3.5" />
                  যাচাই চলমান (Pending)
                </span>
              </div>
            </div>

            <p className="mt-3 text-center text-[11px] leading-relaxed text-[#506C5B]">
              যাচাই শেষে পেমেন্ট পাঠানো হলে আপনার <b>@leaftaru_bot</b> চ্যাটেও কনফার্মেশন SMS পাবেন।
            </p>

            <button
              type="button"
              onClick={() => setSuccessPopup(null)}
              className="leaf-btn-primary mt-4 w-full rounded-xl py-2.5 text-sm font-extrabold"
            >
              ঠিক আছে
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
