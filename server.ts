import 'dotenv/config';
import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import {
  applyReferralCodeForUser,
  completeTaskForUser,
  createWithdrawalForUser,
  ensureUserAndBootstrap,
  isSupabaseConfigured,
  performTreeAction,
} from './server/db.ts';
import type { WithdrawMethodId } from './shared/types.ts';

const PORT = Number(process.env.PORT || 3000);
const DEFAULT_PREVIEW_TELEGRAM_ID = 0;

interface ParsedTelegramUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
}

/**
 * Cryptographically verifies Telegram WebApp initData using HMAC-SHA256
 * when TELEGRAM_BOT_TOKEN is configured.
 */
function verifyAndExtractTelegramInitData(initData: string): {
  user: ParsedTelegramUser | null;
  startParam?: string;
  verified: boolean;
} {
  if (!initData) return { user: null, verified: false };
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
    verified =
      hash.length === computedHash.length &&
      crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(computedHash, 'hex'));
    if (!verified) {
      return { user: null, verified: false };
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
  };
}

function resolveRequestIdentity(req: Request) {
  const initData = String(req.headers['x-telegram-init-data'] || '');
  const extracted = verifyAndExtractTelegramInitData(initData);

  if (extracted.user && extracted.verified) {
    const refCode = extracted.startParam?.startsWith('ref_')
      ? extracted.startParam.slice(4)
      : extracted.startParam;
    return {
      telegramId: extracted.user.id,
      username: extracted.user.username,
      firstName: extracted.user.first_name,
      lastName: extracted.user.last_name,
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

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/bootstrap', async (req: Request, res: Response) => {
    try {
      const identity = resolveRequestIdentity(req);
      const payload = await ensureUserAndBootstrap(identity);
      res.json(payload);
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
      const source = req.body?.source === 'adsgram' ? 'adsgram' : 'miniapp';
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
      const method = String(req.body?.method || '') as WithdrawMethodId;
      const amountBdt = Number(req.body?.amountBdt);
      const accountNumber = String(req.body?.accountNumber || '');

      const result = await createWithdrawalForUser(
        identity.telegramId,
        method,
        amountBdt,
        accountNumber,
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
      const code = String(req.body?.code || '');
      const result = await applyReferralCodeForUser(identity.telegramId, code);
      if (!result.ok) {
        res.status(400).json({ error: result.error });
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

  // Optional Telegram Bot Webhook endpoint for VPS
  app.post('/api/bot/webhook', async (req: Request, res: Response) => {
    try {
      const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
      const miniAppUrl = process.env.APP_URL?.trim() || 'https://taskwallet.online';
      const update = req.body;
      const message = update?.message;

      if (botToken && message?.chat?.id && typeof message?.text === 'string') {
        const text = message.text.trim();
        const from = message.from;
        if (text.startsWith('/start')) {
          const parts = text.split(/\s+/);
          const refParam = parts[1]?.startsWith('ref_') ? parts[1].slice(4) : undefined;
          const data = await ensureUserAndBootstrap({
            telegramId: from.id,
            username: from.username,
            firstName: from.first_name,
            lastName: from.last_name,
            referralCode: refParam,
          });
          const refLine = data.referralJustApplied
            ? `🎁 রেফারেল বোনাস সফল! আপনার ব্যালেন্সে +৳10.00 যোগ হয়েছে।\n`
            : '';
          await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              chat_id: message.chat.id,
              text:
                `স্বাগতম Leaf | তারু তে, ${from.first_name || 'বন্ধু'}!\n\n` +
                refLine +
                `ভিডিও অ্যাড ও টাস্ক করে টাকা আয় করুন, প্রতি রেফারে পান ৳10, আর বিকাশ / নগদ / রকেট / উপায় / Binance / Telegram Stars-এ উত্তোলন করুন।`,
              reply_markup: {
                inline_keyboard: [
                  [
                    {
                      text: 'Open Leaf | তারু Mini App',
                      web_app: { url: miniAppUrl },
                    },
                  ],
                ],
              },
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
      `Leaf | তারু server listening on http://0.0.0.0:${PORT} (storage: ${
        isSupabaseConfigured() ? 'supabase' : 'local-file'
      })`,
    );
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
