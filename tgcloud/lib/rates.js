import { fetch, kv } from 'sdk';

// Live rates (نرخ): currency / gold / crypto / forex from free no-key APIs.
// Responses are cached in the Serverless kv store for 90 seconds so taps
// don't hammer the providers. Any failure lands on a graceful message.

export const RATE_CACHE_MS = 90 * 1000;
export const RATE_MAX_STALE_MS = 15 * 60 * 1000; // pricing never uses older stale data // live USD: refresh every 1-2 minutes
const CACHE_MS = RATE_CACHE_MS;
// TGJU free-market (بازار آزاد) mirrors, no key. Values are rial strings.
const TGJU_HOSTS = ['call2', 'call3', 'call1'];
const TGJU_KEYS = { USD:'price_dollar_rl', EUR:'price_eur', GBP:'price_gbp', AED:'price_aed', TRY:'price_try' };
const TROY_OZ_GRAMS = 31.1034768;

const S = {
  fa: {
    title: '📈 نرخ‌ها', body: 'یه بخش رو انتخاب کن:',
    currency: '💵 ارز', gold: '🥇 طلا', crypto: '🪙 کریپتو', forex: '💱 فارکس',
    back: '🔙 بازگشت به نرخ‌ها', menu: '🏠 منوی اصلی', refresh: '🔄 به‌روزرسانی',
    error: 'الان نتونستم نرخ رو بگیرم. یه کم دیگه دوباره تلاش کن.',
    updated: 'آخرین به‌روزرسانی', source: 'منبع',
    toman: 'تومان', perOz: 'هر اونس', gram24: 'هر گرم طلای ۲۴ عیار (تقریبی)',
    gram18: 'هر گرم طلای ۱۸ عیار (تقریبی)', silver: 'نقره', platinum: 'پلاتین',
    goldName: 'طلا (XAU)', daily: 'نرخ روزانه مرجع',
  },
  en: {
    title: '📈 Rates', body: 'Pick a section:',
    currency: '💵 Currency', gold: '🥇 Gold', crypto: '🪙 Crypto', forex: '💱 Forex',
    back: '🔙 Back to rates', menu: '🏠 Menu', refresh: '🔄 Refresh',
    error: "Couldn't fetch rates right now. Try again in a bit.",
    updated: 'Updated', source: 'Source',
    toman: 'Toman', perOz: 'per troy oz', gram24: 'per gram 24k gold (approx.)',
    gram18: 'per gram 18k gold (approx.)', silver: 'Silver', platinum: 'Platinum',
    goldName: 'Gold (XAU)', daily: 'daily reference rate',
  },
};
const s = (lang) => S[lang] ?? S.fa;
const cb = (text, data, style) => ({ text, callback_data: data, ...(style ? { style } : {}) });
const num = (v, digits = 2) => Number(v).toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: Math.min(digits, 2) });

// NOTE: Telegram Serverless has NO setTimeout/timers. The previous
// timeout race + sleep() threw ReferenceError on every rate fetch in
// production (tests stubbed timers, so they passed). Never use timers here.
export async function fetchJsonWithRetry(url, { attempts = 3 } = {}) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { headers: {
        accept: 'application/json',
        'user-agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/120 Mobile Safari/537.36',
      } });
      if (res && res.ok === false) {
        const err = new Error(`http ${res.status}`); err.status = res.status;
        if (res.status >= 400 && res.status < 500 && res.status !== 429) throw err;
        throw err;
      }
      return await res.json();
    } catch (e) {
      last = e;
      if (e?.status >= 400 && e?.status < 500 && e?.status !== 429) break;
    }
  }
  throw last ?? new Error('fetch failed');
}
// One attempt per source on the pricing path: redundancy comes from
// parallel sources/hosts below, not sequential retries that stack
// latency on every cache miss (90s) and make the whole bot feel slow.
const getJson = (url) => fetchJsonWithRetry(url, { attempts: 1 });
const plausible = (v, min, max) => Number.isFinite(v) && v >= min && v <= max;

