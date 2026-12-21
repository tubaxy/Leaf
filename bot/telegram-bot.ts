/**
 * Leaf | তারু — Standalone Telegram Bot (VPS Polling Mode)
 * Run on your VPS with: npm run bot  (or via PM2: pm2 start "npm run bot" --name leaf-bot)
 * Zero extra bot dependencies required (uses native Node 18+ fetch).
 */
import 'dotenv/config';
import { ensureUserAndBootstrap } from '../server/db.ts';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN?.trim();
const MINI_APP_URL = process.env.APP_URL?.trim() || 'https://taskwallet.online';
const BOT_USERNAME = (process.env.TELEGRAM_BOT_USERNAME || 'leaftaru_bot').replace(/^@/, '');

if (!BOT_TOKEN) {
  console.error('Missing TELEGRAM_BOT_TOKEN in .env');
  process.exit(1);
}

const API_BASE = `https://api.telegram.org/bot${BOT_TOKEN}`;

async function tgCall(method: string, payload: Record<string, unknown>) {
  const res = await fetch(`${API_BASE}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return (await res.json()) as { ok: boolean; result?: unknown; description?: string };
}

const MINI_APP_SHORT_NAME =
  (process.env.TELEGRAM_MINI_APP_NAME || 'onx').replace(/^\/+|\/+$/g, '') || 'onx';

function makeReferralLink(code: string) {
  return `https://t.me/${BOT_USERNAME}/${MINI_APP_SHORT_NAME}?startapp=ref_${code}`;
}

async function handleUpdate(update: {
  update_id: number;
  message?: {
    chat: { id: number };
    from?: { id: number; username?: string; first_name?: string; last_name?: string };
    text?: string;
  };
}) {
  const msg = update.message;
  if (!msg?.from || !msg.text) return;

  const chatId = msg.chat.id;
  const from = msg.from;
  const text = msg.text.trim();

  if (text.startsWith('/start')) {
    const parts = text.split(/\s+/);
    const rawParam = parts[1] || '';
    const referralCode = rawParam.startsWith('ref_') ? rawParam.slice(4) : undefined;

    const data = await ensureUserAndBootstrap({
      telegramId: from.id,
      username: from.username,
      firstName: from.first_name,
      lastName: from.last_name,
      referralCode,
    });

    const refLine = data.referralJustApplied
      ? `🎁 রেফারেল বোনাস সফল! আপনার ব্যালেন্সে +৳10.00 যোগ হয়েছে।\n`
      : '';

    await tgCall('sendMessage', {
      chat_id: chatId,
      text:
        `🌿 স্বাগতম Leaf | তারু তে, ${from.first_name || 'বন্ধু'}!\n\n` +
        refLine +
        `💰 আপনার ব্যালেন্স: ৳${data.user.balanceBdt.toFixed(2)}\n` +
        `👥 প্রতি সফল রেফারে: ৳10\n` +
        `💳 উত্তোলন: bKash, Nagad, Rocket, Upay, Binance & Telegram Stars\n\n` +
        `নিচের বাটনে ক্লিক করে Mini App ওপেন করুন:`,
      reply_markup: {
        inline_keyboard: [
          [{ text: '🌿 Open Leaf | তারু', web_app: { url: MINI_APP_URL } }],
          [
            {
              text: '👥 Invite Friends (৳10 / Refer)',
              url: `https://t.me/share/url?url=${encodeURIComponent(
                makeReferralLink(data.user.referralCode),
              )}&text=${encodeURIComponent('Join Leaf | তারু and earn Taka daily with ads & tasks!')}`,
            },
          ],
        ],
      },
    });
    return;
  }

  if (text.startsWith('/balance')) {
    const data = await ensureUserAndBootstrap({
      telegramId: from.id,
      username: from.username,
      firstName: from.first_name,
      lastName: from.last_name,
    });
    await tgCall('sendMessage', {
      chat_id: chatId,
      text:
        `💰 ব্যালেন্স: ৳${data.user.balanceBdt.toFixed(2)}\n` +
        `📈 মোট আয়: ৳${data.user.totalEarnedBdt.toFixed(2)}\n` +
        `👥 মোট রেফার: ${data.user.referralCount} (৳${data.user.referralEarningsBdt.toFixed(2)})`,
    });
    return;
  }

  if (text.startsWith('/invite')) {
    const data = await ensureUserAndBootstrap({
      telegramId: from.id,
      username: from.username,
      firstName: from.first_name,
      lastName: from.last_name,
    });
    const link = makeReferralLink(data.user.referralCode);
    await tgCall('sendMessage', {
      chat_id: chatId,
      text: `👥 প্রতি সফল রেফারে ৳10!\nলিংকে ক্লিক করলেই সরাসরি Mini App ওপেন হবে:\n${link}`,
    });
  }
}

async function poll() {
  let offset = 0;
  console.log('Leaf | তারু Telegram bot polling started...');
  while (true) {
    try {
      const data = await tgCall('getUpdates', { offset, timeout: 25 });
      if (data.ok && Array.isArray(data.result)) {
        for (const update of data.result) {
          offset = update.update_id + 1;
          await handleUpdate(update);
        }
      }
    } catch (err) {
      console.error('Polling error:', err);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}

poll();
