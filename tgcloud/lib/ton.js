import { fetch } from 'sdk';
import { TON_PAYMENT_ADDRESS, USDT_JETTON_MASTER, TONCENTER_API_BASE_URL, TONAPI_BASE_URL } from './config.js';
import { updateOrder } from './orders.js';
import { creditTopup, claimChargeId, isExpired } from './wallet.js';

// Direct TON payment (no gateway, no fee): the buyer sends native TON to
// Martin's wallet with the order/top-up id as the transfer comment, then
// taps Check payment. Verification reads the destination account's
// on-chain history (Toncenter first, TonAPI fallback) and matches
// destination + amount >= locked nanoTON + exact comment + timestamp.
// The transaction hash is claimed globally before confirming, so one
// transfer can never pay two records (replay protection).
export const NANO_PER_TON = 1000000000n;

const nanoOf = (v) => {
  try {
    if (typeof v === 'bigint') return v > 0n ? v : null;
    if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? BigInt(Math.round(v)) : null;
    const s = String(v ?? '').trim();
    return /^\d+$/.test(s) && BigInt(s) > 0n ? BigInt(s) : null;
  } catch { return null; }
};
export const formatTonNano = (nano) => {
  const n = nanoOf(nano);
  if (n == null) return null;
  const whole = n / NANO_PER_TON;
  const frac = String(n % NANO_PER_TON).padStart(9, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : String(whole);
};
// Exact TON due for a Toman amount at the live TON/Toman rate, rounded
// UP to the nanoTON so the locked amount never undercharges.
export function tonNanoForToman(amountToman, tonToman) {
  const toman = Number(amountToman), rate = Number(tonToman);
  if (!Number.isFinite(toman) || toman <= 0 || !Number.isFinite(rate) || rate <= 0) return null;
  return String(BigInt(Math.ceil((toman / rate) * 1e9)));
}
export function tonNanoForOrder(order, rates) {
  if (order?.tonAmountNano && nanoOf(order.tonAmountNano)) return String(order.tonAmountNano);
  // Telegram products already carry their exact TON price (discount in).
  if (Number(order?.priceTon) > 0) return String(BigInt(Math.ceil(Number(order.priceTon) * 1e9)));
  return tonNanoForToman(order?.priceToman, rates?.tonToman);
}
export function tonNanoForTopup(topup, rates) {
  if (topup?.tonAmountNano && nanoOf(topup.tonAmountNano)) return String(topup.tonAmountNano);
  return tonNanoForToman(topup?.amountToman, rates?.tonToman);
}
// Invoice patch locked onto the record at first display; the amount and
// comment never change afterwards, even if the TON rate moves.
export function tonInvoicePatch(record, nano, rates) {
  if (!record?.id || !nanoOf(nano)) return null;
  return {
    paymentMethod: 'ton',
    tonPaymentAddress: TON_PAYMENT_ADDRESS,
    tonAmountNano: String(nano),
    tonAmount: formatTonNano(nano),
    tonComment: record.id,
    tonUsdRate: rates?.tonUsd ?? record.tonUsdRate ?? null,
    tonTomanRate: rates?.tonToman ?? record.tonTomanRate ?? null,
    tonInvoiceCreatedAt: record.tonInvoiceCreatedAt ?? Date.now(),
    tonError: null,
  };
}
export const tonPaymentUrl = (record) => record?.tonAmountNano && record?.id
  ? `https://app.tonkeeper.com/transfer/${TON_PAYMENT_ADDRESS}?amount=${record.tonAmountNano}&text=${encodeURIComponent(record.tonComment ?? record.id)}`
  : null;

// TON friendly addresses differ only by bounceable/testnet flags; the
// account identity is workchain + 32-byte hash. Compare that, so EQ/UQ
// (and raw 0:hex) forms of Martin's wallet all match, nothing else does.
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function decodeFriendly(address) {
  const s = String(address ?? '').trim().replace(/-/g, '+').replace(/_/g, '/');
  if (!/^[A-Za-z0-9+/]{48}$/.test(s)) return null;
  const bytes = [];
  for (let i = 0; i < s.length; i += 4) {
    const n = (B64.indexOf(s[i]) << 18) | (B64.indexOf(s[i + 1]) << 12)
      | (B64.indexOf(s[i + 2]) << 6) | B64.indexOf(s[i + 3]);
    bytes.push((n >> 16) & 255, (n >> 8) & 255, n & 255);
  }
  if (bytes.length !== 36) return null;
  const workchain = bytes[1] > 127 ? bytes[1] - 256 : bytes[1];
  return `${workchain}:${bytes.slice(2, 34).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}
export function tonAddressKey(address) {
  const s = String(address ?? '').trim();
  const raw = /^(-?\d+):([0-9a-fA-F]{64})$/.exec(s);
  if (raw) return `${Number(raw[1])}:${raw[2].toLowerCase()}`;
  return decodeFriendly(s);
}
export const sameTonAddress = (a, b) => {
  const ka = tonAddressKey(a), kb = tonAddressKey(b);
  return ka != null && ka === kb;
};

const commentOf = (tx) => String(
  tx?.in_msg?.message ?? tx?.in_msg?.msg_data?.text ?? tx?.comment ?? '').trim();

// Normalize Toncenter getTransactions rows.
function fromToncenter(body) {
  if (!body?.ok || !Array.isArray(body.result)) return null;
  return body.result.map((tx) => ({
    hash: tx?.transaction_id?.hash ?? tx?.hash ?? null,
    lt: tx?.transaction_id?.lt ?? null,
    utime: Number(tx?.utime) || null,
    source: tx?.in_msg?.source ?? null,
    destination: tx?.in_msg?.destination ?? null,
    valueNano: tx?.in_msg?.value ?? null,
    comment: commentOf(tx),
    bounced: tx?.in_msg?.bounced === true,
  }));
}
// Normalize TonAPI account events (TonTransfer actions).
function fromTonApi(body) {
  if (!Array.isArray(body?.events)) return null;
  const out = [];
  for (const ev of body.events) {
    for (const act of ev?.actions ?? []) {
      const tr = act?.TonTransfer;
      if (!tr) continue;
      out.push({
        hash: ev.event_id ?? null,
        lt: ev.lt ?? null,
        utime: Number(ev.timestamp) || null,
        source: tr.sender?.address ?? null,
        destination: tr.recipient?.address ?? null,
        valueNano: tr.amount ?? null,
        comment: String(tr.comment ?? '').trim(),
        bounced: act.status === 'failed' || ev.in_progress === true,
      });
    }
  }
  return out;
}

async function fetchJson(fetchFn, url) {
  const res = await (fetchFn ?? fetch)(url, { headers: { accept: 'application/json' } });
  if (!res || res.ok === false) throw new Error(`http ${res?.status ?? '?'}`);
  return res.json();
}

// Read recent inbound transfers to the payment wallet. Toncenter without
// a key is limited to ~1 rps, so pagination only walks back while the
// page is full and still newer than the invoice (max 3 pages).
export async function fetchTonTransfers({ sinceMs = 0, fetchFn, address = TON_PAYMENT_ADDRESS } = {}) {
  const sinceSec = Math.floor(sinceMs / 1000);
  try {
    const all = [];
    let lt = null, hash = null;
    for (let page = 0; page < 3; page++) {
      const q = `address=${encodeURIComponent(address)}&limit=100&archival=true`
        + (lt && hash ? `&lt=${encodeURIComponent(lt)}&hash=${encodeURIComponent(hash)}` : '');
      const rows = fromToncenter(await fetchJson(fetchFn, `${TONCENTER_API_BASE_URL}/getTransactions?${q}`));
      if (!rows) throw new Error('bad toncenter response');
      all.push(...rows);
      const oldest = rows[rows.length - 1];
      if (rows.length < 100 || !oldest?.lt || !oldest?.hash
        || (oldest.utime != null && oldest.utime < sinceSec)) break;
      lt = oldest.lt; hash = oldest.hash;
    }
    return { ok: true, source: 'toncenter', transfers: all };
  } catch { /* fall through to TonAPI */ }
  try {
    const body = await fetchJson(fetchFn,
      `${TONAPI_BASE_URL}/accounts/${encodeURIComponent(address)}/events?limit=100&subject_only=false`);
    const rows = fromTonApi(body);
    if (!rows) throw new Error('bad tonapi response');
    return { ok: true, source: 'tonapi', transfers: rows };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', transfers: [] };
  }
}

// Pure match: exact comment, our wallet, at least the locked amount,
// not before the record existed (5 min clock-skew allowance), inbound
// (has a source), not bounced. Overpayment is accepted.
export function matchTonTransfer(transfers, { comment, amountNano, sinceMs = 0, address = TON_PAYMENT_ADDRESS } = {}) {
  const need = nanoOf(amountNano);
  if (!comment || need == null) return null;
  const sinceSec = Math.floor(sinceMs / 1000) - 300;
  const hits = (transfers ?? []).filter((tx) =>
    tx && tx.hash && tx.source && !tx.bounced
    && tx.comment === comment
    && sameTonAddress(tx.destination, address)
    && nanoOf(tx.valueNano) != null && nanoOf(tx.valueNano) >= need
    && (tx.utime == null || tx.utime >= sinceSec));
  hits.sort((a, b) => (a.utime ?? 0) - (b.utime ?? 0));
  return hits[0] ?? null;
}

export async function verifyTonPayment(record, opts = {}) {
  const amountNano = record?.tonAmountNano;
  const comment = record?.tonComment ?? record?.id;
  if (!record?.id || !nanoOf(amountNano))
    return { ok: false, paid: false, code: 'NO_INVOICE' };
  const sinceMs = Math.min(record.createdAt ?? Date.now(), record.tonInvoiceCreatedAt ?? Date.now());
  const fetched = opts.transfers
    ? { ok: true, source: 'test', transfers: opts.transfers }
    : await fetchTonTransfers({ sinceMs, fetchFn: opts.fetchFn });
  if (!fetched.ok) return { ok: false, paid: false, code: fetched.code ?? 'NETWORK_ERROR' };
  const tx = matchTonTransfer(fetched.transfers, { comment, amountNano, sinceMs });
  if (!tx) return { ok: true, paid: false, code: 'NOT_PAID', source: fetched.source };
  return {
    ok: true, paid: true, source: fetched.source,
    txHash: String(tx.hash), lt: tx.lt ?? null, utime: tx.utime ?? null,
    fromAddress: tx.source ?? null, amountNano: String(nanoOf(tx.valueNano)),
    expectedNano: String(amountNano),
  };
}

// Idempotent confirmation, mirroring CardGozar: claim the tx hash for
// this record first (same record may re-claim after a lost update),
// never confirm expired/cancelled records automatically.
async function claimTonTx(record, verification, prefix = 'ton:') {
  if (!verification?.txHash) return false;
  return claimChargeId(`${prefix}${verification.txHash}`, record.id);
}
export async function confirmTonOrder(userId, order, verification, opts = {}) {
  const method = opts.method ?? 'ton';
  if (!order) return { ok: false, code: 'NOT_FOUND', order: null, newlyPaid: false };
  if (order.status === 'paid') return { ok: true, order, newlyPaid: false };
  if (verification?.ok && verification.paid === true
    && (['cancelled', 'expired', 'refunded'].includes(order.status) || isExpired(order)))
    return { ok: false, code: 'PAID_AFTER_EXPIRY', order, newlyPaid: false };
  if (!verification?.ok || verification.paid !== true)
    return { ok: false, code: verification?.code ?? 'NOT_PAID', order, newlyPaid: false };
  if (!await claimTonTx(order, verification, opts.claimPrefix ?? 'ton:'))
    return { ok: false, code: 'TX_ALREADY_USED', order, newlyPaid: false };
  const updated = await updateOrder(userId, order.id, {
    status: 'paid', paidAt: Date.now(), paymentMethod: method,
    [`${method}TxHash`]: verification.txHash, [`${method}TxLt`]: verification.lt ?? null,
    [opts.amountField ?? 'tonPaidNano']: verification.amountNano,
    [`${method}FromAddress`]: verification.fromAddress ?? null,
    [`${method}VerifiedAt`]: Date.now(),
  });
  return {
    ok: updated?.status === 'paid', order: updated,
    newlyPaid: updated?.status === 'paid',
    code: updated?.status === 'paid' ? null : 'UPDATE_FAILED',
  };
}
export async function confirmTonTopup(userId, topup, verification, opts = {}) {
  const method = opts.method ?? 'ton';
  if (!topup) return { ok: false, code: 'NOT_FOUND', topup: null, balance: null, newlyPaid: false };
  if (topup.status === 'paid') return { ok: true, topup, balance: null, newlyPaid: false };
  if (verification?.ok && verification.paid === true
    && (['cancelled', 'expired', 'refunded'].includes(topup.status) || isExpired(topup)))
    return { ok: false, code: 'PAID_AFTER_EXPIRY', topup, balance: null, newlyPaid: false };
  if (!verification?.ok || verification.paid !== true)
    return { ok: false, code: verification?.code ?? 'NOT_PAID', topup, balance: null, newlyPaid: false };
  if (!await claimTonTx(topup, verification, opts.claimPrefix ?? 'ton:'))
    return { ok: false, code: 'TX_ALREADY_USED', topup, balance: null, newlyPaid: false };
  const r = await creditTopup(userId, topup.id, {
    paymentMethod: method, [`${method}TxHash`]: verification.txHash,
    [`${method}TxLt`]: verification.lt ?? null,
    [opts.amountField ?? 'tonPaidNano']: verification.amountNano,
    [`${method}FromAddress`]: verification.fromAddress ?? null,
    [`${method}VerifiedAt`]: Date.now(),
  });
  return {
    ok: r.topup?.status === 'paid', topup: r.topup, balance: r.balance,
    newlyPaid: r.credited === true,
    code: r.topup?.status === 'paid' ? null : 'UPDATE_FAILED',
  };
}

// ---------------------------------------------------------------------------
// USDT on TON (jetton) to the SAME wallet address as native TON. The buyer
// sends USDT (TON network only, never TRC20/BEP20) with the order/top-up id
// as the transfer comment, then taps Check payment. Verification reads the
// wallet's TonAPI account events and matches JettonTransfer actions for the
// official USDT jetton master only: recipient = our wallet, exact comment,
// amount >= locked micro-USDT (6 decimals), not failed/in-progress, not
// before the record existed. The event id is claimed globally (usdt:
// prefix) before confirming, so one transfer can never pay two records.
export const MICRO_PER_USDT = 1000000n;
export const formatUsdtMicro = (micro) => {
  const n = nanoOf(micro);
  if (n == null) return null;
  const whole = n / MICRO_PER_USDT;
  const frac = String(n % MICRO_PER_USDT).padStart(6, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : String(whole);
};
// Exact micro-USDT for a USD amount, rounded UP (epsilon guards float noise
// so $5.99 locks 5990000 micro, not 5990001).
export function usdtMicroForUsd(usd) {
  const v = Number(usd);
  if (!Number.isFinite(v) || v <= 0) return null;
  return String(BigInt(Math.ceil(v * 1e6 - 1e-4)));
}
export function usdtMicroForOrder(order, rates) {
  if (order?.usdtAmountMicro && nanoOf(order.usdtAmountMicro)) return String(order.usdtAmountMicro);
  // Stars are priced fixed in Toman: convert the Toman price at the locked
  // (or current) USD/Toman rate, never the Stars list USD price.
  if (order?.productSnapshot?.pricing === 'toman') {
    const rate = Number(order.usdTomanRate) > 0 ? Number(order.usdTomanRate) : Number(rates?.usdToman);
    if (!(Number(order.priceToman) > 0) || !(rate > 0)) return null;
    return usdtMicroForUsd(Number(order.priceToman) / rate);
  }
  // Normal + Telegram Premium/TON-package orders carry their exact
  // discounted USD value in priceUsd.
  return usdtMicroForUsd(order?.priceUsd);
}
export function usdtMicroForTopup(topup, rates) {
  if (topup?.usdtAmountMicro && nanoOf(topup.usdtAmountMicro)) return String(topup.usdtAmountMicro);
  if (Number(topup?.amountUsd) > 0) return usdtMicroForUsd(topup.amountUsd);
  const rate = Number(rates?.usdToman);
  if (!(Number(topup?.amountToman) > 0) || !(rate > 0)) return null;
  return usdtMicroForUsd(Number(topup.amountToman) / rate);
}
// Invoice patch locked onto the record at first display; amount and comment
// never change afterwards, even if rates move.
export function usdtInvoicePatch(record, micro, rates) {
  if (!record?.id || !nanoOf(micro)) return null;
  return {
    paymentMethod: 'usdt',
    usdtPaymentAddress: TON_PAYMENT_ADDRESS,
    usdtJettonMaster: USDT_JETTON_MASTER,
    usdtAmountMicro: String(micro),
    usdtAmount: formatUsdtMicro(micro),
    usdtComment: record.id,
    usdtUsdTomanRate: rates?.usdToman ?? record.usdtUsdTomanRate ?? null,
    usdtInvoiceCreatedAt: record.usdtInvoiceCreatedAt ?? Date.now(),
    usdtError: null,
  };
}
export const usdtPaymentUrl = (record) => record?.usdtAmountMicro && record?.id
  ? `https://app.tonkeeper.com/transfer/${TON_PAYMENT_ADDRESS}?jetton=${USDT_JETTON_MASTER}&amount=${record.usdtAmountMicro}&text=${encodeURIComponent(record.usdtComment ?? record.id)}`
  : null;

// Normalize TonAPI account events (JettonTransfer actions). The jetton
// master may arrive as jetton.address or jetton_master.address.
function fromTonApiJetton(body) {
  if (!Array.isArray(body?.events)) return null;
  const out = [];
  for (const ev of body.events) {
    for (const act of ev?.actions ?? []) {
      const tr = act?.JettonTransfer;
      if (!tr) continue;
      out.push({
        hash: ev.event_id ?? null,
        lt: ev.lt ?? null,
        utime: Number(ev.timestamp) || null,
        source: tr.sender?.address ?? null,
        destination: tr.recipient?.address ?? null,
        jettonMaster: tr.jetton?.address ?? tr.jetton_master?.address ?? null,
        valueMicro: tr.amount ?? null,
        comment: String(tr.comment ?? '').trim(),
        failed: act.status === 'failed' || ev.in_progress === true,
      });
    }
  }
  return out;
}

// Read recent jetton transfers to the payment wallet via TonAPI, walking
// back while pages are full and still newer than the invoice (max 3 pages).
export async function fetchUsdtTransfers({ sinceMs = 0, fetchFn, address = TON_PAYMENT_ADDRESS } = {}) {
  const sinceSec = Math.floor(sinceMs / 1000);
  try {
    const all = [];
    let beforeLt = null;
    for (let page = 0; page < 3; page++) {
      const q = `limit=100&subject_only=false` + (beforeLt ? `&before_lt=${encodeURIComponent(beforeLt)}` : '');
      const body = await fetchJson(fetchFn,
        `${TONAPI_BASE_URL}/accounts/${encodeURIComponent(address)}/events?${q}`);
      const rows = fromTonApiJetton(body);
      if (!rows) throw new Error('bad tonapi response');
      all.push(...rows);
      const events = body.events;
      const oldest = events[events.length - 1];
      if (events.length < 100 || !oldest?.lt
        || (Number(oldest.timestamp) > 0 && Number(oldest.timestamp) < sinceSec)) break;
      beforeLt = oldest.lt;
    }
    return { ok: true, source: 'tonapi', transfers: all };
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', transfers: [] };
  }
}

// Pure match: official USDT jetton only, our wallet, exact comment, at
// least the locked micro amount, inbound, not failed/in-progress, not
// before the record existed (5 min clock-skew allowance). Overpay accepted.
export function matchUsdtTransfer(transfers, { comment, amountMicro, sinceMs = 0, address = TON_PAYMENT_ADDRESS } = {}) {
  const need = nanoOf(amountMicro);
  if (!comment || need == null) return null;
  const sinceSec = Math.floor(sinceMs / 1000) - 300;
  const hits = (transfers ?? []).filter((tx) =>
    tx && tx.hash && tx.source && !tx.failed
    && tx.comment === comment
    && sameTonAddress(tx.destination, address)
    && sameTonAddress(tx.jettonMaster, USDT_JETTON_MASTER)
    && nanoOf(tx.valueMicro) != null && nanoOf(tx.valueMicro) >= need
    && (tx.utime == null || tx.utime >= sinceSec));
  hits.sort((a, b) => (a.utime ?? 0) - (b.utime ?? 0));
  return hits[0] ?? null;
}

export async function verifyUsdtPayment(record, opts = {}) {
  const amountMicro = record?.usdtAmountMicro;
  const comment = record?.usdtComment ?? record?.id;
  if (!record?.id || !nanoOf(amountMicro))
    return { ok: false, paid: false, code: 'NO_INVOICE' };
  const sinceMs = Math.min(record.createdAt ?? Date.now(), record.usdtInvoiceCreatedAt ?? Date.now());
  const fetched = opts.transfers
    ? { ok: true, source: 'test', transfers: opts.transfers }
    : await fetchUsdtTransfers({ sinceMs, fetchFn: opts.fetchFn });
  if (!fetched.ok) return { ok: false, paid: false, code: fetched.code ?? 'NETWORK_ERROR' };
  const tx = matchUsdtTransfer(fetched.transfers, { comment, amountMicro, sinceMs });
  if (!tx) return { ok: true, paid: false, code: 'NOT_PAID', source: fetched.source };
  return {
    ok: true, paid: true, source: fetched.source,
    txHash: String(tx.hash), lt: tx.lt ?? null, utime: tx.utime ?? null,
    fromAddress: tx.source ?? null, amountNano: String(nanoOf(tx.valueMicro)),
    expectedNano: String(amountMicro),
  };
}

const USDT_CONFIRM_OPTS = { method: 'usdt', claimPrefix: 'usdt:', amountField: 'usdtPaidMicro' };
export const confirmUsdtOrder = (userId, order, verification) =>
  confirmTonOrder(userId, order, verification, USDT_CONFIRM_OPTS);
export const confirmUsdtTopup = (userId, topup, verification) =>
  confirmTonTopup(userId, topup, verification, USDT_CONFIRM_OPTS);
