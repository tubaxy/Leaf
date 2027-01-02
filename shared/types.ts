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
  avatarUrl?: string | null;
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
  isBanned?: boolean;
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
  nextAvailableAt?: string | null;
  actionUrl: string | null;
  adsgramBlockId: string | null;
}

export interface ReferralEntry {
  id: string;
  referredName: string;
  referredUsername: string;
  referredTelegramId?: number | null;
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
  logoUrl?: string;
}

export interface AppSettings {
  supportUrl: string;
  channelUrl: string;
  paymentGroupUrl: string;
  channelChatId?: string;
  paymentGroupChatId?: string;
  globalNotice: string;
  autoPaymentPostsEnabled?: boolean;
  minWithdrawReferrals?: number;
  adsgramBlockId?: string;
  adsgramBlockId2?: string;
  adsgramTaskBlockId?: string;
  updatedAt?: string;
}

export type TreeBirdPhase = 'egg_ready' | 'box_ready' | 'cooldown';

export interface TreeBirdState {
  phase: TreeBirdPhase;
  nextEggAt: string;
  cooldownSecondsRemaining: number;
  totalHatched: number;
  lastRewardBdt: number | null;
  lastOpenedAt: string | null;
}

export interface GiftCodeItem {
  id: string;
  code: string;
  rewardBdt: number;
  maxClaims: number;
  claimedCount: number;
  isActive: boolean;
  createdAt: string;
}

export interface AppBootstrapPayload {
  user: UserProfile;
  tasks: TaskItem[];
  referrals: ReferralEntry[];
  withdrawals: WithdrawalEntry[];
  birdState?: TreeBirdState;
  botUsername: string;
  miniAppShortName: string;
  adsgramBlockId: string;
  adsgramBlockId2: string;
  adsgramTaskBlockId: string;
  referralBonusBdt: number;
  referralJustApplied?: boolean;
  referralCancelled?: boolean;
  multiAccountDetected?: boolean;
  deviceToken?: string;
  deviceOwnerTelegramId?: number | null;
  isAdmin?: boolean;
  settings?: AppSettings;
}

export interface AdminStats {
  totalUsers: number;
  todayUsers: number;
  totalAdsWatched: number;
  todayAdsWatched: number;
  pendingWithdrawalsCount: number;
}

export interface AdminUserRow {
  id: string;
  telegramId: number;
  username: string;
  firstName: string;
  lastName: string;
  balanceBdt: number;
  totalEarnedBdt: number;
  totalWithdrawnBdt: number;
  adsWatched: number;
  referralCount: number;
  isBanned: boolean;
  createdAt: string;
}

export interface AdminPendingWithdrawal {
  id: string;
  userId: string;
  userName: string;
  userUsername: string;
  telegramId: number;
  method: WithdrawMethodId;
  amountBdt: number;
  receiveLabel: string;
  accountNumber: string;
  status: 'pending';
  createdAt: string;
}

export interface AdminWithdrawalRecord {
  id: string;
  userId: string;
  userName: string;
  userUsername: string;
  telegramId: number;
  method: WithdrawMethodId;
  amountBdt: number;
  receiveLabel: string;
  accountNumber: string;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  createdAt: string;
  processedAt?: string | null;
}

export interface AdminWithdrawalsSearchPayload {
  ok: boolean;
  user: {
    id: string;
    telegramId: number;
    name: string;
    username: string;
    balanceBdt: number;
    totalWithdrawnBdt: number;
  } | null;
  withdrawals: AdminWithdrawalRecord[];
  error?: string;
}

export interface AdminOverviewPayload {
  stats: AdminStats;
  users: AdminUserRow[];
  pendingWithdrawals: AdminPendingWithdrawal[];
  settings?: AppSettings;
  giftCodes?: GiftCodeItem[];
}

export interface AdminBroadcastJob {
  id: string;
  status: 'idle' | 'running' | 'completed' | 'failed';
  total: number;
  processed: number;
  sent: number;
  blocked: number;
  failed: number;
  startedAt: string;
  finishedAt?: string;
  lastError?: string;
  messagePreview: string;
  target?: 'all' | 'pending_withdrawals_9h';
  minPendingHours?: number;
}

export interface AdminAuditReferrer {
  id: string;
  telegramId: number;
  username: string;
  firstName: string;
  lastName: string;
}

export interface AdminAuditReferredMember {
  id: string;
  referredUserId: string;
  telegramId: number;
  username: string;
  firstName: string;
  lastName: string;
  adsWatched: number;
  tasksCompleted: number;
  balanceBdt: number;
  totalEarnedBdt: number;
  referralCount: number;
  isBanned: boolean;
  bonusBdt: number;
  status: 'pending' | 'credited' | 'rejected';
  joinedAt: string;
  referredAt: string;
}

export interface AdminAuditWithdrawal {
  id: string;
  method: WithdrawMethodId;
  amountBdt: number;
  receiveLabel: string;
  accountNumber: string;
  status: 'pending' | 'approved' | 'paid' | 'rejected';
  createdAt: string;
}

export interface AdminAuditTaskCompletion {
  id: string;
  taskId: string;
  title: string;
  rewardBdt: number;
  completedDate: string;
  source: string;
  createdAt: string;
}

