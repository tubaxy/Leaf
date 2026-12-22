import crypto from 'crypto';
import { formatReceiveLabel, type WithdrawMethodId } from '../shared/types.ts';
import { getAppSettings, postWithdrawalToPaymentGroup } from './db.ts';

const MALE_FIRST_NAMES = [
  'রাকিবুল',
  'তানভীর',
  'মেহেদী',
  'আরিফুল',
  'আশিকুর',
  'মাহমুদুল',
  'সাইফুল',
  'শরিফুল',
  'নাঈম',
  'ইমরান',
  'কামরুল',
  'সজীব',
  'হাবিবুর',
  'জাহিদুল',
  'শাওন',
  'তৌহিদুল',
  'ফাহিম',
  'সাব্বির',
  'মোস্তাফিজ',
  'রাসেল',
  'আল-আমিন',
  'মারুফ',
  'সাজ্জাদ',
  'রিফাত',
  'মাহফুজ',
  'শহিদুল',
  'তাহমিদ',
  'রাফি',
  'সুমন',
  'জুবায়ের',
  'নাফিস',
  'রেজাউল',
  'তারেক',
  'হাসিবুল',
  'মাসুদ',
  'সাকিব',
];

const MALE_LAST_NAMES = [
  'ইসলাম',
  'আহমেদ',
  'হাসান',
  'রহমান',
  'হোসেন',
  'মাহমুদ',
  'খান',
  'চৌধুরী',
  'তালুকদার',
  'সরকার',
  'শেখ',
  'মিয়া',
  'বিশ্বাস',
  'মন্ডল',
  'পাটোয়ারী',
  'ভুঁইয়া',
  'কবির',
  'হক',
  'উদ্দিন',
  'করিম',
];

const FEMALE_FIRST_NAMES = [
  'সাদিয়া',
  'নুসরাত',
  'ফারহানা',
  'তাসনিম',
  'জান্নাতুল',
  'সুমাইয়া',
  'মিম',
  'রাইসা',
  'মৌসুমী',
  'রুমানা',
  'আফসানা',
  'নাবিলা',
  'ইশরাত',
  'লামিয়া',
  'তানজিলা',
  'নাফিসা',
  'শারমিন',
  'আয়েশা',
  'ফারিয়া',
  'তাহমিনা',
  'মেহজাবিন',
  'সানজিদা',
  'সাবিনা',
  'মরিয়ম',
];

const FEMALE_LAST_NAMES = [
  'আক্তার',
  'জাহান',
  'সুলতানা',
  'ইয়াসমিন',
  'বেগম',
  'পারভীন',
  'খাতুন',
  'তাবাসসুম',
  'ফেরদৌস',
  'আহমেদ',
  'চৌধুরী',
  'খান',
  'রহমান',
  'ইসলাম',
];

const TELEGRAM_HANDLE_BASES = [
  'rakib',
  'tanvir',
  'mehedi',
  'ariful',
  'sadia',
  'nusrat',
  'mahmud',
  'fahim',
  'sabbir',
  'rifat',
  'naim',
  'sumaiya',
  'maruf',
  'hasib',
  'tasnim',
  'imran',
  'shuvo',
  'jubayer',
  'tahmid',
  'farhan',
];

let lastGeneratedName = '';

function randInt(min: number, max: number): number {
  return crypto.randomInt(min, max + 1);
}

function randFloat(): number {
  return crypto.randomInt(0, 1_000_000) / 1_000_000;
}

function pickRandom<T>(items: readonly T[]): T {
  return items[crypto.randomInt(0, items.length)];
}

function pickBanglaName(): string {
  for (let i = 0; i < 6; i++) {
    const isFemale = randFloat() < 0.36;
    const first = isFemale ? pickRandom(FEMALE_FIRST_NAMES) : pickRandom(MALE_FIRST_NAMES);
    const last = isFemale ? pickRandom(FEMALE_LAST_NAMES) : pickRandom(MALE_LAST_NAMES);
    const full = `${first} ${last}`;
    if (full !== lastGeneratedName) {
      lastGeneratedName = full;
      return full;
    }
  }
  return 'রাকিবুল ইসলাম';
}

function pickRandomTelegramId(): number {
  // Realistic 10-digit BD user Telegram IDs (5000000000 - 7999999999)
  return crypto.randomInt(5_000_000_000, 8_000_000_000);
}

function pickWeightedAmountBdt(): number {
  // 50% in [250, 500], 50% in [500, 1000]
  const isLowBand = randFloat() < 0.5;
  const min = isLowBand ? 250 : 500;
  const max = isLowBand ? 500 : 1000;

  // 80% chance last digit is 0 or 5
  if (randFloat() < 0.8) {
    const startStep = Math.ceil(min / 5);
    const endStep = Math.floor(max / 5);
    const step = randInt(startStep, endStep);
    return step * 5;
  }

  // 20% chance other whole taka ending (1,2,3,4,6,7,8,9)
  const otherDigits = [1, 2, 3, 4, 6, 7, 8, 9];
  const minTen = Math.floor(min / 10) * 10;
  const maxTen = Math.floor((max - 1) / 10) * 10;
  for (let i = 0; i < 10; i++) {
    const tenOffset = randInt(0, Math.max(0, Math.floor((maxTen - minTen) / 10))) * 10;
    const candidate = minTen + tenOffset + pickRandom(otherDigits);
    if (candidate >= min && candidate <= max) {
      return candidate;
    }
  }
  return min + 3;
}

