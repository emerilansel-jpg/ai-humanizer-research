// ai-humanizer-research/engine/store.js
// Node-side store + auth helpers for the local dev server.
// The edge worker embeds its own copy of the pure helpers (see build_worker.js).
// Crypto uses WebCrypto (globalThis.crypto) so hashing/token logic matches Workers.
const fs = require('fs');
const path = require('path');

const LOCAL_DIR = path.join(__dirname, 'data');
const LOCAL_FILE = path.join(LOCAL_DIR, 'store.json');

function loadLocal() {
  try { return JSON.parse(fs.readFileSync(LOCAL_FILE, 'utf8')); }
  catch (e) { return {}; }
}
function saveLocal(obj) {
  try {
    if (!fs.existsSync(LOCAL_DIR)) fs.mkdirSync(LOCAL_DIR, { recursive: true });
    fs.writeFileSync(LOCAL_FILE, JSON.stringify(obj, null, 2));
  } catch (e) {}
}

// kv: null => local JSON file store; a KV namespace => Workers KV.
function createStore(kv) {
  if (kv) {
    return {
      mode: 'kv',
      async get(key, fallback) {
        const raw = await kv.get(key, 'json');
        return raw === null || raw === undefined ? fallback : raw;
      },
      async put(key, value) { await kv.put(key, JSON.stringify(value)); },
      async del(key) { await kv.delete(key); }
    };
  }
  return {
    mode: 'local',
    async get(key, fallback) {
      const obj = loadLocal();
      return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : fallback;
    },
    async put(key, value) {
      const obj = loadLocal();
      obj[key] = value;
      saveLocal(obj);
    },
    async del(key) {
      const obj = loadLocal();
      delete obj[key];
      saveLocal(obj);
    }
  };
}

function hex(buf) {
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// SHA-256(salt + ':' + pw) as hex. Async: WebCrypto only (parity with Workers).
async function hashPassword(pw, salt) {
  const data = new TextEncoder().encode(salt + ':' + pw);
  return hex(await crypto.subtle.digest('SHA-256', data));
}

// 2*bytes hex string from CSPRNG.
function randomToken(bytes = 32) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return hex(arr);
}

// Pull the session token out of a raw Cookie header string (or Bearer header).
function tokenFromRequest(cookieHeader, authHeader) {
  if (cookieHeader) {
    const m = String(cookieHeader).match(/(?:^|;\s*)humanizer_token=([a-f0-9]{64})/);
    if (m) return m[1];
  }
  if (authHeader && /^Bearer\s+[a-f0-9]{64}$/.test(authHeader)) return authHeader.slice(7).trim();
  return null;
}

async function currentUser(store, cookieHeader, authHeader) {
  const token = tokenFromRequest(cookieHeader, authHeader);
  if (!token) return null;
  const sess = await store.get('sess:' + token, null);
  if (!sess || typeof sess !== 'object' || !sess.user) return null;
  const user = await store.get('user:' + sess.user, null);
  return user || null;
}

async function ensureCredits(store, userId) {
  const c = await store.get('credit:' + userId, null);
  if (c && typeof c === 'object' && typeof c.balance === 'number') return c;
  // Start at zero so registration grants exactly FREE_CREDITS (not double).
  const fresh = { balance: 0, history: [] };
  await store.put('credit:' + userId, fresh);
  return fresh;
}

async function addCredits(store, userId, amount, reason) {
  const c = await ensureCredits(store, userId);
  c.balance += amount;
  c.history.push({ at: new Date().toISOString(), delta: amount, reason: reason || 'topup' });
  if (c.history.length > 100) c.history = c.history.slice(-100);
  await store.put('credit:' + userId, c);
  return c;
}