const inflight = new Map();
async function cached(key, load, force) {
  if (!force) {
    try {
      const hit = await kv.get(`rates:v3:${key}`);
      if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
    } catch { /* kv unavailable */ }
  }
  // Stampede guard: concurrent taps on a cache miss share one load
  // instead of each firing its own set of provider fetches.
  if (inflight.has(key)) return inflight.get(key);
  const run = (async () => {
    let data;
    try { data = await load(force); } catch (e) {
      try { const hit = await kv.get(`rates:v3:${key}`); if (hit?.data) return { ...hit.data, _stale: true, _at: hit.at }; } catch { /* no stale */ }
      throw e;
    }
    data = { ...data, _at: Date.now() };
    try { await kv.set(`rates:v3:${key}`, { at: Date.now(), data }, { ttl: 2592000 }); } catch {
      try { await kv.set(`rates:v3:${key}`, { at: Date.now(), data }); } catch { /* ignore */ }
    }
    return data;
  })();
  inflight.set(key, run);
  try { return await run; } finally { if (inflight.get(key) === run) inflight.delete(key); }
}


const rial = (row) => { const v = Number(String(row?.p ?? '').replace(/,/g, '')); return v > 0 ? v / 10 : null; }; // rial -> toman
// TGJU rows carry daily change percent (dp) and/or absolute change (d) when available.
const changeOf = (row) => {
  const dp = Number(String(row?.dp ?? '').replace(/,/g, ''));
  if (Number.isFinite(dp) && row?.dp != null && row.dp !== '') return dp;
  const d = Number(String(row?.d ?? '').replace(/,/g, ''));
  const p = Number(String(row?.p ?? '').replace(/,/g, ''));
  return Number.isFinite(d) && p > d && d !== 0 ? Math.round((d / (p - d)) * 10000) / 100 : null;
};
const chg = (v) => v == null || !Number.isFinite(v) ? '' : ` ${v >= 0 ? '🟢' : '🔴'} ${v >= 0 ? '+' : ''}${num(v)}%`;
async function loadTgju() {
  // All mirrors in parallel, first valid in host order wins; sequential
  // hosts x retries was up to 9 stacked fetches on a cache miss.
  const settled = await Promise.allSettled(TGJU_HOSTS.map(async (host) => {
    const j = await getJson(`https://${host}.tgju.org/ajax.json`);
    const c = j?.current ?? {};
    const toman = {};
    for (const [code, key] of Object.entries(TGJU_KEYS)) toman[code] = rial(c[key]);
    if (!toman.USD || toman.USD < 10000) throw new Error('implausible tgju usd');
    const changes = {};
    for (const [code, key] of Object.entries(TGJU_KEYS)) changes[code] = changeOf(c[key]);
    return {
      toman, changes, gram18: rial(c.geram18), gram24: rial(c.geram24),
      gram18Change: changeOf(c.geram18), gram24Change: changeOf(c.geram24),
      sekee: rial(c.sekee), sekeeChange: changeOf(c.sekee),
      ons: Number(String(c.ons?.p ?? '').replace(/,/g, '')) || null, onsChange: changeOf(c.ons),
      date: c.price_dollar_rl?.ts ?? null, source: 'tgju.org (بازار آزاد)',
    };
  }));
  const ok = settled.find((x) => x.status === 'fulfilled');
  if (ok) return ok.value;
  throw settled[0]?.reason ?? new Error('tgju unavailable');
}
const tgju = (force) => cached('tgju', loadTgju, force);

