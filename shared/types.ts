export type TabKey = 'home' | 'tasks' | 'tree' | 'withdraw' | 'profile';

export type TaskCategory = 'adsgram' | 'telegram' | 'social' | 'daily';

export type WithdrawMethodId =
  | 'bkash'
  | 'nagad'
  | 'rocket'
  | 'upay'
  | 'binance'
  | 'telegram_stars';

export interface UserProfile {
  id: string;
  telegramId: number;
  username: string;
  firstName: string;
  lastName: string;
  referralCode: string;
  referredBy: string | null;
  balanceBdt: number;
  totalEarnedBdt: number;
  totalWithdrawnBdt: number;
  adsWatched: number;
  tasksCompleted: number;
  referralCount: number;
  referralEarningsBdt: number;
  leafStreak: number;
  treeStage: number; // 1..5
  treeWater: number; // 0..100
  treeSunlight: number; // 0..100
  treeXp: number;
  createdAt: string;
}

export interface TaskItem {
  id: string;
  title: string;
  titleBn: string;
  description: string;
  category: TaskCategory;
  rewardBdt: number;
  dailyLimit: number;
  completedToday: number;
  cooldownSeconds: number;
  actionUrl: string | null;
  adsgramBlockId: string | null;
}

export interface ReferralEntry {
  id: string;
  referredName: string;
  referredUsername: string;
  bonusBdt: number;
  status: 'pending' | 'credited' | 'rejected';
  createdAt: string;
}

export interface WithdrawalEntry {
  id: string;
  method: WithdrawMethodId;
  amountBdt: number;
  receiveLabel: string;
  accountNumber: string;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  createdAt: string;
}

export interface WithdrawMethodConfig {
  id: WithdrawMethodId;
  name: string;
  nameBn: string;
  minBdt: number;
  rateLabel: string;
  placeholder: string;
  accountLabel: string;
  accentColor: string;
  softBg: string;
  shortTag: string;
}

export interface AppBootstrapPayload {
  user: UserProfile;
  tasks: TaskItem[];
  referrals: ReferralEntry[];
  withdrawals: WithdrawalEntry[];
  botUsername: string;
  miniAppShortName: string;
  adsgramBlockId: string;
  adsgramTaskBlockId: string;
  referralBonusBdt: number;
  referralJustApplied?: boolean;
}

export function buildReferralLink(
  botUsername: string,
  miniAppShortName: string,
  referralCode: string,
): string {
  const cleanBot = botUsername.replace(/^@/, '');
  const cleanApp = miniAppShortName.replace(/^\/+|\/+$/g, '') || 'app';
  return `https://t.me/${cleanBot}/${cleanApp}?startapp=ref_${referralCode}`;
}

export const REFERRAL_BONUS_BDT = 10;

export const WITHDRAW_METHODS: WithdrawMethodConfig[] = [
  {
    id: 'bkash',
    name: 'bKash',
    nameBn: 'বিকাশ',
    minBdt: 50,
    rateLabel: '৳1 = ৳1 (Instant / 24h)',
    placeholder: '01XXXXXXXXX',
    accountLabel: 'bKash Personal Number',
    accentColor: '#D12053',
    softBg: '#FCE8EE',
    shortTag: 'bK',
  },
  {
    id: 'nagad',
    name: 'Nagad',
    nameBn: 'নগদ',
    minBdt: 50,
    rateLabel: '৳1 = ৳1 (No Fee)',
    placeholder: '01XXXXXXXXX',
    accountLabel: 'Nagad Personal Number',
    accentColor: '#EA580C',
    softBg: '#FFF1E8',
    shortTag: 'NG',
  },
  {
    id: 'rocket',
    name: 'Rocket',
    nameBn: 'রকেট',
    minBdt: 100,
    rateLabel: '৳1 = ৳1 (DBBL)',
    placeholder: '01XXXXXXXXXX',
    accountLabel: 'Rocket Account Number',
    accentColor: '#7C3AED',
    softBg: '#F3EEFF',
    shortTag: 'RK',
  },
  {
    id: 'upay',
    name: 'Upay',
    nameBn: 'উপায়',
    minBdt: 50,
    rateLabel: '৳1 = ৳1 (UCB)',
    placeholder: '01XXXXXXXXX',
    accountLabel: 'Upay Wallet Number',
    accentColor: '#0284C7',
    softBg: '#EAF5FC',
    shortTag: 'UP',
  },
  {
    id: 'binance',
    name: 'Binance Pay',
    nameBn: 'বাইনান্স USDT',
    minBdt: 120,
    rateLabel: '৳120 ≈ 1.00 USDT',
    placeholder: 'Binance Pay ID or Email',
    accountLabel: 'Binance Pay ID / UID',
    accentColor: '#B45309',
    softBg: '#FEF5E4',
    shortTag: 'BN',
  },
  {
    id: 'telegram_stars',
    name: 'Telegram Stars',
    nameBn: 'টেলিগ্রাম স্টার',
    minBdt: 50,
    rateLabel: '৳2.50 = 1 Star',
    placeholder: '@username',
    accountLabel: 'Telegram @username',
    accentColor: '#0369A1',
    softBg: '#E6F3FB',
    shortTag: '★',
  },
];

export function formatReceiveLabel(method: WithdrawMethodId, amountBdt: number): string {
  if (method === 'binance') {
    const usdt = amountBdt / 120;
    return `${usdt.toFixed(2)} USDT`;
  }
  if (method === 'telegram_stars') {
    const stars = Math.max(1, Math.floor(amountBdt / 2.5));
    return `${stars} Stars`;
  }
  return `৳${amountBdt.toFixed(2)}`;
}