// Version history for the humanizer (shown in UI modal).
const VERSION_LOG = [
  { version: 'v25', date: '2024-01-10', note: 'Initial public release — multi-detector studio (Turnitin, ZeroGPT, GPTZero, Copyleaks, SynthID)' },
  { version: 'v26', date: '2024-01-20', note: 'Added Balance Mode, Google SynthID + ChatGPT Watermark + Claude Detector suites' },
  { version: 'v27', date: '2024-01-28', note: 'Live Turnitin + ZeroGPT dual closed-loop rehumanization' },
  { version: 'v28', date: '2024-02-05', note: 'Calibrated detection baselines, reverse-engineered watermark logic' },
  { version: 'v29', date: '2024-02-14', note: 'Long-doc chunked rewrite, dynamic completion budget, heading preservation' },
  { version: 'v30', date: '2024-02-20', note: 'Language guard on all modes, format validation, chunk retry, heading dedup' },
  { version: 'v31', date: '2024-02-25', note: 'Progress poll endpoint (live phase updates during auto-loop)' },
  { version: 'v32', date: '2024-03-01', note: 'Parallel chunk rewrite (bounded concurrency), sync closed-loop thresholds 20/20/20' },
  { version: 'v33', date: '2024-03-05', note: 'Account system: register/login, credits meter, coupon redemption, bug-report intake, email capture' },
  { version: 'v34', date: '2024-03-10', note: 'KV-backed persistence (Cloudflare KV binding DATA), session cookie auth, free credit grant on register' },
  { version: 'v35', date: '2026-12-09', note: 'Unified tells.js (139 banned / 46 formulas / 43 stylometry / 5 narrative), composite stylometry gauge, shared EXTRA_RULES in all rewrite modes, Layer A hardening (private-use/noncharacter/planes 14-16), Mimo primary model chain' },
  { version: 'v36', date: '2026-12-10', note: '8th-grade readability target (Gunning Fog ~8) + readable shape rules (short paragraphs, lists/headings preserved) in EXTRA_RULES and all Pass 1/Pass 2 prompts; standard readability now maps to 8th Grade' },
  { version: 'v37', date: '2026-12-10', note: 'KEEP THE PROOF rule: numbers/units/specs and mechanism-to-result links preserved verbatim through rewrites (AEO/GEO content), in EXTRA_RULES shared by all modes + sentence rewriter' },
  { version: 'v38', date: '2026-12-10', note: 'Number guard: assessNumberRepair rejects any repair that loses or invents a figure (no fabrication into the outline); auto-loop restores only missing source numbers via targeted pass; fidelity + numberRepair exposed in API and UI warning' },
  { version: 'v39', date: '2026-12-11', note: 'Detector bypass: Copyleaks explain-API collocation bans (336x/871x AI-corpus phrases), mechanical contractions, HUMAN VOICE + AVOID AI-CORPUS PHRASES rules, stock-opener removal, voice metrics (computeVoiceMarkers) and guarded voice-polish pass (assessVoicePolish) in auto-loop' },
  { version: 'v40', date: '2026-12-14', note: 'Source-audit coverage: Wikipedia AI-vocabulary gaps (meticulous, garner, align with, deep dive, bolster, valuable, intricate, enduring) and blader/humanizer staging tells (one-line closers, staged run-ups, arguing with no one, document talk) now mechanically cleaned; NO STAGED RUN-UPS, NO ARGUING WITH NO ONE, NO FORCED TRIADS, NO DECORATIVE FORMATTING and PREFER PLAIN GRAMMAR rules in EXTRA_RULES; number-repair sanity guard rejects prompt echo/format loss/length blow-up' },
  { version: 'v41', date: '2026-12-14', note: 'Speed and QuillBot pass: mimo-v2.6-flash stays the rewrite model (PesatRouter only as a failure fallback; fast model for guarded edit passes), 45 s per-call timeout (engine + worker fetch), completion budget raised to 8192 tokens for 200-1000 word inputs, repair loop picked by the local analyzers (live ZeroGPT signal no longer drives 12 extra calls on a 150-word run), time budget skips optional passes, new local QuillBot cadence gauge (computeUniformity/scoreQuillbotRisk) with a guarded rhythm pass (assessDeuniform/deuniformText), burstiness rules replace the old 5-18 word ceiling' },
  { version: 'v42', date: '2026-12-14', note: 'Quiet UI and fewer loops: live ZeroGPT verdict no longer shown (badge and gauge max removed; it returns ~100% AI on any text over 50 words, so it is noise), local cadence gauge now also counts predictable structure (parallel bold list labels, stock colon lead-in) and the rhythm pass breaks those frames, sentence repair cut from two rounds to one (max 6 sentences), and every response reports loops {pass1Calls, repairRounds, sentencesFixed, optionalPasses, totalLlmCalls}' },
  { version: 'v45', date: '2026-12-14', note: 'ZeroGPT flag repair: the live scan reports the sentences it flagged, so one bounded pass rewrites up to 3 of them and a fresh scan decides. The change is kept only when the score drops. Measured on the live API: replacing one flagged sentence moved 63.9% to 33.3%.' },
  { version: 'v44', date: '2026-12-14', note: 'The ZeroGPT entry is back in the scoreboard, score only: "100% AI", no warning icon and no verdict text. The gauge still uses the local estimator.' },
  { version: 'v43', date: '2026-12-14', note: 'Audit fixes on v42: pass-1 retry on the single-call path (one empty Mimo answer used to fail the whole run), rhythm pass now skips when the only risk comes from source-owned structure (bold list labels, colon lead-in), rhythm guard rejects a candidate that drops bold labels, loop report gains pass1Retries and totalCalls' },
  { version: 'v46', date: '2026-12-14', note: 'Fewer loops: the per-sentence repair (up to 6 calls) and the ZeroGPT flag repair (1 more call) merge into one batched repair call over up to 6 flagged sentences, and the live ZeroGPT score is advisory again (no rescan gate). Two ZeroGPT scans per run, not three. Loop report gains repairCalls, so totalCalls counts real calls.' },
  { version: 'v49', date: '2026-12-16', note: 'QuillBot local score recalibrated on live 0% controls (Wikipedia human prose, GEO passage): no risk for absent contractions, short punch sentences, length CV, or natural repeated openers; risk now needs positive AI evidence (formula hits, corpus-phrase weight, stock transitions, extreme rhythm, parallel list structure). Wikipedia text 56 -> 0, GEO text 52 -> 0.' },
  { version: 'v50', date: '2026-12-21', note: 'Beta access: standalone login and register pages, one-time per-user coupon redemption with admin coupon creation, bug-report and feature-request intake, and admin-only model details (public version log and error messages no longer expose the rewrite model).' },
  { version: 'v51', date: '2026-12-28', note: 'Cleaner, simpler interface: new public home page, login-protected studio, and an account dashboard for credits, coupons, history, and feedback.' },
  { version: 'v52', date: '2026-12-28', note: 'Dark mode by default across the home page, login, studio, and dashboard, with a one-click light-mode toggle saved per browser.' },
  { version: 'v53', date: '2026-12-30', note: 'Clearer studio flow and AI assistant: all 10 detector checks shown at once, two-step Scan then Humanize with a one-click Scan & Humanize shortcut, a plain Detector to bypass selector instead of Writing style, and a floating AI assistant (bottom right) for questions, bug reports, and feature requests with confirmation before sending.' },
  { version: 'v55', date: '2026-12-31', note: 'Usage panel now shows real token usage and estimated model cost in USD for every rewrite, sentence rewrite and assistant chat, summed in totals and per user.' },
  { version: 'v54', date: '2026-12-31', note: 'Admin-only usage and logs: every rewrite, sentence rewrite, live scan, and assistant chat writes a log entry with call count, word count, duration, credits, and result; admins see totals, per-user usage, and the recent log. Double-click protection stops two paid rewrites from running at once.' }
];