// Fallback when TGJU blocks the serverless egress IP: Wallex public API,
// USDT/TMN last price tracks free-market USD closely. No key needed.
async function loadWallex() {
  const j = await getJson('https://api.wallex.ir/v1/depth?symbol=USDTTMN');
  const ask = Number(j?.result?.ask?.[0]?.price), bid = Number(j?.result?.bid?.[0]?.price);
  const usd = ask && bid ? Math.round((ask + bid) / 2) : (ask || bid);
  if (!plausible(usd, 10000, 5000000)) throw new Error('implausible wallex usdt');
  return { toman: { USD: usd }, changes: {},
    gram18: null, gram24: null, sekee: null, ons: null,
    date: new Date().toISOString(), source: 'wallex.ir (تتر، نزدیک دلار آزاد)' };
}
const wallex = (force) => cached('wallex', loadWallex, force);
async function loadTabdeal() {
  const j = await getJson('https://api.tabdeal.org/r/api/v1/depth?symbol=USDTIRT');
  const ask = Number(j?.asks?.[0]?.[0]), bid = Number(j?.bids?.[0]?.[0]);
  const usd = ask && bid ? Math.round((ask + bid) / 2) : (ask || bid);
  if (!plausible(usd, 10000, 5000000)) throw new Error('implausible tabdeal usdt');
  return { toman: { USD: usd }, changes: {},
    gram18: null, gram24: null, sekee: null, ons: null,
    date: new Date().toISOString(), source: 'tabdeal.org (تتر، نزدیک دلار آزاد)' };
}
const tabdeal = (force) => cached('tabdeal', loadTabdeal, force);
async function freeMarket(force) {
  // Cross-check independent free-market sources when more than one is
  // reachable: a manipulated/broken single source must not price the shop.
  // Resolve as soon as two fresh sources agree within 5% instead of
  // waiting for the slowest third source; cross-check is preserved.
  const settled=await new Promise((resolve)=>{
    const src=[tgju(force),wallex(force),tabdeal(force)],out=new Array(src.length);let done=0;
    src.forEach((pr,i)=>pr.then(v=>{out[i]={status:'fulfilled',value:v};},e=>{out[i]={status:'rejected',reason:e};}).then(()=>{
      done++;
      const vals=out.filter(x=>x?.status==='fulfilled'&&x.value?.toman?.USD&&(!x.value._stale||Date.now()-(x.value._at??0)<=RATE_MAX_STALE_MS)).map(x=>x.value.toman.USD);
      const agree=vals.some(a=>vals.some(b=>b!==a&&Math.max(a,b)/Math.min(a,b)<=1.05));
      if(agree||done===src.length)resolve(out);
    }));
  });
  let ok=settled.filter(x=>x?.status==='fulfilled'&&x.value?.toman?.USD).map(x=>x.value);
  if(!ok.length)throw settled[0]?.reason??new Error('free market unavailable');
  // A stale cached source must never poison fresh ones: drop stale
  // entries older than the pricing cap when any fresher source exists.
  const fresh=ok.filter(x=>!x._stale||Date.now()-(x._at??0)<=RATE_MAX_STALE_MS);
  if(fresh.length)ok=fresh;
  // Pick the largest cluster of sources agreeing within 5%; a lone
  // broken/manipulated source is ignored instead of hiding the shop.
  // Two fresh sources disagreeing with no majority still fail closed.
  const sorted=[...ok].sort((a,b)=>a.toman.USD-b.toman.USD);
  let cluster=[sorted[0]];
  for(const x of sorted){const c=sorted.filter(y=>y.toman.USD>=x.toman.USD&&y.toman.USD<=x.toman.USD*1.05);if(c.length>cluster.length)cluster=c;}
  if(ok.length>1&&cluster.length<2)throw new Error('free-market sources disagree');
  const values=cluster.map(x=>x.toman.USD).sort((a,b)=>a-b);
  const median=values[Math.floor(values.length/2)];
  const primary=cluster[0];
  return {...primary,toman:{...primary.toman,USD:median},_sources:cluster.length,_stale:cluster.every(x=>x._stale),_at:Math.max(...cluster.map(x=>x._at??0))||primary._at};
}

