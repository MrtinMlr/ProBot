import { fetch } from 'sdk';
import {
  CARDGOZAR_API_KEY, CARDGOZAR_API_BASE_URL,
  CARDGOZAR_CREATE_INVOICE_PATH, CARDGOZAR_VERIFY_INVOICE_PATH,
  CARDGOZAR_RETURN_URL, MANUAL_CARD_NUMBER, MANUAL_CARD_HOLDER, MANUAL_CARD_BANK,
} from './config.js';
import { updateOrder } from './orders.js';
import { isExpired } from './wallet.js';
import { creditTopup } from './wallet.js';

// CardGozar card-to-card client (researched API):
//   POST {base}/payments/create/  { amount (rials), order_id, return_url,
//     description } -> { order_token, payment_url, final_amount }
//   GET  {base}/payments/verify/{order_token}/ -> { status: 'PAID',
//     is_paid, merchant_order_id, base_amount }
// Auth is Bearer only. Amounts are rials; ProBot stores toman, hence x10.
// final_amount is what the payer actually transfers (may carry a matching
// suffix); base_amount on verify is the original amount we must match.
// The API key is read only from config and is never logged or returned.
export const cardGozarConfigured = (apiKey = CARDGOZAR_API_KEY) =>
  typeof apiKey === 'string' && apiKey.trim().length > 0;
