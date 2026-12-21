# Leaf | তারু — VPS + Supabase + Telegram Mini App Setup

এই গাইডটি অনুসরণ করে আপনি আপনার Ubuntu VPS-এ **Leaf | তারু** টেলিগ্রাম বট ও Mini App সম্পূর্ণ লাইভ করতে পারবেন।

## 1. Supabase Database Setup
1. [supabase.com](https://supabase.com) এ নতুন প্রজেক্ট তৈরি করুন।
2. **SQL Editor** ওপেন করে `supabase/schema.sql` ফাইলের পুরো SQL পেস্ট করে **Run** করুন।
3. **Project Settings → API** থেকে সংগ্রহ করুন:
   - `SUPABASE_URL`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `SUPABASE_ANON_KEY`

## 2. Telegram Bot & Adsgram Setup
1. Telegram-এ `@BotFather` থেকে `/newbot` দিয়ে বট তৈরি করে `TELEGRAM_BOT_TOKEN` ও username নিন।
2. `@BotFather → /newapp` অথবা **Bot Settings → Menu Button**-এ আপনার ডোমেইনের HTTPS URL (`https://your-domain.com`) সেট করুন।
3. [partner.adsgram.ai](https://partner.adsgram.ai) থেকে আপনার Mini App-এর জন্য `ADSGRAM_BLOCK_ID` নিন।
   - S2S Reward Callback URL (optional): `https://your-domain.com/api/adsgram/callback?userid=[userId]&taskId=adsgram-reward-1&secret=YOUR_SECRET`

## 3. Environment File (`.env`)
```bash
cp .env.example .env
nano .env
```
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_BOT_USERNAME`, `ADSGRAM_BLOCK_ID`, এবং `APP_URL` বসিয়ে সেভ করুন।

## 4. Build & Run on VPS (PM2)
```bash
npm install
npm run build

# Mini App + API server
pm2 start "npm run start" --name leaf-web

# Standalone Telegram Bot (polling)
pm2 start "npm run bot" --name leaf-bot

pm2 save
pm2 startup
```

## 5. Nginx + SSL (Certbot)
```nginx
server {
    server_name your-domain.com;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```
তারপর SSL নিন: `sudo certbot --nginx -d your-domain.com`
