import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {
  MIN_WITHDRAW_REFERRALS,
  REFERRAL_BONUS_BDT,
  WITHDRAW_METHODS,
  formatReceiveLabel,
  maskAccountNumber,
  type AdminAuditDeviceInfo,
  type AdminAuditReferredMember,
  type AdminAuditReferrer,
  type AdminAuditTaskCompletion,
  type AdminAuditWithdrawal,
  type AdminBroadcastJob,
  type AdminOverviewPayload,
  type AdminPendingWithdrawal,
  type AdminStats,
  type AdminUserAuditPayload,
  type AdminUserRow,
  type AdminWithdrawalRecord,
  type AdminWithdrawalsSearchPayload,
  type AppBootstrapPayload,
  type AppSettings,
  type GiftCodeItem,
  type ReferralEntry,
  type TaskCategory,
  type TaskItem,
  type TreeBirdPhase,
  type TreeBirdState,
  type UserProfile,
  type WithdrawMethodId,
  type WithdrawalEntry,
} from '../shared/types.ts';

interface LocalDbUser extends UserProfile {}

interface LocalDbTask {
  id: string;
  title: string;
  titleBn: string;
  description: string;
  category: TaskCategory;
  rewardBdt: number;
  dailyLimit: number;
  cooldownSeconds: number;
  actionUrl: string | null;
  adsgramBlockId: string | null;
  sortOrder: number;
  isActive: boolean;
}

interface LocalDbCompletion {
  id: string;
  userId: string;
  taskId: string;
  rewardBdt: number;
  completedDate: string;
  source: string;
  createdAt: string;
}

interface LocalDbReferral extends ReferralEntry {
  referrerId: string;
  referredUserId: string;
}

interface LocalDbWithdrawal extends WithdrawalEntry {
  userId: string;
  processedAt?: string | null;
}

interface LocalDbSchema {
  users: LocalDbUser[];
  tasks: LocalDbTask[];
  completions: LocalDbCompletion[];
  referrals: LocalDbReferral[];
  withdrawals: LocalDbWithdrawal[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'local-db.json');
const SETTINGS_FILE = path.join(DATA_DIR, 'app-settings.json');
const BIRD_STATES_FILE = path.join(DATA_DIR, 'bird-states.json');
const GIFT_CODES_FILE = path.join(DATA_DIR, 'gift-codes.json');
const DEVICE_BINDINGS_FILE = path.join(DATA_DIR, 'device-bindings.json');
const PENDING_REFERRALS_FILE = path.join(DATA_DIR, 'pending-referrals.json');
const CLEANADS_IMPRESSIONS_FILE = path.join(DATA_DIR, 'cleanads-impressions.json');
const CLEANADS_IMPRESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const CLEANADS_IMPRESSION_MAX = 20_000;
const BIRD_EGG_COOLDOWN_MS = 12 * 60 * 60 * 1000; // 12 hours per egg cycle
const PENDING_REFERRAL_TTL_MS = 72 * 60 * 60 * 1000; // 72 hours
export const MINI_APP_CTA_TEXT = 'ইনকাম করুন | LEAF 🍃';
export const DEFAULT_CHANNEL_URL = 'https://t.me/leaftaru';

interface PendingReferralEntry {
  referralCode: string;
  updatedAt: number;
}

const pendingReferralsMemory = new Map<string, PendingReferralEntry>();
let pendingReferralsLoaded = false;
let pendingReferralsFlushTimer: NodeJS.Timeout | null = null;
let pendingReferralsWriting = false;
let pendingReferralsDirty = false;

function ensurePendingReferralsLoaded(): void {
  if (pendingReferralsLoaded) return;
  pendingReferralsLoaded = true;
  try {
    if (fs.existsSync(PENDING_REFERRALS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(PENDING_REFERRALS_FILE, 'utf8')) as unknown;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed as Record<string, PendingReferralEntry>)) {
          if (v && typeof v.updatedAt === 'number') {
            pendingReferralsMemory.set(k, v);
          }
        }
      }
    }
  } catch {
    // Fallback cleanly to empty in-memory map if disk read fails
  }
}

function serializePendingReferrals(): Record<string, PendingReferralEntry> {
  const out: Record<string, PendingReferralEntry> = {};
  for (const [k, v] of pendingReferralsMemory.entries()) {
    out[k] = v;
  }
  return out;
}

function flushPendingReferralsSync(): void {
  if (!pendingReferralsDirty) return;
  pendingReferralsDirty = false;
  if (pendingReferralsFlushTimer) {
    clearTimeout(pendingReferralsFlushTimer);
    pendingReferralsFlushTimer = null;
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${PENDING_REFERRALS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(serializePendingReferrals()), 'utf8');
    fs.renameSync(tmp, PENDING_REFERRALS_FILE);
  } catch (err) {
    console.error('savePendingReferrals disk write error (kept in memory):', err);
  }
}

function schedulePendingReferralsFlush(): void {
  pendingReferralsDirty = true;
  if (pendingReferralsFlushTimer) return;
  pendingReferralsFlushTimer = setTimeout(async () => {
    pendingReferralsFlushTimer = null;
    if (!pendingReferralsDirty || pendingReferralsWriting) return;
    pendingReferralsWriting = true;
    pendingReferralsDirty = false;
    try {
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
      const tmp = `${PENDING_REFERRALS_FILE}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify(serializePendingReferrals()), 'utf8');
      await fs.promises.rename(tmp, PENDING_REFERRALS_FILE);
    } catch (err) {
      console.error('savePendingReferrals disk write error (kept in memory):', err);
    } finally {
      pendingReferralsWriting = false;
      if (pendingReferralsDirty) {
        schedulePendingReferralsFlush();
      }
    }
  }, 2000);
  pendingReferralsFlushTimer.unref?.();
}

export function savePendingReferral(telegramId: number, referralCode: string): void {
  const cleanCode = referralCode.trim().replace(/^ref_/i, '');
  if (!telegramId || !cleanCode) return;
  ensurePendingReferralsLoaded();
  const cutoff = Date.now() - PENDING_REFERRAL_TTL_MS;
  for (const [key, entry] of pendingReferralsMemory.entries()) {
    if (!entry || typeof entry.updatedAt !== 'number' || entry.updatedAt < cutoff) {
      pendingReferralsMemory.delete(key);
    }
  }
  pendingReferralsMemory.set(String(telegramId), { referralCode: cleanCode, updatedAt: Date.now() });
  schedulePendingReferralsFlush();
}

export function getPendingReferral(telegramId: number): string {
  if (!telegramId) return '';
  ensurePendingReferralsLoaded();
  const entry = pendingReferralsMemory.get(String(telegramId));
  if (!entry || Date.now() - entry.updatedAt > PENDING_REFERRAL_TTL_MS) {
    return '';
  }
  return entry.referralCode.trim().replace(/^ref_/i, '');
}

export function clearPendingReferral(telegramId: number): void {
  if (!telegramId) return;
  ensurePendingReferralsLoaded();
  if (pendingReferralsMemory.delete(String(telegramId))) {
    schedulePendingReferralsFlush();
  }
}

interface DeviceBindingRecord {
  ownerTelegramId: number;
  linkedTelegramIds: number[];
  blockedReferralAttempts: number;
  createdAt: string;
  updatedAt: string;
}

function sanitizeDeviceToken(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim();
  return /^[a-zA-Z0-9_-]{16,80}$/.test(cleaned) ? cleaned : '';
}

let deviceBindingsCache: Record<string, DeviceBindingRecord> | null = null;
let deviceBindingsFlushTimer: NodeJS.Timeout | null = null;
let deviceBindingsWriting = false;
let deviceBindingsDirty = false;

function loadDeviceBindings(): Record<string, DeviceBindingRecord> {
  if (deviceBindingsCache !== null) {
    return deviceBindingsCache;
  }
  try {
    if (!fs.existsSync(DEVICE_BINDINGS_FILE)) {
      deviceBindingsCache = {};
      return deviceBindingsCache;
    }
    const parsed = JSON.parse(fs.readFileSync(DEVICE_BINDINGS_FILE, 'utf8')) as unknown;
    deviceBindingsCache =
      parsed && typeof parsed === 'object' ? (parsed as Record<string, DeviceBindingRecord>) : {};
    return deviceBindingsCache;
  } catch {
    deviceBindingsCache = {};
    return deviceBindingsCache;
  }
}

function flushDeviceBindingsSync(): void {
  if (!deviceBindingsDirty || deviceBindingsCache === null) return;
  deviceBindingsDirty = false;
  if (deviceBindingsFlushTimer) {
    clearTimeout(deviceBindingsFlushTimer);
    deviceBindingsFlushTimer = null;
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${DEVICE_BINDINGS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(deviceBindingsCache), 'utf8');
    fs.renameSync(tmp, DEVICE_BINDINGS_FILE);
  } catch (err) {
    console.error('saveDeviceBindings disk write error (kept in memory):', err);
  }
}

function scheduleDeviceBindingsFlush(): void {
  deviceBindingsDirty = true;
  if (deviceBindingsFlushTimer) return;
  deviceBindingsFlushTimer = setTimeout(async () => {
    deviceBindingsFlushTimer = null;
    if (!deviceBindingsDirty || deviceBindingsWriting || deviceBindingsCache === null) return;
    deviceBindingsWriting = true;
    deviceBindingsDirty = false;
    try {
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
      const tmp = `${DEVICE_BINDINGS_FILE}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify(deviceBindingsCache), 'utf8');
      await fs.promises.rename(tmp, DEVICE_BINDINGS_FILE);
    } catch (err) {
      console.error('saveDeviceBindings disk write error (kept in memory):', err);
    } finally {
      deviceBindingsWriting = false;
      if (deviceBindingsDirty) {
        scheduleDeviceBindingsFlush();
      }
    }
  }, 3000);
  deviceBindingsFlushTimer.unref?.();
}

function saveDeviceBindings(records: Record<string, DeviceBindingRecord>): void {
  deviceBindingsCache = records;
  scheduleDeviceBindingsFlush();
}

let cleanAdsImpressionsLoaded = false;
let cleanAdsImpressionsDirty = false;
let cleanAdsImpressionsWriting = false;
let cleanAdsImpressionsFlushTimer: ReturnType<typeof setTimeout> | null = null;
const cleanAdsImpressionsMemory = new Map<string, number>();

function ensureCleanAdsImpressionsLoaded(): void {
  if (cleanAdsImpressionsLoaded) return;
  cleanAdsImpressionsLoaded = true;
  try {
    if (!fs.existsSync(CLEANADS_IMPRESSIONS_FILE)) return;
    const raw = fs.readFileSync(CLEANADS_IMPRESSIONS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, number>;
    if (!parsed || typeof parsed !== 'object') return;
    const cutoff = Date.now() - CLEANADS_IMPRESSION_TTL_MS;
    for (const [k, ts] of Object.entries(parsed)) {
      if (typeof ts === 'number' && Number.isFinite(ts) && ts >= cutoff) {
        cleanAdsImpressionsMemory.set(k, ts);
      }
    }
  } catch {
    // Fallback cleanly to empty in-memory map if disk read fails
  }
}

function serializeCleanAdsImpressions(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, ts] of cleanAdsImpressionsMemory.entries()) {
    out[k] = ts;
  }
  return out;
}

function flushCleanAdsImpressionsSync(): void {
  if (!cleanAdsImpressionsDirty) return;
  cleanAdsImpressionsDirty = false;
  if (cleanAdsImpressionsFlushTimer) {
    clearTimeout(cleanAdsImpressionsFlushTimer);
    cleanAdsImpressionsFlushTimer = null;
  }
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmp = `${CLEANADS_IMPRESSIONS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(serializeCleanAdsImpressions()), 'utf8');
    fs.renameSync(tmp, CLEANADS_IMPRESSIONS_FILE);
  } catch (err) {
    console.error('saveCleanAdsImpressions disk write error (kept in memory):', err);
  }
}

function scheduleCleanAdsImpressionsFlush(): void {
  cleanAdsImpressionsDirty = true;
  if (cleanAdsImpressionsFlushTimer) return;
  cleanAdsImpressionsFlushTimer = setTimeout(async () => {
    cleanAdsImpressionsFlushTimer = null;
    if (!cleanAdsImpressionsDirty || cleanAdsImpressionsWriting) return;
    cleanAdsImpressionsWriting = true;
    cleanAdsImpressionsDirty = false;
    try {
      await fs.promises.mkdir(DATA_DIR, { recursive: true });
      const tmp = `${CLEANADS_IMPRESSIONS_FILE}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify(serializeCleanAdsImpressions()), 'utf8');
      await fs.promises.rename(tmp, CLEANADS_IMPRESSIONS_FILE);
    } catch (err) {
      console.error('saveCleanAdsImpressions disk write error (kept in memory):', err);
    } finally {
      cleanAdsImpressionsWriting = false;
      if (cleanAdsImpressionsDirty) {
        scheduleCleanAdsImpressionsFlush();
      }
    }
  }, 3000);
  cleanAdsImpressionsFlushTimer.unref?.();
}

/**
 * Atomically records a CleanAds impression ID if it has not been processed yet.
 * Returns true on first sight (safe to grant reward), false on duplicate.
 */
export function markCleanAdsImpressionSeen(impId: string): boolean {
  const cleanId = impId.trim();
  if (!cleanId) return false;
  ensureCleanAdsImpressionsLoaded();
  const now = Date.now();
  if (cleanAdsImpressionsMemory.has(cleanId)) {
    return false;
  }
  if (cleanAdsImpressionsMemory.size >= CLEANADS_IMPRESSION_MAX) {
    const cutoff = now - CLEANADS_IMPRESSION_TTL_MS;
    for (const [k, ts] of cleanAdsImpressionsMemory.entries()) {
      if (ts < cutoff) cleanAdsImpressionsMemory.delete(k);
    }
    if (cleanAdsImpressionsMemory.size >= CLEANADS_IMPRESSION_MAX) {
      const oldestKey = cleanAdsImpressionsMemory.keys().next().value;
      if (oldestKey) cleanAdsImpressionsMemory.delete(oldestKey);
    }
  }
  cleanAdsImpressionsMemory.set(cleanId, now);
  scheduleCleanAdsImpressionsFlush();
  return true;
}

if (typeof process !== 'undefined' && process.once) {
  const flushCaches = () => {
    flushPendingReferralsSync();
    flushDeviceBindingsSync();
    flushCleanAdsImpressionsSync();
  };
  process.once('SIGTERM', flushCaches);
  process.once('SIGINT', flushCaches);
  process.once('beforeExit', flushCaches);
}

const DEVICE_CHECK_EXEMPT_IDS = new Set<number>([8779204998, 9258214326]);

function resolveOrBindBrowserDevice(params: {
  telegramId: number;
  incomingToken?: string;
  claimedOwnerTelegramId?: number;
  recordBlockedReferral?: boolean;
}): {
  deviceToken?: string;
  deviceOwnerTelegramId: number | null;
  multiAccountDetected: boolean;
} {
  if (!Number.isSafeInteger(params.telegramId) || params.telegramId <= 0) {
    return {
      deviceToken: undefined,
      deviceOwnerTelegramId: null,
      multiAccountDetected: false,
    };
  }

  if (DEVICE_CHECK_EXEMPT_IDS.has(params.telegramId)) {
    return {
      deviceToken: undefined,
      deviceOwnerTelegramId: null,
      multiAccountDetected: false,
    };
  }

  const all = loadDeviceBindings();
  const cleanToken = sanitizeDeviceToken(params.incomingToken);
  const nowIso = new Date().toISOString();

  if (cleanToken && all[cleanToken]) {
    const rec = all[cleanToken];
    let ownerId = Number(rec.ownerTelegramId || 0);
    let changed = false;
    if (DEVICE_CHECK_EXEMPT_IDS.has(ownerId)) {
      ownerId = params.telegramId;
      rec.ownerTelegramId = params.telegramId;
      changed = true;
    }
    const prevLinkedLen = Array.isArray(rec.linkedTelegramIds) ? rec.linkedTelegramIds.length : 0;
    const linked = Array.isArray(rec.linkedTelegramIds)
      ? rec.linkedTelegramIds.filter((id) => !DEVICE_CHECK_EXEMPT_IDS.has(id))
      : [];
    if (linked.length !== prevLinkedLen) {
      changed = true;
    }
    if (!linked.includes(params.telegramId)) {
      linked.push(params.telegramId);
      changed = true;
    }

    const isMulti = ownerId > 0 && ownerId !== params.telegramId;
    if (isMulti && params.recordBlockedReferral) {
      rec.blockedReferralAttempts = Number(rec.blockedReferralAttempts || 0) + 1;
      changed = true;
    }
    if (changed) {
      rec.linkedTelegramIds = linked;
      rec.updatedAt = nowIso;
      all[cleanToken] = rec;
      saveDeviceBindings(all);
    }

    return {
      deviceToken: cleanToken,
      deviceOwnerTelegramId: ownerId > 0 ? ownerId : params.telegramId,
      multiAccountDetected: isMulti,
    };
  }

  const rawClaimedOwner =
    params.claimedOwnerTelegramId &&
    Number.isSafeInteger(params.claimedOwnerTelegramId) &&
    params.claimedOwnerTelegramId > 0
      ? params.claimedOwnerTelegramId
      : 0;
  const claimedOwner = DEVICE_CHECK_EXEMPT_IDS.has(rawClaimedOwner) ? 0 : rawClaimedOwner;

  const isMultiFromClientCookie = claimedOwner > 0 && claimedOwner !== params.telegramId;
  const effectiveOwner = isMultiFromClientCookie ? claimedOwner : params.telegramId;
  const newToken = cleanToken || crypto.randomUUID();
  const linked = isMultiFromClientCookie
    ? [effectiveOwner, params.telegramId]
    : [params.telegramId];

  all[newToken] = {
    ownerTelegramId: effectiveOwner,
    linkedTelegramIds: linked,
    blockedReferralAttempts: isMultiFromClientCookie && params.recordBlockedReferral ? 1 : 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  saveDeviceBindings(all);

  return {
    deviceToken: newToken,
    deviceOwnerTelegramId: effectiveOwner,
    multiAccountDetected: isMultiFromClientCookie,
  };
}

const EMPTY_APP_SETTINGS: AppSettings = {
  supportUrl: '',
  channelUrl: '',
  paymentGroupUrl: '',
  channelChatId: '',
  paymentGroupChatId: '',
  globalNotice: '',
  autoPaymentPostsEnabled: true,
  minWithdrawReferrals: MIN_WITHDRAW_REFERRALS,
  adsgramBlockId: '',
  adsgramBlockId2: '',
  adsgramTaskBlockId: '',
};

function sanitizeMinWithdrawReferrals(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return MIN_WITHDRAW_REFERRALS;
  return Math.max(0, Math.min(50, Math.round(n)));
}

function sanitizeHttpUrl(raw: unknown): { ok: boolean; value: string } {
  if (typeof raw !== 'string') return { ok: true, value: '' };
  const trimmed = raw.trim().slice(0, 400);
  if (!trimmed) return { ok: true, value: '' };
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return { ok: false, value: '' };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, value: '' };
  }
}

function sanitizeChatId(raw: unknown): { ok: boolean; value: string } {
  if (typeof raw !== 'string') return { ok: true, value: '' };
  const trimmed = raw.trim().slice(0, 64);
  if (!trimmed) return { ok: true, value: '' };
  if (/^(-?\d{5,20}|@[a-zA-Z0-9_]{4,32})$/.test(trimmed)) {
    return { ok: true, value: trimmed };
  }
  return { ok: false, value: '' };
}

function resolveTelegramChatIdentifier(
  url: string,
  explicitChatId?: string,
  envFallback?: string,
): string | null {
  const cleanExplicit = sanitizeChatId(explicitChatId).value;
  if (cleanExplicit) return cleanExplicit;
  const cleanEnv = sanitizeChatId(envFallback).value;
  if (cleanEnv) return cleanEnv;
  const cleanUrl = url.trim();
  if (!cleanUrl) return null;

  // Support https://t.me/c/1234567890/... private group/channel message links -> -1001234567890
  const privateMsgMatch = cleanUrl.match(/^https?:\/\/(?:t\.me|telegram\.me)\/c\/(\d{6,16})(?:\/|$)/i);
  if (privateMsgMatch) {
    return `-100${privateMsgMatch[1]}`;
  }

  const match = cleanUrl.match(/^https?:\/\/(?:t\.me|telegram\.me)\/([a-zA-Z0-9_]{4,32})\/?(?:\?.*)?$/i);
  if (match) {
    const slug = match[1].toLowerCase();
    if (!['share', 'joinchat', 'addstickers', 'addtheme', 's', 'c'].includes(slug)) {
      return `@${match[1]}`;
    }
  }
  return null;
}

function isPrivateTelegramInviteUrl(url: string): boolean {
  const clean = url.trim().toLowerCase();
  return /^https?:\/\/(?:t\.me|telegram\.me)\/(?:\+|joinchat\/)/i.test(clean);
}

function escapeTelegramHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function buildStartWelcomeText(params: {
  firstName?: string;
  balanceBdt: number;
  channelUrl?: string;
  hasPendingReferral?: boolean;
}): string {
  const rawChannel = params.channelUrl || DEFAULT_CHANNEL_URL;
  const safeName = escapeTelegramHtml(params.firstName || 'বন্ধু');
  const safeChannelUrl = escapeTelegramHtml(rawChannel);
  const channelHandleMatch = rawChannel.match(/t\.me\/([a-zA-Z0-9_]{3,})/i);
  const channelLabel =
    channelHandleMatch && !['joinchat', 'c', 's'].includes(channelHandleMatch[1].toLowerCase())
      ? `@${escapeTelegramHtml(channelHandleMatch[1])}`
      : 'অফিসিয়াল চ্যানেল';

  const pendingRefBlock = params.hasPendingReferral
    ? `🎁 <b>রেফারেল বোনাস আনলক!</b>\nনিচের <b>“ইনকাম করুন”</b> বাটনে ক্লিক করলেই আপনি ও আপনার বন্ধু দুজনেই <b>৳১০ বোনাস</b> পাবেন।\n<i>⚠️ শুধু বট স্টার্ট করলে রেফার হবে না, অবশ্যই “ইনকাম করুন” এ ক্লিক করতে হবে (১ ফোনে ১টি অ্যাকাউন্ট)।</i>\n\n`
    : '';

  return (
    `🍃 <b>স্বাগতম, ${safeName}!</b>\n` +
    `<b>Leaf | তরু</b>-তে আপনার দৈনিক আয় শুরু করুন।\n` +
    `──────────────\n` +
    pendingRefBlock +
    `💰 <b>বর্তমান ব্যালেন্স:</b> <code>৳${params.balanceBdt.toFixed(2)}</code>\n` +
    `👥 <b>সহজ রেফার:</b> বন্ধু বট স্টার্ট করে <b>“ইনকাম করুন”</b> এ ক্লিক করলেই <b>আপনি ও বন্ধু দুজনেই পাবেন ৳১০!</b>\n` +
    `📌 <i>শর্ত: ১টি ফোনে শুধু ১টি অ্যাকাউন্ট ব্যবহারযোগ্য।</i>\n\n` +
    `<blockquote>✨ <b>প্রতিদিনের বিশ্বস্ত আয়ের মাধ্যম</b>\n` +
    `• ভিডিও অ্যাড (৳১) ও ভিজিট টাস্ক (৳২)\n` +
    `• দৈনিক চেক-ইন (৳৩) ও স্পনসর টাস্ক (৳০.৯০)\n` +
    `• ট্রি গেম মিস্ট্রি বক্স (৳১ – ৳১০০)</blockquote>\n\n` +
    `💳 <b>উত্তোলন:</b> বিকাশ • নগদ • রকেট • উপায় • Binance • Stars\n` +
    `📢 <b>অফিসিয়াল চ্যানেল:</b> <a href="${safeChannelUrl}">${channelLabel}</a>\n` +
    `──────────────\n` +
    `👇 <i>নিচের “ইনকাম করুন” বাটনে ক্লিক করে আয় শুরু করুন</i>`
  );
}

export function buildStartReplyMarkup(params: {
  launchUrl: string;
  channelUrl?: string;
  inviteLink: string;
}) {
  const cleanChannel = sanitizeHttpUrl(params.channelUrl).value || DEFAULT_CHANNEL_URL;
  const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(
    params.inviteLink,
  )}&text=${encodeURIComponent(
    '🍃 Leaf | তরু — বট স্টার্ট করে “ইনকাম করুন” এ ক্লিক করলেই দুজনেই পাবো ৳১০ বোনাস! বিশ্বস্ত ও দ্রুত পেমেন্ট।',
  )}`;

  return {
    inline_keyboard: [
      [{ text: MINI_APP_CTA_TEXT, web_app: { url: params.launchUrl } }],
      [
        { text: '📢 অফিসিয়াল চ্যানেল', url: cleanChannel },
        { text: '👥 বন্ধুদের ইনভাইট (৳১০)', url: shareUrl },
      ],
    ],
  };
}

function maskTelegramId(id: number): string {
  const s = String(id || '');
  if (s.length <= 4) return '****';
  return `${s.slice(0, 3)}****${s.slice(-3)}`;
}

async function sendTelegramHtmlMessage(params: {
  botToken: string;
  chatId: string;
  text: string;
  appLink: string;
}): Promise<{ ok: boolean; resolvedChatId?: string; description?: string }> {
  const sendOnce = async (targetChatId: string) => {
    const res = await fetch(`https://api.telegram.org/bot${params.botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        chat_id: targetChatId,
        text: params.text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: {
          inline_keyboard: [[{ text: MINI_APP_CTA_TEXT, url: params.appLink }]],
        },
      }),
    });
    return (await res.json()) as {
      ok?: boolean;
      description?: string;
      parameters?: { migrate_to_chat_id?: number };
    };
  };

  const first = await sendOnce(params.chatId);
  if (first.ok) {
    return { ok: true, resolvedChatId: params.chatId };
  }

  const migratedId = first.parameters?.migrate_to_chat_id;
  if (migratedId) {
    const nextChatId = String(migratedId);
    const second = await sendOnce(nextChatId);
    if (second.ok) {
      return { ok: true, resolvedChatId: nextChatId };
    }
    return { ok: false, resolvedChatId: nextChatId, description: second.description };
  }

  return { ok: false, resolvedChatId: params.chatId, description: first.description };
}

const PAYMENT_METHOD_LABELS_BN: Record<WithdrawMethodId, string> = {
  bkash: 'বিকাশ (bKash)',
  nagad: 'নগদ (Nagad)',
  rocket: 'রকেট (Rocket)',
  upay: 'উপায় (Upay)',
  binance: 'বাইনান্স পে (Binance)',
  telegram_stars: 'টেলিগ্রাম স্টারস (Stars)',
};

export async function postWithdrawalToPaymentGroup(params: {
  userName?: string;
  telegramId: number;
  method: WithdrawMethodId;
  amountBdt: number;
  receiveLabel: string;
  accountNumber: string;
  status: 'pending' | 'paid';
}): Promise<boolean> {
  try {
    const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!botToken) {
      console.warn('Payment group post skipped: TELEGRAM_BOT_TOKEN is missing in server .env');
      return false;
    }

    const settings = await getAppSettings();
    const chatId = resolveTelegramChatIdentifier(
      settings.paymentGroupUrl,
      settings.paymentGroupChatId,
      process.env.TELEGRAM_PAYMENT_GROUP_CHAT_ID,
    );
    if (!chatId) {
      console.warn(
        'Payment group post skipped: Payment Group Chat ID (-100...) is missing.',
      );
      return false;
    }

    const methodName = PAYMENT_METHOD_LABELS_BN[params.method] || params.method;
    const botUsername = (
      process.env.TELEGRAM_BOT_USERNAME ||
      process.env.BOT_USERNAME ||
      'leaftaru_bot'
    ).replace(/^@/, '');
    const miniAppShortName =
      (process.env.TELEGRAM_MINI_APP_NAME || process.env.MINI_APP_SHORT_NAME || 'onx').replace(
        /^\/+|\/+$/g,
        '',
      ) || 'onx';
    const appLink = `https://t.me/${botUsername}/${miniAppShortName}`;

    const isPaid = params.status === 'paid';
    const heading = isPaid
      ? '🍃 <b>Leaf | তরু — পেমেন্ট সম্পন্ন!</b> ✅'
      : '🍃 <b>Leaf | তরু — নতুন উইথড্র রিকোয়েস্ট</b> ⏳';
    const statusLine = isPaid
      ? '✅ সফলভাবে পরিশোধিত'
      : '🟡 যাচাই চলমান (পেন্ডিং)';
    const footerNote = isPaid
      ? '🎉 <i>অভিনন্দন! আপনার পেমেন্ট সফলভাবে পাঠানো হয়েছে। নিয়মিত টাস্ক ও অ্যাড দেখে আয় করতে থাকুন!</i>'
      : '⚡ <i>আপনার রিকোয়েস্ট গ্রহণ করা হয়েছে — ভেরিফিকেশন শেষে শীঘ্রই পেমেন্ট সম্পন্ন হবে।</i>';

    const accountFieldLabel =
      params.method === 'telegram_stars'
        ? 'টেলিগ্রাম আইডি'
        : params.method === 'binance'
          ? 'বাইনান্স আইডি'
          : 'অ্যাকাউন্ট নম্বর';

    const extraReceive =
      params.method === 'telegram_stars' || params.method === 'binance'
        ? ` (${escapeTelegramHtml(params.receiveLabel)})`
        : '';

    const divider = '━━━━━━━━━━━━━━━━━━━━';
    const text =
      `${heading}\n` +
      `${divider}\n` +
      `👤 <b>ইউজার আইডি:</b> <code>${escapeTelegramHtml(maskTelegramId(params.telegramId))}</code>\n` +
      `💳 <b>পেমেন্ট মাধ্যম:</b> ${escapeTelegramHtml(methodName)}\n` +
      `💵 <b>টাকার পরিমাণ:</b> <b>৳${params.amountBdt.toFixed(2)}</b>${extraReceive}\n` +
      `📱 <b>${accountFieldLabel}:</b> <code>${escapeTelegramHtml(maskAccountNumber(params.accountNumber))}</code>\n` +
      `📌 <b>স্ট্যাটাস:</b> ${statusLine}\n` +
      `${divider}\n` +
      `${footerNote}`;

    const result = await sendTelegramHtmlMessage({ botToken, chatId, text, appLink });
    if (!result.ok) {
      console.warn('Payment group post failed:', result.description || 'Unknown Telegram error');
      return false;
    }
    if (result.resolvedChatId && result.resolvedChatId !== settings.paymentGroupChatId) {
      // Auto-persist migrated supergroup ID if Telegram upgraded the group
      if (/^-100\d+$/.test(result.resolvedChatId) && settings.paymentGroupChatId !== result.resolvedChatId) {
        await saveAppSettings({ ...settings, paymentGroupChatId: result.resolvedChatId });
      }
    }
    return true;
  } catch (err) {
    console.warn('Payment group post error:', err instanceof Error ? err.message : err);
    return false;
  }
}

async function sendUserWithdrawalStatusDm(params: {
  telegramId: number;
  userName?: string;
  method: WithdrawMethodId;
  amountBdt: number;
  receiveLabel: string;
  accountNumber: string;
  status: 'paid' | 'rejected';
}): Promise<void> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!botToken || !Number.isSafeInteger(params.telegramId) || params.telegramId <= 0) return;

  try {
    const methodName = PAYMENT_METHOD_LABELS_BN[params.method] || params.method;
    const safeName = escapeTelegramHtml(params.userName || 'বন্ধু');
    const maskedAccount = escapeTelegramHtml(maskAccountNumber(params.accountNumber));
    const extraReceive =
      params.method === 'telegram_stars' || params.method === 'binance'
        ? ` (${escapeTelegramHtml(params.receiveLabel)})`
        : '';

    const text =
      params.status === 'paid'
        ? `✅ <b>পেমেন্ট সফলভাবে সম্পন্ন হয়েছে!</b>\n` +
          `──────────────\n` +
          `প্রিয় <b>${safeName}</b>, আপনার <b>Leaf | তরু</b> উইথড্র রিকোয়েস্ট সফলভাবে পরিশোধ করা হয়েছে।\n\n` +
          `<blockquote>💳 <b>মাধ্যম:</b> ${escapeTelegramHtml(methodName)}\n` +
          `💵 <b>পরিমাণ:</b> <b>৳${params.amountBdt.toFixed(2)}</b>${extraReceive}\n` +
          `📱 <b>অ্যাকাউন্ট:</b> <code>${maskedAccount}</code>\n` +
          `📌 <b>স্ট্যাটাস:</b> ✅ পেইড (সম্পন্ন)</blockquote>\n\n` +
          `🎉 <i>আমাদের সাথেই থাকুন — নিয়মিত অ্যাড ও টাস্ক করে আরও আয় করুন!</i>`
        : `⚠️ <b>উইথড্র রিকোয়েস্ট বাতিল ও রিফান্ড</b>\n` +
          `──────────────\n` +
          `প্রিয় <b>${safeName}</b>, আপনার <b>৳${params.amountBdt.toFixed(2)}</b> (${escapeTelegramHtml(
            methodName,
          )} · <code>${maskedAccount}</code>) রিকোয়েস্টটি যাচাইয়ে গৃহীত হয়নি।\n\n` +
          `💰 <b>সম্পূর্ণ টাকা আপনার ওয়ালেট ব্যালেন্সে ফেরত (Refund) দেওয়া হয়েছে।</b>\n` +
          `──────────────\n` +
          `<i>সঠিক অ্যাকাউন্ট দিয়ে আবার চেষ্টা করুন অথবা সাপোর্টে যোগাযোগ করুন।</i>`;

    const replyMarkup = buildBroadcastReplyMarkup({
      includeMiniAppButton: true,
      customButtonText: '',
      customButtonUrl: '',
    });

    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(6000),
      body: JSON.stringify({
        chat_id: params.telegramId,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        text,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
  } catch {
    // Non-blocking user DM notification failure
  }
}

export async function testPaymentGroupPost(
  explicitChatId?: unknown,
  explicitUrl?: unknown,
): Promise<{ ok: boolean; chatId?: string; error?: string }> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!botToken) {
    return {
      ok: false,
      error: 'Server .env-এ TELEGRAM_BOT_TOKEN পাওয়া যায়নি। .env সেট করে pm2 restart দিন।',
    };
  }

  const chatCheck = sanitizeChatId(explicitChatId);
  if (!chatCheck.ok) {
    return {
      ok: false,
      error: 'Payment Group Chat ID অবশ্যই -100... নম্বর অথবা @username হতে হবে।',
    };
  }
  const urlCheck = sanitizeHttpUrl(explicitUrl);
  if (!urlCheck.ok) {
    return { ok: false, error: 'Payment Group Link অবশ্যই https:// দিয়ে শুরু হতে হবে।' };
  }

  const settings = await getAppSettings();
  const effectiveUrl = urlCheck.value || settings.paymentGroupUrl;
  const effectiveExplicitId = chatCheck.value || settings.paymentGroupChatId;
  const chatId = resolveTelegramChatIdentifier(
    effectiveUrl,
    effectiveExplicitId,
    process.env.TELEGRAM_PAYMENT_GROUP_CHAT_ID,
  );

  if (!chatId) {
    if (isPrivateTelegramInviteUrl(effectiveUrl)) {
      return {
        ok: false,
        error:
          'প্রাইভেট ইনভাইট লিংক (t.me/+...) থেকে অটো পোস্ট হয় না। প্রাইভেট গ্রুপে বটকে Admin করে /id লিখুন, তারপর পাওয়া -100... নম্বরটি Payment Group Chat ID ঘরে বসান।',
      };
    }
    return {
      ok: false,
      error: 'Payment Group Chat ID বা পাবলিক @username লিংক আগে দিন।',
    };
  }

  const botUsername = (
    process.env.TELEGRAM_BOT_USERNAME ||
    process.env.BOT_USERNAME ||
    'leaftaru_bot'
  ).replace(/^@/, '');
  const miniAppShortName =
    (process.env.TELEGRAM_MINI_APP_NAME || process.env.MINI_APP_SHORT_NAME || 'onx').replace(
      /^\/+|\/+$/g,
      '',
    ) || 'onx';
  const appLink = `https://t.me/${botUsername}/${miniAppShortName}`;

  try {
    const result = await sendTelegramHtmlMessage({
      botToken,
      chatId,
      appLink,
      text:
        `<b>✅ Leaf | তরু Test Post Successful!</b>\n\n` +
        `এই প্রাইভেট গ্রুপে অটো উইথড্রয়াল পোস্ট সঠিকভাবে কাজ করছে।\n` +
        `🆔 <b>Chat ID:</b> <code>${escapeTelegramHtml(chatId)}</code>`,
    });

    if (!result.ok) {
      const desc = result.description || '';
      if (/CHAT_WRITE_FORBIDDEN|not enough rights|have no rights/i.test(desc)) {
        return {
          ok: false,
          chatId: result.resolvedChatId || chatId,
          error:
            `CHAT_WRITE_FORBIDDEN (${result.resolvedChatId || chatId}): এই গ্রুপ বা চ্যানেলে বটের মেসেজ পাঠানোর পারমিশন নেই। অনুগ্রহ করে @leaftaru_bot-কে Admin করুন এবং “Send Messages / Post Messages” চালু করে দিন।`,
        };
      }
      return {
        ok: false,
        chatId: result.resolvedChatId || chatId,
        error: `Telegram Error (${result.resolvedChatId || chatId}): ${
          desc || 'Could not send message. Make sure the bot is Admin in the group.'
        }`,
      };
    }

    return { ok: true, chatId: result.resolvedChatId || chatId };
  } catch (err) {
    return {
      ok: false,
      chatId,
      error: err instanceof Error ? err.message : 'Network error connecting to Telegram API.',
    };
  }
}

function loadLocalSettings(): AppSettings {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) return { ...EMPTY_APP_SETTINGS };
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) as Partial<AppSettings>;
    return {
      supportUrl: sanitizeHttpUrl(parsed.supportUrl).value,
      channelUrl: sanitizeHttpUrl(parsed.channelUrl).value,
      paymentGroupUrl: sanitizeHttpUrl(parsed.paymentGroupUrl).value,
      channelChatId: sanitizeChatId(parsed.channelChatId).value,
      paymentGroupChatId: sanitizeChatId(parsed.paymentGroupChatId).value,
      globalNotice: typeof parsed.globalNotice === 'string' ? parsed.globalNotice.trim().slice(0, 600) : '',
      autoPaymentPostsEnabled:
        typeof parsed.autoPaymentPostsEnabled === 'boolean' ? parsed.autoPaymentPostsEnabled : true,
      minWithdrawReferrals:
        parsed.minWithdrawReferrals !== undefined
          ? sanitizeMinWithdrawReferrals(parsed.minWithdrawReferrals)
          : MIN_WITHDRAW_REFERRALS,
      adsgramBlockId: normalizeVideoBlockId(parsed.adsgramBlockId, ''),
      adsgramBlockId2: normalizeVideoBlockId(parsed.adsgramBlockId2, ''),
      adsgramTaskBlockId: normalizeTaskBlockId(parsed.adsgramTaskBlockId, ''),
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : undefined,
    };
  } catch {
    return { ...EMPTY_APP_SETTINGS };
  }
}

