# Contributing to ProBot

ProBot is a Telegram Serverless (`tgcloud`) bot: JavaScript only, no npm
packages in the runtime, no filesystem, no timers. Handlers live in
`tgcloud/handlers/`, shared logic in `tgcloud/lib/`, the Mini App endpoint
in `tgcloud/endpoints/app.js` and its single-file frontend in
`dist/index.html`.

## Local checks

```bash
npm install
npm test       # stubbed SDK tests, no network / no real Telegram
npm run lint   # syntax check for every source file
```

Both must pass before any deploy. CI runs the same checks on every push
and pull request to `main`.

## Rules that keep money safe

- Wallet/order mutations are fail-closed: a kv error must never become a
  fake zero balance or overwrite real orders.
- Every money credit/debit is idempotent by a unique `ref`; a retry must
  never move money twice.
- Discounts never stack: promo, loyalty, daily spin and VIP — best wins.
- Order price/rate snapshots are immutable after creation (price lock).
- Never collect account passwords or credentials from users.
- Never commit secrets. The tgcloud CLI token lives in `.tgcloud/`
  (git-ignored) or GitHub Actions secrets; see `.env.example`.

## Adding a feature

1. Put shared logic in `tgcloud/lib/` so bot and Mini App use one path.
2. Gate it with a feature flag in `tgcloud/lib/config.js` when it can be
   switched off by the admin.
3. Add a test in `tests/run.mjs` for the money/state edge cases.
4. Keep Persian and English strings together for bot-facing text.
