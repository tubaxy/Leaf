-- =====================================================================
-- Leaf | তরু — Complete Supabase PostgreSQL Schema
-- Run this SQL inside your Supabase Dashboard -> SQL Editor
-- =====================================================================

create extension if not exists "pgcrypto";

-- 1. Users table (linked to Telegram user ID)
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint unique not null,
  username text,
  first_name text not null default 'Friend',
  last_name text,
  avatar_url text,
  referral_code text unique not null,
  referred_by uuid references public.users(id) on delete set null,
  balance_bdt numeric(12,2) not null default 0.00 check (balance_bdt >= 0),
  total_earned_bdt numeric(12,2) not null default 0.00 check (total_earned_bdt >= 0),
  total_withdrawn_bdt numeric(12,2) not null default 0.00 check (total_withdrawn_bdt >= 0),
  ads_watched integer not null default 0,
  tasks_completed integer not null default 0,
  referral_count integer not null default 0,
  referral_earnings_bdt numeric(12,2) not null default 0.00,
  leaf_streak integer not null default 0,
  last_checkin_date date,
  tree_stage integer not null default 1 check (tree_stage between 1 and 5),
  tree_water integer not null default 0 check (tree_water between 0 and 100),
  tree_sunlight integer not null default 0 check (tree_sunlight between 0 and 100),
  tree_xp integer not null default 0 check (tree_xp >= 0),
  is_banned boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_users_telegram_id on public.users(telegram_id);
create index if not exists idx_users_referral_code on public.users(referral_code);

-- 2. Tasks & Adsgram Ad Offers
create table if not exists public.tasks (
  id text primary key,
  title text not null,
  title_bn text not null,
  description text not null,
  category text not null check (category in ('adsgram', 'telegram', 'social', 'daily')),
  reward_bdt numeric(10,2) not null check (reward_bdt > 0),
  daily_limit integer not null default 1,
  cooldown_seconds integer not null default 0,
  action_url text,
  adsgram_block_id text,
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

-- 3. Task completion ledger
create table if not exists public.task_completions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  task_id text not null references public.tasks(id) on delete cascade,
  reward_bdt numeric(10,2) not null,
  completed_date date not null default current_date,
  source text not null default 'miniapp',
  created_at timestamptz not null default now()
);

create index if not exists idx_task_completions_user_date
  on public.task_completions(user_id, task_id, completed_date);

-- 4. Referrals ledger (৳10 per valid referral)
create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.users(id) on delete cascade,
  referred_user_id uuid unique not null references public.users(id) on delete cascade,
  bonus_bdt numeric(10,2) not null default 10.00,
  status text not null default 'credited' check (status in ('pending', 'credited', 'rejected')),
  created_at timestamptz not null default now()
);

create index if not exists idx_referrals_referrer on public.referrals(referrer_id);

-- 5. Withdrawals (bKash, Nagad, Rocket, Upay, Binance, Telegram Stars)
create table if not exists public.withdrawals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  method text not null check (method in ('bkash', 'nagad', 'rocket', 'upay', 'binance', 'telegram_stars')),
  amount_bdt numeric(12,2) not null check (amount_bdt > 0),
  receive_label text not null,
  account_number text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'paid', 'rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  processed_at timestamptz
);

create index if not exists idx_withdrawals_user on public.withdrawals(user_id, created_at desc);