function saveLocalSettings(settings: AppSettings): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmp = `${SETTINGS_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf8');
  fs.renameSync(tmp, SETTINGS_FILE);
}

let cachedAppSettings: { value: AppSettings; expiresAt: number } | null = null;
let appSettingsInFlight: Promise<AppSettings> | null = null;
const APP_SETTINGS_CACHE_TTL_MS = 30_000;

export async function getAppSettings(): Promise<AppSettings> {
  const now = Date.now();
  if (cachedAppSettings && now < cachedAppSettings.expiresAt) {
    return cachedAppSettings.value;
  }
  if (appSettingsInFlight) {
    return appSettingsInFlight;
  }

  appSettingsInFlight = (async () => {
    const local = loadLocalSettings();
    let resolved: AppSettings = local;
    if (isSupabaseConfigured()) {
      try {
        const supabase = getSupabase();
        const { data, error } = await supabase
          .from('app_settings')
          .select('*')
          .eq('id', 1)
          .maybeSingle();
        if (!error && data) {
          resolved = {
            supportUrl: sanitizeHttpUrl(data.support_url).value,
            channelUrl: sanitizeHttpUrl(data.channel_url).value,
            paymentGroupUrl: sanitizeHttpUrl(data.payment_group_url).value,
            channelChatId:
              sanitizeChatId(data.channel_chat_id).value || local.channelChatId || '',
            paymentGroupChatId:
              sanitizeChatId(data.payment_group_chat_id).value || local.paymentGroupChatId || '',
            globalNotice:
              typeof data.global_notice === 'string'
                ? data.global_notice.trim().slice(0, 600)
                : '',
            autoPaymentPostsEnabled:
              typeof data.auto_payment_posts_enabled === 'boolean'
                ? data.auto_payment_posts_enabled
                : local.autoPaymentPostsEnabled ?? true,
            minWithdrawReferrals:
              data.min_withdraw_referrals !== undefined && data.min_withdraw_referrals !== null
                ? sanitizeMinWithdrawReferrals(data.min_withdraw_referrals)
                : local.minWithdrawReferrals ?? MIN_WITHDRAW_REFERRALS,
            adsgramBlockId:
              normalizeVideoBlockId(data.adsgram_block_id, '') || local.adsgramBlockId || '',
            adsgramBlockId2:
              normalizeVideoBlockId(data.adsgram_block_id_2, '') || local.adsgramBlockId2 || '',
            adsgramTaskBlockId:
              normalizeTaskBlockId(data.adsgram_task_block_id, '') ||
              local.adsgramTaskBlockId ||
              '',
            updatedAt: typeof data.updated_at === 'string' ? data.updated_at : undefined,
          };
        }
      } catch {
        // Fallback to local file if app_settings table is not yet created
      }
    }
    cachedAppSettings = { value: resolved, expiresAt: Date.now() + APP_SETTINGS_CACHE_TTL_MS };
    return resolved;
  })().finally(() => {
    appSettingsInFlight = null;
  });

  return appSettingsInFlight;
}

export async function saveAppSettings(input: Partial<AppSettings>): Promise<{
  ok: boolean;
  error?: string;
  settings?: AppSettings;
}> {
  const support = sanitizeHttpUrl(input.supportUrl);
  const channel = sanitizeHttpUrl(input.channelUrl);
  const payment = sanitizeHttpUrl(input.paymentGroupUrl);
  const channelChat = sanitizeChatId(input.channelChatId);
  const paymentChat = sanitizeChatId(input.paymentGroupChatId);
  if (!support.ok) return { ok: false, error: 'Support link must start with https:// or http://' };
  if (!channel.ok) return { ok: false, error: 'Telegram channel link must start with https:// or http://' };
  if (!payment.ok) return { ok: false, error: 'Payment group link must start with https:// or http://' };
  if (!channelChat.ok) {
    return { ok: false, error: 'Channel Chat ID must be numeric (-100...) or @username' };
  }
  if (!paymentChat.ok) {
    return { ok: false, error: 'Payment Group Chat ID must be numeric (-100...) or @username' };
  }

  const prevLocal = loadLocalSettings();
  const globalNotice =
    typeof input.globalNotice === 'string' ? input.globalNotice.trim().slice(0, 600) : '';
  const autoPaymentPostsEnabled =
    typeof input.autoPaymentPostsEnabled === 'boolean' ? input.autoPaymentPostsEnabled : true;
  const minWithdrawReferrals =
    input.minWithdrawReferrals !== undefined
      ? sanitizeMinWithdrawReferrals(input.minWithdrawReferrals)
      : prevLocal.minWithdrawReferrals ?? MIN_WITHDRAW_REFERRALS;

  const rawAdsPrimary =
    typeof input.adsgramBlockId === 'string'
      ? input.adsgramBlockId.trim()
      : prevLocal.adsgramBlockId || '';
  const rawAdsBackup =
    typeof input.adsgramBlockId2 === 'string'
      ? input.adsgramBlockId2.trim()
      : prevLocal.adsgramBlockId2 || '';
  const rawAdsTask =
    typeof input.adsgramTaskBlockId === 'string'
      ? input.adsgramTaskBlockId.trim()
      : prevLocal.adsgramTaskBlockId || '';

  if (rawAdsPrimary && !normalizeVideoBlockId(rawAdsPrimary, '')) {
    return {
      ok: false,
      error: 'Primary Adsgram Block ID must be numeric (e.g. 66932) or int-XXXX.',
    };
  }
  if (rawAdsBackup && !normalizeVideoBlockId(rawAdsBackup, '')) {
    return {
      ok: false,
      error: 'Backup Adsgram Block ID must be numeric (e.g. 66932) or int-XXXX.',
    };
  }
  if (rawAdsTask && !normalizeTaskBlockId(rawAdsTask, '')) {
    return {
      ok: false,
      error: 'Sponsored Task Block ID must be task-XXXX (e.g. task-66933).',
    };
  }

  const adsgramBlockId = rawAdsPrimary ? normalizeVideoBlockId(rawAdsPrimary, '') : '';
  const adsgramBlockId2 = rawAdsBackup ? normalizeVideoBlockId(rawAdsBackup, '') : '';
  const adsgramTaskBlockId = rawAdsTask ? normalizeTaskBlockId(rawAdsTask, '') : '';

  const updatedAt = new Date().toISOString();
  const nextSettings: AppSettings = {
    supportUrl: support.value,
    channelUrl: channel.value,
    paymentGroupUrl: payment.value,
    channelChatId: channelChat.value,
    paymentGroupChatId: paymentChat.value,
    globalNotice,
    autoPaymentPostsEnabled,
    minWithdrawReferrals,
    adsgramBlockId,
    adsgramBlockId2,
    adsgramTaskBlockId,
    updatedAt,
  };

  saveLocalSettings(nextSettings);
  cachedAppSettings = { value: nextSettings, expiresAt: Date.now() + APP_SETTINGS_CACHE_TTL_MS };

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabase();
      const { error } = await supabase.from('app_settings').upsert(
        {
          id: 1,
          support_url: nextSettings.supportUrl,
          channel_url: nextSettings.channelUrl,
          payment_group_url: nextSettings.paymentGroupUrl,
          channel_chat_id: nextSettings.channelChatId,
          payment_group_chat_id: nextSettings.paymentGroupChatId,
          global_notice: nextSettings.globalNotice,
          auto_payment_posts_enabled: nextSettings.autoPaymentPostsEnabled,
          min_withdraw_referrals: nextSettings.minWithdrawReferrals,
          adsgram_block_id: nextSettings.adsgramBlockId,
          adsgram_block_id_2: nextSettings.adsgramBlockId2,
          adsgram_task_block_id: nextSettings.adsgramTaskBlockId,
          updated_at: updatedAt,
        },
        { onConflict: 'id' },
      );
      if (error) {
        // Fallback if new columns haven't been added in Supabase yet
        await supabase.from('app_settings').upsert(
          {
            id: 1,
            support_url: nextSettings.supportUrl,
            channel_url: nextSettings.channelUrl,
            payment_group_url: nextSettings.paymentGroupUrl,
            global_notice: nextSettings.globalNotice,
            updated_at: updatedAt,
          },
          { onConflict: 'id' },
        );
      }
    } catch {
      // Already saved to local file fallback
    }
  }

  return { ok: true, settings: nextSettings };
}

function normalizeVideoBlockId(raw: unknown, fallback = '66932'): string {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (/^\d+$/.test(clean) && clean !== '1234') return clean;
  if (/^int-\d+$/i.test(clean) && clean.toLowerCase() !== 'int-1234') {
    return clean.toLowerCase();
  }
  return fallback;
}

function normalizeTaskBlockId(raw: unknown, fallback = 'task-66933'): string {
  const clean = typeof raw === 'string' ? raw.trim() : '';
  if (/^task-\d+$/i.test(clean)) return clean.toLowerCase();
  if (/^\d+$/.test(clean)) return `task-${clean}`;
  return fallback;
}

const SEED_TASKS: LocalDbTask[] = [
  {
    id: 'adsgram-reward-1',
    title: 'Watch Reward Video',
    titleBn: 'ভিডিও অ্যাড দেখুন',
    description: 'Watch the full sponsored video without closing early to earn ৳0.80 per ad.',
    category: 'adsgram',
    rewardBdt: 0.8,
    dailyLimit: 999999,
    cooldownSeconds: 15,
    actionUrl: null,
    adsgramBlockId: normalizeVideoBlockId(
      process.env.ADSGRAM_BLOCK_ID || process.env.VITE_ADSGRAM_BLOCK_ID,
      '66932',
    ),
    sortOrder: 1,
    isActive: true,
  },
  {
    id: 'ad-view-special',
    title: 'Ad View Special',
    titleBn: 'Ad View Task 1',
    description: 'লিংক ভিজিট করে সহজেই ৳২.০০ বোনাস জিতে নিন।',
    category: 'social',
    rewardBdt: 2.0,
    dailyLimit: 999999,
    cooldownSeconds: 5 * 60 * 60,
    actionUrl: 'https://asiafilm.org/4/5e41374af5e20288afad65cea8753ac2',
    adsgramBlockId: null,
    sortOrder: 2,
    isActive: true,
  },
  {
    id: 'ad-view-special-2',
    title: 'Ad View Task 2',
    titleBn: 'Ad View Task 2',
    description: 'লিংক ভিজিট করে সহজেই ৳১.০০ বোনাস জিতে নিন।',
    category: 'social',
    rewardBdt: 1.0,
    dailyLimit: 999999,
    cooldownSeconds: 5 * 60 * 60,
    actionUrl: 'https://uplcm.com/4/9508141',
    adsgramBlockId: null,
    sortOrder: 3,
    isActive: true,
  },
  {
    id: 'channel-join-onetime',
    title: 'Join Official Channel',
    titleBn: 'অফিসিয়াল চ্যানেল জয়েন',
    description: 'অফিসিয়াল টেলিগ্রাম চ্যানেলে জয়েন করে একবারেই ৳২.০০ বোনাস নিন।',
    category: 'telegram',
    rewardBdt: 2.0,
    dailyLimit: 1,
    cooldownSeconds: 0,
    actionUrl: null,
    adsgramBlockId: null,
    sortOrder: 4,
    isActive: true,
  },
  {
    id: 'daily-leaf-checkin',
    title: 'Daily Leaf Check-in',
    titleBn: 'দৈনিক পাতা চেক-ইন',
    description: 'Claim your daily login bonus and keep your green streak growing.',
    category: 'daily',
    rewardBdt: 3.0,
    dailyLimit: 1,
    cooldownSeconds: 0,
    actionUrl: null,
    adsgramBlockId: null,
    sortOrder: 5,
    isActive: true,
  },
  {
    id: 'sponsored-task-1',
    title: 'Sponsored Partner Task',
    titleBn: 'স্পনসরড চ্যানেল টাস্ক',
    description: 'Join or open a partner task inside Telegram to earn Taka automatically.',
    category: 'adsgram',
    rewardBdt: 0.9,
    dailyLimit: 999999,
    cooldownSeconds: 10,
    actionUrl: null,
    adsgramBlockId: normalizeTaskBlockId(process.env.ADSGRAM_TASK_BLOCK_ID, 'task-66933'),
    sortOrder: 6,
    isActive: true,
  },
];

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function makeReferralCode(telegramId: number): string {
  const suffix = Math.abs(telegramId).toString(36).toUpperCase().slice(-4).padStart(4, 'L');
  const hash = crypto.createHash('sha1').update(String(telegramId)).digest('hex').slice(0, 4).toUpperCase();
  return `TARU${suffix}${hash}`;
}

export function isSupabaseConfigured(): boolean {
  const url = process.env.SUPABASE_URL?.trim();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return Boolean(
    url &&
      key &&
      url.startsWith('http') &&
      !url.includes('your-project-ref') &&
      !url.includes('YOUR_SUPABASE') &&
      !key.includes('your-supabase') &&
      !key.includes('YOUR_SUPABASE'),
  );
}

class NoopWebSocket {
  close() {}
  send() {}
}

let supabaseClient: SupabaseClient | null = null;
function getSupabase(): SupabaseClient {
  if (!supabaseClient) {
    supabaseClient = createClient(
      process.env.SUPABASE_URL!.trim(),
      process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
      {
        auth: { persistSession: false, autoRefreshToken: false },
        realtime: { transport: NoopWebSocket as unknown as typeof WebSocket },
      },
    );
  }
  return supabaseClient;
}

function loadLocalDb(): LocalDbSchema {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DATA_FILE)) {
    const initial: LocalDbSchema = {
      users: [],
      tasks: SEED_TASKS,
      completions: [],
      referrals: [],
      withdrawals: [],
    };
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalDbSchema>;
    const mockTaskIds = new Set([
      'adsgram-reward-2',
      'join-official-channel',
      'join-community-group',
      'follow-social-page',
    ]);
    const rawTasks =
      Array.isArray(parsed.tasks) && parsed.tasks.length > 0 ? parsed.tasks : SEED_TASKS;
    const sanitizedTasks = rawTasks
      .filter((t) => !mockTaskIds.has(t.id))
      .map((t) => {
        const seed = SEED_TASKS.find((s) => s.id === t.id);
        if (t.id === 'adsgram-reward-1' && seed) {
          return {
            ...t,
            title: seed.title,
            titleBn: seed.titleBn,
            description: seed.description,
            rewardBdt: seed.rewardBdt,
            dailyLimit: seed.dailyLimit,
            adsgramBlockId: normalizeVideoBlockId(t.adsgramBlockId, seed.adsgramBlockId || '66932'),
          };
        }
        if (
          (t.id === 'ad-view-special' ||
            t.id === 'ad-view-special-2' ||
            t.id === 'channel-join-onetime') &&
          seed
        ) {
          return {
            ...seed,
          };
        }
        if (t.id === 'daily-leaf-checkin' && seed) {
          return {
            ...t,
            rewardBdt: seed.rewardBdt,
            sortOrder: seed.sortOrder,
          };
        }
        if (t.id === 'sponsored-task-1' && seed) {
          return {
            ...t,
            rewardBdt: seed.rewardBdt,
            dailyLimit: seed.dailyLimit,
            sortOrder: seed.sortOrder,
            adsgramBlockId: normalizeTaskBlockId(
              t.adsgramBlockId,
              seed.adsgramBlockId || 'task-66933',
            ),
          };
        }
        if (seed && /adsgram|অ্যাডসগ্রাম/i.test(`${t.title} ${t.titleBn} ${t.description}`)) {
          return {
            ...t,
            title: seed.title,
            titleBn: seed.titleBn,
            description: seed.description,
            rewardBdt: seed.rewardBdt,
          };
        }
        return seed ? { ...t, rewardBdt: seed.rewardBdt } : t;
      });
    for (const seed of SEED_TASKS) {
      if (!sanitizedTasks.some((t) => t.id === seed.id)) {
        sanitizedTasks.push({ ...seed });
      }
    }
    const cleanReferrals = (Array.isArray(parsed.referrals) ? parsed.referrals : []).filter(
      (r) => !String(r.referredUserId || '').startsWith('seed-ref-'),
    );
    const cleanWithdrawals = (Array.isArray(parsed.withdrawals) ? parsed.withdrawals : []).filter(
      (w) => w.accountNumber !== '017****4821',
    );
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      tasks: sanitizedTasks,
      completions: Array.isArray(parsed.completions) ? parsed.completions : [],
      referrals: cleanReferrals,
      withdrawals: cleanWithdrawals,
    };
  } catch {
    return {
      users: [],
      tasks: SEED_TASKS,
      completions: [],
      referrals: [],
      withdrawals: [],
    };
  }
}

function saveLocalDb(db: LocalDbSchema): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(db), 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

function mapSupabaseUser(row: Record<string, unknown>): UserProfile {
  const rawAvatar = typeof row.avatar_url === 'string' ? row.avatar_url.trim() : '';
  return {
    id: String(row.id),
    telegramId: Number(row.telegram_id),
    username: String(row.username || ''),
    firstName: String(row.first_name || 'Friend'),
    lastName: String(row.last_name || ''),
    avatarUrl: rawAvatar.startsWith('https://') ? rawAvatar : null,
    referralCode: String(row.referral_code),
    referredBy: row.referred_by ? String(row.referred_by) : null,
    balanceBdt: Number(row.balance_bdt ?? 0),
    totalEarnedBdt: Number(row.total_earned_bdt ?? 0),
    totalWithdrawnBdt: Number(row.total_withdrawn_bdt ?? 0),
    adsWatched: Number(row.ads_watched ?? 0),
    tasksCompleted: Number(row.tasks_completed ?? 0),
    referralCount: Number(row.referral_count ?? 0),
    referralEarningsBdt: Number(row.referral_earnings_bdt ?? 0),
    leafStreak: Number(row.leaf_streak ?? 0),
    treeStage: Number(row.tree_stage ?? 1),
    treeWater: Number(row.tree_water ?? 0),
    treeSunlight: Number(row.tree_sunlight ?? 0),
    treeXp: Number(row.tree_xp ?? 0),
    isBanned: Boolean(row.is_banned),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export interface TelegramIdentityInput {
  telegramId: number;
  username?: string;
  firstName?: string;
  lastName?: string;
  avatarUrl?: string;
  referralCode?: string;
  deviceToken?: string;
  claimedDeviceOwnerId?: number;
  skipDeviceCheck?: boolean;
}

async function notifyReferrerOnTelegram(
  referrerTelegramId: number,
  newUserName: string,
  newBalanceBdt: number,
) {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!botToken || !referrerTelegramId || referrerTelegramId <= 0) return;
  try {
    const replyMarkup = buildBroadcastReplyMarkup({
      includeMiniAppButton: true,
      customButtonText: '',
      customButtonUrl: '',
    });
    const safeName = escapeTelegramHtml(newUserName || 'নতুন বন্ধু');
    await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: referrerTelegramId,
        parse_mode: 'HTML',
        text:
          `🎉 <b>অভিনন্দন! নতুন রেফারেল সফল!</b>\n` +
          `──────────────\n` +
          `👤 <b>নতুন বন্ধু:</b> ${safeName}\n` +
          `🎁 <b>বোনাস প্রাপ্তি:</b> <b>+৳${REFERRAL_BONUS_BDT.toFixed(2)}</b>\n` +
          `💰 <b>বর্তমান ব্যালেন্স:</b> <b>৳${newBalanceBdt.toFixed(2)}</b>\n` +
          `──────────────\n` +
          `🍃 <i>আরও বন্ধুদের শেয়ার করুন এবং প্রতি রেফারে ৳${REFERRAL_BONUS_BDT} করে আয় বাড়ান!</i>`,
        ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
      }),
    });
  } catch {
    // Non-blocking notification failure
  }
}

async function creditReferralInSupabase(
  supabase: ReturnType<typeof getSupabase>,
  referredUserId: string,
  rawCode: string,
): Promise<{ ok: boolean; bonusBdt?: number; error?: string; fatalCode?: boolean }> {
  const cleanCode = rawCode.trim().replace(/^ref_/i, '').toUpperCase();
  if (!cleanCode || !/^[A-Z0-9_-]{3,32}$/.test(cleanCode)) {
    return { ok: false, error: 'Invalid referral code.', fatalCode: true };
  }

  const { data: refResult, error: refErr } = await supabase.rpc('apply_referral_bonus', {
    p_referred_user_id: referredUserId,
    p_referral_code: cleanCode,
  });

  if (!refErr) {
    if (refResult?.ok) {
      return { ok: true, bonusBdt: Number(refResult.bonus_bdt ?? REFERRAL_BONUS_BDT) };
    }
    const errText = typeof refResult?.error === 'string' ? refResult.error : 'Could not apply referral code.';
    const fatalCode = /invalid|already applied/i.test(errText);
    return { ok: false, error: errText, fatalCode };
  }

  console.error('apply_referral_bonus RPC error (using direct fallback):', refErr);

  // Direct atomic fallback if Supabase RPC is missing/overloaded/errored
  const { data: referredUser, error: referredErr } = await supabase
    .from('users')
    .select('id, referred_by, balance_bdt, total_earned_bdt')
    .eq('id', referredUserId)
    .maybeSingle();
  if (referredErr || !referredUser) {
    return { ok: false, error: 'User not found.' };
  }
  if (referredUser.referred_by) {
    return { ok: false, error: 'Referral already applied or user missing.', fatalCode: true };
  }

  const { data: referrerUser, error: referrerErr } = await supabase
    .from('users')
    .select('id, referral_count, balance_bdt, total_earned_bdt, referral_earnings_bdt')
    .ilike('referral_code', cleanCode)
    .maybeSingle();
  if (referrerErr || !referrerUser || referrerUser.id === referredUserId) {
    return { ok: false, error: 'Invalid referral code.', fatalCode: true };
  }

  const { data: existingRef } = await supabase
    .from('referrals')
    .select('id')
    .eq('referred_user_id', referredUserId)
    .maybeSingle();
  if (existingRef) {
    return { ok: false, error: 'Referral already applied.', fatalCode: true };
  }

  const bonus = Number(REFERRAL_BONUS_BDT.toFixed(2));
  const { error: refInsertErr } = await supabase.from('referrals').insert({
    referrer_id: referrerUser.id,
    referred_user_id: referredUserId,
    bonus_bdt: bonus,
    status: 'credited',
  });
  if (refInsertErr) {
    console.error('Referral direct insert error:', refInsertErr);
    if (refInsertErr.code === '23505') {
      return { ok: false, error: 'Referral already applied.', fatalCode: true };
    }
    return { ok: false, error: 'Could not apply referral code.' };
  }

  const nowIso = new Date().toISOString();
  const { data: updatedReferred, error: updReferredErr } = await supabase
    .from('users')
    .update({
      referred_by: referrerUser.id,
      balance_bdt: Number((Number(referredUser.balance_bdt ?? 0) + bonus).toFixed(2)),
      total_earned_bdt: Number((Number(referredUser.total_earned_bdt ?? 0) + bonus).toFixed(2)),
      updated_at: nowIso,
    })
    .eq('id', referredUserId)
    .is('referred_by', null)
    .select('id')
    .maybeSingle();

  if (updReferredErr || !updatedReferred) {
    console.error('Referral referred-user update error (rolling back):', updReferredErr);
    await supabase.from('referrals').delete().eq('referred_user_id', referredUserId);
    return { ok: false, error: 'Could not apply referral code.' };
  }

  // Optimistic retry loop so concurrent referrals to the same referrer never overwrite counts
  let freshReferrer: {
    referral_count: number | string;
    balance_bdt: number | string;
    total_earned_bdt: number | string;
    referral_earnings_bdt: number | string;
  } | null = referrerUser;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) {
      const { data: reloaded } = await supabase
        .from('users')
        .select('referral_count, balance_bdt, total_earned_bdt, referral_earnings_bdt')
        .eq('id', referrerUser.id)
        .maybeSingle();
      freshReferrer = reloaded;
    }
    if (!freshReferrer) break;

    const { data: updatedReferrer, error: updReferrerErr } = await supabase
      .from('users')
      .update({
        balance_bdt: Number((Number(freshReferrer.balance_bdt ?? 0) + bonus).toFixed(2)),
        total_earned_bdt: Number((Number(freshReferrer.total_earned_bdt ?? 0) + bonus).toFixed(2)),
        referral_count: Number(freshReferrer.referral_count ?? 0) + 1,
        referral_earnings_bdt: Number((Number(freshReferrer.referral_earnings_bdt ?? 0) + bonus).toFixed(2)),
        updated_at: nowIso,
      })
      .eq('id', referrerUser.id)
      .eq('referral_count', freshReferrer.referral_count)
      .select('id')
      .maybeSingle();

    if (!updReferrerErr && updatedReferrer) break;
    if (updReferrerErr) {
      console.error('Referral referrer credit error:', updReferrerErr);
      break;
    }
  }

  return { ok: true, bonusBdt: bonus };
}

let cachedActiveTaskRows: { value: Array<Record<string, unknown>>; expiresAt: number } | null = null;
let tasksRowsInFlight: Promise<Array<Record<string, unknown>>> | null = null;
let lastTasksSeedSyncAt = 0;
const TASKS_CACHE_TTL_MS = 60_000;
const TASKS_SYNC_INTERVAL_MS = 5 * 60_000;

async function getCachedActiveTasksRows(
  supabase: ReturnType<typeof getSupabase>,
): Promise<Array<Record<string, unknown>>> {
  const now = Date.now();
  if (cachedActiveTaskRows && now < cachedActiveTaskRows.expiresAt) {
    return cachedActiveTaskRows.value;
  }
  if (tasksRowsInFlight) {
    return tasksRowsInFlight;
  }

  tasksRowsInFlight = (async () => {
    const { data: taskRows } = await supabase
      .from('tasks')
      .select('*')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });

    let effectiveTaskRows = (taskRows || []) as Array<Record<string, unknown>>;

    if (Date.now() - lastTasksSeedSyncAt >= TASKS_SYNC_INTERVAL_MS) {
      lastTasksSeedSyncAt = Date.now();
      const tasksNeedSync = SEED_TASKS.filter((seed) => {
        const existing = effectiveTaskRows.find((t) => String(t.id) === seed.id);
        if (!existing) return true;
        if (Math.abs(Number(existing.reward_bdt) - seed.rewardBdt) > 0.001) return true;
        if (Number(existing.daily_limit) !== seed.dailyLimit) return true;
        if (Number(existing.cooldown_seconds) !== seed.cooldownSeconds) return true;
        if (String(existing.action_url || '') !== String(seed.actionUrl || '')) return true;
        if (Number(existing.sort_order) !== seed.sortOrder) return true;
        if (String(existing.description || '') !== seed.description) return true;
        if (
          seed.id === 'adsgram-reward-1' &&
          normalizeVideoBlockId(existing.adsgram_block_id, '') === ''
        ) {
          return true;
        }
        if (
          seed.id === 'sponsored-task-1' &&
          !/^task-\d+$/i.test(String(existing.adsgram_block_id || '').trim())
        ) {
          return true;
        }
        return false;
      });
      if (tasksNeedSync.length > 0) {
        const { error: upsertErr } = await supabase.from('tasks').upsert(
          tasksNeedSync.map((seed) => ({
            id: seed.id,
            title: seed.title,
            title_bn: seed.titleBn,
            description: seed.description,
            category: seed.category,
            reward_bdt: seed.rewardBdt,
            daily_limit: seed.dailyLimit,
            cooldown_seconds: seed.cooldownSeconds,
            action_url: seed.actionUrl,
            adsgram_block_id: seed.adsgramBlockId,
            sort_order: seed.sortOrder,
            is_active: true,
          })),
          { onConflict: 'id' },
        );
        if (!upsertErr) {
          const { data: refreshedTasks } = await supabase
            .from('tasks')
            .select('*')
            .eq('is_active', true)
            .order('sort_order', { ascending: true });
          if (refreshedTasks) {
            effectiveTaskRows = refreshedTasks as Array<Record<string, unknown>>;
          }
        }
      }
    }

    cachedActiveTaskRows = {
      value: effectiveTaskRows,
      expiresAt: Date.now() + TASKS_CACHE_TTL_MS,
    };
    return effectiveTaskRows;
  })().finally(() => {
    tasksRowsInFlight = null;
  });

  return tasksRowsInFlight;
}

export async function ensureUserAndBootstrap(input: TelegramIdentityInput): Promise<AppBootstrapPayload> {
  const settings = await getAppSettings();
  const botUsername = (process.env.TELEGRAM_BOT_USERNAME || 'leaftaru_bot').replace(/^@/, '');
  const miniAppShortName =
    (process.env.TELEGRAM_MINI_APP_NAME || 'onx').replace(/^\/+|\/+$/g, '') || 'onx';
  const adsgramBlockId =
    normalizeVideoBlockId(settings.adsgramBlockId, '') ||
    normalizeVideoBlockId(process.env.ADSGRAM_BLOCK_ID || process.env.VITE_ADSGRAM_BLOCK_ID, '66932');
  const adsgramBlockId2 =
    normalizeVideoBlockId(settings.adsgramBlockId2, '') ||
    normalizeVideoBlockId(process.env.ADSGRAM_BLOCK_ID_2, adsgramBlockId);
  const adsgramTaskBlockId =
    normalizeTaskBlockId(settings.adsgramTaskBlockId, '') ||
    normalizeTaskBlockId(process.env.ADSGRAM_TASK_BLOCK_ID, 'task-66933');
  let referralJustApplied = false;
  let referralCancelled = false;
  const rawReferralCode = (input.referralCode?.trim() || '').replace(/^ref_/i, '');
  const pendingReferralCode = !input.skipDeviceCheck ? getPendingReferral(input.telegramId) : '';
  const cleanReferralCode = rawReferralCode || pendingReferralCode;

  const deviceCheck = input.skipDeviceCheck
    ? {
        deviceToken: undefined,
        deviceOwnerTelegramId: null,
        multiAccountDetected: false,
      }
    : resolveOrBindBrowserDevice({
        telegramId: input.telegramId,
        incomingToken: input.deviceToken,
        claimedOwnerTelegramId: input.claimedDeviceOwnerId,
        recordBlockedReferral: Boolean(cleanReferralCode),
      });

  if (cleanReferralCode && deviceCheck.multiAccountDetected) {
    referralCancelled = true;
    clearPendingReferral(input.telegramId);
  }

  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const { data: existing, error: findErr } = await supabase
      .from('users')
      .select('*')
      .eq('telegram_id', input.telegramId)
      .maybeSingle();

    if (findErr) {
      console.error('Supabase user lookup error:', findErr.message);
      throw new Error('Unable to load user profile.');
    }

    let userRow = existing;
    let isNewlyCreatedUser = false;
    if (!userRow) {
      isNewlyCreatedUser = true;
      const code = makeReferralCode(input.telegramId);
      const { data: inserted, error: insErr } = await supabase
        .from('users')
        .insert({
          telegram_id: input.telegramId,
          username: input.username || `user_${input.telegramId}`,
          first_name: input.firstName || 'Leaf Earner',
          last_name: input.lastName || '',
          avatar_url: input.avatarUrl || null,
          referral_code: code,
        })
        .select('*')
        .single();
      if (insErr) {
        console.error('Supabase user insert error:', insErr.message);
        throw new Error('Unable to create user profile.');
      }
      userRow = inserted;
    } else if (input.avatarUrl && userRow.avatar_url !== input.avatarUrl) {
      const { data: updatedAvatar } = await supabase
        .from('users')
        .update({ avatar_url: input.avatarUrl, updated_at: new Date().toISOString() })
        .eq('id', userRow.id)
        .select('*')
        .maybeSingle();
      if (updatedAvatar) userRow = updatedAvatar;
    }

    const createdMs = Date.parse(String(userRow.created_at || ''));
    const hasNoPriorActivity =
      Number(userRow.ads_watched ?? 0) === 0 && Number(userRow.tasks_completed ?? 0) === 0;
    const withinGraceWindow =
      !Number.isFinite(createdMs) || Date.now() - createdMs <= 7 * 24 * 60 * 60 * 1000;
    const eligibleForFirstMiniAppReferral =
      !userRow.referred_by && (isNewlyCreatedUser || hasNoPriorActivity || withinGraceWindow);

    if (userRow.referred_by && !input.skipDeviceCheck) {
      clearPendingReferral(input.telegramId);
    }

    if (
      cleanReferralCode &&
      !input.skipDeviceCheck &&
      !deviceCheck.multiAccountDetected &&
      !userRow.referred_by &&
      eligibleForFirstMiniAppReferral
    ) {
      const refResult = await creditReferralInSupabase(supabase, userRow.id, cleanReferralCode);
      const { data: refreshed } = await supabase
        .from('users')
        .select('*')
        .eq('id', userRow.id)
        .single();
      if (refreshed) userRow = refreshed;
      if (refResult.ok && userRow.referred_by) {
        referralJustApplied = true;
        clearPendingReferral(input.telegramId);
        const { data: referrerRow } = await supabase
          .from('users')
          .select('telegram_id, balance_bdt')
          .eq('id', userRow.referred_by)
          .maybeSingle();
        if (referrerRow?.telegram_id) {
          void notifyReferrerOnTelegram(
            Number(referrerRow.telegram_id),
            String(userRow.first_name || 'New Member'),
            Number(referrerRow.balance_bdt || 0),
          );
        }
      } else if (refResult.fatalCode) {
        clearPendingReferral(input.telegramId);
      } else {
        console.error('Referral apply skipped/failed for telegramId:', input.telegramId, refResult.error);
      }
    }

    const user = mapSupabaseUser(userRow);

    const [taskRows, { data: completionRows }, { data: refRows }, { data: wdRows }] =
      await Promise.all([
        getCachedActiveTasksRows(supabase),
        supabase
          .from('task_completions')
          .select('task_id')
          .eq('user_id', user.id)
          .eq('completed_date', todayStr()),
        supabase
          .from('referrals')
          .select('id, bonus_bdt, status, created_at, referred:referred_user_id(first_name, username, telegram_id)')
          .eq('referrer_id', user.id)
          .order('created_at', { ascending: false })
          .limit(30),
        supabase
          .from('withdrawals')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(30),
      ]);

    const effectiveTaskRows = taskRows;

    const counts = new Map<string, number>();
    for (const c of completionRows || []) {
      const id = String(c.task_id);
      counts.set(id, (counts.get(id) || 0) + 1);
    }

    const cooldownTaskIds = effectiveTaskRows
      .filter((t) => Number(t.cooldown_seconds || 0) >= 60)
      .map((t) => String(t.id));

    const latestCompletionMsByTask = new Map<string, number>();
    if (cooldownTaskIds.length > 0) {
      const { data: recentCooldownRows } = await supabase
        .from('task_completions')
        .select('task_id, created_at')
        .eq('user_id', user.id)
        .in('task_id', cooldownTaskIds)
        .order('created_at', { ascending: false })
        .limit(20);
      for (const row of recentCooldownRows || []) {
        const id = String(row.task_id);
        const ms = Date.parse(String(row.created_at || ''));
        if (Number.isFinite(ms) && !latestCompletionMsByTask.has(id)) {
          latestCompletionMsByTask.set(id, ms);
        }
      }
    }

    const oneTimeTaskIds = effectiveTaskRows
      .filter((t) => t.category === 'telegram')
      .map((t) => String(t.id));
    const oneTimeCompletedSet = new Set<string>();
    if (oneTimeTaskIds.length > 0) {
      const { data: oneTimeRows } = await supabase
        .from('task_completions')
        .select('task_id')
        .eq('user_id', user.id)
        .in('task_id', oneTimeTaskIds);
      for (const row of oneTimeRows || []) {
        oneTimeCompletedSet.add(String(row.task_id));
      }
    }

    const nowMs = Date.now();
    const tasks: TaskItem[] = effectiveTaskRows.map((t) => {
      const id = String(t.id);
      const cooldownSeconds = Number(t.cooldown_seconds || 0);
      const lastMs = latestCompletionMsByTask.get(id);
      const nextMs =
        cooldownSeconds >= 60 && lastMs !== undefined ? lastMs + cooldownSeconds * 1000 : 0;
      const nextAvailableAt = nextMs > nowMs ? new Date(nextMs).toISOString() : null;
      const isOneTimeDone = t.category === 'telegram' && oneTimeCompletedSet.has(id);

      return {
        id,
        title: String(t.title),
        titleBn: String(t.title_bn || t.title),
        description: String(t.description),
        category: t.category as TaskCategory,
        rewardBdt: Number(t.reward_bdt),
        dailyLimit: t.category === 'adsgram' ? 999999 : Number(t.daily_limit),
        completedToday: isOneTimeDone ? Math.max(1, counts.get(id) || 0) : counts.get(id) || 0,
        cooldownSeconds,
        nextAvailableAt,
        actionUrl: t.action_url ? String(t.action_url) : null,
        adsgramBlockId:
          id === 'sponsored-task-1'
            ? settings.adsgramTaskBlockId
              ? adsgramTaskBlockId
              : normalizeTaskBlockId(t.adsgram_block_id, adsgramTaskBlockId)
            : t.category === 'adsgram'
              ? settings.adsgramBlockId && id === 'adsgram-reward-1'
                ? adsgramBlockId
                : normalizeVideoBlockId(
                    t.adsgram_block_id,
                    id === 'adsgram-reward-2' ? adsgramBlockId2 : adsgramBlockId,
                  )
              : null,
      };
    });

    const referrals: ReferralEntry[] = (refRows || []).map((r) => {
      const joined = (r.referred || {}) as {
        first_name?: string;
        username?: string;
        telegram_id?: number;
      };
      return {
        id: String(r.id),
        referredName: joined.first_name || 'Member',
        referredUsername: joined.username || '',
        referredTelegramId: joined.telegram_id ? Number(joined.telegram_id) : null,
        bonusBdt: Number(r.bonus_bdt),
        status: r.status as 'pending' | 'credited' | 'rejected',
        createdAt: String(r.created_at),
      };
    });

    const withdrawals: WithdrawalEntry[] = (wdRows || []).map((w) => ({
      id: String(w.id),
      method: w.method as WithdrawMethodId,
      amountBdt: Number(w.amount_bdt),
      receiveLabel: String(w.receive_label),
      accountNumber: String(w.account_number),
      status: w.status as 'pending' | 'approved' | 'paid' | 'rejected',
      createdAt: String(w.created_at),
    }));

    const birdState = getBirdStateForUser(user.telegramId);
    return {
      user,
      tasks,
      referrals,
      withdrawals,
      birdState,
      botUsername,
      miniAppShortName,
      adsgramBlockId,
      adsgramBlockId2,
      adsgramTaskBlockId,
      referralBonusBdt: REFERRAL_BONUS_BDT,
      referralJustApplied,
      referralCancelled,
      multiAccountDetected: deviceCheck.multiAccountDetected,
      deviceToken: deviceCheck.deviceToken,
      deviceOwnerTelegramId: deviceCheck.deviceOwnerTelegramId,
      settings,
    };
  }

  // Local persistent JSON store fallback (zero mock/sample data)
  const db = loadLocalDb();
  let user = db.users.find((u) => u.telegramId === input.telegramId);
  let isNewlyCreatedLocal = false;
  if (!user) {
    isNewlyCreatedLocal = true;
    user = {
      id: crypto.randomUUID(),
      telegramId: input.telegramId,
      username: input.username || `user_${input.telegramId}`,
      firstName: input.firstName || 'Member',
      lastName: input.lastName || '',
      avatarUrl: input.avatarUrl || null,
      referralCode: makeReferralCode(input.telegramId),
      referredBy: null,
      balanceBdt: 0,
      totalEarnedBdt: 0,
      totalWithdrawnBdt: 0,
      adsWatched: 0,
      tasksCompleted: 0,
      referralCount: 0,
      referralEarningsBdt: 0,
      leafStreak: 0,
      treeStage: 1,
      treeWater: 0,
      treeSunlight: 0,
      treeXp: 0,
      createdAt: new Date().toISOString(),
    };
    db.users.push(user);
    saveLocalDb(db);
  } else if (input.avatarUrl && user.avatarUrl !== input.avatarUrl) {
    user.avatarUrl = input.avatarUrl;
    saveLocalDb(db);
  }

  const localCreatedMs = Date.parse(String(user.createdAt || ''));
  const hasNoLocalActivity = user.adsWatched === 0 && user.tasksCompleted === 0;
  const withinLocalGraceWindow =
    !Number.isFinite(localCreatedMs) || Date.now() - localCreatedMs <= 7 * 24 * 60 * 60 * 1000;
  const eligibleLocalReferral =
    !user.referredBy && (isNewlyCreatedLocal || hasNoLocalActivity || withinLocalGraceWindow);

  if (user.referredBy && !input.skipDeviceCheck) {
    clearPendingReferral(input.telegramId);
  }

  if (
    cleanReferralCode &&
    !input.skipDeviceCheck &&
    !deviceCheck.multiAccountDetected &&
    !user.referredBy &&
    eligibleLocalReferral
  ) {
    const referrer = db.users.find(
      (u) => u.referralCode.toUpperCase() === cleanReferralCode.toUpperCase() && u.id !== user!.id,
    );
    if (referrer) {
      user.referredBy = referrer.id;
      user.balanceBdt = Number((user.balanceBdt + REFERRAL_BONUS_BDT).toFixed(2));
      user.totalEarnedBdt = Number((user.totalEarnedBdt + REFERRAL_BONUS_BDT).toFixed(2));
      referralJustApplied = true;
      clearPendingReferral(input.telegramId);
      referrer.balanceBdt = Number((referrer.balanceBdt + REFERRAL_BONUS_BDT).toFixed(2));
      referrer.totalEarnedBdt = Number((referrer.totalEarnedBdt + REFERRAL_BONUS_BDT).toFixed(2));
      referrer.referralCount += 1;
      referrer.referralEarningsBdt = Number((referrer.referralEarningsBdt + REFERRAL_BONUS_BDT).toFixed(2));
      void notifyReferrerOnTelegram(referrer.telegramId, user.firstName, referrer.balanceBdt);
      db.referrals.unshift({
        id: crypto.randomUUID(),
        referrerId: referrer.id,
        referredUserId: user.id,
        referredName: user.firstName,
        referredUsername: user.username,
        referredTelegramId: user.telegramId,
        bonusBdt: REFERRAL_BONUS_BDT,
        status: 'credited',
        createdAt: new Date().toISOString(),
      });
      saveLocalDb(db);
    }
  }

  const today = todayStr();
  const counts = new Map<string, number>();
  const latestCompletionMsByTask = new Map<string, number>();
  for (const c of db.completions) {
    if (c.userId !== user.id) continue;
    if (c.completedDate === today) {
      counts.set(c.taskId, (counts.get(c.taskId) || 0) + 1);
    }
    const ms = Date.parse(c.createdAt || '');
    if (Number.isFinite(ms)) {
      const prev = latestCompletionMsByTask.get(c.taskId) || 0;
      if (ms > prev) latestCompletionMsByTask.set(c.taskId, ms);
    }
  }

  const nowMs = Date.now();
  const tasks: TaskItem[] = db.tasks
    .filter((t) => t.isActive)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((t) => {
      const lastMs = latestCompletionMsByTask.get(t.id);
      const nextMs =
        t.cooldownSeconds >= 60 && lastMs !== undefined
          ? lastMs + t.cooldownSeconds * 1000
          : 0;
      const nextAvailableAt = nextMs > nowMs ? new Date(nextMs).toISOString() : null;

      const isOneTimeDone =
        t.category === 'telegram' &&
        db.completions.some((c) => c.userId === user.id && c.taskId === t.id);

      return {
        id: t.id,
        title: t.title,
        titleBn: t.titleBn,
        description: t.description,
        category: t.category,
        rewardBdt: t.rewardBdt,
        dailyLimit: t.category === 'adsgram' ? 999999 : t.dailyLimit,
        completedToday: isOneTimeDone ? Math.max(1, counts.get(t.id) || 0) : counts.get(t.id) || 0,
        cooldownSeconds: t.cooldownSeconds,
        nextAvailableAt,
        actionUrl: t.actionUrl,
        adsgramBlockId:
          t.id === 'sponsored-task-1'
            ? settings.adsgramTaskBlockId
              ? adsgramTaskBlockId
              : normalizeTaskBlockId(t.adsgramBlockId, adsgramTaskBlockId)
            : t.category === 'adsgram'
              ? settings.adsgramBlockId && t.id === 'adsgram-reward-1'
                ? adsgramBlockId
                : normalizeVideoBlockId(
                    t.adsgramBlockId,
                    t.id === 'adsgram-reward-2' ? adsgramBlockId2 : adsgramBlockId,
                  )
              : null,
      };
    });

  const userMapById = new Map(db.users.map((u) => [u.id, u]));
  const referrals: ReferralEntry[] = db.referrals
    .filter((r) => r.referrerId === user!.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 30)
    .map((r) => ({
      id: r.id,
      referredName: r.referredName,
      referredUsername: r.referredUsername,
      referredTelegramId:
        r.referredTelegramId ?? userMapById.get(r.referredUserId)?.telegramId ?? null,
      bonusBdt: r.bonusBdt,
      status: r.status,
      createdAt: r.createdAt,
    }));

  const withdrawals: WithdrawalEntry[] = db.withdrawals
    .filter((w) => w.userId === user!.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 30)
    .map(({ id, method, amountBdt, receiveLabel, accountNumber, status, createdAt }) => ({
      id,
      method,
      amountBdt,
      receiveLabel,
      accountNumber,
      status,
      createdAt,
    }));

  const birdState = getBirdStateForUser(user.telegramId);
  return {
    user,
    tasks,
    referrals,
    withdrawals,
    birdState,
    botUsername,
    miniAppShortName,
    adsgramBlockId,
    adsgramBlockId2,
    adsgramTaskBlockId,
    referralBonusBdt: REFERRAL_BONUS_BDT,
    referralJustApplied,
    referralCancelled,
    multiAccountDetected: deviceCheck.multiAccountDetected,
    deviceToken: deviceCheck.deviceToken,
    deviceOwnerTelegramId: deviceCheck.deviceOwnerTelegramId,
    settings,
  };
}

export async function completeTaskForUser(
  telegramId: number,
  taskId: string,
  source = 'miniapp',
): Promise<{ ok: boolean; error?: string; rewardBdt?: number; payload?: AppBootstrapPayload }> {
  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const { data: userRow } = await supabase
      .from('users')
      .select('id, is_banned, ads_watched')
      .eq('telegram_id', telegramId)
      .maybeSingle();
    if (!userRow) return { ok: false, error: 'User not found.' };
    if (userRow.is_banned) return { ok: false, error: 'Your account has been suspended.' };
    const beforeAdsWatched = Number(userRow.ads_watched ?? 0);

    const matchedSeed = SEED_TASKS.find((s) => s.id === taskId);
    if (matchedSeed) {
      await supabase.from('tasks').upsert(
        {
          id: matchedSeed.id,
          title: matchedSeed.title,
          title_bn: matchedSeed.titleBn,
          description: matchedSeed.description,
          category: matchedSeed.category,
          reward_bdt: matchedSeed.rewardBdt,
          daily_limit: matchedSeed.dailyLimit,
          cooldown_seconds: matchedSeed.cooldownSeconds,
          action_url: matchedSeed.actionUrl,
          adsgram_block_id: matchedSeed.adsgramBlockId,
          sort_order: matchedSeed.sortOrder,
          is_active: true,
        },
        { onConflict: 'id' },
      );
    }

    const { data: taskRow } = await supabase
      .from('tasks')
      .select('cooldown_seconds, category')
      .eq('id', taskId)
      .maybeSingle();
    if (taskRow?.category === 'telegram') {
      const { data: existingOneTime } = await supabase
        .from('task_completions')
        .select('id')
        .eq('user_id', userRow.id)
        .eq('task_id', taskId)
        .limit(1)
        .maybeSingle();
      if (existingOneTime) {
        return { ok: false, error: 'এই ওয়ান-টাইম টাস্কটি ইতোমধ্যে সম্পন্ন হয়েছে।' };
      }
    }
    const cooldownSeconds = Number(taskRow?.cooldown_seconds || 0);
    if (cooldownSeconds >= 60) {
      const { data: latestRow } = await supabase
        .from('task_completions')
        .select('created_at')
        .eq('user_id', userRow.id)
        .eq('task_id', taskId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      const lastMs = latestRow?.created_at ? Date.parse(String(latestRow.created_at)) : 0;
      if (Number.isFinite(lastMs) && lastMs > 0 && Date.now() - lastMs < cooldownSeconds * 1000) {
        const hours = Math.max(1, Math.round(cooldownSeconds / 3600));
        return { ok: false, error: `এই টাস্কটি ${hours} ঘণ্টা পর আবার পাওয়া যাবে।` };
      }
    }

    const { data: result, error } = await supabase.rpc('complete_task_and_credit', {
      p_user_id: userRow.id,
      p_task_id: taskId,
      p_source: source,
    });
    if (error || !result?.ok) {
      return { ok: false, error: result?.error || 'Could not complete task.' };
    }

    // Ensure every completed task increments ads_watched (without double-counting if RPC already did)
    const { data: afterRow } = await supabase
      .from('users')
      .select('ads_watched')
      .eq('id', userRow.id)
      .maybeSingle();
    if (afterRow && Number(afterRow.ads_watched ?? 0) <= beforeAdsWatched) {
      await supabase
        .from('users')
        .update({
          ads_watched: beforeAdsWatched + 1,
          updated_at: new Date().toISOString(),
        })
        .eq('id', userRow.id);
    }

    const payload = await ensureUserAndBootstrap({ telegramId });
    return { ok: true, rewardBdt: Number(result.reward_bdt), payload };
  }

  const db = loadLocalDb();
  const user = db.users.find((u) => u.telegramId === telegramId);
  if (!user) return { ok: false, error: 'User not found.' };
  if (user.isBanned) return { ok: false, error: 'Your account has been suspended.' };

  const task = db.tasks.find((t) => t.id === taskId && t.isActive);
  if (!task) return { ok: false, error: 'Task not found.' };

  if (
    task.category === 'telegram' &&
    db.completions.some((c) => c.userId === user.id && c.taskId === taskId)
  ) {
    return { ok: false, error: 'এই ওয়ান-টাইম টাস্কটি ইতোমধ্যে সম্পন্ন হয়েছে।' };
  }

  if (task.cooldownSeconds >= 60) {
    let latestMs = 0;
    for (const c of db.completions) {
      if (c.userId === user.id && c.taskId === taskId) {
        const ms = Date.parse(c.createdAt || '');
        if (Number.isFinite(ms) && ms > latestMs) latestMs = ms;
      }
    }
    if (latestMs > 0 && Date.now() - latestMs < task.cooldownSeconds * 1000) {
      const hours = Math.max(1, Math.round(task.cooldownSeconds / 3600));
      return { ok: false, error: `এই টাস্কটি ${hours} ঘণ্টা পর আবার পাওয়া যাবে।` };
    }
  }

  const today = todayStr();
  const doneToday = db.completions.filter(
    (c) => c.userId === user.id && c.taskId === taskId && c.completedDate === today,
  ).length;
  if (task.category !== 'adsgram' && task.dailyLimit > 0 && doneToday >= task.dailyLimit) {
    return { ok: false, error: 'Daily limit reached for this task.' };
  }

  db.completions.push({
    id: crypto.randomUUID(),
    userId: user.id,
    taskId: task.id,
    rewardBdt: task.rewardBdt,
    completedDate: today,
    source,
    createdAt: new Date().toISOString(),
  });

  user.balanceBdt = Number((user.balanceBdt + task.rewardBdt).toFixed(2));
  user.totalEarnedBdt = Number((user.totalEarnedBdt + task.rewardBdt).toFixed(2));
  user.tasksCompleted += 1;
  user.adsWatched += 1;
  if (task.category === 'daily') user.leafStreak += 1;
  user.treeXp += task.category === 'adsgram' ? 25 : 40;
  user.treeStage = Math.min(5, Math.max(1, 1 + Math.floor(user.treeXp / 180)));
  user.treeSunlight = Math.min(100, user.treeSunlight + 6);

  saveLocalDb(db);
  const payload = await ensureUserAndBootstrap({ telegramId });
  return { ok: true, rewardBdt: task.rewardBdt, payload };
}

export async function createWithdrawalForUser(
  telegramId: number,
  method: WithdrawMethodId,
  amountBdt: number,
  accountNumber: string,
  isAdmin = false,
): Promise<{ ok: boolean; error?: string; payload?: AppBootstrapPayload }> {
  const methodCfg = WITHDRAW_METHODS.find((m) => m.id === method);
  if (!methodCfg) return { ok: false, error: 'Invalid payment method.' };

  const cleanAccount = accountNumber.trim().slice(0, 80);
  if (cleanAccount.length < 4) {
    return { ok: false, error: 'Please enter a valid account number or username.' };
  }

  const normalizedAmount = Number(amountBdt.toFixed(2));
  if (!Number.isFinite(normalizedAmount) || normalizedAmount < methodCfg.minBdt) {
    return { ok: false, error: `Minimum withdrawal for ${methodCfg.name} is ৳${methodCfg.minBdt}.` };
  }

  const receiveLabel = formatReceiveLabel(method, normalizedAmount);
  const settings = await getAppSettings();
  const requiredReferrals = sanitizeMinWithdrawReferrals(settings.minWithdrawReferrals);

  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const { data: userRow } = await supabase
      .from('users')
      .select('id, is_banned, referral_count, balance_bdt, total_withdrawn_bdt, first_name, last_name')
      .eq('telegram_id', telegramId)
      .maybeSingle();
    if (!userRow) return { ok: false, error: 'User not found.' };
    if (userRow.is_banned) return { ok: false, error: 'Your account has been suspended.' };
    const userRefCount = Number(userRow.referral_count ?? 0);
    if (!isAdmin && requiredReferrals > 0 && userRefCount < requiredReferrals) {
      return {
        ok: false,
        error: `উইথড্র করতে কমপক্ষে ${requiredReferrals}টি সফল রেফারেল প্রয়োজন (আপনার রেফার: ${userRefCount}/${requiredReferrals})।`,
      };
    }

    const allowReferralBypassInRpc = isAdmin || userRefCount >= requiredReferrals;
    const { data: result, error } = await supabase.rpc('request_withdrawal', {
      p_user_id: userRow.id,
      p_method: method,
      p_amount_bdt: normalizedAmount,
      p_account_number: cleanAccount,
      p_receive_label: receiveLabel,
      p_bypass_referral: allowReferralBypassInRpc,
    });

    if (error) {
      console.error('request_withdrawal RPC error (using direct atomic fallback):', error);
    }

    const referralBlockedInRpc =
      allowReferralBypassInRpc &&
      result &&
      !result.ok &&
      typeof result.error === 'string' &&
      /referral/i.test(result.error);

    if (error || referralBlockedInRpc) {
      let freshUser: { balance_bdt: number | string; total_withdrawn_bdt: number | string } | null = {
        balance_bdt: userRow.balance_bdt,
        total_withdrawn_bdt: userRow.total_withdrawn_bdt,
      };
      let debited = false;
      let debitedFromBal = 0;
      let debitedFromWithdrawn = 0;

      for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) {
          const { data: reloaded } = await supabase
            .from('users')
            .select('balance_bdt, total_withdrawn_bdt')
            .eq('id', userRow.id)
            .maybeSingle();
          freshUser = reloaded;
        }
        if (!freshUser) {
          return { ok: false, error: 'User not found.' };
        }

        const currentBal = Number(freshUser.balance_bdt ?? 0);
        const currentWithdrawn = Number(freshUser.total_withdrawn_bdt ?? 0);
        if (currentBal < normalizedAmount) {
          return { ok: false, error: 'Insufficient balance.' };
        }

        const nextBal = Number((currentBal - normalizedAmount).toFixed(2));
        const nextWithdrawn = Number((currentWithdrawn + normalizedAmount).toFixed(2));
        const { data: updated, error: debitErr } = await supabase
          .from('users')
          .update({
            balance_bdt: nextBal,
            total_withdrawn_bdt: nextWithdrawn,
            updated_at: new Date().toISOString(),
          })
          .eq('id', userRow.id)
          .eq('balance_bdt', freshUser.balance_bdt)
          .gte('balance_bdt', normalizedAmount)
          .select('id')
          .maybeSingle();

        if (debitErr) {
          console.error('Withdrawal direct debit error:', debitErr);
          return { ok: false, error: 'Could not process withdrawal. Please try again.' };
        }
        if (updated) {
          debited = true;
          debitedFromBal = currentBal;
          debitedFromWithdrawn = currentWithdrawn;
          break;
        }
      }

      if (!debited) {
        return { ok: false, error: 'Please try again in a moment.' };
      }

      const { error: insertErr } = await supabase.from('withdrawals').insert({
        user_id: userRow.id,
        method,
        amount_bdt: normalizedAmount,
        account_number: cleanAccount,
        receive_label: receiveLabel,
        status: 'pending',
      });
      if (insertErr) {
        console.error('Withdrawal direct insert error (refunding balance):', insertErr);
        await supabase
          .from('users')
          .update({
            balance_bdt: Number(debitedFromBal.toFixed(2)),
            total_withdrawn_bdt: Number(debitedFromWithdrawn.toFixed(2)),
            updated_at: new Date().toISOString(),
          })
          .eq('id', userRow.id);
        return { ok: false, error: 'Could not process withdrawal.' };
      }
    } else if (!result?.ok) {
      return { ok: false, error: result?.error || 'Could not process withdrawal.' };
    }

    await postWithdrawalToPaymentGroup({
      userName: `${String(userRow.first_name || 'Member')} ${String(userRow.last_name || '')}`.trim(),
      telegramId,
      method,
      amountBdt: normalizedAmount,
      receiveLabel,
      accountNumber: cleanAccount,
      status: 'pending',
    });
    const payload = await ensureUserAndBootstrap({ telegramId });
    return { ok: true, payload };
  }

  const db = loadLocalDb();
  const user = db.users.find((u) => u.telegramId === telegramId);
  if (!user) return { ok: false, error: 'User not found.' };
  if (user.isBanned) return { ok: false, error: 'Your account has been suspended.' };
  if (!isAdmin && requiredReferrals > 0 && user.referralCount < requiredReferrals) {
    return {
      ok: false,
      error: `উইথড্র করতে কমপক্ষে ${requiredReferrals}টি সফল রেফারেল প্রয়োজন (আপনার রেফার: ${user.referralCount}/${requiredReferrals})।`,
    };
  }

  if (user.balanceBdt < normalizedAmount) {
    return { ok: false, error: 'Insufficient balance for this withdrawal.' };
  }

  user.balanceBdt = Number((user.balanceBdt - normalizedAmount).toFixed(2));
  user.totalWithdrawnBdt = Number((user.totalWithdrawnBdt + normalizedAmount).toFixed(2));

  db.withdrawals.unshift({
    id: crypto.randomUUID(),
    userId: user.id,
    method,
    amountBdt: normalizedAmount,
    receiveLabel,
    accountNumber: cleanAccount,
    status: 'pending',
    createdAt: new Date().toISOString(),
  });

  saveLocalDb(db);
  await postWithdrawalToPaymentGroup({
    userName: `${user.firstName} ${user.lastName}`.trim() || 'Member',
    telegramId: user.telegramId,
    method,
    amountBdt: normalizedAmount,
    receiveLabel,
    accountNumber: cleanAccount,
    status: 'pending',
  });
  const payload = await ensureUserAndBootstrap({ telegramId });
  return { ok: true, payload };
}

export async function applyReferralCodeForUser(
  telegramId: number,
  code: string,
  deviceToken?: string,
  claimedDeviceOwnerId?: number,
): Promise<{ ok: boolean; error?: string; payload?: AppBootstrapPayload }> {
  const cleanCode = code.trim().toUpperCase();
  if (!cleanCode) return { ok: false, error: 'Enter a valid referral code.' };

  const deviceCheck = resolveOrBindBrowserDevice({
    telegramId,
    incomingToken: deviceToken,
    claimedOwnerTelegramId: claimedDeviceOwnerId,
    recordBlockedReferral: true,
  });
  if (deviceCheck.multiAccountDetected) {
    return {
      ok: false,
      error: '⚠️ একই ব্রাউজার/ডিভাইসে একাধিক অ্যাকাউন্ট শনাক্ত হয়েছে — রেফারেল বাতিল করা হয়েছে।',
    };
  }

  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const { data: userRow } = await supabase
      .from('users')
      .select('id')
      .eq('telegram_id', telegramId)
      .maybeSingle();
    if (!userRow) return { ok: false, error: 'User not found.' };

    const refResult = await creditReferralInSupabase(supabase, userRow.id, cleanCode);
    if (!refResult.ok) {
      return { ok: false, error: refResult.error || 'Could not apply referral code.' };
    }
    clearPendingReferral(telegramId);
    const payload = await ensureUserAndBootstrap({ telegramId });
    return { ok: true, payload };
  }

  const db = loadLocalDb();
  const user = db.users.find((u) => u.telegramId === telegramId);
  if (!user) return { ok: false, error: 'User not found.' };

  if (user.referredBy) return { ok: false, error: 'A referral code has already been applied.' };
  if (user.referralCode.toUpperCase() === cleanCode) {
    return { ok: false, error: 'You cannot use your own referral code.' };
  }

  const referrer = db.users.find((u) => u.referralCode.toUpperCase() === cleanCode);
  if (!referrer) {
    // Allow testing the invite experience in preview by recording a friendly validation message
    return { ok: false, error: 'Referral code not found. Share your own code to invite friends!' };
  }

  user.referredBy = referrer.id;
  user.balanceBdt = Number((user.balanceBdt + REFERRAL_BONUS_BDT).toFixed(2));
  user.totalEarnedBdt = Number((user.totalEarnedBdt + REFERRAL_BONUS_BDT).toFixed(2));
  referrer.balanceBdt = Number((referrer.balanceBdt + REFERRAL_BONUS_BDT).toFixed(2));
  referrer.totalEarnedBdt = Number((referrer.totalEarnedBdt + REFERRAL_BONUS_BDT).toFixed(2));
  referrer.referralCount += 1;
  referrer.referralEarningsBdt = Number((referrer.referralEarningsBdt + REFERRAL_BONUS_BDT).toFixed(2));

  db.referrals.unshift({
    id: crypto.randomUUID(),
    referrerId: referrer.id,
    referredUserId: user.id,
    referredName: user.firstName,
    referredUsername: user.username,
    referredTelegramId: user.telegramId,
    bonusBdt: REFERRAL_BONUS_BDT,
    status: 'credited',
    createdAt: new Date().toISOString(),
  });

  saveLocalDb(db);
  const payload = await ensureUserAndBootstrap({ telegramId });
  return { ok: true, payload };
}

export async function performTreeAction(
  telegramId: number,
  action: 'water' | 'sunlight' | 'stage',
  stage?: number,
): Promise<{ ok: boolean; payload?: AppBootstrapPayload }> {
  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const { data: u } = await supabase
      .from('users')
      .select('id, tree_water, tree_sunlight, tree_xp, tree_stage')
      .eq('telegram_id', telegramId)
      .maybeSingle();
    if (!u) return { ok: false };

    let treeWater = Number(u.tree_water);
    let treeSunlight = Number(u.tree_sunlight);
    let treeXp = Number(u.tree_xp);
    let treeStage = Number(u.tree_stage);

    if (action === 'water') {
      treeWater = Math.min(100, treeWater + 12);
      treeXp += 15;
    } else if (action === 'sunlight') {
      treeSunlight = Math.min(100, treeSunlight + 12);
      treeXp += 15;
    } else if (action === 'stage' && stage) {
      treeStage = Math.min(5, Math.max(1, Math.round(stage)));
    }

    await supabase
      .from('users')
      .update({
        tree_water: treeWater,
        tree_sunlight: treeSunlight,
        tree_xp: treeXp,
        tree_stage: treeStage,
        updated_at: new Date().toISOString(),
      })
      .eq('id', u.id);

    const payload = await ensureUserAndBootstrap({ telegramId });
    return { ok: true, payload };
  }

  const db = loadLocalDb();
  const user = db.users.find((u) => u.telegramId === telegramId);
  if (!user) return { ok: false };

  if (action === 'water') {
    user.treeWater = Math.min(100, user.treeWater + 12);
    user.treeXp += 15;
  } else if (action === 'sunlight') {
    user.treeSunlight = Math.min(100, user.treeSunlight + 12);
    user.treeXp += 15;
  } else if (action === 'stage' && stage) {
    user.treeStage = Math.min(5, Math.max(1, Math.round(stage)));
  }

  saveLocalDb(db);
  const payload = await ensureUserAndBootstrap({ telegramId });
  return { ok: true, payload };
}

// =====================================================================
// Tree Bird 6-Hour Egg + Hatch -> Mystery Box (1..100 BDT, 0.1% 100, Hard)
// =====================================================================

interface StoredBirdRecord {
  phase: TreeBirdPhase;
  nextEggAt: string;
  totalHatched: number;
  lastRewardBdt: number | null;
  lastOpenedAt: string | null;
}

const birdClaimLocks = new Set<number>();

function loadAllBirdRecords(): Record<string, StoredBirdRecord> {
  try {
    if (!fs.existsSync(BIRD_STATES_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(BIRD_STATES_FILE, 'utf8')) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StoredBirdRecord>) : {};
  } catch {
    return {};
  }
}

function saveAllBirdRecords(records: Record<string, StoredBirdRecord>): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmp = `${BIRD_STATES_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(records, null, 2), 'utf8');
  fs.renameSync(tmp, BIRD_STATES_FILE);
}

