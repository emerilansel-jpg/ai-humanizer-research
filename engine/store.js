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
  const fresh = { balance: 50, history: [] };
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
  { version: 'v49', date: '2026-12-16', note: 'QuillBot local score recalibrated on live 0% controls (Wikipedia human prose, GEO passage): no risk for absent contractions, short punch sentences, length CV, or natural repeated openers; risk now needs positive AI evidence (formula hits, corpus-phrase weight, stock transitions, extreme rhythm, parallel list structure). Wikipedia text 56 -> 0, GEO text 52 -> 0.' }
];

// Single starter coupon; extend to a KV-backed table when more are needed.
const COUPONS = {
  'AIHUMAN-FREE100': { credits: 100, label: 'Free 100 credits' }
};

// Cost of one full auto-loop humanize run.
const RUN_COST = 10;
const FREE_CREDITS = 50;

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
  FREE_CREDITS
};