// Beta coupon codes. Redemption is tracked per user and per code (maxUses).
const COUPONS = {
  'AIHUMAN-FREE100': { credits: 100, label: 'Free 100 credits', oncePerUser: true, maxUses: 100 },
  'BETA-FRIENDS': { credits: 100, label: 'Beta friends - 100 free credits', oncePerUser: true, maxUses: 100 }
};

// Cost of one full auto-loop humanize run.
const RUN_COST = 10;
const FREE_CREDITS = 50;

// Keep model/provider names out of every user-facing surface (errors, public
// version log). Admin endpoints return the real configuration instead.
function sanitizeModelInfo(value) {
  return String(value == null ? '' : value)
    .replace(/mimo-v[0-9a-z._-]*/gi, 'the rewrite engine')
    .replace(/\bmimo\b/gi, 'the rewrite engine')
    .replace(/api\.xiaomimimo\.com/gi, 'the upstream provider')
    .replace(/xiaomimimo/gi, 'the upstream provider')
    .replace(/(?:api\.)?pesatrouter\.com/gi, 'the fallback provider')
    .replace(/\bpesatrouter\b/gi, 'the fallback engine')
    .replace(/\bpesat(?:[-_ ]?(?:pro|flash|lite))?\b/gi, 'the fallback engine')
    .replace(/MIMO_API_KEY/g, 'API configuration')
    .replace(/PESATROUTER_API_KEY/g, 'API configuration')
    .replace(/PESAT_API_KEY/g, 'API configuration');
}

