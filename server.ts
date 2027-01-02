import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  DEFAULT_CHANNEL_URL,
  MINI_APP_CTA_TEXT,
  adminAddUserBalance,
  adminCreateGiftCode,
  adminDeleteGiftCode,
  adminProcessWithdrawal,
  adminSearchWithdrawalsByUid,
  adminSetUserBan,
  adminToggleGiftCode,
  applyReferralCodeForUser,
  buildStartReplyMarkup,
  buildStartWelcomeText,
  claimBirdMysteryBoxForUser,
  completeTaskForUser,
  createWithdrawalForUser,
  ensureUserAndBootstrap,
  getAdminOverview,
  getAdminUserAudit,
  getBroadcastJobStatus,
  getPendingWithdrawalBroadcastCount,
  hatchBirdEggForUser,
  isSupabaseConfigured,
  listAdminGiftCodes,
  markCleanAdsImpressionSeen,
  performTreeAction,
  postWithdrawalToPaymentGroup,
  redeemGiftCodeForUser,
  saveAppSettings,
  savePendingReferral,
  testPaymentGroupPost,
  triggerAdminBroadcast,
} from './server/db.ts';
import {
  generateSimulatedWithdrawalPost,
  startAutoPaymentPoster,
} from './server/autoPaymentPoster.ts';
import type { WithdrawMethodId } from './shared/types.ts';

const PORT = Number(process.env.PORT || 3000);
const DEFAULT_PREVIEW_TELEGRAM_ID = 0;
const ADMIN_COOKIE_NAME = 'leaf_admin_session';
const DEVICE_COOKIE_NAME = 'leaf_device_id';
const ADMIN_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const DEVICE_COOKIE_TTL_SEC = 365 * 24 * 60 * 60;
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

const DEFAULT_ADMIN_TELEGRAM_IDS = '7760352532,7360769822';
const adminLoginFailures = new Map<string, { count: number; resetAt: number }>();

function getAdminTelegramIds(): Set<number> {
  const raw = process.env.ADMIN_TELEGRAM_IDS?.trim() || DEFAULT_ADMIN_TELEGRAM_IDS;
  const ids = new Set<number>();
  for (const part of raw.split(',')) {
    const n = Number(part.trim());
    if (Number.isSafeInteger(n) && n > 0) ids.add(n);
  }
  return ids;
}

