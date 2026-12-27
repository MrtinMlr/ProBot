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
- `tgcloud/schema.js` — serverless SQL schema (referrals + staged mirror tables)
- `tgcloud/tasks/` — background tasks (`marketing` daily, `notify` queue drain)
- `tgcloud/lib/sqlmirror.js` — staged SQLite dual-write mirror (KV stays source of truth)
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
workflow refuses to deploy otherwise). The CardGozar key is injected into
`tgcloud/lib/config.js` at deploy time and its committed value stays empty.
The numeric admin ID is currently also committed in `config.js` (it is an
identifier, not a credential); removing it from the public repo/history is
an owner decision that is still open.

## Configuration

`tgcloud/lib/config.js` holds the Mini App URL, support username, admin
chat ID, maintenance toggle, feature flags, and reward percentages.
Discount codes are defined in `tgcloud/lib/shop.js` (`DISCOUNT_CODES`).
No bot token or CLI token ever lives in this repository.

## License

All rights reserved — see [LICENSE](LICENSE). This code is public for
reference only; reuse requires prior written permission.

## Reliability notes

Use Node 22 for CI and deploy (both workflows and the binary banners are
in the repo; CI and Deploy were green at `9f8dfe14`). Telegram Serverless
KV supports atomic `add`/`incr`/`compareAndSwap` (locks, rate limits,
order numbers, daily wallet-limit counters and charge claims use them,
with owner-token fallback) and consistent reads (used on financial paths;
display reads stay ordinary to respect consistent-read rate limits).
Lock release is a CAS tombstone with a 60s TTL, never an unconditional
delete that could remove a successor's lock. Wallet idempotency uses one
durable KV record per operation (plus a SQLite mirror row), independent
of the prunable ledger. Discount reservations are never pruned while
active and fail closed past the byte budget. Multi-key flows are still
not one transaction, so wallet/order flows also use validation-first
checkout, idempotency refs, a transaction journal, compensation refunds,
persistent refund attempts (an attempt with no recorded outcome is
`REFUND_OUTCOME_UNKNOWN` and is never auto-retried), a notification queue
that claims under lock, sends unlocked, and merges results by id so
enqueues during processing are not lost, and an admin
reconciliation/analytics/expiry view. These mitigate races; they do not
make multi-key money flows atomic, and there are no timers in serverless
for lock renewal. Lists stored in one KV value are byte-pruned to a 48KB
budget (KV caps values at 64KB); the notification queue fails visibly
with `QUEUE_FULL` instead of writing an oversized value, and admin lists
distinguish a database read error from an empty list. SQLite migration
is staged: `probot_orders`, `probot_tickets`, `probot_audit`,
`probot_wallet_ops` and `probot_known_users` mirror tables receive
best-effort dual-writes while KV remains the source of truth, with full
fallback if the migration is not applied yet. After deploying a schema
change, run `npx tgcloud migrate --safe` (`tgcloud push` only reports
pending DB changes); the Mini App admin panel shows mirror counts and
migration status. Reads switch module by module only after production
reconcile counts match, and no KV data is deleted in this stage. A
staging bot and real-device/payment proof remain deferred.
CardGozar invoice creation holds a 60s lock (stealable only after 45s)
plus a persistent `cardgozarCreatingAt` claim on the order/top-up, so a
stolen lock alone cannot mint a duplicate invoice inside that window;
the Mini App timeout does not cancel a server operation, so money
actions warn the user to check orders/profile before retrying.
The Mini App has no inline event handlers (CSP-safe delegation with an
action whitelist) and its inline script is allowlisted in the CSP by
SHA-256 hash instead of `unsafe-inline`; `style-src` still allows inline
styles. GitHub Actions deploy additionally needs `TGCLOUD_TOKEN` in the exact
`app<id>:<secret>` CLI format; a malformed secret fails `tgcloud push`
even when CI is green.