const LOADERS = {
  // ارز: USD base from open.er-api.com (attribution required by its terms).
  currency: async (force = false) => {
    const tonUsd = await getTonUsd().catch(() => null);
    try { return { free: await freeMarket(force), tonUsd }; } catch { /* fallback below */ }
    const j = await getJson('https://open.er-api.com/v6/latest/USD');
    const r = j?.rates ?? {};
    if (!plausible(r.EUR, 0.1, 10) || !plausible(r.IRR, 1000, 10000000)) throw new Error('implausible rates');
    return { rates: r, tonUsd, date: j.time_last_update_utc ?? null };
  },
  // طلا: spot per troy ounce from gold-api.com, plus IRR for toman grams.
  gold: async (force = false) => {
    try { const f = await freeMarket(force); if (f.gram18) return { free: f }; } catch { /* fallback below */ }
    const [xau, xag, xpt] = await Promise.all([
      getJson('https://api.gold-api.com/price/XAU'),
      getJson('https://api.gold-api.com/price/XAG').catch(() => null),
      getJson('https://api.gold-api.com/price/XPT').catch(() => null),
    ]);
    if (!plausible(xau?.price, 100, 100000)) throw new Error('implausible gold price');
    let irr = null;
    try { const u = await getUsdToman(); irr = u ? u * 10 : null; } catch { /* optional */ }
    return { xau: xau.price, xag: xag?.price ?? null, xpt: xpt?.price ?? null, irr, date: xau.updatedAt ?? null };
  },
  // کریپتو: CoinGecko simple price with 24h change.
  crypto: async () => {
    try {
      const [j, cb] = await Promise.all([
        getJson('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,the-open-network,tether&vs_currencies=usd&include_24hr_change=true'),
        getJson('https://api.coinbase.com/v2/prices/TON-USD/spot').catch(() => null),
      ]);
      if (!plausible(j?.bitcoin?.usd, 100, 10000000) || !plausible(j?.tether?.usd, 0.5, 2) || !plausible(j?.['the-open-network']?.usd, 0.01, 100)) throw new Error('implausible crypto price');
      // Cross-check TON against Coinbase (fetched in parallel above).
      const ton2=Number(cb?.data?.amount);
      if(plausible(ton2,0.01,100)){const ton=j['the-open-network'].usd;
        if(Math.max(ton,ton2)/Math.min(ton,ton2)>1.05)throw new Error('ton sources disagree');
        j['the-open-network']={...j['the-open-network'],usd:(ton+ton2)/2};}
      return { ...j, _source: 'CoinGecko+Coinbase' };
    } catch (e) { if(e?.message==='ton sources disagree')throw e; /* CoinGecko rate-limits shared IPs: Coinbase spot fallback */ }
    const spot = async (pair) => { try { const j = await getJson(`https://api.coinbase.com/v2/prices/${pair}/spot`); return Number(j?.data?.amount) || null; } catch { return null; } };
    const [btc, eth, ton] = await Promise.all([spot('BTC-USD'), spot('ETH-USD'), spot('TON-USD')]);
    if (!plausible(btc, 100, 10000000)) throw new Error('crypto unavailable');
    if (!plausible(ton, 0.01, 100)) throw new Error('ton price unavailable');
    return { bitcoin: { usd: btc }, ethereum: eth ? { usd: eth } : null,
      'the-open-network': { usd: ton }, tether: { usd: 1 }, _source: 'Coinbase' };
  },
  // فارکس: Frankfurter (ECB daily reference rates), USD base.
  forex: async () => {
    const j = await getJson('https://api.frankfurter.dev/v1/latest?base=USD&symbols=EUR,GBP,JPY,CHF');
    if (!plausible(j?.rates?.EUR, 0.1, 10) || !plausible(j?.rates?.JPY, 10, 1000)) throw new Error('implausible forex rates');
    try {
      const base = j.date ? new Date(j.date + 'T00:00:00Z') : new Date();
      const prevDate = new Date(base.getTime() - 86400000).toISOString().slice(0, 10);
      const prev = await getJson(`https://api.frankfurter.dev/v1/${prevDate}?base=USD&symbols=EUR,GBP,JPY,CHF`);
      const changes = {};
      for (const code of ['EUR', 'GBP', 'JPY', 'CHF'])
        if (prev?.rates?.[code]) changes[code] = Math.round(((j.rates[code] - prev.rates[code]) / prev.rates[code]) * 10000) / 100;
      if (Object.keys(changes).length) j.changes = changes;
    } catch { /* daily change optional */ }
    return j;
  },
};

export async function getUsdToman() {
  // Pricing rate: free-market only, fail closed. The official IRR rate
  // (a few thousand Toman) must never price the shop.
  try { const f=await freeMarket(false);
    if (f?._stale && Date.now()-(f._at??0)>RATE_MAX_STALE_MS) return null;
    if (f?.toman?.USD) return f.toman.USD; } catch { /* no rate */ }
  return null;
}
// Live TON/USD (CoinGecko, Coinbase spot fallback), 90s cache like USD.
// Exact market rate, never a hardcoded constant.
export async function getTonUsd() {
  try { const c = await cached('crypto', LOADERS.crypto, false);
    if(c?._stale&&Date.now()-(c._at??0)>RATE_MAX_STALE_MS)return null;
    const v = c?.['the-open-network']?.usd; return plausible(v, 0.01, 100) ? v : null; } catch { return null; }
}
export async function getPricingRates() {
  const [usdToman, tonUsd] = await Promise.all([
    getUsdToman().catch(() => null), getTonUsd().catch(() => null)]);
  return { usdToman, tonUsd, tonToman: usdToman && tonUsd ? tonUsd * usdToman : null };
}
export const RATE_CATEGORIES = ['currency', 'gold', 'crypto', 'forex'];

