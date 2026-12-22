/**
 * Leaf | তরু — Standalone Telegram Bot (VPS Polling Mode)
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

interface TelegramChat {
  id: number;
  type?: string;
  title?: string;
  username?: string;
}

interface TelegramMessage {
  chat: TelegramChat;
  from?: { id: number; username?: string; first_name?: string; last_name?: string };
  text?: string;
  forward_from_chat?: TelegramChat;
  forward_origin?: { chat?: TelegramChat };
}

interface TelegramUpdate {
  update_id: number;
  message?: TelegramMessage;
  channel_post?: TelegramMessage;
  my_chat_member?: {
    chat: TelegramChat;
    from?: { id: number };
    new_chat_member?: { status?: string };
  };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function handleUpdate(update: TelegramUpdate) {
  if (update.my_chat_member?.chat) {
    const chat = update.my_chat_member.chat;
    const newStatus = update.my_chat_member.new_chat_member?.status || '';
    if (
      (chat.type === 'group' || chat.type === 'supergroup' || chat.type === 'channel') &&
      (newStatus === 'member' || newStatus === 'administrator')
    ) {
      const targetId =
        chat.type === 'channel' && update.my_chat_member.from?.id
          ? update.my_chat_member.from.id
          : chat.id;
      const infoText =
        `✅ <b>Leaf | তরু Bot Connected!</b>\n\n` +
        `📌 <b>Name:</b> ${escapeHtml(chat.title || 'Private Chat')}\n` +
        `🆔 <b>Chat ID:</b> <code>${chat.id}</code>\n` +
        `📂 <b>Type:</b> ${escapeHtml(chat.type || 'chat')}\n\n` +
        `Admin Panel → Settings → <b>Channel Chat ID</b> অথবা <b>Payment Group Chat ID</b>-তে উপরের <code>${chat.id}</code> নম্বরটি পেস্ট করুন।`;
      await tgCall('sendMessage', {
        chat_id: targetId,
        text: infoText,
        parse_mode: 'HTML',
      });
    }
    return;
  }

  const channelPost = update.channel_post;
  if (channelPost?.chat && typeof channelPost.text === 'string') {
    const postCmd = channelPost.text.trim().split(/\s+/)[0].toLowerCase();
    if (postCmd === '/id' || postCmd === '/chatid' || postCmd.startsWith(`/id@${BOT_USERNAME.toLowerCase()}`)) {
      await tgCall('sendMessage', {
        chat_id: channelPost.chat.id,
        text:
          `🆔 <b>Channel Chat ID:</b> <code>${channelPost.chat.id}</code>\n` +
          `📌 <b>Title:</b> ${escapeHtml(channelPost.chat.title || 'Channel')}`,
        parse_mode: 'HTML',
      });
    }
    return;
  }

  const msg = update.message;
  if (!msg?.from) return;

  const chatId = msg.chat.id;
  const from = msg.from;
  const forwardedChat = msg.forward_origin?.chat || msg.forward_from_chat;

  if (forwardedChat && msg.chat.type === 'private') {
    await tgCall('sendMessage', {
      chat_id: chatId,
      text:
        `🆔 <b>Forwarded Chat ID:</b> <code>${forwardedChat.id}</code>\n` +
        `📌 <b>Name:</b> ${escapeHtml(forwardedChat.title || 'Chat')} (${escapeHtml(
          forwardedChat.type || 'channel',
        )})`,
      parse_mode: 'HTML',
    });
    return;
  }

  if (!msg.text) return;

  const text = msg.text.trim();
  const cmd = text.split(/\s+/)[0].toLowerCase();

  if (
    cmd === '/id' ||
    cmd === '/chatid' ||
    cmd === `/id@${BOT_USERNAME.toLowerCase()}` ||
    cmd === `/chatid@${BOT_USERNAME.toLowerCase()}`
  ) {
    await tgCall('sendMessage', {
      chat_id: chatId,
      text:
        `🆔 <b>Chat ID:</b> <code>${chatId}</code>\n` +
        `👤 <b>Your User ID:</b> <code>${from.id}</code>\n` +
        `📂 <b>Type:</b> ${escapeHtml(msg.chat.type || 'chat')}` +
        (msg.chat.title ? `\n📌 <b>Title:</b> ${escapeHtml(msg.chat.title)}` : ''),
      parse_mode: 'HTML',
    });
    return;
  }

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
        `🌿 স্বাগতম Leaf | তরু তে, ${from.first_name || 'বন্ধু'}!\n\n` +
        refLine +
        `💰 আপনার ব্যালেন্স: ৳${data.user.balanceBdt.toFixed(2)}\n` +
        `👥 প্রতি সফল রেফারে: ৳10\n` +
        `💳 উত্তোলন: bKash, Nagad, Rocket, Upay, Binance & Telegram Stars\n\n` +
        `নিচের বাটনে ক্লিক করে Mini App ওপেন করুন:`,
      reply_markup: {
        inline_keyboard: [
          [{ text: '🌿 Open Leaf | তরু', web_app: { url: MINI_APP_URL } }],
          [
            {
              text: '👥 Invite Friends (৳10 / Refer)',
              url: `https://t.me/share/url?url=${encodeURIComponent(
                makeReferralLink(data.user.referralCode),
              )}&text=${encodeURIComponent('Join Leaf | তরু and earn Taka daily with ads & tasks!')}`,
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
  console.log('Leaf | তরু Telegram bot polling started...');
  while (true) {
    try {
      const data = await tgCall('getUpdates', {
        offset,
        timeout: 25,
        allowed_updates: ['message', 'channel_post', 'my_chat_member'],
      });
      if (data.ok && Array.isArray(data.result)) {
        for (const update of data.result as TelegramUpdate[]) {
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
