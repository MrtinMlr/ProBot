# ProBot

A Telegram bot built on Telegram Serverless (`tgcloud`).

Features:
- Persian / English user menu with colored buttons
- Shop catalog with subscription activation plans, prices in USD and Toman
- Order flow with Telegram Stars payment
- Live currency, gold, crypto and forex rates
- Profile, referral link, channels and support

## Run

```bash
npm install
npx tgcloud login
npx tgcloud push
npx tgcloud migrate --safe
```

Code lives in `tgcloud/` (handlers, lib, schema). Credentials are kept in
`.tgcloud/` and are never committed.