function getAdminSessionSecret(): Buffer {
  const seed =
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.ADMIN_PASSWORD?.trim() ||
    process.env.TELEGRAM_BOT_TOKEN?.trim() ||
    EPHEMERAL_SESSION_SECRET;
  return crypto.createHash('sha256').update(`leaf-admin:${seed}`).digest();
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function signAdminSessionToken(subject: string): string {
  const payload = Buffer.from(
    JSON.stringify({ sub: subject, exp: Date.now() + ADMIN_SESSION_TTL_MS }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getAdminSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminSessionToken(token: string): boolean {
  if (!token || !token.includes('.')) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, providedSig] = parts;
  if (!payload || !providedSig) return false;
  const expectedSig = crypto
    .createHmac('sha256', getAdminSessionSecret())
    .update(payload)
    .digest('base64url');
  if (!timingSafeStringEqual(providedSig, expectedSig)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      exp?: number;
    };
    return typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function parseCookies(headerValue: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headerValue) return out;
  for (const part of headerValue.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function getClientIp(req: Request): string {
  return String(req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function isAdminLoginRateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = adminLoginFailures.get(ip);
  if (!entry) return false;
  if (now > entry.resetAt) {
    adminLoginFailures.delete(ip);
    return false;
  }
  return entry.count >= 10;
}

function recordAdminLoginFailure(ip: string) {
  const now = Date.now();
  if (adminLoginFailures.size > 5000) {
    for (const [k, v] of adminLoginFailures.entries()) {
      if (now > v.resetAt) adminLoginFailures.delete(k);
    }
  }
  const existing = adminLoginFailures.get(ip);
  if (!existing || now > existing.resetAt) {
    adminLoginFailures.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
  } else {
    existing.count += 1;
  }
}

function clearAdminLoginFailures(ip: string) {
  adminLoginFailures.delete(ip);
}

function isSafeEntityId(id: string): boolean {
  return id.length > 0 && id.length <= 64 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function isTrustedAdminMutationRequest(req: Request, usedCookieAuth: boolean): boolean {
  if (!usedCookieAuth) return true;
  if (req.headers['x-requested-with'] === 'LeafAdmin') return true;
  const origin = String(req.headers.origin || '');
  if (!origin) return false;
  try {
    const originHost = new URL(origin).host;
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim();
    return Boolean(expectedHost && originHost === expectedHost);
  } catch {
    return false;
  }
}

interface ParsedTelegramUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
  photo_url?: string;
}

/**
 * Cryptographically verifies Telegram WebApp initData using HMAC-SHA256
 * when TELEGRAM_BOT_TOKEN is configured.
 */
function verifyAndExtractTelegramInitData(initData: string): {
  user: ParsedTelegramUser | null;
  startParam?: string;
  verified: boolean;
  cryptographicallyVerified: boolean;
} {
  if (!initData) return { user: null, verified: false, cryptographicallyVerified: false };
  const params = new URLSearchParams(initData);
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();

  let verified = false;
  if (botToken && params.has('hash')) {
    const hash = params.get('hash')!;
    const pairs: string[] = [];
    params.forEach((value, key) => {
      if (key !== 'hash') pairs.push(`${key}=${value}`);
    });
    pairs.sort();
    const dataCheckString = pairs.join('\n');
    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
    const computedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
    const validHex = /^[0-9a-f]+$/i.test(hash) && hash.length === computedHash.length;
    verified =
      validHex &&
      crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(computedHash, 'hex'));
    if (!verified) {
      return { user: null, verified: false, cryptographicallyVerified: false };
    }
  }

  let user: ParsedTelegramUser | null = null;
  const userJson = params.get('user');
  if (userJson) {
    try {
      const parsed = JSON.parse(userJson) as ParsedTelegramUser;
      if (typeof parsed.id === 'number' && Number.isFinite(parsed.id)) {
        user = parsed;
      }
    } catch {
      user = null;
    }
  }

  return {
    user,
    startParam: params.get('start_param') || undefined,
    verified: verified || !botToken,
    cryptographicallyVerified: Boolean(verified && botToken),
  };
}

function resolveRequestIdentity(req: Request) {
  const initData = String(req.headers['x-telegram-init-data'] || '');
  const extracted = verifyAndExtractTelegramInitData(initData);

  if (extracted.user && extracted.verified) {
    const queryRef = typeof req.query.ref === 'string' ? req.query.ref.trim() : undefined;
    const rawRef = extracted.startParam || queryRef;
    const refCode = rawRef ? rawRef.replace(/^ref_/i, '').trim() || undefined : undefined;
    const safeAvatarUrl =
      typeof extracted.user.photo_url === 'string' && extracted.user.photo_url.startsWith('https://')
        ? extracted.user.photo_url.slice(0, 512)
        : undefined;
    return {
      telegramId: extracted.user.id,
      username: extracted.user.username,
      firstName: extracted.user.first_name,
      lastName: extracted.user.last_name,
      avatarUrl: safeAvatarUrl,
      referralCode: refCode,
    };
  }

  // Neutral fallback when opened outside Telegram WebApp
  const queryRef = typeof req.query.ref === 'string' ? req.query.ref : undefined;
  return {
    telegramId: DEFAULT_PREVIEW_TELEGRAM_ID,
    username: 'guest',
    firstName: 'Guest',
    lastName: '',
    referralCode: queryRef,
  };
}

function resolveAdminAccess(req: Request): {
  authorized: boolean;
  mode: 'telegram' | 'password' | null;
  telegramId?: number;
  usedCookie: boolean;
} {
  // 1) Check in-memory Bearer session token
  const authHeader = String(req.headers.authorization || '');
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (verifyAdminSessionToken(bearer)) {
      return { authorized: true, mode: 'password', usedCookie: false };
    }
  }

  // 2) Check HttpOnly session cookie
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[ADMIN_COOKIE_NAME];
  if (cookieToken && verifyAdminSessionToken(cookieToken)) {
    return { authorized: true, mode: 'password', usedCookie: true };
  }

  // 3) Check strictly verified Telegram initData against Admin ID allow-list
  const initData = String(req.headers['x-telegram-init-data'] || '');
  if (initData) {
    const extracted = verifyAndExtractTelegramInitData(initData);
    if (
      extracted.cryptographicallyVerified &&
      extracted.user &&
      getAdminTelegramIds().has(extracted.user.id)
    ) {
      return {
        authorized: true,
        mode: 'telegram',
        telegramId: extracted.user.id,
        usedCookie: false,
      };
    }
  }

  return { authorized: false, mode: null, usedCookie: false };
}

function setAdminSessionCookie(res: Response, token: string, req: Request) {
  const isSecure =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';
  const maxAge = Math.floor(ADMIN_SESSION_TTL_MS / 1000);
  const parts = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAge}`,
  ];
  if (isSecure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearAdminSessionCookie(res: Response, req: Request) {
  const isSecure =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';
  const parts = [`${ADMIN_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isSecure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function setBrowserDeviceCookie(res: Response, token: string, req: Request) {
  const isSecure =
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https' ||
    process.env.NODE_ENV === 'production';
  const parts = [
    `${DEVICE_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${DEVICE_COOKIE_TTL_SEC}`,
  ];
  if (isSecure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function resolveBrowserDeviceHeaders(req: Request) {
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[DEVICE_COOKIE_NAME];
  const headerToken = String(req.headers['x-device-token'] || '').trim();
  const rawOwnerId = Number(req.headers['x-device-owner-id'] || 0);
  return {
    deviceToken: cookieToken || headerToken || undefined,
    claimedDeviceOwnerId:
      Number.isSafeInteger(rawOwnerId) && rawOwnerId > 0 ? rawOwnerId : undefined,
  };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/bootstrap', async (req: Request, res: Response) => {
    try {
      const identity = resolveRequestIdentity(req);
      const deviceCtx = resolveBrowserDeviceHeaders(req);
      const initData = String(req.headers['x-telegram-init-data'] || '');
      const extracted = verifyAndExtractTelegramInitData(initData);
      const isAdmin = Boolean(
        extracted.cryptographicallyVerified &&
          extracted.user &&
          getAdminTelegramIds().has(extracted.user.id),
      );
      const payload = await ensureUserAndBootstrap({
        ...identity,
        ...deviceCtx,
      });
      if (payload.deviceToken) {
        setBrowserDeviceCookie(res, payload.deviceToken, req);
      }
      res.json({ ...payload, isAdmin });
    } catch (err) {
      console.error('Bootstrap error:', err);
      res.status(500).json({ error: 'Failed to load account data.' });
    }
  });

  app.post('/api/tasks/:taskId/complete', async (req: Request, res: Response) => {
    try {
      const identity = resolveRequestIdentity(req);
      const taskId = String(req.params.taskId || '').trim();
      if (!taskId || taskId.length > 64) {
        res.status(400).json({ error: 'Invalid task identifier.' });
        return;
      }
      const rawSource = req.body?.source;
      const source =
        rawSource === 'adsgram'
          ? 'adsgram'
          : rawSource === 'cleanads'
            ? 'cleanads'
            : 'miniapp';
      // When CleanAds S2S callback secret is configured, rewards are granted strictly
      // via the verified GET /api/cleanads/callback webhook to prevent double-crediting.
      if (source === 'cleanads' && process.env.CLEANADS_CALLBACK_SECRET?.trim()) {
        const payload = await ensureUserAndBootstrap({ telegramId: identity.telegramId });
        res.json({ ok: true, s2sPending: true, payload });
        return;
      }
      const result = await completeTaskForUser(identity.telegramId, taskId, source);
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Task complete error:', err);
      res.status(500).json({ error: 'Unable to complete task right now.' });
    }
  });

  app.post('/api/withdrawals', async (req: Request, res: Response) => {
    try {
      const identity = resolveRequestIdentity(req);
      const initData = String(req.headers['x-telegram-init-data'] || '');
      const extracted = verifyAndExtractTelegramInitData(initData);
      const isAdmin = Boolean(
        extracted.cryptographicallyVerified &&
          extracted.user &&
          getAdminTelegramIds().has(extracted.user.id),
      );
      const method = String(req.body?.method || '') as WithdrawMethodId;
      const amountBdt = Number(req.body?.amountBdt);
      const accountNumber = String(req.body?.accountNumber || '');

      const result = await createWithdrawalForUser(
        identity.telegramId,
        method,
        amountBdt,
        accountNumber,
        isAdmin,
      );
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Withdrawal error:', err);
      res.status(500).json({ error: 'Unable to submit withdrawal request.' });
    }
  });

  app.post('/api/referrals/apply', async (req: Request, res: Response) => {
    try {
      const identity = resolveRequestIdentity(req);
      const deviceCtx = resolveBrowserDeviceHeaders(req);
      const code = String(req.body?.code || '');
      const result = await applyReferralCodeForUser(
        identity.telegramId,
        code,
        deviceCtx.deviceToken,
        deviceCtx.claimedDeviceOwnerId,
      );
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Referral apply error:', err);
      res.status(500).json({ error: 'Unable to apply referral code.' });
    }
  });

  app.post('/api/tree/action', async (req: Request, res: Response) => {
    try {
      const identity = resolveRequestIdentity(req);
      const action = req.body?.action;
      if (action !== 'water' && action !== 'sunlight' && action !== 'stage') {
        res.status(400).json({ error: 'Invalid tree action.' });
        return;
      }
      const stage = typeof req.body?.stage === 'number' ? req.body.stage : undefined;
      const result = await performTreeAction(identity.telegramId, action, stage);
      if (!result.ok) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Tree action error:', err);
      res.status(500).json({ error: 'Unable to update tree preview.' });
    }
  });

  app.post('/api/tree/bird/hatch', async (req: Request, res: Response) => {
    try {
      const identity = resolveRequestIdentity(req);
      const result = await hatchBirdEggForUser(identity.telegramId);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Bird egg hatch error:', err);
      res.status(500).json({ error: 'ডিম ফোটানো যায়নি।' });
    }
  });

  app.post('/api/tree/bird/claim', async (req: Request, res: Response) => {
    try {
      const identity = resolveRequestIdentity(req);
      const result = await claimBirdMysteryBoxForUser(identity.telegramId);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Mystery box claim error:', err);
      res.status(500).json({ error: 'মিস্ট্রি বক্স খোলা যায়নি।' });
    }
  });

  app.post('/api/gift-codes/redeem', async (req: Request, res: Response) => {
    try {
      const identity = resolveRequestIdentity(req);
      const result = await redeemGiftCodeForUser(identity.telegramId, req.body?.code);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Gift code redeem error:', err);
      res.status(500).json({ ok: false, error: 'গিফট কোড ব্যবহার করা যায়নি।' });
    }
  });

  // Adsgram Server-to-Server (S2S) reward verification callback
  app.get('/api/adsgram/callback', async (req: Request, res: Response) => {
    try {
      const secret = process.env.ADSGRAM_SECRET?.trim();
      if (!secret) {
        res.status(503).json({ error: 'S2S callback is not configured.' });
        return;
      }
      const provided = String(req.query.secret || '');
      const secretBuf = Buffer.from(secret);
      const providedBuf = Buffer.from(provided);
      if (secretBuf.length !== providedBuf.length || !crypto.timingSafeEqual(secretBuf, providedBuf)) {
        res.status(403).json({ error: 'Forbidden' });
        return;
      }
      const userid = Number(req.query.userid);
      const taskId = String(req.query.taskId || 'adsgram-reward-1').trim();
      if (!Number.isFinite(userid) || userid <= 0 || !taskId || taskId.length > 64) {
        res.status(400).json({ error: 'Invalid callback parameters.' });
        return;
      }
      const result = await completeTaskForUser(userid, taskId, 'adsgram_s2s');
      res.json({ ok: result.ok });
    } catch (err) {
      console.error('Adsgram S2S error:', err);
      res.status(500).json({ error: 'Callback error' });
    }
  });

  // CleanAds Server-to-Server (S2S) rewarded ad verification callback
  // Format: GET /api/cleanads/callback?imp_id=...&placement_id=...&user_id=...&ts=...&sig=...
  app.get('/api/cleanads/callback', async (req: Request, res: Response) => {
    try {
      const secret = process.env.CLEANADS_CALLBACK_SECRET?.trim();
      if (!secret) {
        res.status(503).send('S2S callback is not configured.');
        return;
      }

      const impId = typeof req.query.imp_id === 'string' ? req.query.imp_id.trim() : '';
      const placementId =
        typeof req.query.placement_id === 'string' ? req.query.placement_id.trim() : '';
      const userIdRaw = typeof req.query.user_id === 'string' ? req.query.user_id.trim() : '';
      const tsRaw = typeof req.query.ts === 'string' ? req.query.ts.trim() : '';
      const sig = typeof req.query.sig === 'string' ? req.query.sig.trim().toLowerCase() : '';

      if (!impId || !tsRaw || !sig) {
        res.status(400).send('missing params');
        return;
      }
      if (!/^[a-zA-Z0-9_-]{3,128}$/.test(impId) || !/^[0-9a-f]{64}$/.test(sig)) {
        res.status(400).send('invalid params');
        return;
      }

      const expectedPlacement = process.env.CLEANADS_PLACEMENT_ID?.trim();
      if (expectedPlacement && placementId && placementId !== expectedPlacement) {
        res.status(403).send('placement mismatch');
        return;
      }

      const expectedSig = crypto
        .createHmac('sha256', secret)
        .update(`${impId}:${userIdRaw}:${tsRaw}`)
        .digest('hex');

      const expectedBuf = Buffer.from(expectedSig, 'utf8');
      const providedBuf = Buffer.from(sig, 'utf8');
      if (expectedBuf.length !== providedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
        res.status(403).send('bad signature');
        return;
      }

      const tsSec = Number(tsRaw);
      if (!Number.isFinite(tsSec) || Math.abs(Date.now() / 1000 - tsSec) > 3600) {
        res.status(403).send('stale');
        return;
      }

      const userid = Number(userIdRaw);
      if (!Number.isSafeInteger(userid) || userid <= 0) {
        res.status(400).send('invalid user_id');
        return;
      }

      if (!markCleanAdsImpressionSeen(impId)) {
        res.status(200).send('ok');
        return;
      }

      const result = await completeTaskForUser(userid, 'adsgram-reward-1', 'cleanads_s2s');
      if (!result.ok) {
        console.warn('[CleanAds S2S] Reward not credited:', result.error);
      }
      res.status(200).send('ok');
    } catch (err) {
      console.error('CleanAds S2S error:', err);
      res.status(500).send('Callback error');
    }
  });

  // Optional Telegram Bot Webhook endpoint for VPS
  app.post('/api/bot/webhook', async (req: Request, res: Response) => {
    try {
      const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
      const miniAppUrl = process.env.APP_URL?.trim() || 'https://taskwallet.online';
      const update = req.body;
      const message = update?.message;

      if (botToken && message?.chat?.id && typeof message?.text === 'string') {
        const text = message.text.trim();
        const cmd = text.split(/\s+/)[0].toLowerCase();
        const from = message.from;
        if (cmd === '/id' || cmd === '/chatid' || cmd.startsWith('/id@') || cmd.startsWith('/chatid@')) {
          await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: message.chat.id,
              text: `🆔 Chat ID: ${message.chat.id}${from?.id ? `\n👤 User ID: ${from.id}` : ''}`,
            }),
          });
        } else if (text.startsWith('/start') && from) {
          const parts = text.split(/\s+/);
          const rawStartArg = (parts[1] || '').trim();
          const normalizedRefArg = rawStartArg
            ? rawStartArg.replace(/^ref_/i, '').trim()
            : '';
          const refParam =
            normalizedRefArg && /^[a-zA-Z0-9_-]{3,32}$/.test(normalizedRefArg)
              ? normalizedRefArg
              : undefined;
          if (refParam) {
            savePendingReferral(from.id, refParam);
          }
          const data = await ensureUserAndBootstrap({
            telegramId: from.id,
            username: from.username,
            firstName: from.first_name,
            lastName: from.last_name,
            skipDeviceCheck: true,
          });
          const channelUrl = data.settings?.channelUrl || DEFAULT_CHANNEL_URL;
          const launchUrl = refParam
            ? `${miniAppUrl}${miniAppUrl.includes('?') ? '&' : '?'}ref=${encodeURIComponent(refParam)}`
            : miniAppUrl;
          const inviteLink = `https://t.me/${data.botUsername}?start=ref_${data.user.referralCode}`;

          await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: message.chat.id,
              parse_mode: 'HTML',
              disable_web_page_preview: true,
              text: buildStartWelcomeText({
                firstName: from.first_name,
                balanceBdt: data.user.balanceBdt,
                channelUrl,
                hasPendingReferral: Boolean(refParam && !data.user.referredBy),
              }),
              reply_markup: buildStartReplyMarkup({
                launchUrl,
                channelUrl,
                inviteLink,
              }),
            }),
          });
        }
      }
      res.json({ ok: true });
    } catch (err) {
      console.error('Bot webhook error:', err);
      res.json({ ok: true });
    }
  });

  // =====================================================================
  // Admin Panel API Routes (/api/admin/*)
  // =====================================================================

  app.get('/api/admin/session', (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    const passwordConfigured = Boolean(process.env.ADMIN_PASSWORD?.trim());
    res.json({
      authenticated: access.authorized,
      mode: access.mode,
      telegramId: access.telegramId ?? null,
      passwordConfigured,
    });
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    const ip = getClientIp(req);
    if (isAdminLoginRateLimited(ip)) {
      res.status(429).json({
        ok: false,
        error: 'Too many failed attempts. Please wait 15 minutes and try again.',
      });
      return;
    }

    const configuredPassword = process.env.ADMIN_PASSWORD?.trim();
    if (!configuredPassword) {
      res.status(503).json({
        ok: false,
        error: 'ADMIN_PASSWORD is not configured on the server yet.',
      });
      return;
    }

    const providedPassword = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!providedPassword || !timingSafeStringEqual(providedPassword, configuredPassword)) {
      recordAdminLoginFailure(ip);
      res.status(401).json({ ok: false, error: 'Incorrect admin password.' });
      return;
    }

    clearAdminLoginFailures(ip);
    const token = signAdminSessionToken('password-admin');
    setAdminSessionCookie(res, token, req);
    res.json({ ok: true, token });
  });

  app.post('/api/admin/logout', (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (access.usedCookie && !isTrustedAdminMutationRequest(req, true)) {
      res.status(403).json({ ok: false, error: 'Forbidden request origin.' });
      return;
    }
    clearAdminSessionCookie(res, req);
    res.json({ ok: true });
  });

  app.get('/api/admin/overview', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ error: 'Admin authentication required.' });
      return;
    }
    try {
      const rawQ = typeof req.query.q === 'string' ? req.query.q.slice(0, 24) : '';
      const overview = await getAdminOverview(rawQ);
      res.json(overview);
    } catch (err) {
      console.error('Admin overview error:', err);
      res.status(500).json({ error: 'Failed to load admin dashboard data.' });
    }
  });

  app.get('/api/admin/user-audit', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    try {
      const uid = typeof req.query.uid === 'string' ? req.query.uid.slice(0, 64) : '';
      const result = await getAdminUserAudit(uid);
      if (!result.ok) {
        res.status(404).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Admin user audit error:', err);
      res.status(500).json({ ok: false, error: 'Failed to load user audit data.' });
    }
  });

  app.post('/api/admin/users/:userId/balance', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    if (!isTrustedAdminMutationRequest(req, access.usedCookie)) {
      res.status(403).json({ ok: false, error: 'Forbidden request origin.' });
      return;
    }
    const userId = String(req.params.userId || '').trim();
    if (!isSafeEntityId(userId)) {
      res.status(400).json({ ok: false, error: 'Invalid user ID.' });
      return;
    }
    const amountBdt = Number(req.body?.amountBdt);
    if (!Number.isFinite(amountBdt) || amountBdt <= 0 || amountBdt > 100000) {
      res.status(400).json({ ok: false, error: 'Enter a valid amount between ৳1 and ৳100,000.' });
      return;
    }
    try {
      const result = await adminAddUserBalance(userId, amountBdt);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Admin balance error:', err);
      res.status(500).json({ ok: false, error: 'Unable to update user balance.' });
    }
  });

  app.post('/api/admin/users/:userId/ban', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    if (!isTrustedAdminMutationRequest(req, access.usedCookie)) {
      res.status(403).json({ ok: false, error: 'Forbidden request origin.' });
      return;
    }
    const userId = String(req.params.userId || '').trim();
    if (!isSafeEntityId(userId)) {
      res.status(400).json({ ok: false, error: 'Invalid user ID.' });
      return;
    }
    if (typeof req.body?.banned !== 'boolean') {
      res.status(400).json({ ok: false, error: 'Invalid ban flag.' });
      return;
    }
    try {
      const result = await adminSetUserBan(userId, req.body.banned);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Admin ban error:', err);
      res.status(500).json({ ok: false, error: 'Unable to update ban status.' });
    }
  });

  app.get('/api/admin/withdrawals/search', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    const rawUid = String(req.query.uid || '').trim();
    if (!/^\d{3,16}$/.test(rawUid)) {
      res.status(400).json({ ok: false, error: 'Enter a valid numeric Telegram UID.' });
      return;
    }
    const uid = Number(rawUid);
    if (!Number.isSafeInteger(uid) || uid <= 0) {
      res.status(400).json({ ok: false, error: 'Enter a valid numeric Telegram UID.' });
      return;
    }
    try {
      const result = await adminSearchWithdrawalsByUid(uid);
      if (!result.ok) {
        res.status(404).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Admin withdrawal UID search error:', err);
      res.status(500).json({ ok: false, error: 'Unable to search withdrawals.' });
    }
  });

  app.post('/api/admin/withdrawals/:id/process', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    if (!isTrustedAdminMutationRequest(req, access.usedCookie)) {
      res.status(403).json({ ok: false, error: 'Forbidden request origin.' });
      return;
    }
    const withdrawalId = String(req.params.id || '').trim();
    if (!isSafeEntityId(withdrawalId)) {
      res.status(400).json({ ok: false, error: 'Invalid withdrawal ID.' });
      return;
    }
    const action = req.body?.action;
    if (action !== 'paid' && action !== 'rejected') {
      res.status(400).json({ ok: false, error: 'Action must be "paid" or "rejected".' });
      return;
    }
    try {
      const result = await adminProcessWithdrawal(withdrawalId, action);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Admin withdrawal process error:', err);
      res.status(500).json({ ok: false, error: 'Unable to process withdrawal.' });
    }
  });

  app.post('/api/admin/settings', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    if (!isTrustedAdminMutationRequest(req, access.usedCookie)) {
      res.status(403).json({ ok: false, error: 'Forbidden request origin.' });
      return;
    }
    try {
      const result = await saveAppSettings({
        supportUrl: req.body?.supportUrl,
        channelUrl: req.body?.channelUrl,
        paymentGroupUrl: req.body?.paymentGroupUrl,
        channelChatId: req.body?.channelChatId,
        paymentGroupChatId: req.body?.paymentGroupChatId,
        globalNotice: req.body?.globalNotice,
        autoPaymentPostsEnabled:
          typeof req.body?.autoPaymentPostsEnabled === 'boolean'
            ? req.body.autoPaymentPostsEnabled
            : undefined,
        minWithdrawReferrals:
          req.body?.minWithdrawReferrals !== undefined
            ? Number(req.body.minWithdrawReferrals)
            : undefined,
        adsgramBlockId:
          typeof req.body?.adsgramBlockId === 'string' ? req.body.adsgramBlockId : undefined,
        adsgramBlockId2:
          typeof req.body?.adsgramBlockId2 === 'string' ? req.body.adsgramBlockId2 : undefined,
        adsgramTaskBlockId:
          typeof req.body?.adsgramTaskBlockId === 'string'
            ? req.body.adsgramTaskBlockId
            : undefined,
      });
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      console.error('Admin settings error:', err);
      res.status(500).json({ ok: false, error: 'Unable to save settings.' });
    }
  });

  app.post('/api/admin/settings/test-payment-group', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    if (!isTrustedAdminMutationRequest(req, access.usedCookie)) {
      res.status(403).json({ ok: false, error: 'Forbidden request origin.' });
      return;
    }
    try {
      const result = await testPaymentGroupPost(
        req.body?.paymentGroupChatId,
        req.body?.paymentGroupUrl,
      );
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      console.error('Test payment group post error:', err);
      res.status(500).json({ ok: false, error: 'Unable to run test post right now.' });
    }
  });

  app.post('/api/admin/settings/trigger-auto-post', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    if (!isTrustedAdminMutationRequest(req, access.usedCookie)) {
      res.status(403).json({ ok: false, error: 'Forbidden request origin.' });
      return;
    }
    try {
      const sample = generateSimulatedWithdrawalPost();
      const posted = await postWithdrawalToPaymentGroup(sample);
      if (!posted) {
        res.status(400).json({
          ok: false,
          error: 'Could not send auto post. Check TELEGRAM_BOT_TOKEN and Payment Group Chat ID first.',
        });
        return;
      }
      res.json({ ok: true, sample });
    } catch (err) {
      console.error('Trigger auto post error:', err);
      res.status(500).json({ ok: false, error: 'Unable to send sample auto post.' });
    }
  });

  app.get('/api/admin/broadcast/status', (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    res.json({ ok: true, job: getBroadcastJobStatus() });
  });

  app.get('/api/admin/broadcast/pending-count', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    try {
      const hours = Number(req.query.hours ?? 9);
      const summary = await getPendingWithdrawalBroadcastCount(hours);
      res.json({ ok: true, ...summary });
    } catch (err) {
      console.error('Pending broadcast count error:', err);
      res.status(500).json({ ok: false, error: 'Unable to count pending withdrawal users.' });
    }
  });

  app.post('/api/admin/broadcast', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    if (!isTrustedAdminMutationRequest(req, access.usedCookie)) {
      res.status(403).json({ ok: false, error: 'Forbidden request origin.' });
      return;
    }
    try {
      const result = await triggerAdminBroadcast({
        message: req.body?.message,
        includeMiniAppButton: req.body?.includeMiniAppButton,
        customButtonText: req.body?.customButtonText,
        customButtonUrl: req.body?.customButtonUrl,
        includeBanned: req.body?.includeBanned,
        testTelegramId: req.body?.testTelegramId,
        target: req.body?.target,
        minPendingHours: req.body?.minPendingHours,
      });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      console.error('Admin broadcast error:', err);
      res.status(500).json({ ok: false, error: 'Unable to start broadcast.' });
    }
  });

  app.get('/api/admin/gift-codes', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    try {
      const giftCodes = await listAdminGiftCodes();
      res.json({ ok: true, giftCodes });
    } catch (err) {
      console.error('List gift codes error:', err);
      res.status(500).json({ ok: false, error: 'Failed to load gift codes.' });
    }
  });

  app.post('/api/admin/gift-codes', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    if (!isTrustedAdminMutationRequest(req, access.usedCookie)) {
      res.status(403).json({ ok: false, error: 'Forbidden request origin.' });
      return;
    }
    try {
      const result = await adminCreateGiftCode({
        code: req.body?.code,
        rewardBdt: req.body?.rewardBdt,
        maxClaims: req.body?.maxClaims,
      });
      res.status(result.ok ? 200 : 400).json(result);
    } catch (err) {
      console.error('Create gift code error:', err);
      res.status(500).json({ ok: false, error: 'Unable to create gift code.' });
    }
  });

  app.post('/api/admin/gift-codes/:id/toggle', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    if (!isTrustedAdminMutationRequest(req, access.usedCookie)) {
      res.status(403).json({ ok: false, error: 'Forbidden request origin.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    if (!isSafeEntityId(id)) {
      res.status(400).json({ ok: false, error: 'Invalid gift code ID.' });
      return;
    }
    if (typeof req.body?.isActive !== 'boolean') {
      res.status(400).json({ ok: false, error: 'Invalid status flag.' });
      return;
    }
    try {
      const result = await adminToggleGiftCode(id, req.body.isActive);
      res.status(result.ok ? 200 : 404).json(result);
    } catch (err) {
      console.error('Toggle gift code error:', err);
      res.status(500).json({ ok: false, error: 'Unable to update gift code.' });
    }
  });

  app.delete('/api/admin/gift-codes/:id', async (req: Request, res: Response) => {
    const access = resolveAdminAccess(req);
    if (!access.authorized) {
      res.status(401).json({ ok: false, error: 'Admin authentication required.' });
      return;
    }
    if (!isTrustedAdminMutationRequest(req, access.usedCookie)) {
      res.status(403).json({ ok: false, error: 'Forbidden request origin.' });
      return;
    }
    const id = String(req.params.id || '').trim();
    if (!isSafeEntityId(id)) {
      res.status(400).json({ ok: false, error: 'Invalid gift code ID.' });
      return;
    }
    try {
      const result = await adminDeleteGiftCode(id);
      res.status(result.ok ? 200 : 404).json(result);
    } catch (err) {
      console.error('Delete gift code error:', err);
      res.status(500).json({ ok: false, error: 'Unable to delete gift code.' });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `Leaf | তরু server listening on http://0.0.0.0:${PORT} (storage: ${
        isSupabaseConfigured() ? 'supabase' : 'local-file'
      })`,
    );
    startAutoPaymentPoster();
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
