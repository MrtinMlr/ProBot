# ProBot

A Telegram shop bot built on Telegram Serverless (`tgcloud`): subscription
activation plans sold with a transparent service fee, a wallet, Telegram
Stars payments, inline-mode product search, and a Mini App with an admin panel.

## Features

- Persian / English menu with colored buttons and a persistent reply keyboard
- Catalog of official subscription plans (USD list price + 10% margin; Telegram products priced in TON at the live TON rate,
  Toman at the exact live free-market rate, refreshed about every 90 seconds; no rounding)
- Payments: Telegram Stars (automatic), wallet balance, CardGozar
  card-to-card (invoice + verify polling), direct TON and USDT-on-TON
  (on-chain check). TRX was removed (2026-12-25).
- Wallet with top-ups, ledger, daily limits, cashback, gift cards, VIP,
  loyalty tiers, referral discount codes (1-20% per referral purchase), daily spin discount, promo codes
  (quota consumed only when an order is actually paid)
- Cart, favorites, search, popular products, order tracking
  (send the `PB-...` order ID anytime), support tickets, reviews
- Inline mode: `@PromplyBot <query>` in any chat searches products and shares a card deep-linking into the bot
- Mini App (`dist/index.html` + `tgcloud/endpoints/app.js`): shop, cart,
  wallet, orders, My Services, profile, and an admin panel visible
  only to the admin chat
- Admin commands: `/admin`, `/orders`, `/paid ORDER_ID`, `/activate`,
  `/refund`, `/broadcast`, `/maintenance on|off`, `/walletlock`,
  `/blacklist`, `/note`, `/audit`, `/tickets`, `/flag`, `/giftcard`,
  `/vipgrant`, `/export orders|users`

## Layout

- `tgcloud/handlers/` — one file per Telegram update type
  (`message`, `callback_query`, `pre_checkout_query`, `inline_query`)
- `tgcloud/lib/` — shared logic used by both the bot and the Mini App
  (menu, shop, orders, wallet, checkout, rates, features, extras)
- `tgcloud/endpoints/app.js` — Mini App RPC endpoint (identity only from
  verified initData; admin actions re-checked server-side)
- `tgcloud/schema.js` — serverless SQL schema (referrals)
- `dist/` — Mini App static frontend (single file, deployed by tgcloud)
- `tests/` — automated tests with an in-memory SDK stub (no network)

## Develop

```bash
npm install
npm test        # automated tests
npm run lint    # syntax check for all source files + Mini App inline script
```

## Deploy

```bash
npx tgcloud login   # CLI token from BotFather; kept in .tgcloud/, never committed
npx tgcloud push
npx tgcloud migrate --safe
npx tgcloud webhook sync
```

GitHub Actions (`.github/workflows/`) runs tests/lint on every push and
deploys `main` to Telegram Serverless. It needs three repository secrets:
`TGCLOUD_TOKEN` (the tgcloud CLI token), `ADMIN_CHAT_ID` (the admin's
numeric Telegram ID) and `CARDGOZAR_API_KEY` (must start with `cg_live_`; the
workflow refuses to deploy otherwise). The latter two are injected into
`tgcloud/lib/config.js` at deploy time; the committed values stay empty.

## Configuration

`tgcloud/lib/config.js` holds the Mini App URL, support username, admin
chat ID, maintenance toggle, feature flags, and reward percentages.
Discount codes are defined in `tgcloud/lib/shop.js` (`DISCOUNT_CODES`).
No bot token or CLI token ever lives in this repository.

## License

All rights reserved — see [LICENSE](LICENSE). This code is public for
reference only; reuse requires prior written permission.

## Reliability notes

Use Node 22 for CI and deploy. Telegram Serverless KV supports atomic
`add`/`incr`/`compareAndSwap` (locks, rate limits, order numbers and
charge claims use them, with owner-token fallback), but multi-key flows
are still not one transaction, so wallet/order flows also use
validation-first checkout, idempotency refs, a transaction journal,
compensation refunds,
persistent refund attempts (an attempt with no recorded outcome is
`REFUND_OUTCOME_UNKNOWN` and is never auto-retried), a notification queue
that claims under lock, sends unlocked, and merges results by id so
enqueues during processing are not lost, and an admin
reconciliation/analytics/expiry view. These mitigate races; they do not
make multi-key money flows atomic, and there are no timers in serverless
for lock renewal. Lists stored in one KV value are byte-pruned to a 48KB
budget (KV caps values at 64KB). Migrating users/tickets/audit/ledger to
the platform SQLite database, and a staging bot, remain deferred staged
work for serious financial volume.
CardGozar invoice creation holds a 60s lock (stealable only after 45s)
plus a persistent `cardgozarCreatingAt` claim on the order/top-up, so a
stolen lock alone cannot mint a duplicate invoice inside that window;
the Mini App timeout does not cancel a server operation, so money
actions warn the user to check orders/profile before retrying.
Note: `.github/workflows/` and binary banners are not in the text push
manifest, so repo workflows can lag local copies (Node version, asset
preflight list); tests assert the repo as-is, and updating workflows /
uploading banners to the repo needs Martin or workflow-scoped access.
GitHub Actions deploy additionally needs `TGCLOUD_TOKEN` in the exact
`app<id>:<secret>` CLI format; a malformed secret fails `tgcloud push`
even when CI is green.
