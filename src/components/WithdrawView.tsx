import React, { useState } from 'react';
import { ArrowUpRight, CheckCircle2, Clock, Wallet } from 'lucide-react';
import {
  MIN_WITHDRAW_BDT,
  MIN_WITHDRAW_REFERRALS,
  STAR_RATE_BDT,
  WITHDRAW_METHODS,
  formatReceiveLabel,
  type UserProfile,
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
  onWithdraw: (method: WithdrawMethodId, amountBdt: number, accountNumber: string) => Promise<void>;
}

const PRESET_AMOUNTS = [250, 500, 1000, 2000];

export const WithdrawView: React.FC<WithdrawViewProps> = ({
  user,
  withdrawals,
  busy,
  isAdmin = false,
  onWithdraw,
}) => {
  const [selectedId, setSelectedId] = useState<WithdrawMethodId>('bkash');
  const [amountInput, setAmountInput] = useState(String(MIN_WITHDRAW_BDT));
  const [accountNumber, setAccountNumber] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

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
    if (!isAdmin && user.referralCount < MIN_WITHDRAW_REFERRALS) {
      setLocalError(
        `Minimum ${MIN_WITHDRAW_REFERRALS} referrals required to withdraw (আপনার রেফার: ${user.referralCount}/${MIN_WITHDRAW_REFERRALS}).`,
      );
      return;
    }
    if (numericAmount > user.balanceBdt) {
      setLocalError('Insufficient balance in your wallet.');
      return;
    }
    if (accountNumber.trim().length < 4) {
      setLocalError(`Please enter a valid ${method.accountLabel}.`);
      return;
    }

    await onWithdraw(method.id, numericAmount, accountNumber.trim());
    setAccountNumber('');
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
        <div className="relative z-10 space-y-1.5 rounded-xl border border-[#CBE4D0] bg-gradient-to-r from-[#F4FBF5] to-[#E6F6EA] px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#0C2316]">
              {isAdmin
                ? `Min Withdraw ৳${MIN_WITHDRAW_BDT} · Admin (No Ref Required)`
                : `Min Withdraw ৳${MIN_WITHDRAW_BDT} · Need ${MIN_WITHDRAW_REFERRALS} Referrals`}
            </span>
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                isAdmin || user.referralCount >= MIN_WITHDRAW_REFERRALS
                  ? 'bg-[#DCFCE7] text-[#15803D]'
                  : 'bg-[#FEF3C7] text-[#B45309]'
              }`}
            >
              {isAdmin ? 'Admin ✓' : `Ref: ${user.referralCount}/${MIN_WITHDRAW_REFERRALS}`}
            </span>
          </div>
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
                        {w.accountNumber}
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
    </div>
  );
};