-- =====================================================================
-- Atomic RPC: Complete Task & Credit Balance
-- =====================================================================
create or replace function public.complete_task_and_credit(
  p_user_id uuid,
  p_task_id text,
  p_source text default 'miniapp'
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_task public.tasks%rowtype;
  v_user public.users%rowtype;
  v_done_today integer;
  v_last_completed_at timestamptz;
  v_new_xp integer;
  v_new_stage integer;
begin
  select * into v_task from public.tasks where id = p_task_id and is_active = true;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Task not found or inactive.');
  end if;

  select * into v_user from public.users where id = p_user_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'User not found.');
  end if;

  if v_task.category = 'telegram' then
    if exists (
      select 1 from public.task_completions
      where user_id = p_user_id and task_id = p_task_id
    ) then
      return jsonb_build_object('ok', false, 'error', 'এই ওয়ান-টাইম টাস্কটি ইতোমধ্যে সম্পন্ন হয়েছে।');
    end if;
  end if;

  if v_task.cooldown_seconds >= 60 then
    select max(created_at) into v_last_completed_at
    from public.task_completions
    where user_id = p_user_id
      and task_id = p_task_id;

    if v_last_completed_at is not null
       and v_last_completed_at + make_interval(secs => v_task.cooldown_seconds) > now() then
      return jsonb_build_object(
        'ok',
        false,
        'error',
        format('এই টাস্কটি %s ঘণ্টা পর আবার পাওয়া যাবে।', greatest(1, round(v_task.cooldown_seconds / 3600.0)::integer))
      );
    end if;
  end if;

  select count(*) into v_done_today
  from public.task_completions
  where user_id = p_user_id
    and task_id = p_task_id
    and completed_date = current_date;

  if v_task.category <> 'adsgram' and v_task.daily_limit > 0 and v_done_today >= v_task.daily_limit then
    return jsonb_build_object('ok', false, 'error', 'Daily limit reached for this task.');
  end if;

  insert into public.task_completions(user_id, task_id, reward_bdt, completed_date, source)
  values (p_user_id, p_task_id, v_task.reward_bdt, current_date, p_source);

  v_new_xp := v_user.tree_xp + case when v_task.category = 'adsgram' then 20 else 35 end;
  v_new_stage := least(5, greatest(1, 1 + floor(v_new_xp / 180)::integer));

  update public.users
  set balance_bdt = balance_bdt + v_task.reward_bdt,
      total_earned_bdt = total_earned_bdt + v_task.reward_bdt,
      ads_watched = ads_watched + 1,
      tasks_completed = tasks_completed + 1,
      tree_xp = v_new_xp,
      tree_stage = v_new_stage,
      tree_sunlight = least(100, tree_sunlight + 8),
      leaf_streak = case
        when v_task.category = 'daily' and last_checkin_date = current_date - 1 then leaf_streak + 1
        when v_task.category = 'daily' and last_checkin_date is distinct from current_date then 1
        else leaf_streak
      end,
      last_checkin_date = case when v_task.category = 'daily' then current_date else last_checkin_date end,
      updated_at = now()
  where id = p_user_id
  returning * into v_user;

  return jsonb_build_object(
    'ok', true,
    'reward_bdt', v_task.reward_bdt,
    'balance_bdt', v_user.balance_bdt,
    'completed_today', v_done_today + 1
  );
end;
$$;

