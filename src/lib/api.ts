import type { AppBootstrapPayload, TreeBirdState, WithdrawMethodId } from '../../shared/types.ts';
import { getTelegramInitData } from './telegram.ts';

const BROWSER_DID_KEY = 'leaf_browser_did';
const BROWSER_OWNER_KEY = 'leaf_owner_tg';

function readCookieValue(name: string): string {
  try {
    const prefix = `${name}=`;
    for (const part of document.cookie.split(';')) {
      const trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
  } catch {
    // Cookie read blocked
  }
  return '';
}

function writePersistentCookie(name: string, value: string): void {
  try {
    const isHttps = window.location.protocol === 'https:';
    const sameSite = isHttps ? 'SameSite=None; Secure' : 'SameSite=Lax';
    document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=31536000; ${sameSite}`;
  } catch {
    // Cookie write blocked
  }
}

function readBrowserDeviceGuard(): { deviceToken: string; ownerId: string } {
  let token = readCookieValue(BROWSER_DID_KEY);
  let owner = readCookieValue(BROWSER_OWNER_KEY);
  try {
    if (!token) token = localStorage.getItem(BROWSER_DID_KEY) || '';
    if (!owner) owner = localStorage.getItem(BROWSER_OWNER_KEY) || '';
    if (token) {
      writePersistentCookie(BROWSER_DID_KEY, token);
      localStorage.setItem(BROWSER_DID_KEY, token);
    }
    if (owner) {
      writePersistentCookie(BROWSER_OWNER_KEY, owner);
      localStorage.setItem(BROWSER_OWNER_KEY, owner);
    }
  } catch {
    // localStorage unavailable
  }
  return { deviceToken: token, ownerId: owner };
}

const EXEMPT_DEVICE_OWNER_IDS = new Set(['8779204998', '9258214326']);

function saveBrowserDeviceGuard(deviceToken?: string, ownerTelegramId?: number | null): void {
  const existing = readBrowserDeviceGuard();
  const finalToken = deviceToken || existing.deviceToken;
  const existingOwner = EXEMPT_DEVICE_OWNER_IDS.has(existing.ownerId) ? '' : existing.ownerId;
  const incomingOwner =
    ownerTelegramId && ownerTelegramId > 0 && !EXEMPT_DEVICE_OWNER_IDS.has(String(ownerTelegramId))
      ? String(ownerTelegramId)
      : '';
  const finalOwner = existingOwner || incomingOwner;
  try {
    if (EXEMPT_DEVICE_OWNER_IDS.has(existing.ownerId)) {
      localStorage.removeItem(BROWSER_OWNER_KEY);
      document.cookie = `${BROWSER_OWNER_KEY}=; Path=/; Max-Age=0`;
    }
    if (finalToken) {
      writePersistentCookie(BROWSER_DID_KEY, finalToken);
      localStorage.setItem(BROWSER_DID_KEY, finalToken);
    }
    if (finalOwner) {
      writePersistentCookie(BROWSER_OWNER_KEY, finalOwner);
      localStorage.setItem(BROWSER_OWNER_KEY, finalOwner);
    }
  } catch {
    // Ignore storage errors
  }
}

function headers(includeDeviceGuard = false): HeadersInit {
  const initData = getTelegramInitData();
  const guard = includeDeviceGuard ? readBrowserDeviceGuard() : null;
  return {
    'Content-Type': 'application/json',
    ...(initData ? { 'x-telegram-init-data': initData } : {}),
    ...(guard?.deviceToken ? { 'x-device-token': guard.deviceToken } : {}),
    ...(guard?.ownerId ? { 'x-device-owner-id': guard.ownerId } : {}),
  };
}

export async function fetchBootstrap(refCode?: string): Promise<AppBootstrapPayload> {
  const query = refCode ? `?ref=${encodeURIComponent(refCode)}` : '';
  const res = await fetch(`/api/bootstrap${query}`, {
    headers: headers(true),
    credentials: 'include',
  });
  if (!res.ok) {
    throw new Error('Could not load account data.');
  }
  const payload = (await res.json()) as AppBootstrapPayload;
  saveBrowserDeviceGuard(payload.deviceToken, payload.deviceOwnerTelegramId);
  return payload;
}

export async function completeTask(
  taskId: string,
  source: 'miniapp' | 'adsgram' | 'cleanads' = 'miniapp',
): Promise<{
  ok: boolean;
  error?: string;
  rewardBdt?: number;
  s2sPending?: boolean;
  payload?: AppBootstrapPayload;
}> {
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
    headers: headers(true),
    credentials: 'include',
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