function toPublicBirdState(rec: StoredBirdRecord): TreeBirdState {
  const now = Date.now();
  const nextMs = Date.parse(rec.nextEggAt);
  let phase: TreeBirdPhase = rec.phase;
  let remainingSec = 0;

  if (phase === 'cooldown') {
    if (!Number.isFinite(nextMs) || now >= nextMs) {
      phase = 'egg_ready';
      remainingSec = 0;
    } else {
      remainingSec = Math.max(1, Math.ceil((nextMs - now) / 1000));
    }
  }

  return {
    phase,
    nextEggAt: phase === 'cooldown' ? rec.nextEggAt : new Date(0).toISOString(),
    cooldownSecondsRemaining: remainingSec,
    totalHatched: rec.totalHatched,
    lastRewardBdt: rec.lastRewardBdt,
    lastOpenedAt: rec.lastOpenedAt,
  };
}

export function getBirdStateForUser(telegramId: number): TreeBirdState {
  const key = String(telegramId);
  const all = loadAllBirdRecords();
  const existing = all[key];
  if (!existing) {
    const fresh: StoredBirdRecord = {
      phase: 'egg_ready',
      nextEggAt: new Date(0).toISOString(),
      totalHatched: 0,
      lastRewardBdt: null,
      lastOpenedAt: null,
    };
    return toPublicBirdState(fresh);
  }
  const pub = toPublicBirdState(existing);
  if (pub.phase === 'egg_ready' && existing.phase === 'cooldown') {
    all[key] = { ...existing, phase: 'egg_ready', nextEggAt: new Date(0).toISOString() };
    saveAllBirdRecords(all);
  }
  return pub;
}