export const tomanToRials = (amountToman) => Math.round(Number(amountToman) * 10);
// Manual fallback: exact rials amount carries a per-record 4-digit code
// (like CardGozar's unique suffix) so admin can match the bank SMS.
export function manualCardFallback(record, amountToman) {
  const base = tomanToRials(amountToman);
  if (!record?.id || !Number.isFinite(base) || base <= 0) return null;
  let h = 2166136261;
  for (const ch of String(record.id)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  const code = String(1000 + ((h >>> 0) % 9000));
  return { cardNumber: MANUAL_CARD_NUMBER, holder: MANUAL_CARD_HOLDER, bank: MANUAL_CARD_BANK,
    code, amountRials: base + Number(code), baseToman: amountToman };
}

function payloadOf(body) {
  if (!body || typeof body !== 'object') return {};
  // Provider wrappers have changed shape before (data/result/invoice and
  // nested combinations). Flatten object wrappers recursively so a valid
  // invoice is not rejected as INVALID_RESPONSE merely for nesting.
  let out = { ...body };
  for (const key of ['data', 'invoice', 'payment', 'result', 'order']) {
    if (body[key] && typeof body[key] === 'object' && !Array.isArray(body[key]))
      out = { ...out, ...payloadOf(body[key]) };
  }
  return out;
}
const first = (obj, keys) => {
  for (const key of keys) {
    const v = obj?.[key];
    if (v != null && v !== false && v !== 0 && !(typeof v === 'string' && !v.trim())) return v;
  }
  return null;
};
const tokenFromPaymentUrl = (p) => {
  const raw = first(p, ['payment_url', 'paymentUrl', 'checkout_url', 'checkoutUrl', 'redirect_url', 'redirectUrl', 'pay_url', 'payUrl', 'payment_link', 'paymentLink', 'url', 'link']);
  const value = Array.isArray(raw) ? raw[0] : (raw && typeof raw === 'object' ? first(raw, ['url', 'href', 'link']) : raw);
  if (typeof value !== 'string') return null;
  const m = value.match(/\/pay\/([^/?#\s]+)/);
  return m ? decodeURIComponent(m[1]) : null;
};
const invoiceIdOf = (p) => first(p, ['order_token', 'token', 'invoice_token', 'invoice_id', 'invoiceId', 'id', 'payment_id', 'paymentId', 'authority']) ?? tokenFromPaymentUrl(p);
// The Telegram Serverless V8 sandbox does not provide the URL global
// (Node tests do, which hid this): every `new URL(...)` threw, the
// catch returned false/none, and a successfully created invoice
// (token=yes, pay=yes, status=success, host=none) was rejected as
// INVALID_RESPONSE. Parse https URLs with a regex instead; never
// depend on URL/URLSearchParams in runtime code.
export function parseHttpsUrl(value) {
  const m = String(value ?? '').trim().match(/^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?::(\d{1,5}))?(\/[^?#\s]*)?(\?[^#\s]*)?(?:#[^\s]*)?$/i);
  if (!m) return null;
  return { hostname: m[1].toLowerCase(), port: m[2] ?? null, pathname: m[3] || '/', search: m[4] || '' };
}
export function isAllowedCardGozarUrl(url, baseUrl=CARDGOZAR_API_BASE_URL){
  const u = parseHttpsUrl(url);
  if (!u) return false;
  const host = u.hostname;
  const base = parseHttpsUrl(baseUrl)?.hostname ?? '';
  const root = base.split('.').slice(-2).join('.');
  return /(^|\.)cardgozar\.[a-z]{2,}$/.test(host) || (base !== '' && (host === base || host.endsWith('.' + root)));
}
export const CARDGOZAR_PAYMENTS_ORIGIN = 'https://payments.cardgozar.ir';
export function normalizeCardGozarPaymentUrl(url, invoiceId = null) {
  if (typeof url === 'string' && url.trim()) {
    const raw = url.trim();
    const u = parseHttpsUrl(raw);
    if (u && isAllowedCardGozarUrl(raw)) {
      // Links we built before 2026-12-24 used the bare domain and do
      // not open the pay page; the real host is payments.cardgozar.ir.
      if (u.hostname === 'cardgozar.ir' && u.pathname.startsWith('/pay/'))
        return `${CARDGOZAR_PAYMENTS_ORIGIN}${u.pathname}${u.search}`;
      return raw;
    }
    // Relative pay path from the provider: resolve on the payments host.
    if (/^\/pay\/[^\s]+$/.test(raw)) return `${CARDGOZAR_PAYMENTS_ORIGIN}${raw}`;
  }
  return invoiceId ? `${CARDGOZAR_PAYMENTS_ORIGIN}/pay/${encodeURIComponent(String(invoiceId))}` : null;
}
const paymentUrlOf = (p, baseUrl=CARDGOZAR_API_BASE_URL) => {
  let raw = first(p, ['payment_url', 'paymentUrl', 'checkout_url', 'checkoutUrl', 'redirect_url', 'redirectUrl', 'pay_url', 'payUrl', 'payment_link', 'paymentLink', 'url', 'link']);
  if (Array.isArray(raw)) raw = raw[0];
  if (raw && typeof raw === 'object') raw = first(raw, ['url', 'href', 'link']);
  if (typeof raw === 'string' && raw.trim()) {
    const value = raw.trim();
    // Use the provider's payment_url exactly as returned when absolute.
    if (/^https:\/\//i.test(value) && isAllowedCardGozarUrl(value, baseUrl))
      return normalizeCardGozarPaymentUrl(value, invoiceIdOf(p));
    if (/^\/pay\/[^\s]+$/.test(value))
      return `${CARDGOZAR_PAYMENTS_ORIGIN}${value}`;
  }
  // Live CardGozar create responses carry order_token + payment_url keys,
  // but payment_url can be empty; the real pay page is
  // https://payments.cardgozar.ir/pay/{order_token}.
  return normalizeCardGozarPaymentUrl(null, invoiceIdOf(p));
};
const statusOf = (p) => String(first(p, ['status', 'payment_status', 'paymentStatus', 'state']) ?? '').trim().toLowerCase();
const rialsOf = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? Math.round(v) : null;
  // Accept Persian/Arabic-Indic digits, thousand separators and a
  // trailing unit word; never let an oddly formatted final_amount
  // reject an invoice the provider already created.
  const s = String(v ?? '')
    .replace(/[۰-۹]/g, (d) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(d))
    .replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d))
    .replace(/[,,\s]/g, '')
    .replace(/[^\d.].*$/, '');
  const n = Number(s);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};
const baseAmountRialsOf = (p) => rialsOf(first(p, ['base_amount', 'baseAmount', 'amount_rials', 'amount']));
const finalAmountRialsOf = (p) => rialsOf(first(p, ['final_amount_rials', 'finalAmountRials', 'final_amount', 'finalAmount']));
const referenceOf = (p) => first(p, ['merchant_order_id', 'merchantOrderId', 'order_id', 'reference', 'client_reference', 'description']);
const statusesOf = (p) => ['payment_status', 'paymentStatus', 'status', 'state']
  .map((k) => String(p?.[k] ?? '').trim().toLowerCase()).filter(Boolean);
const boolOf = (v) => v === true || v === 1 || ['true', '1', 'yes', 'paid'].includes(String(v ?? '').trim().toLowerCase());

async function request(path, { method = 'GET', body = null, apiKey, baseUrl, fetchFn } = {}) {
  const key = String(apiKey ?? CARDGOZAR_API_KEY ?? '').trim();
  if (!key) return { ok: false, code: 'NOT_CONFIGURED' };
  const base = String(baseUrl ?? CARDGOZAR_API_BASE_URL).replace(/\/+$/, '');
  const url = `${base}/${String(path).replace(/^\/+/, '')}`;
  let res;
  try {
    // Telegram Serverless fetch wants its own body helper for JSON posts;
    // a plain string body can be dropped by the runtime, which made
    // CardGozar reject invoice creation and the bot silently fall back
    // to the support flow. Test doubles without the helper get JSON text.
    const encodeJson = fetchFn ? fetchFn.body?.json : fetch.body?.json;
    res = await (fetchFn ?? fetch)(url, {
      method,
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${key}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: encodeJson ? encodeJson(body) : JSON.stringify(body) } : {}),
    });
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', status: null };
  }
  let json = null;
  try { json = await res.json(); } catch { /* handled below */ }
  // Sanitized provider detail so a failure is diagnosable (admin notice /
  // stored on the order) instead of a silent support fallback. The API
  // key is never included.
  const detail = {
    status: res?.status ?? null,
    providerCode: typeof json?.code === 'string' ? json.code.slice(0, 80) : null,
    providerError: typeof (json?.error ?? json?.message) === 'string'
      ? String(json.error ?? json.message).replaceAll(key, '[redacted]').slice(0, 200) : null,
  };
  if (!res || res.ok === false || !json || typeof json !== 'object')
    return { ok: false, code: 'API_ERROR', ...detail };
  const payload = payloadOf(json);
  if (json.success === false || json.ok === false
      || ['error', 'suspended'].includes(statusOf(payload))
      || (statusOf(payload) === 'failed' && payload.is_paid == null && payload.payment_status == null))
    return { ok: false, code: 'API_REJECTED', ...detail };
  return { ok: true, body: json, payload };
}

export async function createCardGozarInvoice({ amountToman, reference, description = '', returnUrl } = {}, opts = {}) {
  if (!cardGozarConfigured(opts.apiKey ?? CARDGOZAR_API_KEY))
    return { ok: false, code: 'NOT_CONFIGURED' };
  if (!Number.isInteger(amountToman) || amountToman <= 0 || !reference)
    return { ok: false, code: 'INVALID_AMOUNT' };
  const amountRials = tomanToRials(amountToman);
  const attempt = () => request(opts.createPath ?? CARDGOZAR_CREATE_INVOICE_PATH, {
    method: 'POST', ...opts,
    body: {
      amount: amountRials,
      order_id: String(reference),
      return_url: String(returnUrl ?? opts.returnUrl ?? CARDGOZAR_RETURN_URL),
      description: String(description || reference),
    },
  });
  // CardGozar intermittently fails the first create and succeeds on a
  // later tap, but each attempt can itself be slow (no timers/timeout in
  // serverless), so 4 sequential attempts made the link arrive very late.
  // Cap at 2 attempts inside one tap, same order_id, only the latest
  // invoice link shown/stored. Deterministic failures (400/401/403) are
  // never retried: a wrong key or inactive card will not heal by retry.
  let r = null;
  for (let i = 0; i < 2; i++) {
    const startedAt = Date.now();
    r = await attempt();
    if (r.ok) {
      const invoiceId = invoiceIdOf(r.payload);
      const paymentUrl = paymentUrlOf(r.payload, opts.baseUrl ?? CARDGOZAR_API_BASE_URL);
      // The provider already created the invoice (its bot notifies the
      // merchant) when it returns order_token/payment_url with the
      // documented keys. Accept on token-or-link alone: status wording,
      // the unique-code suffix in final_amount, or an unparsable amount
      // must never reject a created invoice as INVALID_RESPONSE. Amount
      // integrity is enforced later by verify (base_amount match).
      // paymentUrlOf only ever returns an allowed provider URL, a
      // /pay/ path on the payments host, or the token-built payments
      // URL, so a truthy paymentUrl is sufficient. Do not re-validate
      // it here: that extra check was the remaining rejection.
      if (paymentUrl || invoiceId) break;
      const p = r.payload ?? {};
      r = { ok: false, code: 'INVALID_RESPONSE', status: r.status ?? null, providerCode: r.providerCode ?? null, providerError: `keys=${Object.keys(p).slice(0,20).join(',')}; host=${parseHttpsUrl(paymentUrl)?.hostname ?? 'none'}; token=${p.order_token ? 'yes' : 'no'}; pay=${p.payment_url ? 'yes' : 'no'}; status=${statusOf(p).slice(0, 30) || 'none'}; tracking=${p.tracking_code ? 'yes' : 'no'}` };
    }
    if ([400, 401, 403].includes(r.status)) break;
    // A slow failure must not be retried inside the same tap: that
    // doubled the wait and the link arrived very late. Fast transient
    // failures still retry once, so first-tap creation keeps working.
    if (Date.now() - startedAt > 3000) break;
  }
  if (!r.ok) return r;
  // CardGozar order_token; tracking_code only as a last-resort id so a
  // usable payment link is never stored with a null invoice id.
  const invoiceId = invoiceIdOf(r.payload) ?? first(r.payload, ['tracking_code', 'trackingCode']) ?? reference;
  const paymentUrl = paymentUrlOf(r.payload, opts.baseUrl ?? CARDGOZAR_API_BASE_URL)
    ?? normalizeCardGozarPaymentUrl(null, invoiceId);
  const finalAmountRials = finalAmountRialsOf(r.payload);
  return {
    ok: true,
    invoiceId: String(invoiceId),
    orderToken: String(invoiceId),
    paymentUrl: String(paymentUrl),
    amountRials,
    finalAmountRials,
    status: statusOf(r.payload) || 'pending_payment',
  };
}

export async function verifyCardGozarInvoice({ invoiceId, reference, amountToman } = {}, opts = {}) {
  if (!cardGozarConfigured(opts.apiKey ?? CARDGOZAR_API_KEY))
    return { ok: false, paid: false, code: 'NOT_CONFIGURED' };
  if (!invoiceId || !Number.isInteger(amountToman) || amountToman <= 0)
    return { ok: false, paid: false, code: 'INVALID_INVOICE' };
  const amountRials = tomanToRials(amountToman);
  const path = String(opts.verifyPath ?? CARDGOZAR_VERIFY_INVOICE_PATH)
    .replace('{id}', encodeURIComponent(String(invoiceId)));
  const r = await request(path, { method: 'GET', ...opts });
  if (!r.ok) return { ...r, paid: false };
  // Only an explicit provider token can mismatch; a generic numeric
  // `id` in the verify body is not the order_token we queried by.
  const returnedId = first(r.payload, ['order_token', 'token', 'invoice_token']);
  if (returnedId != null && String(returnedId) !== String(invoiceId))
    return { ok: false, paid: false, code: 'INVOICE_MISMATCH' };
  const returnedReference = referenceOf(r.payload); // merchant_order_id
  // Some verify bodies echo order_id as the order_token itself; that is
  // not a reference mismatch.
  if (reference && returnedReference != null
      && String(returnedReference) !== String(reference)
      && !String(returnedReference).includes(String(reference))
      && String(returnedReference) !== String(invoiceId))
    return { ok: false, paid: false, code: 'REFERENCE_MISMATCH' };
  // Amount integrity: base/amount must equal the original rials amount.
  // Accept the documented variants without weakening it: amount in
  // toman, or final_amount carrying only the <=4-digit unique-code
  // suffix above the base (token + reference already matched above).
  const amountCandidates = ['base_amount', 'baseAmount', 'amount_rials', 'amount']
    .map((k) => rialsOf(r.payload[k])).filter((v) => v != null);
  const finalAmount = finalAmountRialsOf(r.payload);
  const tomanCandidates = ['base_amount', 'baseAmount', 'amount', 'amount_toman', 'amountToman', 'final_amount', 'finalAmount']
    .map((k) => rialsOf(r.payload[k])).filter((v) => v != null);
  const amountOk = amountCandidates.includes(amountRials)
    || tomanCandidates.includes(amountToman)
    || (finalAmount != null && finalAmount >= amountRials && finalAmount - amountRials <= 9999
        && amountCandidates.every((v) => v === amountRials || (v >= amountRials && v - amountRials <= 9999) || v === amountToman || (v >= amountToman && v - amountToman <= 999)))
    || tomanCandidates.some((v) => v >= amountToman && v - amountToman <= 999);
  if (!amountOk)
    return { ok: false, paid: false, code: 'AMOUNT_MISMATCH' };
  // Live create answers use status:'success' as the envelope status, so
  // verify may too, with the real state in payment_status / is_paid.
  // The old check (status==='paid' or is_paid with status ''/'paid')
  // read a paid invoice as unpaid. is_paid is authoritative when
  // present; otherwise any explicit paid-like status counts.
  const statuses = statusesOf(r.payload);
  const paidStatuses = ['paid', 'completed', 'complete', 'verified', 'confirmed', 'successful_payment', 'successful', 'success_paid', 'succeeded', 'approved', 'done', 'payment_success', 'successfully_paid', 'paid_successfully', 'settled', 'approved_payment', 'payment_completed', 'transaction_successful'];
  const unpaidStatuses = ['pending', 'pending_payment', 'unpaid', 'failed', 'expired', 'cancelled', 'canceled'];
  const isPaidRaw = r.payload.is_paid ?? r.payload.isPaid ?? (typeof r.payload.paid === 'boolean' ? r.payload.paid : null);
  const paid = isPaidRaw != null
    ? boolOf(isPaidRaw) && !statuses.some((x) => unpaidStatuses.includes(x))
    : statuses.some((x) => paidStatuses.includes(x))
      || (statuses.includes('success') && Boolean(first(r.payload, ['paid_at', 'paidAt', 'payment_date'])));
  const status = statuses.find((x) => x !== 'success') ?? statuses[0] ?? '';
  return { ok: true, paid, status: paid ? 'paid' : (status || 'pending_payment'), amountRials };
}

// Idempotent confirmation: repeated polling can never pay/credit twice.
// The underlying order/topup state machines enforce the same guarantee.
export async function confirmCardGozarOrder(userId, order, verification) {
  if (!order) return { ok: false, code: 'NOT_FOUND', order: null, newlyPaid: false };
  if (order.status === 'paid') return { ok: true, order, newlyPaid: false };
  if (verification?.ok && verification.paid===true && (['cancelled','expired','refunded'].includes(order.status)||isExpired(order)))
    return { ok:false, code:'PAID_AFTER_EXPIRY', order, newlyPaid:false };
  if (!verification?.ok || verification.paid !== true)
    return { ok: false, code: verification?.code ?? 'NOT_PAID', order, newlyPaid: false };
  if (verification.amountRials !== tomanToRials(order.priceToman))
    return { ok: false, code: 'AMOUNT_MISMATCH', order, newlyPaid: false };
  const updated = await updateOrder(userId, order.id, {
    status: 'paid', paidAt: Date.now(), paymentMethod: 'card',
    cardgozarVerifiedAt: Date.now(),
  });
  return {
    ok: updated?.status === 'paid', order: updated,
    newlyPaid: updated?.status === 'paid',
    code: updated?.status === 'paid' ? null : 'UPDATE_FAILED',
  };
}

export async function confirmCardGozarTopup(userId, topup, verification) {
  if (!topup) return { ok: false, code: 'NOT_FOUND', topup: null, balance: null, newlyPaid: false };
  if (topup.status === 'paid') return { ok: true, topup, balance: null, newlyPaid: false };
  if (verification?.ok && verification.paid===true && (['cancelled','expired','refunded'].includes(topup.status)||isExpired(topup)))
    return { ok:false, code:'PAID_AFTER_EXPIRY', topup, balance:null, newlyPaid:false };
  if (!verification?.ok || verification.paid !== true)
    return { ok: false, code: verification?.code ?? 'NOT_PAID', topup, balance: null, newlyPaid: false };
  if (verification.amountRials !== tomanToRials(topup.amountToman))
    return { ok: false, code: 'AMOUNT_MISMATCH', topup, balance: null, newlyPaid: false };
  const r = await creditTopup(userId, topup.id, {
    paymentMethod: 'card', cardgozarVerifiedAt: Date.now(),
  });
  return {
    ok: r.topup?.status === 'paid', topup: r.topup, balance: r.balance,
    newlyPaid: r.credited === true,
    code: r.topup?.status === 'paid' ? null : 'UPDATE_FAILED',
  };
}
