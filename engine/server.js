// ai-humanizer-research/engine/server.js
// Production-grade Neural Humanizer Studio Server
// Serves engine/index.html and provides API endpoints for analysis, live Turnitin scan, and re-humanization.

const http = require('http');
const fs = require('fs');
const path = require('path');
const {
  analyzeSentences,
  autoLoopHumanize,
  scanTurnitinLive,
  rehumanizeSentence,
  callLLM,
  isLLMConfigured,
  createLLMUsageSink,
  runWithLLMUsage
} = require('./humanizer.js');
const { createChatAgent } = require('./agent.js');
const {
  createStore,
  hashPassword,
  randomToken,
  tokenFromRequest,
  currentUser,
  ensureCredits,
  addCredits,
  VERSION_LOG,
  RUN_COST,
  FREE_CREDITS,
  sanitizeModelInfo,
  publicVersionLog,
  redeemCoupon,
  listCoupons,
  createCoupon,
  adminConfig,
  safeEqualStr,
  getModelInfo,
  recordUsage,
  listUsageLogs,
  usageSummary
} = require('./store.js');

const PORT = 3000;
const HTML_PATH = path.join(__dirname, 'index.html');
const AUTH_HTML_PATH = path.join(__dirname, 'auth.html');
const LANDING_HTML_PATH = path.join(__dirname, 'landing.html');
const DASHBOARD_HTML_PATH = path.join(__dirname, 'dashboard.html');
const ASSISTANT_JS_PATH = path.join(__dirname, 'assistant.js');

// Local dev uses the JSON-file store; swap in a KV namespace for Workers parity.
const store = createStore(null);

// Floating assistant agent (same tool contract as the Worker).
const chatAgent = createChatAgent({
  store: store,
  callLLM: (systemPrompt, userPrompt) => callLLM(systemPrompt, userPrompt, 0.2, 0.05, {}, { fast: true }),
  isEnabled: async () => isLLMConfigured(),
  sanitize: sanitizeModelInfo,
  randomToken: randomToken
});

// Admin gate: valid X-Admin-Key, or a logged-in user whose email is listed in
// ADMIN_EMAILS. If neither is configured, admin endpoints are disabled.
async function checkAdmin(req) {
  const cfg = adminConfig(process.env);
  if (cfg.adminKeys.length === 0 && cfg.adminEmails.length === 0) {
    return { ok: false, status: 503, error: 'Admin access not configured' };
  }
  const provided = req.headers['x-admin-key'] || '';
  if (provided && cfg.adminKeys.some(k => safeEqualStr(provided, k))) return { ok: true };
  if (cfg.adminEmails.length) {
    const user = await currentUser(store, cookieOf(req), authOf(req));
    if (user && cfg.adminEmails.includes(String(user.email || '').toLowerCase())) {
      return { ok: true, user };
    }
  }
  return { ok: false, status: 401, error: 'Admin access required' };
}

// In-memory progress store keyed by job id. One entry per auto-loop run;
// readers poll GET /api/progress?id=... — no SSE (event-stream support on
// Cloudflare Workers is unreliable and would need a Durable Object).
const progressJobs = new Map();

function json(res, status, obj, extraHeaders) {
  res.writeHead(status, Object.assign({ 'Content-Type': 'application/json' }, extraHeaders || {}));
  res.end(JSON.stringify(obj));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => resolve(body));
    req.on('error', reject);
  });
}

function cookieOf(req) { return req.headers.cookie || ''; }
function authOf(req) { return req.headers.authorization || ''; }

// Strip PII before a report/record is stored or returned.
function publicUser(u) { return u ? { id: u.id, email: u.email, createdAt: u.createdAt } : null; }