/**
 * Mystery Box ৳1..৳100 reward distribution:
 * - 0.1% (10 / 10,000) -> ৳50..৳100 jackpot
 * - 80.0% (8,000 / 10,000) -> ৳1..৳10
 * - 19.9% (1,990 / 10,000) -> ৳11..৳49
 */
function rollHardMysteryBoxRewardBdt(): number {
  const slot = crypto.randomInt(0, 10000);
  if (slot < 10) return crypto.randomInt(50, 101); // 0.1% -> ৳50..৳100
  if (slot < 3510) return crypto.randomInt(1, 3); // 35.0% -> ৳1..৳2
  if (slot < 6010) return crypto.randomInt(3, 6); // 25.0% -> ৳3..৳5
  if (slot < 8010) return crypto.randomInt(6, 11); // 20.0% -> ৳6..৳10 (Total ৳1..৳10 = 80.0%)
  if (slot < 9410) return crypto.randomInt(11, 21); // 14.0% -> ৳11..৳20
  if (slot < 9860) return crypto.randomInt(21, 35); // 4.5% -> ৳21..৳34
  return crypto.randomInt(35, 50); // 1.4% -> ৳35..৳49
}

export async function hatchBirdEggForUser(
  telegramId: number,
): Promise<{ ok: boolean; error?: string; birdState?: TreeBirdState }> {
  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const { data: u } = await supabase
      .from('users')
      .select('id, is_banned')
      .eq('telegram_id', telegramId)
      .maybeSingle();
    if (!u) return { ok: false, error: 'Account not found.' };
    if (u.is_banned) return { ok: false, error: 'Your account has been suspended.' };
  } else {
    const db = loadLocalDb();
    const u = db.users.find((row) => row.telegramId === telegramId);
    if (!u) return { ok: false, error: 'Account not found.' };
    if (u.isBanned) return { ok: false, error: 'Your account has been suspended.' };
  }

  const key = String(telegramId);
  const all = loadAllBirdRecords();
  const current = all[key] || {
    phase: 'egg_ready' as TreeBirdPhase,
    nextEggAt: new Date(0).toISOString(),
    totalHatched: 0,
    lastRewardBdt: null,
    lastOpenedAt: null,
  };
  const pub = toPublicBirdState(current);

  if (pub.phase === 'cooldown') {
    return {
      ok: false,
      error: 'পাখি এখনো নতুন ডিম দেয়নি! ১২ ঘণ্টা পূর্ণ হলে ডিম পাবেন।',
      birdState: pub,
    };
  }

  const nextRec: StoredBirdRecord = {
    ...current,
    phase: 'box_ready',
    nextEggAt: new Date(0).toISOString(),
  };
  all[key] = nextRec;
  saveAllBirdRecords(all);

  return { ok: true, birdState: toPublicBirdState(nextRec) };
}