export interface AdminAuditDeviceInfo {
  deviceCount: number;
  linkedTelegramIds: number[];
  blockedReferralAttempts: number;
}

export interface AdminUserAuditPayload {
  user: UserProfile;
  referredByUser: AdminAuditReferrer | null;
  referredMembers: AdminAuditReferredMember[];
  referredMembersSummary: {
    totalMembers: number;
    totalAdsWatchedByMembers: number;
    totalTasksByMembers: number;
    activeMembersCount: number;
    zeroAdMembersCount: number;
  };
  withdrawals: AdminAuditWithdrawal[];
  recentCompletions: AdminAuditTaskCompletion[];
  deviceInfo: AdminAuditDeviceInfo;
}

export function buildReferralLink(
  botUsername: string,
  _miniAppShortName: string,
  referralCode: string,
): string {
  const cleanBot = botUsername.replace(/^@/, '') || 'leaftaru_bot';
  return `https://t.me/${cleanBot}?start=ref_${referralCode}`;
}

export const REFERRAL_BONUS_BDT = 10;
export const STAR_RATE_BDT = 2.5;
export const MIN_WITHDRAW_BDT = 250;
export const MIN_WITHDRAW_REFERRALS = 4;

export const WITHDRAW_METHODS: WithdrawMethodConfig[] = [
  {
    id: 'bkash',
    name: 'bKash',
    nameBn: 'বিকাশ',
    minBdt: MIN_WITHDRAW_BDT,
    rateLabel: '৳1 = ৳1 (Instant / 24h)',
    placeholder: '01XXXXXXXXX',
    accountLabel: 'bKash Personal Number',
    accentColor: '#D12053',
    softBg: '#FCE8EE',
    shortTag: 'bK',
    logoUrl:
      'https://encrypted-tbn0.gstatic.com/images?q=tbn:ANd9GcRjwYV2M9b_QwHIqhZDlENEIpxOPvfdDQLpmkNNL_k2KA&s=10',
  },
  {
    id: 'nagad',
    name: 'Nagad',
    nameBn: 'নগদ',
    minBdt: MIN_WITHDRAW_BDT,
    rateLabel: '৳1 = ৳1 (No Fee)',
    placeholder: '01XXXXXXXXX',
    accountLabel: 'Nagad Personal Number',
    accentColor: '#EA580C',
    softBg: '#FFF1E8',
    shortTag: 'NG',
    logoUrl: 'https://download.logo.wine/logo/Nagad/Nagad-Logo.wine.png',
  },
  {
    id: 'rocket',
    name: 'Rocket',
    nameBn: 'রকেট',
    minBdt: MIN_WITHDRAW_BDT,
    rateLabel: '৳1 = ৳1 (DBBL)',
    placeholder: '01XXXXXXXXXX',
    accountLabel: 'Rocket Account Number',
    accentColor: '#7C3AED',
    softBg: '#F3EEFF',
    shortTag: 'RK',
    logoUrl:
      'https://static.vecteezy.com/system/resources/thumbnails/068/706/013/small/rocket-color-logo-mobile-banking-icon-free-png.png',
  },
  {
    id: 'upay',
    name: 'Upay',
    nameBn: 'উপায়',
    minBdt: MIN_WITHDRAW_BDT,
    rateLabel: '৳1 = ৳1 (UCB)',
    placeholder: '01XXXXXXXXX',
    accountLabel: 'Upay Wallet Number',
    accentColor: '#0284C7',
    softBg: '#EAF5FC',
    shortTag: 'UP',
    logoUrl: 'https://today.thefinancialexpress.com.bd/public/uploads/p9-Upay-Logo.jpg',
  },
  {
    id: 'binance',
    name: 'Binance Pay',
    nameBn: 'বাইনান্স USDT',
    minBdt: MIN_WITHDRAW_BDT,
    rateLabel: '৳120 ≈ 1.00 USDT',
    placeholder: 'Binance Pay ID or Email',
    accountLabel: 'Binance Pay ID / UID',
    accentColor: '#B45309',
    softBg: '#FEF5E4',
    shortTag: 'BN',
    logoUrl: 'https://download.logo.wine/logo/Binance/Binance-Logo.wine.png',
  },
  {
    id: 'telegram_stars',
    name: 'Telegram Stars',
    nameBn: 'টেলিগ্রাম স্টার',
    minBdt: MIN_WITHDRAW_BDT,
    rateLabel: '৳2.50 = 1 Star (Min 100 ★)',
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
    const stars = Math.max(0, Math.floor(amountBdt / STAR_RATE_BDT));
    return `${stars} Stars`;
  }
  return `৳${amountBdt.toFixed(2)}`;
}

export function maskAccountNumber(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '****';
  if (clean.startsWith('@')) {
    const handle = clean.slice(1);
    if (handle.length <= 3) return `@${handle[0] || '*'}***`;
    return `@${handle.slice(0, 2)}***${handle.slice(-2)}`;
  }
  if (clean.length <= 5) return `${clean.slice(0, 1)}****`;
  return `${clean.slice(0, 3)}****${clean.slice(-3)}`;
}