function publicVersionLog(log) {
  return (log || VERSION_LOG).map(v => ({
    version: v.version,
    date: v.date,
    note: sanitizeModelInfo(v.note)
  }));
}

// ----- Coupons (KV/store-backed with per-user + total use limits) -----
function normalizeCouponCode(raw) {
  return String(raw == null ? '' : raw).trim().toUpperCase();
}
function validateCouponCode(code) {
  return /^[A-Z0-9][A-Z0-9_-]{2,30}$/.test(code);
}
async function loadCustomCoupons(store) {
  const map = await store.get('coupons', {});
  return map && typeof map === 'object' && !Array.isArray(map) ? map : {};
}
async function findCoupon(store, rawCode) {
  const code = normalizeCouponCode(rawCode);
  const custom = await loadCustomCoupons(store);
  if (Object.prototype.hasOwnProperty.call(custom, code)) {
    const c = custom[code];
    return Object.assign({ oncePerUser: true, source: 'custom' }, c, { code });
  }
  const base = COUPONS[code];
  return base ? Object.assign({ oncePerUser: true, source: 'static' }, base, { code }) : null;
}
async function redeemCoupon(store, userId, rawCode) {
  const code = normalizeCouponCode(rawCode);
  const coupon = await findCoupon(store, code);
  if (!coupon) return { status: 404, body: { error: 'Invalid coupon code' } };
  if (coupon.active === false) return { status: 410, body: { error: 'Coupon is no longer active' } };
  if (coupon.expiresAt) {
    const t = Date.parse(coupon.expiresAt);
    if (!isFinite(t) || t < Date.now()) return { status: 410, body: { error: 'Coupon has expired' } };
  }
  if (coupon.oncePerUser !== false && await store.get('coupon-used:' + code + ':' + userId, null)) {
    return { status: 409, body: { error: 'Coupon already redeemed on this account' } };
  }
  const maxUses = Number(coupon.maxUses) || 0;
  const uses = Number(await store.get('coupon-uses:' + code, 0)) || 0;
  if (maxUses > 0 && uses >= maxUses) {
    return { status: 410, body: { error: 'Coupon has reached its redemption limit' } };
  }
  if (maxUses > 0) await store.put('coupon-uses:' + code, uses + 1);
  if (coupon.oncePerUser !== false) {
    await store.put('coupon-used:' + code + ':' + userId, { at: new Date().toISOString(), userId });
  }
  const credits = await addCredits(store, userId, Number(coupon.credits) || 0, 'coupon:' + code);
  return {
    status: 200,
    body: { ok: true, added: Number(coupon.credits) || 0, credits: credits.balance, label: coupon.label || 'Coupon', code }
  };
}
async function listCoupons(store) {
  const custom = await loadCustomCoupons(store);
  const merged = Object.assign({}, COUPONS, custom);
  const out = [];
  for (const code of Object.keys(merged)) {
    const c = Object.assign({}, merged[code], { code });
    c.uses = Number(await store.get('coupon-uses:' + code, 0)) || 0;
    c.source = Object.prototype.hasOwnProperty.call(custom, code) ? 'custom' : 'static';
    out.push(c);
  }
  return out;
}
async function createCoupon(store, input) {
  const data = input && typeof input === 'object' ? input : {};
  const code = normalizeCouponCode(data.code);
  if (!validateCouponCode(code)) {
    return { status: 400, body: { error: 'Code must be 3-31 chars: A-Z, 0-9, _ or -' } };
  }
  if (COUPONS[code]) return { status: 409, body: { error: 'Coupon code already exists' } };
  const custom = await loadCustomCoupons(store);
  if (Object.prototype.hasOwnProperty.call(custom, code)) {
    return { status: 409, body: { error: 'Coupon code already exists' } };
  }
  const credits = Number(data.credits);
  if (!Number.isInteger(credits) || credits < 1 || credits > 100000) {
    return { status: 400, body: { error: 'Credits must be an integer between 1 and 100000' } };
  }
  let maxUses = 0;
  if (data.maxUses !== undefined && data.maxUses !== null && data.maxUses !== '') {
    maxUses = Number(data.maxUses);
    if (!Number.isInteger(maxUses) || maxUses < 0 || maxUses > 1000000) {
      return { status: 400, body: { error: 'maxUses must be an integer >= 0 (0 = unlimited)' } };
    }
  }
  let expiresAt = null;
  if (data.expiresAt) {
    const t = Date.parse(data.expiresAt);
    if (!isFinite(t)) return { status: 400, body: { error: 'Invalid expiresAt date' } };
    expiresAt = new Date(t).toISOString();
  }
  const coupon = {
    code,
    credits,
    label: String(data.label || 'Coupon').trim().slice(0, 100) || 'Coupon',
    maxUses,
    expiresAt,
    oncePerUser: data.oncePerUser !== false,
    active: true,
    createdAt: new Date().toISOString(),
    createdBy: 'admin'
  };
  custom[code] = coupon;
  await store.put('coupons', custom);
  return { status: 200, body: { ok: true, coupon: Object.assign({ uses: 0, source: 'custom' }, coupon) } };
}