export function ratesView(lang = 'fa') {
  const x = s(lang);
  return {
    text: [x.title, '', x.body].join('\n'),
    reply_markup: {
      inline_keyboard: [
        [cb(x.currency, 'rates:currency', 'primary'), cb(x.gold, 'rates:gold', 'primary')],
        [cb(x.crypto, 'rates:crypto', 'primary'), cb(x.forex, 'rates:forex', 'primary')],
        [cb(lang === 'fa' ? '👀 لیست پیگیری قیمت' : '👀 Price watchlist', 'watchlist', 'primary')],
        [cb(x.menu, 'menu', 'success')],
      ],
    },
  };
}

function format(cat, data, lang) {
  const x = s(lang);
  const lines = [];
  if (cat === 'currency' && data.free) {
    const f = data.free, flags = { USD:'🇺🇸', EUR:'🇪🇺', GBP:'🇬🇧', AED:'🇦🇪', TRY:'🇹🇷' };
    lines.push(x.currency, '');
    for (const code of ['USD','EUR','GBP','AED','TRY']) if (f.toman[code]) lines.push(`${flags[code]} ${code}: ${num(f.toman[code], 0)} ${x.toman}${chg(f.changes?.[code])}`);
    if (data.tonUsd && f.toman.USD) lines.push(`💎 TON: ${num(data.tonUsd * f.toman.USD, 0)} ${x.toman} ($${data.tonUsd.toFixed(4)})`);
    if (f.date) lines.push('', `${x.updated}: ${f.date}`);
    lines.push(`${x.source}: ${f.source ?? 'tgju.org'}`);
  } else if (cat === 'currency') {
    const r = data.rates;
    lines.push(x.currency, '');
    if (r.IRR) {
      const toman = (code) => num(r.IRR / r[code] / 10, 0);
      lines.push(`🇺🇸 USD: ${toman('USD')} ${x.toman}`);
      if (r.EUR) lines.push(`🇪🇺 EUR: ${toman('EUR')} ${x.toman}`);
      if (r.GBP) lines.push(`🇬🇧 GBP: ${toman('GBP')} ${x.toman}`);
      if (r.AED) lines.push(`🇦🇪 AED: ${toman('AED')} ${x.toman}`);
      if (r.TRY) lines.push(`🇹🇷 TRY: ${toman('TRY')} ${x.toman}`);
      if (data.tonUsd) lines.push(`💎 TON: $${data.tonUsd.toFixed(4)}`);
    } else {
      lines.push(`1 USD = ${num(r.EUR, 4)} EUR`, `1 USD = ${num(r.GBP, 4)} GBP`);
    }
    if (data.date) lines.push('', `${x.updated}: ${data.date}`);
    lines.push(`${x.source}: exchangerate-api.com`);
  } else if (cat === 'gold' && data.free) {
    const f = data.free;
    lines.push(x.gold, '');
    if (f.gram18) lines.push(`🥇 ${lang === 'fa' ? 'هر گرم طلای ۱۸ عیار' : 'per gram 18k gold'}: ${num(f.gram18, 0)} ${x.toman}${chg(f.gram18Change)}`);
    if (f.gram24) lines.push(`🥇 ${lang === 'fa' ? 'هر گرم طلای ۲۴ عیار' : 'per gram 24k gold'}: ${num(f.gram24, 0)} ${x.toman}${chg(f.gram24Change)}`);
    if (f.sekee) lines.push(`🪙 ${lang === 'fa' ? 'سکه امامی' : 'Emami coin'}: ${num(f.sekee, 0)} ${x.toman}${chg(f.sekeeChange)}`);
    if (f.ons) lines.push(`🌍 ${x.goldName}: $${num(f.ons)} ${x.perOz}${chg(f.onsChange)}`);
    if (f.date) lines.push('', `${x.updated}: ${f.date}`);
    lines.push(`${x.source}: ${f.source ?? 'tgju.org'}`);
  } else if (cat === 'gold') {
    const gram24Usd = data.xau / TROY_OZ_GRAMS;
    lines.push(x.gold, '');
    lines.push(`🥇 ${x.goldName}: $${num(data.xau)} ${x.perOz}`);
    lines.push(`${x.gram24}: $${num(gram24Usd)}`);
    lines.push(`${x.gram18}: $${num(gram24Usd * 0.75)}`);
    if (data.irr) {
      lines.push(`${x.gram18}: ${num(gram24Usd * 0.75 * data.irr / 10, 0)} ${x.toman}`);
    }
    if (data.xag) lines.push(`🥈 ${x.silver} (XAG): $${num(data.xag)} ${x.perOz}`);
    if (data.xpt) lines.push(`⚪ ${x.platinum} (XPT): $${num(data.xpt)} ${x.perOz}`);
    lines.push('', `${x.source}: gold-api.com`);
  } else if (cat === 'crypto') {
    const coins = [['bitcoin', '₿ BTC'], ['ethereum', 'Ξ ETH'], ['the-open-network', '💎 TON'], ['tether', '💲 USDT']];
    lines.push(x.crypto, '');
    for (const [id, label] of coins) {
      const c = data[id];
      if (!c?.usd) continue;
      const ch = c.usd_24h_change;
      const arrow = typeof ch === 'number' ? ` ${ch >= 0 ? '🟢' : '🔴'} ${ch >= 0 ? '+' : ''}${num(ch)}%` : '';
      lines.push(`${label}: $${num(c.usd, c.usd < 10 ? 4 : 2)}${arrow}`);
    }
    lines.push('', `${x.source}: ${data._source ?? 'CoinGecko'}`);
  } else {
    const r = data.rates;
    lines.push(x.forex, '');
    const inv = (code) => data.changes?.[code] == null ? null : -data.changes[code];
    lines.push(`EUR/USD: ${num(1 / r.EUR, 4)}${chg(inv('EUR'))}`);
    lines.push(`GBP/USD: ${num(1 / r.GBP, 4)}${chg(inv('GBP'))}`);
    if (r.JPY) lines.push(`USD/JPY: ${num(r.JPY, 2)}${chg(data.changes?.JPY)}`);
    if (r.CHF) lines.push(`USD/CHF: ${num(r.CHF, 4)}${chg(data.changes?.CHF)}`);
    lines.push('', `${x.updated}: ${data.date ?? ''} (${x.daily})`, `${x.source}: Frankfurter (ECB)`);
  }
  return lines.join('\n');
}

