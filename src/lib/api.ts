import type { AppBootstrapPayload, TreeBirdState, WithdrawMethodId } from '../../shared/types.ts';
import { getTelegramInitData } from './telegram.ts';

function headers(): HeadersInit {
  const initData = getTelegramInitData();
  return {
    'Content-Type': 'application/json',
    ...(initData ? { 'x-telegram-init-data': initData } : {}),
  };
}

export async function fetchBootstrap(refCode?: string): Promise<AppBootstrapPayload> {
  const query = refCode ? `?ref=${encodeURIComponent(refCode)}` : '';
  const res = await fetch(`/api/bootstrap${query}`, { headers: headers() });
  if (!res.ok) {
    throw new Error('Could not load account data.');
  }
  return (await res.json()) as AppBootstrapPayload;
}

export async function completeTask(
  taskId: string,
  source: 'miniapp' | 'adsgram' = 'miniapp',
): Promise<{ ok: boolean; error?: string; rewardBdt?: number; payload?: AppBootstrapPayload }> {
  const res = await fetch(`/api/tasks/${encodeURIComponent(taskId)}/complete`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ source }),
  });
  return await res.json();
}

export async function submitWithdrawal(
  method: WithdrawMethodId,
  amountBdt: number,
  accountNumber: string,
): Promise<{ ok: boolean; error?: string; payload?: AppBootstrapPayload }> {
  const res = await fetch('/api/withdrawals', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ method, amountBdt, accountNumber }),
  });
  return await res.json();
}

export async function applyReferralCode(
  code: string,
): Promise<{ ok: boolean; error?: string; payload?: AppBootstrapPayload }> {
  const res = await fetch('/api/referrals/apply', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ code }),
  });
  return await res.json();
}

export async function sendTreeAction(
  action: 'water' | 'sunlight' | 'stage',
  stage?: number,
): Promise<{ ok: boolean; payload?: AppBootstrapPayload }> {
  const res = await fetch('/api/tree/action', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ action, stage }),
  });
  return await res.json();
}

export async function hatchBirdEgg(): Promise<{
  ok: boolean;
  error?: string;
  birdState?: TreeBirdState;
}> {
  const res = await fetch('/api/tree/bird/hatch', {
    method: 'POST',
    headers: headers(),
  });
  return await res.json();
}

export async function claimBirdMysteryBox(): Promise<{
  ok: boolean;
  error?: string;
  rewardBdt?: number;
  birdState?: TreeBirdState;
  payload?: AppBootstrapPayload;
}> {
  const res = await fetch('/api/tree/bird/claim', {
    method: 'POST',
    headers: headers(),
  });
  return await res.json();
}

export async function redeemGiftCode(code: string): Promise<{
  ok: boolean;
  error?: string;
  code?: string;
  rewardBdt?: number;
  payload?: AppBootstrapPayload;
}> {
  const res = await fetch('/api/gift-codes/redeem', {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ code }),
  });
  return await res.json();
}