// ----- Admin usage + logs (KV/store-backed, admin endpoints only) -----
const LOG_MAX = 500;
function blankTotals() {
  return { runs: 0, okRuns: 0, failedRuns: 0, llmCalls: 0, inputWords: 0, outputWords: 0, credits: 0, failedChunks: 0, chatMessages: 0, liveScans: 0, sentenceRewrites: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, costUsd: 0, unpricedCalls: 0, lastAt: null };
}
function blankUserUsage(userId, email) {
  return { userId, email: email || null, runs: 0, failedRuns: 0, llmCalls: 0, inputWords: 0, outputWords: 0, credits: 0, chatMessages: 0, liveScans: 0, sentenceRewrites: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, costUsd: 0, unpricedCalls: 0, lastAt: null };
}
// Append one usage log record and update totals + per-user usage. Never
// throws into the caller: a logging failure must not break a paid run.
async function recordUsage(store, entry) {
  try {
    const id = 'l_' + randomToken(6);
    const at = new Date().toISOString();
    const rec = Object.assign({ id, at }, entry || {});
    const idx = (await store.get('log-idx', [])) || [];
    idx.push(id);
    if (idx.length > LOG_MAX) idx.splice(0, idx.length - LOG_MAX);
    await store.put('log:' + id, rec);
    await store.put('log-idx', idx);

    const totals = Object.assign(blankTotals(), (await store.get('usage:totals', null)) || {});
    const calls = Number(rec.llmCalls) || 0;
    const inW = Number(rec.inputWords) || 0;
    const outW = Number(rec.outputWords) || 0;
    const credit = (Number(rec.creditsCharged) || 0) - (Number(rec.creditsRefunded) || 0);
    const pTok = Number(rec.promptTokens) || 0;
    const cTok = Number(rec.completionTokens) || 0;
    const hTok = Number(rec.cachedTokens) || 0;
    const cost = Math.round((Number(rec.costUsd) || 0) * 1e8) / 1e8;
    const unpriced = Number(rec.unpricedCalls) || 0;
    totals.llmCalls += calls;
    totals.promptTokens += pTok;
    totals.completionTokens += cTok;
    totals.cachedTokens += hTok;
    totals.costUsd = Math.round((Number(totals.costUsd || 0) + cost) * 1e8) / 1e8;
    totals.unpricedCalls = (Number(totals.unpricedCalls) || 0) + unpriced;
    if (rec.type === 'auto-loop') {
      totals.runs++;
      if (rec.ok) totals.okRuns++; else totals.failedRuns++;
      totals.inputWords += inW;
      totals.outputWords += outW;
      totals.credits += credit;
      totals.failedChunks += Number(rec.failedChunks) || 0;
    } else if (rec.type === 'chat') {
      totals.chatMessages++;
      if (!rec.ok) totals.failedRuns++;
    } else if (rec.type === 'live-scan') {
      totals.liveScans++;
    } else if (rec.type === 'rehumanize') {
      totals.sentenceRewrites++;
    }
    totals.lastAt = at;
    await store.put('usage:totals', totals);

    if (rec.userId) {
      const users = (await store.get('usage:users', null)) || {};
      const u = Object.assign(blankUserUsage(rec.userId, rec.email), users[rec.userId] || {});
      if (rec.email) u.email = rec.email;
      u.llmCalls += calls;
      u.promptTokens += pTok;
      u.completionTokens += cTok;
      u.cachedTokens += hTok;
      u.costUsd = Math.round((Number(u.costUsd || 0) + cost) * 1e8) / 1e8;
      u.unpricedCalls = (Number(u.unpricedCalls) || 0) + unpriced;
      if (rec.type === 'auto-loop') {
        u.runs++;
        if (!rec.ok) u.failedRuns++;
        u.inputWords += inW;
        u.outputWords += outW;
        u.credits += credit;
      } else if (rec.type === 'chat') {
        u.chatMessages++;
      } else if (rec.type === 'live-scan') {
        u.liveScans++;
      } else if (rec.type === 'rehumanize') {
        u.sentenceRewrites++;
      }
      u.lastAt = at;
      users[rec.userId] = u;
      await store.put('usage:users', users);
    }
    return rec;
  } catch (e) {
    return null;
  }
}
async function listUsageLogs(store, limit, typeFilter) {
  const max = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 200);
  const idx = (await store.get('log-idx', [])) || [];
  const out = [];
  for (const id of idx.slice(-max).reverse()) {
    const r = await store.get('log:' + id, null);
    if (!r) continue;
    if (typeFilter && r.type !== typeFilter) continue;
    out.push(r);
  }
  return out;
}
async function usageSummary(store) {
  const totals = Object.assign(blankTotals(), (await store.get('usage:totals', null)) || {});
  const usersMap = (await store.get('usage:users', null)) || {};
  const users = Object.keys(usersMap).map(k => usersMap[k]).sort((a, b) => (b.runs || 0) - (a.runs || 0));
  return { totals, users };
}