export async function claimBirdMysteryBoxForUser(telegramId: number): Promise<{
  ok: boolean;
  error?: string;
  rewardBdt?: number;
  birdState?: TreeBirdState;
  payload?: AppBootstrapPayload;
}> {
  if (birdClaimLocks.has(telegramId)) {
    return { ok: false, error: 'অপেক্ষা করুন, মিস্ট্রি বক্স খোলা হচ্ছে...' };
  }
  birdClaimLocks.add(telegramId);

  try {
    const key = String(telegramId);
    const all = loadAllBirdRecords();
    const current = all[key];
    const pub = current ? toPublicBirdState(current) : getBirdStateForUser(telegramId);

    if (pub.phase === 'cooldown') {
      return {
        ok: false,
        error: 'পরবর্তী ডিম আসতে এখনো ১২ ঘণ্টার কুলডাউন চলছে।',
        birdState: pub,
      };
    }

    if (pub.phase !== 'box_ready') {
      return {
        ok: false,
        error: 'আগে ডিম ফোটান, তারপর মিস্ট্রি বক্স খুলুন!',
        birdState: pub,
      };
    }

    const rewardBdt = rollHardMysteryBoxRewardBdt();

    if (isSupabaseConfigured()) {
      const supabase = getSupabase();
      const { data: u } = await supabase
        .from('users')
        .select('id, is_banned, balance_bdt, total_earned_bdt, tree_xp, tree_stage')
        .eq('telegram_id', telegramId)
        .maybeSingle();
      if (!u) return { ok: false, error: 'Account not found.' };
      if (u.is_banned) return { ok: false, error: 'Your account has been suspended.' };

      const nextBalance = Number((Number(u.balance_bdt ?? 0) + rewardBdt).toFixed(2));
      const nextEarned = Number((Number(u.total_earned_bdt ?? 0) + rewardBdt).toFixed(2));
      const nextXp = Number(u.tree_xp ?? 0) + 20;
      const nextStage = Math.min(5, Math.max(Number(u.tree_stage ?? 1), 1 + Math.floor(nextXp / 180)));

      const { error: updErr } = await supabase
        .from('users')
        .update({
          balance_bdt: nextBalance,
          total_earned_bdt: nextEarned,
          tree_xp: nextXp,
          tree_stage: nextStage,
          updated_at: new Date().toISOString(),
        })
        .eq('id', u.id);

      if (updErr) {
        return { ok: false, error: 'ব্যালেন্স আপডেট করা যায়নি।' };
      }
    } else {
      const db = loadLocalDb();
      const user = db.users.find((row) => row.telegramId === telegramId);
      if (!user) return { ok: false, error: 'Account not found.' };
      if (user.isBanned) return { ok: false, error: 'Your account has been suspended.' };

      user.balanceBdt = Number((user.balanceBdt + rewardBdt).toFixed(2));
      user.totalEarnedBdt = Number((user.totalEarnedBdt + rewardBdt).toFixed(2));
      user.treeXp += 20;
      user.treeStage = Math.min(5, Math.max(user.treeStage, 1 + Math.floor(user.treeXp / 180)));
      saveLocalDb(db);
    }

    const nowIso = new Date().toISOString();
    const nextEggAt = new Date(Date.now() + BIRD_EGG_COOLDOWN_MS).toISOString();
    const updatedRec: StoredBirdRecord = {
      phase: 'cooldown',
      nextEggAt,
      totalHatched: (current?.totalHatched ?? 0) + 1,
      lastRewardBdt: rewardBdt,
      lastOpenedAt: nowIso,
    };
    all[key] = updatedRec;
    saveAllBirdRecords(all);

    const payload = await ensureUserAndBootstrap({ telegramId });
    return {
      ok: true,
      rewardBdt,
      birdState: toPublicBirdState(updatedRec),
      payload,
    };
  } finally {
    birdClaimLocks.delete(telegramId);
  }
}

// =====================================================================
// Admin Panel Data & Actions
// =====================================================================

function mapAdminUserRow(row: Record<string, unknown>): AdminUserRow {
  return {
    id: String(row.id),
    telegramId: Number(row.telegram_id),
    username: String(row.username || ''),
    firstName: String(row.first_name || 'Member'),
    lastName: String(row.last_name || ''),
    balanceBdt: Number(row.balance_bdt ?? 0),
    totalEarnedBdt: Number(row.total_earned_bdt ?? 0),
    totalWithdrawnBdt: Number(row.total_withdrawn_bdt ?? 0),
    adsWatched: Number(row.ads_watched ?? 0),
    referralCount: Number(row.referral_count ?? 0),
    isBanned: Boolean(row.is_banned),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export async function getAdminOverview(searchQuery = ''): Promise<AdminOverviewPayload> {
  const cleanSearch = searchQuery.trim().replace(/\D+/g, '');
  const today = todayStr();
  const todayStartIso = `${today}T00:00:00.000Z`;

  if (isSupabaseConfigured()) {
    const supabase = getSupabase();

    const [
      { count: totalUsersCount },
      { count: todayUsersCount },
      { data: adsSumRows },
      { count: todayAdsCount },
      { data: pendingRows },
    ] = await Promise.all([
      supabase.from('users').select('id', { count: 'exact', head: true }),
      supabase
        .from('users')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', todayStartIso),
      supabase.from('users').select('ads_watched'),
      supabase
        .from('task_completions')
        .select('id', { count: 'exact', head: true })
        .eq('completed_date', today),
      supabase
        .from('withdrawals')
        .select(
          'id, user_id, method, amount_bdt, receive_label, account_number, status, created_at, user:user_id(first_name, last_name, username, telegram_id)',
        )
        .eq('status', 'pending')
        .order('created_at', { ascending: false })
        .limit(100),
    ]);

    const totalAdsWatched = (adsSumRows || []).reduce(
      (sum, row) => sum + Number(row.ads_watched || 0),
      0,
    );

    let usersQuery = supabase
      .from('users')
      .select(
        'id, telegram_id, username, first_name, last_name, balance_bdt, total_earned_bdt, total_withdrawn_bdt, ads_watched, referral_count, is_banned, created_at',
      )
      .order('created_at', { ascending: false })
      .limit(100);

    if (cleanSearch) {
      const exactId = Number(cleanSearch);
      if (Number.isSafeInteger(exactId) && exactId > 0) {
        usersQuery = usersQuery.eq('telegram_id', exactId);
      }
    }

    const { data: userRows } = await usersQuery;

    const pendingWithdrawals: AdminPendingWithdrawal[] = (pendingRows || []).map((w) => {
      const u = (w.user || {}) as {
        first_name?: string;
        last_name?: string;
        username?: string;
        telegram_id?: number;
      };
      return {
        id: String(w.id),
        userId: String(w.user_id),
        userName: `${u.first_name || 'Member'} ${u.last_name || ''}`.trim(),
        userUsername: String(u.username || ''),
        telegramId: Number(u.telegram_id || 0),
        method: w.method as WithdrawMethodId,
        amountBdt: Number(w.amount_bdt),
        receiveLabel: String(w.receive_label),
        accountNumber: String(w.account_number),
        status: 'pending',
        createdAt: String(w.created_at),
      };
    });

    const stats: AdminStats = {
      totalUsers: totalUsersCount || 0,
      todayUsers: todayUsersCount || 0,
      totalAdsWatched,
      todayAdsWatched: todayAdsCount || 0,
      pendingWithdrawalsCount: pendingWithdrawals.length,
    };

    const settings = await getAppSettings();
    return {
      stats,
      users: (userRows || []).map((r) => mapAdminUserRow(r as Record<string, unknown>)),
      pendingWithdrawals,
      settings,
      giftCodes: await listAdminGiftCodes(),
    };
  }

  // Local fallback store
  const db = loadLocalDb();
  const totalUsers = db.users.length;
  const todayUsers = db.users.filter((u) => u.createdAt.slice(0, 10) === today).length;
  const totalAdsWatched = db.users.reduce((sum, u) => sum + Number(u.adsWatched || 0), 0);
  const todayAdsWatched = db.completions.filter((c) => c.completedDate === today).length;

  const filteredUsers = cleanSearch
    ? db.users.filter((u) => String(u.telegramId).includes(cleanSearch))
    : db.users;

  const users: AdminUserRow[] = [...filteredUsers]
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100)
    .map((u) => ({
      id: u.id,
      telegramId: u.telegramId,
      username: u.username,
      firstName: u.firstName,
      lastName: u.lastName,
      balanceBdt: u.balanceBdt,
      totalEarnedBdt: u.totalEarnedBdt,
      totalWithdrawnBdt: u.totalWithdrawnBdt,
      adsWatched: u.adsWatched,
      referralCount: u.referralCount,
      isBanned: Boolean(u.isBanned),
      createdAt: u.createdAt,
    }));

  const userMap = new Map(db.users.map((u) => [u.id, u]));
  const pendingWithdrawals: AdminPendingWithdrawal[] = db.withdrawals
    .filter((w) => w.status === 'pending')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((w) => {
      const u = userMap.get(w.userId);
      return {
        id: w.id,
        userId: w.userId,
        userName: u ? `${u.firstName} ${u.lastName}`.trim() : 'Member',
        userUsername: u?.username || '',
        telegramId: u?.telegramId || 0,
        method: w.method,
        amountBdt: w.amountBdt,
        receiveLabel: w.receiveLabel,
        accountNumber: w.accountNumber,
        status: 'pending',
        createdAt: w.createdAt,
      };
    });

  const settings = await getAppSettings();
  return {
    stats: {
      totalUsers,
      todayUsers,
      totalAdsWatched,
      todayAdsWatched,
      pendingWithdrawalsCount: pendingWithdrawals.length,
    },
    users,
    pendingWithdrawals,
    settings,
    giftCodes: await listAdminGiftCodes(),
  };
}

export async function adminSearchWithdrawalsByUid(
  telegramId: number,
): Promise<AdminWithdrawalsSearchPayload> {
  if (!Number.isSafeInteger(telegramId) || telegramId <= 0) {
    return { ok: false, user: null, withdrawals: [], error: 'Enter a valid Telegram UID.' };
  }

  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const { data: userRow, error: userErr } = await supabase
      .from('users')
      .select('id, telegram_id, first_name, last_name, username, balance_bdt, total_withdrawn_bdt')
      .eq('telegram_id', telegramId)
      .maybeSingle();

    if (userErr) {
      console.error('adminSearchWithdrawalsByUid user lookup error:', userErr);
      return { ok: false, user: null, withdrawals: [], error: 'Failed to look up user.' };
    }
    if (!userRow) {
      return { ok: false, user: null, withdrawals: [], error: `No user found for UID ${telegramId}.` };
    }

    const { data: rows, error: wdErr } = await supabase
      .from('withdrawals')
      .select('id, user_id, method, amount_bdt, receive_label, account_number, status, created_at, processed_at')
      .eq('user_id', userRow.id)
      .order('created_at', { ascending: false })
      .limit(100);

    if (wdErr) {
      console.error('adminSearchWithdrawalsByUid withdrawals error:', wdErr);
      return { ok: false, user: null, withdrawals: [], error: 'Failed to load withdrawal history.' };
    }

    const fullName = `${String(userRow.first_name || 'Member')} ${String(userRow.last_name || '')}`.trim();
    const withdrawals: AdminWithdrawalRecord[] = (rows || []).map((w) => ({
      id: String(w.id),
      userId: String(w.user_id),
      userName: fullName,
      userUsername: String(userRow.username || ''),
      telegramId: Number(userRow.telegram_id || telegramId),
      method: w.method as WithdrawMethodId,
      amountBdt: Number(w.amount_bdt ?? 0),
      receiveLabel: String(w.receive_label || ''),
      accountNumber: String(w.account_number || ''),
      status: (w.status || 'pending') as AdminWithdrawalRecord['status'],
      createdAt: String(w.created_at || ''),
      processedAt: w.processed_at ? String(w.processed_at) : null,
    }));

    return {
      ok: true,
      user: {
        id: String(userRow.id),
        telegramId: Number(userRow.telegram_id || telegramId),
        name: fullName,
        username: String(userRow.username || ''),
        balanceBdt: Number(userRow.balance_bdt ?? 0),
        totalWithdrawnBdt: Number(userRow.total_withdrawn_bdt ?? 0),
      },
      withdrawals,
    };
  }

  const db = loadLocalDb();
  const user = db.users.find((u) => u.telegramId === telegramId);
  if (!user) {
    return { ok: false, user: null, withdrawals: [], error: `No user found for UID ${telegramId}.` };
  }

  const fullName = `${user.firstName} ${user.lastName}`.trim() || 'Member';
  const withdrawals: AdminWithdrawalRecord[] = db.withdrawals
    .filter((w) => w.userId === user.id)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .map((w) => ({
      id: w.id,
      userId: w.userId,
      userName: fullName,
      userUsername: user.username || '',
      telegramId: user.telegramId,
      method: w.method,
      amountBdt: w.amountBdt,
      receiveLabel: w.receiveLabel,
      accountNumber: w.accountNumber,
      status: w.status,
      createdAt: w.createdAt,
      processedAt: w.processedAt ?? null,
    }));

  return {
    ok: true,
    user: {
      id: user.id,
      telegramId: user.telegramId,
      name: fullName,
      username: user.username || '',
      balanceBdt: user.balanceBdt,
      totalWithdrawnBdt: user.totalWithdrawnBdt,
    },
    withdrawals,
  };
}

function getDeviceInfoForTelegramId(telegramId: number): AdminAuditDeviceInfo {
  const bindings = loadDeviceBindings();
  const linkedSet = new Set<number>();
  let deviceCount = 0;
  let blockedReferralAttempts = 0;

  for (const rec of Object.values(bindings)) {
    const owner = Number(rec.ownerTelegramId || 0);
    const linked = Array.isArray(rec.linkedTelegramIds) ? rec.linkedTelegramIds : [];
    if (owner === telegramId || linked.includes(telegramId)) {
      deviceCount += 1;
      blockedReferralAttempts += Number(rec.blockedReferralAttempts || 0);
      if (owner > 0) linkedSet.add(owner);
      for (const id of linked) {
        if (Number.isSafeInteger(id) && id > 0) linkedSet.add(id);
      }
    }
  }

  return {
    deviceCount,
    linkedTelegramIds: Array.from(linkedSet),
    blockedReferralAttempts,
  };
}