const server = http.createServer(async (req, res) => {
  // CORS and Cache Control
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Admin-Key');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  // ---- Pages ----
  // Clear auth boundary:
  //   landing  (public)          -> guests see the product page, logged-in users go to the studio
  //   studio   (login required)  -> guests are redirected to /login?next=/app
  //   dashboard(login required)  -> credits, coupons, history, feedback
  //   auth     (login/register)  -> dedicated pages
  function serveHtmlFile(res, req, filePath, label) {
    try {
      const htmlContent = fs.readFileSync(filePath, 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      if (req.method === 'HEAD') return res.end();
      return res.end(htmlContent);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain' });
      return res.end('Error loading ' + label + ': ' + err.message);
    }
  }
  function redirectTo(res, location) {
    res.writeHead(302, { Location: location });
    return res.end();
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    const reqPath = String(req.url || '/').split('?')[0];
    const isGetPage = req.method === 'GET' || req.method === 'HEAD';
    const pageBase = (reqPath === '/humanizer' || reqPath.indexOf('/humanizer/') === 0) ? '/humanizer' : '';

    // Floating AI assistant widget script (served for both path prefixes and
    // trailing-slash page URLs so the relative script tag always resolves).
    const assistantPaths = ['/assistant.js', '/humanizer/assistant.js', '/app/assistant.js', '/humanizer/app/assistant.js', '/dashboard/assistant.js', '/humanizer/dashboard/assistant.js'];
    if (assistantPaths.indexOf(reqPath) !== -1) {
      try {
        const js = fs.readFileSync(ASSISTANT_JS_PATH, 'utf8');
        res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-cache' });
        if (req.method === 'HEAD') return res.end();
        return res.end(js);
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        return res.end('Error loading assistant.js');
      }
    }
    const user = isGetPage ? await currentUser(store, cookieOf(req), authOf(req)) : null;

    // Landing page (public). Logged-in visitors go straight to the studio.
    if (reqPath === '/' || reqPath === '/humanizer' || reqPath === '/humanizer/') {
      if (user) return redirectTo(res, pageBase + '/app');
      return serveHtmlFile(res, req, LANDING_HTML_PATH, 'landing.html');
    }

    // Studio (login required).
    if (reqPath === '/app' || reqPath === '/app/' || reqPath === '/humanizer/app' || reqPath === '/humanizer/app/' || reqPath === '/humanizer/index.html') {
      if (!user) return redirectTo(res, pageBase + '/login?next=' + encodeURIComponent(pageBase + '/app'));
      return serveHtmlFile(res, req, HTML_PATH, 'index.html');
    }

    // Dashboard (login required).
    if (reqPath === '/dashboard' || reqPath === '/dashboard/' || reqPath === '/humanizer/dashboard' || reqPath === '/humanizer/dashboard/') {
      if (!user) return redirectTo(res, pageBase + '/login?next=' + encodeURIComponent(pageBase + '/dashboard'));
      return serveHtmlFile(res, req, DASHBOARD_HTML_PATH, 'dashboard.html');
    }

    // Dedicated login / register pages for beta users.
    if (req.url === '/login' || req.url === '/register' || reqPath === '/login' || reqPath === '/register' ||
        reqPath === '/humanizer/login' || reqPath === '/humanizer/register' ||
        reqPath === '/humanizer/login/' || reqPath === '/humanizer/register/') {
      if (user) return redirectTo(res, pageBase + '/app');
      return serveHtmlFile(res, req, AUTH_HTML_PATH, 'auth.html');
    }
  }

  // ---- Auth: register / login / logout / me ----
  if (req.method === 'POST' && (req.url === '/api/register' || req.url === '/api/humanizer/register')) {
    try {
      const { email, password } = JSON.parse((await readBody(req)) || '{}');
      const em = String(email || '').trim().toLowerCase();
      const pw = String(password || '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return json(res, 400, { error: 'Invalid email' });
      if (pw.length < 8) return json(res, 400, { error: 'Password must be at least 8 characters' });
      const existing = await store.get('user-email:' + em, null);
      if (existing) return json(res, 409, { error: 'Email already registered' });
      const id = 'u_' + randomToken(8);
      const salt = randomToken(16);
      const user = { id, email: em, salt, hash: await hashPassword(pw, salt), createdAt: new Date().toISOString() };
      await store.put('user:' + id, user);
      await store.put('user-email:' + em, id);
      await ensureCredits(store, id);
      await addCredits(store, id, FREE_CREDITS, 'register');
      const token = randomToken(32);
      await store.put('sess:' + token, { user: id, createdAt: new Date().toISOString() });
      return json(res, 200, { user: publicUser(user), token, credits: FREE_CREDITS }, { 'Set-Cookie': 'humanizer_token=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' });
    } catch (err) {
      return json(res, 500, { error: sanitizeModelInfo(err.message) });
    }
  }

  if (req.method === 'POST' && (req.url === '/api/login' || req.url === '/api/humanizer/login')) {
    try {
      const { email, password } = JSON.parse((await readBody(req)) || '{}');
      const em = String(email || '').trim().toLowerCase();
      const pw = String(password || '');
      const id = await store.get('user-email:' + em, null);
      const user = id && await store.get('user:' + id, null);
      if (!user || await hashPassword(pw, user.salt) !== user.hash) {
        return json(res, 401, { error: 'Invalid email or password' });
      }
      const token = randomToken(32);
      await store.put('sess:' + token, { user: user.id, createdAt: new Date().toISOString() });
      return json(res, 200, { user: publicUser(user), token }, { 'Set-Cookie': 'humanizer_token=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' });
    } catch (err) {
      return json(res, 500, { error: sanitizeModelInfo(err.message) });
    }
  }

  if (req.method === 'POST' && (req.url === '/api/logout' || req.url === '/api/humanizer/logout')) {
    const token = tokenFromRequest(cookieOf(req), authOf(req));
    if (token) await store.del('sess:' + token);
    return json(res, 200, { ok: true }, { 'Set-Cookie': 'humanizer_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
  }

  if (req.method === 'GET' && (req.url === '/api/me' || req.url === '/api/humanizer/me')) {
    const user = await currentUser(store, cookieOf(req), authOf(req));
    if (!user) return json(res, 401, { error: 'Not logged in' });
    const credits = await ensureCredits(store, user.id);
    return json(res, 200, { user: publicUser(user), credits: credits.balance, history: credits.history });
  }

  // ---- Credits ----
  if (req.method === 'GET' && (req.url === '/api/credits' || req.url === '/api/humanizer/credits')) {
    const user = await currentUser(store, cookieOf(req), authOf(req));
    if (!user) return json(res, 401, { error: 'Not logged in' });
    const credits = await ensureCredits(store, user.id);
    return json(res, 200, { credits: credits.balance, history: credits.history });
  }

  // ---- Coupon redemption (per-user once, maxUses enforced) ----
  if (req.method === 'POST' && (req.url === '/api/apply-coupon' || req.url === '/api/humanizer/apply-coupon')) {
    try {
      const user = await currentUser(store, cookieOf(req), authOf(req));
      if (!user) return json(res, 401, { error: 'Not logged in' });
      const { code } = JSON.parse((await readBody(req)) || '{}');
      const out = await redeemCoupon(store, user.id, code);
      return json(res, out.status, out.body);
    } catch (err) {
      return json(res, 500, { error: sanitizeModelInfo(err.message) });
    }
  }

  // ---- Version log (public, model names scrubbed) ----
  if (req.method === 'GET' && (req.url === '/api/version-log' || req.url === '/api/humanizer/version-log')) {
    return json(res, 200, { versions: publicVersionLog(VERSION_LOG) });
  }

  // ---- Admin: model details, coupons, reports/feature requests ----
  if (req.method === 'GET' && (req.url === '/api/admin/overview' || req.url === '/api/humanizer/admin/overview')) {
    const gate = await checkAdmin(req);
    if (!gate.ok) return json(res, gate.status, { error: gate.error });
    const idx = (await store.get('report-idx', [])) || [];
    const reports = [];
    for (const id of idx.slice(-100).reverse()) {
      const r = await store.get('report:' + id, null);
      if (r) reports.push(r);
    }
    return json(res, 200, {
      model: getModelInfo(process.env),
      versionLog: VERSION_LOG,
      coupons: await listCoupons(store),
      reports,
      totalReports: idx.length
    });
  }

  if (req.method === 'GET' && (req.url === '/api/admin/coupons' || req.url === '/api/humanizer/admin/coupons')) {
    const gate = await checkAdmin(req);
    if (!gate.ok) return json(res, gate.status, { error: gate.error });
    return json(res, 200, { coupons: await listCoupons(store) });
  }

  // ---- Admin: usage totals and usage logs (admin only) ----
  {
    const adminPath = String(req.url || '').split('?')[0];
    const adminQuery = new URL(req.url || '/', 'http://localhost').searchParams;
    if (req.method === 'GET' && (adminPath === '/api/admin/usage' || adminPath === '/api/humanizer/admin/usage')) {
      const gate = await checkAdmin(req);
      if (!gate.ok) return json(res, gate.status, { error: gate.error });
      const summary = await usageSummary(store);
      const recent = await listUsageLogs(store, 20, '');
      return json(res, 200, { totals: summary.totals, users: summary.users, recent });
    }
    if (req.method === 'GET' && (adminPath === '/api/admin/logs' || adminPath === '/api/humanizer/admin/logs')) {
      const gate = await checkAdmin(req);
      if (!gate.ok) return json(res, gate.status, { error: gate.error });
      const limit = adminQuery.get('limit') || '100';
      const typeFilter = (adminQuery.get('type') || '').toLowerCase();
      const logs = await listUsageLogs(store, limit, typeFilter);
      const idx = (await store.get('log-idx', [])) || [];
      return json(res, 200, { logs, total: idx.length });
    }
  }

  if (req.method === 'POST' && (req.url === '/api/admin/coupons' || req.url === '/api/humanizer/admin/coupons')) {
    const gate = await checkAdmin(req);
    if (!gate.ok) return json(res, gate.status, { error: gate.error });
    try {
      const input = JSON.parse((await readBody(req)) || '{}');
      const out = await createCoupon(store, input);
      return json(res, out.status, out.body);
    } catch (err) {
      return json(res, 500, { error: sanitizeModelInfo(err.message) });
    }
  }

  // ---- Email capture (stored to KV; no SMTP yet) ----
  if (req.method === 'POST' && (req.url === '/api/notify-email' || req.url === '/api/humanizer/notify-email')) {
    try {
      const { email, source } = JSON.parse((await readBody(req)) || '{}');
      const em = String(email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) return json(res, 400, { error: 'Invalid email' });
      const list = (await store.get('email-list', [])) || [];
      if (!list.some(e => e.email === em)) {
        list.push({ email: em, source: source || 'unknown', at: new Date().toISOString() });
        await store.put('email-list', list);
      }
      return json(res, 200, { ok: true });
    } catch (err) {
      return json(res, 500, { error: sanitizeModelInfo(err.message) });
    }
  }

  // ---- Bug reports / feature requests ----
  if (req.method === 'POST' && (req.url === '/api/reports' || req.url === '/api/humanizer/reports')) {
    try {
      const { type, title, description, email } = JSON.parse((await readBody(req)) || '{}');
      const t = String(title || '').trim();
      const d = String(description || '').trim();
      const kind = String(type || 'bug').trim().toLowerCase() === 'feature' ? 'feature' : 'bug';
      if (t.length < 3 || d.length < 10) return json(res, 400, { error: 'Title (min 3) and description (min 10) required' });
      const id = 'r_' + randomToken(8);
      const user = await currentUser(store, cookieOf(req), authOf(req));
      const report = {
        id, type: kind, title: t.slice(0, 200), description: d.slice(0, 4000),
        email: String(email || (user && user.email) || '').trim().toLowerCase().slice(0, 200) || null,
        userId: user ? user.id : null,
        status: 'open',
        createdAt: new Date().toISOString()
      };
      await store.put('report:' + id, report);
      const idx = (await store.get('report-idx', [])) || [];
      idx.push(id);
      if (idx.length > 500) idx.splice(0, idx.length - 500);
      await store.put('report-idx', idx);
      return json(res, 200, { ok: true, id, type: kind });
    } catch (err) {
      return json(res, 500, { error: sanitizeModelInfo(err.message) });
    }
  }

  if (req.method === 'GET' && (req.url.startsWith('/api/reports') || req.url.startsWith('/api/humanizer/reports'))) {
    const gate = await checkAdmin(req);
    if (!gate.ok) return json(res, gate.status, { error: gate.error });
    const u = new URL(req.url, 'http://localhost');
    const limit = Math.min(parseInt(u.searchParams.get('limit') || '100', 10) || 100, 100);
    const typeFilter = (u.searchParams.get('type') || '').toLowerCase();
    const idx = (await store.get('report-idx', [])) || [];
    const ids = idx.slice(-limit).reverse();
    const reports = [];
    for (const id of ids) {
      const r = await store.get('report:' + id, null);
      if (!r) continue;
      if (typeFilter && r.type !== typeFilter) continue;
      reports.push(r);
    }
    return json(res, 200, { reports, total: idx.length });
  }

  // ---- AI assistant chat (floating widget) ----
  if (req.method === 'GET' && (req.url === '/api/chat/session' || req.url === '/api/humanizer/chat/session')) {
    try {
      const user = await currentUser(store, cookieOf(req), authOf(req));
      if (!user) return json(res, 401, { ok: false, error: 'Please log in to use the assistant.' });
      const out = await chatAgent.session(user);
      return json(res, out.status, out.body);
    } catch (err) {
      return json(res, 500, { ok: false, error: sanitizeModelInfo(err.message) });
    }
  }

  if (req.method === 'POST' && (req.url === '/api/chat/message' || req.url === '/api/humanizer/chat/message')) {
    try {
      const user = await currentUser(store, cookieOf(req), authOf(req));
      if (!user) return json(res, 401, { ok: false, error: 'Please log in to use the assistant.' });
      const body = JSON.parse((await readBody(req)) || '{}');
      const chatUsageSink = createLLMUsageSink();
      const out = await runWithLLMUsage(chatUsageSink, () => chatAgent.message(user, body));
      try {
        await recordUsage(store, { type: 'chat', ok: out.status === 200, userId: user.id, email: user.email, llmCalls: chatUsageSink.calls || (out.status === 200 || out.status === 502 ? 1 : 0), promptTokens: chatUsageSink.promptTokens, completionTokens: chatUsageSink.completionTokens, cachedTokens: chatUsageSink.cachedTokens, costUsd: chatUsageSink.costUsd, unpricedCalls: chatUsageSink.unpricedCalls, error: out.status === 200 ? null : ((out.body && out.body.error) || null) });
      } catch (e) {}
      return json(res, out.status, out.body);
    } catch (err) {
      return json(res, 500, { ok: false, error: sanitizeModelInfo(err.message) });
    }
  }

  if (req.method === 'POST' && (req.url === '/api/chat/confirm' || req.url === '/api/humanizer/chat/confirm')) {
    try {
      const user = await currentUser(store, cookieOf(req), authOf(req));
      if (!user) return json(res, 401, { ok: false, error: 'Please log in to use the assistant.' });
      const body = JSON.parse((await readBody(req)) || '{}');
      const out = await chatAgent.confirm(user, body);
      return json(res, out.status, out.body);
    } catch (err) {
      return json(res, 500, { ok: false, error: sanitizeModelInfo(err.message) });
    }
  }

  if (req.method === 'POST' && (req.url === '/api/chat/session/reset' || req.url === '/api/humanizer/chat/session/reset')) {
    try {
      const user = await currentUser(store, cookieOf(req), authOf(req));
      if (!user) return json(res, 401, { ok: false, error: 'Please log in to use the assistant.' });
      const out = await chatAgent.reset(user);
      return json(res, out.status, out.body);
    } catch (err) {
      return json(res, 500, { ok: false, error: sanitizeModelInfo(err.message) });
    }
  }

  if (req.method === 'GET' && (req.url === '/api/health' || req.url === '/api/humanizer/health' || req.url === '/health' || req.url === '/humanizer/health')) {
    return json(res, 200, { status: 'ok', server: 'ai-humanizer-local', time: new Date().toISOString() });
  }

  if (req.method === 'POST' && (req.url === '/api/analyze-heatmap' || req.url === '/api/humanizer/analyze-heatmap')) {
    try {
      const user = await currentUser(store, cookieOf(req), authOf(req));
      if (!user) return json(res, 401, { error: 'Please log in to use the studio.' });
      const { text } = JSON.parse((await readBody(req)) || '{}');
      const evaluation = analyzeSentences(text || '');
      return json(res, 200, { evaluation });
    } catch (err) {
      return json(res, 500, { error: sanitizeModelInfo(err.message) });
    }
  }

  if (req.method === 'POST' && (req.url === '/api/auto-loop-humanize' || req.url === '/api/humanizer/auto-loop-humanize')) {
    let id = null;
    let user = null;
    let charged = false;
    const runStartedAt = Date.now();
    let runMode = 'balance';
    let runInputText = '';
    const usageSink = createLLMUsageSink();
    try {
      const { text, mode, jobId } = JSON.parse((await readBody(req)) || '{}');
      runMode = mode || 'balance';
      runInputText = text || '';
      id = typeof jobId === 'string' && jobId ? jobId : 'job_' + Date.now();

      // Beta access: auto-loop requires a logged-in account and charges credits.
      // Guests could otherwise bypass the credit meter indefinitely.
      user = await currentUser(store, cookieOf(req), authOf(req));
      if (!user) return json(res, 401, { error: 'Please log in or create an account to use Auto-Loop.' });
      const credits = await ensureCredits(store, user.id);
      if (credits.balance < RUN_COST) return json(res, 402, { error: 'Insufficient credits. Redeem a coupon to add more.' });
      credits.balance -= RUN_COST;
      credits.history.push({ at: new Date().toISOString(), delta: -RUN_COST, reason: 'auto-loop' });
      await store.put('credit:' + user.id, credits);
      charged = true;

      const job = { phase: 'sanitize', done: 0, total: 0, doneFlag: false, error: null };
      progressJobs.set(id, job);
      // Bound the map: a runaway poller must not leak entries forever.
      if (progressJobs.size > 200) {
        const oldest = progressJobs.keys().next().value;
        if (oldest !== id) progressJobs.delete(oldest);
      }

      const result = await runWithLLMUsage(usageSink, () => autoLoopHumanize(text || '', mode || 'balance', (p) => {
        job.phase = p.phase;
        job.done = p.done;
        job.total = p.total;
      }, { timeBudgetMs: 240000 }));
      job.doneFlag = true;
      const creditsAfter = await ensureCredits(store, user.id);
      // Admin usage log: one record per paid run with its real call count.
      try {
        const lc = result.loops || {};
        const wc = (s) => String(s || '').trim().split(/\s+/).filter(Boolean).length;
        await recordUsage(store, {
          type: 'auto-loop', ok: true, userId: user.id, email: user.email, mode: runMode,
          inputWords: wc(runInputText), outputWords: wc(result.rewritten),
          durationMs: Date.now() - runStartedAt, llmCalls: usageSink.calls || Number(lc.totalCalls) || 0,
          promptTokens: usageSink.promptTokens, completionTokens: usageSink.completionTokens,
          cachedTokens: usageSink.cachedTokens, costUsd: usageSink.costUsd, unpricedCalls: usageSink.unpricedCalls,
          failedChunks: Number(lc.failedChunks) || 0, loops: lc,
          creditsCharged: RUN_COST, creditBalance: creditsAfter.balance
        });
      } catch (e) {}
      return json(res, 200, Object.assign({}, result, { credits: creditsAfter.balance }));
    } catch (err) {
      const safeMessage = sanitizeModelInfo(err.message);
      const job = id && progressJobs.get(id);
      if (job) { job.error = safeMessage; job.doneFlag = true; }
      // A failed run must not keep the charge.
      try {
        if (charged && user) {
          const c = await ensureCredits(store, user.id);
          c.balance += RUN_COST;
          c.history.push({ at: new Date().toISOString(), delta: RUN_COST, reason: 'auto-loop refund (failed run)' });
          await store.put('credit:' + user.id, c);
        }
      } catch (e) {}
      try {
        if (user) {
          await recordUsage(store, {
            type: 'auto-loop', ok: false, userId: user.id, email: user.email, mode: runMode,
            inputWords: String(runInputText || '').trim().split(/\s+/).filter(Boolean).length,
            durationMs: Date.now() - runStartedAt, llmCalls: usageSink.calls,
            promptTokens: usageSink.promptTokens, completionTokens: usageSink.completionTokens,
            cachedTokens: usageSink.cachedTokens, costUsd: usageSink.costUsd, unpricedCalls: usageSink.unpricedCalls,
            creditsCharged: charged ? RUN_COST : 0, creditsRefunded: charged ? RUN_COST : 0,
            error: safeMessage
          });
        }
      } catch (e) {}
      return json(res, 500, { error: safeMessage, code: err.code || null, detail: err.detail ? sanitizeModelInfo(err.detail) : null });
    }
  }

  // Progress poll endpoint for the auto-loop (long docs take minutes).
  if (req.method === 'GET' && (req.url.startsWith('/api/progress') || req.url.startsWith('/api/humanizer/progress'))) {
    const user = await currentUser(store, cookieOf(req), authOf(req));
    if (!user) return json(res, 401, { error: 'Please log in to use the studio.' });
    const id = new URL(req.url, 'http://localhost').searchParams.get('id');
    const job = id && progressJobs.get(id);
    if (!job) return json(res, 404, { error: 'unknown job' });
    return json(res, 200, {
      phase: job.phase,
      done: job.done,
      total: job.total,
      complete: job.doneFlag,
      error: job.error
    });
  }

  if (req.method === 'POST' && (req.url === '/api/live-scan-turnitin' || req.url === '/api/humanizer/live-scan-turnitin')) {
    try {
      const user = await currentUser(store, cookieOf(req), authOf(req));
      if (!user) return json(res, 401, { error: 'Please log in to use live scans.' });
      const { text } = JSON.parse((await readBody(req)) || '{}');
      const liveData = await scanTurnitinLive(text || '');
      try {
        if (user) await recordUsage(store, { type: 'live-scan', ok: !liveData.scanFailed, userId: user.id, email: user.email, inputWords: String(text || '').trim().split(/\s+/).filter(Boolean).length, llmCalls: 0 });
      } catch (e) {}
      return json(res, 200, { liveData });
    } catch (err) {
      return json(res, 500, { error: sanitizeModelInfo(err.message) });
    }
  }

  if (req.method === 'POST' && (req.url === '/api/rehumanize-sentence' || req.url === '/api/humanizer/rehumanize-sentence')) {
    try {
      const user = await currentUser(store, cookieOf(req), authOf(req));
      if (!user) return json(res, 401, { error: 'Please log in to rewrite sentences.' });
      const { sentence, contextBefore, contextAfter, mode } = JSON.parse((await readBody(req)) || '{}');
      const sentenceUsageSink = createLLMUsageSink();
      const rewritten = await runWithLLMUsage(sentenceUsageSink, () => rehumanizeSentence(sentence, contextBefore, contextAfter, mode || 'balance'));
      try {
        await recordUsage(store, { type: 'rehumanize', ok: true, userId: user.id, email: user.email, llmCalls: sentenceUsageSink.calls || 1, inputWords: String(sentence || '').trim().split(/\s+/).filter(Boolean).length, promptTokens: sentenceUsageSink.promptTokens, completionTokens: sentenceUsageSink.completionTokens, cachedTokens: sentenceUsageSink.cachedTokens, costUsd: sentenceUsageSink.costUsd, unpricedCalls: sentenceUsageSink.unpricedCalls });
      } catch (e) {}
      return json(res, 200, { rewritten });
    } catch (err) {
      return json(res, 500, { error: sanitizeModelInfo(err.message) });
    }
  }

  res.writeHead(404);
  res.end('Not Found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`AI Humanizer Studio running at: http://localhost:${PORT}`);
});