function pickWeightedMethod(): WithdrawMethodId {
  // Exact breakdown:
  // 60% bKash | 24% Nagad | 10% Rocket | 3% Upay | 2.5% Binance | 0.5% Telegram Stars
  const r = randFloat() * 100;
  if (r < 60) return 'bkash';
  if (r < 84) return 'nagad';
  if (r < 94) return 'rocket';
  if (r < 97) return 'upay';
  if (r < 99.5) return 'binance';
  return 'telegram_stars';
}

function pickBdMobileAccount(method: WithdrawMethodId): string {
  // Bangladeshi ISP mobile prefixes with Teletalk (015) having the lowest frequency (~4%)
  const r = randFloat() * 100;
  let prefix: string;
  if (r < 30) prefix = '017'; // Grameenphone
  else if (r < 42) prefix = '013'; // Grameenphone
  else if (r < 60) prefix = '019'; // Banglalink
  else if (r < 66) prefix = '014'; // Banglalink
  else if (r < 86) prefix = '018'; // Robi
  else if (r < 96) prefix = '016'; // Airtel
  else prefix = '015'; // Teletalk (lowest)

  const remainingLength = method === 'rocket' && randFloat() < 0.3 ? 9 : 8;
  let digits = '';
  for (let i = 0; i < remainingLength; i++) {
    digits += String(crypto.randomInt(0, 10));
  }
  return `${prefix}${digits}`;
}

function pickAccountForMethod(method: WithdrawMethodId): string {
  if (method === 'binance') {
    return String(crypto.randomInt(210_000_000, 998_000_000));
  }
  if (method === 'telegram_stars') {
    const base = pickRandom(TELEGRAM_HANDLE_BASES);
    const suffix = randInt(11, 99);
    const sep = randFloat() < 0.5 ? '_' : '';
    return `@${base}${sep}${suffix}`;
  }
  return pickBdMobileAccount(method);
}

export function generateSimulatedWithdrawalPost() {
  const method = pickWeightedMethod();
  const amountBdt = pickWeightedAmountBdt();
  // 70% success (paid), 30% submitted (pending)
  const status: 'paid' | 'pending' = randFloat() < 0.7 ? 'paid' : 'pending';
  const userName = pickBanglaName();
  const telegramId = pickRandomTelegramId();
  const accountNumber = pickAccountForMethod(method);
  const receiveLabel = formatReceiveLabel(method, amountBdt);

  return {
    userName,
    telegramId,
    method,
    amountBdt,
    receiveLabel,
    accountNumber,
    status,
  };
}

function getDhakaHour(): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Dhaka',
    hour: 'numeric',
    hour12: false,
  }).formatToParts(new Date());
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value ?? '12');
  return Number.isFinite(rawHour) ? rawHour % 24 : 12;
}

export function getNextAutoPostDelayMs(): { delayMs: number; isDaytime: boolean } {
  const dhakaHour = getDhakaHour();
  // Daytime: 07:00 - 23:59 BST -> random 2 to 4 minutes
  // Nighttime: 00:00 - 06:59 BST -> random 10 to 15 minutes
  const isDaytime = dhakaHour >= 7 && dhakaHour <= 23;
  const minMs = (isDaytime ? 2 : 10) * 60 * 1000;
  const maxMs = (isDaytime ? 4 : 15) * 60 * 1000;
  return {
    delayMs: randInt(minMs, maxMs),
    isDaytime,
  };
}

export async function runAutoPaymentPostOnce(): Promise<{
  posted: boolean;
  reason?: string;
  sample?: ReturnType<typeof generateSimulatedWithdrawalPost>;
}> {
  const settings = await getAppSettings();
  if (settings.autoPaymentPostsEnabled === false) {
    return { posted: false, reason: 'disabled' };
  }
  const sample = generateSimulatedWithdrawalPost();
  const posted = await postWithdrawalToPaymentGroup(sample);
  return {
    posted,
    reason: posted ? undefined : 'telegram_not_configured_or_failed',
    sample,
  };
}

let schedulerTimer: NodeJS.Timeout | null = null;
let schedulerStarted = false;

export function startAutoPaymentPoster(): void {
  if (schedulerStarted) return;
  schedulerStarted = true;

  const scheduleNext = (initial = false) => {
    const { delayMs, isDaytime } = getNextAutoPostDelayMs();
    const waitMs = initial ? (isDaytime ? randInt(45_000, 90_000) : randInt(120_000, 240_000)) : delayMs;

    schedulerTimer = setTimeout(async () => {
      try {
        await runAutoPaymentPostOnce();
      } catch (err) {
        console.warn('Auto payment poster tick error:', err instanceof Error ? err.message : err);
      } finally {
        if (schedulerStarted) {
          scheduleNext(false);
        }
      }
    }, waitMs);

    schedulerTimer.unref?.();
  };

  scheduleNext(true);
}

export function stopAutoPaymentPoster(): void {
  schedulerStarted = false;
  if (schedulerTimer) {
    clearTimeout(schedulerTimer);
    schedulerTimer = null;
  }
}