export async function getAdminUserAudit(rawQuery: string): Promise<{
  ok: boolean;
  error?: string;
  audit?: AdminUserAuditPayload;
}> {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return { ok: false, error: 'অনুগ্রহ করে ইউজারের Telegram UID লিখুন।' };
  }

  const digitsOnly = trimmed.replace(/\D+/g, '');
  const numericUid = digitsOnly ? Number(digitsOnly) : 0;
  const cleanUsername = trimmed.replace(/^@/, '').toLowerCase();

  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    let userRow: Record<string, unknown> | null = null;

    if (Number.isSafeInteger(numericUid) && numericUid > 0 && /^\d+$/.test(trimmed)) {
      const { data } = await supabase
        .from('users')
        .select('*')
        .eq('telegram_id', numericUid)
        .maybeSingle();
      if (data) userRow = data as Record<string, unknown>;
    } else if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
      const { data } = await supabase.from('users').select('*').eq('id', trimmed).maybeSingle();
      if (data) userRow = data as Record<string, unknown>;
    } else {
      if (Number.isSafeInteger(numericUid) && numericUid > 0) {
        const { data } = await supabase
          .from('users')
          .select('*')
          .eq('telegram_id', numericUid)
          .maybeSingle();
        if (data) userRow = data as Record<string, unknown>;
      }
      if (!userRow && cleanUsername) {
        const { data } = await supabase
          .from('users')
          .select('*')
          .ilike('username', cleanUsername)
          .limit(1)
          .maybeSingle();
        if (data) userRow = data as Record<string, unknown>;
      }
    }

    if (!userRow) {
      return { ok: false, error: 'এই UID দিয়ে কোনো ইউজার পাওয়া যায়নি।' };
    }

    const user = mapSupabaseUser(userRow);

    const [
      { data: referrerRow },
      { data: referralRows },
      { data: directReferredUserRows },
      { data: withdrawalRows },
      { data: completionRows },
      { data: taskRows },
    ] = await Promise.all([
      user.referredBy
        ? supabase
            .from('users')
            .select('id, telegram_id, username, first_name, last_name')
            .eq('id', user.referredBy)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      supabase
        .from('referrals')
        .select(
          'id, referred_user_id, bonus_bdt, status, created_at, referred:referred_user_id(id, telegram_id, username, first_name, last_name, ads_watched, tasks_completed, balance_bdt, total_earned_bdt, referral_count, is_banned, created_at)',
        )
        .eq('referrer_id', user.id)
        .order('created_at', { ascending: false })
        .limit(300),
      supabase
        .from('users')
        .select(
          'id, telegram_id, username, first_name, last_name, ads_watched, tasks_completed, balance_bdt, total_earned_bdt, referral_count, is_banned, created_at',
        )
        .eq('referred_by', user.id)
        .order('created_at', { ascending: false })
        .limit(300),
      supabase
        .from('withdrawals')
        .select('id, method, amount_bdt, receive_label, account_number, status, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('task_completions')
        .select('id, task_id, reward_bdt, completed_date, source, created_at')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase.from('tasks').select('id, title, title_bn'),
    ]);

    const referredByUser: AdminAuditReferrer | null = referrerRow
      ? {
          id: String(referrerRow.id),
          telegramId: Number(referrerRow.telegram_id || 0),
          username: String(referrerRow.username || ''),
          firstName: String(referrerRow.first_name || 'Member'),
          lastName: String(referrerRow.last_name || ''),
        }
      : null;

    const memberByUserId = new Map<string, AdminAuditReferredMember>();

    for (const row of referralRows || []) {
      const rawReferred = Array.isArray(row.referred) ? row.referred[0] : row.referred;
      const refUser = (rawReferred && typeof rawReferred === 'object' ? rawReferred : {}) as Record<string, unknown>;
      const refUserId = String(row.referred_user_id || refUser.id || '');
      if (!refUserId) continue;
      memberByUserId.set(refUserId, {
        id: String(row.id),
        referredUserId: refUserId,
        telegramId: Number(refUser.telegram_id || 0),
        username: String(refUser.username || ''),
        firstName: String(refUser.first_name || 'Member'),
        lastName: String(refUser.last_name || ''),
        adsWatched: Number(refUser.ads_watched ?? 0),
        tasksCompleted: Number(refUser.tasks_completed ?? 0),
        balanceBdt: Number(refUser.balance_bdt ?? 0),
        totalEarnedBdt: Number(refUser.total_earned_bdt ?? 0),
        referralCount: Number(refUser.referral_count ?? 0),
        isBanned: Boolean(refUser.is_banned),
        bonusBdt: Number(row.bonus_bdt ?? REFERRAL_BONUS_BDT),
        status: (row.status as 'pending' | 'credited' | 'rejected') || 'credited',
        joinedAt: String(refUser.created_at || row.created_at || ''),
        referredAt: String(row.created_at || refUser.created_at || ''),
      });
    }

    for (const u of directReferredUserRows || []) {
      const refUserId = String(u.id || '');
      if (!refUserId || memberByUserId.has(refUserId)) continue;
      memberByUserId.set(refUserId, {
        id: `direct-${refUserId}`,
        referredUserId: refUserId,
        telegramId: Number(u.telegram_id || 0),
        username: String(u.username || ''),
        firstName: String(u.first_name || 'Member'),
        lastName: String(u.last_name || ''),
        adsWatched: Number(u.ads_watched ?? 0),
        tasksCompleted: Number(u.tasks_completed ?? 0),
        balanceBdt: Number(u.balance_bdt ?? 0),
        totalEarnedBdt: Number(u.total_earned_bdt ?? 0),
        referralCount: Number(u.referral_count ?? 0),
        isBanned: Boolean(u.is_banned),
        bonusBdt: REFERRAL_BONUS_BDT,
        status: 'credited',
        joinedAt: String(u.created_at || ''),
        referredAt: String(u.created_at || ''),
      });
    }

    const referredMembers = Array.from(memberByUserId.values()).sort((a, b) =>
      b.referredAt.localeCompare(a.referredAt),
    );

    const taskTitleById = new Map<string, string>();
    for (const t of taskRows || []) {
      taskTitleById.set(String(t.id), String(t.title_bn || t.title || t.id));
    }

    const withdrawals: AdminAuditWithdrawal[] = (withdrawalRows || []).map((w) => ({
      id: String(w.id),
      method: w.method as WithdrawMethodId,
      amountBdt: Number(w.amount_bdt ?? 0),
      receiveLabel: String(w.receive_label || ''),
      accountNumber: String(w.account_number || ''),
      status: (w.status as 'pending' | 'approved' | 'paid' | 'rejected') || 'pending',
      createdAt: String(w.created_at || ''),
    }));

    const recentCompletions: AdminAuditTaskCompletion[] = (completionRows || []).map((c) => ({
      id: String(c.id),
      taskId: String(c.task_id),
      title: taskTitleById.get(String(c.task_id)) || String(c.task_id),
      rewardBdt: Number(c.reward_bdt ?? 0),
      completedDate: String(c.completed_date || ''),
      source: String(c.source || 'miniapp'),
      createdAt: String(c.created_at || ''),
    }));

    const totalAdsWatchedByMembers = referredMembers.reduce((sum, m) => sum + m.adsWatched, 0);
    const totalTasksByMembers = referredMembers.reduce((sum, m) => sum + m.tasksCompleted, 0);
    const activeMembersCount = referredMembers.filter(
      (m) => m.adsWatched > 0 || m.tasksCompleted > 0,
    ).length;

    return {
      ok: true,
      audit: {
        user,
        referredByUser,
        referredMembers,
        referredMembersSummary: {
          totalMembers: referredMembers.length,
          totalAdsWatchedByMembers,
          totalTasksByMembers,
          activeMembersCount,
          zeroAdMembersCount: referredMembers.filter((m) => m.adsWatched === 0).length,
        },
        withdrawals,
        recentCompletions,
        deviceInfo: getDeviceInfoForTelegramId(user.telegramId),
      },
    };
  }

  // Local fallback store
  const db = loadLocalDb();
  const user =
    (Number.isSafeInteger(numericUid) && numericUid > 0
      ? db.users.find((u) => u.telegramId === numericUid)
      : undefined) ||
    db.users.find((u) => u.id === trimmed) ||
    (cleanUsername
      ? db.users.find((u) => u.username.toLowerCase() === cleanUsername)
      : undefined);

  if (!user) {
    return { ok: false, error: 'এই UID দিয়ে কোনো ইউজার পাওয়া যায়নি।' };
  }

  const referrer = user.referredBy ? db.users.find((u) => u.id === user.referredBy) : undefined;
  const referredByUser: AdminAuditReferrer | null = referrer
    ? {
        id: referrer.id,
        telegramId: referrer.telegramId,
        username: referrer.username,
        firstName: referrer.firstName,
        lastName: referrer.lastName,
      }
    : null;

  const userById = new Map(db.users.map((u) => [u.id, u]));
  const memberMap = new Map<string, AdminAuditReferredMember>();

  for (const r of db.referrals.filter((ref) => ref.referrerId === user.id)) {
    const u = userById.get(r.referredUserId);
    memberMap.set(r.referredUserId, {
      id: r.id,
      referredUserId: r.referredUserId,
      telegramId: u?.telegramId ?? r.referredTelegramId ?? 0,
      username: u?.username ?? r.referredUsername ?? '',
      firstName: u?.firstName ?? r.referredName ?? 'Member',
      lastName: u?.lastName ?? '',
      adsWatched: u?.adsWatched ?? 0,
      tasksCompleted: u?.tasksCompleted ?? 0,
      balanceBdt: u?.balanceBdt ?? 0,
      totalEarnedBdt: u?.totalEarnedBdt ?? 0,
      referralCount: u?.referralCount ?? 0,
      isBanned: Boolean(u?.isBanned),
      bonusBdt: r.bonusBdt,
      status: r.status,
      joinedAt: u?.createdAt ?? r.createdAt,
      referredAt: r.createdAt,
    });
  }

  for (const u of db.users.filter((candidate) => candidate.referredBy === user.id)) {
    if (memberMap.has(u.id)) continue;
    memberMap.set(u.id, {
      id: `direct-${u.id}`,
      referredUserId: u.id,
      telegramId: u.telegramId,
      username: u.username,
      firstName: u.firstName,
      lastName: u.lastName,
      adsWatched: u.adsWatched,
      tasksCompleted: u.tasksCompleted,
      balanceBdt: u.balanceBdt,
      totalEarnedBdt: u.totalEarnedBdt,
      referralCount: u.referralCount,
      isBanned: Boolean(u.isBanned),
      bonusBdt: REFERRAL_BONUS_BDT,
      status: 'credited',
      joinedAt: u.createdAt,
      referredAt: u.createdAt,
    });
  }

  const referredMembers = Array.from(memberMap.values()).sort((a, b) =>
    b.referredAt.localeCompare(a.referredAt),
  );

  const taskTitleById = new Map(db.tasks.map((t) => [t.id, t.titleBn || t.title]));

  const withdrawals: AdminAuditWithdrawal[] = db.withdrawals
    .filter((w) => w.userId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100)
    .map((w) => ({
      id: w.id,
      method: w.method,
      amountBdt: w.amountBdt,
      receiveLabel: w.receiveLabel,
      accountNumber: w.accountNumber,
      status: w.status,
      createdAt: w.createdAt,
    }));

  const recentCompletions: AdminAuditTaskCompletion[] = db.completions
    .filter((c) => c.userId === user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 100)
    .map((c) => ({
      id: c.id,
      taskId: c.taskId,
      title: taskTitleById.get(c.taskId) || c.taskId,
      rewardBdt: c.rewardBdt,
      completedDate: c.completedDate,
      source: c.source,
      createdAt: c.createdAt,
    }));

  const totalAdsWatchedByMembers = referredMembers.reduce((sum, m) => sum + m.adsWatched, 0);
  const totalTasksByMembers = referredMembers.reduce((sum, m) => sum + m.tasksCompleted, 0);
  const activeMembersCount = referredMembers.filter(
    (m) => m.adsWatched > 0 || m.tasksCompleted > 0,
  ).length;

  return {
    ok: true,
    audit: {
      user,
      referredByUser,
      referredMembers,
      referredMembersSummary: {
        totalMembers: referredMembers.length,
        totalAdsWatchedByMembers,
        totalTasksByMembers,
        activeMembersCount,
        zeroAdMembersCount: referredMembers.filter((m) => m.adsWatched === 0).length,
      },
      withdrawals,
      recentCompletions,
      deviceInfo: getDeviceInfoForTelegramId(user.telegramId),
    },
  };
}

export async function adminAddUserBalance(
  userId: string,
  amountBdt: number,
): Promise<{ ok: boolean; error?: string; user?: AdminUserRow }> {
  const cleanAmount = Number(amountBdt.toFixed(2));
  if (!Number.isFinite(cleanAmount) || cleanAmount <= 0 || cleanAmount > 100000) {
    return { ok: false, error: 'Enter a valid amount between ৳1 and ৳100,000.' };
  }

  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const { data: u } = await supabase
      .from('users')
      .select('id, balance_bdt, total_earned_bdt')
      .eq('id', userId)
      .maybeSingle();
    if (!u) return { ok: false, error: 'User not found.' };

    const newBalance = Number((Number(u.balance_bdt) + cleanAmount).toFixed(2));
    const newEarned = Number((Number(u.total_earned_bdt) + cleanAmount).toFixed(2));
    const { data: updated, error } = await supabase
      .from('users')
      .update({
        balance_bdt: newBalance,
        total_earned_bdt: newEarned,
        updated_at: new Date().toISOString(),
      })
      .eq('id', userId)
      .select(
        'id, telegram_id, username, first_name, last_name, balance_bdt, total_earned_bdt, total_withdrawn_bdt, ads_watched, referral_count, is_banned, created_at',
      )
      .single();

    if (error || !updated) {
      return { ok: false, error: 'Could not update user balance.' };
    }
    return { ok: true, user: mapAdminUserRow(updated as Record<string, unknown>) };
  }

  const db = loadLocalDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return { ok: false, error: 'User not found.' };

  user.balanceBdt = Number((user.balanceBdt + cleanAmount).toFixed(2));
  user.totalEarnedBdt = Number((user.totalEarnedBdt + cleanAmount).toFixed(2));
  saveLocalDb(db);

  return {
    ok: true,
    user: {
      id: user.id,
      telegramId: user.telegramId,
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      balanceBdt: user.balanceBdt,
      totalEarnedBdt: user.totalEarnedBdt,
      totalWithdrawnBdt: user.totalWithdrawnBdt,
      adsWatched: user.adsWatched,
      referralCount: user.referralCount,
      isBanned: Boolean(user.isBanned),
      createdAt: user.createdAt,
    },
  };
}

export async function adminSetUserBan(
  userId: string,
  banned: boolean,
): Promise<{ ok: boolean; error?: string; user?: AdminUserRow }> {
  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const { data: updated, error } = await supabase
      .from('users')
      .update({ is_banned: banned, updated_at: new Date().toISOString() })
      .eq('id', userId)
      .select(
        'id, telegram_id, username, first_name, last_name, balance_bdt, total_earned_bdt, total_withdrawn_bdt, ads_watched, referral_count, is_banned, created_at',
      )
      .maybeSingle();

    if (error || !updated) {
      return { ok: false, error: 'Could not update ban status.' };
    }
    return { ok: true, user: mapAdminUserRow(updated as Record<string, unknown>) };
  }

  const db = loadLocalDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user) return { ok: false, error: 'User not found.' };

  user.isBanned = banned;
  saveLocalDb(db);

  return {
    ok: true,
    user: {
      id: user.id,
      telegramId: user.telegramId,
      username: user.username,
      firstName: user.firstName,
      lastName: user.lastName,
      balanceBdt: user.balanceBdt,
      totalEarnedBdt: user.totalEarnedBdt,
      totalWithdrawnBdt: user.totalWithdrawnBdt,
      adsWatched: user.adsWatched,
      referralCount: user.referralCount,
      isBanned: Boolean(user.isBanned),
      createdAt: user.createdAt,
    },
  };
}

export async function adminProcessWithdrawal(
  withdrawalId: string,
  action: 'paid' | 'rejected',
): Promise<{ ok: boolean; error?: string }> {
  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const { data: w } = await supabase
      .from('withdrawals')
      .select('id, user_id, method, amount_bdt, receive_label, account_number, status')
      .eq('id', withdrawalId)
      .maybeSingle();

    if (!w) return { ok: false, error: 'Withdrawal not found.' };
    if (w.status !== 'pending') {
      return { ok: false, error: 'Only pending withdrawals can be processed.' };
    }

    const { data: updatedRow, error: updErr } = await supabase
      .from('withdrawals')
      .update({ status: action, processed_at: new Date().toISOString() })
      .eq('id', withdrawalId)
      .eq('status', 'pending')
      .select('id')
      .maybeSingle();

    if (updErr || !updatedRow) {
      return { ok: false, error: 'Could not update withdrawal status.' };
    }

    const { data: u } = await supabase
      .from('users')
      .select('id, telegram_id, first_name, last_name, balance_bdt, total_withdrawn_bdt')
      .eq('id', w.user_id)
      .maybeSingle();

    if (action === 'rejected' && u) {
      const refundAmount = Number(w.amount_bdt);
      await supabase
        .from('users')
        .update({
          balance_bdt: Number((Number(u.balance_bdt) + refundAmount).toFixed(2)),
          total_withdrawn_bdt: Math.max(
            0,
            Number((Number(u.total_withdrawn_bdt) - refundAmount).toFixed(2)),
          ),
          updated_at: new Date().toISOString(),
        })
        .eq('id', u.id);

      void sendUserWithdrawalStatusDm({
        telegramId: Number(u.telegram_id || 0),
        userName: `${String(u.first_name || 'Member')} ${String(u.last_name || '')}`.trim(),
        method: w.method as WithdrawMethodId,
        amountBdt: refundAmount,
        receiveLabel: String(w.receive_label),
        accountNumber: String(w.account_number),
        status: 'rejected',
      });
    }

    if (action === 'paid' && u) {
      const fullName = `${String(u.first_name || 'Member')} ${String(u.last_name || '')}`.trim();
      await Promise.all([
        postWithdrawalToPaymentGroup({
          userName: fullName,
          telegramId: Number(u.telegram_id || 0),
          method: w.method as WithdrawMethodId,
          amountBdt: Number(w.amount_bdt),
          receiveLabel: String(w.receive_label),
          accountNumber: String(w.account_number),
          status: 'paid',
        }),
        sendUserWithdrawalStatusDm({
          telegramId: Number(u.telegram_id || 0),
          userName: fullName,
          method: w.method as WithdrawMethodId,
          amountBdt: Number(w.amount_bdt),
          receiveLabel: String(w.receive_label),
          accountNumber: String(w.account_number),
          status: 'paid',
        }),
      ]);
    }

    return { ok: true };
  }

  const db = loadLocalDb();
  const w = db.withdrawals.find((row) => row.id === withdrawalId);
  if (!w) return { ok: false, error: 'Withdrawal not found.' };
  if (w.status !== 'pending') {
    return { ok: false, error: 'Only pending withdrawals can be processed.' };
  }

  w.status = action;
  w.processedAt = new Date().toISOString();
  const u = db.users.find((user) => user.id === w.userId);
  if (action === 'rejected' && u) {
    u.balanceBdt = Number((u.balanceBdt + w.amountBdt).toFixed(2));
    u.totalWithdrawnBdt = Math.max(0, Number((u.totalWithdrawnBdt - w.amountBdt).toFixed(2)));
  }

  saveLocalDb(db);

  if (action === 'rejected' && u) {
    void sendUserWithdrawalStatusDm({
      telegramId: u.telegramId,
      userName: `${u.firstName} ${u.lastName}`.trim() || 'Member',
      method: w.method,
      amountBdt: w.amountBdt,
      receiveLabel: w.receiveLabel,
      accountNumber: w.accountNumber,
      status: 'rejected',
    });
  }

  if (action === 'paid' && u) {
    const fullName = `${u.firstName} ${u.lastName}`.trim() || 'Member';
    await Promise.all([
      postWithdrawalToPaymentGroup({
        userName: fullName,
        telegramId: u.telegramId,
        method: w.method,
        amountBdt: w.amountBdt,
        receiveLabel: w.receiveLabel,
        accountNumber: w.accountNumber,
        status: 'paid',
      }),
      sendUserWithdrawalStatusDm({
        telegramId: u.telegramId,
        userName: fullName,
        method: w.method,
        amountBdt: w.amountBdt,
        receiveLabel: w.receiveLabel,
        accountNumber: w.accountNumber,
        status: 'paid',
      }),
    ]);
  }

  return { ok: true };
}

// =====================================================================
// Admin In-Chat Telegram Broadcast
// =====================================================================

let activeBroadcastJob: AdminBroadcastJob | null = null;

export function getBroadcastJobStatus(): AdminBroadcastJob | null {
  return activeBroadcastJob ? { ...activeBroadcastJob } : null;
}

async function getBroadcastRecipientIds(includeBanned = false): Promise<number[]> {
  const uniqueIds = new Set<number>();

  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const pageSize = 1000;
    let offset = 0;

    while (true) {
      let query = supabase
        .from('users')
        .select('telegram_id, is_banned')
        .gt('telegram_id', 0)
        .order('created_at', { ascending: false })
        .range(offset, offset + pageSize - 1);

      if (!includeBanned) {
        query = query.eq('is_banned', false);
      }

      const { data, error } = await query;
      if (error || !data || data.length === 0) break;

      for (const row of data) {
        const tgId = Number(row.telegram_id);
        if (Number.isSafeInteger(tgId) && tgId > 0) {
          uniqueIds.add(tgId);
        }
      }

      if (data.length < pageSize) break;
      offset += pageSize;
    }

    return Array.from(uniqueIds);
  }

  const db = loadLocalDb();
  for (const user of db.users) {
    if (!includeBanned && user.isBanned) continue;
    if (Number.isSafeInteger(user.telegramId) && user.telegramId > 0) {
      uniqueIds.add(user.telegramId);
    }
  }
  return Array.from(uniqueIds);
}

function normalizePendingHours(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return 9;
  return Math.max(1, Math.min(720, Math.round(n)));
}