export async function rateCategoryView(cat, lang = 'fa', force = false) {
  const x = s(lang);
  const keyboard = {
    inline_keyboard: [
      [cb(x.refresh, `rates:refresh:${cat}`)],
      [cb(x.back, 'rates', 'primary'), cb(x.menu, 'menu', 'success')],
    ],
  };
  try {
    const data = await cached(cat, LOADERS[cat], force);
    const stale = data._stale ? (lang === 'fa' ? '\n\n⚠️ منبع نرخ الان در دسترس نیست؛ این آخرین نرخ ذخیره‌شده است و ممکن است قدیمی باشد.' : '\n\n⚠️ Rate source unavailable; showing the last saved rate, which may be stale.') : '';
    return { text: format(cat, data, lang) + stale, reply_markup: keyboard };
  } catch {
    return { text: [x.title, '', x.error].join('\n'), reply_markup: keyboard };
  }
}

export async function currentPrices() {
  const out = { USD: null, GOLD18: null, BTC: null, ETH: null, TON: null };
  try { const f = await freeMarket(false); out.USD = f?.toman?.USD ?? null; out.GOLD18 = f?.gram18 ?? null; } catch { /* optional */ }
  try { const c = await cached('crypto', LOADERS.crypto, false);
    out.BTC = c?.bitcoin?.usd ?? null; out.ETH = c?.ethereum?.usd ?? null; out.TON = c?.['the-open-network']?.usd ?? null; } catch { /* optional */ }
  return out;
}
