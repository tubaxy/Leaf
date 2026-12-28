/**
 * Leaf | তরু — Standalone Telegram Bot (VPS Polling Mode)
 * Run on your VPS with: npm run bot  (or via PM2: pm2 start "npm run bot" --name leaf-bot)
 * Zero extra bot dependencies required (uses native Node 18+ fetch).
 */
import 'dotenv/config';
import {
  DEFAULT_CHANNEL_URL,
  MINI_APP_CTA_TEXT,
  buildStartWelcomeText,
  ensureUserAndBootstrap,
} from '../server/db.ts';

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
      const res = await tgCall('sendMessage', {
        chat_id: targetId,
        text: infoText,
        parse_mode: 'HTML',
      });
      if (!res.ok && targetId === chat.id && update.my_chat_member.from?.id) {
        await tgCall('sendMessage', {
          chat_id: update.my_chat_member.from.id,
          text:
            infoText +
            `\n\n⚠️ <i>নোট: গ্রুপে মেসেজ পাঠাতে বটকে Admin করে “Send Messages” পারমিশন দিন।</i>`,
          parse_mode: 'HTML',
        });
      }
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
    const idText =
      `🆔 <b>Chat ID:</b> <code>${chatId}</code>\n` +
      `👤 <b>Your User ID:</b> <code>${from.id}</code>\n` +
      `📂 <b>Type:</b> ${escapeHtml(msg.chat.type || 'chat')}` +
      (msg.chat.title ? `\n📌 <b>Title:</b> ${escapeHtml(msg.chat.title)}` : '');
    const res = await tgCall('sendMessage', {
      chat_id: chatId,
      text: idText,
      parse_mode: 'HTML',
    });
    if (!res.ok && msg.chat.type !== 'private') {
      await tgCall('sendMessage', {
        chat_id: from.id,
        text: idText,
        parse_mode: 'HTML',
      });
    }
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
      skipDeviceCheck: true,
    });

    const channelUrl = data.settings?.channelUrl || DEFAULT_CHANNEL_URL;
    const launchUrl = referralCode
      ? `${MINI_APP_URL}${MINI_APP_URL.includes('?') ? '&' : '?'}ref=${encodeURIComponent(referralCode)}`
      : MINI_APP_URL;

    await tgCall('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      text: buildStartWelcomeText({
        firstName: from.first_name,
        balanceBdt: data.user.balanceBdt,
        channelUrl,
        hasPendingReferral: Boolean(referralCode && !data.user.referredBy),
      }),
      reply_markup: {
        inline_keyboard: [
          [{ text: MINI_APP_CTA_TEXT, web_app: { url: launchUrl } }],
          [
            {
              text: '📢 অফিসিয়াল চ্যানেল',
              url: channelUrl,
            },
            {
              text: '👥 বন্ধুদের ইনভাইট (৳১০)',
              url: `https://t.me/share/url?url=${encodeURIComponent(
                makeReferralLink(data.user.referralCode),
              )}&text=${encodeURIComponent('🍃 Leaf | তরু-তে প্রতিদিন সহজ টাস্ক ও অ্যাড দেখে আয় করুন!')}`,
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
      skipDeviceCheck: true,
    });
    await tgCall('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      text:
        `💼 <b>আপনার Leaf | তরু ওয়ালেট</b>\n` +
        `──────────────\n` +
        `💰 <b>বর্তমান ব্যালেন্স:</b> <code>৳${data.user.balanceBdt.toFixed(2)}</code>\n` +
        `📈 <b>মোট আয়:</b> ৳${data.user.totalEarnedBdt.toFixed(2)}\n` +
        `💸 <b>মোট উত্তোলন:</b> ৳${data.user.totalWithdrawnBdt.toFixed(2)}\n` +
        `👥 <b>সফল রেফার:</b> ${data.user.referralCount} জন (৳${data.user.referralEarningsBdt.toFixed(2)})\n` +
        `──────────────`,
      reply_markup: {
        inline_keyboard: [[{ text: MINI_APP_CTA_TEXT, web_app: { url: MINI_APP_URL } }]],
      },
    });
    return;
  }

  if (text.startsWith('/invite')) {
    const data = await ensureUserAndBootstrap({
      telegramId: from.id,
      username: from.username,
      firstName: from.first_name,
      lastName: from.last_name,
      skipDeviceCheck: true,
    });
    const link = makeReferralLink(data.user.referralCode);
    await tgCall('sendMessage', {
      chat_id: chatId,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      text:
        `👥 <b>রেফার করে আয় — প্রতি রেফারে ৳১০!</b>\n` +
        `──────────────\n` +
        `📌 <b>নিয়ম:</b> বন্ধুকে অবশ্যই বট স্টার্ট করে <b>Mini App ওপেন</b> করতে হবে, নইলে রেফার কাউন্ট হবে না।\n` +
        `⚠️ <b>১টি ফোনে শুধু ১টি অ্যাকাউন্ট:</b> একই ডিভাইসে একাধিক অ্যাকাউন্ট খুললে রেফারেল বাতিল হবে।\n\n` +
        `🔗 <b>আপনার রেফারেল লিংক:</b>\n<code>${escapeHtml(link)}</code>\n` +
        `──────────────`,
      reply_markup: {
        inline_keyboard: [
          [
            {
              text: '📤 বন্ধুদের শেয়ার করুন',
              url: `https://t.me/share/url?url=${encodeURIComponent(
                link,
              )}&text=${encodeURIComponent('🍃 Leaf | তরু-তে প্রতিদিন সহজ টাস্ক ও অ্যাড দেখে আয় করুন!')}`,
            },
          ],
          [{ text: MINI_APP_CTA_TEXT, web_app: { url: MINI_APP_URL } }],
        ],
      },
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