async function getPendingWithdrawalRecipientDetails(
  minHours = 9,
  includeBanned = false,
): Promise<{ telegramIds: number[]; withdrawalCount: number; minHours: number }> {
  const safeHours = normalizePendingHours(minHours);
  const cutoffMs = Date.now() - safeHours * 60 * 60 * 1000;
  const cutoffIso = new Date(cutoffMs).toISOString();
  const uniqueIds = new Set<number>();
  let withdrawalCount = 0;

  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const pageSize = 500;
    let offset = 0;

    while (true) {
      const { data, error } = await supabase
        .from('withdrawals')
        .select('id, created_at, user:user_id(telegram_id, is_banned)')
        .eq('status', 'pending')
        .lte('created_at', cutoffIso)
        .order('created_at', { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (error || !data || data.length === 0) break;

      for (const row of data as Array<Record<string, unknown>>) {
        const userField = row.user;
        const userObj = Array.isArray(userField)
          ? (userField[0] as Record<string, unknown> | undefined)
          : (userField as Record<string, unknown> | null | undefined);
        if (!userObj) continue;
        if (!includeBanned && Boolean(userObj.is_banned)) continue;
        const tgId = Number(userObj.telegram_id);
        if (Number.isSafeInteger(tgId) && tgId > 0) {
          withdrawalCount += 1;
          uniqueIds.add(tgId);
        }
      }

      if (data.length < pageSize) break;
      offset += pageSize;
    }

    return {
      telegramIds: Array.from(uniqueIds),
      withdrawalCount,
      minHours: safeHours,
    };
  }

  const db = loadLocalDb();
  const userById = new Map(db.users.map((u) => [u.id, u]));
  for (const w of db.withdrawals) {
    if (w.status !== 'pending') continue;
    const createdMs = Date.parse(w.createdAt || '');
    if (!Number.isFinite(createdMs) || createdMs > cutoffMs) continue;
    const u = userById.get(w.userId);
    if (!u) continue;
    if (!includeBanned && u.isBanned) continue;
    if (Number.isSafeInteger(u.telegramId) && u.telegramId > 0) {
      withdrawalCount += 1;
      uniqueIds.add(u.telegramId);
    }
  }
  return {
    telegramIds: Array.from(uniqueIds),
    withdrawalCount,
    minHours: safeHours,
  };
}

export async function getPendingWithdrawalBroadcastCount(
  minHours = 9,
): Promise<{ count: number; withdrawalCount: number; minHours: number }> {
  const res = await getPendingWithdrawalRecipientDetails(minHours, false);
  return {
    count: res.telegramIds.length,
    withdrawalCount: res.withdrawalCount,
    minHours: res.minHours,
  };
}

function buildBroadcastReplyMarkup(params: {
  includeMiniAppButton: boolean;
  customButtonText: string;
  customButtonUrl: string;
}) {
  const rows: Array<Array<{ text: string; url?: string; web_app?: { url: string } }>> = [];
  if (params.customButtonText && params.customButtonUrl) {
    rows.push([{ text: params.customButtonText, url: params.customButtonUrl }]);
  }
  if (params.includeMiniAppButton) {
    const rawAppUrl = process.env.APP_URL?.trim() || 'https://taskwallet.online';
    const urlCheck = sanitizeHttpUrl(rawAppUrl);
    if (urlCheck.ok && urlCheck.value.startsWith('https://')) {
      rows.push([{ text: MINI_APP_CTA_TEXT, web_app: { url: urlCheck.value } }]);
    } else {
      const botUsername = (
        process.env.TELEGRAM_BOT_USERNAME ||
        process.env.BOT_USERNAME ||
        'leaftaru_bot'
      ).replace(/^@/, '');
      const miniAppShortName =
        (process.env.TELEGRAM_MINI_APP_NAME || process.env.MINI_APP_SHORT_NAME || 'onx').replace(
          /^\/+|\/+$/g,
          '',
        ) || 'onx';
      rows.push([
        { text: MINI_APP_CTA_TEXT, url: `https://t.me/${botUsername}/${miniAppShortName}` },
      ]);
    }
  }
  return rows.length > 0 ? { inline_keyboard: rows } : undefined;
}

async function sendSingleBroadcastDm(params: {
  botToken: string;
  chatId: number;
  htmlText: string;
  replyMarkup?: { inline_keyboard: Array<Array<{ text: string; url?: string; web_app?: { url: string } }>> };
}): Promise<{ outcome: 'sent' | 'blocked' | 'failed'; error?: string }> {
  const attempt = async () => {
    const res = await fetch(`https://api.telegram.org/bot${params.botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        chat_id: params.chatId,
        text: params.htmlText,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        ...(params.replyMarkup ? { reply_markup: params.replyMarkup } : {}),
      }),
    });
    return (await res.json()) as {
      ok?: boolean;
      error_code?: number;
      description?: string;
      parameters?: { retry_after?: number };
    };
  };

  try {
    let data = await attempt();
    if (!data.ok && data.error_code === 429 && data.parameters?.retry_after) {
      const waitMs = Math.min(15000, Math.max(1000, data.parameters.retry_after * 1000 + 250));
      await new Promise((r) => setTimeout(r, waitMs));
      data = await attempt();
    }

    if (data.ok) return { outcome: 'sent' };

    const desc = String(data.description || 'Unknown Telegram error');
    const isBlocked =
      data.error_code === 403 ||
      /blocked|deactivated|chat not found|user is deactivated|initiate conversation/i.test(desc);
    return {
      outcome: isBlocked ? 'blocked' : 'failed',
      error: desc,
    };
  } catch (err) {
    return {
      outcome: 'failed',
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export async function triggerAdminBroadcast(input: {
  message: unknown;
  includeMiniAppButton?: unknown;
  customButtonText?: unknown;
  customButtonUrl?: unknown;
  includeBanned?: unknown;
  testTelegramId?: unknown;
  target?: unknown;
  minPendingHours?: unknown;
}): Promise<{
  ok: boolean;
  error?: string;
  testSent?: boolean;
  job?: AdminBroadcastJob;
}> {
  const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!botToken) {
    return {
      ok: false,
      error: 'Server .env-এ TELEGRAM_BOT_TOKEN পাওয়া যায়নি।',
    };
  }

  const rawMessage = typeof input.message === 'string' ? input.message.trim() : '';
  if (!rawMessage) {
    return { ok: false, error: 'অনুগ্রহ করে ব্রডকাস্ট মেসেজ লিখুন।' };
  }
  if (rawMessage.length > 3500) {
    return { ok: false, error: 'মেসেজ সর্বোচ্চ ৩,৫০০ অক্ষরের মধ্যে হতে হবে।' };
  }

  const customButtonText =
    typeof input.customButtonText === 'string' ? input.customButtonText.trim().slice(0, 64) : '';
  const customButtonUrlCheck = sanitizeHttpUrl(input.customButtonUrl);
  if (!customButtonUrlCheck.ok) {
    return { ok: false, error: 'Custom button URL অবশ্যই https:// বা http:// দিয়ে শুরু হতে হবে।' };
  }
  if (customButtonText && !customButtonUrlCheck.value) {
    return { ok: false, error: 'Custom button-এর জন্য একটি বৈধ লিংক দিন।' };
  }
  if (!customButtonText && customButtonUrlCheck.value) {
    return { ok: false, error: 'Custom button-এর জন্য একটি বাটন টেক্সট লিখুন।' };
  }

  const includeMiniAppButton = input.includeMiniAppButton !== false;
  const includeBanned = input.includeBanned === true;

  const normalizedMessage = rawMessage.replace(/\r\n/g, '\n');
  const firstBreakIdx = normalizedMessage.indexOf('\n');
  const firstLine =
    firstBreakIdx === -1 ? normalizedMessage : normalizedMessage.slice(0, firstBreakIdx);
  const remainingLines =
    firstBreakIdx === -1 ? '' : normalizedMessage.slice(firstBreakIdx + 1);

  const htmlText =
    remainingLines.trim().length > 0
      ? `<b>${escapeTelegramHtml(firstLine)}</b>\n${escapeTelegramHtml(remainingLines)}`
      : `<b>${escapeTelegramHtml(firstLine)}</b>`;

  const replyMarkup = buildBroadcastReplyMarkup({
    includeMiniAppButton,
    customButtonText,
    customButtonUrl: customButtonUrlCheck.value,
  });

  // Optional single-user Test DM mode
  if (input.testTelegramId !== undefined && input.testTelegramId !== '' && input.testTelegramId !== null) {
    const testId = Number(String(input.testTelegramId).trim());
    if (!Number.isSafeInteger(testId) || testId <= 0) {
      return { ok: false, error: 'সঠিক Telegram User ID দিন।' };
    }
    const single = await sendSingleBroadcastDm({
      botToken,
      chatId: testId,
      htmlText,
      replyMarkup,
    });
    if (single.outcome !== 'sent') {
      return {
        ok: false,
        error: `Test DM failed (${testId}): ${single.error || 'User must start the bot first.'}`,
      };
    }
    return { ok: true, testSent: true };
  }

  if (activeBroadcastJob?.status === 'running') {
    return {
      ok: false,
      error: 'আগের একটি ব্রডকাস্ট এখনো চলছে। শেষ হওয়া পর্যন্ত অপেক্ষা করুন।',
    };
  }

  const target: 'all' | 'pending_withdrawals_9h' =
    input.target === 'pending_withdrawals_9h' ? 'pending_withdrawals_9h' : 'all';
  const minPendingHours = normalizePendingHours(input.minPendingHours);

  const recipients =
    target === 'pending_withdrawals_9h'
      ? (await getPendingWithdrawalRecipientDetails(minPendingHours, includeBanned)).telegramIds
      : await getBroadcastRecipientIds(includeBanned);
  if (recipients.length === 0) {
    return {
      ok: false,
      error:
        target === 'pending_withdrawals_9h'
          ? `${minPendingHours} ঘণ্টার বেশি Pending থাকা কোনো উইথড্র ইউজার পাওয়া যায়নি।`
          : 'ব্রডকাস্ট পাঠানোর মতো কোনো Telegram ইউজার পাওয়া যায়নি।',
    };
  }

  const job: AdminBroadcastJob = {
    id: crypto.randomUUID(),
    status: 'running',
    total: recipients.length,
    processed: 0,
    sent: 0,
    blocked: 0,
    failed: 0,
    startedAt: new Date().toISOString(),
    messagePreview: rawMessage.slice(0, 120),
    target,
    ...(target === 'pending_withdrawals_9h' ? { minPendingHours } : {}),
  };
  activeBroadcastJob = job;

  // Run paced background delivery (~20 msgs/sec) so HTTP returns immediately without timeouts
  void (async () => {
    try {
      const batchSize = 8;
      for (let i = 0; i < recipients.length; i += batchSize) {
        const batch = recipients.slice(i, i + batchSize);
        const results = await Promise.all(
          batch.map((chatId) =>
            sendSingleBroadcastDm({
              botToken,
              chatId,
              htmlText,
              replyMarkup,
            }),
          ),
        );

        for (const r of results) {
          job.processed += 1;
          if (r.outcome === 'sent') job.sent += 1;
          else if (r.outcome === 'blocked') job.blocked += 1;
          else {
            job.failed += 1;
            if (r.error) job.lastError = r.error;
          }
        }

        if (i + batchSize < recipients.length) {
          await new Promise((r) => setTimeout(r, 420));
        }
      }
      job.status = 'completed';
      job.finishedAt = new Date().toISOString();
    } catch (err) {
      job.status = 'failed';
      job.finishedAt = new Date().toISOString();
      job.lastError = err instanceof Error ? err.message : 'Broadcast stopped unexpectedly.';
    }
  })();

  return { ok: true, job: { ...job } };
}

// =====================================================================
// Admin & User Gift Code System (Amount + Max Claimers Limit)
// =====================================================================

interface StoredGiftCode {
  id: string;
  code: string;
  rewardBdt: number;
  maxClaims: number;
  claimedTelegramIds: number[];
  isActive: boolean;
  createdAt: string;
}

let giftCodeQueue: Promise<void> = Promise.resolve();

function withGiftCodeLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = giftCodeQueue.then(fn, fn);
  giftCodeQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

function loadAllGiftCodes(): StoredGiftCode[] {
  try {
    if (!fs.existsSync(GIFT_CODES_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(GIFT_CODES_FILE, 'utf8')) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is StoredGiftCode =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as StoredGiftCode).id === 'string' &&
        typeof (item as StoredGiftCode).code === 'string',
    );
  } catch {
    return [];
  }
}

function saveAllGiftCodes(codes: StoredGiftCode[]): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmp = `${GIFT_CODES_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(codes, null, 2), 'utf8');
  fs.renameSync(tmp, GIFT_CODES_FILE);
}

function normalizeGiftCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

function isValidGiftCodeFormat(code: string): boolean {
  return /^[A-Z0-9_-]{3,24}$/.test(code);
}

function toPublicGiftCode(item: StoredGiftCode): GiftCodeItem {
  return {
    id: item.id,
    code: item.code,
    rewardBdt: Number(item.rewardBdt),
    maxClaims: Number(item.maxClaims),
    claimedCount: Array.isArray(item.claimedTelegramIds) ? item.claimedTelegramIds.length : 0,
    isActive: Boolean(item.isActive),
    createdAt: item.createdAt,
  };
}

function isMissingSupabaseGiftTable(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err) return false;
  const msg = String(err.message || '').toLowerCase();
  return (
    err.code === '42P01' ||
    err.code === '42883' ||
    err.code === '42703' ||
    err.code === '42501' ||
    err.code === 'PGRST205' ||
    err.code === 'PGRST204' ||
    err.code === 'PGRST202' ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    msg.includes('schema cache') ||
    msg.includes('permission denied') ||
    msg.includes('row-level security') ||
    msg.includes('does not exist')
  );
}

function mapSupabaseGiftCode(row: Record<string, unknown>): GiftCodeItem {
  return {
    id: String(row.id),
    code: String(row.code),
    rewardBdt: Number(row.reward_bdt ?? 0),
    maxClaims: Number(row.max_claims ?? 1),
    claimedCount: Number(row.claimed_count ?? 0),
    isActive: Boolean(row.is_active),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export async function listAdminGiftCodes(): Promise<GiftCodeItem[]> {
  if (isSupabaseConfigured()) {
    const supabase = getSupabase();
    const { data, error } = await supabase
      .from('gift_codes')
      .select('id, code, reward_bdt, max_claims, claimed_count, is_active, created_at')
      .order('created_at', { ascending: false })
      .limit(100);

    if (!error && data) {
      return data.map((r) => mapSupabaseGiftCode(r as Record<string, unknown>));
    }
    if (error && !isMissingSupabaseGiftTable(error)) {
      console.error('Supabase gift_codes list error:', error.code, error.message);
    }
  }

  return loadAllGiftCodes()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map(toPublicGiftCode);
}

export async function adminCreateGiftCode(input: {
  code: unknown;
  rewardBdt: unknown;
  maxClaims: unknown;
}): Promise<{ ok: boolean; error?: string; giftCode?: GiftCodeItem }> {
  return withGiftCodeLock(async () => {
    const code = normalizeGiftCode(input.code);
    if (!isValidGiftCodeFormat(code)) {
      return {
        ok: false,
        error: 'কোডটি ৩–২৪ অক্ষরের ইংরেজি বর্ণ বা সংখ্যা হতে হবে (যেমন: LEAF50)।',
      };
    }

    const rewardRaw = Number(input.rewardBdt);
    const rewardBdt = Number(rewardRaw.toFixed(2));
    if (!Number.isFinite(rewardBdt) || rewardBdt < 0.1 || rewardBdt > 10000) {
      return { ok: false, error: 'প্রতি জন ৳0.10 থেকে ৳10,000 এর মধ্যে পরিমাণ দিন।' };
    }

    const maxClaims = Math.floor(Number(input.maxClaims));
    if (!Number.isFinite(maxClaims) || maxClaims < 1 || maxClaims > 100000) {
      return { ok: false, error: 'কতজন পাবে তা ১ থেকে ১,০০,০০০ এর মধ্যে দিন।' };
    }

    if (isSupabaseConfigured()) {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from('gift_codes')
        .insert({
          code,
          reward_bdt: rewardBdt,
          max_claims: maxClaims,
          is_active: true,
        })
        .select('id, code, reward_bdt, max_claims, claimed_count, is_active, created_at')
        .single();

      if (!error && data) {
        return { ok: true, giftCode: mapSupabaseGiftCode(data as Record<string, unknown>) };
      }
      if (error && !isMissingSupabaseGiftTable(error)) {
        if (error.code === '23505') {
          return { ok: false, error: 'এই নামের গিফট কোড ইতিমধ্যে তৈরি করা আছে।' };
        }
        console.error('Supabase gift_codes insert error:', error.code, error.message);
        return {
          ok: false,
          error: `গিফট কোড তৈরি করা যায়নি (${error.code || 'DB'}): ${error.message || 'Unknown error'}`,
        };
      }
      if (error) {
        console.warn('Supabase gift_codes fallback to local file:', error.code, error.message);
      }
    }

    const all = loadAllGiftCodes();
    if (all.some((g) => g.code === code)) {
      return { ok: false, error: 'এই নামের গিফট কোড ইতিমধ্যে তৈরি করা আছে।' };
    }

    const created: StoredGiftCode = {
      id: crypto.randomUUID(),
      code,
      rewardBdt,
      maxClaims,
      claimedTelegramIds: [],
      isActive: true,
      createdAt: new Date().toISOString(),
    };

    all.unshift(created);
    saveAllGiftCodes(all);
    return { ok: true, giftCode: toPublicGiftCode(created) };
  });
}

export async function adminToggleGiftCode(
  id: string,
  isActive: boolean,
): Promise<{ ok: boolean; error?: string; giftCode?: GiftCodeItem }> {
  return withGiftCodeLock(async () => {
    if (isSupabaseConfigured()) {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from('gift_codes')
        .update({ is_active: Boolean(isActive) })
        .eq('id', id)
        .select('id, code, reward_bdt, max_claims, claimed_count, is_active, created_at')
        .maybeSingle();

      if (!error) {
        if (!data) return { ok: false, error: 'Gift code not found.' };
        return { ok: true, giftCode: mapSupabaseGiftCode(data as Record<string, unknown>) };
      }
      if (!isMissingSupabaseGiftTable(error)) {
        return { ok: false, error: 'Could not update gift code.' };
      }
    }

    const all = loadAllGiftCodes();
    const target = all.find((g) => g.id === id);
    if (!target) {
      return { ok: false, error: 'Gift code not found.' };
    }
    target.isActive = Boolean(isActive);
    saveAllGiftCodes(all);
    return { ok: true, giftCode: toPublicGiftCode(target) };
  });
}

export async function adminDeleteGiftCode(
  id: string,
): Promise<{ ok: boolean; error?: string }> {
  return withGiftCodeLock(async () => {
    if (isSupabaseConfigured()) {
      const supabase = getSupabase();
      const { data, error } = await supabase
        .from('gift_codes')
        .delete()
        .eq('id', id)
        .select('id')
        .maybeSingle();

      if (!error) {
        if (!data) return { ok: false, error: 'Gift code not found.' };
        return { ok: true };
      }
      if (!isMissingSupabaseGiftTable(error)) {
        return { ok: false, error: 'Could not delete gift code.' };
      }
    }

    const all = loadAllGiftCodes();
    const filtered = all.filter((g) => g.id !== id);
    if (filtered.length === all.length) {
      return { ok: false, error: 'Gift code not found.' };
    }
    saveAllGiftCodes(filtered);
    return { ok: true };
  });
}

export async function redeemGiftCodeForUser(
  telegramId: number,
  rawCode: unknown,
): Promise<{
  ok: boolean;
  error?: string;
  code?: string;
  rewardBdt?: number;
  payload?: AppBootstrapPayload;
}> {
  return withGiftCodeLock(async () => {
    const code = normalizeGiftCode(rawCode);
    if (!isValidGiftCodeFormat(code)) {
      return { ok: false, error: 'সঠিক গিফট কোড লিখুন (যেমন: LEAF50)।' };
    }

    if (isSupabaseConfigured()) {
      const supabase = getSupabase();
      const { data, error } = await supabase.rpc('redeem_gift_code', {
        p_telegram_id: telegramId,
        p_code: code,
      });

      if (!error && data && typeof data === 'object') {
        const rpcRes = data as { ok?: boolean; error?: string; code?: string; reward_bdt?: number };
        if (!rpcRes.ok) {
          return { ok: false, error: rpcRes.error || 'গিফট কোড ব্যবহার করা যায়নি।' };
        }
        const payload = await ensureUserAndBootstrap({ telegramId });
        return {
          ok: true,
          code: rpcRes.code || code,
          rewardBdt: Number(rpcRes.reward_bdt ?? 0),
          payload,
        };
      }

      if (error && !isMissingSupabaseGiftTable(error)) {
        console.error('Supabase redeem_gift_code RPC error:', error.message);
        return { ok: false, error: 'গিফট কোড ব্যবহার করা যায়নি।' };
      }
    }

    const all = loadAllGiftCodes();
    const target = all.find((g) => g.code === code);
    if (!target) {
      return { ok: false, error: 'গিফট কোডটি সঠিক নয় বা মেয়াদ শেষ হয়েছে।' };
    }
    if (!target.isActive) {
      return { ok: false, error: 'এই গিফট কোডটি বর্তমানে বন্ধ রয়েছে।' };
    }

    const claimedList = Array.isArray(target.claimedTelegramIds) ? target.claimedTelegramIds : [];
    if (claimedList.includes(telegramId)) {
      return { ok: false, error: 'আপনি ইতিমধ্যে এই গিফট কোডটি ব্যবহার করেছেন!' };
    }
    if (claimedList.length >= target.maxClaims) {
      return { ok: false, error: 'দুঃখিত! এই গিফট কোডের লিমিট শেষ হয়ে গেছে।' };
    }

    const rewardBdt = Number(Number(target.rewardBdt).toFixed(2));

    if (isSupabaseConfigured()) {
      const supabase = getSupabase();
      const { data: u } = await supabase
        .from('users')
        .select('id, is_banned, balance_bdt, total_earned_bdt')
        .eq('telegram_id', telegramId)
        .maybeSingle();

      if (!u) return { ok: false, error: 'অ্যাকাউন্ট পাওয়া যায়নি।' };
      if (u.is_banned) return { ok: false, error: 'আপনার অ্যাকাউন্ট সাসপেন্ড করা হয়েছে।' };

      // Reserve claim slot before crediting DB; rollback slot on DB error
      target.claimedTelegramIds = [...claimedList, telegramId];
      saveAllGiftCodes(all);

      const newBalance = Number((Number(u.balance_bdt) + rewardBdt).toFixed(2));
      const newEarned = Number((Number(u.total_earned_bdt) + rewardBdt).toFixed(2));
      const { error: updErr } = await supabase
        .from('users')
        .update({
          balance_bdt: newBalance,
          total_earned_bdt: newEarned,
          updated_at: new Date().toISOString(),
        })
        .eq('id', u.id);

      if (updErr) {
        target.claimedTelegramIds = claimedList;
        saveAllGiftCodes(all);
        return { ok: false, error: 'ব্যালেন্স যোগ করতে সমস্যা হয়েছে, আবার চেষ্টা করুন।' };
      }
    } else {
      const db = loadLocalDb();
      const user = db.users.find((u) => u.telegramId === telegramId);
      if (!user) return { ok: false, error: 'অ্যাকাউন্ট পাওয়া যায়নি।' };
      if (user.isBanned) return { ok: false, error: 'আপনার অ্যাকাউন্ট সাসপেন্ড করা হয়েছে।' };

      target.claimedTelegramIds = [...claimedList, telegramId];
      saveAllGiftCodes(all);

      user.balanceBdt = Number((user.balanceBdt + rewardBdt).toFixed(2));
      user.totalEarnedBdt = Number((user.totalEarnedBdt + rewardBdt).toFixed(2));
      saveLocalDb(db);
    }

    const payload = await ensureUserAndBootstrap({ telegramId });
    return {
      ok: true,
      code: target.code,
      rewardBdt,
      payload,
    };
  });
}