-- =====================================================================
-- Atomic RPC: Apply Referral Bonus (৳10 per referral)
-- =====================================================================
create or replace function public.apply_referral_bonus(
  p_referred_user_id uuid,
  p_referral_code text
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_referrer public.users%rowtype;
  v_referred public.users%rowtype;
  v_bonus numeric(10,2) := 10.00;
begin
  select * into v_referred from public.users where id = p_referred_user_id for update;
  if not found or v_referred.referred_by is not null then
    return jsonb_build_object('ok', false, 'error', 'Referral already applied or user missing.');
  end if;

  select * into v_referrer from public.users where upper(referral_code) = upper(p_referral_code) for update;
  if not found or v_referrer.id = p_referred_user_id then
    return jsonb_build_object('ok', false, 'error', 'Invalid referral code.');
  end if;

  insert into public.referrals(referrer_id, referred_user_id, bonus_bdt, status)
  values (v_referrer.id, p_referred_user_id, v_bonus, 'credited');

  update public.users
  set referred_by = v_referrer.id,
      balance_bdt = balance_bdt + v_bonus,
      total_earned_bdt = total_earned_bdt + v_bonus,
      updated_at = now()
  where id = p_referred_user_id;

  update public.users
  set balance_bdt = balance_bdt + v_bonus,
      total_earned_bdt = total_earned_bdt + v_bonus,
      referral_count = referral_count + 1,
      referral_earnings_bdt = referral_earnings_bdt + v_bonus,
      updated_at = now()
  where id = v_referrer.id;

  return jsonb_build_object('ok', true, 'bonus_bdt', v_bonus);
end;
$$;

-- =====================================================================
-- Atomic RPC: Request Withdrawal
-- =====================================================================
-- Drop legacy 5-arg overload if it exists to avoid PostgREST PGRST203 ambiguity
drop function if exists public.request_withdrawal(uuid, text, numeric, text, text);

create or replace function public.request_withdrawal(
  p_user_id uuid,
  p_method text,
  p_amount_bdt numeric,
  p_account_number text,
  p_receive_label text,
  p_bypass_referral boolean default false
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_user public.users%rowtype;
  v_withdrawal public.withdrawals%rowtype;
begin
  if p_amount_bdt <= 0 then
    return jsonb_build_object('ok', false, 'error', 'Invalid withdrawal amount.');
  end if;

  select * into v_user from public.users where id = p_user_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'User not found.');
  end if;

  if not p_bypass_referral and v_user.referral_count < 4 then
    return jsonb_build_object('ok', false, 'error', 'Minimum 4 referrals required to withdraw.');
  end if;

  if v_user.balance_bdt < p_amount_bdt then
    return jsonb_build_object('ok', false, 'error', 'Insufficient balance.');
  end if;

  update public.users
  set balance_bdt = balance_bdt - p_amount_bdt,
      total_withdrawn_bdt = total_withdrawn_bdt + p_amount_bdt,
      updated_at = now()
  where id = p_user_id;

  insert into public.withdrawals(user_id, method, amount_bdt, account_number, receive_label, status)
  values (p_user_id, p_method, p_amount_bdt, p_account_number, p_receive_label, 'pending')
  returning * into v_withdrawal;

  return jsonb_build_object('ok', true, 'withdrawal_id', v_withdrawal.id, 'balance_bdt', v_user.balance_bdt - p_amount_bdt);
end;
$$;

-- =====================================================================
-- Seed initial tasks
-- =====================================================================
-- Remove legacy sample tasks and duplicate second video ad task
delete from public.tasks
where id in ('adsgram-reward-2', 'join-official-channel', 'join-community-group', 'follow-social-page');

insert into public.tasks (id, title, title_bn, description, category, reward_bdt, daily_limit, cooldown_seconds, action_url, adsgram_block_id, sort_order)
values
  ('adsgram-reward-1', 'Watch Reward Video', 'ভিডিও অ্যাড দেখুন', 'Watch the full sponsored video without closing early to earn ৳0.80 per ad.', 'adsgram', 0.80, 999999, 15, null, '66932', 1),
  ('ad-view-special', 'Ad View Special', 'Ad View Task 1', 'লিংক ভিজিট করে সহজেই ৳২.০০ বোনাস জিতে নিন।', 'social', 2.00, 999999, 18000, 'https://asiafilm.org/4/5e41374af5e20288afad65cea8753ac2', null, 2),
  ('ad-view-special-2', 'Ad View Task 2', 'Ad View Task 2', 'লিংক ভিজিট করে সহজেই ৳১.০০ বোনাস জিতে নিন।', 'social', 1.00, 999999, 18000, 'https://uplcm.com/4/9508141', null, 3),
  ('channel-join-onetime', 'Join Official Channel', 'অফিসিয়াল চ্যানেল জয়েন', 'অফিসিয়াল টেলিগ্রাম চ্যানেলে জয়েন করে একবারেই ৳২.০০ বোনাস নিন।', 'telegram', 2.00, 1, 0, null, null, 4),
  ('daily-leaf-checkin', 'Daily Leaf Check-in', 'দৈনিক পাতা চেক-ইন', 'Open Leaf | তরু every day to collect your fresh leaf reward.', 'daily', 3.00, 1, 0, null, null, 5),
  ('sponsored-task-1', 'Sponsored Partner Task', 'স্পনসরড চ্যানেল টাস্ক', 'Complete a partner channel or app task inside Telegram to earn Taka.', 'adsgram', 0.90, 999999, 10, null, 'task-66933', 6)
on conflict (id) do update set
  title = excluded.title,
  title_bn = excluded.title_bn,
  description = excluded.description,
  category = excluded.category,
  reward_bdt = excluded.reward_bdt,
  daily_limit = excluded.daily_limit,
  cooldown_seconds = excluded.cooldown_seconds,
  action_url = excluded.action_url,
  adsgram_block_id = excluded.adsgram_block_id,
  sort_order = excluded.sort_order,
  is_active = true;

-- =====================================================================
-- Row Level Security (server uses service_role key; clients stay locked)
-- =====================================================================
alter table public.users enable row level security;
alter table public.tasks enable row level security;
alter table public.task_completions enable row level security;
alter table public.referrals enable row level security;
alter table public.withdrawals enable row level security;

-- 6. App Settings (singleton row id = 1 for links & global notice)
create table if not exists public.app_settings (
  id integer primary key default 1 check (id = 1),
  support_url text not null default '',
  channel_url text not null default '',
  payment_group_url text not null default '',
  channel_chat_id text not null default '',
  payment_group_chat_id text not null default '',
  global_notice text not null default '',
  auto_payment_posts_enabled boolean not null default true,
  min_withdraw_referrals integer not null default 4,
  updated_at timestamptz not null default now()
);

alter table public.app_settings add column if not exists channel_chat_id text not null default '';
alter table public.app_settings add column if not exists payment_group_chat_id text not null default '';
alter table public.app_settings add column if not exists auto_payment_posts_enabled boolean not null default true;
alter table public.app_settings add column if not exists min_withdraw_referrals integer not null default 4;

insert into public.app_settings (id) values (1) on conflict (id) do nothing;

alter table public.app_settings enable row level security;

drop policy if exists "Allow public read active tasks" on public.tasks;
create policy "Allow public read active tasks"
  on public.tasks for select
  using (is_active = true);

-- =====================================================================
-- 7. Gift Codes & Atomic Redemption RPC
-- =====================================================================
create table if not exists public.gift_codes (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  reward_bdt numeric(10,2) not null check (reward_bdt > 0),
  max_claims integer not null check (max_claims >= 1),
  claimed_count integer not null default 0 check (claimed_count >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists idx_gift_codes_code on public.gift_codes(upper(code));

create table if not exists public.gift_code_claims (
  id uuid primary key default gen_random_uuid(),
  gift_code_id uuid not null references public.gift_codes(id) on delete cascade,
  user_id uuid not null references public.users(id) on delete cascade,
  reward_bdt numeric(10,2) not null,
  created_at timestamptz not null default now(),
  unique (gift_code_id, user_id)
);

alter table public.gift_codes enable row level security;
alter table public.gift_code_claims enable row level security;

create or replace function public.redeem_gift_code(
  p_telegram_id bigint,
  p_code text
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_user public.users%rowtype;
  v_gift public.gift_codes%rowtype;
begin
  select * into v_user from public.users where telegram_id = p_telegram_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'অ্যাকাউন্ট পাওয়া যায়নি।');
  end if;
  if v_user.is_banned then
    return jsonb_build_object('ok', false, 'error', 'আপনার অ্যাকাউন্ট সাসপেন্ড করা হয়েছে।');
  end if;

  select * into v_gift from public.gift_codes where upper(code) = upper(trim(p_code)) for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'গিফট কোডটি সঠিক নয় বা মেয়াদ শেষ হয়েছে।');
  end if;
  if not v_gift.is_active then
    return jsonb_build_object('ok', false, 'error', 'এই গিফট কোডটি বর্তমানে বন্ধ রয়েছে।');
  end if;
  if exists (
    select 1 from public.gift_code_claims
    where gift_code_id = v_gift.id and user_id = v_user.id
  ) then
    return jsonb_build_object('ok', false, 'error', 'আপনি ইতিমধ্যে এই গিফট কোডটি ব্যবহার করেছেন!');
  end if;
  if v_gift.claimed_count >= v_gift.max_claims then
    return jsonb_build_object('ok', false, 'error', 'দুঃখিত! এই গিফট কোডের লিমিট শেষ হয়ে গেছে।');
  end if;

  insert into public.gift_code_claims(gift_code_id, user_id, reward_bdt)
  values (v_gift.id, v_user.id, v_gift.reward_bdt);

  update public.gift_codes
  set claimed_count = claimed_count + 1
  where id = v_gift.id;

  update public.users
  set balance_bdt = balance_bdt + v_gift.reward_bdt,
      total_earned_bdt = total_earned_bdt + v_gift.reward_bdt,
      updated_at = now()
  where id = v_user.id;

  return jsonb_build_object(
    'ok', true,
    'code', v_gift.code,
    'reward_bdt', v_gift.reward_bdt
  );
end;
$$;

grant all on table public.gift_codes to service_role;
grant all on table public.gift_code_claims to service_role;
grant execute on function public.redeem_gift_code(bigint, text) to service_role;

notify pgrst, 'reload schema';