// ----- Admin helpers -----
function adminConfig(env) {
  const e = env || process.env || {};
  const keys = [];
  const add = v => {
    const k = String(v == null ? '' : v).trim();
    if (k && !keys.includes(k)) keys.push(k);
  };
  add(e.ADMIN_KEY);
  String(e.ADMIN_KEYS || '').split(',').forEach(add);
  add(e.ADMIN_ALT_KEY);
  return {
    adminKey: keys[0] || '',
    adminKeys: keys,
    adminEmails: String(e.ADMIN_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  };
}
function safeEqualStr(a, b) {
  const x = String(a || ''), y = String(b || '');
  if (!x || !y || x.length !== y.length) return false;
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

// Real model/provider chain. Only returned by admin-authenticated endpoints.
function getModelInfo(env) {
  const e = env || process.env || {};
  const mimoConfigured = Boolean(e.MIMO_API_KEY);
  const pesatConfigured = Boolean(e.PESATROUTER_API_KEY || e.PESAT_API_KEY);
  const primaryModel = e.MIMO_MODEL || 'mimo-v2.6-flash';
  const primaryEndpoint = e.MIMO_URL || 'https://api.xiaomimimo.com/v1';
  const pesatEndpoint = e.PESATROUTER_URL || 'https://api.pesatrouter.com/v1/chat/completions';
  const pesatModels = ['pesat-pro', 'pesat-flash'];
  const activeChain = mimoConfigured
    ? [{ provider: 'Mimo', models: [primaryModel], endpoint: primaryEndpoint }]
    : (pesatConfigured ? [{ provider: 'PesatRouter', models: pesatModels, endpoint: pesatEndpoint }] : []);
  return {
    activeChain,
    configured: { mimo: mimoConfigured, pesatrouter: pesatConfigured },
    primaryDefault: { provider: 'Mimo', model: primaryModel, endpoint: primaryEndpoint },
    fallbackWhenNoPrimary: { provider: 'PesatRouter', models: pesatModels, endpoint: pesatEndpoint }
  };
}

module.exports = {
  createStore,
  hashPassword,
  randomToken,
  tokenFromRequest,
  currentUser,
  ensureCredits,
  addCredits,
  VERSION_LOG,
  COUPONS,
  RUN_COST,
  FREE_CREDITS,
  sanitizeModelInfo,
  publicVersionLog,
  normalizeCouponCode,
  validateCouponCode,
  findCoupon,
  redeemCoupon,
  listCoupons,
  createCoupon,
  adminConfig,
  safeEqualStr,
  getModelInfo,
  recordUsage,
  listUsageLogs,
  usageSummary
};
